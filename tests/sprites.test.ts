import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import { deltaE } from '../shared/color';
import { colorHex, composeBouquet, FLOWER_COLORS, FLOWER_TYPES, NATURAL_COLORS, type Bouquet, type BouquetPreferences, type FlowerColor, type FlowerType } from '../shared/flowers';
import { spritesVersion } from '../scripts/sprites/version';
import {
  HEAD_COUNT, HEAD_FRAME, SPRIG_KINDS, SPRITE_KINDS, SPRITE_STYLES, VARIANTS, canDrawSprites, headUrl, layoutBouquet, paperUrl, ribbonUrl, sprigUrl, spriteColor, spriteColors,
  washUrl, type Layout2D, type Rect,
} from '../web/src/sprites';

const file = (url: string) => `web/public${url.replace(/\?.*/, '')}`;
const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
const ALL_TYPES = FLOWER_TYPES.map((f) => f.id);
const ALL_COLORS = FLOWER_COLORS.map((c) => c.id);

/** One kind at a time, usual mixes, everything at once. */
const SELECTIONS: BouquetPreferences[] = [
  ...ALL_TYPES.map((f) => ({ flowers: [f], colors: ['corallo', 'panna', 'magenta'] as FlowerColor[] })),
  { flowers: ['tulipano', 'girasole', 'ranuncolo', 'rosa'], colors: ['corallo', 'sole', 'magenta', 'panna'], realistic: true },
  { flowers: ['rosa', 'peonia', 'ranuncolo'], colors: ['corallo', 'cipria', 'panna'], realistic: true },
  { flowers: ['lavanda', 'margherita', 'rosa'], colors: ['panna', 'lilla'], realistic: true },
  { flowers: ['lavanda', 'tulipano'], colors: ['azzurro'] },
  { flowers: ALL_TYPES, colors: ALL_COLORS },
];
const SAMPLE: Bouquet[] = SELECTIONS.flatMap((p) => days(12).map((d) => composeBouquet(p, d)));

/** Canvas sizes of the stage at 360x640, 360x800, 390x844, 430x932 and on a desktop, with the longest date over it. */
const STAGES = [[360, 236], [360, 280], [390, 340], [430, 400], [480, 400]] as const;
const DATE: Rect = { left: 16, top: 2, right: 190, bottom: 21 };

const overlap = (a: { x: number; y: number; radius: number }, b: { x: number; y: number; radius: number }) => Math.hypot(a.x - b.x, a.y - b.y) / (a.radius + b.radius);
const inside = (r: Rect, x: number, y: number) => x > r.left && x < r.right && y > r.top && y < r.bottom;

/** Points on the outline of everything drawn: heads, sprigs, paper. */
function outline(l: Layout2D): { x: number; y: number }[] {
  const points = l.heads.flatMap((h) => Array.from({ length: 16 }, (_, i) => ({ x: h.x + Math.cos((i / 8) * Math.PI) * h.radius, y: h.y + Math.sin((i / 8) * Math.PI) * h.radius })));
  for (const s of l.sprigs) for (const f of [0.4, 0.6, 0.8, 0.95]) for (const side of [-1, 1]) {
    const w = side * s.length * 0.26 * (1.15 - f);
    points.push({ x: s.x + Math.sin(s.rotation) * s.length * f + Math.cos(s.rotation) * w, y: s.y - Math.cos(s.rotation) * s.length * f + Math.sin(s.rotation) * w });
  }
  return points;
}

describe('sprite files', () => {
  it('exist for every flower, colour and view, in both styles', () => {
    expect([...SPRITE_KINDS].sort()).toEqual([...ALL_TYPES].sort());
    for (const style of SPRITE_STYLES) {
      const urls = [
        ...ALL_TYPES.flatMap((t) => spriteColors(t).flatMap((c) => VARIANTS.map((v) => headUrl(style, t, c, v)))),
        ...SPRIG_KINDS.flatMap((k) => VARIANTS.map((v) => sprigUrl(style, k, v))),
        paperUrl(style, 'back'), paperUrl(style, 'front'),
        ...FLOWER_COLORS.map((c) => ribbonUrl(style, c.hex)!),
      ];
      for (const url of urls) expect(existsSync(file(url)), url).toBe(true);
      // Nothing else is shipped but the watercolour backdrop.
      const extra = readdirSync(`web/public/sprites/${style}`).filter((f) => !urls.some((u) => file(u).endsWith(`/${f}`)));
      expect(extra).toEqual(style === 'acquerello' ? ['wash.webp'] : []);
    }
    expect(existsSync(file(washUrl()))).toBe(true);
  });
  it('weigh at most 4 MB per style', () => {
    for (const style of SPRITE_STYLES) {
      const dir = `web/public/sprites/${style}`;
      const bytes = readdirSync(dir).reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
      expect(bytes, style).toBeLessThan(4 * 1024 * 1024);
    }
  });
  it('carry the version of their style in the address, so a changed sprite is never served from a cache', () => {
    const url = headUrl('fotografico', 'rosa', 'rosso', 1);
    expect(url).toMatch(/^\/sprites\/fotografico\/rosa-rosso-1\.webp\?v=[0-9a-f]{10}$/);
    expect(url.split('?v=')[1]).toBe(spritesVersion('web/public/sprites/fotografico'));
    expect(washUrl()).toMatch(/^\/sprites\/acquerello\/wash\.webp\?v=[0-9a-f]{10}$/);

    const copy = mkdtempSync(join(tmpdir(), 'sprites-'));
    cpSync('web/public/icons', copy, { recursive: true });
    const before = spritesVersion(copy);
    expect(spritesVersion(copy)).toBe(before);
    writeFileSync(join(copy, 'icon.svg'), 'changed');
    const changed = spritesVersion(copy);
    expect(changed).not.toBe(before);
    writeFileSync(join(copy, 'new.webp'), '');
    expect(spritesVersion(copy)).not.toBe(changed);
  });
  it('are chosen by colour, case-insensitively; unknown colours have none', () => {
    expect(spriteColor('rosa', '#c0283c')).toBe('rosso');
    expect(spriteColor('rosa', '#123456')).toBeNull();
    expect(spriteColors('rosa')).toEqual(ALL_COLORS);
    expect(ribbonUrl('acquerello', '#c0283c')).toContain('/sprites/acquerello/ribbon-rosso.webp');
    expect(ribbonUrl('fotografico', '#8E7CC3')).toBeNull(); // lavender's natural purple is not a palette ribbon
  });
  it('give lavender only its natural shades', () => {
    const shades = NATURAL_COLORS.lavanda ?? [];
    expect(shades.map((h) => spriteColor('lavanda', h.toLowerCase())).sort()).toEqual(['chiara', 'media', 'scura']);
    expect(spriteColors('lavanda').sort()).toEqual(['chiara', 'media', 'scura']);
    expect(spriteColor('lavanda', colorHex('lilla'))).toBeNull();
    expect(spriteColor('rosa', '#8E7CC3')).toBeNull();
  });
  it('decide whether a bouquet can be drawn with sprites', () => {
    const b = composeBouquet({ flowers: ALL_TYPES, colors: ALL_COLORS }, '2026-10-10');
    expect(canDrawSprites(b)).toBe(true);
    expect(canDrawSprites({ stems: [] })).toBe(false);
    expect(canDrawSprites({ stems: [...b.stems, { ...b.stems[0]!, type: 'rosa' as FlowerType, color: '#123456' }] })).toBe(false);
  });
});

describe('sprite layout', () => {
  // Arranging the whole sample takes a few seconds on a busy machine; every canvas size then reuses it.
  beforeAll(() => SAMPLE.forEach((b) => layoutBouquet(b, 390, 340)), 60_000);
  const day = (colors: FlowerColor[], key = '2026-10-10') => composeBouquet({ flowers: ['rosa', 'peonia'], colors }, key);

  it('is the same for the same day and preferences, and changes with the day', () => {
    expect(layoutBouquet(day(['rosso', 'panna']), 390, 340)).toEqual(layoutBouquet(day(['rosso', 'panna']), 390, 340));
    const other = layoutBouquet(day(['rosso', 'panna'], '2026-10-11'), 390, 340);
    expect(other.heads.map((h) => h.x)).not.toEqual(layoutBouquet(day(['rosso', 'panna']), 390, 340).heads.map((h) => h.x));
  });
  it('shows every stem of the day and fills up with small ones of the same kinds and colours', () => {
    for (const b of SAMPLE) {
      const { heads } = layoutBouquet(b, 390, 340);
      expect(heads).toHaveLength(HEAD_COUNT);
      const count = (xs: string[]) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
      const wanted = count(b.stems.map((s) => `${s.type}-${spriteColor(s.type, s.color)}`));
      const shown = count(heads.map((h) => `${h.type}-${h.color}`));
      expect([...shown.keys()].sort()).toEqual([...wanted.keys()].sort());
      for (const [k, n] of wanted) expect(shown.get(k)!, k).toBeGreaterThanOrEqual(n);
      expect(heads.map((h) => h.order).sort((x, y) => x - y)).toEqual(heads.map((_, i) => i));
    }
  });
  it('draws back to front', () => {
    for (const b of SAMPLE) {
      const z = layoutBouquet(b, 390, 340).heads.map((h) => h.z);
      expect(z).toEqual([...z].sort((x, y) => x - y));
    }
  });
  it('has a clear size hierarchy, whatever the flowers', () => {
    for (const b of SAMPLE) {
      const sizes = layoutBouquet(b, 390, 340).heads.filter((h) => h.type !== 'lavanda').map((h) => h.radius).sort((x, y) => y - x);
      if (sizes.length === 0) continue; // spikes of lavender are all much alike
      expect(sizes[0]! / sizes[sizes.length - 1]!).toBeGreaterThan(1.8);
      expect(sizes[0]! / sizes[Math.floor(sizes.length / 2)]!).toBeGreaterThan(1.25);
    }
  });
  it('overlaps the heads without burying them: at most one may only peek out', () => {
    for (const b of SAMPLE) {
      const { heads } = layoutBouquet(b, 390, 340);
      const mixed = heads.some((h) => h.type !== 'lavanda');
      const hidden: string[] = [];
      heads.forEach((h, i) => {
        expect(Math.min(...heads.filter((o) => o !== h).map((o) => overlap(h, o))), `${b.dateKey} ${h.type} touches a neighbour`).toBeLessThan(1.05);
        const spots = Array.from({ length: 80 }, (_, k) => ({ x: h.x + Math.cos(k * 2.4) * h.radius * Math.sqrt(k / 80), y: h.y + Math.sin(k * 2.4) * h.radius * Math.sqrt(k / 80) }));
        const free = spots.filter((s) => !heads.slice(i + 1).some((o) => Math.hypot(s.x - o.x, s.y - o.y) < o.radius * 0.95)).length / spots.length;
        // In a mixed bouquet lavender rises behind the rest, where only the tips have to show.
        if (free <= 0.3 && !(mixed && h.type === 'lavanda')) hidden.push(`${b.dateKey} ${h.type} ${h.x.toFixed()},${h.y.toFixed()}: ${free}`);
      });
      expect(hidden.length, hidden.join('; ')).toBeLessThanOrEqual(1);
    }
  });
  it('spreads colours and kinds: like flowers are neighbours less often than by chance', () => {
    let alike = 0;
    let chance = 0;
    for (const b of SAMPLE) {
      const { heads } = layoutBouquet(b, 390, 340);
      const looks = heads.map((h) => `${h.type}-${h.color}`);
      if (new Set(looks).size < 2) continue;
      const pairs = heads.flatMap((h, i) => heads.slice(i + 1).map((o, j) => ({ near: overlap(h, o) < 0.95, same: looks[i] === looks[i + 1 + j] })));
      const share = pairs.filter((p) => p.same).length / pairs.length;
      alike += pairs.filter((p) => p.near && p.same).length;
      chance += pairs.filter((p) => p.near).length * share;
    }
    expect(alike / chance).toBeLessThan(0.8);
  });
  it('is a full but not mirrored dome: weight on both sides, the main flower off centre', () => {
    let left = 0;
    for (const b of SAMPLE) {
      const { heads } = layoutBouquet(b, 390, 340);
      const area = (side: number) => heads.filter((h) => Math.sign(h.x - 195) === side).reduce((s, h) => s + h.radius ** 2, 0);
      const share = area(-1) / (area(-1) + area(1));
      expect(share, b.dateKey).toBeGreaterThan(0.25);
      expect(share, b.dateKey).toBeLessThan(0.75);
      const main = heads.reduce((m, h) => (h.radius > m.radius ? h : m));
      expect(Math.abs(main.x - 195)).toBeGreaterThan(8);
      if (main.x < 195) left++;
    }
    expect(left / SAMPLE.length).toBeGreaterThan(0.25);
    expect(left / SAMPLE.length).toBeLessThan(0.75);
  });
  it.each(STAGES)('at %ix%i fills the width, stays on the canvas and never touches the date', (w, h) => {
    for (const b of SAMPLE) {
      const l = layoutBouquet(b, w, h, [DATE]);
      const points = outline(l);
      for (const p of points) {
        expect(p.x, 'left edge').toBeGreaterThanOrEqual(0);
        expect(p.x, 'right edge').toBeLessThanOrEqual(w);
        expect(p.y, 'top edge').toBeGreaterThanOrEqual(0);
        expect(inside(DATE, p.x, p.y), `${b.dateKey}: ${p.x.toFixed()},${p.y.toFixed()} over the date`).toBe(false);
      }
      const width = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
      // On the lowest stage it is the height that fills up.
      const tall = h < 280 ? (l.foot - Math.min(...points.map((p) => p.y))) / h : 0;
      expect(Math.max(width / w, tall), b.dateKey).toBeGreaterThan(0.78);
      // The foot of the paper stands inside the canvas, above the message card.
      expect(l.foot).toBeLessThanOrEqual(h);
      expect(l.foot).toBeGreaterThan(h * 0.93);
    }
  });
  it('makes room for text wherever it is', () => {
    const b = day(['rosso', 'panna']);
    const free = layoutBouquet(b, 390, 340);
    expect(layoutBouquet(b, 390, 340, [{ left: 0, top: 0, right: 10, bottom: 10 }])).toEqual(free);
    const wide = { left: 0, top: 0, right: 390, bottom: 60 };
    const squeezed = layoutBouquet(b, 390, 340, [wide]);
    expect(squeezed.scale).toBeLessThan(free.scale);
    for (const p of outline(squeezed)) expect(inside(wide, p.x, p.y)).toBe(false);
    // Text over the whole stage cannot be avoided: it still returns a bouquet.
    expect(layoutBouquet(b, 390, 340, [{ left: 0, top: 0, right: 390, bottom: 340 }]).heads).toHaveLength(HEAD_COUNT);
  });
  it('needs the same sprites on every canvas', () => {
    const files = (l: Layout2D) => l.heads.map((h) => `${h.type}-${h.color}-${h.variant}`).sort();
    for (const b of SAMPLE) for (const [w, h] of [[360, 280], [480, 400]] as const) expect(files(layoutBouquet(b, w, h, [DATE]))).toEqual(files(layoutBouquet(b, 100, 100)));
  });
  it('scales with the canvas', () => {
    const b = day(['rosso']);
    const small = layoutBouquet(b, 200, 200).heads[0]!;
    const big = layoutBouquet(b, 400, 400).heads[0]!;
    expect(big.size).toBeCloseTo(small.size * 2, 6);
    expect(big.x).toBeCloseTo(small.x * 2, 6);
  });
  it('draws a head at the size of its frame and shows lavender as spikes that lean outward', () => {
    const roses = layoutBouquet(composeBouquet({ flowers: ['rosa'], colors: ['rosso'] }, '2026-10-10'), 390, 340).heads;
    for (const h of roses) expect(h.size / h.radius).toBeCloseTo(HEAD_FRAME / 0.84, 6);
    for (const h of layoutBouquet(composeBouquet({ flowers: ['lavanda'], colors: ['rosso'] }, '2026-10-10'), 390, 340).heads) {
      expect(['chiara', 'media', 'scura']).toContain(h.color);
      expect(h.size).toBeGreaterThan(h.radius * 3);
      if (Math.abs(h.x - 195) > 60) expect(Math.sign(h.rotation)).toBe(Math.sign(h.x - 195));
    }
  });
  it('keeps the ribbon colour the bouquet chose, which stands out from both papers', () => {
    for (const b of SAMPLE) for (const paper of ['#C08A55', '#F6E4CC']) {
      expect(ribbonUrl('fotografico', b.ribbon)).not.toBeNull();
      expect(deltaE(b.ribbon, paper), `${b.ribbon} on ${paper}`).toBeGreaterThan(15);
    }
  });
});

describe('sprites after a deploy', () => {
  type Fetched = { ok: boolean; headers: Headers; clone: () => unknown };

  /** Runs the service worker's fetch handler for one file and returns what the cache was told, in order. */
  async function swFetch(url: string, contentType: string): Promise<string[]> {
    const calls: string[] = [];
    const cache = {
      delete: async (req: { url: string }, options: { ignoreSearch: boolean }) => void calls.push(`delete ${req.url} ${options.ignoreSearch}`),
      put: async (req: { url: string }) => void calls.push(`put ${req.url}`),
    };
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = { addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn), location: { origin: 'https://app.test' } };
    const response: Fetched = { ok: true, headers: new Headers({ 'Content-Type': contentType }), clone: () => ({}) };
    const caches = { match: async () => undefined, open: async () => cache };
    runInNewContext(readFileSync('web/public/sw.js', 'utf8'), { self, caches, fetch: async () => response, URL });
    let answer: Promise<unknown> = Promise.resolve();
    handlers.fetch!({ request: { method: 'GET', mode: 'no-cors', url }, respondWith: (p: Promise<unknown>) => (answer = p) });
    expect(await answer).toBe(response);
    await new Promise((done) => setTimeout(done, 0));
    return calls;
  }

  it('replace the older version in the offline cache', async () => {
    const url = 'https://app.test/sprites/fotografico/rosa-rosso-1.webp?v=0123456789';
    expect(await swFetch(url, 'image/webp')).toEqual([`delete ${url} true`, `put ${url}`]);
  });
  it('never keep the app page served in place of a missing file', async () => {
    expect(await swFetch('https://app.test/sprites/fotografico/nope.webp?v=1', 'text/html; charset=utf-8')).toEqual([]);
  });
  it('are cached for good by the browser, because their address changes with their content', () => {
    const rules = readFileSync('web/public/_headers', 'utf8').split(/\n(?=\S)/);
    const rule = rules.find((r) => r.startsWith('/sprites/*'));
    expect(rule).toMatch(/Cache-Control: public, max-age=31556952, immutable/);
    // Files with a fixed name must keep the default, which asks the server every time.
    for (const r of rules) if (/Cache-Control/.test(r)) expect(r).toMatch(/^\/(sprites|assets)\//);
  });
});
