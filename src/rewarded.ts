/**
 * Rewarded video (ADR 0010, ADR 0028):
 *  - Full-screen overlay (default) OR Native Inline (`presentation: 'inline'` or passing a `container`).
 *  - Customizable HUD, companion bar, and End Card positioning via `ui?: VideoUILayout`.
 *  - Sound plays automatically ON (no mute toggle); close/cancel stays disabled during
 *    the first 50% of duration, unlocking server-verified Claim + End Card at 50%.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { isNaijaAdsError, NaijaAdsError } from './errors';
import type { VideoAssetSnapshot } from './interstitial';
import { activateModal, createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { VideoUILayout } from './types';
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
  /** Optional container element: renders natively inline inside your UI when provided or when `ui.presentation === 'inline'`. */
  container?: HTMLElement;
  /** Test-mode simulated watch duration. Default 6000 ms. */
  testVideoDurationMs?: number;
  /** Show the post-video End Card after reward confirmation / completion. Default true. */
  showEndCard?: boolean;
  /** Optional theme tokens applied to native inline surfaces, End Card, and CTA accent. */
  theme?: AdTheme;
  /** Native UI presentation & element positioning (HUD, companion bar, End Card, inline layout). */
  ui?: VideoUILayout;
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
  private readonly defaultContainer?: HTMLElement;
  private readonly ui: VideoUILayout;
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
    this.defaultContainer = options.container;
    this.ui = options.ui ?? {};
  }

  /** Read-only snapshot of the served rewarded video & companion offer metadata. */
  get assets(): VideoAssetSnapshot {
    const copy = resolveVideoCardCopy(this.creative, this.test, 'rewarded');
    return {
      brandName: copy?.brandName ?? 'Sponsored',
      headline: copy?.headline ?? 'Sponsored',
      about: copy?.about ?? '',
      ctaLabel: copy?.ctaLabel ?? 'Visit',
      mediaUrl: this.creative?.url,
      posterUrl: this.creative?.posterUrl,
      iconUrl: this.creative?.iconUrl,
      durationMs: this.creative?.durationMs,
      clickUrl: this.clickUrl,
      test: this.test,
    };
  }

  /** Returns true when this preloaded ad is fresh and ready to call show() immediately. */
  isReady(): boolean {
    if (this.destroyed || this.pending !== null) return false;
    if (this.expiresAt !== null && Date.now() >= this.expiresAt) return false;
    return true;
  }

  show(container?: HTMLElement): Promise<RewardOutcome> {
    if (this.pending) return this.pending;
    if (this.destroyed) {
      return Promise.reject(new NaijaAdsError('destroyed', 'This rewarded ad was destroyed. Load a new one.'));
    }
    try {
      this.assertFresh();
    } catch (err) {
      return Promise.reject(err);
    }
    const target = container ?? this.defaultContainer;
    this.pending = new Promise((resolve) => { this.resolveShow = resolve; });
    void this.doShow(target).catch((err: unknown) => {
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

  private async doShow(inlineContainer?: HTMLElement): Promise<void> {
    const ui = this.ui;
    const isInline = ui.presentation === 'inline' || Boolean(inlineContainer);
    if (isInline && !inlineContainer) {
      throw new NaijaAdsError(
        'invalid_config',
        'Inline rewarded presentation requires a container element (pass container to loadRewarded() or show(container)).',
      );
    }
    if (isInline && inlineContainer) {
      await this.doShowInline(inlineContainer, ui);
      return;
    }

    const surface = createSurface('overlay', 'rewarded', this.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test rewarded advertisement' : 'Rewarded advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl);

    const hudCls = [
      'naija-hud-top',
      ui.hudPosition === 'bottom' ? 'naija-hud-bottom' : '',
      ui.hudAlign === 'left' ? 'naija-hud-left' : ui.hudAlign === 'right' ? 'naija-hud-right' : '',
    ].filter(Boolean).join(' ');
    const hud = el('div', hudCls);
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

    const companionPos = ui.companionPosition ?? 'bottom';
    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'rewarded');
    const companionBar =
      companionPos !== 'hidden' && cardCopy
        ? buildCompanionBar(cardCopy, Boolean(this.test || this.clickUrl), () => this.handleClick(), companionPos)
        : null;

    const shell = el('div', companionBar && companionPos === 'bottom' ? 'naija-media-shell naija-media-shell-has-bar' : 'naija-media-shell');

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
        position: ui.endCardPosition ?? 'center',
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
      : this.buildVideo(rewardPill, progressFill, close, onHalfwayUnlocked, openEndCard);

    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.appendChild(hud);
    if (companionBar && companionPos === 'top') overlay.appendChild(companionBar);
    overlay.appendChild(shell);
    if (companionBar && companionPos !== 'top') overlay.appendChild(companionBar);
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

  /** Native Inline rewarded card rendered inside the developer's own container. */
  private async doShowInline(container: HTMLElement, ui: VideoUILayout): Promise<void> {
    const surface = createSurface('inline', 'rewarded', this.theme);
    const layout = ui.inlineLayout ?? 'card';
    const rootCls = [
      'naija-video-inline',
      layout === 'overlay' ? 'naija-video-inline-overlay' : '',
      layout === 'split' ? 'naija-video-inline-split' : '',
      layout === 'compact' ? 'naija-video-inline-compact' : '',
    ].filter(Boolean).join(' ');
    const card = el('article', rootCls);
    card.setAttribute('aria-label', this.test ? 'Test inline rewarded video' : 'Rewarded video ad');

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'rewarded');
    const stage = el('div', 'naija-video-inline-stage');
    stage.style.aspectRatio = ui.aspectRatio ?? '16/9';

    const progressThin = el('div', 'naija-progress-thin');
    const progressFill = el('div', 'naija-progress-thin-fill');
    progressThin.appendChild(progressFill);

    const rewardMs = this.targetRewardMs();
    const rewardPill = el('button', 'naija-video-inline-close');
    rewardPill.type = 'button';
    rewardPill.disabled = true;
    rewardPill.textContent = `Reward in ${Math.max(1, Math.ceil(rewardMs / 1000))}s`;

    const closeBtn = el('button', 'naija-video-inline-close');
    closeBtn.type = 'button';
    closeBtn.disabled = true;
    closeBtn.setAttribute('aria-disabled', 'true');
    closeBtn.textContent = 'Claim & continue';
    closeBtn.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    const onEnd = (): void => {
      this.canDismiss = true;
      closeBtn.disabled = false;
      closeBtn.removeAttribute('aria-disabled');
      this.video?.pause();
      if (this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
      rewardPill.textContent = this.rewardDecision?.status === 'confirmed' ? 'Reward earned ✓' : 'Finished';
    };

    const onHalfway = (outcome: RewardOutcome): void => {
      this.rewardDecision = outcome;
      this.canDismiss = true;
      closeBtn.disabled = false;
      closeBtn.removeAttribute('aria-disabled');
      if (outcome.status === 'confirmed') {
        rewardPill.className = 'naija-native-cta';
        rewardPill.disabled = false;
        rewardPill.textContent = 'Claim reward ✓';
        rewardPill.onclick = () => this.finish(outcome);
      } else {
        rewardPill.textContent = 'Reward unavailable';
      }
    };

    const { content, paintTarget } = this.test
      ? this.buildTestPlayer(rewardPill, progressFill, onHalfway, onEnd)
      : this.buildVideo(rewardPill, progressFill, closeBtn, onHalfway, onEnd);

    stage.append(content, progressThin);

    const badge = el('span', 'naija-badge-inline');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';

    if (layout === 'overlay') {
      const hud = el('div', ui.hudPosition === 'bottom' ? 'naija-hud-top naija-hud-bottom' : 'naija-hud-top');
      const left = el('div', 'naija-hud-group');
      const right = el('div', 'naija-hud-group');
      left.append(badge, rewardPill);
      right.appendChild(closeBtn);
      hud.append(left, right);
      stage.appendChild(hud);
      if (cardCopy && ui.companionPosition !== 'hidden') {
        stage.appendChild(
          buildCompanionBar(cardCopy, Boolean(this.test || this.clickUrl), () => this.handleClick(), ui.companionPosition ?? 'bottom'),
        );
      }
      card.appendChild(stage);
    } else {
      const body = el('div', 'naija-video-inline-body');
      const head = el('div', 'naija-video-inline-head');
      const brand = el('div', 'naija-native-brand');
      if (cardCopy?.iconUrl) {
        const icon = document.createElement('img');
        icon.className = 'naija-native-icon';
        icon.src = cardCopy.iconUrl;
        icon.alt = '';
        icon.referrerPolicy = 'no-referrer';
        brand.appendChild(icon);
      }
      const brandName = el('span', 'naija-native-brand-name');
      brandName.textContent = cardCopy?.brandName ?? 'Sponsored';
      brand.appendChild(brandName);
      head.append(brand, badge);

      const title = el('h3', 'naija-native-title');
      title.textContent = cardCopy?.headline ?? 'Sponsored offer';
      const about = el('p', 'naija-native-body');
      about.textContent = cardCopy?.about ?? '';

      const actions = el('div', 'naija-video-inline-actions');
      actions.appendChild(rewardPill);
      if (this.test || this.clickUrl) {
        const cta = el('button', 'naija-video-inline-close');
        cta.type = 'button';
        cta.textContent = `${cardCopy?.ctaLabel ?? 'Visit'} ↗`;
        cta.addEventListener('click', () => this.handleClick());
        actions.appendChild(cta);
      }

      if (layout === 'card') {
        body.append(title, about, actions);
        card.append(head, stage, body);
      } else {
        body.append(head, title, ...(layout === 'compact' ? [] : [about]), actions);
        card.append(stage, body);
      }
    }

    surface.root.appendChild(card);
    container.appendChild(surface.host);
    this.host = surface.host;
    if (this.video) this.tryPlay(stage, this.video, closeBtn);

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
    video.muted = false;
    video.volume = 1;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = 'auto';
    video.tabIndex = this.clickUrl ? 0 : -1;
    if (this.clickUrl) video.setAttribute('aria-label', 'Open sponsored link');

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

  private tryPlay(hostEl: HTMLElement, video: HTMLVideoElement, close: HTMLButtonElement): void {
    const played = video.play() as Promise<void> | undefined;
    if (played && typeof played.catch === 'function') {
      played.catch(() => this.addPlayButton(hostEl, video, close));
    }
  }

  private addPlayButton(hostEl: HTMLElement, video: HTMLVideoElement, close: HTMLButtonElement): void {
    if (!this.resolveShow || hostEl.querySelector('.naija-play')) return;
    this.canDismiss = true;
    close.disabled = false;
    close.removeAttribute('aria-disabled');
    const play = el('button', 'naija-play');
    play.type = 'button';
    play.textContent = 'Play ad';
    play.addEventListener('click', () => {
      video.muted = false;
      video.volume = 1;
      void video.play().then(() => play.remove()).catch(() => {});
    });
    hostEl.appendChild(play);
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
