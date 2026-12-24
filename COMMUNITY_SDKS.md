# Building Community & Framework SDKs for Naija Ads

Naija Ads welcomes community-maintained wrappers (React, Vue, Svelte, Angular, Phaser, Three.js) and native/engine SDKs (Unity, Godot, Flutter, Android/Kotlin, iOS/Swift, React Native).

To keep advertiser billing fair, prevent accidental fraud flags, and guarantee layout safety for Nigerian users, every community SDK should follow the contract in [`docs/SDK_DESIGN.md`](./docs/SDK_DESIGN.md) and pass the conformance suite in [`conformance/`](./conformance/).

---

## 1. Choose Your Integration Tier

### Tier A — Web Framework Wrapper (Recommended for React, Vue, Svelte, Solid, Phaser, etc.)
Wrap `naija-ads-web-sdk` directly instead of re-implementing HTTP, Shadow DOM, or viewability:
- Accept `placementId`, `theme`, and callbacks (`onImpression`, `onClick`, `onNoFill`, `onError`).
- Wait until the container element is mounted with **non-zero layout width** before calling `loadBanner()` or `loadNative()`.
- Always call `ad.destroy()` inside component unmount / cleanup (`useEffect` return, `onUnmounted`, scene `shutdown`).
- Never call `initialize()` on every render — use `createAds()` or a module/context singleton.

See [`examples/`](./examples/) for ready-to-copy reference starters:
- `examples/react-nextjs` — React hooks & components (`useNaijaAds`, `<NaijaBanner />`, `<NaijaNativeAd />`, `<NaijaAudioAd />`)
- `examples/vue` — Vue 3 composable & `<NaijaAdSlot />`
- `examples/phaser-game` — Phaser 3 rewarded-continue & ambient song-ad controller

### Tier B — Native / Game Engine SDK (Unity, Godot Native, Flutter, Android, iOS)
Implement the wire protocol directly against `POST /v1/ads/request` and `POST /v1/ads/events`:
- Read [`docs/SDK_DESIGN.md §3–§6`](./docs/SDK_DESIGN.md).
- Run your SDK against the local **Conformance Server** (`conformance/server.mjs`) and verify all required assertions in `conformance/vectors.json` pass.

---

## 2. Mandatory Compliance Checklist

Before publishing or submitting your SDK to the community directory, verify every item:

- [ ] **No secrets in client code:** Only public `app_id` and `placement_id`.
- [ ] **Safe default mode:** `mode` defaults to `"test"`, never `"live"`.
- [ ] **No client-side auction or money math:** Server decides fill, winner, and reward confirmation.
- [ ] **Paint-gated impressions:** `impression` fires only after image/video decode + visible non-zero bounds.
- [ ] **Strict event ordering:** `click`, `video_*`, `audio_*`, and `viewability` queue until `impression` is accepted.
- [ ] **Unique `event_id`:** Fresh UUID v4 per logical event, reused on retry.
- [ ] **Expiration enforced:** Refuses `show()` after `expires_in` seconds.
- [ ] **Bound `click_url`:** Opens only the response's `click_url`; test mode never navigates.
- [ ] **Attribution & controls:** Visible `"Sponsored"` label and accessible ≥44dp close/pause controls.
- [ ] **Reward integrity:** Grants reward **only** when `POST /v1/ads/events` (`video_completed`) returns `reward.status === "confirmed"`.

---

## 3. Running the Conformance Harness

```bash
node conformance/run.mjs
```

To test your own native or framework SDK against the conformance mock server:

```bash
node conformance/server.mjs --port 8787
# Point your SDK's baseUrl to http://127.0.0.1:8787 and inspect GET /__conformance/report
```

The server validates wire payload shapes, token binding, impression-before-click ordering, expiration handling, and duplicate `event_id` idempotency, returning a JSON compliance report.
