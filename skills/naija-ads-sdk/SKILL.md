---
name: naija-ads-sdk
description: Integrate, theme, debug, and verify Naija Ads (`naija-ads-web-sdk`) across web apps and games (banner, interstitial, rewarded, audio/song ads, and native/dynamic ads).
---

# Naija Ads SDK Integration Skill

Use this skill whenever integrating or debugging `naija-ads-web-sdk` in a web app, Next.js/React/Vue app, or HTML5/Godot/Phaser game.

## Core Invariants (Never Violate)
1. **Default to `mode: "test"`** during development. Switch to `"live"` via environment config only after the developer account and app are approved.
2. **Never put secrets in client code.** Only `appId` (`app_...`) and `placementId` (`plc_...`) belong in the browser.
3. **Never mix banner layouts:** `anchored` (`320x50`, `320x100`, `468x60`, `728x90`, `970x90`) vs `inline` (`250x250`, `300x250`, `300x300`, `336x280`).
4. **Ensure measurable width before `loadBanner()`** and always call `ad.destroy()` / `ads.destroyAll()` on component unmount or scene exit. Banners default to Google-style **60s visible-only auto-refresh** (`refreshIntervalMs: 0` to disable, minimum 30s) with zero-flicker swap; use `banner.showCustom()` for WebGL/Canvas surfaces.
5. **Rewarded ads:** Grant user rewards ONLY when `outcome.rewarded === true` (and in live mode, verify `outcome.reward.rewardToken` on your backend).
6. **Click URLs:** Never intercept or override `click_url` with custom `window.open()` calls.

## Quick Patterns

### Design-Token Theming (All Formats)
```ts
import { createAds } from 'naija-ads-web-sdk';

const ads = createAds({
  appId: 'app_xxxx',
  mode: 'test',
  theme: {
    mode: 'dark',
    surfaceColor: '#111827',
    accentColor: '#16a34a',
    borderRadius: 12,
  },
});
```

### Structured Native / Dynamic Ad
```ts
const ad = await ads.loadNative('plc_feed', {
  container,
  layout: 'card', // 'card' | 'compact' | 'tile'
});
```

### Ambient Song Ad (Games & Music Apps)
```ts
const song = await ads.loadAudio('plc_radio', {
  container: hudSlot,
  playbackMode: 'ambient',
  volume: 0.75,
});
song.duck(0.2);   // lower volume during game SFX / dialogue
song.unduck();    // restore volume
```
