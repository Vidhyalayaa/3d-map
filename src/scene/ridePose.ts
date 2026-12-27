/**
 * Seated vehicle poses for rigged bodies (motorbike, helicopter, car),
 * rig-agnostic: analytic two-bone IK puts the wrists on the controls and
 * the ankles on the pegs/pedals, with the elbows and knees bending toward
 * a pole direction. Everything works in world space and is converted to
 * each bone's parent frame, so any skeleton naming or bone axes work.
 *
 * Apply after the animation mixer every frame (the mixer / pose reset
 * rewrites these bones, so nothing accumulates).
 */
import * as THREE from 'three';

export type RideKind = 'bike' | 'heli' | 'car';
export interface RidePose {
  kind: RideKind;
  /** Wrist and ankle targets, read in world space every frame: attach
   *  them to the vehicle (grips to the steering group so they turn). */
  handL: THREE.Object3D; handR: THREE.Object3D;
  footL: THREE.Object3D; footR: THREE.Object3D;
  /** Hip joint height above the body root (the root sits on the seat top). */
  hipLift: number;
  /** Forward torso lean, radians. */
  lean: number;
  /** Hand grip, 0 open .. 1 fist round the bar. */
  grip: number;
}

const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _pqi = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _u = new THREE.Vector3(), _p = new THREE.Vector3(), _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _bt = new THREE.Vector3();

/** Rotate a bone by a world-space rotation (keeps its world position). */
export function rotateBoneWorld(bone: THREE.Object3D, qWorld: THREE.Quaternion): void {
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_pq);
    _pqi.copy(_pq).invert();
    bone.quaternion.premultiply(_q.copy(_pqi).multiply(qWorld).multiply(_pq));
  } else bone.quaternion.premultiply(qWorld);
  bone.updateMatrixWorld(true);
}

const isUnder = (o: THREE.Object3D, ancestor: THREE.Object3D) => { for (let p = o.parent; p; p = p.parent) if (p === ancestor) return true; return false; };
const _endLocal = new THREE.Vector3(), _tgt = new THREE.Vector3();

/**
 * Two-bone IK: rotate `root` and `mid` so `end` reaches `target` (world),
 * bending `mid` toward `pole` (a world direction). Out-of-reach targets
 * straighten the limb toward them. Some rigs (the cast's) drive the foot
 * with a separate IK-controller bone that is not a child of the shin:
 * then the shin tip is taken where that bone sits now, and the bone is
 * moved onto the solved ankle afterwards.
 */
export function solveTwoBone(root: THREE.Object3D, mid: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3): void {
  root.updateMatrixWorld(true);
  const detached = !isUnder(end, mid);
  if (detached) mid.worldToLocal(end.getWorldPosition(_endLocal));
  root.getWorldPosition(_a); mid.getWorldPosition(_b);
  if (detached) _c.copy(_endLocal).applyMatrix4(mid.matrixWorld); else end.getWorldPosition(_c);
  const lA = _a.distanceTo(_b), lB = _b.distanceTo(_c);
  if (lA < 1e-6 || lB < 1e-6) return;
  _u.copy(target).sub(_a);
  const dist = THREE.MathUtils.clamp(_u.length(), Math.abs(lA - lB) + 1e-4, lA + lB - 1e-4);
  if (_u.lengthSq() < 1e-12) return;
  _u.normalize();
  const cosA = THREE.MathUtils.clamp((lA * lA + dist * dist - lB * lB) / (2 * lA * dist), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _p.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_p.lengthSq() < 1e-10) _p.set(0, -1, 0).addScaledVector(_u, _u.y);
  _p.normalize();
  // Desired mid joint, then aim the upper bone at it.
  _bt.copy(_a).addScaledVector(_u, lA * cosA).addScaledVector(_p, lA * sinA);
  _d1.copy(_b).sub(_a).normalize();
  _d2.copy(_bt).sub(_a).normalize();
  rotateBoneWorld(root, _q.setFromUnitVectors(_d1, _d2).clone());
  // Aim the lower bone at the target.
  mid.getWorldPosition(_b);
  if (detached) _c.copy(_endLocal).applyMatrix4(mid.matrixWorld); else end.getWorldPosition(_c);
  _d1.copy(_c).sub(_b).normalize();
  _d2.copy(_a).addScaledVector(_u, dist).sub(_b).normalize();
  rotateBoneWorld(mid, _q.setFromUnitVectors(_d1, _d2).clone());
  if (detached && end.parent) {
    // Move the controller onto the solved shin tip.
    _tgt.copy(_endLocal).applyMatrix4(mid.matrixWorld);
    end.position.copy(end.parent.worldToLocal(_tgt));
    end.updateMatrixWorld(true);
  }
}
