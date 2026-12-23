import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT' });

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
});
test.afterEach(() => {
  expect(errors, 'console errors').toEqual([]);
});

async function openPreferences(page: Page, prefs: object = {}) {
  await page.clock.setFixedTime(new Date('2026-10-10T10:00:00+02:00'));
  await page.addInitScript((p) => localStorage.getItem('daily-smile:prefs:v1') ?? localStorage.setItem('daily-smile:prefs:v1', p), JSON.stringify(prefs));
  await page.goto('/#/preferenze');
  await picturesShown(page);
}

const flowerPictures = (page: Page) => page.locator('#flower-list img');
const stylePictures = (page: Page) => page.locator('#style-list img');
const nameOf = (src: string) => src.replace(/^.*\/thumbs\//, '').replace(/\?.*/, '');
const files = async (pictures: Locator) => (await pictures.evaluateAll((els) => els.map((el) => (el as HTMLImageElement).src))).map(nameOf);

/** Every flower and style has its picture, downloaded and drawn, and nothing is moving any more. */
async function picturesShown(page: Page) {
  await expect(flowerPictures(page)).toHaveCount(8);
  await expect(stylePictures(page)).toHaveCount(3);
  const drawn = () => page.locator('#prefs img').evaluateAll((els) => els.every((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0));
  await expect.poll(drawn).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

const settle = (page: Page) => page.locator('#prefs').evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.finish()));

/** Size of a picture as drawn, its scale included. */
const drawnWidth = async (picture: Locator) => (await picture.boundingBox())!.width;

test('the style is chosen from a picture of the whole bouquet, and the flowers follow it', async ({ page }) => {
  await openPreferences(page);
  const styles = page.locator('#style-list');
  const card = (name: string) => styles.locator('.style-card', { hasText: name });
  expect(await files(stylePictures(page))).toEqual(['bouquet-fotografico.webp', 'bouquet-acquerello.webp', 'bouquet-3d.webp']);
  await expect(styles.getByRole('radio', { name: 'Fotografico', exact: true })).toBeChecked();
  await expect(page.locator('#style-hint')).toHaveText('Come dal vivo, in carta kraft.');
  expect(await files(flowerPictures(page))).toContain('rosa-fotografico.webp');

  await card('Acquerello').locator('.style-pic').click(); // on the picture, not on the name
  await expect(styles.getByRole('radio', { name: 'Acquerello', exact: true })).toBeChecked();
  await expect(page.locator('#style-hint')).toHaveText('Inchiostro e colore, in carta crema.');
  await expect.poll(async () => (await files(flowerPictures(page))).every((f) => f.endsWith('-acquerello.webp'))).toBe(true);
  await settle(page);
  // The chosen one stands out: larger, ticked, in bold and underlined; the others are not.
  const look = (name: string) => card(name).evaluate((el) => {
    const name = getComputedStyle(el.querySelector('.style-name')!);
    return { bold: name.fontWeight, underline: name.borderBottomColor, tick: getComputedStyle(el.querySelector('.style-pic')!, '::after').content !== 'none' };
  });
  expect(await look('Acquerello')).toEqual({ bold: '700', underline: 'rgb(255, 122, 89)', tick: true });
  expect(await look('Fotografico')).toEqual({ bold: '400', underline: 'rgba(0, 0, 0, 0)', tick: false });
  expect(await drawnWidth(card('Acquerello').locator('img'))).toBeGreaterThan((await drawnWidth(card('Fotografico').locator('img'))) * 1.1);

  // 3D is a picture too, and its flowers are the photo ones: nothing of the 3D code is needed here.
  await card('3D').click();
  await expect(page.locator('#style-hint')).toHaveText('Un bouquet da girare con il dito.');
  await expect.poll(async () => (await files(flowerPictures(page))).every((f) => f.endsWith('-fotografico.webp'))).toBe(true);
  await expect(page.locator('#prefs canvas')).toHaveCount(0);

  await page.reload();
  await expect(styles.getByRole('radio', { name: '3D', exact: true })).toBeChecked();
  await expect(page.locator('#style-hint')).toHaveText('Un bouquet da girare con il dito.');
});

test('the style comes right above the flowers it changes, evenly spaced', async ({ page }) => {
  await openPreferences(page);
  const blocks = await page.locator('#prefs > :is(section, fieldset)').evaluateAll((els) => els.map((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    return { title: el.querySelector('.kicker')?.textContent ?? el.className, top, bottom };
  }));
  // In the page, so for the keyboard and screen readers too, and on screen.
  const order = ['Arriva ogni giorno alle', 'Stile dei fiori', 'Fiori preferiti', 'Colori', 'preview', 'Sfondo', 'Lingua'];
  expect(blocks.map((b) => b.title)).toEqual(order);
  expect(blocks.slice(1).map((b, i) => Math.round(b.top - blocks[i]!.bottom))).toEqual(order.slice(1).map(() => 22));
});

test('flowers are picked from their picture, four to a row', async ({ page }) => {
  await openPreferences(page, { flowers: ['rosa'] });
  const card = (name: string) => page.locator('.flower-card', { hasText: name });
  const look = (name: string) => card(name).evaluate((el) => ({
    bold: getComputedStyle(el.querySelector('.flower-name')!).fontWeight,
    faded: Number(getComputedStyle(el.querySelector('.flower-pic img')!).opacity) < 1,
    tick: getComputedStyle(el.querySelector('.flower-pic')!, '::after').content !== 'none',
    box: [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth],
  }));
  const onPicture = { x: 30, y: 30 };
  const noBox = ['rgba(0, 0, 0, 0)', '0px'];
  expect(await look('Rose')).toEqual({ bold: '700', faded: false, tick: true, box: noBox });
  expect(await look('Margherite')).toEqual({ bold: '400', faded: true, tick: false, box: noBox });
  expect(await drawnWidth(card('Rose').locator('img'))).toBeGreaterThan((await drawnWidth(card('Margherite').locator('img'))) * 1.15);

  await card('Margherite').click({ position: onPicture });
  await expect(page.getByRole('checkbox', { name: 'Margherite', exact: true })).toBeChecked();
  await settle(page);
  expect(await look('Margherite')).toEqual({ bold: '700', faded: false, tick: true, box: noBox });
  await card('Rose').click({ position: onPicture });
  await settle(page);
  expect(await look('Rose')).toEqual({ bold: '400', faded: true, tick: false, box: noBox });

  const rows = await page.locator('.flower-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect([...new Set(rows)].map((top) => rows.filter((r) => r === top).length)).toEqual([4, 4]);
});

test('flowers and styles are chosen with the keyboard, and the focus is easy to see', async ({ page }) => {
  await openPreferences(page, { flowers: ['rosa'] });
  const ring = (selector: string) => page.locator(`${selector}:has(:focus-visible)`).evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
  });
  const seen = { style: 'solid', width: '3px', color: 'rgb(42, 36, 64)' }; // the ink of the text, by day

  // One stop for the styles, the arrows choose.
  await page.locator('#prefs button[type=submit]').focus();
  await page.keyboard.press('Tab');
  const style = (name: string) => page.locator('#style-list').getByRole('radio', { name, exact: true });
  await expect(style('Fotografico')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(style('Acquerello')).toBeFocused();
  await expect(style('Acquerello')).toBeChecked();
  expect(await ring('.style-card')).toEqual(seen);

  // Then the flowers, one by one.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: 'Rose', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const tulips = page.getByRole('checkbox', { name: 'Tulipani', exact: true });
  await expect(tulips).toBeFocused();
  expect(await ring('.flower-card')).toEqual(seen);
  await page.keyboard.press('Space');
  await expect(tulips).toBeChecked();
  await page.keyboard.press('Space');
  await expect(tulips).not.toBeChecked();

  await page.getByLabel('Colori realistici').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#theme-list :focus')).toHaveCount(1);
});

for (const [lang, label] of [['it', `Versione ${version}`], ['en', `Version ${version}`]] as const) {
  test(`the version is at the foot of Preferences (${lang})`, async ({ page }) => {
    await openPreferences(page, { lang });
    const line = page.locator('#version');
    await expect(line).toHaveText(label);
    await line.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const [box, tabs, last] = [(await line.boundingBox())!, (await page.locator('.tabs').boundingBox())!, (await page.locator('#lang-list').boundingBox())!];
    expect(box.y, 'last on the page').toBeGreaterThan(last.y + last.height);
    expect(box.y + box.height, 'above the tab bar').toBeLessThanOrEqual(tabs.y);
    await expect(line).toHaveCSS('text-align', 'center');
  });

  test(`everything fits a 320px phone, chosen or not, and is easy to tap (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const flowers of [['rosa'], ['rosa', 'tulipano', 'margherita', 'girasole', 'peonia', 'lavanda', 'ranuncolo', 'gerbera']]) {
      await openPreferences(page, { lang });
      await page.evaluate(([f, l]) => localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ flowers: f, lang: l })), [flowers, lang] as const);
      await page.reload();
      await picturesShown(page);
      for (const style of ['acquerello', '3d', 'fotografico']) {
        await page.locator(`#style-list label:has([value='${style}'])`).click();
        await settle(page);
        const problems = await page.evaluate(() => {
          const found: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth) found.push(`page ${document.documentElement.scrollWidth}px wide`);
          for (const card of document.querySelectorAll('.flower-card, .style-card')) {
            const box = card.getBoundingClientRect();
            const name = card.querySelector('.flower-name, .style-name')!;
            const range = document.createRange();
            range.selectNodeContents(name);
            const words = range.getBoundingClientRect();
            if (words.left < box.left - 0.5 || words.right > box.right + 0.5) found.push(`"${name.textContent}" ${words.width} in ${box.width}`);
            if (range.getClientRects().length > 1) found.push(`"${name.textContent}" on two lines`);
            if (box.width < 44 || box.height < 44) found.push(`"${name.textContent}" is ${box.width}x${box.height}`);
          }
          const hint = document.querySelector('#style-hint')!;
          if (hint.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(hint).lineHeight || '17')) found.push('hint on two lines');
          return found;
        });
        expect(problems, `${lang}, ${style}`).toEqual([]);
      }
    }
  });
}

test('the pictures are downloaded only when Preferences is opened, and only those of the chosen style', async ({ page }) => {
  const thumbs: string[] = [];
  page.on('request', (r) => {
    const { pathname, search } = new URL(r.url());
    if (pathname.startsWith('/sprites/thumbs/') && !r.serviceWorker()) thumbs.push(pathname + search);
  });
  await page.clock.setFixedTime(new Date('2026-10-10T10:00:00+02:00'));
  await page.goto('/');
  await expect(page.locator('#stage')).toHaveAttribute('data-renderer', '2d');
  await page.getByRole('link', { name: 'Fiori' }).click();
  await expect(page.locator('#view-fiori')).toBeVisible();
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(page.locator('#view-oggi')).toBeVisible();
  expect(thumbs).toEqual([]);

  await page.getByRole('link', { name: 'Preferenze' }).click();
  await picturesShown(page);
  expect(thumbs).toHaveLength(3 + 8);
  for (const url of thumbs) expect(url).toMatch(/^\/sprites\/thumbs\/(bouquet-[a-z0-9]+|[a-z]+-fotografico)\.webp\?v=[0-9a-f]{10}$/);
  // Coming back asks for nothing new.
  await page.getByRole('link', { name: 'Oggi' }).click();
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await expect(page.locator('#view-preferenze')).toBeVisible();
  expect(thumbs).toHaveLength(3 + 8);
});

test('offline the pictures already seen are still there, and one that cannot be downloaded leaves the old one', async ({ page, context }) => {
  await openPreferences(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // From here on the service worker answers, and keeps what it downloads.
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.reload();
  await picturesShown(page);
  const kept = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).filter((r) => r.url.includes('/sprites/thumbs/')).length))).reduce((a, b) => a + b, 0));
  await expect.poll(kept).toBe(3 + 8);

  await context.setOffline(true);
  await page.reload();
  await picturesShown(page);
  await page.locator('#style-list').getByText('Acquerello', { exact: true }).click(); // never downloaded
  await expect(page.locator('#style-hint')).toHaveText('Inchiostro e colore, in carta crema.');
  await expect.poll(() => errors.filter((e) => e.startsWith('Failed to load resource')).length).toBeGreaterThanOrEqual(8);
  expect(await files(flowerPictures(page))).toContain('rosa-fotografico.webp');
  await picturesShown(page);

  // Back online, opening Preferences again is enough.
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Fiori' }).click();
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await expect.poll(async () => (await files(flowerPictures(page))).every((f) => f.endsWith('-acquerello.webp'))).toBe(true);
  errors.splice(0, Infinity, ...errors.filter((e) => !/net::ERR_(FAILED|INTERNET_DISCONNECTED)/.test(e)));
});
