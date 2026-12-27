/**
 * Declarative `<naija-ad>` Web Component (ADR 0028):
 * Drop one tag anywhere in HTML, React, Vue, Svelte, or plain pages — zero
 * CSS size guessing, automatic dark/light theme matching, native inline video
 * and viewport-docked audio positioning, automatic cleanup on disconnect, and
 * graceful collapse on `no_fill`.
 *
 * Examples:
 *   <naija-ad app-id="app_123" placement-id="plc_456" format="banner" mode="test"></naija-ad>
 *   <naija-ad app-id="app_123" placement-id="plc_vid" format="interstitial" layout="card" mode="test"></naija-ad>
 *   <naija-ad app-id="app_123" placement-id="plc_aud" format="audio" layout="pill" position="bottom-right"></naija-ad>
 */
import type { NaijaAds } from './index';
import type { InlineAdFormat, MountedAd } from './mount';
import type {
  AdMode,
  AudioCompanionPosition,
  AudioControlsAlign,
  AudioDockPosition,
  AudioLayout,
  AudioPlaybackMode,
  AudioUILayout,
  BannerLayout,
  NativeLayout,
  VideoCompanionPosition,
  VideoEndCardPosition,
  VideoHudAlign,
  VideoHudPosition,
  VideoInlineLayout,
  VideoPresentation,
  VideoUILayout,
} from './types';
import type { ThemeMode } from './theme';

export type AdsFactory = (config: {
  appId: string;
  baseUrl?: string;
  mode?: AdMode;
  theme?: { mode?: ThemeMode; accentColor?: string };
}) => NaijaAds;

const AUDIO_LAYOUTS: ReadonlySet<string> = new Set(['card', 'ambient', 'pill', 'strip', 'split']);
const AUDIO_POSITIONS: ReadonlySet<string> = new Set([
  'inline', 'top-bar', 'bottom-bar', 'top-left', 'top-right', 'bottom-left', 'bottom-right',
]);
const VIDEO_INLINE_LAYOUTS: ReadonlySet<string> = new Set(['card', 'overlay', 'split', 'compact']);
const VIDEO_COMPANION_POS: ReadonlySet<string> = new Set([
  'bottom', 'top', 'floating-left', 'floating-right', 'hidden',
]);

/** Registers `<naija-ad>` (or a custom tag name) safely once in browsers supporting Custom Elements. */
export function defineNaijaAdElement(createAdsFn: AdsFactory, tagName = 'naija-ad'): void {
  if (typeof customElements === 'undefined' || typeof HTMLElement === 'undefined') return;
  if (customElements.get(tagName)) return;

  class NaijaAdElement extends HTMLElement {
    private sdk: NaijaAds | null = null;
    private mounted: MountedAd | null = null;

    connectedCallback(): void {
      this.teardown();
      const appId = this.getAttribute('app-id')?.trim();
      const placementId = this.getAttribute('placement-id')?.trim();
      if (!appId || !placementId) return;

      const rawFormat = this.getAttribute('format')?.trim() ?? 'banner';
      const format: InlineAdFormat =
        rawFormat === 'native' ||
        rawFormat === 'audio' ||
        rawFormat === 'interstitial' ||
        rawFormat === 'rewarded'
          ? rawFormat
          : 'banner';
      const rawMode = this.getAttribute('mode')?.trim();
      const mode: AdMode = rawMode === 'live' ? 'live' : 'test';
      const baseUrl = this.getAttribute('base-url')?.trim() || undefined;

      const rawTheme = this.getAttribute('theme')?.trim();
      const themeMode: ThemeMode =
        rawTheme === 'dark' || rawTheme === 'light' || rawTheme === 'auto' ? rawTheme : 'auto';
      const accentColor = this.getAttribute('accent')?.trim() || undefined;

      const rawLayout = this.getAttribute('layout')?.trim();
      const bannerLayout: BannerLayout | undefined =
        rawLayout === 'anchored' || rawLayout === 'inline' ? rawLayout : undefined;
      const nativeLayout: NativeLayout | undefined =
        rawLayout === 'card' || rawLayout === 'compact' || rawLayout === 'tile' ? rawLayout : undefined;
      const audioPlaybackMode: AudioPlaybackMode | undefined =
        rawLayout === 'ambient' || rawLayout === 'card' ? rawLayout : undefined;

      const rawPos = this.getAttribute('position')?.trim();
      const rawControls = this.getAttribute('controls-align')?.trim();
      const rawComp = this.getAttribute('companion-position')?.trim();
      const rawCta = this.getAttribute('cta-label')?.trim() || undefined;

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
            }
          : undefined;

      const rawPresentation = this.getAttribute('presentation')?.trim();
      const rawHudPos = this.getAttribute('hud-position')?.trim();
      const rawHudAlign = this.getAttribute('hud-align')?.trim();
      const rawEndCardPos = this.getAttribute('end-card-position')?.trim();
      const rawAspect = this.getAttribute('aspect-ratio')?.trim() || undefined;

      const videoUi: VideoUILayout | undefined =
        format === 'interstitial' || format === 'rewarded'
          ? {
              presentation: (rawPresentation === 'fullscreen' ? 'fullscreen' : 'inline') as VideoPresentation,
              ...(rawLayout && VIDEO_INLINE_LAYOUTS.has(rawLayout)
                ? { inlineLayout: rawLayout as VideoInlineLayout }
                : {}),
              ...(rawHudPos === 'top' || rawHudPos === 'bottom'
                ? { hudPosition: rawHudPos as VideoHudPosition }
                : {}),
              ...(rawHudAlign === 'split' || rawHudAlign === 'left' || rawHudAlign === 'right'
                ? { hudAlign: rawHudAlign as VideoHudAlign }
                : {}),
              ...(rawComp && VIDEO_COMPANION_POS.has(rawComp)
                ? { companionPosition: rawComp as VideoCompanionPosition }
                : {}),
              ...(rawEndCardPos === 'center' || rawEndCardPos === 'bottom-sheet' || rawEndCardPos === 'top-sheet'
                ? { endCardPosition: rawEndCardPos as VideoEndCardPosition }
                : {}),
              ...(rawAspect ? { aspectRatio: rawAspect } : {}),
            }
          : undefined;

      this.style.display = 'block';
      this.style.width = '100%';

      this.sdk = createAdsFn({
        appId,
        baseUrl,
        mode,
        theme: { mode: themeMode, ...(accentColor ? { accentColor } : {}) },
      });
      this.mounted = this.sdk.mount(this, {
        placementId,
        format,
        bannerLayout,
        nativeLayout,
        audioPlaybackMode,
        audioUi,
        videoUi,
        theme: { mode: themeMode, ...(accentColor ? { accentColor } : {}) },
        collapseOnNoFill: this.getAttribute('collapse-on-no-fill') !== 'false',
        onFill: (ad) => this.dispatchEvent(new CustomEvent('naija:fill', { detail: { impressionId: ad.impressionId }, bubbles: true })),
        onNoFill: (reason) => this.dispatchEvent(new CustomEvent('naija:nofill', { detail: { reason }, bubbles: true })),
        onImpression: (impressionId) => this.dispatchEvent(new CustomEvent('naija:impression', { detail: { impressionId }, bubbles: true })),
        onClick: (url) => this.dispatchEvent(new CustomEvent('naija:click', { detail: { url }, bubbles: true })),
        onRewarded: (outcome) => this.dispatchEvent(new CustomEvent('naija:rewarded', { detail: outcome, bubbles: true })),
        onDismissed: () => this.dispatchEvent(new CustomEvent('naija:dismissed', { bubbles: true })),
        onError: (error) => this.dispatchEvent(new CustomEvent('naija:error', { detail: { error }, bubbles: true })),
      });
    }

    disconnectedCallback(): void {
      this.teardown();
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
