import * as THREE from 'three';
import { DRIVE_PROFILES, type DriveKind } from './vehicleDrive';
import { createRideVehicle } from './rideVehicles';

/**
 * OVERHAUL PHASE 3 — detailed player-drivable vehicles (§3/§7).
 *
 * One detailed model exists at a time (the player's current
 * vehicle), so interiors cost nothing city-wide: dashboard,
 * turning steering wheel, live instrument needle, seats, mirrors,
 * door panels, gear selector, pedals, vents; opening front doors
 * on hinge pivots; working lamp materials (head/tail/brake/
 * reverse/indicator states driven by updateDriveVehicle).
 * Per-kind silhouettes and interiors — no generic box, no invented
 * badges or plate text (plates blank), Nepal-common forms:
 * hatchback/sedan car, city bus, cargo truck, tempu, motorbike.
 * Local forward -Z, up +Y, ground contact Y=0, driver right (+X).
 */

export interface DriveVehicleState {
  steering: number;      // radians, positive right
  speed: number;         // m/s signed
  brake: boolean;
  reverse: boolean;
  indicator: -1 | 0 | 1; // left / off / right
  engineOn: boolean;
  doorOpen: number;      // 0..1 driver door
  passengerDoorOpen?: number;
  night?: number;        // 0..1 headlights
  time?: number;         // s, indicator blink phase
}

const PAINTS: Record<DriveKind, string> = {
  car: '#b8bcc2', moto: '#ba3d3b', tempu: '#258d65', bus: '#2e6da4', truck: '#c8641e',
};

export function createDriveVehicle(kind: DriveKind, paint?: string): THREE.Group {
  if (kind === 'tempu' || kind === 'moto') {
    // Tempu/motorbike reuse the detailed ride models (rider aboard,
    // handlebar steering group, bench/saddle seats, mirrors, lamps).
    const ride = createRideVehicle(kind === 'tempu' ? 'tuktuk' : 'bike');
    ride.name = `drive-${kind}`;
    ride.userData.kind = kind;
    return ride;
  }
  const P = DRIVE_PROFILES[kind];
  const root = new THREE.Group();
  root.name = `drive-${kind}`;
  root.userData.kind = kind;
  root.userData.wheelRadius = P.wheelRadius;

  const paintMat = new THREE.MeshPhysicalMaterial({ color: paint ?? PAINTS[kind], roughness: .32, metalness: .25, clearcoat: .7, clearcoatRoughness: .25 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23272c', roughness: .8, metalness: .1 });
  const trim = new THREE.MeshStandardMaterial({ color: '#c9ced4', roughness: .35, metalness: .7 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#7fa8bc', roughness: .08, metalness: .1, transparent: true, opacity: .38, depthWrite: false, side: THREE.DoubleSide });
  const rubber = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: .95 });
  const cabin = new THREE.MeshStandardMaterial({ color: '#3a3f45', roughness: .9 });
  const seatMat = new THREE.MeshStandardMaterial({ color: kind === 'bus' ? '#31517a' : '#4a4238', roughness: .95 });
  const headlamp = new THREE.MeshStandardMaterial({ color: '#f4ecd2', emissive: '#ffe9b0', emissiveIntensity: .15 });
  const tailLamp = new THREE.MeshStandardMaterial({ color: '#8e1f24', emissive: '#c1272d', emissiveIntensity: .25 });
  const brakeLamp = new THREE.MeshStandardMaterial({ color: '#a3242c', emissive: '#ff2a30', emissiveIntensity: .2 });
  const reverseLamp = new THREE.MeshStandardMaterial({ color: '#d8dde2', emissive: '#ffffff', emissiveIntensity: .05 });
  const indicatorL = new THREE.MeshStandardMaterial({ color: '#8a5a14', emissive: '#ff9d1c', emissiveIntensity: .1 });
  const indicatorR = indicatorL.clone();
  root.userData.lamps = { headlamp, tailLamp, brakeLamp, reverseLamp, indicatorL, indicatorR };

  function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root, name = '') {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    if (name) m.name = name;
    parent.add(m);
    return m;
  }
  const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root, name = '') =>
    mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent, name);
  function strut(a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material, parent: THREE.Object3D = root) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), d = end.clone().sub(start);
    const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat, 0, 0, 0, parent);
    m.position.copy(start).add(end).multiplyScalar(.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }

  const W = P.width, L = P.length, H = P.height;
  const cabFront = kind === 'car' ? -L / 2 + 1.05 : -L / 2 + 0.15;   // windscreen base z
  const cabBack = kind === 'car' ? L / 2 - 0.85 : kind === 'truck' ? -L / 2 + 1.95 : L / 2 - 0.1;
  const beltY = kind === 'car' ? 0.95 : 1.55;                          // window sill height
  const roofY = H - 0.04;

  // --- Body shell: lower body, nose/tail shaping, roof, pillars ---
  box(W, beltY - 0.32, L - 0.1, paintMat, 0, (beltY + 0.32) / 2, 0, root, 'body-lower');
  box(W - 0.06, 0.34, L - 0.04, dark, 0, 0.3, 0, root, 'body-skirt'); // lower valance / shadow gap
  if (kind === 'car') {
    const hood = box(W - 0.14, 0.09, 1.15, paintMat, 0, beltY - 0.04, -L / 2 + 0.58, root, 'hood');
    hood.rotation.x = 0.1;
    const trunk = box(W - 0.14, 0.09, 0.8, paintMat, 0, beltY + 0.02, L / 2 - 0.42, root, 'trunk');
    trunk.rotation.x = -0.06;
  }
  if (kind === 'truck') {
    // Cargo bed with side walls behind the cab (open load bed).
    const bedZ0 = cabBack + 0.15, bedZ1 = L / 2 - 0.05, bedLen = bedZ1 - bedZ0;
    box(W - 0.1, 0.12, bedLen, dark, 0, 1.02, (bedZ0 + bedZ1) / 2, root, 'cargo-floor');
    for (const s of [-1, 1]) box(0.07, 0.85, bedLen, paintMat, s * (W / 2 - 0.05), 1.5, (bedZ0 + bedZ1) / 2, root, 'cargo-wall');
    box(W - 0.1, 0.85, 0.07, paintMat, 0, 1.5, bedZ1, root, 'cargo-tailgate');
    box(W - 0.1, 1.5, 0.07, paintMat, 0, 1.8, bedZ0, root, 'cargo-headboard');
    for (let i = 0; i < 5; i++) box(W - 0.04, 0.06, 0.05, dark, 0, 1.18 + i * 0.18, bedZ1 + 0.01);
  }
  // Roof + pillars + glazing band
  const cabLen = cabBack - cabFront;
  box(W - 0.16, 0.09, cabLen + 0.25, paintMat, 0, roofY, (cabFront + cabBack) / 2, root, 'roof');
  const glassH = roofY - beltY - 0.05;
  const wind = box(W - 0.24, glassH + 0.18, 0.03, glass, 0, beltY + glassH / 2, cabFront + 0.12, root, 'windscreen');
  wind.rotation.x = kind === 'car' ? -0.42 : -0.1;
  const rearGlass = box(W - 0.3, glassH, 0.03, glass, 0, beltY + glassH / 2, cabBack - 0.04, root, 'rear-glass');
  rearGlass.rotation.x = kind === 'car' ? 0.35 : 0.04;
  for (const s of [-1, 1]) {
    box(0.03, glassH, cabLen - 0.1, glass, s * (W / 2 - 0.1), beltY + glassH / 2, (cabFront + cabBack) / 2, root, 'side-glass');
    // A/B/C pillars
    strut([s * (W / 2 - 0.09), beltY, cabFront + 0.3], [s * (W / 2 - 0.14), roofY, cabFront + 0.55], 0.045, paintMat);
    box(0.07, glassH + 0.1, 0.09, paintMat, s * (W / 2 - 0.09), beltY + glassH / 2, (cabFront + cabBack) / 2 + (kind === 'car' ? 0.25 : 0));
    strut([s * (W / 2 - 0.09), beltY, cabBack - 0.25], [s * (W / 2 - 0.14), roofY, cabBack - 0.45], 0.05, paintMat);
    // Mirrors on stalks
    strut([s * (W / 2 - 0.05), beltY + 0.22, cabFront + 0.32], [s * (W / 2 + 0.16), beltY + 0.3, cabFront + 0.3], 0.025, dark);
    box(0.06, 0.2, 0.3, dark, s * (W / 2 + 0.19), beltY + 0.3, cabFront + 0.3, root, s > 0 ? 'mirror-right' : 'mirror-left');
    box(0.02, 0.17, 0.26, trim, s * (W / 2 + 0.16), beltY + 0.3, cabFront + 0.3);
    // Side indicator + fuel cap + sill
    box(0.03, 0.07, 0.16, s > 0 ? indicatorR : indicatorL, s * (W / 2 + 0.01), beltY - 0.18, cabFront + 0.15);
    if (kind === 'car' && s > 0) {
      const cap = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), paintMat, s * (W / 2 + 0.005), beltY - 0.25, L / 2 - 0.75);
      cap.rotation.z = Math.PI / 2;
    }
  }
  // Wipers parked at windscreen base
  for (const s of [-1, 1]) {
    const wiper = box(0.035, 0.02, 0.55, dark, s * W * 0.22, beltY + 0.1, cabFront - 0.02, root, 'wiper');
    wiper.rotation.set(kind === 'car' ? -0.42 : -0.1, s * 0.5, 0);
  }

  // --- Front / rear faces: lamps, grille, bumpers, blank plates ---
  const frontZ = -L / 2 - 0.01, rearZ = L / 2 + 0.01;
  const lampY = kind === 'car' ? 0.68 : 0.92;
  for (const s of [-1, 1]) {
    box(W * 0.3, 0.17, 0.06, headlamp, s * W * 0.32, lampY, frontZ, root, 'headlamp');
    box(0.14, 0.12, 0.06, s > 0 ? indicatorR : indicatorL, s * (W / 2 - 0.1), lampY, frontZ, root, 'indicator-front');
    box(W * 0.28, 0.15, 0.06, tailLamp, s * W * 0.33, lampY + 0.06, rearZ, root, 'taillamp');
    box(W * 0.2, 0.09, 0.065, brakeLamp, s * W * 0.33, lampY + 0.06, rearZ, root, 'brake-lamp');
    box(0.13, 0.1, 0.065, reverseLamp, s * W * 0.14, lampY + 0.02, rearZ, root, 'reverse-lamp');
    box(0.13, 0.1, 0.065, s > 0 ? indicatorR : indicatorL, s * (W / 2 - 0.1), lampY + 0.02, rearZ, root, 'indicator-rear');
  }
  box(W * 0.42, 0.2, 0.05, dark, 0, lampY - 0.05, frontZ, root, 'grille');
  for (let i = 0; i < 3; i++) box(W * 0.4, 0.025, 0.055, trim, 0, lampY - 0.12 + i * 0.07, frontZ);
  box(W - 0.04, 0.26, 0.14, dark, 0, 0.38, frontZ + 0.02, root, 'bumper-front');
  box(W - 0.04, 0.26, 0.14, dark, 0, 0.4, rearZ - 0.02, root, 'bumper-rear');
  box(0.46, 0.13, 0.03, trim, 0, 0.52, frontZ - 0.02, root, 'plate-front'); // blank plate
  box(0.46, 0.13, 0.03, trim, 0, 0.58, rearZ + 0.02, root, 'plate-rear');
  // Exhaust outlet + soot-dark tip
  const exhaust = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.22, 10), trim, W * 0.3, 0.24, rearZ - 0.05, root, 'exhaust');
  exhaust.rotation.x = Math.PI / 2;

  // --- Wheels: tyre, rim spokes, hub; front pair steers ---
  const axleF = -P.wheelbase / 2, axleR = P.wheelbase / 2;
  const wheelZ = kind === 'bus' ? [-3.4, 3.4] : kind === 'truck' ? [-2.7, 1.9] : [axleF, axleR];
  for (const s of [-1, 1]) for (let a = 0; a < 2; a++) {
    const front = a === 0;
    const steerGroup = new THREE.Group();
    steerGroup.name = front ? `steer-${s > 0 ? 'right' : 'left'}` : `wheel-fixed-${s > 0 ? 'right' : 'left'}`;
    steerGroup.position.set(s * (W / 2 - 0.12), P.wheelRadius, wheelZ[a]);
    root.add(steerGroup);
    const wheel = new THREE.Group();
    wheel.name = `wheel-${s > 0 ? 'right' : 'left'}-${front ? 'front' : 'rear'}`;
    steerGroup.add(wheel);
    const tyre = mesh(new THREE.CylinderGeometry(P.wheelRadius, P.wheelRadius, 0.24, 22), rubber, 0, 0, 0, wheel, 'tyre');
    tyre.rotation.z = Math.PI / 2;
    const rim = mesh(new THREE.CylinderGeometry(P.wheelRadius * 0.58, P.wheelRadius * 0.58, 0.25, 14), trim, 0, 0, 0, wheel, 'rim');
    rim.rotation.z = Math.PI / 2;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const spoke = box(0.26, P.wheelRadius * 0.5, 0.07, dark, 0, Math.cos(ang) * P.wheelRadius * 0.3, Math.sin(ang) * P.wheelRadius * 0.3, wheel);
      spoke.rotation.x = -ang;
    }
    const hub = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.27, 10), dark, 0, 0, 0, wheel, 'hub');
    hub.rotation.z = Math.PI / 2;
    // Wheel-arch lip
    const arch = mesh(new THREE.TorusGeometry(P.wheelRadius + 0.07, 0.045, 6, 14, Math.PI), paintMat, s * (W / 2 - 0.02), P.wheelRadius + 0.02, wheelZ[a]);
    arch.rotation.y = Math.PI / 2;
  }

  // --- Opening front doors on hinge pivots (driver right) ---
  const doorZ = P.seats.driver[2];
  for (const s of [1, -1] as const) {
    const hinge = new THREE.Group();
    hinge.name = s > 0 ? 'door-driver' : 'door-passenger';
    hinge.position.set(s * (W / 2 - 0.02), 0, doorZ - 0.52);
    root.add(hinge);
    const panel = box(0.05, beltY - 0.3, 1.04, paintMat, 0, (beltY + 0.3) / 2, 0.52, hinge, 'door-panel');
    void panel;
    box(0.03, beltY - 0.42, 0.94, cabin, -s * 0.045, (beltY + 0.34) / 2, 0.52, hinge, 'door-card');
    box(0.04, 0.05, 0.22, trim, s * 0.04, beltY - 0.16, 0.88, hinge, 'door-handle');
    box(0.03, glassH - 0.04, 0.92, glass, 0, beltY + glassH / 2, 0.52, hinge, 'door-glass');
    box(0.05, 0.06, 1.0, paintMat, 0, roofY - 0.06, 0.52, hinge, 'door-frame');
  }

  // --- Interior (§7): dash, wheel, cluster, seats, console ---
  const dashZ = cabFront + 0.42;
  const dashY = beltY + 0.08;
  box(W - 0.3, 0.22, 0.42, cabin, 0, dashY, dashZ, root, 'dashboard');
  box(W - 0.34, 0.05, 0.46, dark, 0, dashY + 0.13, dashZ, root, 'dash-top');
  for (let i = -1; i <= 1; i++) box(0.24, 0.07, 0.03, dark, i * W * 0.28, dashY + 0.04, dashZ + 0.22, root, 'vent');
  box(0.34, 0.2, 0.03, dark, -W * 0.18, dashY + 0.02, dashZ + 0.22, root, 'centre-screen');
  // Instrument cluster in front of the driver (+X) with live needle
  const cluster = new THREE.Group();
  cluster.name = 'instrument-cluster';
  cluster.position.set(P.seats.driver[0], dashY + 0.1, dashZ + 0.18);
  cluster.rotation.x = -0.35;
  root.add(cluster);
  box(0.44, 0.2, 0.04, dark, 0, 0, 0, cluster, 'cluster-housing');
  for (const dx of [-0.11, 0.11]) {
    const dial = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.015, 20), trim, dx, 0, 0.03, cluster, 'dial');
    dial.rotation.x = Math.PI / 2;
  }
  const needlePivot = new THREE.Group();
  needlePivot.name = 'speed-needle';
  needlePivot.position.set(0.11, 0, 0.045);
  cluster.add(needlePivot);
  box(0.012, 0.065, 0.008, brakeLamp, 0, 0.028, 0, needlePivot, 'needle');
  // Steering wheel on a tilted column, turns with steering input
  const column = new THREE.Group();
  column.name = 'steering-column';
  column.position.set(P.seats.driver[0], dashY + 0.02, dashZ + 0.34);
  column.rotation.x = -0.5;
  root.add(column);
  const wheelGroup = new THREE.Group();
  wheelGroup.name = 'steering-wheel';
  column.add(wheelGroup);
  const rimTorus = mesh(new THREE.TorusGeometry(0.21, 0.028, 8, 28), dark, 0, 0, 0, wheelGroup, 'wheel-rim');
  void rimTorus;
  box(0.4, 0.05, 0.04, dark, 0, 0, 0, wheelGroup, 'wheel-spoke');
  box(0.05, 0.2, 0.04, dark, 0, -0.1, 0, wheelGroup, 'wheel-spoke-lower');
  const boss = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14), cabin, 0, 0, 0.01, wheelGroup, 'wheel-boss');
  boss.rotation.x = Math.PI / 2;
  strut([P.seats.driver[0], dashY - 0.05, dashZ + 0.1], [P.seats.driver[0], dashY + 0.02, dashZ + 0.34], 0.035, dark);
  // Rear-view mirror
  box(0.3, 0.1, 0.03, dark, 0, roofY - 0.22, cabFront + 0.5, root, 'rearview-mirror');
  // Centre console + gear selector + handbrake + pedals
  if (kind === 'car' || kind === 'truck') {
    box(0.34, 0.3, 0.95, cabin, 0, 0.62, dashZ + 0.75, root, 'console');
    const lever = new THREE.Group();
    lever.name = 'gear-selector';
    lever.position.set(0, 0.78, dashZ + 0.55);
    root.add(lever);
    strut([0, 0, 0], [0, 0.2, 0.04], 0.02, trim, lever);
    mesh(new THREE.SphereGeometry(0.045, 10, 8), dark, 0, 0.22, 0.045, lever, 'gear-knob');
    strut([0.12, 0.72, dashZ + 0.95], [0.12, 0.86, dashZ + 1.05], 0.025, dark);
  }
  for (let i = 0; i < 3; i++) {
    const pedal = box(0.09, 0.16, 0.03, dark, P.seats.driver[0] - 0.14 + i * 0.14, 0.42, dashZ + 0.28, root, 'pedal');
    pedal.rotation.x = -0.5;
  }
  // Seats: driver + passenger (+ rear bench / bus rows)
  const seatAt = (x: number, z: number, name: string) => {
    const g = new THREE.Group(); g.name = name; g.position.set(x, 0, z); root.add(g);
    const baseY = kind === 'car' ? 0.55 : 1.05;
    box(0.52, 0.14, 0.52, seatMat, 0, baseY, 0, g, 'seat-cushion');
    const back = box(0.52, 0.68, 0.13, seatMat, 0, baseY + 0.4, 0.3, g, 'seat-back');
    back.rotation.x = 0.14;
    box(0.26, 0.16, 0.1, seatMat, 0, baseY + 0.85, 0.36, g, 'headrest');
    box(0.4, baseY - 0.1, 0.4, dark, 0, (baseY - 0.05) / 2 + 0.1, 0, g, 'seat-pedestal');
    return g;
  };
  seatAt(P.seats.driver[0], P.seats.driver[2] + 0.05, 'seat-driver');
  seatAt(P.seats.passenger[0], P.seats.passenger[2] + 0.05, 'seat-passenger');
  if (kind === 'car') {
    box(W - 0.5, 0.16, 0.55, seatMat, 0, 0.58, cabBack - 0.45, root, 'rear-bench');
    const benchBack = box(W - 0.5, 0.62, 0.14, seatMat, 0, 0.95, cabBack - 0.15, root, 'rear-bench-back');
    benchBack.rotation.x = 0.12;
  }
  if (kind === 'bus') {
    for (let row = 0; row < 7; row++) {
      const z = -2.2 + row * 1.05;
      if (z > cabBack - 0.8) break;
      for (const s of [-1, 1]) seatAt(s * 0.62, z, 'seat-row');
    }
    strut([0.95, 1.1, cabFront + 0.6], [0.95, 2.5, cabFront + 0.6], 0.03, trim); // entry grab rail
  }
  // Interior rear-view + sun visors
  for (const s of [-1, 1]) box(0.42, 0.02, 0.2, cabin, s * W * 0.24, roofY - 0.14, cabFront + 0.55, root, 'sun-visor');

  return root;
}

/** Drive the moving parts + lamp states of a drive vehicle. */
export function updateDriveVehicle(root: THREE.Group, st: DriveVehicleState, dt: number): void {
  const kind = root.userData.kind as DriveKind | undefined;
  const P = kind ? DRIVE_PROFILES[kind] : DRIVE_PROFILES.car;
  // Wheels spin; front pair steers (ride models: 'steering' group).
  root.traverse((o) => {
    if (o.name.startsWith('wheel-') && o.type === 'Group') o.rotation.x -= (st.speed * dt) / P.wheelRadius;
    if (o.name.startsWith('steer-')) o.rotation.y = -st.steering;
    if (o.name === 'steering') o.rotation.y = -st.steering;
  });
  const wheel = root.getObjectByName('steering-wheel');
  if (wheel) wheel.rotation.z = -st.steering * 2.6; // rack ratio feel
  const needle = root.getObjectByName('speed-needle');
  if (needle) {
    const frac = Math.min(1, Math.abs(st.speed) / Math.max(P.topSpeed, 1));
    needle.rotation.z = 2.25 - frac * 4.5; // dial sweep, 0 at lower-left
  }
  const doorD = root.getObjectByName('door-driver');
  if (doorD) doorD.rotation.y = st.doorOpen * 1.05;
  const doorP = root.getObjectByName('door-passenger');
  if (doorP) doorP.rotation.y = -(st.passengerDoorOpen ?? 0) * 1.05;
  const lamps = root.userData.lamps as Record<string, THREE.MeshStandardMaterial> | undefined;
  if (lamps) {
    const night = st.night ?? 0;
    const blink = Math.floor((st.time ?? 0) * 1.6) % 2 === 0;
    lamps.headlamp.emissiveIntensity = st.engineOn ? 0.5 + night * 2.2 : 0.15 + night * 0.4;
    lamps.tailLamp.emissiveIntensity = st.engineOn ? 0.8 : 0.25;
    lamps.brakeLamp.emissiveIntensity = st.brake ? 3.2 : 0.2;
    lamps.reverseLamp.emissiveIntensity = st.reverse ? 2.4 : 0.05;
    lamps.indicatorL.emissiveIntensity = st.indicator === -1 && blink ? 2.6 : 0.1;
    lamps.indicatorR.emissiveIntensity = st.indicator === 1 && blink ? 2.6 : 0.1;
  }
}
