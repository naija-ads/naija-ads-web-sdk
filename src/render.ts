/**
 * Isolated rendering primitives shared by all formats (ADR 0003).
 * Every ad owns a closed ShadowRoot: publisher CSS cannot resize an inner
 * close control or remove attribution, while the publisher still owns where
 * the host slot sits in its page.
 */
import { NaijaAdsError } from './errors';
import { resolveTheme, themeCssBlock } from './theme';
import type { AdTheme } from './theme';
import type { BannerLayout, DeviceType, ViewportOrientation } from './types';

const CSS = `
:host{all:initial;box-sizing:border-box;color-scheme:light;--naija-surface:#fff;--naija-text:#111827;--naija-muted:#4b5563;--naija-accent:#0a7d33;--naija-accent-text:#fff;--naija-border:#d9dde0;--naija-radius:10px;--naija-font:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-family:var(--naija-font)}
:host([data-display="inline"]){display:block;position:relative;width:100%;line-height:normal;contain:layout style paint}
:host([data-display="overlay"]){display:block;position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;z-index:2147483647;line-height:normal}
:host([data-display="docked"]){display:block;position:fixed;z-index:2147483640;max-width:calc(100vw - 24px);line-height:normal}
*{box-sizing:border-box}
button{font:inherit}
button:focus-visible{outline:3px solid #fff;outline-offset:3px}
.naija-frame{position:relative;display:grid;place-items:center;overflow:hidden;margin-inline:auto;width:100%;max-width:100%;background:var(--naija-surface);border-radius:var(--naija-radius)}
.naija-click{display:block;position:relative;width:100%;height:100%;margin:0;padding:0;border:0;background:transparent;color:inherit;cursor:pointer;text-align:left}
.naija-banner-img,.naija-companion{display:block;width:100%;height:100%;object-fit:contain}
.naija-badge{position:absolute;top:4px;left:4px;z-index:3;padding:3px 6px;border-radius:4px;background:rgba(0,0,0,.72);color:#fff;font:700 10px/1 system-ui,sans-serif;letter-spacing:.02em;pointer-events:none}
.naija-badge-inline{display:inline-flex;align-items:center;padding:2px 6px;border-radius:4px;background:rgba(0,0,0,.72);color:#fff;font:700 10px/1.2 system-ui,sans-serif;letter-spacing:.02em}
.naija-overlay{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;align-items:center;overflow:hidden;background:#07120d;color:#fff}
.naija-backdrop{position:absolute;inset:-28px;z-index:0;width:calc(100% + 56px);height:calc(100% + 56px);object-fit:cover;filter:blur(28px) brightness(.38) saturate(1.15);transform:scale(1.06);pointer-events:none}
.naija-backdrop-grad{position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(7,18,13,.62) 0%,rgba(7,18,13,.15) 28%,rgba(7,18,13,.18) 65%,rgba(7,18,13,.86) 100%);pointer-events:none}
.naija-media-shell{position:relative;z-index:2;flex:1 1 auto;width:100%;min-height:0;display:grid;place-items:center;padding:max(64px,calc(env(safe-area-inset-top) + 56px)) max(12px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
.naija-media-shell-has-bar{padding-bottom:12px}
.naija-media{display:block;width:100%;height:100%;max-width:100%;max-height:100%;min-width:0;min-height:0;object-fit:contain;border-radius:10px;background:transparent}
.naija-hud-top{position:absolute;top:0;left:0;right:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left));pointer-events:none}
.naija-hud-bottom{top:auto;bottom:8px;padding:8px max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
.naija-hud-left{justify-content:flex-start}
.naija-hud-right{justify-content:flex-end}
.naija-hud-group{display:flex;align-items:center;gap:8px;pointer-events:auto}
.naija-companion-top{position:relative;z-index:4;width:100%;padding:max(60px,calc(env(safe-area-inset-top) + 52px)) max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left))}
.naija-companion-top .naija-companion-bar{margin-bottom:0}
.naija-companion-float-left{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(20px,env(safe-area-inset-bottom));z-index:5;width:min(360px,calc(100% - 28px));padding:0}
.naija-companion-float-right{position:absolute;right:max(14px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));z-index:5;width:min(360px,calc(100% - 28px));padding:0}
.naija-companion-float-left .naija-companion-bar,.naija-companion-float-right .naija-companion-bar{margin:0;width:100%}
.naija-endcard-bottom-sheet{align-items:end;padding-bottom:max(16px,env(safe-area-inset-bottom))}
.naija-endcard-bottom-sheet .naija-endcard{width:min(100%,520px);border-radius:20px 20px 14px 14px}
.naija-endcard-top-sheet{align-items:start;padding-top:max(68px,calc(env(safe-area-inset-top) + 54px))}
.naija-endcard-top-sheet .naija-endcard{width:min(100%,520px)}
.naija-video-inline{position:relative;display:flex;flex-direction:column;gap:10px;width:100%;overflow:hidden;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text);padding:12px}
.naija-video-inline-overlay{padding:0;gap:0;background:#07120d;color:#fff}
.naija-video-inline-split{flex-direction:row;align-items:stretch;gap:14px}
.naija-video-inline-compact{flex-direction:row;align-items:center;gap:12px;padding:10px}
.naija-video-inline-stage{position:relative;width:100%;overflow:hidden;border-radius:calc(max(var(--naija-radius) - 4px, 0px));background:#07120d;display:grid;place-items:center}
.naija-video-inline-overlay .naija-video-inline-stage{border-radius:0}
.naija-video-inline-split .naija-video-inline-stage{flex:1 1 56%;min-width:0}
.naija-video-inline-compact .naija-video-inline-stage{width:140px;flex:0 0 140px;aspect-ratio:16/9}
.naija-video-inline-stage .naija-media{width:100%;height:100%;object-fit:contain;border-radius:0}
.naija-video-inline-body{display:flex;flex-direction:column;justify-content:center;gap:8px;min-width:0;flex:1 1 auto}
.naija-video-inline-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.naija-video-inline-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px}
.naija-video-inline-close{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 12px;border:1px solid var(--naija-border);border-radius:8px;background:transparent;color:var(--naija-text);font-size:12px;font-weight:700;cursor:pointer}
.naija-video-inline-close[disabled]{opacity:.55;cursor:not-allowed}
.naija-audio-pill{display:inline-flex;align-items:center;gap:10px;max-width:100%;padding:6px 12px 6px 6px;border:1px solid var(--naija-border);border-radius:999px;background:var(--naija-surface);color:var(--naija-text);box-shadow:0 8px 24px rgba(0,0,0,.18)}
.naija-audio-pill .naija-audio-thumb{width:36px;height:36px;border-radius:999px}
.naija-audio-strip{display:flex;align-items:center;gap:10px;width:100%;padding:8px 12px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-split{display:flex;flex-direction:row;align-items:center;gap:12px;width:100%;padding:10px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-split-media{flex:0 0 120px;min-width:0}
.naija-audio-split-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:8px}
.naija-audio-reverse{flex-direction:row-reverse}
.naija-audio-col-reverse{flex-direction:column-reverse}
@media (max-width:560px){.naija-video-inline-split,.naija-audio-split{flex-direction:column}.naija-audio-split-media{flex:0 0 auto;width:100%}}
.naija-pill{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 11px;border-radius:999px;background:rgba(7,18,13,.74);border:1px solid rgba(255,255,255,.16);color:#fff;font:700 12px/1 system-ui,sans-serif;backdrop-filter:blur(8px)}
.naija-pill-accent{background:#008751;border-color:#00a865;color:#fff}
.naija-skip-btn,.naija-claim-btn{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:1px solid rgba(255,255,255,.22);border-radius:999px;background:rgba(7,18,13,.84);color:#fff;font-size:13px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px)}
.naija-claim-btn{background:#008751;border-color:#00a865;color:#fff}
.naija-skip-btn[disabled]{opacity:.7;cursor:not-allowed}
.naija-close,.naija-play{z-index:5;min-width:44px;min-height:44px;border:0;border-radius:999px;background:rgba(255,255,255,.94);color:#0c2216;cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,.28)}
.naija-close{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;font-size:22px;line-height:1;font-weight:700}
.naija-close[disabled]{background:rgba(255,255,255,.22);color:rgba(255,255,255,.55);cursor:not-allowed;box-shadow:none}
.naija-play{position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);padding:0 20px;font-size:14px;font-weight:700}
.naija-companion-bar{position:relative;z-index:4;width:min(100%,760px);margin:0 auto max(12px,env(safe-area-inset-bottom));padding:10px 14px;display:flex;align-items:center;gap:12px;border-radius:14px;background:rgba(12,34,22,.88);border:1px solid rgba(255,255,255,.14);color:#fff;backdrop-filter:blur(12px)}
.naija-companion-wrap{position:relative;z-index:4;width:100%;padding:0 max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left))}
.naija-companion-icon{flex:0 0 auto;width:40px;height:40px;border-radius:10px;object-fit:cover;background:rgba(255,255,255,.12)}
.naija-companion-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.naija-companion-brand{margin:0;font-size:11px;font-weight:700;color:rgba(255,255,255,.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-title{margin:0;font-size:14px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-about{margin:0;font-size:12px;color:rgba(255,255,255,.8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-cta{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border:0;border-radius:10px;background:var(--naija-accent,#008751);color:var(--naija-accent-text,#fff);font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
.naija-progress-thin{position:absolute;left:0;right:0;bottom:0;z-index:6;height:4px;background:rgba(255,255,255,.22)}
.naija-progress-thin-fill{height:100%;width:0%;background:#00a865;transition:width .12s linear}
.naija-endcard-wrap{position:relative;z-index:4;width:100%;height:100%;display:grid;place-items:center;padding:max(64px,calc(env(safe-area-inset-top) + 48px)) max(16px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));overflow-y:auto}
.naija-endcard{width:min(100%,420px);display:flex;flex-direction:column;gap:14px;padding:18px;border-radius:18px;background:var(--naija-surface,#fff);color:var(--naija-text,#0c2216);border:1px solid var(--naija-border,#d9e2d6);box-shadow:0 20px 50px rgba(0,0,0,.45)}
.naija-endcard-poster{width:100%;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#072b1c;display:grid;place-items:center}
.naija-endcard-poster img{display:block;width:100%;height:100%;object-fit:cover}
.naija-endcard-head{display:flex;align-items:center;gap:12px}
.naija-endcard-icon{width:48px;height:48px;border-radius:12px;object-fit:cover;flex:0 0 auto;background:#e3f1e8}
.naija-endcard-title{margin:0;font-size:18px;font-weight:800;line-height:1.25;color:var(--naija-text,#0c2216)}
.naija-endcard-brand{margin:2px 0 0;font-size:12px;font-weight:700;color:var(--naija-muted,#4d6054)}
.naija-endcard-about{margin:0;font-size:14px;line-height:1.5;color:var(--naija-muted,#4d6054)}
.naija-endcard-actions{display:flex;flex-direction:column;gap:8px;margin-top:4px}
.naija-endcard-cta{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:46px;padding:0 18px;border:0;border-radius:10px;background:var(--naija-accent,#008751);color:var(--naija-accent-text,#fff);font-size:14px;font-weight:700;cursor:pointer}
.naija-endcard-done{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:44px;padding:0 18px;border:1px solid var(--naija-border,#d9e2d6);border-radius:10px;background:transparent;color:var(--naija-text,#0c2216);font-size:13px;font-weight:700;cursor:pointer}
.naija-audio{display:flex;flex-direction:column;gap:10px;width:min(100%,420px);margin-inline:auto;padding:10px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-ambient{display:flex;align-items:center;gap:10px;width:min(100%,420px);margin-inline:auto;padding:8px 10px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-thumb{flex:0 0 auto;width:44px;height:44px;border-radius:6px;overflow:hidden;position:relative;background:#000}
.naija-audio-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.naija-audio-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.naija-audio-title{font-size:13px;font-weight:700;color:var(--naija-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.naija-audio-artist{font-size:11px;color:var(--naija-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.naija-audio-row{display:flex;align-items:center;gap:10px}
.naija-audio-btn{flex:0 0 auto;width:44px;height:44px;border:0;border-radius:50%;background:var(--naija-accent);color:var(--naija-accent-text);font-size:15px;cursor:pointer;padding:0}
.naija-audio-btn:focus-visible{outline:3px solid var(--naija-accent);outline-offset:2px}
.naija-audio-cta{flex:0 0 auto;min-height:36px;padding:0 12px;border:1px solid var(--naija-border);border-radius:999px;background:transparent;color:var(--naija-text);font-size:12px;font-weight:700;cursor:pointer}
.naija-progress{position:relative;flex:1 1 auto;height:8px;background:rgba(128,128,128,.22);border-radius:999px;overflow:hidden}
.naija-progress-fill{position:absolute;inset:0;width:0%;background:var(--naija-accent);transition:width .1s linear}
.naija-native{position:relative;display:flex;flex-direction:column;gap:10px;width:100%;padding:12px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-native-compact{flex-direction:row;align-items:center;gap:12px}
.naija-native-tile{max-width:340px;margin-inline:auto}
.naija-native-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.naija-native-brand{display:flex;align-items:center;gap:8px;min-width:0}
.naija-native-icon{width:28px;height:28px;border-radius:6px;object-fit:cover;flex:0 0 auto}
.naija-native-brand-name{font-size:12px;font-weight:700;color:var(--naija-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-native-media{width:100%;aspect-ratio:16/9;border-radius:calc(max(var(--naija-radius) - 4px, 0px));overflow:hidden;background:rgba(128,128,128,.12)}
.naija-native-compact .naija-native-media{width:92px;height:92px;aspect-ratio:1/1;flex:0 0 auto}
.naija-native-media img{display:block;width:100%;height:100%;object-fit:cover}
.naija-native-copy{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 auto}
.naija-native-title{margin:0;font-size:15px;font-weight:800;line-height:1.25;color:var(--naija-text)}
.naija-native-body{margin:0;font-size:13px;line-height:1.45;color:var(--naija-muted)}
.naija-native-cta{display:inline-flex;align-items:center;justify-content:center;align-self:flex-start;min-height:44px;padding:0 16px;border:0;border-radius:calc(max(var(--naija-radius) - 2px, 4px));background:var(--naija-accent);color:var(--naija-accent-text);font-size:13px;font-weight:700;cursor:pointer}
.naija-native-cta:focus-visible{outline:3px solid var(--naija-accent);outline-offset:2px}
.naija-test{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;padding:20px;background:linear-gradient(135deg,#072b1c,#008751);color:#fff;text-align:center}
.naija-test-title{font-weight:800;font-size:16px;margin:0}
.naija-test-sub{font-size:12px;opacity:.9;margin:0}
.naija-test-full{width:min(100%,520px);height:min(100%,420px);border-radius:14px}
.naija-test-strip{min-height:50px;padding:10px;border-radius:6px}
@media (max-width:480px){.naija-companion-bar{gap:8px;padding:8px 10px}.naija-companion-about{display:none}.naija-companion-cta{padding:0 12px;font-size:12px}}
@media (prefers-reduced-motion:reduce){.naija-progress-fill,.naija-progress-thin-fill{transition:none}}
`;

type DisplayKind = 'inline' | 'overlay' | 'docked';

const testRoots = new WeakMap<HTMLElement, ShadowRoot>();

export interface Surface {
  host: HTMLElement;
  root: ShadowRoot;
}

export function createSurface(display: DisplayKind, format: string, theme?: AdTheme): Surface {
  const host = document.createElement('div');
  host.dataset.naijaAds = format;
  host.dataset.display = display;
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  const resolved = theme ? themeCssBlock(resolveTheme(theme)) : '';
  style.textContent = resolved ? `${CSS}\n${resolved}` : CSS;
  root.appendChild(style);
  testRoots.set(host, root);
  return { host, root };
}

/** Test-only hook (not exported from the package entry). */
export function getRenderRootForTests(host: HTMLElement): ShadowRoot | undefined {
  return testRoots.get(host);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let paintTimeoutMs = 15_000;
let geometryChecks = true;

/** Test-only hooks (not exported from the package entry). */
export function setPaintTimeoutForTests(ms: number): void {
  paintTimeoutMs = ms;
}

export function setGeometryChecksForTests(value: boolean): void {
  geometryChecks = value;
}

function animationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return delay(16);
}

async function mediaReady(el: HTMLElement): Promise<void> {
  if (el instanceof HTMLImageElement) {
    if (!el.complete) {
      await new Promise<void>((resolve, reject) => {
        const cleanup = (): void => {
          el.removeEventListener('load', loaded);
          el.removeEventListener('error', failed);
        };
        const loaded = (): void => { cleanup(); resolve(); };
        const failed = (): void => { cleanup(); reject(new Error('image load failed')); };
        el.addEventListener('load', loaded);
        el.addEventListener('error', failed);
      });
    }
    if (geometryChecks && el.naturalWidth <= 0) throw new Error('image decode failed');
    if (typeof el.decode === 'function') await el.decode();
    return;
  }
  if (el instanceof HTMLVideoElement) {
    if (el.readyState >= 2) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        el.removeEventListener('loadeddata', ready);
        el.removeEventListener('playing', ready);
        el.removeEventListener('error', failed);
      };
      const ready = (): void => { cleanup(); resolve(); };
      const failed = (): void => { cleanup(); reject(new Error('video load failed')); };
      el.addEventListener('loadeddata', ready);
      el.addEventListener('playing', ready);
      el.addEventListener('error', failed);
    });
    return;
  }
}

function renderedGeometry(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  let current: HTMLElement | null = el;
  while (current) {
    const style = getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) {
      return false;
    }
    const root = current.getRootNode();
    current = current.parentElement ?? (root instanceof ShadowRoot && root.host instanceof HTMLElement ? root.host : null);
  }
  return true;
}

/**
 * Resolves only after decode/first frame, connected non-zero geometry and two
 * animation frames. Error or timeout rejects: a broken/hidden creative must
 * never be attested as painted.
 */
export async function waitForPaint(el: HTMLElement, timeoutMs = paintTimeoutMs): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  try {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('paint timeout')), timeoutMs);
      void mediaReady(el).then(resolve, reject);
    }).finally(() => {
      if (timeout !== undefined) clearTimeout(timeout);
    });
    await animationFrame();
    await animationFrame();
    while (geometryChecks && !renderedGeometry(el)) {
      if (Date.now() >= deadline) throw new Error('creative has no rendered geometry');
      await animationFrame();
    }
  } catch (cause) {
    throw new NaijaAdsError('creative_failed', 'The creative failed before it painted; no impression was sent.', { cause });
  }
}

/** Parses a logical "WxH" size. */
export function parseSize(size: string | null): { width: number; height: number } | null {
  if (!size) return null;
  const match = /^(\d+)x(\d+)$/.exec(size.trim());
  if (!match) return null;
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width, height };
}

function clampDimension(raw: number | undefined): number | undefined {
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return undefined;
  return Math.min(4096, Math.max(1, Math.round(raw)));
}

export function measureWidthDp(el?: HTMLElement | null, override?: number): number | undefined {
  return clampDimension(override ?? (el ? el.getBoundingClientRect().width : undefined));
}

export function measureHeightDp(el?: HTMLElement | null, override?: number): number | undefined {
  return clampDimension(override ?? (el ? el.getBoundingClientRect().height : undefined));
}

/** Google-style large anchored ceiling: 20% of visible height, max 150 CSS px. */
export function anchoredMaxHeightDp(): number | undefined {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  return clampDimension(Math.min(150, Math.floor(viewportHeight * 0.2)));
}

export function slotHeightDp(layout?: BannerLayout, container?: HTMLElement | null, override?: number): number | undefined {
  if (override !== undefined) return clampDimension(override);
  if (layout === 'anchored') return anchoredMaxHeightDp();
  // An explicitly reserved inline container may provide a real ceiling. A 0px
  // pre-load container is intentionally omitted rather than causing no-fill.
  return measureHeightDp(container);
}

export function detectDeviceType(): DeviceType {
  const width = window.visualViewport?.width ?? window.innerWidth;
  if (width <= 600) return 'phone';
  if (width <= 1024) return 'tablet';
  return 'desktop';
}

export function detectOrientation(): ViewportOrientation {
  const width = window.visualViewport?.width ?? window.innerWidth;
  const height = window.visualViewport?.height ?? window.innerHeight;
  return height >= width ? 'portrait' : 'landscape';
}

/** Opens exactly the served URL; navigation remains in the user's gesture. */
export function openClickUrl(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) window.location.href = url;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

interface InertState { node: HTMLElement; inert: boolean }

/** Makes a Shadow-DOM overlay a real modal and restores the host page exactly. */
export function activateModal(surface: Surface, initialFocus: HTMLElement, onEscape: () => void): () => void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const previousOverflow = document.body.style.overflow;
  const inertStates: InertState[] = [];
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement) || child === surface.host) continue;
    inertStates.push({ node: child, inert: child.inert });
    child.inert = true;
  }
  document.body.style.overflow = 'hidden';

  const keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(surface.root.querySelectorAll<HTMLElement>(
      'button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])',
    )).filter((node) => !node.hidden);
    if (focusable.length === 0) return;
    const current = surface.root.activeElement;
    const index = focusable.indexOf(current as HTMLElement);
    const next = event.shiftKey
      ? focusable[(index <= 0 ? focusable.length : index) - 1]
      : focusable[(index + 1) % focusable.length];
    event.preventDefault();
    next?.focus();
  };
  window.addEventListener('keydown', keydown);
  initialFocus.focus();

  return () => {
    window.removeEventListener('keydown', keydown);
    document.body.style.overflow = previousOverflow;
    for (const state of inertStates) state.node.inert = state.inert;
    if (previousFocus?.isConnected) previousFocus.focus();
  };
}
