/**
 * Design-Token Theming with WCAG AA contrast guardrails (ADR 0027 Tier 1).
 * Publishers can adapt ad frames, audio players, and native cards to their
 * host app's palette without breaking closed Shadow DOM safety invariants.
 */

export type ThemeMode = 'light' | 'dark' | 'auto';

export interface AdTheme {
  mode?: ThemeMode;
  surfaceColor?: string;
  textColor?: string;
  mutedColor?: string;
  accentColor?: string;
  accentTextColor?: string;
  borderColor?: string;
  borderRadius?: number;
  fontFamily?: string;
}

export interface ResolvedTheme {
  mode: 'light' | 'dark';
  surfaceColor: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
  accentTextColor: string;
  borderColor: string;
  borderRadius: number;
  fontFamily: string;
}

const DEFAULT_FONT = 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';

const LIGHT_DEFAULTS: ResolvedTheme = {
  mode: 'light',
  surfaceColor: '#ffffff',
  textColor: '#111827',
  mutedColor: '#4b5563',
  accentColor: '#0a7d33',
  accentTextColor: '#ffffff',
  borderColor: '#d9dde0',
  borderRadius: 10,
  fontFamily: DEFAULT_FONT,
};

const DARK_DEFAULTS: ResolvedTheme = {
  mode: 'dark',
  surfaceColor: '#111827',
  textColor: '#f9fafb',
  mutedColor: '#9ca3af',
  accentColor: '#15803d',
  accentTextColor: '#ffffff',
  borderColor: '#374151',
  borderRadius: 10,
  fontFamily: DEFAULT_FONT,
};

interface RGB {
  r: number;
  g: number;
  b: number;
}

const HEX_SHORT = /^#([0-9a-f]{3})$/i;
const HEX_LONG = /^#([0-9a-f]{6})$/i;
const RGB_RE = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i;
const SAFE_FONT_RE = /^[a-zA-Z0-9\s,"'\-]+$/;

/** Parses a strictly safe hex or rgb() color string; rejects CSS injection. */
export function parseSafeColor(raw: string | undefined): { css: string; rgb: RGB } | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const shortMatch = HEX_SHORT.exec(s);
  if (shortMatch) {
    const h = shortMatch[1];
    const r = Number.parseInt(h[0] + h[0], 16);
    const g = Number.parseInt(h[1] + h[1], 16);
    const b = Number.parseInt(h[2] + h[2], 16);
    return { css: `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase(), rgb: { r, g, b } };
  }
  const longMatch = HEX_LONG.exec(s);
  if (longMatch) {
    const h = longMatch[1];
    const r = Number.parseInt(h.slice(0, 2), 16);
    const g = Number.parseInt(h.slice(2, 4), 16);
    const b = Number.parseInt(h.slice(4, 6), 16);
    return { css: `#${h.toLowerCase()}`, rgb: { r, g, b } };
  }
  const rgbMatch = RGB_RE.exec(s);
  if (rgbMatch) {
    const r = Number.parseInt(rgbMatch[1], 10);
    const g = Number.parseInt(rgbMatch[2], 10);
    const b = Number.parseInt(rgbMatch[3], 10);
    if (r <= 255 && g <= 255 && b <= 255) {
      return { css: `rgb(${r}, ${g}, ${b})`, rgb: { r, g, b } };
    }
  }
  return null;
}

function relativeLuminance({ r, g, b }: RGB): number {
  const linear = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/** WCAG 2.1 contrast ratio between two RGB colors (1..21). */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

const DARK_INK: { css: string; rgb: RGB } = { css: '#111111', rgb: { r: 17, g: 17, b: 17 } };
const WHITE_INK: { css: string; rgb: RGB } = { css: '#ffffff', rgb: { r: 255, g: 255, b: 255 } };

function ensureContrast(
  candidate: { css: string; rgb: RGB },
  background: RGB,
  minRatio = 4.5,
): string {
  if (contrastRatio(candidate.rgb, background) >= minRatio) return candidate.css;
  const darkRatio = contrastRatio(DARK_INK.rgb, background);
  const whiteRatio = contrastRatio(WHITE_INK.rgb, background);
  return darkRatio >= whiteRatio ? DARK_INK.css : WHITE_INK.css;
}

function resolveMode(mode: ThemeMode | undefined): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'auto' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  }
  return 'light';
}

function sanitizeFont(raw: string | undefined, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 160 || !SAFE_FONT_RE.test(trimmed)) return fallback;
  return trimmed;
}

/** Merges base and slot themes and enforces WCAG AA contrast and safe token bounds. */
export function resolveTheme(base?: AdTheme, override?: AdTheme): ResolvedTheme {
  const merged: AdTheme = { ...base, ...override };
  const mode = resolveMode(merged.mode);
  const defaults = mode === 'dark' ? DARK_DEFAULTS : LIGHT_DEFAULTS;

  const surface = parseSafeColor(merged.surfaceColor) ?? parseSafeColor(defaults.surfaceColor)!;
  const textCandidate = parseSafeColor(merged.textColor) ?? parseSafeColor(defaults.textColor)!;
  const mutedCandidate = parseSafeColor(merged.mutedColor) ?? parseSafeColor(defaults.mutedColor)!;
  const accent = parseSafeColor(merged.accentColor) ?? parseSafeColor(defaults.accentColor)!;
  const accentTextCandidate =
    parseSafeColor(merged.accentTextColor) ?? parseSafeColor(defaults.accentTextColor)!;
  const border = parseSafeColor(merged.borderColor) ?? parseSafeColor(defaults.borderColor)!;

  const rawRadius = merged.borderRadius;
  const borderRadius =
    typeof rawRadius === 'number' && Number.isFinite(rawRadius)
      ? Math.min(24, Math.max(0, Math.round(rawRadius)))
      : defaults.borderRadius;

  return {
    mode,
    surfaceColor: surface.css,
    textColor: ensureContrast(textCandidate, surface.rgb, 4.5),
    mutedColor: ensureContrast(mutedCandidate, surface.rgb, 3.0),
    accentColor: accent.css,
    accentTextColor: ensureContrast(accentTextCandidate, accent.rgb, 4.5),
    borderColor: border.css,
    borderRadius,
    fontFamily: sanitizeFont(merged.fontFamily, defaults.fontFamily),
  };
}

/** Builds a safe `:host { ... }` CSS custom-property declaration block for Shadow DOM. */
export function themeCssBlock(theme: ResolvedTheme): string {
  return `:host{color-scheme:${theme.mode};--naija-surface:${theme.surfaceColor};--naija-text:${theme.textColor};--naija-muted:${theme.mutedColor};--naija-accent:${theme.accentColor};--naija-accent-text:${theme.accentTextColor};--naija-border:${theme.borderColor};--naija-radius:${theme.borderRadius}px;--naija-font:${theme.fontFamily};font-family:${theme.fontFamily}}`;
}
