/**
 * Zero-guesswork drop-in slot mounting (`ads.mount()`) for Banner, Native,
 * and Audio (inline or viewport-docked) placements (ADR 0028). Video ads
 * (`interstitial` and `rewarded`) always render full-screen via
 * `preloadInterstitial()` / `preloadRewarded()`.
 */
import type { AudioAd } from './audio';
import type { BannerAd } from './banner';
import { isNaijaAdsError } from './errors';
import type { NaijaAds } from './index';
import type { NativeAd } from './native';
import type { AdTheme } from './theme';
import type {
  AudioPlaybackMode,
  AudioUILayout,
  BannerLayout,
  NativeLayout,
} from './types';

export type InlineAdFormat = 'banner' | 'native' | 'audio';
export type MountedInstance = BannerAd | NativeAd | AudioAd;

export interface MountOptions {
  placementId: string;
  format: InlineAdFormat;
  /** Banner layout ('anchored' | 'inline'). Omit to let the server's placement config decide. */
  bannerLayout?: BannerLayout;
  /** Native card preset ('card' | 'compact' | 'tile'). Default 'card'. */
  nativeLayout?: NativeLayout;
  /** Back-compat audio shorthand ('card' | 'ambient'). Overridden by `audioUi.layout` when set. */
  audioPlaybackMode?: AudioPlaybackMode;
  /** Audio native UI layout & viewport-docking options (card, ambient, pill, strip, split + dock position). */
  audioUi?: AudioUILayout;
  /** Optional refresh interval for banners in ms (default 60_000; 0 disables). */
  refreshIntervalMs?: number;
  /** Defaults to `{ mode: 'auto' }` so the slot matches system light/dark mode automatically. */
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

export function mountSlot(
  ads: NaijaAds,
  target: HTMLElement | string | null,
  options: MountOptions,
): MountedAd {
  let destroyed = false;
  let active: MountedInstance | null = null;
  const collapseOnNoFill = options.collapseOnNoFill !== false;
  const theme: AdTheme = options.theme ?? { mode: 'auto' };
  const isDockedAudio =
    options.format === 'audio' &&
    Boolean(options.audioUi?.position && options.audioUi.position !== 'inline');

  const ready = (async (): Promise<MountedInstance | null> => {
    const container = resolveContainer(target);
    if (!container && !isDockedAudio) {
      const err = new Error(`NaijaAds.mount(): target container not found.`);
      options.onError?.(err);
      return null;
    }

    // If a newly inserted DOM node hasn't been laid out yet, wait one frame so
    // adaptive/fluid banners measure real width instead of failing with 0px.
    if (options.format === 'banner' && container && container.getBoundingClientRect().width <= 0) {
      await nextFrame();
      if (destroyed) return null;
    }

    const previousDisplay = container?.style.display ?? '';
    try {
      let ad: MountedInstance;
      if (options.format === 'banner') {
        ad = await ads.loadBanner(options.placementId, {
          container: container!,
          layout: options.bannerLayout,
          refreshIntervalMs: options.refreshIntervalMs,
          theme,
        });
      } else if (options.format === 'native') {
        ad = await ads.loadNative(options.placementId, {
          container: container!,
          layout: options.nativeLayout,
          theme,
        });
      } else {
        ad = await ads.loadAudio(options.placementId, {
          container: isDockedAudio ? undefined : container ?? undefined,
          playbackMode: options.audioPlaybackMode,
          ui: options.audioUi,
          theme,
        });
      }

      if (destroyed) {
        ad.destroy();
        return null;
      }
      active = ad;
      if (container && collapseOnNoFill && container.style.display === 'none') {
        container.style.display = previousDisplay;
      }
      ad.on('impression', (ev) => options.onImpression?.(ev.impressionId));
      ad.on('click', (ev) => options.onClick?.(ev.url));
      ad.on('error', (err) => options.onError?.(err));
      options.onFill?.(ad);
      return ad;
    } catch (err) {
      if (destroyed) return null;
      if (isNaijaAdsError(err) && err.code === 'no_fill') {
        if (container && collapseOnNoFill) container.style.display = 'none';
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
      active?.destroy();
      active = null;
    },
  };
}
