import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, ringArea, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import { minAreaRect } from './roofs';

/**
 * MAH-007 — Madann Chowk and Connecting Streets
 * (see docs/areas/MAH-007-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study resolved the name confusion:
 * there are TWO different junctions with similar names, and
 * they must not be merged.
 *
 *   Madann Chowk (double-n, OSM way 557839436, the snapshot
 *   POI) = the bazaar's NW junction: Airport Road × Campus
 *   Road / Street Number 5 at 28.967519, 80.179599 — a
 *   staggered/curved 4-way cross (NOT a roundabout) at the NW
 *   corner of the MAH-002 market-lanes grid, with a small
 *   circular island/platform (~8–12 m) at the curve apex on
 *   the north side of Airport Rd, the Khula Manch open field
 *   to the NW, and dense 2–4-storey shop-houses NE/SE. THIS
 *   is the MAH-007 target.
 *
 *   Madan Chowk (single-n, Google pin 28.9754402, 80.1710071)
 *   = a different junction ~1.23 km NW where NH01 meets the
 *   canal bridge (skewed T/Y, no island). It is documented in
 *   the reference only — NOT built by MAH-007. The name
 *   pattern below deliberately requires the double-n spelling
 *   (or the Devanagari मदन चोक, which the 2011 photo caption
 *   attaches to the bazaar junction) so the NH01 pin can
 *   never be classified as this chowk.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The chowk anchor is name-classified (POIs of
 * any kind; the snapshot carries it as kind 'attraction',
 * streamed OSM as tourism=attraction) and must sit within
 * 60 m of a real road junction (shared vertex of degree ≥ 3,
 * or a geometric segment crossing where the data carries no
 * shared vertex, e.g. the demo grid). The junction node and
 * its arms are derived from the road graph; the island
 * centre is the anchor itself (the OSM way centre — the
 * island polygon's centre) and must lie within 40 m of the
 * junction. Khula Manch is classified as the largest
 * grass-kind area (≥5,000 m²) whose nearest point is within
 * 150 m of the anchor with its centroid north or west of the
 * junction — the mapped grass polygon is the best data
 * candidate for the imagery field (identity MEDIUM
 * confidence: the polygon carries no name in the data).
 * Without an anchor + junction the zone is null and every
 * MAH-007 system stays inert.
 *
 * Boundary ownership: the junction sits at the NW corner of
 * the MAH-002 grid rectangle (Airport Rd = grid N edge,
 * Street Number 5 = grid W edge). MAH-002 owns the grid
 * interior (lanes/buildings S/E of the junction); MAH-007
 * owns the junction itself, the island, the Khula Manch
 * corner, the Campus Rd N arm and the NW/NE/SW corner
 * frontages. Every MAH-007 system yields to the earlier
 * zones (MAH-001 disc, MAH-002 lanes, MAH-006 parks) — see
 * the wiring in traffic.ts / streetDetails.ts / people.ts /
 * landscape.ts. MAH-001–006 geometry and counts are
 * untouched.
 */

export interface MadannChowkAnchors {
  /** Name-classified Madann Chowk POI position (island centre per OSM way). */
  chowk: XZ | null;
  /** Khula Manch grass polygon (best data candidate; identity MEDIUM confidence). */
  khulaRing: XZ[] | null;
}

const NO_ANCHORS: MadannChowkAnchors = { chowk: null, khulaRing: null };

/**
 * Madann Chowk name pattern. Double-n required in Latin script:
 * the single-n "Madan Chowk" is the NH01 canal-bridge junction
 * (a different place ~1.23 km NW) and must NOT match. The
 * Devanagari मदन चोक is included because the dated 2011 photo
 * caption attaches it to the bazaar junction, and OSM has no
 * Madan Chowk at NH01.
 */
const MADANN_NAME = /madann\s*chowk|मदन\s*चोक/i;

/** The anchor must sit this close to a road junction (snapshot: ~15 m). */
const JUNCTION_MAX_DIST = 60;
/** The island centre must sit this close to the junction node. */
const ISLAND_MAX_DIST = 40;
/** Khula Manch mapped-area size gate (snapshot candidate ≈ 32,400 m²). */
const KHULA_AREA_MIN = 5000;
/** Khula Manch ring nearest point must be within this of the anchor. */
const KHULA_MAX_DIST = 150;
/** Junction disc radius (the 4 corners + arm stubs). */
export const CHOWK_RADIUS = 90;
/** Island radius: imagery diameter ~8–12 m (scale-bar ±30%) — parametric. */
export const ISLAND_RADIUS = 5;

function ringCentroid(ring: XZ[]): XZ {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

/** Shortest distance from a point to a ring's edges (metres). */
export function distToChowkRing(x: number, z: number, ring: XZ[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string; cls: string; width: number }

/** Projected road segments within `maxD` of a point (midpoint test). */
function segsNear(data: CityData, proj: LocalProjection, cx: number, cz: number, maxD: number): Seg[] {
  const out: Seg[] = [];
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      if (Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz) > maxD) continue;
      out.push({ ax, az, bx, bz, name: r.name, cls: r.cls, width: r.width });
    }
  }
  return out;
}

/**
 * The road junction nearest (cx, cz): first a shared vertex of
 * degree ≥ 3 (segment-end counting — endpoint 1, mid-path 2,
 * the streetDetails rule), else a geometric segment crossing
 * (datasets like the demo grid carry no shared vertices).
 * Null when no junction lies within `maxD`.
 */
export function nearestJunction(data: CityData, proj: LocalProjection, cx: number, cz: number, maxD = JUNCTION_MAX_DIST): XZ | null {
  const degree = new Map<string, { x: number; z: number; d: number }>();
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    line.forEach(([x, z], i) => {
      if (Math.hypot(x - cx, z - cz) > maxD + 40) return;
      const k = `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
      const e = degree.get(k) ?? { x, z, d: 0 };
      e.d += i === 0 || i === line.length - 1 ? 1 : 2;
      degree.set(k, e);
    });
  }
  let best: XZ | null = null;
  let bestD = maxD;
  for (const e of degree.values()) {
    if (e.d < 3) continue;
    const d = Math.hypot(e.x - cx, e.z - cz);
    if (d < bestD) { bestD = d; best = [e.x, e.z]; }
  }
  if (best) return best;
  // Geometric crossings of segments near the anchor.
  const segs = segsNear(data, proj, cx, cz, maxD + 40);
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i], b = segs[j];
      const d1x = a.bx - a.ax, d1z = a.bz - a.az;
      const d2x = b.bx - b.ax, d2z = b.bz - b.az;
      const den = d1x * d2z - d1z * d2x;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((b.ax - a.ax) * d2z - (b.az - a.az) * d2x) / den;
      const u = ((b.ax - a.ax) * d1z - (b.az - a.az) * d1x) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const px = a.ax + d1x * t, pz = a.az + d1z * t;
      const d = Math.hypot(px - cx, pz - cz);
      if (d < bestD) { bestD = d; best = [px, pz]; }
    }
  }
  return best;
}

/**
 * Classify the Madann Chowk anchor + the Khula Manch grass
 * polygon from the dataset. The chowk pick is the
 * name-matched POI nearest a road junction (within 60 m);
 * without one the anchors are null (nothing invented).
 */
export function madannChowkAnchors(data: CityData, proj: LocalProjection): MadannChowkAnchors {
  let chowk: XZ | null = null;
  let bestD = Infinity;
  for (const p of data.pois) {
    if (!p.name || !MADANN_NAME.test(p.name)) continue;
    const pos = proj.project(p.pos);
    const j = nearestJunction(data, proj, pos[0], pos[1]);
    if (!j) continue;
    const d = Math.hypot(pos[0] - j[0], pos[1] - j[1]);
    if (d < bestD) { bestD = d; chowk = pos; }
  }
  if (!chowk) return NO_ANCHORS;
  const junction = nearestJunction(data, proj, chowk[0], chowk[1])!;
  // Khula Manch: largest grass area near the anchor, centroid N or W.
  let khulaRing: XZ[] | null = null;
  let khulaArea = 0;
  for (const a of data.areas) {
    if (a.kind !== 'grass' || !a.polygon[0] || a.polygon[0].length < 3) continue;
    const ring = a.polygon[0].map((p) => proj.project(p));
    const area = Math.abs(ringArea(ring));
    if (area < KHULA_AREA_MIN || area <= khulaArea) continue;
    const near = pointInRing(chowk[0], chowk[1], ring) ? 0 : distToChowkRing(chowk[0], chowk[1], ring);
    if (near > KHULA_MAX_DIST) continue;
    const c = ringCentroid(ring);
    // North is -z, west is -x: the field lies NW of the junction.
    if (c[0] > junction[0] && c[1] > junction[1]) continue;
    khulaArea = area;
    khulaRing = ring;
  }
  return { chowk, khulaRing };
}

export interface ChowkArm {
  /** Unit direction away from the junction along the arm. */
  dir: XZ;
  /** Road name from the data (null when unnamed — never invented). */
  name: string | null;
  cls: string;
  width: number;
}

export interface MadannChowkZone {
  /** Derived junction node. */
  junction: XZ;
  /** Island centre (the anchor / OSM way centre). */
  island: XZ;
  islandRadius: number;
  /** Junction disc radius for the density systems. */
  radius: number;
  /** Road arms leaving the junction (data-derived). */
  arms: ChowkArm[];
  /** Khula Manch grass ring, when classified. */
  khulaRing: XZ[] | null;
}

/**
 * Derive the MAH-007 zone: the junction node nearest the
 * anchor, its arms from the road graph, and the island at
 * the anchor. Sanity gates: island within 40 m of the
 * junction, at least 3 arms — otherwise null (nothing
 * invented).
 */
export function madannChowkZone(data: CityData, proj: LocalProjection, anchors: MadannChowkAnchors): MadannChowkZone | null {
  if (!anchors.chowk) return null;
  const junction = nearestJunction(data, proj, anchors.chowk[0], anchors.chowk[1]);
  if (!junction) return null;
  if (Math.hypot(anchors.chowk[0] - junction[0], anchors.chowk[1] - junction[1]) > ISLAND_MAX_DIST) return null;
  // Arms: every segment passing through the junction contributes
  // its outward direction(s) — from a shared endpoint, or both
  // ways when the junction falls mid-segment (the demo grid).
  // Directions within ~25° cluster into one arm.
  const arms: ChowkArm[] = [];
  const addArm = (dx: number, dz: number, s: Seg) => {
    const len = Math.hypot(dx, dz);
    if (len < 1) return;
    const dir: XZ = [dx / len, dz / len];
    if (arms.some((a) => a.dir[0] * dir[0] + a.dir[1] * dir[1] > 0.9)) return;
    arms.push({ dir, name: s.name ?? null, cls: s.cls, width: s.width });
  };
  for (const s of segsNear(data, proj, junction[0], junction[1], 120)) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1) continue;
    const t = Math.min(1, Math.max(0, ((junction[0] - s.ax) * dx + (junction[1] - s.az) * dz) / l2));
    const px = s.ax + dx * t, pz = s.az + dz * t;
    if (Math.hypot(junction[0] - px, junction[1] - pz) > 2) continue;
    addArm(s.ax - px, s.az - pz, s);
    addArm(s.bx - px, s.bz - pz, s);
  }
  if (arms.length < 3) return null;
  return {
    junction,
    island: anchors.chowk,
    islandRadius: ISLAND_RADIUS,
    radius: CHOWK_RADIUS,
    arms,
    khulaRing: anchors.khulaRing,
  };
}

/** True inside the MAH-007 junction disc (no zone → false). */
export function inMadannChowk(x: number, z: number, zone: MadannChowkZone | null): boolean {
  return zone !== null && Math.hypot(x - zone.junction[0], z - zone.junction[1]) <= zone.radius;
}

/** Distance to the junction node (Infinity without a zone). */
export function madannChowkDistance(x: number, z: number, zone: MadannChowkZone | null): number {
  return zone ? Math.hypot(x - zone.junction[0], z - zone.junction[1]) : Infinity;
}

/**
 * Frontage yaw for the chowk anchor: direction of the nearest
 * road segment within 150 m (same rule as mahendraParkYaw).
 */
export function madannChowkYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
  let bestD = 150;
  let yaw = 0;
  for (const r of data.roads) {
    const line = r.line.map((ll) => proj.project(ll));
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1) continue;
      const t = Math.min(1, Math.max(0, ((centre[0] - ax) * dx + (centre[1] - az) * dz) / len2));
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(centre[0] - px, centre[1] - pz);
      if (d < bestD) { bestD = d; yaw = Math.atan2(-dz, dx); }
    }
  }
  return yaw;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface ChowkWallSegment { x: number; z: number; len: number; yaw: number }
export interface ChowkIdlerSpot { at: XZ; face: XZ }

export interface MadannChowkLayout {
  /** Tiered circular island/platform at the curve apex. */
  island: { x: number; z: number; r: number };
  /** Plain central pole (central feature identity UNVERIFIED — no statue name). */
  pole: { x: number; z: number };
  /** Khula Manch low wall along the ring edge facing the junction. */
  fieldWall: ChowkWallSegment[];
  /** Football goalposts on the field (2011 photo + imagery: goals on the open ground). */
  goalposts: { x: number; z: number; yaw: number }[];
  idlerSpots: ChowkIdlerSpot[];
}

/** Pull a point toward the centroid until it lies inside the ring. */
function clampInRing(p: XZ, centre: XZ, ring: XZ[]): XZ {
  let [x, z] = p;
  for (let i = 0; i < 6 && !pointInRing(x, z, ring); i++) {
    x = centre[0] + (x - centre[0]) * 0.7;
    z = centre[1] + (z - centre[1]) * 0.7;
  }
  return [x, z];
}

/**
 * Madann Chowk layout, parametric on the derived zone. The
 * island is the tiered circular platform of the 2011 photo /
 * 2025 imagery (diameter ~8–12 m, scale-bar estimate) with a
 * plain central pole — the central feature's identity is
 * UNVERIFIED (OSM tags historic=wayside_cross; imagery cannot
 * read it), so no statue name or shrine form is invented. The
 * Khula Manch wall runs along the grass ring's edge facing
 * the junction (imagery: curved south wall; construction
 * detail UNVERIFIED — plain low wall). Goalposts sit on the
 * field's long axis (football goals seen in the 2011 photo;
 * positions parametric). NO zebra geometry here: roads.ts
 * already draws zebra crossings on every junction arm (the
 * verified Street-5 zebra is covered by that system; the
 * Airport Rd arms' markings are UNVERIFIED in imagery and
 * remain the engine's generic treatment, recorded in the QC
 * report).
 */
export function madannChowkLayout(zone: MadannChowkZone, seed: number): MadannChowkLayout {
  const r = rng(seed ^ 0x7007);
  const island = { x: zone.island[0], z: zone.island[1], r: zone.islandRadius };
  const pole = { x: zone.island[0], z: zone.island[1] };
  const fieldWall: ChowkWallSegment[] = [];
  const goalposts: { x: number; z: number; yaw: number }[] = [];
  if (zone.khulaRing) {
    const ring = zone.khulaRing;
    const centre = ringCentroid(ring);
    // Wall along ring edges whose midpoint lies within the
    // junction disc + 30 m — the field edge facing the chowk.
    for (let i = 0; i < ring.length && fieldWall.length < 12; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 4) continue;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (Math.hypot(mx - zone.junction[0], mz - zone.junction[1]) > zone.radius + 30) continue;
      const ix = centre[0] - mx, iz = centre[1] - mz;
      const il = Math.hypot(ix, iz) || 1;
      fieldWall.push({
        x: mx + (ix / il) * 0.5, z: mz + (iz / il) * 0.5,
        len: len - 1, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]),
      });
    }
    // Goalposts on the field's long axis, facing each other.
    const rect = minAreaRect(ring);
    const half = Math.min(20, rect.long * 0.3);
    const yaw = Math.atan2(-rect.axis[1], rect.axis[0]);
    for (const s of [-1, 1]) {
      const [x, z] = clampInRing([rect.centre[0] + rect.axis[0] * half * s, rect.centre[1] + rect.axis[1] * half * s], rect.centre, ring);
      goalposts.push({ x, z, yaw: yaw + (s > 0 ? Math.PI : 0) + (r() - 0.5) * 0.04 });
    }
  }
  // Idlers: at the island edge, the field corner, and the SE
  // shopfront corner (offsets from the junction along the arms).
  const seArm = zone.arms.reduce((best, a) => (a.dir[0] + a.dir[1] > best.dir[0] + best.dir[1] ? a : best), zone.arms[0]);
  const nwArm = zone.arms.reduce((best, a) => (a.dir[0] + a.dir[1] < best.dir[0] + best.dir[1] ? a : best), zone.arms[0]);
  const idlerSpots: ChowkIdlerSpot[] = [
    {
      at: [zone.island[0] + (zone.junction[0] - zone.island[0]) * 0.55, zone.island[1] + (zone.junction[1] - zone.island[1]) * 0.55],
      face: zone.junction,
    },
    {
      at: [zone.junction[0] + nwArm.dir[0] * 14, zone.junction[1] + nwArm.dir[1] * 14],
      face: zone.island,
    },
    {
      at: [zone.junction[0] + seArm.dir[0] * 16, zone.junction[1] + seArm.dir[1] * 16],
      face: zone.junction,
    },
  ];
  return { island, pole, fieldWall, goalposts, idlerSpots };
}
