/**
 * Reference Phaser / HTML5 Game Ad Controller (`naija-ads-web-sdk` v0.4).
 * Demonstrates:
 *  - Rewarded-video continue flow (grants extra life ONLY when `rewarded === true`)
 *  - Ambient Song Ad radio player in game lobby with automatic ducking during SFX
 */
import { createAds } from 'naija-ads-web-sdk';
import type { AdMode, AdTheme, AudioAd, NaijaAds } from 'naija-ads-web-sdk';

export class GameAdController {
  private readonly ads: NaijaAds;
  private radioAd: AudioAd | null = null;

  constructor(appId: string, mode: AdMode = 'test', theme?: AdTheme) {
    this.ads = createAds({
      appId,
      mode,
      theme: theme ?? { mode: 'dark', accentColor: '#16a34a', borderRadius: 12 },
    });
  }

  /** Offer an extra life via rewarded video; caller should pause game loop around this. */
  async showRewardedContinue(placementId: string): Promise<{ granted: boolean; rewardToken?: string }> {
    const ad = await this.ads.loadRewarded(placementId);
    try {
      const outcome = await ad.show();
      return { granted: outcome.rewarded, rewardToken: outcome.reward?.rewardToken };
    } finally {
      ad.destroy();
    }
  }

  /** Mount an ambient sponsored song player into a HUD corner container. */
  async mountLobbyRadio(placementId: string, hudContainer: HTMLElement): Promise<AudioAd> {
    this.radioAd?.destroy();
    const ad = await this.ads.loadAudio(placementId, {
      container: hudContainer,
      playbackMode: 'ambient',
      volume: 0.7,
    });
    this.radioAd = ad;
    return ad;
  }

  /** Temporarily lower song ad volume while an important game SFX or dialogue plays. */
  duckForSfx(durationMs = 1500): void {
    this.radioAd?.duck(0.2);
    setTimeout(() => this.radioAd?.unduck(), durationMs);
  }

  destroy(): void {
    this.radioAd = null;
    this.ads.destroyAll();
  }
}
