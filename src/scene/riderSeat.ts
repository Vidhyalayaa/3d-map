/**
 * Seat the player's own character on a vehicle, in the real riding pose
 * (ridePose.ts IK), for the lobby preview and the game alike:
 *  - bike (rideVehicles.ts motorbike): leaning forward, wrists on the grips
 *    (the targets ride on the steering group, so the hands turn with the
 *    bars), knees bent forward, feet on the pegs; the built-in blocky rider
 *    is hidden;
 *  - heli (playerVehicles.ts helicopter): right-hand pilot seat, cyclic
 *    between the knees, collective at the left hand, feet on the pedals;
 *    adds a plain seat / stick / lever / pedals and makes the glazing
 *    see-through so the pilot shows from outside.
 * The body is not parented to the vehicle (vehicle teardown disposes its
 * subtree); place() copies the seat transform every frame instead.
 */
import * as THREE from 'three';
import type { CharacterBody } from './humanModel';
import type { RidePose } from './ridePose';

export type SeatKind = 'bike' | 'heli';
export interface RiderSeat {
  kind: SeatKind;
  pose: RidePose;
  /** Put the body on the seat (call every frame, before body.update). */
  place: (body: CharacterBody) => void;
  /** Remove the added targets/props; the built-in rider shows again. */
  dispose: () => void;
}

/** Seat (root on the seat top) and IK targets, vehicle space, forward -Z. */
export const SEAT_LAYOUT = {
  bike: {
    seat: [0, 0.965, 0.06], hipLift: 0.06, lean: 0.5, grip: 0.9,
    hand: [0.31, 0.75, 0.42], // on the steering group: just behind/above the grip (±0.32, 0.71, 0.34)
    foot: [0.22, 0.5, 0.1],
  },
  heli: {
    seat: [0.3, -0.38, -0.78], hipLift: 0.06, lean: 0.08, grip: 0.8,
    cyclic: [0.3, -0.12, -1.18], collective: [0.04, -0.3, -0.95],
    pedalL: [0.18, -0.62, -1.45], pedalR: [0.42, -0.62, -1.45],
  },
} as const;

const GLAZING = new THREE.Color('#254555');
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4(), _s = new THREE.Vector3();

export function createRiderSeat(vehicle: THREE.Object3D, kind: SeatKind): RiderSeat {
  const added: THREE.Object3D[] = [];
  const target = (parent: THREE.Object3D, p: readonly number[]) => {
    const o = new THREE.Object3D();
    o.name = 'rider-ik-target';
    o.position.set(p[0]!, p[1]!, p[2]!);
    parent.add(o);
    added.push(o);
    return o;
  };
  let seat: THREE.Vector3;
  let pose: RidePose;
  const builtIn = vehicle.getObjectByName('rider');
  if (kind === 'bike') {
    const L = SEAT_LAYOUT.bike;
    if (builtIn) builtIn.visible = false;
    const steering = vehicle.getObjectByName('steering') ?? vehicle;
    seat = new THREE.Vector3(...L.seat);
    pose = {
      kind: 'bike',
      handL: target(steering, [-L.hand[0], L.hand[1], L.hand[2]]), handR: target(steering, L.hand),
      footL: target(vehicle, [-L.foot[0], L.foot[1], L.foot[2]]), footR: target(vehicle, L.foot),
      hipLift: L.hipLift, lean: L.lean, grip: L.grip,
    };
  } else {
    const L = SEAT_LAYOUT.heli;
    // See-through glazing so the pilot shows from outside.
    vehicle.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const m = mat as THREE.MeshStandardMaterial;
        if (m.color && m.color.getHex() === GLAZING.getHex() && !m.transparent) {
          m.transparent = true; m.opacity = 0.38; m.depthWrite = false; m.needsUpdate = true;
        }
      }
    });
    // Plain cockpit furniture for the pilot to hold and sit on.
    const props = new THREE.Group();
    props.name = 'pilot-interior';
    const dark = new THREE.MeshStandardMaterial({ color: '#2c3138', roughness: 0.8 });
    const cushion = new THREE.MeshStandardMaterial({ color: '#4a3b2f', roughness: 0.9 });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z); b.rotation.x = rx; props.add(b);
    };
    const [sx, sy, sz] = L.seat;
    box(0.46, 0.1, 0.46, sx, sy - 0.05, sz + 0.02, cushion); // seat cushion
    box(0.46, 0.62, 0.1, sx, sy + 0.3, sz + 0.27, cushion, -0.12); // backrest
    box(0.035, 0.58, 0.035, L.cyclic[0], L.cyclic[1] - 0.3, L.cyclic[2] - 0.02, dark, 0.12); // cyclic stick
    box(0.035, 0.035, 0.4, L.collective[0], L.collective[1] - 0.12, L.collective[2] + 0.16, dark, 0.35); // collective lever
    for (const p of [L.pedalL, L.pedalR]) box(0.1, 0.03, 0.14, p[0], p[1] - 0.05, p[2], dark, -0.5); // pedals
    vehicle.add(props);
    added.push(props);
    seat = new THREE.Vector3(...L.seat);
    pose = {
      kind: 'heli',
      handL: target(vehicle, L.collective), handR: target(vehicle, L.cyclic),
      footL: target(vehicle, L.pedalL), footR: target(vehicle, L.pedalR),
      hipLift: L.hipLift, lean: L.lean, grip: L.grip,
    };
  }
  let posed: CharacterBody | null = null;
  return {
    kind, pose,
    place(body) {
      if (posed !== body) { body.setRidePose(pose); posed = body; }
      vehicle.updateWorldMatrix(true, false);
      _m.copy(vehicle.matrixWorld).multiply(_t.makeTranslation(seat.x, seat.y, seat.z));
      const parent = body.root.parent;
      if (parent) { parent.updateWorldMatrix(true, false); _m.premultiply(_t.copy(parent.matrixWorld).invert()); }
      _m.decompose(body.root.position, body.root.quaternion, _s);
    },
    dispose() {
      if (posed) { posed.setRidePose(null); posed = null; }
      for (const o of added) {
        o.removeFromParent();
        o.traverse((c) => {
          const mesh = c as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        });
      }
      added.length = 0;
      if (builtIn) builtIn.visible = true;
    },
  };
}
