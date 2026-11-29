import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, pick, rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { isLandmark } from './buildings';
import type { XZ } from './geometry';
import type { SpatialGrid } from './spatial';

const FLOWER_COLORS = ['#e53935', '#fdd835', '#fb8c00', '#ec407a', '#ffffff', '#ab47bc'] as const;
/** Traditional prayer-flag colours, in order. */
const PRAYER_COLORS = ['#2456c8', '#f2f2f2', '#c03a30', '#2e8b57', '#e8c832'] as const;
const PILLAR_COLORS = ['#cfc8ba', '#c2b8a4', '#d9d2c2', '#b5a98f'] as const;
const RELIGIOUS = new Set(['temple', 'shrine', 'pagoda', 'church', 'cathedral', 'chapel', 'mosque', 'religious']);
const TEMPLE_KINDS = new Set(['temple', 'shrine', 'pagoda']);

const MAX_LANDMARKS = 150;
const MAX_POLES = 150;
const MAX_BEDS = 400;
const MAX_FLOWERS = 900;
const MAX_PILLARS = 500;
const MAX_PRAYER_POLES = 40;
const MAX_PRAYER_FLAGS = 450;
const MAX_FINIALS = 60;
const MAX_BELLS = 60;

export interface LandmarkDetailInput {
  data: CityData;
  proj: LocalProjection;
  footprints: SpatialGrid<XZ[]>;
  width: number;
  depth: number;
  /** Inside the model bounds and clear of building footprints. */
  free: (x: number, z: number, margin?: number) => boolean;
  /** True when the point falls on a carriageway. */
  onRoad: (x: number, z: number) => boolean;
}

/** Flag pole with a small finial ball; the flag itself is a separate instanced mesh. */
function flagPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.08, 6.5, 6).translate(0, 3.25, 0),
    new THREE.SphereGeometry(0.12, 6, 5).translate(0, 6.58, 0),
  ])!;
}

/** Golden gajur finial for pagoda/pyramidal temple roofs: stacked base, cone, orb and tip. */
function finialGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.1, 0.16, 0.22, 8).translate(0, 0.11, 0),
    new THREE.ConeGeometry(0.17, 0.5, 8).translate(0, 0.47, 0),
    new THREE.SphereGeometry(0.09, 8, 6).translate(0, 0.8, 0),
    new THREE.ConeGeometry(0.045, 0.34, 6).translate(0, 1.02, 0),
  ])!;
}

/** Small bronze temple bell hanging from a short beam; origin at the beam. */
function bellGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.5, 0.06, 0.08).translate(0, 0, 0),
    new THREE.ConeGeometry(0.17, 0.3, 10).rotateX(Math.PI).translate(0, -0.22, 0),
    new THREE.SphereGeometry(0.05, 6, 5).translate(0, -0.4, 0),
  ])!;
}

function flagColorFor(kind: string, archetype?: string): string {
  if (RELIGIOUS.has(kind) || archetype === 'temple' || archetype === 'church') return '#e8912d';
  if (kind === 'school' || kind === 'university' || kind === 'college' || kind === 'kindergarten') return '#2470d8';
  if (kind === 'hospital') return '#d83a34';
  if (kind === 'government' || kind === 'civic' || kind === 'townhall' || archetype === 'civic') return '#2e8b57';
  return '#c44f68';
}

/**
 * Phase 4 landmark surroundings: a flag pole, garden beds along the longest
 * wall and boundary pillars at the corners of landmark buildings (temples,
 * schools, hospitals, civic buildings — see isLandmark), plus prayer-flag
 * strings at temples and shrines. Instanced ('detail-' names), deterministic
 * per building id, hard-capped, visual only — no colliders are registered.
 */
export function buildLandmarkDetails(input: LandmarkDetailInput): THREE.Group {
  const { data, proj, width, depth, free, onRoad } = input;
  const group = new THREE.Group();
  group.name = 'landmarkDetails';

  const poles: THREE.Matrix4[] = [];
  const flags: THREE.Matrix4[] = [];
  const flagColors: THREE.Color[] = [];
  const beds: THREE.Matrix4[] = [];
  const flowers: THREE.Matrix4[] = [];
  const flowerColors: THREE.Color[] = [];
  const pillars: THREE.Matrix4[] = [];
  const pillarColors: THREE.Color[] = [];
  const prayerPoles: THREE.Matrix4[] = [];
  const prayerFlags: THREE.Matrix4[] = [];
  const prayerColors: THREE.Color[] = [];
  const finials: THREE.Matrix4[] = [];
  const bells: THREE.Matrix4[] = [];

  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz)));
  const inBounds = (x: number, z: number) => Math.abs(x) < width / 2 - 1 && Math.abs(z) < depth / 2 - 1;

  let processed = 0;
  for (const b of data.buildings) {
    if (processed >= MAX_LANDMARKS) break;
    if (b.isPart || b.minHeight > 0.5) continue;
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    let area2 = 0, cx = 0, cz = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
      cx += x1; cz += z1;
    }
    const area = Math.abs(area2) / 2;
    if (!isLandmark(b, area)) continue;
    processed++;
    cx /= ring.length; cz /= ring.length;
    const r = rng(hashString(b.id) ^ 0x3f8a1d);
    const outward = (x: number, z: number): XZ => {
      const dx = x - cx, dz = z - cz;
      const len = Math.hypot(dx, dz) || 1;
      return [dx / len, dz / len];
    };
    const clear = (x: number, z: number) =>
      inBounds(x, z) && !pointInRing(x, z, ring) && free(x, z, 0.4) && !onRoad(x, z);

    // --- Flag pole just outside one corner. ---
    if (poles.length < MAX_POLES) {
      const vi = Math.floor(r() * ring.length) % ring.length;
      const [vx, vz] = ring[vi];
      const [ox, oz] = outward(vx, vz);
      const px = vx + ox * 1.9, pz = vz + oz * 1.9;
      if (clear(px, pz)) {
        const yaw = r() * Math.PI * 2;
        place(poles, px, 0, pz, yaw);
        place(flags, px, 0, pz, yaw);
        flagColors.push(new THREE.Color(flagColorFor(b.kind, b.archetype)));
      }
    }

    // --- Garden beds along the longest wall. ---
    {
      let best = 0, bestLen = 0;
      for (let i = 0; i < ring.length; i++) {
        const a2 = ring[i], c2 = ring[(i + 1) % ring.length];
        const len = Math.hypot(c2[0] - a2[0], c2[1] - a2[1]);
        if (len > bestLen) { bestLen = len; best = i; }
      }
      if (bestLen > 6) {
        const a2 = ring[best], c2 = ring[(best + 1) % ring.length];
        const ux = (c2[0] - a2[0]) / bestLen, uz = (c2[1] - a2[1]) / bestLen;
        const mx = (a2[0] + c2[0]) / 2, mz = (a2[1] + c2[1]) / 2;
        const [ox, oz] = outward(mx, mz);
        const yaw = Math.atan2(-uz, ux);
        const n = Math.min(3, Math.floor(bestLen / 4));
        for (let i = 0; i < n && beds.length < MAX_BEDS; i++) {
          const t = (i + 0.5) / n - 0.5;
          const bx = mx + ux * t * (bestLen - 3) + ox * 1.35;
          const bz = mz + uz * t * (bestLen - 3) + oz * 1.35;
          if (!clear(bx, bz)) continue;
          const len = 2.0 + r() * 0.8;
          place(beds, bx, 0, bz, yaw, len, 1, 1);
          const cos = Math.cos(yaw), sin = Math.sin(yaw);
          const dots = 4 + Math.floor(r() * 4);
          for (let d = 0; d < dots && flowers.length < MAX_FLOWERS; d++) {
            const lx = (r() - 0.5) * (len - 0.3), lz = (r() - 0.5) * 0.45;
            place(flowers, bx + lx * cos + lz * sin, 0.3, bz - lx * sin + lz * cos, r() * Math.PI);
            flowerColors.push(new THREE.Color(pick(r, FLOWER_COLORS)));
          }
        }
      }
    }

    // --- Boundary pillars at the corners of larger landmarks. ---
    if (area > 300) {
      const step = Math.max(1, Math.floor(ring.length / 8));
      for (let i = 0; i < ring.length && pillars.length < MAX_PILLARS; i += step) {
        const [vx, vz] = ring[i];
        const [ox, oz] = outward(vx, vz);
        const px = vx + ox * 1.35, pz = vz + oz * 1.35;
        if (!clear(px, pz)) continue;
        place(pillars, px, 0, pz, Math.atan2(ox, oz));
        pillarColors.push(new THREE.Color(pick(r, PILLAR_COLORS)));
      }
    }

    // --- Prayer-flag string in the front yard of temples and shrines. ---
    if ((TEMPLE_KINDS.has(b.kind) || b.archetype === 'temple') && prayerPoles.length + 2 <= MAX_PRAYER_POLES) {
      const vi = Math.floor(r() * ring.length) % ring.length;
      const [vx, vz] = ring[vi];
      const [ox, oz] = outward(vx, vz);
      const ax = vx + ox * 2.4, az = vz + oz * 2.4;
      const bx = ax - oz * 4.2, bz = az + ox * 4.2;
      if (clear(ax, az) && clear(bx, bz)) {
        place(prayerPoles, ax, 0, az, 0);
        place(prayerPoles, bx, 0, bz, 0);
        const yaw = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
        for (let i = 1; i < 10 && prayerFlags.length < MAX_PRAYER_FLAGS; i++) {
          const t = i / 10;
          place(prayerFlags, ax + (bx - ax) * t, 3.15 - Math.sin(t * Math.PI) * 0.4, az + (bz - az) * t, yaw);
          prayerColors.push(new THREE.Color(PRAYER_COLORS[i % PRAYER_COLORS.length]));
        }
      }
    }

    // --- Golden gajur finial on pagoda / pyramidal temple roofs, bell at the front eave. ---
    if (TEMPLE_KINDS.has(b.kind) || b.archetype === 'temple') {
      if ((b.roof === 'pagoda' || b.roof === 'pyramidal') && finials.length < MAX_FINIALS) {
        // Apex heights mirror roofs.ts: pyramidal rise = min(sqrt(area)*0.45, 8);
        // pagoda two-tier = s*0.22 + 1.8 wall + s*0.25 (s = short side, bbox approx).
        let apex: number;
        if (b.roof === 'pyramidal') {
          apex = b.height + (b.roofHeight ?? Math.min(Math.sqrt(area) * 0.45, 8));
        } else {
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const [x, z] of ring) {
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
          }
          const s = Math.min(maxX - minX, maxZ - minZ);
          apex = b.height + s * 0.22 + 1.8 + s * 0.25;
        }
        place(finials, cx, apex - 0.35, cz, r() * Math.PI); // base sunk into the roof
      }
      if (bells.length < MAX_BELLS) {
        // Bell hangs just outside the longest wall (the front), under the eave.
        let best = 0, bestLen = 0;
        for (let i = 0; i < ring.length; i++) {
          const a2 = ring[i], c2 = ring[(i + 1) % ring.length];
          const len = Math.hypot(c2[0] - a2[0], c2[1] - a2[1]);
          if (len > bestLen) { bestLen = len; best = i; }
        }
        const a2 = ring[best], c2 = ring[(best + 1) % ring.length];
        const mx = (a2[0] + c2[0]) / 2, mz = (a2[1] + c2[1]) / 2;
        const [ox, oz] = outward(mx, mz);
        const bx = mx + ox * 0.35, bz = mz + oz * 0.35;
        if (inBounds(bx, bz) && !onRoad(bx, bz)) {
          place(bells, bx, b.height - 0.35, bz, Math.atan2(-(c2[1] - a2[1]), c2[0] - a2[0]));
        }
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

  add('detail-landmark-flagpoles', flagPoleGeometry(), new THREE.MeshLambertMaterial({ color: '#8a8d90' }), poles);
  add('detail-landmark-flags', new THREE.BoxGeometry(1.15, 0.72, 0.04).translate(0.6, 6.05, 0), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), flags, flagColors);
  add('detail-landmark-gardenbeds', new THREE.BoxGeometry(1, 0.22, 0.7).translate(0, 0.11, 0), new THREE.MeshLambertMaterial({ color: '#5a4632' }), beds);
  add('detail-landmark-flowers', new THREE.BoxGeometry(0.13, 0.16, 0.13), new THREE.MeshLambertMaterial(), flowers, flowerColors);
  add('detail-landmark-pillars', new THREE.BoxGeometry(0.35, 0.95, 0.35).translate(0, 0.475, 0), new THREE.MeshLambertMaterial(), pillars, pillarColors);
  add('detail-prayer-poles', new THREE.CylinderGeometry(0.045, 0.065, 3.3, 6).translate(0, 1.65, 0), new THREE.MeshLambertMaterial({ color: '#6b4a2f' }), prayerPoles);
  add('detail-prayer-flags', new THREE.BoxGeometry(0.3, 0.38, 0.02).translate(0, -0.19, 0), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), prayerFlags, prayerColors);
  add('detail-temple-finials', finialGeometry(), new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.55, roughness: 0.35 }), finials);
  add('detail-temple-bells', bellGeometry(), new THREE.MeshStandardMaterial({ color: '#a87f3f', metalness: 0.5, roughness: 0.45 }), bells);

  return group;
}
