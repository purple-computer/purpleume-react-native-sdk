/**
 * React Native implementation of `sdk/js/src/platform.ts`: the build
 * (scripts/build.mjs) puts this module in place of the browser one, so it
 * exports exactly the same names. WebRTC comes from `react-native-webrtc`,
 * foreground and background from `AppState`.
 */
import { AppState, Platform } from 'react-native';
import { mediaDevices as rnMediaDevices, RTCPeerConnection, RTCRtpSender } from 'react-native-webrtc';

/** `client.sdk` in the join message. */
export const SDK_NAME = 'react-native';

/** The OS and its version, in the place of a browser user agent (quirks.ts finds no browser engine in it). */
export function userAgent(): string {
  return `ReactNative ${Platform.OS}/${String(Platform.Version)}`;
}

/** WebSocket is built into React Native; WebRTC comes with react-native-webrtc. */
export function webrtcAvailable(): boolean {
  return typeof WebSocket !== 'undefined' && typeof RTCPeerConnection === 'function';
}

/**
 * Put VP8 first in the video sections that send simulcast: the server takes
 * the first codec of an offer that it supports. react-native-webrtc encodes
 * H.264 in hardware and has no simulcast encoder around it: only the lowest
 * layer would be sent, in full size. VP8 is encoded by libvpx, which makes
 * the layers itself.
 *
 * In the SDP because `setCodecPreferences` of react-native-webrtc (155.0.1)
 * does nothing on iOS.
 */
export function preferVp8ForSimulcast(sdp: string): string {
  return sdp
    .split(/^(?=m=)/m)
    .map((section) => {
      if (!section.startsWith('m=video') || !/^a=simulcast:send /m.test(section)) return section;
      const vp8 = [...section.matchAll(/^a=rtpmap:(\d+) VP8\/90000/gim)].map((m) => m[1]);
      return section.replace(/^(m=video \S+ \S+)((?: \d+)+)/, (_, head: string, list: string) => {
        const types = list.trim().split(' ');
        return [head, ...types.filter((t) => vp8.includes(t)), ...types.filter((t) => !vp8.includes(t))].join(' ');
      });
    })
    .join('');
}

/** The methods of a PeerConnection that {@link newPeerConnection} changes. */
interface Sending {
  addTransceiver(track: unknown, init?: RTCRtpTransceiverInit): unknown;
  createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit>;
}

/** A new PeerConnection. */
export function newPeerConnection(config: RTCConfiguration): RTCPeerConnection {
  // react-native-webrtc's classes follow the W3C shapes the SDK is written
  // against; its own declarations differ in detail (event types).
  const pc = new RTCPeerConnection(config as never) as unknown as Sending;
  const addTransceiver = pc.addTransceiver.bind(pc);
  const createOffer = pc.createOffer.bind(pc);
  pc.addTransceiver = (track, init) => {
    const encodings = init?.sendEncodings;
    if (!encodings || encodings.length < 2) return addTransceiver(track, init);
    // Without a simulcast encoder around it (preferVp8ForSimulcast), libvpx
    // refuses layers with different frame rates and would send nothing.
    return addTransceiver(track, { ...init, sendEncodings: encodings.map(({ maxFramerate: _, ...e }) => e) });
  };
  pc.createOffer = async (options) => {
    const { type, sdp } = await createOffer(options);
    return { type, sdp: preferVp8ForSimulcast(sdp ?? '') };
  };
  return pc as unknown as RTCPeerConnection;
}

/** Per-encoding parameters and transceivers, which simulcast needs. */
export function encodingParametersAvailable(): boolean {
  const sender = RTCRtpSender.prototype as unknown as Partial<RTCRtpSender>;
  if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') return false;
  return typeof (RTCPeerConnection.prototype as unknown as Partial<RTCPeerConnection>).addTransceiver === 'function';
}

/** The capture devices of react-native-webrtc. */
export function mediaDevices(): MediaDevices | undefined {
  return rnMediaDevices as unknown as MediaDevices;
}

/**
 * Whether the app is in the background. `inactive` (iOS: the app switcher,
 * an incoming call sheet) is not background: capture and playback go on.
 */
export function pageHidden(): boolean {
  return AppState.currentState === 'background';
}

/**
 * Whether the system always stops a capture of this kind while the app is in
 * the background, so that the room captures again on the return. Android and
 * iOS close an app's camera in the background, and react-native-webrtc's
 * track then neither ends nor mutes. The microphone is left alone: keeping it
 * in the background is the application's own setup.
 */
export function captureStopsInBackground(kind: string): boolean {
  return kind === 'video';
}

/** What {@link watchPage} reports. */
export interface PageHandlers {
  hidden(): void;
  shown(): void;
  devicesChanged(): void;
}

/** Follow the app between foreground and background. React Native reports no device changes. */
export function watchPage(h: PageHandlers): Array<() => void> {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') h.hidden();
    else if (state === 'active') h.shown();
  });
  return [() => sub.remove()];
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * The UTF-8 text in a base64url segment; throws when it is not valid base64
 * or UTF-8. Written out because `atob` and a fatal `TextDecoder` are not in
 * every Hermes version this SDK supports.
 */
export function decodeBase64Url(segment: string): string {
  const s = segment.replace(/=+$/, '');
  if (s.length % 4 === 1) throw new Error('invalid base64url length');
  let encoded = '';
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch === '+' ? '-' : ch === '/' ? '_' : ch);
    if (v < 0) throw new Error('invalid base64url character');
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      encoded += '%' + ((value >> bits) & 0xff).toString(16).padStart(2, '0');
    }
  }
  // decodeURIComponent throws URIError on malformed UTF-8: the fatal decode.
  return decodeURIComponent(encoded);
}

/** `client.platform` in the join message: the OS and its version. */
export function clientPlatform(): string | undefined {
  return `${Platform.OS}/${String(Platform.Version)}`;
}
