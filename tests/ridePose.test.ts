import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { solveTwoBone } from '../src/scene/ridePose';

/** Straight leg hanging down: hip at y=1, knee at 0.55, ankle at 0.1. */
function leg(detachedFoot: boolean) {
  const root = new THREE.Group();
  const hip = new THREE.Bone(); hip.position.set(0, 1, 0); root.add(hip);
  const knee = new THREE.Bone(); knee.position.set(0, -0.45, 0); hip.add(knee);
  const foot = new THREE.Bone();
  if (detachedFoot) { foot.position.set(0, 0.1, 0); root.add(foot); } // IK-controller style
  else { foot.position.set(0, -0.45, 0); knee.add(foot); }
  root.updateWorldMatrix(true, true);
  return { root, hip, knee, foot };
}

describe('two-bone IK (riding poses)', () => {
  for (const detached of [false, true]) {
    it(`reaches a target and bends toward the pole${detached ? ' (detached foot controller)' : ''}`, () => {
      const { hip, knee, foot } = leg(detached);
      const target = new THREE.Vector3(0, 0.55, -0.5); // foot forward on a peg
      solveTwoBone(hip, knee, foot, target, new THREE.Vector3(0, 0, -1));
      const f = foot.getWorldPosition(new THREE.Vector3());
      expect(f.distanceTo(target)).toBeLessThan(1e-4);
      const k = knee.getWorldPosition(new THREE.Vector3());
      expect(k.z).toBeLessThan(-0.1); // knee bent forward (pole), not backward
      // Bone lengths are preserved.
      const h = hip.getWorldPosition(new THREE.Vector3());
      expect(h.distanceTo(k)).toBeCloseTo(0.45, 5);
      expect(k.distanceTo(f)).toBeCloseTo(0.45, 5);
    });
  }

  it('straightens toward targets out of reach', () => {
    const { hip, knee, foot } = leg(false);
    solveTwoBone(hip, knee, foot, new THREE.Vector3(0, 1, -3), new THREE.Vector3(0, -1, 0));
    const h = hip.getWorldPosition(new THREE.Vector3()), f = foot.getWorldPosition(new THREE.Vector3());
    expect(h.distanceTo(f)).toBeCloseTo(0.9, 3);
    expect(f.z).toBeLessThan(-0.85);
  });
});
