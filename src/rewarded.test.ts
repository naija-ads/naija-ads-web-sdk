import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getInitialized, initialize } from './index';
import type { RewardOutcome } from './rewarded';
import { resetSessionId } from './session';
import { getRenderRootForTests, setGeometryChecksForTests, setPaintTimeoutForTests } from './render';

async function until(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function rewardedRoot(): ShadowRoot {
  const host = document.querySelector<HTMLElement>('[data-naija-ads="rewarded"]');
  if (!host) throw new Error('rewarded host not found');
  const root = getRenderRootForTests(host);
  if (!root) throw new Error('rewarded shadow root not found');
  return root;
}

function eventBodies(fetchMock: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return fetchMock.mock.calls
    .filter((call) => String(call[0]).endsWith('/v1/ads/events'))
    .map((call) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>);
}

function stubFetch(requestResponse: unknown, eventResponse: unknown = { accepted: true, duplicate: false }): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/v1/ads/request')) return jsonResponse(200, requestResponse);
    return jsonResponse(202, eventResponse);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const LIVE_FILL = {
  fill: true, test: false, impression_id: 'imp_9', ad_type: 'rewarded', expires_in: 600,
  creative: {
    kind: 'video',
    mime_type: 'video/mp4',
    url: 'http://cdn/reward.mp4',
    duration_ms: 30_000,
    reward_after_ms: 15_000,
    poster_url: 'http://cdn/poster.jpg',
    video_card: {
      brand_name: 'KoloPay',
      headline: 'Zero-fee business transfers',
      body: 'Send and receive naira settlements in seconds.',
      cta_label: 'Learn more',
    },
  },
  click_url: 'https://kolopay.ng',
  render_token: 'rtok_1',
};

describe('RewardedAd', () => {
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

  it('test mode: cancels locked during first half, unlocks halfway, shows End Card and confirms', async () => {
    const fetchMock = stubFetch({
      fill: true, test: true, impression_id: 'imp_1', ad_type: 'rewarded', expires_in: 600,
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'test' });
    const ad = await getInitialized().loadRewarded('pl_rew', { testVideoDurationMs: 120 });
    expect(ad.isReady()).toBe(true);

    const pending = ad.show();
    await flush();
    const root = rewardedRoot();
    const close = root.querySelector<HTMLButtonElement>('.naija-close')!;
    expect(close.disabled).toBe(true);

    // Wait for End Card to appear after simulated video finishes
    await until(() => Boolean(root.querySelector('.naija-endcard')));
    expect(close.disabled).toBe(false);
    expect(root.querySelector('.naija-endcard-title')?.textContent).toContain('Rewarded Video');

    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    const outcome = await pending;
    expect(outcome).toEqual({ status: 'confirmed', impressionId: 'imp_1', test: true });
    expect(outcome.rewardToken).toBeUndefined();

    const types = eventBodies(fetchMock as never).map((b) => b.event_type).filter((type) => type !== 'viewability');
    expect(types).toEqual(['impression', 'video_started', 'video_completed']);
  });

  it('live: unlocks claim at 50% watched, displays companion bar + End Card, and resolves with server token', async () => {
    const fetchMock = stubFetch(LIVE_FILL, {
      accepted: true, duplicate: false,
      reward: { status: 'confirmed', reward_token: 'reward_tok', impression_id: 'imp_9' },
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const ad = await getInitialized().loadRewarded('pl_rew');
    const outcomes: RewardOutcome[] = [];
    ad.on('rewarded', (o: unknown) => outcomes.push(o as RewardOutcome));

    const pending = ad.show();
    await flush();
    const root = rewardedRoot();
    const close = root.querySelector<HTMLButtonElement>('.naija-close')!;
    expect(close.disabled).toBe(true);
    expect(root.querySelector('.naija-companion-title')?.textContent).toBe('Zero-fee business transfers');
    expect(root.querySelector('.naija-companion-cta')?.textContent).toBe('Learn more');

    const video = root.querySelector('video') as HTMLVideoElement;
    expect(video.muted).toBe(false);
    expect(root.querySelector('.naija-sound')).toBeNull();
    Object.defineProperty(video, 'duration', { value: 30, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 15, writable: true, configurable: true });
    video.dispatchEvent(new Event('loadeddata'));
    await flush();
    video.dispatchEvent(new Event('playing'));
    await flush();
    // Simulate reaching 50% (15s of 30s)
    video.dispatchEvent(new Event('timeupdate'));

    await until(() => outcomes.length === 1);
    expect(close.disabled).toBe(false);
    const claimBtn = root.querySelector<HTMLButtonElement>('.naija-claim-btn');
    expect(claimBtn?.textContent).toContain('Claim reward');

    // Clicking Claim Reward transitions to the End Card
    claimBtn!.click();
    await flush();
    expect(root.querySelector('.naija-endcard')).toBeTruthy();
    expect(root.querySelector('.naija-endcard-about')?.textContent).toContain('naira settlements');

    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    const outcome = await pending;
    expect(outcome).toEqual({ status: 'confirmed', rewardToken: 'reward_tok', impressionId: 'imp_9', test: false });
    const impression = eventBodies(fetchMock as never).find((b) => b.event_type === 'impression');
    expect(impression?.render_token).toBe('rtok_1');
  });

  it('live: a rejected completion surfaces the server reason, no token', async () => {
    stubFetch(LIVE_FILL, {
      accepted: true, duplicate: false,
      reward: { status: 'rejected', reason: 'watched_too_little', impression_id: 'imp_9' },
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const ad = await getInitialized().loadRewarded('pl_rew');

    const pending = ad.show();
    await flush();
    const video = rewardedRoot().querySelector('video') as HTMLVideoElement;
    video.dispatchEvent(new Event('loadeddata'));
    video.dispatchEvent(new Event('ended'));
    const outcome = await pending;
    expect(outcome.status).toBe('rejected');
    expect(outcome.reason).toBe('watched_too_little');
    expect(outcome.rewardToken).toBeUndefined();
  });

  it('autoplay blocked: allows exit before playback starts without claiming reward', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('autoplay blocked'));
    const fetchMock = stubFetch(LIVE_FILL);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const ad = await getInitialized().loadRewarded('pl_rew');

    const pending = ad.show();
    await flush();
    await flush();
    const close = rewardedRoot().querySelector('.naija-close') as HTMLButtonElement;
    expect(close.disabled).toBe(false);
    close.click();

    const outcome = await pending;
    expect(outcome.status).toBe('dismissed');
    expect(eventBodies(fetchMock as never).some((b) => b.event_type === 'video_completed')).toBe(false);
  });

  it('video error: resolves rejected with video_error', async () => {
    stubFetch(LIVE_FILL);
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const ad = await getInitialized().loadRewarded('pl_rew');

    const pending = ad.show();
    await flush();
    (rewardedRoot().querySelector('video') as HTMLVideoElement).dispatchEvent(new Event('error'));
    const outcome = await pending;
    expect(outcome).toMatchObject({ status: 'rejected', reason: 'video_error' });
  });

  it('positions full-screen rewarded HUD, native sponsor card layout, and bottom-sheet End Card per ui options', async () => {
    stubFetch(LIVE_FILL, {
      accepted: true, duplicate: false,
      reward: { status: 'confirmed', reward_token: 'sheet_tok', impression_id: 'imp_9' },
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });

    const ad = await getInitialized().loadRewarded('pl_rew', {
      theme: { mode: 'dark', accentColor: '#2563eb' },
      ui: {
        hudPosition: 'bottom',
        companionPosition: 'top',
        companionLayout: 'card',
        endCardPosition: 'bottom-sheet',
      },
    });
    expect(ad.assets.brandName).toBe('KoloPay');
    const pending = ad.show();
    await flush();

    const root = rewardedRoot();
    expect(root.querySelector('.naija-hud-bottom')).toBeTruthy();
    expect(root.querySelector('.naija-companion-top')).toBeTruthy();
    expect(root.querySelector('.naija-companion-card')).toBeTruthy();
    expect(root.querySelector('.naija-companion-themed')).toBeTruthy();

    const video = root.querySelector('video') as HTMLVideoElement;
    video.dispatchEvent(new Event('loadeddata'));
    video.dispatchEvent(new Event('ended'));
    await until(() => Boolean(root.querySelector('.naija-endcard-bottom-sheet')));
    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();

    const outcome = await pending;
    expect(outcome).toEqual({ status: 'confirmed', rewardToken: 'sheet_tok', impressionId: 'imp_9', test: false });
  });

  async function showLive(): Promise<{ root: ShadowRoot; video: HTMLVideoElement; pending: Promise<RewardOutcome> }> {
    stubFetch(LIVE_FILL, {
      accepted: true, duplicate: false,
      reward: { status: 'confirmed', reward_token: 'reward_tok', impression_id: 'imp_9' },
    });
    initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const pending = (await getInitialized().loadRewarded('pl_rew')).show();
    await flush();
    const root = rewardedRoot();
    const video = root.querySelector('video')!;
    video.dispatchEvent(new Event('loadeddata'));
    await flush();
    video.dispatchEvent(new Event('playing'));
    return { root, video, pending };
  }

  it('live: a pause before halfway offers resume and exit instead of trapping the user', async () => {
    const { root, video, pending } = await showLive();
    const close = root.querySelector<HTMLButtonElement>('.naija-close')!;
    expect(close.disabled).toBe(true);

    video.dispatchEvent(new Event('pause'));
    expect(root.querySelector('.naija-play')).toBeTruthy();
    expect(close.disabled).toBe(false);

    video.dispatchEvent(new Event('playing'));
    expect(root.querySelector('.naija-play')).toBeNull();
    expect(close.disabled).toBe(true);

    video.dispatchEvent(new Event('waiting'));
    close.click();
    expect((await pending).status).toBe('dismissed');
  });

  it('live: keeps a confirmed reward when playback fails afterwards', async () => {
    const { root, video, pending } = await showLive();
    Object.defineProperty(video, 'currentTime', { value: 15, configurable: true });
    video.dispatchEvent(new Event('timeupdate'));
    await until(() => Boolean(root.querySelector('.naija-claim-btn')));
    video.dispatchEvent(new Event('error'));
    expect(await pending).toMatchObject({ status: 'confirmed', rewardToken: 'reward_tok' });
  });

  it('v0.6 admob preset: renders radial countdown ring, halfway progress marker, domain fallback without generic filler, and emits overlay hooks', async () => {
    stubFetch(
      {
        fill: true,
        test: false,
        impression_id: 'imp_admob_1',
        ad_type: 'rewarded',
        expires_in: 600,
        creative: {
          kind: 'video',
          mime_type: 'video/mp4',
          url: 'http://cdn/seeker.mp4',
          duration_ms: 20_000,
          reward_after_ms: 10_000,
        },
        click_url: 'https://seekerexchange.com',
        render_token: 'rtok_admob',
      },
      {
        accepted: true,
        duplicate: false,
        reward: { status: 'confirmed', reward_token: 'tok_admob_ok', impression_id: 'imp_admob_1' },
      },
    );
    const ads = initialize({ appId: 'app_1', baseUrl: 'http://api.test', mode: 'live' });
    const events: string[] = [];
    ads.on('overlay:open', (ev) => events.push(`open:${ev.adType}`));
    ads.on('overlay:close', (ev) => events.push(`close:${ev.adType}`));

    const ad = await ads.loadRewarded('pl_rew', { ui: { preset: 'admob' } });
    const pending = ad.show();
    await flush();

    const root = rewardedRoot();
    expect(root.querySelector('.naija-radial')).toBeTruthy();
    expect(root.querySelector('.naija-progress-marker')).toBeTruthy();
    expect(root.querySelector('.naija-monogram')?.textContent).toBe('S');
    expect(root.textContent).toContain('seekerexchange.com');
    expect(root.textContent).not.toContain('Visit advertiser');

    const video = root.querySelector('video')!;
    video.dispatchEvent(new Event('loadeddata'));
    video.dispatchEvent(new Event('ended'));
    await until(() => Boolean(root.querySelector('.naija-endcard')));
    root.querySelector<HTMLButtonElement>('.naija-endcard-done')!.click();
    const outcome = await pending;
    expect(outcome.status).toBe('confirmed');
    expect(events).toEqual(['open:rewarded', 'close:rewarded']);
  });
});
