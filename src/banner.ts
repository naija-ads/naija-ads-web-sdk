/**
 * Layout-safe fixed/adaptive banners with Google GPT / AdMob / Unity Ads
 * positioning (`inline`, `top-anchor`, `bottom-anchor`, `left-rail`, `right-rail`,
 * and 6-point HUD corners), CLS-safe website slot reservation, non-occluding
 * attribution, and visible auto-refresh (backend ADR 0012/0022, v0.6).
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { svgIcon } from './icons';
import {
  applyBannerViewportPosition,
  createSurface,
  el,
  measureWidthDp,
  parseSize,
  viewportWidthDp,
  waitForPaint,
} from './render';
import type { DisplayKind } from './render';
import type { AdTheme } from './theme';
import type {
  AdResponse,
  BannerFrameStyle,
  BannerLayout,
  BannerPosition,
  Creative,
  DeviceType,
  SlotPlaceholder,
} from './types';

export interface BannerOptions {
  /** Render immediately into this element (optional when `position` is an out-of-page anchor, rail, or HUD slot). */
  container?: HTMLElement;
  /** Placement layout. Inferred automatically as `'anchored'` for top/bottom anchors when omitted. */
  layout?: BannerLayout;
  /**
   * Viewport or container positioning:
   *  - `'inline'` (default): flows inside `container`.
   *  - `'top-anchor'` | `'bottom-anchor'`: Google GPT/AdSense sticky website bar with body space reservation & collapse tab.
   *  - `'left-rail'` | `'right-rail'`: Google GPT sticky desktop side rail (auto-hidden below 1200px).
   *  - `'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'`: Unity/AdMob HUD anchors.
   */
  position?: BannerPosition;
  /** Viewport edge offset in CSS pixels for rail and HUD banner positions (default 12px). */
  offset?: { x?: number; y?: number };
  /** Show a sleek collapse/expand chevron tab on sticky `top-anchor` / `bottom-anchor` bars (default true). */
  collapsible?: boolean;
  /** Reserve matching `padding-top` / `padding-bottom` on `document.body` for sticky anchor bars (default true). */
  reserveBodySpace?: boolean;
  /** How mandatory Sponsored attribution is framed ('overlay' | 'labeled' | 'clean'). Default 'overlay'. */
  frameStyle?: BannerFrameStyle;
  /** Pre-paint CLS guard for inline website containers ('reserve' | 'skeleton' | 'none'). Default 'none'. */
  placeholder?: SlotPlaceholder;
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

const VALID_POSITIONS: ReadonlySet<string> = new Set([
  'inline',
  'top-anchor',
  'bottom-anchor',
  'left-rail',
  'right-rail',
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
]);

export function isOutOfPageBannerPosition(pos?: BannerPosition): pos is Exclude<BannerPosition, 'inline'> {
  return Boolean(pos && pos !== 'inline');
}

export function inferBannerLayout(options: Pick<BannerOptions, 'layout' | 'position'>): BannerLayout | undefined {
  if (options.layout !== undefined) return options.layout;
  if (options.position === 'top-anchor' || options.position === 'bottom-anchor') return 'anchored';
  if (options.position === 'left-rail' || options.position === 'right-rail') return 'inline';
  return undefined;
}

export function defaultWidthForBannerPosition(position?: BannerPosition): number | undefined {
  if (!position || position === 'inline') return undefined;
  if (position === 'left-rail' || position === 'right-rail') return 300;
  return viewportWidthDp();
}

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
  if (options.position !== undefined && !VALID_POSITIONS.has(options.position)) {
    throw new NaijaAdsError('invalid_config', `Unsupported banner position "${options.position}".`);
  }
  for (const [name, value] of [['widthDp', options.widthDp], ['maxHeightDp', options.maxHeightDp]] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 1 || value > 4096)) {
      throw new NaijaAdsError('invalid_config', `${name} must be between 1 and 4096 CSS pixels.`);
    }
  }
}

function surfaceKindForPosition(position: BannerPosition): DisplayKind {
  if (position === 'inline') return 'inline';
  if (position === 'top-anchor' || position === 'bottom-anchor') return 'anchor';
  if (position === 'left-rail' || position === 'right-rail') return 'rail';
  return 'docked';
}

export class BannerAd extends BaseAd {
  private readonly reload: (slot: HTMLElement | null) => Promise<AdResponse>;
  private readonly refreshMs: number;
  private readonly autoResize: boolean;
  private readonly position: BannerPosition;
  private readonly offset?: { x?: number; y?: number };
  private readonly collapsible: boolean;
  private readonly reserveBodySpace: boolean;
  private readonly frameStyle: BannerFrameStyle;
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
  private restoreBodyPadding: (() => void) | null = null;
  private anchorCollapsed = false;
  private visible = false;
  private visibleMs = 0;
  private measuredWidth: number | undefined;
  private attemptedImpressionId: string | null = null;
  private hasShownOnce = false;

  constructor(deps: BannerDeps, placementId: string, options: BannerOptions = {}) {
    super(deps, placementId);
    this.reload = deps.reload;
    validateBannerOptions(options);
    this.position = options.position ?? 'inline';
    this.offset = options.offset;
    const isAnchorBar = this.position === 'top-anchor' || this.position === 'bottom-anchor';
    this.collapsible = options.collapsible ?? isAnchorBar;
    this.reserveBodySpace = options.reserveBodySpace ?? isAnchorBar;
    this.frameStyle = options.frameStyle ?? 'overlay';
    this.refreshMs = options.refreshIntervalMs ?? DEFAULT_REFRESH_MS;
    this.autoResize = options.autoResize !== false && options.widthDp === undefined && this.position === 'inline';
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

  /**
   * Renders one server response into `slot` (or `document.body` for out-of-page
   * anchor / rail / HUD positions), attests paint, and starts visible auto-refresh.
   */
  async show(slot?: HTMLElement): Promise<void> {
    if (this.destroyed) throw new NaijaAdsError('destroyed', 'This banner was destroyed. Load a new one.');
    this.assertFresh();
    if (this.attemptedImpressionId === this.impressionId) {
      throw new NaijaAdsError('invalid_config', 'This banner response was already shown. Call refresh() for a new impression.');
    }
    const outOfPage = isOutOfPageBannerPosition(this.position);
    const target = outOfPage ? (slot ?? document.body) : slot;
    if (!target) {
      throw new NaijaAdsError('invalid_config', 'Inline banners require a target container element (or set position to an anchor/HUD slot).');
    }

    this.attemptedImpressionId = this.impressionId;
    this.slot = target;
    this.customRenderer = null;
    this.measuredWidth = outOfPage ? defaultWidthForBannerPosition(this.position) : measureWidthDp(target);

    const isRefresh = this.hasShownOnce;
    const prevHost = this.host;
    const prevPosition = prevHost ? prevHost.style.position : '';
    const prevInset = prevHost ? prevHost.style.inset : '';
    const prevPointer = prevHost ? prevHost.style.pointerEvents : '';

    const surface = createSurface(surfaceKindForPosition(this.position), 'banner', this.theme);
    if (outOfPage) {
      applyBannerViewportPosition(surface.host, this.position as Exclude<BannerPosition, 'inline'>, this.offset);
    }
    this.host = surface.host;
    this.outgoingHost = prevHost;
    try {
      const { node, paintTarget, logicalHeight } = this.buildNode();
      surface.root.appendChild(node);
      if (prevHost && prevHost.parentElement === target && !outOfPage) {
        // Keep previous banner visible behind the incoming banner while it decodes
        // so refreshes never flash blank or collapse layout height.
        prevHost.style.position = 'absolute';
        prevHost.style.inset = '0';
        prevHost.style.pointerEvents = 'none';
        target.insertBefore(surface.host, prevHost);
      } else {
        prevHost?.remove();
        target.appendChild(surface.host);
      }
      await waitForPaint(paintTarget);
      prevHost?.remove();
      this.syncBodyReservation(logicalHeight);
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
        if (!prevHost.isConnected) target.appendChild(prevHost);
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

  private syncBodyReservation(logicalHeight: number): void {
    if (!this.reserveBodySpace || typeof document === 'undefined' || !document.body) return;
    if (this.position !== 'top-anchor' && this.position !== 'bottom-anchor') return;

    const prop = this.position === 'top-anchor' ? 'paddingTop' : 'paddingBottom';
    if (!this.restoreBodyPadding) {
      const original = document.body.style[prop];
      this.restoreBodyPadding = () => {
        if (typeof document !== 'undefined' && document.body) {
          document.body.style[prop] = original;
        }
      };
    }

    if (this.anchorCollapsed) {
      this.restoreBodyPadding();
    } else {
      const reservedPx = logicalHeight + 14;
      document.body.style[prop] = `${reservedPx}px`;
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
    if (this.destroyed || (!this.slot && !this.customRenderer) || this.anchorCollapsed) return;
    const response = await this.reload(isOutOfPageBannerPosition(this.position) ? null : this.slot);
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
    this.restoreBodyPadding?.();
    this.restoreBodyPadding = null;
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
      if (this.refreshInFlight || !this.visible || this.anchorCollapsed || document.visibilityState !== 'visible') return;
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

  private buildNode(): { node: HTMLElement; paintTarget: HTMLElement; logicalHeight: number } {
    const dims = parseSize(this.size);
    if (!dims) throw new NaijaAdsError('unknown_error', 'Banner fill did not include a valid logical banner_size.');

    const frame = el('div', this.frameStyle === 'clean' ? 'naija-frame naija-frame-clean' : 'naija-frame');
    frame.style.width = '100%';
    frame.style.maxWidth = `${dims.width}px`;
    frame.style.aspectRatio = `${dims.width} / ${dims.height}`;
    frame.setAttribute('aria-label', `Sponsored banner, ${dims.width} by ${dims.height}`);

    let content: HTMLElement;
    let paintTarget: HTMLElement;
    if (this.test) {
      const box = el('div', 'naija-test');
      const title = el('p', 'naija-test-title');
      title.textContent = '9ja Ads';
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

    const disclosureText = this.test ? 'Test ad' : 'Sponsored';
    let innerNode: HTMLElement = frame;

    if (this.frameStyle === 'labeled') {
      const shell = el('div', 'naija-banner-shell');
      shell.style.maxWidth = `${dims.width}px`;
      shell.style.marginInline = 'auto';
      const label = el('span', 'naija-banner-label');
      label.textContent = disclosureText;
      shell.append(label, frame);
      innerNode = shell;
    } else {
      const badge = el('span', 'naija-badge');
      badge.textContent = disclosureText;
      frame.appendChild(badge);
    }

    if (this.position === 'top-anchor' || this.position === 'bottom-anchor') {
      const isTop = this.position === 'top-anchor';
      const bar = el(
        'div',
        `naija-anchor-bar ${isTop ? 'naija-anchor-top' : 'naija-anchor-bottom'}${this.anchorCollapsed ? ' naija-anchor-collapsed' : ''}`,
      );
      const body = el('div', 'naija-anchor-body');
      body.appendChild(innerNode);
      bar.appendChild(body);

      if (this.collapsible) {
        const toggle = el('button', 'naija-anchor-toggle');
        toggle.type = 'button';
        const renderToggleContent = (): void => {
          toggle.textContent = '';
          const collapsedIcon = isTop ? 'chevron-down' : 'chevron-up';
          const expandedIcon = isTop ? 'chevron-up' : 'chevron-down';
          toggle.setAttribute('aria-expanded', String(!this.anchorCollapsed));
          toggle.setAttribute(
            'aria-label',
            this.anchorCollapsed ? 'Expand sponsored banner' : 'Minimize sponsored banner',
          );
          if (this.anchorCollapsed) {
            const txt = document.createElement('span');
            txt.textContent = disclosureText;
            toggle.append(txt, svgIcon(collapsedIcon, 13));
          } else {
            toggle.appendChild(svgIcon(expandedIcon, 14));
          }
        };
        renderToggleContent();
        toggle.addEventListener('click', () => {
          this.anchorCollapsed = !this.anchorCollapsed;
          bar.classList.toggle('naija-anchor-collapsed', this.anchorCollapsed);
          renderToggleContent();
          this.syncBodyReservation(dims.height);
        });
        bar.appendChild(toggle);
      }

      return { node: bar, paintTarget, logicalHeight: dims.height };
    }

    return { node: innerNode, paintTarget, logicalHeight: dims.height };
  }
}
