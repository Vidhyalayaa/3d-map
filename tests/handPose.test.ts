import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyHandPose, buildHandRigs, fingerOf, sideOf } from '../src/scene/handPose';

describe('finger names across rigs', () => {
  it('reads Quaternius, Mixamo, Biped, Unreal and mitten names', () => {
    expect([fingerOf('Index1L'), sideOf('Index1L')]).toEqual(['index', 'L']);
    expect([fingerOf('mixamorigRightHandPinky2'), sideOf('mixamorigRightHandPinky2')]).toEqual(['pinky', 'R']);
    expect([fingerOf('Bip01 L Finger0'), sideOf('Bip01 L Finger0')]).toEqual(['thumb', 'L']);
    expect([fingerOf('Bip01 R Finger21'), sideOf('Bip01 R Finger21')]).toEqual(['middle', 'R']);
    expect([fingerOf('ring_02_l'), sideOf('ring_02_l')]).toEqual(['ring', 'L']);
    expect([fingerOf('FingersR'), sideOf('FingersR')]).toEqual(['middle', 'R']);
    expect(fingerOf('MiddleHandL')).toBeNull(); // a palm bone, not a finger
    expect(fingerOf('UpperArmL')).toBeNull();
  });
});

/** A flat right-ish hand: wrist at the origin, fingers along -Y, palm facing +Z, thumb on +Z side. */
function hand(): { root: THREE.Group; tips: Record<string, THREE.Bone> } {
  const root = new THREE.Group();
  const wrist = new THREE.Bone(); wrist.name = 'WristL'; root.add(wrist);
  const tips: Record<string, THREE.Bone> = {};
  const xs: Record<string, number> = { Index: 0.03, Middle: 0.01, Ring: -0.01, Pinky: -0.03 };
  for (const [f, x] of Object.entries(xs)) {
    let parent: THREE.Object3D = wrist;
    for (let j = 1; j <= 4; j++) {
      const b = new THREE.Bone(); b.name = `${f}${j}L`;
      b.position.set(j === 1 ? x : 0, j === 1 ? -0.08 : -0.03, 0);
      parent.add(b); parent = b;
    }
    tips[f] = parent as THREE.Bone;
  }
  let parent: THREE.Object3D = wrist;
  for (let j = 1; j <= 3; j++) {
    const b = new THREE.Bone(); b.name = `Thumb${j}L`;
    b.position.set(j === 1 ? 0.035 : 0.01, j === 1 ? -0.03 : -0.02, j === 1 ? 0.02 : 0.012);
    parent.add(b); parent = b;
  }
  tips.Thumb = parent as THREE.Bone;
  root.updateWorldMatrix(true, true);
  return { root, tips };
}

describe('finger curl', () => {
  it('curls every finger toward the palm (thumb side) and never accumulates', () => {
    const { root, tips } = hand();
    const before = Object.fromEntries(Object.entries(tips).map(([k, b]) => [k, b.getWorldPosition(new THREE.Vector3())]));
    const rigs = buildHandRigs(root);
    expect(rigs).toHaveLength(1);
    expect(rigs[0]!.fingers.size).toBe(5);
    applyHandPose(rigs, 1, 0);
    root.updateWorldMatrix(true, true);
    for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const p = tips[f]!.getWorldPosition(new THREE.Vector3());
      expect(p.z).toBeGreaterThan(before[f]!.z + 0.02); // moved toward the palm (+Z)
      expect(p.y).toBeGreaterThan(before[f]!.y); // fingertip comes up as it curls
    }
    const once = tips.Index!.getWorldPosition(new THREE.Vector3());
    applyHandPose(rigs, 1, 0);
    root.updateWorldMatrix(true, true);
    expect(tips.Index!.getWorldPosition(new THREE.Vector3()).distanceTo(once)).toBeLessThan(1e-9);
  });

  it('relaxed hands curl the little finger more than the index (natural cascade)', () => {
    const { root } = hand();
    const rigs = buildHandRigs(root);
    applyHandPose(rigs, 0, 0, 0);
    const angle = (name: string) => {
      const j = rigs[0]!.fingers.get(name as 'index')![0]!;
      return 2 * Math.acos(Math.min(1, Math.abs(j.rest.clone().invert().multiply(j.bone.quaternion).w)));
    };
    expect(angle('pinky')).toBeGreaterThan(angle('index'));
  });
});
