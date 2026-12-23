import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { spritesVersion } from './scripts/sprites/version';

const sprites = (style: string) => spritesVersion(fileURLToPath(new URL(`./web/public/sprites/${style}`, import.meta.url)));

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  define: { __SPRITES_VERSION__: JSON.stringify({ fotografico: sprites('fotografico'), acquerello: sprites('acquerello') }) },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  test: {
    root: '.',
    include: ['tests/**/*.test.ts', 'worker/test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['shared/**/*.ts', 'web/src/prefs.ts', 'web/src/composition.ts', 'web/src/timeInput.ts', 'web/src/sprites.ts', 'web/src/flowerMesh.ts', 'web/src/layout3d.ts', 'web/src/push.ts', 'worker/src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
