/**
 * `@purpleume/react-native`: the purpleUMe client SDK for React Native.
 *
 * The room, its participants, tracks, events and errors are the Web SDK's
 * (`sdk/js`), built with the React Native versions of platform.ts, render.ts
 * and adaptive.ts in place of the browser ones (scripts/build.mjs). Video is
 * shown with {@link VideoView}; received audio plays by itself.
 */
export * from '../js/src/index.js';
export { VideoView, type VideoViewProps } from './VideoView.js';
export type { Cover } from './render.js';
