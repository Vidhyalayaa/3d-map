import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIRCRAFT_SPECS, type AircraftClass } from './aircraftPhysics';
import { applyVehicleFinish } from './vehicleFinish';

/**
 * Round 77 — detailed fixed-wing exterior models (prop trainer +
 * small jet), neutral livery, no airline branding. Experience
 * feature like the helicopter; only the two parked player
 * aircraft use this detail level.
 *
 * Static parts are merged per material (one mesh per material),
 * so each aircraft is ~20 draw calls in explore modes and zero
 * in the map bench (explore objects are empty there). Moving
 * parts stay separate named groups: ailerons, elevator, rudder,
 * propeller + blur disc / jet exhaust glow, three gear legs,
 * nav lights, strobe and beacon. Local forward is -Z, origin at
 * the physics origin (gear touches at y = -groundHeightM).
 */

export interface AircraftModelState {
  elevator: number; aileron: number; rudder: number;
  spool: number; gearTransit: number; groundSpeed: number;
  engineOn: boolean; time: number; dt: number;
}

type MatKey = 'paint' | 'accent' | 'dark' | 'glass' | 'rubber' | 'metal' | 'interior';

export function createAircraftModel(kind: AircraftClass): THREE.Group {
  const spec = AIRCRAFT_SPECS[kind];
  const root = new THREE.Group();
  root.name = `player-aircraft-${kind}`;
  root.userData.aircraftKind = kind;
  root.userData.seat = kind === 'prop'
    ? new THREE.Vector3(-0.34, 0.42, -1.55)
    : new THREE.Vector3(-0.36, 0.5, -2.6);

  const mats: Record<MatKey, THREE.Material> = {
    // R96: matte airframe paint (glossy clearcoat read plastic,
    // same verdict as drive vehicles R90); neutral livery kept.
    paint: new THREE.MeshPhysicalMaterial({
      color: '#e9e7df', roughness: 0.42, metalness: 0.08,
      clearcoat: 0.35, clearcoatRoughness: 0.45, envMapIntensity: 0.7,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      color: kind === 'prop' ? '#2e6f8e' : '#5a6b7d', roughness: 0.44,
      metalness: 0.1, clearcoat: 0.3, clearcoatRoughness: 0.5, envMapIntensity: 0.7,
    }),
    dark: new THREE.MeshStandardMaterial({ color: '#26313c', roughness: 0.45, metalness: 0.3 }),
    // R96: glazing is a dielectric — metalness 0.35 tinted every
    // reflection like a mirror foil; clearcoat carries the sheen.
    glass: new THREE.MeshPhysicalMaterial({
      color: '#274b5e', roughness: 0.12, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1,
    }),
    rubber: new THREE.MeshStandardMaterial({ color: '#14181d', roughness: 0.95 }),
    metal: new THREE.MeshStandardMaterial({ color: '#b9c4cc', roughness: 0.35, metalness: 0.7 }),
    interior: new THREE.MeshStandardMaterial({ color: '#4a4238', roughness: 0.9 }),
  };
  // R103 close-up finish: panel dust/soot tone, glass streaks, wet shine.
  const finSeed = kind === 'prop' ? 113 : 127;
  applyVehicleFinish(mats.paint, 'paint', finSeed, spec.groundHeightM);
  applyVehicleFinish(mats.accent, 'paint', finSeed + 1, spec.groundHeightM);
  applyVehicleFinish(mats.glass, 'glass', finSeed + 2, spec.groundHeightM);
  applyVehicleFinish(mats.rubber, 'rubber', finSeed + 3, spec.groundHeightM);
  applyVehicleFinish(mats.metal, 'metal', finSeed + 4, spec.groundHeightM);
  applyVehicleFinish(mats.dark, 'plastic', finSeed + 5, spec.groundHeightM);
  applyVehicleFinish(mats.interior, 'fabric', finSeed + 6, spec.groundHeightM);
  const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  function add(geo: THREE.BufferGeometry, mat: MatKey,
    x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0,
    sx = 1, sy = 1, sz = 1) {
    if (geo.index) geo = geo.toNonIndexed();
    e.set(rx, ry, rz); q.setFromEuler(e);
    m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
    geo.applyMatrix4(m4);
    const list = buckets.get(mat) ?? [];
    list.push(geo); buckets.set(mat, list);
  }
  const box = (w: number, h: number, d: number, mat: MatKey,
    x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  const ellipsoid = (mat: MatKey, x: number, y: number, z: number,
    sx: number, sy: number, sz: number) =>
    add(new THREE.SphereGeometry(1, 22, 15), mat, x, y, z, 0, 0, 0, sx, sy, sz);
  const cyl = (r1: number, r2: number, len: number, mat: MatKey,
    x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 14) =>
    add(new THREE.CylinderGeometry(r1, r2, len, seg), mat, x, y, z, rx, ry, rz);
  /** Strut between two points. */
  function strut(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: MatKey) {
    const d = b.clone().sub(a);
    const geo = new THREE.CylinderGeometry(r, r, d.length(), 8).toNonIndexed();
    const quat = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    m4.compose(a.clone().add(b).multiplyScalar(0.5), quat, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m4);
    const list = buckets.get(mat) ?? [];
    list.push(geo); buckets.set(mat, list);
  }
  /** Horizontal wing polygon (x,z points) with thickness along Y. */
  function wing(points: [number, number][], thickness: number, mat: MatKey, y: number) {
    const shape = new THREE.Shape();
    shape.moveTo(...points[0]);
    points.slice(1).forEach((p) => shape.lineTo(...p));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); geo.translate(0, thickness / 2, 0);
    add(geo, mat, 0, y, 0);
  }
  /** Vertical fin polygon (z,y points) with thickness along X. */
  function fin(points: [number, number][], thickness: number, mat: MatKey) {
    const shape = new THREE.Shape();
    shape.moveTo(...points[0]);
    points.slice(1).forEach((p) => shape.lineTo(...p));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateY(-Math.PI / 2); geo.translate(thickness / 2, 0, 0);
    add(geo, mat, 0, 0, 0);
  }

  const L = spec.lengthM, halfSpan = spec.wingspanM / 2;
  if (kind === 'prop') {
    // High-wing trainer: cowling, cabin, tapered tail cone.
    ellipsoid('paint', 0, -0.05, -3.35, 0.62, 0.58, 1.05); // cowling
    box(0.9, 0.34, 0.5, 'dark', 0, -0.42, -3.95); // intake
    ellipsoid('paint', 0, 0.08, -1.35, 0.78, 0.78, 1.7); // cabin
    ellipsoid('glass', 0, 0.34, -1.95, 0.7, 0.52, 1.05); // windshield + side glass
    box(0.06, 0.5, 1.5, 'paint', 0, 0.62, -1.7); // roof spine / pillar band
    cyl(0.62, 0.2, 3.4, 'paint', 0, 0.22, 1.9, Math.PI / 2 - 0.06); // tail cone
    // Accent cheatline segments following the fuselage taper.
    for (const s of [-1, 1]) {
      box(0.03, 0.16, 2.6, 'accent', s * 0.74, -0.18, -1.6);
      box(0.03, 0.13, 2.4, 'accent', s * 0.5, -0.02, 1.2, 0, s * -0.1);
      // Door outline + handle + step.
      box(0.02, 0.95, 0.03, 'dark', s * 0.77, 0.05, -2.25);
      box(0.02, 0.95, 0.03, 'dark', s * 0.77, 0.05, -1.15);
      box(0.04, 0.04, 0.22, 'metal', s * 0.79, 0.12, -1.3);
      box(0.3, 0.05, 0.42, 'dark', s * 0.82, -0.72, -1.7);
      // Exhaust stub + cooling slots.
      cyl(0.05, 0.05, 0.4, 'metal', s * 0.4, -0.55, -3.1, Math.PI / 2.4);
      for (let i = 0; i < 3; i++) box(0.02, 0.05, 0.34, 'dark', s * 0.62, 0.12 - i * 0.14, -3.3);
      // Wing struts (high-wing trainer signature).
      strut(new THREE.Vector3(s * 0.62, -0.5, -1.5), new THREE.Vector3(s * 2.1, 0.68, -1.35), 0.045, 'paint');
      strut(new THREE.Vector3(s * 0.62, -0.5, -0.7), new THREE.Vector3(s * 2.1, 0.68, -0.85), 0.04, 'paint');
    }
    // Main wing (high) + tips; ailerons are moving groups below.
    wing([[-halfSpan, -0.55], [-0.6, -1.75], [0.6, -1.75], [halfSpan, -0.55],
      [halfSpan, 0.05], [0.6, -0.35], [-0.6, -0.35], [-halfSpan, 0.05]], 0.13, 'paint', 0.78);
    for (const s of [-1, 1]) box(0.5, 0.15, 0.62, 'accent', s * (halfSpan - 0.24), 0.78, -0.26);
    // Tailplane + fin (elevator/rudder move).
    wing([[-1.9, 3.35], [-0.25, 3.05], [0.25, 3.05], [1.9, 3.35],
      [1.9, 3.72], [0.25, 3.55], [-0.25, 3.55], [-1.9, 3.72]], 0.09, 'paint', 0.42);
    fin([[2.9, 0.4], [3.55, 1.75], [4.05, 1.8], [4.1, 0.45]], 0.1, 'paint');
    box(0.12, 0.5, 0.55, 'accent', 0, 1.5, 3.85);
    // Seats + panel visible through the glass.
    for (const sx of [-0.36, 0.36]) {
      box(0.5, 0.12, 0.48, 'interior', sx, -0.28, -1.5);
      box(0.5, 0.72, 0.12, 'interior', sx, 0.05, -1.22, 0.12);
    }
    box(1.25, 0.5, 0.16, 'dark', 0, 0.12, -2.35);
    // Antenna mast + pitot.
    strut(new THREE.Vector3(0, 0.85, -0.6), new THREE.Vector3(0, 1.25, -0.75), 0.016, 'dark');
    strut(new THREE.Vector3(-2.6, 0.68, -1.2), new THREE.Vector3(-2.6, 0.68, -1.65), 0.018, 'metal');
  } else {
    // Small jet: pointed nose, cabin tube, rear engines, T-tail-ish fin.
    add(new THREE.ConeGeometry(0.72, 2.6, 20), 'paint', 0, 0.02, -L / 2 + 1.15, -Math.PI / 2);
    cyl(0.78, 0.62, 6.4, 'paint', 0, 0.08, -0.6, Math.PI / 2, 0, 0, 22);
    cyl(0.62, 0.3, 2.6, 'paint', 0, 0.3, 3.9, Math.PI / 2 - 0.1, 0, 0, 18);
    ellipsoid('glass', 0, 0.42, -3.55, 0.62, 0.42, 1.15); // cockpit glazing
    box(0.07, 0.09, 1.7, 'dark', 0, 0.74, -3.5); // glazing spine
    // Cabin windows + cheatline + door outlines (no lettering).
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        box(0.03, 0.3, 0.42, 'glass', s * 0.76, 0.34, -2.2 + i * 0.78);
      }
      box(0.03, 0.18, 5.6, 'accent', s * 0.78, -0.22, -0.4);
      box(0.02, 1.15, 0.03, 'dark', s * 0.78, 0.05, -2.85);
      box(0.02, 1.15, 0.03, 'dark', s * 0.78, 0.05, -2.15);
      box(0.04, 0.04, 0.24, 'metal', s * 0.8, 0.12, -2.35);
      // Rear engine nacelle + intake lip (exhaust glow moves).
      cyl(0.42, 0.38, 2.0, 'paint', s * 0.92, 0.42, 3.1, Math.PI / 2, 0, 0, 18);
      cyl(0.36, 0.4, 0.24, 'dark', s * 0.92, 0.42, 2.12, Math.PI / 2, 0, 0, 18);
      add(new THREE.CircleGeometry(0.33, 18), 'dark', s * 0.92, 0.42, 2.0, 0, Math.PI);
      strut(new THREE.Vector3(s * 0.55, 0.35, 2.5), new THREE.Vector3(s * 0.9, 0.42, 2.9), 0.09, 'paint');
      // Winglet.
      box(0.07, 0.62, 0.85, 'accent', s * (halfSpan - 0.05), 0.05, 1.55, 0, s * 0.32, s * -0.18);
    }
    // Swept low wing; ailerons move.
    wing([[-halfSpan, 0.85], [-0.7, -1.15], [0.7, -1.15], [halfSpan, 0.85],
      [halfSpan, 1.75], [0.7, 0.75], [-0.7, 0.75], [-halfSpan, 1.75]], 0.15, 'paint', -0.32);
    // Tailplane on the fin + fin (elevator/rudder move).
    wing([[-2.3, 4.55], [-0.2, 4.15], [0.2, 4.15], [2.3, 4.55],
      [2.3, 4.95], [0.2, 4.75], [-0.2, 4.75], [-2.3, 4.95]], 0.1, 'paint', 1.72);
    fin([[3.4, 0.45], [4.35, 2.05], [5.05, 2.1], [5.35, 0.5]], 0.13, 'paint');
    box(0.15, 0.62, 0.7, 'accent', 0, 1.72, 4.85);
    for (const sx of [-0.38, 0.38]) {
      box(0.52, 0.12, 0.5, 'interior', sx, -0.2, -2.6);
      box(0.52, 0.78, 0.12, 'interior', sx, 0.14, -2.3, 0.12);
    }
    box(1.3, 0.52, 0.16, 'dark', 0, 0.2, -3.35);
    strut(new THREE.Vector3(0, 0.85, -1.2), new THREE.Vector3(0, 1.22, -1.35), 0.016, 'dark');
    strut(new THREE.Vector3(0, -0.72, -3.4), new THREE.Vector3(0, -0.95, -3.55), 0.02, 'metal');
  }

  // Merge static buckets: one mesh per material.
  for (const [key, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = `aircraft-static-${key}`;
    mesh.castShadow = true; mesh.receiveShadow = true;
    root.add(mesh);
  }

  const dyn = (geo: THREE.BufferGeometry, mat: THREE.Material,
    parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- Control surfaces (hinged groups) ---
  const wingY = kind === 'prop' ? 0.78 : -0.32;
  const ailZ = kind === 'prop' ? 0.02 : 1.68;
  for (const s of [-1, 1]) {
    const ail = new THREE.Group();
    ail.name = s < 0 ? 'aileron-left' : 'aileron-right';
    ail.position.set(s * (halfSpan - 1.35), wingY, ailZ);
    root.add(ail);
    dyn(new THREE.BoxGeometry(2.3, 0.07, 0.42), mats.paint, ail, 0, 0, 0.21);
    dyn(new THREE.BoxGeometry(0.4, 0.075, 0.42), mats.accent, ail, s * 0.95, 0, 0.21);
  }
  const elev = new THREE.Group();
  elev.name = 'elevator';
  elev.position.set(0, kind === 'prop' ? 0.42 : 1.72, kind === 'prop' ? 3.68 : 4.9);
  root.add(elev);
  dyn(new THREE.BoxGeometry(kind === 'prop' ? 3.6 : 4.4, 0.07, 0.44), mats.paint, elev, 0, 0, 0.22);
  const rud = new THREE.Group();
  rud.name = 'rudder';
  rud.position.set(0, kind === 'prop' ? 1.05 : 1.25, kind === 'prop' ? 4.02 : 5.18);
  root.add(rud);
  dyn(new THREE.BoxGeometry(0.09, kind === 'prop' ? 1.25 : 1.5, 0.5), mats.accent, rud, 0, 0, 0.25);

  // --- Propeller / exhaust glow ---
  if (kind === 'prop') {
    const prop = new THREE.Group();
    prop.name = 'propeller';
    prop.position.set(0, -0.02, -4.28);
    root.add(prop);
    const spinner = dyn(new THREE.ConeGeometry(0.17, 0.5, 14), mats.accent, prop, 0, 0, -0.18);
    spinner.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Group();
      blade.rotation.z = (i * Math.PI * 2) / 3;
      prop.add(blade);
      const b = dyn(new THREE.BoxGeometry(0.13, 1.02, 0.045), mats.dark, blade, 0, 0.58, 0);
      b.rotation.y = 0.42; // blade pitch
      dyn(new THREE.BoxGeometry(0.135, 0.16, 0.05), mats.accent, blade, 0, 1.02, 0);
    }
    const blur = new THREE.Mesh(
      new THREE.CircleGeometry(1.14, 40),
      new THREE.MeshBasicMaterial({
        color: '#cfd6d8', transparent: true, opacity: 0,
        side: THREE.DoubleSide, depthWrite: false,
      }));
    // R96 prop-blur radial density: feathered rim, denser toward
    // the tip (uniform disc read as a solid frisbee). Alpha rides
    // the existing spool-driven material.opacity.
    (blur.material as THREE.MeshBasicMaterial).onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBlurUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlurUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBlurUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float blurR = length(vBlurUv - 0.5) * 2.0;
          diffuseColor.a *= smoothstep(1.0, 0.88, blurR) * (0.30 + 0.70 * smoothstep(0.10, 0.92, blurR));`);
    };
    (blur.material as THREE.MeshBasicMaterial).customProgramCacheKey = () => 'prop-blur-r96';
    blur.name = 'prop-blur';
    blur.position.set(0, -0.02, -4.3);
    blur.visible = false;
    root.add(blur);
  } else {
    for (const s of [-1, 1]) {
      const glow = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.3, 0.85, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#ffb36a', transparent: true, opacity: 0.25,
          side: THREE.DoubleSide, depthWrite: false,
          blending: THREE.AdditiveBlending, // R96: hot gas glows, not orange plastic
        }));
      glow.name = 'exhaust';
      glow.position.set(s * 0.92, 0.42, 4.35);
      glow.rotation.x = Math.PI / 2;
      root.add(glow);
      const core = dyn(new THREE.CircleGeometry(0.3, 16), mats.dark, root, s * 0.92, 0.42, 4.12);
      core.name = 'exhaust-core';
    }
  }

  // --- Landing gear (legs fold back as gearTransit -> 0) ---
  const wheelR = kind === 'prop' ? 0.32 : 0.38;
  const gearY = -spec.groundHeightM + wheelR;
  const gearDefs: [string, number, number][] = kind === 'prop'
    ? [['gear-nose', 0, -2.9], ['gear-left', -0.95, -0.75], ['gear-right', 0.95, -0.75]]
    : [['gear-nose', 0, -3.7], ['gear-left', -1.15, 0.55], ['gear-right', 1.15, 0.55]];
  for (const [name, gx, gz] of gearDefs) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(gx, -0.45, gz);
    root.add(leg);
    const drop = gearY + 0.45;
    const strutMesh = dyn(new THREE.CylinderGeometry(0.055, 0.045, Math.abs(drop), 10),
      mats.metal, leg, 0, drop / 2, 0);
    strutMesh.name = 'gear-strut';
    dyn(new THREE.BoxGeometry(0.16, Math.abs(drop) * 0.55, 0.3), mats.paint, leg, 0, drop * 0.32, 0.05);
    const wheel = new THREE.Group();
    wheel.name = 'gear-wheel';
    wheel.position.set(0, drop, 0);
    leg.add(wheel);
    const tyre = dyn(new THREE.CylinderGeometry(wheelR, wheelR, 0.2, 18), mats.rubber, wheel);
    tyre.rotation.z = Math.PI / 2;
    const hub = dyn(new THREE.CylinderGeometry(wheelR * 0.52, wheelR * 0.52, 0.22, 12), mats.metal, wheel);
    hub.rotation.z = Math.PI / 2;
  }

  // --- Lights: red left, green right, white tail strobe, beacon ---
  const light = (name: string, color: string, x: number, y: number, z: number, r = 0.075) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(r, 10, 8),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.9, roughness: 0.4,
      }));
    mesh.name = name;
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  light('nav-left', '#ff3b30', -halfSpan + 0.05, wingY, kind === 'prop' ? -0.25 : 1.35);
  light('nav-right', '#2ee66b', halfSpan - 0.05, wingY, kind === 'prop' ? -0.25 : 1.35);
  light('strobe', '#ffffff', 0, kind === 'prop' ? 0.5 : 0.65, L / 2 - 0.05, 0.06);
  light('beacon', '#ff3b30', 0, kind === 'prop' ? 0.95 : 0.92, 0.4, 0.06);
  // Landing light in the wing root / nose.
  light('landing-light', '#fff3cf', kind === 'prop' ? -1.4 : 0,
    kind === 'prop' ? 0.72 : -0.35, kind === 'prop' ? -1.55 : -4.6, 0.09);

  return root;
}

/** Animate surfaces, prop/exhaust, gear and lights from physics state. */
export function updateAircraftModel(root: THREE.Group, s: AircraftModelState): void {
  const ailL = root.getObjectByName('aileron-left');
  const ailR = root.getObjectByName('aileron-right');
  // Bank right (aileron +): right aileron up, left down.
  if (ailL) ailL.rotation.x = s.aileron * 0.42;
  if (ailR) ailR.rotation.x = -s.aileron * 0.42;
  const elev = root.getObjectByName('elevator');
  if (elev) elev.rotation.x = -s.elevator * 0.4; // nose up = elevator up
  const rud = root.getObjectByName('rudder');
  if (rud) rud.rotation.y = -s.rudder * 0.45;
  const prop = root.getObjectByName('propeller');
  if (prop) prop.rotation.z -= s.dt * (s.engineOn ? 6 + s.spool * 95 : s.spool * 40);
  const blur = root.getObjectByName('prop-blur') as THREE.Mesh | undefined;
  if (blur) {
    blur.visible = s.spool > 0.22;
    (blur.material as THREE.MeshBasicMaterial).opacity =
      Math.max(0, s.spool - 0.22) * 0.2;
  }
  root.traverse((o) => {
    if (o.name === 'exhaust') {
      const glow = o as THREE.Mesh;
      glow.visible = s.spool > 0.03;
      glow.scale.set(1, 0.5 + s.spool * 1.15, 1);
      (glow.material as THREE.MeshBasicMaterial).opacity = 0.12 + s.spool * 0.5;
    }
    if (o.name.startsWith('gear-') && o.type === 'Group') {
      o.rotation.x = (1 - s.gearTransit) * 1.42; // fold aft into the bay
      o.visible = s.gearTransit > 0.03;
    }
    if (o.name === 'gear-wheel') o.rotation.x -= (s.groundSpeed * s.dt) / 0.34;
  });
  const strobe = root.getObjectByName('strobe') as THREE.Mesh | undefined;
  if (strobe) {
    const mat = strobe.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = s.engineOn && (s.time % 1.1) < 0.07 ? 3.2 : 0.15;
  }
  const beacon = root.getObjectByName('beacon') as THREE.Mesh | undefined;
  if (beacon) {
    const mat = beacon.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = s.engineOn
      ? 0.5 + Math.max(0, Math.sin(s.time * 4.4)) * 1.8 : 0.2;
  }
  for (const name of ['nav-left', 'nav-right', 'landing-light']) {
    const lamp = root.getObjectByName(name) as THREE.Mesh | undefined;
    if (lamp) {
      (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity =
        s.engineOn ? 1.4 : 0.35;
    }
  }
}
