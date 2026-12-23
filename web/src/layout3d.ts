import type { Bouquet, FlowerType, Stem } from '../../shared/flowers';
import { createRng, pick } from '../../shared/random';
import { FOOT, RIM, wrapRadius } from './flowerMesh';
import { normalize, type Vec3 } from './composition';
import type { Rect, SprigKind, Variant } from './sprites';

// Arrangement of the 3D bouquet: a round dome of flowers, the same from every side because it can be
// turned. The ribbon ties the stems at the origin, y points up and +Z towards the viewer.

/** Middle of the dome and its half axes, sideways and up: the flowers' hearts sit on it. */
export const DOME = { y: 0.92, side: 1.1, up: 0.88 };
/** Flowers in a bouquet: today's stems, then small ones of the same kinds until the dome is full. */
const MIN_HEADS = 24;
const MAX_HEADS = 40;
/** Head sizes from the main flower to the buds; each kind has its own size on top. */
const HIERARCHY = [0.42, 0.37, 0.35, 0.33, 0.32, 0.3, 0.29, 0.28, 0.27, 0.26, 0.25, 0.24, 0.23, 0.22, 0.21, 0.2];
/** Sum of the squared radii of the room the flowers take, when they cover the dome. */
const FULLNESS = 1.75;
/** Share of that room neighbours must keep once everything has settled. */
export const SQUEEZE = 0.93;
const MAX_SPIRES = 6;

interface Species {
  /** Radius of the mesh across the flower, and the height of its heart above the cut end. */
  radius: number;
  heart: number;
  /** Size next to a rose. */
  weight: number;
  /** How near a neighbour may come, as a share of the radius: flat flowers slide over each other, cups need air. */
  close: number;
  /** 0 faces straight out of the dome, 1 straight up: cups and spikes stand on their stems. */
  upright: number;
  /** Lowest place, degrees from the top of the dome: the last ones lean on the paper's rim. */
  edge: number;
  /** Height of the tip of flowers taller than wide. */
  tip?: number;
}
const SPECIES: Record<FlowerType, Species> = {
  peonia: { radius: 1.08, heart: 0.42, weight: 1.1, close: 0.84, upright: 0, edge: 87 },
  girasole: { radius: 1.1, heart: 0.42, weight: 1.12, close: 0.78, upright: 0, edge: 87 },
  gerbera: { radius: 1.05, heart: 0.45, weight: 1.02, close: 0.78, upright: 0, edge: 87 },
  rosa: { radius: 0.84, heart: 0.5, weight: 0.98, close: 0.86, upright: 0, edge: 87 },
  ranuncolo: { radius: 1.02, heart: 0.5, weight: 0.94, close: 0.86, upright: 0, edge: 87 },
  margherita: { radius: 1.03, heart: 0.45, weight: 0.94, close: 0.76, upright: 0, edge: 87 },
  tulipano: { radius: 0.68, heart: 0.72, weight: 0.8, close: 1.18, upright: 0.6, edge: 80, tip: 1.5 },
  lavanda: { radius: 0.62, heart: -0.1, weight: 0.9, close: 0.8, upright: 0.4, edge: 70, tip: 1.2 },
};

export interface Head3D {
  type: FlowerType;
  /** "#RRGGBB" */
  color: string;
  variant: Variant;
  /** Cut end of the flower, where its mesh has its origin. */
  position: Vec3;
  /** Unit vector the flower faces. */
  direction: Vec3;
  /** Middle of the bloom and its radius. */
  heart: Vec3;
  radius: number;
  /** Mesh scale. */
  size: number;
  /** Turn around its own axis, radians. */
  spin: number;
  /** Lavender rising out of a mixed bouquet. */
  spire: boolean;
  /** Order of appearance, from the edge to the top. */
  order: number;
}

export interface Sprig3D {
  kind: SprigKind;
  variant: Variant;
  position: Vec3;
  direction: Vec3;
  spin: number;
  length: number;
}

export interface Layout3D {
  heads: Head3D[];
  sprigs: Sprig3D[];
  /** Outline of what is swept when the bouquet turns: [distance from the axis, height]. */
  outline: [number, number][];
}

interface Bloom {
  type: FlowerType;
  color: string;
  seed: number;
  r: number;
  dir: Vec3;
  spire: boolean;
}
/** Room a flower keeps to itself. */
const room = (b: Pick<Bloom, 'type' | 'r'>) => b.r * SPECIES[b.type].close;

const RAD = Math.PI / 180;
/** Height, on a dome of radius 1, of the lowest place a flower takes. */
const lowest = (type: FlowerType) => Math.cos(SPECIES[type].edge * RAD);
const hasStem = (type: FlowerType) => SPECIES[type].upright > 0;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Point of the dome in a direction from its middle. */
const onDome = (d: Vec3, lift = 0): Vec3 => [d[0] * (DOME.side + lift), DOME.y + d[1] * (DOME.up + lift), d[2] * (DOME.side + lift)];
const gap = (a: Vec3, b: Vec3) => Math.hypot((a[0] - b[0]) * DOME.side, (a[1] - b[1]) * DOME.up, (a[2] - b[2]) * DOME.side);
const toward = (polar: number, azimuth: number): Vec3 => [Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth)];

function keepAboveRim(d: Vec3, type: FlowerType): Vec3 {
  const [x, y, z] = normalize(d);
  const low = lowest(type);
  if (y >= low) return [x, y, z];
  const flat = Math.hypot(x, z) || 1;
  const k = Math.sqrt(1 - low * low) / flat;
  return [x * k, low, z * k];
}

/** Today's stems and the fillers, biggest first. */
function sizeBlooms(stems: readonly Stem[], rng: () => number): Bloom[] {
  const bloom = (s: Stem, seed: number): Bloom => ({ type: s.type, color: s.color, seed, r: 0, dir: [0, 1, 0], spire: false });
  const real = stems.map((s) => ({ b: bloom(s, s.seed), rank: SPECIES[s.type].weight * (0.8 + 0.4 * rng()) * s.scale }));
  const blooms = real.sort((a, b) => b.rank - a.rank).map(({ b }) => b);
  // In a mix, lavender rises between the other flowers instead of taking a place on the dome.
  const others = stems.filter((s) => s.type !== 'lavanda');
  let spires = 0;
  for (const b of blooms) if (others.length > 0 && b.type === 'lavanda' && spires < MAX_SPIRES) {
    b.spire = true;
    b.r = 0.26 + rng() * 0.04;
    spires++;
  }
  const kept = blooms.filter((b) => b.spire || others.length === 0 || b.type !== 'lavanda');
  const body = kept.filter((b) => !b.spire);
  let area = 0;
  for (let i = 0; i < MAX_HEADS; i++) {
    let b = body[i];
    if (!b) {
      if (i >= MIN_HEADS && area >= FULLNESS) break;
      b = bloom(pick(rng, others.length > 0 ? others : stems), Math.floor(rng() * 1e9));
      body.push(b);
    }
    b.r = (HIERARCHY[i] ?? 0.2) * SPECIES[b.type].weight * (0.95 + rng() * 0.1);
    if (hasStem(b.type)) b.r = 0.18 + b.r * 0.35; // cups and spikes are all much alike
    area += room(b) ** 2;
  }
  const fill = Math.min(1.15, Math.max(0.85, Math.sqrt(FULLNESS / area)));
  for (const b of body) b.r *= fill;
  return [...body, ...kept.filter((b) => b.spire)];
}

const likeness = (a: Bloom, b: Bloom) => (a.color === b.color ? (a.type === b.type ? 1 : 0.55) : a.type === b.type ? 0.25 : 0);

/** Pushes crowded neighbours apart along the dome; the main flower, first, stays. Returns the tightest pair. */
function settle(body: readonly Bloom[], passes: number): number {
  let tightest = Infinity;
  for (let pass = 0; pass <= passes; pass++) {
    tightest = Infinity;
    for (let i = 0; i < body.length; i++) for (let j = i + 1; j < body.length; j++) {
      const [a, b] = [body[i] as Bloom, body[j] as Bloom];
      const d = gap(a.dir, b.dir) || 1e-6;
      const reach = room(a) + room(b);
      tightest = Math.min(tightest, d / reach);
      const push = reach * 1.04 - d;
      if (push <= 0 || pass === passes) continue;
      const share = i === 0 ? 1 : a.r / (a.r + b.r);
      const step = (push / d) * 0.55;
      const away: Vec3 = [a.dir[0] - b.dir[0], a.dir[1] - b.dir[1], a.dir[2] - b.dir[2]];
      a.dir = keepAboveRim([a.dir[0] + away[0] * step * (1 - share), a.dir[1] + away[1] * step * (1 - share), a.dir[2] + away[2] * step * (1 - share)], a.type);
      b.dir = keepAboveRim([b.dir[0] - away[0] * step * share, b.dir[1] - away[1] * step * share, b.dir[2] - away[2] * step * share], b.type);
    }
  }
  return tightest;
}

/** Spreads the flowers over the dome: big ones apart, like ones apart, none through another. */
function arrange(body: Bloom[], rng: () => number): void {
  const spin = rng() * Math.PI * 2;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const low = Math.min(...body.map((b) => lowest(b.type)));
  const sites = body.map((_, i) => {
    const y = 1 - ((i + 0.4) / body.length) * (1 - low);
    return toward(Math.acos(y), spin + i * golden);
  });
  const placed: Bloom[] = [];
  const main = toward((52 + rng() * 8) * RAD, (rng() < 0.5 ? -1 : 1) * (0.3 + rng() * 0.2));
  body.forEach((b, i) => {
    let best = 0;
    let least = Infinity;
    sites.forEach((site, k) => {
      let cost = i === 0 ? gap(site, main) : 0;
      for (const o of placed) {
        const d = gap(site, o.dir);
        cost += (b.r * o.r * 0.9) / (d * d) + likeness(b, o) * Math.exp(-((d / 0.75) ** 2)) * 0.5;
      }
      if (cost < least) [least, best] = [cost, k];
    });
    b.dir = i === 0 ? main : keepAboveRim(sites[best] as Vec3, b.type);
    sites.splice(best, 1);
    placed.push(b);
  });
  // Too many for the dome: all shrink together until they fit side by side.
  for (let k = 0; k < 14 && settle(body, 90) < SQUEEZE; k++) for (const b of body) b.r *= 0.97;
}

/** The spot among `spots` with the most room around it, and how much: below 0 it is under a flower. */
function freest(spots: readonly Vec3[], taken: readonly { dir: Vec3; r: number }[]): { spot: Vec3; room: number } {
  let best = spots[0] as Vec3;
  let most = -Infinity;
  for (const s of spots) {
    let room = Infinity;
    for (const t of taken) room = Math.min(room, gap(s, t.dir) - t.r);
    if (room > most) [most, best] = [room, s];
  }
  return { spot: best, room: most };
}

const randomSpots = (rng: () => number, n: number, from: number, to: number) =>
  Array.from({ length: n }, () => toward((from + (to - from) * Math.sqrt(rng())) * RAD, rng() * Math.PI * 2));

function variantOf(b: Bloom, rank: number): Variant {
  if (rank < 2) return 1;
  if (hasStem(b.type)) return ((b.seed % 2) + 2) as Variant;
  return b.r > 0.235 ? 2 : 3;
}

/** Deterministic: the same bouquet always gives the same arrangement. */
export function layoutBouquet3D(bouquet: Pick<Bouquet, 'stems'>): Layout3D {
  const rng = createRng(bouquet.stems.reduce((h, s) => (Math.imul(h, 31) ^ s.seed) >>> 0, 0x5bd1e995));
  const blooms = sizeBlooms(bouquet.stems, rng);
  const body = blooms.filter((b) => !b.spire);
  arrange(body, rng);
  const taken = body.map((b) => ({ dir: b.dir, r: b.r }));
  for (const b of blooms) if (b.spire) {
    b.dir = freest(randomSpots(rng, 70, 8, 62), taken).spot;
    taken.push({ dir: b.dir, r: 0.24 });
  }

  const lowFirst = [...blooms].sort((a, b) => a.dir[1] - b.dir[1]);
  const heads = blooms.map((b, i): Head3D => {
    const { radius, heart: height } = SPECIES[b.type];
    const upright = SPECIES[b.type].upright * (0.4 + 0.6 * Math.max(0, b.dir[1])); // at the edge its stem leans in, to the ribbon
    const size = b.r / radius;
    // Big flowers stand a little proud of the small ones, whose petals slip under theirs.
    const heart = onDome(b.dir, b.spire ? 0.02 : (b.r - 0.28) * 0.5);
    // Faces away from a point in the stems, so the dome opens like a fan.
    const out = normalize([heart[0], (heart[1] - 0.5) * 0.95, heart[2]]);
    const direction = normalize([out[0] * (1 - upright), out[1] * (1 - upright) + upright, out[2] * (1 - upright)]);
    return {
      type: b.type, color: b.color, variant: variantOf(b, i), direction, heart, radius: b.r, size, spire: b.spire,
      position: [heart[0] - direction[0] * height * size, heart[1] - direction[1] * height * size, heart[2] - direction[2] * height * size],
      spin: ((b.seed % 360) * Math.PI) / 180, order: lowFirst.indexOf(b),
    };
  });

  const sprigs: Sprig3D[] = [];
  const grow = (from: Vec3, direction: Vec3, length: number) => {
    const n = sprigs.length;
    sprigs.push({ kind: n % 3 === 1 ? 'euca' : 'ruscus', variant: ((n % 2) + 1) as Variant, position: from, direction, spin: rng() * Math.PI * 2, length: length * (0.9 + rng() * 0.2) });
  };
  // Leaves lying under the flowers: whatever shows between them is green.
  const turn = rng() * Math.PI * 2;
  const deep = body.some((b) => hasStem(b.type)) ? 0.48 : 0.3; // cups reach further down
  for (let i = 0; i < 26; i++) {
    const d = toward(Math.acos(1 - ((i + 0.5) / 26) * 1.0), turn + i * 2.4);
    const across: Vec3 = normalize([d[2] + 0.3 * d[0], 0.4, -d[0] + 0.3 * d[2]]);
    grow(onDome(d, -deep), normalize([d[0] * 0.25 + across[0], d[1] * 0.25 + across[1], d[2] * 0.25 + across[2]]), 0.46);
  }
  // Sprigs in the widest gaps, tips just over the flowers.
  for (let i = 0; i < 9; i++) {
    const { spot, room: space } = freest(randomSpots(rng, 60, 24, 78), taken);
    if (space < 0.02) break; // the flowers cover everything
    taken.push({ dir: spot, r: 0.14 });
    grow(onDome(spot, -0.4), spot, 0.62);
  }
  // A fringe all round, over the rim of the paper.
  for (let i = 0; i < 10; i++) {
    const around = Array.from({ length: 9 }, () => toward((78 + rng() * 12) * RAD, turn + ((i + rng() * 0.8) / 10) * Math.PI * 2));
    const { spot: d } = freest(around, taken);
    grow(onDome(d, -0.24), normalize([d[0], (i % 2 ? -0.02 : 0.3) + rng() * 0.12, d[2]]), i % 2 ? 0.62 : 0.74);
  }
  return { heads, sprigs, outline: outlineOf(heads, sprigs) };
}

/** Height of a slice of the outline. */
const SLICE = 0.1;

function outlineOf(heads: readonly Head3D[], sprigs: readonly Sprig3D[]): [number, number][] {
  const widest = new Map<number, [number, number]>();
  const add = (r: number, y: number) => {
    const slice = Math.round(y / SLICE);
    const known = widest.get(slice);
    if (!known || r > known[0]) widest.set(slice, [r, y]);
  };
  const ball = ([x, y, z]: Vec3, r: number) => {
    for (let k = 0; k < 12; k++) add(Math.abs(Math.hypot(x, z) + r * Math.sin((k * Math.PI) / 6)), y + r * Math.cos((k * Math.PI) / 6));
  };
  const along = (p: Vec3, d: Vec3, l: number): Vec3 => [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
  for (const h of heads) {
    ball(h.heart, h.radius);
    const tip = SPECIES[h.type].tip;
    if (tip) ball(along(h.position, h.direction, tip * h.size), h.radius * 0.5);
  }
  for (const s of sprigs) for (const f of [0.6, 1.05]) ball(along(s.position, s.direction, s.length * f), s.length * 0.16);
  for (const y of [RIM + 0.12, RIM * 0.6, 0]) add(wrapRadius(Math.min(y, RIM)) + 0.08, y);
  add(wrapRadius(FOOT) * 1.12, FOOT);
  return [...widest.values()];
}

// ---- Camera ----

export const FOV = 20;
/** Angle of the camera from straight above, degrees: at rest, and the range the finger can reach. */
export const VIEW = { rest: 76, from: 67, to: 87 };

export interface Framing {
  /** Distance of the camera, and the height on the bouquet's axis it looks at. */
  distance: number;
  target: number;
}

/** Points on a circle that stand in for the swept outline. */
const RING = Array.from({ length: 48 }, (_, i) => [Math.sin((i / 48) * Math.PI * 2), Math.cos((i / 48) * Math.PI * 2)] as const);
const MARGIN = { side: 4, top: 4, bottom: 11 };

/** Where the outline lands on the canvas, CSS pixels: for each height, how far it reaches from the middle. */
function project(outline: readonly [number, number][], { distance, target }: Framing, polar: number, width: number, height: number) {
  const [s, c] = [Math.sin(polar * RAD), Math.cos(polar * RAD)];
  const f = height / 2 / Math.tan((FOV * RAD) / 2);
  const points: [number, number][] = [];
  for (const [r, y] of outline) for (const [x, z] of RING) {
    const up = y - target;
    const depth = distance - (r * z * s + up * c);
    points.push([width / 2 + (r * x * f) / depth, height / 2 - ((up * s - r * z * c) * f) / depth]);
  }
  return points;
}

/**
 * The closest camera from which the whole bouquet, however it is turned, stays on the canvas and clear of
 * the text (`avoid`, CSS pixels), its foot at the bottom.
 */
export function frameBouquet(outline: readonly [number, number][], width: number, height: number, avoid: readonly Rect[] = []): Framing {
  const angles = [VIEW.rest, VIEW.from, VIEW.to];
  let framing: Framing = { distance: 6, target: 1 };
  for (let k = 0; k < 90; k++) {
    const distance = 6 * 1.02 ** k;
    // Look higher until the foot sits on the bottom margin.
    let [lo, hi] = [-2, 4];
    for (let i = 0; i < 16; i++) {
      const target = (lo + hi) / 2;
      const lowest = Math.max(...project(outline, { distance, target }, VIEW.rest, width, height).map((p) => p[1]));
      if (lowest > height - MARGIN.bottom) hi = target;
      else lo = target;
    }
    framing = { distance, target: lo };
    const fits = angles.every((polar) => project(outline, framing, polar, width, height).every(([x, y]) =>
      x >= MARGIN.side && x <= width - MARGIN.side && y >= MARGIN.top && y <= height && !avoid.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)));
    if (fits) break;
  }
  return framing;
}
