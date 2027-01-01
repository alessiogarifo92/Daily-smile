import { expect, test, type Locator, type Page } from '@playwright/test';
import jsQR from 'jsqr';

test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT', viewport: { width: 390, height: 780 } });

const LINK = 'http://localhost:4173/';
/** An address as long as the real one: it makes a denser code and wraps when shown whole. */
const LONG = 'https://daily-smile-for-me.some-account.workers.example/';
async function onLongAddress(page: Page) {
  await page.route(`${LONG}**`, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(LONG, LINK) }) }));
}
const evidence = process.env.EVIDENCE_DIR;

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

type Sheet = 'ok' | 'cancel' | 'fail' | 'none';
/** A share sheet and a clipboard that do as told and write down what they are given. */
async function device(page: Page, sheet: Sheet, clipboard: 'ok' | 'fail' = 'ok') {
  await page.addInitScript(([sheet, clipboard]) => {
    const calls: unknown[] = ((window as unknown as { calls: unknown[] }).calls = []);
    const share = async (data: unknown) => {
      calls.push({ share: data });
      if (sheet !== 'ok') throw new DOMException('no', sheet === 'cancel' ? 'AbortError' : 'NotAllowedError');
    };
    Object.defineProperty(navigator, 'share', { value: sheet === 'none' ? undefined : share });
    const writeText = async (text: string) => {
      calls.push({ copy: text });
      if (clipboard === 'fail') throw new DOMException('no', 'NotAllowedError');
    };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
  }, [sheet, clipboard] as const);
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);

const view = (page: Page) => page.getByRole('dialog', { name: 'Condividi Daily Smile' });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('daily-smile:share:v1') ?? 'null') as Record<string, unknown> | null);
const settle = (page: Page) => page.evaluate(async () => {
  await document.fonts.ready;
  document.getAnimations().forEach((a) => a.effect?.getTiming().iterations !== Infinity && a.finish());
});

async function openFromPreferences(page: Page, home = '/') {
  await page.clock.setFixedTime(new Date('2027-01-10T15:00:00+01:00'));
  await page.goto(`${home}#/preferenze`);
  await page.getByRole('button', { name: 'Condividi Daily Smile' }).click();
  await expect(view(page)).toBeVisible();
  await settle(page);
}

/** Today, with this much already remembered about the card. */
async function openToday(page: Page, state: object | null, { at = '2027-01-10T15:00:00+01:00', home = '/' } = {}) {
  await page.clock.setFixedTime(new Date(at));
  if (state) await page.addInitScript((s) => localStorage.getItem('daily-smile:share:v1') ?? localStorage.setItem('daily-smile:share:v1', s), JSON.stringify(state));
  await page.goto(home);
  await expect(page.locator('#stage canvas')).toBeVisible({ timeout: 30_000 });
}
const REGULAR = { days: 2, lastDay: '2027-01-09' };
const card = (page: Page) => page.locator('#share-card');
/** The card at once, for tests that are not about when it comes. */
const showCard = (page: Page) => page.evaluate(() => (document.getElementById('share-card')!.hidden = false));

/** Reads the code from the pixels on screen, as a phone's camera would. */
async function decode(page: Page, qr: Locator): Promise<string | undefined> {
  const png = (await qr.screenshot({ scale: 'css' })).toString('base64');
  const { dark, width, height } = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let dark = ''; // one character a pixel: quick to hand over
    for (let i = 0; i < data.length; i += 4) dark += data[i]! + data[i + 1]! + data[i + 2]! < 384 ? '1' : '0';
    return { dark, width: img.width, height: img.height };
  }, png);
  const data = new Uint8ClampedArray(dark.length * 4).fill(255);
  for (let i = 0; i < dark.length; i++) if (dark[i] === '1') data.fill(0, i * 4, i * 4 + 3);
  return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data;
}

/** Everything visible in the view is on screen, in one piece and apart from the rest. */
async function fits(page: Page) {
  const report = await view(page).evaluate((dialog) => {
    const parts = [...dialog.querySelectorAll<HTMLElement>('.share-title, .share-qr, .share-scan, .share-failed:not(:empty), .share-link, .share-btn')].filter((el) => el.offsetParent && el.getBoundingClientRect().height > 0);
    const boxes = parts.map((el) => ({ name: el.id || el.className, r: el.getBoundingClientRect() }));
    const out = boxes.filter(({ r }) => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight).map((b) => b.name);
    const overlap = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.name}/${b.name}`));
    return { out, overlap, scrolls: dialog.scrollHeight > dialog.clientHeight };
  });
  expect(report).toEqual({ out: [], overlap: [], scrolls: false });
}

const shot = async (page: Page, name: string) => {
  if (evidence) await page.screenshot({ path: `${evidence}/${name}.png` });
};

test('Preferences: the row opens the code full screen, and it reads as the link', async ({ page }) => {
  await device(page, 'ok');
  await page.clock.setFixedTime(new Date('2027-01-10T15:00:00+01:00'));
  await page.goto('/#/preferenze');
  await expect(page.locator('#style-list img')).toHaveCount(3);
  await settle(page);
  await shot(page, '01-preferences-row');
  await page.getByRole('button', { name: 'Condividi Daily Smile' }).click();
  await settle(page);
  expect(await view(page).boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 780 });
  await expect(page.locator('#share-address')).toHaveText('localhost:4173');
  await expect(page.locator('.share-app #share-qr svg')).toBeVisible();
  expect(await decode(page, page.locator('#share-qr'))).toBe(LINK);
  await fits(page);
  await shot(page, '02-full-view');

  await view(page).getByRole('button', { name: 'Condividi' }).click();
  await expect.poll(() => calls(page)).toEqual([{ share: { title: 'Daily Smile', url: LINK } }]);
  await expect.poll(async () => (await stored(page))?.shared).toBe(true);
});

test('closing the share sheet says nothing', async ({ page }) => {
  await device(page, 'cancel');
  await openFromPreferences(page);
  await view(page).getByRole('button', { name: 'Condividi' }).click();
  await expect.poll(async () => (await calls(page)).length).toBe(1);
  await expect(page.locator('#share-copy')).toHaveText('Copia link');
  await expect(page.locator('#share-failed')).toBeEmpty();
  expect(await stored(page)).toBeNull();
});

test('a share sheet that fails copies the link instead', async ({ page }) => {
  await device(page, 'fail');
  await openFromPreferences(page);
  await view(page).getByRole('button', { name: 'Condividi' }).click();
  await expect(page.locator('#share-copy')).toHaveText('Link copiato');
  expect((await calls(page)).at(-1)).toEqual({ copy: LINK });
});

test('without a share sheet only the copy is offered, as the main button', async ({ page }) => {
  await device(page, 'none');
  await openFromPreferences(page);
  await expect(page.locator('#share-send')).toBeHidden();
  await fits(page);
  await shot(page, '03-no-share-sheet');
  await page.locator('#share-copy').click();
  await expect(page.locator('#share-copy')).toHaveText('Link copiato');
  await expect(page.locator('#share-copy')).toHaveText('Copia link', { timeout: 6000 }); // it does not stay
  expect(await calls(page)).toEqual([{ copy: LINK }]);
});

test('Back closes the view on the same tab, and closing it leaves no step behind', async ({ page }) => {
  await device(page, 'ok');
  await page.goto('/');
  await page.getByRole('link', { name: 'Preferenze' }).click();
  const row = page.getByRole('button', { name: 'Condividi Daily Smile' });
  await row.click();
  await expect(view(page)).toBeVisible();
  await page.goBack();
  await expect(view(page)).toBeHidden();
  await expect(page.locator('#view-preferenze')).toBeVisible();

  for (const close of [() => page.getByRole('button', { name: 'Chiudi' }).click(), () => page.keyboard.press('Escape')]) {
    await row.click();
    await expect(view(page)).toBeVisible();
    await close();
    await expect(view(page)).toBeHidden();
    await expect(row).toBeFocused();
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  }

  // Reloaded while open: still open, and Back still closes it.
  await row.click();
  await page.reload();
  await expect(view(page)).toBeVisible();
  await page.goBack();
  await expect(view(page)).toBeHidden();
  await expect(page.locator('#view-preferenze')).toBeVisible();

  await page.goBack(); // one step to the tab before, no more
  await expect(page.locator('#view-oggi')).toBeVisible();
});

test.describe('on an address as long as the real one', () => {
  test.use({ serviceWorkers: 'block' });

  for (const [width, height] of [[390, 780], [360, 640], [320, 568], [844, 390], [640, 360], [568, 320], [1280, 800]] as const) {
    test(`both views fit ${width}x${height}, also when the copy fails`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await device(page, 'ok', 'fail');
      await onLongAddress(page);
      await openFromPreferences(page, LONG);
      await expect(page.locator('#share-address')).toHaveText('daily-smile-for-me…workers.example');
      for (const look of ['full', 'sheet'] as const) {
        if (look === 'sheet') {
          await page.keyboard.press('Escape');
          await expect.poll(() => page.evaluate(() => history.state)).toBeNull(); // its step in the history is gone
          await page.goto(`${LONG}#/oggi`);
          await showCard(page);
          await page.locator('#share-card-open').click();
          await settle(page);
        }
        await expect(page.locator('#share-app')).toHaveAttribute('data-look', look);
        await fits(page);
        expect(await decode(page, page.locator('#share-qr')), look).toBe(LONG);
        await shot(page, `10-${look}-${width}x${height}`);
        await page.locator('#share-copy').click();
        await expect(page.locator('#share-failed')).toHaveText('Non riesco a copiare il link. Copialo da qui:');
        await expect(page.locator('#share-link')).toHaveText(LONG);
        await expect(page.locator('#share-link')).toHaveCSS('user-select', 'all');
        await fits(page);
        await shot(page, `11-${look}-${width}x${height}-copy-failed`);
      }
    });
  }

  for (const [width, height] of [[390, 780], [375, 667], [360, 640], [844, 390]] as const) {
    test(`the card on Today covers nothing on ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await onLongAddress(page);
      await openToday(page, REGULAR, { home: LONG });
      if (height < 500) await page.locator('#message').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top - 40)); // sideways the message is further down
      await settle(page);
      await expect(card(page)).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(700); // the page slides up to it
      await settle(page);
      const [message, article, box] = await Promise.all(['#message', '.card', '#share-card'].map(async (s) => (await page.locator(s).boundingBox())!));
      expect(message!.y, 'the message is still on screen').toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(article!.y + article!.height);
      expect((await page.locator('#share-card-title').boundingBox())!.height, 'its title on one line').toBeLessThan(30);
      await shot(page, `08-card-${width}x${height}`);
      // Scrolled to the end, all of it is clear of the tab bar.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const end = (await card(page).boundingBox())!;
      expect(end.y + end.height).toBeLessThanOrEqual((await page.locator('.tabs').boundingBox())!.y);
      expect(await decode(page, page.locator('#share-card-qr'))).toBe(LONG);
    });
  }
});

test('Today: the card comes once the message is read, in its own room', async ({ page }) => {
  await device(page, 'ok');
  await openToday(page, REGULAR);
  await expect(card(page)).toBeHidden();
  await settle(page);
  const before = await page.locator('#message').evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await expect(card(page)).toBeVisible({ timeout: 20_000 });
  // Nothing moved on the page, it only slid up; the message and the card are both in full view.
  expect(await page.locator('#message').evaluate((el) => el.getBoundingClientRect().top + scrollY)).toBeCloseTo(before, 0);
  const tabs = (await page.locator('.tabs').boundingBox())!;
  await expect.poll(async () => { const b = (await card(page).boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(tabs.y);
  const [message, article, box] = await Promise.all(['#message', '.card', '#share-card'].map(async (s) => (await page.locator(s).boundingBox())!));
  expect(message!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(article!.y + article!.height);
  await settle(page);
  expect(await decode(page, page.locator('#share-card-qr'))).toBe(LINK);
  await shot(page, '04-card-on-today');
  expect(await stored(page)).toMatchObject({ days: 3, shown: 1, shownOn: '2027-01-10', dismissed: 0, shared: false });

  // Only on Today.
  await page.getByRole('link', { name: 'Fiori' }).click();
  await expect(card(page)).toBeHidden();
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(card(page)).toBeVisible();

  // Its button opens the sheet; closed without sharing the card stays, after sharing it goes for good.
  const button = card(page).getByRole('button', { name: 'Condividi Daily Smile' });
  await button.click();
  await expect(page.locator('#share-app-title')).toHaveText('Condividi Daily Smile');
  await settle(page);
  await shot(page, '05-sheet');
  await page.mouse.click(195, 60); // the backdrop
  await expect(view(page)).toBeHidden();
  await expect(card(page)).toBeVisible();
  await button.click();
  await page.locator('#share-send').click();
  await expect.poll(async () => (await stored(page))?.shared).toBe(true);
  await page.goBack();
  await expect(view(page)).toBeHidden();
  await expect(card(page)).toBeHidden();
});

test('the handle of the sheet closes it with a tap or a drag down, not with a small one', async ({ page }) => {
  await device(page, 'ok');
  await page.goto('/');
  await showCard(page);
  const drag = async (by: number) => {
    await page.locator('#share-card-open').click();
    await settle(page);
    const { x, y, width } = (await page.locator('#share-close').boundingBox())!;
    await page.mouse.move(x + width / 2, y + 14);
    await page.mouse.down();
    await page.mouse.move(x + width / 2, y + 14 + by, { steps: 4 });
    await page.mouse.up();
  };
  await drag(120);
  await expect(view(page)).toBeHidden();
  await drag(30);
  await expect(view(page)).toBeVisible();
  await expect(page.locator('#share-app')).toHaveCSS('translate', 'none');
  await page.getByRole('button', { name: 'Chiudi' }).click();
  await expect(view(page)).toBeHidden();
});

test('the card can be dismissed and is not back on the same day', async ({ page }) => {
  await openToday(page, { ...REGULAR, days: 9, shown: 1, shownOn: '2027-01-03', dismissed: 0 });
  await expect(card(page)).toBeVisible({ timeout: 20_000 });
  await card(page).getByRole('button', { name: 'Non ora' }).click();
  await expect(card(page)).toBeHidden();
  expect(await stored(page)).toMatchObject({ shown: 2, dismissed: 1 });
  await page.reload();
  await expect(page.locator('#stage canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(8000);
  await expect(card(page)).toBeHidden();
});

for (const [why, state] of [
  ['on the first day', null],
  ['after sharing', { ...REGULAR, days: 9, shared: true }],
  ['after two dismissals', { ...REGULAR, days: 30, shown: 2, shownOn: '2026-12-01', dismissed: 2 }],
] as const) {
  test(`no card ${why}`, async ({ page }) => {
    await openToday(page, state);
    await expect.poll(async () => (await stored(page))?.lastDay, { timeout: 20_000 }).toBe('2027-01-10'); // read, and decided
    await expect(card(page)).toBeHidden();
  });
}

test('sharing the message stays a separate thing: only the text, no link', async ({ page }) => {
  await device(page, 'ok');
  await page.goto('/');
  const message = await page.locator('#message').textContent();
  await page.getByRole('button', { name: 'Condividi il messaggio' }).click();
  await expect.poll(() => calls(page)).toEqual([{ share: { title: 'Daily Smile', text: `${message} — Daily Smile` } }]);
  expect(await stored(page)).toBeNull();
});

test.describe('in English, at night', () => {
  test.use({ locale: 'en-US' });
  test('the same, translated and readable on dark', async ({ page }) => {
    await device(page, 'ok');
    await page.clock.setFixedTime(new Date('2027-01-10T22:30:00+01:00'));
    await page.goto('/#/preferenze');
    await expect(page.locator('#style-list img')).toHaveCount(3);
    await settle(page);
    await shot(page, '06-preferences-night-en');
    await page.getByRole('button', { name: 'Share Daily Smile' }).click();
    await expect(page.getByRole('dialog', { name: 'Share Daily Smile' })).toBeVisible();
    await expect(page.locator('#share-send')).toHaveText('Share');
    await page.locator('#share-copy').click();
    await expect(page.locator('#share-copy')).toHaveText('Link copied');
  });
  test('the card too', async ({ page }) => {
    await openToday(page, REGULAR, { at: '2027-01-10T22:30:00+01:00' });
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await expect(card(page)).toContainText('Made you smile?');
    expect((await page.locator('#share-card-title').boundingBox())!.height, 'on one line').toBeLessThan(30);
    await page.waitForTimeout(700); // the page slides up to it
    await settle(page);
    await shot(page, '07-card-night-en');
  });
});
