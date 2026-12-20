import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, ringArea, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import { minAreaRect } from './roofs';

/**
 * MAH-006 — Mahendranagar Park and Surrounding Urban Blocks
 * (see docs/areas/MAH-006-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study verified TWO distinct central
 * parks in Mahendranagar — they must not be conflated, and no
 * place called "Central Park" exists in the real town:
 *
 *   Park A — Mahendra Statue Park (28.9674375, 80.1817179): a
 *   small ~35 × 25 m walled rectangle north of Bhanu Path at the
 *   bazaar's north edge. Low yellow masonry wall + spear-top
 *   metal fence, interior raised ~1 m, ONE main double metal
 *   gate centred on the south frontage with wide concrete steps,
 *   a single axial concrete path to a raised platform carrying a
 *   cylindrical tapered pillar with the golden bust of King
 *   Mahendra (reinstalled Feb 2026; empty/flag 2024–25). Palms at
 *   the corners, shrubs, patchy grass, a white globe lamp and a
 *   floodlight pole. NO pool, NO star plaza, NO obelisk, NO
 *   memorial, NO temple.
 *
 *   Park B — the large triangular park on Campus Rd
 *   (~28.9633, 80.1781, ~3 ha, no Maps label): fenced triangle
 *   (N = unnamed E–W road, W = Campus Rd, SE = Science Campus
 *   Road, S tip = Pushpa Lal Chauk) with an E–W conifer/palm
 *   avenue, lawn compartments, a pentagonal pavilion, a tall
 *   obelisk, a memorial bust (identity UNVERIFIED), a small
 *   circular basin ~5 m (water/function UNVERIFIED — modelled
 *   dry), play equipment and benches. NO swimming pool; the
 *   Saraswati Devi Temple is ACROSS Campus Rd, not inside.
 *
 * MODEL DISCREPANCY (recorded, not silently fixed): the
 * pre-existing hand-built park in park.ts ("Central Park":
 * pool + star plaza + obelisk + memorial + temple in one park)
 * matches NEITHER real park — it conflates Park B's features
 * with Park A's name/location, enlarges the basin into a pool
 * and adds a star plaza and a temple. Per the user's
 * instruction this round does NOT delete or rewrite park.ts.
 * Instead MAH-006 builds Park A correctly in its real place,
 * and builds Park B correctly ONLY where park.ts is not
 * already building it (the guard: datasets carrying the manual
 * park features — the bundled snapshot — keep park.ts's park;
 * streamed datasets with a real park polygon but no manual
 * features get the MAH-006 triangular layout). The discrepancy
 * is recorded in docs/areas/MAH-006-GEOGRAPHIC-REFERENCE.md for the user
 * to decide the old park's fate.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. Park A is name-classified (POIs of any kind
 * matching the statue-park name; the "Mahendranagar Park" Maps
 * listing is a WRONG pin on farmland 1.98 km south and is
 * deliberately not matched). Park B is the large park-kind
 * area polygon in the verified size range. Without anchors
 * the zones are null and every MAH-006 system stays inert —
 * e.g. Park A has no anchor in the bundled snapshot (no park
 * polygon/POI for it there; live in the streamed world + demo
 * only), and Park B's layout is guarded off in the snapshot
 * where park.ts builds.
 */

export interface MahendraParkAnchors {
  /** Park A anchor (name-classified POI position). */
  statuePark: XZ | null;
  /** Park A park-kind area ring containing/near the anchor, when mapped. */
  statueRing: XZ[] | null;
  /** Park B park-kind area ring (largest in the verified size range). */
  triangularRing: XZ[] | null;
  /** Park B ring centroid. */
  triangularCentre: XZ | null;
  /** True when this dataset carries park.ts's manual park features. */
  manualPark: boolean;
}

const NO_ANCHORS: MahendraParkAnchors = {
  statuePark: null, statueRing: null, triangularRing: null, triangularCentre: null, manualPark: false,
};

/**
 * Park A name pattern. Deliberately narrow: "Mahendranagar Park"
 * (the wrong farmland pin) must NOT match, so a bare
 * /mahendra.*park/ is not used.
 */
const STATUE_PARK_NAME = /mahendra\s+statue|statue\s+park|महेंद्र\s*प्रतिमा/i;

/** Park A mapped-area size gate (real ~35 × 25 m ≈ 875 m²). */
const STATUE_AREA_MIN = 300;
const STATUE_AREA_MAX = 2500;
/** Park B mapped-area size gate (real ~3 ha; snapshot triangle ≈ 21,000 m²). */
const TRI_AREA_MIN = 12000;
const TRI_AREA_MAX = 50000;
/** Surroundings band around the parks (AREA-002 precedent). */
export const MAH_PARKS_BAND = 120;

function ringCentroid(ring: XZ[]): XZ {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

/** Shortest distance from a point to a ring's edges (metres). */
export function distToParkRing(x: number, z: number, ring: XZ[]): number {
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

/**
 * Classify the two parks from the dataset. Park A: the
 * name-matched POI with a small park-kind area containing it
 * (or nearest within 80 m); without a name match Park A is
 * null (nothing invented). Park B: the park-kind area in the
 * verified size range with the most data trees inside it
 * (density rule, like MAH-001's bazaar pick; ties keep the
 * largest). manualPark mirrors park.ts's own gate.
 */
export function mahendraParkAnchors(data: CityData, proj: LocalProjection): MahendraParkAnchors {
  const manualPark = data.areas.some((a) => a.id === 'manual/star-plaza');
  const parkAreas = data.areas
    .filter((a) => a.kind === 'park' && a.polygon[0]?.length >= 3)
    .map((a) => {
      const ring = a.polygon[0].map((p) => proj.project(p));
      return { ring, area: ringArea(ring), centre: ringCentroid(ring) };
    });

  // Park A: name-classified POI; prefer one with a small park area.
  let statuePark: XZ | null = null;
  let statueRing: XZ[] | null = null;
  const nameCands = data.pois.filter((p) => p.name && STATUE_PARK_NAME.test(p.name));
  let bestScore = -1;
  for (const p of nameCands) {
    const pos = proj.project(p.pos);
    let ring: XZ[] | null = null;
    let ringD = Infinity;
    for (const pa of parkAreas) {
      if (pa.area < STATUE_AREA_MIN || pa.area > STATUE_AREA_MAX) continue;
      const d = pointInRing(pos[0], pos[1], pa.ring) ? 0 : distToParkRing(pos[0], pos[1], pa.ring);
      if (d < ringD) { ringD = d; ring = pa.ring; }
    }
    const score = ring && ringD <= 80 ? 2 : 1;
    if (score > bestScore) {
      bestScore = score;
      statuePark = pos;
      statueRing = ring && ringD <= 80 ? ring : null;
    }
  }

  // Park B: large park-kind area; most data trees inside wins.
  let triangularRing: XZ[] | null = null;
  let triangularCentre: XZ | null = null;
  let bestTrees = -1;
  let bestArea = -1;
  for (const pa of parkAreas) {
    if (pa.area < TRI_AREA_MIN || pa.area > TRI_AREA_MAX) continue;
    if (statueRing && pa.ring === statueRing) continue;
    let n = 0;
    for (const t of data.trees) {
      const [x, z] = proj.project(t);
      if (pointInRing(x, z, pa.ring)) n++;
    }
    if (n > bestTrees || (n === bestTrees && pa.area > bestArea)) {
      bestTrees = n;
      bestArea = pa.area;
      triangularRing = pa.ring;
      triangularCentre = pa.centre;
    }
  }

  if (!statuePark && !triangularRing) return { ...NO_ANCHORS, manualPark };
  return { statuePark, statueRing, triangularRing, triangularCentre, manualPark };
}

export interface MahendraParksZone {
  /** Park A rectangle (park area bbox, or bounding roads). */
  statue: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  /** Park A ring for band distances (mapped ring, else rectangle corners). */
  statueRing: XZ[] | null;
  /** Unit vector from the Park A anchor toward its frontage road (gate side). */
  statueFront: XZ | null;
  /** Park B ring (band + people systems; layout gated separately). */
  triangularRing: XZ[] | null;
  triangularCentre: XZ | null;
  /** True when the MAH-006 Park B layout may build (ring present, park.ts not building). */
  triangularLayout: boolean;
}

const ROAD_SEARCH_R = 120;
/** Inset from a bounding road centreline to the park edge (≈ kerb line). */
const ROAD_INSET = 3;
/** East fallback when no N–S road is mapped east (imagery: dirt/parking strip). */
const EAST_FALLBACK = 20;

/** Nearest point on any road segment within `maxD` of (x, z), or null. */
function nearestRoadPoint(data: CityData, proj: LocalProjection, x: number, z: number, maxD: number): XZ | null {
  let best: XZ | null = null;
  let bestD = maxD;
  for (const r of data.roads) {
    const line = r.line.map((ll) => proj.project(ll));
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestD) { bestD = d; best = [px, pz]; }
    }
  }
  return best;
}

/**
 * Derive the MAH-006 zones. Park A: the mapped park area's
 * bounding box when a ring exists; otherwise the bounding
 * roads around the anchor (S = Bhanu Path, N = the jewellers'
 * lane, W = City Hall Road, E = first N–S road or the anchor
 * + 20 m dirt strip) inset to the kerb line. S, N and W roads
 * are required in the fallback — missing side → no rectangle
 * (nothing invented). Sanity gates keep the rectangle
 * park-sized. Park B needs no rectangle: the ring is the zone.
 */
export function mahendraParksZone(data: CityData, proj: LocalProjection, anchors: MahendraParkAnchors): MahendraParksZone | null {
  if (!anchors.statuePark && !anchors.triangularRing) return null;
  let statue: MahendraParksZone['statue'] = null;
  let statueRing: XZ[] | null = anchors.statueRing;
  let statueFront: XZ | null = null;
  const anchor = anchors.statuePark;
  if (anchor) {
    if (anchors.statueRing) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of anchors.statueRing) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      statue = { minX, maxX, minZ, maxZ };
    } else {
      let northZ = -Infinity, southZ = Infinity, westX = -Infinity, eastX = Infinity;
      for (const r of data.roads) {
        const line = r.line.map((ll) => proj.project(ll));
        for (let i = 0; i < line.length - 1; i++) {
          const [ax, az] = line[i];
          const [bx, bz] = line[i + 1];
          const dx = bx - ax, dz = bz - az;
          if (Math.hypot(dx, dz) < 1) continue;
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          if (Math.hypot(mx - anchor[0], mz - anchor[1]) > ROAD_SEARCH_R + 60) continue;
          if (Math.abs(dz) <= Math.abs(dx)) {
            if (Math.max(ax, bx) < anchor[0] - 40 || Math.min(ax, bx) > anchor[0] + 40) continue;
            const zAt = Math.abs(dx) > 0.001 ? az + ((Math.min(Math.max(anchor[0], Math.min(ax, bx)), Math.max(ax, bx)) - ax) / dx) * dz : mz;
            if (zAt < anchor[1] && zAt > northZ && anchor[1] - zAt <= ROAD_SEARCH_R) northZ = zAt;
            if (zAt > anchor[1] && zAt < southZ && zAt - anchor[1] <= ROAD_SEARCH_R) southZ = zAt;
          } else {
            if (Math.max(az, bz) < anchor[1] - 40 || Math.min(az, bz) > anchor[1] + 40) continue;
            const xAt = Math.abs(dz) > 0.001 ? ax + ((Math.min(Math.max(anchor[1], Math.min(az, bz)), Math.max(az, bz)) - az) / dz) * dx : mx;
            if (xAt < anchor[0] && xAt > westX && anchor[0] - xAt <= ROAD_SEARCH_R) westX = xAt;
            if (xAt > anchor[0] && xAt < eastX && xAt - anchor[0] <= ROAD_SEARCH_R) eastX = xAt;
          }
        }
      }
      if (northZ !== -Infinity && southZ !== Infinity && westX !== -Infinity) {
        if (eastX === Infinity) eastX = anchor[0] + EAST_FALLBACK;
        statue = {
          minX: westX + ROAD_INSET,
          maxX: eastX - ROAD_INSET,
          minZ: northZ + ROAD_INSET,
          maxZ: southZ - ROAD_INSET,
        };
      }
    }
    if (statue) {
      const w = statue.maxX - statue.minX;
      const d = statue.maxZ - statue.minZ;
      if (w < 15 || w > 70 || d < 12 || d > 60 || anchor[0] < statue.minX || anchor[0] > statue.maxX || anchor[1] < statue.minZ || anchor[1] > statue.maxZ) {
        statue = null;
      }
    }
    if (statue) {
      if (!statueRing) {
        statueRing = [
          [statue.minX, statue.minZ], [statue.maxX, statue.minZ],
          [statue.maxX, statue.maxZ], [statue.minX, statue.maxZ],
        ];
      }
      const np = nearestRoadPoint(data, proj, anchor[0], anchor[1], 80);
      if (np) {
        const dx = np[0] - anchor[0], dz = np[1] - anchor[1];
        const l = Math.hypot(dx, dz);
        if (l > 0.5) statueFront = [dx / l, dz / l];
      }
      if (!statueFront) statueFront = [0, 1]; // imagery: gate on the south (Bhanu Path) frontage
    }
  }
  return {
    statue,
    statueRing: statue ? statueRing : null,
    statueFront,
    triangularRing: anchors.triangularRing,
    triangularCentre: anchors.triangularCentre,
    triangularLayout: anchors.triangularRing !== null && !anchors.manualPark,
  };
}

export function inStatuePark(x: number, z: number, zone: MahendraParksZone | null): boolean {
  if (!zone?.statue) return false;
  const s = zone.statue;
  return x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ;
}

export function inTriangularPark(x: number, z: number, zone: MahendraParksZone | null): boolean {
  if (!zone?.triangularRing) return false;
  return pointInRing(x, z, zone.triangularRing);
}

/** Distance to the nearest MAH-006 park (0 inside either park). */
export function mahParksDistance(x: number, z: number, zone: MahendraParksZone | null): number {
  if (!zone) return Infinity;
  let best = Infinity;
  if (zone.statueRing) {
    best = Math.min(best, inStatuePark(x, z, zone) ? 0 : distToParkRing(x, z, zone.statueRing));
  }
  if (zone.triangularRing) {
    best = Math.min(best, pointInRing(x, z, zone.triangularRing) ? 0 : distToParkRing(x, z, zone.triangularRing));
  }
  return best;
}

/** True inside either park or within the surroundings band of either ring. */
export function inMahendraParksBand(x: number, z: number, zone: MahendraParksZone | null, band = MAH_PARKS_BAND): boolean {
  return mahParksDistance(x, z, zone) <= band;
}

/**
 * Frontage yaw for a park anchor: direction of the nearest
 * road segment within 150 m (same rule as districtAdminYaw),
 * so park POI spots align with their street. 0 when no road
 * is near.
 */
export function mahendraParkYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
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
/* Layouts (pure anchors, no THREE — poiDetails builds the geometry)   */
/* ------------------------------------------------------------------ */

export interface ParkWallSegment { x: number; z: number; len: number; yaw: number }
export interface ParkBlock { x: number; z: number; len: number; dep: number; yaw: number }
export interface ParkIdlerSpot { at: XZ; face: XZ }

export interface StatueParkLayout {
  /** Raised interior slab (imagery: interior ~1 m above Bhanu Path). */
  slab: { x: number; z: number; w: number; d: number };
  wall: ParkWallSegment[];
  gate: { x: number; z: number; yaw: number };
  steps: { x: number; z: number; yaw: number };
  path: { x: number; z: number; w: number; d: number; yaw: number };
  platform: ParkBlock;
  pillar: { x: number; z: number };
  palms: { x: number; z: number; s: number; rot: number }[];
  shrubs: { x: number; z: number; s: number; red: boolean }[];
  globeLamp: { x: number; z: number };
  floodlight: { x: number; z: number };
  noticeBoard: { x: number; z: number; yaw: number };
  idlerSpots: ParkIdlerSpot[];
}

/**
 * Mahendra Statue Park layout, parametric on the derived
 * rectangle with the gate on the frontage side (imagery:
 * south, Bhanu Path). The single axial concrete path runs
 * from the gate to the raised platform (inner platform
 * 22.49 m E–W by Earth ruler) carrying the cylindrical pillar
 * + golden bust. Palms at the two front corners (imagery:
 * SW/SE), shrubs seeded along the side edges, white globe
 * lamp on a fence post near the gate, floodlight pole by the
 * platform, plain notice board on the front fence (lettering
 * not modelled). NO pool/star/obelisk/memorial/temple — none
 * exist here (imagery study 2026-11-30).
 */
export function statueParkLayout(zone: MahendraParksZone, seed: number): StatueParkLayout | null {
  const s = zone.statue;
  if (!s) return null;
  const r = rng(seed ^ 0x6a11);
  const W = s.maxX - s.minX;
  const D = s.maxZ - s.minZ;
  const cx = (s.minX + s.maxX) / 2;
  const cz = (s.minZ + s.maxZ) / 2;
  const front = zone.statueFront ?? [0, 1];
  // Front side = the rectangle side the front vector points to.
  const frontIsX = Math.abs(front[0]) > Math.abs(front[1]);
  const frontSign = frontIsX ? Math.sign(front[0]) : Math.sign(front[1]);
  // Local frame: u along the frontage, v inward (away from the gate side).
  const u: XZ = frontIsX ? [0, 1] : [1, 0];
  const v: XZ = frontIsX ? [-frontSign, 0] : [0, -frontSign];
  const frontLen = frontIsX ? D : W; // length of the front edge
  const depthLen = frontIsX ? W : D; // gate → back distance
  const gateC: XZ = frontIsX
    ? [frontSign > 0 ? s.maxX : s.minX, cz]
    : [cx, frontSign > 0 ? s.maxZ : s.minZ];
  const at = (uu: number, vv: number): XZ => [
    gateC[0] + u[0] * uu + v[0] * vv,
    gateC[1] + u[1] * uu + v[1] * vv,
  ];
  const gateYaw = Math.atan2(-u[1], u[0]);
  // Platform: imagery inner platform 22.49 m along the frontage,
  // centred ~55% of the depth from the gate.
  const platLen = Math.min(22.5, frontLen - 6);
  const platDep = Math.min(10, depthLen * 0.42);
  const platV = depthLen * 0.55;
  const [px, pz] = at(0, platV);
  const platform: ParkBlock = { x: px, z: pz, len: platLen, dep: platDep, yaw: gateYaw };
  const pillar = { x: px, z: pz };
  // Axial path: gate → platform front edge.
  const pathLen = platV - platDep / 2;
  const [pathX, pathZ] = at(0, pathLen / 2);
  const path = { x: pathX, z: pathZ, w: pathLen, d: 3, yaw: Math.atan2(-v[1], v[0]) };
  // Perimeter wall with a 4 m gate gap centred on the front side.
  const wall: ParkWallSegment[] = [];
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1.5) return;
    wall.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, len, yaw: Math.atan2(-(z1 - z0), x1 - x0) });
  };
  const corners: XZ[] = [
    [s.minX + 0.4, s.minZ + 0.4], [s.maxX - 0.4, s.minZ + 0.4],
    [s.maxX - 0.4, s.maxZ - 0.4], [s.minX + 0.4, s.maxZ - 0.4],
  ];
  // Front edge = the edge whose midpoint is nearest the gate centre.
  let frontEdge = 0;
  let frontD = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const d = Math.hypot((a[0] + b[0]) / 2 - gateC[0], (a[1] + b[1]) / 2 - gateC[1]);
    if (d < frontD) { frontD = d; frontEdge = i; }
  }
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    if (i !== frontEdge) { seg(a[0], a[1], b[0], b[1]); continue; }
    const g1 = at(-2, 0), g2 = at(2, 0);
    // Order the two sub-segments along the edge direction.
    const dA = Math.hypot(g1[0] - a[0], g1[1] - a[1]);
    const dB = Math.hypot(g2[0] - a[0], g2[1] - a[1]);
    const [near, far] = dA <= dB ? [g1, g2] : [g2, g1];
    seg(a[0], a[1], near[0], near[1]);
    seg(far[0], far[1], b[0], b[1]);
  }
  // Palms at the two front corners (imagery: SW/SE corners).
  const palms = [-1, 1].map((sgn, i) => {
    const [x, z] = at(sgn * (frontLen / 2 - 2.6), 2.6);
    return { x, z, s: 0.95 + (i % 2) * 0.1, rot: r() * Math.PI * 2 };
  });
  // Shrubs seeded along the side edges (imagery: shrubs +
  // red flowering bushes; modest vegetation).
  const shrubs: { x: number; z: number; s: number; red: boolean }[] = [];
  const nShrubs = 10 + Math.floor(r() * 6);
  for (let i = 0; i < nShrubs; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const [x, z] = at(side * (frontLen / 2 - 1.2 - r() * 1.2), 3 + r() * Math.max(2, depthLen - 6));
    shrubs.push({ x, z, s: 0.7 + r() * 0.7, red: r() < 0.35 });
  }
  const [glX, glZ] = at(frontLen / 2 - 1.2, 0.8);
  const [flX, flZ] = at(-platLen / 2 - 2, platV);
  const [nbX, nbZ] = at(3.4, 0.4);
  const [stX, stZ] = at(0, -0.9);
  const [i1x, i1z] = at(0, 2.2);
  const [i2x, i2z] = at(1.2, platV - platDep / 2 - 2.2);
  const [i3x, i3z] = at(-platLen / 2 - 2.5, platV + 1);
  return {
    slab: { x: cx, z: cz, w: W - 0.8, d: D - 0.8 },
    wall,
    gate: { x: gateC[0], z: gateC[1], yaw: gateYaw },
    steps: { x: stX, z: stZ, yaw: Math.atan2(-v[1], v[0]) },
    path,
    platform,
    pillar,
    palms,
    shrubs,
    globeLamp: { x: glX, z: glZ },
    floodlight: { x: flX, z: flZ },
    noticeBoard: { x: nbX, z: nbZ, yaw: gateYaw },
    idlerSpots: [
      { at: [i1x, i1z], face: [px, pz] },
      { at: [i2x, i2z], face: [px, pz] },
      { at: [i3x, i3z], face: [px, pz] },
    ],
  };
}

export interface TriangularParkLayout {
  fence: ParkWallSegment[];
  avenue: { x: number; z: number; w: number; d: number; yaw: number };
  radialPaths: { x: number; z: number; w: number; d: number; yaw: number }[];
  pavilion: { x: number; z: number; yaw: number };
  obelisk: { x: number; z: number };
  basin: { x: number; z: number };
  memorial: { x: number; z: number; yaw: number };
  carousel: { x: number; z: number; yaw: number };
  swings: { x: number; z: number; yaw: number };
  slide: { x: number; z: number; yaw: number };
  goalpost: { x: number; z: number; yaw: number };
  benches: { x: number; z: number; yaw: number }[];
  idlerSpots: ParkIdlerSpot[];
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
 * Triangular park layout, parametric on the mapped ring.
 * Imagery confirms the FEATURES and their rough arrangement
 * (E–W avenue, pentagonal pavilion S-centre, obelisk +
 * circular basin N-centre with the obelisk immediately south
 * of the basin, memorial bust, play equipment, benches) but
 * not surveyed positions — placements below are parametric
 * estimates from the ring geometry and are recorded as such.
 * NOT modelled (UNVERIFIED): gate count/locations (fence is
 * continuous), basin water (basin modelled dry), the NW
 * corner building (function unknown), lamps, signboards.
 * The memorial bust's identity is UNVERIFIED — no label.
 */
export function triangularParkLayout(ring: XZ[], seed: number): TriangularParkLayout {
  const r = rng(seed ^ 0x7a11);
  const rect = minAreaRect(ring);
  const centre = rect.centre;
  const axis = rect.axis;
  const long = rect.long;
  const short = rect.short;
  const at = (along: number, across: number): XZ =>
    clampInRing([centre[0] + axis[0] * along - axis[1] * across, centre[1] + axis[1] * along + axis[0] * across], centre, ring);
  const avenueYaw = Math.atan2(-axis[1], axis[0]);
  // Perimeter fence along each ring edge, inset 0.5 m toward
  // the centroid. No gate gaps (entrances UNVERIFIED).
  const fence: ParkWallSegment[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 3) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const ix = centre[0] - mx, iz = centre[1] - mz;
    const il = Math.hypot(ix, iz) || 1;
    fence.push({
      x: mx + (ix / il) * 0.5, z: mz + (iz / il) * 0.5,
      len: len - 1, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]),
    });
  }
  const avenue = { x: centre[0], z: centre[1], w: long * 0.82, d: 3.5, yaw: avenueYaw };
  // Pavilion S-centre: offset toward the south (+z) of centre.
  const pav = clampInRing([centre[0] - axis[0] * long * 0.04, centre[1] - axis[1] * long * 0.04 + short * 0.16], centre, ring);
  const pavilion = { x: pav[0], z: pav[1], yaw: avenueYaw };
  // Radial paths from the pavilion (imagery: radial paths).
  const radialPaths: TriangularParkLayout['radialPaths'] = [];
  for (const ang of [avenueYaw, avenueYaw + Math.PI, Math.atan2(-(centre[1] - pav[1]), centre[0] - pav[0])]) {
    const dx = Math.cos(ang), dz = -Math.sin(ang);
    const mid = clampInRing([pav[0] + dx * 9, pav[1] + dz * 9], centre, ring);
    radialPaths.push({ x: mid[0], z: mid[1], w: 18, d: 2.2, yaw: ang });
  }
  // Basin N-centre, obelisk immediately south of it.
  const basinP = clampInRing([centre[0], centre[1] - short * 0.30], centre, ring);
  const obeliskP = clampInRing([basinP[0], basinP[1] + 7.5], centre, ring);
  const basin = { x: basinP[0], z: basinP[1] };
  const obelisk = { x: obeliskP[0], z: obeliskP[1] };
  // Memorial bust south-east of the obelisk (parametric).
  const memP = clampInRing([obeliskP[0] + 13, obeliskP[1] + 6], centre, ring);
  const memorial = { x: memP[0], z: memP[1], yaw: avenueYaw };
  // Play cluster toward the avenue's east end (parametric).
  const playC = at(long * 0.30, short * 0.10);
  const carousel = { x: playC[0], z: playC[1], yaw: r() * Math.PI * 2 };
  const swP = at(long * 0.30 + 9, short * 0.10 + 5);
  const swings = { x: swP[0], z: swP[1], yaw: avenueYaw };
  const slP = at(long * 0.30 - 9, short * 0.10 + 5);
  const slide = { x: slP[0], z: slP[1], yaw: avenueYaw + 0.4 };
  const gpP = at(long * 0.30, short * 0.10 + 14);
  const goalpost = { x: gpP[0], z: gpP[1], yaw: avenueYaw };
  // Benches along the avenue (imagery: ≥1 brown bench seen).
  const benches: { x: number; z: number; yaw: number }[] = [];
  for (const [along, side] of [[-0.32, 1], [-0.12, -1], [0.10, 1], [0.34, -1]] as const) {
    const [x, z] = at(long * along, side * 2.6);
    benches.push({ x, z, yaw: avenueYaw + (side > 0 ? 0 : Math.PI) });
  }
  const [i1x, i1z] = at(0, 0);
  return {
    fence,
    avenue,
    radialPaths,
    pavilion,
    obelisk,
    basin,
    memorial,
    carousel,
    swings,
    slide,
    goalpost,
    benches,
    idlerSpots: [
      { at: clampInRing([pav[0] + 3, pav[1] + 2], centre, ring), face: [pav[0], pav[1]] },
      { at: clampInRing([obeliskP[0] + 3.5, obeliskP[1] + 2], centre, ring), face: [obeliskP[0], obeliskP[1]] },
      { at: clampInRing([basinP[0] - 3.5, basinP[1] + 2], centre, ring), face: [basinP[0], basinP[1]] },
      { at: clampInRing([memP[0] + 3, memP[1] + 2], centre, ring), face: [memP[0], memP[1]] },
      { at: clampInRing([playC[0] + 4, playC[1] + 3], centre, ring), face: [playC[0], playC[1]] },
      { at: [i1x, i1z], face: [pav[0], pav[1]] },
    ],
  };
}
