/**
 * Themeable Structured Native / Dynamic Ad renderer (ADR 0027 Tier 2, v0.6).
 * Renders structured advertiser assets (headline, body, CTA, brand name, hero
 * image, optional icon/monogram) inside a closed Shadow DOM styled with the host
 * app's validated AdTheme tokens and responsive `@container` presets:
 *  - `'card'` (default): Vertical feed/grid card
 *  - `'compact'`: Square-thumbnail row card
 *  - `'tile'`: Centered sidebar/grid tile (max 340px)
 *  - `'feed'`: Editorial 16:10 media-left website article/feed card (auto-stacks < 340px)
 *  - `'banner'`: Slim single-row website callout strip
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { monogramLetter, svgIcon } from './icons';
import { createSurface, el, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { NativeAssets, NativeLayout } from './types';

export interface NativeOptions {
  container?: HTMLElement;
  layout?: NativeLayout;
  theme?: AdTheme;
  /** Cancels a load that has not finished; it then rejects with code `destroyed` and never renders. */
  signal?: AbortSignal;
}

export interface NativeAssetSnapshot extends NativeAssets {
  imageUrl?: string;
  iconUrl?: string;
  clickUrl: string | null;
}

const TEST_NATIVE: NativeAssets = {
  headline: 'Match your app’s look with 9ja Ads Native',
  body: 'Structured copy, brand visual, and your own design tokens — with built-in attribution and viewability.',
  ctaLabel: 'Visit',
  brandName: '9ja Ads',
};

const VALID_NATIVE_LAYOUTS: ReadonlySet<string> = new Set(['card', 'compact', 'tile', 'feed', 'banner']);

export class NativeAd extends BaseAd {
  private readonly layout: NativeLayout;
  private readonly theme?: AdTheme;
  private host: HTMLElement | null = null;
  private shown = false;

  constructor(deps: AdDeps, placementId: string, options: NativeOptions = {}) {
    super(deps, placementId);
    const layout = options.layout ?? 'card';
    if (!VALID_NATIVE_LAYOUTS.has(layout)) {
      throw new NaijaAdsError(
        'invalid_config',
        'Native ad layout must be "card", "compact", "tile", "feed", or "banner".',
      );
    }
    this.layout = layout;
    this.theme = options.theme;
  }

  /** Read-only snapshot of the served structured assets. */
  get assets(): NativeAssetSnapshot {
    if (this.test) {
      return { ...TEST_NATIVE, clickUrl: this.clickUrl };
    }
    const n = this.creative?.native;
    return {
      headline: n?.headline ?? '',
      body: n?.body ?? '',
      ctaLabel: n?.ctaLabel ?? 'Visit',
      brandName: n?.brandName ?? 'Sponsored',
      imageUrl: this.creative?.url,
      iconUrl: this.creative?.iconUrl,
      clickUrl: this.clickUrl,
    };
  }

  async show(container: HTMLElement): Promise<void> {
    if (this.destroyed) throw new NaijaAdsError('destroyed', 'This native ad was destroyed. Load a new one.');
    this.assertFresh();
    if (this.shown) throw new NaijaAdsError('invalid_config', 'This native ad was already shown. Load a new one.');
    this.shown = true;

    const surface = createSurface('inline', 'native', this.theme);
    try {
      const { node, paintTarget } = this.buildCard();
      surface.root.appendChild(node);
      this.host?.remove();
      this.host = surface.host;
      container.appendChild(surface.host);
      await waitForPaint(paintTarget);
      await this.sendImpression();
      this.startViewability(surface.host, 'image');
    } catch (err) {
      this.abandonImpression();
      surface.host.remove();
      if (this.host === surface.host) this.host = null;
      throw err;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.finishViewability();
    this.abandonImpression();
    this.destroyed = true;
    this.host?.remove();
    this.host = null;
    this.onDestroy?.();
  }

  private buildCard(): { node: HTMLElement; paintTarget: HTMLElement } {
    const data = this.assets;
    if (!this.test && (!this.creative || this.creative.kind !== 'native' || !this.creative.native)) {
      throw new NaijaAdsError('unknown_error', 'Live native fill did not include structured native assets.');
    }

    const variantCls =
      this.layout === 'compact'
        ? 'naija-native-compact'
        : this.layout === 'tile'
          ? 'naija-native-tile'
          : this.layout === 'feed'
            ? 'naija-native-feed'
            : this.layout === 'banner'
              ? 'naija-native-banner'
              : '';
    const root = el('article', variantCls ? `naija-native ${variantCls}` : 'naija-native');
    root.setAttribute('aria-label', `${this.test ? 'Test sponsored' : 'Sponsored'} ad by ${data.brandName}`);

    // Media
    const mediaBox = el('div', 'naija-native-media');
    let paintTarget: HTMLElement;
    if (this.test) {
      const box = el('div', 'naija-test');
      const label = el('p', 'naija-test-title');
      label.textContent = this.layout === 'banner' ? '9A' : 'Native Test Ad';
      box.appendChild(label);
      mediaBox.appendChild(box);
      paintTarget = box;
    } else {
      const img = document.createElement('img');
      img.src = this.creative!.url;
      img.alt = data.headline;
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      mediaBox.appendChild(img);
      paintTarget = img;
    }

    // Header (brand icon/monogram + mandatory Sponsored disclosure)
    const head = el('div', 'naija-native-head');
    const brand = el('div', 'naija-native-brand');
    if (data.iconUrl) {
      const icon = document.createElement('img');
      icon.className = 'naija-native-icon';
      icon.src = data.iconUrl;
      icon.alt = '';
      icon.referrerPolicy = 'no-referrer';
      brand.appendChild(icon);
    } else {
      const mono = el('span', 'naija-monogram naija-native-monogram');
      mono.setAttribute('aria-hidden', 'true');
      mono.textContent = monogramLetter(data.brandName);
      brand.appendChild(mono);
    }
    const brandName = el('span', 'naija-native-brand-name');
    brandName.textContent = data.brandName;
    brand.appendChild(brandName);

    const badge = el('span', 'naija-badge-inline');
    badge.textContent = this.test ? 'Test ad' : 'Sponsored';
    head.append(brand, badge);

    // Copy + CTA
    const copy = el('div', 'naija-native-copy');
    const title = el('h3', 'naija-native-title');
    title.textContent = data.headline;
    const body = el('p', 'naija-native-body');
    body.textContent = data.body;

    const cta = el('button', 'naija-native-cta');
    cta.type = 'button';
    const ctaText = document.createElement('span');
    ctaText.textContent = data.ctaLabel;
    cta.append(ctaText, svgIcon('external', 13));
    cta.setAttribute('aria-label', `${data.ctaLabel} — ${data.brandName}`);
    cta.addEventListener('click', () => this.handleClick());

    if (this.layout === 'banner') {
      copy.append(head, title);
      root.append(mediaBox, copy, cta);
    } else if (this.layout === 'compact' || this.layout === 'feed') {
      copy.append(head, title, body, cta);
      root.append(mediaBox, copy);
    } else {
      copy.append(title, body);
      root.append(head, mediaBox, copy, cta);
    }
    return { node: root, paintTarget };
  }
}
