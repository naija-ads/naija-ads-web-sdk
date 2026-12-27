/**
 * Full-viewport interstitials shown only at publisher-chosen natural breaks
 * (ADR 0014, ADR 0022, ADR 0028):
 *  - Video interstitials include a 5-second countdown before "Skip Ad" unlocks,
 *    a blurred ambient backdrop, a bottom Companion Overlay Bar, and a post-video
 *    End Card with CTA + Continue.
 *  - Static image interstitials remain immediately closeable.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { activateModal, createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import { appendAmbientBackdrop, buildCompanionBar, buildEndCard, resolveVideoCardCopy } from './videoCard';

export interface InterstitialOutcome {
  status: 'dismissed' | 'failed';
  reason?: string;
  impressionId: string;
  test: boolean;
}

export interface InterstitialOptions {
  /** Override skip delay in ms for video interstitials (defaults to server skip_after_ms or 5000ms). */
  skipAfterMs?: number;
  /** Show the post-video End Card when a video interstitial finishes. Default true. */
  showEndCard?: boolean;
  /** Optional theme tokens applied to End Card & CTA accent. */
  theme?: AdTheme;
}

const DEFAULT_VIDEO_SKIP_MS = 5_000;

export class InterstitialAd extends BaseAd {
  private host: HTMLElement | null = null;
  private video: HTMLVideoElement | null = null;
  private skipTimer: ReturnType<typeof setInterval> | null = null;
  private restoreModal: (() => void) | null = null;
  private pending: Promise<InterstitialOutcome> | null = null;
  private resolveShow: ((outcome: InterstitialOutcome) => void) | null = null;
  private readonly options: InterstitialOptions;
  private startedSent = false;
  private completedSent = false;
  private canDismiss = true;
  private endCardVisible = false;

  constructor(deps: AdDeps, placementId: string, options: InterstitialOptions = {}) {
    super(deps, placementId);
    this.options = options;
  }

  /** Returns true when this preloaded ad is fresh and ready to call show() immediately. */
  isReady(): boolean {
    if (this.destroyed || this.pending !== null) return false;
    if (this.expiresAt !== null && Date.now() >= this.expiresAt) return false;
    return true;
  }

  /** Shows once and resolves when dismissed or a creative fails. */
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
    const isVideo = !this.test && this.creative?.kind === 'video';
    const skipMs = this.resolvedSkipMs(isVideo);
    this.canDismiss = skipMs === 0;

    const surface = createSurface('overlay', 'interstitial', this.options.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test interstitial advertisement' : 'Sponsored interstitial advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl ?? (this.creative?.kind === 'image' ? this.creative.url : undefined));

    const hud = el('div', 'naija-hud-top');
    const leftGroup = el('div', 'naija-hud-group');
    const rightGroup = el('div', 'naija-hud-group');

    const badge = el('span', 'naija-pill');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';
    leftGroup.appendChild(badge);

    const close = el('button', 'naija-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close ad');
    close.textContent = '×';
    close.disabled = !this.canDismiss;
    if (!this.canDismiss) close.setAttribute('aria-disabled', 'true');
    close.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    let skipBtn: HTMLButtonElement | null = null;
    if (isVideo && skipMs > 0) {
      skipBtn = el('button', 'naija-skip-btn');
      skipBtn.type = 'button';
      skipBtn.disabled = true;
      skipBtn.textContent = `Skip in ${Math.ceil(skipMs / 1000)}s`;
      skipBtn.addEventListener('click', () => {
        if (!this.canDismiss) return;
        this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
      });
      leftGroup.appendChild(skipBtn);
    }

    const unlockSkip = (): void => {
      this.canDismiss = true;
      close.disabled = false;
      close.removeAttribute('aria-disabled');
      if (this.skipTimer !== null) {
        clearInterval(this.skipTimer);
        this.skipTimer = null;
      }
      if (skipBtn) {
        skipBtn.disabled = false;
        skipBtn.textContent = 'Skip Ad ▸';
      }
    };

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'interstitial');
    const companionBar = cardCopy && (isVideo || this.creative?.videoCard)
      ? buildCompanionBar(cardCopy, Boolean(this.test || this.clickUrl), () => this.handleClick())
      : null;

    const progressThin = isVideo ? el('div', 'naija-progress-thin') : null;
    const progressFill = isVideo ? el('div', 'naija-progress-thin-fill') : null;
    if (progressThin && progressFill) progressThin.appendChild(progressFill);

    const shell = el('div', companionBar ? 'naija-media-shell naija-media-shell-has-bar' : 'naija-media-shell');

    const openEndCard = (): void => {
      unlockSkip();
      if (this.destroyed || this.endCardVisible) return;
      if (this.options.showEndCard === false || !cardCopy) return;
      this.endCardVisible = true;
      this.video?.pause();
      shell.remove();
      companionBar?.remove();
      progressThin?.remove();
      skipBtn?.remove();

      const endCard = buildEndCard({
        copy: cardCopy,
        badgeText: this.test ? 'Test ad' : 'Sponsored',
        doneLabel: 'Continue',
        canClick: Boolean(this.test || this.clickUrl),
        onCtaClick: () => this.handleClick(),
        onDone: () => this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test }),
      });
      overlay.appendChild(endCard);
      endCard.querySelector<HTMLButtonElement>('.naija-endcard-done')?.focus();
    };

    const { content, paintTarget, creativeKind } = this.buildContent(rightGroup, progressFill, openEndCard);
    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.append(hud, shell);
    if (companionBar) overlay.appendChild(companionBar);
    if (progressThin) overlay.appendChild(progressThin);

    surface.root.appendChild(overlay);
    document.body.appendChild(surface.host);
    this.host = surface.host;
    this.restoreModal = activateModal(surface, this.canDismiss ? close : overlay, () => {
      if (!this.canDismiss) return;
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    if (isVideo && skipMs > 0) {
      const startedAt = Date.now();
      this.skipTimer = setInterval(() => {
        const remaining = Math.max(0, skipMs - (Date.now() - startedAt));
        if (remaining <= 0) {
          unlockSkip();
        } else if (skipBtn) {
          skipBtn.textContent = `Skip in ${Math.ceil(remaining / 1000)}s`;
        }
      }, 200);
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
    this.video?.pause();
    this.video = null;
    this.restoreModal?.();
    this.restoreModal = null;
    this.host?.remove();
    this.host = null;
    this.onDestroy?.();
  }

  private buildContent(
    rightGroup: HTMLElement,
    progressFill: HTMLElement | null,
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
      const video = this.buildVideo(rightGroup, progressFill, onEndCard);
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
    rightGroup: HTMLElement,
    progressFill: HTMLElement | null,
    onEndCard: () => void,
  ): HTMLVideoElement {
    const video = document.createElement('video');
    video.className = 'naija-media';
    video.src = this.creative?.url ?? '';
    if (this.creative?.posterUrl) video.poster = this.creative.posterUrl;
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

    const totalMs = this.creative?.durationMs ?? 15_000;
    video.addEventListener('timeupdate', () => {
      if (!progressFill) return;
      const durMs = Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 1000 : totalMs;
      progressFill.style.width = `${Math.min(100, ((video.currentTime * 1000) / Math.max(1, durMs)) * 100)}%`;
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

  private tryPlay(overlay: HTMLElement, video: HTMLVideoElement, onBlocked: () => void): void {
    const played = video.play() as Promise<void> | undefined;
    if (played && typeof played.catch === 'function') {
      played.catch(() => {
        onBlocked();
        this.addPlayButton(overlay, video);
      });
    }
  }

  private addPlayButton(overlay: HTMLElement, video: HTMLVideoElement): void {
    if (!this.resolveShow || overlay.querySelector('.naija-play')) return;
    const play = el('button', 'naija-play');
    play.type = 'button';
    play.textContent = 'Play ad';
    play.addEventListener('click', () => {
      void video.play().then(() => play.remove()).catch(() => {});
    });
    overlay.appendChild(play);
    play.focus();
  }
}
