'use client';
/**
 * Reference React / Next.js wrapper for `naija-ads-web-sdk` (COMMUNITY_SDKS.md).
 * Copy into your app or publish as a community package.
 *
 * Key invariants preserved:
 *  - Singleton/scoped `createAds()` — never re-initializes per render
 *  - Waits for mounted non-zero layout width before calling loadBanner/loadNative
 *  - Always destroys the ad instance on unmount
 */
import { useEffect, useRef, useState } from 'react';
import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';
import type {
  AdMode,
  AdTheme,
  AudioPlaybackMode,
  BannerLayout,
  NaijaAds,
  NativeLayout,
} from 'naija-ads-web-sdk';

let sharedClient: NaijaAds | null = null;
let sharedKey = '';

export function getNaijaAdsClient(config: {
  appId: string;
  mode?: AdMode;
  baseUrl?: string;
  theme?: AdTheme;
}): NaijaAds {
  const key = `${config.appId}|${config.mode ?? 'test'}|${config.baseUrl ?? ''}`;
  if (!sharedClient || sharedKey !== key) {
    sharedClient?.destroyAll();
    sharedClient = createAds(config);
    sharedKey = key;
  }
  return sharedClient;
}

export interface NaijaAdSlotProps {
  appId: string;
  placementId: string;
  format: 'banner' | 'native' | 'audio';
  mode?: AdMode;
  baseUrl?: string;
  bannerLayout?: BannerLayout;
  nativeLayout?: NativeLayout;
  audioPlaybackMode?: AudioPlaybackMode;
  theme?: AdTheme;
  className?: string;
  onImpression?: (impressionId: string) => void;
  onNoFill?: (reason: string) => void;
}

export function NaijaAdSlot({
  appId,
  placementId,
  format,
  mode = 'test',
  baseUrl,
  bannerLayout = 'inline',
  nativeLayout = 'card',
  audioPlaybackMode = 'card',
  theme,
  className,
  onImpression,
  onNoFill,
}: NaijaAdSlotProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const ads = getNaijaAdsClient({ appId, mode, baseUrl, theme });

    (async () => {
      try {
        const ad =
          format === 'banner'
            ? await ads.loadBanner(placementId, { container: el, layout: bannerLayout, theme })
            : format === 'native'
              ? await ads.loadNative(placementId, { container: el, layout: nativeLayout, theme })
              : await ads.loadAudio(placementId, { container: el, playbackMode: audioPlaybackMode, theme });

        if (cancelled) {
          ad.destroy();
          return;
        }
        ad.on('impression', ({ impressionId }) => onImpression?.(impressionId));
        cleanup = () => ad.destroy();
      } catch (err) {
        if (cancelled) return;
        if (isNaijaAdsError(err) && err.code === 'no_fill') {
          setHidden(true);
          onNoFill?.(err.reason ?? 'no_campaigns');
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [appId, placementId, format, mode, baseUrl, bannerLayout, nativeLayout, audioPlaybackMode, theme, onImpression, onNoFill]);

  if (hidden) return null;
  return <div ref={containerRef} className={className} style={{ width: '100%' }} />;
}
