import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { spritesVersion } from './scripts/sprites/version';

const sprites = (folder: string) => spritesVersion(fileURLToPath(new URL(`./web/public/sprites/${folder}`, import.meta.url)));
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __SPRITES_VERSION__: JSON.stringify({ fotografico: sprites('fotografico'), acquerello: sprites('acquerello'), thumbs: sprites('thumbs') }),
  },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  test: {
    root: '.',
    include: ['tests/**/*.test.ts', 'worker/test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['shared/**/*.ts', 'web/src/prefs.ts', 'web/src/composition.ts', 'web/src/timeInput.ts', 'web/src/sprites.ts', 'web/src/thumbs.ts', 'web/src/flowerMesh.ts', 'web/src/layout3d.ts', 'web/src/push.ts', 'web/src/qr.ts', 'web/src/share.ts', 'web/src/shareInvite.ts', 'worker/src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
