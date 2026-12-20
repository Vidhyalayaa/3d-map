import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-010 — Airport Road and Adjoining Built-Up Area
 * (see docs/areas/MAH-010-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-010-verification-notes.md)
 * identified the urban Airport Road segment of Mahendranagar:
 * Madann Chowk (28.967465, 80.179715) east to the Hospital
 * Link crossroads (28.966955, 80.185129), ~0.53 km by road —
 * the bazaar's northern edge. Width ESTIMATED 14–18 m (±3 m),
 * NO median, paved asphalt throughout, B/W striped kerb +
 * narrow concrete footpath (~2–3 m) on the south side,
 * kerbside parking both sides, concrete utility poles both
 * sides with dense wire bundles (transformers at Madann +
 * Street-1), tall streetlights (spacing estimated 30–40 m).
 * Junctions (W→E): Madann Chowk (MAH-007), Street-4 T,
 * Galli No. 3 T, City Hall Road / Street-2 staggered 4-way,
 * Street-1 at the Governments Parking cobbled forecourt
 * (north side), Hospital Link full 4-way with zebras on all
 * arms and a small centre marker (OSM: Dasharath Chand
 * Chowk). South frontage Madann→Street-1 = continuous bazaar
 * shops ONE block deep to Bhanu Path (MAH-002 territory);
 * north = first-row shops (jewellers' row / Gold Street),
 * Khanepani compound, Vegetable Market set back ~100 m;
 * Street-1→Hospital Link breaks into institutional/scattered
 * frontage (Municipality forecourt field S — MAH-004;
 * Nepal Telecom, warehouse, wooded Court compound N —
 * MAH-005). NO airport buildings anywhere in the segment —
 * none are modelled (KJS Inn / Hotel Laxmi are on NH01,
 * ~450 m north, NOT on Airport Rd; Rara Hotel is the only
 * hotel observed fronting the segment).
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The road is name-classified (एअरपोर्ट सडक /
 * Airport Road) among non-path/service roads — the bundled
 * snapshot carries it as residential-class segments west of
 * Madann Chowk (the east arm to Hospital Link is unnamed in
 * the snapshot and is NOT grabbed by continuity — no unnamed
 * fallback is invented; the full named segment derives in
 * the streamed world, OSM way 240345730). Junctions are
 * derived from the road graph (shared vertices of degree
 * ≥ 3 + geometric crossings); crossing road names come from
 * the data, never invented.
 *
 * Boundary ownership: MAH-007 owns Madann Chowk (junction
 * apron/island — MAH-010 yields); MAH-001/002 own the bazaar
 * grid south of Bhanu Path (MAH-010 takes the road corridor
 * + frontage treatment only, yielding to the lanes masks);
 * MAH-004 owns the Municipality compound + Multipurpose
 * Building; MAH-005 owns the District Admin / Court compound
 * north; MAH-006 owns Mahendra Statue Park (south of Airport
 * Rd at Bhanu Path — not remodelled). Every MAH-010 system
 * yields to all earlier zone masks — see the wiring in
 * traffic.ts / streetDetails.ts / people.ts / landscape.ts /
 * powerDetails.ts. MAH-001–009 geometry and counts are
 * untouched.
 */

export interface AirportRoadAnchors {
  /** Projected polylines of the Airport-named roads. */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data (parallel to `lines`). */
  names: string[];
  /** Road classes from the data (parallel to `lines`). */
  classes: string[];
}

const NO_ANCHORS: AirportRoadAnchors = { lines: [], widths: [], names: [], classes: [] };

/**
 * Airport Road name pattern. Matches "Airport Road",
 * "एअरपोर्ट सडक" — the same pattern marketLanes.ts uses for
 * the grid's north edge. Applied to roads only (a POI named
 * Airport can never anchor the corridor).
 */
const AIRPORT_NAME = /airport|एअरपोर्ट/i;

/** Corridor half-width for the density systems (carriageway +
 *  kerbside parking + frontage: the south bazaar block runs
 *  ~40–50 m to Bhanu Path; the north first-row shops +
 *  compounds sit within ~50 m — 50 m band). */
export const AIRPORT_ROAD_HALF_WIDTH = 50;
/** A named stub shorter than this is not the corridor. */
const AIRPORT_MIN_LENGTH = 200;
/** Junction list cap (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;

/**
 * Classify the Airport Road anchor roads from the dataset:
 * non-path/service roads whose name matches the Airport
 * pattern. No fallback to unnamed continuations — without
 * an Airport-named road there is no anchor (nothing
 * invented).
 */
export function airportRoadAnchors(data: CityData, proj: LocalProjection): AirportRoadAnchors {
  const lines: XZ[][] = [];
  const widths: number[] = [];
  const names: string[] = [];
  const classes: string[] = [];
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !r.name || !AIRPORT_NAME.test(r.name)) continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    lines.push(line);
    widths.push(r.width);
    names.push(r.name);
    classes.push(r.cls);
  }
  if (!lines.length) return NO_ANCHORS;
  return { lines, widths, names, classes };
}

export interface AirportRoadJunction {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
}

export interface AirportRoadZone {
  /** Airport Road polylines (projected). */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data. */
  names: string[];
  /** Road classes from the data. */
  classes: string[];
  /** Corridor half-width for predicates. */
  halfWidth: number;
  /** Widest data width among the anchor roads. */
  roadWidth: number;
  /** Total anchor-road length in the dataset (metres). */
  lengthM: number;
  /** Junctions derived from the road graph (data names). */
  junctions: AirportRoadJunction[];
  /** Polyline centroid (all vertices). */
  centre: XZ;
  /** Overall road direction, east-normalised (ux >= 0). */
  dir: XZ;
  /** Corridor bounding box (cheap predicate prefilter). */
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string; cls: string; width: number }

/** Nearest point on a segment to (px, pz), with the along-segment parameter. */
function nearestOnSeg(px: number, pz: number, s: Seg): { x: number; z: number; d: number; t: number } {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / (dx * dx + dz * dz || 1)));
  const x = s.ax + dx * t, z = s.az + dz * t;
  return { x, z, d: Math.hypot(px - x, pz - z), t };
}

function lineLength(line: XZ[]): number {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
}

/**
 * Derive the MAH-010 zone from the anchors: the Airport
 * Road polylines, the corridor band, and the junctions
 * where other roads meet it (shared vertices of degree
 * ≥ 3 — endpoint counting as in streetDetails — plus
 * geometric segment crossings for datasets without shared
 * vertices, e.g. the demo grid). Crossing names come from
 * the data. Sanity gate: total length ≥ 200 m. Returns
 * null without anchors.
 */
export function airportRoadZone(data: CityData, proj: LocalProjection, anchors: AirportRoadAnchors): AirportRoadZone | null {
  if (!anchors.lines.length) return null;
  const lines = anchors.lines;
  let lengthM = 0;
  let cx = 0, cz = 0, nv = 0;
  let longest: XZ[] = lines[0];
  for (const line of lines) {
    lengthM += lineLength(line);
    if (lineLength(line) > lineLength(longest)) longest = line;
    for (const [x, z] of line) { cx += x; cz += z; nv++; }
  }
  if (lengthM < AIRPORT_MIN_LENGTH) return null;
  const centre: XZ = [cx / nv, cz / nv];
  // Overall direction from the longest line's endpoints, east-normalised.
  let ux = longest[longest.length - 1][0] - longest[0][0];
  let uz = longest[longest.length - 1][1] - longest[0][1];
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul; uz /= ul;
  if (ux < 0) { ux = -ux; uz = -uz; }
  const dir: XZ = [ux, uz];

  // --- Junctions -------------------------------------------------
  // Vertex degree over ALL roads (0.5 m rounding, endpoint 1 /
  // mid-path 2 — the streetDetails rule) + names per vertex.
  const degree = new Map<string, number>();
  const vertexNames = new Map<string, Set<string>>();
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const isAnchorRoad = (r: CityData['roads'][number]) =>
    r.name !== undefined && AIRPORT_NAME.test(r.name) && r.cls !== 'path' && r.cls !== 'service';
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    const isAirport = isAnchorRoad(r);
    line.forEach(([x, z], i) => {
      const k = key(x, z);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === line.length - 1 ? 1 : 2));
      // Crossing-road names at shared vertices (the Airport
      // Road's own name is never a junction name).
      if (r.name && !isAirport) {
        let s = vertexNames.get(k);
        if (!s) vertexNames.set(k, (s = new Set()));
        s.add(r.name);
      }
    });
  }
  const junctions: AirportRoadJunction[] = [];
  const addJunction = (x: number, z: number, names: string[]) => {
    for (const j of junctions) {
      if (Math.hypot(j.at[0] - x, j.at[1] - z) < 15) {
        for (const n of names) if (!j.names.includes(n)) j.names.push(n);
        return;
      }
    }
    if (junctions.length < MAX_JUNCTIONS) junctions.push({ at: [x, z], names: [...names] });
  };
  // Shared-vertex junctions on the anchor roads.
  for (const line of lines) {
    for (const [x, z] of line) {
      const k = key(x, z);
      if ((degree.get(k) ?? 0) >= 3) addJunction(x, z, [...(vertexNames.get(k) ?? [])]);
    }
  }
  // Geometric crossings (anchor segment × other-road segment).
  const arSegs: Seg[] = [];
  lines.forEach((line, li) => {
    for (let i = 1; i < line.length; i++) {
      arSegs.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: anchors.names[li], cls: anchors.classes[li], width: anchors.widths[li] });
    }
  });
  for (const r of data.roads) {
    if (isAnchorRoad(r)) continue; // the Airport Road itself
    const line = r.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      const b: Seg = { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: r.name, cls: r.cls, width: r.width };
      for (const a of arSegs) {
        // Cheap bbox reject.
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
  // Sort W→E along the overall direction (inventory order).
  junctions.sort((p, q) => (p.at[0] - centre[0]) * dir[0] + (p.at[1] - centre[1]) * dir[1]
    - ((q.at[0] - centre[0]) * dir[0] + (q.at[1] - centre[1]) * dir[1]));

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const line of lines) for (const [x, z] of line) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const hw = AIRPORT_ROAD_HALF_WIDTH;
  return {
    lines,
    widths: anchors.widths,
    names: anchors.names,
    classes: anchors.classes,
    halfWidth: hw,
    roadWidth: Math.max(...anchors.widths),
    lengthM,
    junctions,
    centre,
    dir,
    bbox: { minX: minX - hw, maxX: maxX + hw, minZ: minZ - hw, maxZ: maxZ + hw },
  };
}

/** Shortest distance from (x, z) to the Airport Road polylines (Infinity without a zone). */
export function airportRoadDistance(x: number, z: number, zone: AirportRoadZone | null): number {
  if (!zone) return Infinity;
  if (x < zone.bbox.minX || x > zone.bbox.maxX || z < zone.bbox.minZ || z > zone.bbox.maxZ) return Infinity;
  let best = Infinity;
  for (const line of zone.lines) {
    for (let i = 1; i < line.length; i++) {
      const d = nearestOnSeg(x, z, { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], cls: '', width: 0 }).d;
      if (d < best) best = d;
    }
  }
  return best;
}

/** True when (x, z) lies inside the Airport Road corridor band. */
export function inAirportRoad(x: number, z: number, zone: AirportRoadZone | null): boolean {
  return zone !== null && airportRoadDistance(x, z, zone) <= zone.halfWidth;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface AirportRoadIdlerSpot { at: XZ; face: XZ }

export interface AirportRoadLayout {
  /** Governments Parking cobbled forecourt, north side at
   *  the Street-1 junction (verified labelled parking with
   *  benches/trees; extent parametric). */
  forecourt: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** Small centre marker at the Hospital Link crossroads
   *  (verified small centre marker; form generic). */
  centreMarker: { x: number; z: number; yaw: number } | null;
  idlerSpots: AirportRoadIdlerSpot[];
}

const STREET1_NAME = /street(?:\s*number)?[-\s]*1(?![0-9])|सडक\s*१|सडक\s*1(?![0-9])/i;
const HOSPITAL_NAME = /hospital/i;

/** Nearest point on the zone's lines, with line index + arclength. */
function nearestOnLines(zone: AirportRoadZone, px: number, pz: number): { x: number; z: number; d: number; line: number; s: number; dir: XZ; width: number } {
  let best = { x: px, z: pz, d: Infinity, line: 0, s: 0, dir: [1, 0] as XZ, width: zone.roadWidth };
  zone.lines.forEach((line, li) => {
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const segLen = Math.hypot(bx - ax, bz - az);
      const n = nearestOnSeg(px, pz, { ax, az, bx, bz, cls: '', width: 0 });
      if (n.d < best.d) {
        const dl = segLen || 1;
        best = { x: n.x, z: n.z, d: n.d, line: li, s: acc + n.t * segLen, dir: [(bx - ax) / dl, (bz - az) / dl], width: zone.widths[li] };
      }
      acc += segLen;
    }
  });
  return best;
}

/** Point + direction at arclength `s` along a polyline (clamped). */
function pointAlong(line: XZ[], s: number): { x: number; z: number; dir: XZ } {
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (acc + segLen >= s || i === line.length - 1) {
      const t = segLen > 0 ? Math.max(0, Math.min(1, (s - acc) / segLen)) : 0;
      const dl = segLen || 1;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dir: [(bx - ax) / dl, (bz - az) / dl] };
    }
    acc += segLen;
  }
  const last = line[line.length - 1];
  return { x: last[0], z: last[1], dir: [1, 0] };
}

/** North-side normal of a road direction (toward map north, -z). */
function northNormal(dir: XZ): XZ {
  const n1: XZ = [-dir[1], dir[0]];
  const n2: XZ = [dir[1], -dir[0]];
  if (n1[1] < n2[1]) return n1;
  if (n2[1] < n1[1]) return n2;
  return n1[0] > n2[0] ? n1 : n2;
}

/** Yaw whose local +z (sin yaw, cos yaw) points along (dx, dz). */
function yawToward(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/**
 * MAH-010 corridor layout, parametric on the derived zone.
 * Positions follow the verified relative arrangement (see
 * the module header); every placement that the imagery
 * cannot pin exactly is flagged estimated in the reference.
 * Name-gated items (forecourt, centre marker) appear only
 * where the data carries the junction names — nothing is
 * invented. Idler spots are deterministic so the geometry
 * (poiDetails) and the people (people.ts) agree.
 */
export function airportRoadLayout(zone: AirportRoadZone): AirportRoadLayout {
  const idlerSpots: AirportRoadIdlerSpot[] = [];

  // Governments Parking forecourt: north side at the
  // Street-1 junction (verified labelled parking, cobbled
  // forecourt with benches/trees; extent parametric).
  let forecourt: AirportRoadLayout['forecourt'] = null;
  const street1J = zone.junctions.find((j) => j.names.some((n) => STREET1_NAME.test(n)));
  if (street1J) {
    const near = nearestOnLines(zone, street1J.at[0], street1J.at[1]);
    const nn = northNormal(near.dir);
    const d = 10;
    const off = near.width / 2 + d / 2 + 1;
    const fx = street1J.at[0] + nn[0] * off;
    const fz = street1J.at[1] + nn[1] * off;
    forecourt = { x: fx, z: fz, w: 20, d, yaw: Math.atan2(-near.dir[1], near.dir[0]) };
    idlerSpots.push({ at: [fx - nn[0] * 2, fz - nn[1] * 2], face: [street1J.at[0], street1J.at[1]] });
  }

  // Centre marker at the Hospital Link crossroads (verified
  // small centre marker + zebras on all arms; the zebras are
  // roads.ts' generic junction treatment — only the marker
  // post is new geometry).
  let centreMarker: AirportRoadLayout['centreMarker'] = null;
  const hospJ = zone.junctions.find((j) => j.names.some((n) => HOSPITAL_NAME.test(n)));
  if (hospJ) {
    const near = nearestOnLines(zone, hospJ.at[0], hospJ.at[1]);
    const nn = northNormal(near.dir);
    centreMarker = { x: hospJ.at[0], z: hospJ.at[1], yaw: yawToward(near.dir[0], near.dir[1]) };
    idlerSpots.push({ at: [hospJ.at[0] + nn[0] * (near.width / 2 + 2), hospJ.at[1] + nn[1] * (near.width / 2 + 2)], face: hospJ.at });
  }

  // Shopfront idler: mid-segment on the south side (the
  // continuous bazaar shopfronts Madann→Street-1 are
  // verified; the spot is parametric along the longest line).
  const longest = zone.lines.reduce((a, b) => (lineLength(a) > lineLength(b) ? a : b));
  const mid = pointAlong(longest, lineLength(longest) / 2);
  const nn = northNormal(mid.dir);
  const off = zone.roadWidth / 2 + 1.5;
  idlerSpots.push({ at: [mid.x - nn[0] * off, mid.z - nn[1] * off], face: [mid.x, mid.z] });

  return { forecourt, centreMarker, idlerSpots };
}
