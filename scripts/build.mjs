// Build @purpleume/react-native: JavaScript with tsup (the Web SDK's core with
// the React Native platform, render and adaptive modules in place of the
// browser ones), declarations with tsc.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const cli = { tsup: 'node_modules/tsup/dist/cli-default.js', tsc: 'node_modules/typescript/bin/tsc' };
const run = (name, args) => execFileSync(process.execPath, [join(root, cli[name]), ...args], { cwd: root, stdio: 'inherit' });

rmSync(dist, { recursive: true, force: true });
run('tsup', []);
run('tsc', ['-p', 'tsconfig.build.json']);

// dist/types holds the declarations of the public contract (the Web SDK's
// api.ts) and of VideoView; index.d.ts re-exports them.
for (const f of ['js/src/api.d.ts', 'src/VideoView.d.ts', 'src/render.d.ts']) {
  if (!existsSync(join(dist, 'types', f))) throw new Error(`tsc did not emit dist/types/${f}`);
}
const index = [
  '/** `@purpleume/react-native`: the purpleUMe client SDK for React Native. */',
  "export * from './types/js/src/api.js';",
  "export { VideoView, type VideoViewProps } from './types/src/VideoView.js';",
  "export type { Cover } from './types/src/render.js';",
  '',
].join('\n');
writeFileSync(join(dist, 'index.d.ts'), index);

// The bundle must not read a browser global: those exist only in the Web SDK's
// own platform, render and adaptive modules, which this build replaces.
for (const file of ['index.js', 'index.cjs']) {
  const code = readFileSync(join(dist, file), 'utf8');
  const hits = code.split('\n').filter((l) => /\b(document|window|navigator)\.|new IntersectionObserver|\.srcObject\b|\.style\.filter\b/.test(l));
  if (hits.length > 0) throw new Error(`dist/${file} reads browser globals:\n${hits.join('\n')}`);
}
console.log('built dist/index.js, dist/index.cjs, dist/index.d.ts');
