/** Layout-safe fixed/adaptive banners with Google-style visible auto-refresh (backend ADR 0012/0022). */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { createSurface, el, measureWidthDp, parseSize, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { AdResponse, BannerLayout, Creative, DeviceType } from './types';

export interface BannerOptions {
  /** Render immediately into this element; otherwise call show() or showCustom() later. */
  container?: HTMLElement;
  /** Placement layout. Send this so the first request can apply a safe height ceiling. */
  layout?: BannerLayout;
  /** Explicit slot width/height ceiling in CSS pixels. */
  widthDp?: number;
  maxHeightDp?: number;
  deviceType?: DeviceType;
  /**
   * Visible on-screen time between automatic refreshes, in ms.
   * Defaults to 60_000 (60s, Google AdMob/AdSense standard). Pass 0 to disable; minimum 30_000.
   */
  refreshIntervalMs?: number;
  /** Re-request after material container-width changes. Default true. */
  autoResize?: boolean;
  /** Design-token theme for the banner frame (ADR 0027 Tier 1). */
  theme?: AdTheme;
  /** Cancels a load that has not finished; it then rejects with code `destroyed` and never renders. */
  signal?: AbortSignal;
}

export interface BannerCreativeSnapshot {
  impressionId: string;
  creative?: Creative;
  size: string | null;
  clickUrl: string | null;
  renderToken: string;
  test: boolean;
}

export type BannerCustomRenderer = (snapshot: BannerCreativeSnapshot) => void | boolean | Promise<void | boolean>;

export interface BannerDeps extends AdDeps {
  /** Requests a fresh ad using current slot geometry. */
  reload: (slot: HTMLElement | null) => Promise<AdResponse>;
}

/** Default Google-style visible auto-refresh interval (60 seconds). */
export const DEFAULT_REFRESH_MS = 60_000;
/** Minimum allowed banner refresh interval (30 seconds) to protect viewability. */
export const MIN_REFRESH_MS = 30_000;
const TICK_MS = 1_000;
const RESIZE_DEBOUNCE_MS = 200;

export function validateBannerOptions(options: BannerOptions): void {
  const refresh = options.refreshIntervalMs ?? DEFAULT_REFRESH_MS;
  if (!Number.isFinite(refresh) || (refresh !== 0 && refresh < MIN_REFRESH_MS)) {
    throw new NaijaAdsError(
      'invalid_config',
      `refreshIntervalMs must be 0 (disabled) or at least ${MIN_REFRESH_MS}; ${DEFAULT_REFRESH_MS / 1000} seconds is the default.`,
    );
  }
  if (options.layout !== undefined && options.layout !== 'anchored' && options.layout !== 'inline') {
    throw new NaijaAdsError('invalid_config', 'Banner layout must be "anchored" or "inline".');
  }
  for (const [name, value] of [['widthDp', options.widthDp], ['maxHeightDp', options.maxHeightDp]] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 1 || value > 4096)) {
      throw new NaijaAdsError('invalid_config', `${name} must be between 1 and 4096 CSS pixels.`);
    }
  }
}

export class BannerAd extends BaseAd {
  private readonly reload: (slot: HTMLElement | null) => Promise<AdResponse>;
  private readonly refreshMs: number;
  private readonly autoResize: boolean;
  private readonly theme?: AdTheme;
  private timer: ReturnType<typeof setInterval> | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private intersection: IntersectionObserver | null = null;
  private resize: ResizeObserver | null = null;
  private refreshInFlight: Promise<void> | null = null;
  private slot: HTMLElement | null = null;
  private host: HTMLElement | null = null;
  /** Previous banner kept on screen while its replacement decodes. */
  private outgoingHost: HTMLElement | null = null;
  private customRenderer: BannerCustomRenderer | null = null;
  private visible = false;
  private visibleMs = 0;
  private measuredWidth: number | undefined;
  private attemptedImpressionId: string | null = null;
  private hasShownOnce = false;

  constructor(deps: BannerDeps, placementId: string, options: BannerOptions = {}) {
    super(deps, placementId);
    this.reload = deps.reload;
    validateBannerOptions(options);
    this.refreshMs = options.refreshIntervalMs ?? DEFAULT_REFRESH_MS;
    this.autoResize = options.autoResize !== false && options.widthDp === undefined;
    this.theme = options.theme;
  }

  /** Returns the currently active banner creative & metadata snapshot. */
  getCreative(): BannerCreativeSnapshot {
    return {
      impressionId: this.impressionId,
      creative: this.creative,
      size: this.size,
      clickUrl: this.clickUrl,
      renderToken: this.renderToken,
      test: this.test,
    };
  }

  /** Renders one server response into `slot`, attests paint, and starts visible auto-refresh. */
  async show(slot: HTMLElement): Promise<void> {
    if (this.destroyed) throw new NaijaAdsError('destroyed', 'This banner was destroyed. Load a new one.');
    this.assertFresh();
    if (this.attemptedImpressionId === this.impressionId) {
      throw new NaijaAdsError('invalid_config', 'This banner response was already shown. Call refresh() for a new impression.');
    }
    this.attemptedImpressionId = this.impressionId;
    this.slot = slot;
    this.customRenderer = null;
    this.measuredWidth = measureWidthDp(slot);

    const isRefresh = this.hasShownOnce;
    const prevHost = this.host;
    const prevPosition = prevHost ? prevHost.style.position : '';
    const prevInset = prevHost ? prevHost.style.inset : '';
    const prevPointer = prevHost ? prevHost.style.pointerEvents : '';

    const surface = createSurface('inline', 'banner', this.theme);
    this.host = surface.host;
    this.outgoingHost = prevHost;
    try {
      const { node, paintTarget } = this.buildNode();
      surface.root.appendChild(node);
      if (prevHost && prevHost.parentElement === slot) {
        // Keep previous banner visible behind the incoming banner while it decodes
        // so refreshes never flash blank or collapse layout height.
        prevHost.style.position = 'absolute';
        prevHost.style.inset = '0';
        prevHost.style.pointerEvents = 'none';
        slot.insertBefore(surface.host, prevHost);
      } else {
        prevHost?.remove();
        slot.appendChild(surface.host);
      }
      await waitForPaint(paintTarget);
      prevHost?.remove();
      await this.sendImpression();
      this.hasShownOnce = true;
      this.startViewability(surface.host, 'image');
      this.observeVisibility();
      this.observeResize();
      this.scheduleRefresh();
      if (isRefresh) {
        this.emit('refresh', {
          impressionId: this.impressionId,
          creative: this.creative,
          size: this.size,
          clickUrl: this.clickUrl,
          test: this.test,
        });
      }
    } catch (err) {
      this.abandonImpression();
      surface.host.remove();
      if (prevHost && !this.destroyed) {
        if (!prevHost.isConnected) slot.appendChild(prevHost);
        prevHost.style.position = prevPosition;
        prevHost.style.inset = prevInset;
        prevHost.style.pointerEvents = prevPointer;
        this.host = prevHost;
      } else if (this.host === surface.host) {
        this.host = null;
      }
      throw err;
    } finally {
      this.outgoingHost = null;
    }
  }

  /**
   * Renders into a custom surface (e.g. WebGL / Canvas / Godot in-world billboard) while
   * keeping impression attestation and Google-style auto-refresh managed inside the SDK.
   * Return `false` from `render` if the creative failed to decode/paint so no impression is sent.
   */
  async showCustom(render: BannerCustomRenderer): Promise<void> {
    if (this.destroyed) throw new NaijaAdsError('destroyed', 'This banner was destroyed. Load a new one.');
    this.assertFresh();
    if (this.attemptedImpressionId === this.impressionId) {
      throw new NaijaAdsError('invalid_config', 'This banner response was already shown. Call refresh() for a new impression.');
    }
    this.attemptedImpressionId = this.impressionId;
    this.slot = null;
    this.host?.remove();
    this.host = null;
    this.customRenderer = render;

    const isRefresh = this.hasShownOnce;
    const snap = this.getCreative();
    try {
      const rendered = await render(snap);
      if (rendered === false) {
        throw new NaijaAdsError('creative_failed', 'The custom banner surface failed to render the creative; no impression was sent.');
      }
      await this.sendImpression();
      this.hasShownOnce = true;
      this.visible = true;
      this.scheduleRefresh();
      if (isRefresh) {
        this.emit('refresh', {
          impressionId: this.impressionId,
          creative: this.creative,
          size: this.size,
          clickUrl: this.clickUrl,
          test: this.test,
        });
      }
    } catch (err) {
      this.abandonImpression();
      throw err;
    }
  }

  /** Re-requests with current geometry and swaps only after a valid fill. */
  async refresh(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const pending = this.performRefresh();
    this.refreshInFlight = pending.finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private async performRefresh(): Promise<void> {
    if (this.destroyed || (!this.slot && !this.customRenderer)) return;
    const response = await this.reload(this.slot);
    if (this.destroyed) return;
    if (!response.fill) {
      this.emit('error', this.noFillError(response));
      return;
    }
    this.visibleMs = 0;
    const rollback = this.applyResponse(response);
    try {
      if (this.slot) {
        await this.show(this.slot);
      } else if (this.customRenderer) {
        await this.showCustom(this.customRenderer);
      }
    } catch (err) {
      rollback();
      throw err;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.finishViewability();
    this.abandonImpression();
    this.destroyed = true;
    this.clearObservers();
    this.host?.remove();
    this.host = null;
    this.outgoingHost?.remove();
    this.slot = null;
    this.customRenderer = null;
    this.onDestroy?.();
  }

  private scheduleRefresh(): void {
    if (this.refreshMs <= 0 || this.timer !== null || this.destroyed) return;
    this.timer = setInterval(() => {
      if (this.refreshInFlight || !this.visible || document.visibilityState !== 'visible') return;
      this.visibleMs += TICK_MS;
      if (this.visibleMs < this.refreshMs) return;
      this.visibleMs = 0;
      void this.refresh().catch((err: unknown) => this.emit('error', err));
    }, TICK_MS);
  }

  private observeVisibility(): void {
    this.intersection?.disconnect();
    this.intersection = null;
    this.visible = false;
    if (!this.host) return;
    if (typeof IntersectionObserver !== 'function') {
      this.visible = true;
      return;
    }
    this.intersection = new IntersectionObserver((entries) => {
      const entry = entries[0];
      this.visible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.5);
    }, { threshold: [0, 0.5] });
    this.intersection.observe(this.host);
  }

  private observeResize(): void {
    this.resize?.disconnect();
    this.resize = null;
    if (!this.slot || !this.autoResize || typeof ResizeObserver !== 'function') return;
    this.resize = new ResizeObserver(() => {
      if (!this.slot || this.destroyed) return;
      const next = measureWidthDp(this.slot);
      if (next === undefined || this.measuredWidth === undefined || Math.abs(next - this.measuredWidth) < 2) return;
      this.measuredWidth = next;
      if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null;
        void this.refresh().catch((err: unknown) => this.emit('error', err));
      }, RESIZE_DEBOUNCE_MS);
    });
    this.resize.observe(this.slot);
  }

  private clearObservers(): void {
    if (this.timer !== null) clearInterval(this.timer);
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.timer = null;
    this.resizeTimer = null;
    this.intersection?.disconnect();
    this.resize?.disconnect();
    this.intersection = null;
    this.resize = null;
  }

  private buildNode(): { node: HTMLElement; paintTarget: HTMLElement } {
    const dims = parseSize(this.size);
    if (!dims) throw new NaijaAdsError('unknown_error', 'Banner fill did not include a valid logical banner_size.');

    const frame = el('div', 'naija-frame');
    frame.style.width = '100%';
    frame.style.maxWidth = `${dims.width}px`;
    frame.style.aspectRatio = `${dims.width} / ${dims.height}`;
    frame.setAttribute('aria-label', `Sponsored banner, ${dims.width} by ${dims.height}`);

    let content: HTMLElement;
    let paintTarget: HTMLElement;
    if (this.test) {
      const box = el('div', 'naija-test');
      const title = el('p', 'naija-test-title');
      title.textContent = 'Naija Ads';
      const sub = el('p', 'naija-test-sub');
      sub.textContent = `Test banner · ${dims.width}×${dims.height}`;
      box.append(title, sub);
      content = box;
      paintTarget = box;
    } else {
      if (!this.creative || (this.creative.kind !== 'image' && this.creative.kind !== 'gif')) {
        throw new NaijaAdsError('unknown_error', 'Live banner fill did not include an image or GIF creative.');
      }
      const img = document.createElement('img');
      img.className = 'naija-banner-img';
      img.src = this.creative.url;
      img.alt = 'Sponsored';
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      if (this.creative.width !== undefined) img.width = this.creative.width;
      if (this.creative.height !== undefined) img.height = this.creative.height;
      content = img;
      paintTarget = img;
    }

    if (this.test || this.clickUrl) {
      const click = el('button', 'naija-click');
      click.type = 'button';
      click.setAttribute('aria-label', this.test ? 'Test sponsored link' : 'Open sponsored link');
      click.appendChild(content);
      click.addEventListener('click', () => this.handleClick());
      frame.appendChild(click);
    } else {
      frame.appendChild(content);
    }
    const badge = el('span', 'naija-badge');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';
    frame.appendChild(badge);
    return { node: frame, paintTarget };
  }
}
