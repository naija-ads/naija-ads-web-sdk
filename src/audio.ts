/**
 * Audio / Song Ad player with card and ambient (in-game radio) modes,
 * track metadata, volume/ducking controls, and quartile telemetry (ADR 0019, ADR 0026).
 */
import type { AdDeps } from './base';
import { BaseAd } from './base';
import { NaijaAdsError } from './errors';
import { createSurface, el, parseSize, waitForPaint } from './render';
import type { AdTheme } from './theme';
import type { AudioPlaybackMode, TrackInfo } from './types';

export interface AudioOptions {
  container?: HTMLElement;
  /** 'card' (default inline player + full companion) or 'ambient' (compact now-playing pill for games/music apps). */
  playbackMode?: AudioPlaybackMode;
  /** Initial volume 0..1. Default 1. */
  volume?: number;
  /** Start muted. Default false. */
  muted?: boolean;
  /** Design-token theme matching the host app (ADR 0027 Tier 1). */
  theme?: AdTheme;
  testAudioDurationMs?: number;
}

const DEFAULT_TEST_DURATION_MS = 5000;
const MIN_TEST_DURATION_MS = 10;
const MAX_TEST_DURATION_MS = 60_000;
const TICK_MS = 50;

export class AudioAd extends BaseAd {
  private readonly testAudioDurationMs: number;
  private readonly playbackMode: AudioPlaybackMode;
  private readonly theme?: AdTheme;
  private baseVolume: number;
  private duckFactor = 1;
  private muted: boolean;
  private host: HTMLElement | null = null;
  private audio: HTMLAudioElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedSent = false;
  private q1Sent = false;
  private q2Sent = false;
  private q3Sent = false;
  private completedSent = false;
  private shown = false;

  constructor(deps: AdDeps, placementId: string, options: AudioOptions = {}) {
    super(deps, placementId);
    const configured = options.testAudioDurationMs ?? DEFAULT_TEST_DURATION_MS;
    const requested = Number.isFinite(configured) ? configured : DEFAULT_TEST_DURATION_MS;
    this.testAudioDurationMs = Math.min(MAX_TEST_DURATION_MS, Math.max(MIN_TEST_DURATION_MS, requested));
    this.playbackMode = options.playbackMode === 'ambient' ? 'ambient' : 'card';
    this.theme = options.theme;
    const vol = options.volume ?? 1;
    this.baseVolume = Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : 1;
    this.muted = options.muted === true;
  }

  /** Optional song/track metadata returned by the server (ADR 0026). */
  get track(): TrackInfo | undefined {
    return this.creative?.track;
  }

  /** Programmatically start playback (must be called inside a user gesture on mobile browsers). */
  async play(): Promise<void> {
    if (this.destroyed || !this.audio) return;
    try {
      await this.audio.play();
    } catch (cause) {
      const err = new NaijaAdsError('creative_failed', 'Sponsored audio could not start.', { cause });
      this.emit('error', err);
      throw err;
    }
  }

  pause(): void {
    this.audio?.pause();
  }

  /** Sets base playback volume (0..1), preserving any active ducking ratio. */
  setVolume(level: number): void {
    if (!Number.isFinite(level)) return;
    this.baseVolume = Math.min(1, Math.max(0, level));
    this.applyVolume();
  }

  /** Lowers audio volume temporarily (e.g., during game SFX or dialogue). */
  duck(factor = 0.25): void {
    if (!Number.isFinite(factor)) return;
    this.duckFactor = Math.min(1, Math.max(0, factor));
    this.applyVolume();
  }

  /** Restores audio volume after duck(). */
  unduck(): void {
    this.duckFactor = 1;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.audio) return;
    this.audio.muted = this.muted;
    this.audio.volume = Math.min(1, Math.max(0, this.baseVolume * this.duckFactor));
    this.viewabilityStateChanged();
  }

  private reportQuartiles(progressPercent: number): void {
    if (progressPercent >= 25 && !this.q1Sent) {
      this.q1Sent = true;
      void this.sendOrderedEvent('audio_q1');
      this.emit('quartile', { quartile: 25 });
    }
    if (progressPercent >= 50 && !this.q2Sent) {
      this.q2Sent = true;
      void this.sendOrderedEvent('audio_q2');
      this.emit('quartile', { quartile: 50 });
    }
    if (progressPercent >= 75 && !this.q3Sent) {
      this.q3Sent = true;
      void this.sendOrderedEvent('audio_q3');
      this.emit('quartile', { quartile: 75 });
    }
  }

  async show(container: HTMLElement): Promise<void> {
    if (this.destroyed) throw new NaijaAdsError('destroyed', 'This audio ad was destroyed. Load a new one.');
    this.assertFresh();
    if (this.shown) throw new NaijaAdsError('invalid_config', 'This audio response was already shown. Load a new one.');
    this.shown = true;

    const surface = createSurface('inline', 'audio', this.theme);
    try {
      const built = this.playbackMode === 'ambient' ? this.buildAmbientShell() : this.buildCardShell();
      surface.root.appendChild(built.node);
      this.host?.remove();
      this.host = surface.host;
      container.appendChild(surface.host);
      await waitForPaint(built.paintTarget);
      await this.sendImpression();
      this.startViewability(
        surface.host,
        'image',
        undefined,
        () => (this.audio ? !this.audio.paused && !this.audio.muted && this.audio.volume > 0 : false),
      );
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
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.audio?.pause();
    this.audio = null;
    this.host?.remove();
    this.host = null;
    this.onDestroy?.();
  }

  private buildCardShell(): { node: HTMLElement; paintTarget: HTMLElement } {
    const card = el('div', 'naija-audio');
    card.setAttribute('aria-label', this.test ? 'Test sponsored audio' : 'Sponsored audio');
    const companion = this.buildCompanion();
    card.appendChild(companion.node);
    const meta = this.buildTrackMeta();
    if (meta) card.appendChild(meta);
    card.appendChild(this.test ? this.buildTestControls() : this.buildLiveControls());
    return { node: card, paintTarget: companion.paintTarget };
  }

  private buildAmbientShell(): { node: HTMLElement; paintTarget: HTMLElement } {
    const bar = el('div', 'naija-audio-ambient');
    bar.setAttribute('aria-label', this.test ? 'Test sponsored radio track' : 'Sponsored audio track');

    const thumb = el('div', 'naija-audio-thumb');
    let paintTarget: HTMLElement;
    if (this.test) {
      const t = el('div', 'naija-test');
      t.textContent = '♪';
      thumb.appendChild(t);
      paintTarget = t;
    } else {
      if (!this.creative || this.creative.kind !== 'audio' || !this.creative.companionUrl) {
        throw new NaijaAdsError('unknown_error', 'Live audio fill did not include audio and its required companion banner.');
      }
      const img = document.createElement('img');
      img.src = this.creative.companionUrl;
      img.alt = this.track?.title ? `${this.track.title} cover` : 'Sponsored';
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      thumb.appendChild(img);
      paintTarget = img;
    }

    const meta = el('div', 'naija-audio-meta');
    const title = el('p', 'naija-audio-title');
    title.textContent = this.track?.title ?? (this.test ? 'Test Sponsored Track' : 'Sponsored Audio');
    const sub = el('p', 'naija-audio-artist');
    const artist = this.track?.artist ?? 'Naija Ads';
    sub.textContent = `${artist} · ${this.test ? 'Test ad' : 'Sponsored'}`;
    meta.append(title, sub);

    const controls = this.test ? this.buildTestControls(true) : this.buildLiveControls(true);
    bar.append(thumb, meta, controls);

    if (this.test || this.clickUrl) {
      const cta = el('button', 'naija-audio-cta');
      cta.type = 'button';
      cta.textContent = 'Listen';
      cta.setAttribute('aria-label', this.test ? 'Open test sponsored link' : 'Open sponsored track link');
      cta.addEventListener('click', () => this.handleClick());
      bar.appendChild(cta);
    }
    return { node: bar, paintTarget };
  }

  private buildTrackMeta(): HTMLElement | null {
    const track = this.track;
    if (!track?.title && !track?.artist) return null;
    const box = el('div', 'naija-audio-meta');
    const title = el('p', 'naija-audio-title');
    title.textContent = track.title ?? 'Sponsored Audio';
    const artist = el('p', 'naija-audio-artist');
    const tags = [track.artist, track.genre].filter(Boolean).join(' · ');
    artist.textContent = tags || 'Sponsored track';
    box.append(title, artist);
    return box;
  }

  private buildCompanion(): { node: HTMLElement; paintTarget: HTMLElement } {
    if (this.test) {
      const click = el('button', 'naija-click naija-test naija-test-strip');
      click.type = 'button';
      click.setAttribute('aria-label', 'Test sponsored link');
      const label = el('p', 'naija-test-sub');
      label.textContent = 'Test companion banner · Naija Ads';
      click.appendChild(label);
      click.addEventListener('click', () => this.handleClick());
      return { node: click, paintTarget: click };
    }
    if (!this.creative || this.creative.kind !== 'audio' || !this.creative.companionUrl) {
      throw new NaijaAdsError('unknown_error', 'Live audio fill did not include audio and its required companion banner.');
    }
    const dims = parseSize(this.creative.companionSize ?? null);
    if (!dims) throw new NaijaAdsError('unknown_error', 'Audio companion did not include a valid logical size.');

    const frame = el('div', 'naija-frame');
    frame.style.width = `${dims.width}px`;
    frame.style.aspectRatio = `${dims.width} / ${dims.height}`;
    const img = document.createElement('img');
    img.className = 'naija-companion';
    img.src = this.creative.companionUrl;
    img.alt = 'Sponsored';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    if (this.clickUrl) {
      const click = el('button', 'naija-click');
      click.type = 'button';
      click.setAttribute('aria-label', 'Open sponsored link');
      click.appendChild(img);
      click.addEventListener('click', () => this.handleClick());
      frame.appendChild(click);
    } else {
      frame.appendChild(img);
    }
    const badge = el('span', 'naija-badge');
    badge.textContent = 'Sponsored';
    frame.appendChild(badge);
    return { node: frame, paintTarget: img };
  }

  private buildLiveControls(compact = false): HTMLElement {
    if (!this.creative) throw new NaijaAdsError('unknown_error', 'Live fill did not include a creative.');
    const row = el('div', 'naija-audio-row');
    const button = el('button', 'naija-audio-btn');
    button.type = 'button';
    button.setAttribute('aria-label', 'Play sponsored audio');
    button.textContent = '▶';

    const audio = document.createElement('audio');
    audio.src = this.creative.url;
    audio.preload = 'metadata';
    audio.style.display = 'none';
    this.audio = audio;
    this.applyVolume();

    const bar = el('div', 'naija-progress');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Sponsored audio progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', '0');
    const fill = el('div', 'naija-progress-fill');
    bar.appendChild(fill);

    const durationMs = this.creative.durationMs ?? 0;
    audio.addEventListener('playing', () => {
      button.textContent = '⏸';
      button.setAttribute('aria-label', 'Pause sponsored audio');
      this.viewabilityStateChanged();
      if (this.startedSent) return;
      this.startedSent = true;
      void this.sendOrderedEvent('audio_started');
    });
    audio.addEventListener('pause', () => {
      button.textContent = '▶';
      button.setAttribute('aria-label', 'Play sponsored audio');
      this.viewabilityStateChanged();
    });
    audio.addEventListener('ended', () => {
      button.textContent = '▶';
      button.setAttribute('aria-label', 'Play sponsored audio');
      fill.style.width = '100%';
      bar.setAttribute('aria-valuenow', '100');
      this.reportQuartiles(100);
      this.viewabilityStateChanged();
      if (this.completedSent) return;
      this.completedSent = true;
      void this.sendOrderedEvent('audio_completed');
      this.emit('completed');
    });
    audio.addEventListener('timeupdate', () => {
      const denom = durationMs > 0 ? durationMs : Number.isFinite(audio.duration) ? audio.duration * 1000 : 0;
      if (denom <= 0) return;
      const progress = Math.min(100, (audio.currentTime * 1000 / denom) * 100);
      fill.style.width = `${progress}%`;
      bar.setAttribute('aria-valuenow', `${Math.round(progress)}`);
      this.reportQuartiles(progress);
    });
    audio.addEventListener('error', () => this.emit('error', new NaijaAdsError('creative_failed', 'Sponsored audio failed to load or play.')));
    button.addEventListener('click', () => {
      if (audio.paused) {
        void audio.play().catch((cause: unknown) => {
          this.emit('error', new NaijaAdsError('creative_failed', 'Sponsored audio could not start.', { cause }));
        });
      } else audio.pause();
    });
    if (compact) {
      row.append(button, audio);
    } else {
      row.append(button, bar, audio);
    }
    return row;
  }

  private buildTestControls(compact = false): HTMLElement {
    const row = el('div', 'naija-audio-row');
    const button = el('button', 'naija-audio-btn');
    button.type = 'button';
    button.setAttribute('aria-label', 'Play test ad');
    button.textContent = '▶';
    const bar = el('div', 'naija-progress');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Test audio progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', '0');
    const fill = el('div', 'naija-progress-fill');
    bar.appendChild(fill);

    let playing = false;
    let elapsed = 0;
    button.addEventListener('click', () => {
      if (playing) {
        playing = false;
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
        button.textContent = '▶';
        button.setAttribute('aria-label', 'Play test ad');
        return;
      }
      playing = true;
      button.textContent = '⏸';
      button.setAttribute('aria-label', 'Pause test ad');
      if (!this.startedSent) {
        this.startedSent = true;
        void this.sendOrderedEvent('audio_started');
      }
      if (this.timer !== null) return;
      this.timer = setInterval(() => {
        elapsed += TICK_MS;
        const progress = Math.min(100, (elapsed / this.testAudioDurationMs) * 100);
        fill.style.width = `${progress}%`;
        bar.setAttribute('aria-valuenow', `${Math.round(progress)}`);
        this.reportQuartiles(progress);
        if (elapsed >= this.testAudioDurationMs) {
          playing = false;
          if (this.timer !== null) clearInterval(this.timer);
          this.timer = null;
          button.textContent = '▶';
          button.setAttribute('aria-label', 'Play test ad');
          if (!this.completedSent) {
            this.completedSent = true;
            void this.sendOrderedEvent('audio_completed');
            this.emit('completed');
          }
        }
      }, TICK_MS);
    });
    if (compact) {
      row.append(button);
    } else {
      row.append(button, bar);
    }
    return row;
  }
}
