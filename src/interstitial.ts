/**
 * Interstitial ads (ADR 0014, ADR 0022, ADR 0028):
 *  - Full-screen overlay (default) OR Native Inline (`presentation: 'inline'` or passing a `container`).
 *  - Customizable HUD, companion bar, and End Card positioning via `ui?: VideoUILayout`.
 *  - Sound plays automatically ON (no mute toggle); video interstitials enforce a
 *    5-second skip countdown and transition to a post-video End Card with Visit CTA.
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { activateModal, createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { VideoUILayout } from './types';
import { appendAmbientBackdrop, buildCompanionBar, buildEndCard, resolveVideoCardCopy } from './videoCard';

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
  mediaUrl?: string;
  posterUrl?: string;
  iconUrl?: string;
  durationMs?: number;
  clickUrl: string | null;
  test: boolean;
}

export interface InterstitialOptions {
  /** Optional container element: renders the interstitial natively inline when provided or when `ui.presentation === 'inline'`. */
  container?: HTMLElement;
  /** Override skip delay in ms for video interstitials (defaults to server skip_after_ms or 5000ms). */
  skipAfterMs?: number;
  /** Show the post-video End Card when a video interstitial finishes. Default true. */
  showEndCard?: boolean;
  /** Design-token theme applied to native inline surfaces, End Card, and CTA accent. */
  theme?: AdTheme;
  /** Native UI presentation & element positioning (HUD, companion bar, End Card, inline layout). */
  ui?: VideoUILayout;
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

  /** Read-only snapshot of the served video/interstitial creative & companion metadata. */
  get assets(): VideoAssetSnapshot {
    const copy = resolveVideoCardCopy(this.creative, this.test, 'interstitial');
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

  /** Shows once (full-screen by default, or natively inline inside `container`) and resolves when dismissed or failed. */
  show(container?: HTMLElement): Promise<InterstitialOutcome> {
    if (this.pending) return this.pending;
    if (this.destroyed) {
      return Promise.reject(new NaijaAdsError('destroyed', 'This interstitial was destroyed. Load a new one.'));
    }
    try {
      this.assertFresh();
    } catch (err) {
      return Promise.reject(err);
    }
    const target = container ?? this.options.container;
    this.pending = new Promise((resolve) => { this.resolveShow = resolve; });
    void this.doShow(target).catch((err: unknown) => {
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

  private async doShow(inlineContainer?: HTMLElement): Promise<void> {
    const ui = this.options.ui ?? {};
    const isInline = ui.presentation === 'inline' || Boolean(inlineContainer);
    if (isInline && !inlineContainer) {
      throw new NaijaAdsError(
        'invalid_config',
        'Inline video presentation requires a container element (pass container to loadInterstitial() or show(container)).',
      );
    }

    const isVideo = !this.test && this.creative?.kind === 'video';
    const skipMs = this.resolvedSkipMs(isVideo);
    this.canDismiss = skipMs === 0;

    if (isInline && inlineContainer) {
      await this.doShowInline(inlineContainer, isVideo, skipMs, ui);
      return;
    }

    const surface = createSurface('overlay', 'interstitial', this.options.theme);
    const overlay = el('div', 'naija-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', this.test ? 'Test interstitial advertisement' : 'Sponsored interstitial advertisement');

    appendAmbientBackdrop(overlay, this.creative?.posterUrl ?? (this.creative?.kind === 'image' ? this.creative.url : undefined));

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

    const companionPos = ui.companionPosition ?? 'bottom';
    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'interstitial');
    const companionBar =
      companionPos !== 'hidden' && cardCopy && (isVideo || this.creative?.videoCard)
        ? buildCompanionBar(cardCopy, Boolean(this.test || this.clickUrl), () => this.handleClick(), companionPos)
        : null;

    const progressThin = isVideo ? el('div', 'naija-progress-thin') : null;
    const progressFill = isVideo ? el('div', 'naija-progress-thin-fill') : null;
    if (progressThin && progressFill) progressThin.appendChild(progressFill);

    const shell = el('div', companionBar && companionPos === 'bottom' ? 'naija-media-shell naija-media-shell-has-bar' : 'naija-media-shell');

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
        position: ui.endCardPosition ?? 'center',
        onCtaClick: () => this.handleClick(),
        onDone: () => this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test }),
      });
      overlay.appendChild(endCard);
      endCard.querySelector<HTMLButtonElement>('.naija-endcard-done')?.focus();
    };

    const { content, paintTarget, creativeKind } = this.buildContent(progressFill, openEndCard);
    rightGroup.appendChild(close);
    hud.append(leftGroup, rightGroup);
    shell.appendChild(content);
    overlay.appendChild(hud);
    if (companionBar && companionPos === 'top') overlay.appendChild(companionBar);
    overlay.appendChild(shell);
    if (companionBar && companionPos !== 'top') overlay.appendChild(companionBar);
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

  /** Native Inline video/interstitial card rendered inside the developer's own container. */
  private async doShowInline(
    container: HTMLElement,
    isVideo: boolean,
    skipMs: number,
    ui: VideoUILayout,
  ): Promise<void> {
    const surface = createSurface('inline', 'interstitial', this.options.theme);
    const layout = ui.inlineLayout ?? 'card';
    const rootCls = [
      'naija-video-inline',
      layout === 'overlay' ? 'naija-video-inline-overlay' : '',
      layout === 'split' ? 'naija-video-inline-split' : '',
      layout === 'compact' ? 'naija-video-inline-compact' : '',
    ].filter(Boolean).join(' ');
    const card = el('article', rootCls);
    card.setAttribute('aria-label', this.test ? 'Test inline video ad' : 'Sponsored video ad');

    const cardCopy = resolveVideoCardCopy(this.creative, this.test, 'interstitial');
    const stage = el('div', 'naija-video-inline-stage');
    stage.style.aspectRatio = ui.aspectRatio ?? '16/9';

    const progressThin = isVideo ? el('div', 'naija-progress-thin') : null;
    const progressFill = isVideo ? el('div', 'naija-progress-thin-fill') : null;
    if (progressThin && progressFill) progressThin.appendChild(progressFill);

    const dismissBtn = el('button', 'naija-video-inline-close');
    dismissBtn.type = 'button';
    dismissBtn.disabled = !this.canDismiss;
    dismissBtn.textContent = isVideo && skipMs > 0 ? `Skip in ${Math.ceil(skipMs / 1000)}s` : 'Dismiss';
    dismissBtn.addEventListener('click', () => {
      if (!this.canDismiss) return;
      this.finish({ status: 'dismissed', impressionId: this.impressionId, test: this.test });
    });

    const unlockSkip = (): void => {
      this.canDismiss = true;
      dismissBtn.disabled = false;
      dismissBtn.textContent = isVideo ? 'Skip Ad ▸' : 'Dismiss';
      if (this.skipTimer !== null) {
        clearInterval(this.skipTimer);
        this.skipTimer = null;
      }
    };

    const openInlineEndCard = (): void => {
      unlockSkip();
      if (this.destroyed || this.endCardVisible || this.options.showEndCard === false || !cardCopy) return;
      this.endCardVisible = true;
      this.video?.pause();
      dismissBtn.textContent = 'Continue';
    };

    const { content, paintTarget, creativeKind } = this.buildContent(progressFill, openInlineEndCard);
    stage.appendChild(content);
    if (progressThin) stage.appendChild(progressThin);

    const badge = el('span', 'naija-badge-inline');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';

    if (layout === 'overlay') {
      const hud = el('div', ui.hudPosition === 'bottom' ? 'naija-hud-top naija-hud-bottom' : 'naija-hud-top');
      const left = el('div', 'naija-hud-group');
      const right = el('div', 'naija-hud-group');
      left.appendChild(badge);
      right.appendChild(dismissBtn);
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
      if (this.test || this.clickUrl) {
        const cta = el('button', 'naija-native-cta');
        cta.type = 'button';
        cta.textContent = `${cardCopy?.ctaLabel ?? 'Visit'} ↗`;
        cta.addEventListener('click', () => this.handleClick());
        actions.appendChild(cta);
      }
      actions.appendChild(dismissBtn);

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

    if (isVideo && skipMs > 0) {
      const startedAt = Date.now();
      this.skipTimer = setInterval(() => {
        const remaining = Math.max(0, skipMs - (Date.now() - startedAt));
        if (remaining <= 0) unlockSkip();
        else dismissBtn.textContent = `Skip in ${Math.ceil(remaining / 1000)}s`;
      }, 200);
    }

    if (this.video) this.tryPlay(stage, this.video, unlockSkip);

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
      const video = this.buildVideo(progressFill, onEndCard);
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
    play.textContent = 'Play ad';
    play.addEventListener('click', () => {
      video.muted = false;
      video.volume = 1;
      void video.play().then(() => play.remove()).catch(() => {});
    });
    hostEl.appendChild(play);
    play.focus();
  }
}
