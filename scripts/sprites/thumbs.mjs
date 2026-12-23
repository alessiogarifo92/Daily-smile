// node scripts/sprites/thumbs.mjs
// Makes the small pictures of Preferences: the same bouquet drawn by the app in each style, and one flower of each kind
// cut from its sprite. Run it after changing a sprite, the 3D flowers or how a bouquet is arranged.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { THUMB_BOUQUET, THUMB_COLORS } from './catalogue.mjs';

const web = new URL('../../web/', import.meta.url).pathname;
const out = `${web}public/sprites/thumbs`;
/** Three times the size on a 390px phone for the bouquets, 2.6 for the flowers: sharp on every screen. */
const BOUQUET = [348, 308];
const FLOWER = [208, 208];

mkdirSync(out, { recursive: true }); // vite.config.ts reads it
const server = await createServer({ configFile: new URL('../../vite.config.ts', import.meta.url).pathname, root: web, server: { port: 5198, strictPort: true, hmr: false }, logLevel: 'error' });
await server.listen();
const executablePath = process.env.CHROMIUM_PATH || (process.env.PLAYWRIGHT_BROWSERS_PATH === '/opt/pw-browsers' ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });

/** Trims the empty border and fits the rest in the frame, standing on its foot or centred. */
async function thumb(page, picture, [width, height], onFoot) {
  const url = await page.evaluate(async ([src, w, h, foot]) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = (cw, ch) => Object.assign(document.createElement('canvas'), { width: cw, height: ch }).getContext('2d');
    const all = canvas(img.naturalWidth, img.naturalHeight);
    all.drawImage(img, 0, 0);
    const { data } = all.getImageData(0, 0, img.naturalWidth, img.naturalHeight);
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] <= 60) continue; // soft shadows do not count
      const [x, y] = [((i - 3) / 4) % img.naturalWidth, Math.floor((i - 3) / 4 / img.naturalWidth)];
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
    }
    const k = Math.min(w / (right - left), h / (bottom - top));
    const [dw, dh] = [(right - left) * k, (bottom - top) * k];
    const small = canvas(w, h);
    small.imageSmoothingQuality = 'high';
    small.drawImage(img, left, top, right - left, bottom - top, (w - dw) / 2, foot ? h - dh : (h - dh) / 2, dw, dh);
    return small.canvas.toDataURL('image/webp', 0.8);
  }, [picture, width, height, onFoot]);
  return Buffer.from(url.split(',')[1], 'base64');
}

/** The bouquet as the Today tab draws it, at twice the size of a phone's stage, on a transparent ground. */
async function bouquet(style) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'it-IT', timezoneId: 'Europe/Rome' });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.clock.setFixedTime(new Date(`${THUMB_BOUQUET.day}T10:00:00Z`));
  await page.addInitScript((prefs) => {
    localStorage.setItem('daily-smile:prefs:v1', prefs);
    // Without the name of the graphics card the 3D view does not know it is drawn in software, and keeps its full resolution.
    const get = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      return name === 'WEBGL_debug_renderer_info' ? null : get.call(this, name);
    };
  }, JSON.stringify({ flowers: THUMB_BOUQUET.flowers, colors: THUMB_BOUQUET.colors, theme: 'chiaro', style }));
  await page.goto('http://localhost:5198/');
  await page.waitForFunction((r) => document.querySelector('#stage')?.dataset.renderer === r, style === '3d' ? '3d' : '2d', { timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready); // the bouquet keeps clear of the greeting and the date
  // Nothing moves with reduced motion: two equal pictures in a row are the finished one.
  const shot = () => page.evaluate(() => document.querySelector('#stage canvas').toDataURL('image/png'));
  let [before, now] = ['', await shot()];
  while (before !== now) {
    await page.waitForTimeout(1500);
    [before, now] = [now, await shot()];
  }
  const data = await thumb(page, now, BOUQUET, true);
  await context.close();
  return data;
}

const files = new Map();
try {
  for (const style of ['fotografico', 'acquerello', '3d']) files.set(`bouquet-${style}`, await bouquet(style));
  const page = await browser.newPage();
  for (const style of ['fotografico', 'acquerello']) for (const [type, color] of Object.entries(THUMB_COLORS)) {
    const sprite = readFileSync(`${web}public/sprites/${style}/${type}-${color}-1.webp`);
    files.set(`${type}-${style}`, await thumb(page, `data:image/webp;base64,${sprite.toString('base64')}`, FLOWER, false));
  }
} finally {
  await browser.close();
  await server.close();
}
for (const [name, data] of files) {
  writeFileSync(`${out}/${name}.webp`, data);
  console.log(`${(data.length / 1024).toFixed(1).padStart(6)} KB  ${name}`);
}
console.log(`${files.size} pictures, ${Math.round([...files.values()].reduce((sum, d) => sum + d.length, 0) / 1024)} KB -> ${out}`);
