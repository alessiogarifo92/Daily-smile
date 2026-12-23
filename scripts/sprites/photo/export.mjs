// node scripts/sprites/photo/export.mjs OUT_DIR
// Writes every mesh the photo style needs as raw little-endian buffers plus index.json, for render.py.
import { mkdirSync, writeFileSync } from 'node:fs';
import { colorsOf, HEAD_FRAME, HEADS, hexOf, KRAFT, LAVENDER, PALETTE, PHOTO, PIVOT, SPRIGS } from '../catalogue.mjs';
import { flower, hexLinear, paperBack, paperFront, ribbon, sprig } from '../geometry.mjs';
import { sizeOf } from '../names.mjs';

const out = process.argv[2];
if (!out) throw new Error('usage: export.mjs OUT_DIR');
mkdirSync(out, { recursive: true });
const meshes = {};
const put = (name, m) => {
  const arrays = [Float32Array.from(m.pos), Float32Array.from(m.mix), Float32Array.from(m.col), Float32Array.from(m.puv), Uint32Array.from(m.idx)];
  writeFileSync(`${out}/${name}.bin`, Buffer.concat(arrays.map((a) => Buffer.from(a.buffer))));
  meshes[name] = { verts: m.id.length, tris: m.idx.length / 3 };
};
const sprites = [];
for (const [type, variants] of Object.entries(HEADS)) variants.forEach(({ seed, open, tilt, hearted }, i) => {
  put(`${type}-${i + 1}`, flower(type, seed, open, 2.2, { hearted }));
  for (const color of colorsOf(type)) {
    const name = `${type}-${color}-${i + 1}`;
    sprites.push({ name, mesh: `${type}-${i + 1}`, kind: type, color, tilt, pivot: PIVOT[type], frame: HEAD_FRAME, size: sizeOf(name), target: hexOf(color) });
  }
});
for (const [kind, seeds] of Object.entries(SPRIGS)) seeds.forEach((seed, i) => {
  put(`${kind}-${i + 1}`, sprig(kind, seed));
  sprites.push({ name: `${kind}-${i + 1}`, mesh: `${kind}-${i + 1}`, kind, size: sizeOf(kind) });
});
put('paper-back', paperBack(KRAFT.outside, KRAFT.tissue));
put('paper-front', paperFront(KRAFT.outside, KRAFT.tissue));
for (const layer of ['back', 'front']) sprites.push({ name: `paper-${layer}`, mesh: `paper-${layer}`, kind: 'paper', size: sizeOf('paper') });
put('ribbon', ribbon('#FFFFFF'));
for (const color of Object.keys(PALETTE)) sprites.push({ name: `ribbon-${color}`, mesh: 'ribbon', kind: 'ribbon', color, size: sizeOf('ribbon'), target: PALETTE[color] });

const petals = Object.fromEntries(Object.keys({ ...PALETTE, ...LAVENDER }).map((c) => [c, PHOTO[c].map(hexLinear)]));
writeFileSync(`${out}/index.json`, JSON.stringify({ meshes, sprites, petals }));
console.log(`${Object.keys(meshes).length} meshes, ${sprites.length} sprites -> ${out}`);
