import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-004 — Municipal Town Hall and Institutional Surroundings,
 * Bhimdatta Municipality, as a "place" (verified from Google
 * Maps/Earth imagery 2026-11-30, see docs/areas/MAH-004-GEOGRAPHIC-REFERENCE.md).
 * The imagery study found NO single town hall — THREE distinct
 * municipal buildings, all modelled here:
 *
 *  1. The administrative seat ("Bheemdatta Municipality, Office of
 *     Municipal Executive", pin 28.9647744, 80.1825477): a walled
 *     compound between Airport Rd (N), Street-1 (W — the shared
 *     boundary with MAH-002), the N–S lane vs the Red Cross/NRCS
 *     parcel (E) and the E–W lane to Shalghadi Rd (S), ~200 × 135 m.
 *     West mustard-yellow 2-storey block with portico, south L/U
 *     white/red block whose north face was unfinished exposed
 *     concrete in Sep 2024 Street View, blue sheds, dirt forecourt
 *     parking, flagpole, brick + chain-link north wall with hedge,
 *     guard hut and a red/white arched gateway (photo; exact
 *     position UNVERIFIED).
 *  2. "City Hall" (pin 28.9697565, 80.1830356, ~555 m NNE): a
 *     barrel-roofed auditorium (~50 × 24 m, light blue-grey curved
 *     roof) with a 3-storey glazed foyer, columned portico and
 *     stairs, on an open grass plot south of NH01. The District
 *     Administration Office east of it is MAH-005 territory —
 *     recorded as a neighbour, not built here.
 *  3. "Multipurpose Building, Bheemdatt Municipality" (pin
 *     28.9664622, 80.1854133, ~335 m NE): a small 1-storey donor
 *     hall (~22 × 12 m, red gabled roof, verandah) on Hospital Link.
 *
 * The bundled Bhimdatta snapshot (bbox east 80.1821) has NO
 * municipal POIs and no government-kind buildings, so MAH-004 is
 * live in the streamed world + demo city only (like MAH-003).
 * Anchors come from real townhall/town_hall POIs (OSM amenity /
 * OpenFreeMap class) with a government-building fallback; the
 * compound rectangle is derived from the bounding-road centrelines
 * around the executive anchor (busStation.ts pattern) — never
 * hardcoded coordinates. Hero placement is parametric on the
 * rectangle / anchor points, dimensions from the imagery estimates
 * (labelled estimates in the reference doc). Where the data cannot
 * establish an anchor or a boundary, the zone is null and nothing
 * is invented. No official seals, logos, sign text or institutional
 * functions are modelled (user directive 2026-11-30); scene people
 * are fictional background characters.
 */

/** The three municipal anchors, classified from data (see municipalAnchors). */
export interface MunicipalAnchors {
  /** Administrative seat — the governing town hall (executive office). */
  executive: XZ | null;
  /** "City Hall" barrel-roof auditorium satellite. */
  cityHall: XZ | null;
  /** "Multipurpose Building" donor-hall satellite. */
  multipurpose: XZ | null;
}

/**
 * The MAH-004 zone: the executive compound rectangle (bounding-road
 * centrelines + margin, world XZ) plus the two satellite centres
 * (gated by disc radii). Null when no executive anchor or boundary
 * can be established — satellite hero geometry still renders from
 * its own anchor in that case, just without zone-gated systems.
 */
export interface MunicipalZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cityHall: XZ | null;
  multipurpose: XZ | null;
}

/** City Hall satellite disc radius (open grass plot; imagery plot is large, UNVERIFIED by survey). */
export const CITY_HALL_RADIUS = 110;
/** Multipurpose Building satellite disc radius. */
export const MULTIPURPOSE_RADIUS = 80;
/** Hard caps on parked vehicles in the compound layouts. */
export const MAX_MUNICIPAL_CARS = 16;
export const MAX_MUNICIPAL_MOTOS = 14;

/** Margin (m) added beyond the bounding-road centrelines. */
const MARGIN = 10;
/** Bounding-road segments further than this from the anchor are ignored. */
const SEARCH_R = 300;
/** Building-count radius for picking the executive anchor among candidates. */
const PICK_R = 150;
/** Satellites must sit within this of the executive anchor (real: ~335 m / ~555 m). */
const SATELLITE_MAX_DIST = 900;
/** Unnamed single satellite at/above this distance reads as City Hall (real ~555 m), else Multipurpose (~335 m). */
const CITY_HALL_MIN_DIST = 450;

const POI_KINDS = new Set(['townhall', 'town_hall']);
const BUILDING_KINDS = new Set(['government', 'public', 'civic', 'townhall']);
const CITY_HALL_NAME = /city\s*hall/i;
const MULTIPURPOSE_NAME = /multipurpose/i;

interface Candidate { at: XZ; name: string }

/** Building centroids (vertex average of the outer ring), projected once. */
function buildingCentroids(data: CityData, proj: LocalProjection): XZ[] {
  const cents: XZ[] = [];
  for (const b of data.buildings) {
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

function countWithin(cents: XZ[], c: XZ, r: number): number {
  const r2 = r * r;
  let n = 0;
  for (const [x, z] of cents) {
    const dx = x - c[0], dz = z - c[1];
    if (dx * dx + dz * dz <= r2) n++;
  }
  return n;
}

/**
 * Classify the municipal anchors from the data — never hardcoded
 * coordinates. Candidates are townhall/town_hall POIs; when none are
 * mapped, government/public/civic/townhall buildings (centroids).
 * Named satellites ("City Hall", "Multipurpose…") take their named
 * role; the executive seat is the remaining candidate with the most
 * buildings within 150 m (the real office sits among the bazaar
 * grid's east edge and the institutional cluster). Unnamed extra
 * candidates within 900 m of the executive fill the satellite roles
 * by distance (farther = City Hall, nearer = Multipurpose — the
 * real 555 m / 335 m arrangement). Ward offices and other municipal
 * pins further away are out of scope and ignored. All-null when the
 * dataset has no municipal anchor (the bundled snapshot).
 */
export function municipalAnchors(data: CityData, proj: LocalProjection): MunicipalAnchors {
  const none: MunicipalAnchors = { executive: null, cityHall: null, multipurpose: null };
  let candidates: Candidate[] = [];
  for (const poi of data.pois) {
    if (POI_KINDS.has(poi.kind)) candidates.push({ at: proj.project(poi.pos), name: poi.name ?? '' });
  }
  if (!candidates.length) {
    for (const b of data.buildings) {
      if (!BUILDING_KINDS.has(b.kind) || b.isPart) continue;
      const ring = b.polygon[0];
      if (!ring || ring.length < 3) continue;
      let x = 0, z = 0;
      for (const p of ring) {
        const [px, pz] = proj.project(p);
        x += px; z += pz;
      }
      candidates.push({ at: [x / ring.length, z / ring.length], name: b.name ?? '' });
    }
  }
  if (!candidates.length) return none;

  const namedCity = candidates.find((c) => CITY_HALL_NAME.test(c.name)) ?? null;
  const namedMulti = candidates.find((c) => c !== namedCity && MULTIPURPOSE_NAME.test(c.name)) ?? null;
  const pool = candidates.filter((c) => c !== namedCity && c !== namedMulti);

  let executive: Candidate | null = null;
  if (pool.length === 1) {
    executive = pool[0];
  } else if (pool.length > 1) {
    const cents = buildingCentroids(data, proj);
    let bestN = -1;
    for (const c of pool) {
      const n = countWithin(cents, c.at, PICK_R);
      if (n > bestN) { bestN = n; executive = c; }
    }
  }

  let cityHall: Candidate | null = namedCity;
  let multipurpose: Candidate | null = namedMulti;
  if (executive && (!cityHall || !multipurpose)) {
    const rest = candidates
      .filter((c) => c !== executive && c !== cityHall && c !== multipurpose)
      .map((c) => ({ c, d: Math.hypot(c.at[0] - executive!.at[0], c.at[1] - executive!.at[1]) }))
      .filter((e) => e.d <= SATELLITE_MAX_DIST)
      .sort((a, b) => b.d - a.d);
    if (rest.length && !cityHall && !multipurpose) {
      if (rest.length >= 2) {
        cityHall = rest[0].c; // farthest
        multipurpose = rest[rest.length - 1].c; // nearest
      } else if (rest[0].d >= CITY_HALL_MIN_DIST) {
        cityHall = rest[0].c;
      } else {
        multipurpose = rest[0].c;
      }
    } else if (rest.length) {
      if (!cityHall) cityHall = rest[0].c;
      else if (!multipurpose) multipurpose = rest[rest.length - 1].c;
    }
  }

  return {
    executive: executive?.at ?? null,
    cityHall: cityHall?.at ?? null,
    multipurpose: multipurpose?.at ?? null,
  };
}

/**
 * The executive compound rectangle in world XZ, derived from the
 * bounding roads around the executive anchor: north = closest E–W
 * road north (Airport Rd), south = closest E–W road south (the lane
 * to Shalghadi Rd), west = closest N–S road west (Street-1 — the
 * shared boundary with MAH-002), east = closest N–S road/track east
 * (the lane vs the Red Cross/NRCS parcel). Per-segment closest
 * point, like busStationZone. All four boundaries are required —
 * the real compound is walled on every side, so a missing boundary
 * means the data cannot establish the compound and nothing is
 * invented. Sanity gates reject absurd rectangles.
 */
export function municipalZone(data: CityData, proj: LocalProjection, anchors: MunicipalAnchors): MunicipalZone | null {
  const centre = anchors.executive;
  if (!centre) return null;
  const [cx, cz] = centre;
  let northZ = -Infinity; // closest E-W centreline north of the anchor
  let southZ = Infinity; // closest E-W centreline south
  let eastX = Infinity; // closest N-S centreline east (any class)
  let westX = -Infinity; // closest N-S centreline west
  for (const r of data.roads) {
    if (r.line.length < 2) continue;
    const pts = r.line.map((p) => proj.project(p));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz;
      if (len2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cz - a[1]) * dz) / len2));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      if (Math.hypot(px - cx, pz - cz) > SEARCH_R) continue;
      if (Math.abs(dx) >= Math.abs(dz)) {
        // East–west-ish: candidate north/south boundary.
        if (r.cls !== 'path' && pz < cz - 5 && pz > northZ) northZ = pz;
        if (r.cls !== 'path' && pz > cz + 5 && pz < southZ) southZ = pz;
      } else {
        // North–south-ish: candidate east/west boundary. The east
        // lane may be mapped as a path/service track, so any class
        // counts there; the west boundary (Street-1) is a real road.
        if (px > cx + 5 && px < eastX) eastX = px;
        if (r.cls !== 'path' && px < cx - 5 && px > westX) westX = px;
      }
    }
  }
  if (!Number.isFinite(northZ) || !Number.isFinite(southZ) || !Number.isFinite(eastX) || !Number.isFinite(westX)) return null;

  const zone: MunicipalZone = {
    minX: westX - MARGIN,
    maxX: eastX + MARGIN,
    minZ: northZ - MARGIN,
    maxZ: southZ + MARGIN,
    cityHall: anchors.cityHall,
    multipurpose: anchors.multipurpose,
  };
  // Sanity: the verified compound is ~200 m × ~135 m (centrelines);
  // allow a generous band for sparser datasets (the demo city's grid
  // derives ~90 × 72 m), and require the anchor inside, near the
  // middle.
  const w = zone.maxX - zone.minX;
  const d = zone.maxZ - zone.minZ;
  if (w < 80 || w > 380 || d < 60 || d > 300) return null;
  if (!inMunicipalRect(cx, cz, zone)) return null;
  const rcx = (zone.minX + zone.maxX) / 2;
  const rcz = (zone.minZ + zone.maxZ) / 2;
  if (Math.hypot(rcx - cx, rcz - cz) > 160) return null;
  return zone;
}

/** True when (x, z) lies inside the executive compound rectangle. */
export function inMunicipalRect(x: number, z: number, zone: MunicipalZone | null, margin = 0): boolean {
  return zone !== null && x >= zone.minX - margin && x <= zone.maxX + margin && z >= zone.minZ - margin && z <= zone.maxZ + margin;
}

/**
 * True when (x, z) belongs to MAH-004: inside the executive compound
 * rectangle or within a satellite disc (City Hall / Multipurpose).
 * Callers that must not disturb earlier areas apply their own
 * exclusions on top (MAH-002 lanes rect on the compound's west
 * strip, AREA-004 hospital band on its east strip).
 */
export function inMunicipal(x: number, z: number, zone: MunicipalZone | null, margin = 0): boolean {
  if (!zone) return false;
  if (inMunicipalRect(x, z, zone, margin)) return true;
  if (zone.cityHall && Math.hypot(x - zone.cityHall[0], z - zone.cityHall[1]) <= CITY_HALL_RADIUS + margin) return true;
  if (zone.multipurpose && Math.hypot(x - zone.multipurpose[0], z - zone.multipurpose[1]) <= MULTIPURPOSE_RADIUS + margin) return true;
  return false;
}

/**
 * Orientation for the satellite layouts (City Hall / Multipurpose in
 * poiDetails): local +x runs along the nearest road — the halls
 * front their streets (City Hall Road / Hospital Link), so they sit
 * parallel to the carriageway. poiDetails derives local +x as
 * (cos yaw, -sin yaw), so for a road direction (dx, dz) the yaw is
 * atan2(-dz, dx). Returns 0 when no road segment lies within 80 m.
 * (The executive compound layout is axis-aligned to its derived
 * rectangle instead — see executiveLayout.)
 */
export function municipalYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
  let bestD = Infinity;
  let yaw = 0;
  for (const r of data.roads) {
    if (r.line.length < 2) continue;
    const pts = r.line.map((p) => proj.project(p));
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((centre[0] - ax) * dx + (centre[1] - az) * dz) / l2));
      const d = Math.hypot(centre[0] - (ax + dx * t), centre[1] - (az + dz * t));
      if (d < bestD) {
        bestD = d;
        yaw = Math.atan2(-dz, dx);
      }
    }
  }
  return bestD <= 80 ? yaw : 0;
}

/** Plain everyday car colours for the compound forecourts (no livery text exists in this engine). */
const CAR_COLORS = ['#e8e8e8', '#c0c4c8', '#3a3f46', '#7a1f1f', '#24466e', '#5a6e46', '#b8b0a0', '#202226'] as const;
/** Parked-motorcycle colours (plain everyday bikes). */
const MOTO_COLORS = ['#2f3238', '#c0392b', '#2e5f9e', '#3d6b35', '#7a4a2b', '#5a5e63'] as const;

export interface MunicipalVehicle { x: number; z: number; yaw: number; color: string }

export interface ExecutiveLayout {
  /** Perimeter wall segments (brick + posts/rails), gap at the gateway. */
  wall: { x: number; z: number; yaw: number; len: number }[];
  /** Hedge line inside the north wall (either side of the gateway). */
  hedge: { x: number; z: number; yaw: number; len: number }[];
  /** Red/white arched gateway on the north wall (position UNVERIFIED in imagery). */
  gateway: { x: number; z: number; yaw: number };
  /** White guard hut inside the north wall. */
  guardHut: { x: number; z: number; yaw: number };
  /** West block: 2-storey mustard-yellow, flat roof, portico east (imagery ~28 × 12 m). */
  westBlock: { x: number; z: number; yaw: number; len: number; dep: number };
  /** South block E–W wing: 2-storey white/red, unfinished concrete north face (imagery ~55 m wing). */
  southWing: { x: number; z: number; yaw: number; len: number; dep: number };
  /** South block N–S wing (the L/U return). */
  southReturn: { x: number; z: number; yaw: number; len: number; dep: number };
  /** Blue sheds (NE + south, imagery). */
  sheds: { x: number; z: number; yaw: number }[];
  /** Circular ground feature, W-central (function UNVERIFIED — plain disc only). */
  circle: { x: number; z: number; r: number };
  /** Flagpole before the south block (plain pole + simple flag, no emblem detail). */
  flagpole: { x: number; z: number };
  /** Cars on the dirt forecourt (unmarked parking, imagery). */
  cars: MunicipalVehicle[];
  /** Motorcycles near the gateway. */
  motos: MunicipalVehicle[];
  /** Standing-visitor spots for the rigged cast (people.ts). */
  idlerSpots: { at: XZ; face: XZ }[];
}

/**
 * The executive compound layout in world XZ: pure geometry anchors
 * (no THREE) computed from the derived rectangle, scaled
 * parametrically so sparse datasets (the demo city's ~90 × 72 m
 * rectangle) get a proportionally smaller compound and the real
 * ~200 × 135 m ground gets the full imagery layout. The frame is
 * axis-aligned to the rectangle (u = +x east along Airport Rd,
 * v = +z south) because the rectangle itself is axis-aligned and
 * the real compound's boundaries are the E–W / N–S bounding roads.
 * Walls sit 2 m inside the rectangle edges (the rectangle already
 * carries the 10 m margin beyond the road centrelines). Idler spots
 * are purely positional (no rng) so people.ts and poiDetails agree.
 * Deterministic per seed.
 */
export function executiveLayout(zone: MunicipalZone, seed: number): ExecutiveLayout {
  const r = rng(seed ^ 0x4d75a);
  const x0 = zone.minX + 2, x1 = zone.maxX - 2;
  const z0 = zone.minZ + 2, z1 = zone.maxZ - 2;
  const wI = x1 - x0, dI = z1 - z0;

  // Gateway on the north wall (best evidence: photo of the red/white
  // arched gateway; exact position UNVERIFIED — placed centre-east).
  const gateX = x0 + wI * 0.55;
  const gateW = 7;
  const wall: ExecutiveLayout['wall'] = [
    { x: (x0 + gateX - gateW / 2) / 2, z: z0, yaw: 0, len: gateX - gateW / 2 - x0 },
    { x: (gateX + gateW / 2 + x1) / 2, z: z0, yaw: 0, len: x1 - (gateX + gateW / 2) },
    { x: x0, z: (z0 + z1) / 2, yaw: Math.PI / 2, len: dI },
    { x: x1, z: (z0 + z1) / 2, yaw: Math.PI / 2, len: dI },
    { x: (x0 + x1) / 2, z: z1, yaw: 0, len: wI },
  ].filter((s) => s.len >= 4);
  const hedge: ExecutiveLayout['hedge'] = [
    { x: (x0 + 1 + gateX - gateW / 2 - 1) / 2, z: z0 + 1.2, yaw: 0, len: gateX - gateW / 2 - x0 - 2 },
    { x: (gateX + gateW / 2 + 1 + x1 - 1) / 2, z: z0 + 1.2, yaw: 0, len: x1 - (gateX + gateW / 2) - 2 },
  ].filter((s) => s.len >= 4);
  const gateway = { x: gateX, z: z0, yaw: 0 };
  const guardHut = { x: gateX - gateW / 2 - 3.2, z: z0 + 3.4, yaw: 0 };

  // West block (N–S axis, portico east to the courtyard): imagery
  // ~28 × 12 m at full size.
  const westLen = Math.min(28, dI * 0.42);
  const westDep = Math.min(12, wI * 0.16);
  const westBlock = { x: x0 + 6 + westDep / 2, z: z0 + dI * 0.38, yaw: Math.PI / 2, len: westLen, dep: westDep };

  // South L/U block: E–W wing along the south side + N–S return at
  // its east end. Imagery ~55 × 35 m overall at full size.
  const southLen = Math.min(55, wI * 0.55);
  const southDep = Math.min(14, dI * 0.2);
  const southWing = { x: x0 + wI * 0.52, z: z1 - 6 - southDep / 2, yaw: 0, len: southLen, dep: southDep };
  const returnLen = Math.min(35, dI * 0.45);
  const southReturn = {
    x: southWing.x + southLen / 2 - southDep / 2,
    z: southWing.z - southDep / 2 - returnLen / 2 + southDep,
    yaw: Math.PI / 2, len: returnLen, dep: southDep,
  };

  const sheds: ExecutiveLayout['sheds'] = [
    { x: x1 - 7, z: z0 + 6, yaw: 0 },
    { x: x0 + wI * 0.3, z: z1 - 5, yaw: 0 },
  ];
  const circle = { x: x0 + wI * 0.3, z: z0 + dI * 0.52, r: Math.min(7, wI * 0.08) };
  const flagpole = { x: southWing.x, z: southWing.z - southDep / 2 - 5 };

  // Dirt forecourt parking (unmarked, imagery): a loose car row in
  // the north-central open ground + motorcycles by the gateway.
  const cars: MunicipalVehicle[] = [];
  const carSlots = Math.min(MAX_MUNICIPAL_CARS, Math.max(3, Math.floor((wI - 34) / 3.2)));
  for (let i = 0; i < carSlots; i++) {
    if (r() > 0.62) continue;
    const x = x0 + 20 + i * 3.2 + (r() - 0.5) * 0.4;
    const z = z0 + 8 + (r() - 0.5) * 0.8;
    cars.push({ x, z, yaw: (r() - 0.5) * 0.06, color: CAR_COLORS[Math.floor(r() * CAR_COLORS.length)] });
  }
  const motos: MunicipalVehicle[] = [];
  const motoSlots = Math.min(MAX_MUNICIPAL_MOTOS, Math.max(3, Math.floor(wI / 12)));
  for (let i = 0; i < motoSlots; i++) {
    if (r() > 0.8) continue;
    motos.push({
      x: gateX + gateW / 2 + 2.5 + i * 1.1,
      z: z0 + 3.2 + (r() - 0.5) * 0.3,
      yaw: Math.PI / 2 + (r() - 0.5) * 0.2,
      color: MOTO_COLORS[Math.floor(r() * MOTO_COLORS.length)],
    });
  }

  const idlerSpots: ExecutiveLayout['idlerSpots'] = [
    { at: [gateX, z0 + 5], face: [westBlock.x + westDep / 2 + 2, westBlock.z] },
    { at: [westBlock.x + westDep / 2 + 2.5, westBlock.z], face: [gateX, z0 + 4] },
    { at: [flagpole.x + 2, flagpole.z + 1], face: [southWing.x, southWing.z] },
  ];

  return { wall, hedge, gateway, guardHut, westBlock, southWing, southReturn, sheds, circle, flagpole, cars, motos, idlerSpots };
}

export interface CityHallLayout {
  /** Barrel-roof hall (imagery ~50 × 24 m, N–S axis in reality). */
  hall: { x: number; z: number; yaw: number; len: number; wid: number };
  /** 3-storey glazed foyer at the hall's north end (imagery ~18 m deep). */
  foyer: { x: number; z: number; yaw: number; len: number; wid: number };
  /** Entrance frontage wall segment (the only wall observed). */
  wall: { x: number; z: number; yaw: number; len: number }[];
  /** Dirt access strip (no marked parking observed). */
  access: { x: number; z: number; yaw: number; w: number; d: number };
  /** Standing-visitor spots for the rigged cast (people.ts). */
  idlerSpots: { at: XZ; face: XZ }[];
}

/**
 * The City Hall satellite layout: pure anchors from the POI centre
 * and its frontage yaw (local +x along the nearest road — City Hall
 * Road in reality, so the hall axis runs N–S like the real
 * building). The hall (~50 × 24 m) and foyer (~18 m) keep their
 * imagery sizes (the open grass plot has room); the foyer sits at
 * the local −x end with its portico facing −x. Deterministic;
 * idler spots positional.
 */
export function cityHallLayout(centre: XZ, yaw: number): CityHallLayout {
  const fx = Math.cos(yaw), fz = -Math.sin(yaw); // local +x
  const rx = Math.sin(yaw), rz = Math.cos(yaw); // local +z
  const at = (u: number, v: number): XZ => [centre[0] + fx * u + rx * v, centre[1] + fz * u + rz * v];
  const hallLen = 50, hallWid = 24, foyerLen = 18;
  // Whole building spans local u ∈ [−34, 34] (foyer 18 + hall 50);
  // the POI pin sits at its middle.
  const [hx, hz] = at(foyerLen / 2, 0);
  const [fox, foz] = at(foyerLen / 2 - hallLen / 2 - foyerLen / 2, 0);
  const [wx, wz] = at(-hallLen / 2 - foyerLen - 6, 0);
  const [ax, az] = at(-hallLen / 2 - foyerLen - 12, 0);
  const idlerSpots: CityHallLayout['idlerSpots'] = [
    { at: at(-hallLen / 2 - foyerLen - 3, 2), face: at(-hallLen / 2 - foyerLen / 2, 0) },
    { at: at(4, hallWid / 2 + 3), face: at(4, 0) },
  ];
  return {
    hall: { x: hx, z: hz, yaw, len: hallLen, wid: hallWid },
    foyer: { x: fox, z: foz, yaw, len: foyerLen, wid: hallWid * 0.8 },
    wall: [{ x: wx, z: wz, yaw: yaw + Math.PI / 2, len: 16 }],
    access: { x: ax, z: az, yaw, w: 14, d: 8 },
    idlerSpots,
  };
}

export interface MultipurposeLayout {
  /** 1-storey hall (imagery ~22 × 12 m, red gabled roof, verandah). */
  hall: { x: number; z: number; yaw: number; len: number; dep: number };
  /** Standing-visitor spots for the rigged cast (people.ts). */
  idlerSpots: { at: XZ; face: XZ }[];
}

/**
 * The Multipurpose Building satellite layout: pure anchors from the
 * POI centre and its frontage yaw (local +x along Hospital Link;
 * the verandah and paved forecourt face local +z, the road side in
 * the geometry's convention). Imagery size ~22 × 12 m kept.
 */
export function multipurposeLayout(centre: XZ, yaw: number): MultipurposeLayout {
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const rx = Math.sin(yaw), rz = Math.cos(yaw);
  const at = (u: number, v: number): XZ => [centre[0] + fx * u + rx * v, centre[1] + fz * u + rz * v];
  return {
    hall: { x: centre[0], z: centre[1], yaw, len: 22, dep: 12 },
    idlerSpots: [{ at: at(0, 8.5), face: at(0, 4) }],
  };
}
