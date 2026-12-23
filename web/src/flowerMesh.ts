import { colorHex, type FlowerType } from '../../shared/flowers';
import { HEADS, PHOTO, SPRIGS } from '../../scripts/sprites/catalogue.mjs';
import { flower, hexLinear, ribbon, sprig, type ProceduralMesh } from '../../scripts/sprites/geometry.mjs';
import { spriteColor, type SprigKind, type Variant } from './sprites';

// Meshes of the 3D style: the flowers of the sprite styles with fewer triangles, plus baked shading.
// Pure data, no three.js here.

export type RGB = [number, number, number];

export interface Mesh3D {
  position: Float32Array;
  normal: Float32Array;
  /** Shares of the petal palette [base, body, edge, heart]; zeros on parts with their own colour. */
  mix: Float32Array;
  /** Own linear colour, then how open the point is to the light around it: 0 buried .. 1 free. */
  tint: Float32Array;
  /** Petal space: across (-1..1), along (0..1), random. */
  petal: Float32Array;
  index: Uint16Array;
}

const D = Math.PI / 180;
const TAU = Math.PI * 2;
const GOLDEN = 137.508 * D;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ---- Colours ----

/** Yellow turns to mustard in its own shade: on petals and ribbon it starts lighter, to look on screen like the photo's. */
export const SUNLIT = { petal: ['#F0AC38', '#FFD55F', '#FFEA96', '#EBAE3A'], ribbon: '#FFD55F' } as const;
const isSole = (hex: string) => hex.toUpperCase() === colorHex('sole');

/**
 * Linear petal colours of a flower, [base, body, edge, heart]: those of the photo sprites, shifted so
 * that the body wears exactly the chosen colour, or made up for any other colour. Yellow has its own.
 */
export function petalPalette(type: FlowerType, hex: string): [RGB, RGB, RGB, RGB] {
  if (isSole(hex)) return SUNLIT.petal.map(hexLinear) as [RGB, RGB, RGB, RGB];
  const name = spriteColor(type, hex);
  const body = hexLinear(hex);
  if (name) {
    const photo = PHOTO[name].map(hexLinear) as [RGB, RGB, RGB, RGB];
    return photo.map((c) => c.map((v, k) => Math.min(1, (v * body[k]!) / photo[1][k]!))) as [RGB, RGB, RGB, RGB];
  }
  const deep = body.map((c) => c ** 1.35 * 0.72) as RGB;
  return [deep, body, body.map((c) => lerp(c, 1, 0.35)) as RGB, deep];
}

// ---- Baked shading ----

/** Directions spread over the sky above a flower, some from a little below its rim. */
const SKY = Array.from({ length: 22 }, (_, i): RGB => {
  const y = lerp(0.97, -0.25, (i + 0.5) / 22);
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(i * GOLDEN) * r, y, Math.sin(i * GOLDEN) * r];
});
const CELLS = 52;

/**
 * How much of the sky each vertex sees, 0..1: what makes the inside of a flower deep instead of flat.
 * From every direction the mesh is drawn into a small depth map, then each vertex looks itself up.
 */
export function bakeOpenness(position: ArrayLike<number>, index: ArrayLike<number>): Float32Array {
  const count = position.length / 3;
  const seen = new Float32Array(count);
  let reach = 1e-6;
  for (let i = 0; i < count; i++) reach = Math.max(reach, Math.hypot(position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!));
  const depth = new Float32Array(CELLS * CELLS);
  const [px, py, pz] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  const k = (CELLS - 2) / (2 * reach);
  for (const [dx, dy, dz] of SKY) {
    // Two axes across the direction.
    const l = Math.hypot(dx, dz) || 1;
    const [sx, sz] = [dz / l, -dx / l];
    const [tx, ty, tz] = [dy * sz, dz * sx - dx * sz, -dy * sx];
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
      px[i] = (x * sx + z * sz) * k + CELLS / 2;
      py[i] = (x * tx + y * ty + z * tz) * k + CELLS / 2;
      pz[i] = x * dx + y * dy + z * dz;
    }
    depth.fill(-Infinity);
    for (let f = 0; f < index.length; f += 3) {
      const [a, b, c] = [index[f]!, index[f + 1]!, index[f + 2]!];
      const [ax, ay, bx, by, cx, cy] = [px[a]!, py[a]!, px[b]!, py[b]!, px[c]!, py[c]!];
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      const [x0, x1] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), Math.min(CELLS - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))];
      const [y0, y1] = [Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), Math.min(CELLS - 1, Math.floor(Math.max(ay, by, cy) - 0.5))];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((x + 0.5 - ax) * (cy - ay) - (cx - ax) * (y + 0.5 - ay)) / area;
        const v = ((bx - ax) * (y + 0.5 - ay) - (x + 0.5 - ax) * (by - ay)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = pz[a]! + u * (pz[b]! - pz[a]!) + v * (pz[c]! - pz[a]!);
        const cell = y * CELLS + x;
        if (z > depth[cell]!) depth[cell] = z;
      }
    }
    for (let i = 0; i < count; i++) {
      const cell = Math.min(CELLS - 1, Math.max(0, py[i]! | 0)) * CELLS + Math.min(CELLS - 1, Math.max(0, px[i]! | 0));
      // Fades out instead of switching: neighbouring vertices never jump between lit and dark.
      seen[i]! += 1 - clamp((depth[cell]! - pz[i]! - 0.035 * reach) / (0.1 * reach));
    }
  }
  return seen.map((v) => v / SKY.length);
}

/** Smooth normals inside each petal; petals share no vertices, so their edges stay crisp. */
function normalsOf(position: ArrayLike<number>, index: ArrayLike<number>): Float32Array {
  const n = new Float32Array(position.length);
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f]! * 3, index[f + 1]! * 3, index[f + 2]! * 3];
    const [ux, uy, uz] = [position[b]! - position[a]!, position[b + 1]! - position[a + 1]!, position[b + 2]! - position[a + 2]!];
    const [vx, vy, vz] = [position[c]! - position[a]!, position[c + 1]! - position[a + 1]!, position[c + 2]! - position[a + 2]!];
    const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v + k]! += face[k]!;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!);
    if (l === 0) n[i + 1] = 1; // a point where the petal has no surface
    else for (let k = 0; k < 3; k++) n[i + k]! /= l;
  }
  return n;
}

function finish(m: Pick<ProceduralMesh, 'pos' | 'mix' | 'col' | 'puv' | 'idx'>, openness: ArrayLike<number>): Mesh3D {
  const count = m.pos.length / 3;
  const tint = new Float32Array(count * 4);
  const petal = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    tint.set([m.col[i * 3]!, m.col[i * 3 + 1]!, m.col[i * 3 + 2]!, openness[i]!], i * 4);
    petal.set([m.puv[i * 4]!, m.puv[i * 4 + 1]!, m.puv[i * 4 + 3]!], i * 3);
  }
  return {
    position: Float32Array.from(m.pos), normal: normalsOf(m.pos, m.idx), mix: Float32Array.from(m.mix), tint, petal, index: Uint16Array.from(m.idx),
  };
}

// ---- Flowers and greenery ----

/** Mesh density per variant: 1 is the big open flower, 3 a small one at the back or the edge. */
const DENSITY: Record<Variant, number> = { 1: 0.55, 2: 0.42, 3: 0.36 };
/** Kinds whose full set of petals is too heavy, or too fine, for the size they are drawn at. */
const SPARSE: ReadonlySet<FlowerType> = new Set<FlowerType>(['girasole', 'gerbera', 'margherita', 'lavanda']);

const cache = new Map<string, Mesh3D>();
const cached = (key: string, make: () => Mesh3D): Mesh3D => {
  const mesh = cache.get(key) ?? make();
  cache.set(key, mesh);
  return mesh;
};

/** A flower head around +Y with a radius of about 1, its stem at the origin. */
export function headMesh(type: FlowerType, variant: Variant): Mesh3D {
  return cached(`${type}-${variant}`, () => {
    const { seed, open, hearted } = HEADS[type][variant - 1] as (typeof HEADS)[FlowerType][number];
    const m = flower(type, seed, open, DENSITY[variant], { hearted, sparse: SPARSE.has(type) || variant !== 1, lite: true });
    return finish(m, bakeOpenness(m.pos, m.idx));
  });
}

/** A sprig growing along +Y from the origin, about 1 long. */
export function sprigMesh(kind: SprigKind, variant: Variant): Mesh3D {
  return cached(`${kind}-${variant}`, () => {
    const m = sprig(kind, SPRIGS[kind][variant - 1] as number, 0.4);
    return finish(m, new Float32Array(m.pos.length / 3).fill(1));
  });
}

/** Ribbon and bow, tied around the origin, the bow towards +Z. */
export function ribbonMesh(hex: string): Mesh3D {
  const m = ribbon(isSole(hex) ? SUNLIT.ribbon : hex, 0.5);
  // The paper here is round, not flattened, and a little thicker: the band widens, the bow moves forward.
  for (let i = 0; i < m.pos.length; i += 3) {
    const z = m.pos[i + 2]!;
    m.pos[i]! *= 1.15;
    m.pos[i + 1]! *= m.pos[i + 1]! < 0 ? 0.76 : 0.9;
    m.pos[i + 2] = z > 0.15 ? z + 0.063 : z * 1.42;
  }
  return finish(m, bakeOpenness(m.pos, m.idx).map((v) => 0.35 + 0.65 * v));
}

// ---- Paper ----

/** Height of the paper's rim above the ribbon, and how far the gathered foot hangs below it. */
export const RIM = 0.86;
export const FOOT = -0.34;
/** Radius of the wrap at a height, before the folds. */
export function wrapRadius(y: number): number {
  return y >= 0 ? 0.13 + 0.79 * (y / RIM) ** 0.8 : 0.13 + 0.45 * (y / FOOT) ** 0.75;
}

const zigzag = (x: number) => Math.abs((((x % 1) + 1) % 1) * 2 - 1) * 2 - 1;

/** The wrapping paper: a sheet rolled one turn and a bit into a cone, with a paler tissue inside, gathered at the ribbon. */
export function wrapMesh(paperHex: string): Mesh3D {
  const m = { pos: [] as number[], mix: [] as number[], col: [] as number[], puv: [] as number[], idx: [] as number[] };
  const openness: number[] = [];
  const sheetColor = hexLinear(paperHex);
  const grey = sheetColor.reduce((s, c) => s + c / 3, 0);
  const paper = sheetColor.map((c) => lerp(c, grey, 0.08)) as RGB;
  // The foot turns the sheet's duller side out.
  const foot = sheetColor.map((c) => 0.81 * lerp(c, grey, 0.3)) as RGB;
  const tissue = paper.map((c) => lerp(c, 0.93, 0.6)) as RGB;
  /** Folds: broad ones over the whole sheet, sharper gathers towards the ribbon and the foot. */
  const fold = (phi: number, y: number, seed: number) => {
    const k = y >= 0 ? y / RIM : y / FOOT;
    const [amount, n] = y >= 0 ? [0.055 * smooth(0, 0.45, k), 9] : [0.17 * smooth(0, 0.3, k), 11];
    const turn = phi / TAU;
    return 1 + amount * (0.6 * zigzag(turn * n + seed + 0.1 * y) + 0.4 * zigzag(turn * (n * 2 + 1) + seed * 2.7 - 0.22 * y));
  };
  const sheet = (nu: number, nv: number, color: RGB, at: (u: number, v: number) => [phi: number, y: number, out: number], seed: number, open: (u: number, v: number) => number, crease: readonly [number, number] = [3, 0.5]) => {
    const start = m.pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const [phi, y, out] = at(i / nu, j / nv);
      const r = wrapRadius(y) * fold(phi, y, seed) + out;
      m.pos.push(Math.sin(phi) * r, y, Math.cos(phi) * r);
      m.mix.push(0, 0, 0, 0);
      m.col.push(...color);
      m.puv.push(i / nu, j / nv, 0, 0.5);
      // The light barely reaches into the folds.
      openness.push(open(i / nu, j / nv) * clamp(0.82 + crease[0] * (fold(phi, y, seed) - 1), crease[1], 1));
    }
    const row = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = start + j * row + i;
      m.idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  };
  // Tissue: a frill just above and inside the rim.
  sheet(96, 5, tissue, (u, v) => {
    const y = lerp(RIM - 0.38, RIM + 0.07 + 0.055 * zigzag(u * 7 + 0.3) + 0.02 * zigzag(u * 23), v);
    return [u * TAU, y, -0.05 + 0.08 * smooth(0.5, 1, v)];
  }, 0.4, (_, v) => 0.3 + 0.7 * v);
  // Outer sheet: starts and ends a little right of the front, where its edge folds over in a diagonal.
  const lap = 1.0;
  sheet(120, 11, paper, (u, v) => {
    const phi = lerp(0.55, -(TAU - 0.55) - lap, u);
    const over = smooth(0.8, 1, u);
    const rim = RIM - 0.03 + 0.07 * zigzag(u * 5.6 + 0.2) + 0.015 * zigzag(u * 19) - 0.27 * over ** 1.4;
    return [phi - 0.5 * over * v, lerp(0, rim, v), 0.035 * over + 0.05 * smooth(0.82, 1, v) + 0.02];
  }, 0.1, (_, v) => 0.5 + 0.5 * smooth(0, 0.4, v) - 0.4 * smooth(0.5, 1, v)); // in the shade of the flowers above
  // Gathered foot.
  sheet(110, 6, foot, (u, v) => [u * TAU, lerp(0.02, FOOT + 0.045 * (zigzag(u * 11) * 0.5 + 0.5) + 0.015 * zigzag(u * 29), v), 0.005], 0, (_, v) => 0.3 + 0.35 * smooth(0, 0.7, v), [5, 0.15]);
  return finish(m, openness);
}

/** Dark green mound inside the dome: between the flowers one sees foliage, never the page. */
export function moundMesh(): Mesh3D {
  const m = { pos: [] as number[], mix: [] as number[], col: [] as number[], puv: [] as number[], idx: [] as number[] };
  const [nu, nv] = [18, 9];
  const green = hexLinear('#3F6B3E');
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const polar = (j / nv) * 125 * D;
    const a = (i / nu) * TAU;
    m.pos.push(Math.sin(polar) * Math.sin(a), Math.cos(polar), Math.sin(polar) * Math.cos(a));
    m.mix.push(0, 0, 0, 0);
    m.col.push(...green);
    m.puv.push(0, 0, 0, 0.5);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i;
    m.idx.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2);
  }
  return { ...finish(m, new Float32Array(m.pos.length / 3).fill(0.6)), normal: Float32Array.from(m.pos) }; // round, without a seam
}
