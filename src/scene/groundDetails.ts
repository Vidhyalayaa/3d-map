import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, pick, rng } from '../data/rand';
import { patchTextureDetail } from './texturePipeline';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { inBazaar } from './bazaar';
import { BUS_PARK_RADIUS, inBusPark } from './busPark';
import { CAMPUS_RADIUS, inCampus } from './campus';
import { HOSPITAL_RADIUS, inHospital } from './hospital';
import { inMarketLanes, type MarketLanesZone } from './marketLanes';
import { inBusStation, type BusStationZone } from './busStation';
import { inMunicipal, type MunicipalZone } from './municipal';
import { inDistrictAdmin, type DistrictAdminZone } from './districtAdmin';
import { TEMPLE_RADIUS, inTemple } from './temple';
import type { XZ } from './geometry';
import type { SpatialGrid } from './spatial';
import { patchCrownSway, patchFoliageTone, patchParkStone } from './visualPatches';
import { grassBladeGeometry, shrubGeometry } from './envRealism';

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
/** Dry fallen-leaf browns for litter discs under mature trees. */
const LITTER_COLORS = ['#8a6b3f', '#7a5c33', '#96754a', '#6e5636'] as const;

const MAX_BUSHES = 1200;
const MAX_WALLS = 2500;
/** MAH-002 lanes walls ride in their own list/mesh with their own cap:
 *  the shared MAX_WALLS budget is nearly saturated by the existing
 *  bands, and lanes coping caps must never starve walls elsewhere. */
const MAX_LANES_WALLS = 1500;
const MAX_PATCHES = 800;
const MAX_FLOWERS = 600;
const MAX_ROCKS = 150;
const MAX_PUMPS = 150;
const MAX_GATES = 800;
/** Round 3 in-plot greenery caps (own lists/meshes, own allowances). */
export const MAX_PLOT_SOIL = 900;
export const MAX_PLOT_SHRUBS = 900;
export const MAX_PLOT_POTS = 400;
/** Detail Round 5: house meter boxes on walled-plot houses (capped). */
export const MAX_METER_BOXES = 700;
/** Overhaul Phase 1 city-wide micro-scatter caps (own lists/meshes). */
export const MAX_MICRO_STONES = 1800;
export const MAX_MICRO_LITTER = 1000;
export const MAX_MICRO_TUFTS = 1200;
/** Dry/green grass-tuft tones for the Phase 1 micro-scatter. */
const TUFT_COLORS = ['#7fae56', '#a8a95c', '#8ab864', '#b5a86a', '#6f9d4e', '#c2b078'] as const;
/** Meter-box greys (Detail Round 5): weathered utility-cabinet tones. */
export const METER_COLORS = ['#8a8f94', '#7d848c', '#9aa0a3', '#6e7a72'] as const;
/** Dry soil / gravel yard tones for walled-plot ground surfaces. */
const PLOT_SOIL_COLORS = ['#c9b088', '#bfa87e', '#d3bf9c', '#b3a184', '#c2b299'] as const;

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

/**
 * Bazaar gate: the standard panel and posts, plus concrete pillar caps on
 * both posts, a mid rail and a handle bar — the finished gate hardware
 * seen at street level in the gallis.
 */
function bazaarGateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(1, 1.15, 0.05).translate(0, 0.62, 0),
    new THREE.BoxGeometry(1, 0.07, 0.07).translate(0, 1.22, 0),
    new THREE.BoxGeometry(1, 0.06, 0.06).translate(0, 0.62, 0.02),
    new THREE.BoxGeometry(0.09, 1.3, 0.09).translate(-0.55, 0.65, 0),
    new THREE.BoxGeometry(0.09, 1.3, 0.09).translate(0.55, 0.65, 0),
    new THREE.BoxGeometry(0.17, 0.09, 0.17).translate(-0.55, 1.34, 0),
    new THREE.BoxGeometry(0.17, 0.09, 0.17).translate(0.55, 1.34, 0),
    new THREE.BoxGeometry(0.04, 0.3, 0.04).translate(0.42, 0.75, 0.06),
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

/**
 * Round 3 flower pot: terracotta pot (open cylinder, base on the
 * ground) with a green foliage blob. Vertex colours carry the two
 * tones; the instance colour only varies brightness a little.
 * 20 tris (12 pot + 8 blob).
 */
function plotPotGeometry(): THREE.BufferGeometry {
  // OctahedronGeometry is non-indexed, so the cylinder must be too.
  return mergeGeometries([
    paintGeo(new THREE.CylinderGeometry(0.16, 0.12, 0.26, 6, 1, true).toNonIndexed().translate(0, 0.13, 0), '#a85f3f'),
    paintGeo(new THREE.OctahedronGeometry(0.24, 0).translate(0, 0.38, 0), '#4f9d3a'),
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
  /** Bazaar-core centre (see bazaar.ts): gates inside the band get pillar
   *  caps, a mid rail and a handle. Null disables the band treatment. */
  bazaarCentre?: XZ | null;
  /** Bus-park centre (see busPark.ts): gates/walls inside the band get the
   *  same finished hardware, gravel stones scatter on the apron, and leaf
   *  litter gathers under the band's mature trees. Null disables it. */
  busParkCentre?: XZ | null;
  /** Hospital centre (see hospital.ts): gates/walls inside the band get the
   *  same finished hardware, fine gravel stones scatter on the dirt
   *  courtyard, and leaf litter gathers under the band's mature grove
   *  trees. Null disables it. */
  hospitalCentre?: XZ | null;
  /** Temple centre (see temple.ts): gates/walls inside the band get the
   *  same finished hardware, fine stones scatter on the packed-earth
   *  courtyard surround, and leaf litter gathers under the band's
   *  mature peepal trees. Null disables it. */
  templeCentre?: XZ | null;
  /** Campus centre (see campus.ts): gates/walls inside the band get the
   *  same finished hardware, fine stones scatter on the maidan surround,
   *  and leaf litter gathers under the band's mature shade trees. Null
   *  disables it. */
  campusCentre?: XZ | null;
  /** MAH-002 market-lanes zone (see marketLanes.ts): gates/walls on the
   *  numbered lanes outside the bazaar disc get the same finished
   *  hardware (own wall list + cap, so the shared wall budget and the
   *  bazaar disc are untouched), and leaf litter gathers under the
   *  lanes' mature trees. Null disables it. */
  marketLanesZone?: MarketLanesZone | null;
  /** MAH-003 bus-station zone (see busStation.ts): gates/walls inside
   *  the station rectangle get the same finished hardware, and gravel
   *  stones scatter over the dirt/gravel ground outside the AREA-003
   *  disc (the disc keeps its own scatter untouched). Null disables
   *  it. */
  busStationZone?: BusStationZone | null;
  /** MAH-004 municipal zone (see municipal.ts): gates/walls inside
   *  the compound rectangle / satellite discs get the same finished
   *  hardware, and fine stones scatter over the dirt forecourt
   *  outside every earlier band (those keep their own scatter
   *  untouched). Null disables it. */
  municipalZone?: MunicipalZone | null;
  /** MAH-005 District Admin cluster zone (see districtAdmin.ts):
   *  gates/walls inside the cluster rectangle get the same finished
   *  hardware, and fine stones scatter over the compound forecourt
   *  outside every earlier band (those keep their own scatter
   *  untouched). Null disables it. */
  districtAdminZone?: DistrictAdminZone | null;
}

/**
 * Phase 3 ground detailing: shrubs, compound walls, grass-tone patches, flower dots and
 * scattered stones. Everything is instanced ('detail-' names, so the distance toggling in
 * CityScene applies), deterministic (fixed seeds / per-building hashes) and hard-capped.
 * Visual only — no colliders are registered.
 */
export function buildGroundDetails(input: GroundDetailInput): THREE.Group {
  const { data, proj, footprints, width, depth, parkRings, grassRings, treeSpots, free, onRoad, bazaarCentre = null, busParkCentre = null, hospitalCentre = null, templeCentre = null, campusCentre = null, marketLanesZone = null, busStationZone = null, municipalZone = null, districtAdminZone = null } = input;
  /** Inside any detailed band (bazaar core, bus park, hospital area, temple area or campus area). */
  const inBand = (x: number, z: number) => inBazaar(x, z, bazaarCentre) || inBusPark(x, z, busParkCentre) || inBusStation(x, z, busStationZone) || inMunicipal(x, z, municipalZone) || inDistrictAdmin(x, z, districtAdminZone) || inHospital(x, z, hospitalCentre) || inTemple(x, z, templeCentre) || inCampus(x, z, campusCentre);
  /** MAH-002: inside the planned-lanes grid but outside the bazaar disc. */
  const inLanes = (x: number, z: number) => inMarketLanes(x, z, marketLanesZone, bazaarCentre);
  const group = new THREE.Group();
  group.name = 'groundDetails';

  const bushes: THREE.Matrix4[] = [];
  const bushColors: THREE.Color[] = [];
  const walls: THREE.Matrix4[] = [];
  const wallColors: THREE.Color[] = [];
  const bazaarWalls: THREE.Matrix4[] = [];
  const bazaarWallColors: THREE.Color[] = [];
  const lanesWalls: THREE.Matrix4[] = [];
  const lanesWallColors: THREE.Color[] = [];
  const litter: THREE.Matrix4[] = [];
  const litterColors: THREE.Color[] = [];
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
  const bazaarGates: THREE.Matrix4[] = [];
  const bazaarGateColors: THREE.Color[] = [];
  // Round 3 in-plot greenery lists (own caps, filled by the appended pass below).
  const plotSoil: THREE.Matrix4[] = [];
  const plotSoilColors: THREE.Color[] = [];
  const plotShrubs: THREE.Matrix4[] = [];
  const plotShrubColors: THREE.Color[] = [];
  const plotPots: THREE.Matrix4[] = [];
  const plotPotColors: THREE.Color[] = [];
  // Round 5 house meter boxes (own cap, filled by the appended pass below).
  const meterBoxes: THREE.Matrix4[] = [];
  const meterColors: THREE.Color[] = [];
  // Overhaul Phase 1 micro-scatter lists (own caps, appended pass below).
  const microStones: THREE.Matrix4[] = [];
  const microStoneColors: THREE.Color[] = [];
  const microLitter: THREE.Matrix4[] = [];
  const microLitterColors: THREE.Color[] = [];
  const microTufts: THREE.Matrix4[] = [];
  const microTuftColors: THREE.Color[] = [];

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
      if (walls.length + bazaarWalls.length >= MAX_WALLS) break;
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
        if (len < 0.8) return;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const band = inBand(mx, mz);
        const lanesSeg = !band && inLanes(mx, mz);
        // Lanes walls carry their own cap (see MAX_LANES_WALLS); every
        // other segment keeps the shared budget check exactly as before.
        if (lanesSeg ? lanesWalls.length >= MAX_LANES_WALLS : walls.length + bazaarWalls.length >= MAX_WALLS) return;
        if (pointInRing(mx, mz, ring) || footprints.contains(mx, mz, 0) || onRoad(mx, mz)) return;
        if (Math.abs(mx) > width / 2 - 1 || Math.abs(mz) > depth / 2 - 1) return;
        const yaw = Math.atan2(-(bz - az) / len, (bx - ax) / len);
        if (band) {
          // Band walls (bazaar gallis, bus-park lodges, hospital plots): weathered plaster
          // (stone patch) + a concrete coping cap along the top, as on real
          // compound walls. The cap rides in the same instanced mesh (same
          // unit box, cap colour).
          place(bazaarWalls, mx, 0, mz, yaw, len, wallH, 0.15);
          bazaarWallColors.push(color);
          place(bazaarWalls, mx, wallH, mz, yaw, len, 0.08, 0.24);
          bazaarWallColors.push(new THREE.Color('#c9c0ac'));
        } else if (lanesSeg) {
          // MAH-002 lanes walls: same weathered plaster + coping as the
          // bazaar, in their own list/mesh so the shared wall budget and
          // the disc's walls are untouched.
          place(lanesWalls, mx, 0, mz, yaw, len, wallH, 0.15);
          lanesWallColors.push(color);
          place(lanesWalls, mx, wallH, mz, yaw, len, 0.08, 0.24);
          lanesWallColors.push(new THREE.Color('#c9c0ac'));
        } else {
          place(walls, mx, 0, mz, yaw, len, wallH, 0.15);
          wallColors.push(color);
        }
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
          // Inside a detailed band the gate gets pillar caps + handle hardware.
          if (gates.length + bazaarGates.length < MAX_GATES) {
            const gmx = (a[0] + c[0]) / 2, gmz = (a[1] + c[1]) / 2;
            if (!pointInRing(gmx, gmz, ring) && !footprints.contains(gmx, gmz, 0) && !onRoad(gmx, gmz)
              && Math.abs(gmx) <= width / 2 - 1 && Math.abs(gmz) <= depth / 2 - 1) {
              if (inBand(gmx, gmz) || inLanes(gmx, gmz)) {
                place(bazaarGates, gmx, 0, gmz, Math.atan2(-uz, ux), 1.4, 1, 1);
                bazaarGateColors.push(new THREE.Color(pick(r, GATE_COLORS)));
              } else {
                place(gates, gmx, 0, gmz, Math.atan2(-uz, ux), 1.4, 1, 1);
                gateColors.push(new THREE.Color(pick(r, GATE_COLORS)));
              }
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

  // --- Apron gravel at the bus park: loose stones scattered over the
  //     dirt/gravel apron inside the band (catalogue: gravel apron, bare
  //     earth lot). Anchored to the band disc; kept off roads and
  //     footprints, and inside the shared rocks cap. ---
  if (busParkCentre) {
    const r = rng(0x51ab9);
    const MAX_APRON_STONES = 70;
    let placed = 0;
    // Own allowance on top of the shared rocks cap: the sparse-stone and
    // riverbank passes above can already fill MAX_ROCKS in river cities,
    // and the apron gravel must still appear at the terminus.
    for (let i = 0; i < MAX_APRON_STONES * 8 && placed < MAX_APRON_STONES; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * (BUS_PARK_RADIUS - 8);
      const x = busParkCentre[0] + Math.cos(a) * d;
      const z = busParkCentre[1] + Math.sin(a) * d;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.5 + r() * 1.0;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- MAH-003 station gravel: loose stones over the dirt/gravel
  //     station ground inside the rectangle but OUTSIDE the AREA-003
  //     disc (the disc keeps its own scatter above, byte-identical) —
  //     the rough western overflow and southern parking of the real
  //     ground. Own seed and allowance, kept off roads/footprints. ---
  if (busStationZone) {
    const r = rng(0x3b57a1);
    const MAX_STATION_STONES = 90;
    let placed = 0;
    for (let i = 0; i < MAX_STATION_STONES * 8 && placed < MAX_STATION_STONES; i++) {
      const x = busStationZone.minX + r() * (busStationZone.maxX - busStationZone.minX);
      const z = busStationZone.minZ + r() * (busStationZone.maxZ - busStationZone.minZ);
      if (busParkCentre && Math.hypot(x - busParkCentre[0], z - busParkCentre[1]) <= BUS_PARK_RADIUS) continue;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.5 + r() * 1.0;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- MAH-004 municipal forecourt stones: fine stones scattered
  //     over the dirt forecourt inside the compound rectangle and
  //     the satellite discs, OUTSIDE every earlier band (those keep
  //     their own scatter byte-identical) — the swept institutional
  //     ground of the real compound. Own seed and allowance, kept
  //     off roads/footprints. ---
  if (municipalZone) {
    const r = rng(0x4d75a1);
    const MAX_MUNICIPAL_STONES = 80;
    const inEarlier = (x: number, z: number) =>
      inBazaar(x, z, bazaarCentre) || inMarketLanes(x, z, marketLanesZone, bazaarCentre)
      || inBusPark(x, z, busParkCentre) || inBusStation(x, z, busStationZone)
      || inHospital(x, z, hospitalCentre) || inTemple(x, z, templeCentre) || inCampus(x, z, campusCentre);
    const discs: { c: XZ; rad: number }[] = [];
    if (municipalZone.cityHall) discs.push({ c: municipalZone.cityHall, rad: 100 });
    if (municipalZone.multipurpose) discs.push({ c: municipalZone.multipurpose, rad: 70 });
    let placed = 0;
    for (let i = 0; i < MAX_MUNICIPAL_STONES * 8 && placed < MAX_MUNICIPAL_STONES; i++) {
      let x: number, z: number;
      if (discs.length && r() < 0.35) {
        const d = discs[Math.floor(r() * discs.length)];
        const a = r() * Math.PI * 2;
        const dist = Math.sqrt(r()) * d.rad;
        x = d.c[0] + Math.cos(a) * dist;
        z = d.c[1] + Math.sin(a) * dist;
      } else {
        x = municipalZone.minX + r() * (municipalZone.maxX - municipalZone.minX);
        z = municipalZone.minZ + r() * (municipalZone.maxZ - municipalZone.minZ);
      }
      if (inEarlier(x, z)) continue;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.4 + r() * 0.8;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- MAH-005 District Admin forecourt stones: fine stones
  //     scattered over the compound forecourt inside the compound
  //     rectangle (or the cluster rectangle when no compound is
  //     derived), OUTSIDE every earlier band incl. MAH-004 (those
  //     keep their own scatter byte-identical) — the swept
  //     institutional ground of the real compound. Own seed and
  //     allowance, kept off roads/footprints. ---
  if (districtAdminZone) {
    const r = rng(0xda005);
    const MAX_DA_STONES = 80;
    const inEarlier = (x: number, z: number) =>
      inBazaar(x, z, bazaarCentre) || inMarketLanes(x, z, marketLanesZone, bazaarCentre)
      || inBusPark(x, z, busParkCentre) || inBusStation(x, z, busStationZone)
      || inMunicipal(x, z, municipalZone)
      || inHospital(x, z, hospitalCentre) || inTemple(x, z, templeCentre) || inCampus(x, z, campusCentre);
    const rect = districtAdminZone.compound ?? districtAdminZone;
    let placed = 0;
    for (let i = 0; i < MAX_DA_STONES * 8 && placed < MAX_DA_STONES; i++) {
      const x = rect.minX + r() * (rect.maxX - rect.minX);
      const z = rect.minZ + r() * (rect.maxZ - rect.minZ);
      if (inEarlier(x, z)) continue;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.4 + r() * 0.8;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- Courtyard gravel at the hospital: fine stones scattered over the
  //     dirt courtyard inside the band (catalogue: dirt courtyard between
  //     the blocks). Anchored to the band disc; kept off roads and
  //     footprints, with its own allowance like the bus-park apron. ---
  if (hospitalCentre) {
    const r = rng(0x48a11);
    const MAX_COURTYARD_STONES = 60;
    let placed = 0;
    for (let i = 0; i < MAX_COURTYARD_STONES * 8 && placed < MAX_COURTYARD_STONES; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * (HOSPITAL_RADIUS - 10);
      const x = hospitalCentre[0] + Math.cos(a) * d;
      const z = hospitalCentre[1] + Math.sin(a) * d;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.4 + r() * 0.8;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- Courtyard stones at the temple: fine stones scattered over the
  //     packed-earth surround inside the band (catalogue: checkered
  //     courtyard with a peepal tree). Anchored to the band disc; kept
  //     off roads and footprints, with its own allowance like the
  //     hospital courtyard. ---
  if (templeCentre) {
    const r = rng(0x7e391);
    const MAX_TEMPLE_STONES = 50;
    let placed = 0;
    for (let i = 0; i < MAX_TEMPLE_STONES * 8 && placed < MAX_TEMPLE_STONES; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * (TEMPLE_RADIUS - 10);
      const x = templeCentre[0] + Math.cos(a) * d;
      const z = templeCentre[1] + Math.sin(a) * d;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.4 + r() * 0.8;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- Maidan stones at the campus: fine stones scattered over the
  //     dirt surround inside the band (catalogue: huge grass maidan
  //     with dirt cricket pitch). Anchored to the band disc; kept off
  //     roads and footprints, with its own allowance like the temple
  //     courtyard. ---
  if (campusCentre) {
    const r = rng(0x3c1a7);
    const MAX_CAMPUS_STONES = 50;
    let placed = 0;
    for (let i = 0; i < MAX_CAMPUS_STONES * 8 && placed < MAX_CAMPUS_STONES; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * (CAMPUS_RADIUS - 12);
      const x = campusCentre[0] + Math.cos(a) * d;
      const z = campusCentre[1] + Math.sin(a) * d;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      if (!free(x, z, 0.5) || onRoad(x, z)) continue;
      const s = 0.4 + r() * 0.8;
      place(rocks, x, 0.12 * s, z, r() * Math.PI * 2, s, s * 0.55, s * (0.7 + r() * 0.5));
      rockColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
      placed++;
    }
  }

  // --- Fallen-leaf litter under mature band trees: a flat brown disc at
  //     each real tree position in a detailed band (anchored, never scattered). ---
  if (bazaarCentre || busParkCentre || hospitalCentre || templeCentre || campusCentre) {
    const r = rng(0x11fe7);
    for (const [x, z, s] of treeSpots) {
      if (litter.length >= 200) break;
      if (s < 1.0 || !inBand(x, z)) continue;
      place(litter, x, 0.02, z, r() * Math.PI * 2, s * 1.7, 1, s * 1.7);
      litterColors.push(new THREE.Color(pick(r, LITTER_COLORS)));
    }
  }
  // MAH-002: same litter under the lanes' mature trees, on its own rng
  // stream so the band loop above draws exactly as before.
  if (marketLanesZone) {
    const r = rng(0x11fe7 ^ 0x1a2b3);
    for (const [x, z, s] of treeSpots) {
      if (litter.length >= 200) break;
      if (s < 1.0 || !inLanes(x, z)) continue;
      place(litter, x, 0.02, z, r() * Math.PI * 2, s * 1.7, 1, s * 1.7);
      litterColors.push(new THREE.Color(pick(r, LITTER_COLORS)));
    }
  }

  // --- Round 3 in-plot greenery: soil/gravel yard surfaces, shrubs
  //     and hedge rows inside walled plots, flower pots at gates.
  //     Targets exactly the wall-eligible building subset (the same
  //     first hash draw as the walls pass above, replicated — that
  //     pass is untouched), with its own placement rng per building
  //     and its own caps. Parametric placements matching verified
  //     character as a class (walled plots with courtyards and plot
  //     trees, MAH-013 notes); which plot gets what is hash-chosen.
  //     Clearance mirrors the walls/pumps: inside the wall ring,
  //     outside the house footprint, off carriageways, in bounds. ---
  {
    for (const b of data.buildings) {
      if (plotSoil.length >= MAX_PLOT_SOIL && plotShrubs.length >= MAX_PLOT_SHRUBS && plotPots.length >= MAX_PLOT_POTS) break;
      if (b.isPart || b.height > 15 || b.minHeight > 0.5) continue;
      const h = hashString(b.id);
      if (rng(h ^ 0x77c3d9)() > 0.35) continue; // same walled-plot subset as the walls pass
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
      const r = rng(h ^ 0x3a11d);
      const clear = (x: number, z: number, margin: number) =>
        pointInRing(x, z, outer) && !pointInRing(x, z, ring) && free(x, z, margin) && !onRoad(x, z)
        && Math.abs(x) <= width / 2 - 1 && Math.abs(z) <= depth / 2 - 1;
      const inset = (x: number, z: number, d: number): XZ => {
        const l = Math.hypot(cx - x, cz - z) || 1;
        return [x + ((cx - x) / l) * d, z + ((cz - z) / l) * d];
      };
      // Soil/gravel yard patches in the ring between house and wall.
      const nSoil = 2 + Math.floor(r() * 3);
      for (let i = 0; i < nSoil && plotSoil.length < MAX_PLOT_SOIL; i++) {
        const a = r() * Math.PI * 2;
        const d = avgR * (0.55 + r() * 0.45);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (!clear(x, z, 0.3)) continue;
        place(plotSoil, x, 0.025, z, r() * Math.PI, 1.8 + r() * 2.2, 0.04, 1.8 + r() * 2.2);
        plotSoilColors.push(new THREE.Color(pick(r, PLOT_SOIL_COLORS)));
      }
      // Shrubs tucked just inside the wall ring.
      const nShrub = 1 + Math.floor(r() * 3);
      for (let i = 0; i < nShrub && plotShrubs.length < MAX_PLOT_SHRUBS; i++) {
        const ei = Math.floor(r() * outer.length);
        const a = outer[ei], c = outer[(ei + 1) % outer.length];
        const t = 0.15 + r() * 0.7;
        const [ix, iz] = inset(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, 0.6);
        if (!clear(ix, iz, 0.3)) continue;
        const s = 0.6 + r() * 0.7;
        place(plotShrubs, ix, 0.32 * s, iz, r() * Math.PI * 2, s, s * (0.55 + r() * 0.2), s * (0.8 + r() * 0.4));
        plotShrubColors.push(new THREE.Color(pick(r, BUSH_COLORS)));
      }
      // Longest edge carries the gate (same rule as the walls pass).
      let gateEdge = 0, gateLen = 0;
      for (let i = 0; i < outer.length; i++) {
        const a = outer[i], c = outer[(i + 1) % outer.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len > gateLen) { gateLen = len; gateEdge = i; }
      }
      // Hedge row along the longest edge on a hash subset.
      if (r() < 0.25 && gateLen > 3 && plotShrubs.length < MAX_PLOT_SHRUBS) {
        const a = outer[gateEdge], c = outer[(gateEdge + 1) % outer.length];
        const [ix, iz] = inset((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, 0.55);
        if (clear(ix, iz, 0.3)) {
          const yaw = Math.atan2(-(c[1] - a[1]) / gateLen, (c[0] - a[0]) / gateLen);
          place(plotShrubs, ix, 0.3, iz, yaw, gateLen * 0.75, 0.55, 0.55);
          plotShrubColors.push(new THREE.Color(pick(r, BUSH_COLORS)));
        }
      }
      // Flower pots flanking the gate gap on a hash subset.
      if (r() < 0.5 && gateLen > 3.4) {
        const a = outer[gateEdge], c = outer[(gateEdge + 1) % outer.length];
        const ux = (c[0] - a[0]) / gateLen, uz = (c[1] - a[1]) / gateLen;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        for (const sgn of [-1, 1]) {
          if (plotPots.length >= MAX_PLOT_POTS) break;
          const [ix, iz] = inset(mx + ux * sgn * 0.95, mz + uz * sgn * 0.95, 0.7);
          if (!clear(ix, iz, 0.2)) continue;
          place(plotPots, ix, 0, iz, r() * Math.PI * 2, 1, 1, 1);
          const tone = 0.92 + r() * 0.14;
          plotPotColors.push(new THREE.Color(tone, tone, tone));
        }
      }
    }
  }

  // --- Round 5 house meter boxes: small grey cabinets on house walls
  //     beside the gate of walled plots (shops already carry utility
  //     boxes from details.ts; detached houses get theirs here).
  //     Targets exactly the wall-eligible subset (same first hash draw
  //     replicated — the walls and Round 3 passes are untouched), own
  //     placement rng per building, own cap. Parametric placement
  //     matching verified character as a class (utility clutter on
  //     every frontage, catalogue); which house gets one is
  //     hash-chosen. No readable text. Clearance: box centre outside
  //     the footprint (back face 2 cm clear of the wall — no overlap
  //     into the building), off carriageways, in bounds. ---
  {
    for (const b of data.buildings) {
      if (meterBoxes.length >= MAX_METER_BOXES) break;
      if (b.isPart || b.height > 15 || b.minHeight > 0.5) continue;
      const h = hashString(b.id);
      if (rng(h ^ 0x77c3d9)() > 0.35) continue; // same walled-plot subset as the walls pass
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
      const r = rng(h ^ 0x5e7e5);
      if (r() > 0.7) continue; // most walled houses carry a meter box
      // Longest edge carries the gate (same rule as the walls pass);
      // the meter box sits on that wall, beside the gate gap.
      let gateEdge = 0, gateLen = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len > gateLen) { gateLen = len; gateEdge = i; }
      }
      if (gateLen < 2.5) continue;
      const a = ring[gateEdge], c = ring[(gateEdge + 1) % ring.length];
      const t = r() < 0.5 ? 0.22 : 0.78;
      const wx = a[0] + (c[0] - a[0]) * t, wz = a[1] + (c[1] - a[1]) * t;
      const ol = Math.hypot(wx - cx, wz - cz) || 1;
      const ox = (wx - cx) / ol, oz = (wz - cz) / ol;
      const px = wx + ox * 0.1, pz = wz + oz * 0.1;
      if (pointInRing(px, pz, ring) || footprints.contains(px, pz, 0) || onRoad(px, pz)) continue;
      if (Math.abs(px) > width / 2 - 1 || Math.abs(pz) > depth / 2 - 1) continue;
      const yaw = Math.atan2(ox, oz);
      const color = new THREE.Color(pick(r, METER_COLORS));
      place(meterBoxes, px, 1.05, pz, yaw, 0.42, 0.58, 0.16);
      meterColors.push(color);
      // Conduit stub rising from the cabinet toward the eaves.
      place(meterBoxes, wx + ox * 0.06, 1.63, wz + oz * 0.06, yaw, 0.07, 0.9, 0.07);
      meterColors.push(color);
    }
  }

  // --- OVERHAUL PHASE 1 (§15/§16 environment micro-detail): city-wide
  //     small-stone scatter, fallen-leaf litter under every mature tree
  //     (the MAH bands keep their own anchored litter above; this pass
  //     runs on its own rng streams, appended last, so every existing
  //     placement stays byte-identical), and dry/green grass tufts near
  //     trees and on open ground. Parametric dressing matching verified
  //     Terai character as a class — positions are hash-scattered, never
  //     claimed surveyed. Kept off carriageways and footprints; own
  //     caps; 'detail-micro-*' names join the small-detail LOD tier in
  //     CityScene so the bench framing pays nothing for them. ---
  {
    const r = rng(0x9e3779);
    for (let i = 0; i < MAX_MICRO_STONES * 4 && microStones.length < MAX_MICRO_STONES; i++) {
      const x = (r() - 0.5) * (width - 6);
      const z = (r() - 0.5) * (depth - 6);
      if (!free(x, z, 0.3) || onRoad(x, z)) continue;
      const s = 0.3 + r() * 0.75;
      place(microStones, x, 0.1 * s, z, r() * Math.PI * 2, s, s * 0.5, s * (0.7 + r() * 0.5));
      microStoneColors.push(new THREE.Color(pick(r, ROCK_COLORS)));
    }
  }
  {
    const r = rng(0x1eaf01);
    for (const [x, z, s] of treeSpots) {
      if (microLitter.length >= MAX_MICRO_LITTER) break;
      if (s < 0.8) continue;
      if (Math.abs(x) > width / 2 - 2 || Math.abs(z) > depth / 2 - 2) continue;
      // Slightly smaller and lower than the band litter discs, so the
      // two layers nest instead of z-fighting where they overlap.
      place(microLitter, x, 0.012, z, r() * Math.PI * 2, s * 1.45, 1, s * 1.45);
      microLitterColors.push(new THREE.Color(pick(r, LITTER_COLORS)));
    }
  }
  {
    const r = rng(0x7f7a11);
    for (const [tx, tz] of treeSpots) {
      if (microTufts.length >= MAX_MICRO_TUFTS) break;
      if (r() > 0.55) continue;
      const count = 1 + Math.floor(r() * 3);
      for (let i = 0; i < count && microTufts.length < MAX_MICRO_TUFTS; i++) {
        const a = r() * Math.PI * 2;
        const d = 1.4 + r() * 2.8;
        const x = tx + Math.cos(a) * d;
        const z = tz + Math.sin(a) * d;
        if (!free(x, z, 0.2) || onRoad(x, z)) continue;
        const s = 0.7 + r() * 0.9;
        place(microTufts, x, 0, z, r() * Math.PI * 2, s, s * (0.8 + r() * 0.6), s);
        microTuftColors.push(new THREE.Color(pick(r, TUFT_COLORS)));
      }
    }
    for (let i = 0; i < MAX_MICRO_TUFTS * 3 && microTufts.length < MAX_MICRO_TUFTS; i++) {
      const x = (r() - 0.5) * (width - 6);
      const z = (r() - 0.5) * (depth - 6);
      if (!free(x, z, 0.2) || onRoad(x, z)) continue;
      const s = 0.7 + r() * 0.9;
      place(microTufts, x, 0, z, r() * Math.PI * 2, s, s * (0.8 + r() * 0.6), s);
      microTuftColors.push(new THREE.Color(pick(r, TUFT_COLORS)));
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
  // diamond reads the same and saves 12 tris per bush. ROUND 91:
  // displaced/asymmetric shrub form + smooth shading + leafy rim
  // discard, same 8 tris.
  const bush = shrubGeometry();
  const bushMat = new THREE.MeshLambertMaterial();
  // Same wind sway as the tree crowns, scaled down to shrub size.
  patchCrownSway(bushMat, -0.3, 1.1, 0.03);
  // Vegetation Round 1: shrubs/hedges get the foliage tone (leaf-
  // cluster breakup, per-shrub hue drift, dark base → lit top) so
  // they stop reading as plain green diamonds. Shared by
  // detail-bushes and detail-plot-shrubs (same material).
  patchFoliageTone(bushMat, -0.55, 1.1, 1, 1, 0.7);
  patchTextureDetail(bushMat, 'leaf'); // ROUND 89
  add('detail-bushes', bush, bushMat, bushes, bushColors);
  const wallBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const wallMat = new THREE.MeshLambertMaterial();
  patchTextureDetail(wallMat, 'brick'); // ROUND 89 compound-wall brick courses
  add('detail-walls', wallBox, wallMat, walls, wallColors);
  // Bazaar walls share the park stone weathering (plaster grain, base grime).
  const bazaarWallMat = new THREE.MeshLambertMaterial();
  patchParkStone(bazaarWallMat);
  patchTextureDetail(bazaarWallMat, 'plaster'); // ROUND 89
  add('detail-walls-bazaar', wallBox, bazaarWallMat, bazaarWalls, bazaarWallColors);
  add('detail-walls-lanes', wallBox, bazaarWallMat, lanesWalls, lanesWallColors);
  add('detail-leaf-litter', new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ depthWrite: false }), litter, litterColors, -8);
  // Patches sit just above the green areas (renderOrder -9), depthWrite off like the greens.
  const patchBox = new THREE.BoxGeometry(1, 1, 1);
  add('detail-grass-patches', patchBox, new THREE.MeshLambertMaterial({ depthWrite: false }), patches, patchColors, -8);
  const flowerBox = new THREE.BoxGeometry(0.14, 0.2, 0.14);
  add('detail-flowers', flowerBox, new THREE.MeshLambertMaterial(), flowers, flowerColors);
  // QUALITY ROUND 2 trim: 20-tri icosahedron → 8-tri octahedron (small
  // flat-shaded ground clutter; frees ~5.9k tris on the demo fixture).
  const rock = new THREE.OctahedronGeometry(0.35, 0);
  add('detail-rocks', rock, new THREE.MeshLambertMaterial({ flatShading: true }), rocks, rockColors);
  add('detail-hand-pumps', pumpGeometry(), new THREE.MeshLambertMaterial(), pumps, pumpColors);
  add('detail-gates', gateGeometry(), new THREE.MeshLambertMaterial(), gates, gateColors);
  add('detail-gates-bazaar', bazaarGateGeometry(), new THREE.MeshLambertMaterial(), bazaarGates, bazaarGateColors);
  // Round 3 plot greenery (see the appended pass above): soil slabs
  // ride the flat patch box, shrubs the bush geometry/material.
  const plotSoilMat = new THREE.MeshLambertMaterial({ depthWrite: false });
  patchTextureDetail(plotSoilMat, 'soil'); // ROUND 89
  add('detail-plot-soil', patchBox, plotSoilMat, plotSoil, plotSoilColors, -8);
  add('detail-plot-shrubs', bush, bushMat, plotShrubs, plotShrubColors);
  add('detail-plot-pots', plotPotGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), plotPots, plotPotColors);
  // Round 5 house meter boxes ride the unit wall box (see the appended pass).
  add('detail-meter-boxes', wallBox, new THREE.MeshLambertMaterial(), meterBoxes, meterColors);
  // Overhaul Phase 1 micro-scatter: pebbles ride the rock octahedron,
  // litter the flat disc, tufts a 5-tri open cone — all instanced,
  // all in the small-detail LOD tier (CityScene SMALL_DETAILS).
  add('detail-micro-stones', rock, new THREE.MeshLambertMaterial({ flatShading: true }), microStones, microStoneColors);
  add('detail-micro-litter', new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ depthWrite: false }), microLitter, microLitterColors, -8);
  // Round 83: grass tufts sway with the shared gust model.
  // ROUND 91: blade cards (5 tris, same as the cone) with baked
  // dark-base/pale-tip vertex colours instead of the open cone.
  const microTuftMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patchCrownSway(microTuftMat, -0.05, 0.45, 0.05);
  patchFoliageTone(microTuftMat, -0.05, 0.5, 0.8, 0.5);
  add('detail-micro-tufts', grassBladeGeometry(), microTuftMat, microTufts, microTuftColors);

  return group;
}
