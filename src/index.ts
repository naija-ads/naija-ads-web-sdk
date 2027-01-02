/**
 * 9ja Ads Web SDK v0.6 — public surface:
 *   NaijaAds.initialize({ appId, baseUrl?, mode?, theme? })
 *   NaijaAds.configureAds({ appId, ... })                          // page-wide defaults for <naija-ad>
 *   NaijaAds.createAds({ appId, ... })
 *   ads.mount(containerOrSelector, { placementId, format, ... })   // zero-guesswork inline/docked/anchor mount
 *   defineNaijaAdElement()                                         // reactive declarative <naija-ad> element
 *   ads.loadBanner / loadNative / loadAudio / loadInterstitial / loadRewarded
 *   ads.preloadInterstitial / preloadRewarded                      // AdMob-style preload (null on no_fill)
 *   ads.on('overlay:open' | 'overlay:close', handler)              // pause/resume game loop or website audio
 *   ads.destroyAll()
 *
 * Everything money- or auction-related happens server-side; this SDK only
 * requests, renders, attests and reports (AGENTS.md §6.4). APP_ID is public;
 * no secret ever lives here (§6.7).
 */
import type { AdDeps, AdEventHandler, BaseAd } from './base';
import { Emitter } from './base';
import { AudioAd } from './audio';
import type { AudioOptions } from './audio';
import {
  BannerAd,
  DEFAULT_REFRESH_MS,
  MIN_REFRESH_MS,
  defaultWidthForBannerPosition,
  inferBannerLayout,
  isOutOfPageBannerPosition,
  validateBannerOptions,
} from './banner';
import type { BannerOptions } from './banner';
import { ApiClient } from './client';
import { defineNaijaAdElement as registerCustomElement } from './element';
import { isNaijaAdsError, NaijaAdsError } from './errors';
import { InterstitialAd } from './interstitial';
import type { InterstitialOptions } from './interstitial';
import { applySlotPlaceholder, mountSlot } from './mount';
import type { InlineAdFormat, MountedAd, MountedInstance, MountOptions } from './mount';
import { NativeAd } from './native';
import type { NativeAssetSnapshot, NativeOptions } from './native';
import { detectDeviceType, detectOrientation, measureWidthDp, slotHeightDp } from './render';
import { RewardedAd } from './rewarded';
import type { RewardedOptions } from './rewarded';
import { getSessionId } from './session';
import { resolveTheme } from './theme';
import type { AdTheme, ResolvedTheme, ThemeMode } from './theme';
import type {
  AdMode,
  AdResponse,
  AdType,
  BannerLayout,
  DeviceType,
} from './types';
import { VERSION } from './version';

export { VERSION, resolveTheme, DEFAULT_REFRESH_MS, MIN_REFRESH_MS };
export { isNaijaAdsError, NaijaAdsError } from './errors';
export type { ErrorCode } from './errors';
export type { AdEventHandler, AdEventMap, ClickEvent, ImpressionEvent, RefreshEvent } from './base';
export type { AdTheme, ResolvedTheme, ThemeMode };
export type {
  AdMode,
  AdResponse,
  AdType,
  AudioCompanionPosition,
  AudioControlsAlign,
  AudioDockPosition,
  AudioLayout,
  AudioPlaybackMode,
  AudioUILayout,
  BannerFrameStyle,
  BannerLayout,
  BannerPosition,
  BannerScaling,
  Creative,
  DeviceType,
  EventAck,
  NativeAssets,
  NativeLayout,
  RewardResult,
  SlotPlaceholder,
  TrackInfo,
  VideoCard,
  VideoCompanionLayout,
  VideoCompanionPosition,
  VideoEndCardPosition,
  VideoHudAlign,
  VideoHudPosition,
  VideoLayoutPreset,
  VideoUILayout,
  ViewportOrientation,
} from './types';
export type { BannerAd, BannerCreativeSnapshot, BannerCustomRenderer, BannerOptions } from './banner';
export type { AudioAd, AudioAssetSnapshot, AudioOptions } from './audio';
export type { NativeAd, NativeAssetSnapshot, NativeOptions };
export type { InterstitialAd, InterstitialOptions, InterstitialOutcome, VideoAssetSnapshot } from './interstitial';
export type { RewardOutcome, RewardedAd, RewardedOptions } from './rewarded';
export type { InlineAdFormat, MountedAd, MountedInstance, MountOptions };

/** Production API host. */
export const DEFAULT_BASE_URL = 'https://api.9jaads.com';
/** Staging API host for integration testing against staging inventory. */
export const STAGING_BASE_URL = 'https://api-staging.9jaads.com';

export interface NaijaAdsConfig {
  /** Public APP_ID from the dashboard. Never a secret. */
  appId: string;
  /** Naija Ads API base URL. Optional; defaults to DEFAULT_BASE_URL. */
  baseUrl?: string;
  /** 'test' (default, safe) or 'live'. Live requires an approved app + developer (ADR 0004). */
  mode?: AdMode;
  /** Send client_ts with events (diagnostic only, ADR 0010). Default false. */
  includeClientTime?: boolean;
  /** Log request/fill/event lifecycle to console.debug. Default false. */
  debug?: boolean;
  /** Global design-token theme applied to all ad formats unless overridden per slot (ADR 0027). */
  theme?: AdTheme;
}

export interface OverlayEvent {
  adType: 'interstitial' | 'rewarded';
  placementId: string;
  impressionId: string;
}

export interface SdkEventMap {
  'overlay:open': OverlayEvent;
  'overlay:close': OverlayEvent;
  [event: string]: unknown;
}

export interface NaijaAds {
  readonly sessionId: string;
  /** Subscribe to SDK-level lifecycle events (`overlay:open`, `overlay:close`). */
  on<K extends keyof SdkEventMap>(event: K, handler: AdEventHandler<SdkEventMap[K]>): this;
  /** Unsubscribe from SDK-level lifecycle events. */
  off<K extends keyof SdkEventMap>(event: K, handler: AdEventHandler<SdkEventMap[K]>): this;
  /** Zero-guesswork drop-in inline/docked/anchor mount (auto-measures, auto-themes, collapses cleanly on no_fill). */
  mount(target: HTMLElement | string | null, options: MountOptions): MountedAd;
  loadBanner(placementId: string, options?: BannerOptions): Promise<BannerAd>;
  loadInterstitial(placementId: string, options?: InterstitialOptions): Promise<InterstitialAd>;
  loadRewarded(placementId: string, options?: RewardedOptions): Promise<RewardedAd>;
  /** AdMob-style preload: returns the ready ad or `null` on normal `no_fill`. */
  preloadInterstitial(placementId: string, options?: InterstitialOptions): Promise<InterstitialAd | null>;
  /** AdMob-style preload: returns the ready ad or `null` on normal `no_fill`. */
  preloadRewarded(placementId: string, options?: RewardedOptions): Promise<RewardedAd | null>;
  loadAudio(placementId: string, options?: AudioOptions): Promise<AudioAd>;
  loadNative(placementId: string, options?: NativeOptions): Promise<NativeAd>;
  /** Tears down every ad created by this instance (timers, overlays, media). */
  destroyAll(): void;
}

let instance: Impl | null = null;
let configuredDefaults: Partial<NaijaAdsConfig> | null = null;

/**
 * Sets page-wide defaults (`appId`, `mode`, `baseUrl`, `theme`) consumed
 * automatically by `<naija-ad>` Web Components when individual tags omit them.
 */
export function configureAds(config: Partial<NaijaAdsConfig>): void {
  configuredDefaults = { ...configuredDefaults, ...config };
}

/** Returns any page-wide defaults set via `configureAds()` or `initialize()`. */
export function getConfiguredAds(): Partial<NaijaAdsConfig> | null {
  return configuredDefaults ? { ...configuredDefaults } : null;
}

function validateAndCreate(config: NaijaAdsConfig): Impl {
  if (typeof config?.appId !== 'string' || config.appId.length === 0 || config.appId.length > 128) {
    throw new NaijaAdsError(
      'invalid_config',
      'appId is required (max 128 characters). Copy the APP_ID from the Naija Ads dashboard.',
    );
  }
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
  if (typeof baseUrl !== 'string' || !/^https?:\/\//i.test(baseUrl)) {
    throw new NaijaAdsError(
      'invalid_config',
      `baseUrl must be an http(s) URL pointing at the Naija Ads API (default: ${DEFAULT_BASE_URL}).`,
    );
  }
  const mode: AdMode = config.mode ?? 'test';
  if (mode !== 'test' && mode !== 'live') {
    throw new NaijaAdsError('invalid_config', 'mode must be "test" or "live".');
  }
  return new Impl(
    new ApiClient({
      appId: config.appId,
      baseUrl,
      mode,
      includeClientTime: config.includeClientTime,
      debug: config.debug,
    }),
    getSessionId(),
    config.theme,
  );
}

/** Creates an isolated SDK instance without affecting the global singleton. */
export function createAds(config: NaijaAdsConfig): NaijaAds {
  return validateAndCreate(config);
}

/** Registers the declarative `<naija-ad>` custom HTML element in the current window. */
export function defineNaijaAdElement(tagName = 'naija-ad'): void {
  registerCustomElement((cfg) => createAds(cfg), tagName, getConfiguredAds);
}

/** Creates (or replaces) the global SDK instance and updates `<naija-ad>` page defaults. `mode` defaults to 'test'. */
export function initialize(config: NaijaAdsConfig): NaijaAds {
  const next = validateAndCreate(config);
  configuredDefaults = { ...config };
  instance?.destroyAll();
  instance = next;
  return instance;
}

/** Returns the current instance or throws with setup instructions. */
export function getInitialized(): NaijaAds {
  if (!instance) {
    throw new NaijaAdsError(
      'invalid_config',
      'Call NaijaAds.initialize({ appId, baseUrl }) before loading ads.',
    );
  }
  return instance;
}

function noFillError(placementId: string, response: AdResponse): NaijaAdsError {
  const reason = response.reason ?? 'unknown';
  return new NaijaAdsError('no_fill', `No ad filled placement ${placementId} (${reason}).`, { reason });
}

class Impl implements NaijaAds {
  readonly sessionId: string;
  private readonly client: ApiClient;
  private readonly defaultTheme?: AdTheme;
  private readonly ads = new Set<BaseAd>();
  private readonly events = new Emitter();
  /** Bumped by destroyAll() so loads still in flight cannot render afterwards. */
  private epoch = 0;

  constructor(client: ApiClient, sessionId: string, defaultTheme?: AdTheme) {
    this.client = client;
    this.sessionId = sessionId;
    this.defaultTheme = defaultTheme;
  }

  on<K extends keyof SdkEventMap>(event: K, handler: AdEventHandler<SdkEventMap[K]>): this {
    this.events.on(String(event), handler as AdEventHandler);
    return this;
  }

  off<K extends keyof SdkEventMap>(event: K, handler: AdEventHandler<SdkEventMap[K]>): this {
    this.events.off(String(event), handler as AdEventHandler);
    return this;
  }

  private mergeTheme(slotTheme?: AdTheme): AdTheme | undefined {
    if (!this.defaultTheme && !slotTheme) return undefined;
    return { ...this.defaultTheme, ...slotTheme };
  }

  mount(target: HTMLElement | string | null, options: MountOptions): MountedAd {
    return mountSlot(this, target, { ...options, theme: options.theme ?? { mode: 'auto', ...this.defaultTheme } });
  }

  async loadBanner(placementId: string, options: BannerOptions = {}): Promise<BannerAd> {
    validateBannerOptions(options);
    const outOfPage = isOutOfPageBannerPosition(options.position);
    const inferredLayout: BannerLayout | undefined = inferBannerLayout(options);
    const clearPlaceholder = !outOfPage
      ? applySlotPlaceholder(options.container, options.placeholder, inferredLayout)
      : () => {};

    try {
      const requestFor = (slot: HTMLElement | null, layout = inferredLayout): Promise<AdResponse> => {
        const width =
          options.widthDp ??
          (outOfPage ? defaultWidthForBannerPosition(options.position) : measureWidthDp(slot));
        if (slot && !outOfPage && width === undefined) {
          return Promise.reject(new NaijaAdsError(
            'invalid_config',
            'The banner container has no measurable width. Render it in layout before calling loadBanner().',
          ));
        }
        return this.request(
          placementId,
          'banner',
          width,
          width === undefined ? undefined : slotHeightDp(layout, outOfPage ? null : slot, options.maxHeightDp),
          options.deviceType ?? detectDeviceType(),
          options.signal,
        );
      };
      const response = await requestFor(options.container ?? null);
      const resolvedLayout = response.bannerLayout ?? inferredLayout;
      let adRef: BannerAd | undefined;
      const deps: BannerDepsInternal = {
        client: this.client,
        sessionId: this.sessionId,
        response,
        onDestroy: () => {
          if (adRef) this.ads.delete(adRef);
        },
        reload: (slot) => requestFor(slot, resolvedLayout),
      };
      const ad = new BannerAd(deps, placementId, {
        ...options,
        layout: resolvedLayout,
        theme: this.mergeTheme(options.theme),
      });
      adRef = ad;
      this.ads.add(ad);
      if (options.container || outOfPage) {
        await this.present(ad, () => ad.show(options.container), options.signal);
      }
      return ad;
    } finally {
      clearPlaceholder();
    }
  }

  async loadInterstitial(placementId: string, options: InterstitialOptions = {}): Promise<InterstitialAd> {
    const response = await this.request(placementId, 'interstitial');
    let adRef: InterstitialAd | undefined;
    const deps: AdDeps = {
      client: this.client,
      sessionId: this.sessionId,
      response,
      onDestroy: () => {
        if (adRef) this.ads.delete(adRef);
      },
    };
    const ad = new InterstitialAd(
      deps,
      placementId,
      { ...options, theme: this.mergeTheme(options.theme) },
      {
        onOverlayOpen: () =>
          this.events.emit('overlay:open', {
            adType: 'interstitial',
            placementId,
            impressionId: ad.impressionId,
          }),
        onOverlayClose: () =>
          this.events.emit('overlay:close', {
            adType: 'interstitial',
            placementId,
            impressionId: ad.impressionId,
          }),
      },
    );
    adRef = ad;
    this.ads.add(ad);
    return ad;
  }

  async preloadInterstitial(placementId: string, options: InterstitialOptions = {}): Promise<InterstitialAd | null> {
    try {
      return await this.loadInterstitial(placementId, options);
    } catch (err) {
      if (isNaijaAdsError(err) && err.code === 'no_fill') return null;
      throw err;
    }
  }

  async loadRewarded(placementId: string, options: RewardedOptions = {}): Promise<RewardedAd> {
    const response = await this.request(placementId, 'rewarded');
    let adRef: RewardedAd | undefined;
    const deps: AdDeps = {
      client: this.client,
      sessionId: this.sessionId,
      response,
      onDestroy: () => {
        if (adRef) this.ads.delete(adRef);
      },
    };
    const ad = new RewardedAd(
      deps,
      placementId,
      { ...options, theme: this.mergeTheme(options.theme) },
      {
        onOverlayOpen: () =>
          this.events.emit('overlay:open', {
            adType: 'rewarded',
            placementId,
            impressionId: ad.impressionId,
          }),
        onOverlayClose: () =>
          this.events.emit('overlay:close', {
            adType: 'rewarded',
            placementId,
            impressionId: ad.impressionId,
          }),
      },
    );
    adRef = ad;
    this.ads.add(ad);
    return ad;
  }

  async preloadRewarded(placementId: string, options: RewardedOptions = {}): Promise<RewardedAd | null> {
    try {
      return await this.loadRewarded(placementId, options);
    } catch (err) {
      if (isNaijaAdsError(err) && err.code === 'no_fill') return null;
      throw err;
    }
  }

  async loadAudio(placementId: string, options: AudioOptions = {}): Promise<AudioAd> {
    const response = await this.request(placementId, 'audio', undefined, undefined, undefined, options.signal);
    let adRef: AudioAd | undefined;
    const deps: AdDeps = {
      client: this.client,
      sessionId: this.sessionId,
      response,
      onDestroy: () => {
        if (adRef) this.ads.delete(adRef);
      },
    };
    const ad = new AudioAd(deps, placementId, { ...options, theme: this.mergeTheme(options.theme) });
    adRef = ad;
    this.ads.add(ad);
    if (options.container || (options.ui?.position && options.ui.position !== 'inline')) {
      await this.present(ad, () => ad.show(options.container), options.signal);
    }
    return ad;
  }

  async loadNative(placementId: string, options: NativeOptions = {}): Promise<NativeAd> {
    const response = await this.request(placementId, 'native', undefined, undefined, undefined, options.signal);
    let adRef: NativeAd | undefined;
    const deps: AdDeps = {
      client: this.client,
      sessionId: this.sessionId,
      response,
      onDestroy: () => {
        if (adRef) this.ads.delete(adRef);
      },
    };
    const ad = new NativeAd(deps, placementId, { ...options, theme: this.mergeTheme(options.theme) });
    adRef = ad;
    this.ads.add(ad);
    const { container } = options;
    if (container) await this.present(ad, () => ad.show(container), options.signal);
    return ad;
  }

  /** Shows an ad during load; a cancelled or failed show leaves nothing behind. */
  private async present(ad: BaseAd, show: () => Promise<void>, signal?: AbortSignal): Promise<void> {
    const cancel = (): void => ad.destroy();
    signal?.addEventListener('abort', cancel);
    try {
      await show();
    } catch (err) {
      ad.destroy();
      throw err;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  destroyAll(): void {
    this.epoch += 1;
    for (const ad of [...this.ads]) ad.destroy();
    this.ads.clear();
  }

  private async request(
    placementId: string,
    adType: AdType,
    slotWidthDp?: number,
    slotHeightDp?: number,
    deviceType?: DeviceType,
    signal?: AbortSignal,
  ): Promise<AdResponse> {
    const epoch = this.epoch;
    const response = await this.client.requestAd({
      placementId,
      adType,
      sessionId: this.sessionId,
      slotWidthDp,
      slotHeightDp,
      deviceType: deviceType ?? detectDeviceType(),
      orientation: detectOrientation(),
    });
    if (epoch !== this.epoch || signal?.aborted) {
      throw new NaijaAdsError('destroyed', 'This load was cancelled before the ad rendered.');
    }
    if (!response.fill) throw noFillError(placementId, response);
    return response;
  }
}

/** Banner deps add a reload callback; structurally compatible with AdDeps. */
type BannerDepsInternal = AdDeps & { reload: (slot: HTMLElement | null) => Promise<AdResponse> };
