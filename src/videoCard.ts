/**
 * Shared YouTube / Google AdMob-style video presentation chrome (ADR 0028):
 *  - Blurred ambient backdrop so single-orientation videos look cinematic on
 *    both portrait phones and landscape desktops (zero dead black bars).
 *  - Docked bottom Companion Overlay Bar during playback (brand icon, title,
 *    about snippet, prominent CTA button).
 *  - Post-video End Card shown when video ends (or when rewarded reaches 50%
 *    and the user clicks "Claim reward").
 */
import { el } from './render';
import type { Creative, VideoCompanionLayout, VideoCompanionPosition, VideoEndCardPosition } from './types';

export interface VideoCardCopy {
  brandName: string;
  headline: string;
  about: string;
  ctaLabel: string;
  iconUrl?: string;
  posterUrl?: string;
}

export function resolveVideoCardCopy(creative: Creative | undefined, test: boolean, format: 'rewarded' | 'interstitial'): VideoCardCopy | null {
  if (test) {
    return {
      brandName: '9ja Ads Demo',
      headline: format === 'rewarded' ? 'Rewarded Video + End Card' : 'Interstitial Video + End Card',
      about: 'Interactive sponsor bar during playback and a high-converting End Card when finished.',
      ctaLabel: 'Visit',
    };
  }
  const card = creative?.videoCard;
  const hasAny = Boolean(card?.brandName || card?.headline || card?.body || card?.ctaLabel || creative?.iconUrl);
  if (!hasAny) {
    if (!creative?.posterUrl) return null;
    return {
      brandName: 'Sponsored',
      headline: 'Visit advertiser',
      about: 'Tap below to explore this offer.',
      ctaLabel: 'Visit',
      posterUrl: creative.posterUrl,
    };
  }
  return {
    brandName: card?.brandName ?? 'Sponsored',
    headline: card?.headline ?? card?.brandName ?? 'Sponsored offer',
    about: card?.body ?? '',
    ctaLabel: card?.ctaLabel ?? 'Visit',
    iconUrl: creative?.iconUrl,
    posterUrl: creative?.posterUrl,
  };
}

/** Appends a blurred ambient poster backdrop behind full-screen media. */
export function appendAmbientBackdrop(overlay: HTMLElement, posterUrl?: string): void {
  if (posterUrl) {
    const bg = document.createElement('img');
    bg.className = 'naija-backdrop';
    bg.src = posterUrl;
    bg.alt = '';
    bg.setAttribute('aria-hidden', 'true');
    bg.referrerPolicy = 'no-referrer';
    overlay.appendChild(bg);
  }
  const grad = el('div', 'naija-backdrop-grad');
  grad.setAttribute('aria-hidden', 'true');
  overlay.appendChild(grad);
}

/** Builds the docked or floating native sponsor overlay shown during full-screen video playback. */
export function buildCompanionBar(
  copy: VideoCardCopy,
  canClick: boolean,
  onCtaClick: () => void,
  position: VideoCompanionPosition = 'bottom',
  layout: VideoCompanionLayout = 'bar',
  themed = false,
): HTMLElement {
  const wrapClass =
    position === 'top'
      ? 'naija-companion-wrap naija-companion-top'
      : position === 'floating-left'
        ? 'naija-companion-wrap naija-companion-float-left'
        : position === 'floating-right'
          ? 'naija-companion-wrap naija-companion-float-right'
          : 'naija-companion-wrap';
  const wrap = el('div', wrapClass);
  const barCls = [
    'naija-companion-bar',
    layout === 'card' ? 'naija-companion-card' : layout === 'pill' ? 'naija-companion-pill' : '',
    themed ? 'naija-companion-themed' : '',
  ].filter(Boolean).join(' ');
  const bar = el('div', barCls);

  let iconEl: HTMLImageElement | null = null;
  if (copy.iconUrl) {
    const icon = document.createElement('img');
    icon.className = 'naija-companion-icon';
    icon.src = copy.iconUrl;
    icon.alt = '';
    icon.referrerPolicy = 'no-referrer';
    iconEl = icon;
  }

  const meta = el('div', 'naija-companion-meta');
  const brand = el('p', 'naija-companion-brand');
  brand.textContent = copy.brandName;
  const title = el('p', 'naija-companion-title');
  title.textContent = copy.headline;
  meta.append(brand, title);

  if (layout === 'card') {
    const head = el('div', 'naija-companion-card-head');
    if (iconEl) head.appendChild(iconEl);
    head.appendChild(meta);
    bar.appendChild(head);
    if (copy.about) {
      const about = el('p', 'naija-companion-about');
      about.textContent = copy.about;
      bar.appendChild(about);
    }
  } else {
    if (copy.about && layout !== 'pill') {
      const about = el('p', 'naija-companion-about');
      about.textContent = copy.about;
      meta.appendChild(about);
    }
    if (iconEl) bar.appendChild(iconEl);
    bar.appendChild(meta);
  }

  if (canClick) {
    const cta = el('button', 'naija-companion-cta');
    cta.type = 'button';
    cta.textContent = copy.ctaLabel;
    cta.setAttribute('aria-label', `${copy.ctaLabel} — ${copy.brandName}`);
    cta.addEventListener('click', (event) => {
      event.stopPropagation();
      onCtaClick();
    });
    bar.appendChild(cta);
  }

  wrap.appendChild(bar);
  return wrap;
}

/** Builds the post-video End Card with poster, brand info, about copy, CTA, and Continue button. */
export function buildEndCard(opts: {
  copy: VideoCardCopy;
  badgeText: string;
  doneLabel: string;
  canClick: boolean;
  position?: VideoEndCardPosition;
  onCtaClick: () => void;
  onDone: () => void;
}): HTMLElement {
  const wrapCls =
    opts.position === 'bottom-sheet'
      ? 'naija-endcard-wrap naija-endcard-bottom-sheet'
      : opts.position === 'top-sheet'
        ? 'naija-endcard-wrap naija-endcard-top-sheet'
        : 'naija-endcard-wrap';
  const wrap = el('div', wrapCls);
  const card = el('section', 'naija-endcard');
  card.setAttribute('aria-label', `${opts.copy.brandName} end card`);

  if (opts.copy.posterUrl) {
    const posterBox = el('div', 'naija-endcard-poster');
    const img = document.createElement('img');
    img.src = opts.copy.posterUrl;
    img.alt = opts.copy.headline;
    img.referrerPolicy = 'no-referrer';
    posterBox.appendChild(img);
    card.appendChild(posterBox);
  }

  const head = el('div', 'naija-endcard-head');
  if (opts.copy.iconUrl) {
    const icon = document.createElement('img');
    icon.className = 'naija-endcard-icon';
    icon.src = opts.copy.iconUrl;
    icon.alt = '';
    icon.referrerPolicy = 'no-referrer';
    head.appendChild(icon);
  }
  const headText = el('div');
  headText.style.minWidth = '0';
  headText.style.flex = '1 1 auto';
  const title = el('h2', 'naija-endcard-title');
  title.textContent = opts.copy.headline;
  const brand = el('p', 'naija-endcard-brand');
  brand.textContent = `${opts.copy.brandName} · ${opts.badgeText}`;
  headText.append(title, brand);
  head.appendChild(headText);
  card.appendChild(head);

  if (opts.copy.about) {
    const about = el('p', 'naija-endcard-about');
    about.textContent = opts.copy.about;
    card.appendChild(about);
  }

  const actions = el('div', 'naija-endcard-actions');
  if (opts.canClick) {
    const cta = el('button', 'naija-endcard-cta');
    cta.type = 'button';
    cta.textContent = `${opts.copy.ctaLabel} ↗`;
    cta.addEventListener('click', () => opts.onCtaClick());
    actions.appendChild(cta);
  }
  const done = el('button', 'naija-endcard-done');
  done.type = 'button';
  done.textContent = opts.doneLabel;
  done.addEventListener('click', () => opts.onDone());
  actions.appendChild(done);

  card.appendChild(actions);
  wrap.appendChild(card);
  return wrap;
}
