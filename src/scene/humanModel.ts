import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import { CHARACTER_MODELS, type CharacterModel } from './characterModels';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GestureKind, NepaliArchetype } from './nepaliCast';
import { CLOSE_UP_ARCHETYPE, closeUpPose, strideTimeScale } from './closeUpCharacter';
export { CHARACTER_MODELS, type CharacterModel } from './characterModels';

/**
 * Real rigged humans (Path B, 2026-11-29): Quaternius
 * Ultimate Animated Character Pack (CC0 — see
 * docs/humans/ASSET-LICENCE.md). Six everyday characters
 * (casual, businessman, hoodie, farmer, worker, adventurer)
 * sharing one 62-bone skeleton and one 24-clip set; each
 * GLB embeds its own copy of the clips (Idle / Walk / Run
 * used here). Second wave (same day): woman-casual and
 * woman-dress from the older 31-bone Quaternius family
 * (Female_-prefixed clips, normalised at load) and Anne
 * (58 bones, triple-prefixed clip names ending in plain
 * Idle/Walk/Run). Native heights differ wildly per family
 * (the women export oversized); createCharacterBody scales
 * every body from its measured bind-pose height, so no
 * per-model scale constant exists. Bodies are SkeletonUtils clones of a loaded
 * template, driven by an AnimationMixer whose clip weights
 * cross-fade by ACTUAL speed: idle below a stroll, walk
 * through the middle, run at the top.
 *
 * Models face +Z natively; the wrapper turns them PI so a
 * body's forward is -Z, the rig convention the rest of the
 * scene (Explore, PeopleManager) already uses.
 */

export type ClothingPart = 'top' | 'trousers';
export interface ClothingTint {
  top?: string | null;
  trousers?: string | null;
}

/**
 * REALISM ROUND 3: fine woven-cloth breakup for the rigged cast's
 * clothing materials (the instanced pedestrians got stripes/checks in
 * Quality Round 2; the GLTF cast kept flat texture colour). A subtle
 * UV-space weave multiplies the diffuse after the map, faded out when
 * sub-pixel so distant figures never sparkle. Only applied to cloned
 * clothing materials that carry a map (vMapUv exists); skin/hair are
 * never touched. UV scale varies per model, so the effect is kept
 * very subtle (±7%) — cloth feel at close range, invisible from afar.
 */
export function patchClothWeave(mat: THREE.MeshStandardMaterial): void {
  if (!mat.map || mat.userData.clothWeave) return;
  mat.userData.clothWeave = true;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      #ifdef USE_MAP
      {
        vec2 wv = vMapUv * 140.0;
        float weave = mod(floor(wv.x) + floor(wv.y), 2.0);
        float wFw = max(fwidth(wv.x), fwidth(wv.y));
        diffuseColor.rgb *= 1.0 - clamp(1.0 - wFw * 1.2, 0.0, 1.0) * 0.07 * weave;
      }
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'cast-cloth-weave';
}

/**
 * PEOPLE REALISM ROUND: soft skin response for the rigged cast. Wrap
 * lighting (direct light wraps 0.35 around the terminator) plus a
 * matte roughness floor, so skin reads as skin instead of hard
 * plastic under the sun. Applied to per-body skin material clones
 * only; guarded — a no-op if the three lighting chunk differs.
 */
export function patchSkinSoft(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.skinSoft) return;
  mat.userData.skinSoft = true;
  const DOTNL = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    if (shader.fragmentShader.includes(DOTNL)) {
      shader.fragmentShader = shader.fragmentShader.replace(DOTNL, 'float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );');
    }
  };
  mat.customProgramCacheKey = () => 'cast-skin-wrap';
  mat.roughness = Math.max(mat.roughness, 0.6);
}

interface Template {
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  height: number; // native units, measured in bind pose
  /** Clothing classification by material name, from each
   * material's median vertex height in bind pose: leg band
   * -> trousers, torso band -> top. Skin, hair, eyes and
   * footwear are never classified, so tints only ever dye
   * clothing. One-piece outfits (overalls) land in a single
   * band and dye as one piece. */
  partByMaterial: Map<string, ClothingPart>;
  /** Detail Round 4: material names that are skin / hair, so
   * a body can take a per-person skin tone and hair colour.
   * Empty for texture-atlas models (Anne) whose skin and
   * hair are painted into one atlas material. */
  skinMaterials: Set<string>;
  hairMaterials: Set<string>;
}

const NON_CLOTHING = /skin|hair|eye|brow|moustache|beard|teeth|tongue/i;
const SKIN_MATERIAL = /skin/i;
const HAIR_MATERIAL = /hair|moustache/i;

export function classifyParts(scene: THREE.Group, height: number): { parts: Map<string, ClothingPart>; skin: Set<string>; hair: Set<string> } {
  scene.updateMatrixWorld(true);
  const parts = new Map<string, ClothingPart>();
  const skin = new Set<string>();
  const hair = new Set<string>();
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const ys: number[] = [];
    for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); ys.push(v.y); }
    ys.sort((a, b) => a - b);
    const band = ys[Math.floor(ys.length / 2)] / height;
    for (const mat of materials) {
      if (!mat) continue;
      // Detail Round 4: record skin/hair material names for the
      // per-body tone/colour setters; they stay unclassified as
      // clothing exactly as before.
      if (SKIN_MATERIAL.test(mat.name)) skin.add(mat.name);
      else if (HAIR_MATERIAL.test(mat.name)) hair.add(mat.name);
      if (parts.has(mat.name) || NON_CLOTHING.test(mat.name)) continue;
      if (band >= 0.16 && band < 0.54) parts.set(mat.name, 'trousers');
      else if (band >= 0.54) parts.set(mat.name, 'top');
    }
  });
  return { parts, skin, hair };
}

const templates = new Map<CharacterModel, Template>();
let loadPromise: Promise<void> | null = null;

export function loadCharacters(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const loader = new GLTFLoader();
      // The shipped GLBs are Meshopt-compressed (EXT_meshopt_compression).
      loader.setMeshoptDecoder(MeshoptDecoder);
      await Promise.all(CHARACTER_MODELS.map(async (name) => {
        const gltf = await loader.loadAsync(new URL(`models/${name}.glb`, APP_ROOT).href);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const clips = new Map<string, THREE.AnimationClip>();
        // Clip keys are the segment after the last '|' (the
        // armature prefix). The second-wave women (older
        // 31-bone family) name theirs Female_Idle/Walk/Run —
        // strip the Female_ prefix so every model answers to
        // the same Idle/Walk/Run keys. Anne's names are
        // triple-prefixed but end in plain Idle/Walk/Run.
        for (const clip of gltf.animations) clips.set(clip.name.split('|').pop()!.replace(/^Female_/, ''), clip);
        const height = box.max.y - box.min.y;
        const classified = classifyParts(gltf.scene as THREE.Group, height);
        templates.set(name, { scene: gltf.scene as THREE.Group, clips, height, partByMaterial: classified.parts, skinMaterials: classified.skin, hairMaterials: classified.hair });
      }));
    })().catch((error: unknown) => {
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

export function charactersReady(): boolean {
  return templates.size === CHARACTER_MODELS.length;
}

export interface CharacterBody {
  root: THREE.Group;
  /** Advance the animation: dt seconds, current ground speed in m/s.
   *  Animation Round 2: optional head-lead yaw (radians) applied to the
   *  head bone after the mixer, so walkers look into their turns. */
  update: (dt: number, speed: number, headYaw?: number, gesture?: GestureKind) => void;
  /** Dye one clothing part, or pass null to restore its
   * original colour. Only this body's own cloned materials
   * change; the template and other bodies are untouched. */
  setTint: (part: ClothingPart, colour: string | null) => void;
  /** Detail Round 4: multiply this body's skin materials by
   * a warm tone (e.g. '#dcb184' darkens/warms the model's
   * own skin colour). No-op on atlas models (Anne). */
  setSkinTone: (mul: string) => void;
  /** Detail Round 4: set this body's hair colour (black /
   * brown / grey for older reads). No-op on atlas models. */
  setHairColour: (colour: string) => void;
  /** Detail Round 4: advance the animation clock once by
   * `seconds` so a crowd does not walk in lock-step. */
  setPhase: (seconds: number) => void;
  /** Realism Completion: seated pose (bench sitting). Additive
   * thigh/shin rotations after the mixer + a hip drop to seat
   * height; the Idle clip keeps breathing/sway. No-op-safe when
   * the rig's leg bones cannot be found by name. */
  setSeated: (on: boolean) => void;
  dispose: () => void;
}


/**
 * OVERHAUL PHASE 2: archetype clothing cues for the rigged cast,
 * merged into at most one mesh per body anchor (head / chest /
 * hips / wrist) with vertex colours — Dhaka topi + vest, kurta
 * flare, school uniform skirt + tie, shawl drape, police cap +
 * badge (no insignia/text invented), backpack, apron, hood,
 * bun/ponytail, shopping bag and phone. Parametric dressing
 * from FUry's Nepali character sheet; the meshes ride the real
 * bones (positions re-anchored every update), so they walk,
 * sit and turn with the body instead of floating.
 */
export type AccessoryAnchor = 'head' | 'chest' | 'hips' | 'wristR' | 'wristL';
export interface ArchetypeAccessory {
  mesh: THREE.Mesh; anchor: AccessoryAnchor; offset: THREE.Vector3;
  /** Stage 4 close-up pass: orient by the anchor bone's rotation
   * delta from bind pose, so detail authored in bind space stays
   * registered with the skinned body (face/hands/cuffs). */
  followBone?: boolean;
}

function coloured(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const aBox = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rx = 0, rz = 0) =>
  coloured(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).translate(x, y, z), hex);
const aCyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, hex: string, seg = 10) =>
  coloured(new THREE.CylinderGeometry(rt, rb, h, seg, 1, true).translate(x, y, z), hex);
const aBall = (r: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.SphereGeometry(r, 8, 6).translate(x, y, z), hex);
const aEllipsoid = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, sz).translate(x, y, z), hex);
const aRing = (r: number, h: number, zScale: number, x: number, y: number, z: number, hex: string, seg = 12) =>
  coloured(new THREE.CylinderGeometry(r, r, h, seg, 1, true).scale(1, 1, zScale).translate(x, y, z), hex);
const darken = (hex: string, f: number) => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;

export function buildArchetypeAccessories(
  a: NepaliArchetype,
  top: string,
  bottom: string,
  height: number,
): ArchetypeAccessory[] {
  const k = height / 1.7;
  const byAnchor = new Map<AccessoryAnchor, THREE.BufferGeometry[]>();
  const add = (anchor: AccessoryAnchor, geo: THREE.BufferGeometry) => {
    const list = byAnchor.get(anchor) ?? [];
    list.push(geo);
    byAnchor.set(anchor, list);
  };
  const hairHex = a.age === 'older' ? '#b8b2a6' : '#1c1410';
  // Hair reads (the GLTF hair itself is restyled by colour only).
  if (a.hair === 'bun' || a.hair === 'greyBun') add('head', aBall(0.055 * k, 0, 0.15 * k, 0.105 * k, hairHex));
  if (a.hair === 'ponytail') add('head', aBox(0.07 * k, 0.30 * k, 0.055 * k, 0, -0.01 * k, 0.125 * k, hairHex, 0.18));
  switch (a.accessory) {
    case 'hood': {
      add('head', aBox(0.24 * k, 0.20 * k, 0.07 * k, 0, -0.03 * k, 0.13 * k, top, 0.25));
      add('chest', aBox(0.20 * k, 0.16 * k, 0.03 * k, 0, -0.34 * k, -0.155 * k, top)); // kangaroo pocket
      // AAA STAGE 4 / A2 (round 66): close-up detail for the one
      // chosen archetype only (see closeUpCharacter.ts), authored
      // in bind-pose root space from the measured hoodie rig
      // (head bone at eye dy +0.12, brow dy +0.14, nose front
      // dz -0.08; wrist-to-fingertip 0.21 m) and merged into the
      // same per-anchor meshes — head/chest gain detail with no
      // new mesh; the two wrist anchors are new merged meshes
      // (cuffs + hands) on this archetype's bodies only.
      if (a.id === CLOSE_UP_ARCHETYPE) {
        const skin = '#a97a55', lip = '#8a5548', hair = '#17120e';
        const stitch = '#e8e2d4', metal = '#9aa3ad', darkTop = darken(top, 0.72);
        // Face: nose bridge/tip/base, lips, ears, brow ridge and
        // eyelid crease over the rig's own eyes/brows, hair
        // fringe/side panels/sideburns shaping the hairline.
        add('head', aBox(0.018 * k, 0.055 * k, 0.02 * k, 0, 0.105 * k, -0.066 * k, skin, 0.3));
        add('head', aBall(0.016 * k, 0, 0.082 * k, -0.072 * k, skin));
        add('head', aBox(0.034 * k, 0.012 * k, 0.016 * k, 0, 0.072 * k, -0.066 * k, skin));
        add('head', aBox(0.042 * k, 0.011 * k, 0.012 * k, 0, 0.045 * k, -0.064 * k, lip));
        add('head', aBox(0.032 * k, 0.009 * k, 0.01 * k, 0, 0.035 * k, -0.062 * k, lip));
        for (const sx of [-1, 1]) {
          add('head', aEllipsoid(0.02 * k, 0.45, 1, 0.7, sx * 0.092 * k, 0.11 * k, -0.005 * k, skin)); // ear
          add('head', aBox(0.038 * k, 0.008 * k, 0.01 * k, sx * 0.032 * k, 0.15 * k, -0.06 * k, hair, 0, -sx * 0.12)); // brow ridge
          add('head', aBox(0.034 * k, 0.006 * k, 0.008 * k, sx * 0.032 * k, 0.133 * k, -0.063 * k, skin)); // eyelid crease
          add('head', aBox(0.03 * k, 0.15 * k, 0.1 * k, sx * 0.09 * k, 0.165 * k, 0.012 * k, hair)); // hair side panel
          add('head', aBox(0.014 * k, 0.05 * k, 0.02 * k, sx * 0.09 * k, 0.105 * k, -0.035 * k, hair)); // sideburn
        }
        add('head', aBox(0.15 * k, 0.045 * k, 0.03 * k, 0, 0.2 * k, -0.058 * k, hair, -0.35)); // fringe
        // Clothing: ribbed collar, zip tape/teeth/pull,
        // drawstrings with aglets, shoulder + side seams, hem
        // band, kangaroo-pocket stitching.
        add('chest', aRing(0.088 * k, 0.05 * k, 0.82, 0, 0.115 * k, -0.01 * k, darkTop));
        add('chest', aBox(0.024 * k, 0.32 * k, 0.012 * k, 0, -0.1 * k, -0.136 * k, darkTop));
        add('chest', aBox(0.009 * k, 0.32 * k, 0.014 * k, 0, -0.1 * k, -0.14 * k, metal));
        add('chest', aBox(0.016 * k, 0.038 * k, 0.008 * k, 0, 0.03 * k, -0.148 * k, metal, 0.2));
        for (const sx of [-1, 1]) {
          add('chest', aBox(0.012 * k, 0.17 * k, 0.012 * k, sx * 0.042 * k, -0.015 * k, -0.146 * k, stitch, 0, -sx * 0.08)); // drawstring
          add('chest', aBall(0.011 * k, sx * 0.049 * k, -0.105 * k, -0.146 * k, metal)); // aglet
          add('chest', aBox(0.014 * k, 0.02 * k, 0.22 * k, sx * 0.155 * k, 0.075 * k, -0.01 * k, darkTop, 0, sx * 0.45)); // shoulder seam
          add('chest', aBox(0.01 * k, 0.36 * k, 0.01 * k, sx * 0.185 * k, -0.18 * k, -0.02 * k, darkTop)); // side seam
          add('chest', aBox(0.008 * k, 0.15 * k, 0.006 * k, sx * 0.096 * k, -0.34 * k, -0.172 * k, stitch)); // pocket stitch side
        }
        add('chest', aRing(0.205 * k, 0.065 * k, 0.66, 0, -0.43 * k, 0, darkTop));
        add('chest', aBox(0.2 * k, 0.008 * k, 0.006 * k, 0, -0.268 * k, -0.172 * k, stitch));
        add('chest', aBox(0.2 * k, 0.008 * k, 0.006 * k, 0, -0.412 * k, -0.172 * k, stitch));
        // Hands + cuffs, per wrist: ribbed cuff with stitch
        // ring, palm mound, four knuckles and fingernails at
        // measured bind-pose finger spacing (index front to
        // pinky back in root space).
        const fingerDz = [-0.023, 0.002, 0.027, 0.047];
        for (const [anchor, sx] of [['wristL', -1], ['wristR', 1]] as const) {
          add(anchor, aRing(0.05 * k, 0.075 * k, 0.9, 0, 0.025 * k, 0, top));
          add(anchor, aRing(0.052 * k, 0.02 * k, 0.9, 0, 0.055 * k, 0, darkTop));
          add(anchor, aRing(0.051 * k, 0.008 * k, 0.9, 0, -0.008 * k, 0, stitch));
          add(anchor, aEllipsoid(0.028 * k, 0.7, 1.35, 0.95, sx * 0.012 * k, -0.075 * k, -0.028 * k, skin)); // palm mound
          for (const dz of fingerDz) {
            add(anchor, aBall(0.0135 * k, sx * 0.018 * k, -0.138 * k, dz * k, skin)); // knuckle
            add(anchor, aBox(0.005 * k, 0.02 * k, 0.015 * k, sx * 0.03 * k, -0.188 * k, dz * k, '#d9bda6')); // fingernail
          }
        }
      }
      break;
    }
    case 'kurta':
      add('hips', aCyl(0.185 * k, 0.27 * k, 0.52 * k, 0, -0.20 * k, 0, top, 12));
      add('chest', aBox(0.05 * k, 0.34 * k, 0.02 * k, 0, -0.10 * k, -0.16 * k, '#e8c476')); // embroidered placket
      add('wristR', aBox(0.20 * k, 0.26 * k, 0.09 * k, 0.03 * k, -0.24 * k, 0, '#7c4a2d')); // shopping bag
      break;
    case 'backpack':
      add('chest', aBox(0.30 * k, 0.42 * k, 0.16 * k, 0, -0.06 * k, 0.21 * k, '#334155'));
      add('chest', aBox(0.24 * k, 0.18 * k, 0.05 * k, 0, -0.16 * k, 0.30 * k, '#b45309'));
      break;
    case 'uniform':
      add('hips', aCyl(0.175 * k, 0.26 * k, 0.36 * k, 0, -0.14 * k, 0, bottom, 12));
      add('chest', aBox(0.055 * k, 0.30 * k, 0.02 * k, 0, -0.13 * k, -0.16 * k, '#1d4e89', 0.06)); // tie
      add('chest', aBox(0.28 * k, 0.40 * k, 0.15 * k, 0, -0.06 * k, 0.20 * k, '#7c2d3e')); // school bag
      break;
    case 'topiVest': {
      // Dhaka topi: patterned band + crown (colours only, no text).
      add('head', aCyl(0.105 * k, 0.115 * k, 0.075 * k, 0, 0.175 * k, 0, '#9a3b4f', 12));
      add('head', aCyl(0.085 * k, 0.105 * k, 0.06 * k, 0, 0.235 * k, 0, '#c46a7d', 12));
      add('chest', aBox(0.13 * k, 0.46 * k, 0.03 * k, -0.115 * k, -0.10 * k, -0.145 * k, '#4a4038'));
      add('chest', aBox(0.13 * k, 0.46 * k, 0.03 * k, 0.115 * k, -0.10 * k, -0.145 * k, '#4a4038'));
      add('chest', aBox(0.36 * k, 0.46 * k, 0.03 * k, 0, -0.10 * k, 0.145 * k, '#4a4038'));
      break;
    }
    case 'shawl': {
      const drape = aBox(0.42 * k, 0.52 * k, 0.035 * k, 0.03 * k, -0.14 * k, -0.15 * k, '#6d213c', 0, 0.22);
      add('chest', drape);
      add('chest', aBox(0.40 * k, 0.10 * k, 0.30 * k, 0, 0.10 * k, 0, '#7f1d3a')); // over the shoulders
      add('hips', aCyl(0.19 * k, 0.27 * k, 0.46 * k, 0, -0.20 * k, 0, bottom, 12)); // patterned skirt read
      add('wristR', aBox(0.18 * k, 0.24 * k, 0.08 * k, 0.03 * k, -0.23 * k, 0, '#8a6d3b'));
      break;
    }
    case 'jersey':
      add('chest', aBox(0.38 * k, 0.09 * k, 0.30 * k, 0, -0.02 * k, 0, '#f8fafc')); // chest band
      add('chest', aBox(0.38 * k, 0.05 * k, 0.30 * k, 0, -0.30 * k, 0, '#f8fafc'));
      break;
    case 'dress':
      add('hips', aCyl(0.17 * k, 0.28 * k, 0.42 * k, 0, -0.17 * k, 0, top, 12));
      add('chest', aBox(0.30 * k, 0.06 * k, 0.26 * k, 0, -0.28 * k, 0, '#fff7ed')); // sash
      break;
    case 'police':
      add('head', aCyl(0.115 * k, 0.12 * k, 0.07 * k, 0, 0.17 * k, 0, '#142f57', 12));
      add('head', aBox(0.20 * k, 0.02 * k, 0.11 * k, 0, 0.135 * k, -0.14 * k, '#0f2444')); // cap brim
      add('chest', aBox(0.07 * k, 0.09 * k, 0.02 * k, -0.11 * k, 0.02 * k, -0.16 * k, '#c9a227')); // plain badge, no insignia
      add('hips', aBox(0.36 * k, 0.07 * k, 0.28 * k, 0, 0.02 * k, 0, '#1c1917')); // belt
      break;
    case 'apron':
      add('chest', aBox(0.34 * k, 0.58 * k, 0.03 * k, 0, -0.28 * k, -0.16 * k, '#d6cdb8'));
      add('chest', aBox(0.20 * k, 0.14 * k, 0.035 * k, 0, -0.42 * k, -0.165 * k, '#b8ab8f')); // apron pocket
      break;
    case 'phone':
      add('wristR', aBox(0.075 * k, 0.15 * k, 0.018 * k, 0, -0.06 * k, -0.03 * k, '#111827', -0.5));
      break;
    case 'none':
      add('wristR', aBox(0.19 * k, 0.25 * k, 0.09 * k, 0.03 * k, -0.24 * k, 0, '#5b4a36')); // work bag
      break;
  }
  const out: ArchetypeAccessory[] = [];
  for (const [anchor, parts] of byAnchor) {
    const geo = mergeGeometries(parts)!;
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }));
    mesh.name = `cast-${a.id}-${anchor}`;
    mesh.castShadow = true;
    out.push({ mesh, anchor, offset: new THREE.Vector3(), followBone: a.id === CLOSE_UP_ARCHETYPE });
  }
  return out;
}

/** Hip drop (m, root space) from standing to a ~0.46 m bench seat. */
export const SEAT_DROP = 0.45;

/**
 * Realism Completion: locate thigh/shin bones across the three rig
 * families by name (Mixamo "LeftUpLeg"/"LeftLeg", Quaternius
 * "UpperLeg"/"LowerLeg", Anne triple-prefixed). Pure — testable
 * with a fake bone tree.
 */
export function findLegBones(root: THREE.Object3D): { thighs: THREE.Bone[]; shins: THREE.Bone[] } {
  const thighs: THREE.Bone[] = [];
  const shins: THREE.Bone[] = [];
  root.traverse((o) => {
    const b = o as THREE.Bone;
    if (!b.isBone || /end/i.test(b.name)) return;
    if (/upleg|upperleg|thigh/i.test(b.name)) thighs.push(b);
    else if (/lowerleg|shin|calf/i.test(b.name) || (/leg/i.test(b.name) && !/foot|toe/i.test(b.name))) shins.push(b);
  });
  return { thighs, shins };
}

// Nominal ground speeds the clips were authored at, in world
// metres after scaling. Measured from the clips themselves
// (foot-bone swing range over a cycle, casual at 1.75 m):
// Walk swings 0.845 m in 1.33 s -> ~1.27 m/s; Run swings
// 0.968 m in 0.79 s -> ~3.1 m/s allowing for the flight phase.
const WALK_NOMINAL = 1.27;
const RUN_NOMINAL = 3.1;

export function createCharacterBody(model: CharacterModel, targetHeight: number, tint: ClothingTint = {}, archetype?: NepaliArchetype): CharacterBody {
  const tpl = templates.get(model);
  if (!tpl) throw new Error(`character template not loaded: ${model}`);
  const root = new THREE.Group();
  const inner = skeletonClone(tpl.scene) as THREE.Group;
  inner.rotation.y = Math.PI;
  inner.scale.setScalar(targetHeight / tpl.height);
  // Animation Round 2: the head bone (for look-into-the-turn yaw). Bone
  // names differ per rig family (Mixamo "mixamorig:Head", Quaternius
  // "Head", Anne triple-prefixed) — match any bone whose name contains
  // "head" but is not an end-effector. Null-safe: no bone, no head turn.
  let headBone: THREE.Bone | null = null;
  inner.traverse((o) => {
    if (!headBone && (o as THREE.Bone).isBone && /head/i.test(o.name) && !/end/i.test(o.name)) headBone = o as THREE.Bone;
  });
  // Realism Completion: leg bones for the seated pose (additive
  // rotations after the mixer, same pattern as the head yaw).
  const legBones = findLegBones(inner);
  // OVERHAUL PHASE 2: anchor + gesture bones (names are consistent
  // across the three rig families: Head/Chest/Torso/Hips/UpperArm/
  // LowerArm/Wrist/Palm with .L/.R suffixes).
  const boneNamed = (re: RegExp): THREE.Bone | null => {
    let found: THREE.Bone | null = null;
    inner.traverse((o) => {
      if (!found && (o as THREE.Bone).isBone && re.test(o.name) && !/end/i.test(o.name)) found = o as THREE.Bone;
    });
    return found;
  };
  const chestBone = boneNamed(/^(chest|torso)$/i) ?? boneNamed(/chest|torso/i);
  const hipsBone = boneNamed(/^hips$/i) ?? boneNamed(/hips|pelvis/i);
  // Round 66 shared-infra fix: GLTFLoader strips the dot from
  // bone names (UpperArm.L loads as UpperArmL), so the original
  // /upperarm\.l$/ patterns never matched and arm gestures plus
  // wrist-anchored accessories silently never fired. The dot is
  // optional now; this restores the intended Phase 2 behaviour
  // for every archetype (recorded in AAA-STAGE4-CHARACTER-QC).
  const upperArmL = boneNamed(/upperarm\.?l$/i), upperArmR = boneNamed(/upperarm\.?r$/i);
  const lowerArmL = boneNamed(/lowerarm\.?l$/i), lowerArmR = boneNamed(/lowerarm\.?r$/i);
  const wristL = boneNamed(/(wrist|palm)\.?l$/i);
  const wristR = boneNamed(/(wrist|palm)\.?r$/i);
  const lowerLegL = boneNamed(/lowerleg\.?l$/i), lowerLegR = boneNamed(/lowerleg\.?r$/i);
  const footL = boneNamed(/foot\.?l$/i), footR = boneNamed(/foot\.?r$/i);
  const anchorBones: Record<AccessoryAnchor, THREE.Bone | null> = {
    head: headBone, chest: chestBone, hips: hipsBone, wristR, wristL,
  };
  const closeUp = archetype?.id === CLOSE_UP_ARCHETYPE;
  const accessories = archetype
    ? buildArchetypeAccessories(archetype, tint.top ?? archetype.tops[0], tint.trousers ?? archetype.bottoms[0], targetHeight)
    : [];
  let gesturePhase = 0;
  let seated = false;
  let greetClock: number | null = null;
  // Stage 4: bind-pose world quaternions of the followBone
  // anchors, captured before the mixer first poses the body.
  const bindQuats = new Map<AccessoryAnchor, THREE.Quaternion>();
  // Clone materials per body so clothing tints never leak
  // into the template or the other bodies sharing it.
  const partMaterials: Record<ClothingPart, { material: THREE.MeshStandardMaterial; original: THREE.Color }[]> = { top: [], trousers: [] };
  // Detail Round 4: this body's own skin/hair material clones,
  // for the per-person tone/colour setters below.
  const skinEntries: { material: THREE.MeshStandardMaterial; original: THREE.Color }[] = [];
  const hairEntries: { material: THREE.MeshStandardMaterial; original: THREE.Color }[] = [];
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const cloneMaterial = (mat: THREE.Material) => {
      const cloned = mat.clone() as THREE.MeshStandardMaterial;
      const part = tpl.partByMaterial.get(mat.name);
      // REALISM ROUND 3: woven-cloth breakup on clothing clones only.
      if (part) patchClothWeave(cloned);
      if (part) partMaterials[part].push({ material: cloned, original: cloned.color.clone() });
      // PEOPLE REALISM ROUND: wrap-lit skin on the cast's skin clones.
      if (tpl.skinMaterials.has(mat.name)) { patchSkinSoft(cloned); skinEntries.push({ material: cloned, original: cloned.color.clone() }); }
      if (tpl.hairMaterials.has(mat.name)) hairEntries.push({ material: cloned, original: cloned.color.clone() });
      // Stage 4 material pass (close-up archetype only): the
      // template ships metallic 0.4 / roughness 0.42 on every
      // material, which reads as plastic at inspection range.
      // Cloth, skin, hair and eyes go matte non-metal; the
      // two-tone footwear keeps a slight sheen on the sole.
      if (closeUp) {
        cloned.metalness = 0;
        if (/feet/i.test(mesh.name)) cloned.roughness = /white/i.test(mat.name) ? 0.55 : 0.78;
        else if (part) cloned.roughness = Math.max(cloned.roughness, 0.85);
        else if (tpl.skinMaterials.has(mat.name)) cloned.roughness = Math.max(cloned.roughness, 0.62);
        else if (tpl.hairMaterials.has(mat.name) || /eye|brow/i.test(mat.name)) cloned.roughness = Math.max(cloned.roughness, 0.7);
      }
      return cloned;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
  });
  root.add(inner);
  for (const acc of accessories) root.add(acc.mesh);
  if (closeUp) {
    inner.updateWorldMatrix(true, true);
    for (const acc of accessories) {
      const bone = anchorBones[acc.anchor];
      if (acc.followBone && bone && !bindQuats.has(acc.anchor)) {
        bindQuats.set(acc.anchor, bone.getWorldQuaternion(new THREE.Quaternion()));
      }
    }
  }
  const setTint = (part: ClothingPart, colour: string | null) => {
    for (const entry of partMaterials[part]) {
      if (colour) entry.material.color.set(colour);
      else entry.material.color.copy(entry.original);
    }
  };
  const setSkinTone = (mul: string) => {
    const m = new THREE.Color(mul);
    for (const entry of skinEntries) entry.material.color.copy(entry.original).multiply(m);
  };
  const setHairColour = (colour: string) => {
    for (const entry of hairEntries) entry.material.color.set(colour);
  };
  if (tint.top) setTint('top', tint.top);
  if (tint.trousers) setTint('trousers', tint.trousers);

  const mixer = new THREE.AnimationMixer(inner);
  const action = (name: string) => {
    const clip = tpl.clips.get(name);
    if (!clip) return null;
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(0);
    return a;
  };
  const idle = action('Idle');
  const walk = action('Walk');
  const run = action('Run');
  idle?.setEffectiveWeight(1);

  return {
    root,
    setTint,
    setSkinTone,
    setHairColour,
    setPhase(seconds: number) {
      // Advance every playing clip's clock once; weights are
      // untouched, so the body simply starts mid-stride.
      gesturePhase += seconds;
      mixer.update(seconds);
    },
    update(dt: number, speed: number, headYaw = 0, gesture: GestureKind = 'none') {
      const moving = speed > 0.12;
      const runW = THREE.MathUtils.clamp((speed - 3.0) / 1.2, 0, 1);
      const targets: [THREE.AnimationAction | null, number][] = [
        [idle, moving ? 0 : 1],
        [walk, moving ? 1 - runW : 0],
        [run, moving ? runW : 0],
      ];
      for (const [a, w] of targets) {
        if (a) a.setEffectiveWeight(THREE.MathUtils.damp(a.getEffectiveWeight(), w, 8, dt));
      }
      // Animation Round 1: lower clamp 0.5 → 0.35 so the clip still matches
      // the ground during slow turn-creep (feet plant instead of skating).
      if (walk && walk.getEffectiveWeight() > 0.01) {
        walk.timeScale = closeUp ? strideTimeScale(speed, WALK_NOMINAL, false)
          : THREE.MathUtils.clamp(speed / WALK_NOMINAL, 0.35, 2.2);
      }
      if (run && run.getEffectiveWeight() > 0.01) {
        run.timeScale = closeUp ? strideTimeScale(speed, RUN_NOMINAL, true)
          : THREE.MathUtils.clamp(speed / RUN_NOMINAL, 0.6, 2.0);
      }
      mixer.update(dt);
      // Animation Round 2: additive head yaw after the mixer (the mixer
      // rewrites the bone every frame, so this never accumulates).
      if (headBone && headYaw !== 0) headBone.rotateY(headYaw);
      // Realism Completion: seated pose — thighs forward to
      // horizontal, shins back down to vertical, hips dropped to
      // seat height. Additive after the mixer (rewritten every
      // frame, never accumulates); the Idle clip still breathes.
      if (seated) {
        for (const b of legBones.thighs) b.rotateX(-1.45);
        for (const b of legBones.shins) b.rotateX(1.45);
      }
      // OVERHAUL PHASE 2: elder stoop + everyday gestures, additive
      // after the mixer (rewritten every frame, never accumulates).
      // Arm forward is rotateX negative in the native +Z-facing rig.
      const t = performance.now() / 1000 + gesturePhase * 7;
      if (archetype?.age === 'older' && chestBone) chestBone.rotateX(0.13);
      // Stage 4 close-up pose layer (breathing / idle shift /
      // gait polish / enveloped greeting), additive after the
      // mixer like every other gesture here.
      if (closeUp) {
        greetClock = gesture === 'greet' ? (greetClock ?? 0) + dt : null;
        const dominant = (run?.getEffectiveWeight() ?? 0) > (walk?.getEffectiveWeight() ?? 0) ? run : walk;
        const clip = dominant?.getClip();
        const pose = closeUpPose({
          time: t, speed,
          phase: dominant && clip && clip.duration > 0 ? dominant.time / clip.duration : 0,
          greeting: greetClock,
        });
        chestBone?.rotateX(pose.chestPitch);
        chestBone?.rotateZ(pose.chestRoll);
        if (headBone) { headBone.rotateX(pose.headPitch); headBone.rotateY(pose.headYaw); }
        upperArmL?.rotateX(pose.shoulderL);
        upperArmR?.rotateX(pose.shoulderR);
        lowerArmL?.rotateX(pose.elbowL);
        lowerArmR?.rotateX(pose.elbowR);
        lowerLegL?.rotateX(pose.kneeL);
        lowerLegR?.rotateX(pose.kneeR);
        footL?.rotateX(pose.ankleL);
        footR?.rotateX(pose.ankleR);
      }
      if (gesture === 'talk') {
        upperArmR?.rotateX(-0.30 + Math.sin(t * 2.7) * 0.16);
        lowerArmR?.rotateX(-0.55 + Math.sin(t * 3.4 + 1) * 0.28);
        upperArmL?.rotateX(-0.12 + Math.sin(t * 2.1 + 2) * 0.08);
      } else if (gesture === 'phone') {
        upperArmR?.rotateX(-0.52);
        lowerArmR?.rotateX(-1.12 + Math.sin(t * 0.9) * 0.05);
        if (headBone) headBone.rotateX(0.20); // eyes down to the phone
      } else if (gesture === 'vendor') {
        upperArmR?.rotateX(-0.48 + Math.sin(t * 2.2) * 0.18);
        lowerArmR?.rotateX(-0.38 + Math.cos(t * 2.2) * 0.20);
        upperArmL?.rotateX(-0.34 + Math.cos(t * 1.9) * 0.12);
        lowerArmL?.rotateX(-0.42);
      } else if (gesture === 'greet' && !closeUp) {
        upperArmR?.rotateX(-2.55);
        lowerArmR?.rotateX(Math.sin(t * 7) * 0.45); // wave
      } else if (gesture === 'carry') {
        upperArmL?.rotateX(-0.16);
        lowerArmL?.rotateX(-0.72);
      }
      // Re-anchor archetype accessories on their bones. Positions
      // convert world -> root-local so root yaw/scale jitter and the
      // seated hip drop are all honoured; orientation stays in the
      // body frame (facing -Z), head pieces take the head yaw.
      if (accessories.length) {
        inner.updateWorldMatrix(true, true);
        root.updateWorldMatrix(true, false);
        const tmp = new THREE.Vector3();
        for (const acc of accessories) {
          const bone = anchorBones[acc.anchor];
          if (!bone) { acc.mesh.visible = false; continue; }
          bone.getWorldPosition(tmp);
          root.worldToLocal(tmp);
          acc.mesh.position.copy(tmp).add(acc.offset);
          const bind = acc.followBone ? bindQuats.get(acc.anchor) : undefined;
          if (bind) {
            // Orient by the bone's rotation delta from bind
            // pose, conjugated into root space — detail stays
            // registered with the skinned body through idle,
            // walk, run and the greeting wave.
            const delta = bone.getWorldQuaternion(new THREE.Quaternion()).multiply(bind.clone().invert());
            const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
            acc.mesh.quaternion.copy(rootQ.clone().invert().multiply(delta).multiply(rootQ));
          } else {
            acc.mesh.rotation.set(0, acc.anchor === 'head' ? headYaw : 0, 0);
          }
          acc.mesh.visible = true;
        }
      }
    },
    setSeated(on: boolean) {
      seated = on;
      inner.position.y = on ? -SEAT_DROP : 0;
    },
    dispose() {
      mixer.stopAllAction();
      for (const acc of accessories) {
        acc.mesh.geometry.dispose();
        (acc.mesh.material as THREE.Material).dispose();
      }
      root.removeFromParent();
    },
  };
}
