import * as THREE from 'three';
import { CAR_FAMILY, DRIVE_PROFILES, type DriveKind } from './vehicleDrive';
import { POWERTRAINS, blinkAt, headlightIntensity, type IndicatorState } from './vehicleSystems';
import { createRideVehicle } from './rideVehicles';
import { createHeroCar } from './heroCar';
import { bodyStations, bumper, loftBody, roofPanel } from './traffic';
import { applyVehicleFinish } from './vehicleFinish';
import { PAINT_PARAMS, GLASS_PARAMS, CHROME_PARAMS, RUBBER_PARAMS, addContactShadow, bodyMotionFromSuspension, tyreSquash, easeToward, idleShake, wiperAngle } from './vehicleRealism';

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
  indicator: IndicatorState; // left / off / right / hazard
  engineOn: boolean;
  doorOpen: number;      // 0..1 driver door
  passengerDoorOpen?: number;
  night?: number;        // 0..1 headlights
  time?: number;         // s, indicator blink phase
  /** Round 78: tachometer needle 0..1, gear selector tilt,
   *  trunk lid 0..1, suspension corner compression [FL,FR,RL,RR],
   *  emergency light-bar flash phase (seconds, <0 = off). */
  rpm01?: number;
  selector?: 'P' | 'R' | 'N' | 'D' | 'M';
  trunkOpen?: number;
  suspension?: [number, number, number, number];
  lightBar?: number;
  rain?: number; // 0..1 wiper sweep (R104)
}

const PAINTS: Record<DriveKind, string> = {
  car: '#b8bcc2', moto: '#ba3d3b', tempu: '#258d65', bus: '#2e6da4', truck: '#c8641e',
  suv: '#5a6b5d', pickup: '#7a4a2b', emergency: '#eef0f2',
};

function doorZForR85(_kind: DriveKind, P: (typeof DRIVE_PROFILES)[DriveKind]): number {
  return P.seats.driver[2] + 0.52;
}

export function createDriveVehicle(kind: DriveKind, paint?: string): THREE.Group {
  if (kind === 'tempu' || kind === 'moto') {
    // Tempu/motorbike reuse the detailed ride models (rider aboard,
    // handlebar steering group, bench/saddle seats, mirrors, lamps).
    const ride = createRideVehicle(kind === 'tempu' ? 'tuktuk' : 'bike');
    ride.name = `drive-${kind}`;
    ride.userData.kind = kind;
    addHeadlight(ride, kind);
    return ride;
  }
  // Detailed hero car when its optimised GLB is decoded; otherwise the
  // procedural car below. The fallback is silent and keeps every feature.
  if (kind === 'car') {
    const hero = createHeroCar(paint);
    if (hero) {
      addHeadlight(hero, kind);
      return hero;
    }
  }
  const P = DRIVE_PROFILES[kind];
  const root = new THREE.Group();
  root.name = `drive-${kind}`;
  root.userData.kind = kind;
  root.userData.wheelRadius = P.wheelRadius;

  // R104: real dielectric clearcoat paint (R90 matte read dull
  // plastic; sharp clear layer + sky reflection reads as car paint).
  const paintMat = new THREE.MeshPhysicalMaterial({ color: paint ?? PAINTS[kind], ...PAINT_PARAMS });
  const dark = new THREE.MeshStandardMaterial({ color: '#23272c', roughness: .8, metalness: .1 });
  const trim = new THREE.MeshStandardMaterial({ ...CHROME_PARAMS });
  // R104: dark sharp glazing, interior dimly visible through it.
  const glass = new THREE.MeshPhysicalMaterial({ ...GLASS_PARAMS });
  const rubber = new THREE.MeshStandardMaterial({ ...RUBBER_PARAMS });
  const cabin = new THREE.MeshStandardMaterial({ color: '#3a3f45', roughness: .9 });
  const seatMat = new THREE.MeshStandardMaterial({ color: kind === 'bus' ? '#31517a' : '#4a4238', roughness: .95 });
  const headlamp = new THREE.MeshStandardMaterial({ color: '#f4ecd2', emissive: '#ffe9b0', emissiveIntensity: .15 });
  const tailLamp = new THREE.MeshStandardMaterial({ color: '#8e1f24', emissive: '#c1272d', emissiveIntensity: .25 });
  const brakeLamp = new THREE.MeshStandardMaterial({ color: '#a3242c', emissive: '#ff2a30', emissiveIntensity: .2 });
  const reverseLamp = new THREE.MeshStandardMaterial({ color: '#d8dde2', emissive: '#ffffff', emissiveIntensity: .05 });
  const indicatorL = new THREE.MeshStandardMaterial({ color: '#8a5a14', emissive: '#ff9d1c', emissiveIntensity: .1 });
  const indicatorR = indicatorL.clone();
  root.userData.lamps = { headlamp, tailLamp, brakeLamp, reverseLamp, indicatorL, indicatorR };
  // R103 close-up finish (flake/dust/mud/wet) seeded per kind.
  const finSeed = { car: 11, moto: 23, tempu: 37, bus: 41, truck: 53, suv: 67, pickup: 71, emergency: 83 }[kind];
  applyVehicleFinish(paintMat, 'paint', finSeed);
  applyVehicleFinish(glass, 'glass', finSeed + 1);
  applyVehicleFinish(rubber, 'rubber', finSeed + 2);
  applyVehicleFinish(trim, 'metal', finSeed + 3);
  applyVehicleFinish(dark, 'plastic', finSeed + 4);
  applyVehicleFinish(seatMat, 'fabric', finSeed + 5);
  applyVehicleFinish(cabin, 'fabric', finSeed + 6);

  // R104: body shell group — heave/roll/pitch/idle-shake move the
  // body on its suspension while wheels + contact shadow stay planted.
  const body = new THREE.Group();
  body.name = 'r104-body';
  root.add(body);
  root.userData.bodyGroup = body;
  function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = body, name = '') {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    if (name) m.name = name;
    parent.add(m);
    return m;
  }
  const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = body, name = '') =>
    mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent, name);
  function strut(a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material, parent: THREE.Object3D = body) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), d = end.clone().sub(start);
    const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat, 0, 0, 0, parent);
    m.position.copy(start).add(end).multiplyScalar(.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }

  const W = P.width, L = P.length, H = P.height;
  const family = CAR_FAMILY.has(kind);
  // Per-kind cab layout: sedan fastback, tall wagon SUV/emergency,
  // double-cab pickup with open bed, flat-front bus, truck cab.
  const cabFront = family ? -L / 2 + 1.05 : -L / 2 + 0.15;   // windscreen base z
  const cabBack = kind === 'car' ? L / 2 - 0.85
    : kind === 'pickup' ? 0.42
    : kind === 'truck' ? -L / 2 + 1.95
    : family ? L / 2 - 0.18 : L / 2 - 0.1;
  const beltY = kind === 'car' ? 0.95 : family ? 1.04 : 1.55; // window sill height
  const roofY = H - 0.04;
  const axleF = -P.wheelbase / 2, axleR = P.wheelbase / 2;
  const wheelZ = kind === 'bus' ? [-3.4, 3.4] : kind === 'truck' ? [-2.7, 1.9] : [axleF, axleR];

  // --- Body shell: R90 lofted lower body (arch openings over both
  // axles, dropped/tapered nose, tucked tail, rolled shoulders)
  // instead of the slab box; loft forward is +Z, drive forward -Z.
  const bodyLoft = mesh(loftBody(bodyStations({
    len: L, hw: W / 2, y0: 0.3, belt: beltY, noseY: beltY - 0.07, tailY: beltY - 0.02,
    wheelF: -wheelZ[0], wheelR: -wheelZ[1],
    archR: P.wheelRadius + 0.14, archTop: P.wheelRadius * 2 + 0.05,
  }), null), paintMat, 0, 0, 0, body, 'body-lower');
  bodyLoft.rotation.y = Math.PI;
  box(W - 0.2, 0.34, L - 0.3, dark, 0, 0.3, 0, body, 'body-skirt'); // wheel-well / shadow gap
  if (family) {
    // R90: hood/trunk as tapered loft wedges with rolled edges.
    const hood = mesh(loftBody([
      [0, W / 2 - 0.1, 0, 0.045, W / 2 - 0.2], [0.55, W / 2 - 0.07, 0, 0.085, W / 2 - 0.16],
      [1.12, W / 2 - 0.12, -0.035, 0.015, W / 2 - 0.22],
    ], null), paintMat, 0, beltY - 0.05, -L / 2 + 1.14, body, 'hood');
    hood.rotation.y = Math.PI;
    if (kind === 'car') {
      mesh(loftBody([
        [0, W / 2 - 0.12, -0.03, 0.02, W / 2 - 0.22], [0.45, W / 2 - 0.08, 0, 0.07, W / 2 - 0.17],
        [0.82, W / 2 - 0.1, 0, 0.05, W / 2 - 0.19],
      ], null), paintMat, 0, beltY - 0.01, L / 2 - 0.84, body, 'trunk');
    }
  }
  if (kind === 'pickup') {
    // Open load bed behind the double cab (matches traffic variant 1).
    const bedZ0 = cabBack + 0.06, bedZ1 = L / 2 - 0.04, bedLen = bedZ1 - bedZ0;
    box(W - 0.12, 0.1, bedLen, dark, 0, 0.92, (bedZ0 + bedZ1) / 2, body, 'cargo-floor');
    for (const sd of [-1, 1]) box(0.07, 0.48, bedLen, paintMat, sd * (W / 2 - 0.05), 1.18, (bedZ0 + bedZ1) / 2, body, 'cargo-wall');
    box(W - 0.12, 0.62, 0.07, paintMat, 0, 1.24, bedZ0, body, 'cargo-headboard');
    for (let i = 0; i < 4; i++) box(W - 0.3, 0.04, 0.06, dark, 0, 0.99, bedZ0 + 0.3 + i * (bedLen - 0.5) / 3);
  }
  if (kind === 'suv' || kind === 'emergency') {
    // Roof rails + side steps: tall-wagon silhouette, not a recolor.
    for (const sd of [-1, 1]) {
      strut([sd * (W / 2 - 0.22), H + 0.02, cabFront + 0.5], [sd * (W / 2 - 0.22), H + 0.02, cabBack - 0.3], 0.03, trim);
      box(0.16, 0.05, 1.9, dark, sd * (W / 2 + 0.03), 0.34, 0.1, body, 'side-step');
    }
  }
  if (kind === 'emergency') {
    // Plain markings only: pale body, plain blue stripe, light
    // bar, bull bar. No agency name or livery text invented.
    const stripe = new THREE.MeshStandardMaterial({ color: '#2456a8', roughness: .45 });
    for (const sd of [-1, 1]) box(0.02, 0.22, L - 0.5, stripe, sd * (W / 2 + 0.005), 0.78, 0, body, 'plain-stripe');
    const barRed = new THREE.MeshStandardMaterial({ color: '#7a1016', emissive: '#ff2020', emissiveIntensity: 0.3 });
    const barBlue = new THREE.MeshStandardMaterial({ color: '#102a7a', emissive: '#2040ff', emissiveIntensity: 0.3 });
    root.userData.lightBar = { red: barRed, blue: barBlue };
    box(1.2, 0.07, 0.32, dark, 0, H + 0.05, cabFront + 0.85, body, 'lightbar-base');
    box(0.52, 0.14, 0.28, barRed, -0.3, H + 0.15, cabFront + 0.85, body, 'lightbar-red');
    box(0.52, 0.14, 0.28, barBlue, 0.3, H + 0.15, cabFront + 0.85, body, 'lightbar-blue');
    for (const sd of [-1, 1]) strut([sd * 0.55, 0.3, -L / 2 - 0.16], [sd * 0.55, 0.85, -L / 2 - 0.16], 0.035, dark);
    strut([-0.55, 0.85, -L / 2 - 0.16], [0.55, 0.85, -L / 2 - 0.16], 0.035, dark);
    strut([-0.55, 0.55, -L / 2 - 0.16], [0.55, 0.55, -L / 2 - 0.16], 0.03, dark);
  }
  if (kind === 'truck') {
    // Cargo bed with side walls behind the cab (open load bed).
    const bedZ0 = cabBack + 0.15, bedZ1 = L / 2 - 0.05, bedLen = bedZ1 - bedZ0;
    box(W - 0.1, 0.12, bedLen, dark, 0, 1.02, (bedZ0 + bedZ1) / 2, body, 'cargo-floor');
    for (const s of [-1, 1]) box(0.07, 0.85, bedLen, paintMat, s * (W / 2 - 0.05), 1.5, (bedZ0 + bedZ1) / 2, body, 'cargo-wall');
    box(W - 0.1, 0.85, 0.07, paintMat, 0, 1.5, bedZ1, body, 'cargo-tailgate');
    box(W - 0.1, 1.5, 0.07, paintMat, 0, 1.8, bedZ0, body, 'cargo-headboard');
    for (let i = 0; i < 5; i++) box(W - 0.04, 0.06, 0.05, dark, 0, 1.18 + i * 0.18, bedZ1 + 0.01);
  }
  // Roof + pillars + glazing band
  const cabLen = cabBack - cabFront;
  const roofMesh = mesh(roofPanel(-cabLen / 2 - 0.12, cabLen / 2 + 0.12, W / 2 - 0.08, roofY), paintMat, 0, 0, (cabFront + cabBack) / 2, body, 'roof');
  roofMesh.rotation.y = Math.PI;
  const glassH = roofY - beltY - 0.05;
  const wind = box(W - 0.24, glassH + 0.18, 0.03, glass, 0, beltY + glassH / 2, cabFront + 0.12, body, 'windscreen');
  wind.rotation.x = kind === 'car' ? -0.42 : family ? -0.3 : -0.1;
  const rearGlass = box(W - 0.3, glassH, 0.03, glass, 0, beltY + glassH / 2, cabBack - 0.04, body, 'rear-glass');
  rearGlass.rotation.x = kind === 'car' ? 0.35 : kind === 'pickup' ? 0.02 : family ? 0.1 : 0.04;
  for (const s of [-1, 1]) {
    box(0.03, glassH, cabLen - 0.1, glass, s * (W / 2 - 0.1), beltY + glassH / 2, (cabFront + cabBack) / 2, body, 'side-glass');
    // A/B/C pillars
    strut([s * (W / 2 - 0.09), beltY, cabFront + 0.3], [s * (W / 2 - 0.14), roofY, cabFront + 0.55], 0.045, paintMat);
    box(0.07, glassH + 0.1, 0.09, paintMat, s * (W / 2 - 0.09), beltY + glassH / 2, (cabFront + cabBack) / 2 + (family ? 0.25 : 0));
    strut([s * (W / 2 - 0.09), beltY, cabBack - 0.25], [s * (W / 2 - 0.14), roofY, cabBack - 0.45], 0.05, paintMat);
    // Mirrors on stalks
    strut([s * (W / 2 - 0.05), beltY + 0.22, cabFront + 0.32], [s * (W / 2 + 0.16), beltY + 0.3, cabFront + 0.3], 0.025, dark);
    box(0.06, 0.2, 0.3, dark, s * (W / 2 + 0.19), beltY + 0.3, cabFront + 0.3, root, s > 0 ? 'mirror-right' : 'mirror-left');
    box(0.02, 0.17, 0.26, trim, s * (W / 2 + 0.16), beltY + 0.3, cabFront + 0.3);
    // Side indicator + fuel cap + sill
    box(0.03, 0.07, 0.16, s > 0 ? indicatorR : indicatorL, s * (W / 2 + 0.01), beltY - 0.18, cabFront + 0.15);
    if (family && s > 0) {
      const cap = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), paintMat, s * (W / 2 + 0.005), beltY - 0.25, L / 2 - 0.75);
      cap.rotation.z = Math.PI / 2;
    }
  }
  // Wipers parked at windscreen base
  for (const s of [-1, 1]) {
    const wiper = box(0.035, 0.02, 0.55, dark, s * W * 0.22, beltY + 0.1, cabFront - 0.02, body, s > 0 ? 'wiper-right' : 'wiper');
    wiper.rotation.set(kind === 'car' ? -0.42 : family ? -0.3 : -0.1, s * 0.5, 0);
  }

  // --- Front / rear faces: lamps, grille, bumpers, blank plates ---
  const frontZ = -L / 2 - 0.01, rearZ = L / 2 + 0.01;
  const lampY = family ? 0.72 : 0.92;
  for (const s of [-1, 1]) {
    box(W * 0.34, 0.22, 0.05, dark, s * W * 0.32, lampY, frontZ + 0.015, body, 'r90-lamp-housing');
    box(W * 0.3, 0.17, 0.06, headlamp, s * W * 0.32, lampY, frontZ, body, 'headlamp');
    box(0.14, 0.12, 0.06, s > 0 ? indicatorR : indicatorL, s * (W / 2 - 0.1), lampY, frontZ, body, 'indicator-front');
    box(W * 0.28, 0.15, 0.06, tailLamp, s * W * 0.33, lampY + 0.06, rearZ, body, 'taillamp');
    box(W * 0.2, 0.09, 0.065, brakeLamp, s * W * 0.33, lampY + 0.06, rearZ, body, 'brake-lamp');
    box(0.13, 0.1, 0.065, reverseLamp, s * W * 0.14, lampY + 0.02, rearZ, body, 'reverse-lamp');
    box(0.13, 0.1, 0.065, s > 0 ? indicatorR : indicatorL, s * (W / 2 - 0.1), lampY + 0.02, rearZ, body, 'indicator-rear');
  }
  box(W * 0.42, 0.2, 0.05, dark, 0, lampY - 0.05, frontZ, body, 'grille');
  for (let i = 0; i < 3; i++) box(W * 0.4, 0.025, 0.055, trim, 0, lampY - 0.12 + i * 0.07, frontZ);
  const bf = mesh(bumper(L, W / 2 + 0.01, 0.24, 0.52, true), dark, 0, 0, 0, body, 'bumper-front');
  bf.rotation.y = Math.PI;
  const br = mesh(bumper(L, W / 2 + 0.01, 0.26, 0.54, false), dark, 0, 0, 0, body, 'bumper-rear');
  br.rotation.y = Math.PI;
  box(0.46, 0.13, 0.03, trim, 0, 0.52, frontZ - 0.02, body, 'plate-front'); // blank plate
  box(0.46, 0.13, 0.03, trim, 0, 0.58, rearZ + 0.02, body, 'plate-rear');
  // Exhaust outlet + soot-dark tip
  const [exX, exY] = POWERTRAINS[kind].exhaustAt;
  const exhaust = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.22, 10), trim, exX, exY, rearZ - 0.05, body, 'exhaust');
  exhaust.rotation.x = Math.PI / 2;
  // R85: DRL strips + projector rings + fog lamps, plain plate
  // recesses, bumper seams, exhaust bore, character crease +
  // chrome window trim + door shut lines on both flanks.
  for (const s of [-1, 1]) {
    box(W * 0.28, 0.035, 0.065, headlamp, s * W * 0.32, lampY + 0.07, frontZ, body, 'r85-drl');
    const proj = mesh(new THREE.TorusGeometry(0.055, 0.014, 6, 18), trim, s * W * 0.32, lampY - 0.01, frontZ - 0.02, body, 'r85-projector-ring');
    void proj;
    const fog = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), headlamp, s * (W / 2 - 0.22), 0.36, frontZ, body, 'r85-fog-lamp');
    fog.rotation.x = Math.PI / 2;
    box(W * 0.24, 0.04, 0.065, tailLamp, s * W * 0.33, 0.34, rearZ, body, 'r85-rear-reflector');
    box(0.02, 0.03, L - 0.7, trim, s * (W / 2 + 0.005), beltY * 0.84, 0, body, 'r85-character-crease');
    box(0.02, 0.025, cabLen - 0.15, trim, s * (W / 2 - 0.08), beltY + 0.02, (cabFront + cabBack) / 2, body, 'r85-window-trim');
    box(0.015, beltY - 0.36, 0.02, dark, s * (W / 2 + 0.004), (beltY + 0.34) / 2, doorZForR85(kind, P), body, 'r85-door-shut');
  }
  // R106 physical close-up details (generic Nepali fitments, no
  // logos/text): window rain visors, mirror indicator strips,
  // bumper corner rubbing strips, door edge guards, sill scuff
  // plates — flat flanks/bumpers were the remaining toy tell.
  for (const s of [-1, 1]) {
    if (family) {
      const visor = box(0.1, 0.025, cabLen - 0.35, dark, s * (W / 2 - 0.04), roofY - 0.09, (cabFront + cabBack) / 2, body, 'r106-rain-visor');
      visor.rotation.z = s * 0.18;
    }
    box(0.02, 0.035, 0.24, s > 0 ? indicatorR : indicatorL, s * (W / 2 + 0.225), beltY + 0.3, cabFront + 0.3, body, 'r106-mirror-indicator');
    box(0.34, 0.07, 0.03, dark, s * (W / 2 - 0.24), 0.4, frontZ - 0.035, body, 'r106-bumper-rub-front');
    box(0.34, 0.07, 0.03, dark, s * (W / 2 - 0.24), 0.42, rearZ + 0.035, body, 'r106-bumper-rub-rear');
    box(0.025, beltY - 0.42, 0.035, dark, s * (W / 2 + 0.012), (beltY + 0.36) / 2, doorZForR85(kind, P) + 0.55, body, 'r106-door-edge-guard');
    box(0.1, 0.03, cabLen - 0.3, trim, s * (W / 2 - 0.02), 0.36, (cabFront + cabBack) / 2, body, 'r106-sill-scuff');
  }
  box(0.56, 0.19, 0.02, dark, 0, 0.52, frontZ - 0.005, body, 'r85-plate-recess-front');
  box(0.56, 0.19, 0.02, dark, 0, 0.58, rearZ + 0.005, body, 'r85-plate-recess-rear');
  box(W - 0.1, 0.02, 0.02, dark, 0, 0.5, frontZ - 0.03, body, 'r85-bumper-seam-front');
  box(W - 0.1, 0.02, 0.02, dark, 0, 0.52, rearZ + 0.03, body, 'r85-bumper-seam-rear');
  const bore = mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 10), dark, exX, exY, rearZ + 0.05, body, 'r85-exhaust-bore');
  bore.rotation.x = Math.PI / 2;

  // --- Wheels: tyre, rim spokes, hub; front pair steers ---
  for (const s of [-1, 1]) for (let a = 0; a < 2; a++) {
    const front = a === 0;
    const steerGroup = new THREE.Group();
    steerGroup.name = front ? `steer-${s > 0 ? 'right' : 'left'}` : `wheel-fixed-${s > 0 ? 'right' : 'left'}`;
    steerGroup.position.set(s * (W / 2 - 0.12), P.wheelRadius, wheelZ[a]);
    root.add(steerGroup);
    const wheel = new THREE.Group();
    wheel.name = `wheel-${s > 0 ? 'right' : 'left'}-${front ? 'front' : 'rear'}`;
    steerGroup.add(wheel);
    // R90: lathe-profile tyre (rounded shoulders, sidewall step)
    // + dished rim with brake disc behind the spokes.
    const R = P.wheelRadius;
    const tyrePts = [[0.6, -0.115], [0.86, -0.125], [0.98, -0.09], [1, -0.035], [1, 0.035], [0.98, 0.09], [0.86, 0.125], [0.6, 0.115]]
      .map(([r, y]) => new THREE.Vector2(r * R, y));
    const tyre = mesh(new THREE.LatheGeometry(tyrePts, 28), rubber, 0, 0, 0, wheel, 'tyre');
    tyre.rotation.z = Math.PI / 2;
    const rimPts = [[0.16, -0.1], [0.52, -0.118], [0.6, -0.07], [0.6, 0.07], [0.52, 0.118], [0.16, 0.1]]
      .map(([r, y]) => new THREE.Vector2(r * R, y));
    const rim = mesh(new THREE.LatheGeometry(rimPts, 24), trim, 0, 0, 0, wheel, 'rim');
    rim.rotation.z = Math.PI / 2;
    const disc = mesh(new THREE.CylinderGeometry(R * 0.42, R * 0.42, 0.03, 20), trim, 0, 0, 0, wheel, 'r90-brake-disc');
    disc.rotation.z = Math.PI / 2;
    // R104: slim tapered spokes (0.26 m slabs hid the rim), lug
    // nuts, rim lip, visible brake caliper behind the spokes.
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const spoke = box(0.2, P.wheelRadius * 0.52, 0.055, trim, 0, Math.cos(ang) * P.wheelRadius * 0.32, Math.sin(ang) * P.wheelRadius * 0.32, wheel, 'r104-spoke');
      spoke.rotation.x = -ang;
      const lug = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.29, 6), dark, 0, Math.cos(ang) * 0.045, Math.sin(ang) * 0.045, wheel, 'r104-lug-nut');
      lug.rotation.z = Math.PI / 2;
    }
    for (const fx of [-0.12, 0.12]) {
      const lip = mesh(new THREE.TorusGeometry(P.wheelRadius * 0.6, 0.014, 6, 28), trim, fx, 0, 0, wheel, 'r104-rim-lip');
      lip.rotation.y = Math.PI / 2;
    }
    box(0.16, P.wheelRadius * 0.34, 0.09, brakeLamp, 0, P.wheelRadius * 0.3, -P.wheelRadius * 0.28, wheel, 'r104-brake-caliper');
    const hub = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.27, 10), dark, 0, 0, 0, wheel, 'hub');
    hub.rotation.z = Math.PI / 2;
    // R85 close-up: tread blocks around the band, raised sidewall
    // rings + plain tick ring (no lettering), valve stem, mudflap
    // behind each wheel. All inside the tyre envelope / above ground.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tb = box(0.25, 0.025, 0.08, rubber, 0, Math.cos(a) * (P.wheelRadius - 0.032), Math.sin(a) * (P.wheelRadius - 0.032), wheel, 'r85-tread-block');
      tb.rotation.x = -a + (i % 2 ? 0.18 : -0.18);
    }
    for (const fx of [-0.125, 0.125]) {
      const ring = mesh(new THREE.TorusGeometry(P.wheelRadius * 0.82, 0.012, 6, 28), rubber, fx, 0, 0, wheel, 'r85-sidewall-ring');
      ring.rotation.y = Math.PI / 2;
    }
    const valve = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6), dark, s * 0.13, P.wheelRadius * 0.62, 0, wheel, 'r85-valve-stem');
    valve.rotation.z = Math.PI / 2;
    box(0.26, 0.3, 0.03, dark, s * (W / 2 - 0.12), 0.22, wheelZ[a] + P.wheelRadius + 0.1, body, 'r85-mudflap');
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
    body.add(hinge);
    const panel = box(0.05, beltY - 0.3, 1.04, paintMat, 0, (beltY + 0.3) / 2, 0.52, hinge, 'door-panel');
    void panel;
    box(0.03, beltY - 0.42, 0.94, cabin, -s * 0.045, (beltY + 0.34) / 2, 0.52, hinge, 'door-card');
    box(0.04, 0.05, 0.22, trim, s * 0.04, beltY - 0.16, 0.88, hinge, 'door-handle');
    box(0.03, glassH - 0.04, 0.92, glass, 0, beltY + glassH / 2, 0.52, hinge, 'door-glass');
    box(0.05, 0.06, 1.0, paintMat, 0, roofY - 0.06, 0.52, hinge, 'door-frame');
  }

  // --- Interior (§7): dash, wheel, cluster, seats, console ---
  const dashZ = cabFront + 0.42;
  // CAR FIX: the dash top sat at beltY + 0.2, level with the driver's
  // eye (car: 1.19 m vs eye 1.18 m), so the cockpit view was all dash
  // and roof header with no road. Real dashboards top out near the
  // window sill: drop it so the windscreen shows the street.
  const dashY = beltY - 0.06;
  box(W - 0.3, 0.22, 0.42, cabin, 0, dashY, dashZ, body, 'dashboard');
  // CAR FIX: interior trim over the body shell's top face. The lower
  // body is a solid loft up to the sill, so from the driver's seat the
  // whole cabin floor/sill read as bare exterior paint. A dark trim
  // panel just above the sill, inside the glass, makes it an interior.
  box(W - 0.26, 0.012, Math.max(0.4, cabBack - dashZ - 0.1), cabin, 0, beltY + 0.008, (dashZ + 0.1 + cabBack) / 2, body, 'cabin-trim');
  box(W - 0.34, 0.05, 0.46, dark, 0, dashY + 0.13, dashZ, body, 'dash-top');
  for (let i = -1; i <= 1; i++) box(0.24, 0.07, 0.03, dark, i * W * 0.28, dashY + 0.04, dashZ + 0.22, body, 'vent');
  box(0.34, 0.2, 0.03, dark, -W * 0.18, dashY + 0.02, dashZ + 0.22, body, 'centre-screen');
  // Instrument cluster in front of the driver (+X) with live needle
  const cluster = new THREE.Group();
  cluster.name = 'instrument-cluster';
  cluster.position.set(P.seats.driver[0], dashY + 0.1, dashZ + 0.18);
  cluster.rotation.x = -0.35;
  body.add(cluster);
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
  // Round 78: tachometer needle on the second dial + gear lamp.
  const tachPivot = new THREE.Group();
  tachPivot.name = 'tach-needle';
  tachPivot.position.set(-0.11, 0, 0.045);
  cluster.add(tachPivot);
  box(0.012, 0.065, 0.008, indicatorR, 0, 0.028, 0, tachPivot, 'needle');
  const gearLamp = new THREE.MeshStandardMaterial({ color: '#12351c', emissive: '#2fe07a', emissiveIntensity: 0.4 });
  root.userData.gearLamp = gearLamp;
  box(0.07, 0.045, 0.02, gearLamp, 0, -0.055, 0.04, cluster, 'gear-indicator');
  // Steering wheel on a tilted column, turns with steering input
  const column = new THREE.Group();
  column.name = 'steering-column';
  column.position.set(P.seats.driver[0], dashY + 0.02, dashZ + 0.34);
  column.rotation.x = -0.5;
  body.add(column);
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
  // CAR FIX: hung at roofY - 0.22 the mirror sat at the driver's eye
  // height (car: 1.19 m vs eye 1.18 m), a dark block in the middle of the
  // windscreen. It now hangs from the headliner, above the eye line.
  box(0.24, 0.07, 0.03, dark, 0, roofY - 0.1, cabFront + 0.5, body, 'rearview-mirror');
  // Centre console + gear selector + handbrake + pedals
  if (family || kind === 'truck') {
    box(0.34, 0.3, 0.95, cabin, 0, 0.62, dashZ + 0.75, body, 'console');
    const lever = new THREE.Group();
    lever.name = 'gear-selector';
    lever.position.set(0, 0.78, dashZ + 0.55);
    body.add(lever);
    strut([0, 0, 0], [0, 0.2, 0.04], 0.02, trim, lever);
    mesh(new THREE.SphereGeometry(0.045, 10, 8), dark, 0, 0.22, 0.045, lever, 'gear-knob');
    strut([0.12, 0.72, dashZ + 0.95], [0.12, 0.86, dashZ + 1.05], 0.025, dark);
  }
  for (let i = 0; i < 3; i++) {
    const pedal = box(0.09, 0.16, 0.03, dark, P.seats.driver[0] - 0.14 + i * 0.14, 0.42, dashZ + 0.28, body, 'pedal');
    pedal.rotation.x = -0.5;
  }
  // Seats: driver + passenger (+ rear bench / bus rows)
  const seatAt = (x: number, z: number, name: string) => {
    const g = new THREE.Group(); g.name = name; g.position.set(x, 0, z); body.add(g);
    const baseY = kind === 'car' ? 0.55 : family ? 0.7 : 1.05;
    box(0.52, 0.14, 0.52, seatMat, 0, baseY, 0, g, 'seat-cushion');
    const back = box(0.52, 0.68, 0.13, seatMat, 0, baseY + 0.4, 0.3, g, 'seat-back');
    back.rotation.x = 0.14;
    box(0.26, 0.16, 0.1, seatMat, 0, baseY + 0.85, 0.36, g, 'headrest');
    // R85: cushion/back stitch seams + side bolster shading strips.
    for (const sx of [-0.16, 0.16]) {
      box(0.015, 0.02, 0.46, dark, sx, baseY + 0.075, 0, g, 'r85-seat-stitch');
      const bs = box(0.015, 0.56, 0.02, dark, sx, baseY + 0.4, 0.245, g, 'r85-seat-stitch');
      bs.rotation.x = 0.14;
    }
    for (const sx of [-0.27, 0.27]) {
      const bol = box(0.09, 0.16, 0.5, seatMat, sx, baseY + 0.06, 0, g, 'r104-seat-bolster');
      bol.rotation.z = sx > 0 ? -0.35 : 0.35;
      const bolB = box(0.09, 0.6, 0.14, seatMat, sx, baseY + 0.4, 0.29, g, 'r104-seat-bolster-back');
      bolB.rotation.set(0.14, 0, sx > 0 ? -0.3 : 0.3);
    }
    box(0.4, baseY - 0.1, 0.4, dark, 0, (baseY - 0.05) / 2 + 0.1, 0, g, 'seat-pedestal');
    return g;
  };
  seatAt(P.seats.driver[0], P.seats.driver[2] + 0.05, 'seat-driver');
  seatAt(P.seats.passenger[0], P.seats.passenger[2] + 0.05, 'seat-passenger');
  if (family) {
    const benchY = kind === 'car' ? 0.58 : 0.73;
    box(W - 0.5, 0.16, 0.55, seatMat, 0, benchY, cabBack - 0.45, body, 'rear-bench');
    const benchBack = box(W - 0.5, 0.62, 0.14, seatMat, 0, benchY + 0.37, cabBack - 0.15, body, 'rear-bench-back');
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
  // Stowed flush against the headliner (they hung 10 cm above the eye
  // and filled the top of the cockpit view).
  for (const s of [-1, 1]) box(0.42, 0.02, 0.2, cabin, s * W * 0.24, roofY - 0.035, cabFront + 0.4, body, 'sun-visor');

  // Round 78: opening trunk / tailgate / luggage door on a hinge
  // pivot (storage contents are R79; the aperture + capacity
  // model land now). Car/SUV/emergency lid lifts at the rear,
  // pickup/truck tailgate drops, bus side luggage door swings.
  const trunkPivot = new THREE.Group();
  trunkPivot.name = 'trunk-lid';
  if (kind === 'bus') {
    trunkPivot.position.set(W / 2 + 0.01, 0.95, 2.6);
    box(0.04, 0.62, 1.7, paintMat, 0, -0.31, 0, trunkPivot, 'luggage-door');
    box(0.05, 0.06, 0.3, trim, 0.02, -0.55, 0.6, trunkPivot, 'trunk-handle');
  } else if (kind === 'pickup' || kind === 'truck') {
    const gateH = kind === 'pickup' ? 0.48 : 0.85;
    trunkPivot.position.set(0, (kind === 'pickup' ? 0.94 : 1.08), L / 2 - 0.04);
    box(W - 0.12, gateH, 0.06, paintMat, 0, gateH / 2, 0, trunkPivot, 'tailgate');
    box(0.3, 0.05, 0.04, trim, 0, gateH - 0.08, 0.05, trunkPivot, 'trunk-handle');
  } else {
    trunkPivot.position.set(0, beltY + 0.28, cabBack - 0.1);
    const lid = box(W - 0.2, 0.06, L / 2 - cabBack + 0.35, paintMat, 0, -0.1, (L / 2 - cabBack + 0.35) / 2, trunkPivot, 'trunk-panel');
    lid.rotation.x = kind === 'car' ? -0.1 : 0.32;
    box(0.3, 0.05, 0.04, trim, 0, -0.16, L / 2 - cabBack + 0.28, trunkPivot, 'trunk-handle');
  }
  body.add(trunkPivot);
  // R104 grounding + close-up geometry: soft contact shadow,
  // splitter/diffuser, hood shut lines, shark-fin, arch trim,
  // lamp lens depth (reflector bowls behind clear lens strips).
  addContactShadow(root, W, L, kind === 'bus' || kind === 'truck' ? 0.5 : 0.44);
  box(W - 0.16, 0.07, 0.34, dark, 0, 0.2, -L / 2 + 0.1, body, 'r104-splitter');
  box(W - 0.3, 0.16, 0.22, dark, 0, 0.26, L / 2 - 0.06, body, 'r104-diffuser');
  for (let i = -2; i <= 2; i++) box(0.03, 0.13, 0.2, dark, i * W * 0.16, 0.24, L / 2 - 0.04, body, 'r104-diffuser-fin');
  if (family) {
    for (const s of [-1, 1]) box(0.018, 0.014, 1.06, dark, s * (W / 2 - 0.2), beltY + 0.015, -L / 2 + 0.62, body, 'r104-hood-shut');
    const fin = box(0.035, 0.11, 0.24, paintMat, 0, roofY + 0.045, cabBack - 0.42, body, 'r104-shark-fin');
    fin.rotation.x = 0.35;
  }
  for (const s of [-1, 1]) for (const wz of wheelZ) {
    const trimArch = mesh(new THREE.TorusGeometry(P.wheelRadius + 0.1, 0.028, 6, 16, Math.PI), dark, s * (W / 2 + 0.005), P.wheelRadius + 0.02, wz, body, 'r104-arch-trim');
    trimArch.rotation.y = Math.PI / 2;
  }
  const lens = new THREE.MeshPhysicalMaterial({ color: '#e8f0f2', roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.8, transparent: true, opacity: 0.28, depthWrite: false });
  for (const s of [-1, 1]) {
    box(W * 0.31, 0.18, 0.018, lens, s * W * 0.32, lampY, frontZ - 0.045, body, 'r104-headlamp-lens');
    for (const dx of [-0.09, 0.09]) {
      const bowl = mesh(new THREE.CylinderGeometry(0.052, 0.03, 0.05, 14), trim, s * W * 0.32 + dx, lampY, frontZ - 0.02, body, 'r104-reflector-bowl');
      bowl.rotation.x = Math.PI / 2;
    }
    box(W * 0.29, 0.16, 0.018, lens, s * W * 0.33, lampY + 0.06, rearZ + 0.045, body, 'r104-taillamp-lens');
    for (let i = 0; i < 3; i++) box(0.018, 0.13, 0.02, dark, s * W * 0.33 + (i - 1) * W * 0.09, lampY + 0.06, rearZ + 0.04, body, 'r104-tail-segment');
  }
  addHeadlight(root, kind);
  return root;
}

/** Round 78: one real SpotLight cone for the player vehicle at
 *  night (explore drive mode only — never in the map bench, so
 *  the draw-call/triangle gate is untouched). Intensity is set
 *  by updateDriveVehicle from the night factor. */
function addHeadlight(root: THREE.Group, kind: DriveKind): void {
  const pt = POWERTRAINS[kind];
  const P = DRIVE_PROFILES[kind];
  const spot = new THREE.SpotLight('#ffe9b8', 0, pt.beamRange, pt.beamAngle, 0.55, 1.1);
  spot.name = 'headlight-beam';
  spot.position.set(0, kind === 'bus' || kind === 'truck' ? 0.95 : 0.75, -P.length / 2);
  spot.castShadow = false;
  const target = new THREE.Object3D();
  target.name = 'headlight-target';
  target.position.set(0, 0.1, -P.length / 2 - pt.beamRange * 0.8);
  root.add(target);
  spot.target = target;
  root.add(spot);
  root.userData.headlight = spot;
}

/** Drive the moving parts + lamp states of a drive vehicle. */
export function updateDriveVehicle(root: THREE.Group, st: DriveVehicleState, dt: number): void {
  const kind = root.userData.kind as DriveKind | undefined;
  const P = kind ? DRIVE_PROFILES[kind] : DRIVE_PROFILES.car;
  // R104: cache moving parts once (was a full traverse per frame).
  type Refs = { wheels: THREE.Object3D[]; steers: THREE.Object3D[] };
  let refs = root.userData.r104refs as Refs | undefined;
  if (!refs) {
    refs = { wheels: [], steers: [] };
    root.traverse((o) => {
      // Match by name, not `type === 'Group'`: GLTFLoader creates Object3D for
      // the hero car's wheel nodes. The exact pattern also keeps the steer
      // groups (wheel-fixed-*) from double-rotating the rear wheels.
      if (/^wheel-(left|right)-(front|rear)$/.test(o.name)) refs!.wheels.push(o);
      if (o.name.startsWith('steer-') || o.name === 'steering') refs!.steers.push(o);
    });
    root.userData.r104refs = refs;
  }
  for (const w of refs.wheels) w.rotation.x -= (st.speed * dt) / P.wheelRadius;
  for (const g of refs.steers) g.rotation.y = -st.steering;
  const wheel = root.getObjectByName('steering-wheel');
  if (wheel) wheel.rotation.z = -st.steering * 2.6; // rack ratio feel
  const needle = root.getObjectByName('speed-needle');
  if (needle) {
    const frac = Math.min(1, Math.abs(st.speed) / Math.max(P.topSpeed, 1));
    needle.rotation.z = 2.25 - frac * 4.5; // dial sweep, 0 at lower-left
  }
  // R104: doors/trunk ease like hinged metal, never snap.
  const anim = (root.userData.r104anim ??= { door: st.doorOpen, doorP: st.passengerDoorOpen ?? 0, trunk: st.trunkOpen ?? 0 }) as
    { door: number; doorP: number; trunk: number };
  anim.door = easeToward(anim.door, st.doorOpen, 7, dt);
  anim.doorP = easeToward(anim.doorP, st.passengerDoorOpen ?? 0, 7, dt);
  anim.trunk = easeToward(anim.trunk, st.trunkOpen ?? 0, 5.5, dt);
  const doorD = root.getObjectByName('door-driver');
  if (doorD) doorD.rotation.y = anim.door * 1.05;
  const doorP = root.getObjectByName('door-passenger');
  if (doorP) doorP.rotation.y = -anim.doorP * 1.05;
  const lamps = root.userData.lamps as Record<string, THREE.MeshStandardMaterial> | undefined;
  if (lamps) {
    const night = st.night ?? 0;
    const blink = blinkAt(st.indicator, st.time ?? 0);
    lamps.headlamp.emissiveIntensity = st.engineOn ? 0.5 + night * 2.2 : 0.15 + night * 0.4;
    lamps.tailLamp.emissiveIntensity = st.engineOn ? 0.8 : 0.25;
    lamps.brakeLamp.emissiveIntensity = st.brake ? 3.2 : 0.2;
    lamps.reverseLamp.emissiveIntensity = st.reverse ? 2.4 : 0.05;
    lamps.indicatorL.emissiveIntensity = blink.leftOn ? 2.6 : 0.1;
    lamps.indicatorR.emissiveIntensity = blink.rightOn ? 2.6 : 0.1;
  }
  // Round 78 cluster + body systems.
  const tach = root.getObjectByName('tach-needle');
  if (tach) tach.rotation.z = 2.25 - Math.min(1, Math.max(0, st.rpm01 ?? 0)) * 4.5;
  const gearLamp = root.userData.gearLamp as THREE.MeshStandardMaterial | undefined;
  if (gearLamp) {
    gearLamp.emissive.set(st.selector === 'R' ? '#ffb02e' : st.selector === 'P' ? '#ff4040' : '#2fe07a');
    gearLamp.emissiveIntensity = st.engineOn ? 1.6 : 0.4;
  }
  const lever = root.getObjectByName('gear-selector');
  if (lever) {
    const tilt = { P: -0.32, R: -0.16, N: 0, D: 0.18, M: 0.3 }[st.selector ?? 'D'];
    lever.rotation.x = tilt;
  }
  const trunk = root.getObjectByName('trunk-lid');
  if (trunk) {
    const open = Math.min(1, Math.max(0, anim.trunk));
    if (kind === 'bus') trunk.rotation.z = -open * 1.25;
    else if (kind === 'pickup' || kind === 'truck') trunk.rotation.x = open * 1.45;
    else trunk.rotation.x = -open * 0.95;
  }
  if (st.suspension) {
    // Visible wheel travel: wheels stay planted, the arch gap
    // closes/opens per corner (steer groups carry the wheels).
    const order = ['steer-left', 'steer-right', 'wheel-fixed-left', 'wheel-fixed-right'];
    order.forEach((name, i) => {
      const g = root.getObjectByName(name);
      if (g) g.position.y = P.wheelRadius - st.suspension![i] * 0.75;
    });
    // R104 tyre squash under corner load.
    const wheelOrder = ['wheel-left-front', 'wheel-right-front', 'wheel-left-rear', 'wheel-right-rear'];
    wheelOrder.forEach((name, i) => {
      const w = root.getObjectByName(name);
      if (w) { const sq = tyreSquash(st.suspension![i]); w.scale.set(sq.bulge, sq.scaleY, 1); }
    });
  }
  // R104 body weight transfer + engine idle shake + wipers.
  const bodyG = root.userData.bodyGroup as THREE.Group | undefined;
  if (bodyG) {
    const bm = bodyMotionFromSuspension(st.suspension, P.wheelbase, P.width);
    const t = st.time ?? 0;
    const shake = idleShake(st.engineOn, st.rpm01 ?? 0.18, st.speed);
    bodyG.position.y = bm.heave + Math.sin(t * 47) * shake;
    bodyG.position.x = Math.sin(t * 39 + 1.3) * shake * 0.6;
    bodyG.rotation.z = bm.roll;
    bodyG.rotation.x = bm.pitch;
  }
  const wAng = wiperAngle(st.rain ?? 0, st.time ?? 0);
  for (const name of ['wiper', 'wiper-right']) {
    const w = root.getObjectByName(name);
    if (w) w.rotation.z = wAng * (name === 'wiper' ? 1 : 0.92);
  }
  const bar = root.userData.lightBar as { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial } | undefined;
  if (bar) {
    const phase = st.lightBar ?? -1;
    const flash = phase >= 0 && Math.sin(phase * 9) > 0;
    bar.red.emissiveIntensity = phase < 0 ? 0.3 : flash ? 3.4 : 0.25;
    bar.blue.emissiveIntensity = phase < 0 ? 0.3 : flash ? 0.25 : 3.4;
  }
  const spot = root.userData.headlight as THREE.SpotLight | undefined;
  if (spot && kind) spot.intensity = headlightIntensity(kind, st.night ?? 0, st.engineOn);
}
