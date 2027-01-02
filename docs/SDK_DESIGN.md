# Naija Ads SDK Design Specification (`SDK_DESIGN.md`)

> Single source of truth for `naija-ads-web-sdk` architecture, wire protocol, rendering invariants, theming guardrails, and building community/framework SDKs.
>
> Related ADRs: Backend `ADR 0004` (test/live isolation), `ADR 0010` (token binding & ordering), `ADR 0012` (adaptive banners), `ADR 0016` (minimization), `ADR 0018` (viewability), `ADR 0019` & `ADR 0026` (audio/song ads), `ADR 0022` & `ADR 0027` (canonical rendering, theming, native ads).

---

## 1. Design Principles

1. **Server owns money, targeting, and auctions.** The SDK never computes spend, never picks a winner, and never embeds secrets (`APP_ID` and `placement_id` are public identifiers).
2. **Closed-network, zero-tracking by default.** No third-party ad tags, no HTML creatives, no cross-site tracking cookies, no behavioral identifiers. Sessions are ephemeral per browser tab (`sessionStorage`).
3. **Layout-safe & tamper-resistant rendering.** Every rendered ad mounts inside a closed Shadow DOM (`mode: 'closed'`) with explicit geometry (`aspect-ratio` / containment), mandatory `"Sponsored"` disclosure, ≥44×44px accessible controls, and safe-area insets.
4. **Fail closed, never break the host app.** Network errors, timeouts, expired responses, and no-fills surface typed `NaijaAdsError` codes and never throw uncaught errors or attest an unpainted impression.
5. **Core vs. Renderer separation.** Protocol, session management, event ordering, and viewability math live in `naija-ads-web-sdk/core` so framework wrappers (React, Vue, Svelte, Phaser, Godot Web) and native/engine community SDKs share one canonical contract.

---

## 2. Package Architecture

```
naija-ads-web-sdk
├── naija-ads-web-sdk          # Full Web SDK (core + Shadow-DOM renderers for all 5 formats)
└── naija-ads-web-sdk/core     # Headless protocol client, session, types, theme validator, errors
```

| Layer | Modules | Responsibility |
| --- | --- | --- |
| **Core (headless)** | `client.ts`, `session.ts`, `errors.ts`, `types.ts`, `theme.ts`, `base.ts`, `viewability.ts` | HTTP calls, strict impression-before-event queue, expiration checks, theme token validation/contrast guardrails, typed event emitter |
| **Renderers (DOM)** | `render.ts`, `banner.ts`, `interstitial.ts`, `rewarded.ts`, `audio.ts`, `native.ts` | Closed Shadow DOM mounting, paint gating (`waitForPaint`), modal focus trapping, adaptive sizing, ambient audio ducking |

---

## 3. Wire Protocol

### 3.1 Requesting an Ad — `POST /v1/ads/request`

```json
{
  "app_id": "app_xxxxxxxx",
  "placement_id": "plc_xxxxxxxx",
  "ad_type": "banner | interstitial | rewarded | audio | native",
  "session_id": "ses_uuid",
  "mode": "test | live",
  "context": {
    "country": "NG",
    "location": "lagos",
    "slot_width_dp": 360,
    "slot_height_dp": 100,
    "device_type": "phone | tablet | desktop"
  }
}
```

**Response (fill):**
```json
{
  "fill": true,
  "test": false,
  "impression_id": "imp_...",
  "ad_type": "native",
  "expires_in": 600,
  "render_token": "hmac_token",
  "click_url": "https://advertiser.ng/offer",
  "creative": {
    "kind": "native",
    "mime_type": "image/png",
    "url": "https://cdn.../file.png",
    "icon_url": "https://cdn.../icon.png",
    "native": {
      "headline": "Fast transfers across Nigeria",
      "body": "Zero-fee instant transfers for small businesses.",
      "cta_label": "Open account",
      "brand_name": "KoloPay"
    }
  }
}
```

**Response (no-fill):** `{ "fill": false, "test": false, "reason": "no_campaigns | no_size_fits | excluded | curation_filtered | budget_unavailable | app_not_approved | developer_not_approved | app_paused" }`.
SDKs MUST map `fill: false` to `NaijaAdsError('no_fill', ..., { reason })`.

### 3.2 Reporting Events — `POST /v1/ads/events`

```json
{
  "event_id": "evt_uuid",
  "event_type": "impression | click | video_started | video_completed | audio_started | audio_q1 | audio_q2 | audio_q3 | audio_completed | viewability",
  "impression_id": "imp_...",
  "placement_id": "plc_...",
  "session_id": "ses_...",
  "mode": "test | live",
  "render_token": "hmac_token",
  "visible_fraction_bps": 8500,
  "continuous_visible_ms": 1200,
  "audible": true
}
```

**Strict Ordering & Integrity Rules (`ADR 0010`):**
1. **`impression` MUST be sent ONLY after the creative has actually decoded and painted** with connected, non-zero rendered geometry (2 animation frames).
2. **`impression` MUST be accepted before any `click`, `video_*`, `audio_*`, or `viewability` event.** Queue subsequent events behind the in-flight `impression` promise; drop them if `impression` fails or the ad is destroyed before paint.
3. **Every event gets a unique UUID `event_id`** so network retries are idempotent server-side.
4. **Never show an expired ad.** Track `loadedAt + expires_in * 1000` and reject `show()` with `NaijaAdsError('expired', ...)` once expired.
5. **Click URL binding (`ADR 0019`).** On user click, open **only** the `click_url` returned in the ad response (`noopener,noreferrer`). In `mode: "test"`, emit the `click` event without navigating away.

---

## 4. Format Lifecycles

| Format | Method | Rendering Model | Allowed Media Events | Viewability Threshold (server-evaluated) |
| --- | --- | --- | --- | --- |
| `banner` | `loadBanner(plc, opts)` | Inline Shadow DOM (`anchored` strips or `inline` rects), out-of-page sticky website `top-anchor` / `bottom-anchor` (with `document.body` padding reservation & collapse tab), desktop `left-rail` / `right-rail`, 6-point HUD corners, or custom canvas (`showCustom`); 60s visible-only auto-refresh | None | ≥5000 bps for ≥1000 ms |
| `interstitial` | `loadInterstitial(plc, opts)` | Edge-to-edge `100vw × 100dvh` fullscreen modal Shadow DOM with `preset: 'auto' \| 'youtube' \| 'admob' \| 'minimal'`, SVG radial countdown ring, playback-time 5s skip timer, tab-visibility auto-pause, and post-video End Card | `video_started`, `video_completed` (video only) | ≥5000 bps for ≥1000 ms (image) / ≥2000 ms (video) |
| `rewarded` | `loadRewarded(plc, opts)` | Edge-to-edge `100vw × 100dvh` fullscreen modal Shadow DOM with YouTube/AdMob presets, SVG radial countdown ring for first 50% of playback, server-verified `rewardToken` unlock halfway, and post-video End Card | `video_started`, `video_completed` | ≥5000 bps for ≥2000 ms |
| `audio` | `loadAudio(plc, opts)` | Vector-icon player (`card`, `ambient`, `pill`, `strip`, `split`) inline or viewport-docked with minimize-to-disc toggle and volume/ducking API | `audio_started`, `audio_q1`, `audio_q2`, `audio_q3`, `audio_completed` | Companion ≥5000 bps for ≥1000 ms + `audible` flag |
| `native` | `loadNative(plc, opts)` | Container-query responsive structured preset (`card` \| `compact` \| `tile` \| `feed` \| `banner`) inside closed Shadow DOM | None | ≥5000 bps for ≥1000 ms |

---

## 5. Design-Token Theming Contract (`AdTheme`)

Publishers can style ads to match their host app without breaking layout safety:

```ts
export interface AdTheme {
  mode?: 'light' | 'dark' | 'auto';
  surfaceColor?: string;   // Card / container background (hex or rgb)
  textColor?: string;      // Primary copy color
  mutedColor?: string;     // Secondary copy / track artist color
  accentColor?: string;    // Play button / CTA button / progress fill
  accentTextColor?: string;// Text on accent button (auto-contrasted if omitted)
  borderColor?: string;    // Container hairline border
  borderRadius?: number;   // Clamped to 0..24 px
  fontFamily?: string;     // Sanitized font stack
}
```

**Non-negotiable SDK Guardrails:**
- Invalid colors or CSS injection strings (containing `;`, `{`, `}`, `url(`, etc.) are rejected/ignored safely.
- Text-on-surface and accentText-on-accent contrast are checked against **WCAG AA (≥4.5:1)**; if a supplied pair fails contrast, the SDK automatically falls back to high-contrast `#111111` or `#ffffff`.
- `"Sponsored"` badge, close buttons (≥44×44px), and creative aspect ratios cannot be hidden or overridden.

---

## 6. Error Taxonomy (`NaijaAdsError`)

| `code` | Meaning | Recommended Host Action |
| --- | --- | --- |
| `invalid_config` | Bad `appId`, `baseUrl`, `mode`, or 0px banner container | Fix integration / wait for layout before calling `loadBanner` |
| `no_fill` | Valid request, no eligible ad (`err.reason` explains why) | Collapse/hide empty slot gracefully; do not tight-loop retry |
| `network` | Fetch failed or timed out (15s) after retries | Exponential backoff (≥5s) or retry on next screen transition |
| `temporarily_unavailable`, `retry` | Backend or gateway briefly unavailable, after retries | Retry on the next screen transition |
| `rate_limited` | Too many requests (`err.retryAfterMs` when sent) | Wait before requesting again |
| `unknown_placement`, `format_mismatch`, `invalid_field` | Request rejected; backend code passed through | Check app ID, placement ID and format |
| `creative_failed` | Image/video/audio failed to decode or timed out before paint | Do not assume impression was counted; hide slot |
| `expired` | `show()` called after `expires_in` elapsed | Call `load*()` again for a fresh fill |
| `destroyed` | Method called after `destroy()`, or the load was cancelled | Create a new ad instance |

---

## 7. Building a Community / Framework SDK

See [`COMMUNITY_SDKS.md`](../COMMUNITY_SDKS.md) and the `conformance/` test suite in this repository for:
1. How to wrap `naija-ads-web-sdk` for web frameworks (React, Next.js, Vue, Svelte, Phaser, PixiJS).
2. How to implement a native/engine SDK (Kotlin/Android, Swift/iOS, Flutter, Unity C#, Godot GDScript) against `/v1/ads/request` and `/v1/ads/events`.
3. How to run the **Naija Ads Conformance Harness** in CI to earn Verified Community SDK status.
