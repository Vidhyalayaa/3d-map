// Builds the heavy source model for the hero car, then
// tools/optimize-assets.mjs compresses it into public/models/cars/hero-car.glb.
//
// Usage: node tools/build-hero-car.mjs [outPath]
//
// This is deliberately a high-resolution source (hundreds of thousands of
// triangles) so the asset pipeline is exercised end to end. It is not shipped.
// Run it directly: no download is needed.
//
// Conventions match src/scene/vehicleDrive.ts and src/scene/driveVehicles.ts:
// metres, forward -Z, up +Y, ground contact Y=0, driver on the right (+X).
// Named nodes are the contract read by updateDriveVehicle():
//   steer-left/right, wheel-fixed-left/right, wheel-<side>-<front|rear>,
//   steering-wheel, door-driver, door-passenger, trunk-lid, wiper, wiper-right,
//   speed-needle, tach-needle, gear-selector, and the body group r104-body.

import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fs from 'node:fs';
import path from 'node:path';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); }, (e) => this.onerror?.(e));
  }
};

const OUT = process.argv[2] || 'assets-source/cars/hero-car-source.glb';

// Body envelope (matches DRIVE_PROFILES.car: 4.3 x 1.82 x 1.5, wheelbase 2.65, wheel R 0.33).
const L = 4.3, W = 1.82, H = 1.5;
const WHEEL_R = 0.33, WHEELBASE = 2.65;
const AXLE_F = -WHEELBASE / 2, AXLE_R = WHEELBASE / 2;

const materials = {
  paint: new THREE.MeshPhysicalMaterial({ name: 'paint', color: '#b3202c', roughness: 0.3, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.06 }),
  glass: new THREE.MeshPhysicalMaterial({ name: 'glass', color: '#1d2c36', roughness: 0.05, transparent: true, opacity: 0.62, depthWrite: false }),
  chrome: new THREE.MeshStandardMaterial({ name: 'chrome', color: '#d7dde2', metalness: 0.95, roughness: 0.16 }),
  rubber: new THREE.MeshStandardMaterial({ name: 'rubber', color: '#101214', roughness: 0.94 }),
  dark: new THREE.MeshStandardMaterial({ name: 'dark', color: '#23272c', roughness: 0.8, metalness: 0.1 }),
  cabin: new THREE.MeshStandardMaterial({ name: 'cabin', color: '#3a3f45', roughness: 0.9 }),
  seat: new THREE.MeshStandardMaterial({ name: 'seat', color: '#4a4238', roughness: 0.95 }),
  caliper: new THREE.MeshStandardMaterial({ name: 'caliper', color: '#b3202c', roughness: 0.4, metalness: 0.2 }),
  headlamp: new THREE.MeshStandardMaterial({ name: 'headlamp', color: '#f4ecd2', emissive: '#ffe9b0', emissiveIntensity: 0.15 }),
  tailLamp: new THREE.MeshStandardMaterial({ name: 'tailLamp', color: '#8e1f24', emissive: '#c1272d', emissiveIntensity: 0.25 }),
  brakeLamp: new THREE.MeshStandardMaterial({ name: 'brakeLamp', color: '#a3242c', emissive: '#ff2a30', emissiveIntensity: 0.2 }),
  reverseLamp: new THREE.MeshStandardMaterial({ name: 'reverseLamp', color: '#d8dde2', emissive: '#ffffff', emissiveIntensity: 0.05 }),
  indicatorL: new THREE.MeshStandardMaterial({ name: 'indicatorL', color: '#8a5a14', emissive: '#ff9d1c', emissiveIntensity: 0.1 }),
  // Slightly different base colour from indicatorL so glTF dedup keeps them separate.
  indicatorR: new THREE.MeshStandardMaterial({ name: 'indicatorR', color: '#8a5a15', emissive: '#ff9d1c', emissiveIntensity: 0.1 }),
  plate: new THREE.MeshStandardMaterial({ name: 'plate', color: '#e8e8e2', roughness: 0.6 }),
};

// Logical part -> full node path in the exported hierarchy.
const NODE_PATH = {
  'r104-body': 'r104-body',
  'door-driver': 'r104-body/door-driver',
  'door-passenger': 'r104-body/door-passenger',
  'trunk-lid': 'r104-body/trunk-lid',
  'steering-wheel': 'r104-body/steering-wheel',
  'wiper': 'r104-body/wiper',
  'wiper-right': 'r104-body/wiper-right',
  'speed-needle': 'r104-body/speed-needle',
  'tach-needle': 'r104-body/tach-needle',
  'gear-selector': 'r104-body/gear-selector',
  'steer-left': 'steer-left',
  'steer-right': 'steer-right',
  'wheel-fixed-left': 'wheel-fixed-left',
  'wheel-fixed-right': 'wheel-fixed-right',
  'wheel-left-front': 'steer-left/wheel-left-front',
  'wheel-right-front': 'steer-right/wheel-right-front',
  'wheel-left-rear': 'wheel-fixed-left/wheel-left-rear',
  'wheel-right-rear': 'wheel-fixed-right/wheel-right-rear',
};
const pathFor = (node) => NODE_PATH[node] ?? 'r104-body';

const buckets = new Map();
function put(node, mat, geo, matrix) {
  if (!materials[mat]) throw new Error(`Unknown material ${mat}`);
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (matrix) g.applyMatrix4(matrix);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const key = `${pathFor(node)}|${mat}`;
  if (!buckets.has(key)) buckets.set(key, []);
  buckets.get(key).push(g);
  geo.dispose();
}

function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

const box = (node, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) =>
  put(node, mat, new THREE.BoxGeometry(w, h, d), T(x, y, z, rx, ry, rz));

const cyl = (node, mat, rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) =>
  put(node, mat, new THREE.CylinderGeometry(rt, rb, h, seg), T(x, y, z, rx, ry, rz));

const sph = (node, mat, r, ws, hs, x, y, z, sx = 1, sy = 1, sz = 1) =>
  put(node, mat, new THREE.SphereGeometry(r, ws, hs), T(x, y, z, 0, 0, 0, sx, sy, sz));

const torus = (node, mat, r, tube, rs, ts, x, y, z, rx = 0, ry = 0, rz = 0) =>
  put(node, mat, new THREE.TorusGeometry(r, tube, rs, ts), T(x, y, z, rx, ry, rz));

function tube(node, mat, points, radius, tubular = 16, radial = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  put(node, mat, new THREE.TubeGeometry(curve, tubular, radius, radial, false), null);
}

/** Closed lofted tube: one ring of points (x,y) per station along z. */
function loftRings(rings, closeCaps = true) {
  const positions = [];
  const indices = [];
  const n = rings[0].points.length;
  for (const ring of rings) {
    for (const [x, y] of ring.points) positions.push(x, y, ring.z);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      const c = (i + 1) * n + j;
      const d = (i + 1) * n + ((j + 1) % n);
      indices.push(a, c, b, b, c, d);
    }
  }
  if (closeCaps) {
    const first = 0;
    const last = (rings.length - 1) * n;
    const centreF = positions.length / 3;
    positions.push(0, rings[0].centreY ?? 0, rings[0].z);
    const centreL = positions.length / 3;
    positions.push(0, rings[rings.length - 1].centreY ?? 0, rings[rings.length - 1].z);
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      indices.push(centreF, first + j, first + j2);
      indices.push(centreL, last + j2, last + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function superRing(halfW, yMin, yMax, segments, squareness = 4) {
  const pts = [];
  const cy = (yMin + yMax) / 2;
  const hh = (yMax - yMin) / 2;
  const exp = 2 / squareness;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const x = halfW * Math.sign(c) * Math.pow(Math.abs(c), exp);
    const y = cy + hh * Math.sign(s) * Math.pow(Math.abs(s), exp);
    pts.push([x, y]);
  }
  return { points: pts, centreY: cy };
}

/** Grid surface from fn(u, v) -> [x, y, z], u across, v along. */
function gridGeometry(rows, cols, fn) {
  const positions = [];
  const indices = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const p = fn(i / cols, j / rows);
      positions.push(p[0], p[1], p[2]);
    }
  }
  const stride = cols + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// BODY (paint, chrome, dark, glass, rubber, interior, lamps)
// ---------------------------------------------------------------------------
const BODY = 'r104-body';

/** Arch cut-out: lifts the bottom of the body shell over each wheel. */
function archLift(z) {
  const w = (zc) => Math.exp(-Math.pow((z - zc) / 0.44, 8));
  return 0.36 * Math.max(w(AXLE_F), w(AXLE_R));
}

// Lower body stations: [z, halfWidth, yBottom, yTop]
const bodyKey = [
  [-2.15, 0.70, 0.44, 0.78],
  [-2.08, 0.80, 0.40, 0.84],
  [-1.90, 0.88, 0.35, 0.90],
  [-1.60, 0.90, 0.33, 0.94],
  [-1.10, 0.91, 0.33, 0.96],
  [-0.60, 0.91, 0.33, 0.97],
  [0.00, 0.91, 0.33, 0.97],
  [0.60, 0.91, 0.33, 0.97],
  [1.10, 0.91, 0.33, 0.96],
  [1.60, 0.90, 0.33, 0.94],
  [1.90, 0.88, 0.35, 0.90],
  [2.08, 0.80, 0.40, 0.84],
  [2.15, 0.70, 0.44, 0.80],
];
function sampleKey(z) {
  for (let i = 0; i < bodyKey.length - 1; i++) {
    const a = bodyKey[i], b = bodyKey[i + 1];
    if (z >= a[0] && z <= b[0]) {
      const t = (z - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
    }
  }
  const last = bodyKey[bodyKey.length - 1];
  return [last[1], last[2], last[3]];
}
/** Resample a polyline to a fixed point count (heavy-source subdivision). */
function resamplePolyline(points, count) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    segs.push(d);
    total += d;
  }
  const out = [];
  let seg = 0, segStart = 0;
  for (let i = 0; i < count; i++) {
    const dist = (i / (count - 1)) * total;
    while (seg < segs.length - 1 && segStart + segs[seg] < dist) { segStart += segs[seg]; seg++; }
    const t = segs[seg] ? Math.min(1, (dist - segStart) / segs[seg]) : 0;
    const a = points[seg], b = points[seg + 1];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

const BODY_SEGMENTS = 320;
const BODY_STATIONS = 241;
const bodyRings = [];
for (let i = 0; i < BODY_STATIONS; i++) {
  const z = -2.15 + (4.3 * i) / (BODY_STATIONS - 1);
  const [halfW, yMin, yMax] = sampleKey(z);
  const lift = archLift(z);
  const ring = superRing(halfW, Math.min(yMax - 0.02, yMin + lift), yMax, BODY_SEGMENTS, 5);
  bodyRings.push({ ...ring, z });
}
put(BODY, 'paint', loftRings(bodyRings), null);

// Dark wheel-well liners + underbody shadow pan.
for (const s of [-1, 1]) for (const z of [AXLE_F, AXLE_R]) {
  cyl(BODY, 'dark', 0.37, 0.37, 0.30, 32, s * 0.72, WHEEL_R, z, 0, 0, Math.PI / 2);
}
box(BODY, 'dark', 1.52, 0.04, 3.7, 0, 0.31, 0);

// Roof: closed thin shell, slightly domed, sitting on the pillars.
const roofRings = [];
for (let i = 0; i < 61; i++) {
  const z = -0.30 + (1.25 * i) / 60;
  const taper = 1 - 0.07 * Math.abs((z - 0.32) / 0.625);
  const ring = superRing(0.665 * taper, 1.432, 1.478, 128, 4);
  roofRings.push({ ...ring, z });
}
put(BODY, 'paint', loftRings(roofRings), null);

// Pillars (paint) + chrome window surrounds.
for (const s of [-1, 1]) {
  tube(BODY, 'paint', [[s * 0.745, 0.97, -0.62], [s * 0.71, 1.18, -0.50], [s * 0.67, 1.38, -0.36], [s * 0.635, 1.44, -0.27]], 0.030, 18, 12);
  tube(BODY, 'paint', [[s * 0.735, 0.97, 0.31], [s * 0.70, 1.2, 0.32], [s * 0.655, 1.43, 0.33]], 0.026, 14, 12);
  tube(BODY, 'paint', [[s * 0.745, 0.97, 1.10], [s * 0.71, 1.18, 1.04], [s * 0.67, 1.38, 0.97], [s * 0.635, 1.44, 0.93]], 0.034, 18, 12);
  // belt-line chrome
  tube(BODY, 'chrome', [[s * 0.75, 0.975, -0.58], [s * 0.74, 0.975, 0.30], [s * 0.745, 0.975, 1.06]], 0.011, 32, 8);
  // roof rail
  tube(BODY, 'chrome', [[s * 0.615, 1.47, -0.2], [s * 0.62, 1.475, 0.3], [s * 0.61, 1.47, 0.88]], 0.012, 20, 8);
}

// Glass: windscreen, rear window, four side panes.
put(BODY, 'glass', gridGeometry(20, 36, (u, v) => {
  const x = (u - 0.5) * 2 * (0.715 + (0.625 - 0.715) * v);
  const y = 0.985 + (1.435 - 0.985) * v;
  const z = -0.625 + (-0.29 + 0.625) * v - 0.028 * Math.sin(Math.PI * v) * (1 - Math.pow((u - 0.5) * 2, 2));
  return [x, y, z];
}), null);
put(BODY, 'glass', gridGeometry(20, 36, (u, v) => {
  const x = (u - 0.5) * 2 * (0.71 + (0.625 - 0.71) * v);
  const y = 0.985 + (1.435 - 0.985) * v;
  const z = 1.095 + (0.93 - 1.095) * v + 0.028 * Math.sin(Math.PI * v) * (1 - Math.pow((u - 0.5) * 2, 2));
  return [x, y, z];
}), null);
for (const s of [-1, 1]) {
  // front side window
  put(BODY, 'glass', gridGeometry(16, 24, (u, v) => {
    const zb = -0.56 + 0.80 * v;           // bottom edge z
    const zt = -0.30 + 0.62 * v;           // top edge z
    const z = zb + (zt - zb) * u;
    const y = 0.99 + 0.41 * u;
    const halfW = 0.742 - 0.085 * u;
    return [s * (halfW + 0.012 * Math.sin(Math.PI * u)), y, z];
  }), null);
  // rear side window
  put(BODY, 'glass', gridGeometry(16, 22, (u, v) => {
    const zb = 0.34 + 0.68 * v;
    const zt = 0.36 + 0.56 * v;
    const z = zb + (zt - zb) * u;
    const y = 0.99 + 0.41 * u;
    const halfW = 0.742 - 0.085 * u;
    return [s * (halfW + 0.012 * Math.sin(Math.PI * u)), y, z];
  }), null);
}

// Hood / trunk seams + panel gaps.
for (const s of [-1, 1]) {
  tube(BODY, 'dark', [[s * 0.66, 0.972, -1.85], [s * 0.69, 0.978, -1.2], [s * 0.70, 0.978, -0.62]], 0.006, 20, 5);
  tube(BODY, 'dark', [[s * 0.67, 0.978, 1.10], [s * 0.68, 0.972, 1.6], [s * 0.64, 0.945, 2.02]], 0.006, 20, 5);
  box(BODY, 'dark', 0.012, 0.34, 0.012, s * 0.913, 0.68, -0.55);
  box(BODY, 'dark', 0.012, 0.34, 0.012, s * 0.913, 0.68, 0.33);
  box(BODY, 'dark', 0.012, 0.12, 1.4, s * 0.913, 0.45, -0.1);
}
// Fuel flap + hood centre crease.
box(BODY, 'dark', 0.012, 0.14, 0.2, 0.913, 0.72, 1.45);

// ---------------------------------------------------------------------------
// DOORS + TRUNK (hinged named groups)
// ---------------------------------------------------------------------------
for (const s of [-1, 1]) {
  const node = s > 0 ? 'door-driver' : 'door-passenger';
  // Relative to the hinge group at (s * 0.91, 0, -0.52): rotation.y opens the door.
  box(node, 'paint', 0.018, 0.50, 0.84, s * 0.012, 0.69, 0.42);
  box(node, 'dark', 0.020, 0.012, 0.84, s * 0.014, 0.94, 0.42);
  box(node, 'dark', 0.020, 0.012, 0.84, s * 0.014, 0.44, 0.42);
  box(node, 'chrome', 0.028, 0.035, 0.16, s * 0.026, 0.84, 0.64);
  box(node, 'dark', 0.012, 0.30, 0.012, s * 0.024, 0.69, 0.84);
}
// Side mirror (on the body, not the door): painted cap + glass + indicator.
for (const s of [-1, 1]) {
  put(BODY, 'paint', new THREE.SphereGeometry(0.12, 24, 16), T(s * 0.96, 1.02, -0.50, 0, 0, 0, 0.55, 0.62, 1.0));
  box(BODY, 'dark', 0.06, 0.035, 0.09, s * 0.90, 1.0, -0.49);
  box(BODY, 'glass', 0.012, 0.11, 0.16, s * 0.935, 1.03, -0.47, 0, s * 0.25, 0);
  box(BODY, s > 0 ? 'indicatorR' : 'indicatorL', 0.03, 0.02, 0.09, s * 0.99, 1.0, -0.50);
}

const trunk = 'trunk-lid';
// Relative to the hinge group at (0, 0, 1.12).
box(trunk, 'paint', 1.44, 0.014, 0.86, 0, 0.98, 0.45);
box(trunk, 'dark', 1.44, 0.014, 0.012, 0, 0.986, 0.025);
box(trunk, 'chrome', 0.52, 0.022, 0.03, 0, 0.98, 0.895);

// ---------------------------------------------------------------------------
// FRONT END
// ---------------------------------------------------------------------------
// Grille: dark recess + chrome surround and horizontal bars.
box(BODY, 'dark', 0.68, 0.22, 0.03, 0, 0.62, -2.145);
for (let i = 0; i < 5; i++) box(BODY, 'chrome', 0.64, 0.018, 0.035, 0, 0.53 + i * 0.045, -2.155);
for (const s of [-1, 1]) box(BODY, 'chrome', 0.022, 0.22, 0.035, s * 0.34, 0.62, -2.155);
box(BODY, 'chrome', 0.68, 0.022, 0.035, 0, 0.73, -2.155);
box(BODY, 'chrome', 0.68, 0.022, 0.035, 0, 0.51, -2.155);

// Bumper + plate + lower lip.
box(BODY, 'dark', 1.44, 0.13, 0.06, 0, 0.43, -2.16);
box(BODY, 'chrome', 1.30, 0.018, 0.03, 0, 0.50, -2.175);
box(BODY, 'plate', 0.50, 0.13, 0.02, 0, 0.60, -2.178);

// Headlights: housing, reflector bowl, halo, lens, indicator, fog lamp.
for (const s of [-1, 1]) {
  const node = BODY;
  const x = s * 0.56;
  box(node, 'dark', 0.30, 0.16, 0.05, x, 0.74, -2.10);
  box(node, 'chrome', 0.27, 0.13, 0.02, x, 0.74, -2.135);
  for (const dx of [-0.07, 0.07]) {
    cyl(node, 'chrome', 0.052, 0.034, 0.04, 20, x + dx, 0.74, -2.15, Math.PI / 2, 0, 0);
    torus(node, 'headlamp', 0.048, 0.012, 8, 24, x + dx, 0.74, -2.17);
  }
  box(node, 'headlamp', 0.25, 0.11, 0.012, x, 0.74, -2.148);
  sph(node, 'headlamp', 0.035, 16, 12, x, 0.74, -2.155, 1, 1, 0.5);
  box(node, s > 0 ? 'indicatorR' : 'indicatorL', 0.10, 0.035, 0.02, s * 0.80, 0.62, -2.07);
  cyl(node, 'headlamp', 0.035, 0.035, 0.02, 16, s * 0.62, 0.47, -2.155, Math.PI / 2, 0, 0);
  // bonnet vents
  for (let i = 0; i < 3; i++) box(node, 'dark', 0.16, 0.012, 0.025, s * 0.5, 0.905 - i * 0.012, -1.35 - i * 0.05);
}

// ---------------------------------------------------------------------------
// REAR END
// ---------------------------------------------------------------------------
for (const s of [-1, 1]) {
  const node = BODY;
  const x = s * 0.58;
  box(node, 'dark', 0.38, 0.17, 0.05, x, 0.80, 2.10);
  box(node, 'tailLamp', 0.34, 0.13, 0.02, x, 0.80, 2.135);
  box(node, 'brakeLamp', 0.30, 0.035, 0.022, x, 0.80, 2.142);
  box(node, 'reverseLamp', 0.10, 0.05, 0.022, x - s * 0.08, 0.76, 2.142);
  box(node, s > 0 ? 'indicatorR' : 'indicatorL', 0.08, 0.07, 0.022, x + s * 0.12, 0.80, 2.142);
  box(node, 'chrome', 0.16, 0.018, 0.03, s * 0.4, 0.88, 2.13);
}
box(BODY, 'chrome', 0.56, 0.022, 0.03, 0, 0.82, 2.14);
box(BODY, 'dark', 1.44, 0.14, 0.06, 0, 0.43, 2.16);
box(BODY, 'dark', 1.10, 0.10, 0.04, 0, 0.32, 2.13);
box(BODY, 'plate', 0.50, 0.13, 0.02, 0, 0.60, 2.178);
for (const s of [-1, 1]) {
  cyl(BODY, 'chrome', 0.036, 0.042, 0.14, 16, s * 0.42, 0.28, 2.13, Math.PI / 2, 0, 0);
  cyl(BODY, 'dark', 0.032, 0.032, 0.01, 12, s * 0.42, 0.28, 2.20, Math.PI / 2, 0, 0);
}
// High-mount brake light + roof antenna.
box(BODY, 'brakeLamp', 0.30, 0.02, 0.02, 0, 1.43, 0.92);
cyl(BODY, 'chrome', 0.008, 0.016, 0.22, 10, 0, 1.57, 0.86, -0.25, 0, 0);

// Wipers.
for (const s of [-1, 1]) {
  const node = s < 0 ? 'wiper' : 'wiper-right';
  box(node, 'rubber', 0.42, 0.012, 0.02, s * 0.26, 0.995, -0.625, 0, 0, s * 0.18);
  cyl(node, 'dark', 0.012, 0.012, 0.05, 8, s * 0.26, 0.985, -0.63);
}

// ---------------------------------------------------------------------------
// INTERIOR (visible through the glass, used by the cockpit camera)
// ---------------------------------------------------------------------------
box(BODY, 'cabin', 1.44, 0.03, 1.5, 0, 0.955, 0.25);
box(BODY, 'dark', 1.36, 0.12, 0.30, 0, 1.02, -0.42);
box(BODY, 'cabin', 1.30, 0.05, 0.34, 0, 1.075, -0.44);
// dash top + instrument binnacle
sph(BODY, 'dark', 0.16, 20, 12, 0.38, 1.06, -0.36, 1.5, 0.65, 0.7);
// dials
for (const [dx, r] of [[-0.09, 0.062], [0.09, 0.062]]) {
  cyl(BODY, 'dark', r, r, 0.012, 24, 0.38 + dx, 1.07, -0.33, Math.PI / 2, 0, 0);
  torus(BODY, 'chrome', r, 0.005, 6, 24, 0.38 + dx, 1.07, -0.322);
}
// centre console + screen
box(BODY, 'dark', 0.28, 0.14, 0.42, 0, 0.99, -0.08);
box(BODY, 'glass', 0.20, 0.09, 0.01, 0, 1.06, -0.24, -0.25, 0, 0);
// seats
for (const s of [-1, 1]) {
  for (const row of [0, 1]) {
    const x = s * (row === 0 ? 0.38 : 0.36);
    const z = row === 0 ? 0.28 : 0.86;
    box(BODY, 'seat', 0.46, 0.11, 0.48, x, 1.01, z);
    box(BODY, 'seat', 0.46, 0.44, 0.11, x, 1.25, z + 0.25, 0.16, 0, 0);
    box(BODY, 'seat', 0.24, 0.13, 0.09, x, 1.44, z + 0.30, 0.16, 0, 0);
  }
}
// steering wheel group (pivot at the column, tilted toward the driver)
{
  const node = 'steering-wheel';
  // local space: wheel lies in the XY plane, column along -Z
  torus(node, 'dark', 0.17, 0.018, 12, 48, 0, 0, 0);
  torus(node, 'chrome', 0.172, 0.006, 6, 48, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    box(node, 'dark', 0.022, 0.16, 0.018, Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0, 0, 0, a - Math.PI / 2);
  }
  cyl(node, 'dark', 0.045, 0.05, 0.05, 16, 0, 0, 0, Math.PI / 2, 0, 0);
}
// needles: local to the pivot at the dial centre, geometry offset so rotation.z sweeps
for (const name of ['speed-needle', 'tach-needle']) {
  box(name, 'headlamp', 0.008, 0.05, 0.006, 0, 0.03, 0);
}
// gear selector (local to its pivot group)
box('gear-selector', 'chrome', 0.035, 0.14, 0.035, 0, 0.08, 0, 0.3, 0, 0);
sph('gear-selector', 'dark', 0.028, 12, 8, 0, 0.155, -0.02);
// pedals + floor mats
for (const x of [0.22, 0.34, 0.46]) box(BODY, 'dark', 0.06, 0.02, 0.10, x, 0.96, -0.55, 0.5, 0, 0);

// ---------------------------------------------------------------------------
// WHEELS (steer groups for the front pair, fixed groups for the rear)
// ---------------------------------------------------------------------------
function buildWheel(node) {
  const R = WHEEL_R;
  // Tyre: rounded-shoulder lathe (many segments in the heavy source).
  const tyrePts = resamplePolyline([
    [0.58, -0.125], [0.70, -0.128], [0.82, -0.122], [0.91, -0.108], [0.97, -0.082],
    [0.997, -0.050], [1, -0.018], [1, 0.018], [0.997, 0.050], [0.97, 0.082],
    [0.91, 0.108], [0.82, 0.122], [0.70, 0.128], [0.58, 0.125],
  ], 48).map(([r, y]) => new THREE.Vector2(r * R, y));
  put(node, 'rubber', new THREE.LatheGeometry(tyrePts, 192), T(0, 0, 0, 0, 0, Math.PI / 2));
  // Sidewall rings.
  for (const fx of [-0.112, 0.112]) {
    torus(node, 'rubber', R * 0.74, 0.008, 8, 64, fx, 0, 0, 0, Math.PI / 2, 0);
  }
  // Tread blocks.
  const blocks = 144;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    const y = Math.cos(a) * (R - 0.006);
    const z = Math.sin(a) * (R - 0.006);
    box(node, 'rubber', 0.21, 0.022, 0.038, 0, y, z, -a, 0, 0);
  }
  // Rim: dished lathe + lip.
  const rimPts = resamplePolyline([
    [0.20, -0.10], [0.42, -0.112], [0.56, -0.112], [0.60, -0.086], [0.61, -0.03],
    [0.61, 0.03], [0.60, 0.086], [0.56, 0.112], [0.42, 0.112], [0.20, 0.10],
  ], 28).map(([r, y]) => new THREE.Vector2(r * R, y));
  put(node, 'chrome', new THREE.LatheGeometry(rimPts, 128), T(0, 0, 0, 0, 0, Math.PI / 2));
  for (const fx of [-0.105, 0.105]) {
    torus(node, 'chrome', R * 0.60, 0.010, 8, 64, fx, 0, 0, 0, Math.PI / 2, 0);
  }
  // Spokes + hub + lug nuts.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const len = R * 0.52;
    put(node, 'chrome', new THREE.BoxGeometry(0.05, len, 0.035), T(0, Math.cos(a) * (0.10 + len / 2), Math.sin(a) * (0.10 + len / 2), -a + Math.PI / 2, 0, 0));
  }
  cyl(node, 'dark', 0.075, 0.075, 0.24, 24, 0, 0, 0, 0, 0, Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    cyl(node, 'chrome', 0.013, 0.013, 0.255, 8, 0, Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0, 0, Math.PI / 2);
  }
  // Brake disc + caliper.
  cyl(node, 'dark', R * 0.43, R * 0.43, 0.022, 48, 0, 0, 0, 0, 0, Math.PI / 2);
  cyl(node, 'chrome', R * 0.20, R * 0.20, 0.03, 32, 0, 0, 0, 0, 0, Math.PI / 2);
  box(node, 'caliper', 0.075, 0.11, 0.06, 0.0, R * 0.32, -R * 0.22);
  // Subtle dust shield behind the disc.
  cyl(node, 'dark', R * 0.46, R * 0.46, 0.006, 32, -0.02, 0, 0, 0, 0, Math.PI / 2);
}

const wheelSpecs = [
  { steer: 'steer-left', wheel: 'wheel-left-front', x: -0.79, z: AXLE_F },
  { steer: 'steer-right', wheel: 'wheel-right-front', x: 0.79, z: AXLE_F },
  { steer: 'wheel-fixed-left', wheel: 'wheel-left-rear', x: -0.79, z: AXLE_R },
  { steer: 'wheel-fixed-right', wheel: 'wheel-right-rear', x: 0.79, z: AXLE_R },
];
for (const w of wheelSpecs) buildWheel(w.wheel);

// Exhaust system under the rear.
tube(BODY, 'chrome', [[-0.35, 0.25, 1.4], [-0.28, 0.24, 1.75], [-0.42, 0.27, 2.06]], 0.032, 18, 10);
tube(BODY, 'chrome', [[0.35, 0.25, 1.4], [0.28, 0.24, 1.75], [0.42, 0.27, 2.06]], 0.032, 18, 10);

// ---------------------------------------------------------------------------
// ASSEMBLE SCENE
// ---------------------------------------------------------------------------
const scene = new THREE.Scene();
const root = new THREE.Group();
root.name = 'hero-car';
scene.add(root);

const nodes = new Map();
function nodeFor(path) {
  if (nodes.has(path)) return nodes.get(path);
  const parts = path.split('/');
  let parent = root;
  let acc = '';
  for (const part of parts) {
    acc += '/' + part;
    if (!nodes.has(acc)) {
      const g = new THREE.Group();
      g.name = part;
      parent.add(g);
      nodes.set(acc, g);
    }
    parent = nodes.get(acc);
  }
  return parent;
}

// Fixed named hierarchy: body group, hinged parts, steering wheel, needles, wheels.
nodeFor(`${BODY}/door-driver`);
nodeFor(`${BODY}/door-passenger`);
nodeFor(`${BODY}/trunk-lid`);
nodeFor(`${BODY}/steering-wheel`);
nodeFor(`${BODY}/wiper`);
nodeFor(`${BODY}/wiper-right`);
nodeFor(`${BODY}/speed-needle`);
nodeFor(`${BODY}/tach-needle`);
nodeFor(`${BODY}/gear-selector`);
for (const w of wheelSpecs) {
  nodeFor(w.steer);
  nodeFor(`${w.steer}/${w.wheel}`);
}
// Seat, mirrors and interior live under the body group.
const bodyNode = nodeFor(BODY);

let mergedMeshes = 0;
for (const [key, geos] of buckets) {
  const [nodePath, matName] = key.split('|');
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error(`Could not merge ${key}`);
  const mesh = new THREE.Mesh(merged, materials[matName]);
  mesh.name = `${nodePath.split('/').pop()}-${matName}`;
  nodeFor(nodePath).add(mesh);
  mergedMeshes++;
  for (const g of geos) g.dispose();
}

// Static transforms of the named moving nodes.
bodyNode.name = BODY;
for (const w of wheelSpecs) {
  const steer = nodeFor(pathFor(w.steer));
  steer.position.set(w.x, WHEEL_R, w.z);
  const wheel = nodeFor(pathFor(w.wheel));
  wheel.position.set(0, 0, 0);
}
nodeFor(pathFor('steering-wheel')).position.set(0.38, 1.10, -0.34);
nodeFor(pathFor('steering-wheel')).rotation.set(-0.35, 0, 0);
nodeFor(pathFor('speed-needle')).position.set(0.29, 1.10, -0.32);
nodeFor(pathFor('tach-needle')).position.set(0.47, 1.10, -0.32);
nodeFor(pathFor('gear-selector')).position.set(0, 1.0, -0.1);
nodeFor(pathFor('door-driver')).position.set(0.91, 0.0, -0.52);
nodeFor(pathFor('door-passenger')).position.set(-0.91, 0.0, -0.52);
nodeFor(pathFor('trunk-lid')).position.set(0, 0.0, 1.12);
nodeFor(pathFor('wiper')).position.set(0, 0.0, 0.0);
nodeFor(pathFor('wiper-right')).position.set(0, 0.0, 0.0);

// Count triangles for the build log.
let triangles = 0, vertices = 0;
root.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry;
  vertices += g.getAttribute('position').count;
  triangles += Math.round((g.index ? g.index.count : g.getAttribute('position').count) / 3);
});

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const exporter = new GLTFExporter();
const result = await exporter.parseAsync(scene, { binary: true, onlyVisible: false });
const bytes = Buffer.from(result);
fs.writeFileSync(OUT, bytes);
console.log(JSON.stringify({ out: OUT, bytes: bytes.length, triangles, vertices, meshes: mergedMeshes, materials: Object.keys(materials).length }, null, 2));
