import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Bouquet } from '../../shared/flowers';
import { easeOutBack, type Vec3 } from './composition';
import { FOOT, headMesh, moundMesh, petalPalette, ribbonMesh, sprigMesh, wrapMesh, wrapRadius } from './flowerMesh';
import { contactShadow, setPalettes, surfaceMaterial, toGeometry } from './flowers3d';
import { DOME, FOV, VIEW, aimAt, frameBouquet, layoutBouquet3D, type Head3D, type Layout3D } from './layout3d';
import type { Rect } from './sprites';
import type { BouquetView } from './view';

export type { BouquetView };

const RAD = Math.PI / 180;
/** The dome as the shading sees it: out to the faces of the flowers. */
const SHADED_DOME = { y: DOME.y, side: DOME.side + 0.06, up: DOME.up + 0.06 };

function createMaterials() {
  return {
    petal: surfaceMaterial({ thin: 0.75, gloss: 0, velvet: 0.5, inDome: true }, SHADED_DOME, true),
    leaf: surfaceMaterial({ thin: 0.6, gloss: 0.05, velvet: 0.1, inDome: true }, SHADED_DOME, false),
    paper: surfaceMaterial({ thin: 0.12, gloss: 0, velvet: 0, inDome: false, creased: true }, SHADED_DOME, false),
    ribbon: surfaceMaterial({ thin: 0.1, gloss: 0.16, velvet: 0.3, inDome: false }, SHADED_DOME, false),
  };
}
type Materials = ReturnType<typeof createMaterials>;

/**
 * The bouquet in three.js, to be turned with a finger. `text` are the elements it must leave readable.
 * Returns null when WebGL is unavailable, so the caller can show a fallback.
 */
export function createBouquetView(container: HTMLElement, text: readonly HTMLElement[]): BouquetView | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  // Devices without GPU acceleration render WebGL in software: keep them responsive with
  // a lower resolution and frame rate instead of freezing the whole page.
  const software = isSoftwareRenderer(renderer);
  renderer.setPixelRatio(software ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  // Neutral (Khronos PBR) tone mapping keeps saturated petal colours true; ACES bleached reds to pink.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // light and flowers stand still: drawn when they change
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  // Window light from the upper left, a weak one from the other side, and the glow of a bright room.
  const key = new THREE.DirectionalLight('#fffaf2', 3.3);
  key.position.set(-3, DOME.y + 3.8, 5);
  key.target.position.set(0, DOME.y, 0);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(software ? 512 : 1024);
  Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, near: 3, far: 11 });
  key.shadow.radius = 3;
  key.shadow.normalBias = 0.03;
  key.shadow.intensity = 0.8;
  const fill = new THREE.DirectionalLight('#eaf0ff', 0.7);
  fill.position.set(4, DOME.y + 1, -2.5);
  scene.add(key, key.target, fill, new THREE.HemisphereLight('#ffffff', '#efdcd2', 2.7));

  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 40);
  const controls = new OrbitControls(camera, canvas);
  canvas.style.touchAction = 'pan-y'; // a vertical swipe scrolls the page, a sideways one turns the bouquet
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minPolarAngle = VIEW.from * RAD;
  controls.maxPolarAngle = VIEW.to * RAD;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.7;
  let held = false;
  controls.addEventListener('start', () => (held = true));
  controls.addEventListener('end', () => (held = false));

  const materials = createMaterials();
  let scenery: Scenery | null = null;
  let startedAt = 0;
  /** The flowers have reached their place: from here on only the camera moves. */
  let settled = false;

  let stageHeight = 0;

  /** Text over the stage, in canvas coordinates, with a little air around it. */
  const textAreas = (): Rect[] => {
    const box = container.getBoundingClientRect();
    return text.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left - 6, top: r.top - box.top - 4, right: r.right - box.left + 6, bottom: r.bottom - box.top + 4 };
    });
  };
  const frameCamera = () => {
    const [w, h] = [container.clientWidth, container.clientHeight];
    if (!scenery || w < 2 || h < 2) return; // the Today tab is hidden
    const distance = frameBouquet(scenery.layout, w, h, textAreas());
    // Keep the angle the user turned the bouquet to.
    const from = camera.position.clone().sub(controls.target);
    const angle = from.lengthSq() > 0 ? new THREE.Spherical().setFromVector3(from) : new THREE.Spherical(1, VIEW.rest * RAD, 0);
    controls.target.set(0, 0, 0);
    camera.position.setFromSpherical(angle.set(distance, angle.phi, angle.theta));
    keepFootDown();
  };
  /** Raises or lowers the camera, whatever its angle, so that the bouquet stands at the bottom of the stage. */
  const keepFootDown = () => {
    const offset = camera.position.clone().sub(controls.target);
    controls.target.y = aimAt(offset.length(), new THREE.Spherical().setFromVector3(offset).phi / RAD, stageHeight);
    camera.position.copy(offset).add(controls.target);
  };
  let measured = '';
  const resize = () => {
    const [w, h] = [container.clientWidth, container.clientHeight];
    const now = JSON.stringify([w, h, textAreas()]);
    if (w < 2 || h < 2 || now === measured) return;
    measured = now;
    stageHeight = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frameCamera();
    frame(performance.now(), true); // no empty canvas until the next frame
  };
  // The text too: the date gets wider when its web font arrives.
  const observer = new ResizeObserver(resize);
  for (const el of [container, ...text]) observer.observe(el);

  let lastFrame = -Infinity;
  /** Slow turning looks the same at 30 frames a second and spares the battery; fingers get every frame. */
  const pace = () => (software ? 1000 / 20 : held || !settled ? 0 : 1000 / 31);
  function frame(now: number, force = false): void {
    if (!scenery || (!force && now - lastFrame < pace())) return;
    lastFrame = now;
    const elapsed = reducedMotion ? Infinity : (now - startedAt) / 1000;
    if (!settled) {
      settled = scenery.grow(elapsed);
      if (settled || !software) renderer.shadowMap.needsUpdate = true;
    }
    controls.update();
    keepFootDown();
    // A gentle sway: the camera leans, so the shadows stay true.
    if (!reducedMotion) camera.rotateZ(Math.sin(now * 0.0006) * 0.012);
    renderer.render(scene, camera);
  }
  let active = true;
  renderer.setAnimationLoop((now) => frame(now));

  return {
    show(bouquet) {
      scenery?.dispose();
      scenery = buildScenery(bouquet, materials);
      scene.add(scenery.root);
      settled = false;
      startedAt = performance.now();
      renderer.shadowMap.needsUpdate = true; // even without a GPU: the first picture needs a shadow map to read
      measured = '';
      resize();
    },
    setActive(next) {
      if (next === active) return;
      active = next;
      renderer.setAnimationLoop(next ? (now) => frame(now) : null);
    },
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      scenery?.dispose();
      for (const m of Object.values(materials)) m.dispose();
      key.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

/** Everything of one bouquet, in as few draw calls as it has different meshes. */
interface Scenery {
  root: THREE.Group;
  layout: Layout3D;
  /** Places everything as it is `elapsed` seconds into the entrance; true once it is over. */
  grow(elapsed: number): boolean;
  dispose(): void;
}

/** Splits the items by key: each group is one mesh, drawn once with an instance per item. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups.values()];
}

const UP = new THREE.Vector3(0, 1, 0);

function placement(position: Vec3, direction: Vec3, spin: number, size: number): { at: THREE.Vector3; turn: THREE.Quaternion; size: number } {
  const turn = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...direction));
  return { at: new THREE.Vector3(...position), turn: turn.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin)), size };
}

function buildScenery(bouquet: Bouquet, m: Materials): Scenery {
  const layout = layoutBouquet3D(bouquet);
  const root = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);

  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const mesh = keep(new THREE.InstancedMesh(geometry, material, count));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // its bounds change while the flowers open
    root.add(mesh);
    return mesh;
  };
  const single = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  const kinds = groupBy(layout.heads, (h) => `${h.type}-${h.variant}`);
  const flowers = kinds.map((heads) => {
    const { type, variant } = heads[0] as Head3D;
    const geometry = keep(toGeometry(headMesh(type, variant)));
    setPalettes(geometry, heads.map((h) => petalPalette(h.type, h.color)));
    return { mesh: instanced(geometry, m.petal, heads.length), items: heads.map((h) => ({ ...placement(h.position, h.direction, h.spin, h.size), order: h.order })) };
  });
  for (const sprigs of groupBy(layout.sprigs, (s) => `${s.kind}-${s.variant}`)) {
    const { kind, variant } = sprigs[0]!;
    const mesh = instanced(keep(toGeometry(sprigMesh(kind, variant))), m.leaf, sprigs.length);
    sprigs.forEach((s, i) => {
      const { at, turn, size } = placement(s.position, s.direction, s.spin, s.length);
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(at, turn, new THREE.Vector3().setScalar(size)));
    });
  }
  const mound = single(keep(toGeometry(moundMesh())), m.leaf);
  mound.position.y = DOME.y;
  mound.scale.set(DOME.side * 0.72, DOME.up * 0.72, DOME.side * 0.72);
  single(keep(toGeometry(wrapMesh(bouquet.wrap))), m.paper).receiveShadow = false; // its shading is baked
  single(keep(toGeometry(ribbonMesh(bouquet.ribbon))), m.ribbon);
  const spot = contactShadow(wrapRadius(FOOT) * 1.4);
  spot.position.y = FOOT;
  root.add(spot);
  owned.push(spot.geometry, spot.material as THREE.Material);

  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  return {
    root,
    layout,
    grow(elapsed) {
      const t = elapsed / 1.3;
      root.scale.setScalar(Math.max(0.001, easeOutBack(t)));
      root.position.y = (1 - Math.min(1, Math.max(0, t))) * -0.6;
      let last = 0;
      for (const { mesh, items } of flowers) {
        items.forEach((f, i) => {
          const at = 0.35 + f.order * 0.045;
          last = Math.max(last, at + 0.8);
          mesh.setMatrixAt(i, matrix.compose(f.at, f.turn, scale.setScalar(Math.max(0.001, easeOutBack((elapsed - at) / 0.8)) * f.size)));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
      return elapsed >= last;
    },
    dispose() {
      root.removeFromParent();
      for (const x of owned) x.dispose();
    },
  };
}

function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}
