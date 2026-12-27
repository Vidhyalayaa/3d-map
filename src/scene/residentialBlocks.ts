import { hashString, rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import { BuildingBoxIndex } from './bboxIndex';
import { laneNumber } from './marketLanes';
import { classifyCorridorRoad } from './universityRoad';

/**
 * MAH-013 — Central Residential Blocks
 * (see MAH-013-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-013-verification-
 * notes.md) found the housing adjoining the central
 * commercial area is an L-shaped Ward 18 area — NOT a
 * ring on all four sides:
 *
 * WEST block (west of Sadak 5 / Campus Rd, Airport Road →
 * Eye Marg/Gobralya-18, W edge EST lng 80.1730–80.1740):
 * loose grid, detached houses in tree-filled plots,
 * vacant plots, one bare concrete frame (unfinished),
 * large dirt vacant plot near Hope Community Church.
 * Local name: Google "jaanaki tool" / "Janaki toll
 * hospital road" (Janaki Tol) — OSM carries one segment
 * named "Baagbani(janaki tol)" and otherwise has no
 * equivalent name. "Amar Shahid Tol" is POI text only —
 * UNVERIFIED as a neighbourhood name.
 *
 * SOUTH block (south of Eye Hospital Marg, Campus/Science
 * Campus Rd → Shalghadi Rd, south to fields EST lat
 * 28.9585–28.9595): regular E–W lanes, UNNAMED in both
 * OSM and Google (no verified local name — none is
 * invented here), detached walled houses, rooftop water
 * tanks.
 *
 * NO north block (the bazaar fronts Airport Road directly;
 * beyond is the institutional/educational belt to NH01)
 * and NO east block (institutional parcel, hospitals,
 * Salghadi Jungle, fields; Bhagatpur housing ~600–800 m
 * E/SE is non-adjoining). Neither is invented — the
 * derivation below cannot produce them (lanes north of
 * Airport Road and lanes east of Shalghadi Rd never
 * classify; both statements are test-asserted).
 *
 * The transitional strip (Hospital Road → Eye Marg,
 * ~150–180 m) is EXCLUDED: the bazaar grid continues
 * across Hospital Road there (attached mixed-use, shops/
 * hotels, no compound walls) — a bazaar extension with
 * MAH-001 overlap risk. Lanes between the two named
 * roads never classify as MAH-013 (test-asserted).
 *
 * Wards (OSM relations 15989001 Ward 18 / 15989002 Ward
 * 4): Ward 18 = west + south blocks; Ward 4 = bazaar +
 * north belt; the boundary runs Airport Rd (W segment)
 * → Sadak 5/Campus Rd corridor → Hospital Road. The
 * streamed OSM fetch carries NO ward polygons, so the
 * blocks are derived from the lane network + the named
 * boundary roads instead (recorded honestly): the west
 * boundary line = Sadak ५ / Campus Rd / University Road
 * (MAH-002 lane 5 + MAH-012 west corridor), the north
 * boundary = Airport Road (MAH-010), the south block's
 * north boundary = Eye Hospital Marg (MAH-011 lower
 * corridor), the east boundary = Shalghadi Rd when the
 * data names it (absent in the bundled snapshot — the
 * east extent is then the data extent, backstopped by a
 * distance gate from Eye Marg).
 *
 * Building character (satellite + 3 Street View points,
 * Sep 2024): detached houses in walled plots
 * (concrete/brick walls + metal gates), courtyards,
 * rooftop water tanks, plot trees; roofs flat grey
 * concrete majority, bright blue metal common, orange/
 * rust minority; pitched tile UNVERIFIED. Storeys are
 * verified ONLY at the 3 Street View points (south
 * junction: 1/2/3-storey examples; west: 2-storey with
 * balcony + 1-storey brick) — never generalised; engine
 * heights are heuristic. Corner shops only on main roads
 * (Lekhakh Kirana on Shalghadi; Mahika Kirana, Sangita
 * Cosmetics, Moonstore on Campus Rd/main lanes) — none
 * inside the south E–W lanes (test-asserted). Ground
 * furniture (poles, wires, lights, drains) verified ONLY
 * at the 3 Street View points — lane-side placement is
 * parametric where the data supports it; manholes/
 * drainage network UNVERIFIED. OSM footprints match
 * satellite in the bazaar + south grid but are sparse
 * west of Campus Rd — footprint density is never used
 * as a building count.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The WEST and SOUTH blocks are kept
 * strictly separate (test-asserted: a west-block lane
 * never anchors the south block and vice versa). The
 * bazaar grid + transitional strip never classify
 * (test-asserted: numbered Sadak/Street/Galli lanes,
 * Hospital Road, Eye Marg, Airport Road and the MAH-012
 * corridor names are never block lanes). Without the
 * named boundary roads there is no zone — nothing is
 * invented. Unlike MAH-012, the bundled snapshot DOES
 * derive both blocks (its bbox covers most of the west
 * block and the northern slice of the south block; the
 * south block's southern part lies below the bbox).
 *
 * Boundary ownership: MAH-001 owns the bazaar interior,
 * MAH-002 the numbered-lane grid, MAH-006 the triangular
 * park, MAH-007 Madann Chowk, MAH-010 the Airport Road
 * corridor, MAH-011 Hospital Rd + Eye Marg, MAH-012 the
 * Campus/Science corridors. MAH-013 owns the residential
 * lanes + plots between them. Every MAH-013 system
 * yields to all earlier zone masks — see the wiring in
 * traffic.ts / streetDetails.ts / people.ts /
 * landscape.ts / powerDetails.ts. MAH-001–012 geometry
 * and counts are untouched.
 */

/** Boundary-road polylines the blocks are measured against. */
export interface BoundaryLines {
  /** Sadak ५ / Campus Rd / University Road (N–S ward boundary). */
  west: XZ[][];
  /** Airport Road (E–W, north edge of the west block). */
  north: XZ[][];
  /** Eye Hospital Marg (E–W, north edge of the south block). */
  south: XZ[][];
  /** Shalghadi Rd (N–S, east edge of the south block; may be empty). */
  east: XZ[][];
}

export interface BlockLane {
  /** Source road id from the data. */
  id: string;
  /** Projected polyline. */
  line: XZ[];
  /** Data width. */
  width: number;
  /** Road name from the data ('' when unnamed; never invented). */
  name: string;
  /** Road class from the data. */
  cls: string;
  /** Lane length in metres. */
  lengthM: number;
}

export interface ShopAnchor {
  /** Projected POI position. */
  at: XZ;
  /** POI name from the data (never invented). */
  name: string;
  /** POI kind from the data. */
  kind: string;
  /** Which block's main-road edge it fronts. */
  block: 'west' | 'south';
}

export interface ResidentialBlockAnchors {
  boundaries: BoundaryLines;
  /** West-block lanes (west of Sadak 5/Campus Rd, south of Airport Rd). */
  west: BlockLane[];
  /** South-block lanes (south of Eye Marg, east of Campus Rd). */
  south: BlockLane[];
  /** Corner-shop POIs on main-road edges only (never inside the lanes). */
  shops: ShopAnchor[];
}

/** A residential building plot inside a block (for walls/tanks). */
export interface PlotAnchor {
  /** Projected footprint ring. */
  ring: XZ[];
  /** Ring centroid. */
  cx: number;
  cz: number;
  /** Building height in metres (heuristic in this engine — recorded). */
  height: number;
  /** Roof shape from the data. */
  roof: string;
  /** Deterministic per-building seed (id hash). */
  seed: number;
}

export interface BlockJunction {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
}

export interface BlockZone {
  /** Lane polylines (projected). */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Lane names from the data (parallel; '' when unnamed). */
  names: string[];
  /** Block half-width for predicates. */
  halfWidth: number;
  /** Total lane length in the dataset (metres). */
  lengthM: number;
  /** Junctions derived from the road graph (data names). */
  junctions: BlockJunction[];
  /** Lane-vertex centroid. */
  centre: XZ;
  /** Block bounding box (cheap predicate prefilter). */
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Residential building plots inside the block (walls/tanks). */
  plots: PlotAnchor[];
}

export interface VacantArea {
  /** Area centroid (projected). */
  cx: number;
  cz: number;
  /** Area size in m². */
  areaM2: number;
  /** Bounding-box extents (metres). */
  w: number;
  d: number;
  /** Data kind (grass/field). */
  kind: string;
}

export interface ResidentialBlockZone {
  /** West block (Janaki Tol side), null when absent/short. */
  west: BlockZone | null;
  /** South block (unnamed lanes), null when absent/short. */
  south: BlockZone | null;
  /** Boundary lines carried for the side tests. */
  boundaries: BoundaryLines;
  /** Corner-shop anchors on main-road edges. */
  shops: ShopAnchor[];
  /** Vacant grass/field areas in the west block. */
  vacantWest: VacantArea[];
  /** Unfinished-frame spot (construction-tagged building, else largest vacant area, else null). */
  construction: { x: number; z: number; w: number; d: number; yaw: number } | null;
}

/** Block half-width for the density systems (lane + one plot of frontage). */
export const RESIDENTIAL_BLOCK_HALF_WIDTH = 40;
/** A block whose lanes total less than this does not derive. */
const BLOCK_MIN_LENGTH = 200;
/** West-block lanes must sit within this of the west boundary line. */
const WEST_MAX_DIST = 600;
/** South-block lanes must sit within this of the Eye Marg line. */
const SOUTH_MAX_DIST = 600;
/** Corner shops must front a main road within this distance. */
const SHOP_MAX_DIST = 30;
/** Corner-shop treatment cap (poiDetails). */
export const MAX_CORNER_SHOPS = 12;
/** Plot treatment cap per block (poiDetails). */
export const MAX_PLOTS_PER_BLOCK = 70;
/** Rooftop tank cap (poiDetails). */
export const MAX_ROOFTOP_TANKS = 100;
/** Vacant-plot treatment cap (poiDetails). */
export const MAX_VACANT_PLOTS = 8;
/** Plots must sit at least this far inside the boundary lines. */
const PLOT_BOUNDARY_CLEARANCE = 10;
/** Junction list cap per block (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;
/** Minimum vacant area for the vacant-plot treatment. */
const VACANT_MIN_AREA = 800;

/** Airport Road name pattern (MAH-010's corridor; north boundary). */
const AIRPORT_NAME = /एअरपोर्ट|airport/i;
/** Eye Hospital Marg pattern (MAH-011 lower corridor; south-block north boundary). */
const EYE_MARG_NAME = /आँखा\s*अस्पताल|eye\s*hospital|aakha\s*aspatal/i;
/** Hospital Road pattern (MAH-011 upper corridor; excluded east of the boundary). */
const HOSPITAL_ROAD_NAME = /अस्पताल\s*(रोड|सडक)|hospital\s*(road|rd\b)/i;
/** Hospital Link pattern (MAH-011 junction road; never a block lane). */
const HOSPITAL_LINK_NAME = /hospital\s*link/i;
/** Mahendra Highway pattern (MAH-009; never a block lane). */
const HIGHWAY_NAME = /mahendra(?![a-z])|महेन्द्र(?!नगर)/i;
/** Shalghadi Rd pattern (south block east boundary, when the data names it). */
const SHALGHADI_NAME = /shalghadi|salghadi|शालघाडी|सालघाडी/i;
/** Shop POI kinds from the data pipelines. */
const SHOP_KINDS = new Set(['shop', 'convenience', 'kiosk', 'supermarket', 'grocery', 'general_store', 'department_store']);
/** Shop POI name pattern (kirana = corner grocery; pasal = shop). */
const SHOP_NAME = /kirana|cosmetics|pasal|पसल|किराना|general\s*store/i;
/** Residential-ish building kinds (snapshot carries mostly 'yes'). */
const HOUSE_KINDS = new Set(['yes', 'house', 'residential', 'detached', 'semidetached_house', 'terrace', 'apartments', 'bungalow', '']);

/** Nearest point on a segment to (px, pz), with the along-segment parameter. */
function nearestOnSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { x: number; z: number; d: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  const x = ax + dx * t, z = az + dz * t;
  return { x, z, d: Math.hypot(px - x, pz - z), t };
}

/** Nearest point on any of the polylines (null when there are none). */
function nearestOnLines(px: number, pz: number, lines: XZ[][]): { x: number; z: number; d: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const n = nearestOnSeg(px, pz, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
      if (!best || n.d < best.d) best = { x: n.x, z: n.z, d: n.d };
    }
  }
  return best;
}

/** Shortest distance from (x, z) to any of the polylines. */
function distToLines(x: number, z: number, lines: XZ[][]): number {
  const n = nearestOnLines(x, z, lines);
  return n ? n.d : Infinity;
}

/** True when (x, z) lies west of the N–S boundary lines (x < nearest point x). */
function westOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && x < n.x;
}

/** True when (x, z) lies south of the E–W boundary lines (z > nearest point z; z+ = south). */
function southOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && z > n.z;
}

function lineLength(line: XZ[]): number {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
}

/** Which boundary (if any) a road name belongs to. Checked in boundary order. */
export function classifyBoundaryRoad(name: string | undefined): 'west' | 'north' | 'south' | 'east' | null {
  if (!name) return null;
  if (AIRPORT_NAME.test(name)) return 'north';
  if (EYE_MARG_NAME.test(name)) return 'south';
  if (SHALGHADI_NAME.test(name)) return 'east';
  // West boundary = Sadak ५ (MAH-002 lane 5) + the Campus/University
  // corridor (MAH-012 west). The Science pattern is checked inside
  // classifyCorridorRoad first, so a Science-Campus-named road is
  // never the west boundary.
  if (laneNumber(name) === 5) return 'west';
  if (classifyCorridorRoad(name) === 'university') return 'west';
  return null;
}

/**
 * True when a road name can never be a MAH-013 block lane: the
 * numbered bazaar lanes (MAH-002), the boundary/corridor roads
 * (MAH-010/011/012), the highway (MAH-009) and Hospital Link.
 * A "…hospital road" name WEST of the boundary is the Janaki Tol
 * local lane (Google name), not MAH-011's corridor — the caller
 * applies that exception by side, so this helper takes the side.
 */
export function isExcludedLaneName(name: string | undefined, westOfBoundary: boolean): boolean {
  if (!name) return false;
  if (laneNumber(name) !== null) return true;
  if (AIRPORT_NAME.test(name) || EYE_MARG_NAME.test(name) || SHALGHADI_NAME.test(name)) return true;
  if (classifyCorridorRoad(name) !== null) return true;
  if (HIGHWAY_NAME.test(name) || HOSPITAL_LINK_NAME.test(name)) return true;
  if (HOSPITAL_ROAD_NAME.test(name) && !westOfBoundary) return true;
  return false;
}

/** True when a POI reads as a small corner shop (kind or name signal). */
export function isShopPoi(name: string, kind: string): boolean {
  return SHOP_KINDS.has(kind) || SHOP_NAME.test(name);
}

/**
 * Classify the MAH-013 anchors from the dataset: the named
 * boundary roads, the residential lanes of the two blocks
 * (kept strictly separate by side tests against the
 * boundaries), and the corner-shop POIs on main-road edges.
 * No fallback to unnamed boundary roads — without the named
 * boundaries there are no anchors at all (nothing invented).
 */
export function residentialBlockAnchors(data: CityData, proj: LocalProjection): ResidentialBlockAnchors {
  const boundaries: BoundaryLines = { west: [], north: [], south: [], east: [] };
  const mainRoadLines: XZ[][] = []; // boundary + corridor roads (shop frontage test)
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !r.name) continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    const which = classifyBoundaryRoad(r.name);
    if (which) {
      boundaries[which].push(line);
      mainRoadLines.push(line);
      continue;
    }
    // Other main roads a corner shop may front (never block lanes):
    // Hospital Road, the Science corridor, numbered lanes 1–4.
    if (HOSPITAL_ROAD_NAME.test(r.name) || HOSPITAL_LINK_NAME.test(r.name)
      || classifyCorridorRoad(r.name) !== null || laneNumber(r.name) !== null) {
      mainRoadLines.push(line);
    }
  }
  const west: BlockLane[] = [];
  const south: BlockLane[] = [];
  if (boundaries.west.length && boundaries.north.length) {
    for (const r of data.roads) {
      if (r.cls !== 'residential' && r.cls !== 'tertiary') continue;
      const line = r.line.map((p) => proj.project(p));
      if (line.length < 2) continue;
      let cx = 0, cz = 0;
      for (const [x, z] of line) { cx += x; cz += z; }
      cx /= line.length; cz /= line.length;
      const isWest = westOfLines(cx, cz, boundaries.west);
      if (isExcludedLaneName(r.name, isWest)) continue;
      const lane: BlockLane = { id: r.id, line, width: r.width, name: r.name ?? '', cls: r.cls, lengthM: lineLength(line) };
      if (isWest) {
        // West block: west of Sadak 5/Campus Rd, south of Airport
        // Rd (nothing north of Airport Rd ever classifies), near
        // the boundary line (the block is ~450–550 m wide).
        if (!southOfLines(cx, cz, boundaries.north)) continue;
        if (distToLines(cx, cz, boundaries.west) > WEST_MAX_DIST) continue;
        west.push(lane);
      } else if (boundaries.south.length) {
        // South block: south of Eye Marg (the transitional strip
        // between Hospital Rd and Eye Marg never classifies),
        // east of Campus Rd, west of Shalghadi Rd when named,
        // within the block's verified depth of Eye Marg.
        if (!southOfLines(cx, cz, boundaries.south)) continue;
        if (boundaries.east.length && !westOfLines(cx, cz, boundaries.east)) continue;
        if (distToLines(cx, cz, boundaries.south) > SOUTH_MAX_DIST) continue;
        south.push(lane);
      }
    }
  }
  const shops: ShopAnchor[] = [];
  for (const poi of data.pois) {
    if (!isShopPoi(poi.name ?? '', poi.kind)) continue;
    const at = proj.project(poi.pos);
    // Corner shops front main roads only — a shop deep inside
    // the lanes never becomes a corner shop.
    if (distToLines(at[0], at[1], mainRoadLines) > SHOP_MAX_DIST) continue;
    if (westOfLines(at[0], at[1], boundaries.west) && southOfLines(at[0], at[1], boundaries.north)) {
      shops.push({ at, name: poi.name ?? '', kind: poi.kind, block: 'west' });
    } else if (boundaries.south.length && southOfLines(at[0], at[1], boundaries.south)
      && (!boundaries.east.length || westOfLines(at[0], at[1], boundaries.east))) {
      shops.push({ at, name: poi.name ?? '', kind: poi.kind, block: 'south' });
    }
  }
  return { boundaries, west, south, shops: shops.slice(0, MAX_CORNER_SHOPS) };
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string }

/**
 * Derive one block zone from its lanes: polylines, the block
 * band, junctions where other roads meet the lanes (shared
 * vertices of degree ≥ 3 — endpoint counting as in
 * streetDetails — plus geometric segment crossings for
 * datasets without shared vertices), and the residential
 * building plots inside the band. Crossing names come from
 * the data. Sanity gate: total lane length ≥ 200 m. Returns
 * null without lanes.
 */
function blockZone(
  data: CityData,
  proj: LocalProjection,
  lanes: BlockLane[],
  which: 'west' | 'south',
  boundaries: BoundaryLines,
  allBboxes: { ring: XZ[]; minX: number; maxX: number; minZ: number; maxZ: number }[],
  boxIndex: BuildingBoxIndex,
): BlockZone | null {
  if (!lanes.length) return null;
  const lines = lanes.map((l) => l.line);
  let lengthM = 0;
  let cx = 0, cz = 0, nv = 0;
  for (const lane of lanes) {
    lengthM += lane.lengthM;
    for (const [x, z] of lane.line) { cx += x; cz += z; nv++; }
  }
  if (lengthM < BLOCK_MIN_LENGTH) return null;
  const centre: XZ = [cx / nv, cz / nv];

  // --- Junctions -------------------------------------------------
  const laneIds = new Set(lanes.map((l) => l.id));
  const degree = new Map<string, number>();
  const vertexNames = new Map<string, Set<string>>();
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const projected = data.roads.map((r) => ({ road: r, line: r.line.map((p) => proj.project(p)) }));
  const isBlockLane = (r: CityData['roads'][number]) => laneIds.has(r.id);
  for (const { road, line } of projected) {
    const mine = isBlockLane(road);
    line.forEach(([x, z], i) => {
      const k = key(x, z);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === line.length - 1 ? 1 : 2));
      if (road.name && !mine) {
        let s = vertexNames.get(k);
        if (!s) vertexNames.set(k, (s = new Set()));
        s.add(road.name);
      }
    });
  }
  const junctions: BlockJunction[] = [];
  const addJunction = (x: number, z: number, names: string[]) => {
    for (const j of junctions) {
      if (Math.hypot(j.at[0] - x, j.at[1] - z) < 15) {
        for (const n of names) if (!j.names.includes(n)) j.names.push(n);
        return;
      }
    }
    if (junctions.length < MAX_JUNCTIONS) junctions.push({ at: [x, z], names: [...names] });
  };
  for (const line of lines) {
    for (const [x, z] of line) {
      const k = key(x, z);
      if ((degree.get(k) ?? 0) >= 3) addJunction(x, z, [...(vertexNames.get(k) ?? [])]);
    }
  }
  const laneSegs: Seg[] = [];
  for (const lane of lanes) {
    for (let i = 1; i < lane.line.length; i++) {
      laneSegs.push({ ax: lane.line[i - 1][0], az: lane.line[i - 1][1], bx: lane.line[i][0], bz: lane.line[i][1], name: lane.name || undefined });
    }
  }
  for (const { road, line } of projected) {
    if (isBlockLane(road)) continue;
    for (let i = 1; i < line.length; i++) {
      const b: Seg = { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: road.name };
      for (const a of laneSegs) {
        if (Math.max(a.ax, a.bx) < Math.min(b.ax, b.bx) - 1 || Math.min(a.ax, a.bx) > Math.max(b.ax, b.bx) + 1
          || Math.max(a.az, a.bz) < Math.min(b.az, b.bz) - 1 || Math.min(a.az, a.bz) > Math.max(b.az, b.bz) + 1) continue;
        const d1x = a.bx - a.ax, d1z = a.bz - a.az;
        const d2x = b.bx - b.ax, d2z = b.bz - b.az;
        const den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((b.ax - a.ax) * d2z - (b.az - a.az) * d2x) / den;
        const u = ((b.ax - a.ax) * d1z - (b.az - a.az) * d1x) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        addJunction(a.ax + d1x * t, a.az + d1z * t, b.name ? [b.name] : []);
      }
    }
  }

  // --- Building plots --------------------------------------------
  // Residential buildings whose centroid sits in the block band
  // and on the block's side of every boundary, clear of the
  // boundary lines themselves (earlier areas own the frontages
  // there), with a detached-plot signal: the footprint bbox
  // expanded by the wall margin must not touch another
  // building's bbox (attached bazaar-style rows never get plot
  // walls). Deterministic by building id.
  //
  // groundDetails.ts already walls ~35% of houses everywhere
  // (its per-building hash gate: rng(hash ^ 0x77c3d9)() ≤ 0.35,
  // ring offset ~1.5 m). MAH-013 plot walls COMPLEMENT that
  // gate — only houses groundDetails skips are eligible — so
  // no house ever gets two concentric compound walls. (If
  // groundDetails' shared wall cap stops its loop early, a
  // hash-in house late in the data simply stays wall-less;
  // duplication is impossible either way.)
  const sideOk = (x: number, z: number): boolean => {
    if (which === 'west') {
      return westOfLines(x, z, boundaries.west) && southOfLines(x, z, boundaries.north)
        && distToLines(x, z, boundaries.west) >= PLOT_BOUNDARY_CLEARANCE
        && distToLines(x, z, boundaries.north) >= PLOT_BOUNDARY_CLEARANCE;
    }
    return !westOfLines(x, z, boundaries.west) && southOfLines(x, z, boundaries.south)
      && (!boundaries.east.length || westOfLines(x, z, boundaries.east))
      && distToLines(x, z, boundaries.west) >= PLOT_BOUNDARY_CLEARANCE
      && distToLines(x, z, boundaries.south) >= PLOT_BOUNDARY_CLEARANCE;
  };
  const WALL_MARGIN = 3.5;
  const qualifying: PlotAnchor[] = [];
  const sorted = data.buildings
    .map((b, i) => ({ b, bb: allBboxes[i], i }))
    .sort((a, c) => (a.b.id < c.b.id ? -1 : 1));
  for (const { b, bb, i } of sorted) {
    if (b.isPart || !HOUSE_KINDS.has(b.kind) || bb.ring.length < 3 || bb.ring.length > 14) continue;
    if (b.height > 15 || b.minHeight > 0.5) continue; // mirror groundDetails' house gates
    if (rng(hashString(b.id) ^ 0x77c3d9)() <= 0.35) continue; // groundDetails walls this one
    let px = 0, pz = 0;
    for (const [x, z] of bb.ring) { px += x; pz += z; }
    px /= bb.ring.length; pz /= bb.ring.length;
    if (distToLines(px, pz, lines) > RESIDENTIAL_BLOCK_HALF_WIDTH) continue;
    if (!sideOk(px, pz)) continue;
    // Detached signal: expanded bbox touches no other building.
    if (boxIndex.overlaps(bb.minX - WALL_MARGIN, bb.maxX + WALL_MARGIN, bb.minZ - WALL_MARGIN, bb.maxZ + WALL_MARGIN, i)) continue;
    qualifying.push({ ring: bb.ring, cx: px, cz: pz, height: b.height, roof: b.roof, seed: hashString(b.id) });
  }
  // Stride-sample to the cap so treated plots spread across the
  // block instead of clustering at one end of the id order.
  const plots: PlotAnchor[] = [];
  if (qualifying.length <= MAX_PLOTS_PER_BLOCK) {
    plots.push(...qualifying);
  } else {
    const step = qualifying.length / MAX_PLOTS_PER_BLOCK;
    for (let i = 0; i < MAX_PLOTS_PER_BLOCK; i++) plots.push(qualifying[Math.floor(i * step)]);
  }

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const line of lines) for (const [x, z] of line) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const hw = RESIDENTIAL_BLOCK_HALF_WIDTH;
  return {
    lines,
    widths: lanes.map((l) => l.width),
    names: lanes.map((l) => l.name),
    halfWidth: hw,
    lengthM,
    junctions,
    centre,
    bbox: { minX: minX - hw, maxX: maxX + hw, minZ: minZ - hw, maxZ: maxZ + hw },
    plots,
  };
}

/** Grass/field areas in the west block (vacant plots), largest first. */
function vacantAreasWest(data: CityData, proj: LocalProjection, west: BlockZone | null, boundaries: BoundaryLines): VacantArea[] {
  if (!west) return [];
  const out: VacantArea[] = [];
  for (const a of data.areas) {
    if (a.kind !== 'grass' && a.kind !== 'field') continue;
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    let twice = 0, cx = 0, cz = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      twice += x1 * z2 - x2 * z1;
      cx += x1; cz += z1;
      minX = Math.min(minX, x1); maxX = Math.max(maxX, x1);
      minZ = Math.min(minZ, z1); maxZ = Math.max(maxZ, z1);
    }
    const areaM2 = Math.abs(twice) / 2;
    if (areaM2 < VACANT_MIN_AREA) continue;
    cx /= ring.length; cz /= ring.length;
    if (!westOfLines(cx, cz, boundaries.west) || !southOfLines(cx, cz, boundaries.north)) continue;
    if (distToLines(cx, cz, west.lines) > RESIDENTIAL_BLOCK_HALF_WIDTH) continue;
    out.push({ cx, cz, areaM2, w: maxX - minX, d: maxZ - minZ, kind: a.kind });
  }
  return out.sort((a, b) => b.areaM2 - a.areaM2);
}

/** Yaw whose local +z (sin yaw, cos yaw) points along (dx, dz). */
function yawToward(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/**
 * The unfinished-frame spot: a construction-tagged building
 * in the west block when the data carries one; else the
 * largest vacant area's centroid (existence verified in
 * satellite — one bare concrete frame in the west block;
 * exact location NOT invented, so the spot is data-derived
 * and flagged parametric). Null without either.
 */
function constructionSpot(data: CityData, proj: LocalProjection, west: BlockZone | null, vacant: VacantArea[]): ResidentialBlockZone['construction'] {
  if (!west) return null;
  for (const b of data.buildings) {
    if (b.kind !== 'construction' && b.tags?.['building'] !== 'construction') continue;
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    let cx = 0, cz = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      cx += x; cz += z;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    cx /= ring.length; cz /= ring.length;
    if (distToLines(cx, cz, west.lines) > RESIDENTIAL_BLOCK_HALF_WIDTH) continue;
    return { x: cx, z: cz, w: Math.max(6, maxX - minX), d: Math.max(6, maxZ - minZ), yaw: 0 };
  }
  const v = vacant[0];
  if (!v) return null;
  return { x: v.cx, z: v.cz, w: Math.min(16, Math.max(8, v.w * 0.4)), d: Math.min(12, Math.max(7, v.d * 0.4)), yaw: 0 };
}

/**
 * Derive the MAH-013 zone: both blocks (each gated
 * independently), the boundary lines, corner shops, vacant
 * west areas and the construction spot. Returns null when
 * neither block derives.
 */
export function residentialBlockZone(data: CityData, proj: LocalProjection, anchors: ResidentialBlockAnchors): ResidentialBlockZone | null {
  // Footprint bboxes are shared by both blocks; the index answers the
  // detached-plot test locally instead of scanning every building.
  const allBboxes = data.buildings.map((b) => {
    const ring = b.polygon[0]?.map((p) => proj.project(p)) ?? [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    return { ring, minX, maxX, minZ, maxZ };
  });
  const boxIndex = new BuildingBoxIndex(allBboxes);
  const west = blockZone(data, proj, anchors.west, 'west', anchors.boundaries, allBboxes, boxIndex);
  const south = blockZone(data, proj, anchors.south, 'south', anchors.boundaries, allBboxes, boxIndex);
  if (!west && !south) return null;
  const vacantWest = vacantAreasWest(data, proj, west, anchors.boundaries);
  return {
    west, south,
    boundaries: anchors.boundaries,
    shops: anchors.shops,
    vacantWest,
    construction: constructionSpot(data, proj, west, vacantWest),
  };
}

/** Shortest distance from (x, z) to one block's lanes (Infinity without it). */
export function blockDistance(x: number, z: number, block: BlockZone | null): number {
  if (!block) return Infinity;
  if (x < block.bbox.minX || x > block.bbox.maxX || z < block.bbox.minZ || z > block.bbox.maxZ) return Infinity;
  return distToLines(x, z, block.lines);
}

/** Shortest distance from (x, z) to either block's lanes (Infinity without a zone). */
export function residentialBlockDistance(x: number, z: number, zone: ResidentialBlockZone | null): number {
  if (!zone) return Infinity;
  return Math.min(blockDistance(x, z, zone.west), blockDistance(x, z, zone.south));
}

/** True when (x, z) lies in the west block (lane band + boundary side tests). */
export function inWestBlock(x: number, z: number, zone: ResidentialBlockZone | null): boolean {
  if (!zone?.west) return false;
  return blockDistance(x, z, zone.west) <= RESIDENTIAL_BLOCK_HALF_WIDTH
    && westOfLines(x, z, zone.boundaries.west)
    && southOfLines(x, z, zone.boundaries.north);
}

/** True when (x, z) lies in the south block (lane band + boundary side tests). */
export function inSouthBlock(x: number, z: number, zone: ResidentialBlockZone | null): boolean {
  if (!zone?.south) return false;
  return blockDistance(x, z, zone.south) <= RESIDENTIAL_BLOCK_HALF_WIDTH
    && !westOfLines(x, z, zone.boundaries.west)
    && southOfLines(x, z, zone.boundaries.south)
    && (!zone.boundaries.east.length || westOfLines(x, z, zone.boundaries.east));
}

/** True when (x, z) lies in either residential block. */
export function inResidentialBlocks(x: number, z: number, zone: ResidentialBlockZone | null): boolean {
  return inWestBlock(x, z, zone) || inSouthBlock(x, z, zone);
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface ResidentialIdlerSpot { at: XZ; face: XZ }
export interface WallSeg { x: number; z: number; len: number; yaw: number }

export interface ResidentialBlockLayout {
  /** Compound walls around detached plots (verified character:
   *  concrete/brick walls; rectangle in the footprint's
   *  dominant-axis frame, parametric margin). */
  plotWalls: WallSeg[];
  /** Metal gates in the lane-facing wall run (verified character). */
  plotGates: { x: number; z: number; yaw: number }[];
  /** Rooftop water tanks on flat-roof plots (verified in 19z
   *  satellite; y = data building height, heuristic). */
  waterTanks: { x: number; z: number; y: number }[];
  /** Corner-shop frontages on main-road edges (verified shops
   *  only there; generic treatment, no lettering). */
  cornerShops: { x: number; z: number; yaw: number }[];
  /** One unfinished concrete frame (verified existence in the
   *  west block; spot data-derived, form parametric). */
  unfinishedFrame: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** Vacant-plot dirt patches in the west block (verified
   *  vacant/dirt plots; placed only on data grass/field areas). */
  vacantPlots: { x: number; z: number; w: number; d: number; yaw: number }[];
  idlerSpots: ResidentialIdlerSpot[];
}

/** Nearest point on a block's lanes, with the lane direction. */
function nearestOnBlock(block: BlockZone, px: number, pz: number): { x: number; z: number; d: number; dir: XZ } {
  let best = { x: px, z: pz, d: Infinity, dir: [1, 0] as XZ };
  for (const line of block.lines) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const n = nearestOnSeg(px, pz, ax, az, bx, bz);
      if (n.d < best.d) {
        const dl = Math.hypot(bx - ax, bz - az) || 1;
        best = { x: n.x, z: n.z, d: n.d, dir: [(bx - ax) / dl, (bz - az) / dl] };
      }
    }
  }
  return best;
}

/**
 * MAH-013 layout, parametric on the derived zone. Positions
 * follow the verified relative arrangement (see the module
 * header); every placement the imagery cannot pin exactly
 * is flagged estimated in the reference. Plot walls follow
 * each footprint's dominant-axis frame with a parametric
 * margin; gates face the nearest lane; tanks sit only on
 * flat-roof plots; corner shops only at main-road-edge
 * anchors; the unfinished frame only at its data-derived
 * spot; vacant patches only on data grass/field areas.
 * Idler spots are deterministic so the geometry
 * (poiDetails) and the people (people.ts) agree.
 */
export function residentialBlockLayout(zone: ResidentialBlockZone): ResidentialBlockLayout {
  const plotWalls: WallSeg[] = [];
  const plotGates: ResidentialBlockLayout['plotGates'] = [];
  const waterTanks: ResidentialBlockLayout['waterTanks'] = [];
  const idlerSpots: ResidentialIdlerSpot[] = [];

  for (const block of [zone.west, zone.south]) {
    if (!block) continue;
    for (const plot of block.plots) {
      // Dominant-axis frame from the footprint's longest edge.
      let ux = 1, uz = 0, bestLen = -1;
      for (let i = 0; i < plot.ring.length; i++) {
        const a = plot.ring[i];
        const b = plot.ring[(i + 1) % plot.ring.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len > bestLen) { bestLen = len; ux = (b[0] - a[0]) / (len || 1); uz = (b[1] - a[1]) / (len || 1); }
      }
      const nx = -uz, nz = ux;
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const [x, z] of plot.ring) {
        const du = (x - plot.cx) * ux + (z - plot.cz) * uz;
        const dv = (x - plot.cx) * nx + (z - plot.cz) * nz;
        minU = Math.min(minU, du); maxU = Math.max(maxU, du);
        minV = Math.min(minV, dv); maxV = Math.max(maxV, dv);
      }
      const M = 3.5; // parametric plot margin (walls/gates verified character)
      const u0 = minU - M, u1 = maxU + M, v0 = minV - M, v1 = maxV + M;
      const at = (a: number, b: number): XZ => [plot.cx + ux * a + nx * b, plot.cz + uz * a + nz * b];
      const yawU = Math.atan2(-uz, ux); // wall runs along u
      const yawV = yawU + Math.PI / 2; // wall runs along v
      // Gate side = the side facing the nearest lane.
      const near = nearestOnBlock(block, plot.cx, plot.cz);
      const laneU = (near.x - plot.cx) * ux + (near.z - plot.cz) * uz;
      const laneV = (near.x - plot.cx) * nx + (near.z - plot.cz) * nz;
      const gateOnV = Math.abs(laneV) >= Math.abs(laneU); // gate on a v-side run (front/back)
      const gateSide = gateOnV ? (laneV >= 0 ? v1 : v0) : (laneU >= 0 ? u1 : u0);
      const GATE_HALF = 1.5;
      const run = (a: number, b: number, len: number, yaw: number) => {
        if (len < 1) return;
        const [x, z] = at(a, b);
        plotWalls.push({ x, z, len, yaw });
      };
      // Back/front runs (along u at v0/v1) and side runs (along v at u0/u1);
      // the gate run is split around the gate gap.
      for (const vSide of [v0, v1]) {
        if (gateOnV && vSide === gateSide) {
          const mid = (u0 + u1) / 2;
          run((u0 + mid - GATE_HALF) / 2, vSide, mid - GATE_HALF - u0, yawU);
          run((mid + GATE_HALF + u1) / 2, vSide, u1 - mid - GATE_HALF, yawU);
          const [gx, gz] = at(mid, vSide);
          plotGates.push({ x: gx, z: gz, yaw: yawU });
        } else {
          run((u0 + u1) / 2, vSide, u1 - u0, yawU);
        }
      }
      for (const uSide of [u0, u1]) {
        if (!gateOnV && uSide === gateSide) {
          const mid = (v0 + v1) / 2;
          run(uSide, (v0 + mid - GATE_HALF) / 2, mid - GATE_HALF - v0, yawV);
          run(uSide, (mid + GATE_HALF + v1) / 2, v1 - mid - GATE_HALF, yawV);
          const [gx, gz] = at(uSide, mid);
          plotGates.push({ x: gx, z: gz, yaw: yawV });
        } else {
          run(uSide, (v0 + v1) / 2, v1 - v0, yawV);
        }
      }
      // Rooftop tank: flat roofs only, deterministic ~2/3 of plots.
      if (plot.roof === 'flat' && plot.seed % 3 !== 0 && waterTanks.length < MAX_ROOFTOP_TANKS) {
        const [tx, tz] = at((minU + maxU) / 2 + (maxU - minU) * 0.25, (minV + maxV) / 2 + (maxV - minV) * 0.25);
        waterTanks.push({ x: tx, z: tz, y: plot.height });
      }
    }
  }

  // Corner shops at main-road-edge anchors, facing the nearest
  // boundary/corridor road.
  const cornerShops: ResidentialBlockLayout['cornerShops'] = [];
  const mainLines = [...zone.boundaries.west, ...zone.boundaries.north, ...zone.boundaries.south, ...zone.boundaries.east];
  for (const shop of zone.shops) {
    const n = nearestOnLines(shop.at[0], shop.at[1], mainLines);
    const yaw = n ? yawToward(n.x - shop.at[0], n.z - shop.at[1]) : 0;
    cornerShops.push({ x: shop.at[0], z: shop.at[1], yaw });
  }

  const vacantPlots = zone.vacantWest.slice(0, MAX_VACANT_PLOTS).map((v) => ({
    x: v.cx, z: v.cz,
    w: Math.min(30, Math.max(8, v.w * 0.6)),
    d: Math.min(24, Math.max(7, v.d * 0.6)),
    yaw: 0,
  }));

  // Idlers (ordinary everyday activity only): a west lane
  // corner, a south lane corner, and a corner-shop front —
  // falling back to plot gates / lane midpoints.
  const cornerSpot = (block: BlockZone | null): ResidentialIdlerSpot | null => {
    if (!block) return null;
    const j = block.junctions.find((jj) => jj.names.length > 0) ?? block.junctions[0];
    if (j) {
      const near = nearestOnBlock(block, j.at[0], j.at[1]);
      const nn: XZ = [-near.dir[1], near.dir[0]];
      const off = 3.2;
      return { at: [j.at[0] + nn[0] * off, j.at[1] + nn[1] * off], face: [j.at[0], j.at[1]] };
    }
    const mid = block.lines[0]?.[Math.floor((block.lines[0]?.length ?? 1) / 2)];
    if (mid) return { at: [mid[0] + 2, mid[1] + 2], face: [mid[0], mid[1]] };
    return null;
  };
  const westSpot = cornerSpot(zone.west);
  if (westSpot) idlerSpots.push(westSpot);
  const southSpot = cornerSpot(zone.south);
  if (southSpot) idlerSpots.push(southSpot);
  if (cornerShops.length) {
    const s = cornerShops[0];
    idlerSpots.push({ at: [s.x, s.z], face: [s.x + Math.sin(s.yaw) * 5, s.z + Math.cos(s.yaw) * 5] });
  } else if (plotGates.length) {
    const g = plotGates[0];
    idlerSpots.push({ at: [g.x, g.z], face: [g.x + Math.sin(g.yaw) * 5, g.z + Math.cos(g.yaw) * 5] });
  }
  if (idlerSpots.length < 3 && zone.west) {
    const spot = cornerSpot(zone.west);
    if (spot) idlerSpots.push({ at: [spot.at[0] + 4, spot.at[1] + 3], face: spot.face });
  }

  return {
    plotWalls,
    plotGates,
    waterTanks,
    cornerShops,
    unfinishedFrame: zone.construction,
    vacantPlots,
    idlerSpots: idlerSpots.slice(0, 3),
  };
}
