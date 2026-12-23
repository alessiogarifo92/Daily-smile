import { expect, test, type Page } from '@playwright/test';
import { FLOWER_COLORS, FLOWER_TYPES, NATURAL_COLORS } from '../shared/flowers';

// Renders single-colour bouquets and measures what the petals really look like on screen.
test.use({ timezoneId: 'Europe/Rome', locale: 'it-IT' });

type RGB = [number, number, number];
const hexToRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;

function toLab([r, g, b]: RGB): [number, number, number] {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function deltaE(a: RGB, b: RGB): number {
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** Median petal colour: top part of the bouquet, without background and green stems/leaves. */
async function petalColour(page: Page, flower: string, color: string, skipHeart = false, style: '3d' | 'fotografico' | 'acquerello' = '3d'): Promise<RGB> {
  await page.addInitScript(([f, c, s]) => {
    localStorage.setItem('daily-smile:prefs:v1', JSON.stringify({ flowers: [f], colors: [c], theme: 'chiaro', style: s }));
  }, [flower, color, style]);
  // Without the entrance animation the sprites are drawn once, already in full.
  if (style !== '3d') await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-10-10T10:00:00+02:00'));
  await page.goto('/');
  await expect(page.locator('#stage')).toHaveAttribute('data-renderer', style === '3d' ? '3d' : '2d', { timeout: 30_000 });
  await page.waitForTimeout(style === '3d' ? 4000 : 300); // entrance animation
  return page.evaluate((skip) => {
    const c = document.querySelector<HTMLCanvasElement>('#stage canvas')!;
    const w = 160;
    const h = Math.round((c.height / c.width) * w);
    const probe = document.createElement('canvas');
    probe.width = w;
    probe.height = h;
    const ctx = probe.getContext('2d')!;
    ctx.drawImage(c, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, Math.round(h * 0.5)).data;
    const px: [number, number, number][] = [];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! < 250) continue; // transparent: page background
      const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
      if (g > r + 8 && g > b) continue; // stems and leaves
      // Daisy / gerbera / sunflower hearts: golden yellow, brown or almost black discs, not petals.
      if (skip && ((r > 150 && g > 110 && b < 90 && g > b + 40) || (r > g && g > b + 10 && r + g + b < 330) || r + g + b < 150)) continue;
      px.push([r, g, b]);
    }
    const med = (k: 0 | 1 | 2) => px.map((p) => p[k]).sort((a, b) => a - b)[Math.floor(px.length / 2)] ?? 0;
    return [med(0), med(1), med(2)] as [number, number, number];
  }, skipHeart);
}

const KINDS = [['rosa', 'roses'], ['tulipano', 'tulips'], ['margherita', 'daisies'], ['girasole', 'sunflowers'], ['peonia', 'peonies'], ['ranuncolo', 'ranunculus'], ['gerbera', 'gerberas']] as const;
const STYLES = [['fotografico', 'photo'], ['acquerello', 'watercolour']] as const;
const RUNS = [
  ...KINDS.map(([flower, plural]) => [flower, '3d', `3D ${plural}`] as const),
  ...STYLES.flatMap(([style, name]) => KINDS.map(([flower, plural]) => [flower, style, `${name} ${plural}`] as const)),
];
for (const [flower, style, kind] of RUNS) for (const c of FLOWER_COLORS) {
  // The 3D colours come from one shader: roses in all of them, every other kind in yellow, the hardest to keep bright (and in red, below).
  if (style === '3d' && flower !== 'rosa' && c.id !== 'sole') continue;
  test(`${kind} in ${c.label} look ${c.label}`, async ({ page }) => {
    // Skip the hearts of daisies, sunflowers and gerberas, except on yellow ones, whose petals would be skipped too.
    const got = await petalColour(page, flower, c.id, ['margherita', 'girasole', 'gerbera'].includes(flower) && c.id !== 'sole', style);
    const target = hexToRgb(c.hex);
    const dE = deltaE(got, target);
    console.log(`${kind} ${c.id.padEnd(8)} target ${c.hex} got rgb(${got.join(',')}) ΔE ${dE.toFixed(1)}`);
    // Closer to the chosen colour than to any other colour of the palette, and close in absolute terms.
    const nearest = [...FLOWER_COLORS].sort((a, b) => deltaE(got, hexToRgb(a.hex)) - deltaE(got, hexToRgb(b.hex)))[0]!;
    expect(nearest.id, `${c.id} rendered rgb(${got.join(',')}) reads as ${nearest.id}`).toBe(c.id);
    expect(dE, `${c.id}: rendered rgb(${got.join(',')}) vs ${c.hex}`).toBeLessThan(25);
  });
}

// Lavender ignores the palette and mixes its three natural purples: the median of the bouquet
// is measured against the middle shade, and must stay nearer to it than to any palette colour.
for (const [style, name] of STYLES) test(`${name} lavender looks lavender`, async ({ page }) => {
  const shades = NATURAL_COLORS.lavanda ?? [];
  const got = await petalColour(page, 'lavanda', 'rosso', false, style);
  const dE = deltaE(got, hexToRgb('#8E7CC3'));
  console.log(`${name} lavender got rgb(${got.join(',')}) ΔE ${dE.toFixed(1)} (${shades.map((h) => `${h} ${deltaE(got, hexToRgb(h)).toFixed(1)}`).join(' · ')})`);
  const nearestPalette = Math.min(...FLOWER_COLORS.map((c) => deltaE(got, hexToRgb(c.hex))));
  expect(dE, `rendered rgb(${got.join(',')}) is nearer a palette colour`).toBeLessThan(nearestPalette);
  expect(dE, `rendered rgb(${got.join(',')}) vs #8E7CC3`).toBeLessThan(25);
});

for (const f of FLOWER_TYPES.filter((x) => x.id !== 'lavanda')) {
  test(`${f.label} in red look red`, async ({ page }) => {
    const got = await petalColour(page, f.id, 'rosso', ['margherita', 'gerbera', 'girasole'].includes(f.id));
    const dE = deltaE(got, hexToRgb('#C0283C'));
    console.log(`${f.id.padEnd(10)} red got rgb(${got.join(',')}) ΔE ${dE.toFixed(1)}`);
    const nearest = [...FLOWER_COLORS].sort((a, b) => deltaE(got, hexToRgb(a.hex)) - deltaE(got, hexToRgb(b.hex)))[0]!;
    expect(nearest.id, `${f.id} in red rendered rgb(${got.join(',')}) reads as ${nearest.id}`).toBe('rosso');
    expect(dE, `${f.id}: rendered rgb(${got.join(',')})`).toBeLessThan(25);
  });
}
