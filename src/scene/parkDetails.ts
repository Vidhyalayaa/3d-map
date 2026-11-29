import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { sampleAlong, type XZ } from './geometry';

/** Anchor points measured by the ground-truthed park build (park.ts). */
export interface ParkDetailAnchors {
  parkRing: XZ[];
  centre: XZ;
  /** Gate centres snapped onto the boundary, with the wall's unit direction. */
  gates: { p: XZ; u: XZ }[];
  pool: { c: XZ; r: number } | null;
  plaza: { c: XZ; r: number } | null;
  monument: XZ | null;
  memorial: XZ | null;
  play: XZ;
}

const FLOWER_COLORS = ['#e53935', '#fdd835', '#fb8c00', '#ec407a', '#ffffff', '#ab47bc'] as const;
const BUNTING_COLORS = ['#2456c8', '#f2f2f2', '#c03a30', '#2e8b57', '#e8c832'] as const;
const BOARD_COLORS = ['#2e6b46', '#7a5236', '#3f6d8e', '#8a6d3b'] as const;
const BIKE_COLORS = ['#2f3238', '#5b3a3a', '#33506e', '#3f4a3f'] as const;

const MAX_BENCHES = 60;
const MAX_BINS = 40;
const MAX_LAMPS = 40;
const MAX_BEDS = 90;
const MAX_FLOWERS = 600;
const MAX_SIGNS = 12;
const MAX_STANDS = 8;
const MAX_BIKES = 12;
const MAX_POLES = 8;
const MAX_FLAGS = 140;

/** Bench: two leg blocks, three seat slats and two back slats with real gaps, facing +z. */
function benchGeometry(): THREE.BufferGeometry {
  const leg = (x: number) => new THREE.BoxGeometry(0.12, 0.45, 0.5).translate(x, 0.225, 0);
  const seatSlat = (z: number) => new THREE.BoxGeometry(1.8, 0.06, 0.13).translate(0, 0.47, z);
  const backSlat = (y: number) => new THREE.BoxGeometry(1.8, 0.15, 0.05).translate(0, y, -0.24);
  return mergeGeometries([
    leg(-0.75),
    leg(0.75),
    seatSlat(-0.17),
    seatSlat(0),
    seatSlat(0.17),
    backSlat(0.72),
    backSlat(0.92),
  ])!;
}

/** Dustbin: tapered cylinder with a slightly wider rim. */
function binGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.3, 0.24, 0.65, 9).translate(0, 0.325, 0),
    new THREE.CylinderGeometry(0.33, 0.33, 0.07, 9).translate(0, 0.66, 0),
  ])!;
}

/** Park lamp: slim post with a small cap; the bulb is a separate instanced mesh. */
function lampPostGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.08, 3.2, 6).translate(0, 1.6, 0),
    new THREE.CylinderGeometry(0.02, 0.26, 0.18, 8).translate(0, 3.42, 0),
  ])!;
}

/** Bicycle stand: an inverted U of round bar. */
function standGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6).translate(-0.4, 0.4, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6).translate(0.4, 0.4, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 0.87, 6).rotateZ(Math.PI / 2).translate(0, 0.8, 0),
  ])!;
}

/** Parked motorbike without a rider: dark body block, seat and handlebar nub. */
function bikeGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.4, 0.55, 1.7).translate(0, 0.42, 0),
    new THREE.BoxGeometry(0.34, 0.12, 0.7).translate(0, 0.78, -0.3),
    new THREE.BoxGeometry(0.5, 0.08, 0.1).translate(0, 0.95, 0.72),
  ])!;
}

/** Paint every vertex of a geometry one flat colour (for merged vertex-coloured props). */
function paintGeo(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Flower bed: dark soil block with a low green foliage layer on top. */
function flowerBedGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paintGeo(new THREE.BoxGeometry(1, 0.22, 0.7).translate(0, 0.11, 0), '#5a4632'),
    paintGeo(new THREE.BoxGeometry(0.94, 0.14, 0.6).translate(0, 0.27, 0), '#4a7d3a'),
  ])!;
}

/** Signboard: dark frame box with a lighter face panel standing proud of it. */
function signboardGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paintGeo(new THREE.BoxGeometry(1.0, 0.65, 0.05).translate(0, 1.45, 0), '#737373'),
    paintGeo(new THREE.BoxGeometry(0.86, 0.52, 0.02).translate(0, 1.45, 0.035), '#ffffff'),
  ])!;
}

/**
 * Phase 4 park dressing: benches, dustbins, lamps, flower beds, signboards,
 * bicycle stands and gate bunting for Central Park. Everything is instanced
 * ('detail-' names), deterministic (fixed seed), hard-capped and visual only —
 * no colliders are registered, and placements keep clear of the gate
 * openings, path centrelines and the ground-truthed features.
 */
export function buildParkDetails(data: CityData, proj: LocalProjection, a: ParkDetailAnchors): THREE.Group {
  const group = new THREE.Group();
  group.name = 'parkDetails';
  const r = rng(0x9a7c41);

  const benches: THREE.Matrix4[] = [];
  const benchColors: THREE.Color[] = [];
  const bins: THREE.Matrix4[] = [];
  const lamps: THREE.Matrix4[] = [];
  const beds: THREE.Matrix4[] = [];
  const bedColors: THREE.Color[] = [];
  const flowers: THREE.Matrix4[] = [];
  const flowerColors: THREE.Color[] = [];
  const signs: THREE.Matrix4[] = [];
  const signColors: THREE.Color[] = [];
  const stands: THREE.Matrix4[] = [];
  const bikes: THREE.Matrix4[] = [];
  const bikeColors: THREE.Color[] = [];
  const poles: THREE.Matrix4[] = [];
  const flags: THREE.Matrix4[] = [];
  const flagColors: THREE.Color[] = [];

  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz)));

  /** Inside the park and clear of the gate openings and fixed features. */
  const ok = (x: number, z: number, gateClear = 3.2): boolean => {
    if (!pointInRing(x, z, a.parkRing)) return false;
    for (const g of a.gates) if (Math.hypot(x - g.p[0], z - g.p[1]) < gateClear) return false;
    if (a.pool && Math.hypot(x - a.pool.c[0], z - a.pool.c[1]) < a.pool.r + 0.8) return false;
    if (a.plaza && Math.hypot(x - a.plaza.c[0], z - a.plaza.c[1]) < a.plaza.r + 0.8) return false;
    if (a.monument && Math.hypot(x - a.monument[0], z - a.monument[1]) < 5.4) return false;
    if (a.memorial && Math.hypot(x - a.memorial[0], z - a.memorial[1]) < 4.0) return false;
    if (Math.hypot(x - a.play[0], z - a.play[1]) < 7.6) return false;
    return true;
  };
  const faceYaw = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

  const addBench = (x: number, z: number, yaw: number) => {
    if (benches.length >= MAX_BENCHES || !ok(x, z)) return;
    place(benches, x, 0, z, yaw);
    // Painted slats weather unevenly: each bench fades a little differently.
    benchColors.push(new THREE.Color('#8fb89b').offsetHSL(0, (r() - 0.5) * 0.06, (r() - 0.5) * 0.1));
  };
  const addBin = (x: number, z: number) => {
    if (bins.length < MAX_BINS && ok(x, z)) place(bins, x, 0, z, r() * Math.PI * 2);
  };
  const addLamp = (x: number, z: number) => {
    if (lamps.length < MAX_LAMPS && ok(x, z)) place(lamps, x, 0, z, r() * Math.PI * 2);
  };
  /** A low soil bed of the given length, dotted with flower specks. */
  const addBed = (x: number, z: number, yaw: number, len: number) => {
    if (beds.length >= MAX_BEDS || !ok(x, z)) return;
    place(beds, x, 0, z, yaw, len, 1, 1);
    // Soil/foliage tone drifts a little from bed to bed.
    const tone = 0.92 + r() * 0.14;
    bedColors.push(new THREE.Color(tone, tone, tone));
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const dots = 4 + Math.floor(r() * 4);
    // Real beds are planted in colour blocks: one main colour per bed,
    // with the odd accent flower mixed in.
    const main = pick(r, FLOWER_COLORS);
    for (let i = 0; i < dots && flowers.length < MAX_FLOWERS; i++) {
      const lx = (r() - 0.5) * (len - 0.3), lz = (r() - 0.5) * 0.45;
      place(flowers, x + lx * cos + lz * sin, 0.42, z - lx * sin + lz * cos, r() * Math.PI);
      flowerColors.push(new THREE.Color(r() < 0.72 ? main : pick(r, FLOWER_COLORS)));
    }
  };
  const addSign = (x: number, z: number, yaw: number) => {
    if (signs.length >= MAX_SIGNS || !ok(x, z)) return;
    place(signs, x, 0, z, yaw);
    signColors.push(new THREE.Color(pick(r, BOARD_COLORS)));
  };

  // --- Rings around the pool and the star plaza: benches facing in, lamps, beds. ---
  const ringProps = (c: XZ, rad: number, nBench: number, nLamp: number, seedOff: number) => {
    for (let i = 0; i < nBench; i++) {
      const ang = seedOff + (i / nBench) * Math.PI * 2;
      const x = c[0] + Math.cos(ang) * (rad + 1.7), z = c[1] + Math.sin(ang) * (rad + 1.7);
      addBench(x, z, faceYaw(x, z, c[0], c[1]));
      const bang = ang + Math.PI / nBench;
      addBed(c[0] + Math.cos(bang) * (rad + 1.0), c[1] + Math.sin(bang) * (rad + 1.0), -bang + Math.PI / 2, 2.0 + r() * 0.8);
      if (i % 2 === 0) addBin(c[0] + Math.cos(bang) * (rad + 1.8), c[1] + Math.sin(bang) * (rad + 1.8));
    }
    for (let i = 0; i < nLamp; i++) {
      const ang = seedOff + 0.4 + (i / nLamp) * Math.PI * 2;
      addLamp(c[0] + Math.cos(ang) * (rad + 2.4), c[1] + Math.sin(ang) * (rad + 2.4));
    }
  };
  if (a.pool) ringProps(a.pool.c, a.pool.r, 6, 4, 0.26);
  if (a.plaza) ringProps(a.plaza.c, a.plaza.r, 5, 4, 0.9);

  // --- Monument corners and memorial front. ---
  if (a.monument) {
    const [cx, cz] = a.monument;
    for (const [ox, oz] of [[-3.96, -3.96], [3.96, -3.96], [-3.96, 3.96], [3.96, 3.96]] as const) {
      addBed(cx + ox, cz + oz, Math.PI / 4, 1.8);
    }
    addBin(cx, cz - 5.7);
    addBin(cx, cz + 5.7);
  }
  if (a.memorial) {
    const [cx, cz] = a.memorial;
    addBed(cx - 1.7, cz + 4.1, 0, 1.6);
    addBed(cx + 1.7, cz + 4.1, 0, 1.6);
    addBench(cx, cz + 5.4, faceYaw(cx, cz + 5.4, cx, cz));
  }

  // --- Play area edge: two benches, a bin and a lamp facing the sand. ---
  {
    const [cx, cz] = a.play;
    for (const ang of [3.5, 5.9]) {
      const x = cx + Math.cos(ang) * 8.3, z = cz + Math.sin(ang) * 8.3;
      addBench(x, z, faceYaw(x, z, cx, cz));
    }
    addBin(cx + Math.cos(4.7) * 8.1, cz + Math.sin(4.7) * 8.1);
    addLamp(cx + Math.cos(1.6) * 8.5, cz + Math.sin(1.6) * 8.5);
  }

  // --- Along the traced park paths: lamps, sparse benches, bins and beds,
  //     always offset clear of the walkable centreline. ---
  const parkPaths = data.roads.filter((rd) => rd.id.startsWith('manual/park-path'));
  for (const rd of parkPaths) {
    const pts = rd.line.map((p) => proj.project(p));
    const half = rd.width / 2;
    sampleAlong(pts, 15, (x, z, dx, dz, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      const off = side * (half + 0.95);
      addLamp(x - dz * off, z + dx * off);
    }, 6);
    sampleAlong(pts, 21, (x, z, dx, dz, i) => {
      if (r() > 0.55) return;
      const side = i % 2 === 0 ? -1 : 1;
      const off = side * (half + 0.9);
      const bx = x - dz * off, bz = z + dx * off;
      // Bench front (+z local) points back towards the path.
      addBench(bx, bz, Math.atan2(dz * side, -dx * side));
      if (r() < 0.5) addBin(bx + dx * 1.6, bz + dz * 1.6);
    }, 10);
    sampleAlong(pts, 11, (x, z, dx, dz, i) => {
      if (r() > 0.45) return;
      const side = i % 2 === 0 ? 1 : -1;
      const off = side * (half + 0.55);
      addBed(x - dz * off, z + dx * off, Math.atan2(-dz, dx), 1.8 + r() * 1.2);
    }, 4);
    // A signboard near the start of the longer paths.
    if (pts.length >= 2) {
      const [x0, z0] = pts[0];
      const dx = pts[1][0] - x0, dz = pts[1][1] - z0;
      const len = Math.hypot(dx, dz) || 1;
      addSign(x0 - (dz / len) * (half + 0.8), z0 + (dx / len) * (half + 0.8), Math.atan2(dx / len, dz / len));
    }
  }

  // --- Gates: signboard, bicycle stands with parked bikes, and bunting
  //     strung between two poles flanking (never blocking) the opening. ---
  for (const g of a.gates) {
    const [ux, uz] = g.u;
    let nx = -uz, nz = ux;
    if (nx * (a.centre[0] - g.p[0]) + nz * (a.centre[1] - g.p[1]) < 0) { nx = -nx; nz = -nz; }
    const at = (along: number, inside: number): XZ => [g.p[0] + ux * along + nx * inside, g.p[1] + uz * along + nz * inside];
    const [sx, sz] = at(3.7, 1.3);
    addSign(sx, sz, faceYaw(sx, sz, g.p[0], g.p[1]));
    const [bx2, bz2] = at(3.1, 1.4);
    addBin(bx2, bz2);
    for (const s of [-1, 1]) {
      const [fx, fz] = at(s * 4.7, 1.1);
      addBed(fx, fz, Math.atan2(-uz, ux), 1.7);
    }
    // Bicycle stands just inside, along the wall on the -u side.
    for (let i = 0; i < 3 && stands.length < MAX_STANDS; i++) {
      const [x, z] = at(-(4.3 + i * 1.0), 1.5);
      if (!ok(x, z)) continue;
      place(stands, x, 0, z, Math.atan2(ux, uz));
      if (i < 2 && bikes.length < MAX_BIKES) {
        place(bikes, x + nx * 0.55, 0, z + nz * 0.55, Math.atan2(ux, uz) + (r() - 0.5) * 0.3);
        bikeColors.push(new THREE.Color(pick(r, BIKE_COLORS)));
      }
    }
    // Bunting poles either side of the opening, flags sagging between tops.
    const tops: XZ[] = [];
    for (const s of [-1, 1]) {
      const [x, z] = at(s * 3.4, 0.8);
      if (poles.length < MAX_POLES && ok(x, z, 3.0)) {
        place(poles, x, 0, z, 0);
        tops.push([x, z]);
      }
    }
    if (tops.length === 2) {
      const [ax, az] = tops[0], [bx3, bz3] = tops[1];
      const yaw = Math.atan2(bx3 - ax, bz3 - az) + Math.PI / 2;
      for (let i = 1; i < 10 && flags.length < MAX_FLAGS; i++) {
        const t = i / 10;
        place(flags, ax + (bx3 - ax) * t, 3.35 - Math.sin(t * Math.PI) * 0.45, az + (bz3 - az) * t, yaw);
        flagColors.push(new THREE.Color(BUNTING_COLORS[i % BUNTING_COLORS.length]));
      }
    }
  }

  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: THREE.Color[]) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => inst.setMatrixAt(i, mm));
    colors?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  };

  add('detail-park-benches', benchGeometry(), new THREE.MeshLambertMaterial(), benches, benchColors);
  add('detail-park-dustbins', binGeometry(), new THREE.MeshLambertMaterial({ color: '#546e5a' }), bins);
  // Lamp posts in dark metal finish (a little specular life vs flat Lambert).
  add('detail-park-lamps', lampPostGeometry(), new THREE.MeshStandardMaterial({ color: '#2e3138', metalness: 0.5, roughness: 0.45 }), lamps);
  add('detail-park-lamp-bulbs', new THREE.SphereGeometry(0.2, 8, 6).translate(0, 3.28, 0), new THREE.MeshLambertMaterial({ color: '#f5e6c8' }), lamps);
  add('detail-park-flowerbeds', flowerBedGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), beds, bedColors);
  add('detail-park-flowers', new THREE.BoxGeometry(0.13, 0.16, 0.13), new THREE.MeshLambertMaterial(), flowers, flowerColors);
  add('detail-park-signposts', new THREE.BoxGeometry(0.09, 1.7, 0.09).translate(0, 0.85, 0), new THREE.MeshLambertMaterial({ color: '#5a4632' }), signs);
  add('detail-park-signboards', signboardGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), signs, signColors);
  add('detail-park-bikestands', standGeometry(), new THREE.MeshLambertMaterial({ color: '#9aa0a4' }), stands);
  add('detail-park-bikes', bikeGeometry(), new THREE.MeshLambertMaterial(), bikes, bikeColors);
  add('detail-park-bunting-poles', new THREE.CylinderGeometry(0.05, 0.07, 3.5, 6).translate(0, 1.75, 0), new THREE.MeshLambertMaterial({ color: '#6b4a2f' }), poles);
  add('detail-park-bunting', new THREE.BoxGeometry(0.24, 0.32, 0.02).translate(0, -0.16, 0), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), flags, flagColors);

  return group;
}
