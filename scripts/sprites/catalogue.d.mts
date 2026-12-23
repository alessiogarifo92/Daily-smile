import type { FlowerType } from '../../shared/flowers';
import type { SpriteColor } from '../../web/src/sprites';

export interface HeadVariant {
  seed: number;
  open: number;
  tilt: number;
  hearted?: boolean;
}

export const HEADS: Record<FlowerType, [HeadVariant, HeadVariant, HeadVariant]>;
export const SPRIGS: Record<'euca' | 'ruscus', [number, number, number]>;
/** Petal colours: [base, body, edge, heart]. */
export const PHOTO: Record<SpriteColor, [string, string, string, string]>;
/** Paper of the photo style. */
export const KRAFT: { outside: string; tissue: string };
