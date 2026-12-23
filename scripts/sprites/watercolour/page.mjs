// Runs in the browser render.mjs opens: window.sprite(name) paints one sprite and returns it as a WebP data URL.
import { HEAD_FRAME, HEADS, PALETTE, PIVOT, SPRIGS } from '../catalogue.mjs';
import { flower, paperBack, paperFront, ribbon, sprig } from '../geometry.mjs';
import { paint, wash } from './paint.mjs';

const RAD = Math.PI / 180;
const front = (w, y = 0) => ({ w, eye: [0, y, 12], at: [0, y, 0] });
// Strength of the wash, tuned until e2e/colors.spec.ts reads every colour right: petals with much bare paper
// need more pigment, those crossed by many lines less. Cream is mostly paper.
// Busy species get a finer pen.
const TONE = { rosa: 0.12, peonia: 0.02, margherita: -0.14, gerbera: 0.02, tulipano: 0.08, girasole: -0.12, lavanda: -0.1 };
const INK = { gerbera: 1.15, margherita: 1.2, girasole: 0.95, lavanda: 1.1, tulipano: 1.5 };

function head(type, color, n) {
  const { seed, open, tilt, hearted } = HEADS[type][n - 1];
  const view = { ...front(HEAD_FRAME), dy: -PIVOT[type], rx: (90 - tilt) * RAD };
  return paint(flower(type, seed, open, 1.6, { hearted, sparse: true }), { kind: 'petal', color, seed: seed + 1, view, ink: INK[type] ?? 1.4, tone: (TONE[type] ?? 0) - (color === 'panna' ? 0.08 : 0) });
}

function paper(layer) {
  const el = 14 * RAD;
  const view = { w: 2.6, eye: [0, 0.45 + 12 * Math.sin(el), 12 * Math.cos(el)], at: [0, 0.45, 0] };
  const mesh = layer === 'front' ? paperFront('#FFFFFF', '#FFFFFF') : paperBack('#FFFFFF', '#FFFFFF');
  return paint(mesh, { kind: 'paper', color: 'paper', seed: layer === 'front' ? 3 : 5, view, ink: 0.85, wobble: 7, tone: layer === 'front' ? 0 : 0.12 }, 1100);
}

function draw(name) {
  const [kind, a, b] = name.split('-');
  if (kind === 'wash') return wash(760, 720, 21);
  if (kind === 'paper') return paper(a);
  if (kind === 'ribbon') return paint(ribbon(PALETTE[a]), { kind: 'ribbon', color: a, seed: 2, view: front(1.3, -0.12), ink: 1.3 });
  if (kind in SPRIGS) return paint(sprig(kind, SPRIGS[kind][a - 1]), { kind: 'sprig', color: kind, seed: Number(a) + (kind === 'ruscus' ? 3 : 0), view: front(1.5, 0.55), ink: 1.15 });
  return head(kind, a, Number(b));
}

window.sprite = (name, size, quality) => {
  const full = draw(name);
  const out = document.createElement('canvas');
  out.width = size;
  out.height = Math.round((size * full.height) / full.width);
  const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(full, 0, 0, out.width, out.height);
  return out.toDataURL('image/webp', quality);
};
document.title = 'ready';
