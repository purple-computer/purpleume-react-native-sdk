// Stand-in for react-native in tests (vitest.config.ts aliases it here).

type Listener = (state: string) => void;

export const AppState = {
  currentState: 'active' as string,
  listeners: new Set<Listener>(),
  addEventListener(_type: 'change', l: Listener) {
    AppState.listeners.add(l);
    return { remove: () => AppState.listeners.delete(l) };
  },
  /** Test helper: move the app to `state` and tell the listeners. */
  set(state: string) {
    AppState.currentState = state;
    for (const l of [...AppState.listeners]) l(state);
  },
};

export const Platform = { OS: 'android', Version: 34 };
export const PixelRatio = { get: (): number => 2 };
export const StyleSheet = { create: <T>(s: T): T => s, absoluteFill: {} };
export const View = (): null => null;
