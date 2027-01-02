# Building Official & Community SDKs for 9ja Ads

9ja Ads welcomes framework wrappers (React, Vue, Svelte, Angular, Phaser, Three.js) and native/engine SDKs (Android/Kotlin, Unity, Godot, Flutter, iOS/Swift, React Native).

Because the 9ja Ads backend owns **100% of auction, pricing, targeting, fraud, and reward math**, every SDK is a thin **transport + renderer + paint-attestation** client over the same public wire contract (`POST /v1/ads/request`, `POST /v1/ads/events`) and server-side reward endpoint (`POST /v1/rewards/verify`).

To keep advertiser billing fair, prevent accidental fraud flags, and guarantee layout safety for Nigerian users, every SDK follows [`docs/SDK_DESIGN.md`](./docs/SDK_DESIGN.md) and passes [`conformance/`](./conformance/).

---

## 1. Ownership & Support Tiers

| Tier | Scope | Repository | Badge |
| --- | --- | --- | --- |
| **Tier 1 — Official Core SDKs** | Canonical runtime SDKs (Web, Android Kotlin, Unity C#, Godot GDScript, iOS Swift) | Public repo in `naija-ads` org | `Official` |
| **Tier 2 — Thin Framework Wrappers** | Lightweight bindings over a Tier 1 SDK (React, Vue, Svelte, Phaser; React Native & Flutter over Android/iOS) | Shared wrappers repo or org repo | `Official` / `Co-Maintained` |
| **Tier 3 — Community SDKs** | External wrappers or niche engine SDKs (Unreal, Defold, Construct, Love2D, Angular, etc.) | Maintainer's public repo | `Community Verified` |

Machine-readable catalog of active and planned SDKs: [`registry.json`](./registry.json).

---

## 2. Choose Your Integration Architecture

### Tier A — Web Framework Wrapper (React, Vue, Svelte, Solid, Phaser, etc.)
Wrap `naija-ads-web-sdk` directly instead of re-implementing HTTP, Shadow DOM, or viewability:
- Accept `placementId`, `theme`, layout/positioning props, and callbacks (`onImpression`, `onClick`, `onNoFill`, `onError`).
- Prefer `ads.mount()` (or `<naija-ad>` via `naija-ads-web-sdk/element`) so containers auto-measure and collapse cleanly on `no_fill`.
- Always call `slot.destroy()` / `ads.destroyAll()` inside component unmount or scene teardown.
- Never call `initialize()` on every render — use `createAds()` or a module/context singleton.

Ready-to-copy starters live in [`examples/`](./examples/):
- `examples/react-nextjs` — React hooks & components
- `examples/vue` — Vue 3 composable & `<NaijaAdSlot />`
- `examples/phaser-game` — Phaser 3 rewarded-continue & audio controller

### Tier B — Native / Game Engine SDK (Android, Unity, Godot, Flutter, iOS)
Implement the wire protocol directly against `POST /v1/ads/request` and `POST /v1/ads/events`:
- Follow [`docs/SDK_DESIGN.md`](./docs/SDK_DESIGN.md) end to end.
- Point your test suite at the local **Conformance Server** (`node conformance/server.mjs --port 8787`) and verify zero violations on `GET /__conformance/report`.
- Ship a minimal runnable sample app demonstrating all supported formats in `mode: "test"` against `https://api-staging.9jaads.com`.

---

## 3. Five-Stage Certification Lifecycle

1. **RFC Proposal:** Open a `New SDK RFC` issue specifying runtime/engine, tier, target package registry, and v0.1 format scope.
2. **Build + Reference Demo:** Implement the spec alongside a runnable sample app exercising `mode: "test"`.
3. **Automated Conformance Gate:** Run your SDK against `conformance/server.mjs` in CI with **0 violations**.
4. **Staging & Real-Device QA:** Test live fills against `https://api-staging.9jaads.com` across real mid/low-end mobile viewports and throttled 3G.
5. **Publish & Register:** Publish to the ecosystem registry (npm, Maven Central, OpenUPM, Godot AssetLib, pub.dev, SwiftPM), then open a PR adding your entry to [`registry.json`](./registry.json).

> **Badge maintenance:** `Community Verified` SDKs stay featured in 9ja Ads docs and `@naija-ads/mcp` while passing conformance against the current `/v1/` wire contract. Packages failing conformance or unmaintained for >60 days are downgraded to `Needs Update` until fixed.

---

## 4. Mandatory Compliance Checklist

Before publishing or submitting a PR to [`registry.json`](./registry.json), verify every item:

- [ ] **No secrets in client code:** Only public `app_id` and `placement_id`.
- [ ] **Safe default mode:** `mode` defaults to `"test"`, never `"live"`.
- [ ] **No client-side auction or money math:** Server decides fill, winner, and reward confirmation.
- [ ] **Paint-gated impressions:** `impression` fires only after image/video decode + visible non-zero bounds.
- [ ] **Strict event ordering:** `click`, `video_*`, `audio_*`, and `viewability` queue until `impression` is accepted.
- [ ] **Unique `event_id`:** Fresh UUID v4 per logical event, reused identically on retry.
- [ ] **Expiration enforced:** Refuses `show()` after `expires_in` seconds.
- [ ] **Bound `click_url`:** Opens only the response's `click_url`; test mode never navigates.
- [ ] **UX parity & attribution:** Full-screen video, sound auto-plays on, 5s interstitial skip, 50% rewarded unlock + End Card, `Visit` default CTA, visible `"Sponsored"` badge, and accessible ≥44dp controls.
- [ ] **Reward integrity:** Grants reward **only** when `POST /v1/ads/events` (`video_completed`) returns `reward.status === "confirmed"` AND the developer's backend verifies `reward_token` via `POST /v1/rewards/verify`.

---

## 5. Running the Conformance Harness

```bash
node conformance/run.mjs
```

To test your own native or framework SDK against the conformance mock server:

```bash
node conformance/server.mjs --port 8787
# Point your SDK's baseUrl to http://127.0.0.1:8787 and inspect GET /__conformance/report
```

The server validates wire payload shapes, render-token binding, impression-before-click ordering, expiration handling, and duplicate `event_id` idempotency, returning a JSON compliance report.
