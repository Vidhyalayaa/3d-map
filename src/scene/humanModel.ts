import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import { CHARACTER_MODELS, type CharacterModel } from './characterModels';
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
  update: (dt: number, speed: number, headYaw?: number) => void;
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

export function createCharacterBody(model: CharacterModel, targetHeight: number, tint: ClothingTint = {}): CharacterBody {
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
  let seated = false;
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
      return cloned;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
  });
  root.add(inner);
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
      mixer.update(seconds);
    },
    update(dt: number, speed: number, headYaw = 0) {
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
      if (walk && walk.getEffectiveWeight() > 0.01) walk.timeScale = THREE.MathUtils.clamp(speed / WALK_NOMINAL, 0.35, 2.2);
      if (run && run.getEffectiveWeight() > 0.01) run.timeScale = THREE.MathUtils.clamp(speed / RUN_NOMINAL, 0.6, 2.0);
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
    },
    setSeated(on: boolean) {
      seated = on;
      inner.position.y = on ? -SEAT_DROP : 0;
    },
    dispose() {
      mixer.stopAllAction();
      root.removeFromParent();
    },
  };
}
