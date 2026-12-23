// Paints a mesh in ink and watercolour. WebGL only gives a small G-buffer (petal number, petal-space
// coordinates, light); everything visible is drawn here pixel by pixel: line, washes, pigment, bleed.
import * as THREE from 'three';
import { PAINT } from '../catalogue.mjs';
import { clamp, lerp, rng, ss } from '../geometry.mjs';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const palettes = new Map();
const palette = (name) => {
  if (!palettes.has(name)) palettes.set(name, PAINT[name].map(rgb));
  return palettes.get(name);
};

const VERTEX = `
attribute vec4 puv; attribute float pid; varying vec4 p; varying float d; varying vec3 n;
void main(){ p = puv; d = pid; n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const fragment = (ids) => `
varying vec4 p; varying float d; varying vec3 n;
void main(){
  vec3 N = normalize(n); float back = gl_FrontFacing ? 0. : 1.; if (!gl_FrontFacing) N = -N;
  float l = dot(N, normalize(vec3(-.55, .75, .6)));
  gl_FragColor = ${ids ? 'vec4(floor(d / 256.) / 255., mod(d, 256.) / 255., back, 1.)' : 'vec4(p.x * .5 + .5, p.y, l * .5 + .5, .2 + .8 * p.w)'};
}`;
let renderer;

/** Two W x W byte buffers, bottom row first: [u, v, light, random] and [petal number (2 bytes), back face, solid]. */
function gbuffer(m, view, W) {
  renderer ??= new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  geometry.setAttribute('puv', new THREE.Float32BufferAttribute(m.puv, 4));
  geometry.setAttribute('pid', new THREE.Float32BufferAttribute(m.id, 1));
  geometry.setIndex(m.idx);
  geometry.computeVertexNormals();
  const camera = new THREE.OrthographicCamera(-view.w / 2, view.w / 2, view.w / 2, -view.w / 2, 0.1, 60);
  camera.position.set(...view.eye);
  camera.lookAt(...view.at);
  const mesh = new THREE.Mesh(geometry);
  mesh.position.y = view.dy ?? 0;
  const tilted = new THREE.Group();
  tilted.rotation.x = view.rx ?? 0;
  tilted.add(mesh);
  const scene = new THREE.Scene();
  scene.add(tilted);
  const target = new THREE.WebGLRenderTarget(W, W, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const [surface, ids] = [false, true].map((asIds) => {
    mesh.material = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: fragment(asIds) });
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const bytes = new Uint8Array(W * W * 4);
    renderer.readRenderTargetPixels(target, 0, 0, W, W, bytes);
    mesh.material.dispose();
    return bytes;
  });
  geometry.dispose();
  target.dispose();
  return { surface, ids };
}

/** Smooth value noise on a tiled lattice. */
function noise(seed) {
  const r = rng(seed);
  const P = Float32Array.from({ length: 65536 }, r);
  const q = (i, j) => P[((j & 255) << 8) | (i & 255)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const a = x - xi;
    const b = y - yi;
    const u = a * a * (3 - 2 * a);
    const v = b * b * (3 - 2 * b);
    return lerp(lerp(q(xi, yi), q(xi + 1, yi), u), lerp(q(xi, yi + 1), q(xi + 1, yi + 1), u), v);
  };
}

function blur(src, W, radius) {
  let a = src;
  let b = new Float32Array(W * W);
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < 2; pass++) for (const [step, line] of [[1, W], [W, 1]]) {
    for (let k = 0; k < W; k++) {
      const o = k * line;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, W - 1) * step];
      for (let i = 0; i < W; i++) {
        b[o + i * step] = s / (2 * r + 1);
        s += a[o + Math.min(W - 1, i + r + 1) * step] - a[o + Math.max(0, i - r) * step];
      }
    }
    a = b;
    b = new Float32Array(W * W);
  }
  return a;
}

/** Turns zeros into distances (px) to the nearest zero, two-pass chamfer. */
function spread(d, W) {
  const N = W * W;
  for (let i = W + 1; i < N - W - 1; i++) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + 1.41, d[i - W + 1] + 1.41);
  for (let i = N - W - 2; i > W; i--) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + 1.41, d[i + W - 1] + 1.41);
}

const canvasFrom = (W, H, data) => {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
  return canvas;
};

/**
 * Paints `m` on a W x W canvas. Options: kind (petal, sprig, paper or ribbon), color (name in PAINT), seed,
 * view {w, eye, at, dy, rx}, ink (line width), wobble (how shaky the hand is), tone (darker > 0).
 */
export function paint(m, { kind, color, seed, view, ink = 1.25, wobble = 5, tone: bias = 0 }, W = 640) {
  const { surface, ids } = gbuffer(m, view, W);
  const N = W * W;
  const k = W / 640; // brush sizes are given for a 640 px sprite
  const [n1, n2, n3] = [noise(seed * 7 + 1), noise(seed * 13 + 5), noise(seed * 17 + 9)];
  const field = () => new Float32Array(N);
  const [U, V, light, random, solid] = [field(), field(), field(), field(), field()];
  const id = new Int32Array(N);
  const back = new Uint8Array(N);
  // Sample through a wobble, so no contour is a clean computer curve.
  const amp = wobble * k;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const wx = (n1(x / (46 * k), y / (46 * k)) - 0.5) * 2 * amp + (n2(x / (13 * k), y / (13 * k)) - 0.5) * amp * 0.5;
    const wy = (n2(x / (46 * k) + 50, y / (46 * k)) - 0.5) * 2 * amp + (n1(x / (13 * k), y / (13 * k) + 70) - 0.5) * amp * 0.5;
    const sx = Math.round(x + wx);
    const sy = Math.round(y + wy);
    if (sx < 0 || sy < 0 || sx >= W || sy >= W) continue;
    const j = ((W - 1 - sy) * W + sx) * 4;
    if (!ids[j + 3]) continue;
    const i = y * W + x;
    id[i] = ids[j] * 256 + ids[j + 1];
    back[i] = ids[j + 2] > 128 ? 1 : 0;
    U[i] = surface[j] / 127.5 - 1;
    V[i] = surface[j + 1] / 255;
    light[i] = surface[j + 2] / 127.5 - 1;
    random[i] = (surface[j + 3] / 255 - 0.2) / 0.8;
    solid[i] = 1;
  }
  // Distance to the nearest petal boundary, and to the silhouette.
  const edge = field().fill(99);
  const outline = field().fill(99);
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    for (const j of [i + 1, i + W]) {
      if (id[j] === id[i]) continue;
      if (id[i]) edge[i] = 0;
      if (id[j]) edge[j] = 0;
      if (!id[i] !== !id[j]) outline[i] = outline[j] = 0;
    }
  }
  spread(edge, W);
  spread(outline, W);
  // Tone: the petal's base and its shaded side get the second wash; the light side stays paper.
  const isPaper = kind === 'paper';
  const tone = field();
  for (let i = 0; i < N; i++) if (solid[i]) {
    const base = 1 - ss(0.25, 0.95, V[i]);
    if (isPaper || kind === 'ribbon') tone[i] = 0.32 - light[i] * 0.3 + (back[i] ? 0.28 : 0) + (isPaper ? 0.2 * (1 - ss(0, 0.5, V[i])) : 0);
    else if (kind === 'sprig') tone[i] = 0.42 - light[i] * 0.35 + base * 0.25;
    else tone[i] = base * 0.72 + 0.2 - light[i] * 0.26 + (random[i] - 0.5) * 0.16;
  }
  const soft = blur(tone, W, 2.2 * k);
  const softSolid = blur(solid, W, 2.2 * k);
  const wet = blur(tone, W, 10 * k);
  const wetSolid = blur(solid, W, 10 * k);
  // Folds in the paper: pen strokes that leave the tie and fade out before the rim.
  const fr = rng(seed * 31);
  const folds = isPaper ? Array.from({ length: 15 }, (_, i) => ({ u: (i + 0.2 + 0.6 * fr()) / 15, to: 0.25 + 0.6 * fr(), from: 0.03 + 0.12 * fr(), bend: (fr() - 0.5) * 0.06 })) : [];
  const own = palette(color);
  const paletteOf = (petal) => {
    const part = m.parts[petal];
    return kind === 'petal' && part !== 'petal' ? palette(part) : own;
  };
  const pen = own[3];
  const line = ink * k;
  const out = new Uint8ClampedArray(N * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const q = i * 4;
    const press = n3(x / (34 * k), y / (34 * k));
    if (!solid[i]) { // the pen line sits half outside the shape
      const a = clamp(line * (0.45 + 1.5 * press) + 0.5 - outline[i]);
      if (a > 0) out.set([...pen, a * 215], q);
      continue;
    }
    let t = lerp(soft[i] / (softSolid[i] || 1), wet[i] / (wetSolid[i] || 1), 0.35);
    // Blooms: water pushes pigment around; a drying edge where the wash stopped.
    t += (n1(x / (70 * k) + 9, y / (70 * k)) - 0.5) * 0.36 + (n2(x / (24 * k), y / (24 * k) + 3) - 0.5) * 0.16;
    t += 0.26 * Math.exp(-((edge[i] / k - 2.6) ** 2) / 5) * (0.4 + n3(x / (20 * k), y / (20 * k)));
    // Petal fibres: thin brush streaks along the petal.
    const au = Math.abs(U[i]);
    if (!isPaper && kind !== 'ribbon') t += 0.26 * (n2(au * 17 + random[i] * 90 + id[i] * 3.7, V[i] * 1.6 + id[i]) - 0.5) * ss(0.05, 0.5, V[i]);
    t = clamp(t + bias, 0, 1.15);
    const [c0, c1, c2, partInk] = paletteOf(id[i]);
    let c = [0, 1, 2].map((j) => (t < 0.5 ? lerp(c0[j], c1[j], ss(0, 0.5, t)) : lerp(c1[j], c2[j], clamp((t - 0.5) / 0.65))));
    // Dry highlights left as bare paper near the lit rims.
    const dry = ss(0.62, 0.8, n3(x / (30 * k) + 20, y / (30 * k))) * ss(0.12, 0.6, light[i]) * ss(0.4, 0.9, V[i]) * (kind === 'sprig' ? 0.35 : 0.55);
    // Granulation: pigment settles in the tooth of the paper.
    const tooth = n1(x / (1.9 * k), y / (1.9 * k)) * 0.6 + n2(x / (4.1 * k), y / (4.1 * k)) * 0.4 - 0.5;
    const grain = 1 - tooth * (0.1 + 0.22 * t) * (isPaper ? 0.4 : 1);
    c = c.map((z) => lerp(z, 253, dry) * grain);
    // Pen: breaks up, thick and thin; fades on the light side.
    const fine = n2(x / (9 * k) + 31, y / (9 * k));
    const contour = outline[i] < edge[i] + 1.5;
    const width = line * (contour ? 0.45 + 1.5 * press : 0.1 + 1.15 * press * (0.5 + 0.9 * t));
    const gap = contour ? 1 : ss(0.2, 0.42, press * 0.7 + fine * 0.3 + t * 0.12);
    const a = clamp(width + 0.5 - edge[i]) * gap * (contour ? 0.86 : 0.72);
    c = c.map((z, j) => lerp(z, partInk[j], a));
    for (const f of folds) {
      const du = (U[i] - f.u - f.bend * V[i]) * 620 * (0.35 + V[i]);
      if (Math.abs(du) > 26) continue;
      const reach = ss(f.from, f.from + 0.06, V[i]) * (1 - ss(f.to - 0.25, f.to, V[i]));
      if (du > 0) c = c.map((z, j) => lerp(z, c2[j], 0.32 * reach * (1 - du / 26)));
      const stroke = clamp(line * (0.3 + 0.7 * press) * reach + 0.4 - Math.abs(du) * 0.8) * reach;
      c = c.map((z, j) => lerp(z, partInk[j], stroke * 0.7));
    }
    out.set([...c, 255], q);
  }
  return canvasFrom(W, W, out);
}

/**
 * Backdrop: one loose wash, wet in the middle, with drying edges, blooms and a few splashes. Only its alpha
 * matters: the page uses it as a mask and gives it the colour that suits the theme.
 */
export function wash(W, H, seed) {
  const n = noise(seed);
  const n2 = noise(seed + 3);
  const r = rng(seed);
  const s = W / 760;
  const drops = Array.from({ length: 13 }, () => {
    const a = r() * Math.PI * 2;
    const R = 0.47 * (1 + r() * 0.13);
    return [0.5 + Math.cos(a) * R, 0.5 + Math.sin(a) * R, 0.002 + 0.009 * r() ** 2];
  });
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W;
    const v = y / H;
    let d = 1 - Math.hypot((u - 0.5) / 0.43, (v - 0.5) / 0.43) ** 1.25;
    d += (n(x / (120 * s), y / (120 * s)) - 0.5) * 0.42 + (n2(x / (38 * s), y / (38 * s)) - 0.5) * 0.13 + (n(x / (9 * s), y / (9 * s)) - 0.5) * 0.03;
    let a = 0;
    if (d > 0) {
      const drying = 0.4 * Math.exp(-d / 0.035);
      const bloom = 0.2 * Math.exp(-((n(x / (150 * s) + 7, y / (150 * s)) - 0.52) ** 2) / 0.0006);
      a = ss(0, 0.012, d) * (0.42 + drying + 0.3 * (n2(x / (90 * s), y / (90 * s)) - 0.5) + bloom);
    }
    for (const [dx, dy, dr] of drops) {
      const e = dr - Math.hypot(u - dx, ((v - dy) * H) / W);
      if (e > 0) a = Math.max(a, ss(0, 0.0015, e) * (0.45 + 0.3 * Math.exp(-e / 0.0015)));
    }
    a *= 1 - (n2(x / (2 * s), y / (2 * s)) - 0.5) * 0.3;
    out[(y * W + x) * 4 + 3] = clamp(a) * 255;
  }
  return canvasFrom(W, H, out);
}
