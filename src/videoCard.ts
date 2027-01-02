/**
 * YouTube In-Stream / Google AdMob-style video presentation chrome (ADR 0028, v0.6):
 *  - Blurred ambient backdrop + subtle top/bottom readability scrims so videos
 *    play full-bleed edge-to-edge without dead black bars or shrunk boxes.
 *  - Smart single-row Advertiser Chip during playback: extracts clean display
 *    domain from `clickUrl` (e.g. `seekerexchange.com`), generates a crisp brand
 *    monogram avatar when `iconUrl` is omitted, and NEVER renders generic
 *    "Visit advertiser / Tap below..." filler or duplicate "Sponsored" text.
 *  - Polished post-video End Card with smooth fade-in, brand lockup, domain,
 *    primary Visit CTA with vector external-link arrow, and Continue action.
 */
import { extractDisplayDomain, monogramLetter, svgIcon } from './icons';
import { detectOrientation, el } from './render';
import type {
  Creative,
  VideoCompanionLayout,
  VideoCompanionPosition,
  VideoEndCardPosition,
  VideoLayoutPreset,
  VideoUILayout,
} from './types';

export interface VideoCardCopy {
  brandName: string;
  headline: string;
  about: string;
  ctaLabel: string;
  domain?: string;
  iconUrl?: string;
  posterUrl?: string;
}

export interface ResolvedVideoChrome {
  preset: 'youtube' | 'admob' | 'minimal';
  hudPosition: 'top' | 'bottom';
  hudAlign: 'split' | 'left' | 'right';
  companionPosition: VideoCompanionPosition | 'youtube-left';
  companionLayout: VideoCompanionLayout;
  endCardPosition: VideoEndCardPosition;
  /** Whether Skip / Claim docks at bottom-right above the scrubber (YouTube style). */
  bottomRightSkipDock: boolean;
}

export function resolveVideoChrome(ui: VideoUILayout = {}): ResolvedVideoChrome {
  const rawPreset: VideoLayoutPreset = ui.preset ?? 'auto';
  const preset: 'youtube' | 'admob' | 'minimal' =
    rawPreset === 'auto'
      ? detectOrientation() === 'landscape'
        ? 'youtube'
        : 'admob'
      : rawPreset;

  const hasExplicitPos = ui.companionPosition !== undefined;
  const hasExplicitLayout = ui.companionLayout !== undefined;

  const companionPosition: VideoCompanionPosition | 'youtube-left' = hasExplicitPos
    ? ui.companionPosition!
    : preset === 'youtube'
      ? 'youtube-left'
      : preset === 'minimal'
        ? 'floating-left'
        : 'bottom';

  const companionLayout: VideoCompanionLayout = hasExplicitLayout
    ? ui.companionLayout!
    : preset === 'minimal'
      ? 'pill'
      : 'bar';

  const hudPosition = ui.hudPosition ?? 'top';
  const hudAlign = ui.hudAlign ?? 'split';
  const endCardPosition = ui.endCardPosition ?? (preset === 'admob' ? 'bottom-sheet' : 'center');

  // Use YouTube bottom-right skip dock when in YouTube preset unless developer moved HUD to bottom
  // or explicitly floated a companion into bottom-right.
  const bottomRightSkipDock =
    preset === 'youtube' &&
    hudPosition === 'top' &&
    companionPosition !== 'floating-right' &&
    companionPosition !== 'bottom';

  return {
    preset,
    hudPosition,
    hudAlign,
    companionPosition,
    companionLayout,
    endCardPosition,
    bottomRightSkipDock,
  };
}

export function resolveVideoCardCopy(
  creative: Creative | undefined,
  test: boolean,
  format: 'rewarded' | 'interstitial',
  clickUrl?: string | null,
): VideoCardCopy | null {
  const domain = extractDisplayDomain(clickUrl) ?? undefined;
  if (test) {
    return {
      brandName: '9ja Ads Demo',
      headline: format === 'rewarded' ? 'Rewarded Video + End Card' : 'Interstitial Video + End Card',
      about: 'Full-bleed video stage with YouTube/AdMob controls and a high-converting End Card.',
      ctaLabel: 'Visit',
      domain: '9jaads.com',
    };
  }
  const card = creative?.videoCard;
  const hasCardField = Boolean(
    card?.brandName || card?.headline || card?.body || card?.ctaLabel || creative?.iconUrl,
  );
  if (!hasCardField && !domain && !creative?.posterUrl) {
    return null;
  }

  const brandName = card?.brandName?.trim() || domain || 'Advertiser';
  const headline = card?.headline?.trim() || brandName;
  const about = card?.body?.trim() || '';
  const ctaLabel = card?.ctaLabel?.trim() || 'Visit';

  return {
    brandName,
    headline,
    about,
    ctaLabel,
    domain,
    iconUrl: creative?.iconUrl,
    posterUrl: creative?.posterUrl,
  };
}

/** Appends blurred ambient poster backdrop + top/bottom readability scrims behind full-screen media. */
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
  const scrimTop = el('div', 'naija-scrim-top');
  scrimTop.setAttribute('aria-hidden', 'true');
  const scrimBottom = el('div', 'naija-scrim-bottom');
  scrimBottom.setAttribute('aria-hidden', 'true');
  overlay.append(grad, scrimTop, scrimBottom);
}

function buildAvatar(copy: VideoCardCopy, extraClass = ''): HTMLElement {
  if (copy.iconUrl) {
    const icon = document.createElement('img');
    icon.className = extraClass || 'naija-companion-icon';
    icon.src = copy.iconUrl;
    icon.alt = '';
    icon.referrerPolicy = 'no-referrer';
    return icon;
  }
  const mono = el('span', extraClass ? `naija-monogram ${extraClass}` : 'naija-monogram');
  mono.setAttribute('aria-hidden', 'true');
  const source = copy.brandName !== 'Advertiser' ? copy.brandName : copy.domain ?? '';
  if (source) {
    mono.textContent = monogramLetter(source);
  } else {
    mono.appendChild(svgIcon('globe', 17));
  }
  return mono;
}

/** Builds the YouTube / AdMob advertiser companion bar shown during full-screen video playback. */
export function buildCompanionBar(
  copy: VideoCardCopy,
  canClick: boolean,
  onCtaClick: () => void,
  position: VideoCompanionPosition | 'youtube-left' = 'bottom',
  layout: VideoCompanionLayout = 'bar',
  themed = false,
): HTMLElement {
  const wrapClass =
    position === 'top'
      ? 'naija-companion-wrap naija-companion-top'
      : position === 'youtube-left'
        ? 'naija-companion-wrap naija-companion-yt-left'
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
  ]
    .filter(Boolean)
    .join(' ');
  const bar = el('div', barCls);

  const avatarEl = buildAvatar(copy);
  const meta = el('div', 'naija-companion-meta');

  // Avoid repeating identical brand + headline lines; pair headline with clean domain or brand.
  const distinctBrand =
    copy.brandName && copy.brandName.toLowerCase() !== copy.headline.toLowerCase()
      ? copy.brandName
      : null;
  const subline =
    distinctBrand && copy.domain && distinctBrand.toLowerCase() !== copy.domain.toLowerCase()
      ? `${distinctBrand} · ${copy.domain}`
      : distinctBrand ?? copy.domain ?? null;

  const title = el('p', 'naija-companion-title');
  title.textContent = copy.headline;

  if (subline) {
    const brand = el('p', 'naija-companion-brand');
    brand.textContent = subline;
    meta.append(title, brand);
  } else {
    meta.appendChild(title);
  }

  if (layout === 'card') {
    const head = el('div', 'naija-companion-card-head');
    head.append(avatarEl, meta);
    bar.appendChild(head);
    if (copy.about) {
      const about = el('p', 'naija-companion-about');
      about.textContent = copy.about;
      bar.appendChild(about);
    }
  } else {
    if (copy.about && layout !== 'pill' && !subline) {
      const about = el('p', 'naija-companion-about');
      about.textContent = copy.about;
      meta.appendChild(about);
    }
    bar.append(avatarEl, meta);
  }

  if (canClick) {
    const cta = el('button', 'naija-companion-cta');
    cta.type = 'button';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = copy.ctaLabel;
    cta.append(labelSpan, svgIcon('external', 13));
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

/** Builds the post-video End Card with poster, brand avatar/monogram, domain, CTA, and Continue button. */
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
  const avatar = opts.copy.iconUrl
    ? buildAvatar(opts.copy, 'naija-endcard-icon')
    : buildAvatar(opts.copy, 'naija-endcard-monogram');
  head.appendChild(avatar);

  const headText = el('div');
  headText.style.minWidth = '0';
  headText.style.flex = '1 1 auto';
  const title = el('h2', 'naija-endcard-title');
  title.textContent = opts.copy.headline;
  const brand = el('p', 'naija-endcard-brand');
  const metaParts = [
    opts.copy.domain && opts.copy.domain.toLowerCase() !== opts.copy.brandName.toLowerCase()
      ? `${opts.copy.brandName} · ${opts.copy.domain}`
      : opts.copy.brandName,
    opts.badgeText,
  ].filter(Boolean);
  brand.textContent = metaParts.join(' · ');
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
    const labelSpan = document.createElement('span');
    labelSpan.textContent = opts.copy.ctaLabel;
    cta.append(labelSpan, svgIcon('external', 15));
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
