// O3 KU7: a screen share larger than the room's class allows for screens is
// sent scaled down. React Native runs the Web SDK's code (sdk/js/src/media.ts
// keeps the rule); this runs it with this package's platform modules.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Room } from '../js/src/index.js';
import { SCREEN_MAX_PIXELS } from '../js/src/media.js';
import { FakeMediaStream, FakeMediaStreamTrack, FakeRTCPeerConnection, installFakes, makeToken, type Fakes, type Msg } from '../js/test/fakes.js';
import { AppState } from './stubs/react-native.js';
import { impl } from './stubs/react-native-webrtc.js';

impl.PeerConnection = FakeRTCPeerConnection as never;
impl.Stream = FakeMediaStream as never;

let f: Fakes;
const rooms: Room[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T09:00:00Z'));
  f = installFakes();
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('window', undefined);
  vi.stubGlobal('RTCPeerConnection', undefined);
  vi.stubGlobal('MediaStream', undefined);
  vi.stubGlobal('navigator', { mediaDevices: (globalThis as any).navigator.mediaDevices });
  AppState.set('active');
  AppState.listeners.clear();
});

afterEach(async () => {
  for (const r of rooms.splice(0)) await r.disconnect();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function connect(maxResolution?: string): Promise<Room> {
  f.server.maxResolution = maxResolution;
  const room = await Room.connect(makeToken(), { logLevel: 'silent' });
  rooms.push(room);
  return room;
}

const scaleOf = (): unknown => ((f.pc().transceivers.at(-1)!.init['sendEncodings'] as Msg[] | undefined) ?? [{}])[0]!['scaleResolutionDownBy'];

describe('screen share size', () => {
  it('uses the server rule: one class step above the room, times 1.5', () => {
    expect(SCREEN_MAX_PIXELS).toEqual({ '720p': 5_529_600, '1080p': 12_441_600, '2160p': 49_766_400 });
  });

  it('scales a large screen down by the encoder, not by applyConstraints', async () => {
    const room = await connect('720p');
    f.captureSettings = { width: 3840, height: 2160 };
    await room.localParticipant.publishScreen();
    // 3840x2160 is sent at most 3134x1762.
    expect(scaleOf()).toBe(2160 / 1762);
    // react-native-webrtc cannot apply constraints to a screen track (Android refuses, iOS never answers).
    expect('applyConstraints' in f.captures.at(-1)!.track).toBe(false);
  });

  it('scales a screen track the app hands in, and leaves alone what fits or an unknown class', async () => {
    let room = await connect('720p');
    const own = new FakeMediaStreamTrack('video');
    own.settings = { width: 2160, height: 3840 };
    await room.localParticipant.publishTrack(own as unknown as MediaStreamTrack, { source: 'screen' });
    expect(scaleOf()).toBe(2160 / 1762);
    await room.localParticipant.unpublish('screen');

    const fits = new FakeMediaStreamTrack('video');
    fits.settings = { width: 1920, height: 1080 };
    await room.localParticipant.publishTrack(fits as unknown as MediaStreamTrack, { source: 'screen' });
    const params = f.pc().transceivers.at(-1)!.sender.params['encodings'] as Msg[];
    expect(params[0]!['scaleResolutionDownBy']).toBe(1);
    await room.disconnect();

    room = await connect('8k');
    f.captureSettings = { width: 7680, height: 4320 };
    await room.localParticipant.publishScreen();
    expect(scaleOf()).toBeUndefined();
  });
});
