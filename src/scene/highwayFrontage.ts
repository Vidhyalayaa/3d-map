import { pick, rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-009 — Mahendra Highway Commercial Frontage
 * (see docs/areas/MAH-009-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-009-verification-notes.md)
 * identified the core commercial frontage of NH01 (Mahendra
 * Rajmarg) through Mahendranagar: Madan Chowk canal bridge
 * (28.975246, 80.171375) → Baramdev Rd junction (~28.967976,
 * 80.193071), ~2.26 km of essentially straight NW–SE highway
 * north of the bazaar grid, carriageway 7.5–9.0 m (±1.5 m),
 * 2 lanes, white edge lines, worn centre line, NO median,
 * dirt/gravel shoulders 2–5 m (8–12 m parking aprons at
 * Campus–City Hall north and opposite the Bus Park), the
 * Mahakali Canal parallel 80–120 m north. Junctions (W→E):
 * Madan Chowk / canal bridge (skewed Y, white post-and-rail
 * parapet), Campus Rd (skewed cross; KJS Inn + Hotel Laxmi
 * north side opposite the Bus Park), City Hall Road (T),
 * Hospital Link (T; zebra across NH01; speed-limit 20 sign;
 * H-pole transformer NW corner), Baramdev Rd (skewed cross).
 * Hotel Opera Rd does NOT join NH01. Frontage is NOT
 * continuous: scattered workshops west, the most continuous
 * 3–4-storey mixed-use stretch Campus–Hospital Link north,
 * hotels + open plots east of Hospital Link. Two verified
 * petrol pumps (Seti Mahakali Oil Store — tall DARK metal
 * canopy; Bipin Oil Store — RUSTY corrugated canopy): the
 * earlier catalogue's "green canopy" is NOT VERIFIED and is
 * never modelled as fact (poiDetails builds the dark/rusty
 * variants inside this corridor). EV charging listings are
 * duplicated — physical count UNVERIFIED (poiDetails places
 * one charger per POI in the corridor, flagged). Verified
 * spillover: buses on the north dirt apron opposite the Bus
 * Park (MAH-003 already parks them — busStation.ts; MAH-009
 * adds only the apron ground, never duplicate buses),
 * auto-rickshaw stands Campus–City Hall north, and a formal
 * concrete bus shelter on the north shoulder east of
 * Baramdev.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The highway is name-classified among
 * motorway/primary/secondary roads (OSM `trunk` maps to
 * 'motorway' in this engine; NH01 is trunk/primary in OSM):
 * the name must match Mahendra (Latin, not "Mahendranagar")
 * or महेन्द्र (not महेन्द्रनगर). Without a Mahendra-named
 * highway road there is no anchor and the zone is null —
 * the bundled snapshot's bbox stops at 28.9676, south of
 * NH01 (~28.9705+), so the zone activates in the streamed
 * world (OSM NH01) and the demo city only. Junctions are
 * derived from the road graph (shared vertices of degree
 * ≥ 3 on the highway + geometric crossings); crossing road
 * names come from the data, never invented.
 *
 * Boundary ownership: MAH-003 owns the Bus Park block south
 * of NH01 west of Campus Rd (interface at the Campus Rd
 * south arm + Adarsh road; its spillover buses on the north
 * apron are NOT duplicated); MAH-004/005 own the City Hall /
 * District Admin blocks south via City Hall Rd (compound
 * wall is the interface); MAH-001/002 own the bazaar grid
 * further south (reached via the Campus / City Hall /
 * Hospital Link / Baramdev south arms; Adarsh road + Hotel
 * Opera Rd are the E–W seams). Madan Chowk (single-n, the
 * NH01 canal bridge) is this corridor's NW terminus —
 * distinct from Madann Chowk (MAH-007, bazaar); the two are
 * never conflated. Every MAH-009 system yields to the
 * earlier zones — see the wiring in traffic.ts /
 * streetDetails.ts / people.ts / landscape.ts /
 * powerDetails.ts. MAH-001–008 geometry and counts are
 * untouched.
 */

export interface HighwayAnchors {
  /** Projected polylines of the Mahendra-named highway roads. */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data (parallel to `lines`). */
  names: string[];
  /** Road classes from the data (parallel to `lines`). */
  classes: string[];
}

const NO_ANCHORS: HighwayAnchors = { lines: [], widths: [], names: [], classes: [] };

/**
 * Mahendra Highway name pattern. Matches "Mahendra Rajmarg",
 * "Mahendra Highway", "महेन्द्र राजमार्ग" — but NOT
 * "Mahendranagar …" / "महेन्द्रनगर …" (the city name is not
 * the highway). Applied to roads only (a POI named Mahendra
 * can never anchor the corridor).
 */
const HIGHWAY_NAME = /mahendra(?![a-z])|महेन्द्र(?!नगर)/i;

/** Road classes the highway can carry (OSM trunk → 'motorway' here). */
const HIGHWAY_CLASSES = new Set(['motorway', 'primary', 'secondary']);

/** Corridor half-width for the density systems (carriageway +
 *  shoulders + frontage plots; notes: N 15–35 m from the
 *  centreline, S built frontage first ~30 m — 60 m band). */
export const HIGHWAY_HALF_WIDTH = 60;
/** A named stub shorter than this is not the highway corridor. */
const HIGHWAY_MIN_LENGTH = 200;
/** Junction list cap (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;
/** Auto-rickshaw stand cap (verified stand, count estimated). */
export const MAX_HIGHWAY_TEMPUS = 4;

/**
 * Classify the Mahendra Highway anchor roads from the
 * dataset: motorway/primary/secondary roads whose name
 * matches the Mahendra pattern. No fallback to unnamed or
 * generically-named primary roads — without a Mahendra
 * name there is no anchor (nothing invented).
 */
export function highwayAnchors(data: CityData, proj: LocalProjection): HighwayAnchors {
  const lines: XZ[][] = [];
  const widths: number[] = [];
  const names: string[] = [];
  const classes: string[] = [];
  for (const r of data.roads) {
    if (!HIGHWAY_CLASSES.has(r.cls) || !r.name || !HIGHWAY_NAME.test(r.name)) continue;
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

export interface HighwayJunction {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
}

export interface HighwayZone {
  /** Highway polylines (projected). */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data. */
  names: string[];
  /** Corridor half-width for predicates. */
  halfWidth: number;
  /** Widest data width among the highway roads. */
  roadWidth: number;
  /** Total highway length in the dataset (metres). */
  lengthM: number;
  /** Junctions derived from the road graph (data names). */
  junctions: HighwayJunction[];
  /** Polyline centroid (all vertices). */
  centre: XZ;
  /** Overall highway direction, east-normalised (ux >= 0). */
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
 * Derive the MAH-009 zone from the anchors: the highway
 * polylines, the corridor band, and the junctions where
 * other roads meet the highway (shared vertices of degree
 * ≥ 3 — endpoint counting as in streetDetails — plus
 * geometric segment crossings for datasets without shared
 * vertices, e.g. the demo grid). Crossing names come from
 * the data. Sanity gate: total length ≥ 200 m. Returns
 * null without anchors.
 */
export function highwayZone(data: CityData, proj: LocalProjection, anchors: HighwayAnchors): HighwayZone | null {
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
  if (lengthM < HIGHWAY_MIN_LENGTH) return null;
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
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    const isHighway = r.name !== undefined && HIGHWAY_NAME.test(r.name) && HIGHWAY_CLASSES.has(r.cls);
    line.forEach(([x, z], i) => {
      const k = key(x, z);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === line.length - 1 ? 1 : 2));
      // Crossing-road names at shared vertices (the highway's
      // own name is never a junction name).
      if (r.name && !isHighway) {
        let s = vertexNames.get(k);
        if (!s) vertexNames.set(k, (s = new Set()));
        s.add(r.name);
      }
    });
  }
  const junctions: HighwayJunction[] = [];
  const addJunction = (x: number, z: number, names: string[]) => {
    for (const j of junctions) {
      if (Math.hypot(j.at[0] - x, j.at[1] - z) < 15) {
        for (const n of names) if (!j.names.includes(n)) j.names.push(n);
        return;
      }
    }
    if (junctions.length < MAX_JUNCTIONS) junctions.push({ at: [x, z], names: [...names] });
  };
  // Shared-vertex junctions on the highway.
  for (const line of lines) {
    for (const [x, z] of line) {
      const k = key(x, z);
      if ((degree.get(k) ?? 0) >= 3) addJunction(x, z, [...(vertexNames.get(k) ?? [])]);
    }
  }
  // Geometric crossings (highway segment × other-road segment).
  const hwSegs: Seg[] = [];
  lines.forEach((line, li) => {
    for (let i = 1; i < line.length; i++) {
      hwSegs.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: anchors.names[li], cls: anchors.classes[li], width: anchors.widths[li] });
    }
  });
  for (const r of data.roads) {
    if (r.name && HIGHWAY_NAME.test(r.name) && HIGHWAY_CLASSES.has(r.cls)) continue; // the highway itself
    const line = r.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      const b: Seg = { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: r.name, cls: r.cls, width: r.width };
      for (const a of hwSegs) {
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
  const hw = HIGHWAY_HALF_WIDTH;
  return {
    lines,
    widths: anchors.widths,
    names: anchors.names,
    halfWidth: hw,
    roadWidth: Math.max(...anchors.widths),
    lengthM,
    junctions,
    centre,
    dir,
    bbox: { minX: minX - hw, maxX: maxX + hw, minZ: minZ - hw, maxZ: maxZ + hw },
  };
}

/** Shortest distance from (x, z) to the highway polylines (Infinity without a zone). */
export function highwayDistance(x: number, z: number, zone: HighwayZone | null): number {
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

/** True when (x, z) lies inside the highway corridor band. */
export function inHighwayFrontage(x: number, z: number, zone: HighwayZone | null): boolean {
  return zone !== null && highwayDistance(x, z, zone) <= zone.halfWidth;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface HighwayTempu { x: number; z: number; yaw: number; color: string }
export interface HighwayIdlerSpot { at: XZ; face: XZ }

export interface HighwayLayout {
  /** Formal concrete bus shelter, north shoulder east of the
   *  easternmost junction (verified E of Baramdev; position estimated). */
  busShelter: { x: number; z: number; yaw: number } | null;
  /** Speed-limit sign at the Hospital Link junction (verified;
   *  plain board — numerals not lettered). */
  speedSign: { x: number; z: number; yaw: number } | null;
  /** Dirt parking apron opposite the Bus Park (verified;
   *  MAH-003's spillover buses already park here — ground only). */
  apron: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** Parked auto-rickshaws at the Campus–City Hall north stand
   *  (verified stand; count estimated). */
  tempus: HighwayTempu[];
  idlerSpots: HighwayIdlerSpot[];
}

const TEMPU_COLORS = ['#2e7d4f', '#c9a227', '#2b2f36', '#2e5f9e', '#b03a30'];
const CAMPUS_NAME = /campus/i;
const CITY_HALL_NAME = /city\s*hall/i;
const HOSPITAL_NAME = /hospital/i;

/** Nearest point on the zone's lines, with line index + arclength. */
function nearestOnLines(zone: HighwayZone, px: number, pz: number): { x: number; z: number; d: number; line: number; s: number; dir: XZ; width: number } {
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
 * MAH-009 corridor layout, parametric on the derived zone.
 * Positions follow the verified relative arrangement (see
 * the module header); every placement that the imagery
 * cannot pin exactly is flagged estimated in the reference.
 * The apron needs the Bus Park centre (busPark.ts) — without
 * one, no apron is invented. Idler spots are rng-free so
 * the geometry (poiDetails) and the people (people.ts)
 * agree. Deterministic per seed.
 */
export function highwayLayout(zone: HighwayZone, busParkCentre: XZ | null, seed: number): HighwayLayout {
  const r = rng(seed ^ 0x9009);
  const idlerSpots: HighwayIdlerSpot[] = [];

  // Formal bus shelter: 50 m east of the easternmost junction
  // along the highway, on the north shoulder (verified E of
  // Baramdev; exact chainage estimated).
  let busShelter: HighwayLayout['busShelter'] = null;
  if (zone.junctions.length) {
    const east = zone.junctions[zone.junctions.length - 1];
    const near = nearestOnLines(zone, east.at[0], east.at[1]);
    const line = zone.lines[near.line];
    const total = lineLength(line);
    // Advance toward the east (overall dir), whichever way the line runs.
    const step = (near.dir[0] * zone.dir[0] + near.dir[1] * zone.dir[1]) >= 0 ? 50 : -50;
    const s = Math.max(5, Math.min(total - 5, near.s + step));
    const p = pointAlong(line, s);
    const nn = northNormal(p.dir);
    const off = near.width / 2 + 2.2;
    const sx = p.x + nn[0] * off, sz = p.z + nn[1] * off;
    busShelter = { x: sx, z: sz, yaw: yawToward(-nn[0], -nn[1]) };
    idlerSpots.push({ at: [sx - nn[0] * 0.8, sz - nn[1] * 0.8], face: [p.x, p.z] });
  }

  // Speed-limit sign at the Hospital Link junction (verified:
  // speed-20 sign + zebra + H-pole transformer there; the
  // zebra is roads.ts' generic junction treatment and the
  // transformer powerDetails' junction rule — only the sign
  // post is new geometry, numerals not lettered).
  let speedSign: HighwayLayout['speedSign'] = null;
  const hospJ = zone.junctions.find((j) => j.names.some((n) => HOSPITAL_NAME.test(n)));
  if (hospJ) {
    const near = nearestOnLines(zone, hospJ.at[0], hospJ.at[1]);
    const nn = northNormal(near.dir);
    const off = near.width / 2 + 1.5;
    const sx = hospJ.at[0] + nn[0] * off - near.dir[0] * 8;
    const sz = hospJ.at[1] + nn[1] * off - near.dir[1] * 8;
    speedSign = { x: sx, z: sz, yaw: yawToward(hospJ.at[0] - sx, hospJ.at[1] - sz) };
    idlerSpots.push({ at: [hospJ.at[0] + nn[0] * (near.width / 2 + 2), hospJ.at[1] + nn[1] * (near.width / 2 + 2)], face: hospJ.at });
  }

  // Dirt apron opposite the Bus Park (verified north apron;
  // MAH-003's spillover buses already park on it — this is
  // the ground only, extent parametric).
  let apron: HighwayLayout['apron'] = null;
  if (busParkCentre) {
    const near = nearestOnLines(zone, busParkCentre[0], busParkCentre[1]);
    const nn = northNormal(near.dir);
    const side = (busParkCentre[0] - near.x) * nn[0] + (busParkCentre[1] - near.z) * nn[1] >= 0 ? 1 : -1;
    const off = near.width / 2 + 7;
    const ax = near.x - nn[0] * side * off;
    const az = near.z - nn[1] * side * off;
    apron = { x: ax, z: az, w: 60, d: 10, yaw: Math.atan2(-near.dir[1], near.dir[0]) };
    idlerSpots.push({ at: [ax, az], face: [near.x, near.z] });
  }

  // Auto-rickshaw stand between the Campus Rd and City Hall
  // Rd junctions, north side (verified stand; count and
  // exact spots estimated). Only when both junctions are
  // name-derived from the data.
  const tempus: HighwayTempu[] = [];
  const campusJ = zone.junctions.find((j) => j.names.some((n) => CAMPUS_NAME.test(n)));
  const cityHallJ = zone.junctions.find((j) => j.names.some((n) => CITY_HALL_NAME.test(n)));
  if (campusJ && cityHallJ) {
    const a = nearestOnLines(zone, campusJ.at[0], campusJ.at[1]);
    const b = nearestOnLines(zone, cityHallJ.at[0], cityHallJ.at[1]);
    if (a.line === b.line) {
      const line = zone.lines[a.line];
      const lo = Math.min(a.s, b.s) + 15;
      const hi = Math.max(a.s, b.s) - 15;
      if (hi > lo) {
        for (let i = 0; i < MAX_HIGHWAY_TEMPUS; i++) {
          const s = lo + ((i + 0.5) / MAX_HIGHWAY_TEMPUS) * (hi - lo) + (r() - 0.5) * 2;
          const p = pointAlong(line, s);
          const nn = northNormal(p.dir);
          const off = a.width / 2 + 3;
          tempus.push({
            x: p.x + nn[0] * off, z: p.z + nn[1] * off,
            yaw: Math.atan2(-p.dir[1], p.dir[0]) + Math.PI / 2 + (r() - 0.5) * 0.15,
            color: pick(r, TEMPU_COLORS),
          });
        }
      }
    }
  }

  return { busShelter, speedSign, apron, tempus, idlerSpots };
}
