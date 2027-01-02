/**
 * Declarative, reactive `<naija-ad>` Web Component (ADR 0028, v0.6):
 * Drop one tag anywhere in HTML, React, Vue, Svelte, or plain pages — zero
 * CSS size guessing, automatic dark/light theme matching, page-level `<meta>`
 * or `configureAds()` config inheritance, sticky website anchor / side-rail
 * banner positioning, viewport-docked audio positioning, reactive attribute
 * updates, automatic cleanup on disconnect, and graceful collapse on `no_fill`.
 * (Video ads always render full-screen via `preloadInterstitial()` / `preloadRewarded()`.)
 *
 * Examples:
 *   <meta name="naija-ads-app-id" content="app_123">
 *   <naija-ad placement-id="plc_456" format="banner" position="bottom-anchor"></naija-ad>
 *   <naija-ad placement-id="plc_nat" format="native" layout="feed" placeholder="skeleton"></naija-ad>
 *   <naija-ad app-id="app_123" placement-id="plc_aud" format="audio" layout="pill" position="bottom-right"></naija-ad>
 */
import { isOutOfPageBannerPosition } from './banner';
import type { NaijaAds, NaijaAdsConfig } from './index';
import type { InlineAdFormat, MountedAd } from './mount';
import type { AdTheme, ThemeMode } from './theme';
import type {
  AdMode,
  AudioCompanionPosition,
  AudioControlsAlign,
  AudioDockPosition,
  AudioLayout,
  AudioPlaybackMode,
  AudioUILayout,
  BannerFrameStyle,
  BannerLayout,
  BannerPosition,
  NativeLayout,
  SlotPlaceholder,
} from './types';

export type AdsFactory = (config: {
  appId: string;
  baseUrl?: string;
  mode?: AdMode;
  theme?: AdTheme;
}) => NaijaAds;

const AUDIO_LAYOUTS: ReadonlySet<string> = new Set(['card', 'ambient', 'pill', 'strip', 'split']);
const AUDIO_POSITIONS: ReadonlySet<string> = new Set([
  'inline', 'top-bar', 'bottom-bar', 'top-left', 'top-right', 'bottom-left', 'bottom-right',
]);
const NATIVE_LAYOUTS: ReadonlySet<string> = new Set(['card', 'compact', 'tile', 'feed', 'banner']);
const BANNER_POSITIONS: ReadonlySet<string> = new Set([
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
const FRAME_STYLES: ReadonlySet<string> = new Set(['overlay', 'labeled', 'clean']);
const PLACEHOLDERS: ReadonlySet<string> = new Set(['none', 'reserve', 'skeleton']);

const OBSERVED_ATTRS = [
  'app-id',
  'placement-id',
  'format',
  'mode',
  'base-url',
  'theme',
  'accent',
  'layout',
  'position',
  'collapsible',
  'frame-style',
  'placeholder',
  'controls-align',
  'companion-position',
  'cta-label',
  'collapse-on-no-fill',
] as const;

function readMeta(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const val = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content?.trim();
  return val || undefined;
}

/** Registers `<naija-ad>` (or a custom tag name) safely once in browsers supporting Custom Elements. */
export function defineNaijaAdElement(
  createAdsFn: AdsFactory,
  tagName = 'naija-ad',
  getDefaults?: () => Partial<NaijaAdsConfig> | null,
): void {
  if (typeof customElements === 'undefined' || typeof HTMLElement === 'undefined') return;
  if (customElements.get(tagName)) return;

  class NaijaAdElement extends HTMLElement {
    static readonly observedAttributes = OBSERVED_ATTRS;

    private sdk: NaijaAds | null = null;
    private mounted: MountedAd | null = null;
    private remountQueued = false;
    private connected = false;

    connectedCallback(): void {
      this.connected = true;
      this.remountQueued = false;
      this.mountCurrent();
    }

    attributeChangedCallback(_name: string, oldValue: string | null, newValue: string | null): void {
      if (!this.connected || oldValue === newValue || this.remountQueued) return;
      this.remountQueued = true;
      queueMicrotask(() => {
        this.remountQueued = false;
        if (this.connected && this.isConnected) this.mountCurrent();
      });
    }

    disconnectedCallback(): void {
      this.connected = false;
      this.remountQueued = false;
      this.teardown();
    }

    private mountCurrent(): void {
      this.teardown();
      const defaults = getDefaults?.() ?? null;
      const appId =
        this.getAttribute('app-id')?.trim() ||
        defaults?.appId ||
        readMeta('naija-ads-app-id');
      const placementId = this.getAttribute('placement-id')?.trim();
      if (!appId || !placementId) return;

      const rawFormat = this.getAttribute('format')?.trim() ?? 'banner';
      const format: InlineAdFormat =
        rawFormat === 'native' || rawFormat === 'audio' ? rawFormat : 'banner';

      const rawMode =
        this.getAttribute('mode')?.trim() ||
        defaults?.mode ||
        readMeta('naija-ads-mode');
      const mode: AdMode = rawMode === 'live' ? 'live' : 'test';
      const baseUrl =
        this.getAttribute('base-url')?.trim() ||
        defaults?.baseUrl ||
        readMeta('naija-ads-base-url') ||
        undefined;

      const rawTheme = this.getAttribute('theme')?.trim() || defaults?.theme?.mode;
      const themeMode: ThemeMode =
        rawTheme === 'dark' || rawTheme === 'light' || rawTheme === 'auto' ? rawTheme : 'auto';
      const accentColor =
        this.getAttribute('accent')?.trim() ||
        defaults?.theme?.accentColor ||
        undefined;

      const rawLayout = this.getAttribute('layout')?.trim();
      const bannerLayout: BannerLayout | undefined =
        rawLayout === 'anchored' || rawLayout === 'inline' ? rawLayout : undefined;
      const nativeLayout: NativeLayout | undefined =
        rawLayout && NATIVE_LAYOUTS.has(rawLayout) ? (rawLayout as NativeLayout) : undefined;
      const audioPlaybackMode: AudioPlaybackMode | undefined =
        rawLayout === 'ambient' || rawLayout === 'card' ? rawLayout : undefined;

      const rawPos = this.getAttribute('position')?.trim();
      const bannerPosition: BannerPosition | undefined =
        format === 'banner' && rawPos && BANNER_POSITIONS.has(rawPos)
          ? (rawPos as BannerPosition)
          : undefined;
      const bannerCollapsible = this.hasAttribute('collapsible')
        ? this.getAttribute('collapsible') !== 'false'
        : undefined;
      const rawFrame = this.getAttribute('frame-style')?.trim();
      const bannerFrameStyle: BannerFrameStyle | undefined =
        rawFrame && FRAME_STYLES.has(rawFrame) ? (rawFrame as BannerFrameStyle) : undefined;
      const rawPlaceholder = this.getAttribute('placeholder')?.trim();
      const placeholder: SlotPlaceholder | undefined =
        rawPlaceholder && PLACEHOLDERS.has(rawPlaceholder)
          ? (rawPlaceholder as SlotPlaceholder)
          : undefined;

      const rawControls = this.getAttribute('controls-align')?.trim();
      const rawComp = this.getAttribute('companion-position')?.trim();
      const rawCta = this.getAttribute('cta-label')?.trim() || undefined;
      const audioCollapsible = this.hasAttribute('collapsible')
        ? this.getAttribute('collapsible') !== 'false'
        : undefined;

      const audioUi: AudioUILayout | undefined =
        format === 'audio'
          ? {
              ...(rawLayout && AUDIO_LAYOUTS.has(rawLayout) ? { layout: rawLayout as AudioLayout } : {}),
              ...(rawPos && AUDIO_POSITIONS.has(rawPos) ? { position: rawPos as AudioDockPosition } : {}),
              ...(rawControls === 'left' || rawControls === 'right'
                ? { controlsAlign: rawControls as AudioControlsAlign }
                : {}),
              ...(rawComp === 'top' || rawComp === 'bottom' || rawComp === 'left' || rawComp === 'right'
                ? { companionPosition: rawComp as AudioCompanionPosition }
                : {}),
              ...(rawCta ? { ctaLabel: rawCta } : {}),
              ...(audioCollapsible !== undefined ? { collapsible: audioCollapsible } : {}),
            }
          : undefined;

      const isOutOfPage =
        (format === 'banner' && isOutOfPageBannerPosition(bannerPosition)) ||
        (format === 'audio' && Boolean(audioUi?.position && audioUi.position !== 'inline'));

      if (isOutOfPage) {
        this.style.display = 'contents';
      } else {
        this.style.display = 'block';
        this.style.width = '100%';
      }

      const resolvedTheme: AdTheme = {
        ...defaults?.theme,
        mode: themeMode,
        ...(accentColor ? { accentColor } : {}),
      };

      this.sdk = createAdsFn({
        appId,
        baseUrl,
        mode,
        theme: resolvedTheme,
      });
      this.mounted = this.sdk.mount(isOutOfPage ? null : this, {
        placementId,
        format,
        bannerLayout,
        bannerPosition,
        bannerCollapsible,
        bannerFrameStyle,
        nativeLayout,
        placeholder,
        audioPlaybackMode,
        audioUi,
        theme: resolvedTheme,
        collapseOnNoFill: this.getAttribute('collapse-on-no-fill') !== 'false',
        onFill: (ad) => this.dispatchEvent(new CustomEvent('naija:fill', { detail: { impressionId: ad.impressionId }, bubbles: true })),
        onNoFill: (reason) => this.dispatchEvent(new CustomEvent('naija:nofill', { detail: { reason }, bubbles: true })),
        onImpression: (impressionId) => this.dispatchEvent(new CustomEvent('naija:impression', { detail: { impressionId }, bubbles: true })),
        onClick: (url) => this.dispatchEvent(new CustomEvent('naija:click', { detail: { url }, bubbles: true })),
        onError: (error) => this.dispatchEvent(new CustomEvent('naija:error', { detail: { error }, bubbles: true })),
      });
    }

    private teardown(): void {
      this.mounted?.destroy();
      this.mounted = null;
      this.sdk?.destroyAll();
      this.sdk = null;
    }
  }

  customElements.define(tagName, NaijaAdElement);
}
