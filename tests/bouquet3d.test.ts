import { describe, expect, it } from 'vitest';
import { FLOWER_COLORS, FLOWER_TYPES, composeBouquet, type FlowerType } from '../shared/flowers';
import { hexLinear } from '../scripts/sprites/geometry.mjs';
import { FOOT, RIM, bakeOpenness, headMesh, moundMesh, petalPalette, ribbonMesh, sprigMesh, wrapMesh, wrapRadius, type Mesh3D } from '../web/src/flowerMesh';
import { DOME, SQUEEZE, VIEW, aimAt, frameBouquet, layoutBouquet3D, type Layout3D } from '../web/src/layout3d';

const TYPES = FLOWER_TYPES.map((f) => f.id);
const COLORS = FLOWER_COLORS.map((c) => c.id);
const VARIANTS = [1, 2, 3] as const;
const triangles = (m: Mesh3D) => m.index.length / 3;

function expectSound(m: Mesh3D, name: string) {
  const count = m.position.length / 3;
  expect(count, name).toBeGreaterThan(0);
  expect(count, `${name}: 16-bit indices`).toBeLessThan(65536);
  expect([m.normal.length, m.mix.length, m.tint.length, m.petal.length], name).toEqual([count * 3, count * 4, count * 4, count * 3]);
  for (const a of [m.position, m.normal, m.mix, m.tint, m.petal]) expect(a.every(Number.isFinite), `${name}: finite numbers`).toBe(true);
  expect(m.index.every((i) => i < count), `${name}: indices in range`).toBe(true);
  for (let i = 0; i < count; i++) {
    const length = Math.hypot(m.normal[i * 3]!, m.normal[i * 3 + 1]!, m.normal[i * 3 + 2]!);
    if (Math.abs(length - 1) > 1e-3) throw new Error(`${name}: normal ${i} has length ${length}`);
    const open = m.tint[i * 4 + 3]!;
    if (open < 0 || open > 1) throw new Error(`${name}: openness ${open}`);
  }
}

describe('3D meshes', () => {
  it('are sound for every flower, size, sprig and piece of the wrap', () => {
    for (const type of TYPES) for (const v of VARIANTS) expectSound(headMesh(type, v), `${type}-${v}`);
    for (const kind of ['ruscus', 'euca'] as const) for (const v of [1, 2] as const) expectSound(sprigMesh(kind, v), `${kind}-${v}`);
    expectSound(ribbonMesh('#FF6B4A'), 'ribbon');
    expectSound(wrapMesh('#F3E9FA'), 'wrap');
    expectSound(moundMesh(), 'mound');
  });

  it('stay light: the big flower under 8k triangles, the many small ones under 4.5k', () => {
    for (const type of TYPES) {
      expect(triangles(headMesh(type, 1)), type).toBeLessThan(8000);
      for (const v of [2, 3] as const) expect(triangles(headMesh(type, v)), `${type}-${v}`).toBeLessThan(4500);
    }
  });

  it('are built once and shared', () => {
    expect(headMesh('rosa', 1)).toBe(headMesh('rosa', 1));
    expect(headMesh('rosa', 1)).not.toBe(headMesh('rosa', 2));
  });

  it('keep the paper between foot and rim, narrowest at the ribbon', () => {
    const ys = wrapMesh('#F3E9FA').position.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(FOOT - 0.02);
    expect(Math.max(...ys)).toBeLessThan(RIM + 0.2);
    expect(wrapRadius(0)).toBeLessThan(wrapRadius(FOOT));
    expect(wrapRadius(FOOT)).toBeLessThan(wrapRadius(RIM));
  });
});

describe('wrapping paper', () => {
  it('wears the colour of the sheet, with a pale tissue inside and a darker foot with deep folds', () => {
    const { position, tint } = wrapMesh('#B4895C');
    const light = (from: number, to: number) => {
      const out: number[] = [];
      for (let i = 0; i < position.length / 3; i++) if (position[i * 3 + 1]! > from && position[i * 3 + 1]! < to) out.push((tint[i * 4]! + tint[i * 4 + 1]! + tint[i * 4 + 2]!) * tint[i * 4 + 3]!);
      return out.sort((a, b) => a - b);
    };
    const middle = (xs: number[]) => xs[Math.floor(xs.length / 2)]!;
    const [foot, sheet, rim] = [light(FOOT - 0.02, -0.12), light(0.2, 0.45), light(RIM + 0.05, RIM + 0.2)];
    expect(middle(foot)).toBeLessThan(middle(sheet) * 0.75);
    expect(foot[Math.floor(foot.length * 0.1)]!, 'inside a fold').toBeLessThan(foot[Math.floor(foot.length * 0.9)]! * 0.5);
    expect(middle(rim)).toBeGreaterThan(middle(sheet) * 1.5);
  });
});

describe('petal colours', () => {
  it('give the body of the petal exactly the chosen colour, with a gradient around it', () => {
    for (const type of TYPES.filter((t) => t !== 'lavanda')) for (const c of FLOWER_COLORS.filter((x) => x.id !== 'sole')) {
      const [base, body, edge] = petalPalette(type, c.hex);
      hexLinear(c.hex).forEach((v, k) => expect(body[k], `${type} ${c.id}`).toBeCloseTo(v, 5));
      expect(base, `${type} ${c.id}`).not.toEqual(body);
      expect(edge, `${type} ${c.id}`).not.toEqual(body);
      for (const ink of petalPalette(type, c.hex)) for (const v of ink) expect(v >= 0 && v <= 1, `${type} ${c.id}`).toBe(true);
    }
  });
  it('lift yellow, petals and ribbon: its shade would turn them to mustard', () => {
    const sole = hexLinear('#FFC845');
    const luminance = ([r, g, b]: number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    for (const type of TYPES.filter((t) => t !== 'lavanda')) {
      const [base, body, edge] = petalPalette(type, '#FFC845');
      expect(luminance(body), type).toBeGreaterThan(luminance(sole) * 1.05);
      expect(luminance(base), type).toBeLessThan(luminance(body));
      expect(luminance(edge), type).toBeGreaterThan(luminance(body));
      expect(petalPalette(type, '#ffc845'), type).toEqual([base, body, edge, petalPalette(type, '#FFC845')[3]]);
    }
    const colour = (hex: string) => [...ribbonMesh(hex).tint.slice(0, 3)];
    expect(luminance(colour('#FFC845'))).toBeGreaterThan(luminance(sole) * 1.05);
    colour('#C0283C').forEach((v, k) => expect(v).toBeCloseTo(hexLinear('#C0283C')[k]!, 5));
  });
  it('make up a palette for a colour the sprites do not have', () => {
    const [base, body, edge] = petalPalette('rosa', '#336699');
    expect(body).toEqual(hexLinear('#336699'));
    const sum = (c: number[]) => c.reduce((a, b) => a + b, 0);
    expect(sum(base)).toBeLessThan(sum(body));
    expect(sum(edge)).toBeGreaterThan(sum(body));
  });
});

describe('baked openness', () => {
  /** Horizontal square of side 2 * half at height y. */
  const plate = (half: number, y: number) => [-half, y, -half, half, y, -half, half, y, half, -half, y, half];
  it('is full on a lone plate and low under a lid', () => {
    expect(Math.min(...bakeOpenness(plate(1, 0), [0, 1, 2, 0, 2, 3]))).toBeGreaterThan(0.85);
    const both = bakeOpenness([...plate(0.1, 0), ...plate(1, 0.2)], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const [under, lid] = [Math.max(...both.slice(0, 4)), Math.min(...both.slice(4))];
    expect(under).toBeLessThan(0.5);
    expect(lid).toBeGreaterThan(0.85);
  });
  it('survives triangles without a surface', () => {
    expect(bakeOpenness([0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2]).every(Number.isFinite)).toBe(true);
  });
});

const DAYS = ['2026-10-10', '2026-10-14', '2026-11-25', '2026-12-24', '2027-02-14'];
const bouquetOf = (flowers: FlowerType[], day: string) => composeBouquet({ flowers, colors: COLORS, realistic: true }, day);
const SELECTIONS: FlowerType[][] = [TYPES, ['rosa', 'tulipano', 'ranuncolo'], ...TYPES.map((t) => [t])];
const everyBouquet = () => SELECTIONS.flatMap((flowers) => DAYS.map((day) => ({ name: `${flowers.join('+')} ${day}`, bouquet: bouquetOf(flowers, day) })));

/** Place of a head on the dome, as a direction from its middle. */
const onSphere = (h: Layout3D['heads'][number]) => {
  const d = [h.heart[0] / DOME.side, (h.heart[1] - DOME.y) / DOME.up, h.heart[2] / DOME.side] as const;
  const l = Math.hypot(...d);
  return d.map((v) => v / l) as [number, number, number];
};

describe('3D arrangement', () => {
  it('is the same for the same bouquet and changes with the day', () => {
    const b = bouquetOf(TYPES, DAYS[0]!);
    expect(layoutBouquet3D(b)).toEqual(layoutBouquet3D(b));
    expect(layoutBouquet3D(b).heads).not.toEqual(layoutBouquet3D(bouquetOf(TYPES, DAYS[1]!)).heads);
  });

  it('shows every kind and colour of the day and invents none', () => {
    for (const { name, bouquet } of everyBouquet()) {
      const kinds = (xs: readonly { type: string; color: string }[]) => [...new Set(xs.map((x) => `${x.type} ${x.color}`))].sort();
      const got = kinds(layoutBouquet3D(bouquet).heads);
      const wanted = kinds(bouquet.stems);
      expect(got.every((k) => wanted.includes(k)), name).toBe(true);
      expect(new Set(got.map((k) => k.split(' ')[0])), name).toEqual(new Set(wanted.map((k) => k.split(' ')[0])));
      // Lavender beyond the few spires is left out; every other stem is there.
      expect(got.filter((k) => !k.startsWith('lavanda')), name).toEqual(wanted.filter((k) => !k.startsWith('lavanda')));
    }
  });

  it('fills the dome with 24 to 46 flowers, one clearly the biggest', () => {
    for (const { name, bouquet } of everyBouquet()) {
      const { heads } = layoutBouquet3D(bouquet);
      expect(heads.length, name).toBeGreaterThanOrEqual(24);
      expect(heads.length, name).toBeLessThanOrEqual(46);
      const radii = heads.filter((h) => !h.spire).map((h) => h.radius);
      expect(Math.max(...radii) / Math.min(...radii), name).toBeGreaterThan(1.15);
      expect(heads.map((h) => h.order).sort((a, b) => a - b), name).toEqual(heads.map((_, i) => i));
    }
  });

  it('leaves no flower inside another', () => {
    // Flat flowers may slide over each other a little, a neighbour touching a cup shows through it: the share of the radius that is theirs alone.
    const own: Partial<Record<FlowerType, number>> = { peonia: 0.84, girasole: 0.78, gerbera: 0.78, rosa: 0.86, ranuncolo: 0.86, margherita: 0.76, tulipano: 1.18, lavanda: 0.8 };
    for (const { name, bouquet } of everyBouquet()) {
      const body = layoutBouquet3D(bouquet).heads.filter((h) => !h.spire);
      for (let i = 0; i < body.length; i++) for (let j = i + 1; j < body.length; j++) {
        const [a, b] = [body[i]!, body[j]!];
        const [p, q] = [onSphere(a), onSphere(b)];
        const apart = Math.hypot((p[0] - q[0]) * DOME.side, (p[1] - q[1]) * DOME.up, (p[2] - q[2]) * DOME.side);
        const needed = (a.radius * own[a.type]! + b.radius * own[b.type]!) * SQUEEZE;
        if (apart < needed * 0.97) throw new Error(`${name}: ${a.type} and ${b.type} ${(apart / needed).toFixed(2)} of the room they need`);
      }
    }
  });

  it('keeps the flowers above the ribbon and facing outwards', () => {
    for (const { name, bouquet } of everyBouquet()) for (const h of layoutBouquet3D(bouquet).heads) {
      expect(h.heart[1], name).toBeGreaterThan(RIM - 0.1);
      expect(Math.hypot(...h.direction), name).toBeCloseTo(1);
      expect(h.direction[0] * h.heart[0] + h.direction[2] * h.heart[2], name).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

describe('3D camera', () => {
  const FOV_RAD = (20 * Math.PI) / 180;
  const RAD = Math.PI / 180;
  /** Greeting and date at the top left of the stage, canvas coordinates; the view asks for some air around them. */
  const TEXT = [{ left: 16, top: -56, right: 194, bottom: -10 }, { left: 16, top: 0, right: 172, bottom: 20 }];
  const AIRY = TEXT.map((t) => ({ left: t.left - 6, top: t.top - 4, right: t.right + 6, bottom: t.bottom + 4 }));
  const STAGES = [[360, 236], [390, 304], [430, 408], [480, 312], [480, 408]] as const;
  const TILTS = [VIEW.from, 71, VIEW.rest, 82, VIEW.to];
  /** Pixels of a swept outline, seen from a polar angle: worked out with a plain look-at camera. */
  const seen = (outline: Layout3D['outline'], distance: number, polar: number, w: number, h: number) => {
    const f = h / 2 / Math.tan(FOV_RAD / 2);
    const target = aimAt(distance, polar, h);
    const p = polar * RAD;
    return outline.flatMap(([r, y]) => Array.from({ length: 90 }, (_, i) => {
      const a = (i / 90) * Math.PI * 2;
      const [x, up, z] = [r * Math.sin(a), y - target, r * Math.cos(a)];
      const depth = distance - (z * Math.sin(p) + up * Math.cos(p));
      return [w / 2 + (x * f) / depth, h / 2 - ((up * Math.sin(p) - z * Math.cos(p)) * f) / depth] as const;
    }));
  };
  const onText = (x: number, y: number) => TEXT.some((t) => x > t.left && x < t.right && y > t.top && y < t.bottom);

  it('keeps flowers and paper on the canvas and everything off the text from every angle, the foot at the bottom', () => {
    for (const [w, h] of STAGES) for (const flowers of [TYPES, ['lavanda'], ['rosa', 'peonia']] as FlowerType[][]) {
      const layout = layoutBouquet3D(bouquetOf(flowers, DAYS[1]!));
      const distance = frameBouquet(layout, w, h, AIRY);
      const name = `${flowers.join('+')} at ${w}x${h}`;
      for (const polar of TILTS) {
        const solid = seen(layout.outline, distance, polar, w, h);
        for (const [x, y] of solid) {
          if (x < 3 || x > w - 3 || y < 1 || y > h) throw new Error(`${name} from ${polar}: ${x.toFixed(0)},${y.toFixed(0)} off the canvas`);
          if (onText(x, y)) throw new Error(`${name} from ${polar}: ${x.toFixed(0)},${y.toFixed(0)} on the text`);
        }
        // Leaf tips reach the sides, at most a hair past them.
        for (const [x, y] of seen(layout.tips, distance, polar, w, h)) {
          if (x < -0.045 * w || x > 1.045 * w || y < 1) throw new Error(`${name} from ${polar}: leaf at ${x.toFixed(0)},${y.toFixed(0)}`);
          if (onText(x, y)) throw new Error(`${name} from ${polar}: leaf at ${x.toFixed(0)},${y.toFixed(0)} on the text`);
        }
        const foot = h - Math.max(...solid.map(([, y]) => y));
        expect(foot, `${name} from ${polar}`).toBeGreaterThan(1.5);
        expect(foot, `${name} from ${polar}`).toBeLessThan(6);
      }
    }
  });

  it('fills the height the text leaves: leaves at the sides do not hold it back', () => {
    for (const [w, h] of STAGES) for (const day of DAYS) {
      const layout = layoutBouquet3D(bouquetOf(['rosa', 'tulipano', 'ranuncolo', 'girasole'], day));
      const ys = seen(layout.outline, frameBouquet(layout, w, h, AIRY), VIEW.rest, w, h).map(([, y]) => y);
      const below = h - AIRY[1]!.bottom;
      expect((Math.max(...ys) - Math.min(...ys)) / below, `${w}x${h}, ${day}`).toBeGreaterThan(0.88);
    }
  });

  it('tells the leaves from the flowers and the paper', () => {
    const layout = layoutBouquet3D(bouquetOf(TYPES, DAYS[1]!));
    const reach = (o: Layout3D['outline']) => Math.max(...o.map(([r]) => r));
    expect(reach(layout.tips)).toBeGreaterThan(reach(layout.outline));
    for (const h of layout.heads) expect(reach(layout.outline)).toBeGreaterThan(Math.hypot(h.heart[0], h.heart[2]));
  });

  it('comes closer when there is no text to avoid', () => {
    const layout = layoutBouquet3D(bouquetOf(TYPES, DAYS[1]!));
    expect(frameBouquet(layout, 390, 276)).toBeLessThan(frameBouquet(layout, 390, 276, AIRY));
  });

  it('gives up at a finite distance when the text covers the whole stage', () => {
    const layout = layoutBouquet3D(bouquetOf(['rosa'], DAYS[0]!));
    const distance = frameBouquet(layout, 390, 276, [{ left: 0, top: 0, right: 390, bottom: 276 }]);
    expect(distance).toBeLessThan(40);
    expect(Number.isFinite(aimAt(distance, VIEW.rest, 276))).toBe(true);
  });
});
