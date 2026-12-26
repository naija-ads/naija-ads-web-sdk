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
      inline: ['250x250', '300x250', '300x300', '336x280'],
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
    floor_cpm_kobo: 160000,
    floor_cpm_ngn: 1600,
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

// ---------------------------------------------------------------------------
// MCP Prompts — guided integration playbooks.
//
// Prompts are the third MCP primitive (alongside tools and resources). They
// surface in the developer's agent/client as reusable, parameterized workflows
// (typically slash-commands) that orchestrate the DX tools above into an
// end-to-end "integrate the SDK for me" experience. The text is deliberately
// imperative and invariant-first so the calling agent produces compliant code
// on the first pass instead of discovering the rules by trial and error.
// ---------------------------------------------------------------------------

const FRAMEWORK_ENUM = ['react', 'nextjs', 'vue', 'vanilla'];
const FORMAT_ENUM = ['banner', 'interstitial', 'rewarded', 'audio', 'native'];

export const PROMPTS = [
  {
    name: 'integrate_naija_ads',
    description:
      'End-to-end playbook for an AI coding agent to add a Naija Ads format to an existing app: install, initialize, scaffold, lint, and test — without violating any SDK invariant.',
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
];

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/**
 * Builds the messages for a prompts/get call. Returns { description, messages }
 * or null for an unknown prompt name. Arguments are optional; sensible,
 * test-mode-safe defaults keep the generated plan compliant even when the
 * caller supplies nothing.
 */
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
        ? '\n6. **Server-verify the reward.** The browser can NEVER grant a reward. On `outcome.status === "confirmed"`, send `outcome.rewardToken` to YOUR game server, which calls `POST /v1/rewards/verify` (Bearer SDK secret, server-to-server) before crediting the player. Early dismissal grants nothing (AGENTS.md §4.7).'
        : '';
    const companionStep =
      format === 'audio'
        ? '\n6. **Render the companion banner.** Audio carries a required companion banner; `audio_started`/`audio_completed` are analytics-only (no reward, no money). Pause before the end claims no completion.'
        : '';

    const text = `You are integrating the **naija-ads-web-sdk** (${format} format, ${framework}) into an existing app.
Follow these steps in order and do not skip the invariants — a PR that violates them is rejected.

**Non-negotiable invariants (AGENTS.md §4):**
- Server decides everything: no client pricing, auction, targeting, or reward logic.
- \`APP_ID\` and \`placement_id\` are the only identifiers and are PUBLIC — never put an SDK secret in browser code, the bundle, or committed config.
- Impression is attested only after the creative paints; errors/timeouts send no impression.
- Events are ordered (impression before click/media) and retried with the SAME \`event_id\`.
- Open the server-issued \`click_url\` exactly — never build, wrap, or redirect it.
- Default to \`mode: "test"\`; it runs the identical flow but never bills or earns.

**Steps:**
1. **Install:** \`npm install naija-ads-web-sdk\` (zero runtime deps; ESM + IIFE builds).
2. **Confirm the format rules** by calling the \`get_format_specs\` tool with \`format: "${format}"\`. Current floor: ₦${spec.floor_cpm_ngn}/CPM. Viewability: ${spec.viewability}.
3. **Scaffold the code** by calling the \`generate_sdk_integration\` tool with \`{ framework: "${framework}", format: "${format}", app_id: "${appId}", placement_id: "${placementId}", mode: "test" }\`, then adapt the returned snippet to the app's component/scene structure.
4. **Wire cleanup:** call \`ad.destroy()\` / \`ads.destroyAll()\` on unmount or scene exit so timers, observers, and overlays are released.
5. **Lint before committing:** pass your final code to the \`lint_sdk_integration\` tool and resolve every \`error\`-severity finding.${rewardStep}${companionStep}
${format === 'rewarded' || format === 'audio' ? '7' : '6'}. **Verify wiring live:** call the \`test_ad_request\` tool with \`{ app_id: "${appId}", placement_id: "${placementId}", ad_type: "${format}" }\` (forced \`mode: "test"\`) and confirm a \`fill\`/\`no_fill\` response — a clear \`no_fill\` reason means the pipe works; an error code means the app/placement is misconfigured.
${format === 'rewarded' || format === 'audio' ? '8' : '7'}. **Handle no-fill gracefully:** catch \`NaijaAdsError\` with \`code === "no_fill"\` and keep the slot clean rather than showing a broken box.

For the full wire protocol, theming guardrails, and error taxonomy, read the \`naija-ads://sdk-design\` resource.`;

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

Work the error taxonomy before guessing:
- \`no_fill\` — NOT an error; no campaign matched. Confirm the \`reason\`; keep the slot clean. Expected often in \`test\`/low inventory.
- \`unknown_placement\` / \`format_mismatch\` — \`app_id\`/\`placement_id\` wrong, or \`ad_type\` ≠ how the placement was created. Verify against the dashboard.
- \`invalid_render_token\` / \`unknown_impression\` — the rendered creative wasn't the served one, or the ad expired (~10 min). Load a fresh ad and render exactly what the server returned.
- \`out_of_order\` — a click/media event fired before the impression was accepted. Wait for the \`"impression"\` event first.
- \`duplicate_impression\` — a single-use render token was replayed. Load a fresh ad instead of re-showing.
- \`click_too_fast\` — click landed faster than a human could; genuine clicks after a short delay are fine.
- \`rate_limited\` — respect \`retryAfterMs\` from the Retry-After header before retrying.
- \`network\` / \`retry\` / \`temporarily_unavailable\` — transient; retry with the SAME \`event_id\`.
- Silent / nothing paints — a failed media decode sends no impression by design (fail-closed). Check the console with \`debug: true\` in the config.

Then: (1) call \`lint_sdk_integration\` on the integration code to catch structural mistakes, and (2) call \`test_ad_request\` with the app/placement/format to confirm the request pipe independently of rendering. Reference the \`naija-ads://sdk-design\` resource for the full error list.`;

    return {
      description: 'Diagnose a Naija Ads integration issue from a symptom or error code.',
      messages: [{ role: 'user', content: { type: 'text', text } }],
    };
  }

  return null;
}
