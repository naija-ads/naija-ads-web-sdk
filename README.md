# naija-ads-web-sdk

Canonical web SDK for **Naija Ads**: banner, interstitial, rewarded, audio/song, and structured native ads for web games/apps.

- Zero runtime dependencies; strict TypeScript; ESM (`naija-ads-web-sdk` + headless `naija-ads-web-sdk/core`) + browser IIFE.
- Closed Shadow DOM, `AdTheme` design tokens (WCAG AA contrast guardrails), visible sponsorship labels, keyboard controls, and safe-area-aware full-screen UI.
- Server-owned selection/reward logic; paint attestation, 60s default visible-only banner auto-refresh with zero-flicker swap, `showCustom()` for WebGL/Canvas, and ordered, idempotent events.
- Includes protocol conformance suite (`conformance/`), framework examples (`examples/`), zero-dep MCP DX server (`mcp/` — tools, resources, and guided prompts), and agent skill (`skills/naija-ads-sdk/`).
- Test mode uses the same event path and never bills or earns.

Build rules: [`AGENTS.md`](./AGENTS.md) · Decisions: [`docs/adr/`](./docs/adr/)

## Release status

Version **0.6.0** is prepared for the npm/CDN release and backend OpenAPI **0.5.0**. The registry package is not live until the release owner runs the reviewed publish workflow. Publication uses npm trusted publishing from the protected `npm` environment; no long-lived npm token is stored in this repository. For a pilot build today:

```bash
npm ci
npm pack
# install the generated naija-ads-web-sdk-0.6.0.tgz in the publisher app
```

After publication:

```bash
npm install naija-ads-web-sdk@^0.6.0
```

## Quickstart

```ts
import { initialize, isNaijaAdsError } from 'naija-ads-web-sdk';

const ads = initialize({
  appId: 'YOUR_APP_ID',
  // baseUrl is optional — defaults to https://api.9jaads.com
  // Pass STAGING_BASE_URL (https://api-staging.9jaads.com) for staging.
  mode: 'test', // safe default; live requires approved inventory
  debug: false, // set true to log request/fill/event lifecycle to console.debug
});
```

Use `createAds(config)` instead of `initialize(config)` in React/SPA components when you need an isolated instance without tearing down the global singleton.

### Banner

```html
<!-- Reserve the expected height in CSS to prevent layout shift. -->
<div id="footer-ad" style="min-height:90px"></div>
```

```ts
try {
  const banner = await ads.loadBanner('PLACEMENT_ID', {
    container: document.getElementById('footer-ad')!,
    layout: 'anchored',
    refreshIntervalMs: 60_000, // default (60s visible-only); pass 0 to disable, min 30s
  });
  banner.on('impression', ({ impressionId }) => console.log('attested', impressionId));
  banner.on('error', console.warn);
} catch (err) {
  if (isNaijaAdsError(err) && err.code === 'no_fill') {
    // Normal when no campaign matches; keep the slot clean.
  } else {
    console.warn(err);
  }
}
```

The server chooses the widest allowed logical size that fits current slot width/height. `ResizeObserver` re-requests after layout/orientation changes. Static 2x/3x assets are downscaled to logical CSS dimensions for sharp screens; GIF remains 1x.

| Layout | Intended position | Logical sizes |
| --- | --- | --- |
| `anchored` | top/bottom strip | 320×50, 320×100, 468×60, 728×90, 970×90 |
| `inline` | scrollable content square / rectangle | 250×250, 300×250, 300×300, 336×280 |

The groups never mix: a 300×250 rectangle cannot unexpectedly replace a footer strip. If no size fits, loading rejects with `code: "no_fill"` and `reason: "no_size_fits"`.

#### Website sticky anchors, desktop side rails & CLS placeholders (v0.6)

```ts
// Google GPT/AdSense-style sticky bottom website anchor (auto-reserves body padding + collapse tab)
const sticky = ads.mount(null, {
  placementId: 'PLACEMENT_ID',
  format: 'banner',
  bannerPosition: 'bottom-anchor', // or 'top-anchor' | 'left-rail' | 'right-rail' | 6-point HUD corners
});

// Inline website slot with pre-paint CLS skeleton guard
const inline = ads.mount('#article-ad', {
  placementId: 'PLACEMENT_ID',
  format: 'banner',
  bannerLayout: 'inline',
  placeholder: 'skeleton',
  bannerFrameStyle: 'labeled',
});
```

Or declaratively with zero boilerplate via `<meta name="naija-ads-app-id">`:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/naija-ads-web-sdk@0.6/dist/element.js"></script>
<meta name="naija-ads-app-id" content="YOUR_APP_ID" />

<naija-ad placement-id="PLACEMENT_ID" format="banner" position="bottom-anchor"></naija-ad>
<naija-ad placement-id="FEED_ID" format="native" layout="feed" placeholder="skeleton"></naija-ad>
```

### Interstitial & Rewarded Video Presets (v0.6)

```ts
ads.on('overlay:open', () => game.pause());
ads.on('overlay:close', () => game.resume());

const interstitial = await ads.preloadInterstitial('PLACEMENT_ID', {
  ui: { preset: 'auto' }, // 'youtube' on landscape/desktop, 'admob' on portrait mobile, or 'minimal'
});
if (interstitial) await interstitial.show();
```

Full-screen video ads render on a true `100vw × 100dvh` edge-to-edge stage with SVG radial countdown rings (no dead cancel button while locked), unpaused playback-time countdowns, tab-visibility auto-pause, and smart advertiser domain/monogram badges.

### Rewarded

```ts
const rewarded = await ads.loadRewarded('PLACEMENT_ID');
const outcome = await rewarded.show();
if (outcome.status === 'confirmed' && outcome.rewardToken) {
  // Send to YOUR server. Never grant in the browser.
}
```

Your server verifies `reward_token` with `POST /v1/rewards/verify` using its SDK secret. Closing early returns `dismissed` and grants nothing. The exit is always available; “non-skippable” means an early exit cannot earn the reward, not that the user is trapped.

### Audio

```ts
const audio = await ads.loadAudio('PLACEMENT_ID', {
  container: document.getElementById('audio-slot')!,
});
```

Audio is an inline, user-initiated player with 44px controls and a required companion banner. Completion is analytics-only.

## Rendering and measurement guarantees

- An impression is sent only after successful media decode/first frame, non-zero rendered geometry and two animation frames. Failure/timeout sends no impression.
- Click/media events queue behind the accepted impression even when browser playback starts first.
- Live ads show `Sponsored`; test ads show `Test ad`. Click surfaces work by keyboard.
- Full-screen formats use `100dvh`, safe-area insets and `object-fit: contain` in portrait or landscape.
- Banner refresh pauses below 50% visibility and while the document is hidden.
- The SDK reports bounded visible fraction/duration observations; the backend applies MRC thresholds. Viewability never affects billing.
- `expires_in` is checked before show. Every loaded full-screen ad is single-use.

## Development

Requires Node 22.18+ for the local toolchain. The published SDK itself has no Node runtime
requirement.

```bash
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

## Compatibility

| SDK | Backend | Notes |
| --- | --- | --- |
| 0.6.x / current (`main`) | OpenAPI 0.5.x / ADRs 0022–0028 | YouTube In-Stream & AdMob full-bleed video presets, radial countdown ring, GPT sticky anchor/rail banners, CLS placeholders, `@container` native `feed`/`banner` presets, reactive `<naija-ad>` + `<meta>` config, `overlay:open`/`overlay:close` |
| 0.5.x | OpenAPI 0.5.x / ADRs 0022–0028 | full-screen video UI positioning, End Cards, docked audio, `ads.mount()`, `<naija-ad>` |
| 0.4.x | OpenAPI 0.5.x / ADRs 0022–0027 | 5 formats (incl. native & 60s song ads), `250x250`/`300x300` squares, `AdTheme`, headless `/core`, 60s default refresh + `showCustom()`, MCP DX server with prompts |
| 0.3.x | OpenAPI 0.5.x / ADR 0022 | canonical four-format renderer, layout-safe sizing, high-DPI, viewability |
| 0.2.x | pre-ADR-0022 | superseded pilot; do not deploy alongside the retired backend SDK |

## License

Apache-2.0. See [`LICENSE`](./LICENSE). The license covers the SDK code; it does not grant rights
to the 9ja Ads name, logos, backend service, or advertising inventory. This repository publishes a
Web SDK only — there is no Android or iOS artifact.
