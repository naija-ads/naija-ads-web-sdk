#!/usr/bin/env node
/**
 * `@naija-ads/mcp` — Zero-dependency Model Context Protocol (MCP) stdio server
 * for Naija Ads SDK Developer Experience.
 *
 * Exposes:
 *  - Resources: SDK_DESIGN.md, COMMUNITY_SDKS.md, canonical format specs JSON
 *  - Tools: get_format_specs, generate_sdk_integration, lint_sdk_integration, test_ad_request
 *  - Prompts: integrate_naija_ads, debug_naija_ads_integration (guided playbooks)
 *
 * Security boundary: strictly read-only / test-mode DX tools. Never touches
 * advertiser wallets, ledgers, payouts, or live money mutations.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  FORMAT_SPECS,
  PROMPTS,
  buildAdvertiserCreativeBrief,
  buildPrompt,
  generateIntegrationSnippet,
  lintIntegrationCode,
  validateCreativeManifest,
} from './specs.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const SERVER_INFO = { name: 'naija-ads-mcp', version: '0.4.0' };
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'get_format_specs',
    description: 'Return canonical Naija Ads format specifications, sizes, CPM floors, file limits, audio genres/moods, and viewability rules.',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['banner', 'interstitial', 'rewarded', 'audio', 'native', 'all'],
          description: 'Specific format or "all". Defaults to "all".',
        },
      },
    },
  },
  {
    name: 'generate_sdk_integration',
    description: 'Generate a compliant naija-ads-web-sdk v0.6 integration snippet for HTML (<naija-ad>), React, Next.js, Vue, or Vanilla JS/TS with YouTube/AdMob full-screen video presets, GPT sticky anchor/rail banners, viewport-docked audio layouts, ads.mount(), preload helpers, auto theme, and cleanup.',
    inputSchema: {
      type: 'object',
      properties: {
        framework: { type: 'string', enum: ['html', 'react', 'nextjs', 'vue', 'vanilla'], default: 'react' },
        format: { type: 'string', enum: ['banner', 'interstitial', 'rewarded', 'audio', 'native'], default: 'banner' },
        app_id: { type: 'string', description: 'Public APP_ID (e.g. app_...)' },
        placement_id: { type: 'string', description: 'Public placement ID (e.g. plc_...)' },
        mode: { type: 'string', enum: ['test', 'live'], default: 'test' },
        theme_mode: { type: 'string', enum: ['auto', 'light', 'dark'], default: 'auto' },
        banner_position: { type: 'string', enum: ['inline', 'bottom-anchor', 'top-anchor', 'left-rail', 'right-rail', 'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'], default: 'inline', description: 'Inline container slot, sticky website anchor bar, desktop side rail, or HUD corner.' },
        native_layout: { type: 'string', enum: ['card', 'compact', 'tile', 'feed', 'banner'], default: 'card', description: 'Responsive native card layout preset.' },
        ambient_audio: { type: 'boolean', description: 'Shorthand for compact ambient audio mode.', default: false },
        audio_layout: { type: 'string', enum: ['card', 'ambient', 'pill', 'strip', 'split'], description: 'Native audio UI layout preset.' },
        audio_position: { type: 'string', enum: ['inline', 'top-bar', 'bottom-bar', 'top-left', 'top-right', 'bottom-left', 'bottom-right'], default: 'inline', description: 'Inline or viewport-docked audio position.' },
        video_preset: { type: 'string', enum: ['auto', 'youtube', 'admob', 'minimal'], default: 'auto', description: 'Full-screen video overlay preset (YouTube In-Stream for landscape, AdMob for portrait, or minimal).' },
        video_companion_layout: { type: 'string', enum: ['bar', 'card', 'pill'], description: 'Optional override for native sponsor overlay style on full-screen video.' },
        video_companion_position: { type: 'string', enum: ['bottom', 'top', 'floating-left', 'floating-right', 'hidden'], description: 'Optional override for position of the native sponsor overlay on full-screen video.' },
        video_hud_position: { type: 'string', enum: ['top', 'bottom'], description: 'Optional override for HUD bar vertical position on full-screen video.' },
        video_end_card_position: { type: 'string', enum: ['center', 'bottom-sheet', 'top-sheet'], default: 'center', description: 'Post-video End Card placement.' },
      },
      required: ['format'],
    },
  },
  {
    name: 'lint_sdk_integration',
    description: 'Statically check developer code for common Naija Ads SDK mistakes (missing destroy, mixed banner layouts, unverified rewards, hardcoded live mode, fast refresh).',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Source code snippet to inspect.' },
      },
      required: ['code'],
    },
  },
  {
    name: 'test_ad_request',
    description: 'Send a safe mode="test" request to POST /v1/ads/request to verify app_id, placement_id, and format wiring (zero money/ledger writes).',
    inputSchema: {
      type: 'object',
      properties: {
        app_id: { type: 'string' },
        placement_id: { type: 'string' },
        ad_type: { type: 'string', enum: ['banner', 'interstitial', 'rewarded', 'audio', 'native'] },
        base_url: { type: 'string', description: 'API base URL. Defaults to https://api-staging.9jaads.com' },
        slot_width_dp: { type: 'number', description: 'Optional banner slot width in CSS px.' },
      },
      required: ['app_id', 'placement_id', 'ad_type'],
    },
  },
  {
    name: 'get_advertiser_creative_brief',
    description: 'Return an agent-ready creative production brief for advertisers: exact 2x retina banner sizes, 30s/60s H.264 video & ffmpeg flags, safe zones, and End Card/native copy budgets.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['banner', 'interstitial', 'rewarded', 'audio', 'native'], default: 'banner' },
        brand_name: { type: 'string', description: 'Advertiser brand name.' },
        offer: { type: 'string', description: 'Key offer or product message.' },
        destination_url: { type: 'string', description: 'Landing page URL.' },
        brand_colors: { type: 'string', description: 'Optional brand hex palette.' },
      },
      required: ['format'],
    },
  },
  {
    name: 'validate_creative_manifest',
    description: 'Validate a planned batch of advertiser creatives (dimensions, duration, file caps, headline/body/CTA lengths, URL format) before generating or uploading.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['banner', 'interstitial', 'rewarded', 'audio', 'native'] },
        assets: {
          type: 'array',
          description: 'List of planned creative descriptors to check.',
          items: { type: 'object' },
        },
      },
      required: ['format', 'assets'],
    },
  },
];

const RESOURCES = [
  {
    uri: 'naija-ads://sdk-design',
    name: 'SDK Design Specification (SDK_DESIGN.md)',
    mimeType: 'text/markdown',
    description: 'Wire protocol, format lifecycles, AdTheme guardrails, and error taxonomy.',
  },
  {
    uri: 'naija-ads://community-sdks',
    name: 'Community SDK Guide (COMMUNITY_SDKS.md)',
    mimeType: 'text/markdown',
    description: 'How to wrap naija-ads-web-sdk or build a native/engine SDK with the conformance suite.',
  },
  {
    uri: 'naija-ads://formats',
    name: 'Canonical Format Specs (JSON)',
    mimeType: 'application/json',
    description: 'Machine-readable rules for banner, interstitial, rewarded, audio, and native formats.',
  },
  {
    uri: 'naija-ads://sdk-registry',
    name: 'SDK Registry (registry.json)',
    mimeType: 'application/json',
    description: 'Catalog of Official, Planned, and Community-Verified 9ja Ads SDKs across runtimes.',
  },
];

function readDocFile(relPath) {
  const bundled = path.join(__dirname, 'bundled', path.basename(relPath));
  if (fs.existsSync(bundled)) return fs.readFileSync(bundled, 'utf8');
  const full = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(full)) return `File not found: ${relPath}`;
  return fs.readFileSync(full, 'utf8');
}

export async function handleRpcRequest(msg, fetchImpl = globalThis.fetch) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'resources/list') {
    return { jsonrpc: '2.0', id, result: { resources: RESOURCES } };
  }

  if (method === 'prompts/list') {
    return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } };
  }

  if (method === 'prompts/get') {
    const prompt = buildPrompt(params?.name, params?.arguments ?? {});
    if (!prompt) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${params?.name}` } };
    }
    return { jsonrpc: '2.0', id, result: prompt };
  }

  if (method === 'resources/read') {
    const uri = params?.uri;
    if (uri === 'naija-ads://sdk-design') {
      return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: 'text/markdown', text: readDocFile('docs/SDK_DESIGN.md') }] } };
    }
    if (uri === 'naija-ads://community-sdks') {
      return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: 'text/markdown', text: readDocFile('COMMUNITY_SDKS.md') }] } };
    }
    if (uri === 'naija-ads://formats') {
      return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(FORMAT_SPECS, null, 2) }] } };
    }
    if (uri === 'naija-ads://sdk-registry') {
      return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: 'application/json', text: readDocFile('registry.json') }] } };
    }
    return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource URI: ${uri}` } };
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments ?? {};

    if (name === 'get_format_specs') {
      const fmt = args.format ?? 'all';
      const data = fmt === 'all' ? FORMAT_SPECS : FORMAT_SPECS[fmt];
      if (!data) {
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `Unknown format: ${fmt}` }] } };
      }
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] } };
    }

    if (name === 'generate_sdk_integration') {
      const snippet = generateIntegrationSnippet({
        framework: args.framework,
        format: args.format,
        appId: args.app_id,
        placementId: args.placement_id,
        mode: args.mode,
        themeMode: args.theme_mode,
        bannerPosition: args.banner_position,
        nativeLayout: args.native_layout,
        ambientAudio: args.ambient_audio,
        audioLayout: args.audio_layout,
        audioPosition: args.audio_position,
        videoPreset: args.video_preset,
        videoCompanionLayout: args.video_companion_layout,
        videoCompanionPosition: args.video_companion_position,
        videoHudPosition: args.video_hud_position,
        videoEndCardPosition: args.video_end_card_position,
      });
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: snippet }] } };
    }

    if (name === 'lint_sdk_integration') {
      const findings = lintIntegrationCode(args.code);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ passed: findings.every((f) => f.severity !== 'error'), findings }, null, 2) }],
        },
      };
    }

    if (name === 'test_ad_request') {
      const rawBase = String(args.base_url ?? 'https://api-staging.9jaads.com');
      let end = rawBase.length;
      while (end > 0 && rawBase.charCodeAt(end - 1) === 47) end -= 1;
      const baseUrl = end === rawBase.length ? rawBase : rawBase.slice(0, end);
      if (!/^https?:\/\//i.test(baseUrl)) {
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'base_url must be http(s).' }] } };
      }
      try {
        const res = await fetchImpl(`${baseUrl}/v1/ads/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            app_id: args.app_id,
            placement_id: args.placement_id,
            ad_type: args.ad_type,
            session_id: 'ses_mcp_dx_check',
            mode: 'test',
            context: {
              country: 'NG',
              ...(typeof args.slot_width_dp === 'number' ? { slot_width_dp: args.slot_width_dp } : {}),
            },
          }),
        });
        const text = await res.text();
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify({ status: res.status, body: JSON.parse(text) }, null, 2) }] },
        };
      } catch (err) {
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `Request failed: ${err.message}` }] } };
      }
    }

    if (name === 'get_advertiser_creative_brief') {
      const brief = buildAdvertiserCreativeBrief({
        format: args.format,
        brandName: args.brand_name,
        offer: args.offer,
        destinationUrl: args.destination_url,
        brandColors: args.brand_colors,
      });
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(brief, null, 2) }] },
      };
    }

    if (name === 'validate_creative_manifest') {
      const report = validateCreativeManifest({ format: args.format, assets: args.assets });
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] },
      };
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
  }

  if (id === undefined) return null; // notification
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported method: ${method}` } };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server.mjs')) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = await handleRpcRequest(msg);
      if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    } catch (err) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } })}\n`);
    }
  });
}
