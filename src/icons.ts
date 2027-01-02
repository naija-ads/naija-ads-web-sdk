/**
 * Zero-dependency geometric vector SVG icon primitives for Shadow DOM controls.
 * Replaces raw Unicode/emoji characters (×, ▶, ⏸, ♪, ▸, ↗) which render off-baseline
 * or get converted into colored OS emojis on Android & iOS WebViews.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export type SdkIconName =
  | 'play'
  | 'pause'
  | 'skip'
  | 'close'
  | 'check'
  | 'external'
  | 'globe'
  | 'music'
  | 'replay'
  | 'chevron-down'
  | 'chevron-up'
  | 'minimize';

function createSvg(size: number, viewBox = '0 0 24 24', className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  svg.style.flexShrink = '0';
  svg.style.display = 'block';
  return svg;
}

function addPath(
  svg: SVGSVGElement,
  d: string,
  opts: { fill?: string; stroke?: string; strokeWidth?: number } = {},
): void {
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', d);
  if (opts.fill) {
    p.setAttribute('fill', opts.fill);
  } else {
    p.setAttribute('stroke', opts.stroke ?? 'currentColor');
    p.setAttribute('stroke-width', String(opts.strokeWidth ?? 2));
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  svg.appendChild(p);
}

export function svgIcon(name: SdkIconName, size = 16, className?: string): SVGSVGElement {
  const svg = createSvg(size, '0 0 24 24', className);
  switch (name) {
    case 'play':
      addPath(svg, 'M7 5.25v13.5L18.25 12 7 5.25Z', { fill: 'currentColor' });
      break;
    case 'pause':
      addPath(svg, 'M7 5.5h3.5v13H7v-13Zm6.5 0H17v13h-3.5v-13Z', { fill: 'currentColor' });
      break;
    case 'skip':
      addPath(svg, 'M5.5 6.25 14.5 12l-9 5.75V6.25Z', { fill: 'currentColor' });
      addPath(svg, 'M17.5 6.5v11', { strokeWidth: 2.2 });
      break;
    case 'close':
      addPath(svg, 'M6.5 6.5l11 11M17.5 6.5l-11 11', { strokeWidth: 2.1 });
      break;
    case 'check':
      addPath(svg, 'M5 12.5l4.5 4.5L19 7.5', { strokeWidth: 2.2 });
      break;
    case 'external':
      addPath(svg, 'M7 17L17 7M9 7h8v8', { strokeWidth: 2 });
      break;
    case 'globe':
      addPath(svg, 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', { strokeWidth: 1.8 });
      addPath(svg, 'M3.6 9h16.8M3.6 15h16.8M12 3c2.5 2.4 3.9 5.6 3.9 9s-1.4 6.6-3.9 9c-2.5-2.4-3.9-5.6-3.9-9S9.5 5.4 12 3Z', { strokeWidth: 1.6 });
      break;
    case 'music':
      addPath(svg, 'M9 18V6.5l10-2V16', { strokeWidth: 1.9 });
      addPath(svg, 'M6.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm10-2a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', { strokeWidth: 1.9 });
      break;
    case 'replay':
      addPath(svg, 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9', { strokeWidth: 2 });
      addPath(svg, 'M4.5 4.5V9H9', { strokeWidth: 2 });
      break;
    case 'chevron-down':
      addPath(svg, 'M6.5 9.5 12 15l5.5-5.5', { strokeWidth: 2 });
      break;
    case 'chevron-up':
      addPath(svg, 'M6.5 14.5 12 9l5.5 5.5', { strokeWidth: 2 });
      break;
    case 'minimize':
      addPath(svg, 'M6 12h12', { strokeWidth: 2.2 });
      break;
  }
  return svg;
}

export interface RadialRingHandle {
  root: HTMLElement;
  update(progress01: number, secondsLeft: number): void;
}

/**
 * AdMob / Unity Ads circular SVG radial countdown ring.
 * Displays remaining seconds inside a smooth progress arc while locked, replacing
 * the frustrating disabled `[×]` anti-pattern during mandatory viewing windows.
 */
export function createRadialCountdown(initialSeconds: number): RadialRingHandle {
  const wrap = document.createElement('div');
  wrap.className = 'naija-radial';
  wrap.setAttribute('aria-live', 'off');

  const size = 38;
  const r = 15.5;
  const circumference = 2 * Math.PI * r;
  const svg = createSvg(size, '0 0 38 38', 'naija-radial-svg');

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', '19');
  track.setAttribute('cy', '19');
  track.setAttribute('r', String(r));
  track.setAttribute('stroke', 'rgba(255,255,255,0.22)');
  track.setAttribute('stroke-width', '2.5');
  svg.appendChild(track);

  const arc = document.createElementNS(SVG_NS, 'circle');
  arc.setAttribute('cx', '19');
  arc.setAttribute('cy', '19');
  arc.setAttribute('r', String(r));
  arc.setAttribute('stroke', '#ffffff');
  arc.setAttribute('stroke-width', '2.5');
  arc.setAttribute('stroke-linecap', 'round');
  arc.setAttribute('stroke-dasharray', `${circumference.toFixed(2)}`);
  arc.setAttribute('stroke-dashoffset', `${circumference.toFixed(2)}`);
  arc.style.transform = 'rotate(-90deg)';
  arc.style.transformOrigin = '50% 50%';
  arc.style.transition = 'stroke-dashoffset 140ms linear';
  svg.appendChild(arc);

  const num = document.createElement('span');
  num.className = 'naija-radial-num';
  num.textContent = String(Math.max(1, Math.ceil(initialSeconds)));

  wrap.append(svg, num);

  return {
    root: wrap,
    update(progress01: number, secondsLeft: number): void {
      const clamped = Math.min(1, Math.max(0, progress01));
      const offset = circumference * (1 - clamped);
      arc.setAttribute('stroke-dashoffset', `${offset.toFixed(2)}`);
      num.textContent = String(Math.max(1, Math.ceil(secondsLeft)));
    },
  };
}

/** Formats seconds into compact `0:12` player clock text. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

/** Extracts a clean display hostname from a click URL (e.g. `seekerexchange.com`), or null. */
export function extractDisplayDomain(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return null;
  }
}

/** Derives a human-friendly fallback brand title from a domain (e.g. `seekerexchange.com` -> `seekerexchange.com`). */
export function monogramLetter(brandOrDomain: string): string {
  const clean = brandOrDomain.trim().replace(/^[^a-zA-Z0-9]+/, '');
  return (clean[0] ?? 'A').toUpperCase();
}
