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

async function until(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function overlayRoot(format: string): ShadowRoot {
  const host = document.querySelector<HTMLElement>(`[data-naija-ads="${format}"]`);
  if (!host) throw new Error(`${format} host not found`);
  const root = getRenderRootForTests(host);
  if (!root) throw new Error(`${format} shadow root not found`);
  return root;
}

function eventBodies(fetchMock: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return fetchMock.mock.calls
    .filter((call) => String(call[0]).endsWith('/v1/ads/events'))
    .map((call) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>);
}

describe('InterstitialAd', () => {
  beforeEach(() => {
    resetSessionId();
    setPaintTimeoutForTests(50);
    setGeometryChecksForTests(false);
    document.body.innerHTML = '';
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });

  afterEach(() => {
    try { getInitialized().destroyAll(); } catch {}
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubFetch(requestResponse: unknown): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/v1/ads/request')) return jsonResponse(200, requestResponse);
      return jsonResponse(202, { accepted: true, duplicate: false });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('test mode: shows a full-screen overlay, attests the impression, dismisses immediately', async () => {
    const fetchMock = stubFetch({
      fill: true, test: true, impression_id: 'imp_1', ad_type: 'interstitial', expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });

    const ad = await getInitialized().loadInterstitial('pl_int');
    expect(ad.isReady()).toBe(true);
    const dismissed = vi.fn();
    ad.on('dismissed', dismissed);
    const pending = ad.show();
    await flush();

    const root = overlayRoot('interstitial');
    const overlay = root.querySelector('.naija-overlay');
    expect(overlay).toBeTruthy();
    expect(overlay?.textContent).toContain('Test interstitial');
    await until(() => eventBodies(fetchMock as never).some((b) => b.event_type === 'impression'));

    (overlay!.querySelector('.naija-close') as HTMLButtonElement).click();
    await pending;
    await flush();
    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-naija-ads="interstitial"]')).toBeNull();
  });

  it('live video: shows Skip countdown, fires video events in order, and transitions to End Card on ended', async () => {
    const fetchMock = stubFetch({
      fill: true, test: false, impression_id: 'imp_2', ad_type: 'interstitial', expires_in: 600,
      creative: {
        kind: 'video',
        mime_type: 'video/mp4',
        url: 'http://cdn/vid.mp4',
        duration_ms: 15_000,
        skip_after_ms: 5_000,
        poster_url: 'http://cdn/poster.jpg',
        video_card: {
          brand_name: 'ChopFast',
          headline: 'Hot Jollof in 20 minutes',
          body: 'Free delivery across Lekki, Yaba, and Ikeja.',
          cta_label: 'Order now',
        },
      },
      click_url: 'http://adv.example/click',
      render_token: 'tok_1',
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

    const ad = await getInitialized().loadInterstitial('pl_int');
    const pending = ad.show();
    await flush();
    const root = overlayRoot('interstitial');
    const close = root.querySelector<HTMLButtonElement>('.naija-close')!;
    const skipBtn = root.querySelector<HTMLButtonElement>('.naija-skip-btn')!;
    expect(close.disabled).toBe(true);
    expect(skipBtn.disabled).toBe(true);
    expect(skipBtn.textContent).toContain('Skip in 5s');

    const video = root.querySelector('video') as HTMLVideoElement;
    expect(video).toBeTruthy();
    expect(video.muted).toBe(false);
    expect(root.querySelector('.naija-sound')).toBeNull();

    video.dispatchEvent(new Event('loadeddata'));
    await flush();
    video.dispatchEvent(new Event('playing'));
    await flush();
    video.dispatchEvent(new Event('ended'));
    await until(() => eventBodies(fetchMock as never).some((b) => b.event_type === 'video_completed'));

    const types = eventBodies(fetchMock as never).map((b) => b.event_type).filter((type) => type !== 'viewability');
    expect(types).toEqual(['impression', 'video_started', 'video_completed']);

    // Post-video End Card appears and unlocks dismiss
    expect(root.querySelector('.naija-endcard')).toBeTruthy();
    expect(close.disabled).toBe(false);
    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    await pending;
    expect(document.querySelector('[data-naija-ads="interstitial"]')).toBeNull();
  });

  it('refuses to show a loaded ad after the server expiry', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    stubFetch({ fill: true, test: true, impression_id: 'imp_old', ad_type: 'interstitial', expires_in: 1 });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const ad = await getInitialized().loadInterstitial('pl_int');
    now.mockReturnValue(2_001);
    expect(ad.isReady()).toBe(false);

    await expect(ad.show()).rejects.toMatchObject({ code: 'expired' });
    expect(document.querySelector('[data-naija-ads="interstitial"]')).toBeNull();
  });

  it('renders full-screen native themed sponsor card layout and exposes assets snapshot', async () => {
    const fetchMock = stubFetch({
      fill: true, test: false, impression_id: 'imp_card_1', ad_type: 'interstitial', expires_in: 600,
      creative: {
        kind: 'video',
        mime_type: 'video/mp4',
        url: 'http://cdn/vid.mp4',
        duration_ms: 15_000,
        skip_after_ms: 5_000,
        poster_url: 'http://cdn/poster.jpg',
        video_card: {
          brand_name: 'Lagos Express',
          headline: 'Same-day delivery',
          body: 'Across mainland and island.',
        },
      },
      click_url: 'https://lagosexpress.ng',
      render_token: 'tok_card',
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

    const ad = await getInitialized().loadInterstitial('pl_int', {
      theme: { mode: 'light', accentColor: '#008751' },
      ui: { companionLayout: 'card', companionPosition: 'floating-right' },
    });
    expect(ad.assets.brandName).toBe('Lagos Express');
    expect(ad.assets.ctaLabel).toBe('Visit');

    const pending = ad.show();
    await flush();

    const host = document.body.querySelector<HTMLElement>('[data-naija-ads="interstitial"]');
    expect(host).toBeTruthy();
    expect(host?.dataset.display).toBe('overlay');
    const root = getRenderRootForTests(host!)!;
    expect(root.querySelector('.naija-companion-float-right')).toBeTruthy();
    expect(root.querySelector('.naija-companion-card')).toBeTruthy();
    expect(root.querySelector('.naija-companion-themed')).toBeTruthy();
    expect(root.querySelector('.naija-companion-cta')?.textContent).toBe('Visit');

    const video = root.querySelector('video') as HTMLVideoElement;
    video.dispatchEvent(new Event('loadeddata'));
    await flush();
    video.dispatchEvent(new Event('ended'));
    await until(() => eventBodies(fetchMock as never).some((b) => b.event_type === 'video_completed'));

    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    await pending;
    expect(document.body.querySelector('[data-naija-ads="interstitial"]')).toBeNull();
  });

  it('positions full-screen HUD, pill companion, and End Card per ui options', async () => {
    stubFetch({
      fill: true, test: false, impression_id: 'imp_pos', ad_type: 'interstitial', expires_in: 600,
      creative: {
        kind: 'video',
        mime_type: 'video/mp4',
        url: 'http://cdn/vid.mp4',
        duration_ms: 10_000,
        video_card: { brand_name: 'KoloPay', headline: 'Instant payouts' },
      },
      click_url: 'https://kolopay.ng',
      render_token: 'tok_pos',
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

    const ad = await getInitialized().loadInterstitial('pl_int', {
      ui: {
        hudPosition: 'bottom',
        hudAlign: 'right',
        companionPosition: 'floating-left',
        companionLayout: 'pill',
        endCardPosition: 'bottom-sheet',
      },
    });
    const pending = ad.show();
    await flush();

    const root = overlayRoot('interstitial');
    expect(root.querySelector('.naija-hud-bottom')).toBeTruthy();
    expect(root.querySelector('.naija-hud-right')).toBeTruthy();
    expect(root.querySelector('.naija-companion-float-left')).toBeTruthy();
    expect(root.querySelector('.naija-companion-pill')).toBeTruthy();

    const video = root.querySelector('video') as HTMLVideoElement;
    video.dispatchEvent(new Event('loadeddata'));
    video.dispatchEvent(new Event('ended'));
    await until(() => Boolean(root.querySelector('.naija-endcard-bottom-sheet')));
    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    await pending;
  });

  it('reports a click made just before dismissal while the impression is in flight', async () => {
    let ackImpression = (): void => {};
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/v1/ads/request')) {
        return jsonResponse(200, { fill: true, test: true, impression_id: 'imp_fast', expires_in: 600 });
      }
      if (String(init?.body).includes('"event_type":"impression"')) await new Promise<void>((resolve) => { ackImpression = resolve; });
      return jsonResponse(202, { accepted: true, duplicate: false });
    });
    vi.stubGlobal('fetch', fetchMock);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const pending = (await getInitialized().loadInterstitial('pl_int')).show();
    await until(() => eventBodies(fetchMock as never).some((b) => b.impression_id === 'imp_fast'));
    const root = overlayRoot('interstitial');
    root.querySelector<HTMLButtonElement>('.naija-click')!.click();
    root.querySelector<HTMLButtonElement>('.naija-close')!.click();
    await pending;
    ackImpression();
    await until(() => eventBodies(fetchMock as never).some((b) => b.event_type === 'click' && b.impression_id === 'imp_fast'));
  });

  it('v0.6 youtube preset: derives clean domain + monogram when video_card is omitted, renders radial ring, emits overlay hooks, and auto-pauses on tab hide', async () => {
    stubFetch({
      fill: true,
      test: false,
      impression_id: 'imp_yt_1',
      ad_type: 'interstitial',
      expires_in: 600,
      creative: {
        kind: 'video',
        mime_type: 'video/mp4',
        url: 'http://cdn/seeker.mp4',
        duration_ms: 15_000,
        skip_after_ms: 5_000,
      },
      click_url: 'https://www.seekerexchange.com/swap',
      render_token: 'tok_yt',
    });
    const ads = initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const overlayLog: string[] = [];
    ads.on('overlay:open', (ev) => overlayLog.push(`open:${ev.adType}:${ev.impressionId}`));
    ads.on('overlay:close', (ev) => overlayLog.push(`close:${ev.adType}:${ev.impressionId}`));

    const ad = await ads.loadInterstitial('pl_int', { ui: { preset: 'youtube' } });
    expect(ad.assets.domain).toBe('seekerexchange.com');
    expect(ad.assets.headline).toBe('seekerexchange.com');

    const pending = ad.show();
    await flush();
    expect(overlayLog).toEqual(['open:interstitial:imp_yt_1']);

    const root = overlayRoot('interstitial');
    expect(root.querySelector('.naija-companion-yt-left')).toBeTruthy();
    expect(root.querySelector('.naija-skip-dock')).toBeTruthy();
    expect(root.querySelector('.naija-radial')).toBeTruthy();
    expect(root.querySelector('.naija-monogram')?.textContent).toBe('S');
    expect(root.textContent).not.toContain('Visit advertiser');
    expect(root.textContent).not.toContain('Tap below to explore this offer.');

    const video = root.querySelector('video')!;
    video.dispatchEvent(new Event('loadeddata'));
    await flush();
    video.dispatchEvent(new Event('playing'));

    // Tab visibility change auto-pauses video
    Object.defineProperty(video, 'paused', { value: false, configurable: true });
    const pauseSpy = vi.spyOn(video, 'pause');
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(pauseSpy).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });

    video.dispatchEvent(new Event('ended'));
    await until(() => Boolean(root.querySelector('.naija-endcard')));
    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    await pending;
    expect(overlayLog).toEqual(['open:interstitial:imp_yt_1', 'close:interstitial:imp_yt_1']);
  });
});
