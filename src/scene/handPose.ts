/**
 * Finger poses for rigged hands, on any skeleton naming (Quaternius
 * "Index1L", Mixamo "mixamorigLeftHandIndex1", 3ds Max Biped
 * "Bip01 L Finger1", Unreal "index_01_l", single-bone mitten "FingersL").
 *
 * At the rest pose, buildHandRigs measures each hand: knuckle line, palm
 * normal (the thumb sits on the palm side) and, for every finger joint,
 * the bone-local axis that curls it toward the palm. applyHandPose then
 * sets each joint to rest × curl every frame, so it never accumulates and
 * ignores whatever (usually stiff, flat) finger keys the clips carry.
 */
import * as THREE from 'three';

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export interface FingerJoint { bone: THREE.Bone; rest: THREE.Quaternion; curlAxis: THREE.Vector3; spreadAxis: THREE.Vector3; depth: number }
export interface HandRig {
  side: 'L' | 'R'; fingers: Map<FingerName, FingerJoint[]>; mitten: boolean;
  /** +1 if a positive spread turn moves a finger toward the index side. */
  spreadSign: number;
}

const norm = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();

/** Which finger a bone belongs to, or null. */
export function fingerOf(name: string): FingerName | null {
  const n = norm(name);
  const biped = /finger(\d)\d?$/.exec(n); // Biped: Finger0 = thumb ... Finger4 = pinky
  if (biped && !/fingers/.test(n)) return (['thumb', 'index', 'middle', 'ring', 'pinky'] as const)[Number(biped[1])] ?? null;
  if (/thumb/.test(n)) return 'thumb';
  if (/index|pointer/.test(n)) return 'index';
  if (/middle/.test(n) && !/middlehand/.test(n)) return 'middle';
  if (/ring/.test(n)) return 'ring';
  if (/pinky|little/.test(n)) return 'pinky';
  if (/fingers/.test(n)) return 'middle'; // one bone for all four fingers (mitten hands)
  return null;
}

/** Side of a bone from its name, or null. */
export function sideOf(name: string): 'L' | 'R' | null {
  if (/left/i.test(name)) return 'L';
  if (/right/i.test(name)) return 'R';
  if (/(^|[\s_.\-])l([\s_.\-]|$)/i.test(name) || /[a-z0-9]L$/.test(name)) return 'L';
  if (/(^|[\s_.\-])r([\s_.\-]|$)/i.test(name) || /[a-z0-9]R$/.test(name)) return 'R';
  return null;
}

const depthOf = (o: THREE.Object3D) => { let d = 0; for (let p = o.parent; p; p = p.parent) d++; return d; };
const wpos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
const childBone = (b: THREE.Bone) => b.children.find((c) => (c as THREE.Bone).isBone) as THREE.Bone | undefined;

/** Measure the hands at the rest pose (call after updateWorldMatrix). */
export function buildHandRigs(root: THREE.Object3D): HandRig[] {
  const groups = new Map<string, THREE.Bone[]>();
  root.traverse((o) => {
    const b = o as THREE.Bone;
    if (!b.isBone) return;
    const f = fingerOf(b.name), s = sideOf(b.name);
    if (!f || !s) return;
    const k = `${s}|${f}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  });
  const hands: HandRig[] = [];
  for (const side of ['L', 'R'] as const) {
    const chains = new Map<FingerName, THREE.Bone[]>();
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky'] as const) {
      const bones = groups.get(`${side}|${f}`);
      if (bones?.length) chains.set(f, bones.sort((a, b) => depthOf(a) - depthOf(b)));
    }
    const fingers4 = (['index', 'middle', 'ring', 'pinky'] as const).filter((f) => chains.has(f));
    if (fingers4.length === 0) continue;
    const base = (f: FingerName) => wpos(chains.get(f)![0]!);
    const wristObj = chains.get(fingers4[0]!)![0]!.parent ?? root;
    const wrist = wpos(wristObj);
    // Hand direction: wrist to the knuckles; knuckle line: pinky to index.
    const knuckles = new THREE.Vector3();
    for (const f of fingers4) knuckles.add(base(f));
    knuckles.divideScalar(fingers4.length);
    const dHand = knuckles.clone().sub(wrist).normalize();
    let across: THREE.Vector3;
    if (chains.has('index') && chains.has('pinky')) across = base('index').sub(base('pinky'));
    else if (chains.has('thumb')) across = base('thumb').sub(wrist);
    else across = new THREE.Vector3(0, 1, 0).cross(dHand);
    across.addScaledVector(dHand, -across.dot(dHand)).normalize();
    const palm = new THREE.Vector3().crossVectors(dHand, across).normalize();
    let spreadSign = 1; // palm × dHand = +across while palm = dHand × across
    // The thumb tip sits on the palm side of the knuckle plane.
    const thumb = chains.get('thumb');
    if (thumb) {
      const tip = thumb[thumb.length - 1]!;
      const tipPos = childBone(tip) ? wpos(childBone(tip)!) : wpos(tip);
      if (tipPos.sub(wrist).dot(palm) < 0) { palm.negate(); spreadSign = -1; }
    } else if (side === 'R') { palm.negate(); spreadSign = -1; }
    const fingers = new Map<FingerName, FingerJoint[]>();
    for (const [f, bones] of chains) {
      const joints: FingerJoint[] = [];
      bones.forEach((b, i) => {
        const next = childBone(b);
        const d = next ? wpos(next).sub(wpos(b)) : (i > 0 ? wpos(b).sub(wpos(bones[i - 1]!)) : dHand.clone());
        if (d.lengthSq() < 1e-12) d.copy(dHand);
        d.normalize();
        // Thumb curls across the palm toward the little finger.
        const toward = f === 'thumb' ? palm.clone().addScaledVector(across, -0.8).normalize() : palm;
        const worldCurl = new THREE.Vector3().crossVectors(d, toward).normalize();
        const inv = b.getWorldQuaternion(new THREE.Quaternion()).invert();
        joints.push({
          bone: b, rest: b.quaternion.clone(), depth: i,
          curlAxis: worldCurl.applyQuaternion(inv).normalize(),
          spreadAxis: palm.clone().applyQuaternion(inv).normalize(),
        });
      });
      fingers.set(f, joints);
    }
    hands.push({ side, fingers, mitten: fingers4.length === 1, spreadSign });
  }
  return hands;
}

/** Curl per joint (radians) for a relaxed hand and a loose running fist. */
export const HAND_POSES: Record<'relaxed' | 'fist', Record<FingerName, number[]>> = {
  relaxed: {
    thumb: [0.12, 0.18, 0.2], index: [0.22, 0.32, 0.22], middle: [0.32, 0.4, 0.26],
    ring: [0.42, 0.46, 0.3], pinky: [0.52, 0.5, 0.32],
  },
  fist: {
    thumb: [0.35, 0.45, 0.5], index: [0.95, 1.2, 0.75], middle: [1.05, 1.25, 0.8],
    ring: [1.1, 1.25, 0.8], pinky: [1.15, 1.2, 0.8],
  },
};
/** Fingers fan slightly (spread, radians) when relaxed, together in a fist. */
const SPREAD: Record<FingerName, number> = { thumb: 0, index: 0.06, middle: 0, ring: -0.05, pinky: -0.11 };

const tmpQ = new THREE.Quaternion();
/**
 * Pose the hands: `fist` 0 = relaxed .. 1 = loose fist; `time` drives a
 * small, slow, per-finger drift so idle hands are never frozen.
 */
export function applyHandPose(hands: HandRig[], fist: number, time: number, life = 1): void {
  const k = THREE.MathUtils.clamp(fist, 0, 1);
  for (const hand of hands) {
    let fi = 0;
    for (const [f, joints] of hand.fingers) {
      fi++;
      const relaxed = HAND_POSES.relaxed[f], tight = HAND_POSES.fist[f];
      const drift = Math.sin(time * (0.7 + fi * 0.13) + fi * 1.7 + (hand.side === 'L' ? 0 : 2.1)) * 0.05 * life;
      for (const j of joints) {
        const i = Math.min(j.depth, relaxed.length - 1);
        // A mitten (one bone for four fingers) takes the middle finger's curl summed over its joints.
        const curl = hand.mitten && f === 'middle'
          ? (relaxed[0]! + relaxed[1]!) * (1 - k) + (tight[0]! + tight[1]!) * 0.8 * k
          : relaxed[i]! * (1 - k) + tight[i]! * k + drift * (1 - k);
        j.bone.quaternion.copy(j.rest).multiply(tmpQ.setFromAxisAngle(j.curlAxis, curl));
        if (j.depth === 0 && f !== 'thumb' && !hand.mitten) j.bone.quaternion.multiply(tmpQ.setFromAxisAngle(j.spreadAxis, SPREAD[f] * (1 - k) * hand.spreadSign));
      }
    }
  }
}
