import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ensureVertexNormals } from './gltfSafety';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import type { CharacterBody } from './humanModel';
import { gaitParams, gaitPose, runWeight, type LegDims } from './pradipGait';
import { GAIT_DYNAMICS } from './closeUpCharacter';

/**
 * Pradip AOT player body (11 Dec 2026). The 35 MB Tripo scan of an
 * Attack on Titan scout had no skeleton, so it was broken into an
 * 11-bone rig (hips/spine/chest/neck/head + legs) offline in Blender
 * with zone-painted skin weights, and given Idle/Walk/Run clips.
 * The export is compressed with gltfpack + meshopt
 * (public/models/pradip-aot-rigged.glb, ~2 MB) and plays through an
 * AnimationMixer blended by ground speed, like the other characters.
 *
 * PRADIP GAIT (20 Dec 2026): the authored Walk/Run clips bend the knee
 * at the wrong time (straight-legged swing, foot scuffing forward) and
 * the run bobs like a walk, so walking and running are now procedural
 * (pradipGait.ts): planted feet that never slide, heel strike and
 * toe-off, a lifted swing, pelvis rotation and drop, torso
 * counter-rotation with a steady head, plus lean into acceleration and
 * bank into turns. The Idle clip is kept. The scan's arms are folded,
 * so there is no arm swing to add.
 */

const MODEL_URL = 'models/pradip-aot-rigged.glb';


interface PradipTemplate {
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  height: number;
  box: THREE.Box3;
  /** Leg lengths and ankle height in the rig's own units. */
  legs: LegDims;
  /** Hip joint height above the sole at bind (rig units). */
  hipRest: number;
}

/** Rig leg measurements from the bind pose (thigh = hip→knee). */
function measureLegs(scene: THREE.Object3D, box: THREE.Box3) {
  scene.updateMatrixWorld(true);
  const bone = (n: string) => scene.getObjectByName(n) as THREE.Bone | undefined;
  const thigh = bone('thighL'), shin = bone('shinL'), foot = bone('footL');
  const at = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  if (!thigh || !shin || !foot) return { legs: { thigh: 0.45, shin: 0.4, ankle: 0.1 }, hipRest: 0.95 };
  const hip = at(thigh), knee = at(shin), ankle = at(foot);
  return {
    legs: { thigh: hip.distanceTo(knee), shin: knee.distanceTo(ankle), ankle: ankle.y - box.min.y },
    hipRest: hip.y - box.min.y,
  };
}

let template: PradipTemplate | null = null;
let loadPromise: Promise<void> | null = null;
let loadFailed = false;

export function loadPradipCharacter(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL(MODEL_URL, APP_ROOT).href);
      ensureVertexNormals(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const clips = new Map<string, THREE.AnimationClip>();
      for (const clip of gltf.animations) clips.set(clip.name, clip);
      template = {
        scene: gltf.scene as THREE.Group,
        clips,
        height: Math.max(1e-6, box.max.y - box.min.y),
        box,
        ...measureLegs(gltf.scene, box),
      };
    })().catch((error: unknown) => {
      loadFailed = true;
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

export function pradipReady(): boolean {
  return template !== null;
}

export function pradipFailed(): boolean {
  return loadFailed;
}

export function createPradipBody(targetHeight = 1.75): CharacterBody {
  if (!template) throw new Error('pradip template not loaded');
  const root = new THREE.Group();
  root.name = 'player-pradip';
  const inner = skeletonClone(template.scene) as THREE.Group;
  const scale = targetHeight / template.height;
  inner.scale.setScalar(scale);
  inner.position.y = -template.box.min.y * scale;
  // The rig faces +X in Blender/glTF; the explorer walks towards -Z.
  inner.rotation.y = Math.PI / 2;

  inner.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.SkinnedMesh).isSkinnedMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
  });

  root.add(inner);

  const mixer = new THREE.AnimationMixer(inner);
  const idleClip = template.clips.get('Idle');
  const idle = idleClip ? mixer.clipAction(idleClip) : null;
  idle?.play();

  const bone = (n: string) => inner.getObjectByName(n) as THREE.Bone | undefined;
  const rig = {
    hips: bone('hips'), spine: bone('spine'), chest: bone('chest'), neck: bone('neck'), head: bone('head'),
    thighL: bone('thighL'), shinL: bone('shinL'), footL: bone('footL'),
    thighR: bone('thighR'), shinR: bone('shinR'), footR: bone('footR'),
  };
  const gait = createGaitDriver(rig, template.legs, template.hipRest, scale);

  return {
    root,
    setTint: () => undefined,
    // Merge: branch CharacterBody gained these; the Pradip scan is
    // a fixed likeness, so they are deliberate no-ops.
    setSkinTone: () => undefined,
    setHairColour: () => undefined,
    setPhase: () => undefined,
    setSeated: () => undefined,
    update(dt: number, speed: number) {
      gait?.reset();
      mixer.update(dt);
      gait?.update(dt, speed, root);
    },
    dispose() {
      mixer.stopAllAction();
      root.removeFromParent();
    },
  };
}

type Rig = Record<'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR', THREE.Bone | undefined>;

const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

/**
 * Applies pradipGait over the Idle clip. Rig frame: +X forward, +Y up,
 * +Z the character's right (left leg at −Z). Rotations are expressed
 * about the hips-frame axes and mapped into each bone's own frame, so
 * the bones' odd bind orientations (thigh flipped 180°, foot skewed)
 * need no hand-tuned signs.
 */
function createGaitDriver(rig: Rig, legs: LegDims, hipRest: number, scale: number) {
  const { hips, spine, chest, neck, head, thighL, shinL, footL, thighR, shinR, footR } = rig;
  if (!hips || !spine || !chest || !neck || !head || !thighL || !shinL || !footL || !thighR || !shinR || !footR) return null;
  const bind = new Map<THREE.Bone, THREE.Quaternion>();
  for (const b of [hips, spine, chest, neck, head, thighL, shinL, footL, thighR, shinR, footR]) bind.set(b, b.quaternion.clone());
  const hipsBindPos = hips.position.clone();
  // The hips-frame lateral axis seen from inside the thigh and the shin.
  const axisIn = (...chain: THREE.Bone[]) => {
    const q = new THREE.Quaternion();
    for (const b of chain) q.multiply(bind.get(b)!);
    return Z.clone().applyQuaternion(q.invert()).normalize();
  };
  const legAxes = {
    L: { thigh: thighL, shin: shinL, foot: footL, knee: axisIn(thighL), ankle: axisIn(thighL, shinL) },
    R: { thigh: thighR, shin: shinR, foot: footR, knee: axisIn(thighR), ankle: axisIn(thighR, shinR) },
  };
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), target = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  let phase = 0, weight = 0, gaitSpeed = 0, prevSpeed = 0, accel = 0, turn = 0;
  let prevHeading: number | null = null;
  const blend = (b: THREE.Bone, t: THREE.Quaternion, w: number) => b.quaternion.slerp(t, w);
  return {
    /** Back to bind before the mixer runs: Idle does not key every bone
     *  (the shins, for one), so they would otherwise keep the last stride. */
    reset() {
      for (const [b, q0] of bind) b.quaternion.copy(q0);
      hips.position.copy(hipsBindPos);
    },
    update(dt: number, speed: number, root: THREE.Object3D) {
      if (dt <= 0) return;
      // Heading rate (+ = turning left) and smoothed acceleration, for
      // lean and bank (same dynamics as the other characters).
      root.getWorldDirection(dir);
      const heading = Math.atan2(dir.x, dir.z);
      if (prevHeading !== null) {
        let d = heading - prevHeading;
        if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
        turn = THREE.MathUtils.damp(turn, d / dt, 6, dt);
      }
      prevHeading = heading;
      accel = THREE.MathUtils.damp(accel, (speed - prevSpeed) / dt, 5, dt);
      prevSpeed = speed;

      const moving = speed > 0.12;
      weight = THREE.MathUtils.damp(weight, moving ? 1 : 0, moving ? 7 : 5, dt);
      // Keep stepping at a slow pace while blending out, instead of freezing mid-stride.
      gaitSpeed = moving ? speed : Math.max(0.6, gaitSpeed);
      if (weight < 0.002) { phase = 0; return; }
      const v = gaitSpeed / scale; // rig units
      const runW = runWeight(gaitSpeed);
      const p = gaitParams(v, runW);
      phase = (phase + dt * p.cadence) % 1;
      const pose = gaitPose(phase, p, legs);
      const w = weight;

      // Lean into acceleration (back when braking) and bank into turns.
      const D = GAIT_DYNAMICS;
      const lean = pose.lean + THREE.MathUtils.clamp(accel * D.accelLean, -D.brakeLeanMax, D.accelLeanMax);
      const bank = THREE.MathUtils.clamp(Math.atan((speed * turn) / 9.81) * D.bankShare, -D.bankMax, D.bankMax);

      // Pelvis: height from the planted leg, weight shift, rotation, drop.
      const drop = pose.hipHeight - hipRest;
      hips.position.x = THREE.MathUtils.lerp(hips.position.x, hipsBindPos.x, w);
      hips.position.y = THREE.MathUtils.lerp(hips.position.y, hipsBindPos.y + drop, w);
      hips.position.z = THREE.MathUtils.lerp(hips.position.z, hipsBindPos.z + pose.sway, w);
      target.setFromAxisAngle(Y, pose.pelvisYaw)
        .multiply(r.setFromAxisAngle(X, pose.pelvisList - bank))
        .multiply(bind.get(hips)!);
      blend(hips, target, w);

      // Legs: hip flexion about the hips-frame lateral axis, knee and
      // foot about the same axis seen from their parents.
      for (const [side, leg] of [['L', pose.left], ['R', pose.right]] as const) {
        const a = legAxes[side];
        target.setFromAxisAngle(Z, leg.hip).multiply(bind.get(a.thigh)!);
        blend(a.thigh, target, w);
        target.setFromAxisAngle(a.knee, -leg.knee).multiply(bind.get(a.shin)!);
        blend(a.shin, target, w);
        target.setFromAxisAngle(a.ankle, leg.foot - (leg.hip - leg.knee)).multiply(bind.get(a.foot)!);
        blend(a.foot, target, w);
      }

      // Torso counter-rotates and leans forward; neck/head undo both so
      // the gaze stays level and pointed where he is going.
      const yawSpine = pose.spineYaw;
      const yawAbs = pose.pelvisYaw + yawSpine;
      target.setFromAxisAngle(Y, yawSpine * 0.6).multiply(r.setFromAxisAngle(Z, -lean * 0.55)).multiply(bind.get(spine)!);
      blend(spine, target, w);
      target.setFromAxisAngle(Y, yawSpine * 0.4).multiply(r.setFromAxisAngle(Z, -lean * 0.35)).multiply(r.setFromAxisAngle(X, bank * 0.4)).multiply(bind.get(chest)!);
      blend(chest, target, w);
      target.setFromAxisAngle(Y, -yawAbs * 0.5).multiply(r.setFromAxisAngle(Z, lean * 0.4)).multiply(bind.get(neck)!);
      blend(neck, target, w);
      target.setFromAxisAngle(Y, -yawAbs * 0.5).multiply(r.setFromAxisAngle(Z, lean * 0.45)).multiply(q.setFromAxisAngle(X, bank * 0.3)).multiply(bind.get(head)!);
      blend(head, target, w);
    },
  };
}
