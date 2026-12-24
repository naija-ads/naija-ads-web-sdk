#!/usr/bin/env node
/**
 * Runs the conformance harness against `dist/core.js` to verify wire-protocol
 * compliance end-to-end across all 5 formats, no-fill handling, render token
 * binding, event ordering, and duplicate event_id idempotency.
 */
import assert from 'node:assert/strict';
import { createConformanceServer } from './server.mjs';
import { ApiClient, uuid } from '../dist/core.js';

const server = createConformanceServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const client = new ApiClient({ appId: 'app_conformance', baseUrl, mode: 'live' });
  const sessionId = `ses_${uuid()}`;

  // 1. No-fill returns fill=false without throwing.
  const noFill = await client.requestAd({ placementId: 'plc_nofill', adType: 'banner', sessionId });
  assert.equal(noFill.fill, false);
  assert.equal(noFill.reason, 'no_campaigns');

  // 2. All 5 formats fill cleanly and obey strict impression -> follow-up ordering.
  for (const adType of ['banner', 'interstitial', 'rewarded', 'audio', 'native']) {
    const fill = await client.requestAd({ placementId: `plc_${adType}`, adType, sessionId });
    assert.equal(fill.fill, true, `${adType} must fill`);
    assert.ok(fill.impressionId && fill.renderToken, `${adType} must include impressionId + renderToken`);

    const impEventId = uuid();
    const impAck = await client.sendEvent({
      event_id: impEventId,
      event_type: 'impression',
      impression_id: fill.impressionId,
      placement_id: `plc_${adType}`,
      session_id: sessionId,
      mode: 'live',
      render_token: fill.renderToken,
    });
    assert.equal(impAck.accepted, true);
    assert.equal(impAck.duplicate, false);

    // Duplicate retry with identical event_id must be idempotent.
    const dupAck = await client.sendEvent({
      event_id: impEventId,
      event_type: 'impression',
      impression_id: fill.impressionId,
      placement_id: `plc_${adType}`,
      session_id: sessionId,
      mode: 'live',
      render_token: fill.renderToken,
    });
    assert.equal(dupAck.accepted, true);
    assert.equal(dupAck.duplicate, true);

    if (adType === 'audio') {
      for (const q of ['audio_started', 'audio_q1', 'audio_q2', 'audio_q3', 'audio_completed']) {
        const ack = await client.sendEvent({
          event_id: uuid(),
          event_type: q,
          impression_id: fill.impressionId,
          placement_id: `plc_${adType}`,
          session_id: sessionId,
          mode: 'live',
        });
        assert.equal(ack.accepted, true, q);
      }
    }

    if (adType === 'rewarded') {
      const rewardAck = await client.sendEvent({
        event_id: uuid(),
        event_type: 'video_completed',
        impression_id: fill.impressionId,
        placement_id: `plc_${adType}`,
        session_id: sessionId,
        mode: 'live',
      });
      assert.equal(rewardAck.reward?.status, 'confirmed');
      assert.ok(rewardAck.reward?.rewardToken);
    }

    const clickAck = await client.sendEvent({
      event_id: uuid(),
      event_type: 'click',
      impression_id: fill.impressionId,
      placement_id: `plc_${adType}`,
      session_id: sessionId,
      mode: 'live',
    });
    assert.equal(clickAck.accepted, true);
  }

  const report = await (await fetch(`${baseUrl}/__conformance/report`)).json();
  assert.equal(report.passed, true, `Conformance violations: ${JSON.stringify(report.violations)}`);
  console.log(`Conformance PASS (${report.requests} requests, ${report.events} events, 0 violations)`);
} finally {
  server.close();
}
