import { pick, rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-008 — Eye Hospital and Surrounding Urban Blocks
 * (see docs/areas/MAH-008-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-008-verification-notes.md)
 * identified the real hospital: "Mahendranagar Eye Hospital"
 * (Google pin 28.9631052, 80.1835771) on the E–W road east of
 * the Shalghadi Rd junction — a Nepal Netrajyoti Sangh / Geta
 * Eye Hospital branch, Est. 2062 BS. There is NO "Mahakali
 * Eye Hospital" in Google Maps (the name is an error wherever
 * it appears); "Aakha Aspatal" is a duplicate listing for the
 * same site.
 *
 * Verified compound contents (imagery + ground photos):
 *  - Building B (front, VERIFIED): 1-storey, ~44–48 × 12–14 m,
 *    bright blue corrugated roof over a flat slab with a
 *    weathered red coping strip, veranda on the road side,
 *    glass sliding doors/windows at the east end, counter
 *    window mid-facade, steps/ramp at the west end.
 *  - Building A (main rear block): 3–4 levels, blue-grey walls,
 *    flat roof with red-brown coping, white balcony railings
 *    on the east facade, rooftop stair bulkhead. Its FOOTPRINT
 *    is UNVERIFIED from satellite (tree-canopy-obscured) — the
 *    layout models it as a parametric massing block from
 *    ground-photo proportions, flagged estimated; no precise
 *    footprint is invented.
 *  - Gatehouse at the entrance (blue metal roof + rusted flat
 *    roof, roller shutter), a signboard on the footpath (the
 *    real board reads नेपाल नेत्रज्योति संघ / गेटा आँखा अस्पताल /
 *    महेन्द्रनगर आँखा अस्पताल — lettering is NOT modelled, user
 *    directive), a "WARD" shed east of B (identity MEDIUM —
 *    no function is invented from the label), two open
 *    shelters, a grey-roofed shed SW of B, a dirt forecourt
 *    west with motorcycle parking rows (cars only on the road
 *    in imagery — no car park is modelled), and a roadside
 *    wall segment west of B (wall lines S/W/E, the gate leaf
 *    and the road name आँखा अस्पताल मार्ग are UNVERIFIED in
 *    Google sources — geometry verified, name recorded only).
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The eye anchor is name-classified among
 * hospital-kind POIs (eye hospital / आँखा अस्पताल / aakha
 * aspatal) so it can NEVER steal AREA-004's Provincial
 * hospital anchor (hospital.ts picks by building density
 * among all hospital POIs — MAH-008 does not touch that; the
 * Provincial anchor is classified here record-only, for the
 * inventory and the separation test, and nothing is built at
 * it). Nearby medical buildings (Provincial/Zonal hospital,
 * Veterinary, Optical, pharmacies, clinics — reference §5)
 * are separate places and are NOT part of the Eye Hospital.
 * Without an eye anchor the zone is null and every MAH-008
 * system stays inert — the bundled snapshot carries the
 * fronting road (आँखा अस्पताल मार्ग, east end at the hospital)
 * but no hospital POI, so the zone activates in the streamed
 * world (OSM amenity=hospital) and the demo city only.
 *
 * Boundary ownership: MAH-002 owns the market-lanes grid
 * interior west of Shalghadi Rd (the compound's west edge);
 * AREA-004 owns the Provincial hospital compound ~152 m NE;
 * MAH-008 owns the Eye Hospital compound and the surrounding
 * blocks between Shalghadi Rd, the north E–W road, the
 * Provincial diagonal / farmland edge and the Eco Park
 * forest edge. Every MAH-008 system yields to the earlier
 * zones (MAH-001 disc, MAH-002 lanes, AREA-004 hospital
 * band, MAH-003 station, MAH-004 municipal, MAH-005 district
 * admin, MAH-006 parks, MAH-007 chowk) — see the wiring in
 * traffic.ts / streetDetails.ts / people.ts / landscape.ts.
 * MAH-001–007 geometry and counts are untouched.
 */

export interface EyeHospitalAnchors {
  /** Name-classified Eye Hospital POI position (the compound entrance line). */
  eyeHospital: XZ | null;
  /**
   * Name-classified Provincial/Zonal hospital POI (AREA-004's
   * anchor), record-only: classified so the inventory and
   * tests can prove the two hospitals stay distinct. MAH-008
   * builds nothing here and never modifies hospital.ts.
   */
  provincial: XZ | null;
}

const NO_ANCHORS: EyeHospitalAnchors = { eyeHospital: null, provincial: null };

/**
 * Eye Hospital name pattern. Deliberately narrow: "eye
 * hospital" (Latin), आँखा अस्पताल (Devanagari) or "aakha
 * aspatal" (romanised duplicate listing). "Eye care", "eye
 * clinic" and "optical" do NOT match — those are separate
 * private places (reference §5), and a generic "hospital"
 * never matches, so the Provincial/Zonal hospital and the
 * Veterinary Hospital can never be classified as the eye
 * hospital.
 */
const EYE_NAME = /eye\s*hospital|आँखा\s*अस्पताल|aakha\s*aspatal/i;

/**
 * Provincial/Zonal hospital name pattern (record-only).
 * AREA-004's anchor is "Mahakali Provincial Hospital"
 * (Google) / "Mahakali Zonal Hospital" (OSM alias) — the
 * pattern requires provincial/zonal + hospital, or
 * प्रादेशिक अस्पताल, so it can never match the eye hospital.
 */
const PROVINCIAL_NAME = /provincial\s*hospital|zonal\s*hospital|प्रादेशिक\s*अस्पताल/i;

/** Density-pick radius for duplicate eye listings (metres). */
const EYE_PICK_RADIUS = 150;
/** The Provincial record anchor must sit within this of the eye anchor. */
const PROVINCIAL_MAX_DIST = 700;
/** The fronting road must be within this of the anchor (pin sits on the road). */
const FRONTING_MAX_DIST = 80;
/** Compound depth from the road edge (imagery estimate ~95 m, parametric). */
const COMPOUND_DEPTH = 95;
/** Compound width gates (Shalghadi → Sunil St ≈ 180 m imagery; parametric). */
const COMPOUND_WIDTH_MIN = 60;
const COMPOUND_WIDTH_MAX = 450;
/** The anchor must sit within the compound rect expanded by this (pin is on the road). */
const COMPOUND_ANCHOR_TOLERANCE = 30;
/** Surrounding-blocks disc radius (compound + fronting road + near blocks). */
export const EYE_HOSPITAL_RADIUS = 110;
/** Building B verified dimensions (imagery: ~44–48 × 12–14 m, 1 storey). */
export const FRONT_BLOCK_LEN = 46;
export const FRONT_BLOCK_DEP = 13;
/** Building A massing dimensions (ground-photo proportions, ESTIMATED — footprint UNVERIFIED). */
export const MAIN_BLOCK_LEN = 16;
export const MAIN_BLOCK_DEP = 28;
/** Forecourt motorcycle rows cap (imagery: rows of parked motorcycles). */
export const MAX_EYE_MOTOS = 12;

/** Building centroids in world XZ (for the duplicate-listing density pick). */
function buildingCentroids(data: CityData, proj: LocalProjection): XZ[] {
  const cents: XZ[] = [];
  for (const b of data.buildings) {
    if (b.isPart) continue;
    const ring = b.polygon[0];
    if (!ring || ring.length < 3) continue;
    let x = 0, z = 0;
    for (const p of ring) {
      const [px, pz] = proj.project(p);
      x += px; z += pz;
    }
    cents.push([x / ring.length, z / ring.length]);
  }
  return cents;
}

/**
 * Classify the Eye Hospital anchor (and, record-only, the
 * Provincial anchor) from named hospital POIs. Among
 * duplicate eye listings the one with the most buildings
 * inside EYE_PICK_RADIUS wins (the real compound sits among
 * its blocks; a stray duplicate does not). No fallback to
 * generic hospital POIs or hospital buildings — without an
 * eye-named POI there is no anchor, and AREA-004's anchor
 * choice in hospital.ts is never influenced.
 */
export function eyeHospitalAnchors(data: CityData, proj: LocalProjection): EyeHospitalAnchors {
  const eyeCandidates: XZ[] = [];
  const provincialCandidates: XZ[] = [];
  for (const poi of data.pois) {
    if (poi.kind !== 'hospital' || !poi.name) continue;
    if (EYE_NAME.test(poi.name)) eyeCandidates.push(proj.project(poi.pos));
    else if (PROVINCIAL_NAME.test(poi.name)) provincialCandidates.push(proj.project(poi.pos));
  }
  if (!eyeCandidates.length) return NO_ANCHORS;
  let eye = eyeCandidates[0];
  if (eyeCandidates.length > 1) {
    const cents = buildingCentroids(data, proj);
    let best = -1;
    for (const c of eyeCandidates) {
      let n = 0;
      for (const [bx, bz] of cents) if (Math.hypot(bx - c[0], bz - c[1]) <= EYE_PICK_RADIUS) n++;
      if (n > best) { best = n; eye = c; }
    }
  }
  let provincial: XZ | null = null;
  let bestD = PROVINCIAL_MAX_DIST;
  for (const c of provincialCandidates) {
    const d = Math.hypot(c[0] - eye[0], c[1] - eye[1]);
    if (d <= bestD) { bestD = d; provincial = c; }
  }
  return { eyeHospital: eye, provincial };
}

export interface EyeHospitalZone {
  /** The classified Eye Hospital anchor (disc centre). */
  anchor: XZ;
  /** Surrounding-blocks disc radius. */
  radius: number;
  /** Projection of the anchor onto the fronting road centreline (entrance line). */
  roadPoint: XZ;
  /** Unit direction along the fronting road, east-normalised (ux >= 0). */
  roadDir: XZ;
  /** Unit normal from the road toward the compound side. */
  compoundDir: XZ;
  /** Fronting-road half width from data. */
  roadHalf: number;
  /** Fronting-road name from data (may be undefined; the snapshot name is UNVERIFIED in Google sources). */
  roadName?: string;
  /** Fronting-road yaw (local +x along roadDir, local +z toward the compound). */
  frontYaw: number;
  /** Axis-aligned compound rectangle (derived; depth is the imagery estimate). */
  compound: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string; cls: string; width: number }

/** Projected road segments (midpoint within `maxD` of a point). */
function segsNear(data: CityData, proj: LocalProjection, cx: number, cz: number, maxD: number): Seg[] {
  const out: Seg[] = [];
  for (const road of data.roads) {
    const pts = road.line.map((p) => proj.project(p));
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      if (Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz) > maxD + Math.hypot(bx - ax, bz - az) / 2) continue;
      out.push({ ax, az, bx, bz, name: road.name, cls: road.cls, width: road.width });
    }
  }
  return out;
}

/** Nearest point on a segment to (px, pz), with the along-segment parameter. */
function nearestOnSeg(px: number, pz: number, s: Seg): { x: number; z: number; d: number; t: number } {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / (dx * dx + dz * dz || 1)));
  const x = s.ax + dx * t, z = s.az + dz * t;
  return { x, z, d: Math.hypot(px - x, pz - z), t };
}

/**
 * Derive the MAH-008 zone from the anchor: the fronting E–W
 * road (nearest segment within FRONTING_MAX_DIST; must be
 * E–W-ish — the real fronting road runs ENE–WSW), the
 * compound side (anchor offset, or the side with more
 * buildings when the pin sits on the road), and the compound
 * rectangle (road edge + imagery depth; W/E edges from the
 * first N–S roads crossing the anchor's z, else parametric
 * offsets). Sanity gates reject degenerate derivations.
 * Returns null without an anchor or a fronting road.
 */
export function eyeHospitalZone(data: CityData, proj: LocalProjection, anchors: EyeHospitalAnchors): EyeHospitalZone | null {
  const anchor = anchors.eyeHospital;
  if (!anchor) return null;
  const segs = segsNear(data, proj, anchor[0], anchor[1], FRONTING_MAX_DIST);
  let best: { seg: Seg; x: number; z: number; d: number } | null = null;
  for (const seg of segs) {
    const n = nearestOnSeg(anchor[0], anchor[1], seg);
    if (n.d > FRONTING_MAX_DIST) continue;
    if (!best || n.d < best.d) best = { seg, x: n.x, z: n.z, d: n.d };
  }
  if (!best) return null;
  // East-normalised unit direction along the fronting road.
  let ux = best.seg.bx - best.seg.ax, uz = best.seg.bz - best.seg.az;
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul; uz /= ul;
  if (ux < 0) { ux = -ux; uz = -uz; }
  // The real fronting road is E–W-ish; a N–S fronting road is
  // a different arrangement and is not built (documented gate).
  if (Math.abs(ux) < Math.abs(uz)) return null;
  const roadPoint: XZ = [best.x, best.z];
  const roadHalf = best.seg.width / 2;
  // Compound side: the anchor's offset from the road line, or
  // the side with more buildings when the pin sits on the road.
  const off = (anchor[0] - roadPoint[0]) * -uz + (anchor[1] - roadPoint[1]) * ux;
  let side = off >= 0 ? 1 : -1;
  if (Math.abs(off) < 3) {
    const cents = buildingCentroids(data, proj);
    let pos = 0, neg = 0;
    for (const [bx, bz] of cents) {
      if (Math.hypot(bx - roadPoint[0], bz - roadPoint[1]) > 70) continue;
      const o = (bx - roadPoint[0]) * -uz + (bz - roadPoint[1]) * ux;
      if (o > roadHalf) pos++;
      else if (o < -roadHalf) neg++;
    }
    side = pos >= neg ? 1 : -1;
  }
  const nx = -uz * side, nz = ux * side;
  // Compound rectangle (axis-aligned): front edge at the road
  // edge, depth the imagery estimate along the compound dir;
  // W/E edges from the first N–S roads crossing the anchor z.
  const front: XZ = [roadPoint[0] + nx * roadHalf, roadPoint[1] + nz * roadHalf];
  const back: XZ = [front[0] + nx * COMPOUND_DEPTH, front[1] + nz * COMPOUND_DEPTH];
  let minX = anchor[0] - 70, maxX = anchor[0] + 90;
  let westD = Infinity, eastD = Infinity;
  for (const seg of segsNear(data, proj, anchor[0], anchor[1], 300)) {
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    if (Math.abs(dz) <= Math.abs(dx)) continue; // N–S-ish only
    const t = (anchor[1] - seg.az) / (dz || 1);
    if (t < 0 || t > 1) continue;
    const x = seg.ax + dx * t;
    if (x < anchor[0] - 10 && anchor[0] - x < westD) { westD = anchor[0] - x; minX = x; }
    if (x > anchor[0] + 10 && x - anchor[0] < eastD) { eastD = x - anchor[0]; maxX = x; }
  }
  const compound = {
    minX,
    maxX,
    minZ: Math.min(front[1], back[1]),
    maxZ: Math.max(front[1], back[1]),
  };
  const width = compound.maxX - compound.minX;
  const depth = compound.maxZ - compound.minZ;
  if (width < COMPOUND_WIDTH_MIN || width > COMPOUND_WIDTH_MAX) return null;
  if (depth < 50 || depth > 200) return null;
  const tol = COMPOUND_ANCHOR_TOLERANCE;
  if (anchor[0] < compound.minX - tol || anchor[0] > compound.maxX + tol
    || anchor[1] < compound.minZ - tol || anchor[1] > compound.maxZ + tol) return null;
  return {
    anchor,
    radius: EYE_HOSPITAL_RADIUS,
    roadPoint,
    roadDir: [ux, uz],
    compoundDir: [nx, nz],
    roadHalf,
    roadName: best.seg.name,
    frontYaw: Math.atan2(-uz, ux),
    compound,
  };
}

/** True when (x, z) lies inside the surrounding-blocks disc. */
export function inEyeHospital(x: number, z: number, zone: EyeHospitalZone | null): boolean {
  return zone !== null && Math.hypot(x - zone.anchor[0], z - zone.anchor[1]) <= zone.radius;
}

/** True when (x, z) lies inside the derived compound rectangle. */
export function inEyeHospitalCompound(x: number, z: number, zone: EyeHospitalZone | null): boolean {
  return zone !== null
    && x >= zone.compound.minX && x <= zone.compound.maxX
    && z >= zone.compound.minZ && z <= zone.compound.maxZ;
}

/**
 * Fronting yaw for a point: the nearest road's direction,
 * east-normalised (same rule as hospitalYaw) — 0 when no road
 * is within 80 m.
 */
export function eyeHospitalYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
  let bestD = 80;
  let yaw = 0;
  for (const seg of segsNear(data, proj, centre[0], centre[1], 80)) {
    const n = nearestOnSeg(centre[0], centre[1], seg);
    if (n.d >= bestD) continue;
    let dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    if (dx < 0) { dx = -dx; dz = -dz; }
    bestD = n.d;
    yaw = Math.atan2(-dz, dx);
  }
  return yaw;
}

export interface BlockAnchor { x: number; z: number; len: number; dep: number; yaw: number }
export interface WallSegment { x: number; z: number; len: number; yaw: number }
export interface ParkedVehicle { x: number; z: number; yaw: number; color: string }
export interface IdlerSpot { at: XZ; face: XZ }

export interface EyeHospitalLayout {
  /** Building B: the verified 1-storey front block with the blue roof + road-side veranda. */
  frontBlock: BlockAnchor;
  /** Building A: parametric massing block (footprint UNVERIFIED — ground-photo proportions). */
  mainBlock: BlockAnchor;
  /** Gatehouse at the entrance (blue metal roof, roller shutter). */
  gatehouse: BlockAnchor;
  /** Footpath signboard (plain board — lettering not modelled). */
  signboard: { x: number; z: number; yaw: number };
  /** "WARD" shed east of Building B (identity MEDIUM — no function invented). */
  wardShed: BlockAnchor;
  /** Two open shelters between Buildings B and A (positions estimated). */
  shelters: BlockAnchor[];
  /** Grey-roofed shed SW of Building B (verified relative position). */
  greyShed: BlockAnchor;
  /** Verified roadside wall segment west of Building B (other wall lines UNVERIFIED). */
  wall: WallSegment[];
  /** Dirt forecourt west (verified) — motorcycle parking ground. */
  forecourt: { x: number; z: number; w: number; d: number; yaw: number };
  /** Parked motorcycles along the forecourt/footpath edge (imagery rows). */
  motos: ParkedVehicle[];
  /** Ordinary public idler spots: veranda, entrance, footpath. */
  idlerSpots: IdlerSpot[];
}

const MOTO_COLORS = ['#b03a30', '#2e5f9e', '#2b2f36', '#c9c9c9', '#3a6b4f'];

/**
 * Parametric compound layout in the road-local frame (u along
 * the fronting road, n into the compound; positions from the
 * verified relative arrangement — see the module header).
 * Building B's dimensions are the verified imagery values;
 * Building A is a massing block (footprint UNVERIFIED).
 * Deterministic per seed.
 */
export function eyeHospitalLayout(zone: EyeHospitalZone, seed: number): EyeHospitalLayout {
  const r = rng(seed ^ 0x8008);
  const [ox, oz] = zone.roadPoint;
  const [ux, uz] = zone.roadDir;
  const [nx, nz] = zone.compoundDir;
  const rh = zone.roadHalf;
  // Local frame: geometry is built with local +x along u and
  // local +z toward the compound (veranda on the −z face).
  // frontYaw gives local +x = u and local +z = (−uz, ux);
  // flip by π when the compound is on the other side.
  const flip = nx * -uz + nz * ux < 0;
  const yaw = flip ? zone.frontYaw + Math.PI : zone.frontYaw;
  const at = (along: number, into: number): XZ => [ox + ux * along + nx * into, oz + uz * along + nz * into];

  // Building B (VERIFIED): centre ~12–13 m from the centreline
  // (footpath + veranda + half depth), east of the entrance.
  const bInto = rh + 9;
  const [bx, bz] = at(18, bInto);
  const frontBlock: BlockAnchor = { x: bx, z: bz, len: FRONT_BLOCK_LEN, dep: FRONT_BLOCK_DEP, yaw };
  // Building A massing (ESTIMATED): ~45 m behind B, long axis
  // along the compound direction (N–S in the real place).
  const [ax, az] = at(18, bInto + 45);
  const mainBlock: BlockAnchor = { x: ax, z: az, len: MAIN_BLOCK_LEN, dep: MAIN_BLOCK_DEP, yaw };
  // Gatehouse just inside the entrance, west of B.
  const [gx, gz] = at(-6, rh + 6);
  const gatehouse: BlockAnchor = { x: gx, z: gz, len: 5, dep: 4, yaw };
  // Signboard on the footpath at the entrance (plain board).
  const [sx, sz] = at(-2, rh + 1.5);
  const signboard = { x: sx, z: sz, yaw: yaw + Math.PI };
  // "WARD" shed east of B (identity MEDIUM; position estimated).
  const [wx, wz] = at(48, bInto + 6);
  const wardShed: BlockAnchor = { x: wx, z: wz, len: 7, dep: 5, yaw };
  // Two open shelters between B and A (positions estimated).
  const shelters: BlockAnchor[] = [];
  for (const [along, into] of [[10, bInto + 18], [28, bInto + 20]] as const) {
    const [hx, hz] = at(along, into);
    shelters.push({ x: hx, z: hz, len: 6, dep: 4, yaw });
  }
  // Grey-roofed shed SW of B (verified relative position).
  const [yx, yz] = at(-10, bInto + 8);
  const greyShed: BlockAnchor = { x: yx, z: yz, len: 5, dep: 4, yaw };
  // Verified roadside wall segment west of B (entrance gap at
  // the roadPoint; S/W/E wall lines stay UNVERIFIED).
  const [wlx, wlz] = at(-18.5, rh + 0.8);
  const wall: WallSegment[] = [{ x: wlx, z: wlz, len: 31, yaw }];
  // Dirt forecourt west (verified) with the motorcycle rows.
  const [fx2, fz2] = at(-16, rh + 7);
  const forecourt = { x: fx2, z: fz2, w: 26, d: 12, yaw };
  const motos: ParkedVehicle[] = [];
  for (let i = 0; i < MAX_EYE_MOTOS; i++) {
    const along = -26 + i * 2.2 + (r() - 0.5) * 0.5;
    const [mx, mz] = at(along, rh + 2 + (r() - 0.5) * 0.8);
    motos.push({ x: mx, z: mz, yaw: yaw + Math.PI / 2 + (r() - 0.5) * 0.25, color: pick(r, MOTO_COLORS) });
  }
  // Ordinary public idler spots: on the veranda facing the
  // road, at the entrance facing Building B, on the footpath
  // facing the entrance. Fictional background characters
  // only — no patients, no medical activity.
  const veranda = at(18, bInto - FRONT_BLOCK_DEP / 2 - 1);
  const entrance = at(0, rh + 2);
  const footpath = at(24, rh + 1);
  const idlerSpots: IdlerSpot[] = [
    { at: veranda, face: at(18, 0) },
    { at: entrance, face: [bx, bz] },
    { at: footpath, face: at(0, rh + 1) },
  ];
  return { frontBlock, mainBlock, gatehouse, signboard, wardShed, shelters, greyShed, wall, forecourt, motos, idlerSpots };
}
