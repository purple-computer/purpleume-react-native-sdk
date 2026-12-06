import type { TrackSource } from '../js/src/api.js';

/**
 * Whether {@link VideoView} mirrors a track when the app does not say: only
 * the local participant's own camera, and not while it is the back camera
 * (what the room's React `VideoTrack` does too). Screen shares and remote
 * video are never mirrored.
 */
export function mirrorsByDefault(
  track: { readonly source: TrackSource; readonly mediaStreamTrack: { getSettings?(): { facingMode?: string } } } | undefined,
  local: boolean,
): boolean {
  if (!track || !local || track.source !== 'camera') return false;
  try {
    return track.mediaStreamTrack.getSettings?.().facingMode !== 'environment';
  } catch {
    return true;
  }
}
