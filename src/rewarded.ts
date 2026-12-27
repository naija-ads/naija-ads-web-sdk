/**
 * Rewarded video (ADR 0010, ADR 0028):
 *  - Blurred ambient backdrop + YouTube/AdMob-style bottom Companion Bar during playback.
 *  - Close/cancel button is disabled during the first 50% of video duration.
 *  - At 50% watched (server-authoritative `reward_after_ms`), sends `video_completed`,
 *    confirms the reward server-side, unlocks Claim Reward / Close, and displays
 *    a polished post-video End Card with CTA + Continue.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { isNaijaAdsError, NaijaAdsError } from './errors';
import { activateModal, createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import { appendAmbientBackdrop, buildCompanionBar, buildEndCard, resolveVideoCardCopy } from './videoCard';

export interface RewardOutcome {
  status: 'confirmed' | 'rejected' | 'dismissed';
  reason?: string;
  /** Verify on the publisher's backend. Absent in test mode. */
  rewardToken?: string;
  impressionId: string;
  test: boolean;
}

export interface RewardedOptions {
  /** Test-mode simulated watch duration. Default 6000 ms. */
  testVideoDurationMs?: number;
  /** Show the post-video End Card after reward confirmation / completion. Default true. */
  showEndCard?: boolean;
  /** Optional theme tokens applied to the End Card & CTA accent. */
  theme?: AdTheme;
}

const DEFAULT_TEST_DURATION_MS = 6_000;
const MIN_TEST_DURATION_MS = 10;
const MAX_TEST_DURATION_MS = 60_000;
const TICK_MS = 50;

export class RewardedAd extends BaseAd {
  private pending: Promise<RewardOutcome> | null = null;
  private resolveShow: ((outcome: RewardOutcome) => void) | null = null;
  private host: HTMLElement | null = null;
  private restoreModal: (() => void) | null = null;
  private video: HTMLVideoElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly testVideoDurationMs: number;
  private readonly showEndCard: boolean;
  private readonly theme?: AdTheme;
  private startedSent = false;
  private completionRequested = false;
  private rewardDecision: RewardOutcome | null = null;
  private canDismiss = false;
  private endCardVisible = false;

  constructor(deps: AdDeps, placementId: string, options: RewardedOptions = {}) {
    super(deps, placementId);
    const configured = options.testVideoDurationMs ?? DEFAULT_TEST_DURATION_MS;
    const requested = Number.isFinite(configured) ? configured : DEFAULT_TEST_DURATION_MS;
    this.testVideoDurationMs = Math.min(MAX_TEST_DURATION_MS, Math.max(MIN_TEST_DURATION_MS, requested));
    this.showEndCard = options.showEndCard !== false;
    this.theme = options.theme;
  }

  /** Returns true when this preloaded ad is fresh and ready to call show() immediately. */
  isReady(): boolean {
    if (this.destroyed || this.pending !== null) return false;
    if (this.expiresAt !== null && Date.now() >= this.expiresAt) return false;
    return true;
  }

  show(): Promise<RewardOutcome> {
    if (this.pending) return this.pending;
    if (this.destroyed) {
      return Promise.reject(new NaijaAdsError('destroyed', 'This rewarded ad was destroyed. Load a new one.'));
    }
    try {
      this.assertFresh();
    } catch (err) {
      return Promise.reject(err);
    }
    this.pending = new Promise((resolve) => { this.resolveShow = resolve; });
    void this.doShow().catch((err: unknown) => {
      if (!this.resolveShow) return;
      this.emit('error', err);
      this.finish({
        status: 'rejected', reason: isNaijaAdsError(err) ? err.code : 'creative_failed',
        impressionId: this.impressionId, test: this.test,
      });
    });
    return this.pending;
  }

  destroy(): void {
    if (this.resolveShow) {
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
      return;
    }
    this.cleanup();
  }

  private targetRewardMs(): number {
    if (this.test) return Math.ceil(this.testVideoDurationMs / 2);
    if (this.creative?.rewardAfterMs && this.creative.rewardAfterMs > 0) {
      return this.creative.rewardAfterMs;
    }
    const dur = this.creative?.durationMs ?? 30_000;
    return Math.max(1_000, Math.ceil(dur / 2));
  }

  private async doShow(): Promise<void> {
    const surface = createSurface('overlay', 'rewarded', this.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test rewarded advertisement' : 'Rewarded advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl);

    // Top HUD: Sponsored pill + live reward countdown/claim pill | Sound + Close (disabled until 50%)
    const hud = el('div', 'naija-hud-top');
    const leftGroup = el('div', 'naija-hud-group');
    const rightGroup = el('div', 'naija-hud-group');

    const badge = el('span', 'naija-pill');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';

    const rewardPill = el('button', 'naija-pill');
    rewardPill.type = 'button';
    rewardPill.disabled = true;
    const rewardMs = this.targetRewardMs();
    rewardPill.textContent = `Reward in ${Math.max(1, Math.ceil(rewardMs / 1000))}s`;

    leftGroup.append(badge, rewardPill);

    const close = el('button', 'naija-close');
    close.type = 'button';
    close.disabled = true;
    close.setAttribute('aria-disabled', 'true');
    close.setAttribute('aria-label', 'Close ad (unlocks halfway through video)');
    close.textContent = '×';
    close.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    const progressThin = el('div', 'naija-progress-thin');
    const progressFill = el('div', 'naija-progress-thin-fill');
    progressThin.appendChild(progressFill);

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'rewarded');
    const companionBar = cardCopy
      ? buildCompanionBar(cardCopy, Boolean(this.test || this.clickUrl), () => this.handleClick())
      : null;

    const shell = el('div', companionBar ? 'naija-media-shell naija-media-shell-has-bar' : 'naija-media-shell');

    const openEndCard = (): void => {
      if (this.destroyed || this.endCardVisible) return;
      const decision = this.rewardDecision;
      if (!this.showEndCard || !cardCopy) {
        if (decision) this.finish(decision);
        return;
      }
      this.endCardVisible = true;
      this.video?.pause();
      if (this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
      shell.remove();
      companionBar?.remove();
      progressThin.remove();
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      close.setAttribute('aria-label', 'Close ad');
      rewardPill.className = 'naija-pill naija-pill-accent';
      rewardPill.disabled = true;
      rewardPill.textContent = decision?.status === 'confirmed' ? 'Reward earned ✓' : 'Finished';

      const endCard = buildEndCard({
        copy: cardCopy,
        badgeText: this.test ? 'Test ad' : 'Sponsored',
        doneLabel: decision?.status === 'confirmed' ? 'Claim & continue' : 'Continue',
        canClick: Boolean(this.test || this.clickUrl),
        onCtaClick: () => this.handleClick(),
        onDone: () => this.finish(decision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test }),
      });
      overlay.appendChild(endCard);
      const doneBtn = endCard.querySelector<HTMLButtonElement>('.naija-endcard-done');
      doneBtn?.focus();
    };

    const onHalfwayUnlocked = (outcome: RewardOutcome): void => {
      this.rewardDecision = outcome;
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      close.setAttribute('aria-label', 'Close ad and claim reward');
      if (outcome.status === 'confirmed') {
        rewardPill.className = 'naija-claim-btn';
        rewardPill.disabled = false;
        rewardPill.textContent = 'Claim reward ✓';
        rewardPill.setAttribute('aria-label', 'Claim reward now');
        rewardPill.onclick = () => openEndCard();
      } else {
        rewardPill.textContent = 'Reward unavailable';
      }
    };

    const { content, paintTarget } = this.test
      ? this.buildTestPlayer(rewardPill, progressFill, onHalfwayUnlocked, openEndCard)
      : this.buildVideo(rightGroup, rewardPill, progressFill, close, onHalfwayUnlocked, openEndCard);

    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.append(hud, shell);
    if (companionBar) overlay.appendChild(companionBar);
    overlay.appendChild(progressThin);

    surface.root.appendChild(overlay);
    document.body.appendChild(surface.host);
    this.host = surface.host;
    this.restoreModal = activateModal(surface, close, () => {
      if (!this.canDismiss) return;
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });
    if (this.video) this.tryPlay(overlay, this.video, close);

    try {
      await waitForPaint(paintTarget);
      await this.sendImpression();
      this.startViewability(
        surface.host,
        'video',
        this.test ? () => this.timer !== null : () => Boolean(this.video && !this.video.paused && !this.video.ended),
        this.test ? () => false : () => Boolean(this.video && !this.video.muted && this.video.volume > 0),
      );
      if (this.test) this.runTestPlayback();
    } catch (err) {
      if (this.resolveShow) {
        this.emit('error', err);
        this.finish({
          status: 'rejected', reason: isNaijaAdsError(err) ? err.code : 'creative_failed',
          impressionId: this.impressionId, test: this.test,
        });
      }
    }
  }

  private finish(outcome: RewardOutcome): void {
    const resolve = this.resolveShow;
    if (!resolve) return;
    this.resolveShow = null;
    this.pending = null;
    if (outcome.status === 'dismissed') {
      this.emit('dismissed', outcome);
    } else if (!this.rewardDecision) {
      this.emit('rewarded', outcome);
    }
    this.cleanup();
    resolve(outcome);
  }

  private cleanup(): void {
    if (this.destroyed) return;
    this.finishViewability();
    this.abandonImpression();
    this.destroyed = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.video?.pause();
    this.video = null;
    this.restoreModal?.();
    this.restoreModal = null;
    this.host?.remove();
    this.host = null;
    this.onDestroy?.();
  }

  private async requestServerReward(): Promise<RewardOutcome | null> {
    if (this.destroyed || this.completionRequested) return this.rewardDecision;
    this.completionRequested = true;
    const ack = await this.sendOrderedEvent('video_completed');
    if (this.destroyed) return null;
    const reward = ack?.reward;
    let outcome: RewardOutcome;
    if (reward?.status === 'confirmed') {
      outcome = {
        status: 'confirmed', rewardToken: reward.rewardToken,
        impressionId: reward.impressionId, test: this.test,
      };
    } else if (reward?.status === 'rejected') {
      outcome = { status: 'rejected', reason: reward.reason, impressionId: this.impressionId, test: this.test };
    } else {
      outcome = this.test
        ? { status: 'confirmed', impressionId: this.impressionId, test: true }
        : { status: 'rejected', reason: 'no_decision', impressionId: this.impressionId, test: false };
    }
    this.rewardDecision = outcome;
    this.emit('rewarded', outcome);
    return outcome;
  }

  private buildVideo(
    rightGroup: HTMLElement,
    rewardPill: HTMLButtonElement,
    progressFill: HTMLElement,
    close: HTMLButtonElement,
    onHalfway: (outcome: RewardOutcome) => void,
    onEndCard: () => void,
  ): { content: HTMLVideoElement; paintTarget: HTMLVideoElement } {
    if (!this.creative || this.creative.kind !== 'video') {
      throw new NaijaAdsError('unknown_error', 'Rewarded fill did not include a video creative.');
    }
    const video = document.createElement('video');
    video.className = 'naija-media';
    video.src = this.creative.url;
    if (this.creative.posterUrl) video.poster = this.creative.posterUrl;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = 'auto';
    video.tabIndex = this.clickUrl ? 0 : -1;
    if (this.clickUrl) video.setAttribute('aria-label', 'Open sponsored link');

    const sound = el('button', 'naija-sound');
    sound.type = 'button';
    sound.textContent = 'Sound off';
    sound.setAttribute('aria-label', 'Turn ad sound on');
    sound.addEventListener('click', (event) => {
      event.stopPropagation();
      video.muted = !video.muted;
      sound.textContent = video.muted ? 'Sound off' : 'Sound on';
      sound.setAttribute('aria-label', video.muted ? 'Turn ad sound on' : 'Turn ad sound off');
      this.viewabilityStateChanged();
    });
    rightGroup.appendChild(sound);

    const totalMs = this.creative.durationMs ?? 30_000;
    const rewardMs = this.targetRewardMs();

    const triggerReward = async (andOpenEndCard: boolean): Promise<void> => {
      const outcome = await this.requestServerReward();
      if (!outcome || this.destroyed) return;
      onHalfway(outcome);
      if (andOpenEndCard) {
        if (outcome.status === 'confirmed') onEndCard();
        else this.finish(outcome);
      }
    };

    video.addEventListener('playing', () => {
      // Once playing, enforce the disabled cancel button until 50% threshold (ADR 0028).
      if (!this.rewardDecision) {
        this.canDismiss = false;
        close.disabled = true;
        close.setAttribute('aria-disabled', 'true');
      }
      this.viewabilityStateChanged();
      if (this.startedSent) return;
      this.startedSent = true;
      void this.sendOrderedEvent('video_started');
    });

    video.addEventListener('timeupdate', () => {
      const durMs = Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 1000 : totalMs;
      const curMs = Math.max(0, video.currentTime * 1000);
      progressFill.style.width = `${Math.min(100, (curMs / Math.max(1, durMs)) * 100)}%`;
      if (!this.completionRequested) {
        const remaining = Math.max(0, rewardMs - curMs);
        if (remaining <= 0) {
          void triggerReward(false);
        } else {
          rewardPill.textContent = `Reward in ${Math.ceil(remaining / 1000)}s`;
        }
      }
    });

    video.addEventListener('pause', () => this.viewabilityStateChanged());
    video.addEventListener('ended', () => {
      progressFill.style.width = '100%';
      this.viewabilityStateChanged();
      if (this.rewardDecision) {
        if (this.rewardDecision.status === 'confirmed') onEndCard();
        else this.finish(this.rewardDecision);
      } else {
        void triggerReward(true);
      }
    });
    video.addEventListener('click', () => this.handleClick());
    video.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.handleClick();
      }
    });
    video.addEventListener('error', () => {
      this.emit('error', new NaijaAdsError('creative_failed', 'The rewarded video failed to load or play.'));
      this.finish({ status: 'rejected', reason: 'video_error', impressionId: this.impressionId, test: this.test });
    });
    this.video = video;
    return { content: video, paintTarget: video };
  }

  private tryPlay(overlay: HTMLElement, video: HTMLVideoElement, close: HTMLButtonElement): void {
    const played = video.play() as Promise<void> | undefined;
    if (played && typeof played.catch === 'function') {
      played.catch(() => this.addPlayButton(overlay, video, close));
    }
  }

  private addPlayButton(overlay: HTMLElement, video: HTMLVideoElement, close: HTMLButtonElement): void {
    if (!this.resolveShow || overlay.querySelector('.naija-play')) return;
    // Allow dismissing only while playback hasn't started because browser blocked autoplay.
    this.canDismiss = true;
    close.disabled = false;
    close.removeAttribute('aria-disabled');
    const play = el('button', 'naija-play');
    play.type = 'button';
    play.textContent = 'Play ad';
    play.addEventListener('click', () => {
      void video.play().then(() => play.remove()).catch(() => {});
    });
    overlay.appendChild(play);
    play.focus();
  }

  private buildTestPlayer(
    rewardPill: HTMLButtonElement,
    progressFill: HTMLElement,
    onHalfway: (outcome: RewardOutcome) => void,
    onEndCard: () => void,
  ): { content: HTMLElement; paintTarget: HTMLElement } {
    const box = el('div', 'naija-test naija-test-full');
    const title = el('p', 'naija-test-title');
    title.textContent = '9ja Ads';
    const sub = el('p', 'naija-test-sub');
    sub.textContent = `Test rewarded video · ${Math.max(1, Math.round(this.testVideoDurationMs / 1000))}s (claim unlocks halfway)`;
    box.append(title, sub);
    const rewardMs = this.targetRewardMs();

    this.runTestPlayback = () => {
      if (!this.startedSent) {
        this.startedSent = true;
        void this.sendOrderedEvent('video_started');
      }
      let elapsed = 0;
      this.timer = setInterval(() => {
        elapsed += TICK_MS;
        progressFill.style.width = `${Math.min(100, (elapsed / this.testVideoDurationMs) * 100)}%`;
        this.viewabilityStateChanged();

        if (!this.completionRequested) {
          const rem = Math.max(0, rewardMs - elapsed);
          if (rem <= 0) {
            void this.requestServerReward().then((outcome) => {
              if (outcome && !this.destroyed) onHalfway(outcome);
            });
          } else {
            rewardPill.textContent = `Reward in ${Math.ceil(rem / 1000)}s`;
          }
        }

        if (elapsed >= this.testVideoDurationMs && this.timer !== null) {
          clearInterval(this.timer);
          this.timer = null;
          if (this.rewardDecision) {
            onEndCard();
          } else {
            void this.requestServerReward().then((outcome) => {
              if (!outcome || this.destroyed) return;
              onHalfway(outcome);
              onEndCard();
            });
          }
        }
      }, TICK_MS);
    };
    return { content: box, paintTarget: box };
  }

  private runTestPlayback: () => void = () => {};
}
