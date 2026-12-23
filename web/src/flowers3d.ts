import * as THREE from 'three';
import type { Mesh3D, RGB } from './flowerMesh';

export interface SurfaceLook {
  /** Light that passes through from behind: petals and leaves glow against the light. */
  thin: number;
  /** Width and strength of the highlight: satin ribbon and waxy leaves shine, petals do not. */
  gloss: number;
  /** Pale bloom along the edges seen sideways, like the velvet of a petal. */
  velvet: number;
  /** Lies in the dome of flowers, where less light arrives the deeper it is. */
  inDome: boolean;
  /** Creased like paper that has been held. */
  creased?: boolean;
}

/** The dome of flowers, for shading: middle height, half axes sideways and up. */
export interface DomeShape {
  y: number;
  side: number;
  up: number;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 mixture;
attribute vec4 tint;
attribute vec3 petal;
#ifdef PALETTE
attribute vec3 inkBase;
attribute vec3 inkBody;
attribute vec3 inkEdge;
attribute vec3 inkHeart;
#endif
uniform vec3 dome;
varying vec3 vTint;
varying float vOpen;
varying vec4 vPetal;
`;

const VERTEX_BODY = /* glsl */ `
vTint = tint.rgb;
#ifdef PALETTE
vTint += mixture.x * inkBase + mixture.y * inkBody + mixture.z * inkEdge + mixture.w * inkHeart;
#endif
vPetal = vec4(petal, min(1.0, dot(mixture, vec4(1.0))));
vOpen = 0.12 + 0.88 * tint.a;
#ifdef IN_DOME
vec4 inScene = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
inScene = instanceMatrix * inScene;
#endif
inScene = modelMatrix * inScene;
vec3 fromMiddle = (inScene.xyz - vec3(0.0, dome.x, 0.0)) / dome.yzy;
vOpen *= mix(0.3, 1.0, smoothstep(0.72, 1.12, length(fromMiddle)));
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform vec3 look;
varying vec3 vTint;
varying float vOpen;
varying vec4 vPetal;
`;

/** A petal's light: wraps softly around it, and some shines through from behind in a deeper colour. */
const SOFT_LIGHT = /* glsl */ `
void RE_Direct_Soft( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float facing = dot( geometryNormal, directLight.direction );
  float lit = saturate( ( facing + 0.25 ) / 1.25 );
  vec3 through = look.x * saturate( 0.15 - facing ) * pow( material.diffuseColor, vec3( 1.25 ) );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * ( lit * material.diffuseColor + through );
  float shine = pow( saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) ), 22.0 );
  reflectedLight.directSpecular += directLight.color * look.y * shine * saturate( facing * 4.0 );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Soft
`;

/** Small flat facets, each leaning its own way, blended at their edges: crumpled paper. */
const CREASES = /* glsl */ `
#ifdef CREASED
vec2 sheet = vec2( vPetal.x * 30.0 + vPetal.y * 2.0, vPetal.y * 7.0 + vPetal.x * 3.0 );
vec2 cell = floor( sheet );
vec3 lean = vec3( 0.0 );
float total = 0.0;
for ( int i = - 1; i <= 1; i ++ ) for ( int j = - 1; j <= 1; j ++ ) {
  vec2 at = cell + vec2( float( i ), float( j ) );
  vec3 dice = fract( sin( vec3( dot( at, vec2( 127.1, 311.7 ) ), dot( at, vec2( 269.5, 183.3 ) ), dot( at, vec2( 419.2, 371.9 ) ) ) ) * 4375.85 );
  vec2 away = at + 0.15 + 0.7 * dice.xy - sheet;
  float weight = exp( - 9.0 * dot( away, away ) );
  lean += weight * ( dice.zxy - 0.5 );
  total += weight;
}
normal = normalize( normal + 0.5 * smoothstep( 0.05, 0.4, vPetal.y ) * lean / total );
#endif
`;

const TINTING = /* glsl */ `
diffuseColor.rgb *= vTint;
// Fine veins along the petal, fading at the rim.
float vein = sin( vPetal.x * 26.0 + sin( vPetal.y * 5.0 + vPetal.z * 40.0 ) * 1.6 );
diffuseColor.rgb *= 1.0 - vPetal.w * 0.055 * ( 0.5 + 0.5 * vein ) * smoothstep( 1.0, 0.55, vPetal.y );
`;

/** Light lost between petals; what is left has bounced off them, so it is tinted, never grey. */
const OPENNESS = /* glsl */ `
vec3 tone = material.diffuseColor;
vec3 bounced = max( vec3( vOpen ), ( ( vOpen * ( 2.0404 * tone - 0.3324 ) + ( 0.6417 - 4.7951 * tone ) ) * vOpen + ( 2.7552 * tone + 0.6903 ) ) * vOpen );
reflectedLight.indirectDiffuse *= bounced;
reflectedLight.directDiffuse *= mix( vec3( 1.0 ), bounced, 0.6 );
reflectedLight.indirectDiffuse += look.z * tone * vOpen * pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 3.0 );
`;

/**
 * One matte material for the whole bouquet, on top of three's Lambert: colours from the mesh (petals from
 * the four `ink` colours of each flower), baked openness, soft wrapped light, light through thin parts.
 */
export function surfaceMaterial(look: SurfaceLook, dome: DomeShape, palette: boolean): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.defines = { ...(palette ? { PALETTE: '' } : {}), ...(look.inDome ? { IN_DOME: '' } : {}), ...(look.creased ? { CREASED: '' } : {}) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.look = { value: new THREE.Vector3(look.thin, look.gloss, look.velvet) };
    shader.uniforms.dome = { value: new THREE.Vector3(dome.y, dome.side, dome.up) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${SOFT_LIGHT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${TINTING}`)
      .replace('#include <normal_fragment_maps>', CREASES)
      .replace('#include <aomap_fragment>', OPENNESS)
      .replace('+ totalEmissiveRadiance;', '+ reflectedLight.directSpecular + totalEmissiveRadiance;');
  };
  material.customProgramCacheKey = () => 'daily-smile-surface';
  return material;
}

export function toGeometry(mesh: Mesh3D): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
  g.setAttribute('mixture', new THREE.BufferAttribute(mesh.mix, 4));
  g.setAttribute('tint', new THREE.BufferAttribute(mesh.tint, 4));
  g.setAttribute('petal', new THREE.BufferAttribute(mesh.petal, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  return g;
}

/** Gives each instance of a flower its own petal colours: [base, body, edge, heart]. */
export function setPalettes(g: THREE.BufferGeometry, palettes: readonly (readonly [RGB, RGB, RGB, RGB])[]): void {
  ['inkBase', 'inkBody', 'inkEdge', 'inkHeart'].forEach((name, k) => {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(palettes.flatMap((p) => p[k as 0])), 3));
  });
}

/** Soft dark spot the bouquet stands on. */
export function contactShadow(radius: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vAt; void main() { float k = max(0.0, 1.0 - length(vAt)); gl_FragColor = vec4(vec3(0.1, 0.05, 0.035), 0.42 * k * k * (3.0 - 2.0 * k)); }',
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 32), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.setScalar(radius);
  mesh.renderOrder = -1;
  return mesh;
}
