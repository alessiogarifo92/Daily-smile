import type { Bouquet } from '../../shared/flowers';
import { easeOutBack } from './composition';
import { SPRIG_BASE, SPRIG_KINDS, VARIANTS, headUrl, layoutBouquet, paperUrl, ribbonUrl, sprigUrl, washUrl, type HeadSprite, type Layout2D, type Placed, type Rect, type SpriteStyle, type SprigSprite } from './sprites';
import type { BouquetView } from './view';

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`sprite ${url}`));
      img.src = url;
    });
    // A failed download can be retried with the next bouquet.
    p.catch(() => images.delete(url));
    images.set(url, p);
  }
  return p;
}

/** Shading per style: shadow colour and strength under a flower, tint and strength of what lies deep in the bouquet. */
const LOOK: Record<SpriteStyle, { shadow: string; underHead: number; tint: string; depth: number; ground: string | null }> = {
  fotografico: { shadow: '70, 24, 20', underHead: 0.5, tint: '96, 30, 40', depth: 0.08, ground: '70, 38, 24' },
  acquerello: { shadow: '92, 50, 60', underHead: 0.26, tint: '96, 30, 40', depth: 0.06, ground: null },
};

/** A sprite prepared once per layout: tinted, mirrored, with its contact shadow blurred beforehand. */
interface Tile {
  art: HTMLCanvasElement;
  shadow: HTMLCanvasElement | null;
  /** Drawn size of the shadow canvas, which is larger than the art: the blur spreads. */
  shadowSize: number;
}

function newCanvas(width: number, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D canvas');
  ctx.imageSmoothingQuality = 'high';
  return [canvas, ctx];
}

/**
 * `unit` is the layout scale in CSS pixels, `turn` the angle the tile will be drawn at (the light stays
 * put when a flower leans, so its shadow is turned back).
 */
function makeTile(img: HTMLImageElement, size: number, dpr: number, unit: number, o: { shadow: number; color: string; dim?: number; tint?: string; flip?: boolean; turn?: number }): Tile {
  const px = size * dpr;
  const [art, g] = newCanvas(px);
  if (o.flip) {
    g.translate(art.width, 0);
    g.scale(-1, 1);
  }
  g.drawImage(img, 0, 0, art.width, art.height);
  if (o.dim) {
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(${o.tint}, ${o.dim})`;
    g.fillRect(0, 0, art.width, art.height);
  }
  if (!o.shadow) return { art, shadow: null, shadowSize: 0 };
  // Half resolution is plenty for a blur. The art itself is drawn off the canvas, only its shadow lands on it.
  const half = dpr / 2;
  const pad = 0.4 * unit;
  const shadowSize = size + pad * 2;
  const [shadow, s] = newCanvas(shadowSize * half);
  const away = shadow.width * 2;
  const turn = -(o.turn ?? 0);
  for (const [blur, drop, alpha] of [[0.1, 0.02, o.shadow], [0.32, 0.07, o.shadow * 0.8]] as const) {
    const [dx, dy] = [drop * 0.6 * unit * half, drop * unit * half];
    s.shadowColor = `rgba(${o.color}, ${alpha})`;
    s.shadowBlur = blur * unit * half;
    s.shadowOffsetX = away + dx * Math.cos(turn) - dy * Math.sin(turn);
    s.shadowOffsetY = dx * Math.sin(turn) + dy * Math.cos(turn);
    s.drawImage(art, pad * half - away, pad * half, size * half, size * half);
  }
  return { art, shadow, shadowSize };
}

/** Everything of one bouquet at one size, ready to be drawn many times a second. */
interface Scene {
  layout: Layout2D;
  back: HTMLCanvasElement;
  heads: { head: HeadSprite; tile: Tile }[];
  front: HTMLCanvasElement;
  frontShadow: HTMLCanvasElement;
}

/** Draws a tile with its middle on the origin; the shadow falls only on what is already painted, never on the page. */
function stamp(ctx: CanvasRenderingContext2D, tile: Tile, size: number, baseX = 0.5, baseY = 0.5): void {
  if (tile.shadow) {
    ctx.globalCompositeOperation = 'source-atop';
    const pad = (tile.shadowSize - size) / 2;
    ctx.drawImage(tile.shadow, -baseX * size - pad, -baseY * size - pad, tile.shadowSize, tile.shadowSize);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.drawImage(tile.art, -baseX * size, -baseY * size, size, size);
}

function buildScene(layout: Layout2D, bouquet: Bouquet, style: SpriteStyle, sprites: ReadonlyMap<string, HTMLImageElement>, width: number, height: number, dpr: number): Scene {
  const look = LOOK[style];
  const image = (url: string | null): HTMLImageElement => {
    const img = url ? sprites.get(url) : undefined;
    if (!img) throw new Error(`sprite ${url} not loaded`);
    return img;
  };
  const tile = (url: string | null, size: number, shadow: number, o: { dim?: number; flip?: boolean; turn?: number } = {}) =>
    makeTile(image(url), size, dpr, layout.scale, { shadow, color: look.shadow, tint: look.tint, ...o });
  const layer = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const [canvas, ctx] = newCanvas(width * dpr, height * dpr);
    ctx.scale(dpr, dpr);
    return [canvas, ctx];
  };

  const [back, b] = layer();
  const sprig = (s: SprigSprite, dim: number, shadow: number) => {
    b.save();
    b.translate(s.x, s.y);
    b.rotate(s.rotation);
    stamp(b, tile(sprigUrl(style, s.kind, s.variant), s.size, shadow, { dim, flip: s.flip, turn: s.rotation }), s.size, 0.5, SPRIG_BASE);
    b.restore();
  };
  const placed = (ctx: CanvasRenderingContext2D, p: Placed, t: Tile) => {
    ctx.save();
    ctx.translate(p.x, p.y);
    stamp(ctx, t, p.size);
    ctx.restore();
  };
  if (look.ground) {
    // The paper stands on something: a soft shadow at its foot.
    const r = 0.66 * layout.scale;
    b.save();
    b.translate(layout.tieX, layout.foot - 0.1 * layout.scale);
    b.scale(1, 0.15);
    const g = b.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(${look.ground}, 0.34)`);
    g.addColorStop(1, `rgba(${look.ground}, 0)`);
    b.fillStyle = g;
    b.fillRect(-r, -r, 2 * r, 2 * r);
    b.restore();
  }
  for (const s of layout.sprigs) if (s.layer === 'back') sprig(s, 0.12, 0.2);
  placed(b, layout.paper, tile(paperUrl(style, 'back'), layout.paper.size, 0.25));
  for (const s of layout.filler) sprig(s, 0.3, 0.35);
  for (const s of layout.sprigs) if (s.layer === 'middle') sprig(s, 0.05, 0.3);

  const heads = layout.heads.map((head) => ({
    head,
    tile: tile(headUrl(style, head.type, head.color, head.variant), head.size, look.underHead, { dim: look.depth * Math.min(1, Math.max(0, 1 - head.z)), flip: head.flip, turn: head.rotation }),
  }));

  // The front wall and the bow never move against each other: one picture, and one for their shadow.
  const [front, f] = layer();
  const [frontShadow, fs] = layer();
  const wall = tile(paperUrl(style, 'front'), layout.paper.size, 0.42);
  if (wall.shadow) fs.drawImage(wall.shadow, layout.paper.x - wall.shadowSize / 2, layout.paper.y - wall.shadowSize / 2, wall.shadowSize, wall.shadowSize);
  placed(f, layout.paper, { ...wall, shadow: null });
  placed(f, layout.ribbon, tile(ribbonUrl(style, bouquet.ribbon), layout.ribbon.size, 0.4));
  return { layout, back, heads, front, frontShadow };
}

/** Sprites a bouquet needs: its heads, the greenery, the paper and the ribbon of the day. */
async function loadSprites(bouquet: Bouquet, style: SpriteStyle): Promise<Map<string, HTMLImageElement>> {
  const { heads } = layoutBouquet(bouquet, 100, 100);
  const ribbon = ribbonUrl(style, bouquet.ribbon);
  if (!ribbon) throw new Error('no ribbon sprite');
  const urls = [
    ...new Set([
      ...heads.map((h) => headUrl(style, h.type, h.color, h.variant)),
      ...SPRIG_KINDS.flatMap((kind) => VARIANTS.map((v) => sprigUrl(style, kind, v))),
      paperUrl(style, 'back'), paperUrl(style, 'front'), ribbon,
    ]),
  ];
  const loaded = await Promise.all(urls.map(loadImage));
  return new Map(urls.map((u, i) => [u, loaded[i] as HTMLImageElement]));
}

/**
 * Sprite styles: pre-rendered flowers composed on a 2D canvas. `text` are the elements the bouquet must
 * leave readable. Resolves to null if a sprite cannot be loaded.
 */
export async function createBouquet2DView(container: HTMLElement, bouquet: Bouquet, style: SpriteStyle, text: readonly HTMLElement[]): Promise<BouquetView | null> {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let wanted = bouquet;
  /** The bouquet on screen, whose sprites are loaded: the stage may be resized while the next one downloads. */
  let current = bouquet;
  let sprites: Map<string, HTMLImageElement>;
  let scene: Scene | null = null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let startedAt = 0;
  let active = true;
  let raf = 0;

  try {
    sprites = await loadSprites(bouquet, style);
  } catch {
    return null;
  }
  let wash: HTMLElement | null = null;
  if (style === 'acquerello') {
    wash = document.createElement('div');
    wash.className = 'wash';
    wash.setAttribute('aria-hidden', 'true');
    wash.style.setProperty('--wash-shape', `url("${washUrl()}")`);
    container.appendChild(wash);
  }
  container.appendChild(canvas);

  /** Text over the stage, in canvas coordinates, with a little air around it. */
  const textAreas = (): Rect[] => {
    const box = container.getBoundingClientRect();
    return text.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left - 6, top: r.top - box.top - 4, right: r.right - box.left + 6, bottom: r.bottom - box.top + 4 };
    });
  };
  const rebuild = () => {
    if (width < 2 || height < 2) return; // the Today tab is hidden
    scene = buildScene(layoutBouquet(current, width, height, textAreas()), current, style, sprites, width, height, dpr);
    if (wash) {
      const { tieX, tieY, scale } = scene.layout;
      Object.assign(wash.style, { left: `${tieX - 1.72 * scale}px`, top: `${tieY - 2.5 * scale}px`, width: `${3.44 * scale}px`, height: `${3.06 * scale}px` });
    }
  };
  let measured = '';
  const resize = () => {
    const [w, h, d] = [container.clientWidth, container.clientHeight, Math.min(window.devicePixelRatio || 1, 2)];
    if (w < 2 || h < 2) return;
    const now = JSON.stringify([w, h, d, textAreas()]);
    if (now === measured) return;
    measured = now;
    [width, height, dpr] = [w, h, d];
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    rebuild();
    draw(performance.now());
  };
  // The text too: the date gets wider when its web font arrives.
  const observer = new ResizeObserver(resize);
  for (const el of [container, ...text]) observer.observe(el);

  function draw(now: number): void {
    if (!scene || !ctx) return;
    const { layout, back, heads, front, frontShadow } = scene;
    const elapsed = (now - startedAt) / 1000;
    const t = reducedMotion ? 1 : elapsed / 1.3;
    const rise = (1 - Math.min(1, Math.max(0, t))) * height * 0.12;
    const grow = Math.max(0.001, easeOutBack(t));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    // Grow from the tie point, like the 3D entrance.
    ctx.translate(layout.tieX, layout.tieY + rise);
    ctx.scale(grow, grow);
    ctx.translate(-layout.tieX, -layout.tieY);
    ctx.drawImage(back, 0, 0, width, height);
    for (const { head, tile } of heads) {
      const k = reducedMotion ? 1 : Math.max(0, easeOutBack((elapsed - 0.35 - head.order * 0.06) / 0.8));
      if (k <= 0.001) continue;
      const sway = reducedMotion ? 0 : Math.sin(now / 1500 + head.phase) * 0.025;
      ctx.save();
      ctx.translate(head.frameX, head.frameY);
      ctx.rotate(head.rotation + sway);
      ctx.scale(k, k);
      stamp(ctx, tile, head.size);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(frontShadow, 0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(front, 0, 0, width, height);
    ctx.restore();
  }

  let last = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / 30) return; // 30 fps is plenty for a gentle sway
    last = now;
    draw(now);
  };
  const start = () => {
    cancelAnimationFrame(raf);
    if (reducedMotion) draw(performance.now());
    else raf = requestAnimationFrame(loop);
  };

  startedAt = performance.now();
  resize();
  start();

  return {
    show(next) {
      wanted = next;
      void loadSprites(next, style)
        .then((map) => {
          if (wanted !== next) return;
          current = next;
          sprites = map;
          rebuild();
          startedAt = performance.now();
          if (active) start();
        })
        .catch(() => {
          /* keep the previous bouquet on screen */
        });
    },
    setActive(next) {
      if (next === active) return;
      active = next;
      if (next) start();
      else cancelAnimationFrame(raf);
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.remove();
      wash?.remove();
    },
  };
}
