import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAds, defineNaijaAdElement } from './index';
import { setGeometryChecksForTests, setPaintTimeoutForTests } from './render';
import { resetSessionId } from './session';

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('mount(), preload helpers, and <naija-ad>', () => {
  beforeEach(() => {
    resetSessionId();
    setPaintTimeoutForTests(50);
    setGeometryChecksForTests(false);
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('mount() collapses container cleanly on no_fill without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { fill: false, test: true, reason: 'no_campaigns' })));
    const slot = document.createElement('div');
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue({ width: 320, height: 250 } as DOMRect);
    document.body.appendChild(slot);

    const onNoFill = vi.fn();
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const handle = ads.mount(slot, { placementId: 'pl_1', format: 'banner', onNoFill });

    const mounted = await handle.ready;
    expect(mounted).toBeNull();
    expect(onNoFill).toHaveBeenCalledWith('no_campaigns');
    expect(slot.style.display).toBe('none');
    handle.destroy();
  });

  it('preloadRewarded returns null on no_fill instead of throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { fill: false, test: true, reason: 'no_campaigns' })));
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const preloaded = await ads.preloadRewarded('pl_rew');
    expect(preloaded).toBeNull();
  });

  it('defineNaijaAdElement mounts <naija-ad> declaratively and cleans up on remove', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/v1/ads/request')) {
        return jsonResponse(200, { fill: true, test: true, impression_id: 'imp_el', ad_type: 'native', expires_in: 600 });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    });
    vi.stubGlobal('fetch', fetchMock);
    defineNaijaAdElement();

    const el = document.createElement('naija-ad');
    el.setAttribute('app-id', 'app_1');
    el.setAttribute('placement-id', 'pl_nat');
    el.setAttribute('format', 'native');
    el.setAttribute('base-url', 'http://api.test');
    const filled = new Promise<string>((resolve) => {
      el.addEventListener('naija:fill', (e) => resolve((e as CustomEvent).detail.impressionId));
    });
    document.body.appendChild(el);

    expect(await filled).toBe('imp_el');
    el.remove();
  });

  it('mounts inline native video and viewport-docked audio via ads.mount() and <naija-ad>', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/v1/ads/request')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { ad_type?: string };
        return jsonResponse(200, {
          fill: true,
          test: true,
          impression_id: `imp_${body.ad_type}`,
          ad_type: body.ad_type,
          expires_in: 600,
        });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    }));

    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });

    const videoHandle = ads.mount(slot, {
      placementId: 'pl_vid',
      format: 'interstitial',
      videoUi: { presentation: 'inline', inlineLayout: 'card' },
    });
    const vidAd = await videoHandle.ready;
    expect(vidAd?.impressionId).toBe('imp_interstitial');
    await new Promise((r) => setTimeout(r, 20));
    expect(slot.querySelector('[data-naija-ads="interstitial"]')).toBeTruthy();
    videoHandle.destroy();

    const audioHandle = ads.mount(null, {
      placementId: 'pl_aud',
      format: 'audio',
      audioUi: { layout: 'pill', position: 'bottom-right' },
    });
    const audAd = await audioHandle.ready;
    expect(audAd?.impressionId).toBe('imp_audio');
    expect(document.body.querySelector('[data-naija-ads="audio"][data-dock-position="bottom-right"]')).toBeTruthy();
    audioHandle.destroy();
  });
});
