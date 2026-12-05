/**
 * React Native implementation of `sdk/js/src/adaptive.ts`: the build puts
 * this module in place of the browser one. The browser version observes
 * elements; here each `VideoView` reports its own height (`onLayout`) and
 * whether the application shows it (prop `visible`), through its render
 * target (render.ts). The decision is the same as in the browser.
 */
import { PixelRatio } from 'react-native';
import type { AdaptiveStreamOptions, VideoQuality } from '../js/src/api.js';
import type { RenderTarget } from './render.js';

/** What the observed views of one track call for. */
export interface AdaptiveState {
  visible: boolean;
  quality: VideoQuality;
}

const positive = (v: number | undefined, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

/** Observes views grouped by key `K` (a publication) and reports per key. */
export class AdaptiveStream<K> {
  /** Every VideoView reports its layout, so adaptive stream always works. */
  static supported(): boolean {
    return true;
  }

  private readonly lowMax: number;
  private readonly mediumMax: number;
  private readonly pixelRatio: number;
  private readonly debounceMs: number;
  private readonly watched = new Map<RenderTarget, { key: K; off: () => void }>();
  private readonly dirty = new Set<K>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    options: AdaptiveStreamOptions,
    private readonly report: (key: K, state: AdaptiveState | undefined) => void,
  ) {
    this.lowMax = positive(options.lowMaxHeight, 240);
    this.mediumMax = Math.max(positive(options.mediumMaxHeight, 480), this.lowMax);
    this.pixelRatio = positive(options.pixelRatio, positive(PixelRatio.get(), 1));
    this.debounceMs = typeof options.debounceMs === 'number' && options.debounceMs >= 0 ? options.debounceMs : 200;
  }

  /** Start watching `target` on behalf of `key`. */
  observe(key: K, target: RenderTarget): void {
    if (this.stopped || this.watched.has(target) || typeof target.onLayout !== 'function') return;
    const off = target.onLayout(() => this.touch(key));
    this.watched.set(target, { key, off });
    this.touch(key);
  }

  /** Stop watching `target`. */
  unobserve(target: RenderTarget): void {
    const w = this.watched.get(target);
    if (!w) return;
    this.watched.delete(target);
    w.off();
    this.touch(w.key);
  }

  /** Stop everything. Nothing is reported afterwards. */
  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    for (const w of this.watched.values()) w.off();
    this.watched.clear();
    this.dirty.clear();
  }

  private touch(key: K): void {
    if (this.stopped) return;
    this.dirty.add(key);
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const keys = [...this.dirty];
      this.dirty.clear();
      for (const k of keys) this.report(k, this.stateOf(k));
    }, this.debounceMs);
  }

  private stateOf(key: K): AdaptiveState | undefined {
    let any = false;
    let visible = false;
    let tallest: number | undefined = 0;
    for (const [target, w] of this.watched) {
      if (w.key !== key) continue;
      any = true;
      if (!target.layout.visible) continue;
      visible = true;
      // One visible view of unknown size is enough to ask for everything.
      const h = target.layout.height;
      if (h === undefined) tallest = undefined;
      else if (tallest !== undefined) tallest = Math.max(tallest, h);
    }
    if (!any) return undefined;
    if (!visible) return { visible: false, quality: 'low' };
    if (tallest === undefined) return { visible: true, quality: 'auto' };
    const physical = tallest * this.pixelRatio;
    return { visible: true, quality: physical <= this.lowMax ? 'low' : physical <= this.mediumMax ? 'medium' : 'auto' };
  }
}
