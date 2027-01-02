/**
 * Zero-guesswork drop-in slot mounting (`ads.mount()`) for Banner (inline,
 * sticky top/bottom website anchor, desktop side rail, or HUD corner), Native,
 * and Audio (inline or viewport-docked) placements (ADR 0028, v0.6). Video ads
 * (`interstitial` and `rewarded`) always render full-screen via
 * `preloadInterstitial()` / `preloadRewarded()`.
 */
import type { AudioAd } from './audio';
import { isOutOfPageBannerPosition } from './banner';
import type { BannerAd } from './banner';
import { isNaijaAdsError } from './errors';
import type { NaijaAds } from './index';
import type { NativeAd } from './native';
import type { AdTheme } from './theme';
import type {
  AudioPlaybackMode,
  AudioUILayout,
  BannerFrameStyle,
  BannerLayout,
  BannerPosition,
  NativeLayout,
  SlotPlaceholder,
} from './types';

export type InlineAdFormat = 'banner' | 'native' | 'audio';
export type MountedInstance = BannerAd | NativeAd | AudioAd;

export interface MountOptions {
  placementId: string;
  format: InlineAdFormat;
  /** Banner layout ('anchored' | 'inline'). Omit to let placement config or `bannerPosition` decide. */
  bannerLayout?: BannerLayout;
  /** Banner viewport or inline positioning ('inline' | 'top-anchor' | 'bottom-anchor' | 'left-rail' | 'right-rail' | HUD corners). */
  bannerPosition?: BannerPosition;
  /** Viewport edge offset in CSS px for rail / HUD banner positions. */
  bannerOffset?: { x?: number; y?: number };
  /** Show collapse chevron tab on sticky `top-anchor` / `bottom-anchor` bars (default true). */
  bannerCollapsible?: boolean;
  /** Reserve matching `document.body` padding for sticky `top-anchor` / `bottom-anchor` bars (default true). */
  bannerReserveBodySpace?: boolean;
  /** Sponsored attribution framing for banners ('overlay' | 'labeled' | 'clean'). */
  bannerFrameStyle?: BannerFrameStyle;
  /** Native card preset ('card' | 'compact' | 'tile' | 'feed' | 'banner'). Default 'card'. */
  nativeLayout?: NativeLayout;
  /** Pre-paint CLS reservation for inline website slots ('reserve' | 'skeleton' | 'none'). */
  placeholder?: SlotPlaceholder;
  /** Back-compat audio shorthand ('card' | 'ambient'). Overridden by `audioUi.layout` when set. */
  audioPlaybackMode?: AudioPlaybackMode;
  /** Audio native UI layout & viewport-docking options (card, ambient, pill, strip, split + dock position). */
  audioUi?: AudioUILayout;
  /** Optional refresh interval for banners in ms (default 60_000; 0 disables). */
  refreshIntervalMs?: number;
  /** Defaults to the instance theme; light/dark follows the system unless that theme sets `mode`. */
  theme?: AdTheme;
  /** Hide empty slot automatically on `no_fill`. Default true. */
  collapseOnNoFill?: boolean;
  onFill?: (ad: MountedInstance) => void;
  onNoFill?: (reason: string) => void;
  onImpression?: (impressionId: string) => void;
  onClick?: (url: string | null) => void;
  onError?: (err: unknown) => void;
}

export interface MountedAd {
  /** Resolves to the mounted ad instance, or `null` when unfilled/cancelled. */
  readonly ready: Promise<MountedInstance | null>;
  /** Triggers a manual refresh when the mounted format supports it (banners). */
  refresh(): Promise<void>;
  /** Cancels any pending mount and destroys the mounted ad cleanly. */
  destroy(): void;
}

export function applySlotPlaceholder(
  slot: HTMLElement | undefined | null,
  mode: SlotPlaceholder | undefined,
  layout?: BannerLayout | NativeLayout,
): () => void {
  if (!slot || !mode || mode === 'none' || typeof document === 'undefined') return () => {};
  const prevMinHeight = slot.style.minHeight;
  const reservedPx =
    layout === 'anchored' || layout === 'banner'
      ? '60px'
      : layout === 'compact'
        ? '96px'
        : '250px';
  if (!prevMinHeight) slot.style.minHeight = reservedPx;

  let skel: HTMLElement | null = null;
  if (mode === 'skeleton') {
    skel = document.createElement('div');
    skel.setAttribute('data-naija-placeholder', '1');
    skel.setAttribute('aria-hidden', 'true');
    skel.style.cssText =
      `width:100%;min-height:${reservedPx};border-radius:12px;` +
      'background:rgba(148,163,184,.12);border:1px solid rgba(148,163,184,.16);';
    slot.appendChild(skel);
  }

  let cleaned = false;
  return (): void => {
    if (cleaned) return;
    cleaned = true;
    skel?.remove();
    slot.style.minHeight = prevMinHeight;
  };
}

function resolveContainer(target: HTMLElement | string | null | undefined): HTMLElement | null {
  if (!target) return null;
  if (typeof target === 'string') {
    return typeof document !== 'undefined' ? document.querySelector<HTMLElement>(target) : null;
  }
  return target;
}

function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 16));
}

/** Slots hidden on no_fill, with the inline display value to restore on re-mount. */
const collapsed = new WeakMap<HTMLElement, string>();

export function mountSlot(
  ads: NaijaAds,
  target: HTMLElement | string | null,
  options: MountOptions,
): MountedAd {
  let destroyed = false;
  const cancel = new AbortController();
  let active: MountedInstance | null = null;
  const collapseOnNoFill = options.collapseOnNoFill !== false;
  const theme = options.theme;
  const isDockedAudio =
    options.format === 'audio' &&
    Boolean(options.audioUi?.position && options.audioUi.position !== 'inline');
  const isDockedBanner =
    options.format === 'banner' && isOutOfPageBannerPosition(options.bannerPosition);
  const isOutOfPage = isDockedAudio || isDockedBanner;

  const ready = (async (): Promise<MountedInstance | null> => {
    const container = resolveContainer(target);
    if (!container && !isOutOfPage) {
      const err = new Error('NaijaAds.mount(): target container not found.');
      options.onError?.(err);
      return null;
    }

    // A slot collapsed by an earlier no_fill has no width; reveal it before measuring.
    if (container && collapsed.has(container)) {
      container.style.display = collapsed.get(container)!;
      collapsed.delete(container);
    }

    // If a newly inserted DOM node hasn't been laid out yet, wait one frame so
    // adaptive/fluid banners measure real width instead of failing with 0px.
    if (options.format === 'banner' && !isDockedBanner && container && container.getBoundingClientRect().width <= 0) {
      await nextFrame();
      if (destroyed) return null;
    }

    const clearNativePlaceholder =
      options.format === 'native'
        ? applySlotPlaceholder(container, options.placeholder, options.nativeLayout)
        : () => {};

    try {
      let ad: MountedInstance;
      if (options.format === 'banner') {
        ad = await ads.loadBanner(options.placementId, {
          container: isDockedBanner ? undefined : container!,
          layout: options.bannerLayout,
          position: options.bannerPosition,
          offset: options.bannerOffset,
          collapsible: options.bannerCollapsible,
          reserveBodySpace: options.bannerReserveBodySpace,
          frameStyle: options.bannerFrameStyle,
          placeholder: options.placeholder,
          refreshIntervalMs: options.refreshIntervalMs,
          theme,
          signal: cancel.signal,
        });
      } else if (options.format === 'native') {
        ad = await ads.loadNative(options.placementId, {
          container: container!,
          layout: options.nativeLayout,
          theme,
          signal: cancel.signal,
        });
      } else {
        ad = await ads.loadAudio(options.placementId, {
          container: isDockedAudio ? undefined : container ?? undefined,
          playbackMode: options.audioPlaybackMode,
          ui: options.audioUi,
          theme,
          signal: cancel.signal,
        });
      }

      clearNativePlaceholder();
      if (destroyed) {
        ad.destroy();
        return null;
      }
      active = ad;
      ad.on('impression', (ev) => options.onImpression?.(ev.impressionId));
      ad.on('click', (ev) => options.onClick?.(ev.url));
      ad.on('error', (err) => options.onError?.(err));
      options.onFill?.(ad);
      return ad;
    } catch (err) {
      clearNativePlaceholder();
      if (destroyed) return null;
      if (isNaijaAdsError(err) && err.code === 'no_fill') {
        if (container && !isOutOfPage && collapseOnNoFill) {
          collapsed.set(container, container.style.display);
          container.style.display = 'none';
        }
        options.onNoFill?.(err.reason ?? 'no_fill');
        return null;
      }
      options.onError?.(err);
      return null;
    }
  })();

  return {
    ready,
    async refresh(): Promise<void> {
      if (destroyed || !active) return;
      if ('refresh' in active && typeof active.refresh === 'function') {
        await active.refresh();
      }
    },
    destroy(): void {
      destroyed = true;
      cancel.abort();
      active?.destroy();
      active = null;
    },
  };
}
