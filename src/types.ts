/**
 * Contract types. Wire types mirror the backend JSON exactly
 * (internal/ads in naija-ads-backend); public types are the camelCase
 * surface the SDK hands to developers. Renaming a wire field is a
 * cross-repo change — it needs a backend RFC (AGENTS.md §4).
 */

export type AdMode = 'test' | 'live';
export type AdType = 'banner' | 'interstitial' | 'rewarded' | 'audio' | 'native';
export type DeviceType = 'phone' | 'tablet' | 'desktop';
export type ViewportOrientation = 'portrait' | 'landscape';
export type BannerLayout = 'anchored' | 'inline';
export type BannerScaling = 'fixed' | 'fluid';
export type NativeLayout = 'card' | 'compact' | 'tile' | 'feed' | 'banner';
export type AudioPlaybackMode = 'card' | 'ambient';

/**
 * Standardized website & game banner positioning modeled on Google Publisher Tag
 * (`TOP_ANCHOR`, `BOTTOM_ANCHOR`, `LEFT_SIDE_RAIL`, `RIGHT_SIDE_RAIL`) and
 * Unity / AdMob (`BannerPosition` 7-point HUD anchors).
 */
export type BannerPosition =
  | 'inline'
  | 'top-anchor'
  | 'bottom-anchor'
  | 'left-rail'
  | 'right-rail'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

/** Controls how the mandatory Sponsored attribution sits around a banner frame. */
export type BannerFrameStyle = 'clean' | 'labeled' | 'overlay';

/** Controls pre-fill layout reservation to prevent Cumulative Layout Shift (CLS) on websites. */
export type SlotPlaceholder = 'reserve' | 'skeleton' | 'none';

/**
 * Full-screen video presentation preset:
 *  - `'auto'` (default): YouTube In-Stream layout on landscape/desktop, AdMob/Shorts docked layout on portrait mobile.
 *  - `'youtube'`: Bottom-left single-row advertiser chip + bottom-right Skip dock above progress scrubber.
 *  - `'admob'`: Top-right SVG radial countdown ring -> Close/Claim + bottom full-width glass bar.
 *  - `'minimal'`: Ultra-clean pill CTA + top HUD only.
 */
export type VideoLayoutPreset = 'auto' | 'youtube' | 'admob' | 'minimal';

/** Full-screen native UI & positioning controls for Video ads (Interstitial & Rewarded). */
export type VideoHudPosition = 'top' | 'bottom';
export type VideoHudAlign = 'split' | 'left' | 'right';
export type VideoCompanionPosition = 'bottom' | 'top' | 'floating-left' | 'floating-right' | 'hidden';
export type VideoCompanionLayout = 'bar' | 'card' | 'pill';
export type VideoEndCardPosition = 'center' | 'bottom-sheet' | 'top-sheet';

export interface VideoUILayout {
  /** High-level layout preset ('auto' | 'youtube' | 'admob' | 'minimal'). Default 'auto'. */
  preset?: VideoLayoutPreset;
  /** Vertical placement of the HUD bar (Sponsored + Skip/Reward + Close). Default 'top'. */
  hudPosition?: VideoHudPosition;
  /** Horizontal arrangement of the HUD bar ('split' | 'left' | 'right'). Default 'split'. */
  hudAlign?: VideoHudAlign;
  /** Placement of the native sponsor overlay during full-screen playback. */
  companionPosition?: VideoCompanionPosition;
  /** Native UI layout for the sponsor overlay ('bar' | 'card' | 'pill'). */
  companionLayout?: VideoCompanionLayout;
  /** Post-video End Card placement ('center' | 'bottom-sheet' | 'top-sheet'). Default 'center'. */
  endCardPosition?: VideoEndCardPosition;
}

/** Visual layout & viewport-docking controls for Audio / Song ads. */
export type AudioLayout = 'card' | 'ambient' | 'pill' | 'strip' | 'split';
export type AudioDockPosition =
  | 'inline'
  | 'top-bar'
  | 'bottom-bar'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';
export type AudioControlsAlign = 'left' | 'right';
export type AudioCompanionPosition = 'top' | 'bottom' | 'left' | 'right';

export interface AudioUILayout {
  /** Structural layout preset ('card' | 'ambient' | 'pill' | 'strip' | 'split'). */
  layout?: AudioLayout;
  /** Where the player sits: 'inline' in container (default), or fixed/docked to a viewport edge or corner. */
  position?: AudioDockPosition;
  /** Place play button on the 'left' (default) or 'right' side of the controls row. */
  controlsAlign?: AudioControlsAlign;
  /** Place companion banner/artwork 'top' (default), 'bottom', 'left', or 'right' relative to controls. */
  companionPosition?: AudioCompanionPosition;
  /** Pixel offset from viewport edge when docked/floating (default 12px). */
  offset?: { x?: number; y?: number };
  /** Custom CTA button label (default 'Visit'). */
  ctaLabel?: string;
  /** Allow website visitors to collapse a docked audio player into a compact mini-pill (default true when docked). */
  collapsible?: boolean;
}

// ---------------------------------------------------------------------------
// Wire types (snake_case, exactly as the Go server encodes them)
// ---------------------------------------------------------------------------

export interface AdRequestWire {
  app_id: string;
  placement_id: string;
  ad_type: string;
  session_id: string;
  mode: string;
  context: {
    country?: string;
    location?: string;
    category?: string;
    slot_width_dp?: number;
    slot_height_dp?: number;
    device_type?: string;
    orientation?: ViewportOrientation;
  };
}

export interface TrackWire {
  title?: string | null;
  artist?: string | null;
  genre?: string | null;
  mood?: string | null;
  is_explicit?: boolean;
}

export interface NativeWire {
  headline: string;
  body: string;
  cta_label: string;
  brand_name: string;
}

export interface VideoCardWire {
  brand_name?: string | null;
  headline?: string | null;
  body?: string | null;
  cta_label?: string | null;
}

export interface CreativeWire {
  kind: string;
  mime_type: string;
  url: string;
  width?: number;
  height?: number;
  duration_ms?: number;
  poster_url?: string | null;
  companion_url?: string | null;
  companion_size?: string | null;
  icon_url?: string | null;
  pixel_ratio?: number;
  track?: TrackWire | null;
  native?: NativeWire | null;
  video_card?: VideoCardWire | null;
  skip_after_ms?: number | null;
  reward_after_ms?: number | null;
}

export interface AdResponseWire {
  fill: boolean;
  test?: boolean;
  reason?: string;
  impression_id?: string;
  ad_type?: string;
  banner_size?: string | null;
  banner_layout?: string | null;
  banner_scaling?: string | null;
  expires_in?: number;
  creative?: CreativeWire;
  click_url?: string | null;
  render_token?: string;
}

export interface EventWire {
  event_id: string;
  event_type: string;
  impression_id: string;
  placement_id: string;
  session_id: string;
  mode: string;
  /** Live impressions must carry the render token issued at request time (ADR 0010). */
  render_token?: string;
  /** Diagnostic only (ADR 0010); omitted by default so device clocks cannot reject events. */
  client_ts?: string;
  /** Required only for viewability observations (ADR 0018/0022). */
  visible_fraction_bps?: number;
  continuous_visible_ms?: number;
  audible?: boolean;
}

export interface RewardWire {
  status: 'confirmed' | 'rejected';
  reason?: string | null;
  reward_token?: string | null;
  impression_id: string;
}

export interface EventAckWire {
  accepted: boolean;
  duplicate?: boolean;
  reward?: RewardWire | null;
}

// ---------------------------------------------------------------------------
// Public types (camelCase SDK surface)
// ---------------------------------------------------------------------------

export interface TrackInfo {
  title?: string;
  artist?: string;
  genre?: string;
  mood?: string;
  isExplicit: boolean;
}

export interface NativeAssets {
  headline: string;
  body: string;
  ctaLabel: string;
  brandName: string;
}

export interface VideoCard {
  brandName?: string;
  headline?: string;
  body?: string;
  ctaLabel?: string;
}

export interface Creative {
  kind: 'image' | 'gif' | 'video' | 'audio' | 'native' | string;
  mimeType: string;
  url: string;
  width?: number;
  height?: number;
  durationMs?: number;
  posterUrl?: string;
  companionUrl?: string;
  companionSize?: string;
  iconUrl?: string;
  pixelRatio?: number;
  track?: TrackInfo;
  native?: NativeAssets;
  videoCard?: VideoCard;
  skipAfterMs?: number;
  rewardAfterMs?: number;
}

export interface AdResponse {
  fill: boolean;
  test: boolean;
  reason?: string;
  impressionId?: string;
  adType?: string;
  bannerSize?: string | null;
  bannerLayout?: BannerLayout | null;
  bannerScaling?: BannerScaling;
  expiresIn?: number;
  creative?: Creative;
  clickUrl?: string | null;
  renderToken?: string;
}

export interface RewardResult {
  status: 'confirmed' | 'rejected';
  reason?: string;
  rewardToken?: string;
  impressionId: string;
}

export interface EventAck {
  accepted: boolean;
  duplicate: boolean;
  reward?: RewardResult;
}

/** Maps one wire response to the public surface. Unknown fields are dropped. */
export function mapAdResponse(wire: AdResponseWire): AdResponse {
  return {
    fill: wire.fill === true,
    test: wire.test === true,
    reason: wire.reason,
    impressionId: wire.impression_id,
    adType: wire.ad_type,
    bannerSize: wire.banner_size ?? null,
    bannerLayout:
      wire.banner_layout === 'anchored' || wire.banner_layout === 'inline'
        ? wire.banner_layout
        : null,
    bannerScaling: wire.banner_scaling === 'fluid' ? 'fluid' : 'fixed',
    expiresIn: wire.expires_in,
    creative: wire.creative ? mapCreative(wire.creative) : undefined,
    clickUrl: wire.click_url ?? null,
    renderToken: wire.render_token,
  };
}

function mapCreative(w: CreativeWire): Creative {
  return {
    kind: w.kind,
    mimeType: w.mime_type,
    url: w.url,
    width: w.width,
    height: w.height,
    durationMs: w.duration_ms,
    posterUrl: w.poster_url ?? undefined,
    companionUrl: w.companion_url ?? undefined,
    companionSize: w.companion_size ?? undefined,
    iconUrl: w.icon_url ?? undefined,
    pixelRatio: w.pixel_ratio,
    track: w.track
      ? {
          title: w.track.title ?? undefined,
          artist: w.track.artist ?? undefined,
          genre: w.track.genre ?? undefined,
          mood: w.track.mood ?? undefined,
          isExplicit: w.track.is_explicit === true,
        }
      : undefined,
    native: w.native
      ? {
          headline: w.native.headline,
          body: w.native.body,
          ctaLabel: w.native.cta_label,
          brandName: w.native.brand_name,
        }
      : undefined,
    videoCard: w.video_card
      ? {
          brandName: w.video_card.brand_name ?? undefined,
          headline: w.video_card.headline ?? undefined,
          body: w.video_card.body ?? undefined,
          ctaLabel: w.video_card.cta_label ?? undefined,
        }
      : undefined,
    skipAfterMs: typeof w.skip_after_ms === 'number' ? w.skip_after_ms : undefined,
    rewardAfterMs: typeof w.reward_after_ms === 'number' ? w.reward_after_ms : undefined,
  };
}

export function mapEventAck(wire: EventAckWire): EventAck {
  return {
    accepted: wire.accepted === true,
    duplicate: wire.duplicate === true,
    reward: wire.reward
      ? {
          status: wire.reward.status,
          reason: wire.reward.reason ?? undefined,
          rewardToken: wire.reward.reward_token ?? undefined,
          impressionId: wire.reward.impression_id,
        }
      : undefined,
  };
}
