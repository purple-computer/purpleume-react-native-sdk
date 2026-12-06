import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { RTCView } from 'react-native-webrtc';
import type { Track } from '../js/src/api.js';
import { mirrorsByDefault } from './mirror.js';
import type { Cover, RenderTarget, TargetLayout } from './render.js';

/** Props of {@link VideoView}. */
export interface VideoViewProps {
  /** The video track to show (`publication.track`, or a local camera's track). Nothing is shown while `undefined`. */
  track: Track | undefined;
  style?: StyleProp<ViewStyle>;
  /** How the video fills the view. Default `cover`. */
  objectFit?: 'contain' | 'cover';
  /**
   * Mirror the picture. Default: mirrored for the local participant's own
   * camera, except the back camera (`facingMode: 'environment'`). Screen
   * shares and remote video are not mirrored.
   */
  mirror?: boolean;
  /**
   * Whether the application shows this view (for example from a FlatList's
   * `onViewableItemsChanged`). Adaptive stream receives the lowest quality for
   * views that are not shown. Default `true`.
   */
  visible?: boolean;
  /** Stacking order among RTCViews (react-native-webrtc `zOrder`). */
  zOrder?: number;
  /**
   * What to draw over the video while moderation covers it. Default: an
   * opaque black cover for both `blur` and `placeholder` (React Native
   * cannot blur a video view).
   */
  renderCover?: (cover: Exclude<Cover, 'none'>) => ReactNode;
}

interface Shown {
  url: string | undefined;
  local: boolean;
  cover: Cover;
}

/** The render target of one mounted view (render.ts). */
function makeTarget(update: (change: (s: Shown) => Shown) => void): RenderTarget & {
  setLayout(next: Partial<TargetLayout>): void;
} {
  const layout: TargetLayout = { height: undefined, visible: true };
  const listeners = new Set<() => void>();
  return {
    kind: 'video',
    layout,
    setStream(stream, local) {
      const url = stream?.toURL();
      update((s) => ({ ...s, url, local: local ?? s.local }));
    },
    setCover(cover) {
      update((s) => (s.cover === cover ? s : { ...s, cover }));
    },
    onLayout(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setLayout(next) {
      let changed = false;
      if (next.height !== undefined && next.height !== layout.height) {
        layout.height = next.height;
        changed = true;
      }
      if (next.visible !== undefined && next.visible !== layout.visible) {
        layout.visible = next.visible;
        changed = true;
      }
      if (changed) for (const l of [...listeners]) l();
    },
  };
}

/** Shows a video track, with the moderation cover the room asks for. */
export function VideoView(props: VideoViewProps): ReactElement {
  const { track, style, objectFit = 'cover', mirror, visible = true, zOrder, renderCover } = props;
  const [shown, setShown] = useState<Shown>({ url: undefined, local: false, cover: 'none' });
  const target = useMemo(() => makeTarget(setShown), []);

  useEffect(() => {
    target.setLayout({ visible });
  }, [target, visible]);

  useEffect(() => {
    if (!track) return undefined;
    // The track renders into the target through render.ts; the public type
    // speaks of browser elements.
    const t = track as unknown as { attach(el: RenderTarget): unknown; detach(el: RenderTarget): unknown };
    t.attach(target);
    return () => {
      t.detach(target);
    };
  }, [track, target]);

  const onLayout = (e: LayoutChangeEvent): void => target.setLayout({ height: e.nativeEvent.layout.height });
  const covered = shown.cover !== 'none';
  return (
    <View style={[styles.root, style]} onLayout={onLayout}>
      {shown.url !== undefined && !covered ? (
        <RTCView
          streamURL={shown.url}
          objectFit={objectFit}
          mirror={mirror ?? mirrorsByDefault(track, shown.local)}
          style={StyleSheet.absoluteFill}
          {...(zOrder !== undefined ? { zOrder } : {})}
        />
      ) : null}
      {covered ? (renderCover ? renderCover(shown.cover as Exclude<Cover, 'none'>) : <View style={styles.cover} />) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', backgroundColor: '#000' },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' },
});
