/**
 * Interstitial ads (ADR 0014, ADR 0022, ADR 0028, v0.6):
 *  - True 100vw × 100dvh edge-to-edge full-screen video & display stage.
 *  - YouTube In-Stream (landscape/desktop) & Google AdMob (portrait) presets
 *    via `ui.preset?: 'auto' | 'youtube' | 'admob' | 'minimal'`, plus full
 *    backwards-compatible HUD / companion / End Card overrides.
 *  - Sound plays automatically ON (no mute toggle); 5-second skip countdown
 *    is driven by actual unpaused playback time, auto-pauses when the browser
 *    tab is hidden, shows an SVG radial countdown ring instead of a dead `×`
 *    button while locked, and transitions smoothly to the post-video End Card.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { createRadialCountdown, formatClock, svgIcon } from './icons';
import type { RadialRingHandle } from './icons';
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

export interface InterstitialOutcome {
  status: 'dismissed' | 'failed';
  reason?: string;
  impressionId: string;
  test: boolean;
}

export interface VideoAssetSnapshot {
  brandName: string;
  headline: string;
  about: string;
  ctaLabel: string;
  domain?: string;
  mediaUrl?: string;
  posterUrl?: string;
  iconUrl?: string;
  durationMs?: number;
  clickUrl: string | null;
  test: boolean;
}

export interface InterstitialOptions {
  /** Override skip delay in ms for video interstitials (defaults to server skip_after_ms or 5000ms). */
  skipAfterMs?: number;
  /** Show the post-video End Card when a video interstitial finishes. Default true. */
  showEndCard?: boolean;
  /** Design-token theme applied to full-screen native sponsor overlay, End Card, and CTA accent. */
  theme?: AdTheme;
  /** Full-screen native UI preset ('auto' | 'youtube' | 'admob' | 'minimal') & element positioning. */
  ui?: VideoUILayout;
  /** Fired right when the full-screen modal opens (pause game loop / mute background audio). */
  onShow?: () => void;
  /** Fired right when the full-screen modal closes (resume game loop / background audio). */
  onDismiss?: () => void;
}

export interface InterstitialInternalHooks {
  onOverlayOpen?: () => void;
  onOverlayClose?: () => void;
}

const DEFAULT_VIDEO_SKIP_MS = 5_000;

export class InterstitialAd extends BaseAd {
  private host: HTMLElement | null = null;
  private video: HTMLVideoElement | null = null;
  private skipTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private restoreModal: (() => void) | null = null;
  private pending: Promise<InterstitialOutcome> | null = null;
  private resolveShow: ((outcome: InterstitialOutcome) => void) | null = null;
  private readonly options: InterstitialOptions;
  private readonly hooks: InterstitialInternalHooks;
  private startedSent = false;
  private completedSent = false;
  private canDismiss = true;
  private endCardVisible = false;
  private overlayOpened = false;
  private autoPausedByVisibility = false;

  constructor(
    deps: AdDeps,
    placementId: string,
    options: InterstitialOptions = {},
    hooks: InterstitialInternalHooks = {},
  ) {
    super(deps, placementId);
    this.options = options;
    this.hooks = hooks;
  }

  /** Read-only snapshot of the served video/interstitial creative & companion metadata. */
  get assets(): VideoAssetSnapshot {
    const copy = resolveVideoCardCopy(this.creative, this.test, 'interstitial', this.clickUrl);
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

  /** Shows once as a full-screen overlay and resolves when dismissed or failed. */
  show(): Promise<InterstitialOutcome> {
    if (this.pending) return this.pending;
    if (this.destroyed) {
      return Promise.reject(new NaijaAdsError('destroyed', 'This interstitial was destroyed. Load a new one.'));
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
      this.finish({ status: 'failed', reason: 'creative_failed', impressionId: this.impressionId, test: this.test });
    });
    return this.pending;
  }

  destroy(): void {
    if (this.resolveShow) {
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
      return;
    }
    this.cleanup();
  }

  private resolvedSkipMs(isVideo: boolean): number {
    if (!isVideo) return 0;
    const raw = this.options.skipAfterMs ?? this.creative?.skipAfterMs ?? DEFAULT_VIDEO_SKIP_MS;
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(15_000, Math.round(raw));
  }

  private async doShow(): Promise<void> {
    const chrome = resolveVideoChrome(this.options.ui);
    const isVideo = !this.test && this.creative?.kind === 'video';
    const skipMs = this.resolvedSkipMs(isVideo);
    this.canDismiss = skipMs === 0;

    const surface = createSurface('overlay', 'interstitial', this.options.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.dataset.preset = chrome.preset;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test interstitial advertisement' : 'Sponsored interstitial advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl ?? (this.creative?.kind === 'image' ? this.creative.url : undefined));

    const hudCls = [
      'naija-hud-top',
      chrome.hudPosition === 'bottom' ? 'naija-hud-bottom' : '',
      chrome.hudAlign === 'left' ? 'naija-hud-left' : chrome.hudAlign === 'right' ? 'naija-hud-right' : '',
    ].filter(Boolean).join(' ');
    const hud = el('div', hudCls);
    const leftGroup = el('div', 'naija-hud-group');
    const rightGroup = el('div', 'naija-hud-group');

    const badge = el('span', 'naija-pill');
    const badgeDot = el('span', 'naija-pill-dot');
    const badgeLabel = document.createElement('span');
    const baseBadgeText = this.test ? 'Test ad' : 'Sponsored';
    badgeLabel.textContent = isVideo && this.creative?.durationMs
      ? `${baseBadgeText} · ${formatClock(this.creative.durationMs / 1000)}`
      : baseBadgeText;
    badge.append(badgeDot, badgeLabel);
    leftGroup.appendChild(badge);

    let radial: RadialRingHandle | null = null;
    if (isVideo && skipMs > 0) {
      radial = createRadialCountdown(Math.ceil(skipMs / 1000));
      rightGroup.appendChild(radial.root);
    }

    const close = el('button', 'naija-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close ad');
    close.appendChild(svgIcon('close', 18));
    close.disabled = !this.canDismiss;
    if (!this.canDismiss) close.setAttribute('aria-disabled', 'true');
    close.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    let skipBtn: HTMLButtonElement | null = null;
    let skipDock: HTMLElement | null = null;
    if (isVideo && skipMs > 0) {
      skipBtn = el('button', 'naija-skip-btn');
      skipBtn.type = 'button';
      skipBtn.disabled = true;
      skipBtn.textContent = `Skip in ${Math.ceil(skipMs / 1000)}s`;
      skipBtn.addEventListener('click', () => {
        if (!this.canDismiss) return;
        this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
      });
      if (chrome.bottomRightSkipDock) {
        skipDock = el('div', 'naija-skip-dock');
        skipDock.appendChild(skipBtn);
      } else {
        rightGroup.appendChild(skipBtn);
      }
    }

    const unlockSkip = (): void => {
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      radial?.root.remove();
      radial = null;
      if (this.skipTimer !== null) {
        clearInterval(this.skipTimer);
        this.skipTimer = null;
      }
      if (skipBtn) {
        skipBtn.disabled = false;
        skipBtn.textContent = '';
        const text = document.createElement('span');
        text.textContent = 'Skip Ad';
        skipBtn.append(text, svgIcon('skip', 15));
      }
    };

    const updateCountdownUi = (playedMs: number, totalMs: number): void => {
      const remTotalSec = Math.max(0, (totalMs - playedMs) / 1000);
      badgeLabel.textContent = `${baseBadgeText} · ${formatClock(remTotalSec)}`;
      if (!this.canDismiss && skipMs > 0) {
        const remaining = Math.max(0, skipMs - playedMs);
        if (remaining <= 0) {
          unlockSkip();
        } else {
          const secsLeft = Math.ceil(remaining / 1000);
          radial?.update(playedMs / skipMs, secsLeft);
          if (skipBtn) skipBtn.textContent = `Skip in ${secsLeft}s`;
        }
      }
    };

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'interstitial', this.clickUrl);
    const companionBar =
      chrome.companionPosition !== 'hidden' && cardCopy && (isVideo || this.creative?.videoCard)
        ? buildCompanionBar(
            cardCopy,
            Boolean(this.test || this.clickUrl),
            () => this.handleClick(),
            chrome.companionPosition,
            chrome.companionLayout,
            Boolean(this.options.theme),
          )
        : null;

    const progressThin = isVideo ? el('div', 'naija-progress-thin') : null;
    const progressFill = isVideo ? el('div', 'naija-progress-thin-fill') : null;
    if (progressThin && progressFill) progressThin.appendChild(progressFill);

    const shell = el('div', 'naija-media-shell');

    const openEndCard = (): void => {
      unlockSkip();
      badgeLabel.textContent = baseBadgeText;
      if (this.destroyed || this.endCardVisible) return;
      if (this.options.showEndCard === false || !cardCopy) return;
      this.endCardVisible = true;
      this.video?.pause();
      shell.remove();
      companionBar?.remove();
      progressThin?.remove();
      skipDock?.remove();
      skipBtn?.remove();

      const endCard = buildEndCard({
        copy: cardCopy,
        badgeText: baseBadgeText,
        doneLabel: 'Continue',
        canClick: Boolean(this.test || this.clickUrl),
        position: chrome.endCardPosition,
        onCtaClick: () => this.handleClick(),
        onDone: () => this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test }),
      });
      overlay.appendChild(endCard);
      endCard.querySelector<HTMLButtonElement>('.naija-endcard-done')?.focus();
    };

    const { content, paintTarget, creativeKind } = this.buildContent(
      progressFill,
      updateCountdownUi,
      openEndCard,
    );
    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.appendChild(shell);
    overlay.appendChild(hud);
    if (companionBar) overlay.appendChild(companionBar);
    if (skipDock) overlay.appendChild(skipDock);
    if (progressThin) overlay.appendChild(progressThin);

    surface.root.appendChild(overlay);
    document.body.appendChild(surface.host);
    this.host = surface.host;
    this.notifyOverlayOpened();

    this.restoreModal = activateModal(surface, this.canDismiss ? close : overlay, () => {
      if (!this.canDismiss) return;
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    // Playback-driven fallback ticker: advances ONLY when the tab is visible and video is actively playing.
    if (isVideo && skipMs > 0) {
      let playedFallbackMs = 0;
      this.skipTimer = setInterval(() => {
        if (typeof document !== 'undefined' && (document.visibilityState === 'hidden' || document.hidden)) return;
        const v = this.video;
        if (!v) return;
        const durMs = Number.isFinite(v.duration) && v.duration > 0
          ? v.duration * 1000
          : (this.creative?.durationMs ?? 15_000);
        if (v.currentTime > 0) {
          updateCountdownUi(v.currentTime * 1000, durMs);
        } else if (!v.paused && !v.ended && this.startedSent) {
          playedFallbackMs += 200;
          updateCountdownUi(playedFallbackMs, durMs);
        }
      }, 200);
    }

    // Auto-pause video when user switches tabs (AdMob / IMA standard).
    if (this.video && typeof document !== 'undefined') {
      const v = this.video;
      this.visibilityHandler = () => {
        if (this.destroyed || this.endCardVisible) return;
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

    if (this.video) this.tryPlay(overlay, this.video, unlockSkip);

    try {
      await waitForPaint(paintTarget);
      await this.sendImpression();
      this.startViewability(
        surface.host,
        creativeKind,
        this.video ? () => !this.video!.paused && !this.video!.ended : undefined,
        this.video ? () => !this.video!.muted && this.video!.volume > 0 : undefined,
      );
    } catch (err) {
      if (this.resolveShow) {
        this.emit('error', err);
        this.finish({ status: 'failed', reason: 'creative_failed', impressionId: this.impressionId, test: this.test });
      }
    }
  }

  private notifyOverlayOpened(): void {
    if (this.overlayOpened) return;
    this.overlayOpened = true;
    try { this.options.onShow?.(); } catch {}
    try { this.hooks.onOverlayOpen?.(); } catch {}
    this.emit('opened', { impressionId: this.impressionId, format: 'interstitial' });
  }

  private notifyOverlayClosed(): void {
    if (!this.overlayOpened) return;
    this.overlayOpened = false;
    try { this.options.onDismiss?.(); } catch {}
    try { this.hooks.onOverlayClose?.(); } catch {}
  }

  private finish(outcome: InterstitialOutcome): void {
    const resolve = this.resolveShow;
    if (!resolve) return;
    this.resolveShow = null;
    this.pending = null;
    this.emit(outcome.status, outcome);
    this.cleanup();
    resolve(outcome);
  }

  private cleanup(): void {
    if (this.destroyed) return;
    this.finishViewability();
    this.abandonImpression();
    this.destroyed = true;
    if (this.skipTimer !== null) clearInterval(this.skipTimer);
    this.skipTimer = null;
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

  private buildContent(
    progressFill: HTMLElement | null,
    onProgress: (playedMs: number, totalMs: number) => void,
    onEndCard: () => void,
  ): { content: HTMLElement; paintTarget: HTMLElement; creativeKind: string } {
    if (this.test) {
      const box = el('button', 'naija-click naija-test naija-test-full');
      box.type = 'button';
      box.setAttribute('aria-label', 'Test sponsored link');
      const title = el('p', 'naija-test-title');
      title.textContent = '9ja Ads';
      const sub = el('p', 'naija-test-sub');
      sub.textContent = 'Test interstitial · press to test click tracking';
      box.append(title, sub);
      box.addEventListener('click', () => this.handleClick());
      return { content: box, paintTarget: box, creativeKind: 'image' };
    }
    if (!this.creative) throw new NaijaAdsError('unknown_error', 'Live fill did not include a creative.');
    if (this.creative.kind === 'video') {
      const video = this.buildVideo(progressFill, onProgress, onEndCard);
      return { content: video, paintTarget: video, creativeKind: 'video' };
    }
    if (this.creative.kind !== 'image') {
      throw new NaijaAdsError('unknown_error', 'Interstitial creative must be an image or video.');
    }
    const click = el('button', 'naija-click');
    click.type = 'button';
    click.setAttribute('aria-label', this.clickUrl ? 'Open sponsored link' : 'Sponsored image');
    const img = document.createElement('img');
    img.className = 'naija-media';
    img.src = this.creative.url;
    img.alt = 'Sponsored';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    click.appendChild(img);
    if (this.clickUrl) click.addEventListener('click', () => this.handleClick());
    else click.disabled = true;
    return { content: click, paintTarget: img, creativeKind: 'image' };
  }

  private buildVideo(
    progressFill: HTMLElement | null,
    onProgress: (playedMs: number, totalMs: number) => void,
    onEndCard: () => void,
  ): HTMLVideoElement {
    const video = document.createElement('video');
    video.className = 'naija-media';
    video.src = this.creative?.url ?? '';
    if (this.creative?.posterUrl) video.poster = this.creative.posterUrl;
    video.muted = false;
    video.volume = 1;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = 'auto';
    video.tabIndex = this.clickUrl ? 0 : -1;
    if (this.clickUrl) video.setAttribute('aria-label', 'Open sponsored link');

    const totalMs = this.creative?.durationMs ?? 15_000;
    video.addEventListener('timeupdate', () => {
      const durMs = Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 1000 : totalMs;
      const curMs = Math.max(0, video.currentTime * 1000);
      if (progressFill) {
        progressFill.style.width = `${Math.min(100, (curMs / Math.max(1, durMs)) * 100)}%`;
      }
      onProgress(curMs, durMs);
    });

    video.addEventListener('playing', () => {
      this.viewabilityStateChanged();
      if (this.startedSent) return;
      this.startedSent = true;
      void this.sendOrderedEvent('video_started');
    });
    video.addEventListener('pause', () => this.viewabilityStateChanged());
    video.addEventListener('ended', () => {
      if (progressFill) progressFill.style.width = '100%';
      this.viewabilityStateChanged();
      if (!this.completedSent) {
        this.completedSent = true;
        void this.sendOrderedEvent('video_completed');
        this.emit('completed');
      }
      onEndCard();
    });
    video.addEventListener('click', () => this.handleClick());
    video.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.handleClick();
      }
    });
    video.addEventListener('error', () => {
      if (!this.resolveShow) return;
      this.emit('error', new NaijaAdsError('creative_failed', 'The interstitial video failed to load or play.'));
      this.finish({ status: 'failed', reason: 'video_error', impressionId: this.impressionId, test: this.test });
    });
    this.video = video;
    return video;
  }

  private tryPlay(hostEl: HTMLElement, video: HTMLVideoElement, onBlocked: () => void): void {
    const played = video.play() as Promise<void> | undefined;
    if (played && typeof played.catch === 'function') {
      played.catch(() => {
        onBlocked();
        this.addPlayButton(hostEl, video);
      });
    }
  }

  private addPlayButton(hostEl: HTMLElement, video: HTMLVideoElement): void {
    if (!this.resolveShow || hostEl.querySelector('.naija-play')) return;
    const play = el('button', 'naija-play');
    play.type = 'button';
    const label = document.createElement('span');
    label.textContent = 'Play ad';
    play.append(svgIcon('play', 16), label);
    play.addEventListener('click', () => {
      video.muted = false;
      video.volume = 1;
      void video.play().then(() => play.remove()).catch(() => {});
    });
    hostEl.appendChild(play);
    play.focus();
  }
}
