import { expect, test, type Page } from '@playwright/test';

// The bouquet fills the stage without covering the greeting and the date, and the card never covers it.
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
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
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
    return { ...b, stageWidth: box.width, cardTop: card.top, documentWidth: document.documentElement.scrollWidth, windowWidth: innerWidth };
  });
}

for (const style of ['fotografico', 'acquerello']) for (const [width, height] of SCREENS) {
  test(`${style} at ${width}x${height}: fills the stage, clear of the text and of the card`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    for (const [name, selection] of Object.entries(SELECTIONS)) for (const day of ['2026-10-14', '2026-11-25']) { // Wednesday: the longest date
      await page.evaluate((p) => localStorage.setItem('daily-smile:prefs:v1', p), JSON.stringify({ ...selection, style, theme: 'chiaro' }));
      await page.clock.setFixedTime(new Date(`${day}T10:00:00+02:00`));
      await page.reload();
      await expect(page.locator('#stage')).toHaveAttribute('data-renderer', '2d', { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200); // the bouquet is laid out again when the date's font arrives
      const d = await drawn(page);
      const label = `${name}, ${day}`;
      expect(d.onText, `${label}: pixels over the greeting or the date`).toBe(0);
      expect(d.bottom, `${label}: foot above the card`).toBeLessThanOrEqual(d.cardTop);
      expect(d.cardTop - d.bottom, `${label}: no hole above the card`).toBeLessThan(40);
      expect((d.right - d.left) / Math.min(d.stageWidth, 480), `${label}: share of the width`).toBeGreaterThan(0.7);
      expect(d.documentWidth, `${label}: no sideways scrolling`).toBe(d.windowWidth);
    }
  });
}
