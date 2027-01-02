/**
 * Rewarded video (ADR 0010, ADR 0028, v0.6):
 *  - True 100vw × 100dvh edge-to-edge full-screen video stage.
 *  - YouTube In-Stream (landscape/desktop) & Google AdMob (portrait) presets
 *    via `ui.preset?: 'auto' | 'youtube' | 'admob' | 'minimal'`.
 *  - Sound plays automatically ON (no mute toggle); close stays hidden behind
 *    an AdMob-style SVG radial countdown ring during the first 50% of duration,
 *    unlocking server-verified Claim + End Card halfway through playback.
 *  - Auto-pauses when the browser tab is hidden and preserves all PR #29 stall
 *    / pause recovery and error-survival guarantees.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { isNaijaAdsError, NaijaAdsError } from './errors';
import { createRadialCountdown, formatClock, svgIcon } from './icons';
import type { RadialRingHandle } from './icons';
import type { InterstitialInternalHooks, VideoAssetSnapshot } from './interstitial';
import { activateModal, createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { VideoUILayout } from './types';
import {
  appendAmbientBackdrop,
  buildCompanionBar,
  buildEndCard,
  resolveVideoCardCopy,
  resolveVideoChrome,
} from './videoCard';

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
  /** Optional theme tokens applied to full-screen native sponsor overlay, End Card, and CTA accent. */
  theme?: AdTheme;
  /** Full-screen native UI preset ('auto' | 'youtube' | 'admob' | 'minimal') & element positioning. */
  ui?: VideoUILayout;
  /** Fired right when the full-screen modal opens (pause game loop / mute background audio). */
  onShow?: () => void;
  /** Fired right when the full-screen modal closes (resume game loop / background audio). */
  onDismiss?: () => void;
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
  private playButton: HTMLButtonElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private readonly testVideoDurationMs: number;
  private readonly showEndCard: boolean;
  private readonly theme?: AdTheme;
  private readonly ui: VideoUILayout;
  private readonly onShowCallback?: () => void;
  private readonly onDismissCallback?: () => void;
  private readonly hooks: InterstitialInternalHooks;
  private startedSent = false;
  private completionRequested = false;
  private rewardDecision: RewardOutcome | null = null;
  private canDismiss = false;
  private endCardVisible = false;
  private overlayOpened = false;
  private autoPausedByVisibility = false;

  constructor(
    deps: AdDeps,
    placementId: string,
    options: RewardedOptions = {},
    hooks: InterstitialInternalHooks = {},
  ) {
    super(deps, placementId);
    const configured = options.testVideoDurationMs ?? DEFAULT_TEST_DURATION_MS;
    const requested = Number.isFinite(configured) ? configured : DEFAULT_TEST_DURATION_MS;
    this.testVideoDurationMs = Math.min(MAX_TEST_DURATION_MS, Math.max(MIN_TEST_DURATION_MS, requested));
    this.showEndCard = options.showEndCard !== false;
    this.theme = options.theme;
    this.ui = options.ui ?? {};
    this.onShowCallback = options.onShow;
    this.onDismissCallback = options.onDismiss;
    this.hooks = hooks;
  }

  /** Read-only snapshot of the served rewarded video & companion offer metadata. */
  get assets(): VideoAssetSnapshot {
    const copy = resolveVideoCardCopy(this.creative, this.test, 'rewarded', this.clickUrl);
    return {
      brandName: copy?.brandName ?? 'Advertiser',
      headline: copy?.headline ?? 'Sponsored',
      about: copy?.about ?? '',
      ctaLabel: copy?.ctaLabel ?? 'Visit',
      domain: copy?.domain,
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
    const chrome = resolveVideoChrome(this.ui);
    const surface = createSurface('overlay', 'rewarded', this.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.dataset.preset = chrome.preset;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test rewarded advertisement' : 'Rewarded advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl);

    const hudCls = [
      'naija-hud-top',
      chrome.hudPosition === 'bottom' ? 'naija-hud-bottom' : '',
      chrome.hudAlign === 'left' ? 'naija-hud-left' : chrome.hudAlign === 'right' ? 'naija-hud-right' : '',
    ].filter(Boolean).join(' ');
    const hud = el('div', hudCls);
    const leftGroup = el('div', 'naija-hud-group');
    const rightGroup = el('div', 'naija-hud-group');

    const totalInitialMs = this.test ? this.testVideoDurationMs : (this.creative?.durationMs ?? 30_000);
    const baseBadgeText = this.test ? 'Test ad' : 'Sponsored';
    const badge = el('span', 'naija-pill');
    const badgeDot = el('span', 'naija-pill-dot');
    const badgeLabel = document.createElement('span');
    badgeLabel.textContent = `${baseBadgeText} · ${formatClock(totalInitialMs / 1000)}`;
    badge.append(badgeDot, badgeLabel);
    leftGroup.appendChild(badge);

    const rewardMs = this.targetRewardMs();
    const rewardPill = el('button', 'naija-pill');
    rewardPill.type = 'button';
    rewardPill.disabled = true;
    rewardPill.textContent = `Reward in ${Math.max(1, Math.ceil(rewardMs / 1000))}s`;

    let radial: RadialRingHandle | null = createRadialCountdown(Math.max(1, Math.ceil(rewardMs / 1000)));
    let claimDock: HTMLElement | null = null;
    if (chrome.bottomRightSkipDock) {
      claimDock = el('div', 'naija-skip-dock');
      claimDock.appendChild(rewardPill);
      rightGroup.appendChild(radial.root);
    } else {
      rightGroup.append(rewardPill, radial.root);
    }

    const close = el('button', 'naija-close');
    close.type = 'button';
    close.disabled = true;
    close.setAttribute('aria-disabled', 'true');
    close.setAttribute('aria-label', 'Close ad (unlocks halfway through video)');
    close.appendChild(svgIcon('close', 18));
    close.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    const progressThin = el('div', 'naija-progress-thin');
    const progressFill = el('div', 'naija-progress-thin-fill');
    const halfwayPct = Math.min(95, Math.max(10, Math.round((rewardMs / Math.max(1, totalInitialMs)) * 100)));
    const marker = el('span', 'naija-progress-marker');
    marker.style.left = `${halfwayPct}%`;
    progressThin.append(progressFill, marker);

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'rewarded', this.clickUrl);
    const companionBar =
      chrome.companionPosition !== 'hidden' && cardCopy
        ? buildCompanionBar(
            cardCopy,
            Boolean(this.test || this.clickUrl),
            () => this.handleClick(),
            chrome.companionPosition,
            chrome.companionLayout,
            Boolean(this.theme),
          )
        : null;

    const shell = el('div', 'naija-media-shell');

    const hideRadial = (): void => {
      radial?.root.remove();
      radial = null;
    };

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
      hideRadial();
      badgeLabel.textContent = baseBadgeText;
      shell.remove();
      companionBar?.remove();
      claimDock?.remove();
      progressThin.remove();
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      close.setAttribute('aria-label', 'Close ad');

      rewardPill.className = 'naija-pill naija-pill-accent';
      rewardPill.disabled = true;
      rewardPill.textContent = '';
      const earnedText = document.createElement('span');
      earnedText.textContent = decision?.status === 'confirmed' ? 'Reward earned' : 'Finished';
      rewardPill.append(earnedText, ...(decision?.status === 'confirmed' ? [svgIcon('check', 14)] : []));
      if (claimDock && !rewardPill.isConnected) rightGroup.insertBefore(rewardPill, close);

      const endCard = buildEndCard({
        copy: cardCopy,
        badgeText: baseBadgeText,
        doneLabel: decision?.status === 'confirmed' ? 'Claim & continue' : 'Continue',
        canClick: Boolean(this.test || this.clickUrl),
        position: chrome.endCardPosition,
        onCtaClick: () => this.handleClick(),
        onDone: () => this.finish(decision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test }),
      });
      overlay.appendChild(endCard);
      const doneBtn = endCard.querySelector<HTMLButtonElement>('.naija-endcard-done');
      doneBtn?.focus();
    };

    const onHalfwayUnlocked = (outcome: RewardOutcome): void => {
      this.rewardDecision = outcome;
      hideRadial();
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      close.setAttribute('aria-label', 'Close ad and claim reward');
      if (outcome.status === 'confirmed') {
        rewardPill.className = 'naija-claim-btn';
        rewardPill.disabled = false;
        rewardPill.textContent = '';
        const claimLabel = document.createElement('span');
        claimLabel.textContent = 'Claim reward';
        rewardPill.append(claimLabel, svgIcon('check', 15));
        rewardPill.setAttribute('aria-label', 'Claim reward now');
        rewardPill.onclick = () => openEndCard();
      } else {
        rewardPill.textContent = 'Reward unavailable';
      }
    };

    const updateProgressHud = (curMs: number, durMs: number): void => {
      badgeLabel.textContent = `${baseBadgeText} · ${formatClock(Math.max(0, (durMs - curMs) / 1000))}`;
      if (!this.completionRequested && radial) {
        const rem = Math.max(0, rewardMs - curMs);
        radial.update(curMs / Math.max(1, rewardMs), Math.ceil(rem / 1000));
      }
    };

    const { content, paintTarget } = this.test
      ? this.buildTestPlayer(rewardPill, progressFill, updateProgressHud, onHalfwayUnlocked, openEndCard)
      : this.buildVideo(overlay, rewardPill, progressFill, close, hideRadial, updateProgressHud, onHalfwayUnlocked, openEndCard);

    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.appendChild(shell);
    overlay.appendChild(hud);
    if (companionBar) overlay.appendChild(companionBar);
    if (claimDock) overlay.appendChild(claimDock);
    overlay.appendChild(progressThin);

    surface.root.appendChild(overlay);
    document.body.appendChild(surface.host);
    this.host = surface.host;
    this.notifyOverlayOpened();

    this.restoreModal = activateModal(surface, close, () => {
      if (!this.canDismiss) return;
      this.finish(this.rewardDecision ?? { status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (this.destroyed || this.endCardVisible) return;
        const v = this.video;
        if (!v) return;
        if (document.visibilityState === 'hidden' || document.hidden) {
          if (!v.paused && !v.ended) {
            this.autoPausedByVisibility = true;
            v.pause();
          }
        } else if (this.autoPausedByVisibility) {
          this.autoPausedByVisibility = false;
          void v.play().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    if (this.video) this.tryPlay(overlay, this.video, close, hideRadial);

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

  private notifyOverlayOpened(): void {
    if (this.overlayOpened) return;
    this.overlayOpened = true;
    try { this.onShowCallback?.(); } catch {}
    try { this.hooks.onOverlayOpen?.(); } catch {}
    this.emit('opened', { impressionId: this.impressionId, format: 'rewarded' });
  }

  private notifyOverlayClosed(): void {
    if (!this.overlayOpened) return;
    this.overlayOpened = false;
    try { this.onDismissCallback?.(); } catch {}
    try { this.hooks.onOverlayClose?.(); } catch {}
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
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = null;
    this.video?.pause();
    this.video = null;
    this.restoreModal?.();
    this.restoreModal = null;
    this.host?.remove();
    this.host = null;
    this.notifyOverlayClosed();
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
    overlay: HTMLElement,
    rewardPill: HTMLButtonElement,
    progressFill: HTMLElement,
    close: HTMLButtonElement,
    hideRadial: () => void,
    onProgressHud: (curMs: number, durMs: number) => void,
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
      this.playButton?.remove();
      this.playButton = null;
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
      onProgressHud(curMs, durMs);
      if (!this.completionRequested) {
        const remaining = Math.max(0, rewardMs - curMs);
        if (remaining <= 0) {
          void triggerReward(false);
        } else {
          rewardPill.textContent = `Reward in ${Math.ceil(remaining / 1000)}s`;
        }
      }
    });

    video.addEventListener('pause', () => {
      this.viewabilityStateChanged();
      // Browsers pause video when the user visits the advertiser or switches
      // apps. Offer resume and exit so the locked overlay never traps them.
      if (!video.ended && !this.endCardVisible && !this.autoPausedByVisibility) {
        this.addPlayButton(overlay, video, close, hideRadial);
      }
    });
    video.addEventListener('waiting', () => this.unlockClose(close, hideRadial));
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
      // A reward the server already confirmed survives a later playback failure.
      this.finish(this.rewardDecision ?? { status: 'rejected', reason: 'video_error', impressionId: this.impressionId, test: this.test });
    });
    this.video = video;
    return { content: video, paintTarget: video };
  }

  private tryPlay(
    hostEl: HTMLElement,
    video: HTMLVideoElement,
    close: HTMLButtonElement,
    hideRadial: () => void,
  ): void {
    const played = video.play() as Promise<void> | undefined;
    if (played && typeof played.catch === 'function') {
      played.catch(() => this.addPlayButton(hostEl, video, close, hideRadial));
    }
  }

  private unlockClose(close: HTMLButtonElement, hideRadial: () => void): void {
    hideRadial();
    this.canDismiss = true;
    close.disabled = false;
    close.removeAttribute('aria-disabled');
  }

  private addPlayButton(
    hostEl: HTMLElement,
    video: HTMLVideoElement,
    close: HTMLButtonElement,
    hideRadial: () => void,
  ): void {
    if (!this.resolveShow || this.playButton) return;
    this.unlockClose(close, hideRadial);
    const play = el('button', 'naija-play');
    play.type = 'button';
    const label = document.createElement('span');
    label.textContent = 'Play ad';
    play.append(svgIcon('play', 16), label);
    play.addEventListener('click', () => {
      video.muted = false;
      video.volume = 1;
      void video.play().catch(() => {});
    });
    this.playButton = play;
    hostEl.appendChild(play);
    play.focus();
  }

  private buildTestPlayer(
    rewardPill: HTMLButtonElement,
    progressFill: HTMLElement,
    onProgressHud: (curMs: number, durMs: number) => void,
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
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        elapsed += TICK_MS;
        progressFill.style.width = `${Math.min(100, (elapsed / this.testVideoDurationMs) * 100)}%`;
        onProgressHud(elapsed, this.testVideoDurationMs);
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
