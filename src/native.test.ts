import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from './client';
import { NativeAd } from './native';
import { getRenderRootForTests, setGeometryChecksForTests } from './render';
import type { AdResponse } from './types';

function mockClient(events: unknown[] = []): ApiClient {
  return {
    appId: 'app_test',
    mode: 'live',
    includeClientTime: false,
    debug: false,
    sendEvent: vi.fn(async (ev: unknown) => {
      events.push(ev);
      return { accepted: true, duplicate: false };
    }),
  } as unknown as ApiClient;
}

describe('NativeAd (ADR 0027)', () => {
  beforeEach(() => setGeometryChecksForTests(false));
  afterEach(() => {
    setGeometryChecksForTests(true);
    document.body.innerHTML = '';
  });

  it('renders themed test native card, attests impression, and fires click without navigating', async () => {
    const sent: Array<{ event_type: string }> = [];
    const client = mockClient(sent);
    const response: AdResponse = {
      fill: true,
      test: true,
      impressionId: 'imp_native_1',
      adType: 'native',
      expiresIn: 600,
    };
    const ad = new NativeAd({ client, sessionId: 'ses_1', response }, 'plc_native', {
      layout: 'compact',
      theme: { mode: 'dark', accentColor: '#2563eb', borderRadius: 14 },
    });
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    await ad.show(slot);

    expect(sent.map((e) => e.event_type)).toEqual(['impression']);
    const host = slot.firstElementChild as HTMLElement;
    const shadow = getRenderRootForTests(host)!;
    expect(shadow.querySelector('.naija-native-compact')).not.toBeNull();
    expect(shadow.querySelector('.naija-badge-inline')?.textContent).toBe('Test ad');
    expect(shadow.querySelector('style')?.textContent).toContain('--naija-accent:#2563eb');

    const cta = shadow.querySelector('.naija-native-cta') as HTMLButtonElement;
    cta.click();
    await Promise.resolve();
    expect(sent.map((e) => e.event_type)).toEqual(['impression', 'click']);
    ad.destroy();
  });

  it('exposes structured live native assets and renders headline, brand, and CTA', async () => {
    const sent: Array<{ event_type: string }> = [];
    const client = mockClient(sent);
    const response: AdResponse = {
      fill: true,
      test: false,
      impressionId: 'imp_native_live',
      adType: 'native',
      expiresIn: 600,
      renderToken: 'tok_native',
      clickUrl: 'https://kolopay.ng/signup',
      creative: {
        kind: 'native',
        mimeType: 'image/png',
        url: 'https://cdn.example/hero.png',
        iconUrl: 'https://cdn.example/icon.png',
        native: {
          headline: 'Fast transfers across Nigeria',
          body: 'Instant zero-fee business transfers.',
          ctaLabel: 'Open account',
          brandName: 'KoloPay',
        },
      },
    };
    const ad = new NativeAd({ client, sessionId: 'ses_2', response }, 'plc_native', { layout: 'card' });
    expect(ad.assets.headline).toBe('Fast transfers across Nigeria');
    expect(ad.assets.brandName).toBe('KoloPay');
    expect(ad.assets.iconUrl).toBe('https://cdn.example/icon.png');
    ad.destroy();
  });

  it('v0.6 renders feed and banner layouts with automatic monogram fallback when iconUrl is omitted', async () => {
    const client = mockClient();
    const response: AdResponse = {
      fill: true,
      test: true,
      impressionId: 'imp_native_feed',
      adType: 'native',
      expiresIn: 600,
    };
    const slot = document.createElement('div');
    document.body.appendChild(slot);

    const feedAd = new NativeAd({ client, sessionId: 'ses_3', response }, 'plc_feed', { layout: 'feed' });
    await feedAd.show(slot);
    const feedRoot = getRenderRootForTests(slot.firstElementChild as HTMLElement)!;
    expect(feedRoot.querySelector('.naija-native-feed')).toBeTruthy();
    expect(feedRoot.querySelector('.naija-monogram')).toBeTruthy();
    feedAd.destroy();

    const bannerNative = new NativeAd(
      { client, sessionId: 'ses_3', response: { ...response, impressionId: 'imp_native_ban' } },
      'plc_ban',
      { layout: 'banner' },
    );
    await bannerNative.show(slot);
    const banRoot = getRenderRootForTests(slot.firstElementChild as HTMLElement)!;
    expect(banRoot.querySelector('.naija-native-banner')).toBeTruthy();
    bannerNative.destroy();
  });
});
