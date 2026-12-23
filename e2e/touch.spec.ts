import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT' });

const PHASES = {
  mattina: '2026-10-13T08:30:00+02:00',
  pomeriggio: '2026-10-13T15:00:00+02:00',
  sera: '2026-10-13T19:30:00+02:00',
  notte: '2026-10-13T22:30:00+02:00',
};

/** Relative luminance of a computed CSS colour: rgb()/rgba() in 0..255 or color(srgb …) in 0..1. */
function luminance(css: string): number {
  const srgb = css.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/);
  const rgb = css.match(/rgba?\((\d+), (\d+), (\d+)/);
  const parts = srgb ? srgb.slice(1, 4).map(Number) : rgb ? rgb.slice(1, 4).map((v) => Number(v) / 255) : null;
  if (!parts) throw new Error(`Unparsed colour: ${css}`);
  const [r, g, b] = parts.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The switch's outline (inset box-shadow colour) and the page background it sits on. */
async function switchColours(page: Page, checked: boolean) {
  const sw = page.locator('#realistic');
  await sw.setChecked(checked);
  return sw.evaluate((el) => {
    el.getAnimations().forEach((a) => a.finish()); // read the end state, not a colour mid-transition
    const shadow = getComputedStyle(el).boxShadow;
    const ring = shadow.match(/(color\([^)]*\)|rgba?\([^)]*\))/)?.[1] ?? '';
    // #realistic lives in a fieldset on the page background.
    return { ring, ground: getComputedStyle(document.body).backgroundColor };
  });
}

for (const [phase, at] of Object.entries(PHASES)) {
  test(`switch outline reaches 3:1 against its ground in the ${phase}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(at));
    await page.goto('/#/preferenze');
    await expect(page.locator('html')).toHaveAttribute('data-phase', phase);
    for (const checked of [false, true]) {
      const { ring, ground } = await switchColours(page, checked);
      expect(contrast(ring, ground), `${checked ? 'on' : 'off'}: ${ring} on ${ground}`).toBeGreaterThanOrEqual(3);
    }
  });
}

for (const [phase, at] of [['mattina', PHASES.mattina], ['notte', PHASES.notte]] as const) {
  test(`the style control under the bouquet is readable in the ${phase}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(at));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-phase', phase);
    const { chosen, other } = await page.locator('#style-switch').evaluate((el) => {
      el.getAnimations({ subtree: true }).forEach((a) => a.finish()); // the chosen one's tint fades in
      const [on, off] = [el.querySelector('input:checked + span')!, el.querySelector('input:not(:checked) + span')!];
      return {
        chosen: [getComputedStyle(on).color, getComputedStyle(on, '::before').backgroundColor],
        other: [getComputedStyle(off).color, getComputedStyle(el, '::before').backgroundColor],
      };
    });
    expect(contrast(chosen[0]!, chosen[1]!), `chosen: ${chosen.join(' on ')}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(other[0]!, other[1]!), `other: ${other.join(' on ')}`).toBeGreaterThanOrEqual(4.5);
    // In light mode the chosen one is a soft tint with darker text; on navy it is a solid pill.
    if (phase === 'notte') expect(contrast(chosen[1]!, other[1]!), 'the chosen one stands out').toBeGreaterThanOrEqual(3);
    else {
      expect(luminance(chosen[1]!), 'the chosen one is tinted').toBeLessThan(luminance(other[1]!) * 0.85);
      expect(luminance(chosen[0]!), 'and its text darker').toBeLessThan(luminance(other[0]!));
    }
  });
}

test('the style control sits closer to the bouquet than to the card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(PHASES.mattina));
  await page.goto('/');
  await page.locator('.card').evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
  const [stage, control, card] = await Promise.all(['.stage-wrap', '#style-switch', '.card'].map(async (s) => (await page.locator(s).boundingBox())!));
  // The pill is drawn 3px below the top of its touch area and 7px above the bottom.
  const above = control!.y + 3 - (stage!.y + stage!.height);
  const below = card!.y - (control!.y + control!.height - 7);
  expect(below - above).toBeGreaterThanOrEqual(12);
});

test('arrows are drawn like the bell and only the words are underlined', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PHASES.mattina));
  await page.goto('/');
  await page.locator('.card').evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
  for (const link of ['.meaning-link', '.invite']) {
    const look = await page.locator(link).evaluate((el) => ({
      link: getComputedStyle(el).textDecorationLine,
      words: getComputedStyle(el.querySelector('span')!).textDecorationLine,
      arrow: getComputedStyle(el.querySelector('svg:last-child')!).strokeWidth,
      generated: getComputedStyle(el, '::after').content,
    }));
    expect(look, link).toEqual({ link: 'none', words: 'underline', arrow: '2px', generated: 'none' });
    const [arrow, bell] = [await page.locator(`${link} svg`).last().boundingBox(), await page.locator('.invite svg').first().boundingBox()];
    expect(arrow!.width, link).toBe(bell!.width); // same box and same stroke: lines of the same weight
  }
});

test('the tab bar: nearly solid at night, its buttons no wider than the column on a desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PHASES.notte));
  await page.goto('/');
  const alpha = await page.locator('.tabs').evaluate((el) => Number(getComputedStyle(el).backgroundColor.match(/([\d.]+)\)$/)![1]));
  expect(alpha).toBeCloseTo(0.96);
  // While the card slides in it is tilted, and its box wider than the column.
  await page.locator('.card').evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
  for (const width of [1280, 460, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const bounds = (selector: string) => page.locator(selector).evaluateAll((els) => {
      const boxes = els.map((el) => el.getBoundingClientRect());
      return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) };
    });
    const [tabs, column] = [await bounds('.tabs a'), await bounds('.card')];
    expect(tabs.left, `${width}: left`).toBeGreaterThanOrEqual(column.left - 0.5);
    expect(tabs.right, `${width}: right`).toBeLessThanOrEqual(column.right + 0.5);
    if (width === 1280) expect(tabs.right - tabs.left, 'fills the column').toBeGreaterThan(column.right - column.left - 2);
  }
});

test('Preferences: no room kept for silent status lines, colours in rows of five and four', async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.clock.setFixedTime(new Date(PHASES.mattina));
    await page.goto('/#/preferenze');
    await page.reload();
    const gapUnder = (above: string, below: string) => page.evaluate(([a, b]) => document.querySelector(b!)!.getBoundingClientRect().top - document.querySelector(a!)!.getBoundingClientRect().bottom, [above, below]);
    expect(await gapUnder('[data-i18n="prefs.privacy"]', '.primary'), 'one gap').toBeLessThanOrEqual(12.5);
    // Still live regions, ready to speak: not display: none.
    for (const id of ['#prefs-status', '#pick-status']) {
      await expect(page.locator(id)).toBeEmpty();
      expect(await page.locator(id).evaluate((el) => getComputedStyle(el).display), id).not.toBe('none');
    }
    const rows = await page.locator('.swatch').evaluateAll((els) => {
      const tops = els.map((el) => Math.round(el.getBoundingClientRect().top));
      return [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
    });
    expect(rows, `${width}px`).toEqual([5, 4]);
    await expect(page.locator('.color-list')).toHaveCSS('gap', '8px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px: no sideways scrolling`).toBe(width);
  }
  await page.getByRole('button', { name: 'Lilla' }).click();
  await expect(page.locator('#pick-status')).toBeVisible();
});

test('controls are not text-selectable, the message is', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PHASES.notte));
  await page.goto('/');
  const userSelect = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).userSelect);
  for (const control of ['.tabs a', '#share', '.meaning-link', '.style-switch span']) expect(await userSelect(control), control).toBe('none');
  expect(await userSelect('#message')).not.toBe('none');
  expect(await page.locator('html').evaluate((el) => getComputedStyle(el).overscrollBehaviorY)).toBe('none');
  await page.goto('/#/preferenze');
  for (const control of ['.primary', '.round-btn', '.segmented span', '.flower-card', '.swatch']) {
    expect(await userSelect(control), control).toBe('none');
    expect(await page.locator(control).first().evaluate((el) => getComputedStyle(el).touchAction), control).toBe('manipulation');
  }
});

test('pressing a button gives feedback', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PHASES.notte));
  await page.goto('/#/preferenze');
  const plus = page.locator('#time-plus');
  const box = (await plus.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => plus.evaluate((el) => getComputedStyle(el).transform)).not.toBe('none');
  await page.mouse.up();
});
