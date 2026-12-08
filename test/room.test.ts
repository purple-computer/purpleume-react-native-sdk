// The Web SDK's room with this package's platform, render and adaptive
// modules (vitest.config.ts), against the Web SDK's scripted media node.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Room } from '../js/src/index.js';
import type { ConnectOptions } from '../js/src/index.js';
import { FakeMediaStream, FakeRTCPeerConnection, flush, installFakes, makeToken, wireParticipant, wireTrack, type Fakes, type Msg } from '../js/test/fakes.js';
import { AdaptiveStream } from '../src/adaptive.js';
import { mirrorsByDefault } from '../src/mirror.js';
import { clientPlatform, decodeBase64Url, pageHidden, SDK_NAME, userAgent, webrtcAvailable } from '../src/platform.js';
import type { Cover, RenderTarget, TargetLayout } from '../src/render.js';
import { AppState } from './stubs/react-native.js';
import { impl } from './stubs/react-native-webrtc.js';

const appState = AppState;

/** react-native-webrtc's MediaStream has toURL(), which RTCView takes. */
class RnMediaStream extends FakeMediaStream {
  private static next = 0;
  /** Streams made and not yet released (react-native-webrtc keeps a native stream for each). */
  static readonly live = new Set<RnMediaStream>();
  readonly url = `stream-${++RnMediaStream.next}`;
  releasedTracks: boolean | undefined;
  constructor(tracks: never[] = []) {
    super(tracks);
    RnMediaStream.live.add(this);
  }
  toURL(): string {
    return this.url;
  }
  release(releaseTracks = true): void {
    this.releasedTracks = releaseTracks;
    RnMediaStream.live.delete(this);
  }
}
impl.PeerConnection = FakeRTCPeerConnection as never;
impl.Stream = RnMediaStream as never;

let f: Fakes;
const rooms: Room[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T09:00:00Z'));
  f = installFakes();
  // React Native has no document, window or navigator.userAgent: take the
  // browser globals the fakes install away again, so nothing can lean on them.
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('window', undefined);
  vi.stubGlobal('RTCPeerConnection', undefined);
  vi.stubGlobal('MediaStream', undefined);
  // getUserMedia of the mock goes to the fakes' devices.
  vi.stubGlobal('navigator', { mediaDevices: (globalThis as any).navigator.mediaDevices });
  appState.set('active');
  appState.listeners.clear();
});

afterEach(async () => {
  for (const r of rooms.splice(0)) await r.disconnect();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function connect(options: ConnectOptions = {}): Promise<Room> {
  const room = await Room.connect(makeToken(), { logLevel: 'silent', ...options });
  rooms.push(room);
  return room;
}

it('sends and receives messages with a URL that cannot be changed', async () => {
  // React Native's URL has getters only.
  const Native = URL;
  vi.stubGlobal(
    'URL',
    class {
      private readonly u: URL;
      constructor(s: string) {
        this.u = new Native(s);
      }
      get protocol() { return this.u.protocol; }
      get host() { return this.u.host; }
      get hostname() { return this.u.hostname; }
      get pathname() { return this.u.pathname; }
      get searchParams() { return this.u.searchParams; }
      get href() { return this.u.href; }
      toString() { return this.u.href; }
    },
  );
  f.server.intercept = (conn, m) => {
    if (m['type'] === 'join') f.server.joined(conn, m, { data: { ticket: 't', maxPayloadBytes: 4096 } });
    else if (m['type'] === 'hello') conn.send({ type: 'ready', canSend: true, pingIntervalMs: 25_000 });
    else return false;
    return true;
  };
  const room = await connect({ messages: true });
  await flush();
  expect(room.messagesState).toBe('open');
  const data = f.server.conns.at(-1)!;
  expect(data.ws.url).toMatch(/\/data\?v=1$/);
  const got: unknown[] = [];
  room.on('message', (m) => got.push(m.payload));
  data.send({ type: 'message', payload: 'hi', sentAt: '2026-12-04T09:00:00.000Z' });
  await flush();
  expect(got).toEqual(['hi']);
});

it('offers VP8 first where simulcast is sent, and leaves the rest alone', async () => {
  // The H.264 encoder of react-native-webrtc sends one layer only.
  const codecs = ['a=rtpmap:96 H264/90000', 'a=rtpmap:97 rtx/90000', 'a=rtpmap:100 VP8/90000', 'a=rtpmap:101 rtx/90000', 'a=fmtp:101 apt=100'];
  const sdp = (layered: string) =>
    ['v=0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=rtpmap:111 opus/48000/2', 'm=video 9 UDP/TLS/RTP/SAVPF 96 97 100 101', ...codecs, layered, ...codecs, 'a=rid:q send', 'a=simulcast:send q;h;f', ''].join('\r\n');
  FakeRTCPeerConnection.offerSdp = () => sdp('m=video 9 UDP/TLS/RTP/SAVPF 96 97 100 101');
  try {
    const room = await connect();
    const publishing = room.localParticipant.publishCamera();
    await flush();
    const { layers } = await publishing;
    expect(layers?.map((l) => l.rid)).toEqual(['q', 'h', 'f']);
    const pc = FakeRTCPeerConnection.instances.at(-1)!;
    // Nor does its VP8 encoder take layers with different frame rates.
    expect(pc.transceivers.flatMap((t) => t.sender.getParameters().encodings).filter((e: Msg) => 'maxFramerate' in e)).toEqual([]);
    expect(pc.localDescription).toEqual({ type: 'offer', sdp: sdp('m=video 9 UDP/TLS/RTP/SAVPF 100 96 97 101') });
  } finally {
    FakeRTCPeerConnection.offerSdp = undefined;
  }
});

/** A render target as VideoView makes one, recording what it is told. */
function target(): RenderTarget & { url: string | undefined; local: boolean | undefined; cover: Cover; setLayout(l: Partial<TargetLayout>): void } {
  const listeners = new Set<() => void>();
  const t = {
    kind: 'video' as const,
    layout: { height: undefined, visible: true } as TargetLayout,
    url: undefined as string | undefined,
    local: undefined as boolean | undefined,
    cover: 'none' as Cover,
    setStream(stream: { toURL(): string } | undefined, local?: boolean) {
      t.url = stream?.toURL();
      if (local !== undefined) t.local = local;
    },
    setCover(cover: Cover) {
      t.cover = cover;
    },
    onLayout(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    setLayout(l: Partial<TargetLayout>) {
      Object.assign(t.layout, l);
      for (const x of [...listeners]) x();
    },
  };
  return t;
}

describe('platform', () => {
  it('names the SDK and the OS, and finds WebRTC in react-native-webrtc', () => {
    expect(SDK_NAME).toBe('react-native');
    expect(clientPlatform()).toBe('android/34');
    expect(userAgent()).toBe('ReactNative android/34');
    expect(webrtcAvailable()).toBe(true);
  });

  it('follows AppState: only background is hidden', () => {
    appState.set('inactive');
    expect(pageHidden()).toBe(false);
    appState.set('background');
    expect(pageHidden()).toBe(true);
  });

  it('decodes base64url UTF-8 without atob or TextDecoder, and refuses broken input', () => {
    vi.stubGlobal('atob', undefined);
    vi.stubGlobal('TextDecoder', undefined);
    const b64url = (bytes: Iterable<number>): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const text = '{"room":"会議室","n":1}';
    expect(decodeBase64Url(b64url(new TextEncoder().encode(text)))).toBe(text);
    expect(decodeBase64Url(b64url(new TextEncoder().encode('a')))).toBe('a');
    expect(() => decodeBase64Url(b64url([0xff, 0xfe]))).toThrow();
    expect(() => decodeBase64Url('ab$c')).toThrow();
  });
});

describe('room on React Native', () => {
  it('joins with the React Native client info', async () => {
    await connect();
    const join = f.server.conn.received[0]!;
    expect(join['client']).toEqual({ sdk: 'react-native', version: '0.1.0-beta.2', platform: 'android/34' });
  });

  it('publishes the camera captured through react-native-webrtc and shows it mirrored-as-local in a view', async () => {
    const room = await connect();
    const cam = await room.localParticipant.publishCamera();
    expect(f.captures[0]?.api).toBe('user');
    const view = target();
    (cam.track as unknown as { attach(t: RenderTarget): void }).attach(view);
    expect(view.url).toMatch(/^stream-/);
    expect(view.local).toBe(true);
  });

  it('shows a remote video in a view and covers it while moderation flags it', async () => {
    f.server.participants = [wireParticipant(7, [wireTrack('tr_a')])];
    const room = await connect();
    await flush();
    const pub = room.remoteParticipants.get('user-7')!.publications.get('tr_a')!;
    const view = target();
    (pub.track as unknown as { attach(t: RenderTarget): void }).attach(view);
    expect(view.url).toMatch(/^stream-/);
    expect(view.local).toBe(false);
    expect(view.cover).toBe('none');

    const flagged = (action: string): Msg => ({ type: 'moderation', trackSid: 'tr_a', participantSid: 'pa_remote_7', state: 'flagged', category: 'sexual', action, incidentId: 'inc_1' });
    f.server.conn.send(flagged('blur'));
    await flush();
    expect(view.cover).toBe('blur');
    f.server.conn.send(flagged('block'));
    await flush();
    expect(view.cover).toBe('placeholder');
    f.server.conn.send({ ...flagged('block'), state: 'clear' });
    await flush();
    expect(view.cover).toBe('none');

    (pub.track as unknown as { detach(t: RenderTarget): void }).detach(view);
    expect(view.url).toBeUndefined();
  });

  it('draws no cover over a track whose moderation is paused, even with fail mode closed', async () => {
    f.server.participants = [wireParticipant(7, [wireTrack('tr_a')])];
    f.server.moderation = { enabled: true, available: true, failMode: 'closed', processedIn: 'sjc' };
    const room = await connect();
    await flush();
    const pub = room.remoteParticipants.get('user-7')!.publications.get('tr_a')!;
    const view = target();
    (pub.track as unknown as { attach(t: RenderTarget): void }).attach(view);
    const seen: Msg[] = [];
    room.on('moderation', (e) => seen.push(e as unknown as Msg));
    f.server.conn.send({ type: 'moderation', trackSid: 'tr_a', participantSid: 'pa_remote_7', state: 'paused', reason: 'quota', resumesAt: '2027-01-07T00:00:00Z' });
    f.server.conn.send({ type: 'moderationStatus', available: false, failMode: 'closed' });
    await flush();
    expect(pub.moderation).toBe('paused');
    expect(pub.moderationPause).toEqual({ reason: 'quota', resumesAt: new Date('2027-01-07T00:00:00Z') });
    expect(view.cover).toBe('none');
    expect(seen[0]).toMatchObject({ state: 'paused', reason: 'quota' });
    f.server.conn.send({ type: 'moderation', trackSid: 'tr_a', participantSid: 'pa_remote_7', state: 'resumed' });
    await flush();
    expect(pub.moderation).toBe('clear');
    expect(seen[1]).toMatchObject({ state: 'resumed' });
  });

  it('releases the stream a view stops showing, without its tracks (attach again, capture again, detach)', async () => {
    const room = await connect();
    const cam = await room.localParticipant.publishCamera();
    const track = cam.track as unknown as { attach(t: RenderTarget): void; detach(t: RenderTarget): void };
    const before = RnMediaStream.live.size;
    const view = target();
    for (let i = 0; i < 5; i++) {
      track.attach(view);
      track.detach(view);
    }
    expect(RnMediaStream.live.size).toBe(before);
    track.attach(view);
    expect(RnMediaStream.live.size).toBe(before + 1);
    // Capturing again (back from the background) swaps the stream in the view.
    appState.set('background');
    await flush();
    appState.set('active');
    await flush();
    expect(RnMediaStream.live.size).toBe(before + 1);
    track.detach(view);
    expect(RnMediaStream.live.size).toBe(before);
    expect(cam.track.mediaStreamTrack.readyState).toBe('live');
  });

  it('mirrors only the own front camera by default', async () => {
    const room = await connect();
    const cam = await room.localParticipant.publishCamera();
    expect(mirrorsByDefault(cam.track, true)).toBe(true);
    (cam.track.mediaStreamTrack as unknown as { settings: Record<string, unknown> }).settings = { facingMode: 'environment' };
    expect(mirrorsByDefault(cam.track, true)).toBe(false);
    (cam.track.mediaStreamTrack as unknown as { settings: Record<string, unknown> }).settings = { facingMode: 'user' };
    expect(mirrorsByDefault(cam.track, true)).toBe(true);
    expect(mirrorsByDefault({ source: 'screen', mediaStreamTrack: {} }, true)).toBe(false);
    expect(mirrorsByDefault(cam.track, false)).toBe(false);
    expect(mirrorsByDefault(undefined, true)).toBe(false);
    // A track whose settings cannot be read is taken as the front camera.
    expect(mirrorsByDefault({ source: 'camera', mediaStreamTrack: { getSettings: () => { throw new Error('x'); } } }, true)).toBe(true);
  });

  it('captures the camera again on every return from the background, though its track still looks live', async () => {
    const room = await connect();
    const lp = room.localParticipant;
    const cam = await lp.publishCamera();
    const mic = await lp.publishMicrophone();
    const restarted: unknown[] = [];
    room.on('trackRestarted', (e) => restarted.push(e.publication));
    const ended: unknown[] = [];
    room.on('trackEnded', (e) => ended.push(e.reason));
    const pc = f.pc();
    // More returns than the restart limit for interruptions (3 a minute):
    // the planned recapture is not counted as one.
    for (let i = 1; i <= 5; i++) {
      appState.set('background');
      await flush();
      // The OS closed the camera, but react-native-webrtc's track neither ends nor mutes.
      expect(cam.track.mediaStreamTrack.readyState).toBe('live');
      appState.set('active');
      await flush();
      expect(f.captures).toHaveLength(2 + i);
      const again = f.captures.at(-1)!;
      expect(again.constraints['audio']).toBe(false);
      expect(pc.transceivers[0]!.sender.track).toBe(again.track);
      expect(cam.track.mediaStreamTrack).toBe(again.track);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(restarted).toEqual([cam, cam, cam, cam, cam]);
    expect(ended).toEqual([]);
    // The microphone was left alone.
    expect(f.captures[1]!.track.stopped).toBe(false);
    expect(lp.getPublication('microphone')).toBe(mic);
    // An app that never went to the background does not capture again.
    appState.set('inactive');
    appState.set('active');
    await flush();
    expect(f.captures).toHaveLength(7);
  });

  it('asks for the quality the view size calls for (adaptive stream)', async () => {
    f.server.participants = [wireParticipant(7, [wireTrack('tr_a', 'camera', { layers: [{ quality: 'low', width: 320, height: 180 }, { quality: 'medium', width: 640, height: 360 }, { quality: 'high', width: 1280, height: 720 }] })])];
    const room = await connect({ adaptiveStream: true });
    await flush();
    const pub = room.remoteParticipants.get('user-7')!.publications.get('tr_a')!;
    const view = target();
    (pub.track as unknown as { attach(t: RenderTarget): void }).attach(view);
    // 100 dp at a pixel ratio of 2 is 200 physical pixels: the low layer.
    view.setLayout({ height: 100 });
    await vi.advanceTimersByTimeAsync(250);
    await flush();
    expect(pub.quality).toBe('auto'); // what the application asked for is untouched
    expect(f.server.conn.of('subscriptionQuality').at(-1)).toMatchObject({ quality: 'low' });
    // Taller than 480 physical pixels: everything again.
    view.setLayout({ height: 300 });
    await vi.advanceTimersByTimeAsync(250);
    await flush();
    expect(f.server.conn.of('subscriptionQuality').at(-1)).toMatchObject({ quality: 'auto' });
  });
});

describe('AdaptiveStream (React Native)', () => {
  it('decides from the reported layout, like the browser version', async () => {
    const seen: [string, unknown][] = [];
    const a = new AdaptiveStream<string>({}, (k, s) => seen.push([k, s]));
    const t1 = target();
    a.observe('pub', t1);
    t1.setLayout({ height: 400 }); // 800 physical: auto
    await vi.advanceTimersByTimeAsync(250);
    expect(seen.at(-1)).toEqual(['pub', { visible: true, quality: 'auto' }]);
    t1.setLayout({ height: 200 }); // 400 physical: medium
    await vi.advanceTimersByTimeAsync(250);
    expect(seen.at(-1)).toEqual(['pub', { visible: true, quality: 'medium' }]);
    t1.setLayout({ visible: false });
    await vi.advanceTimersByTimeAsync(250);
    expect(seen.at(-1)).toEqual(['pub', { visible: false, quality: 'low' }]);
    a.unobserve(t1);
    await vi.advanceTimersByTimeAsync(250);
    expect(seen.at(-1)).toEqual(['pub', undefined]);
    a.stop();
  });
});
