import type { FlowerType } from '../../shared/flowers';

/** Plain arrays, see the layout at the top of geometry.mjs. */
export interface ProceduralMesh {
  pos: number[];
  mix: number[];
  col: number[];
  puv: number[];
  id: number[];
  idx: number[];
}

export interface FlowerOptions {
  hearted?: boolean;
  sparse?: boolean;
  lite?: boolean;
}

export function hexLinear(hex: string): [number, number, number];
export function flower(type: FlowerType, seed: number, open: number, q?: number, options?: FlowerOptions): ProceduralMesh;
export function sprig(kind: 'euca' | 'ruscus', seed: number, q?: number): ProceduralMesh;
export function ribbon(hex: string, q?: number): ProceduralMesh;
