/**
 * React Native implementation of `sdk/js/src/render.ts`: the build puts this
 * module in place of the browser one, so it exports the same names. A render
 * target is not an element but the controller of one mounted `VideoView`
 * (VideoView.tsx), which renders the stream with react-native-webrtc's
 * `RTCView` and draws the moderation cover itself.
 */
import { MediaStream } from 'react-native-webrtc';

/** What the SDK puts over a track's view. */
export type Cover = 'none' | 'blur' | 'placeholder';

/** Kept for the shared code; there are no CSS filters in React Native. */
export const BLUR_FILTER = 'blur(24px)';
export const PLACEHOLDER_FILTER = 'brightness(0)';

/** Adaptive stream's view of a target (adaptive.ts). */
export interface TargetLayout {
  /** Shown height in density-independent pixels; `undefined` until laid out. */
  height: number | undefined;
  /** The application says the view is on screen (`VideoView` prop `visible`). */
  visible: boolean;
}

/** A mounted `VideoView` (or, for audio, nothing that shows). */
export interface RenderTarget {
  readonly kind: 'audio' | 'video';
  /**
   * The stream to show; `undefined` shows nothing. `local` (a self-view) is
   * given when the track is bound and left out when only the stream changes.
   */
  setStream(stream: { toURL(): string } | undefined, local?: boolean): void;
  setCover(cover: Cover): void;
  /** For adaptive stream. */
  readonly layout: TargetLayout;
  /** Called on every change of {@link layout}; returns the unsubscribe function. */
  onLayout(listener: () => void): () => void;
}

/**
 * A target that shows nothing. React Native plays received audio by itself,
 * so `track.attach()` of an audio track needs no view; for video, render a
 * `VideoView` instead.
 */
export function createTarget(kind: 'audio' | 'video'): RenderTarget {
  return {
    kind,
    setStream: () => undefined,
    setCover: () => undefined,
    layout: { height: undefined, visible: kind === 'video' },
    onLayout: () => () => undefined,
  };
}

/**
 * The stream each target shows. react-native-webrtc keeps a native stream for
 * every `new MediaStream` until `release()`: the one a target stops showing
 * is released (without its tracks, which the SDK owns), so attaching again
 * and capturing again do not pile streams up.
 */
const shownStreams = new WeakMap<RenderTarget, MediaStream>();

function show(el: RenderTarget, media: MediaStreamTrack | undefined, local?: boolean): void {
  const old = shownStreams.get(el);
  const stream = media ? new MediaStream([media as never]) : undefined;
  if (stream) shownStreams.set(el, stream);
  else shownStreams.delete(el);
  el.setStream(stream, local);
  releaseStream(old);
}

function releaseStream(stream: MediaStream | undefined): void {
  if (!stream) return;
  try {
    (stream as unknown as { release?(releaseTracks?: boolean): void }).release?.(false);
  } catch {
    // Already released: nothing is left to free.
  }
}

/** Show `media` in `el`. */
export function bindMedia(el: RenderTarget, media: MediaStreamTrack, local: boolean): void {
  show(el, media, local);
}

/** Stop showing `media` in `el`. */
export function unbindMedia(el: RenderTarget, _media: MediaStreamTrack): void {
  show(el, undefined);
}

/** Show `next` in `el` in place of `old`. */
export function swapMedia(el: RenderTarget, _old: MediaStreamTrack, next: MediaStreamTrack): void {
  show(el, next);
}

/** React Native has no autoplay policy: playback starts by itself and is never blocked. */
export function startPlayback(_el: RenderTarget, _blocked: (error: unknown) => void): void {}

/** Show `cover` over `el`. */
export function paint(el: RenderTarget, cover: Cover, _saved: Map<RenderTarget, string>): void {
  el.setCover(cover);
}

/** Take the cover off `el`. */
export function unpaint(el: RenderTarget, _saved: Map<RenderTarget, string>): void {
  el.setCover('none');
}
