// File names and sizes of the sprites of one style; both renderers and web/src/sprites.ts agree on them.
import { colorsOf, HEADS, PALETTE, SPRIGS } from './catalogue.mjs';

/** Pixel size: twice the largest size the app draws each sprite at (screens above 2x get no sharper canvas). */
export function sizeOf(name) {
  if (name.startsWith('paper')) return 720;
  if (name === 'wash') return 560;
  return /^(rosa|peonia|ranuncolo|tulipano|margherita|gerbera|girasole|lavanda)-.*-3$/.test(name) ? 288 : 384;
}

export const heads = () => Object.entries(HEADS).flatMap(([type, variants]) => colorsOf(type).flatMap((c) => variants.map((_, i) => `${type}-${c}-${i + 1}`)));
export const shared = () => [
  ...Object.entries(SPRIGS).flatMap(([kind, seeds]) => seeds.map((_, i) => `${kind}-${i + 1}`)),
  'paper-back', 'paper-front', ...Object.keys(PALETTE).map((c) => `ribbon-${c}`),
];
export const allSprites = () => [...heads(), ...shared()];
