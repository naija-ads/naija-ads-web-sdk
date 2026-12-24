import { describe, expect, it } from 'vitest';
import { contrastRatio, parseSafeColor, resolveTheme, themeCssBlock } from './theme';

describe('AdTheme token validation & contrast guardrails', () => {
  it('resolves light and dark defaults', () => {
    const light = resolveTheme({ mode: 'light' });
    expect(light.surfaceColor).toBe('#ffffff');
    expect(light.textColor).toBe('#111827');

    const dark = resolveTheme({ mode: 'dark' });
    expect(dark.surfaceColor).toBe('#111827');
    expect(dark.textColor).toBe('#f9fafb');
  });

  it('automatically fixes low-contrast text and accent text to meet WCAG AA', () => {
    const bad = resolveTheme({
      surfaceColor: '#ffffff',
      textColor: '#f5f5f5', // unreadable white-on-white
      accentColor: '#facc15', // bright yellow
      accentTextColor: '#ffffff', // low contrast on yellow
    });
    expect(bad.textColor).toBe('#111111');
    expect(bad.accentTextColor).toBe('#111111');
    const bg = parseSafeColor(bad.surfaceColor)!.rgb;
    const fg = parseSafeColor(bad.textColor)!.rgb;
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('rejects CSS injection in colors and fontFamily and clamps borderRadius', () => {
    const unsafe = resolveTheme({
      surfaceColor: '#fff; display: none !important',
      accentColor: 'url(javascript:alert(1))',
      fontFamily: 'Inter; } .naija-badge { display:none }',
      borderRadius: 999,
    });
    expect(unsafe.surfaceColor).toBe('#ffffff');
    expect(unsafe.accentColor).toBe('#0a7d33');
    expect(unsafe.fontFamily).not.toContain(';');
    expect(unsafe.borderRadius).toBe(24);
    expect(themeCssBlock(unsafe)).not.toContain('display:none');
  });

  it('merges slot overrides over global theme', () => {
    const resolved = resolveTheme(
      { mode: 'dark', accentColor: '#2563eb', borderRadius: 12 },
      { borderRadius: 4 },
    );
    expect(resolved.mode).toBe('dark');
    expect(resolved.accentColor).toBe('#2563eb');
    expect(resolved.borderRadius).toBe(4);
  });
});
