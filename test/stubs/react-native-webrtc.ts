// Stand-in for react-native-webrtc in tests (vitest.config.ts aliases it
// here). The classes hand construction to `impl`, which a test fills with the
// Web SDK's fakes (sdk/js/test/fakes.ts): importing those here would be
// circular (they import the SDK, which imports this module).

export const impl: {
  PeerConnection?: new (config: unknown) => object;
  Stream?: new (tracks: unknown[]) => object;
} = {};

export class RTCPeerConnection {
  constructor(config: unknown) {
    if (!impl.PeerConnection) throw new Error('test: impl.PeerConnection is not set');
    return new impl.PeerConnection(config) as RTCPeerConnection;
  }
  addTransceiver(): void {}
}

export class RTCRtpSender {
  getParameters(): void {}
  setParameters(): void {}
}

export class MediaStream {
  constructor(tracks: unknown[]) {
    if (!impl.Stream) throw new Error('test: impl.Stream is not set');
    return new impl.Stream(tracks) as MediaStream;
  }
}

export const RTCView = (): null => null;

// Capture goes to the fakes' devices, which installFakes() puts on navigator.
export const mediaDevices = {
  getUserMedia: (c: unknown) => (globalThis as any).navigator.mediaDevices.getUserMedia(c),
  getDisplayMedia: (c: unknown) => (globalThis as any).navigator.mediaDevices.getDisplayMedia(c),
};
