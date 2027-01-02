/**
 * Isolated rendering primitives shared by all formats (ADR 0003, ADR 0028).
 * Every ad owns a closed ShadowRoot: publisher CSS cannot resize an inner
 * close control or remove attribution, while the publisher controls where
 * slots sit via inline containers or GPT/AdMob/Unity viewport positions.
 */
import { NaijaAdsError } from './errors';
import { resolveTheme, themeCssBlock } from './theme';
import type { AdTheme } from './theme';
import type { BannerLayout, BannerPosition, DeviceType, ViewportOrientation } from './types';

const CSS = `
:host{all:initial;box-sizing:border-box;color-scheme:light;--naija-surface:#fff;--naija-text:#111827;--naija-muted:#4b5563;--naija-accent:#008751;--naija-accent-text:#fff;--naija-border:#d9e2d6;--naija-radius:12px;--naija-font:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-family:var(--naija-font);-webkit-font-smoothing:antialiased}
:host([data-display="inline"]){display:block;position:relative;width:100%;line-height:normal;container-type:inline-size}
:host([data-display="overlay"]){display:block;position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;z-index:2147483647;line-height:normal}
:host([data-display="docked"]){display:block;position:fixed;z-index:2147483640;max-width:calc(100vw - 24px);line-height:normal}
:host([data-display="anchor"]){display:block;position:fixed;left:0;right:0;z-index:2147483630;width:100%;line-height:normal}
:host([data-display="rail"]){display:block;position:fixed;top:50%;transform:translateY(-50%);z-index:2147483625;line-height:normal}
@media (max-width:1199px){:host([data-display="rail"]){display:none!important}}
*{box-sizing:border-box}
button{font:inherit}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}
@keyframes naija-fade-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
@keyframes naija-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
@keyframes naija-eq{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}
.naija-skeleton{width:100%;border-radius:var(--naija-radius);background:linear-gradient(90deg,rgba(128,128,128,.08) 25%,rgba(128,128,128,.16) 50%,rgba(128,128,128,.08) 75%);background-size:200% 100%;animation:naija-shimmer 1.4s ease-in-out infinite}
.naija-banner-shell{display:flex;flex-direction:column;align-items:center;width:100%}
.naija-banner-label{display:flex;align-items:center;justify-content:flex-end;width:100%;padding:0 2px 3px;font:600 9px/1 var(--naija-font);letter-spacing:.06em;text-transform:uppercase;color:var(--naija-muted);opacity:.85}
.naija-anchor-bar{position:relative;display:flex;flex-direction:column;align-items:center;width:100%;background:var(--naija-surface);border-color:var(--naija-border);box-shadow:0 -4px 20px rgba(0,0,0,.08)}
.naija-anchor-bottom{border-top:1px solid var(--naija-border);padding:6px 12px max(6px,env(safe-area-inset-bottom))}
.naija-anchor-top{border-bottom:1px solid var(--naija-border);padding:max(6px,env(safe-area-inset-top)) 12px 6px;box-shadow:0 4px 20px rgba(0,0,0,.08)}
.naija-anchor-collapsed .naija-anchor-body{display:none}
.naija-anchor-toggle{position:absolute;right:12px;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:22px;padding:0 8px;border:1px solid var(--naija-border);background:var(--naija-surface);color:var(--naija-muted);font:600 10px/1 var(--naija-font);cursor:pointer;box-shadow:0 -2px 8px rgba(0,0,0,.06)}
.naija-anchor-bottom .naija-anchor-toggle{top:-22px;border-bottom:0;border-radius:8px 8px 0 0}
.naija-anchor-top .naija-anchor-toggle{bottom:-22px;border-top:0;border-radius:0 0 8px 8px;box-shadow:0 2px 8px rgba(0,0,0,.06)}
.naija-anchor-body{display:flex;justify-content:center;width:100%}
.naija-frame{position:relative;display:grid;place-items:center;overflow:hidden;margin-inline:auto;width:100%;max-width:100%;background:var(--naija-surface);border-radius:var(--naija-radius)}
.naija-frame-clean{border-radius:6px;background:transparent}
.naija-click{display:block;position:relative;width:100%;height:100%;margin:0;padding:0;border:0;background:transparent;color:inherit;cursor:pointer;text-align:left}
.naija-banner-img,.naija-companion{display:block;width:100%;height:100%;object-fit:contain}
.naija-badge{position:absolute;top:4px;right:4px;z-index:3;padding:2px 5px;border-radius:4px;background:rgba(12,24,18,.68);backdrop-filter:blur(6px);color:rgba(255,255,255,.94);font:600 9px/1.1 var(--naija-font);letter-spacing:.03em;pointer-events:none}
.naija-badge-left{right:auto;left:4px}
.naija-badge-inline{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;background:rgba(0,135,81,.1);color:var(--naija-accent,#008751);border:1px solid rgba(0,135,81,.22);font:700 10px/1.2 var(--naija-font);letter-spacing:.03em}
.naija-overlay{position:absolute;inset:0;display:block;overflow:hidden;background:#050b08;color:#fff}
.naija-backdrop{position:absolute;inset:-32px;z-index:0;width:calc(100% + 64px);height:calc(100% + 64px);object-fit:cover;filter:blur(32px) brightness(.32) saturate(1.15);transform:scale(1.08);pointer-events:none}
.naija-backdrop-grad{position:absolute;inset:0;z-index:1;background:radial-gradient(circle at center,transparent 35%,rgba(5,11,8,.55) 100%);pointer-events:none}
.naija-scrim-top{position:absolute;top:0;left:0;right:0;height:88px;z-index:3;background:linear-gradient(180deg,rgba(0,0,0,.62) 0%,rgba(0,0,0,0) 100%);pointer-events:none}
.naija-scrim-bottom{position:absolute;bottom:0;left:0;right:0;height:128px;z-index:3;background:linear-gradient(0deg,rgba(0,0,0,.74) 0%,rgba(0,0,0,0) 100%);pointer-events:none}
.naija-media-shell{position:absolute;inset:0;z-index:2;width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:0;margin:0}
.naija-media-shell-has-bar{padding:0}
.naija-media{display:block;width:100%;height:100%;max-width:100%;max-height:100%;min-width:0;min-height:0;object-fit:contain;border-radius:0;background:transparent}
.naija-hud-top{position:absolute;top:0;left:0;right:0;z-index:6;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:max(14px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) 8px max(16px,env(safe-area-inset-left));pointer-events:none}
.naija-hud-bottom{top:auto;bottom:14px;padding:8px max(16px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
.naija-hud-left{justify-content:flex-start}
.naija-hud-right{justify-content:flex-end}
.naija-hud-group{display:flex;align-items:center;gap:8px;pointer-events:auto}
.naija-pill{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 12px;border-radius:999px;background:rgba(10,18,14,.66);border:1px solid rgba(255,255,255,.15);color:rgba(255,255,255,.95);font:600 12px/1 var(--naija-font);letter-spacing:.01em;backdrop-filter:blur(12px);font-variant-numeric:tabular-nums}
.naija-pill-dot{width:5px;height:5px;border-radius:50%;background:#10b981;flex:0 0 auto}
.naija-pill-accent{background:rgba(0,135,81,.92);border-color:rgba(255,255,255,.24);color:#fff}
.naija-radial{position:relative;display:inline-grid;place-items:center;width:38px;height:38px;border-radius:50%;background:rgba(10,18,14,.68);backdrop-filter:blur(12px);color:#fff;font:700 12px/1 var(--naija-font);font-variant-numeric:tabular-nums;user-select:none}
.naija-radial-svg{position:absolute;inset:0}
.naija-radial-num{position:relative;z-index:1}
.naija-skip-dock{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(22px,calc(env(safe-area-inset-bottom) + 18px));z-index:6;display:flex;align-items:center;gap:8px}
.naija-skip-btn,.naija-claim-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:42px;padding:0 16px;border:1px solid rgba(255,255,255,.26);border-radius:999px;background:rgba(10,18,14,.82);color:#fff;font-size:13px;font-weight:700;cursor:pointer;backdrop-filter:blur(14px);box-shadow:0 6px 20px rgba(0,0,0,.34);transition:transform .14s ease,background-color .14s ease,border-color .14s ease;font-variant-numeric:tabular-nums}
.naija-skip-btn:not([disabled]):hover{background:rgba(20,32,25,.94);border-color:rgba(255,255,255,.45);transform:translateY(-1px)}
.naija-claim-btn{background:#008751;border-color:rgba(255,255,255,.28);color:#fff}
.naija-claim-btn:hover{background:#009e5f;transform:translateY(-1px)}
.naija-skip-btn[disabled]{opacity:.86;cursor:default;border-color:rgba(255,255,255,.16);background:rgba(10,18,14,.68)}
.naija-close,.naija-play{z-index:6;min-width:44px;min-height:44px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(10,18,14,.72);color:#fff;cursor:pointer;backdrop-filter:blur(12px);box-shadow:0 4px 16px rgba(0,0,0,.28);transition:background-color .15s ease,transform .15s ease,opacity .15s ease}
.naija-close:hover{background:rgba(24,38,30,.92);transform:scale(1.03)}
.naija-close{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0}
.naija-close[disabled]{opacity:0;width:0;min-width:0;height:0;min-height:0;padding:0;border:0;overflow:hidden;pointer-events:none;box-shadow:none}
.naija-play{position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 22px;background:rgba(255,255,255,.95);color:#0c2216;border:0;font-size:14px;font-weight:700;box-shadow:0 10px 30px rgba(0,0,0,.4)}
.naija-companion-wrap{position:absolute;left:0;right:0;bottom:max(14px,calc(env(safe-area-inset-bottom) + 10px));z-index:5;width:100%;padding:0 max(14px,env(safe-area-inset-right)) 0 max(14px,env(safe-area-inset-left));pointer-events:none}
.naija-companion-bar{pointer-events:auto;position:relative;width:min(100%,480px);margin:0 auto;padding:8px 10px 8px 10px;display:flex;align-items:center;gap:10px;border-radius:14px;background:rgba(12,22,17,.78);border:1px solid rgba(255,255,255,.16);color:#fff;backdrop-filter:blur(16px);box-shadow:0 8px 28px rgba(0,0,0,.34);animation:naija-fade-in .2s cubic-bezier(.16,1,.3,1)}
.naija-companion-icon{flex:0 0 auto;width:38px;height:38px;border-radius:10px;object-fit:cover;background:rgba(255,255,255,.1)}
.naija-monogram{flex:0 0 auto;display:inline-grid;place-items:center;width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,var(--naija-accent,#008751),#064e3b);color:#fff;font:800 15px/1 var(--naija-font);letter-spacing:-.02em;border:1px solid rgba(255,255,255,.18);user-select:none}
.naija-companion-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.naija-companion-brand{margin:0;font-size:11px;font-weight:600;color:rgba(255,255,255,.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-title{margin:0;font-size:13.5px;font-weight:700;line-height:1.2;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-about{margin:0;font-size:11.5px;color:rgba(255,255,255,.74);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-companion-cta{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:38px;padding:0 15px;border:0;border-radius:999px;background:var(--naija-accent,#008751);color:var(--naija-accent-text,#fff);font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:filter .14s ease,transform .14s ease}
.naija-companion-cta:hover{filter:brightness(1.08);transform:translateY(-1px)}
.naija-progress-thin{position:absolute;left:0;right:0;bottom:0;z-index:7;height:3px;background:rgba(255,255,255,.2)}
.naija-progress-thin-fill{height:100%;width:0%;background:var(--naija-accent,#10b981);transition:width .12s linear}
.naija-progress-marker{position:absolute;top:-2px;bottom:-2px;width:2px;background:rgba(255,255,255,.75);border-radius:2px;pointer-events:none}
.naija-endcard-wrap{position:absolute;inset:0;z-index:6;width:100%;height:100%;display:grid;place-items:center;padding:max(60px,calc(env(safe-area-inset-top) + 48px)) max(16px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));overflow-y:auto;background:rgba(5,11,8,.42);backdrop-filter:blur(8px);animation:naija-fade-in .22s cubic-bezier(.16,1,.3,1)}
.naija-endcard{width:min(100%,400px);display:flex;flex-direction:column;gap:14px;padding:18px;border-radius:20px;background:var(--naija-surface,#fff);color:var(--naija-text,#0c2216);border:1px solid var(--naija-border,#d9e2d6);box-shadow:0 24px 60px rgba(0,0,0,.5)}
.naija-endcard-poster{position:relative;width:100%;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#072b1c;display:grid;place-items:center}
.naija-endcard-poster img{display:block;width:100%;height:100%;object-fit:cover}
.naija-endcard-head{display:flex;align-items:center;gap:12px}
.naija-endcard-icon{width:46px;height:46px;border-radius:12px;object-fit:cover;flex:0 0 auto;background:#e3f1e8}
.naija-endcard-monogram{width:46px;height:46px;border-radius:12px;font-size:18px}
.naija-endcard-title{margin:0;font-size:17px;font-weight:800;line-height:1.25;color:var(--naija-text,#0c2216)}
.naija-endcard-brand{margin:3px 0 0;font-size:12px;font-weight:600;color:var(--naija-muted,#4d6054)}
.naija-endcard-about{margin:0;font-size:13.5px;line-height:1.5;color:var(--naija-muted,#4d6054)}
.naija-endcard-actions{display:flex;flex-direction:column;gap:8px;margin-top:2px}
.naija-endcard-cta{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:46px;padding:0 18px;border:0;border-radius:12px;background:var(--naija-accent,#008751);color:var(--naija-accent-text,#fff);font-size:14px;font-weight:700;cursor:pointer;transition:filter .14s ease}
.naija-endcard-cta:hover{filter:brightness(1.07)}
.naija-endcard-done{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:42px;padding:0 18px;border:1px solid var(--naija-border,#d9e2d6);border-radius:12px;background:transparent;color:var(--naija-text,#0c2216);font-size:13px;font-weight:700;cursor:pointer}
.naija-audio{display:flex;flex-direction:column;gap:10px;width:min(100%,420px);margin-inline:auto;padding:12px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-ambient{display:flex;align-items:center;gap:10px;width:min(100%,420px);margin-inline:auto;padding:8px 10px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-thumb{flex:0 0 auto;width:42px;height:42px;border-radius:8px;overflow:hidden;position:relative;background:#072b1c;display:grid;place-items:center;color:#fff}
.naija-audio-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.naija-audio-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.naija-audio-title{font-size:13px;font-weight:700;color:var(--naija-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.naija-audio-artist{font-size:11px;color:var(--naija-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.naija-audio-row{display:flex;align-items:center;gap:10px}
.naija-audio-btn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;min-height:44px;border:0;border-radius:50%;background:var(--naija-accent);color:var(--naija-accent-text);cursor:pointer;padding:0;transition:transform .12s ease}
.naija-audio-btn:hover{transform:scale(1.04)}
.naija-audio-btn:focus-visible{outline:2px solid var(--naija-accent);outline-offset:2px}
.naija-audio-cta{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;min-height:34px;padding:0 12px;border:1px solid var(--naija-border);border-radius:999px;background:transparent;color:var(--naija-text);font-size:12px;font-weight:700;cursor:pointer}
.naija-audio-min{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:50%;background:transparent;color:var(--naija-muted);cursor:pointer;padding:0}
.naija-audio-min:hover{background:rgba(128,128,128,.12);color:var(--naija-text)}
.naija-audio-disc{display:inline-flex;align-items:center;gap:6px;height:42px;padding:0 12px 0 6px;border-radius:999px;border:1px solid var(--naija-border);background:var(--naija-surface);color:var(--naija-text);box-shadow:0 8px 24px rgba(0,0,0,.18);cursor:pointer;font:700 11px/1 var(--naija-font)}
.naija-eq{display:inline-flex;align-items:flex-end;gap:2px;height:12px}
.naija-eq span{width:2.5px;height:100%;border-radius:2px;background:var(--naija-accent);transform-origin:bottom;transform:scaleY(.35)}
.naija-eq-live span{animation:naija-eq .75s ease-in-out infinite}
.naija-eq-live span:nth-child(2){animation-delay:.18s}
.naija-eq-live span:nth-child(3){animation-delay:.34s}
.naija-progress{position:relative;flex:1 1 auto;height:6px;background:rgba(128,128,128,.2);border-radius:999px;overflow:hidden}
.naija-progress-fill{position:absolute;inset:0;width:0%;background:var(--naija-accent);transition:width .1s linear}
.naija-native{position:relative;display:flex;flex-direction:column;gap:10px;width:100%;padding:14px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-native-compact{flex-direction:row;align-items:center;gap:12px}
.naija-native-feed{flex-direction:row;align-items:stretch;gap:14px}
.naija-native-banner{flex-direction:row;align-items:center;gap:12px;padding:10px 14px}
.naija-native-tile{max-width:340px;margin-inline:auto}
.naija-native-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.naija-native-brand{display:flex;align-items:center;gap:8px;min-width:0}
.naija-native-icon{width:26px;height:26px;border-radius:6px;object-fit:cover;flex:0 0 auto}
.naija-native-monogram{width:26px;height:26px;border-radius:6px;font-size:12px}
.naija-native-brand-name{font-size:12px;font-weight:700;color:var(--naija-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-native-media{width:100%;aspect-ratio:16/9;border-radius:calc(max(var(--naija-radius) - 4px, 0px));overflow:hidden;background:rgba(128,128,128,.08)}
.naija-native-compact .naija-native-media{width:88px;height:88px;aspect-ratio:1/1;flex:0 0 auto}
.naija-native-feed .naija-native-media{width:180px;aspect-ratio:16/10;flex:0 0 auto}
.naija-native-banner .naija-native-media{width:52px;height:52px;aspect-ratio:1/1;flex:0 0 auto}
.naija-native-media img{display:block;width:100%;height:100%;object-fit:cover}
.naija-native-copy{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 auto}
.naija-native-title{margin:0;font-size:15px;font-weight:800;line-height:1.25;color:var(--naija-text)}
.naija-native-banner .naija-native-title{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.naija-native-body{margin:0;font-size:13px;line-height:1.45;color:var(--naija-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.naija-native-banner .naija-native-body{display:none}
.naija-native-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:2px}
.naija-native-cta{display:inline-flex;align-items:center;justify-content:center;gap:5px;align-self:flex-start;min-height:38px;padding:0 15px;border:0;border-radius:999px;background:var(--naija-accent);color:var(--naija-accent-text);font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:filter .14s ease}
.naija-native-cta:hover{filter:brightness(1.07)}
.naija-native-cta:focus-visible{outline:2px solid var(--naija-accent);outline-offset:2px}
@container (max-width:340px){.naija-native-feed,.naija-native-compact{flex-direction:column;align-items:stretch}.naija-native-feed .naija-native-media,.naija-native-compact .naija-native-media{width:100%;height:auto;aspect-ratio:16/9}}
.naija-test{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:100%;height:100%;padding:20px;background:linear-gradient(135deg,#072b1c,#008751);color:#fff;text-align:center}
.naija-test-title{font-weight:800;font-size:16px;margin:0}
.naija-test-sub{font-size:12px;opacity:.9;margin:0}
.naija-test-full{width:min(92%,520px);height:min(78%,400px);border-radius:16px;border:1px solid rgba(255,255,255,.16);box-shadow:0 20px 50px rgba(0,0,0,.4)}
.naija-test-strip{min-height:50px;padding:10px;border-radius:6px}
/* Variants share specificity with their base rules, so they must stay below them. */
.naija-companion-top{top:max(58px,calc(env(safe-area-inset-top) + 48px));bottom:auto}
.naija-companion-top .naija-companion-bar{margin-bottom:0}
.naija-companion-yt-left{left:max(16px,env(safe-area-inset-left));right:auto;bottom:max(20px,calc(env(safe-area-inset-bottom) + 16px));width:auto;max-width:min(390px,calc(100vw - 190px));padding:0}
.naija-companion-yt-left .naija-companion-bar{margin:0;width:100%}
.naija-companion-float-left{left:max(16px,env(safe-area-inset-left));right:auto;bottom:max(20px,calc(env(safe-area-inset-bottom) + 16px));width:min(360px,calc(100% - 32px));padding:0}
.naija-companion-float-right{right:max(16px,env(safe-area-inset-right));left:auto;bottom:max(20px,calc(env(safe-area-inset-bottom) + 16px));width:min(360px,calc(100% - 32px));padding:0}
.naija-companion-float-left .naija-companion-bar,.naija-companion-float-right .naija-companion-bar{margin:0;width:100%}
.naija-endcard-bottom-sheet{align-items:end;padding-bottom:max(16px,env(safe-area-inset-bottom))}
.naija-endcard-bottom-sheet .naija-endcard{width:min(100%,520px);border-radius:20px 20px 14px 14px}
.naija-endcard-top-sheet{align-items:start;padding-top:max(68px,calc(env(safe-area-inset-top) + 54px))}
.naija-endcard-top-sheet .naija-endcard{width:min(100%,520px)}
.naija-companion-themed{background:var(--naija-surface,#fff);border-color:var(--naija-border,#d9e2d6);color:var(--naija-text,#0c2216);border-radius:var(--naija-radius,14px);backdrop-filter:none;box-shadow:0 12px 32px rgba(0,0,0,.32)}
.naija-companion-themed .naija-companion-brand,.naija-companion-themed .naija-companion-about{color:var(--naija-muted,#4d6054)}
.naija-companion-themed .naija-companion-title{color:var(--naija-text,#0c2216)}
.naija-companion-card{flex-direction:column;align-items:stretch;gap:10px;padding:14px;width:min(100%,360px)}
.naija-companion-card-head{display:flex;align-items:center;gap:10px;min-width:0}
.naija-companion-card .naija-companion-about{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.4}
.naija-companion-card .naija-companion-cta{width:100%}
.naija-companion-pill{width:fit-content;max-width:min(100%,460px);border-radius:999px;padding:5px 7px 5px 8px;gap:9px}
.naija-companion-pill .naija-companion-icon,.naija-companion-pill .naija-monogram{width:30px;height:30px;border-radius:999px;font-size:13px}
.naija-companion-pill .naija-companion-about{display:none}
.naija-companion-pill .naija-companion-cta{min-height:32px;border-radius:999px;padding:0 13px;font-size:12px}
.naija-audio-pill{display:inline-flex;align-items:center;gap:10px;max-width:100%;padding:6px 12px 6px 6px;border:1px solid var(--naija-border);border-radius:999px;background:var(--naija-surface);color:var(--naija-text);box-shadow:0 8px 24px rgba(0,0,0,.18)}
.naija-audio-pill .naija-audio-thumb{width:36px;height:36px;border-radius:999px}
.naija-audio-strip{display:flex;align-items:center;gap:10px;width:100%;padding:8px 12px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-split{display:flex;flex-direction:row;align-items:center;gap:12px;width:100%;padding:10px;border:1px solid var(--naija-border);border-radius:var(--naija-radius);background:var(--naija-surface);color:var(--naija-text)}
.naija-audio-split-media{flex:0 0 120px;min-width:0}
.naija-audio-split-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:8px}
.naija-audio-reverse{flex-direction:row-reverse}
.naija-audio-col-reverse{flex-direction:column-reverse}
.naija-hud-bottom~.naija-companion-wrap:not(.naija-companion-top){bottom:max(64px,calc(env(safe-area-inset-bottom) + 56px))}
.naija-hud-bottom~.naija-endcard-wrap{padding-bottom:max(76px,calc(env(safe-area-inset-bottom) + 64px))}
@media (max-width:640px){.naija-companion-yt-left{left:0;right:0;max-width:100%;padding:0 max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left))}.naija-skip-dock{bottom:max(82px,calc(env(safe-area-inset-bottom) + 76px))}}
@media (max-width:560px){.naija-audio-split{flex-direction:column}.naija-audio-split-media{flex:0 0 auto;width:100%}}
@media (max-width:480px){.naija-companion-bar{gap:8px;padding:7px 9px}.naija-companion-about{display:none}.naija-companion-cta{padding:0 12px;font-size:12px}}
@media (prefers-reduced-motion:reduce){.naija-progress-fill,.naija-progress-thin-fill,.naija-companion-bar,.naija-endcard-wrap,.naija-skeleton,.naija-eq-live span{transition:none;animation:none}}
`;

export type DisplayKind = 'inline' | 'overlay' | 'docked' | 'anchor' | 'rail';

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

/** Applies fixed viewport positioning for GPT-style anchors, desktop side rails, and Unity 7-point HUD banners. */
export function applyBannerViewportPosition(
  host: HTMLElement,
  position: Exclude<BannerPosition, 'inline'>,
  offset?: { x?: number; y?: number },
): void {
  const x = Math.max(0, Math.round(offset?.x ?? 12));
  const y = Math.max(0, Math.round(offset?.y ?? 12));
  host.dataset.bannerPosition = position;

  if (position === 'top-anchor') {
    host.style.top = '0';
    host.style.left = '0';
    host.style.right = '0';
    return;
  }
  if (position === 'bottom-anchor') {
    host.style.bottom = '0';
    host.style.left = '0';
    host.style.right = '0';
    return;
  }
  if (position === 'left-rail') {
    host.style.left = `max(${x}px, env(safe-area-inset-left))`;
    return;
  }
  if (position === 'right-rail') {
    host.style.right = `max(${x}px, env(safe-area-inset-right))`;
    return;
  }

  // Unity / AdMob 6-point HUD anchors
  if (position.startsWith('top-')) {
    host.style.top = `max(${y}px, env(safe-area-inset-top))`;
  } else {
    host.style.bottom = `max(${y}px, env(safe-area-inset-bottom))`;
  }

  if (position.endsWith('-left')) {
    host.style.left = `max(${x}px, env(safe-area-inset-left))`;
  } else if (position.endsWith('-right')) {
    host.style.right = `max(${x}px, env(safe-area-inset-right))`;
  } else {
    host.style.left = '50%';
    host.style.transform = 'translateX(-50%)';
  }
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

/** Viewport width in CSS pixels for out-of-page anchored banners. */
export function viewportWidthDp(): number | undefined {
  if (typeof window === 'undefined') return undefined;
  return clampDimension(window.visualViewport?.width ?? window.innerWidth);
}

/** Google-style large anchored ceiling: 20% of visible height, max 150 CSS px. */
export function anchoredMaxHeightDp(): number | undefined {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  return clampDimension(Math.min(150, Math.floor(viewportHeight * 0.2)));
}

export function slotHeightDp(layout?: BannerLayout, container?: HTMLElement | null, override?: number): number | undefined {
  if (override !== undefined) return clampDimension(override);
  if (layout === 'anchored') return anchoredMaxHeightDp();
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
  // With noopener, window.open() returns null even on success, so the result
  // cannot signal a blocked popup. Never fall back to navigating the host page.
  window.open(url, '_blank', 'noopener,noreferrer');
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
