/**
 * Headless core exports (`naija-ads-web-sdk/core`) for community framework
 * adapters and custom tooling (docs/SDK_DESIGN.md §2). Contains zero DOM
 * rendering code so adapters can share canonical HTTP, session, theme-token,
 * and error primitives.
 */
export { VERSION } from './version';
export { ApiClient } from './client';
export type { ClientConfig, DelayFn, FetchFn, RequestAdInput } from './client';
export { Emitter } from './base';
export type { AdDeps, AdEventHandler, AdEventMap, ClickEvent, ImpressionEvent } from './base';
export { HINTS, isNaijaAdsError, NaijaAdsError } from './errors';
export type { ErrorCode } from './errors';
export { getSessionId } from './session';
export { contrastRatio, parseSafeColor, resolveTheme, themeCssBlock } from './theme';
export type { AdTheme, ResolvedTheme, ThemeMode } from './theme';
export { mapAdResponse, mapEventAck } from './types';
export type {
  AdMode,
  AdRequestWire,
  AdResponse,
  AdResponseWire,
  AdType,
  AudioPlaybackMode,
  AudioUILayout,
  BannerFrameStyle,
  BannerLayout,
  BannerPosition,
  Creative,
  CreativeWire,
  DeviceType,
  EventAck,
  EventAckWire,
  EventWire,
  NativeAssets,
  NativeLayout,
  NativeWire,
  RewardResult,
  RewardWire,
  SlotPlaceholder,
  TrackInfo,
  TrackWire,
  VideoLayoutPreset,
  VideoUILayout,
} from './types';
export { uuid } from './uuid';
