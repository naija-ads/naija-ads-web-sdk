import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRpcRequest } from './server.mjs';

test('initialize and tools/list expose all 6 developer & advertiser DX tools', async () => {
  const init = await handleRpcRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'naija-ads-mcp');

  const tools = await handleRpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = tools.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    'get_format_specs',
    'generate_sdk_integration',
    'lint_sdk_integration',
    'test_ad_request',
    'get_advertiser_creative_brief',
    'validate_creative_manifest',
  ]);
});

test('resources/read serves SDK_DESIGN.md and canonical formats JSON', async () => {
  const doc = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'resources/read',
    params: { uri: 'naija-ads://sdk-design' },
  });
  assert.ok(doc.result.contents[0].text.includes('SDK_DESIGN.md'));

  const formats = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'resources/read',
    params: { uri: 'naija-ads://formats' },
  });
  const parsed = JSON.parse(formats.result.contents[0].text);
  assert.equal(parsed.native.floor_cpm_kobo, 60000);
  assert.ok(parsed.audio.genres.includes('afrobeats'));
  assert.equal(parsed.interstitial.skip_after_ms_default, 5000);

  const registry = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 41,
    method: 'resources/read',
    params: { uri: 'naija-ads://sdk-registry' },
  });
  const reg = JSON.parse(registry.result.contents[0].text);
  assert.equal(reg.api_base_urls.production, 'https://api.9jaads.com');
  assert.ok(reg.sdks.some((s) => s.package === 'naija-ads-web-sdk'));
});

test('generate_sdk_integration produces valid v0.4 mount, <naija-ad>, and rewarded code', async () => {
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: {
        framework: 'nextjs',
        format: 'native',
        app_id: 'app_demo',
        placement_id: 'plc_feed',
        theme_mode: 'dark',
      },
    },
  });
  const code = res.result.content[0].text;
  assert.ok(code.includes("'use client'"));
  assert.ok(code.includes("placementId: 'plc_feed'"));
  assert.ok(code.includes('ads.destroyAll()'));

  // Verify fixed rewarded snippet uses outcome.status === 'confirmed' & outcome.rewardToken
  const rew = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 51,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: { framework: 'react', format: 'rewarded', app_id: 'app_demo', placement_id: 'plc_rew' },
    },
  });
  const rewCode = rew.result.content[0].text;
  assert.ok(rewCode.includes("outcome.status === 'confirmed'"));
  assert.ok(rewCode.includes('outcome.rewardToken'));
  assert.ok(!rewCode.includes('outcome.rewarded'));

  // Verify declarative <naija-ad> HTML output
  const html = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 52,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: { framework: 'html', format: 'banner', app_id: 'app_demo', placement_id: 'plc_ban' },
    },
  });
  assert.ok(html.result.content[0].text.includes('<naija-ad'));

  // Verify v0.5 full-screen native video UI positioning & docked audio output
  const fullVid = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 53,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: {
        framework: 'react',
        format: 'interstitial',
        app_id: 'app_demo',
        placement_id: 'plc_vid',
        video_companion_layout: 'card',
        video_companion_position: 'floating-right',
        video_end_card_position: 'bottom-sheet',
      },
    },
  });
  assert.ok(fullVid.result.content[0].text.includes("companionLayout: 'card'"));
  assert.ok(fullVid.result.content[0].text.includes("companionPosition: 'floating-right'"));
  assert.ok(fullVid.result.content[0].text.includes("endCardPosition: 'bottom-sheet'"));

  const dockedAudio = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 54,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: {
        framework: 'react',
        format: 'audio',
        app_id: 'app_demo',
        placement_id: 'plc_aud',
        audio_layout: 'pill',
        audio_position: 'bottom-right',
      },
    },
  });
  assert.ok(dockedAudio.result.content[0].text.includes("layout: 'pill'"));
  assert.ok(dockedAudio.result.content[0].text.includes("position: 'bottom-right'"));

  // Verify v0.6 sticky website bottom-anchor banner & YouTube video preset
  const stickyBanner = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 55,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: {
        framework: 'html',
        format: 'banner',
        app_id: 'app_demo',
        placement_id: 'plc_sticky',
        banner_position: 'bottom-anchor',
      },
    },
  });
  assert.ok(stickyBanner.result.content[0].text.includes('naija-ads-web-sdk@0.6/dist/element.js'));
  assert.ok(stickyBanner.result.content[0].text.includes('position="bottom-anchor"'));
  assert.ok(stickyBanner.result.content[0].text.includes('naija-ads-app-id'));

  const ytVid = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 56,
    method: 'tools/call',
    params: {
      name: 'generate_sdk_integration',
      arguments: {
        framework: 'react',
        format: 'rewarded',
        app_id: 'app_demo',
        placement_id: 'plc_yt',
        video_preset: 'youtube',
      },
    },
  });
  assert.ok(ytVid.result.content[0].text.includes("preset: 'youtube'"));
});

test('lint_sdk_integration flags missing destroy, fast refresh, unverified rewards, and deprecated outcome.rewarded', async () => {
  const badCode = `
    const ads = createAds({ appId: 'app_1', mode: 'live' });
    ads.loadBanner('plc_1', { layout: 'anchored', refreshIntervalMs: 5000 }); // 300x250
    const r = await ads.loadRewarded('plc_2');
    const outcome = await r.show();
    if (outcome.rewarded) giveCoins();
  `;
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'lint_sdk_integration', arguments: { code: badCode } },
  });
  const report = JSON.parse(res.result.content[0].text);
  assert.equal(report.passed, false);
  const rules = report.findings.map((f) => f.rule);
  assert.ok(rules.includes('missing_cleanup'));
  assert.ok(rules.includes('refresh_too_fast'));
  assert.ok(rules.includes('unverified_reward_grant'));
  assert.ok(rules.includes('deprecated_outcome_property'));
  assert.ok(rules.includes('hardcoded_live_mode'));
});

test('advertiser MCP tools return creative brief and validate manifests', async () => {
  const briefRes = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: {
      name: 'get_advertiser_creative_brief',
      arguments: { format: 'rewarded', brand_name: 'KoloPay', offer: 'Zero-fee transfers' },
    },
  });
  const brief = JSON.parse(briefRes.result.content[0].text);
  assert.equal(brief.video_spec.max_duration_sec, 60);
  assert.ok(brief.video_spec.ffmpeg_encode_command.includes('libx264'));

  const validRes = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: {
      name: 'validate_creative_manifest',
      arguments: {
        format: 'banner',
        assets: [
          { width: 600, height: 600, mime_type: 'image/png', size_bytes: 200_000 },
          { width: 500, height: 123, mime_type: 'image/png', size_bytes: 200_000 },
        ],
      },
    },
  });
  const validation = JSON.parse(validRes.result.content[0].text);
  assert.equal(validation.valid, false);
  assert.equal(validation.issues.length, 1);
  assert.equal(validation.issues[0].index, 1);
});

test('prompts/list exposes developer and advertiser playbooks', async () => {
  const res = await handleRpcRequest({ jsonrpc: '2.0', id: 8, method: 'prompts/list' });
  const names = res.result.prompts.map((p) => p.name);
  assert.deepEqual(names, ['integrate_naija_ads', 'debug_naija_ads_integration', 'generate_campaign_assets']);
});

test('prompts/get generate_campaign_assets returns advertiser workflow', async () => {
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 14,
    method: 'prompts/get',
    params: {
      name: 'generate_campaign_assets',
      arguments: { brand_name: 'ChopFast', format: 'rewarded', offer: 'Free Lagos delivery' },
    },
  });
  const text = res.result.messages[0].content.text;
  assert.ok(text.includes('get_advertiser_creative_brief'));
  assert.ok(text.includes('validate_creative_manifest'));
  assert.ok(text.includes('ChopFast'));
});

test('prompts/get rejects an unknown prompt name', async () => {
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 11,
    method: 'prompts/get',
    params: { name: 'nope' },
  });
  assert.equal(res.error.code, -32602);
});

test('test_ad_request always forces mode="test"', async () => {
  let sentBody = null;
  const fakeFetch = async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return { status: 200, text: async () => JSON.stringify({ fill: true, test: true, impression_id: 'imp_1' }) };
  };
  const res = await handleRpcRequest(
    {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'test_ad_request',
        arguments: { app_id: 'app_1', placement_id: 'plc_1', ad_type: 'native', base_url: 'http://localhost:8080' },
      },
    },
    fakeFetch,
  );
  assert.equal(sentBody.mode, 'test');
  assert.equal(sentBody.ad_type, 'native');
  const out = JSON.parse(res.result.content[0].text);
  assert.equal(out.body.fill, true);
});
