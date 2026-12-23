import { expect, test, type Page } from '@playwright/test';

// The bouquet fills the stage without covering the greeting and the date; the style control and the card
// follow below it, and nothing overlaps.
test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT' });

const SCREENS = [[360, 640], [390, 844], [430, 932], [1280, 800]] as const;
const SELECTIONS = {
  'the usual mix': {},
  'everything, lavender included': { flowers: ['rosa', 'tulipano', 'margherita', 'girasole', 'peonia', 'lavanda', 'ranuncolo', 'gerbera'], colors: ['corallo', 'sole', 'cipria', 'panna'] },
  'lavender alone': { flowers: ['lavanda'], colors: ['lilla'] },
};

/** Bounds of what is drawn on the canvas, and how much of it lies under the greeting and the date, in page pixels. */
async function drawn(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#stage canvas')!;
    const box = canvas.getBoundingClientRect();
    const k = canvas.width / box.width;
    // The 3D canvas has no 2d context: read a copy.
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [canvas.width, canvas.height];
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const texts = ['#greeting', '#today'].map((s) => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(s)!);
      return range.getBoundingClientRect();
    });
    const b = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, onText: 0 };
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      if (data[(y * canvas.width + x) * 4 + 3]! < 40) continue;
      const [px, py] = [box.left + x / k, box.top + y / k];
      b.left = Math.min(b.left, px);
      b.right = Math.max(b.right, px);
      b.top = Math.min(b.top, py);
      b.bottom = Math.max(b.bottom, py);
      if (texts.some((t) => px > t.left && px < t.right && py > t.top && py < t.bottom)) b.onText++;
    }
    const card = document.querySelector('.card')!.getBoundingClientRect();
    const control = document.querySelector('#style-switch')!.getBoundingClientRect();
    const targets = [...document.querySelectorAll('#style-switch label')].map((l) => l.getBoundingClientRect()).map((r) => Math.min(r.width, r.height));
    return { ...b, stageWidth: box.width, stageHeight: box.height, cardTop: card.top, control: { top: control.top, bottom: control.bottom, left: control.left, right: control.right }, smallestTarget: Math.min(...targets), documentWidth: document.documentElement.scrollWidth, windowWidth: innerWidth };
  });
}

type Drawn = Awaited<ReturnType<typeof drawn>>;
function expectClear(d: Drawn, label: string) {
  expect(d.onText, `${label}: pixels over the greeting or the date`).toBe(0);
  expect(d.bottom, `${label}: foot above the style control`).toBeLessThanOrEqual(d.control.top);
  expect(d.control.bottom, `${label}: control above the card`).toBeLessThanOrEqual(d.cardTop);
}

for (const style of ['fotografico', 'acquerello', '3d']) for (const [width, height] of SCREENS) {
  test(`${style} at ${width}x${height}: fills the stage, clear of the text, the style control and the card`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    for (const [name, selection] of Object.entries(SELECTIONS)) for (const day of ['2026-10-14', '2026-11-25']) { // Wednesday: the longest date
      await page.evaluate((p) => localStorage.setItem('daily-smile:prefs:v1', p), JSON.stringify({ ...selection, style, theme: 'chiaro' }));
      await page.clock.setFixedTime(new Date(`${day}T10:00:00+02:00`));
      await page.reload();
      await expect(page.locator('#stage')).toHaveAttribute('data-renderer', style === '3d' ? '3d' : '2d', { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200); // the bouquet is laid out again when the date's font arrives
      const d = await drawn(page);
      const label = `${name}, ${day}`;
      expectClear(d, label);
      expect(d.control.top - d.bottom, `${label}: no hole above the control`).toBeLessThan(40);
      const wide = (d.right - d.left) / Math.min(d.stageWidth, 480);
      // On a low stage it is the height that fills up; and the 3D camera keeps the whole turn clear of the date.
      if (style === '3d' || height <= 780) expect(Math.max(wide, (d.bottom - d.top) / d.stageHeight), `${label}: share of the width or height`).toBeGreaterThan(0.7);
      else expect(wide, `${label}: share of the width`).toBeGreaterThan(0.7);
      expect(d.smallestTarget, `${label}: touch targets`).toBeGreaterThanOrEqual(44);
      expect(d.control.left, `${label}: control on the page`).toBeGreaterThanOrEqual(0);
      expect(d.control.right, `${label}: control on the page`).toBeLessThanOrEqual(d.windowWidth);
      expect(d.documentWidth, `${label}: no sideways scrolling`).toBe(d.windowWidth);
    }
  });
}

test('the 3D bouquet is about as tall as the photographic one', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const heights: Record<string, number[]> = { fotografico: [], '3d': [] };
  for (const [width, height] of [[360, 640], [390, 844], [430, 932]] as const) for (const day of ['2026-12-23', '2027-01-15']) {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(new Date(`${day}T10:00:00+01:00`));
    for (const style of ['fotografico', '3d']) {
      await page.goto('/');
      await page.evaluate((s) => localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ style: s, theme: 'chiaro' })), style);
      await page.reload();
      await expect(page.locator('#stage')).toHaveAttribute('data-renderer', style === '3d' ? '3d' : '2d', { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const d = await drawn(page);
      heights[style]!.push(d.bottom - d.top);
    }
  }
  const shares = heights['3d']!.map((h, i) => h / heights.fotografico![i]!);
  for (const share of shares) expect(share, shares.map((s) => s.toFixed(2)).join(' ')).toBeGreaterThanOrEqual(0.9);
});

// The first pictures too, while the flowers open: without a GPU their shadows wait for the end.
test('the 3D bouquet draws without WebGL complaints', async ({ page }) => {
  const complaints: string[] = [];
  page.on('console', (m) => {
    if (/GL_INVALID|WebGL: INVALID/.test(m.text())) complaints.push(m.text());
  });
  await page.addInitScript(() => localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ style: '3d' })));
  await page.goto('/');
  await expect(page.locator('#stage')).toHaveAttribute('data-renderer', '3d', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(complaints).toEqual([]);
});

test('the 3D bouquet stays clear of everything however it is turned', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((p) => localStorage.setItem('daily-smile:prefs:v1', p), JSON.stringify({ ...SELECTIONS['everything, lavender included'], style: '3d', theme: 'chiaro' }));
  await page.clock.setFixedTime(new Date('2026-10-14T10:00:00+02:00'));
  await page.goto('/');
  await expect(page.locator('#stage')).toHaveAttribute('data-renderer', '3d', { timeout: 30_000 });
  await page.waitForTimeout(500);
  const pixels = () => page.locator('#stage canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const box = (await page.locator('#stage canvas').boundingBox())!;
  for (const [x, y] of [[120, 0], [0, 120], [120, -240]] as const) {
    const before = await pixels();
    const from = [box.x + box.width / 2 - x / 2, box.y + box.height / 2] as const;
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + x, from[1] + y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(1200); // it glides to a stop
    expect(await pixels(), `dragging by ${x},${y} turns it`).not.toBe(before);
    expectClear(await drawn(page), `dragged by ${x},${y}`);
  }
});
