import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const here = dirname(fileURLToPath(import.meta.url));
const core = resolve(here, 'js', 'src');
// The modules of the Web SDK that this package replaces with its own
// (version.js: the version this package reports when it joins).
const REPLACED = new Set(['./platform.js', './render.js', './adaptive.js', './version.js']);

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  // Metro runs Babel over node_modules as well; ES2020 keeps that cheap and
  // stays within what Hermes runs directly.
  target: 'es2020',
  platform: 'neutral',
  splitting: false,
  treeshake: true,
  clean: false,
  dts: false,
  minify: false,
  external: ['react', 'react/jsx-runtime', 'react-native', 'react-native-webrtc'],
  esbuildOptions(options) {
    options.jsx = 'automatic';
  },
  esbuildPlugins: [
    {
      name: 'purpleume-react-native-modules',
      setup(build) {
        build.onResolve({ filter: /^\.\/(platform|render|adaptive|version)\.js$/ }, (args) => {
          if (!REPLACED.has(args.path) || resolve(args.resolveDir) !== core) return undefined;
          return { path: join(here, 'src', args.path.replace(/\.js$/, '.ts')) };
        });
      },
    },
  ],
});
