import { describe, expect, it } from 'vitest';

describe('element-entry', () => {
  it('auto-registers the <naija-ad> custom element on module import', async () => {
    const mod = await import('./element-entry');
    expect(typeof mod.createAds).toBe('function');
    expect(typeof mod.defineNaijaAdElement).toBe('function');
    expect(customElements.get('naija-ad')).toBeDefined();
  });
});
