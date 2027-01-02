import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAds, defineNaijaAdElement } from './index';
import { getRenderRootForTests, setGeometryChecksForTests, setPaintTimeoutForTests } from './render';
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

  it('mounts viewport-docked audio via ads.mount() without requiring a container', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/v1/ads/request')) {
        return jsonResponse(200, {
          fill: true,
          test: true,
          impression_id: 'imp_audio',
          ad_type: 'audio',
          expires_in: 600,
        });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    }));

    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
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

  it('unmounting during the request never renders or attests, so a quick re-mount counts once', async () => {
    const events: string[] = [];
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/v1/ads/request')) {
        n += 1;
        return jsonResponse(200, { fill: true, test: true, impression_id: `imp_${n}`, expires_in: 600 });
      }
      const body = JSON.parse(String(init?.body)) as { event_type: string; impression_id: string };
      events.push(`${body.event_type}:${body.impression_id}`);
      return jsonResponse(202, { accepted: true });
    }));
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test' });
    const first = ads.mount(slot, { placementId: 'pl_1', format: 'native' });
    first.destroy();
    const second = ads.mount(slot, { placementId: 'pl_1', format: 'native' });
    expect(await first.ready).toBeNull();
    expect((await second.ready)?.impressionId).toBe('imp_2');
    expect(slot.children).toHaveLength(1);
    expect(events).toEqual(['impression:imp_2']);
    second.destroy();
  });

  it('destroyAll() cancels loads still in flight', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { fill: true, test: true, impression_id: 'imp_1' })));
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test' });
    const pending = ads.loadInterstitial('pl_1');
    ads.destroyAll();
    await expect(pending).rejects.toMatchObject({ code: 'destroyed' });
  });

  it('re-mounts into a slot that an earlier no_fill collapsed, using the instance theme', async () => {
    let fill = false;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => String(input).endsWith('/v1/ads/request')
      ? jsonResponse(200, { fill, test: true, impression_id: 'imp_again', banner_size: '320x50' })
      : jsonResponse(202, { accepted: true })));
    const slot = document.createElement('div');
    slot.getBoundingClientRect = () => ({ width: slot.style.display === 'none' ? 0 : 320, height: 50 }) as DOMRect;
    document.body.appendChild(slot);
    const ads = createAds({ appId: 'app_1', baseUrl: 'http://api.test', theme: { mode: 'dark' } });
    await ads.mount(slot, { placementId: 'pl_1', format: 'banner' }).ready;
    expect(slot.style.display).toBe('none');

    fill = true;
    const handle = ads.mount(slot, { placementId: 'pl_1', format: 'banner' });
    expect((await handle.ready)?.impressionId).toBe('imp_again');
    expect(slot.style.display).toBe('');
    const css = getRenderRootForTests(slot.firstElementChild as HTMLElement)!.querySelector('style')!.textContent;
    expect(css).toContain('color-scheme:dark');
    handle.destroy();
  });

  it('v0.6 <naija-ad> inherits <meta name="naija-ads-app-id">, mounts sticky bottom-anchor banners, and remounts reactively on attribute change', async () => {
    let n = 0;
    const requestedPlacements: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/v1/ads/request')) {
        n += 1;
        const body = JSON.parse(String(init?.body)) as { placement_id: string };
        requestedPlacements.push(body.placement_id);
        return jsonResponse(200, {
          fill: true,
          test: true,
          impression_id: `imp_meta_${n}`,
          ad_type: 'banner',
          banner_size: '320x50',
          expires_in: 600,
        });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    }));
    defineNaijaAdElement();

    const meta = document.createElement('meta');
    meta.name = 'naija-ads-app-id';
    meta.content = 'app_from_meta';
    document.head.appendChild(meta);

    const el = document.createElement('naija-ad');
    el.setAttribute('placement-id', 'pl_sticky_1');
    el.setAttribute('format', 'banner');
    el.setAttribute('position', 'bottom-anchor');
    el.setAttribute('base-url', 'http://api.test');

    const firstFill = new Promise<string>((resolve) => {
      el.addEventListener('naija:fill', (e) => resolve((e as CustomEvent).detail.impressionId), { once: true });
    });
    document.body.appendChild(el);
    expect(await firstFill).toBe('imp_meta_1');
    expect(document.body.querySelector('[data-banner-position="bottom-anchor"]')).toBeTruthy();

    // Reactive attribute update remounts cleanly
    const secondFill = new Promise<string>((resolve) => {
      el.addEventListener('naija:fill', (e) => resolve((e as CustomEvent).detail.impressionId), { once: true });
    });
    el.setAttribute('placement-id', 'pl_sticky_2');
    expect(await secondFill).toBe('imp_meta_2');
    expect(requestedPlacements).toEqual(['pl_sticky_1', 'pl_sticky_2']);

    el.remove();
    meta.remove();
  });
});
