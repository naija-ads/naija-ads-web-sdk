/**
 * Canonical Naija Ads format specifications, code generator, and static
 * integration linter shared by the MCP server and tests.
 */

export const FORMAT_SPECS = {
  banner: {
    ad_type: 'banner',
    floor_cpm_kobo: 45000,
    floor_cpm_ngn: 450,
    gif_floor_cpm_kobo: 54000,
    layouts: {
      anchored: ['320x50', '320x100', '468x60', '728x90', '970x90'],
      inline: ['300x250', '336x280'],
    },
    media_rules: 'PNG/JPEG (1x, 2x, 3x up to 1 MB) or animated GIF (exact 1x up to 3 MB). Never mix anchored and inline sizes.',
    events: ['impression', 'click', 'viewability'],
    viewability: '>=50% visible for >=1000ms',
  },
  interstitial: {
    ad_type: 'interstitial',
    floor_cpm_kobo: 120000,
    floor_cpm_ngn: 1200,
    media_rules: 'Full-screen PNG/JPEG (>=320x480, <=1 MB) or MP4 H.264 Baseline + AAC video (<=30s, <=10 MB) with poster.',
    events: ['impression', 'click', 'video_started', 'video_completed', 'viewability'],
    viewability: '>=50% visible for >=1000ms (image) or >=2000ms (video)',
  },
  rewarded: {
    ad_type: 'rewarded',
    floor_cpm_kobo: 150000,
    floor_cpm_ngn: 1500,
    media_rules: 'MP4 H.264 Baseline + AAC video (<=30s, <=10 MB) with poster. Grant reward ONLY when server confirms reward.status === "confirmed".',
    events: ['impression', 'click', 'video_started', 'video_completed', 'viewability'],
    viewability: '>=50% visible for >=2000ms',
  },
  audio: {
    ad_type: 'audio',
    floor_cpm_kobo: 180000,
    floor_cpm_ngn: 1800,
    playback_modes: ['card', 'ambient'],
    genres: ['afrobeats', 'amapiano', 'afropop', 'hiphop', 'gospel', 'highlife', 'rnb', 'chill', 'instrumental', 'jingle', 'podcast', 'other'],
    moods: ['energetic', 'chill', 'upbeat', 'emotional', 'hype', 'focus', 'party', 'inspirational'],
    media_rules: 'MP3 or AAC/M4A up to 60s and 10 MB + required canonical companion banner. Optional track metadata & developer placement curation (ADR 0026).',
    events: ['impression', 'click', 'audio_started', 'audio_q1', 'audio_q2', 'audio_q3', 'audio_completed', 'viewability'],
    viewability: 'Companion >=50% visible for >=1000ms + audible state',
  },
  native: {
    ad_type: 'native',
    floor_cpm_kobo: 60000,
    floor_cpm_ngn: 600,
    layouts: ['card', 'compact', 'tile'],
    media_rules: 'PNG/JPEG hero (>=300x150, <=1 MB) + optional brand icon (>=64x64, <=256 KB) + plain-text headline (2-70), body (10-180), cta_label (2-28), brand_name (2-50). Themeable via AdTheme inside closed Shadow DOM (ADR 0027).',
    events: ['impression', 'click', 'viewability'],
    viewability: '>=50% visible for >=1000ms',
  },
};

export function generateIntegrationSnippet({
  framework = 'vanilla',
  format = 'banner',
  appId = 'app_YOUR_APP_ID',
  placementId = 'plc_YOUR_PLACEMENT_ID',
  mode = 'test',
  themeMode = 'light',
  ambientAudio = false,
} = {}) {
  const themeSnippet =
    themeMode === 'dark'
      ? `{ mode: 'dark', accentColor: '#16a34a', borderRadius: 12 }`
      : `{ mode: 'light', accentColor: '#0a7d33', borderRadius: 10 }`;

  const loadCall =
    format === 'banner'
      ? `await ads.loadBanner('${placementId}', { container, layout: 'inline', theme: ${themeSnippet} })`
      : format === 'native'
        ? `await ads.loadNative('${placementId}', { container, layout: 'card', theme: ${themeSnippet} })`
        : format === 'audio'
          ? `await ads.loadAudio('${placementId}', { container, playbackMode: '${ambientAudio ? 'ambient' : 'card'}', volume: 0.8, theme: ${themeSnippet} })`
          : format === 'rewarded'
            ? `const ad = await ads.loadRewarded('${placementId}');\nconst outcome = await ad.show();\nif (outcome.rewarded) {\n  // Verify outcome.reward?.rewardToken on your server before granting items\n}\nad.destroy();`
            : `const ad = await ads.loadInterstitial('${placementId}');\nawait ad.show();\nad.destroy();`;

  if (framework === 'react' || framework === 'nextjs') {
    const directive = framework === 'nextjs' ? `'use client';\n\n` : '';
    if (format === 'interstitial' || format === 'rewarded') {
      return `${directive}import { useCallback, useEffect, useRef } from 'react';
import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';
import type { NaijaAds } from 'naija-ads-web-sdk';

export function AdTriggerButton() {
  const adsRef = useRef<NaijaAds | null>(null);

  useEffect(() => {
    adsRef.current = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });
    return () => { adsRef.current?.destroyAll(); };
  }, []);

  const handleOpenAd = useCallback(async () => {
    const ads = adsRef.current;
    if (!ads) return;
    try {
      ${loadCall.replace(/\n/g, '\n      ')}
    } catch (err) {
      if (isNaijaAdsError(err) && err.code === 'no_fill') return;
      console.error(err);
    }
  }, []);

  return <button type="button" onClick={handleOpenAd}>Watch Ad</button>;
}
`;
    }
    return `${directive}import { useEffect, useRef } from 'react';
import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';

export function NaijaAdWidget() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    const ads = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });

    (async () => {
      try {
        const ad = ${loadCall};
        if (cancelled) { ad.destroy(); return; }
        ad.on('impression', ({ impressionId }) => console.debug('Impression:', impressionId));
      } catch (err) {
        if (!cancelled && isNaijaAdsError(err) && err.code === 'no_fill') {
          container.style.display = 'none';
        }
      }
    })();

    return () => {
      cancelled = true;
      ads.destroyAll();
    };
  }, []);

  return <div ref={containerRef} style={{ width: '100%' }} />;
}
`;
  }

  if (framework === 'vue') {
    return `<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';

const containerRef = ref<HTMLElement | null>(null);
const ads = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });

onMounted(async () => {
  const container = containerRef.value;
  if (!container) return;
  try {
    ${format === 'interstitial' || format === 'rewarded' ? loadCall.replace(/\n/g, '\n    ') : `await (${loadCall});`}
  } catch (err) {
    if (isNaijaAdsError(err) && err.code === 'no_fill') container.style.display = 'none';
  }
});

onUnmounted(() => ads.destroyAll());
</script>

<template>
  <div ref="containerRef" style="width: 100%" />
</template>
`;
  }

  return `import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';

const ads = createAds({
  appId: '${appId}',
  mode: '${mode}',
  theme: ${themeSnippet},
});

async function mountAd(container) {
  try {
    ${format === 'interstitial' || format === 'rewarded' ? loadCall.replace(/\n/g, '\n    ') : `const ad = ${loadCall};\n    return ad;`}
  } catch (err) {
    if (isNaijaAdsError(err) && err.code === 'no_fill') return null;
    throw err;
  }
}

// Call ads.destroyAll() on page/scene teardown.
`;
}

export function lintIntegrationCode(code) {
  const findings = [];
  if (typeof code !== 'string' || !code.trim()) {
    return [{ severity: 'error', rule: 'empty_code', message: 'Provide source code to lint.' }];
  }

  if (/mode\s*:\s*['"]live['"]/.test(code) && !/process\.env|import\.meta\.env|NODE_ENV/.test(code)) {
    findings.push({
      severity: 'warning',
      rule: 'hardcoded_live_mode',
      message: 'mode: "live" is hardcoded. Default to "test" in development and switch via environment config once your app is approved (ADR 0004).',
    });
  }

  if (/(loadBanner|loadAudio|loadNative|loadInterstitial|loadRewarded)\s*\(/.test(code) && !/destroy(All)?\s*\(/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'missing_cleanup',
      message: 'Loaded ad instances must be torn down with ad.destroy() or ads.destroyAll() on unmount/scene exit to prevent leaked timers and observers.',
    });
  }

  if (/loadBanner\s*\([\s\S]*layout\s*:\s*['"]anchored['"][\s\S]*300x250/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'mixed_banner_layout',
      message: '300x250 is an inline rectangle, not an anchored strip (ADR 0022). Anchored sizes are 320x50, 320x100, 468x60, 728x90, 970x90.',
    });
  }

  if (/loadRewarded\s*\(/.test(code) && !/\.rewarded\b|rewardToken|reward_token/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'unverified_reward_grant',
      message: 'Rewarded ads must check outcome.rewarded (and verify rewardToken server-side in live mode) before granting user rewards (AGENTS.md §6.5).',
    });
  }

  if (/window\.open\s*\(/.test(code) && /naija-ads-web-sdk/.test(code)) {
    findings.push({
      severity: 'warning',
      rule: 'manual_click_navigation',
      message: 'Do not manually navigate ad clicks — the SDK opens the server-bound click_url automatically (ADR 0019).',
    });
  }

  if (/refreshIntervalMs\s*:\s*(\d+)/.test(code)) {
    const m = /refreshIntervalMs\s*:\s*(\d+)/.exec(code);
    const ms = Number(m[1]);
    if (ms > 0 && ms < 30000) {
      findings.push({
        severity: 'error',
        rule: 'refresh_too_fast',
        message: `refreshIntervalMs (${ms}ms) is below the 30000ms minimum (ADR 0022). 60000ms is recommended.`,
      });
    }
  }

  return findings;
}
