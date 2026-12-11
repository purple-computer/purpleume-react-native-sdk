# purpleUMe SDK for React Native

Client SDK for [purpleUMe](https://purpleume.com), real-time video with built-in video moderation,
for React Native apps on Android and iOS.

The room API is the one of the Web SDK (`@purpleume/rtc`): `Room.connect(token)`, participants,
publications, events and errors have the same names and behave the same. What differs is how video
is shown (`<VideoView>` instead of `<video>` elements) and the setup of the native WebRTC module.

> Preview release (`0.1.0-beta.3`). Screen sharing is not available yet.

## Requirements

- React Native 0.76 or later (the New Architecture).
- [`react-native-webrtc`](https://github.com/react-native-webrtc/react-native-webrtc) 124 or later,
  installed in the app (it is a native module). Tested versions: 155.0.1. npm also accepts later
  major versions (the peer range has no upper bound); a version joins this list once it has been
  tested, so pin `react-native-webrtc` to a tested version in the app.
- Expo: a [development build](https://docs.expo.dev/develop/development-builds/introduction/) with
  the `@config-plugins/react-native-webrtc` config plugin. Expo Go cannot load WebRTC.

## Install

```sh
npm install @purpleume/react-native react-native-webrtc
cd ios && pod install
```

Camera and microphone permissions are the app's:

- Android: `CAMERA`, `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` in `AndroidManifest.xml`, requested
  at run time before publishing, and `ACCESS_NETWORK_STATE`, which needs no request at run time.
  Without `ACCESS_NETWORK_STATE`, react-native-webrtc stops the app when a call starts.
- iOS: `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` in `Info.plist`.

## Join a room and show video

Mint the connection token on your server with a server SDK, as for the Web SDK.

```tsx
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Room, VideoView, type Track } from '@purpleume/react-native';

export function Call({ token }: { token: string }) {
  const [self, setSelf] = useState<Track>();
  const [others, setOthers] = useState<Track[]>([]);

  useEffect(() => {
    let room: Room | undefined;
    const refresh = () => {
      if (!room) return;
      const tracks: Track[] = [];
      for (const p of room.remoteParticipants.values()) {
        for (const pub of p.publications.values()) if (pub.kind === 'video' && pub.track) tracks.push(pub.track);
      }
      setOthers(tracks);
    };
    (async () => {
      room = await Room.connect(token, { adaptiveStream: true });
      room.on('trackSubscribed', refresh);
      room.on('trackUnsubscribed', refresh);
      const cam = await room.localParticipant.publishCamera();
      await room.localParticipant.publishMicrophone();
      setSelf(cam.track);
      refresh();
    })();
    return () => {
      void room?.disconnect();
    };
  }, [token]);

  return (
    <View style={{ flex: 1 }}>
      <VideoView track={self} style={{ width: 120, height: 160 }} />
      {others.map((t) => (
        <VideoView key={t.sid} track={t} style={{ flex: 1 }} />
      ))}
    </View>
  );
}
```

Received audio plays by itself; there is nothing to render for it.

### `VideoView`

| Prop | Default | |
| --- | --- | --- |
| `track` | | The video track to show. Nothing is shown while `undefined`. |
| `style` | | Size and position, like any view. |
| `objectFit` | `cover` | `contain` or `cover`. |
| `mirror` | mirrored for your own front camera | Mirror the picture. The back camera, screen shares and remote video are not mirrored. |
| `visible` | `true` | Whether you show the view (for example from a `FlatList`'s `onViewableItemsChanged`). With `adaptiveStream`, a view that is not shown receives the lowest quality. |
| `zOrder` | | Stacking order among video views. |
| `renderCover` | opaque black | What to draw while moderation covers the track (`blur` or `placeholder`). React Native cannot blur a video view, so both are fully covered by default. |

With `adaptiveStream`, each view's height (in physical pixels) picks the quality it receives, as in
the browser.

When the account's moderation is paused (the Free plan's monthly moderation minutes or its free
allowance are used up, or the sign-up is under review), the `moderation` event fires with
`state: 'paused'`, `reason` (`'quota'`, `'review'`; treat others as opaque) and, when known,
`resumesAt` (a `Date`); `publication.moderation` is `'paused'` and `publication.moderationPause` holds
`{ reason, resumesAt }`. No video is analysed (with fail mode `open` it keeps
flowing, with `closed` the server holds it back), and `VideoView` draws no cover over it.
`state: 'resumed'` ends the pause. What to do with video that is not analysed is your choice.

## Background

When the app goes to the background, the operating system stops camera capture; the SDK captures again
when the app returns, as the Web SDK does on mobile browsers. Keeping a call's audio running in the
background needs the app's own setup (iOS: the `audio` background mode; Android: a foreground service).

## Differences from the Web SDK

- `track.attach()` / `detach()` take a `VideoView`'s target, not an element: use `<VideoView>`.
- `playbackBlocked` never fires (there is no autoplay policy).
- `devicesChanged` never fires.
- `publishScreen` is not available yet.
- A simulcast camera is sent as VP8, encoded in software: `react-native-webrtc` cannot make the layers
  with the hardware H.264 encoder. `publishCamera({ simulcast: false })` uses H.264 where the device
  encodes it, with less load on the battery, and everyone then receives the same size.
- In the iOS simulator, which has no camera, `publishCamera` succeeds and sends no pictures.

## License

Apache License 2.0 (`Apache-2.0`). Copyright 2026 Purple Computer, Inc. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
