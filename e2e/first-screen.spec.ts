import { expect, test, type Locator, type Page } from '@playwright/test';
import { MESSAGES, MESSAGES_EN } from '../shared/messages';

// A common phone, no scrolling: the whole card and the notification invite sit above the tab bar.
test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT', viewport: { width: 390, height: 844 } });

async function open(page: Page, prefs?: object) {
  if (prefs) await page.addInitScript((p) => localStorage.setItem('daily-smile:prefs:v1', p), JSON.stringify(prefs));
  await page.clock.setFixedTime(new Date('2026-10-13T08:30:00+02:00'));
  await page.goto('/');
  await expect(page.locator('#stage canvas')).toBeVisible({ timeout: 30_000 });
  await page.locator('.card').evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
}

async function aboveTabs(page: Page, el: Locator) {
  const box = await el.boundingBox();
  const tabs = await page.locator('.tabs').boundingBox();
  expect(box, 'element on screen').not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(tabs!.y);
}

test('first screen: signature, share and the notification invite are above the tab bar', async ({ page }) => {
  await open(page);
  const invite = page.locator('#invite');
  await expect(invite).toBeVisible();
  await expect(invite).toHaveText('Ricevilo ogni giorno alle 08:00');
  await expect(invite).toHaveAttribute('href', '#/preferenze');
  await expect(page.locator('#next')).toBeHidden();
  for (const el of [page.locator('.sign'), page.locator('#share'), invite]) await aboveTabs(page, el);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await invite.click();
  await expect(page.locator('#view-preferenze')).toBeVisible();
});

test('with the notification on there is no invite, only the reminder line', async ({ page }) => {
  await open(page, { notifications: true, time: '18:30' });
  await expect(page.locator('#invite')).toBeHidden();
  await expect(page.locator('#next')).toHaveText('Promemoria ogni giorno alle 18:30');
  await aboveTabs(page, page.locator('#share'));
});

for (const [width, height] of [[360, 640], [390, 664]] as const) {
  test(`small phone, ${width}x${height}: even the longest message ends above the tab bar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    // The date above the bouquet already says the day: the card's title is only read aloud.
    await expect(page.locator('#card-title')).toHaveText('Per te · martedì 13 ottobre');
    expect((await page.locator('#card-title').boundingBox())!.height).toBeLessThanOrEqual(1);
    await page.evaluate(() => document.fonts.ready);
    const tallest = await page.locator('#message').evaluate((el, messages) => {
      const height = (m: string) => ((el.textContent = m), el.getBoundingClientRect().height);
      const longest = messages.map((m) => ({ m, h: height(m) })).reduce((a, b) => (b.h > a.h ? b : a)).m;
      height(longest);
      return longest;
    }, [...MESSAGES, ...MESSAGES_EN]);
    expect(tallest.length).toBeGreaterThan(80);
    await aboveTabs(page, page.locator('#message'));
  });
}

test('the stage is lower on short screens and taller only on wide ones with room to spare', async ({ page }) => {
  await open(page);
  // Without the height it gains from a short message.
  await page.locator('.stage-wrap').evaluate((el) => (el.style.flex = 'none'));
  for (const [width, height, wanted] of [[390, 664, 236], [600, 700, 236], [1280, 780, 236], [390, 844, 284], [1280, 859, 284], [1280, 860, 312]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.stage-wrap'), `${width}x${height}`).toHaveCSS('height', `${wanted}px`);
  }
});
