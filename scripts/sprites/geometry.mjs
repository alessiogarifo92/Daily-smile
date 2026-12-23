// Procedural flowers, sprigs, paper and ribbon, shared by all the flower styles: Blender renders these
// meshes (photo/), the ink-and-watercolour painter draws over them (watercolour/) and the app's 3D
// style builds them on the phone (web/src/flowerMesh.ts), with fewer triangles: a low `q` and `lite`.
// Types for the app are in geometry.d.mts.
// Y is up and a flower head has a radius of about 1. A mesh holds, per vertex:
//   pos  x, y, z
//   mix  how much of the petal palette it wears: [base, body, edge, heart] (zeros on tinted parts)
//   col  its own linear colour (zeros on petals, which take the palette's)
//   puv  petal space: u (-1..1 across), v (0..1 along), t (0 inner .. 1 outer petal), random
//   id   petal number, from 1; `parts` names what each petal is (petal, gold, green, disc, ...)
const D = Math.PI / 180;
const GOLDEN = 137.508 * D;
const TAU = Math.PI * 2;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Smoothstep. */
export const ss = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexLinear = (h) => [1, 3, 5].map((i) => linear(parseInt(h.slice(i, i + 2), 16) / 255));
const mixed = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((x) => x / l);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Colours of the parts that never wear the petal palette: [base, body, edge, heart].
const TINT = {
  gold: ['#A8701A', '#E3A52C', '#FFD766', '#E0A030'],
  green: ['#7F8F3C', '#A9B45A', '#C9CF86', '#7E9140'],
  disc: ['#1E0F08', '#4A2A14', '#7A4B22', '#3A2110'],
  dark: ['#1C0D0C', '#3D1D1A', '#6B3A2E', '#2A1412'],
  stem: ['#3E6B34', '#5F8F4B', '#86AE68', '#4D7A3E'],
};

export function newMesh() {
  return { pos: [], mix: [], col: [], puv: [], id: [], idx: [], petals: 0, parts: ['none'] };
}

function begin(m, part) {
  m.parts.push(part);
  return { start: m.pos.length / 3, id: ++m.petals };
}

/** Colour of a petal point as shares of [base, body, edge, heart]: deep at the claw and heart, pale at the rim. */
function shares(t, v, u, rnd) {
  let w = [1, 0, 0, 0];
  const to = (i, k) => (w = w.map((x, j) => x * (1 - k) + (i === j ? k : 0)));
  to(1, ss(0.05, 0.62, v));
  to(2, ss(0.72, 1, v) * 0.75 + 0.15 * ss(0.5, 1, Math.abs(u)));
  to(3, (1 - ss(0, 0.34, t)) * 0.65);
  return w.map((x) => x * (0.93 + rnd * 0.14));
}

function vertex(m, id, part, x, y, z, u, v, t, rnd) {
  const w = shares(t, v, u, rnd);
  m.pos.push(x, y, z);
  if (part === 'petal') {
    m.mix.push(...w);
    m.col.push(0, 0, 0);
  } else {
    const tint = TINT[part].map(hexLinear);
    m.mix.push(0, 0, 0, 0);
    m.col.push(...[0, 1, 2].map((k) => w.reduce((a, x2, j) => a + x2 * tint[j][k], 0)));
  }
  m.puv.push(u, v, t, rnd);
  m.id.push(id);
}

function grid(m, start, nu, nv, flip = false) {
  const row = nu + 1;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = start + j * row + i;
    const b = a + row;
    if (flip) m.idx.push(a, b, a + 1, a + 1, b, b + 1);
    else m.idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
}

/**
 * Centre line of a petal: a cubic Bezier in [radius, height], resampled by arc length, with an
 * outward curl that starts at `from`. Returns v -> [radius, height, direction].
 */
function centreLine(path, curl, from) {
  const M = 48;
  const N = 60;
  const raw = [];
  for (let i = 0; i <= M; i++) {
    const s = i / M;
    const q = 1 - s;
    const w = [q * q * q, 3 * q * q * s, 3 * q * s * s, s * s * s];
    raw.push([0, 1].map((k) => w.reduce((a, x, j) => a + x * path[j][k], 0)));
  }
  const len = [0];
  for (let i = 1; i <= M; i++) len.push(len[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = len[M];
  const line = [];
  let [r, y] = path[0];
  let j = 1;
  for (let i = 0; i <= N * 1.1; i++) {
    const v = i / N;
    while (j < M && len[j] < Math.min(v, 1) * total) j++;
    const a = Math.atan2(raw[j][0] - raw[j - 1][0], raw[j][1] - raw[j - 1][1]) + curl * Math.max(0, (v - from) / (1 - from)) ** 1.4;
    line.push([r, y, a]);
    r += (Math.sin(a) * total) / N;
    y += (Math.cos(a) * total) / N;
  }
  return (v) => {
    const x = clamp(v * N, 0, line.length - 1.001);
    const i = Math.floor(x);
    return [0, 1, 2].map((k) => lerp(line[i][k], line[i + 1][k], x - i));
  };
}

/** Broad petal wrapped around the axis (rose, peony, ranunculus, tulip); `half` is its half angle. */
function petal(m, p) {
  const { az, path, half, t = 0, nu = 12, nv = 12, part = 'petal' } = p;
  const { rc = 1, cup = 1, drop = 0.25, dropPow = 2.6, tip = 0, notch = 0, ruffle = 0, freq = 3, roll = 0, taper = 0.12, rnd = 0.5, phase = 0 } = p;
  const at = centreLine(path, p.curl ?? 0, p.curlFrom ?? 0.72);
  const { start, id } = begin(m, part);
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const au = Math.abs(u);
      let ve = v * (1 - drop * au ** dropPow + tip * Math.exp(-((u / 0.2) ** 2)));
      ve *= 1 + notch * (Math.sin(u * 3.1 + phase * 3) * 0.62 + Math.sin(u * 6.7 + phase * 7) * 0.38) * ss(0.5, 1, v);
      const [r, y, a] = at(ve);
      const width = (0.4 + 0.6 * ss(0, 0.6, ve)) * (1 - taper * ss(0.55, 1, v) ** 2);
      const ang = u * half * width;
      const R = Math.max(r, 0.02) * rc;
      const side = R * Math.sin(ang);
      let off = R * (1 - Math.cos(ang)) * cup;
      off -= roll * ss(0.5, 1, au) * ss(0.35, 0.95, v);
      off += ruffle * ss(0.35, 1, v) * (0.35 + 0.65 * au) * (Math.sin(u * freq * 1.9 + phase + 2.2 * v) + 0.45 * Math.sin(u * freq * 4.1 - phase * 2));
      const rr = r - Math.cos(a) * off;
      vertex(m, id, part, rr * ca - side * sa, y + Math.sin(a) * off, rr * sa + side * ca, u, v, t, rnd);
    }
  }
  grid(m, start, nu, nv);
}

/**
 * Strap petal (daisy, gerbera, sunflower): `width` is its real width, `shape(v)` its outline (0..1).
 * `ribs` presses two grooves along it, `fold` lifts the sides, `twist` turns it around its length.
 */
function strap(m, p) {
  const { az, path, width, shape, nu = 8, nv = 14, ribs = 0, fold = 0, twist = 0, notch = 0, rnd = 0.5, phase = 0, t = 1, part = 'petal' } = p;
  const at = centreLine(path, p.curl ?? 0, p.curlFrom ?? 0.5);
  const { start, id } = begin(m, part);
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const [r, y, a] = at(v * (1 - notch * (0.5 + 0.5 * Math.cos(u * 9 + phase)) * ss(0.8, 1, v)));
      const x = u * width * 0.5 * shape(v);
      const lift = width * (fold * u * u - ribs * Math.cos(u * 7.5) * ss(0.05, 0.4, v)) + x * Math.sin(twist * v);
      const side = x * Math.cos(twist * v);
      const rr = r - Math.cos(a) * lift;
      vertex(m, id, part, rr * ca - side * sa, y + Math.sin(a) * lift, rr * sa + side * ca, u, v, t, rnd);
    }
  }
  grid(m, start, nu, nv);
}

/** Small rounded bud or floret growing from `o` along `dir`. */
function bud(m, o, dir, len, rad, part, rnd, t = 1, seg = 6, rings = 5) {
  const d = unit(dir);
  const s = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const b = cross(d, s);
  const { start, id } = begin(m, part);
  for (let j = 0; j <= rings; j++) {
    const v = j / rings;
    const r = rad * Math.sin(Math.PI * (0.12 + 0.88 * v)) ** 0.7;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU;
      const p = [0, 1, 2].map((k) => o[k] + d[k] * len * v + (j === rings ? 0 : r) * (Math.cos(a) * s[k] + Math.sin(a) * b[k]));
      vertex(m, id, part, ...p, (i / seg) * 2 - 1, v, t, rnd);
    }
  }
  grid(m, start, seg, rings, true);
}

export function tube(m, pts, rad, part = 'stem', seg = 7) {
  const { start, id } = begin(m, part);
  pts.forEach((p, i) => {
    const d = unit((pts[i + 1] ?? p).map((x, k) => x - (pts[i - 1] ?? p)[k]));
    const s = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const b = cross(d, s);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU;
      const q = [0, 1, 2].map((k) => p[k] + rad * (Math.cos(a) * s[k] + Math.sin(a) * b[k]));
      vertex(m, id, part, ...q, (j / seg) * 2 - 1, i / pts.length, 1, 0.5);
    }
  });
  grid(m, start, seg, pts.length - 1, true);
}

/** Dome of florets in a sunflower spiral; `partAt(s)` names them from the centre (0) to the rim (1). */
function dome(m, { count, radius, height, y0, size, partAt, r, len = 1.6, lite = false }) {
  // A closed cap below, with a skirt down to the petals: no gap shows what is behind the flower.
  const { start, id } = begin(m, partAt(0.6));
  const NU = lite ? 18 : 28;
  const NV = lite ? 5 : 8;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const s = j === 0 ? 1 : 1 - (j - 1) / (NV - 1);
    const y = j === 0 ? y0 - 0.22 : y0 + height * (1 - s * s) - 0.03;
    const a = (i / NU) * TAU;
    vertex(m, id, partAt(0.6), Math.cos(a) * s * radius, y, Math.sin(a) * s * radius, (i / NU) * 2 - 1, 0.3, 1, 0.3);
  }
  grid(m, start, NU, NV);
  for (let i = 0; i < count; i++) {
    const s = Math.sqrt((i + 0.2) / count);
    const a = i * GOLDEN;
    const normal = [Math.cos(a) * s * height * 1.6, radius, Math.sin(a) * s * height * 1.6];
    const k = size * (0.8 + 0.35 * s) * (0.9 + 0.2 * r());
    bud(m, [Math.cos(a) * s * radius, y0 + height * (1 - s * s) - k * 0.4, Math.sin(a) * s * radius], normal, k * len, k * 0.62, partAt(s), r(), 1, lite ? 4 : 5, lite ? 2 : 3);
  }
}

// ---- flowers -------------------------------------------------------------------------------------
// Every flower: (seed, open 0 bud .. 1 blown, q mesh density, options) -> mesh.
// `sparse` leaves out petals that ink outlines would turn into a scribble; `lite` simplifies the small
// parts (stamens, florets, buds) that `q` does not reach, for drawing in real time.

function rose(seed, open, q) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  const n = Math.round(lerp(16, 34, open));
  const Rmax = lerp(0.55, 0.84, open);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const R = lerp(0.045, Rmax, t ** 0.95) * (1 + J(0.05));
    const H = lerp(1.18, lerp(1.0, 0.62, open), t ** 1.6) * (1 + J(0.035));
    petal(m, {
      az: i * GOLDEN + J(0.18), t, rnd: r(), phase: r() * TAU,
      path: [[0.03 + 0.06 * t, 0], [R * 0.9 + 0.16 * (1 - t), -0.02], [R * lerp(1.7, 0.86, t ** 0.6), H * 0.62], [R, H]],
      curl: lerp(5, 118, t ** 0.9) * D * (1 + J(0.22)), curlFrom: lerp(0.86, 0.6, t),
      half: lerp(135, 64, t ** 0.55) * D, rc: lerp(1, 1.12, t), cup: lerp(1, 0.86, t),
      drop: lerp(0.08, 0.3, t), dropPow: lerp(3, 2.4, t), taper: lerp(0.1, 0.42, t), tip: 0.035 * ss(0.4, 1, t),
      roll: 0.07 * ss(0.3, 1, t), notch: 0.012, ruffle: 0.012 + 0.02 * t, freq: 1.6,
      nu: Math.round(lerp(12, 18, t) * q), nv: Math.round(14 * q),
    });
  }
  return m;
}

function ranunculus(seed, open, q, { sparse = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  const n = Math.round(lerp(52, 84, open) * (sparse ? 0.56 : 1));
  const Rmax = lerp(0.74, 1.04, open);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const outer = ss(0.72, 1, t);
    const eye = t < 0.06;
    const R = lerp(0.03, Rmax, t ** 0.72) * (1 + J(0.03));
    const H = (0.98 + 0.07 * ss(0, 0.3, t) - lerp(0.26, 0.46, open) * ss(0.35, 1, t) ** 1.15) * (1 + J(0.025));
    petal(m, {
      az: i * GOLDEN + J(0.12), t: eye ? 1 : 0.12 + t, part: eye ? 'green' : 'petal', rnd: r(), phase: r() * TAU,
      path: [[0.02, 0], [R * 0.9 + 0.25 * (1 - t), -0.03], [R + 0.15 * (1 - t) ** 0.7 + 0.03, H * 0.62], [R, H]],
      curl: (lerp(-6, 8, t) + 46 * outer * open + J(6)) * D, curlFrom: 0.6,
      half: lerp(95, sparse ? 50 : 56, t ** 0.7) * D, cup: lerp(1, 0.93, outer),
      drop: 0.15, dropPow: 3.2, notch: 0.018, ruffle: 0.006 + 0.022 * outer, freq: 1.5, roll: 0.02 * outer,
      nu: Math.round(12 * q), nv: Math.round(9 * q),
    });
  }
  return m;
}

/** `hearted` shows the golden stamens in the middle. */
function peony(seed, open, q, { hearted = true, sparse = false, lite = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  // Broad guard petals in two uneven rows.
  for (const [k0, n, R, H, c] of [[0, 7, 1.12, 0.2, 40], [0.5, 7, 0.98, 0.42, 34]]) for (let k = 0; k < n; k++) {
    const Rk = lerp(0.8, 1, open) * R * (1 + J(0.07));
    const Hk = lerp(0.6, H, open) * (1 + J(0.2));
    petal(m, {
      az: ((k + k0) / n) * TAU + J(0.16), t: 1, rnd: r(), phase: r() * TAU,
      path: [[0.06, 0], [Rk * 0.6, -0.12], [Rk * 0.95, Hk * 0.35], [Rk, Hk]],
      curl: (c + J(22)) * D, curlFrom: 0.68, half: (40 + J(5)) * D, rc: 1.12, cup: 0.9,
      drop: 0.2, dropPow: 3, notch: 0.045, ruffle: 0.045, freq: 1.7, roll: 0.03, nu: Math.round(18 * q), nv: Math.round(14 * q),
    });
  }
  // Ruffled bowl: petals shrink and crumple towards the middle.
  const n = sparse ? 38 : 54;
  const hole = hearted ? 0.2 : 0.02;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const R = lerp(hole, 0.86, t ** 0.8) * lerp(0.82, 1, open) * (1 + J(0.13));
    const H = lerp(hearted ? 0.6 : 0.9, 0.52, t ** 1.4) + 0.26 * Math.sin(Math.PI * t) * (hearted ? 1 : 0.35) + 0.12 + J(0.07);
    petal(m, {
      az: i * GOLDEN + J(0.35), t: 0.25 + 0.75 * t, rnd: r(), phase: r() * TAU,
      path: [[0.04 + 0.1 * t, 0.02], [R * 0.9 + 0.18 * (1 - t), 0.02], [R * 1.08 + 0.1 * (1 - t), H * 0.6], [R, H]],
      curl: (lerp(-38, 26, t) + J(34)) * D, curlFrom: 0.55, half: lerp(66, 40, t) * (1 + J(0.2)) * D, rc: 1.08, cup: 0.85 + J(0.2),
      drop: 0.17, dropPow: 2.8, notch: 0.06, ruffle: lerp(0.05, 0.045, t), freq: 2.1 + r(), nu: Math.round(14 * q), nv: Math.round(11 * q),
    });
  }
  const stamens = lite ? 24 : 46;
  if (hearted) for (let i = 0; i < stamens; i++) {
    const s = Math.sqrt(i / stamens) * 0.24;
    const h = 0.6 + J(0.06) - s * 0.25;
    petal(m, {
      az: i * GOLDEN, t: 1, part: 'gold', rnd: r(), path: [[s * 0.5, 0.2], [s * 0.7, 0.35], [s * 0.9, h * 0.8], [s, h]],
      curl: 0.6, curlFrom: 0.85, half: (lite ? 0.04 : 0.028) / Math.max(s, 0.03), drop: 0.1, nu: lite ? 1 : 3, nv: lite ? 3 : 5,
    });
  }
  return m;
}

/** Egg-shaped cup of six pointed petals on its stem; seen from the side, unlike the rosettes. */
function tulip(seed, open, q) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  for (const [k0, belly, H, lip] of [[0.5, 0.56, 1.5, 0.3], [0, 0.63, 1.44, 0.4]]) for (let k = 0; k < 3; k++) {
    const B = belly * lerp(0.94, 1.1, open) * (1 + J(0.03));
    const Hk = H * (1 + J(0.04));
    const L = lerp(lip * 0.75, lip * 1.75, open) * (1 + J(0.12));
    petal(m, {
      az: ((k + k0) / 3) * TAU + J(0.1) + seed, t: k0 ? 0.55 : 1, rnd: r(), phase: r() * TAU,
      path: [[0.05, 0], [B * 1.35, 0.02], [B * 1.22, Hk * 0.68], [L, Hk]],
      curl: lerp(-4, 34, open) * (1 + J(0.5)) * D, curlFrom: 0.82, half: 74 * D, rc: 1.05, cup: 0.95,
      drop: 0.36, dropPow: 2, tip: 0.05, taper: 0.38, notch: 0.012, ruffle: 0.014, freq: 1.4, roll: 0.045,
      nu: Math.round(20 * q), nv: Math.round(20 * q),
    });
  }
  const lean = J(0.1);
  tube(m, Array.from({ length: 9 }, (_, i) => [lean * (i / 8) ** 2, 0.04 - 0.95 * (i / 8), 0]), 0.062, 'stem', 10);
  return m;
}

const daisyShape = (v) => (0.42 + 0.58 * ss(0, 0.55, v)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.82) / 0.18) ** 2.4)) + 0.02;
const pointedShape = (v) => (0.45 + 0.55 * ss(0, 0.42, v)) * (1 - ss(0.45, 1.02, v) ** 1.25) + 0.015;

/** Slender white-daisy petals around a golden dome. */
function daisy(seed, open, q, { sparse = false, lite = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  for (const [k0, n, y, R] of [[0, 12, 0.42, 1.04], [0.5, 12, 0.48, 1.0]]) for (let k = 0; k < n; k++) {
    const Rk = R * (1 + J(0.05));
    const up = lerp(0.34, -0.06, open) + J(0.07);
    strap(m, {
      az: ((k + k0) / n) * TAU + J(0.07), rnd: r(), phase: r() * TAU, width: 0.185 * (1 + J(0.1)), shape: daisyShape,
      path: [[0.2, y], [0.45, y + 0.06], [Rk * 0.8, y + 0.05 + up * 0.7], [Rk, y + up]],
      curl: J(12) * D, ribs: sparse ? 0 : 0.07, fold: 0.1, twist: J(0.25), notch: 0.05, nu: Math.round(8 * q), nv: Math.round(12 * q),
    });
  }
  dome(m, { count: lite ? 34 : sparse ? 60 : 210, radius: 0.31, height: 0.17, y0: 0.47, size: lite ? 0.068 : sparse ? 0.052 : 0.03, partAt: () => 'gold', r, lite });
  return m;
}

/** Layer on layer of narrow petals, a fringe of short florets and a dark eye. */
function gerbera(seed, open, q, { sparse = false, lite = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  const rows = [[24, 1.06, 0.36, 0.2], [24, 0.96, 0.44, 0.19], [20, 0.78, 0.5, 0.165]];
  rows.slice(0, sparse ? 2 : 3).forEach(([n, R, y, w], row) => {
    for (let k = 0; k < n; k++) {
      const Rk = R * (1 + J(0.045));
      const up = lerp(0.4, 0.02, open) + row * 0.07 + J(0.05);
      strap(m, {
        az: ((k + row * 0.5) / n) * TAU + J(0.05), t: 1 - row * 0.12, rnd: r(), phase: r() * TAU, width: w * (1 + J(0.08)), shape: daisyShape,
        path: [[0.14, y], [0.4, y + 0.07], [Rk * 0.78, y + 0.07 + up * 0.7], [Rk, y + up]],
        curl: (14 + J(10)) * D, ribs: sparse ? 0 : 0.09, fold: 0.13, twist: J(0.2), nu: Math.round(8 * q), nv: Math.round(12 * q),
      });
    }
  });
  // Fringe of short florets around the eye.
  for (const [n, R, y] of sparse ? [[20, 0.45, 0.56]] : [[34, 0.5, 0.54], [30, 0.41, 0.58], [24, 0.33, 0.6]]) for (let k = 0; k < n; k++) {
    const Rk = R * (1 + J(0.09));
    strap(m, {
      az: (k / n) * TAU + J(0.1), t: 0.3, rnd: r(), width: sparse ? 0.12 : 0.062, shape: pointedShape,
      path: [[0.12, y - 0.04], [0.2, y + 0.06], [Rk * 0.8, y + 0.14], [Rk, y + 0.15 + J(0.03)]], fold: 0.2, nu: lite ? 2 : 4, nv: lite ? 3 : 6,
    });
  }
  dome(m, { count: sparse ? 26 : 130, radius: 0.235, height: 0.1, y0: 0.6, size: sparse ? 0.06 : 0.03, len: 2.2, partAt: (s) => (s < 0.42 ? 'green' : 'dark'), r, lite });
  return m;
}

/** Pointed petals in two rows around a wide seed disc. */
function sunflower(seed, open, q, { sparse = false, lite = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  // Green bracts peek out behind.
  for (let k = 0; k < 13; k++) strap(m, {
    az: (k / 13) * TAU + J(0.1), part: 'stem', rnd: r(), width: 0.3, shape: pointedShape, fold: 0.15,
    path: [[0.3, 0.32], [0.5, 0.32], [0.75, 0.36], [0.94 + J(0.05), 0.4 + J(0.08)]], nu: lite ? 2 : 6, nv: lite ? 3 : 8,
  });
  for (const [k0, n, y, R, w] of [[0, 17, 0.4, 1.14, 0.35], [0.5, 17, 0.47, 1.05, 0.32]]) for (let k = 0; k < n; k++) {
    const Rk = R * (1 + J(0.06));
    const up = lerp(0.5, 0.08, open) + J(0.09);
    strap(m, {
      az: ((k + k0) / n) * TAU + J(0.09), rnd: r(), phase: r() * TAU, width: w * (1 + J(0.12)), shape: pointedShape,
      path: [[0.36, y], [0.56, y + 0.06], [Rk * 0.84, y + 0.06 + up * 0.62], [Rk, y + up]],
      curl: J(26) * D, ribs: sparse ? 0 : 0.045, fold: 0.14, twist: J(0.4), nu: Math.round(9 * q), nv: Math.round(14 * q),
    });
  }
  dome(m, {
    count: lite ? 70 : sparse ? 110 : 420, radius: 0.5, height: 0.11, y0: 0.5, size: lite ? 0.076 : sparse ? 0.062 : 0.034, len: 1.8,
    partAt: (s) => (s < 0.34 ? 'green' : s > 0.8 ? 'gold' : 'disc'), r, lite,
  });
  return m;
}

/** A small bunch of spikes, each with whorls of buds along its stem, standing on the Y axis. */
function lavender(seed, open, _q, { sparse = false, lite = false } = {}) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  const spikes = Math.round(lerp(3, 5, open));
  for (let s = 0; s < spikes; s++) {
    const k = spikes === 1 ? 0 : s / (spikes - 1) - 0.5;
    const lean = k * 0.95 + J(0.07);
    const z = ((s % 2) - 0.5) * 0.24;
    const top = 1.12 - Math.abs(k) * 0.55 + J(0.12);
    const at = (h) => [lean * (h + 1.2) * 0.42 + k * 0.3, h, z];
    tube(m, Array.from({ length: 8 }, (_, i) => at(lerp(-1.25, top, i / 7))), 0.02, 'stem', lite ? 3 : 6);
    const whorls = 8;
    const foot = top - 1.28;
    for (let w = 0; w < whorls; w++) {
      const f = w / (whorls - 1);
      // The lowest whorl stands a little apart, the way lavender grows.
      const h = foot + (w === 0 ? 0 : 0.17 + (f * 1.1)) * 0.98;
      const o = at(h);
      const n = sparse ? 5 : 9;
      const big = Math.sin(Math.PI * (0.22 + 0.62 * f)) * (w === 0 ? 0.8 : 1);
      for (const [layer, tilt] of sparse ? [[0, 0.75]] : [[0, 0.5], [1, 1.1]]) for (let i = 0; i < n; i++) {
        const a = ((i + layer * 0.5) / n) * TAU + w * 0.7 + J(0.15);
        const dir = [Math.cos(a), tilt + J(0.15), Math.sin(a)];
        bud(m, o, dir, (sparse ? 0.23 : 0.185) * big * (1 + J(0.15)), (sparse ? 0.068 : 0.043) * big, 'petal', r(), 1, lite ? 4 : 6, lite ? 2 : 5);
      }
    }
    for (let i = 0; i < 5; i++) bud(m, at(top - 0.04), [J(0.5), 1, J(0.5)], 0.15, sparse ? 0.05 : 0.036, 'petal', r(), 1, lite ? 4 : 6, lite ? 3 : 5);
  }
  return m;
}

const FLOWERS = { rosa: rose, ranuncolo: ranunculus, peonia: peony, tulipano: tulip, margherita: daisy, gerbera, girasole: sunflower, lavanda: lavender };
export const flower = (type, seed, open, q = 1, options = {}) => FLOWERS[type](seed, open, q, options);

// ---- greenery ------------------------------------------------------------------------------------

const RUSCUS = ['#2F5B38', '#5C8F50', '#A9C98A'].map(hexLinear);
const EUCALYPTUS = ['#6E8F7C', '#A3BBA6', '#CBDAC6'].map(hexLinear);

/** Leaf blade from `o` growing along `dir`, `side` across it. */
function blade(m, o, dir, side, len, wid, pal, round, bend, fold, rnd, q) {
  const normal = cross(side, dir);
  const NV = Math.round(12 * q);
  const NU = Math.max(2, Math.round(6 * q));
  const { start, id } = begin(m, 'leaf');
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const v = j / NV;
    const u = (i / NU) * 2 - 1;
    const w = round ? Math.sqrt(Math.max(0, 1 - (2 * v - 1) ** 2)) ** 0.85 : Math.sin(Math.PI * v ** 0.72) ** 0.9 * (1 - 0.15 * v);
    const x = u * wid * w;
    const z = bend * v * v * len + fold * Math.abs(u) * wid * w + 0.02 * len * Math.sin(v * 9 + rnd * 6) * u;
    const p = [0, 1, 2].map((k) => o[k] + dir[k] * v * len + side[k] * x + normal[k] * z);
    let c = mixed(pal[0], pal[1], ss(0, 0.9, v) * 0.6 + 0.4 * rnd);
    c = mixed(c, pal[2], Math.exp(-((u / 0.13) ** 2)) * 0.55);
    m.pos.push(...p);
    m.mix.push(0, 0, 0, 0);
    m.col.push(...c);
    m.puv.push(u, v, 1, rnd);
    m.id.push(id);
  }
  grid(m, start, NU, NV);
}

/** Sprig growing along +Y from the origin, about 1 long, facing +Z; `q` is its mesh density. */
export function sprig(kind, seed, q = 1) {
  const m = newMesh();
  const r = rng(seed);
  const J = (a) => (r() - 0.5) * 2 * a;
  const eucalyptus = kind === 'euca';
  const bend = J(0.18);
  const at = (s) => [bend * s * s, s * 0.95, -0.08 * s * s];
  const joints = Math.round(14 * q);
  tube(m, Array.from({ length: joints + 1 }, (_, i) => at(i / joints)), 0.012, 'stem', Math.max(3, Math.round(7 * q)));
  const n = eucalyptus ? 8 : 6;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    for (const sd of last ? [0] : [-1, 1]) {
      const a = sd * (eucalyptus ? 1.15 : 0.72) + J(0.2);
      const dir = unit([Math.sin(a), Math.cos(a), 0.3 + J(0.35)]);
      const side = unit(cross(dir, unit([J(0.5), J(0.3), 1]))).map((x) => -x);
      const o = at(0.16 + 0.8 * (i / (n - 1)));
      if (eucalyptus) {
        const L = lerp(0.3, 0.14, i / (n - 1)) * (1 + J(0.12));
        blade(m, o, dir, side, L, L * 0.5, EUCALYPTUS, true, 0.15 + J(0.2), 0.12, r(), q);
      } else {
        const L = lerp(0.46, 0.34, i / (n - 1)) * (1 + J(0.1));
        blade(m, o, dir, side, L, L * 0.2, RUSCUS, false, -0.25 + J(0.2), 0.28, r(), q);
      }
    }
  }
  return m;
}

// ---- paper and ribbon ----------------------------------------------------------------------------
// The tie point is the origin, the rim about 1.2 above it.

function sheet(m, f, nu, nv, hex, { part = 'paper', liner = false, flip = false } = {}) {
  const { start, id } = begin(m, part);
  const color = hexLinear(hex);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const v = j / nv;
    m.pos.push(...f(u, v));
    m.mix.push(0, 0, 0, 0);
    m.col.push(...color);
    m.puv.push(u, v, liner ? 0 : 1, 0.5);
    m.id.push(id);
  }
  grid(m, start, nu, nv, flip);
}

const triangle = (x) => Math.abs(((((x % 1) + 1) % 1) * 2) - 1) * 2 - 1;

/** Point of the folded cone. phi 0 faces the viewer (+Z), positive to the viewer's right. */
function coneAt(phi, y, seed, extra = 0) {
  // Pinched at the tie, opening upward; the gathered skirt below.
  const k = y / 1.2;
  const above = k >= 0;
  const R = above ? 0.15 + 0.78 * clamp(k, 0, 2) ** 0.78 : 0.15 + 0.56 * clamp(-k) ** 0.75;
  const amp = above ? 0.05 * ss(0, 0.5, k) : 0.16 * ss(0, 0.25, -k);
  const f = above ? 1.43 : 2.2;
  const rr = R * (1 + amp * (0.65 * triangle(phi * f + seed) + 0.35 * triangle(phi * f * 1.93 + seed * 2.7 + 0.12 * y))) + extra;
  return [Math.sin(phi) * rr * 1.1, y, Math.cos(phi) * rr * 0.86];
}

export function paperBack(hex, tissue) {
  const m = newMesh();
  sheet(m, (u, v) => coneAt(lerp(66, 294, u) * D, lerp(0.3, 1.42 + 0.1 * triangle(u * 2.6) + 0.02 * Math.sin(u * 41), v), 0.3, -0.02 - 0.05 * v), 90, 30, tissue, { liner: true, flip: true });
  sheet(m, (u, v) => {
    const peaks = 0.16 * (1 - Math.abs(triangle(u * 1.5 + 0.25))) + 0.05 * Math.sin(u * 23);
    return coneAt(lerp(62, 298, u) * D, lerp(0, 1.36 + peaks, v), 0.3, 0.03 * v);
  }, 90, 40, hex, { flip: true });
  return m;
}

export function paperFront(hex, tissue) {
  const m = newMesh();
  // Tissue liner: a paler sheet that shows above the rim.
  sheet(m, (u, v) => {
    const phi = lerp(-108, 108, u) * D;
    const y = lerp(0.8, 1.13 + 0.05 * triangle(u * 4.3) + 0.025 * Math.sin(u * 37) - 0.05 * Math.cos(phi), v);
    return coneAt(phi, y, 0.1, -0.12 + 0.17 * ss(0.45, 1, v));
  }, 110, 30, tissue, { liner: true });
  // Two flaps crossing in front; the top one ends in a diagonal edge that folds back.
  for (const [side, extra, seed, top] of [[1, 0, 0.1, 0], [-1, 0.08, 0.63, 1]]) sheet(m, (u, v) => {
    const end = top ? lerp(20, -14, v ** 0.75) : -30;
    const rim = lerp(1.13, 1.02, ss(0, 0.7, u)) - (top ? 0.22 * ss(0.62, 1, u) ** 1.3 : 0.12 * ss(0.5, 1, u)) + 0.03 * triangle(u * 3 + seed);
    const lap = top * ss(0.8, 1, u) * ss(0.2, 1, v);
    return coneAt(side * lerp(100, end, u) * D, lerp(0, rim, v), seed, extra + 0.2 * lap * lap + 0.075 * ss(0.8, 1, v) ** 1.5);
  }, 90, 48, hex, { flip: side > 0 });
  // Gathered skirt under the tie.
  sheet(m, (u, v) => coneAt(u * TAU, lerp(0, -0.42 - 0.04 * triangle(u * 7) - 0.02 * Math.sin(u * 31), v), 0, 0.004), 140, 16, hex);
  return m;
}

/** Band, two loops, two tails and the knot; `q` is the mesh density. */
export function ribbon(hex, q = 1) {
  const m = newMesh();
  const strip = (f, n) => sheet(m, (u, v) => {
    const [p, w] = f(u);
    return [0, 1, 2].map((i) => p[i] + w[i] * (v * 2 - 1));
  }, Math.round(n * q), Math.max(1, Math.round(6 * q)), hex, { part: 'ribbon' });
  const z0 = 0.18;
  for (const o of [0, 1]) strip((u) => [[Math.sin(u * TAU) * 0.187, -0.015 + o * 0.03, Math.cos(u * TAU) * 0.15], [0, 0.036, 0]], 64);
  for (const side of [-1, 1]) {
    // Loop: out in front, back behind, a little higher so its inside shows.
    strip((u) => {
      const s = Math.sin(Math.PI * u);
      const b = ss(0.35, 0.65, u);
      const w = 0.035 + 0.055 * s ** 0.8;
      return [[side * (0.03 + 0.42 * s ** 0.85), 0.02 + 0.13 * s * (0.4 + 0.6 * b) + 0.05 * b * s - 0.02 * s, z0 + 0.07 * Math.cos(Math.PI * u) + 0.02 * s], [side * -0.25 * w, w, 0.25 * w]];
    }, 48);
    // Tail with a wave.
    strip((u) => {
      const w = 0.03 + 0.03 * ss(0, 0.6, u);
      return [[side * (0.03 + 0.17 * u + 0.03 * Math.sin(u * 5)), -0.02 - 0.38 * u, z0 + 0.03 + 0.07 * Math.sin(u * 4) + 0.12 * u], [w, side * 0.35 * w + 0.4 * w * ss(0.93, 1, u) * side, -0.3 * w * Math.cos(u * 5)]];
    }, 32);
  }
  strip((u) => [[Math.sin(u * TAU) * 0.055, 0.012, z0 + 0.045 + Math.cos(u * TAU) * 0.045], [0, 0.052 - 0.008 * Math.cos(u * TAU), 0]], 28);
  return m;
}
