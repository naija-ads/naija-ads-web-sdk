/**
 * Declarative `<naija-ad>` Web Component (ADR 0028):
 * Drop one tag anywhere in HTML, React, Vue, Svelte, or plain pages — zero
 * CSS size guessing, automatic dark/light theme matching, automatic cleanup
 * on disconnect, and graceful collapse on `no_fill`.
 *
 * Example:
 *   <naija-ad app-id="app_123" placement-id="plc_456" format="banner" mode="test"></naija-ad>
 */
import type { NaijaAds } from './index';
import type { InlineAdFormat, MountedAd } from './mount';
import type { AdMode, AudioPlaybackMode, BannerLayout, NativeLayout } from './types';
import type { ThemeMode } from './theme';

export type AdsFactory = (config: {
  appId: string;
  baseUrl?: string;
  mode?: AdMode;
  theme?: { mode?: ThemeMode; accentColor?: string };
}) => NaijaAds;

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
        rawFormat === 'native' || rawFormat === 'audio' ? rawFormat : 'banner';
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
        theme: { mode: themeMode, ...(accentColor ? { accentColor } : {}) },
        collapseOnNoFill: this.getAttribute('collapse-on-no-fill') !== 'false',
        onFill: (ad) => this.dispatchEvent(new CustomEvent('naija:fill', { detail: { impressionId: ad.impressionId }, bubbles: true })),
        onNoFill: (reason) => this.dispatchEvent(new CustomEvent('naija:nofill', { detail: { reason }, bubbles: true })),
        onImpression: (impressionId) => this.dispatchEvent(new CustomEvent('naija:impression', { detail: { impressionId }, bubbles: true })),
        onClick: (url) => this.dispatchEvent(new CustomEvent('naija:click', { detail: { url }, bubbles: true })),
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
