import * as THREE from 'three';
import { hashString } from '../data/rand';
import { visualUniforms } from './colorMode'; // ROUND 137 shop-hour uniform

/**
 * ROUND 87 — buildings / environment / materials close-up uplift.
 *
 * Audit first (see REALISM-R87-ENVIRONMENT-QC.md): facades, roofs, roads,
 * ground, foliage and water already carry rich procedural shaders from
 * earlier rounds, so this round does NOT rebuild them. The genuine gaps
 * were (1) the merged detail boxes (roller shutters, signboards, awnings,
 * parapets, balcony rails, stair huts, steps…) rendering as flat painted
 * boxes at close range, (2) AC units / water tanks / solar panels as flat
 * slabs, (3) no tile-roof variant or painted floor band or louvre
 * shutters on facades, (4) plain kerb paint with no joints/grime and no
 * straight-edged repair patches on asphalt, (5) bark/crown tint variation
 * only inside the MAH bands, and (6) no dry-mud cracking / leaf-litter
 * clusters on bare ground. Everything here is in-engine procedural
 * (seeded, seamless, repeatable) — Higgsfield is NOT available and no
 * external asset generator was used or is claimed. Zero new triangles,
 * zero new draw calls: shader detail on existing merged/instanced meshes.
 *
 * Ground truth: signboards stay PLAIN (border/fade/sheen only, never
 * invented text/names/brands); no buildings/businesses invented; hand
 * pumps untouched.
 */

/** Detail-box kind codes carried in the aDetailKind instanced attribute. */
export const DETAIL_KIND = {
  generic: 0, slab: 1, rail: 2, hut: 3, awning: 4, sign: 5, canopy: 6,
  parapet: 7, antenna: 8, vsign: 9, steps: 10, shutter: 11, utility: 12,
  downpipe: 13, display: 14, threshold: 15, light: 16, pillar: 17,
  stair: 18, pot: 19,
} as const;
/** Patch variants for the non-box detail meshes (kind baked as a constant). */
export const ENV_PATCH = { boxes: 1, ac: 20, blackTank: 21, steelTank: 22, solarPanel: 23, dish: 24, solarHeater: 25 } as const;

// ---------------------------------------------------------------- pure part

const frac01 = (h: number, shift: number) => {
  // Multiplicative scramble per field so sequential seeds and
  // different fields decorrelate (plain shifted slices of the
  // string hash correlate badly for small integer seeds).
  let x = (h ^ Math.imul(shift + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return (((x ^ (x >>> 16)) >>> 0) % 1000) / 1000;
};

/** Seeded per-building facade finish character (generic, never surveyed). */
export function facadeFinish(seed: number): { finish: 'plaster' | 'brickwash' | 'concrete' | 'paintedBand'; bandHue: number; louvreShutters: boolean; tileRoof: boolean } {
  const h = hashString(`r87facade:${seed}`);
  const r = frac01(h, 0);
  return {
    finish: r < 0.55 ? 'plaster' : r < 0.72 ? 'brickwash' : r < 0.86 ? 'concrete' : 'paintedBand',
    bandHue: frac01(h, 10),
    louvreShutters: frac01(h, 20) < 0.3,
    tileRoof: frac01(h, 5) < 0.28,
  };
}

/** Seeded shopfront character: awning stripe rhythm + shutter wear. Plain signs only. */
export function shopfrontProfile(seed: number): { awningStripes: number; awningFade: number; shutterWear: number; signFade: number } {
  const h = hashString(`r87shop:${seed}`);
  return {
    awningStripes: 6 + Math.floor(frac01(h, 0) * 7),
    awningFade: 0.15 + frac01(h, 8) * 0.55,
    shutterWear: frac01(h, 16),
    signFade: 0.1 + frac01(h, 24) * 0.6,
  };
}

/**
 * ROUND 137 — roller shutters open/close by time of day. Audit:
 * curtains/glow/balcony/laundry/signboards/meter/AC/rooftop and
 * shop interiors (display shelves R94, enterable interiors) all
 * existed, but every bazaar roller shutter (detail kind 11) was
 * a static closed panel at every hour — midday bazaar read shut.
 * Seeded per-shutter schedule from the instance seed the detail
 * shader already carries (vEnvSeed): most shops roll up between
 * 06:30–09:30 and down between 19:00–22:30 (half-hour travel, so
 * partial states show while the clock slider moves), a subset
 * stays half-open all day, a subset dips half-closed over the
 * early-afternoon lull, and a few stay shut. Generic schedule
 * only — no business, name or hours claim for any real shop.
 * The GLSL in patchEnvDetail mirrors this exactly.
 */
export function shutterSchedule(seed01: number): {
  openHour: number; closeHour: number; maxOpen: number; afternoonDip: boolean; staysShut: boolean;
} {
  const s = Number.isFinite(seed01) ? Math.min(0.9999, Math.max(0, seed01)) : 0.5;
  const frac = (x: number) => x - Math.floor(x);
  const r1 = frac(s * 7.13 + 0.31);
  const r2 = frac(s * 13.7 + 0.57);
  const r3 = frac(s * 29.3 + 0.11);
  const r4 = frac(s * 43.7 + 0.73);
  const staysShut = r3 < 0.08;
  const maxOpen = staysShut ? 0 : r3 < 0.2 ? 0.45 + r4 * 0.2 : 0.88 + r4 * 0.08;
  return {
    openHour: 6.5 + r1 * 3,
    closeHour: 19 + r2 * 3.5,
    maxOpen,
    afternoonDip: !staysShut && r4 < 0.15,
    staysShut,
  };
}

/** Open fraction 0..0.96 of one shutter at a clock hour (hostile-safe). */
export function shutterOpenFor(hour: number, seed01: number): number {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  const sc = shutterSchedule(seed01);
  if (sc.staysShut) return 0;
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let open = sc.maxOpen
    * smooth(sc.openHour, sc.openHour + 0.5, h)
    * (1 - smooth(sc.closeHour - 0.5, sc.closeHour, h));
  if (sc.afternoonDip) {
    // Early-afternoon lull: half down 13:30–15:30, then back up.
    const dip = smooth(13.5, 14, h) * (1 - smooth(15, 15.5, h));
    open *= 1 - 0.55 * dip;
  }
  return Math.min(0.96, Math.max(0, open));
}

export type TreeCharacter = 'mango' | 'peepal' | 'neem' | 'sal' | 'slim';
/**
 * Generic Terai tree character by position hash — a scale/tint profile,
 * never a per-tree species claim (same convention as crownArchetype).
 * Neighbouring positions decorrelate, so no two adjacent trees match.
 */
export function treeCharacter(x: number, z: number): { kind: TreeCharacter; tint: [number, number, number]; bark: [number, number, number]; crownW: number; crownH: number } {
  const h = hashString(`r87tree:${Math.round(x * 2)},${Math.round(z * 2)}`);
  const r = frac01(h, 0);
  const kind: TreeCharacter = r < 0.3 ? 'mango' : r < 0.55 ? 'peepal' : r < 0.78 ? 'neem' : r < 0.92 ? 'sal' : 'slim';
  const base: Record<TreeCharacter, { tint: [number, number, number]; bark: [number, number, number]; crownW: number; crownH: number }> = {
    mango: { tint: [0.82, 0.95, 0.8], bark: [0.85, 0.78, 0.7], crownW: 1.18, crownH: 0.86 },
    peepal: { tint: [1.02, 1.05, 0.9], bark: [1.08, 1.02, 0.94], crownW: 1.3, crownH: 0.92 },
    neem: { tint: [0.94, 1.04, 0.88], bark: [0.78, 0.7, 0.62], crownW: 1.05, crownH: 1.02 },
    sal: { tint: [0.9, 1.0, 0.84], bark: [0.72, 0.64, 0.56], crownW: 0.92, crownH: 1.18 },
    slim: { tint: [1.0, 1.02, 0.92], bark: [0.95, 0.9, 0.84], crownW: 0.66, crownH: 1.3 },
  };
  const b = base[kind];
  const j = 0.92 + frac01(h, 12) * 0.16;
  const bj = 0.88 + frac01(h, 20) * 0.24;
  return {
    kind,
    tint: [b.tint[0] * j, b.tint[1] * (2 - j) * 0.5 + b.tint[1] * 0.5, b.tint[2] * j],
    bark: [b.bark[0] * bj, b.bark[1] * bj, b.bark[2] * bj],
    crownW: b.crownW * (0.94 + frac01(h, 6) * 0.12),
    crownH: b.crownH * (0.94 + frac01(h, 16) * 0.12),
  };
}

/**
 * ROUND 91 — garden-plant profiles the canopy system was missing:
 * banana (short thick pseudostem, broad drooping leaf crown) and
 * bamboo (tall thin culm, narrow feathery crown) are everyday
 * Terai/Mahendranagar garden plants; a hash subset of planted
 * spots takes their form on the SAME instanced trunk/crown meshes
 * (transform + tint only, zero new tris/calls). Generic profile,
 * never a per-plant species claim (same convention as
 * treeCharacter/crownArchetype). Deterministic in position;
 * neighbours decorrelate.
 */
export type VegProfile = 'canopy' | 'banana' | 'bamboo';
export const VEG_PROFILE_SCALE: Record<VegProfile, {
  trunkW: number; trunkH: number; crownW: number; crownH: number; crownDrop: number;
  trunkTint: [number, number, number]; crownTint: [number, number, number];
}> = {
  canopy: { trunkW: 1, trunkH: 1, crownW: 1, crownH: 1, crownDrop: 0, trunkTint: [1, 1, 1], crownTint: [1, 1, 1] },
  // Banana: pseudostem ~half tree height and thicker, crown a wide
  // flat drooping leaf fan, fresh yellow-green, stem green.
  banana: { trunkW: 1.45, trunkH: 0.52, crownW: 1.55, crownH: 0.42, crownDrop: 0.55, trunkTint: [0.62, 1.18, 0.55], crownTint: [1.12, 1.14, 0.78] },
  // Bamboo: culm thin and tall, crown a narrow tall plume, stem
  // yellow-green (bark shader reads the green tint and draws
  // culm segment rings), leaves mid green.
  bamboo: { trunkW: 0.42, trunkH: 1.55, crownW: 0.5, crownH: 1.5, crownDrop: 0, trunkTint: [0.72, 1.3, 0.55], crownTint: [0.92, 1.08, 0.82] },
};
export function vegProfile(x: number, z: number): VegProfile {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'canopy';
  const h = hashString(`r91veg:${Math.round(x * 2)},${Math.round(z * 2)}`);
  const r = frac01(h, 3);
  return r < 0.07 ? 'banana' : r < 0.13 ? 'bamboo' : 'canopy';
}

/**
 * ROUND 91 grass tuft: crossed tapered blade cards (5 blades,
 * 5 tris, double-sided material) instead of the 8-tri octahedron
 * blob / 5-tri cone — blades lean outward at seeded angles with
 * dark bases and pale tips baked as vertex colours, so a tuft
 * reads as grass at street level and costs fewer tris than the
 * blob it replaces. Unit tuft ~0.55 m wide, 0.5 m tall, base y=0.
 */
export function grassBladeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const blades: [number, number, number][] = [
    // yaw, lean, height
    [0.2, 0.32, 0.5], [1.45, 0.42, 0.44], [2.7, 0.26, 0.54], [3.9, 0.46, 0.4], [5.2, 0.36, 0.47],
  ];
  for (const [yaw, lean, h] of blades) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const px = dz * 0.045, pz = -dx * 0.045; // blade half-width, perpendicular
    const tipX = dx * lean * h, tipZ = dz * lean * h;
    // One tapered triangle per blade: wide dark base, pale tip.
    pos.push(-px, 0, -pz, px, 0, pz, tipX, h, tipZ);
    col.push(0.55, 0.6, 0.5, 0.55, 0.6, 0.5, 1.12, 1.1, 0.85);
    nor.push(dx, 0.35, dz, dx, 0.35, dz, dx, 0.35, dz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return g;
}

/**
 * ROUND 91 shrub: the 8-tri octahedron with displaced, asymmetric
 * vertices (one flank fuller, top flattened, skirt wider than the
 * crown) so hedges/shrubs stop reading as symmetric diamonds.
 * Same tri count, same instanced meshes.
 */
export function shrubGeometry(): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(0.55, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const lump = 1 + 0.18 * Math.sin(v.x * 5.1 + 1.3) * Math.sin(v.z * 4.3 - 0.6);
    v.x *= lump * (v.x > 0 ? 1.12 : 0.92);
    v.z *= lump * (v.z > 0 ? 0.95 : 1.1);
    if (v.y > 0) v.y *= 0.82; // flattened top
    else v.y *= 0.7; // skirt sits into the soil line
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * ROUND 94 — shopfront/street close-up character. Seeded per-instance
 * dressing ranges the detail shader mirrors by hash (same convention
 * as shopfrontProfile): display-window shelf depth (generic dark
 * shelving silhouettes behind glass — never invented goods/text),
 * signboard mounting-strap count, awning sag, shutter hasp side.
 * Deterministic; neighbours decorrelate; non-finite seed is safe.
 */
export function streetfrontProfile(seed: number): {
  shelfRows: number; shelfDepth: number; signStraps: number;
  awningSag: number; haspSide: 1 | -1; pipeJoints: number;
} {
  const s = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) : 0;
  const h = hashString(`r94street:${s}`);
  return {
    shelfRows: 2 + Math.floor(frac01(h, 0) * 3),
    shelfDepth: 0.35 + frac01(h, 8) * 0.45,
    signStraps: 2 + Math.floor(frac01(h, 16) * 2),
    awningSag: 0.3 + frac01(h, 24) * 0.7,
    haspSide: frac01(h, 32) < 0.5 ? -1 : 1,
    pipeJoints: 2 + Math.floor(frac01(h, 40) * 3),
  };
}

/** Seeded kerb-stone wear (joint grime / paint chips) for a distance along the kerb. */
export function kerbWear(distM: number): { grime: number; chip: number } {
  const h = hashString(`r87kerb:${Math.floor(distM)}`);
  return { grime: frac01(h, 0), chip: frac01(h, 12) < 0.22 ? frac01(h, 20) : 0 };
}

/** Sky/lighting polish stops: horizon warmth by sun elevation (pure, tested). */
export function skyWarmth(altitudeDeg: number, cloud: number): { dusk: number; horizonWarm: number; zenithDeep: number } {
  // R88 QA: non-finite altitude/cloud used to poison the whole sky
  // colour with NaN; out-of-range cloud pushed outputs outside 0..1.
  const alt = Number.isFinite(altitudeDeg) ? Math.min(90, Math.max(-90, altitudeDeg)) : 45;
  const cl = Number.isFinite(cloud) ? Math.min(1, Math.max(0, cloud)) : 0;
  const elev = Math.sin((alt * Math.PI) / 180);
  const dusk = Math.exp(-((elev - 0.02) ** 2) / 0.009);
  return {
    dusk,
    horizonWarm: Math.min(1, Math.max(0, dusk * (1 - cl * 0.55))),
    zenithDeep: Math.min(1, Math.max(0, Math.min(1, Math.max(0, elev)) * (1 - cl * 0.4))),
  };
}

// ------------------------------------------------------------- shader part

const ENV_NOISE = /* glsl */ `
float envHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float envNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(envHash(i), envHash(i + vec2(1, 0)), u.x), mix(envHash(i + vec2(0, 1)), envHash(i + vec2(1, 1)), u.x), u.y); }
float envFbm(vec2 p) { float fw = max(fwidth(p.x), fwidth(p.y));
  return 0.6 * envNoise(p) + 0.4 * mix(0.5, envNoise(p * 2.3 + 5.0), clamp(1.0 - fw * 2.3 * 1.6, 0.0, 1.0)); }
float envCellAA(vec2 c) { return clamp(1.0 - max(fwidth(c.x), fwidth(c.y)) * 1.4, 0.0, 1.0); }
`;

/**
 * Close-up surface detail for detail meshes. `variant` is ENV_PATCH.boxes
 * (kind from the aDetailKind instanced attribute) or a baked kind for the
 * AC/tank/panel/dish/heater meshes. Chains any existing onBeforeCompile
 * (real-mode surface shader, mono blend) and extends the cache key.
 * Sets numeric userData.envDetail so serialize.ts re-applies it.
 */
const ENV_PATCH_VARIANTS: ReadonlySet<number> = new Set(Object.values(ENV_PATCH));

/** ROUND 137 GLSL mirror of shutterOpenFor (same seeded schedule). */
const ENV_SHUTTER_GLSL = /* glsl */ `
float envShutterOpen(float hour, float seed) {
  float r1 = fract(seed * 7.13 + 0.31);
  float r2 = fract(seed * 13.7 + 0.57);
  float r3 = fract(seed * 29.3 + 0.11);
  float r4 = fract(seed * 43.7 + 0.73);
  if (r3 < 0.08) return 0.0;
  float maxOpen = r3 < 0.2 ? 0.45 + r4 * 0.2 : 0.88 + r4 * 0.08;
  float openHour = 6.5 + r1 * 3.0;
  float closeHour = 19.0 + r2 * 3.5;
  float open = maxOpen
    * smoothstep(openHour, openHour + 0.5, hour)
    * (1.0 - smoothstep(closeHour - 0.5, closeHour, hour));
  if (r4 < 0.15) {
    float dip = smoothstep(13.5, 14.0, hour) * (1.0 - smoothstep(15.0, 15.5, hour));
    open *= 1.0 - 0.55 * dip;
  }
  return clamp(open, 0.0, 0.96);
}
`;

export function patchEnvDetail(mat: THREE.Material, variant: number) {
  // R88 QA: an unknown/fractional/NaN variant (corrupt worker
  // userData) baked invalid GLSL (`vEnvKind = NaN.0`), and patching
  // an already-patched material with a second variant duplicated
  // the varying declarations. Unknown variant = no patch; first
  // patch wins.
  if (!ENV_PATCH_VARIANTS.has(variant)) return;
  if (mat.userData.envDetailPatched !== undefined) return;
  mat.userData.envDetailPatched = variant;
  mat.userData.envDetail = variant;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  const useAttr = variant === ENV_PATCH.boxes;
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uShopHour = visualUniforms.uShopHour; // ROUND 137
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${useAttr ? 'attribute float aDetailKind;' : ''}
        varying vec3 vEnvWPos; varying vec3 vEnvWNormal; varying vec3 vEnvLocal;
        varying float vEnvKind; varying float vEnvSeed;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 ep = vec4(transformed, 1.0);
          vec3 en = objectNormal;
          vec3 eOrigin = vec3(0.0);
          #ifdef USE_INSTANCING
            ep = instanceMatrix * ep;
            en = mat3(instanceMatrix) * en;
            eOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          vEnvWPos = (modelMatrix * ep).xyz;
          vEnvWNormal = normalize(mat3(modelMatrix) * en);
          vEnvLocal = position;
          vEnvKind = ${useAttr ? 'aDetailKind' : `${variant}.0`};
          vEnvSeed = fract(sin(dot(eOrigin.xz + eOrigin.y, vec2(12.9898, 78.233))) * 43758.5453);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vEnvWPos; varying vec3 vEnvWNormal; varying vec3 vEnvLocal;
        varying float vEnvKind; varying float vEnvSeed;
        uniform float uShopHour;
        ${ENV_NOISE}
        ${ENV_SHUTTER_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // ROUND 87 detail-mesh close-up pass. Distance-faded past
          // ~90 m (aerial/bench framing unchanged), AA-faded per
          // pattern so nothing shimmers (no-blur bar).
          float envDist = length(vViewPosition);
          float envClose = clamp(1.0 - envDist / 90.0, 0.0, 1.0);
          envClose *= envClose;
          if (envClose > 0.001) {
            vec3 eP = vEnvWPos;
            vec3 eN = normalize(vEnvWNormal);
            float eUp = smoothstep(0.55, 0.95, eN.y);
            float eDown = smoothstep(0.55, 0.95, -eN.y);
            float eVert = 1.0 - smoothstep(0.3, 0.7, abs(eN.y));
            float eSeed = vEnvSeed;
            vec2 eWall = vec2(dot(eP.xz, vec2(-eN.z, eN.x)), eP.y);
            // Shared weathering: grain + blotch + base grime on everything.
            float eGrain = mix(0.5, envHash(floor(eP.xz * 20.0) + floor(eP.y * 20.0) + eSeed * 91.0), envCellAA(eP.xz * 20.0));
            diffuseColor.rgb *= 1.0 + (eGrain - 0.5) * 0.07 * envClose;
            diffuseColor.rgb *= 1.0 + (envFbm(eWall * 0.8 + eSeed * 37.0) - 0.5) * 0.12 * envClose;
            float eGrime = (1.0 - smoothstep(0.0, 0.55, eP.y)) * (0.4 + 0.6 * envNoise(eP.xz * 2.1 + eSeed * 13.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.70, 0.58), eGrime * 0.45 * envClose * eVert);
            // ROUND 94: contact grounding at the LOCAL base of
            // standing kinds (utility/threshold/pot/pillar/steps/
            // shutter/display/hut/downpipe) — the world-y grime above
            // misses roof/balcony bases, so props floated there.
            float eStand = step(2.5, vEnvKind) * step(vEnvKind, 3.5)
              + step(9.5, vEnvKind) * step(vEnvKind, 15.5)
              + step(16.5, vEnvKind) * step(vEnvKind, 19.5);
            float eContact = (1.0 - smoothstep(0.0, 0.07, vEnvLocal.y)) * clamp(eStand, 0.0, 1.0);
            diffuseColor.rgb *= 1.0 - 0.26 * eContact * eVert * envClose;
            float k = vEnvKind;
            if (k > 10.5 && k < 11.5) {
              // Roller shutter: horizontal slats with shadow gaps,
              // vertical guide seams, bottom-bar grime + rust flecks.
              float slat = fract(eP.y / 0.085);
              float slatAA = envCellAA(vec2(eP.y / 0.085));
              float slatShade = mix(1.0, 0.72 + 0.38 * smoothstep(0.0, 0.55, slat), slatAA);
              diffuseColor.rgb *= mix(1.0, slatShade, eVert * envClose);
              float guide = 1.0 - smoothstep(0.0, 0.035, min(abs(vEnvLocal.x + 0.5), abs(vEnvLocal.x - 0.5)));
              diffuseColor.rgb *= 1.0 - 0.3 * guide * eVert * envClose;
              float rust = smoothstep(0.62, 0.9, envFbm(eWall * vec2(1.4, 0.7) + eSeed * 53.0)) * (1.0 - smoothstep(0.0, 1.1, eP.y));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.20, 0.11), rust * 0.5 * eVert * envClose);
              float lockBar = 1.0 - smoothstep(0.0, 0.03, abs(eP.y - 0.95));
              diffuseColor.rgb *= 1.0 - 0.22 * lockBar * eVert * envClose;
              // ROUND 94: centre hasp + padlock plate and pull handle
              // on the lock bar, rubber bottom seal, slat dents.
              float hasp = (1.0 - smoothstep(0.02, 0.045, abs(vEnvLocal.x)))
                * (1.0 - smoothstep(0.0, 0.09, abs(eP.y - 0.95)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.14), hasp * eVert * envClose * 0.85);
              float handle = (1.0 - smoothstep(0.0, 0.02, abs(abs(vEnvLocal.x) - 0.30)))
                * (1.0 - smoothstep(0.0, 0.05, abs(eP.y - 1.08)));
              diffuseColor.rgb *= 1.0 - 0.3 * handle * eVert * envClose;
              float seal = 1.0 - smoothstep(0.0, 0.06, eP.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.08, 0.08), seal * eVert * envClose * 0.7);
              float dent = smoothstep(0.7, 0.95, envFbm(eWall * vec2(2.2, 1.1) + eSeed * 61.0));
              diffuseColor.rgb *= 1.0 - 0.10 * dent * eVert * envClose;
            } else if ((k > 4.5 && k < 5.5) || (k > 8.5 && k < 9.5)) {
              // PLAIN signboard (never lettering): inset border frame,
              // sun-fade streaks, flex sheen gradient, edge shadow.
              vec2 bUv = vec2(vEnvLocal.x + 0.5, vEnvLocal.y);
              float border = 1.0 - smoothstep(0.0, 0.035, min(min(bUv.x, 1.0 - bUv.x), min(bUv.y, 1.0 - bUv.y)));
              diffuseColor.rgb *= 1.0 - 0.28 * border * eVert * envClose;
              float fade = envFbm(vec2(eWall.x * 1.8, eP.y * 0.25) + eSeed * 71.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + vec3(0.06), smoothstep(0.55, 0.9, fade) * 0.4 * eVert * envClose);
              diffuseColor.rgb *= 1.0 + (bUv.y - 0.5) * 0.10 * eVert * envClose;
              float screw = step(0.985, envHash(floor(bUv * vec2(9.0, 3.0)) + eSeed * 17.0));
              diffuseColor.rgb *= 1.0 - screw * 0.3 * eVert * envClose * envCellAA(bUv * 9.0);
              // ROUND 94: mounting straps + top-edge highlight + rain
              // drips below the frame (board stays PLAIN, no lettering).
              float straps = 2.0 + floor(eSeed * 2.0);
              float strap = 1.0 - smoothstep(0.0, 0.018, abs(fract(bUv.x * straps) - 0.5) / straps);
              diffuseColor.rgb *= 1.0 - 0.20 * strap * eVert * envClose * envCellAA(vec2(bUv.x * straps, 0.0));
              float topEdge = smoothstep(0.94, 1.0, bUv.y);
              diffuseColor.rgb *= 1.0 + 0.16 * topEdge * eVert * envClose;
              float drip = smoothstep(0.6, 0.95, envNoise(vec2(eWall.x * 3.4, eSeed * 23.0)))
                * (1.0 - smoothstep(0.0, 0.35, bUv.y));
              diffuseColor.rgb *= 1.0 - 0.14 * drip * eVert * envClose;
            } else if ((k > 3.5 && k < 4.5) || (k > 5.5 && k < 6.5)) {
              // Awning / canopy: canvas stripes along the frontage,
              // scalloped front-edge shading, fade + dust on top,
              // darker underside.
              float stripes = 6.0 + floor(eSeed * 7.0);
              float stripe = step(0.5, fract((vEnvLocal.x + 0.5) * stripes));
              float stripeAA = envCellAA(vec2((vEnvLocal.x + 0.5) * stripes, 0.0));
              diffuseColor.rgb *= mix(1.0, mix(0.82, 1.10, stripe), stripeAA * envClose * (1.0 - eDown));
              float scallop = 0.5 + 0.5 * sin((vEnvLocal.x + 0.5) * stripes * 6.2831);
              diffuseColor.rgb *= 1.0 - 0.16 * scallop * smoothstep(0.3, 0.5, vEnvLocal.z) * envClose;
              float dustTop = smoothstep(0.5, 0.85, envFbm(eP.xz * 0.9 + eSeed * 29.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.03, 0.92), dustTop * eUp * 0.4 * envClose);
              diffuseColor.rgb *= 1.0 - 0.34 * eDown * envClose;
              // ROUND 94: canvas sag between support arms (shading
              // troughs), stitched seams along the stripes, valance
              // hem line at the front edge, arm shadows underneath.
              float sagPhase = fract((vEnvLocal.x + 0.5) * 3.0 + eSeed);
              float sag = sin(sagPhase * 3.1416);
              diffuseColor.rgb *= 1.0 - 0.13 * sag * sag * (0.3 + 0.7 * eSeed) * envClose * (1.0 - eDown);
              float seam = 1.0 - smoothstep(0.0, 0.02, abs(fract((vEnvLocal.x + 0.5) * stripes) - 0.5) / stripes);
              diffuseColor.rgb *= 1.0 - 0.12 * seam * envClose * envCellAA(vec2((vEnvLocal.x + 0.5) * stripes, 0.0));
              float valance = smoothstep(0.38, 0.46, vEnvLocal.z) * (1.0 - smoothstep(0.46, 0.5, vEnvLocal.z));
              diffuseColor.rgb *= 1.0 - 0.18 * valance * eVert * envClose;
              float arm = 1.0 - smoothstep(0.0, 0.03, abs(fract((vEnvLocal.x + 0.5) * 3.0 + eSeed) - 0.5) / 3.0);
              diffuseColor.rgb *= 1.0 - 0.22 * arm * eDown * envClose;
            } else if (k > 6.5 && k < 7.5) {
              // Parapet: pale coping on top, block joints + rain
              // streaks on the faces, damp foot.
              diffuseColor.rgb *= 1.0 + 0.14 * eUp * envClose;
              float joint = 1.0 - smoothstep(0.0, 0.02, abs(fract(eWall.x / 0.9) - 0.5) * 0.9);
              diffuseColor.rgb *= 1.0 - 0.16 * joint * eVert * envClose * envCellAA(vec2(eWall.x / 0.9, 0.0));
              float streak = smoothstep(0.55, 0.92, envNoise(vec2(eWall.x * 2.6, eP.y * 0.12) + eSeed * 19.0));
              diffuseColor.rgb *= 1.0 - 0.13 * streak * eVert * envClose;
              // ROUND 94: coping segment joints on top, drip groove
              // under the coping lip, moss at the damp foot.
              float copeJoint = 1.0 - smoothstep(0.0, 0.02, abs(fract(eWall.x / 0.9) - 0.5) * 0.9);
              diffuseColor.rgb *= 1.0 - 0.22 * copeJoint * eUp * envClose * envCellAA(vec2(eWall.x / 0.9, 0.0));
              float dripGroove = smoothstep(0.82, 0.88, vEnvLocal.y) * (1.0 - smoothstep(0.88, 0.94, vEnvLocal.y));
              diffuseColor.rgb *= 1.0 - 0.18 * dripGroove * eVert * envClose;
              float mossFoot = (1.0 - smoothstep(0.0, 0.3, vEnvLocal.y))
                * smoothstep(0.55, 0.85, envFbm(eWall * vec2(1.6, 2.4) + eSeed * 43.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.88, 0.62), mossFoot * 0.45 * eVert * envClose);
            } else if (k > 1.5 && k < 2.5) {
              // Balcony rail: lattice bars read through the slab —
              // verticals + two horizontals darkened, paint chips.
              float bars = smoothstep(0.72, 0.92, fract(eWall.x / 0.11));
              float barsAA = envCellAA(vec2(eWall.x / 0.11, 0.0));
              diffuseColor.rgb *= mix(1.0, mix(1.12, 0.62, bars), barsAA * eVert * envClose * 0.8);
              float chip = step(0.93, envHash(floor(eWall * vec2(14.0, 8.0)) + eSeed * 41.0));
              diffuseColor.rgb *= 1.0 - chip * 0.25 * eVert * envClose * envCellAA(eWall * 14.0);
            } else if (k > 0.5 && k < 1.5) {
              // Balcony slab: worn top, grime drip line underneath.
              diffuseColor.rgb *= 1.0 + (envFbm(eP.xz * 1.6 + eSeed * 23.0) - 0.5) * 0.14 * eUp * envClose;
              diffuseColor.rgb *= 1.0 - 0.30 * eDown * envClose;
              // ROUND 94: fascia band + drip groove on the slab edge.
              float fascia = smoothstep(0.55, 0.75, vEnvLocal.y) * eVert;
              diffuseColor.rgb *= 1.0 + 0.08 * fascia * envClose;
              float slabGroove = smoothstep(0.2, 0.3, vEnvLocal.y) * (1.0 - smoothstep(0.3, 0.42, vEnvLocal.y));
              diffuseColor.rgb *= 1.0 - 0.16 * slabGroove * eVert * envClose;
            } else if (k > 2.5 && k < 3.5) {
              // Stair hut: plaster grain, plain door outline on the
              // front face, roof-lip shadow line.
              float door = step(abs(vEnvLocal.x), 0.16) * step(vEnvLocal.y, 0.72) * step(0.45, vEnvLocal.z);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.38, 0.34), door * eVert * envClose * 0.85);
              float lip = smoothstep(0.9, 0.97, vEnvLocal.y);
              diffuseColor.rgb *= 1.0 - 0.18 * lip * eVert * envClose;
              // ROUND 94: hut door handle + hinges + vent louvre.
              float hutFront = step(0.45, vEnvLocal.z) * eVert;
              float hutHandle = (1.0 - smoothstep(0.0, 0.025, abs(vEnvLocal.x - 0.11)))
                * (1.0 - smoothstep(0.0, 0.05, abs(vEnvLocal.y - 0.38)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), hutHandle * hutFront * envClose * 0.9);
              float hinge = (1.0 - smoothstep(0.0, 0.02, abs(vEnvLocal.x + 0.16)))
                * min(1.0, (1.0 - smoothstep(0.0, 0.04, abs(vEnvLocal.y - 0.18)))
                  + (1.0 - smoothstep(0.0, 0.04, abs(vEnvLocal.y - 0.6))));
              diffuseColor.rgb *= 1.0 - 0.3 * hinge * hutFront * envClose;
              float vent = step(abs(vEnvLocal.x), 0.14) * smoothstep(0.78, 0.82, vEnvLocal.y)
                * (1.0 - smoothstep(0.86, 0.9, vEnvLocal.y));
              float ventSlat = 0.5 + 0.5 * sin(vEnvLocal.y * 220.0);
              diffuseColor.rgb *= 1.0 - vent * hutFront * envClose * (0.25 + 0.3 * ventSlat * envCellAA(vec2(vEnvLocal.y * 35.0, 0.0)));
            } else if ((k > 9.5 && k < 10.5) || (k > 16.5 && k < 18.5)) {
              // Steps / pillars / external stair: concrete aggregate,
              // foot-polished tread centres, edge wear.
              float agg = mix(0.5, envHash(floor(eP.xz * 14.0) + floor(eP.y * 14.0)), envCellAA(eP.xz * 14.0));
              diffuseColor.rgb *= 1.0 + (agg - 0.5) * 0.16 * envClose;
              diffuseColor.rgb *= 1.0 - 0.10 * (1.0 - smoothstep(0.0, 0.3, abs(vEnvLocal.x))) * eUp * envClose;
              // ROUND 94: worn nosing highlight + riser shadow line.
              float nosing = smoothstep(0.82, 0.97, vEnvLocal.y) * eVert;
              diffuseColor.rgb *= 1.0 + 0.13 * nosing * envClose;
              float riserShade = (1.0 - smoothstep(0.0, 0.2, vEnvLocal.y)) * eVert;
              diffuseColor.rgb *= 1.0 - 0.14 * riserShade * envClose;
            } else if (k > 13.5 && k < 14.5) {
              // Display window: frame inset + glass sheen gradient
              // (plain interior darkness, no invented goods/text).
              vec2 dUv = vec2(vEnvLocal.x + 0.5, vEnvLocal.y);
              float frame = 1.0 - smoothstep(0.0, 0.05, min(min(dUv.x, 1.0 - dUv.x), min(dUv.y, 1.0 - dUv.y)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.14), frame * eVert * envClose * 0.8);
              diffuseColor.rgb *= 1.0 + (dUv.y - 0.4) * 0.35 * (1.0 - frame) * eVert * envClose;
              // ROUND 94: depth behind the glass — generic dark
              // shelving silhouettes (seeded rows/blocks, plain shapes
              // only, never goods or lettering), centre mullions,
              // diagonal sky-reflection streak, sill grime.
              float rows = 2.0 + floor(eSeed * 3.0);
              float shelfY = fract(dUv.y * rows);
              float shelfLine = 1.0 - smoothstep(0.0, 0.06, min(shelfY, 1.0 - shelfY));
              float blockH = envHash(vec2(floor(dUv.x * 5.0), floor(dUv.y * rows)) + eSeed * 31.0);
              float block = step(0.35, blockH) * step(shelfY, 0.25 + 0.55 * blockH)
                * step(0.12, fract(dUv.x * 5.0)) * step(fract(dUv.x * 5.0), 0.88);
              vec3 interior = mix(vec3(0.10, 0.09, 0.08), vec3(0.23, 0.20, 0.16), dUv.y);
              interior *= 1.0 - 0.45 * block - 0.3 * shelfLine;
              float glassAmt = (1.0 - frame) * eVert * envClose;
              diffuseColor.rgb = mix(diffuseColor.rgb, interior, glassAmt * (0.35 + 0.4 * eSeed));
              float mull = 1.0 - smoothstep(0.0, 0.015, abs(fract(dUv.x * 3.0) - 0.5) / 3.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.14), mull * glassAmt * 0.8 * envCellAA(vec2(dUv.x * 3.0, 0.0)));
              float streakR = smoothstep(0.75, 1.0, 1.0 - abs(dUv.x * 0.7 + dUv.y * 0.5 - (0.55 + 0.3 * eSeed)));
              diffuseColor.rgb += vec3(0.10, 0.12, 0.14) * streakR * glassAmt;
              float sillGrime = 1.0 - smoothstep(0.0, 0.08, dUv.y);
              diffuseColor.rgb *= 1.0 - 0.25 * sillGrime * eVert * envClose;
            } else if (k > 11.5 && k < 12.5) {
              // ROUND 94 utility box (was generic flat): door seam +
              // hinges + latch, meter window, cable entry, rust foot.
              vec2 uUv = vec2(vEnvLocal.x + 0.5, vEnvLocal.y);
              float uFront = step(0.45, vEnvLocal.z) * eVert;
              float seamU = 1.0 - smoothstep(0.0, 0.02, min(min(uUv.x - 0.08, 0.92 - uUv.x), min(uUv.y - 0.06, 0.94 - uUv.y)));
              diffuseColor.rgb *= 1.0 - 0.3 * seamU * uFront * envClose;
              float meterWin = step(0.32, uUv.x) * step(uUv.x, 0.68) * step(0.58, uUv.y) * step(uUv.y, 0.84);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.14, 0.16), meterWin * uFront * envClose * 0.85);
              float latch = (1.0 - smoothstep(0.0, 0.03, abs(uUv.x - 0.86)))
                * (1.0 - smoothstep(0.0, 0.06, abs(uUv.y - 0.5)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.17, 0.16), latch * uFront * envClose * 0.9);
              float cable = (1.0 - smoothstep(0.0, 0.05, abs(uUv.x - 0.5))) * (1.0 - smoothstep(0.0, 0.1, uUv.y));
              diffuseColor.rgb *= 1.0 - 0.35 * cable * uFront * envClose;
              float rustFoot = (1.0 - smoothstep(0.0, 0.22, uUv.y))
                * smoothstep(0.5, 0.9, envFbm(eWall * vec2(3.0, 2.0) + eSeed * 37.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.21, 0.12), rustFoot * eVert * envClose * 0.55);
            } else if (k > 12.5 && k < 13.5) {
              // ROUND 94 downpipe (was generic flat): segment joint
              // rings, bracket bands, damp shoe at the foot.
              float jointP = 1.0 - smoothstep(0.0, 0.035, abs(fract(eP.y / 2.4 + eSeed) - 0.5) * 2.4);
              diffuseColor.rgb *= 1.0 - 0.28 * jointP * eVert * envClose * envCellAA(vec2(eP.y / 2.4, 0.0));
              float bracket = 1.0 - smoothstep(0.0, 0.05, abs(fract(eP.y / 1.6 + eSeed * 0.7) - 0.5) * 1.6);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.22, 0.23), bracket * eVert * envClose * 0.7);
              float shoe = 1.0 - smoothstep(0.0, 0.35, eP.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.66, 0.58), shoe * eVert * envClose * 0.6);
              float pipeSheen = smoothstep(0.3, 0.9, abs(eN.x) + abs(eN.z));
              diffuseColor.rgb *= 1.0 + 0.06 * pipeSheen * eVert * envClose;
            } else if (k > 14.5 && k < 15.5) {
              // ROUND 94 threshold (was generic flat): foot-polished
              // centre, chipped front edge, damp sides.
              float polish = (1.0 - smoothstep(0.0, 0.32, abs(vEnvLocal.x))) * eUp;
              diffuseColor.rgb *= 1.0 - 0.16 * polish * envClose;
              float chipT = step(0.88, envHash(floor(eP.xz * 16.0) + eSeed * 13.0))
                * smoothstep(0.3, 0.5, abs(vEnvLocal.z));
              diffuseColor.rgb *= 1.0 + chipT * 0.18 * envClose * envCellAA(eP.xz * 16.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.8, 0.7),
                (1.0 - smoothstep(0.0, 0.25, vEnvLocal.y)) * eVert * envClose * 0.5);
            } else if (k > 15.5 && k < 16.5) {
              // ROUND 94 wall light fixture (was generic flat):
              // housing rim, diffuser gradient, dust on top.
              float rimL = 1.0 - smoothstep(0.0, 0.06, min(min(vEnvLocal.x + 0.5, 0.5 - vEnvLocal.x), min(vEnvLocal.y, 1.0 - vEnvLocal.y)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.24, 0.23), rimL * eVert * envClose * 0.8);
              diffuseColor.rgb *= 1.0 + (0.5 - abs(vEnvLocal.y - 0.5)) * 0.22 * eVert * envClose;
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.02, 0.92), eUp * 0.4 * envClose);
            } else if (k > 7.5 && k < 8.5) {
              // ROUND 94 antenna (was generic flat): element bands +
              // corrosion speckle so the mast reads as galvanised steel.
              float elem = smoothstep(0.75, 0.95, fract(eP.y / 0.32));
              diffuseColor.rgb *= 1.0 - 0.18 * elem * eVert * envClose * envCellAA(vec2(eP.y / 0.32, 0.0));
              float corr = step(0.9, envHash(floor(eP.xz * 24.0) + floor(eP.y * 24.0)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.26, 0.16), corr * envClose * 0.5 * envCellAA(eP.xz * 24.0));
            } else if (k > 18.5 && k < 19.5) {
              // Balcony pot: terracotta rim band + dark soil top.
              float rim = smoothstep(0.72, 0.85, vEnvLocal.y) * eVert;
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 0.82, 0.66), rim * 0.5 * envClose);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.12, 0.08), eUp * 0.55 * envClose);
            } else if (k > 19.5 && k < 20.5) {
              // AC outdoor unit: fan grille rings + louvre lines on
              // the front, casing seams, dust film on top.
              vec2 acUv = vec2(vEnvLocal.x + 0.5, vEnvLocal.y);
              float front = step(0.45, vEnvLocal.z) * eVert;
              float ring = 0.5 + 0.5 * sin(length(acUv - vec2(0.5, 0.52)) * 55.0);
              float fanDisc = 1.0 - smoothstep(0.30, 0.34, length(acUv - vec2(0.5, 0.52)));
              diffuseColor.rgb *= 1.0 - fanDisc * front * envClose * (0.18 + 0.30 * ring * envCellAA(acUv * 18.0));
              float louvre = smoothstep(0.7, 0.95, fract(eP.y / 0.045));
              diffuseColor.rgb *= 1.0 - louvre * front * envClose * 0.14 * envCellAA(vec2(eP.y / 0.045, 0.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 1.02, 0.94), eUp * 0.35 * envClose);
              // ROUND 113 condensate drip stain below the unit +
              // rust weep at the casing foot (seeded subset).
              float drip = (1.0 - smoothstep(0.0, 0.10, abs(vEnvLocal.x)))
                * (1.0 - smoothstep(0.0, 0.45, vEnvLocal.y)) * step(0.4, eSeed);
              diffuseColor.rgb *= 1.0 - 0.22 * drip * eVert * envClose;
              float acRust = (1.0 - smoothstep(0.0, 0.10, vEnvLocal.y))
                * smoothstep(0.6, 0.9, envNoise(eP.xz * 14.0 + eSeed * 41.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.17, 0.10), acRust * eVert * envClose * 0.5);
            } else if (k > 20.5 && k < 21.5) {
              // Black plastic water tank: moulded ribs + lid rim +
              // sun-fade sheen on top.
              float rib = 0.5 + 0.5 * sin(vEnvLocal.y * 34.0);
              diffuseColor.rgb *= 1.0 + (rib - 0.5) * 0.22 * eVert * envClose;
              diffuseColor.rgb *= 1.0 + 0.35 * eUp * envClose;
              float lid = smoothstep(0.88, 0.96, vEnvLocal.y);
              diffuseColor.rgb *= 1.0 + 0.18 * lid * eVert * envClose;
              // ROUND 113 algae/dust tide-line low on the tank and
              // chalky UV fade streaks down the barrel.
              float tide = (1.0 - smoothstep(0.08, 0.30, vEnvLocal.y))
                * (0.5 + 0.5 * envNoise(eP.xz * 6.0 + eSeed * 43.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.75, 0.92, 0.72),
                tide * eVert * envClose * 0.55);
              float chalk = smoothstep(0.62, 0.92, envNoise(vec2(eWall.x * 7.0, eSeed * 47.0)));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + vec3(0.03),
                chalk * eVert * envClose * 0.4);
            } else if (k > 21.5 && k < 22.5) {
              // Stainless tank: welded bands along the barrel + brushed sheen.
              float band = smoothstep(0.46, 0.5, abs(fract(vEnvLocal.x * 2.2 + 0.5) - 0.5));
              diffuseColor.rgb *= 1.0 - band * 0.16 * envClose;
              diffuseColor.rgb *= 1.0 + (envNoise(vec2(eP.y * 30.0, eSeed * 9.0)) - 0.5) * 0.10 * envClose;
            } else if (k > 22.5 && k < 23.5) {
              // Solar panel: cell grid + frame edge + dust film.
              vec2 cell = vec2(vEnvLocal.x + 0.5, vEnvLocal.z + 0.5) * vec2(6.0, 4.0);
              vec2 cf = fract(cell);
              float grid = smoothstep(0.0, 0.06, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
              diffuseColor.rgb *= mix(1.0, mix(1.5, 0.92, grid), eUp * envClose * envCellAA(cell));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.05, 0.95), smoothstep(0.55, 0.9, envFbm(eP.xz * 1.2 + eSeed * 31.0)) * eUp * 0.3 * envClose);
              // ROUND 113 dust runnels down the tilted glass (rain
              // channels through the dust film) + frame bolt dots.
              float runnel = smoothstep(0.68, 0.95, envNoise(vec2(vEnvLocal.x * 22.0 + eSeed * 53.0, vEnvLocal.z * 2.0)));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72,
                runnel * eUp * envClose * 0.45);
              float bolt = step(0.93, envHash(floor(vec2(vEnvLocal.x, vEnvLocal.z) * 9.0) + eSeed * 59.0));
              diffuseColor.rgb *= 1.0 - 0.3 * bolt * eUp * envClose;
            } else if (k > 23.5 && k < 24.5) {
              // Satellite dish: radial ribs + rim shading.
              float rib = 0.5 + 0.5 * sin(atan(vEnvLocal.x, vEnvLocal.z + 0.001) * 9.0);
              diffuseColor.rgb *= 1.0 + (rib - 0.5) * 0.14 * envClose;
            } else if (k > 24.5) {
              // Solar water heater: collector cell lines + tank bands.
              float lines = smoothstep(0.75, 0.95, fract(eWall.x / 0.14));
              diffuseColor.rgb *= 1.0 - lines * 0.15 * envClose * envCellAA(vec2(eWall.x / 0.14, 0.0));
            }
          }
          // ROUND 137 roller shutters by time of day (kind 11,
          // front face): NOT distance-faded like the close-up pass
          // above — an open bazaar must read open from the air too.
          // Below the rolled curtain: dark shop interior (generic
          // shelf silhouettes + counter, never goods/text), jamb
          // shadow at the guide rails, warm interior glow toward
          // evening; the bottom bar rides at the open line and the
          // curtain above it compresses into the drum. Closed
          // (night) is byte-identical to the static panel.
          if (vEnvKind > 10.5 && vEnvKind < 11.5 && vEnvLocal.z > 0.45) {
            float open137 = envShutterOpen(uShopHour, vEnvSeed);
            if (open137 > 0.003) {
              vec2 sUv = vec2(vEnvLocal.x + 0.5, vEnvLocal.y);
              float inside = 1.0 - smoothstep(open137 - 0.004, open137 + 0.004, sUv.y);
              float rows137 = 2.0 + floor(vEnvSeed * 3.0);
              float shelfY137 = fract(sUv.y * rows137);
              float shelfLine137 = 1.0 - smoothstep(0.0, 0.07, min(shelfY137, 1.0 - shelfY137));
              float blockH137 = envHash(vec2(floor(sUv.x * 5.0), floor(sUv.y * rows137)) + vEnvSeed * 31.0);
              float block137 = step(0.35, blockH137) * step(shelfY137, 0.25 + 0.55 * blockH137)
                * step(0.12, fract(sUv.x * 5.0)) * step(fract(sUv.x * 5.0), 0.88);
              vec3 interior137 = mix(vec3(0.07, 0.06, 0.055), vec3(0.20, 0.17, 0.13), sUv.y);
              interior137 *= 1.0 - 0.45 * block137 - 0.3 * shelfLine137;
              // Counter band across the lower front, worn top edge.
              float counter137 = 1.0 - smoothstep(0.26, 0.30, sUv.y);
              interior137 = mix(interior137, vec3(0.13, 0.10, 0.08), counter137 * 0.8);
              interior137 *= 1.0 + 0.35 * (1.0 - smoothstep(0.0, 0.02, abs(sUv.y - 0.30)));
              // Warm shop light toward evening while still open.
              float glow137 = smoothstep(16.5, 19.0, uShopHour)
                * (1.0 - smoothstep(21.5, 23.0, uShopHour));
              interior137 = mix(interior137, vec3(0.42, 0.28, 0.14)
                * (0.75 + 0.45 * sUv.y), glow137 * 0.55);
              // Guide-rail jambs + shadow under the bottom bar.
              float jamb137 = 1.0 - smoothstep(0.0, 0.045, min(sUv.x, 1.0 - sUv.x));
              interior137 *= 1.0 - 0.55 * jamb137;
              interior137 *= 1.0 - 0.4 * smoothstep(open137 - 0.16, open137, sUv.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, interior137, inside);
              // Bottom bar at the open line, centre hasp.
              float bar137 = 1.0 - smoothstep(0.028, 0.042, abs(sUv.y - open137));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.16, 0.17), bar137 * 0.9);
              float hasp137 = (1.0 - smoothstep(0.02, 0.045, abs(vEnvLocal.x)))
                * (1.0 - smoothstep(0.0, 0.05, abs(sUv.y - open137)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.10, 0.10), hasp137 * 0.85);
              // Rolled drum: compressed slat bands just above the bar.
              float drum137 = smoothstep(open137, open137 + 0.02, sUv.y)
                * (1.0 - smoothstep(open137 + 0.07, open137 + 0.13, sUv.y));
              float drumSlat137 = 0.5 + 0.5 * sin(sUv.y * 340.0);
              diffuseColor.rgb *= 1.0 - drum137 * (0.18 + 0.22 * drumSlat137)
                * envCellAA(vec2(sUv.y * 54.0, 0.0));
            }
          }
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|envDetailR137-${variant}`;
  mat.needsUpdate = true;
}
