import { hashString, rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import { airportRoadAnchors } from './airportRoad';
import {
  classifyBoundaryRoad,
  inWestBlock,
  isExcludedLaneName,
  isShopPoi,
  residentialBlockAnchors,
  residentialBlockZone,
  type ResidentialBlockZone,
} from './residentialBlocks';
import { classifyInstitution } from './universityRoad';

/**
 * MAH-014 — Western Frontage (Option B narrow scope)
 * (see docs/areas/MAH-014-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-014-verification-
 * notes.md) established plainly: there are NO distinct
 * western residential or commercial BLOCKS outside
 * MAH-013's west block. The only dense block fabric on
 * the west side is the Janaki Tol grid (MAH-013). West
 * of it: (i) a linear Airport Road ribbon, (ii) a sparse
 * Gobralya-18 diagonal frontage, (iii) dispersed rural
 * farmsteads in paddy fields (Kiran Tol / Harit Tole
 * fringe). The user delegated the scope choice; Option B
 * was chosen: MAH-014 = Gobralya-18 north frontage +
 * Airport Road north institutional strip ONLY. The rural
 * fringe stays as fields + base-layer data buildings
 * (context) — no rural-fringe module, no blocks invented
 * in fields.
 *
 * Scope (traced, not straight): N = Airport Rd north
 * building line / cricket-ground north edge (EST lat
 * 28.9690±0.001, excludes the NH01 corridor); E = Campus
 * Rd west edge (EST lng 80.1785±0.0005, excludes the
 * bazaar grid); S = Simsar Villa bend → Gobralya-18
 * centerline → Pusplal Chowk (28.9619197, 80.1781276) —
 * south of Simsar Villa the Gobralya-18 east frontage is
 * MAH-013; W = the ditch tree-line (Airport Rd EST
 * 80.1735 → Simsar Villa EST 80.1715) + the Airport Rd
 * west ribbon's west end (EST lng 80.164±0.001).
 *
 * OVERLAP RULE (critical, test-asserted): MAH-014 begins
 * WEST of the ditch tree-line (north segment) and WEST
 * of the Gobralya-18 centerline (south segment), and
 * NORTH of the Airport Rd centerline for the north
 * strip. The Janaki Tol grid, GWALLEK school, and all
 * lanes east of the ditch are MAH-013 — never classified
 * here, never duplicated (the Gobralya predicates carry
 * an explicit ¬inWestBlock exclusion and the wiring
 * yields to MAH-013 via skipEarlier014). MAH-013's
 * straight "EST lng 80.1730–80.1740" edge is superseded
 * by the traced tree-line — the boundary here derives
 * from data (waterway ditch lines, Gobralya-18 road
 * geometry, Airport Rd geometry), NO hardcoded
 * coordinates.
 *
 * Contents: W1 Airport Rd ribbon off-corridor parcels
 * (N frontage shops/houses, Ward 4; behind the N
 * frontage the Bajinath cricket ground, Covered Hall,
 * Shivshakti Garment workshop/warehouse, Baijnath
 * Engineering College, United Public Secondary School;
 * S frontage broken — Royal Futsal, Ace Public School,
 * Radio Rastriya FM, NAST, District Police Office) +
 * W2 Gobralya-18 north frontage (Ace Public School
 * compound, Yogendra Thakurathi Shopping mall single
 * blue-roof building, Simsar Villa hotel at the bend,
 * scattered detached houses; W side open paddy). The
 * Airport Rd carriageway + immediate frontage treatment
 * belongs to MAH-010 — MAH-014 takes off-corridor
 * parcels and the Gobralya frontage, never re-treats
 * the carriageway.
 *
 * Roads: Gobralya-18 (Google name; OSM unnamed
 * noname=yes, surface UNVERIFIED — never modelled as
 * definitively paved; data surface governs), Airport Rd
 * (paved EST 7–9 m ±1 m), Campus Rd (MAH-012). OSM
 * footprints are sparse W of Campus Rd and very sparse
 * W of Gobralya-18 — satellite shows more roofs than
 * OSM; footprint density is never used as a count.
 *
 * Building character: Airport ribbon attached+detached
 * mixed, flat concrete dominant + pitched metal;
 * storeys verified ONLY at the Kalpana Pharmacy photo
 * (2-storey unfinished frame + 1–2 storey houses) —
 * never generalised; shopfronts/shutters UNVERIFIED;
 * compound walls visible as plot boundaries, height/
 * material UNVERIFIED. The cricket ground is open oval
 * ground (no invented stands/structures beyond data).
 * Both western streams are tree-covered, water
 * UNVERIFIED — no stream water surface is modelled.
 * Ground furniture UNVERIFIED except the Ncell GSM
 * Tower (EST 28.963±0.001, 80.170±0.001) + the Airport
 * Rd curb photo. Wards: S of Airport Rd = Bhimdatta-18;
 * N = Bhimdatta-04; far W beyond the stream =
 * Bhimdatta-15 (outside scope). Names exactly as shown:
 * "Gobralya-18", "Gobralya-4" (N), "Kiran Tol", "Harit
 * Tole Rd", "Janaki Tol" — no other neighbourhood name
 * verified, none invented.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The two sub-zones are kept strictly
 * separate (test-asserted): (i) the Airport Rd north
 * strip (N of the Airport Rd centerline, off-corridor
 * parcels, W of the west boundary) and (ii) the
 * Gobralya-18 north frontage (the wedge between the
 * Gobralya diagonal and the ditch tree-line, N of the
 * Simsar Villa bend). The diagonal is name-classified
 * where the data carries the Google name; OSM carries
 * it unnamed (noname=yes), so a geometry fallback
 * chains NW–SE diagonal residential segments that touch
 * Airport Rd (west of the west boundary) and the west
 * boundary (Campus Rd) south of Airport Rd. The ditch
 * derives from data waterways west of the west boundary
 * + south of Airport Rd (absent in the bundled snapshot,
 * whose waterways are the eastern Salghadi stream —
 * recorded honestly). The Simsar Villa bend derives as
 * the diagonal↔ditch closest approach, else the
 * diagonal's maximum heading change. Without named
 * Airport Rd + west-boundary lines there is no zone —
 * nothing is invented. The bundled snapshot derives the
 * north strip only as a thin sliver (Airport Rd sits at
 * its north bbox edge; the Gobralya north segment lies
 * west of the bbox) — the full scope lives in the
 * streamed world + demo.
 *
 * Boundary ownership: MAH-013 owns the Janaki Tol grid +
 * south block; MAH-001 the bazaar; MAH-002 the market
 * lanes; MAH-012 the Campus/Science corridors + FWU;
 * MAH-010 the Airport Rd corridor treatment; MAH-007
 * Madann Chowk; MAH-006 the triangular park; the NH01
 * corridor is excluded. Every MAH-014 system yields to
 * all earlier zone masks — see the wiring in traffic.ts
 * / streetDetails.ts / people.ts / landscape.ts /
 * powerDetails.ts. MAH-001–013 geometry and counts are
 * untouched; Detail Round 1's facade systems govern the
 * buildings here like everywhere else.
 */

/** Western-frontage POI classes — verified places kept distinct. */
export type WfClass = 'simsar-villa' | 'ace-school' | 'school' | 'college' | 'shop' | 'tower' | 'temple' | 'other';

export interface WfAnchor {
  /** Projected POI position. */
  at: XZ;
  /** POI name from the data ('' when kind-only; never invented). */
  name: string;
  /** POI kind from the data. */
  kind: string;
  /** Name/kind classification (see WfClass). */
  cls: WfClass;
  /** Which sub-zone the anchor sits in. */
  zone: 'strip' | 'gobralya';
}

export interface WesternFrontageAnchors {
  /** Airport Rd polylines (named; MAH-010's road, reused as the strip's spine). */
  airport: XZ[][];
  /** West boundary lines (Sadak ५ / Campus Rd / University Road). */
  westBoundary: XZ[][];
  /** Gobralya-18 diagonal polylines (name or geometry; [] when absent). */
  gobralya: XZ[][];
  /** How the diagonal was found: 'name' | 'geometry' | null. */
  gobralyaSource: 'name' | 'geometry' | null;
  /** Ditch/stream tree-line polylines from data waterways ([] when absent). */
  ditch: XZ[][];
  /** Classified POI anchors inside the two sub-zones. */
  anchors: WfAnchor[];
}

const NO_ANCHORS: WesternFrontageAnchors = { airport: [], westBoundary: [], gobralya: [], gobralyaSource: null, ditch: [], anchors: [] };

/** Gobralya-18 name pattern (Google name; OSM carries the road unnamed). */
const GOBRALYA_NAME = /gobralya|गोबराल्या/i;
/** Simsar Villa POI pattern (the hotel at the bend). */
const SIMSAR_NAME = /simsar/i;
/** Ace POI pattern (Ace Public School — needs a school signal too). */
const ACE_NAME = /\bace\b/i;
const ACE_SCHOOL_SIGNAL = /school|academy|public|secondary|विद्यालय/i;
/** Tower/mast POI pattern (Ncell GSM Tower — data-gated only). */
const TOWER_NAME = /ncell|gsm|tower|mast/i;
const TOWER_KINDS = new Set(['tower', 'mast', 'communications_tower']);
/** Education POI kinds from the data pipelines. */
const EDU_KINDS = new Set(['school', 'college', 'university', 'kindergarten', 'education']);
/** Residential-ish building kinds (snapshot carries mostly 'yes'). */
const HOUSE_KINDS = new Set(['yes', 'house', 'residential', 'detached', 'semidetached_house', 'terrace', 'apartments', 'bungalow', '']);
/** Industrial/warehouse building kinds (workshop/warehouse frontage). */
const INDUSTRIAL_KINDS = new Set(['industrial', 'warehouse', 'factory', 'manufacture']);

/** North strip depth gate north of Airport Rd (strip to the cricket-ground north edge). */
export const NORTH_STRIP_DEPTH = 250;
/** Gobralya frontage band east of the diagonal (the wedge is ≤ ~300 m wide). */
export const GOBRALYA_HALF_WIDTH = 150;
/** A diagonal shorter than this is not Gobralya-18. */
const DIAGONAL_MIN_LENGTH = 200;
/** Shop anchors must front Airport Rd within this distance. */
const SHOP_MAX_DIST = 30;
/** POI anchors must sit within this of a sub-zone spine line. */
const ANCHOR_MAX_DIST = 150;
/** Junction list cap per sub-zone (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;
/** Commercial frontage treatment cap (poiDetails). */
export const MAX_WF_SHOPS = 12;
/** Institution frontage treatment cap (poiDetails). */
export const MAX_WF_INSTITUTIONS = 8;
/** Warehouse apron cap (poiDetails). */
export const MAX_WF_WAREHOUSES = 6;
/** Gobralya plot treatment cap (poiDetails). */
export const MAX_WF_PLOTS = 40;
/** Paddy patch cap (poiDetails). */
export const MAX_WF_PADDY = 6;
/** Minimum cricket-ground area (real ground is a large open oval). */
const CRICKET_MIN_AREA = 4000;
/** Minimum paddy area for the ground-variation treatment. */
const PADDY_MIN_AREA = 800;
/** Paddy patches must sit within this of the diagonal. */
const PADDY_MAX_DIST = 200;
/** Plots must sit at least this far inside the boundary lines. */
const PLOT_CLEARANCE = 10;

/** Which western-frontage class a POI belongs to (null = none). */
export function classifyWesternPoi(name: string, kind: string): WfClass | null {
  if (SIMSAR_NAME.test(name)) return 'simsar-villa';
  if (ACE_NAME.test(name) && (ACE_SCHOOL_SIGNAL.test(name) || EDU_KINDS.has(kind))) return 'ace-school';
  if (TOWER_KINDS.has(kind) || TOWER_NAME.test(name)) return 'tower';
  if (kind === 'place_of_worship') return 'temple';
  const edu = classifyInstitution(name, kind);
  if (edu === 'school' || edu === 'sunrise') return 'school';
  if (edu === 'college' || edu === 'university' || edu === 'science-campus' || edu === 'multiple-campus') return 'college';
  if (isShopPoi(name, kind)) return 'shop';
  return null;
}

/** True when a road name is Gobralya-18 (Google name; OSM unnamed). */
export function isGobralyaRoad(name: string | undefined): boolean {
  return !!name && GOBRALYA_NAME.test(name);
}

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

/** True when (x, z) lies west of the N–S lines (x < nearest point x). */
function westOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && x < n.x;
}

/** True when (x, z) lies east of the lines (x > nearest point x). */
function eastOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && x > n.x;
}

/** True when (x, z) lies south of the E–W lines (z > nearest point z; z+ = south). */
function southOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && z > n.z;
}

/** True when (x, z) lies north of the E–W lines (z < nearest point z). */
function northOfLines(x: number, z: number, lines: XZ[][]): boolean {
  const n = nearestOnLines(x, z, lines);
  return n !== null && z < n.z;
}

function lineLength(line: XZ[]): number {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
}

/** True when two segments touch (shared vertex within tolerance or crossing). */
function segsTouch(a: XZ[], b: XZ[]): boolean {
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const bKeys = new Set(b.map(([x, z]) => key(x, z)));
  for (const [x, z] of a) if (bKeys.has(key(x, z))) return true;
  // Geometric crossings (datasets without shared vertices).
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      const [ax, az] = a[i - 1], [bx, bz] = a[i], [cx, cz] = b[j - 1], [dx, dz] = b[j];
      if (Math.max(ax, bx) < Math.min(cx, dx) - 1 || Math.min(ax, bx) > Math.max(cx, dx) + 1
        || Math.max(az, bz) < Math.min(cz, dz) - 1 || Math.min(az, bz) > Math.max(cz, dz) + 1) continue;
      const d1x = bx - ax, d1z = bz - az, d2x = dx - cx, d2z = dz - cz;
      const den = d1x * d2z - d1z * d2x;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * d2z - (cz - az) * d2x) / den;
      const u = ((cx - ax) * d1z - (cz - az) * d1x) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
    }
  }
  return false;
}

/** Contact point of a polyline with the reference lines (nearest vertex or crossing), or null. */
function contactPoint(line: XZ[], refs: XZ[][]): XZ | null {
  let best: { p: XZ; d: number } | null = null;
  for (const [x, z] of line) {
    const d = distToLines(x, z, refs);
    if (!best || d < best.d) best = { p: [x, z], d };
  }
  if (best && best.d <= 5) return best.p;
  // Geometric crossing fallback (datasets without shared vertices).
  for (const ref of refs) {
    for (let i = 1; i < line.length; i++) {
      for (let j = 1; j < ref.length; j++) {
        const [ax, az] = line[i - 1], [bx, bz] = line[i], [cx, cz] = ref[j - 1], [dx, dz] = ref[j];
        if (Math.max(ax, bx) < Math.min(cx, dx) - 1 || Math.min(ax, bx) > Math.max(cx, dx) + 1
          || Math.max(az, bz) < Math.min(cz, dz) - 1 || Math.min(az, bz) > Math.max(cz, dz) + 1) continue;
        const d1x = bx - ax, d1z = bz - az, d2x = dx - cx, d2z = dz - cz;
        const den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((cx - ax) * d2z - (cz - az) * d2x) / den;
        const u = ((cx - ax) * d1z - (cz - az) * d1x) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [ax + d1x * t, az + d1z * t];
      }
    }
  }
  return null;
}

/**
 * Geometry fallback for Gobralya-18 (OSM carries it
 * unnamed): NW–SE diagonal residential/tertiary segments
 * (end-to-end vector with both components substantial and
 * same-signed — orthogonal Janaki grid lanes never
 * qualify) chained into components; the component that
 * touches Airport Rd at a point WEST of the west
 * boundary AND touches the west boundary (Campus Rd)
 * south of Airport Rd, longest such component, is the
 * diagonal. Returns [] when no such component exists.
 */
function gobralyaByGeometry(data: CityData, proj: LocalProjection, airport: XZ[][], westBoundary: XZ[][]): XZ[][] {
  interface Cand { line: XZ[]; len: number }
  const cands: Cand[] = [];
  for (const r of data.roads) {
    if (r.cls !== 'residential' && r.cls !== 'tertiary') continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    const [ax, az] = line[0];
    const [bx, bz] = line[line.length - 1];
    const dx = bx - ax, dz = bz - az;
    const len = lineLength(line);
    if (len < 30) continue;
    // NW–SE diagonal: dx and dz same-signed, both substantial.
    if (dx * dz <= 0) continue;
    if (Math.abs(dx) < 0.15 * len || Math.abs(dz) < 0.15 * len) continue;
    // Never an earlier area's road (numbered lanes, corridors…).
    let cx = 0, cz = 0;
    for (const [x, z] of line) { cx += x; cz += z; }
    cx /= line.length; cz /= line.length;
    if (isExcludedLaneName(r.name, westOfLines(cx, cz, westBoundary))) continue;
    cands.push({ line, len });
  }
  if (!cands.length) return [];
  // Connected components by touching.
  const parent = cands.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < cands.length; i++) {
    for (let j = i + 1; j < cands.length; j++) {
      if (segsTouch(cands[i].line, cands[j].line)) parent[find(i)] = find(j);
    }
  }
  const comps = new Map<number, Cand[]>();
  cands.forEach((c, i) => {
    const root = find(i);
    let list = comps.get(root);
    if (!list) comps.set(root, (list = []));
    list.push(c);
  });
  let best: Cand[] | null = null;
  let bestLen = 0;
  for (const comp of comps.values()) {
    const total = comp.reduce((s, c) => s + c.len, 0);
    if (total < DIAGONAL_MIN_LENGTH || total <= bestLen) continue;
    // Must touch Airport Rd west of the west boundary…
    let airportOk = false;
    let boundaryOk = false;
    for (const c of comp) {
      const ap = contactPoint(c.line, airport);
      if (ap && westOfLines(ap[0], ap[1], westBoundary)) airportOk = true;
      const bp = contactPoint(c.line, westBoundary);
      if (bp && southOfLines(bp[0], bp[1], airport)) boundaryOk = true;
    }
    if (!airportOk || !boundaryOk) continue;
    best = comp;
    bestLen = total;
  }
  return best ? best.map((c) => c.line) : [];
}

/**
 * Order diagonal lines into one chain from the Airport Rd
 * end (greedy endpoint chaining). Used only for the bend
 * derivation; returns the concatenated polyline or null.
 */
function chainDiagonal(lines: XZ[][], airport: XZ[][]): XZ[] | null {
  if (!lines.length) return null;
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const used = new Set<number>();
  // Start: the line touching Airport Rd (shared vertex or
  // crossing), oriented away from the contact.
  let startIdx = -1;
  let startFlip = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const cp = contactPoint(l, airport);
    if (!cp) continue;
    const d0 = Math.hypot(l[0][0] - cp[0], l[0][1] - cp[1]);
    const d1 = Math.hypot(l[l.length - 1][0] - cp[0], l[l.length - 1][1] - cp[1]);
    startIdx = i;
    startFlip = d1 < d0;
    break;
  }
  if (startIdx < 0) return null;
  const chain: XZ[] = [...(startFlip ? [...lines[startIdx]].reverse() : lines[startIdx])];
  used.add(startIdx);
  let grew = true;
  while (grew) {
    grew = false;
    const endKey = key(chain[chain.length - 1][0], chain[chain.length - 1][1]);
    for (let i = 0; i < lines.length; i++) {
      if (used.has(i)) continue;
      const l = lines[i];
      if (key(l[0][0], l[0][1]) === endKey) {
        chain.push(...l.slice(1));
        used.add(i);
        grew = true;
        break;
      }
      if (key(l[l.length - 1][0], l[l.length - 1][1]) === endKey) {
        chain.push(...[...l].reverse().slice(1));
        used.add(i);
        grew = true;
        break;
      }
    }
  }
  return chain.length >= 2 ? chain : null;
}

/**
 * The Simsar Villa bend: the diagonal↔ditch closest
 * approach when ditch lines exist; else the chained
 * diagonal's maximum heading change (≥ 15°). Returns the
 * bend point + its arclength along the chain, or null.
 */
function diagonalBend(chain: XZ[] | null, diagonal: XZ[][], ditch: XZ[][]): { at: XZ; s: number } | null {
  if (ditch.length && diagonal.length) {
    let best: { at: XZ; d: number } | null = null;
    for (const line of diagonal) {
      for (const [x, z] of line) {
        const d = distToLines(x, z, ditch);
        if (!best || d < best.d) best = { at: [x, z], d };
      }
    }
    if (best && chain) {
      // Arclength of the bend along the chain (nearest vertex).
      let acc = 0, bestS = 0, bestD = Infinity;
      for (let i = 0; i < chain.length; i++) {
        if (i > 0) acc += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]);
        const d = Math.hypot(chain[i][0] - best.at[0], chain[i][1] - best.at[1]);
        if (d < bestD) { bestD = d; bestS = acc; }
      }
      return { at: best.at, s: bestS };
    }
    if (best) return { at: best.at, s: Infinity };
  }
  if (!chain || chain.length < 3) return null;
  let acc = 0;
  let bestChange = 0;
  let bestAt: XZ | null = null;
  let bestS = 0;
  for (let i = 1; i < chain.length - 1; i++) {
    acc += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]);
    const a1 = Math.atan2(chain[i][1] - chain[i - 1][1], chain[i][0] - chain[i - 1][0]);
    const a2 = Math.atan2(chain[i + 1][1] - chain[i][1], chain[i + 1][0] - chain[i][0]);
    let change = Math.abs(a2 - a1);
    if (change > Math.PI) change = 2 * Math.PI - change;
    if (change > bestChange) { bestChange = change; bestAt = chain[i]; bestS = acc; }
  }
  if (!bestAt || bestChange < (15 * Math.PI) / 180) return null;
  return { at: bestAt, s: bestS };
}

/** Clip polylines to arclength ≤ s along the chain (north segment only). */
function clipLinesToArclength(lines: XZ[][], chain: XZ[] | null, s: number): XZ[][] {
  if (!chain || !isFinite(s)) return lines;
  // Map each line's vertices to chain arclength by nearest chain vertex.
  const chainS: number[] = [0];
  for (let i = 1; i < chain.length; i++) chainS.push(chainS[i - 1] + Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]));
  const sOf = (x: number, z: number): number => {
    let best = Infinity, bs = 0;
    for (let i = 0; i < chain.length; i++) {
      const d = Math.hypot(chain[i][0] - x, chain[i][1] - z);
      if (d < best) { best = d; bs = chainS[i]; }
    }
    return bs;
  };
  const out: XZ[][] = [];
  for (const line of lines) {
    const kept = line.filter(([x, z]) => sOf(x, z) <= s + 1);
    if (kept.length >= 2) out.push(kept);
  }
  return out.length ? out : lines;
}

/**
 * Classify the MAH-014 anchors from the dataset: the
 * Airport Rd lines (MAH-010's named road), the west
 * boundary lines (Sadak ५ / Campus Rd), the Gobralya-18
 * diagonal (name where carried, else geometry), the
 * ditch waterway lines, and the classified POI anchors
 * inside the two sub-zones (kept separate; the Janaki
 * Tol grid east of the ditch never anchors — POIs there
 * fail the side tests). Without named Airport Rd + west
 * boundary lines there are no anchors (nothing invented).
 */
export function westernFrontageAnchors(data: CityData, proj: LocalProjection): WesternFrontageAnchors {
  const airport = airportRoadAnchors(data, proj).lines;
  const westBoundary: XZ[][] = [];
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !r.name) continue;
    if (classifyBoundaryRoad(r.name) !== 'west') continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length >= 2) westBoundary.push(line);
  }
  if (!airport.length || !westBoundary.length) return NO_ANCHORS;

  // Gobralya-18: name first, geometry fallback (OSM unnamed).
  let gobralya: XZ[][] = [];
  let gobralyaSource: WesternFrontageAnchors['gobralyaSource'] = null;
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !isGobralyaRoad(r.name)) continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length >= 2) gobralya.push(line);
  }
  if (gobralya.length) {
    gobralyaSource = 'name';
  } else {
    gobralya = gobralyaByGeometry(data, proj, airport, westBoundary);
    if (gobralya.length) gobralyaSource = 'geometry';
  }

  // Ditch tree-line: waterways west of the west boundary,
  // south of Airport Rd (the snapshot's waterways are the
  // eastern Salghadi stream — none qualify there).
  const ditch: XZ[][] = [];
  for (const w of data.waterways) {
    const line = w.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    let cx = 0, cz = 0;
    for (const [x, z] of line) { cx += x; cz += z; }
    cx /= line.length; cz /= line.length;
    if (westOfLines(cx, cz, westBoundary) && southOfLines(cx, cz, airport)) ditch.push(line);
  }

  const anchors: WfAnchor[] = [];
  for (const poi of data.pois) {
    const cls = classifyWesternPoi(poi.name ?? '', poi.kind);
    if (!cls) continue;
    const at = proj.project(poi.pos);
    const [x, z] = at;
    // North strip: north of Airport Rd, west of the west
    // boundary, within the strip depth. Shops must front
    // the road (≤ 30 m); other classes within 150 m.
    if (northOfLines(x, z, airport) && westOfLines(x, z, westBoundary)) {
      const d = distToLines(x, z, airport);
      if (d <= (cls === 'shop' ? SHOP_MAX_DIST : NORTH_STRIP_DEPTH)) {
        anchors.push({ at, name: poi.name ?? '', kind: poi.kind, cls, zone: 'strip' });
        continue;
      }
    }
    // Gobralya frontage: east of the diagonal, west of the
    // ditch (when present), south of Airport Rd, west of
    // the west boundary, within the frontage band. The
    // Janaki Tol grid east of the ditch never anchors.
    // Towers are the one exception to the east-side test:
    // the verified Ncell GSM tower stands in the fields
    // WEST of the diagonal.
    if (gobralya.length && southOfLines(x, z, airport)
      && westOfLines(x, z, westBoundary)
      && (!ditch.length || westOfLines(x, z, ditch))
      && distToLines(x, z, gobralya) <= ANCHOR_MAX_DIST
      && (eastOfLines(x, z, gobralya) || cls === 'tower')) {
      anchors.push({ at, name: poi.name ?? '', kind: poi.kind, cls, zone: 'gobralya' });
    }
  }
  return { airport, westBoundary, gobralya, gobralyaSource, ditch, anchors };
}

export interface WfJunction {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
}

/** A detached house plot in the Gobralya wedge (walls/gates). */
export interface WfPlot {
  ring: XZ[];
  cx: number;
  cz: number;
  height: number;
  roof: string;
  seed: number;
}

export interface NorthStripZone {
  /** Airport Rd polylines (the strip's spine). */
  lines: XZ[][];
  /** Strip depth gate north of the road. */
  depth: number;
  /** Total Airport Rd length in the dataset (metres). */
  lengthM: number;
  junctions: WfJunction[];
  centre: XZ;
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface GobralyaZone {
  /** North-segment diagonal polylines (Airport Rd → bend). */
  lines: XZ[][];
  widths: number[];
  halfWidth: number;
  lengthM: number;
  junctions: WfJunction[];
  centre: XZ;
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Detached house plots in the wedge (walls/gates). */
  plots: WfPlot[];
  /** Simsar Villa bend (derived), or null. */
  bend: XZ | null;
  /** Ordered diagonal chain from the Airport Rd end (bend guard). */
  chain: XZ[] | null;
  /** Bend arclength along the chain, or null. */
  bendS: number | null;
}

/** A large grass/field area that can carry the cricket oval. */
export interface CricketCandidate {
  cx: number;
  cz: number;
  areaM2: number;
  w: number;
  d: number;
  kind: string;
}

/** An industrial/warehouse building in a sub-zone (apron treatment). */
export interface WarehouseAnchor {
  cx: number;
  cz: number;
  w: number;
  d: number;
  yaw: number;
  zone: 'strip' | 'gobralya';
}

export interface WesternFrontageZone {
  /** Airport Rd north strip, null when absent/short. */
  strip: NorthStripZone | null;
  /** Gobralya-18 north frontage, null when absent/short. */
  gobralya: GobralyaZone | null;
  /** Airport Rd lines (carried for predicates). */
  airport: XZ[][];
  /** West boundary lines (carried for predicates). */
  westBoundary: XZ[][];
  /** Ditch lines (carried for predicates; may be empty). */
  ditch: XZ[][];
  /** MAH-013 zone (carried for the ¬inWestBlock exclusion). */
  residential: ResidentialBlockZone | null;
  /** Classified POI anchors (carried from the anchors). */
  anchors: WfAnchor[];
  /** Largest qualifying cricket-ground area in the strip, or null. */
  cricket: CricketCandidate | null;
  /** Industrial/warehouse buildings in the sub-zones. */
  warehouses: WarehouseAnchor[];
  /** Paddy field areas west of the diagonal (ground variation). */
  paddy: { cx: number; cz: number; w: number; d: number; areaM2: number }[];
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string }

/** Junctions where other roads meet the given lines (shared vertices + crossings). */
function deriveJunctions(data: CityData, proj: LocalProjection, lines: XZ[][], isOwn: (r: CityData['roads'][number]) => boolean): WfJunction[] {
  const degree = new Map<string, number>();
  const vertexNames = new Map<string, Set<string>>();
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const projected = data.roads.map((r) => ({ road: r, line: r.line.map((p) => proj.project(p)) }));
  for (const { road, line } of projected) {
    const mine = isOwn(road);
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
  const junctions: WfJunction[] = [];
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
  const ownSegs: Seg[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      ownSegs.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1] });
    }
  }
  for (const { road, line } of projected) {
    if (isOwn(road)) continue;
    for (let i = 1; i < line.length; i++) {
      const b: Seg = { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: road.name };
      for (const a of ownSegs) {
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
  return junctions;
}

function linesBbox(lines: XZ[][], pad: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const line of lines) for (const [x, z] of line) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

function linesCentre(lines: XZ[][]): XZ {
  let cx = 0, cz = 0, n = 0;
  for (const line of lines) for (const [x, z] of line) { cx += x; cz += z; n++; }
  return [cx / n, cz / n];
}

/** Side tests for the north strip (shared by zone + predicates). */
function inStripTests(x: number, z: number, airport: XZ[][], westBoundary: XZ[][]): boolean {
  return northOfLines(x, z, airport) && westOfLines(x, z, westBoundary)
    && distToLines(x, z, airport) <= NORTH_STRIP_DEPTH;
}

/** Side tests for the Gobralya wedge (shared by zone + predicates). */
function inGobralyaTests(
  x: number, z: number,
  gobralya: XZ[][], airport: XZ[][], westBoundary: XZ[][], ditch: XZ[][],
  residential: ResidentialBlockZone | null,
): boolean {
  return eastOfLines(x, z, gobralya) && southOfLines(x, z, airport)
    && westOfLines(x, z, westBoundary)
    && (!ditch.length || westOfLines(x, z, ditch))
    && distToLines(x, z, gobralya) <= GOBRALYA_HALF_WIDTH
    && !inWestBlock(x, z, residential);
}

/**
 * Derive the MAH-014 zone: the Airport Rd north strip
 * (gated on named Airport Rd length ≥ 200 m west of the
 * west boundary) and the Gobralya-18 north frontage
 * (gated on diagonal length ≥ 200 m), plus the cricket
 * candidate, warehouse anchors and paddy areas. The
 * MAH-013 zone is derived here for the ¬inWestBlock
 * exclusion (the Janaki Tol grid never classifies).
 * Returns null when neither sub-zone derives.
 */
export function westernFrontageZone(data: CityData, proj: LocalProjection, anchors: WesternFrontageAnchors): WesternFrontageZone | null {
  if (!anchors.airport.length || !anchors.westBoundary.length) return null;
  const residential = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));

  // --- North strip -------------------------------------------------
  let strip: NorthStripZone | null = null;
  {
    // Airport Rd length west of the west boundary (the
    // strip's extent). Segments are subdivided so a long
    // single-segment road crossing the boundary (the demo
    // grid) still measures its western share.
    let lengthM = 0;
    for (const line of anchors.airport) {
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1];
        const [bx, bz] = line[i];
        const segLen = Math.hypot(bx - ax, bz - az);
        const steps = Math.max(1, Math.ceil(segLen / 25));
        for (let s = 0; s < steps; s++) {
          const mx = ax + ((bx - ax) * (s + 0.5)) / steps;
          const mz = az + ((bz - az) * (s + 0.5)) / steps;
          if (westOfLines(mx, mz, anchors.westBoundary)) lengthM += segLen / steps;
        }
      }
    }
    if (lengthM >= DIAGONAL_MIN_LENGTH) {
      const junctions = deriveJunctions(data, proj, anchors.airport, (r) => !!r.name && /airport|एअरपोर्ट/i.test(r.name))
        .filter((j) => westOfLines(j.at[0], j.at[1], anchors.westBoundary) || distToLines(j.at[0], j.at[1], anchors.westBoundary) <= 5);
      strip = {
        lines: anchors.airport,
        depth: NORTH_STRIP_DEPTH,
        lengthM,
        junctions,
        centre: linesCentre(anchors.airport),
        bbox: linesBbox(anchors.airport, NORTH_STRIP_DEPTH),
      };
    }
  }

  // --- Gobralya frontage -------------------------------------------
  let gobralya: GobralyaZone | null = null;
  if (anchors.gobralya.length) {
    const chain = chainDiagonal(anchors.gobralya, anchors.airport);
    const bend = diagonalBend(chain, anchors.gobralya, anchors.ditch);
    const northLines = bend ? clipLinesToArclength(anchors.gobralya, chain, bend.s) : anchors.gobralya;
    let lengthM = 0;
    for (const l of northLines) lengthM += lineLength(l);
    if (lengthM >= DIAGONAL_MIN_LENGTH) {
      const widths = northLines.map(() => 6.6);
      // Detached house plots in the wedge (hash-complement to
      // groundDetails' generic walls, exactly as MAH-013:
      // only houses it skips are eligible, so no house is
      // ever double-walled; ¬inWestBlock keeps MAH-013's
      // plots untouched).
      const allBboxes = data.buildings.map((b) => {
        const ring = b.polygon[0]?.map((p) => proj.project(p)) ?? [];
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [x, z] of ring) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        return { ring, minX, maxX, minZ, maxZ };
      });
      const WALL_MARGIN = 3.5;
      const qualifying: WfPlot[] = [];
      const sorted = data.buildings
        .map((b, i) => ({ b, bb: allBboxes[i] }))
        .sort((a, c) => (a.b.id < c.b.id ? -1 : 1));
      for (const { b, bb } of sorted) {
        if (b.isPart || !HOUSE_KINDS.has(b.kind) || bb.ring.length < 3 || bb.ring.length > 14) continue;
        if (b.height > 15 || b.minHeight > 0.5) continue;
        if (rng(hashString(b.id) ^ 0x77c3d9)() <= 0.35) continue; // groundDetails walls this one
        let px = 0, pz = 0;
        for (const [x, z] of bb.ring) { px += x; pz += z; }
        px /= bb.ring.length; pz /= bb.ring.length;
        if (!inGobralyaTests(px, pz, northLines, anchors.airport, anchors.westBoundary, anchors.ditch, residential)) continue;
        if (distToLines(px, pz, northLines) < PLOT_CLEARANCE) continue;
        if (distToLines(px, pz, anchors.airport) < PLOT_CLEARANCE) continue;
        let attached = false;
        for (const other of allBboxes) {
          if (other === bb || other.ring.length < 3) continue;
          if (bb.minX - WALL_MARGIN < other.maxX && bb.maxX + WALL_MARGIN > other.minX
            && bb.minZ - WALL_MARGIN < other.maxZ && bb.maxZ + WALL_MARGIN > other.minZ) {
            attached = true;
            break;
          }
        }
        if (attached) continue;
        qualifying.push({ ring: bb.ring, cx: px, cz: pz, height: b.height, roof: b.roof, seed: hashString(b.id) });
      }
      const plots: WfPlot[] = [];
      if (qualifying.length <= MAX_WF_PLOTS) {
        plots.push(...qualifying);
      } else {
        const step = qualifying.length / MAX_WF_PLOTS;
        for (let i = 0; i < MAX_WF_PLOTS; i++) plots.push(qualifying[Math.floor(i * step)]);
      }
      const junctions = deriveJunctions(data, proj, northLines, (r) => isGobralyaRoad(r.name));
      gobralya = {
        lines: northLines,
        widths,
        halfWidth: GOBRALYA_HALF_WIDTH,
        lengthM,
        junctions,
        centre: linesCentre(northLines),
        bbox: linesBbox(northLines, GOBRALYA_HALF_WIDTH),
        plots,
        bend: bend?.at ?? null,
        chain,
        bendS: bend && isFinite(bend.s) ? bend.s : null,
      };
    }
  }

  if (!strip && !gobralya) return null;

  // --- Cricket candidate (largest qualifying open area in the strip) ---
  let cricket: CricketCandidate | null = null;
  if (strip) {
    for (const a of data.areas) {
      if (a.kind !== 'grass' && a.kind !== 'field' && a.sub !== 'pitch') continue;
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
      if (areaM2 < CRICKET_MIN_AREA) continue;
      cx /= ring.length; cz /= ring.length;
      if (!inStripTests(cx, cz, anchors.airport, anchors.westBoundary)) continue;
      if (!cricket || areaM2 > cricket.areaM2) {
        cricket = { cx, cz, areaM2, w: maxX - minX, d: maxZ - minZ, kind: a.sub === 'pitch' ? 'pitch' : a.kind };
      }
    }
  }

  // --- Warehouse anchors (industrial buildings in the sub-zones) ---
  const warehouses: WarehouseAnchor[] = [];
  for (const b of data.buildings) {
    if (warehouses.length >= MAX_WF_WAREHOUSES) break;
    if (b.isPart) continue;
    if (!INDUSTRIAL_KINDS.has(b.kind) && b.archetype !== 'industrial') continue;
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
    const inStrip = strip !== null && inStripTests(cx, cz, anchors.airport, anchors.westBoundary);
    const inGob = gobralya !== null && inGobralyaTests(cx, cz, gobralya.lines, anchors.airport, anchors.westBoundary, anchors.ditch, residential);
    if (!inStrip && !inGob) continue;
    // Dominant-axis yaw from the longest footprint edge.
    let ux = 1, uz = 0, bestLen = -1;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len > bestLen) { bestLen = len; ux = (c[0] - a[0]) / (len || 1); uz = (c[1] - a[1]) / (len || 1); }
    }
    warehouses.push({
      cx, cz,
      w: Math.max(8, maxX - minX), d: Math.max(8, maxZ - minZ),
      yaw: Math.atan2(-uz, ux),
      zone: inStrip ? 'strip' : 'gobralya',
    });
  }

  // --- Paddy patches (field/grass areas west of the diagonal) ---
  const paddy: WesternFrontageZone['paddy'] = [];
  if (gobralya) {
    for (const a of data.areas) {
      if (paddy.length >= MAX_WF_PADDY) break;
      if (a.kind !== 'field' && a.kind !== 'grass') continue;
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
      if (areaM2 < PADDY_MIN_AREA) continue;
      cx /= ring.length; cz /= ring.length;
      // West of the diagonal (the open paddy side), south of
      // Airport Rd, near the diagonal — never in the wedge.
      if (!westOfLines(cx, cz, gobralya.lines)) continue;
      if (!southOfLines(cx, cz, anchors.airport)) continue;
      if (distToLines(cx, cz, gobralya.lines) > PADDY_MAX_DIST) continue;
      paddy.push({ cx, cz, w: maxX - minX, d: maxZ - minZ, areaM2 });
    }
  }

  return {
    strip, gobralya,
    airport: anchors.airport,
    westBoundary: anchors.westBoundary,
    ditch: anchors.ditch,
    residential,
    anchors: anchors.anchors,
    cricket,
    warehouses,
    paddy,
  };
}

/** Shortest distance from (x, z) to the strip's Airport Rd lines (Infinity without it). */
export function stripDistance(x: number, z: number, zone: WesternFrontageZone | null): number {
  if (!zone?.strip) return Infinity;
  if (x < zone.strip.bbox.minX || x > zone.strip.bbox.maxX || z < zone.strip.bbox.minZ || z > zone.strip.bbox.maxZ) return Infinity;
  return distToLines(x, z, zone.strip.lines);
}

/** Shortest distance from (x, z) to the Gobralya diagonal (Infinity without it). */
export function gobralyaDistance(x: number, z: number, zone: WesternFrontageZone | null): number {
  if (!zone?.gobralya) return Infinity;
  if (x < zone.gobralya.bbox.minX || x > zone.gobralya.bbox.maxX || z < zone.gobralya.bbox.minZ || z > zone.gobralya.bbox.maxZ) return Infinity;
  return distToLines(x, z, zone.gobralya.lines);
}

/** Shortest distance from (x, z) to either sub-zone's spine (Infinity without a zone). */
export function westernFrontageDistance(x: number, z: number, zone: WesternFrontageZone | null): number {
  if (!zone) return Infinity;
  return Math.min(stripDistance(x, z, zone), gobralyaDistance(x, z, zone));
}

/** True when (x, z) lies in the Airport Rd north strip. */
export function inNorthStrip(x: number, z: number, zone: WesternFrontageZone | null): boolean {
  if (!zone?.strip) return false;
  return inStripTests(x, z, zone.airport, zone.westBoundary);
}

/** True when (x, z) lies in the Gobralya-18 north frontage wedge. */
export function inGobralyaFrontage(x: number, z: number, zone: WesternFrontageZone | null): boolean {
  if (!zone?.gobralya) return false;
  return inGobralyaTests(x, z, zone.gobralya.lines, zone.airport, zone.westBoundary, zone.ditch, zone.residential);
}

/** True when (x, z) lies in either MAH-014 sub-zone. */
export function inWesternFrontage(x: number, z: number, zone: WesternFrontageZone | null): boolean {
  return inNorthStrip(x, z, zone) || inGobralyaFrontage(x, z, zone);
}

/**
 * Wedge side tests WITHOUT the MAH-013 exclusion, plus a
 * bend-arclength guard (points beyond the Simsar Villa
 * bend along the diagonal never qualify — south of the
 * bend the east frontage is MAH-013). Used ONLY for the
 * layout's POI frontages (institutions, the hotel): that
 * geometry cannot duplicate MAH-013 (which places nothing
 * at institutions or hotels), and the verified Ace /
 * Simsar POIs front the diagonal itself, so they sit
 * inside MAH-013's 40 m lane band when Gobralya-18
 * classifies as a west lane. Plot walls and every boost
 * predicate keep the strict ¬inWestBlock test.
 */
export function inGobralyaWedge(x: number, z: number, zone: WesternFrontageZone | null): boolean {
  if (!zone?.gobralya) return false;
  const g = zone.gobralya;
  if (!eastOfLines(x, z, g.lines) || !southOfLines(x, z, zone.airport)
    || !westOfLines(x, z, zone.westBoundary)
    || (zone.ditch.length > 0 && !westOfLines(x, z, zone.ditch))
    || distToLines(x, z, g.lines) > GOBRALYA_HALF_WIDTH) return false;
  if (g.chain && g.bendS !== null) {
    // Arclength of the nearest chain vertex must not run
    // past the bend (+25 m tolerance for POI placement at
    // the bend itself — Simsar Villa sits there).
    let acc = 0, bestD = Infinity, bestS = 0;
    for (let i = 0; i < g.chain.length; i++) {
      if (i > 0) acc += Math.hypot(g.chain[i][0] - g.chain[i - 1][0], g.chain[i][1] - g.chain[i - 1][1]);
      const d = Math.hypot(g.chain[i][0] - x, g.chain[i][1] - z);
      if (d < bestD) { bestD = d; bestS = acc; }
    }
    if (bestS > g.bendS + 25) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface WfIdlerSpot { at: XZ; face: XZ }
export interface WfWallSeg { x: number; z: number; len: number; yaw: number }

export interface WesternFrontageLayout {
  /** Generic shopfront treatment at Airport Rd north-side
   *  shop anchors (verified ribbon shops; shutters/detail
   *  UNVERIFIED — parametric, no lettering). */
  shopFrontages: { x: number; z: number; yaw: number }[];
  /** Institution frontage treatment at school/college
   *  anchors (paved slab + bench; parametric). */
  institutionFrontages: { x: number; z: number; yaw: number }[];
  /** Simsar Villa hotel forecourt (verified hotel at the
   *  bend; extent parametric, no lettering). */
  simsarVilla: { x: number; z: number; yaw: number } | null;
  /** Cricket oval on the qualifying open area (verified
   *  open oval ground; no stands invented). */
  cricketGround: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** Loading aprons at industrial/warehouse buildings. */
  warehouseAprons: { x: number; z: number; w: number; d: number; yaw: number }[];
  /** Compound walls around detached wedge plots (verified
   *  character: plot boundary walls; parametric margin). */
  plotWalls: WfWallSeg[];
  /** Metal gates in the lane-facing wall run. */
  plotGates: { x: number; z: number; yaw: number }[];
  /** Ncell GSM tower (data-gated only; verified tower in
   *  the west fields). */
  tower: { x: number; z: number } | null;
  /** Paddy field patches west of the diagonal (verified
   *  open paddy; placed only on data field/grass areas). */
  paddyPatches: { x: number; z: number; w: number; d: number; yaw: number }[];
  idlerSpots: WfIdlerSpot[];
}

/** Yaw whose local +z (sin yaw, cos yaw) points along (dx, dz). */
function yawToward(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Nearest point on lines with direction (for frontage facing). */
function nearestWithDir(lines: XZ[][], px: number, pz: number): { x: number; z: number; d: number; dir: XZ } {
  let best = { x: px, z: pz, d: Infinity, dir: [1, 0] as XZ };
  for (const line of lines) {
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
 * MAH-014 layout, parametric on the derived zone.
 * Positions follow the verified relative arrangement
 * (see the module header); every placement the imagery
 * cannot pin exactly is flagged estimated in the
 * reference. Shopfronts only at north-side shop anchors;
 * the cricket oval only on a qualifying data area; the
 * tower only at a data tower anchor; plot walls follow
 * each footprint's dominant-axis frame; nothing is
 * invented. Idler spots are deterministic so the
 * geometry (poiDetails) and the people (people.ts) agree.
 */
export function westernFrontageLayout(zone: WesternFrontageZone): WesternFrontageLayout {
  const shopFrontages: WesternFrontageLayout['shopFrontages'] = [];
  const institutionFrontages: WesternFrontageLayout['institutionFrontages'] = [];
  let simsarVilla: WesternFrontageLayout['simsarVilla'] = null;
  let tower: WesternFrontageLayout['tower'] = null;
  const idlerSpots: WfIdlerSpot[] = [];

  for (const a of zone.anchors) {
    // Anchor side tests ran against the full diagonal; the
    // zone gates again against the north segment, so a POI
    // south of the Simsar Villa bend (MAH-013 territory)
    // never gets a MAH-014 frontage. Frontage geometry
    // cannot duplicate MAH-013, so the gate uses the wedge
    // side tests (inGobralyaWedge) rather than the strict
    // ¬inWestBlock predicate — the verified Ace / Simsar
    // POIs front the diagonal and sit inside MAH-013's
    // lane band. Towers keep their west-of-diagonal field
    // exception (the verified Ncell tower).
    if (a.zone === 'strip' && !inNorthStrip(a.at[0], a.at[1], zone)) continue;
    if (a.zone === 'gobralya' && !inGobralyaWedge(a.at[0], a.at[1], zone)) {
      const towerOk = a.cls === 'tower' && zone.gobralya !== null
        && southOfLines(a.at[0], a.at[1], zone.airport)
        && westOfLines(a.at[0], a.at[1], zone.westBoundary)
        && distToLines(a.at[0], a.at[1], zone.gobralya.lines) <= GOBRALYA_HALF_WIDTH;
      if (!towerOk) continue;
    }
    if (a.cls === 'shop' && a.zone === 'strip' && shopFrontages.length < MAX_WF_SHOPS) {
      const n = nearestWithDir(zone.airport, a.at[0], a.at[1]);
      shopFrontages.push({ x: a.at[0], z: a.at[1], yaw: yawToward(n.x - a.at[0], n.z - a.at[1]) });
    } else if ((a.cls === 'school' || a.cls === 'college' || a.cls === 'ace-school') && institutionFrontages.length < MAX_WF_INSTITUTIONS) {
      const spine = a.zone === 'strip' ? zone.airport : (zone.gobralya?.lines ?? zone.airport);
      const n = nearestWithDir(spine, a.at[0], a.at[1]);
      institutionFrontages.push({ x: a.at[0], z: a.at[1], yaw: yawToward(n.x - a.at[0], n.z - a.at[1]) });
    } else if (a.cls === 'simsar-villa' && !simsarVilla) {
      const spine = zone.gobralya?.lines ?? zone.airport;
      const n = nearestWithDir(spine, a.at[0], a.at[1]);
      simsarVilla = { x: a.at[0], z: a.at[1], yaw: yawToward(n.x - a.at[0], n.z - a.at[1]) };
    } else if (a.cls === 'tower' && !tower) {
      tower = { x: a.at[0], z: a.at[1] };
    }
  }

  let cricketGround: WesternFrontageLayout['cricketGround'] = null;
  if (zone.cricket) {
    const c = zone.cricket;
    const w = Math.min(130, Math.max(60, c.w - 8));
    const d = Math.min(100, Math.max(45, c.d - 8));
    cricketGround = { x: c.cx, z: c.cz, w, d, yaw: 0 };
    idlerSpots.push({ at: [c.cx, c.cz + d / 2 + 4], face: [c.cx, c.cz] });
  }

  const warehouseAprons = zone.warehouses.map((w) => ({
    x: w.cx, z: w.cz,
    w: Math.min(40, Math.max(10, w.w + 6)),
    d: Math.min(30, Math.max(8, w.d + 6)),
    yaw: w.yaw,
  }));

  // Plot walls/gates in the Gobralya wedge (same rectangle
  // logic as MAH-013: dominant-axis frame + parametric
  // margin; gate on the lane-facing run).
  const plotWalls: WfWallSeg[] = [];
  const plotGates: WesternFrontageLayout['plotGates'] = [];
  if (zone.gobralya) {
    for (const plot of zone.gobralya.plots) {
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
      const M = 3.5;
      const u0 = minU - M, u1 = maxU + M, v0 = minV - M, v1 = maxV + M;
      const at = (a: number, b: number): XZ => [plot.cx + ux * a + nx * b, plot.cz + uz * a + nz * b];
      const yawU = Math.atan2(-uz, ux);
      const yawV = yawU + Math.PI / 2;
      const near = nearestWithDir(zone.gobralya.lines, plot.cx, plot.cz);
      const laneU = (near.x - plot.cx) * ux + (near.z - plot.cz) * uz;
      const laneV = (near.x - plot.cx) * nx + (near.z - plot.cz) * nz;
      const gateOnV = Math.abs(laneV) >= Math.abs(laneU);
      const gateSide = gateOnV ? (laneV >= 0 ? v1 : v0) : (laneU >= 0 ? u1 : u0);
      const GATE_HALF = 1.5;
      const run = (a: number, b: number, len: number, yaw: number) => {
        if (len < 1) return;
        const [x, z] = at(a, b);
        plotWalls.push({ x, z, len, yaw });
      };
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
    }
  }

  const paddyPatches = zone.paddy.map((p) => ({
    x: p.cx, z: p.cz,
    w: Math.min(60, Math.max(10, p.w * 0.7)),
    d: Math.min(45, Math.max(8, p.d * 0.7)),
    yaw: 0,
  }));

  // Idlers (ordinary everyday activity only): a shop
  // front on Airport Rd, an institution gate, and the
  // cricket edge (already pushed) — falling back to the
  // Simsar forecourt / a plot gate / the diagonal midpoint.
  if (shopFrontages.length) {
    const s = shopFrontages[0];
    idlerSpots.push({ at: [s.x, s.z], face: [s.x + Math.sin(s.yaw) * 5, s.z + Math.cos(s.yaw) * 5] });
  }
  if (institutionFrontages.length) {
    const s = institutionFrontages[0];
    idlerSpots.push({ at: [s.x, s.z], face: [s.x + Math.sin(s.yaw) * 5, s.z + Math.cos(s.yaw) * 5] });
  }
  if (idlerSpots.length < 3 && simsarVilla) {
    idlerSpots.push({ at: [simsarVilla.x, simsarVilla.z], face: [simsarVilla.x + Math.sin(simsarVilla.yaw) * 5, simsarVilla.z + Math.cos(simsarVilla.yaw) * 5] });
  }
  if (idlerSpots.length < 3 && plotGates.length) {
    const g = plotGates[0];
    idlerSpots.push({ at: [g.x, g.z], face: [g.x + Math.sin(g.yaw) * 5, g.z + Math.cos(g.yaw) * 5] });
  }
  if (idlerSpots.length < 3 && zone.gobralya) {
    const c = zone.gobralya.centre;
    idlerSpots.push({ at: [c[0] + 3, c[1] + 3], face: [c[0], c[1]] });
  }
  if (idlerSpots.length < 3 && zone.strip) {
    const c = zone.strip.centre;
    idlerSpots.push({ at: [c[0], c[1] - 8], face: [c[0], c[1]] });
  }

  return {
    shopFrontages,
    institutionFrontages,
    simsarVilla,
    cricketGround,
    warehouseAprons,
    plotWalls,
    plotGates,
    tower,
    paddyPatches,
    idlerSpots: idlerSpots.slice(0, 3),
  };
}
