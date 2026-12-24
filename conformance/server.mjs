#!/usr/bin/env node
/**
 * Naija Ads Language-Agnostic SDK Conformance Server (`conformance/server.mjs`).
 *
 * Community SDK authors (React, Vue, Unity, Godot, Flutter, Android, iOS) can
 * point their SDK's `baseUrl` at this local server to verify wire-protocol
 * compliance against docs/SDK_DESIGN.md without hitting production.
 *
 * Usage:
 *   node conformance/server.mjs --port 8787
 *   GET http://127.0.0.1:8787/__conformance/report
 */
import http from 'node:http';
import crypto from 'node:crypto';

const portArgIdx = process.argv.indexOf('--port');
const PORT = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : 8787;

const VALID_FORMATS = new Set(['banner', 'interstitial', 'rewarded', 'audio', 'native']);
const VALID_EVENTS = new Set([
  'impression', 'click', 'video_started', 'video_completed',
  'audio_started', 'audio_q1', 'audio_q2', 'audio_q3', 'audio_completed', 'viewability',
]);

const state = {
  requests: [],
  events: [],
  impressions: new Map(),
  seenImpressions: new Set(),
  seenEventIds: new Set(),
  violations: [],
};

function recordViolation(rule, message, context = {}) {
  state.violations.push({ rule, message, context, at: new Date().toISOString() });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

export function createConformanceServer() {
  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/__conformance/report') {
      return sendJson(res, 200, {
        passed: state.violations.length === 0,
        requests: state.requests.length,
        events: state.events.length,
        violations: state.violations,
      });
    }

    if (req.method === 'POST' && req.url === '/__conformance/reset') {
      state.requests = [];
      state.events = [];
      state.impressions.clear();
      state.seenImpressions.clear();
      state.seenEventIds.clear();
      state.violations = [];
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && req.url === '/v1/ads/request') {
      const body = await readJson(req).catch(() => null);
      if (!body || !body.app_id || !body.placement_id || !body.session_id) {
        recordViolation('request_required_fields', 'Missing app_id, placement_id, or session_id', { body });
        return sendJson(res, 400, { error: { code: 'invalid_field', message: 'Required field missing' } });
      }
      if (!VALID_FORMATS.has(body.ad_type)) {
        recordViolation('request_ad_type', `Invalid ad_type "${body.ad_type}"`);
        return sendJson(res, 400, { error: { code: 'invalid_field', field: 'ad_type', message: 'Invalid ad_type' } });
      }
      if (body.mode !== 'test' && body.mode !== 'live') {
        recordViolation('request_mode', `Invalid mode "${body.mode}"`);
        return sendJson(res, 400, { error: { code: 'invalid_field', field: 'mode', message: 'Invalid mode' } });
      }
      state.requests.push(body);

      if (body.placement_id === 'plc_nofill') {
        return sendJson(res, 200, { fill: false, test: body.mode === 'test', reason: 'no_campaigns' });
      }

      const impressionId = `imp_${crypto.randomBytes(8).toString('hex')}`;
      const renderToken = `rtok_${crypto.randomBytes(12).toString('hex')}`;
      state.impressions.set(impressionId, {
        placementId: body.placement_id,
        sessionId: body.session_id,
        adType: body.ad_type,
        mode: body.mode,
        renderToken,
      });

      const response = {
        fill: true,
        test: body.mode === 'test',
        impression_id: impressionId,
        ad_type: body.ad_type,
        expires_in: 600,
        ...(body.ad_type === 'banner' ? { banner_layout: 'anchored', banner_size: '320x50' } : {}),
        ...(body.mode === 'live'
          ? {
              render_token: renderToken,
              click_url: 'https://advertiser.example.ng/landing',
              creative:
                body.ad_type === 'native'
                  ? {
                      kind: 'native',
                      mime_type: 'image/png',
                      url: 'https://cdn.example.ng/native-hero.png',
                      icon_url: 'https://cdn.example.ng/icon.png',
                      native: {
                        headline: 'Conformance Native Ad',
                        body: 'Structured copy rendered inside closed Shadow DOM.',
                        cta_label: 'Open',
                        brand_name: 'Naija Conformance',
                      },
                    }
                  : body.ad_type === 'audio'
                    ? {
                        kind: 'audio',
                        mime_type: 'audio/mpeg',
                        url: 'https://cdn.example.ng/track.mp3',
                        duration_ms: 45000,
                        companion_url: 'https://cdn.example.ng/companion.png',
                        companion_size: '300x250',
                        track: { title: 'Lagos Nights', artist: 'Kola Boy', genre: 'afrobeats', is_explicit: false },
                      }
                    : {
                        kind: body.ad_type === 'rewarded' ? 'video' : 'image',
                        mime_type: body.ad_type === 'rewarded' ? 'video/mp4' : 'image/png',
                        url: body.ad_type === 'rewarded' ? 'https://cdn.example.ng/ad.mp4' : 'https://cdn.example.ng/320x50.png',
                        width: 320,
                        height: 50,
                        ...(body.ad_type === 'rewarded' ? { duration_ms: 15000, poster_url: 'https://cdn.example.ng/poster.png' } : {}),
                      },
            }
          : {}),
      };
      return sendJson(res, 200, response);
    }

    if (req.method === 'POST' && req.url === '/v1/ads/events') {
      const ev = await readJson(req).catch(() => null);
      if (!ev || !ev.event_id || !ev.impression_id || !ev.placement_id || !ev.session_id) {
        recordViolation('event_required_fields', 'Missing required event identifiers', { ev });
        return sendJson(res, 400, { error: { code: 'invalid_field', message: 'Missing required event field' } });
      }
      if (!VALID_EVENTS.has(ev.event_type)) {
        recordViolation('event_type_invalid', `Invalid event_type "${ev.event_type}"`);
        return sendJson(res, 400, { error: { code: 'invalid_field', field: 'event_type', message: 'Invalid event_type' } });
      }
      const imp = state.impressions.get(ev.impression_id);
      if (!imp || imp.placementId !== ev.placement_id || imp.sessionId !== ev.session_id) {
        recordViolation('event_binding_mismatch', 'Event impression/placement/session binding mismatch', { ev });
        return sendJson(res, 404, { error: { code: 'unknown_impression', message: 'Unknown impression' } });
      }
      if (imp.mode === 'live' && ev.event_type === 'impression' && ev.render_token !== imp.renderToken) {
        recordViolation('render_token_invalid', 'Live impression missing or wrong render_token', { ev });
        return sendJson(res, 403, { error: { code: 'invalid_render_token', message: 'Invalid render token' } });
      }
      if (ev.event_type !== 'impression' && !state.seenImpressions.has(ev.impression_id)) {
        recordViolation('event_out_of_order', `Sent "${ev.event_type}" before impression was recorded`, { ev });
        return sendJson(res, 409, { error: { code: 'out_of_order', message: 'Impression must arrive first' } });
      }
      const duplicate = state.seenEventIds.has(ev.event_id);
      if (!duplicate) {
        state.seenEventIds.add(ev.event_id);
        if (ev.event_type === 'impression') state.seenImpressions.add(ev.impression_id);
        state.events.push(ev);
      }
      const reward =
        ev.event_type === 'video_completed' && imp.adType === 'rewarded'
          ? { status: 'confirmed', reward_token: `rw_${crypto.randomBytes(8).toString('hex')}`, impression_id: ev.impression_id }
          : undefined;
      return sendJson(res, 202, { accepted: true, duplicate, ...(reward ? { reward } : {}) });
    }

    return sendJson(res, 404, { error: { code: 'not_found', message: 'Unknown conformance route' } });
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server.mjs')) {
  const srv = createConformanceServer();
  srv.listen(PORT, '127.0.0.1', () => {
    console.log(`Naija Ads Conformance Server listening on http://127.0.0.1:${PORT}`);
  });
}
