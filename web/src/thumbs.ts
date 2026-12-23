import type { FlowerType } from '../../shared/flowers';
import type { FlowerStyle } from './prefs';
import { address } from './sprites';

// Small pictures of Preferences, made by scripts/sprites/thumbs.mjs.

/** A flower drawn in the chosen style; 3D has no sprites and shows the photo ones. */
export function flowerThumbUrl(type: FlowerType, style: FlowerStyle): string {
  return address('thumbs', `${type}-${style === '3d' ? 'fotografico' : style}`);
}

/** The same whole bouquet in each style; for 3D a still picture. */
export function styleThumbUrl(style: FlowerStyle): string {
  return address('thumbs', `bouquet-${style}`);
}
