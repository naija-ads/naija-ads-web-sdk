/**
 * Canonical Naija Ads format specifications, code generator, static
 * integration linter, and Advertiser creative brief/validator shared by the
 * `@naija-ads/mcp` server and tests (ADR 0026, ADR 0027, ADR 0028).
 */

export const FORMAT_SPECS = {
  banner: {
    ad_type: 'banner',
    floor_cpm_kobo: 45000,
    floor_cpm_ngn: 450,
    gif_floor_cpm_kobo: 54000,
    recommended_sizes: {
      anchored: ['320x50', '728x90'],
      inline: ['300x250', '300x300'],
    },
    layouts: {
      anchored: ['320x50', '320x100', '468x60', '728x90', '970x90'],
      inline: ['300x250', '300x300', '250x250', '336x280'],
    },
    positions: ['inline', 'bottom-anchor', 'top-anchor', 'left-rail', 'right-rail', 'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'],
    frame_styles: ['overlay', 'labeled', 'clean'],
    placeholders: ['none', 'reserve', 'skeleton'],
    fluid_inline_scaling: 'Inline 300x300 and 300x250 fluidly downscale (up to 35% with aspect ratio preserved) to fill 200-299px containers cleanly; 250x250 is legacy-supported.',
    media_rules: 'PNG/JPEG (1x, 2x, 3x up to 1 MB) or animated GIF (exact 1x up to 3 MB). 2x retina PNG recommended (e.g. 640x100, 600x500, 600x600, 1456x180). Never mix anchored and inline sizes.',
    events: ['impression', 'click', 'viewability'],
    viewability: '>=50% visible for >=1000ms',
  },
  interstitial: {
    ad_type: 'interstitial',
    floor_cpm_kobo: 120000,
    floor_cpm_ngn: 1200,
    media_rules: 'Always full-screen PNG/JPEG (>=320x480, <=1 MB) or MP4 H.264 (Baseline/Main/High) + AAC video (<=60s, <=25 MB) with poster. True 100vw x 100dvh edge-to-edge full-bleed stage with YouTube In-Stream (landscape) & AdMob (portrait) presets, SVG radial countdown ring, smart domain/monogram chip, sound automatically ON (no mute toggle), and 5s default Skip Ad timer.',
    positioning_options: {
      preset: ['auto', 'youtube', 'admob', 'minimal'],
      hudPosition: ['top', 'bottom'],
      hudAlign: ['split', 'left', 'right'],
      companionPosition: ['bottom', 'top', 'floating-left', 'floating-right', 'hidden'],
      companionLayout: ['bar', 'card', 'pill'],
      endCardPosition: ['center', 'bottom-sheet', 'top-sheet'],
    },
    skip_after_ms_default: 5000,
    events: ['impression', 'click', 'video_started', 'video_completed', 'viewability'],
    viewability: '>=50% visible for >=1000ms (image) or >=2000ms (video)',
  },
  rewarded: {
    ad_type: 'rewarded',
    floor_cpm_kobo: 160000,
    floor_cpm_ngn: 1600,
    media_rules: 'Always full-screen MP4 H.264 (Baseline/Main/High) + AAC video (<=60s, <=25 MB; 15-30s recommended) with poster. True 100vw x 100dvh edge-to-edge full-bleed stage with YouTube In-Stream & AdMob presets, SVG radial countdown ring (no dead cancel button while locked), sound automatically ON, and halfway (50%) server-enforced reward unlock + End Card. Grant reward ONLY when outcome.status === "confirmed" and server verifies outcome.rewardToken.',
    positioning_options: {
      preset: ['auto', 'youtube', 'admob', 'minimal'],
      hudPosition: ['top', 'bottom'],
      hudAlign: ['split', 'left', 'right'],
      companionPosition: ['bottom', 'top', 'floating-left', 'floating-right', 'hidden'],
      companionLayout: ['bar', 'card', 'pill'],
      endCardPosition: ['center', 'bottom-sheet', 'top-sheet'],
    },
    reward_threshold: '50% of video duration (server-enforced)',
    events: ['impression', 'click', 'video_started', 'video_completed', 'viewability'],
    viewability: '>=50% visible for >=2000ms',
  },
  audio: {
    ad_type: 'audio',
    floor_cpm_kobo: 180000,
    floor_cpm_ngn: 1800,
    playback_modes: ['card', 'ambient'],
    layouts: ['card', 'ambient', 'pill', 'strip', 'split'],
    dock_positions: ['inline', 'top-bar', 'bottom-bar', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
    controls_align: ['left', 'right'],
    companion_positions: ['top', 'bottom', 'left', 'right'],
    genres: ['afrobeats', 'amapiano', 'afropop', 'hiphop', 'gospel', 'highlife', 'rnb', 'chill', 'instrumental', 'jingle', 'podcast', 'other'],
    moods: ['energetic', 'chill', 'upbeat', 'emotional', 'hype', 'focus', 'party', 'inspirational'],
    media_rules: 'MP3 or AAC/M4A up to 60s and 10 MB + required canonical companion banner. Renders inline OR docked anywhere on the viewport with flexible layouts (card, ambient, pill, strip, split) and optional track metadata & placement curation (ADR 0026).',
    events: ['impression', 'click', 'audio_started', 'audio_q1', 'audio_q2', 'audio_q3', 'audio_completed', 'viewability'],
    viewability: 'Companion >=50% visible for >=1000ms + audible state',
  },
  native: {
    ad_type: 'native',
    floor_cpm_kobo: 60000,
    floor_cpm_ngn: 600,
    layouts: ['card', 'compact', 'tile', 'feed', 'banner'],
    media_rules: 'PNG/JPEG hero (>=300x150, 1200x628 recommended, <=1 MB) + optional brand icon (>=64x64, <=256 KB; monogram auto-generated when omitted) + plain-text headline (2-70), body (10-180), cta_label (2-28), brand_name (2-50). Container-query responsive across card, compact, tile, feed, and banner presets inside closed Shadow DOM (ADR 0027, v0.6).',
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
  themeMode = 'auto',
  ambientAudio = false,
  bannerPosition = 'inline',
  nativeLayout = 'card',
  videoPreset = 'auto',
  videoCompanionLayout,
  videoCompanionPosition,
  videoHudPosition,
  videoEndCardPosition = 'center',
  audioLayout,
  audioPosition = 'inline',
} = {}) {
  const themeSnippet =
    themeMode === 'dark'
      ? `{ mode: 'dark', accentColor: '#008751', borderRadius: 12 }`
      : themeMode === 'light'
        ? `{ mode: 'light', accentColor: '#008751', borderRadius: 10 }`
        : `{ mode: 'auto', accentColor: '#008751', borderRadius: 12 }`;

  const resolvedAudioLayout = audioLayout ?? (ambientAudio ? 'ambient' : 'card');
  const isOutOfPageBanner = bannerPosition && bannerPosition !== 'inline';
  const inferredBannerLayout =
    bannerPosition === 'top-anchor' || bannerPosition === 'bottom-anchor' ? 'anchored' : 'inline';

  if (
    framework === 'html' &&
    (format === 'banner' || format === 'native' || format === 'audio')
  ) {
    const layoutAttr =
      format === 'banner'
        ? `${isOutOfPageBanner ? ` position="${bannerPosition}"` : ` layout="${inferredBannerLayout}" placeholder="skeleton"`}`
        : format === 'native'
          ? ` layout="${nativeLayout}" placeholder="skeleton"`
          : ` layout="${resolvedAudioLayout}"${audioPosition !== 'inline' ? ` position="${audioPosition}"` : ''}`;
    return `<script type="module" src="https://cdn.jsdelivr.net/npm/naija-ads-web-sdk@0.6/dist/element.js"></script>
<meta name="naija-ads-app-id" content="${appId}" />

<!-- Zero size-guessing: GPT/AdMob positioning, auto light/dark theme, collapses cleanly on no_fill -->
<naija-ad
  placement-id="${placementId}"
  format="${format}"${layoutAttr}
  mode="${mode}"
  theme="${themeMode}"
></naija-ad>
`;
  }

  const audioUiArg = `{ layout: '${resolvedAudioLayout}'${audioPosition !== 'inline' ? `, position: '${audioPosition}'` : ''} }`;
  const videoParts = [`preset: '${videoPreset}'`];
  if (videoHudPosition) videoParts.push(`hudPosition: '${videoHudPosition}'`);
  if (videoCompanionPosition) videoParts.push(`companionPosition: '${videoCompanionPosition}'`);
  if (videoCompanionLayout) videoParts.push(`companionLayout: '${videoCompanionLayout}'`);
  if (videoEndCardPosition) videoParts.push(`endCardPosition: '${videoEndCardPosition}'`);
  const videoUiArg = `{ ${videoParts.join(', ')} }`;

  const loadCall =
    format === 'banner'
      ? isOutOfPageBanner
        ? `ads.mount(null, { placementId: '${placementId}', format: 'banner', bannerPosition: '${bannerPosition}', theme: ${themeSnippet} })`
        : `ads.mount(container, { placementId: '${placementId}', format: 'banner', bannerLayout: '${inferredBannerLayout}', placeholder: 'skeleton', theme: ${themeSnippet} })`
      : format === 'native'
        ? `ads.mount(container, { placementId: '${placementId}', format: 'native', nativeLayout: '${nativeLayout}', placeholder: 'skeleton', theme: ${themeSnippet} })`
        : format === 'audio'
          ? `ads.mount(${audioPosition !== 'inline' ? 'null' : 'container'}, { placementId: '${placementId}', format: 'audio', audioUi: ${audioUiArg}, theme: ${themeSnippet} })`
          : format === 'rewarded'
            ? `const ad = await ads.preloadRewarded('${placementId}', { theme: ${themeSnippet}, ui: ${videoUiArg} });\nif (!ad || !ad.isReady()) return;\nconst outcome = await ad.show();\nif (outcome.status === 'confirmed' && outcome.rewardToken) {\n  // Verify outcome.rewardToken on your backend via POST /v1/rewards/verify before granting items\n}\nad.destroy();`
            : `const ad = await ads.preloadInterstitial('${placementId}', { theme: ${themeSnippet}, ui: ${videoUiArg} });\nif (!ad || !ad.isReady()) return;\nawait ad.show();\nad.destroy();`;

  if (framework === 'react' || framework === 'nextjs') {
    const directive = framework === 'nextjs' ? `'use client';\n\n` : '';
    if (format === 'interstitial' || format === 'rewarded') {
      return `${directive}import { useCallback, useEffect, useRef } from 'react';
import { createAds } from 'naija-ads-web-sdk';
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
    ${loadCall.replace(/\n/g, '\n    ')}
  }, []);

  return <button type="button" onClick={handleOpenAd}>${format === 'rewarded' ? 'Watch Ad for Reward' : 'Continue'}</button>;
}
`;
    }
    return `${directive}import { useEffect, useRef } from 'react';
import { createAds } from 'naija-ads-web-sdk';

export function NaijaAdWidget() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ads = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });
    const slot = ${loadCall};
    return () => {
      slot.destroy();
      ads.destroyAll();
    };
  }, []);

  return <div ref={containerRef} style={{ width: '100%' }} />;
}
`;
  }

  if (framework === 'vue') {
    if (format === 'interstitial' || format === 'rewarded') {
      return `<script setup lang="ts">
import { onUnmounted } from 'vue';
import { createAds } from 'naija-ads-web-sdk';

const ads = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });

async function openAd() {
  ${loadCall.replace(/\n/g, '\n  ')}
}

onUnmounted(() => ads.destroyAll());
</script>

<template>
  <button type="button" @click="openAd">${format === 'rewarded' ? 'Watch Ad for Reward' : 'Continue'}</button>
</template>
`;
    }
    return `<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { createAds } from 'naija-ads-web-sdk';

const containerRef = ref<HTMLElement | null>(null);
const ads = createAds({ appId: '${appId}', mode: '${mode}', theme: ${themeSnippet} });

onMounted(() => {
  if (!containerRef.value) return;
  const container = containerRef.value;
  ${loadCall};
});

onUnmounted(() => ads.destroyAll());
</script>

<template>
  <div ref="containerRef" style="width: 100%" />
</template>
`;
  }

  return `import { createAds } from 'naija-ads-web-sdk';

const ads = createAds({
  appId: '${appId}',
  mode: '${mode}',
  theme: ${themeSnippet},
});

async function mountAd(container) {
  ${format === 'interstitial' || format === 'rewarded' ? loadCall.replace(/\n/g, '\n  ') : `return ${loadCall};`}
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

  if (/(loadBanner|loadAudio|loadNative|loadInterstitial|loadRewarded|preloadInterstitial|preloadRewarded|\.mount)\s*\(/.test(code) && !/destroy(All)?\s*\(/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'missing_cleanup',
      message: 'Loaded or mounted ad instances must be torn down with destroy() or ads.destroyAll() on unmount/scene exit to prevent leaked timers and observers.',
    });
  }

  if (/loadBanner\s*\([\s\S]*layout\s*:\s*['"]anchored['"][\s\S]*300x250/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'mixed_banner_layout',
      message: '300x250 is an inline rectangle, not an anchored strip (ADR 0022). Anchored sizes are 320x50, 320x100, 468x60, 728x90, 970x90.',
    });
  }

  if (/(loadRewarded|preloadRewarded)\s*\(/.test(code) && !/status\s*===?\s*['"]confirmed['"]|rewardToken|reward_token/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'unverified_reward_grant',
      message: 'Rewarded ads must check outcome.status === "confirmed" and verify outcome.rewardToken server-side via POST /v1/rewards/verify before granting user rewards (AGENTS.md §6.5).',
    });
  }

  if (/outcome\.rewarded\b/.test(code)) {
    findings.push({
      severity: 'error',
      rule: 'deprecated_outcome_property',
      message: 'RewardOutcome uses outcome.status === "confirmed" and outcome.rewardToken (not outcome.rewarded).',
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

// ---------------------------------------------------------------------------
// Advertiser Agent DX — Creative Brief Generator & Manifest Validator (ADR 0028)
// ---------------------------------------------------------------------------

export function buildAdvertiserCreativeBrief({
  format = 'banner',
  brandName = 'Your Brand',
  offer = 'Your core offer',
  destinationUrl = 'https://yourbusiness.ng',
  brandColors = '#008751, #072B1C',
} = {}) {
  const base = {
    brand_name: brandName,
    offer,
    destination_url: destinationUrl,
    brand_colors: brandColors,
    format,
    floor_cpm_ngn: FORMAT_SPECS[format]?.floor_cpm_ngn ?? 450,
    policy_guardrails: [
      'No misleading fake UI buttons (fake close icons, fake OS notifications).',
      'Keep key logos and headlines inside the inner 85% safe zone so nothing clips near edges.',
      'Plain text only in headline, body, brand_name, and cta_label (no HTML tags).',
      'Use crisp high-contrast typography legible at arm length on mobile phones.',
    ],
  };

  if (format === 'banner') {
    return {
      ...base,
      recommended_assets: [
        { role: 'Mobile Anchored Strip', logical: '320x50', export_2x_px: '640x100', format: 'PNG/JPEG <= 1 MB', notes: 'Single crisp headline + brand logo + short CTA pill; avoid tiny body text.' },
        { role: 'Inline Feed Card (Universal)', logical: '300x250', export_2x_px: '600x500', format: 'PNG/JPEG <= 1 MB', notes: 'Hero visual + headline + CTA; fluidly scales down to 220px slots.' },
        { role: 'Inline Square (1:1 Social Flyer)', logical: '300x300', export_2x_px: '600x600', format: 'PNG/JPEG <= 1 MB', notes: 'Fluidly fits 200-340px square containers — no separate 250x250 needed.' },
        { role: 'Desktop Leaderboard', logical: '728x90', export_2x_px: '1456x180', format: 'PNG/JPEG <= 1 MB', notes: 'Wide horizontal lockup: logo left, offer center, CTA button right.' },
      ],
      tip: 'Or drop a single high-res image into the Naija Ads Dashboard Smart Resize Studio to export all 4 crisp 2x PNGs automatically.',
    };
  }

  if (format === 'rewarded' || format === 'interstitial') {
    return {
      ...base,
      video_spec: {
        container: 'MP4',
        video_codec: 'H.264 (Baseline, Main, or High profile)',
        audio_codec: 'AAC (optional for silent video)',
        max_duration_sec: 60,
        recommended_duration_sec: format === 'rewarded' ? '15-30s (reward unlocks at 50% watched)' : '10-20s (5s Skip Ad countdown)',
        max_size_mb: 25,
        orientations: [
          'Single video works cleanly on both phone & desktop (SDK renders a blurred ambient backdrop).',
          'Recommended primary cut: 1080x1920 (9:16 portrait) for mobile-first Nigeria OR 1920x1080 (16:9 landscape).',
          'Optional second cut (alt_file): upload the opposite orientation for custom full-bleed framing on both.',
        ],
        ffmpeg_encode_command: 'ffmpeg -i input.mov -c:v libx264 -profile:v main -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 128k -t 30 output.mp4',
      },
      companion_and_end_card: {
        poster: 'PNG/JPEG <= 1 MB (auto-captured in dashboard from video frame or upload custom 1280x720 / 1080x1920 poster).',
        icon: 'Optional square PNG/JPEG >= 64x64, <= 256 KB (recommended 256x256).',
        brand_name: '2-50 characters',
        headline: '2-70 characters (shown on bottom video bar & End Card)',
        body: '10-180 characters ("About" copy explaining the offer)',
        cta_label: '2-28 characters (e.g. "Visit", "Order now", "Install app")',
        destination_url: 'Full http(s) landing page URL opened when viewer clicks the bar or End Card CTA.',
      },
    };
  }

  if (format === 'native') {
    return {
      ...base,
      required_assets: {
        hero_image: 'PNG/JPEG >= 300x150 (recommended 1200x628, 16:9), <= 1 MB. Clean visual with no baked-in text clutter.',
        icon: 'Optional square PNG/JPEG >= 64x64 (recommended 256x256), <= 256 KB.',
        brand_name: '2-50 characters',
        headline: '2-70 characters',
        body: '10-180 characters',
        cta_label: '2-28 characters',
      },
    };
  }

  return {
    ...base,
    audio_spec: {
      container: 'MP3 or M4A (AAC)',
      max_duration_sec: 60,
      max_size_mb: 10,
      companion_banner: 'Required canonical banner (recommended 600x500 @2x for 300x250 or 600x600 @2x for 300x300, <= 1 MB).',
      optional_metadata: ['track_title (<=120)', 'artist_name (<=120)', 'audio_genre', 'audio_mood', 'is_explicit'],
    },
  };
}

const VALID_BANNER_SIZES = [
  [320, 50], [320, 100], [468, 60], [728, 90], [970, 90],
  [250, 250], [300, 250], [300, 300], [336, 280],
];

export function validateCreativeManifest({ format = 'banner', assets = [] } = {}) {
  const issues = [];
  if (!Array.isArray(assets) || assets.length === 0) {
    return { valid: false, issues: [{ index: -1, field: 'assets', message: 'Provide at least one planned asset to validate.' }] };
  }

  assets.forEach((a, index) => {
    const push = (field, message) => issues.push({ index, field, message });
    if (a.destination_url && !/^https?:\/\//i.test(String(a.destination_url))) {
      push('destination_url', 'Must be a full http(s) URL.');
    }

    if (format === 'banner') {
      const w = Number(a.width);
      const h = Number(a.height);
      const isGif = String(a.mime_type ?? '').toLowerCase() === 'image/gif';
      const maxDensity = isGif ? 1 : 3;
      const canonical = VALID_BANNER_SIZES.some(([bw, bh]) =>
        Array.from({ length: maxDensity }, (_, i) => i + 1).some((d) => w === bw * d && h === bh * d),
      );
      if (!canonical) {
        push('dimensions', `${w}x${h} is not a canonical 1x/2x/3x banner size. Recommended 2x exports: 640x100 (320x50), 600x500 (300x250), 600x600 (300x300), 1456x180 (728x90).`);
      }
      const maxBytes = isGif ? 3 * 1024 * 1024 : 1024 * 1024;
      if (typeof a.size_bytes === 'number' && a.size_bytes > maxBytes) {
        push('size_bytes', `Exceeds ${isGif ? '3 MB GIF' : '1 MB image'} cap.`);
      }
    }

    if (format === 'rewarded' || format === 'interstitial') {
      const isVideo = format === 'rewarded' || String(a.kind ?? 'video') === 'video';
      if (isVideo) {
        if (typeof a.duration_sec === 'number' && (a.duration_sec < 1 || a.duration_sec > 60)) {
          push('duration_sec', `Video duration ${a.duration_sec}s must be between 1s and 60s.`);
        }
        if (typeof a.size_bytes === 'number' && a.size_bytes > 25 * 1024 * 1024) {
          push('size_bytes', 'Video exceeds 25 MB cap.');
        }
        if (typeof a.width === 'number' && typeof a.height === 'number' && (a.width < 320 || a.height < 320)) {
          push('dimensions', 'Both video sides must be at least 320px.');
        }
      }
    }

    const checkCopy = (field, val, min, max, required) => {
      if (val === undefined || val === null || String(val).trim() === '') {
        if (required) push(field, `Required for ${format} creatives.`);
        return;
      }
      const s = String(val).trim();
      if (/[<>]/.test(s)) push(field, 'Must be plain text without HTML tags.');
      if (s.length < min || s.length > max) push(field, `Must be ${min}-${max} characters (got ${s.length}).`);
    };

    const requireCopy = format === 'native';
    const allowCopy = format === 'native' || format === 'rewarded' || format === 'interstitial';
    if (allowCopy) {
      checkCopy('brand_name', a.brand_name, 2, 50, requireCopy);
      checkCopy('headline', a.headline, 2, 70, requireCopy);
      checkCopy('body', a.body, 10, 180, requireCopy);
      checkCopy('cta_label', a.cta_label, 2, 28, requireCopy);
    }
  });

  return { valid: issues.length === 0, issues };
}

// ---------------------------------------------------------------------------
// MCP Prompts — guided integration & advertiser asset playbooks.
// ---------------------------------------------------------------------------

const FRAMEWORK_ENUM = ['html', 'react', 'nextjs', 'vue', 'vanilla'];
const FORMAT_ENUM = ['banner', 'interstitial', 'rewarded', 'audio', 'native'];

export const PROMPTS = [
  {
    name: 'integrate_naija_ads',
    description:
      'End-to-end playbook for an AI coding agent to add a Naija Ads format to an existing app: install, initialize, scaffold (<naija-ad> or ads.mount()), lint, and test.',
    arguments: [
      { name: 'framework', description: `Target framework: ${FRAMEWORK_ENUM.join(', ')}.`, required: false },
      { name: 'format', description: `Ad format to integrate: ${FORMAT_ENUM.join(', ')}.`, required: false },
      { name: 'app_id', description: 'Public APP_ID from the Naija Ads dashboard (e.g. app_...). Never a secret.', required: false },
      { name: 'placement_id', description: 'Public placement ID for this slot (e.g. plc_...).', required: false },
    ],
  },
  {
    name: 'debug_naija_ads_integration',
    description:
      'Diagnose a broken or silent Naija Ads integration from a symptom or NaijaAdsError code, using the error taxonomy and the lint/test DX tools.',
    arguments: [
      { name: 'symptom', description: 'What you observe (e.g. "banner never appears", "reward never granted").', required: false },
      { name: 'error_code', description: 'NaijaAdsError.code if one surfaced (e.g. no_fill, invalid_render_token, out_of_order).', required: false },
    ],
  },
  {
    name: 'generate_campaign_assets',
    description:
      'Guided playbook for an advertiser AI agent to produce a complete, compliant set of Naija Ads creatives (2x retina banners, native cards, or 30s/60s video + companion/End Card copy) ready to upload.',
    arguments: [
      { name: 'brand_name', description: 'Advertiser brand name.', required: false },
      { name: 'offer', description: 'What is being promoted.', required: false },
      { name: 'format', description: `Campaign format: ${FORMAT_ENUM.join(', ')}.`, required: false },
      { name: 'destination_url', description: 'Landing page URL (https://...).', required: false },
    ],
  },
];

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export function buildPrompt(name, args = {}) {
  if (name === 'integrate_naija_ads') {
    const framework = pick(args.framework, FRAMEWORK_ENUM, 'react');
    const format = pick(args.format, FORMAT_ENUM, 'banner');
    const appId = typeof args.app_id === 'string' && args.app_id ? args.app_id : 'app_YOUR_APP_ID';
    const placementId =
      typeof args.placement_id === 'string' && args.placement_id ? args.placement_id : 'plc_YOUR_PLACEMENT_ID';
    const spec = FORMAT_SPECS[format];
    const rewardStep =
      format === 'rewarded'
        ? '\n6. **Server-verify the reward.** The browser can NEVER grant a reward. On `outcome.status === "confirmed" && outcome.rewardToken`, send `outcome.rewardToken` to YOUR backend, which calls `POST /v1/rewards/verify` (Bearer SDK secret) before crediting the player. The SDK unlocks reward claim at 50% watched and shows the End Card.'
        : '';
    const companionStep =
      format === 'audio'
        ? '\n6. **Render the companion banner.** Audio carries a required companion banner; `audio_started`/`audio_completed` are analytics-only.'
        : '';

    const text = `You are integrating **naija-ads-web-sdk v0.6** (${format} format, ${framework}) into an existing app.
Follow these steps in order and do not skip the invariants:

**Non-negotiable invariants:**
- Server decides everything: no client pricing, auction, targeting, or reward logic.
- \`APP_ID\` and \`placement_id\` are PUBLIC — never put an SDK secret in browser code.
- Prefer \`ads.mount()\` or \`<naija-ad>\` for inline formats (zero size-guessing, auto light/dark theme, graceful collapse on \`no_fill\`) and \`ads.preloadInterstitial()\` / \`ads.preloadRewarded()\` for full-screen formats.
- Default to \`mode: "test"\` during development.

**Steps:**
1. **Install:** \`npm install naija-ads-web-sdk\` (zero runtime deps; ESM + IIFE builds).
2. **Confirm format specs:** call \`get_format_specs\` with \`format: "${format}"\`. Floor: ₦${spec.floor_cpm_ngn}/CPM. Viewability: ${spec.viewability}.
3. **Scaffold code:** call \`generate_sdk_integration\` with \`{ framework: "${framework}", format: "${format}", app_id: "${appId}", placement_id: "${placementId}", mode: "test", theme_mode: "auto" }\`.
4. **Wire cleanup:** call \`slot.destroy()\` / \`ads.destroyAll()\` on unmount.
5. **Lint before committing:** call \`lint_sdk_integration\` and resolve every \`error\` finding.${rewardStep}${companionStep}
${format === 'rewarded' || format === 'audio' ? '7' : '6'}. **Verify wiring live:** call \`test_ad_request\` with \`{ app_id: "${appId}", placement_id: "${placementId}", ad_type: "${format}" }\`.`;

    return {
      description: `Integrate the ${format} format with ${framework} (test mode).`,
      messages: [{ role: 'user', content: { type: 'text', text } }],
    };
  }

  if (name === 'debug_naija_ads_integration') {
    const symptom = typeof args.symptom === 'string' && args.symptom ? args.symptom : '(not specified)';
    const errorCode = typeof args.error_code === 'string' && args.error_code ? args.error_code : '(none surfaced)';
    const text = `Diagnose this Naija Ads integration problem.

- Symptom: ${symptom}
- NaijaAdsError.code: ${errorCode}

Check error codes before guessing:
- \`no_fill\` — Normal; no campaign matched. \`ads.mount()\` collapses automatically; otherwise keep the slot clean.
- \`unknown_placement\` / \`format_mismatch\` — \`app_id\`/\`placement_id\` wrong or \`ad_type\` ≠ placement format.
- \`invalid_render_token\` / \`unknown_impression\` — Expired (~10 min) or mismatched creative; reload fresh.
- \`out_of_order\` — Click/media fired before impression was accepted.
- \`click_too_fast\` — Click landed faster than human latency.

Call \`lint_sdk_integration\` on the code, then \`test_ad_request\` to verify the request pipe independently.`;

    return {
      description: 'Diagnose a Naija Ads integration issue from a symptom or error code.',
      messages: [{ role: 'user', content: { type: 'text', text } }],
    };
  }

  if (name === 'generate_campaign_assets') {
    const format = pick(args.format, FORMAT_ENUM, 'banner');
    const brandName = typeof args.brand_name === 'string' && args.brand_name ? args.brand_name : 'Your Brand';
    const offer = typeof args.offer === 'string' && args.offer ? args.offer : 'Your main product offer';
    const destinationUrl = typeof args.destination_url === 'string' && args.destination_url ? args.destination_url : 'https://yourbusiness.ng';
    const text = `You are creating a production-ready Naija Ads creative kit for **${brandName}** (${format} format).

**Steps:**
1. Call \`get_advertiser_creative_brief\` with \`{ format: "${format}", brand_name: "${brandName}", offer: "${offer}", destination_url: "${destinationUrl}" }\` to get exact pixel dimensions (2x retina), copy budgets, safe zones, and encoding flags.
2. Design or generate the requested visual/video assets and plain-text companion copy (headline 2-70 chars, about 10-180 chars, CTA 2-28 chars).
3. Before exporting or uploading, call \`validate_creative_manifest\` with your planned assets and fix every reported issue.
4. Deliver the files + copy summary so the advertiser can drop them straight into the Naija Ads Campaign Studio (or upload 1 master image into Smart Resize Studio).`;

    return {
      description: `Generate a compliant Naija Ads ${format} creative kit for ${brandName}.`,
      messages: [{ role: 'user', content: { type: 'text', text } }],
    };
  }

  return null;
}
