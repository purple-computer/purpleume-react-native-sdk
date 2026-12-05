import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = dirname(fileURLToPath(import.meta.url));
const core = resolve(here, 'js', 'src');

// The same replacement as the build (tsup.config.ts): the Web SDK's
// platform, render, adaptive and version modules become this package's.
export default defineConfig({
  plugins: [
    {
      name: 'purpleume-react-native-modules',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !/^\.\/(platform|render|adaptive|version)\.js$/.test(source)) return null;
        if (resolve(dirname(importer)) !== core) return null;
        return join(here, 'src', source.replace(/\.js$/, '.ts'));
      },
    },
  ],
  // react-native and react-native-webrtc are native modules: tests use stand-ins (test/mocks.ts).
  resolve: {
    alias: {
      'react-native-webrtc': join(here, 'test', 'stubs', 'react-native-webrtc.ts'),
      'react-native': join(here, 'test', 'stubs', 'react-native.ts'),
    },
  },
  test: { include: ['test/**/*.test.ts'] },
});
