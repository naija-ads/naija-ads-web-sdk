import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getInitialized, initialize } from './index';
import { resetSessionId } from './session';
import { getRenderRootForTests, setGeometryChecksForTests, setPaintTimeoutForTests } from './render';

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function bannerRoot(container: HTMLElement): ShadowRoot {
  const host = container.querySelector<HTMLElement>('[data-naija-ads="banner"]');
  if (!host) throw new Error('banner host not found');
  const root = getRenderRootForTests(host);
  if (!root) throw new Error('banner shadow root not found');
  return root;
}

function eventBodies(fetchMock: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return fetchMock.mock.calls
    .filter((call) => String(call[0]).endsWith('/v1/ads/events'))
    .map((call) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>);
}

/** fetch mock: /v1/ads/request answered by `requestResponse`, events accepted. */
function stubFetch(requestResponse: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/v1/ads/request')) return jsonResponse(status, requestResponse);
    return jsonResponse(202, { accepted: true, duplicate: false });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('BannerAd', () => {
  let container: HTMLElement;

  beforeEach(() => {
    resetSessionId();
    setPaintTimeoutForTests(50); // jsdom never fires img load events; skip the long fallback
    setGeometryChecksForTests(false);
    document.body.innerHTML = '';
    container = document.createElement('div');
    container.getBoundingClientRect = () => ({ width: 360, height: 100, x: 0, y: 0, top: 0, left: 0, right: 360, bottom: 100, toJSON: () => ({}) });
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    getInitializedSafe()?.destroyAll();
  });

  function getInitializedSafe(): { destroyAll(): void } | null {
    try {
      return getInitialized() as unknown as { destroyAll(): void };
    } catch {
      return null;
    }
  }

  it('test mode: renders the built-in test banner and attests the impression', async () => {
    const fetchMock = stubFetch({
      fill: true, test: true, impression_id: 'imp_1', ad_type: 'banner', banner_size: '320x50', expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });

    const ad = await getInitialized().loadBanner('pl_banner', { container });
    const root = bannerRoot(container);
    expect(root.querySelector('.naija-test')).toBeTruthy();
    expect(root.querySelector('.naija-test')?.textContent).toContain('Test banner · 320×50');
    expect(root.textContent).toContain('Test ad');

    await flush();
    const impression = eventBodies(fetchMock as never).find((b) => b.event_type === 'impression');
    expect(impression).toMatchObject({
      event_type: 'impression',
      impression_id: 'imp_1',
      placement_id: 'pl_banner',
      mode: 'test',
    });
    expect(impression?.render_token).toBeUndefined();

    ad.destroy();
    expect(container.querySelector('[data-naija-ads="banner"]')).toBeNull();
    await flush();
    const viewability = eventBodies(fetchMock as never).find((b) => b.event_type === 'viewability');
    expect(viewability).toMatchObject({ visible_fraction_bps: 0, continuous_visible_ms: 0 });
  });

  it('live: renders the served creative, sends the render token, opens the served click_url', async () => {
    const fetchMock = stubFetch({
      fill: true, test: false, impression_id: 'imp_2', ad_type: 'banner', banner_size: '320x50', expires_in: 600,
      creative: { kind: 'image', mime_type: 'image/png', url: 'http://cdn/img.png', width: 320, height: 50 },
      click_url: 'http://adv.example/click',
      render_token: 'tok_1',
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);

    const pending = getInitialized().loadBanner('pl_banner', { container, layout: 'anchored' });
    await flush();
    const root = bannerRoot(container);
    const img = root.querySelector('img');
    expect(img?.getAttribute('src')).toBe('http://cdn/img.png');
    img?.dispatchEvent(new Event('load'));
    const ad = await pending;
    await flush();

    const impression = eventBodies(fetchMock as never).find((b) => b.event_type === 'impression');
    expect(impression?.render_token).toBe('tok_1');

    (root.querySelector('.naija-click') as HTMLButtonElement).click();
    await flush();
    expect(openSpy).toHaveBeenCalledWith('http://adv.example/click', '_blank', 'noopener,noreferrer');
    const click = eventBodies(fetchMock as never).find((b) => b.event_type === 'click');
    expect(click?.impression_id).toBe('imp_2');

    ad.destroy();
  });

  it('no-fill rejects with code no_fill and the server reason', async () => {
    stubFetch({ fill: false, reason: 'no_campaigns' });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    await expect(getInitialized().loadBanner('pl_banner', { container })).rejects.toMatchObject({
      code: 'no_fill',
      reason: 'no_campaigns',
    });
  });

  it('refresh re-requests and re-attests with the new impression', async () => {
    let requestCount = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/v1/ads/request')) {
        requestCount += 1;
        const n = requestCount;
        return jsonResponse(200, {
          fill: true, test: false, impression_id: `imp_${n}`, ad_type: 'banner', banner_size: '320x50', expires_in: 600,
          creative: { kind: 'image', mime_type: 'image/png', url: `http://cdn/img_${n}.png` },
          render_token: `tok_${n}`,
        });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    });
    vi.stubGlobal('fetch', fetchMock);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

    const first = getInitialized().loadBanner('pl_banner', { container });
    await flush();
    (bannerRoot(container).querySelector('img') as HTMLImageElement).dispatchEvent(new Event('load'));
    const ad = await first;
    await flush();

    const refreshed = ad.refresh();
    await flush();
    (bannerRoot(container).querySelector('img') as HTMLImageElement).dispatchEvent(new Event('load'));
    await refreshed;
    await flush();

    const impressions = eventBodies(fetchMock as never).filter((b) => b.event_type === 'impression');
    expect(impressions.map((b) => b.impression_id)).toEqual(['imp_1', 'imp_2']);
    expect((bannerRoot(container).querySelector('img') as HTMLImageElement).getAttribute('src')).toBe('http://cdn/img_2.png');
    ad.destroy();
  });

  it('coalesces concurrent refresh triggers into one new request', async () => {
    let requestCount = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/v1/ads/request')) {
        requestCount += 1;
        return jsonResponse(200, {
          fill: true, test: false, impression_id: `imp_${requestCount}`, ad_type: 'banner',
          banner_size: '320x50', expires_in: 600,
          creative: { kind: 'image', mime_type: 'image/png', url: `http://cdn/${requestCount}.png` },
          render_token: `tok_${requestCount}`,
        });
      }
      return jsonResponse(202, { accepted: true, duplicate: false });
    });
    vi.stubGlobal('fetch', fetchMock);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const initial = getInitialized().loadBanner('pl_banner', { container });
    await flush();
    (bannerRoot(container).querySelector('img') as HTMLImageElement).dispatchEvent(new Event('load'));
    const ad = await initial;

    const first = ad.refresh();
    const second = ad.refresh();
    await flush();
    (bannerRoot(container).querySelector('img') as HTMLImageElement).dispatchEvent(new Event('load'));
    await Promise.all([first, second]);

    expect(requestCount).toBe(2);
  });

  it('rejects refresh intervals that would hurt viewability', async () => {
    const fetchMock = stubFetch({ fill: true, test: true, impression_id: 'imp_1', ad_type: 'banner', expires_in: 600 });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    await expect(getInitialized().loadBanner('pl', { container, refreshIntervalMs: 1000 })).rejects.toMatchObject({
      code: 'invalid_config',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('test mode exercises keyboard-safe click tracking without navigation', async () => {
    const fetchMock = stubFetch({
      fill: true, test: true, impression_id: 'imp_1', ad_type: 'banner', banner_layout: 'anchored', banner_size: '320x50', expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const ad = await getInitialized().loadBanner('pl_banner', { container, layout: 'anchored' });
    const clicked = vi.fn();
    ad.on('click', clicked);

    (bannerRoot(container).querySelector('.naija-click') as HTMLButtonElement).click();
    await flush();

    expect(clicked).toHaveBeenCalledTimes(1);
    expect(eventBodies(fetchMock as never).some((body) => body.event_type === 'click')).toBe(true);
  });

  it('rejects unknown placements with the server code (R10 diagnostics)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(404, { error: { code: 'unknown_placement', message: 'unknown app_id or placement_id' } })));
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    await expect(getInitialized().loadBanner('pl_banner', { container })).rejects.toMatchObject({
      code: 'unknown_placement',
      message: expect.stringContaining('dashboard'),
    });
  });

  it('does not send an impression when a live creative fails to load', async () => {
    const fetchMock = stubFetch({
      fill: true, test: false, impression_id: 'imp_bad', ad_type: 'banner', banner_layout: 'anchored', banner_size: '320x50', expires_in: 600,
      creative: { kind: 'image', mime_type: 'image/png', url: 'http://cdn/broken.png', width: 320, height: 50 },
      render_token: 'tok_bad',
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const pending = getInitialized().loadBanner('pl_banner', { container, layout: 'anchored' });
    await flush();
    (bannerRoot(container).querySelector('img') as HTMLImageElement).dispatchEvent(new Event('error'));

    await expect(pending).rejects.toMatchObject({ code: 'creative_failed' });
    expect(eventBodies(fetchMock as never).some((body) => body.event_type === 'impression')).toBe(false);
  });

  it('auto-refreshes DOM banners by default after 60s of visible time and emits refresh', async () => {
    vi.useFakeTimers();
    try {
      let reqN = 0;
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/v1/ads/request')) {
          reqN += 1;
          return jsonResponse(200, {
            fill: true, test: true, impression_id: `imp_${reqN}`, ad_type: 'banner',
            banner_size: '320x50', expires_in: 600,
          });
        }
        return jsonResponse(202, { accepted: true, duplicate: false });
      });
      vi.stubGlobal('fetch', fetchMock);
      initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });

      const pending = getInitialized().loadBanner('pl_banner', { container });
      await vi.advanceTimersByTimeAsync(100);
      const ad = await pending;
      const onRefresh = vi.fn();
      ad.on('refresh', onRefresh);

      // Should not refresh before 60s
      await vi.advanceTimersByTimeAsync(58_000);
      expect(reqN).toBe(1);

      // Hits 60s default visible refresh -> fetches second banner & emits refresh
      await vi.advanceTimersByTimeAsync(3_000);
      expect(reqN).toBe(2);
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(onRefresh).toHaveBeenCalledWith(expect.objectContaining({ impressionId: 'imp_2' }));
      ad.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows opting out of auto-refresh with refreshIntervalMs: 0', async () => {
    vi.useFakeTimers();
    try {
      let reqN = 0;
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/v1/ads/request')) {
          reqN += 1;
          return jsonResponse(200, {
            fill: true, test: true, impression_id: `imp_${reqN}`, ad_type: 'banner',
            banner_size: '320x50', expires_in: 600,
          });
        }
        return jsonResponse(202, { accepted: true, duplicate: false });
      });
      vi.stubGlobal('fetch', fetchMock);
      initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });

      const pending = getInitialized().loadBanner('pl_banner', { container, refreshIntervalMs: 0 });
      await vi.advanceTimersByTimeAsync(100);
      const ad = await pending;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(reqN).toBe(1);
      ad.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('showCustom renders custom surfaces and auto-refreshes via SDK timer', async () => {
    vi.useFakeTimers();
    try {
      let reqN = 0;
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/v1/ads/request')) {
          reqN += 1;
          return jsonResponse(200, {
            fill: true, test: false, impression_id: `imp_c_${reqN}`, ad_type: 'banner',
            banner_size: '320x50', expires_in: 600,
            creative: { kind: 'image', mime_type: 'image/png', url: `http://cdn/banner_${reqN}.png`, width: 320, height: 50 },
            click_url: 'https://www.seekerexchange.com/',
            render_token: `tok_c_${reqN}`,
          });
        }
        return jsonResponse(202, { accepted: true, duplicate: false });
      });
      vi.stubGlobal('fetch', fetchMock);
      initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

      const ad = await getInitialized().loadBanner('pl_banner', {
        layout: 'anchored',
        widthDp: 320,
        maxHeightDp: 50,
        refreshIntervalMs: 30_000,
      });
      const renderedUrls: string[] = [];
      const onRefresh = vi.fn();
      ad.on('refresh', onRefresh);

      await ad.showCustom((snap) => {
        if (snap.creative?.url) renderedUrls.push(snap.creative.url);
        return true;
      });
      expect(renderedUrls).toEqual(['http://cdn/banner_1.png']);

      await vi.advanceTimersByTimeAsync(31_000);
      expect(renderedUrls).toEqual(['http://cdn/banner_1.png', 'http://cdn/banner_2.png']);
      expect(onRefresh).toHaveBeenCalledTimes(1);
      ad.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  async function liveBannerWithPendingRefresh() {
    let n = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (!String(input).endsWith('/v1/ads/request')) return jsonResponse(202, { accepted: true, duplicate: false });
      n += 1;
      return jsonResponse(200, {
        fill: true, test: false, impression_id: `imp_${n}`, banner_size: '320x50', expires_in: 600, render_token: `tok_${n}`,
        creative: { kind: 'image', mime_type: 'image/png', url: `http://cdn/${n}.png` }, click_url: `http://adv${n}.example/`,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const pending = getInitialized().loadBanner('pl_banner', { container });
    await flush();
    bannerRoot(container).querySelector('img')!.dispatchEvent(new Event('load'));
    const ad = await pending;
    const refresh = ad.refresh();
    refresh.catch(() => {});
    await flush();
    expect(container.children).toHaveLength(2);
    return { ad, refresh, fetchMock };
  }

  it('a failed refresh keeps the old banner with its own click URL and impression', async () => {
    const { ad, refresh, fetchMock } = await liveBannerWithPendingRefresh();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    bannerRoot(container).querySelector('img')!.dispatchEvent(new Event('error'));
    await expect(refresh).rejects.toMatchObject({ code: 'creative_failed' });

    expect(container.children).toHaveLength(1);
    const root = bannerRoot(container);
    expect(root.querySelector('img')!.getAttribute('src')).toBe('http://cdn/1.png');
    root.querySelector<HTMLButtonElement>('.naija-click')!.click();
    await flush();
    expect(open.mock.calls[0][0]).toBe('http://adv1.example/');
    expect(eventBodies(fetchMock as never).find((b) => b.event_type === 'click')).toMatchObject({ impression_id: 'imp_1', render_token: 'tok_1' });
    ad.destroy();
  });

  it('destroy during a refresh removes both banners', async () => {
    const { ad, refresh } = await liveBannerWithPendingRefresh();
    ad.destroy();
    expect(container.children).toHaveLength(0);
    await refresh.catch(() => {});
    expect(container.children).toHaveLength(0);
  });

  it('v0.6 sticky bottom-anchor reserves body padding, collapses cleanly on chevron toggle, and restores on destroy', async () => {
    stubFetch({
      fill: true,
      test: true,
      impression_id: 'imp_anchor_1',
      ad_type: 'banner',
      banner_size: '320x50',
      expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    document.body.style.paddingBottom = '';

    const ad = await getInitialized().loadBanner('pl_anchor', {
      position: 'bottom-anchor',
      refreshIntervalMs: 0,
    });
    const host = document.body.querySelector<HTMLElement>('[data-naija-ads="banner"][data-banner-position="bottom-anchor"]');
    expect(host).toBeTruthy();
    expect(host?.dataset.display).toBe('anchor');
    expect(document.body.style.paddingBottom).toBe('64px');

    const root = getRenderRootForTests(host!)!;
    const toggle = root.querySelector<HTMLButtonElement>('.naija-anchor-toggle');
    expect(toggle).toBeTruthy();

    // Collapse sticky bar -> body padding restored while collapsed
    toggle!.click();
    expect(root.querySelector('.naija-anchor-collapsed')).toBeTruthy();
    expect(document.body.style.paddingBottom).toBe('');

    // Expand sticky bar -> body padding re-applied
    toggle!.click();
    expect(root.querySelector('.naija-anchor-collapsed')).toBeNull();
    expect(document.body.style.paddingBottom).toBe('64px');

    ad.destroy();
    expect(document.body.style.paddingBottom).toBe('');
    expect(document.body.querySelector('[data-banner-position="bottom-anchor"]')).toBeNull();
  });

  it('v0.6 frameStyle labeled renders non-occluding header attribution and cleans up skeleton placeholder', async () => {
    stubFetch({
      fill: true,
      test: true,
      impression_id: 'imp_lbl',
      ad_type: 'banner',
      banner_size: '300x250',
      expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const ad = await getInitialized().loadBanner('pl_inline', {
      container,
      layout: 'inline',
      frameStyle: 'labeled',
      placeholder: 'skeleton',
      refreshIntervalMs: 0,
    });
    expect(container.querySelector('[data-naija-placeholder]')).toBeNull();
    const root = bannerRoot(container);
    expect(root.querySelector('.naija-banner-label')?.textContent).toBe('Test ad');
    ad.destroy();
  });
});
