// node scripts/sprites/watercolour/render.mjs [--only REGEX] [--out DIR]
// Paints the "acquerello" sprites in a headless Chromium (WebGL is needed for the G-buffer).
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { allSprites, sizeOf } from '../names.mjs';

const option = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const out = option('--out', new URL('../../../web/public/sprites/acquerello', import.meta.url).pathname);
const only = new RegExp(option('--only', ''));
const names = [...allSprites(), 'wash'].filter((n) => only.test(n));

const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname, server: { port: 5199, strictPort: true, fs: { strict: false } }, logLevel: 'error' });
await server.listen();
const executablePath = process.env.CHROMIUM_PATH || (process.env.PLAYWRIGHT_BROWSERS_PATH === '/opt/pw-browsers' ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let bytes = 0;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto('http://localhost:5199/watercolour/index.html');
  await page.waitForFunction(() => document.title === 'ready');
  mkdirSync(out, { recursive: true });
  for (const name of names) {
    const url = await page.evaluate(([n, size, q]) => window.sprite(n, size, q), [name, sizeOf(name), name === 'wash' ? 0.6 : 0.78]);
    const data = Buffer.from(url.split(',')[1], 'base64');
    bytes += data.length;
    writeFileSync(`${out}/${name}.webp`, data);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`${names.length} sprites, ${Math.round(bytes / 1024)} KB -> ${out}`);
