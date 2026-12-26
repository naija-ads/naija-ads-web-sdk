import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRpcRequest } from './server.mjs';

test('initialize and tools/list expose all 4 DX tools', async () => {
  const init = await handleRpcRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'naija-ads-mcp');

  const tools = await handleRpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = tools.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['get_format_specs', 'generate_sdk_integration', 'lint_sdk_integration', 'test_ad_request']);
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
});

test('generate_sdk_integration produces framework code with cleanup and theme', async () => {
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
  assert.ok(code.includes("loadNative('plc_feed'"));
  assert.ok(code.includes('ads.destroyAll()'));
});

test('lint_sdk_integration flags missing destroy, fast refresh, and unverified rewards', async () => {
  const badCode = `
    const ads = createAds({ appId: 'app_1', mode: 'live' });
    ads.loadBanner('plc_1', { layout: 'anchored', refreshIntervalMs: 5000 }); // 300x250
    const r = await ads.loadRewarded('plc_2');
    await r.show();
    giveCoins();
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
  assert.ok(rules.includes('hardcoded_live_mode'));
});

test('prompts/list exposes the integration and debug playbooks', async () => {
  const res = await handleRpcRequest({ jsonrpc: '2.0', id: 8, method: 'prompts/list' });
  const names = res.result.prompts.map((p) => p.name);
  assert.deepEqual(names, ['integrate_naija_ads', 'debug_naija_ads_integration']);
  const integrate = res.result.prompts.find((p) => p.name === 'integrate_naija_ads');
  assert.ok(integrate.arguments.some((a) => a.name === 'framework'));
});

test('prompts/get integrate_naija_ads returns a format-specific, test-mode playbook', async () => {
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 9,
    method: 'prompts/get',
    params: {
      name: 'integrate_naija_ads',
      arguments: { framework: 'vue', format: 'rewarded', app_id: 'app_demo', placement_id: 'plc_coins' },
    },
  });
  const text = res.result.messages[0].content.text;
  assert.ok(text.includes('rewarded'));
  assert.ok(text.includes('plc_coins'));
  assert.ok(text.includes('/v1/rewards/verify')); // reward must be server-verified
  assert.ok(text.includes('generate_sdk_integration')); // orchestrates the DX tools
  assert.ok(text.includes('mode: "test"'));
});

test('prompts/get debug playbook maps a specific error code', async () => {
  const res = await handleRpcRequest({
    jsonrpc: '2.0',
    id: 10,
    method: 'prompts/get',
    params: { name: 'debug_naija_ads_integration', arguments: { error_code: 'out_of_order' } },
  });
  const text = res.result.messages[0].content.text;
  assert.ok(text.includes('out_of_order'));
  assert.ok(text.includes('lint_sdk_integration'));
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
