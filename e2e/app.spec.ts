import { expect, test, type Page, type Request } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT' });
// Every test except the English one below runs on an Italian phone.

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

/** Failed downloads a test causes on purpose; any other error, an uncaught one above all, still counts. */
function dropNetworkErrors() {
  const failed = /^Failed to load resource: net::ERR_(FAILED|INTERNET_DISCONNECTED)/;
  errors.splice(0, Infinity, ...errors.filter((e) => !failed.test(e)));
}

async function openAt(page: Page, isoLocal: string, path = '/') {
  await page.clock.setFixedTime(new Date(isoLocal));
  await page.goto(path);
  if (path === '/') await expect(page.locator('#stage canvas')).toBeVisible({ timeout: 30_000 }); // the 3D code is downloaded on demand
}

/** True once the WebGL canvas holds more than one colour, i.e. the bouquet was drawn. */
async function bouquetDrawn(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#stage canvas');
    if (!c) return false;
    const probe = document.createElement('canvas');
    probe.width = 64;
    probe.height = 64;
    const ctx = probe.getContext('2d')!;
    ctx.drawImage(c, 0, 0, 64, 64);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    const colours = new Set<number>();
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 0) colours.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
    return colours.size > 50;
  });
}

test('at night the app is dark and shows today’s message and a 3D bouquet', async ({ page }) => {
  await openAt(page, '2026-10-10T22:30:00+02:00');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'notte');
  await expect(page.locator('#greeting')).toHaveText('Dolce notte');
  await expect(page.locator('#today')).toHaveText('sabato 10 ottobre');
  await expect(page.locator('#message')).not.toBeEmpty();
  await expect(page.locator('#bouquet-desc')).toContainText('Il bouquet di oggi:');
  // Software WebGL on CI runners needs up to ~20 s for the first frame.
  await expect.poll(() => bouquetDrawn(page), { timeout: 30_000 }).toBe(true);
});

test('in the morning the background is light', async ({ page }) => {
  await openAt(page, '2026-10-10T08:15:00+02:00');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'mattina');
  await expect(page.locator('#greeting')).toHaveText('Buongiorno');
  // Retries until the 0.6 s background transition has finished.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 238, 228)');
});

test('the same day gives the same bouquet, the next day a different message', async ({ page }) => {
  await openAt(page, '2026-10-10T10:00:00+02:00');
  const desc = await page.locator('#bouquet-desc').textContent();
  const msg = await page.locator('#message').textContent();
  await page.reload();
  await expect(page.locator('#bouquet-desc')).toHaveText(desc!);
  await page.clock.setFixedTime(new Date('2026-10-11T10:00:00+02:00'));
  await page.reload();
  await expect(page.locator('#message')).not.toHaveText(msg!);
});

test('preferences are saved and shape the bouquet', async ({ page }) => {
  await openAt(page, '2026-10-10T19:00:00+02:00');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'sera');
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await expect(page.getByRole('heading', { name: 'Come ti piace il bouquet?' })).toBeVisible();

  // Keep only peonies.
  await page.getByLabel('Peonie', { exact: true }).check();
  for (const name of ['Rose', 'Tulipani', 'Girasoli', 'Ranuncoli']) await page.getByLabel(name, { exact: true }).uncheck();
  for (const name of ['Rose', 'Tulipani', 'Margherite', 'Girasoli', 'Lavanda', 'Ranuncoli', 'Gerbere']) await expect(page.getByLabel(name, { exact: true })).not.toBeChecked();

  // The last flower cannot be removed.
  await page.getByLabel('Peonie', { exact: true }).click(); // refused by the app, so not .uncheck()
  await expect(page.getByLabel('Peonie', { exact: true })).toBeChecked();
  await expect(page.locator('#pick-status')).toHaveText('Tieni almeno un fiore.');

  // Colours: lilac only.
  await page.getByRole('button', { name: 'Lilla' }).click();
  for (const name of ['Corallo', 'Giallo sole', 'Magenta', 'Bianco panna']) await page.getByRole('button', { name }).click();
  await expect(page.getByRole('button', { name: 'Lilla' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Corallo' })).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: '15 minuti dopo' }).click();
  await expect(page.locator('#time-h')).toHaveValue('08');
  await expect(page.locator('#time-m')).toHaveValue('15');
  await page.getByText('Chiaro', { exact: true }).click();
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.locator('#prefs-status')).toContainText('Preferenze salvate');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'mattina');

  await page.reload();
  await page.getByRole('link', { name: 'Oggi' }).click();
  // Light theme forced at 19:00: the background is light, the greeting still follows the clock.
  await expect(page.locator('#greeting')).toHaveText('Buonasera');
  await expect(page.locator('#bouquet-desc')).toHaveText('Il bouquet di oggi: peonie lilla.');
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await expect(page.locator('#time-h')).toHaveValue('08');
  await expect(page.locator('#time-m')).toHaveValue('15');
  await expect(page.getByLabel('Peonie', { exact: true })).toBeChecked();
});

test('flowers and colours save on their own and the preview follows, with realistic colours', async ({ page }) => {
  await openAt(page, '2026-10-10T10:00:00+02:00', '/#/preferenze');
  await expect(page.getByLabel('Colori realistici')).toBeChecked();
  // Only sunflowers, in cream and red: with realistic colours the sunflowers come out red.
  await page.getByLabel('Girasoli', { exact: true }).check();
  for (const name of ['Rose', 'Tulipani', 'Ranuncoli']) await page.getByLabel(name, { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Rosso' }).click();
  for (const name of ['Corallo', 'Giallo sole', 'Magenta']) await page.getByRole('button', { name }).click();
  await expect(page.locator('#pick-status')).toHaveText('Salvato ✓');
  await expect(page.locator('#prefs-preview')).toHaveText('Anteprima di oggi: girasoli rossi.');
  // Colour names are on screen, not only in the accessible label.
  await expect(page.locator('.swatch-name', { hasText: 'Bianco panna' })).toBeVisible();

  // Realism off: the user's cream is allowed again on some day, and the choice is kept.
  await page.getByLabel('Colori realistici').uncheck();
  await page.reload();
  await expect(page.getByLabel('Colori realistici')).not.toBeChecked();
  await expect(page.getByLabel('Girasoli', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Rose', { exact: true })).not.toBeChecked();
  // No Save pressed, yet Today shows the new bouquet.
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(page.locator('#bouquet-desc')).toContainText('girasoli');
  await expect(page.locator('#bouquet-desc')).not.toContainText('rose');
});

test('flower style: photographic by default, watercolour and 3D on request, every flower in 2D', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ flowers: ['rosa'], colors: ['rosso', 'panna'] }));
  });
  await openAt(page, '2026-10-10T10:00:00+02:00');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-renderer', '2d');
  await expect(stage.locator('canvas')).toHaveCount(1);
  await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', 'fotografico');

  // Switch to 3D in Preferences: no reload, the Today tab redraws in 3D.
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await expect(page.getByLabel('Fotografico')).toBeChecked();
  await page.locator('#style-list').getByText('3D', { exact: true }).click();
  await expect(page.locator('#pick-status')).toHaveText('Salvato ✓');
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(stage).toHaveAttribute('data-renderer', '3d', { timeout: 30_000 });
  await expect(stage.locator('canvas')).toHaveCount(1);

  // On to watercolour, then add gerberas and peonies: every flower has sprites, so it stays in 2D
  // (the 3D fallback for a stem without sprites is covered by the unit tests).
  await page.getByRole('link', { name: 'Preferenze' }).click();
  const sprites: string[] = [];
  const downloading = new Set<Request>();
  page.on('request', (r) => {
    if (!/\/sprites\/(?!thumbs\/)/.test(r.url())) return; // the small pictures of Preferences are not the bouquet's
    sprites.push(new URL(r.url()).pathname + new URL(r.url()).search);
    downloading.add(r);
  });
  page.on('requestfinished', (r) => downloading.delete(r));
  page.on('requestfailed', (r) => downloading.delete(r));
  await page.locator('#style-list').getByText('Acquerello', { exact: true }).click();
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(stage).toHaveAttribute('data-renderer', '2d');
  await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', 'acquerello');
  // Only the chosen style is downloaded, at an address that changes with its content.
  expect(sprites.length).toBeGreaterThan(5);
  for (const s of sprites) expect(s).toMatch(/^\/sprites\/acquerello\/[a-z0-9-]+\.webp\?v=[0-9a-f]{10}$/);
  await page.getByRole('link', { name: 'Preferenze' }).click();
  await page.getByLabel('Gerbere', { exact: true }).check();
  await page.getByLabel('Peonie', { exact: true }).check();
  await page.getByLabel('Rose', { exact: true }).uncheck();
  await page.getByRole('link', { name: 'Oggi' }).click();
  // The stage was already in 2D: only the requests tell when the new flowers are being fetched.
  await expect.poll(() => sprites.some((s) => s.includes('/peonia-') || s.includes('/gerbera-')), { message: 'sprites of the new flowers' }).toBe(true);
  // Leaving now would cut their downloads short ('networkidle' fires once per page load, so it would not wait).
  await expect.poll(() => downloading.size, { message: 'sprites still downloading' }).toBe(0);
  await expect(stage).toHaveAttribute('data-renderer', '2d', { timeout: 30_000 });
});

test('the control under the bouquet changes the style and agrees with Preferences', async ({ page }) => {
  await openAt(page, '2026-10-10T10:00:00+02:00');
  const stage = page.locator('#stage');
  const group = page.getByRole('radiogroup', { name: 'Stile dei fiori' });
  await expect(group.getByRole('radio')).toHaveCount(3);
  const onToday = (name: string) => group.getByRole('radio', { name, exact: true });
  await expect(onToday('Foto')).toBeChecked();

  // A tap: redrawn in place, and Preferences says the same.
  await group.getByText('Acquerello', { exact: true }).click();
  await expect(onToday('Acquerello')).toBeChecked();
  await expect(onToday('Foto')).not.toBeChecked();
  await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', 'acquerello');
  await expect(stage).toHaveAttribute('data-renderer', '2d');

  // The keyboard: one stop for the whole group, the arrows choose.
  await onToday('Acquerello').focus();
  await page.keyboard.press('ArrowRight');
  await expect(onToday('3D')).toBeFocused();
  await expect(onToday('3D')).toBeChecked();
  await expect(stage).toHaveAttribute('data-renderer', '3d', { timeout: 30_000 });
  await page.keyboard.press('Tab');
  await expect(group.locator(':focus')).toHaveCount(0);

  // From Preferences back to Today, and it is remembered.
  await page.getByRole('link', { name: 'Preferenze' }).click();
  const inPreferences = page.locator('#style-list');
  await expect(inPreferences.getByRole('radio', { name: '3D' })).toBeChecked();
  await inPreferences.getByText('Acquerello', { exact: true }).click();
  await page.getByRole('link', { name: 'Oggi' }).click();
  await expect(onToday('Acquerello')).toBeChecked();
  await page.reload();
  await expect(onToday('Acquerello')).toBeChecked();
});

test('changing style while Today is open redraws the bouquet in place', async ({ page }) => {
  await openAt(page, '2026-10-10T10:00:00+02:00');
  const stage = page.locator('#stage');
  const pick = (style: string) => page.locator(`input[name=style][value='${style}']`).evaluate((el: HTMLInputElement) => el.click());
  const description = await page.locator('#bouquet-desc').textContent();
  await expect.poll(() => bouquetDrawn(page)).toBe(true);
  for (const [style, renderer] of [['acquerello', '2d'], ['3d', '3d'], ['fotografico', '2d']] as const) {
    await pick(style);
    await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', style, { timeout: 30_000 });
    await expect(stage).toHaveAttribute('data-renderer', renderer, { timeout: 30_000 });
    await expect(stage.locator('canvas')).toHaveCount(1);
    await expect.poll(() => bouquetDrawn(page), { timeout: 30_000 }).toBe(true);
    await expect(page.locator('#bouquet-desc')).toHaveText(description!);
  }
  // In a hurry: the last choice wins, however long the others take to load.
  for (const style of ['3d', 'acquerello', '3d', 'fotografico']) await pick(style);
  await page.waitForTimeout(3000);
  await expect(stage).toHaveAttribute('data-renderer', '2d');
  await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', 'fotografico');
  await expect(stage.locator('canvas')).toHaveCount(1);
});

for (const [style, name, files] of [['3d', '3D', '**/assets/bouquet3d-*.js'], ['acquerello', 'Acquerello', '**/sprites/acquerello/**']] as const) {
  test(`a style that cannot be loaded (${name}) leaves the previous bouquet and says so`, async ({ page, context }) => {
    await openAt(page, '2026-10-10T10:00:00+02:00');
    const stage = page.locator('#stage');
    const onToday = page.locator('#style-switch');
    const status = page.locator('#style-status');
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('daily-smile:prefs:v1')!).style);
    await expect(stage).toHaveAttribute('data-renderer', '2d');
    await expect.poll(() => bouquetDrawn(page)).toBe(true);
    await expect(status).toBeEmpty();
    const canvas = await stage.locator('canvas').elementHandle();

    await context.route(files, (r) => r.abort('internetdisconnected')); // the service worker's requests too
    await onToday.getByText(name, { exact: true }).click();
    await expect(status).toHaveText('Non riesco a caricare i fiori. Controlla la connessione e riprova.');
    expect(await canvas!.evaluate((el) => el.isConnected), 'the same bouquet is still there').toBe(true);
    await expect(stage.locator('canvas')).toHaveCount(1);
    await expect(stage).toHaveAttribute('data-renderer', '2d');
    await expect(page.locator('#stage-fallback')).toBeHidden();
    await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', 'fotografico');
    await expect(onToday.getByRole('radio', { name: 'Foto' })).toBeChecked();
    expect(await page.locator('input[name=style]:checked').getAttribute('value')).toBe('fotografico');
    expect(await saved()).toBe('fotografico');

    // From Preferences: the failure shows on Today, where the bouquet is.
    await page.getByRole('link', { name: 'Preferenze' }).click();
    await page.locator('#style-list').getByText(name, { exact: true }).click();
    await page.getByRole('link', { name: 'Oggi' }).click();
    await expect(status).not.toBeEmpty();
    await expect(onToday.getByRole('radio', { name: 'Foto' })).toBeChecked();
    expect(await saved()).toBe('fotografico');

    // Back online the same choice works.
    await context.unroute(files);
    dropNetworkErrors();
    await onToday.getByText(name, { exact: true }).click();
    await expect(page.locator('#view-oggi')).toHaveAttribute('data-style', style);
    await expect(stage).toHaveAttribute('data-renderer', style === '3d' ? '3d' : '2d', { timeout: 30_000 });
    await expect.poll(() => canvas!.evaluate((el) => el.isConnected)).toBe(false);
    await expect(status).toBeEmpty();
    expect(await saved()).toBe(style);
  });
}

test('opened offline with nothing in the cache, Today keeps the message and says the flowers are missing', async ({ page, context }) => {
  await context.route(/\/sprites\/|\/assets\/bouquet3d-/, (r) => r.abort('internetdisconnected'));
  await page.clock.setFixedTime(new Date('2026-10-10T10:00:00+02:00'));
  await page.goto('/');
  await expect(page.locator('#stage')).toHaveAttribute('data-renderer', 'none');
  await expect(page.locator('#style-status')).toHaveText('Non riesco a caricare i fiori. Controlla la connessione e riprova.');
  await expect(page.locator('#stage-fallback')).toBeHidden(); // it blames the device
  await expect(page.locator('#message')).not.toBeEmpty();
  dropNetworkErrors();
});

test('who had chosen the old realistic style finds the photographic one', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ flowers: ['rosa'], colors: ['rosso'], style: 'realistico' })));
  await openAt(page, '2026-10-10T10:00:00+02:00', '/#/preferenze');
  await expect(page.getByLabel('Fotografico')).toBeChecked();
});

test('notification switch is reachable and explains failures instead of crashing', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  await openAt(page, '2026-10-10T09:00:00+02:00', '/#/preferenze');
  const toggle = page.getByLabel('Notifica giornaliera');
  // Preview has no push server: enabling must surface a readable error and stay off.
  if (await toggle.isEnabled()) {
    await toggle.check();
    await page.getByRole('button', { name: 'Salva' }).click();
    // First save waits for the service worker to install: allow for it.
    await expect(page.locator('#prefs-status')).toHaveText(/notifiche|server|push/i, { timeout: 15_000 });
    await page.reload();
    await expect(page.getByLabel('Notifica giornaliera')).not.toBeChecked();
  }
  errors.length = 0; // the failed push-service request is the expected path here
});

test('the time is typed on the numeric keypad, in 24h, and out-of-range values are fixed', async ({ page }) => {
  await openAt(page, '2026-10-10T09:00:00+02:00', '/#/preferenze');
  const hours = page.getByRole('textbox', { name: 'Ore' });
  const minutes = page.getByRole('textbox', { name: 'Minuti' });
  await expect(hours).toHaveAttribute('inputmode', 'numeric');
  await expect(minutes).toHaveAttribute('inputmode', 'numeric');
  await hours.click();
  await page.keyboard.type('21'); // two digits: focus jumps to the minutes
  await expect(minutes).toBeFocused();
  await page.keyboard.type('7');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.locator('#prefs-status')).toContainText('Preferenze salvate');
  await expect(hours).toHaveValue('21');
  await expect(minutes).toHaveValue('07');
  await hours.fill('29');
  await minutes.fill('x9');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(hours).toHaveValue('23');
  await expect(minutes).toHaveValue('09');
  await minutes.fill('');
  await page.getByRole('button', { name: 'Salva' }).click();
  await expect(page.locator('#prefs-status')).toHaveText('Scegli un orario valido.');
});

test.describe('on an English phone', () => {
  test.use({ locale: 'en-US' });

  test('the app speaks English, and the language can be switched in Preferences', async ({ page, context }) => {
    await openAt(page, '2026-10-10T08:30:00+02:00');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#greeting')).toHaveText('Good morning');
    await expect(page.locator('#today')).toHaveText('Saturday 10 October');
    await expect(page.locator('#bouquet-desc')).toContainText('Today’s bouquet:');
    await expect(page.getByRole('link', { name: 'Preferences' })).toBeVisible();
    const styles = page.getByRole('radiogroup', { name: 'Flower style' });
    for (const name of ['Photo', 'Watercolour', '3D']) await expect(styles.getByRole('radio', { name, exact: true })).toBeVisible();
    await context.route('**/assets/bouquet3d-*.js', (r) => r.abort('internetdisconnected'));
    await styles.getByText('3D', { exact: true }).click();
    await expect(page.locator('#style-status')).toHaveText('The flowers couldn’t be loaded. Check your connection and try again.');
    dropNetworkErrors();

    await page.getByRole('link', { name: 'Preferences' }).click();
    await expect(page.getByRole('heading', { name: 'How do you like your bouquet?' })).toBeVisible();
    await expect(page.getByLabel('Sunflowers', { exact: true })).toBeVisible();
    await page.getByText('Italiano', { exact: true }).click(); // applies and saves at once
    await expect(page.locator('#pick-status')).toHaveText('Salvato ✓');
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await expect(page.getByRole('button', { name: 'Salva' })).toBeVisible();

    await page.reload();
    await expect(page.locator('#greeting')).toHaveText('Buongiorno');
  });
});

test('the gift changes at midnight, also before the notification time', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ notifications: true, time: '18:30' }));
  });
  await openAt(page, '2026-10-10T15:40:00+02:00');
  await expect(page.locator('#today')).toHaveText('sabato 10 ottobre');
  await expect(page.locator('#card-title')).toHaveText('Per te · sabato 10 ottobre');
  await expect(page.locator('#next')).toHaveText('Promemoria ogni giorno alle 18:30');
  const before = await page.locator('#message').textContent();

  // Just after midnight the new day's gift is on display, hours before the notification.
  await page.clock.setFixedTime(new Date('2026-10-11T00:01:00+02:00'));
  await page.reload();
  await expect(page.locator('#card-title')).toHaveText('Per te · domenica 11 ottobre');
  await expect(page.locator('#message')).not.toHaveText(before ?? '');
});
