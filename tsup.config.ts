import { defineConfig } from 'tsup';

// Artifacts:
//  - dist/index.js        ESM full Web SDK (Next.js, Vite, webpack)
//  - dist/index.global.js IIFE exposing window.NaijaAds for plain <script> tags
//  - dist/core.js         Headless ESM core (`naija-ads-web-sdk/core`) for community SDK wrappers
//  - dist/element.js      Self-registering `<naija-ad>` Web Component ESM bundle (CDN / zero-build HTML)
// Zero runtime dependencies is a hard rule (AGENTS.md §2).
export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'iife'],
    globalName: 'NaijaAds',
    outExtension: (ctx) => ({ js: ctx.format === 'iife' ? '.global.js' : '.js' }),
    dts: true,
    sourcemap: true,
    minify: true,
    clean: true,
    target: 'es2020',
  },
  {
    entry: { core: 'src/core.ts' },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    minify: true,
    clean: false,
    target: 'es2020',
  },
  {
    entry: { element: 'src/element-entry.ts' },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    minify: true,
    clean: false,
    target: 'es2020',
  },
]);
