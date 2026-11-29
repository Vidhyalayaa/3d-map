import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, pick, rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import type { SpatialGrid } from './spatial';
import { patchCrownSway } from './visualPatches';

/** Varied shrub greens, close to the tree crown palette but a touch deeper. */
const BUSH_COLORS = ['#3f8a35', '#4f9d3a', '#5cae45', '#35702e', '#69b84d', '#2f6b2f'] as const;
/** Plaster / brick tones for compound walls. */
const WALL_COLORS = ['#d8cfc0', '#cbbfa8', '#e3d9c8', '#b08a6a', '#c4b299'] as const;
/** Subtle mowing-tone variation laid over the flat grass colour. */
const PATCH_COLORS = ['#8fbf6e', '#a8d68c', '#7fb55f', '#b5dd9d'] as const;
/** Flower-bed dots: small bright specks read at street level. */
const FLOWER_COLORS = ['#e53935', '#fdd835', '#fb8c00', '#ec407a', '#ffffff', '#ab47bc'] as const;
const ROCK_COLORS = ['#9a968e', '#8a867e', '#a8a49a', '#7d7a72'] as const;
/** Cast-iron greens/greys for hand pumps (tube wells). */
const PUMP_COLORS = ['#4a5a52', '#5a6a62', '#3f4a44', '#6a7a72'] as const;
/** Painted metal gate colours seen in Mahendranagar: blue, red, maroon, green, dark grey. */
const GATE_COLORS = ['#1e5aa8', '#b03a30', '#6e2434', '#2f6e46', '#3f444b', '#27548a'] as const;

const MAX_BUSHES = 1200;
const MAX_WALLS = 2500;
const MAX_PATCHES = 800;
const MAX_FLOWERS = 600;
const MAX_ROCKS = 150;
const MAX_PUMPS = 150;
const MAX_GATES = 800;

/**
 * Metal gate panel for the 1.4 m compound-wall gap: frame + thin panel + two posts.
 * Unit width 1 (scaled to the gap), base at y=0, facing ±z.
 */
function gateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(1, 1.15, 0.05).translate(0, 0.62, 0),
    new THREE.BoxGeometry(1, 0.07, 0.07).translate(0, 1.22, 0),
    new THREE.BoxGeometry(0.09, 1.3, 0.09).translate(-0.55, 0.65, 0),
    new THREE.BoxGeometry(0.09, 1.3, 0.09).translate(0.55, 0.65, 0),
  ])!;
}

/** Hand pump (tube well): concrete base, vertical pipe, spout and long handle, facing +z. */
function pumpGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.55, 0.22, 0.55).translate(0, 0.11, 0),
    new THREE.CylinderGeometry(0.055, 0.065, 1.05, 5).translate(0, 0.62, 0),
    new THREE.BoxGeometry(0.09, 0.09, 0.4).translate(0, 0.95, 0.18),
    new THREE.BoxGeometry(0.05, 0.05, 0.85).rotateX(0.5).translate(0, 1.25, -0.3),
  ])!;
}

export interface GroundDetailInput {
  data: CityData;
  proj: LocalProjection;
  footprints: SpatialGrid<XZ[]>;
  width: number;
  depth: number;
  /** Outer rings of park/forest areas (Central Park excluded by the caller). */
  parkRings: XZ[][];
  /** Outer rings of grass areas. */
  grassRings: XZ[][];
  /** Tree positions already chosen by the landscape pass: [x, z, scale, slim?]. */
  treeSpots: [number, number, number, boolean?][];
  /** Inside the model bounds and clear of building footprints. */
  free: (x: number, z: number, margin?: number) => boolean;
  /** True when the point falls on a carriageway. */
  onRoad: (x: number, z: number) => boolean;
}

/**
 * Phase 3 ground detailing: shrubs, compound walls, grass-tone patches, flower dots and
 * scattered stones. Everything is instanced ('detail-' names, so the distance toggling in
 * CityScene applies), deterministic (fixed seeds / per-building hashes) and hard-capped.
 * Visual only — no colliders are registered.
 */
export function buildGroundDetails(input: GroundDetailInput): THREE.Group {
  const { data, proj, footprints, width, depth, parkRings, grassRings, treeSpots, free, onRoad } = input;
  const group = new THREE.Group();
  group.name = 'groundDetails';

  const bushes: THREE.Matrix4[] = [];
  const bushColors: THREE.Color[] = [];
  const walls: THREE.Matrix4[] = [];
  const wallColors: THREE.Color[] = [];
  const patches: THREE.Matrix4[] = [];
  const patchColors: THREE.Color[] = [];
  const flowers: THREE.Matrix4[] = [];
  const flowerColors: THREE.Color[] = [];
  const rocks: THREE.Matrix4[] = [];
  const rockColors: THREE.Color[] = [];
  const pumps: THREE.Matrix4[] = [];
  const pumpColors: THREE.Color[] = [];
  const gates: THREE.Matrix4[] = [];
  const gateColors: THREE.Color[] = [];

  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz)));

  const addBush = (r: () => number, x: number, z: number) => {
    if (bushes.length >= MAX_BUSHES) return;
    const s = 0.7 + r() * 0.9;
    place(bushes, x, 0.32 * s, z, r() * Math.PI * 2, s, s * (0.55 + r() * 0.2), s * (0.8 + r() * 0.4));
    bushColors.push(new THREE.Color(pick(r, BUSH_COLORS)));
  };

  // --- Shrubs: scattered in parks/grass, plus a loose ring near some trees. ---
  {
    const r = rng(0x3d3a11);
    for (const ring of [...parkRings, ...grassRings]) {
      if (bushes.length >= MAX_BUSHES) break;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of ring) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const n = Math.min(120, ((maxX - minX) * (maxZ - minZ)) / 90);
      for (let i = 0; i < n && bushes.length < MAX_BUSHES; i++) {
        const x = minX + r() * (maxX - minX);
        const z = minZ + r() * (maxZ - minZ);
        if (pointInRing(x, z, ring) && free(x, z) && !onRoad(x, z)) addBush(r, x, z);
      }
    }
    // Near trees: 1–2 shrubs tucked 2–4 m from the trunk (reads as planted beds).
    for (const [tx, tz] of treeSpots) {
      if (bushes.length >= MAX_BUSHES) break;
      if (r() > 0.3) continue;
      const count = r() < 0.5 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const d = 2 + r() * 2;
        const x = tx + Math.cos(a) * d;
        const z = tz + Math.sin(a) * d;
        if (free(x, z) && !onRoad(x, z)) addBush(r, x, z);
      }
    }
  }

  // --- Grass-tone patches + flower dots on the green areas. ---
  {
    const r = rng(0x51f7a3);
    for (const ring of [...parkRings, ...grassRings]) {
      if (patches.length >= MAX_PATCHES && flowers.length >= MAX_FLOWERS) break;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of ring) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const area = (maxX - minX) * (maxZ - minZ);
      const np = Math.min(60, area / 160);
      for (let i = 0; i < np && patches.length < MAX_PATCHES; i++) {
        const x = minX + r() * (maxX - minX);
        const z = minZ + r() * (maxZ - minZ);
        if (!pointInRing(x, z, ring) || !free(x, z, 0.5) || onRoad(x, z)) continue;
        place(patches, x, 0.03, z, r() * Math.PI, 2 + r() * 3, 0.04, 2 + r() * 3);
        patchColors.push(new THREE.Color(pick(r, PATCH_COLORS)));
      }
      // Flowers only in parks (not plain grass), clustered in small beds.
      if (!parkRings.includes(ring)) continue;
      const nf = Math.min(40, area / 220);
      for (let i = 0; i < nf && flowers.length < MAX_FLOWERS; i++) {
        const cx = minX + r() * (maxX - minX);
        const cz = minZ + r() * (maxZ - minZ);
        if (!pointInRing(cx, cz, ring) || !free(cx, cz, 0.5) || onRoad(cx, cz)) continue;
        const dots = 3 + Math.floor(r() * 4);
        for (let d = 0; d < dots && flowers.length < MAX_FLOWERS; d++) {
          const x = cx + (r() - 0.5) * 1.6;
          const z = cz + (r() - 0.5) * 1.6;
          if (pointInRing(x, z, ring) && free(x, z, 0.3) && !onRoad(x, z)) {
            place(flowers, x, 0.1, z, r() * Math.PI, 1, 1, 1);
            flowerColors.push(new THREE.Color(pick(r, FLOWER_COLORS)));
          }
        }
      }
    }
  }

  // --- Compound walls: low walls on a ring offset ~1.5 m from a subset of house footprints,
  //     with a gate gap in the longest side. Segments that would cross a road or another
  //     building are dropped, so walls stay conservative in dense blocks. ---
  {
    for (const b of data.buildings) {
      if (walls.length >= MAX_WALLS) break;
      if (b.isPart || b.height > 15 || b.minHeight > 0.5) continue;
      const h = hashString(b.id);
      const r = rng(h ^ 0x77c3d9);
      if (r() > 0.35) continue; // only about a third of houses get a compound wall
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
      if (area < 20 || area > 400) continue;
      cx /= ring.length; cz /= ring.length;
      let avgR = 0;
      for (const [x, z] of ring) avgR += Math.hypot(x - cx, z - cz);
      avgR /= ring.length;
      if (avgR < 1.5) continue;
      const k = 1 + 1.5 / avgR;
      const outer: XZ[] = ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
      // Longest edge carries the gate gap.
      let gateEdge = 0, gateLen = 0;
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i], c = outer[(i + 1) % outer.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len > gateLen) { gateLen = len; gateEdge = i; }
      }
      const wallH = 0.9 + r() * 0.3;
      const color = new THREE.Color(pick(r, WALL_COLORS));
      const seg = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.8 || walls.length >= MAX_WALLS) return;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (pointInRing(mx, mz, ring) || footprints.contains(mx, mz, 0) || onRoad(mx, mz)) return;
        if (Math.abs(mx) > width / 2 - 1 || Math.abs(mz) > depth / 2 - 1) return;
        place(walls, mx, 0, mz, Math.atan2(-(bz - az) / len, (bx - ax) / len), len, wallH, 0.15);
        wallColors.push(color);
      };
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i], c = outer[(i + 1) % outer.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 1.2) continue;
        if (i === gateEdge && len > 3.4) {
          const ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len;
          const half = (len - 1.4) / 2; // 1.4 m gate gap centred on the edge
          seg(a[0], a[1], a[0] + ux * half, a[1] + uz * half);
          seg(c[0] - ux * half, c[1] - uz * half, c[0], c[1]);
          // Painted metal gate panel closing the gap (blue/red/maroon gates are
          // everywhere in Mahendranagar). Only when the gap midpoint is clear.
          if (gates.length < MAX_GATES) {
            const gmx = (a[0] + c[0]) / 2, gmz = (a[1] + c[1]) / 2;
            if (!pointInRing(gmx, gmz, ring) && !footprints.contains(gmx, gmz, 0) && !onRoad(gmx, gmz)
              && Math.abs(gmx) <= width / 2 - 1 && Math.abs(gmz) <= depth / 2 - 1) {
              place(gates, gmx, 0, gmz, Math.atan2(-uz, ux), 1.4, 1, 1);
              gateColors.push(new THREE.Color(pick(r, GATE_COLORS)));
            }
          }
        } else {
          seg(a[0], a[1], c[0], c[1]);
        }
      }
      // Hand pump inside some walled plots, between the house wall and the gate side
      // (0.88 of the way to the wall ring keeps it clear of the footprint).
      if (pumps.length < MAX_PUMPS && r() < 0.3) {
        const ga = outer[gateEdge], gc = outer[(gateEdge + 1) % outer.length];
        const gmx = (ga[0] + gc[0]) / 2, gmz = (ga[1] + gc[1]) / 2;
        const px = cx + (gmx - cx) * 0.88, pz = cz + (gmz - cz) * 0.88;
        if (!pointInRing(px, pz, ring) && pointInRing(px, pz, outer) && free(px, pz, 0.3) && !onRoad(px, pz)) {
          place(pumps, px, 0, pz, Math.atan2(gmx - cx, gmz - cz), 1, 1, 1);
          pumpColors.push(new THREE.Color(pick(r, PUMP_COLORS)));
        }
      }
    }
  }

  // --- Sparse stones on open ground. ---
  {
    const r = rng(0x2b6e91);
    for (let i = 0; i < MAX_ROCKS * 6 && rocks.length < MAX_ROCKS; i++) {
      const x = (r() - 0.5) * (width - 6);
      const z = (r() - 0.5) * (depth - 6);
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.5 + r() * 1.1;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
    }
  }

  // --- Riverbank boulders: scattered stones along the sand banks of real wide
  //     waterways (the Mahakali's braided bars are strewn with gravel/boulders).
  //     Anchored to waterway lines only; placed just off the water ribbon. ---
  {
    const r = rng(0x7c1d42);
    const MAX_BANK_ROCKS = 120;
    let bankRocks = 0;
    for (const w of data.waterways) {
      if (bankRocks >= MAX_BANK_ROCKS) break;
      if (w.width < 8) continue;
      const pts = w.line.map((p) => proj.project(p));
      for (let i = 1; i < pts.length && bankRocks < MAX_BANK_ROCKS; i++) {
        const [ax, az] = pts[i - 1];
        const [bx, bz] = pts[i];
        const segLen = Math.hypot(bx - ax, bz - az);
        const dx = (bx - ax) / (segLen || 1), dz = (bz - az) / (segLen || 1);
        for (let d = 4; d < segLen && bankRocks < MAX_BANK_ROCKS; d += 9) {
          if (r() > 0.45) continue;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (w.width / 2 + 0.5 + r() * 1.8);
          const x = ax + dx * d - dz * off;
          const z = az + dz * d + dx * off;
          if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
          if (footprints.contains(x, z, 0) || onRoad(x, z)) continue;
          const s = 0.6 + r() * 1.3;
          place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
          rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
          bankRocks++;
        }
      }
    }
  }

  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: THREE.Color[], renderOrder?: number) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => inst.setMatrixAt(i, mm));
    colors?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    if (renderOrder !== undefined) inst.renderOrder = renderOrder;
    group.add(inst);
  };

  // Octahedron (8 tris) instead of icosahedron (20): at shrub size the squashed
  // diamond reads the same and saves 12 tris per bush.
  const bush = new THREE.OctahedronGeometry(0.55, 0);
  const bushMat = new THREE.MeshLambertMaterial({ flatShading: true });
  // Same wind sway as the tree crowns, scaled down to shrub size.
  patchCrownSway(bushMat, -0.3, 1.1, 0.03);
  add('detail-bushes', bush, bushMat, bushes, bushColors);
  const wallBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  add('detail-walls', wallBox, new THREE.MeshLambertMaterial(), walls, wallColors);
  // Patches sit just above the green areas (renderOrder -9), depthWrite off like the greens.
  const patchBox = new THREE.BoxGeometry(1, 1, 1);
  add('detail-grass-patches', patchBox, new THREE.MeshLambertMaterial({ depthWrite: false }), patches, patchColors, -8);
  const flowerBox = new THREE.BoxGeometry(0.14, 0.2, 0.14);
  add('detail-flowers', flowerBox, new THREE.MeshLambertMaterial(), flowers, flowerColors);
  const rock = new THREE.IcosahedronGeometry(0.35, 0);
  add('detail-rocks', rock, new THREE.MeshLambertMaterial({ flatShading: true }), rocks, rockColors);
  add('detail-hand-pumps', pumpGeometry(), new THREE.MeshLambertMaterial(), pumps, pumpColors);
  add('detail-gates', gateGeometry(), new THREE.MeshLambertMaterial(), gates, gateColors);

  return group;
}
