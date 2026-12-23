import { FLOWER_COLORS, type Bouquet, type FlowerColor, type FlowerType, type Stem } from '../../shared/flowers';
import { createRng, pick } from '../../shared/random';

// ---- Sprite files (made by scripts/sprites) ----

/** The two drawn styles: photo-like flowers in kraft paper, ink and watercolour in cream paper. */
export const SPRITE_STYLES = ['fotografico', 'acquerello'] as const;
export type SpriteStyle = (typeof SPRITE_STYLES)[number];

/** Flowers that have sprites: all of them; a stem in a colour without sprites still needs 3D. */
export const SPRITE_KINDS: ReadonlySet<FlowerType> = new Set<FlowerType>(['gerbera', 'girasole', 'lavanda', 'margherita', 'peonia', 'ranuncolo', 'rosa', 'tulipano']);

/** Views of a head or sprig. Heads: 1 open and facing us, 2 a little turned, 3 small or turned away. */
export const VARIANTS = [1, 2, 3] as const;
export type Variant = (typeof VARIANTS)[number];

export const SPRIG_KINDS = ['euca', 'ruscus'] as const;
export type SprigKind = (typeof SPRIG_KINDS)[number];

/** Shades of a flower with its own natural colours (lavender), rendered instead of the palette. */
export type NaturalShade = 'chiara' | 'media' | 'scura';
/** The colour part of a sprite name: a palette colour, or a natural shade. */
export type SpriteColor = FlowerColor | NaturalShade;

const HEX_TO_COLOR = new Map<string, SpriteColor>(FLOWER_COLORS.map((c) => [c.hex.toUpperCase(), c.id]));
/** Hexes of NATURAL_COLORS (shared/flowers.ts) → sprite shade: these flowers never wear the palette. */
const NATURAL_SHADES: Partial<Record<FlowerType, ReadonlyMap<string, SpriteColor>>> = {
  lavanda: new Map<string, SpriteColor>([
    ['#9D86D1', 'chiara'],
    ['#8E7CC3', 'media'],
    ['#7E6BB5', 'scura'],
  ]),
};

/** Sprite colour of a stem: its natural shade for lavender, else its palette colour; null when none was rendered. */
export function spriteColor(type: FlowerType, hex: string): SpriteColor | null {
  return (NATURAL_SHADES[type] ?? HEX_TO_COLOR).get(hex.toUpperCase()) ?? null;
}

/** Every sprite colour a flower can be drawn in. */
export function spriteColors(type: FlowerType): SpriteColor[] {
  return [...(NATURAL_SHADES[type] ?? HEX_TO_COLOR).values()];
}

/** True when every stem of the bouquet has a sprite: only then is it drawn in 2D. */
export function canDrawSprites(bouquet: Pick<Bouquet, 'stems'>): boolean {
  return bouquet.stems.length > 0 && bouquet.stems.every((s) => SPRITE_KINDS.has(s.type) && spriteColor(s.type, s.color) !== null);
}

/** Address of a sprite with the fingerprint of its folder: a repainted sprite gets a new address. */
export function address(folder: SpriteStyle | 'thumbs', name: string): string {
  return `/sprites/${folder}/${name}.webp?v=${__SPRITES_VERSION__[folder]}`;
}
export function headUrl(style: SpriteStyle, type: FlowerType, color: SpriteColor, variant: Variant): string {
  return address(style, `${type}-${color}-${variant}`);
}
export function sprigUrl(style: SpriteStyle, kind: SprigKind, variant: Variant): string {
  return address(style, `${kind}-${variant}`);
}
/** Wrapping paper (kraft or cream): the inside goes behind the flowers, the front wall over them. */
export function paperUrl(style: SpriteStyle, layer: 'back' | 'front'): string {
  return address(style, `paper-${layer}`);
}
/** Ribbon and bow in a palette colour; null for any other colour. */
export function ribbonUrl(style: SpriteStyle, hex: string): string | null {
  const color = HEX_TO_COLOR.get(hex.toUpperCase());
  return color ? address(style, `ribbon-${color}`) : null;
}
/** Watercolour backdrop: only its alpha is used, as a mask over the theme's own wash colour. */
export function washUrl(): string {
  return address('acquerello', 'wash');
}

// ---- Layout ----
// The bouquet is arranged in its own units, x to the right and y up from where the ribbon ties the
// stems, then scaled to the canvas. The big flower has a radius of about 0.6, the paper rim is 1 up.

/** Width of the scene inside a head sprite, whose flower has a radius of about 1 (scripts/sprites/catalogue.mjs). */
export const HEAD_FRAME = 2.7;
const SPRIG_FRAME = 1.5;
const PAPER_FRAME = 2.6;
const RIBBON_FRAME = 1.3;
/** Where a sprig's cut end sits in its frame, from the top. */
export const SPRIG_BASE = 0.867;

/** Space the art takes at most: to each side, above and below the tie point. */
const REACH = { side: 1.72, top: 2.56, foot: 0.57 };
/** On a low stage the flowers and greenery open sideways up to this much, so they still fill the width. */
const MAX_SPREAD = 1.16;
/** Visible length of a sprig, top leaf included, for each unit of its stem. */
const SPRIG_REACH: Record<SprigKind, number> = { euca: 1.08, ruscus: 1.24 };
/** Flowers in every bouquet: today's stems, then small ones of the same kinds and colours. */
export const HEAD_COUNT = 16;

/** Head sizes from the main flower to the buds, before each kind's own size. */
const HIERARCHY = [0.62, 0.52, 0.45, 0.41, 0.38, 0.36, 0.35, 0.33, 0.31, 0.3, 0.29, 0.28, 0.26, 0.25, 0.24, 0.23];
/** Sum of the squared radii that fills the dome. */
const FULLNESS = 2;

interface Species {
  /** Radius of the flower in its sprite, scene units. */
  radius: number;
  /** Size next to a rose. */
  weight: number;
  /** Middle of the bloom above the middle of the frame: flowers drawn with their stem. */
  bloom: number;
}
const SPECIES: Record<FlowerType, Species> = {
  peonia: { radius: 1.12, weight: 1.12, bloom: 0 },
  girasole: { radius: 1.12, weight: 1.12, bloom: 0 },
  gerbera: { radius: 1.05, weight: 1.02, bloom: 0 },
  rosa: { radius: 0.84, weight: 0.95, bloom: 0 },
  ranuncolo: { radius: 1.04, weight: 0.95, bloom: 0 },
  margherita: { radius: 1.03, weight: 0.9, bloom: 0 },
  tulipano: { radius: 0.82, weight: 0.92, bloom: 0.12 },
  lavanda: { radius: 0.68, weight: 1.05, bloom: 0.45 },
};
/** Lavender in a mixed bouquet: at most this many spikes rise behind the other flowers. */
const MAX_SPIRES = 5;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface HeadSprite {
  type: FlowerType;
  color: SpriteColor;
  variant: Variant;
  /** Middle of the bloom and its radius, CSS pixels. */
  x: number;
  y: number;
  radius: number;
  /** Middle and side of the square sprite, CSS pixels. */
  frameX: number;
  frameY: number;
  size: number;
  /** Radians, clockwise. */
  rotation: number;
  /** Mirrored left to right. */
  flip: boolean;
  /** Depth on the dome, 0 far .. 1 near: far flowers are drawn first and a little darker. */
  z: number;
  /** Phase of the gentle sway. */
  phase: number;
  /** Order of appearance in the entrance, outer flowers first. */
  order: number;
}

export interface SprigSprite {
  kind: SprigKind;
  variant: Variant;
  /** The cut end, and the length up to the tip of the top leaf, CSS pixels. */
  x: number;
  y: number;
  length: number;
  size: number;
  rotation: number;
  flip: boolean;
  /** Behind the paper, between paper and flowers, or in front of the flowers. */
  layer: 'back' | 'middle' | 'front';
}

/** Square sprite by its middle and side, CSS pixels. */
export interface Placed {
  x: number;
  y: number;
  size: number;
}

export interface Layout2D {
  /** CSS pixels per layout unit. */
  scale: number;
  /** Where the ribbon ties the stems: the entrance grows from here. */
  tieX: number;
  tieY: number;
  /** Lowest point of the paper. */
  foot: number;
  /** Back to front. */
  heads: HeadSprite[];
  sprigs: SprigSprite[];
  /** Shaded foliage between the flowers, over the inside of the paper. */
  filler: SprigSprite[];
  paper: Placed;
  ribbon: Placed;
}

interface Bloom {
  type: FlowerType;
  color: SpriteColor;
  seed: number;
  r: number;
  x: number;
  y: number;
  /** Lavender rising behind the rest. */
  spire: boolean;
}

/** Middle of the dome the flowers cover, and its half width and height. */
const DOME = { y: 1.02, rx: 1.3, ry: 1.36 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Moves a bloom inside the dome: under its edge, above the paper rim, which climbs towards the sides. */
function keepInDome(b: Bloom): void {
  const rx = DOME.rx - b.r * 0.72;
  const ry = DOME.ry - b.r * 0.8;
  const d = Math.hypot(b.x / rx, (b.y - DOME.y) / ry);
  if (d > 1) {
    b.x /= d;
    b.y = DOME.y + (b.y - DOME.y) / d;
  }
  b.y = Math.max(b.y, 0.86 + 0.16 * (b.x / DOME.rx) ** 2 + b.r * 0.3);
  // A flower drawn with its stem stays above the paper it stands in, or the stem would hang outside.
  const cone = b.y * (b.type === 'lavanda' ? 0.68 : 0.78);
  if (hasStem(b.type)) b.x = clamp(b.x, -cone, cone);
}

const hasStem = (type: FlowerType) => type === 'lavanda' || type === 'tulipano';
const distance = (a: Bloom, b: Bloom) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const likeness = (a: Bloom, b: Bloom) => (a.color === b.color ? (a.type === b.type ? 1 : 0.55) : a.type === b.type ? 0.25 : 0);

/** How badly a bloom sits among the placed ones: crowding, holes around it, like flowers nearby. */
function discomfort(b: Bloom, placed: readonly Bloom[]): number {
  let cost = 0;
  let nearest = Infinity;
  for (const o of placed) {
    if (o === b || o.spire) continue;
    const d = distance(b, o);
    const n = d / (b.r + o.r);
    nearest = Math.min(nearest, n);
    cost += Math.max(0, 0.86 - n) ** 2 * 14;
    cost += likeness(b, o) * Math.exp(-((d / 0.8) ** 2)) * 1.2;
  }
  return cost + Math.max(0, nearest - 0.92) * 1.5;
}

/** Depth on the dome: near in the low middle, far at the edges. */
function depthOf(b: Bloom): number {
  if (b.spire) return -1 + b.x * 0.01;
  return Math.sqrt(Math.max(0, 1 - (b.x / 1.45) ** 2 - ((b.y - 0.95) / 1.6) ** 2)) + b.r * 0.12;
}

/** Points spread over a disc, for measuring how much of a flower shows. */
const DISC = Array.from({ length: 40 }, (_, k) => {
  const d = Math.sqrt((k + 0.5) / 40);
  return { x: Math.cos(k * 2.4) * d, y: Math.sin(k * 2.4) * d };
});
/** Least part of a flower its neighbours may leave visible. */
const MIN_VISIBLE = 0.5;

/** How much of a bloom the ones in front of it leave visible, 0..1. Called thousands of times: plain loops. */
function visible(b: Bloom, body: readonly Bloom[]): number {
  const depth = depthOf(b);
  const over: Bloom[] = [];
  for (const o of body) {
    const [dx, dy, reach] = [o.x - b.x, o.y - b.y, o.r + b.r];
    if (o !== b && dx * dx + dy * dy < reach * reach && depthOf(o) > depth) over.push(o);
  }
  if (over.length === 0) return 1;
  let hidden = 0;
  for (const spot of DISC) {
    const x = b.x + spot.x * b.r;
    const y = b.y + spot.y * b.r;
    for (const o of over) if ((x - o.x) * (x - o.x) + (y - o.y) * (y - o.y) < o.r * o.r) {
      hidden++;
      break;
    }
  }
  return 1 - hidden / DISC.length;
}
/** Rises steeply as a flower disappears behind others. */
const buried = (b: Bloom, body: readonly Bloom[]) => Math.max(0, MIN_VISIBLE - visible(b, body)) * 12;

/** Today's stems plus fillers, biggest first, with a radius each. */
function sizeBlooms(stems: readonly Stem[], rng: () => number): Bloom[] {
  const bloom = (s: Stem, seed: number): Bloom => ({ type: s.type, color: spriteColor(s.type, s.color) as SpriteColor, seed, r: 0, x: 0, y: 0, spire: false });
  const real = stems.map((s) => ({ b: bloom(s, s.seed), rank: SPECIES[s.type].weight * (0.8 + 0.4 * rng()) * s.scale }));
  real.sort((a, b) => b.rank - a.rank);
  const blooms = real.map(({ b }) => b);
  // Fillers keep out of the lavender, which would only thicken the back row.
  const pool = stems.filter((s) => s.type !== 'lavanda');
  while (blooms.length < HEAD_COUNT) blooms.push(bloom(pick(rng, pool.length > 0 ? pool : stems), Math.floor(rng() * 1e9)));

  const mixed = pool.length > 0;
  let spires = 0;
  for (const b of blooms) if (mixed && b.type === 'lavanda' && spires < MAX_SPIRES) {
    b.spire = true;
    b.r = 0.38 + rng() * 0.07;
    spires++;
  }
  const body = blooms.filter((b) => !b.spire);
  body.forEach((b, i) => (b.r = (HIERARCHY[i] as number) * SPECIES[b.type].weight * (0.96 + rng() * 0.08)));
  // Small kinds alone still fill the paper; big ones do not burst it.
  const fill = Math.sqrt(FULLNESS / body.reduce((s, b) => s + b.r * b.r, 0));
  body.forEach((b) => (b.r *= clamp(fill, 0.85, 1.22)));
  // Lavender spikes are all much alike: no giant one, no buds.
  for (const b of body) if (b.type === 'lavanda') b.r = 0.3 + b.r * 0.26;
  return blooms;
}

/** Arranges the blooms: the main flower off centre and low, two more to balance it, the rest where they fit best. */
function arrange(blooms: Bloom[], rng: () => number): void {
  const side = rng() < 0.5 ? -1 : 1;
  const near = (v: number, spread: number) => v + (rng() - 0.5) * 2 * spread;
  const anchors = [
    [side * near(0.34, 0.07), near(1.3, 0.06)],
    [-side * near(0.58, 0.1), near(1.68, 0.09)],
    [side * near(0.82, 0.12), near(1.72, 0.1)],
    [-side * near(0.5, 0.1), near(1.13, 0.05)],
  ] as const;
  const body = blooms.filter((b) => !b.spire);
  const placed: Bloom[] = [];
  body.forEach((b, i) => {
    const anchor = anchors[i];
    if (anchor) [b.x, b.y] = anchor;
    else {
      let best = { x: 0, y: DOME.y, cost: Infinity };
      for (let k = 0; k < 90; k++) {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng());
        b.x = Math.cos(a) * d * DOME.rx;
        b.y = DOME.y + Math.sin(a) * d * DOME.ry;
        keepInDome(b);
        const cost = discomfort(b, placed);
        if (cost < best.cost) best = { x: b.x, y: b.y, cost };
      }
      [b.x, b.y] = [best.x, best.y];
    }
    keepInDome(b);
    placed.push(b);
  });
  // Settle: push crowded neighbours apart, the small one gives way more and the main flower never.
  for (let pass = 0; pass < 120; pass++) for (const [i, a] of body.entries()) for (const b of body.slice(i + 1)) {
    const d = distance(a, b) || 1e-6;
    const push = 0.8 * (a.r + b.r) - d;
    if (push <= 0) continue;
    const share = i === 0 ? 1 : a.r / (a.r + b.r);
    const [ux, uy] = [(a.x - b.x) / d, (a.y - b.y) / d];
    a.x += ux * push * (1 - share) * 0.5;
    a.y += uy * push * (1 - share) * 0.5;
    b.x -= ux * push * share * 0.5;
    b.y -= uy * push * share * 0.5;
    keepInDome(a);
    keepInDome(b);
  }
  // A flower lost behind its neighbours looks for a better place; the main one stays.
  const uncover = (enough: number) => body.slice(1).forEach((b) => {
    if (visible(b, body) >= enough) return;
    const others = body.filter((o) => o !== b);
    const before = others.map((o) => buried(o, others));
    // Only the neighbours it would cover can change.
    const cost = () => 2 * discomfort(b, others) + buried(b, body)
      + others.reduce((sum, o, i) => (distance(b, o) < b.r + o.r ? sum + buried(o, body) - (before[i] as number) : sum), 0);
    let best = { x: b.x, y: b.y, cost: cost() };
    for (let k = 0; k < 40; k++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng());
      b.x = Math.cos(a) * d * DOME.rx;
      b.y = DOME.y + Math.sin(a) * d * DOME.ry;
      keepInDome(b);
      const here = cost();
      if (here < best.cost) best = { x: b.x, y: b.y, cost: here };
    }
    [b.x, b.y] = [best.x, best.y];
  });
  for (let pass = 0; pass < 3; pass++) uncover(MIN_VISIBLE);
  // Like flowers move apart: two of a kind swap colours, two of similar size swap places. The main one stays put.
  const unease = () => body.reduce((sum, b) => sum + discomfort(b, body), 0);
  const hidden = () => body.reduce((sum, b) => sum + buried(b, body), 0);
  let now = { unease: unease(), hidden: hidden() };
  for (let pass = 0; pass < 3; pass++) for (const [i, a] of body.entries()) for (const b of body.slice(i + 1)) {
    if (likeness(a, b) === 1) continue;
    if (a.type === b.type) {
      [a.color, b.color] = [b.color, a.color];
      const swapped = unease();
      if (swapped < now.unease) now.unease = swapped;
      else [a.color, b.color] = [b.color, a.color];
    } else if (i > 0 && Math.max(a.r, b.r) / Math.min(a.r, b.r) < 1.4) {
      const [ax, ay, bx, by] = [a.x, a.y, b.x, b.y];
      [a.x, a.y, b.x, b.y] = [bx, by, ax, ay];
      keepInDome(a);
      keepInDome(b);
      const swapped = unease();
      // What it hides is slow to work out: only when the swap could still pay.
      const worse = swapped >= now.unease + now.hidden ? Infinity : hidden();
      if (swapped + worse < now.unease + now.hidden) now = { unease: swapped, hidden: worse };
      else [a.x, a.y, b.x, b.y] = [ax, ay, bx, by];
    }
  }
  for (let pass = 0; pass < 4; pass++) uncover(0.36);
  // Whatever is still hidden peeks out over the edge of the dome.
  for (const b of body.slice(1)) for (let step = 0; step < 16 && visible(b, body) < 0.4; step++) {
    const d = Math.hypot(b.x, b.y - DOME.y) || 1;
    b.x = clamp(b.x + (b.x / d) * 0.035, -1.38, 1.38);
    b.y = Math.min(b.y + (Math.max(0, b.y - DOME.y) / d) * 0.035, 2.46 - b.r);
  }
  // Spires fan out along the top of the dome, which makes room for them.
  const spires = blooms.filter((b) => b.spire);
  if (spires.length > 0) for (const b of body) b.y = 0.86 + (b.y - 0.86) * 0.92;
  spires.forEach((b, i) => {
    const angle = ((i + 0.5) / spires.length - 0.5) * 2.1 + (rng() - 0.5) * 0.22;
    const high = near(1.32, 0.06);
    let shown = 0;
    // The first gap between the flowers around its place.
    for (const turn of [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36]) {
      const [x, y] = [Math.sin(angle + turn) * 1.14, 0.98 + Math.cos(angle + turn) * high];
      const part = visible({ ...b, x, y }, blooms);
      if (part > shown + 0.05) [b.x, b.y, shown] = [x, y, part];
    }
    if (shown === 0) [b.x, b.y] = [Math.sin(angle) * 1.14, 0.98 + Math.cos(angle) * high];
  });
}

function variantOf(b: Bloom, main: boolean): Variant {
  if (main) return 1;
  if (b.type === 'lavanda') return VARIANTS[b.seed % 3] as Variant;
  const edge = Math.hypot(b.x / DOME.rx, (b.y - DOME.y) / DOME.ry);
  if (b.r < 0.25 || edge > 0.8) return 3;
  return b.seed % 2 === 0 ? 1 : 2;
}

/** Radians a bloom leans: outward from the middle; cups and spikes follow their stem to the tie. */
function leanOf(b: Bloom): number {
  if (hasStem(b.type)) return Math.atan2(b.x, b.y + 0.2) + ((b.seed % 5) - 2) * 0.02;
  const up = ((b.y - 1) * 0.5 + 0.42) * 0.97 - (Math.max(0, depthOf(b)) + 0.42) * 0.24;
  return Math.atan2(b.x * 0.62, Math.max(0.12, up)) * 0.85 + ((b.seed % 5) - 2) * 0.07;
}

/** Outer greenery: cut end, degrees from upright, length, layer. Mirrored and varied by the day's seed. */
const SPRIGS: readonly (readonly [SprigKind, number, number, number, number, SprigSprite['layer']])[] = [
  ['euca', -0.82, 1.48, -62, 0.88, 'back'],
  ['euca', 0.78, 1.63, 34, 0.92, 'back'],
  ['ruscus', -0.72, 1.81, -46, 0.62, 'back'],
  ['ruscus', 0.56, 1.94, 14, 0.6, 'back'],
  ['euca', 0.3, 2.06, 6, 0.5, 'back'],
  ['ruscus', -0.42, 2.02, -20, 0.5, 'back'],
  ['ruscus', -0.85, 1.24, -84, 0.74, 'middle'],
  ['ruscus', 0.9, 1.38, 70, 0.74, 'middle'],
  ['euca', -0.75, 0.98, -108, 0.62, 'middle'],
  ['euca', 0.72, 0.96, 112, 0.6, 'middle'],
];

/** True when a sprig's leaves reach into one of the rectangles, or past the sides and top of the canvas. */
function sprigHits(s: SprigSprite, width: number, avoid: readonly Rect[]): boolean {
  const [dx, dy] = [Math.sin(s.rotation), -Math.cos(s.rotation)];
  for (const f of [0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
    const x = s.x + dx * s.length * f;
    const y = s.y + dy * s.length * f;
    const w = s.length * 0.28 * (1.2 - f) + 2;
    if (x - Math.abs(dy) * w < 0 || x + Math.abs(dy) * w > width || y - Math.abs(dx) * w < 0) return true;
    if (avoid.some((r) => circleHits(x, y, w, r))) return true;
  }
  return false;
}

function circleHits(x: number, y: number, radius: number, r: Rect): boolean {
  return Math.hypot(x - clamp(x, r.left, r.right), y - clamp(y, r.top, r.bottom)) < radius;
}

/** Radius a head may reach while it sways and pops in, for keeping clear of text. */
const SWAY_ROOM = 1.08;
/** How far a lavender sprite reaches above its bloom's middle, in radii. */
const reachOf = (b: Bloom) => (b.type === 'lavanda' ? 1.15 : 1) * SWAY_ROOM;

interface Arrangement {
  seed: number;
  blooms: Bloom[];
  /** Everything that picks a sprite is settled before the canvas has a say: every size draws the same files. */
  looks: Pick<HeadSprite, 'z' | 'variant' | 'rotation' | 'order'>[];
}
const arrangements = new WeakMap<readonly Stem[], Arrangement>();

/** The part of the layout that does not depend on the canvas, worked out once per bouquet: it is the slow one. */
function arrangementOf(stems: readonly Stem[]): Arrangement {
  const known = arrangements.get(stems);
  if (known) return known;
  const seed = stems.reduce((h, s) => (Math.imul(h, 31) ^ s.seed) >>> 0, 0x5bd1e995);
  const rng = createRng(seed);
  const blooms = sizeBlooms(stems, rng);
  arrange(blooms, rng);
  const outerFirst = [...blooms].sort((a, b) => b.x ** 2 + (b.y - 1.2) ** 2 - (a.x ** 2 + (a.y - 1.2) ** 2));
  const looks = blooms.map((b, i) => ({ z: depthOf(b), variant: variantOf(b, i === 0), rotation: leanOf(b), order: outerFirst.indexOf(b) }));
  const arrangement = { seed, blooms, looks };
  arrangements.set(stems, arrangement);
  return arrangement;
}

/**
 * Deterministic arrangement of a bouquet for a canvas: day + preferences always give the same one, in
 * both sprite styles. `avoid` are areas with text (CSS pixels on the canvas): the bouquet shrinks and
 * its greenery is trimmed until neither touches them.
 */
export function layoutBouquet(bouquet: Pick<Bouquet, 'stems'>, width: number, height: number, avoid: readonly Rect[] = []): Layout2D {
  const { seed, blooms: arranged, looks } = arrangementOf(bouquet.stems);
  const blooms = arranged.map((b) => ({ ...b }));
  const rng = createRng(seed ^ 0x51ab1e);

  let scale = Math.min(width / (2 * REACH.side), height / (REACH.top + REACH.foot));
  const at = (x: number, y: number) => ({ x: width / 2 + x * scale, y: height - (REACH.foot + y) * scale });
  // Low stage: open sideways instead of leaving the margins empty.
  const spread = clamp(width / (2 * REACH.side * scale), 1, MAX_SPREAD);
  for (const b of blooms) b.x *= hasStem(b.type) ? Math.sqrt(spread) : spread;
  const hitsText = (b: Bloom) => {
    const p = at(b.x, b.y);
    const reach = b.r * scale * reachOf(b);
    return (b.spire && p.y < reach) || avoid.some((r) => circleHits(p.x, p.y, reach, r));
  };
  // A spire under the date sinks among the flowers; the whole bouquet shrinks only for the flowers themselves.
  for (const b of blooms) for (let i = 0; b.spire && i < 20 && hitsText(b); i++) {
    b.x *= 0.96;
    b.y -= 0.08;
  }
  for (let i = 0; i < 24 && blooms.some(hitsText); i++) scale *= 0.97;
  const { x: tieX, y: tieY } = at(0, 0);
  const phases = createRng(seed ^ 0x9e3779b9);
  const heads = blooms
    .map((b, i): HeadSprite => {
      const { z, variant, rotation, order } = looks[i] as (typeof looks)[number];
      const size = (HEAD_FRAME * b.r) / SPECIES[b.type].radius;
      const down = (SPECIES[b.type].bloom * size) / HEAD_FRAME;
      const frame = at(b.x - Math.sin(rotation) * down, b.y - Math.cos(rotation) * down);
      return {
        type: b.type, color: b.color, variant, ...at(b.x, b.y), radius: b.r * scale,
        frameX: frame.x, frameY: frame.y, size: size * scale, rotation, flip: b.seed % 3 === 0, z, phase: phases() * Math.PI * 2, order,
      };
    })
    .sort((a, b) => a.z - b.z);

  const sprig = (kind: SprigKind, n: number, x: number, y: number, degrees: number, length: number, layer: SprigSprite['layer']): SprigSprite => ({
    kind, variant: VARIANTS[n % 3] as Variant, ...at(x * spread, y), length: SPRIG_REACH[kind] * length * scale, size: SPRIG_FRAME * length * scale,
    rotation: (degrees * Math.PI) / 180, flip: degrees < 0, layer,
  });
  const mirror = rng() < 0.5 ? -1 : 1;
  const sprigs: SprigSprite[] = [];
  SPRIGS.forEach(([kind, x, y, degrees, length, layer], i) => {
    const swapped = rng() < 0.25 ? (kind === 'euca' ? 'ruscus' : 'euca') : kind;
    const turned = mirror * degrees + (rng() - 0.5) * 16;
    const long = length * (0.94 + rng() * 0.16);
    // Trimmed in steps until it fits; a sprig with no room at all is left out.
    for (let cut = 1; cut >= 0.55; cut -= 0.09) {
      const s = sprig(swapped, i + (seed % 3), mirror * x, y, turned, long * cut, layer);
      if (sprigHits(s, width, avoid)) continue;
      sprigs.push(s);
      break;
    }
  });
  const filler = Array.from({ length: 16 }, (_, i) => {
    const a = -1.5 + (i / 15) * 3;
    return sprig(i % 3 ? 'ruscus' : 'euca', i, Math.sin(a) * 0.35, 0.97 + Math.cos(a) * 0.31, ((a * 180) / Math.PI) * 0.95, 0.86, 'middle');
  }).filter((s) => !sprigHits(s, width, avoid));

  return {
    scale, tieX, tieY, foot: tieY + (REACH.foot - 0.01) * scale, heads, sprigs, filler,
    paper: { x: tieX, y: tieY - 0.4365 * scale, size: PAPER_FRAME * scale },
    ribbon: { x: tieX, y: tieY + 0.168 * scale, size: RIBBON_FRAME * scale },
  };
}
