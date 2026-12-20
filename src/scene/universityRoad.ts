import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-012 — University Road and Educational Institutions
 * (see docs/areas/MAH-012-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-012-verification-notes.md)
 * corrected the single-road picture: there is NO single
 * "University Road" serving all institutions.
 *
 * WEST = Campus Rd (Google) / University Road (OSM only).
 * The name "University Road" exists ONLY in OSM (Way
 * 249344065, विश्वविद्यालय रोड, highway=unclassified,
 * lanes=2, paved) as a short southern segment (~0.75 km)
 * along the N/W boundary of Far-Western University; Google
 * calls the same physical road Campus Rd and a Google
 * search for "University Road Mahendranagar" returns no
 * road object. The full west road runs NH01 (~28.9735,
 * 80.1795 EST) → Pusplal Chowk → southern E–W road (~28.952,
 * 80.175 EST), ~2.6 km EST, width 7–8 m EST (±1.5 m). OSM:
 * unnamed north, "University Road" south.
 *
 * EAST = Science Campus Road (Google only; OSM: सडक १ at the
 * park SE edge, unnamed south — the bazaar's सडक १ lane is a
 * different road and is never grabbed). Runs Eye Marg NE
 * apex (~28.9638, 80.1793 EST) → Pusplal Chowk →
 * Siddhanath Science Campus → southern E–W road (~28.9525,
 * 80.183 EST), ~1.3 km EST, width 6–7 m EST. The two roads
 * are parallel NW–SE, 100–200 m apart, meeting only at
 * Pusplal Chowk (Olive Cafe verified 28.9619197,
 * 80.1781276).
 *
 * The HUGE maidan (~300×200 m) between the roads is Far-
 * Western University / Siddhanath Multiple Campus ground
 * with a white-marked football pitch (~100×60 m EST) — it
 * is NOT Siddhanath Science Campus (east, verified pin
 * 28.9541508, 80.1824361, fronts Science Campus Road). The
 * earlier catalogue's "dirt cricket pitch" was NOT observed
 * in current imagery — not modelled as fact (the AREA-006
 * campus.ts cricket pitch at its own anchor is untouched).
 *
 * Institutions are verified SEPARATELY and never merged:
 * Siddhanath Science Campus, SAK Digital University,
 * Mahendranagar Model school Sadharna (3-storey,
 * photo-verified), Far-Western University, Siddhanath
 * Multiple Campus (separate from Science Campus), Global
 * Academy, Sunrise Public Secondary School (grey wall +
 * maroon gate + SUNRISE arch, photo-verified; fronts the
 * E–W connector, not a main road), Florida International
 * Boarding Secondary (side road Gobralya-18, does NOT
 * front Campus Rd). Label-only pins (Kanchanpur girls
 * hostel, Comeback Learning Hub, Godawari Hotel Mgmt,
 * Oasis Montessori, Morning Glory, Achivers, SuperLink,
 * Gwallek, Ace, Mahendra Ma Vi) are UNVERIFIED — recorded
 * in the reference, never plotted as verified. Campus
 * boundaries (FWU, Science Campus) are UNVERIFIED — no
 * continuous walls observed, none invented; Sunrise's grey
 * wall + maroon gate is the only photo-verified compound
 * treatment. Street View failed in the study — ground
 * furniture/signs/lights are UNVERIFIED and not modelled
 * from satellite.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The two corridors are name-classified
 * SEPARATELY: the Science pattern is checked first so a
 * Science-Campus-named road can never anchor the west
 * corridor, and a University/Campus-named road never
 * anchors the east one (test-asserted). Institution POIs
 * are name-classified (science-campus / multiple-campus /
 * university / sunrise / school / college) with data kinds
 * (school/college/university/kindergarten from the OSM +
 * OpenFreeMap pipelines) as a secondary signal; hostels
 * are classified separately from schools; Science Campus
 * and Multiple Campus are never merged (test-asserted).
 * Without a named corridor road there is no zone — no
 * unnamed-continuation fallback is invented. The bundled
 * snapshot carries NEITHER corridor name (its bbox stops
 * at lat 28.9604, north of FWU and the Science Campus, and
 * its named roads are the bazaar lanes + अस्पताल रोड /
 * आँखा अस्पताल मार्ग / एअरपोर्ट सडक), and zero education
 * POIs — so the zone is null in the snapshot and the
 * corridors live in the streamed world (OSM विश्वविद्यालय
 * रोड + school/college POIs) and the demo.
 *
 * Boundary ownership: MAH-006 owns the triangular park
 * interior (MAH-012 models only the surrounding
 * carriageways + the Pusplal junction); MAH-011 owns
 * Hospital Rd's west end and Eye Marg's west apex (MAH-012
 * stops at the park apexes); MAH-001/002 own the bazaar
 * grid (सडक १ the bazaar lane keeps its treatment);
 * MAH-007's Madan Chowk is a separate NH01 chowk ~500 m NW
 * of Campus×NH01; MAH-003 owns the Bus Park at the shared
 * Campus×NH01 junction point (modelled once, by MAH-003);
 * AREA-006 (campus.ts) owns its campus band + cricket
 * pitch at its own anchor. MAH-012 owns the two
 * carriageways + frontage treatment + the maidan football
 * markings where a large grass/field area exists in the
 * data. Every MAH-012 system yields to all earlier zone
 * masks — see the wiring in traffic.ts / streetDetails.ts
 * / people.ts / landscape.ts / powerDetails.ts. MAH-001–011
 * geometry and counts are untouched.
 */

export interface CorridorAnchors {
  /** Projected polylines of the corridor's named roads. */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data (parallel to `lines`). */
  names: string[];
  /** Road classes from the data (parallel to `lines`). */
  classes: string[];
  /** Bridge flags per line (parallel to `lines`) — stream crossings. */
  bridges: boolean[];
}

/** Institution classes — Science vs Multiple Campus never merge. */
export type EduClass = 'science-campus' | 'multiple-campus' | 'university' | 'sunrise' | 'school' | 'college' | 'other-edu';

export interface EduAnchor {
  /** Projected POI position. */
  at: XZ;
  /** POI name from the data ('' when kind-only; never invented). */
  name: string;
  /** POI kind from the data. */
  kind: string;
  /** Name/kind classification (see EduClass). */
  cls: EduClass;
}

export interface UniversityRoadAnchors {
  /** West corridor (Campus Rd / OSM University Road) anchor roads. */
  university: CorridorAnchors;
  /** East corridor (Science Campus Road) anchor roads. */
  science: CorridorAnchors;
  /** Education POIs near a corridor (schools/colleges/campuses/universities). */
  institutions: EduAnchor[];
  /** Hostel POIs — always separate from schools; record-only. */
  hostels: EduAnchor[];
}

const NO_CORRIDOR: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
const NO_ANCHORS: UniversityRoadAnchors = { university: NO_CORRIDOR, science: NO_CORRIDOR, institutions: [], hostels: [] };

/**
 * Science Campus Road pattern (east corridor). Checked FIRST
 * so a Science-Campus-named road can never anchor the west
 * corridor. Matches "Science Campus Road", "विज्ञान क्याम्पस".
 * The bazaar's सडक १ lane does NOT match (the OSM name for
 * the east road at the park edge is also सडक १, but the
 * bazaar lane keeps its MAH-002 treatment — the data cannot
 * tell them apart by name, so neither is grabbed).
 */
const SCIENCE_ROAD_NAME = /science\s*campus|विज्ञान\s*क्याम्पस/i;

/**
 * West corridor pattern (Campus Rd / OSM University Road).
 * Matches "विश्वविद्यालय रोड", "University Road", "Campus
 * Road", "क्याम्पस" — never a Science-named road (checked
 * first).
 */
const UNIVERSITY_ROAD_NAME = /विश्वविद्यालय|university|campus|क्याम्पस/i;

/** Hostel POI pattern (checked before every school class). */
const HOSTEL_NAME = /hostel|छात्रावास/i;
/** Science Campus POI pattern (never merged with Multiple Campus). */
const SCIENCE_CAMPUS_NAME = /science\s*campus/i;
/** Multiple Campus POI pattern (never merged with Science Campus). */
const MULTIPLE_CAMPUS_NAME = /multiple\s*campus/i;
/** Sunrise POI pattern (the only photo-verified compound). */
const SUNRISE_NAME = /sunrise/i;
/** University POI pattern. */
const UNIVERSITY_NAME = /university|विश्वविद्यालय/i;
/** School POI pattern. */
const SCHOOL_NAME = /school|academy|विद्यालय|secondary/i;
/** College POI pattern. */
const COLLEGE_NAME = /college|कलेज/i;
/** Education POI kinds from the data pipelines (osm.ts / OpenFreeMap). */
const EDU_KINDS = new Set(['school', 'college', 'university', 'kindergarten']);

/** Corridor half-width for the density systems (carriageway +
 *  verges + one plot of frontage; the two roads sit
 *  100–200 m apart). */
export const UNIVERSITY_ROAD_HALF_WIDTH = 45;
/** A named stub shorter than this is not a corridor. */
const CORRIDOR_MIN_LENGTH = 200;
/** Junction list cap per corridor (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;
/** Institution anchors must sit within this of a corridor centreline. */
const ANCHOR_MAX_DIST = 150;
/** School frontage treatment cap (poiDetails). */
export const MAX_SCHOOL_FRONTAGES = 12;
/** Stream parapet cap (poiDetails). */
export const MAX_STREAM_PARAPETS = 24;
/** Minimum maidan area for football markings (real pitch ~100×60 m). */
const PITCH_MIN_AREA = 4000;
/** The maidan candidate must sit within this of a corridor line. */
const PITCH_MAX_DIST = 200;

/** Which corridor a road name belongs to (null = neither). */
export function classifyCorridorRoad(name: string | undefined): 'university' | 'science' | null {
  if (!name) return null;
  if (SCIENCE_ROAD_NAME.test(name)) return 'science';
  if (UNIVERSITY_ROAD_NAME.test(name)) return 'university';
  return null;
}

/**
 * Classify an education POI by name (first) and data kind.
 * Returns null for non-education POIs. Hostels are reported
 * separately by the caller (HOSTEL_NAME check first there).
 */
export function classifyInstitution(name: string, kind: string): EduClass | null {
  if (SCIENCE_CAMPUS_NAME.test(name)) return 'science-campus';
  if (MULTIPLE_CAMPUS_NAME.test(name)) return 'multiple-campus';
  if (UNIVERSITY_NAME.test(name)) return 'university';
  if (SUNRISE_NAME.test(name) && (SCHOOL_NAME.test(name) || COLLEGE_NAME.test(name) || EDU_KINDS.has(kind))) return 'sunrise';
  if (SCHOOL_NAME.test(name)) return 'school';
  if (COLLEGE_NAME.test(name)) return 'college';
  if (kind === 'university') return 'university';
  if (kind === 'college') return 'college';
  if (kind === 'school' || kind === 'kindergarten') return 'school';
  return null;
}

/** Nearest point on a segment to (px, pz), with the along-segment parameter. */
function nearestOnSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { x: number; z: number; d: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  const x = ax + dx * t, z = az + dz * t;
  return { x, z, d: Math.hypot(px - x, pz - z), t };
}

/** Shortest distance from (x, z) to any of the polylines. */
function distToLines(x: number, z: number, lines: XZ[][]): number {
  let best = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const d = nearestOnSeg(x, z, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]).d;
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Classify the MAH-012 anchors from the dataset: the two
 * corridors' named roads (kept strictly separate), and the
 * education POIs near them (hostels separate; Science vs
 * Multiple Campus never merged). No fallback to unnamed
 * roads — without a named corridor road there are no
 * anchors at all (nothing invented).
 */
export function universityRoadAnchors(data: CityData, proj: LocalProjection): UniversityRoadAnchors {
  const university: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
  const science: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !r.name) continue;
    const which = classifyCorridorRoad(r.name);
    if (!which) continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    const target = which === 'university' ? university : science;
    target.lines.push(line);
    target.widths.push(r.width);
    target.names.push(r.name);
    target.classes.push(r.cls);
    target.bridges.push(r.bridge);
  }
  if (!university.lines.length && !science.lines.length) return NO_ANCHORS;
  const allLines = [...university.lines, ...science.lines];
  const institutions: EduAnchor[] = [];
  const hostels: EduAnchor[] = [];
  for (const poi of data.pois) {
    const name = poi.name ?? '';
    const isHostel = HOSTEL_NAME.test(name);
    const cls = isHostel ? null : classifyInstitution(name, poi.kind);
    if (!isHostel && !cls) continue;
    const at = proj.project(poi.pos);
    if (distToLines(at[0], at[1], allLines) > ANCHOR_MAX_DIST) continue;
    if (isHostel) hostels.push({ at, name, kind: poi.kind, cls: 'other-edu' });
    else institutions.push({ at, name, kind: poi.kind, cls: cls! });
  }
  return { university, science, institutions, hostels };
}

export interface UniversityRoadJunction {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
  /** Unit direction of the crossing road (north-normalised), when derivable. */
  crossDir: XZ | null;
  /** Crossing road data width, when derivable. */
  crossWidth: number;
}

export interface BridgeSeg { ax: number; az: number; bx: number; bz: number; width: number }

export interface CorridorZone {
  /** Corridor polylines (projected). */
  lines: XZ[][];
  /** Data widths per line (parallel to `lines`). */
  widths: number[];
  /** Road names from the data. */
  names: string[];
  /** Road classes from the data. */
  classes: string[];
  /** Corridor half-width for predicates. */
  halfWidth: number;
  /** Widest data width among the corridor roads. */
  roadWidth: number;
  /** Total corridor length in the dataset (metres). */
  lengthM: number;
  /** Junctions derived from the road graph (data names). */
  junctions: UniversityRoadJunction[];
  /** Bridge-flagged segments of the corridor roads (stream crossings). */
  bridgeSegs: BridgeSeg[];
  /** Polyline centroid (all vertices). */
  centre: XZ;
  /** Overall corridor direction, east-normalised (ux >= 0). */
  dir: XZ;
  /** Corridor bounding box (cheap predicate prefilter). */
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/** A large grass/field area that can carry the football markings. */
export interface PitchCandidate {
  /** Area centroid (projected). */
  cx: number;
  cz: number;
  /** Area size in m². */
  areaM2: number;
  /** Bounding-box extents (metres). */
  w: number;
  d: number;
  /** Data kind/sub of the area (grass/field/pitch). */
  kind: string;
}

export interface UniversityRoadZone {
  /** West corridor (Campus Rd / University Road), null when absent/short. */
  university: CorridorZone | null;
  /** East corridor (Science Campus Road), null when absent/short. */
  science: CorridorZone | null;
  /** Classified institution anchors (carried from the anchors). */
  institutions: EduAnchor[];
  /** Hostel anchors — record-only, never built. */
  hostels: EduAnchor[];
  /** Largest qualifying maidan area near a corridor, or null. */
  pitch: PitchCandidate | null;
}

interface Seg { ax: number; az: number; bx: number; bz: number; name?: string; cls: string; width: number }

function lineLength(line: XZ[]): number {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
}

/** North-normalised unit direction (toward map north, -z). */
function northUnit(dx: number, dz: number): XZ {
  const l = Math.hypot(dx, dz) || 1;
  let ux = dx / l, uz = dz / l;
  if (uz > 0 || (uz === 0 && ux < 0)) { ux = -ux; uz = -uz; }
  return [ux, uz];
}

/**
 * Derive one corridor zone from its anchors: polylines, the
 * corridor band, junctions where other roads meet it
 * (shared vertices of degree ≥ 3 — endpoint counting as in
 * streetDetails — plus geometric segment crossings for
 * datasets without shared vertices), and the bridge-flagged
 * (stream crossing) segments. Crossing names come from the
 * data. Sanity gate: total length ≥ 200 m. Returns null
 * without anchors.
 */
function corridorZone(data: CityData, proj: LocalProjection, anchors: CorridorAnchors, which: 'university' | 'science'): CorridorZone | null {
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
  if (lengthM < CORRIDOR_MIN_LENGTH) return null;
  const centre: XZ = [cx / nv, cz / nv];
  let ux = longest[longest.length - 1][0] - longest[0][0];
  let uz = longest[longest.length - 1][1] - longest[0][1];
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul; uz /= ul;
  if (ux < 0) { ux = -ux; uz = -uz; }
  const dir: XZ = [ux, uz];

  // --- Junctions -------------------------------------------------
  const degree = new Map<string, number>();
  const vertexNames = new Map<string, Set<string>>();
  const vertexCross = new Map<string, { dir: XZ; width: number }>();
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const isCorridorRoad = (r: CityData['roads'][number]) =>
    r.name !== undefined && classifyCorridorRoad(r.name) === which && r.cls !== 'path' && r.cls !== 'service';
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    const isCorridor = isCorridorRoad(r);
    line.forEach(([x, z], i) => {
      const k = key(x, z);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === line.length - 1 ? 1 : 2));
      if (r.name && !isCorridor) {
        let s = vertexNames.get(k);
        if (!s) vertexNames.set(k, (s = new Set()));
        s.add(r.name);
      }
      // Crossing direction from the first non-corridor segment at the vertex.
      if (!isCorridor && !vertexCross.has(k)) {
        const other = i < line.length - 1 ? line[i + 1] : line[i - 1];
        if (other) vertexCross.set(k, { dir: northUnit(other[0] - x, other[1] - z), width: r.width });
      }
    });
  }
  const junctions: UniversityRoadJunction[] = [];
  const addJunction = (x: number, z: number, names: string[], cross: { dir: XZ; width: number } | null) => {
    for (const j of junctions) {
      if (Math.hypot(j.at[0] - x, j.at[1] - z) < 15) {
        for (const n of names) if (!j.names.includes(n)) j.names.push(n);
        if (!j.crossDir && cross) { j.crossDir = cross.dir; j.crossWidth = cross.width; }
        return;
      }
    }
    if (junctions.length < MAX_JUNCTIONS) {
      junctions.push({ at: [x, z], names: [...names], crossDir: cross?.dir ?? null, crossWidth: cross?.width ?? 0 });
    }
  };
  for (const line of lines) {
    for (const [x, z] of line) {
      const k = key(x, z);
      if ((degree.get(k) ?? 0) >= 3) addJunction(x, z, [...(vertexNames.get(k) ?? [])], vertexCross.get(k) ?? null);
    }
  }
  const corrSegs: Seg[] = [];
  lines.forEach((line, li) => {
    for (let i = 1; i < line.length; i++) {
      corrSegs.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: anchors.names[li], cls: anchors.classes[li], width: anchors.widths[li] });
    }
  });
  for (const r of data.roads) {
    if (isCorridorRoad(r)) continue; // the corridor itself
    const line = r.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      const b: Seg = { ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], name: r.name, cls: r.cls, width: r.width };
      for (const a of corrSegs) {
        if (Math.max(a.ax, a.bx) < Math.min(b.ax, b.bx) - 1 || Math.min(a.ax, a.bx) > Math.max(b.ax, b.bx) + 1
          || Math.max(a.az, a.bz) < Math.min(b.az, b.bz) - 1 || Math.min(a.az, a.bz) > Math.max(b.az, b.bz) + 1) continue;
        const d1x = a.bx - a.ax, d1z = a.bz - a.az;
        const d2x = b.bx - b.ax, d2z = b.bz - b.az;
        const den = d1x * d2z - d1z * d2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((b.ax - a.ax) * d2z - (b.az - a.az) * d2x) / den;
        const u = ((b.ax - a.ax) * d1z - (b.az - a.az) * d1x) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        addJunction(a.ax + d1x * t, a.az + d1z * t, b.name ? [b.name] : [], { dir: northUnit(d2x, d2z), width: b.width });
      }
    }
  }
  junctions.sort((p, q) => (p.at[0] - centre[0]) * dir[0] + (p.at[1] - centre[1]) * dir[1]
    - ((q.at[0] - centre[0]) * dir[0] + (q.at[1] - centre[1]) * dir[1]));

  // Bridge-flagged (stream crossing) segments of the corridor roads.
  const bridgeSegs: BridgeSeg[] = [];
  lines.forEach((line, li) => {
    if (!anchors.bridges[li]) return;
    for (let i = 1; i < line.length; i++) {
      bridgeSegs.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], width: anchors.widths[li] });
    }
  });

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const line of lines) for (const [x, z] of line) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const hw = UNIVERSITY_ROAD_HALF_WIDTH;
  return {
    lines,
    widths: anchors.widths,
    names: anchors.names,
    classes: anchors.classes,
    halfWidth: hw,
    roadWidth: Math.max(...anchors.widths),
    lengthM,
    junctions,
    bridgeSegs,
    centre,
    dir,
    bbox: { minX: minX - hw, maxX: maxX + hw, minZ: minZ - hw, maxZ: maxZ + hw },
  };
}

/**
 * The maidan candidate: the largest grass/field/pitch area
 * (≥ 4,000 m²) whose centroid sits within 200 m of the west
 * corridor (the FWU maidan fronts Campus Rd; when only the
 * east corridor derives, it is measured against that one).
 * The markings are drawn only on such data ground — never
 * invented on non-field ground. Returns null without one.
 */
function pitchCandidate(data: CityData, proj: LocalProjection, west: CorridorZone | null, east: CorridorZone | null): PitchCandidate | null {
  const ref = west ?? east;
  if (!ref) return null;
  let best: PitchCandidate | null = null;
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
    if (areaM2 < PITCH_MIN_AREA) continue;
    cx /= ring.length; cz /= ring.length;
    if (distToLines(cx, cz, ref.lines) > PITCH_MAX_DIST) continue;
    if (!best || areaM2 > best.areaM2) {
      best = { cx, cz, areaM2, w: maxX - minX, d: maxZ - minZ, kind: a.sub === 'pitch' ? 'pitch' : a.kind };
    }
  }
  return best;
}

/**
 * Derive the MAH-012 zone: both corridors (each gated
 * independently) plus the classified institution anchors
 * and the maidan candidate. Returns null when neither
 * corridor derives.
 */
export function universityRoadZone(data: CityData, proj: LocalProjection, anchors: UniversityRoadAnchors): UniversityRoadZone | null {
  const university = corridorZone(data, proj, anchors.university, 'university');
  const science = corridorZone(data, proj, anchors.science, 'science');
  if (!university && !science) return null;
  return {
    university, science,
    institutions: anchors.institutions,
    hostels: anchors.hostels,
    pitch: pitchCandidate(data, proj, university, science),
  };
}

/** Shortest distance from (x, z) to one corridor's polylines (Infinity without it). */
export function corridorDistance(x: number, z: number, corridor: CorridorZone | null): number {
  if (!corridor) return Infinity;
  if (x < corridor.bbox.minX || x > corridor.bbox.maxX || z < corridor.bbox.minZ || z > corridor.bbox.maxZ) return Infinity;
  return distToLines(x, z, corridor.lines);
}

/** Shortest distance from (x, z) to either corridor (Infinity without a zone). */
export function universityRoadDistance(x: number, z: number, zone: UniversityRoadZone | null): number {
  if (!zone) return Infinity;
  return Math.min(corridorDistance(x, z, zone.university), corridorDistance(x, z, zone.science));
}

/** True when (x, z) lies inside either corridor band. */
export function inUniversityRoad(x: number, z: number, zone: UniversityRoadZone | null): boolean {
  if (!zone) return false;
  return corridorDistance(x, z, zone.university) <= UNIVERSITY_ROAD_HALF_WIDTH
    || corridorDistance(x, z, zone.science) <= UNIVERSITY_ROAD_HALF_WIDTH;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface UniversityRoadIdlerSpot { at: XZ; face: XZ }
export interface WallSeg { x: number; z: number; len: number; yaw: number }

export interface UniversityRoadLayout {
  /** Pusplal Chowk Y-junction apron where the two corridors
   *  meet (verified junction; extent parametric). Absent
   *  when the data lines do not meet. */
  pusplalApron: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** White football markings on the maidan (verified pitch
   *  ~100×60 m EST; placed only on a qualifying data area). */
  footballPitch: { x: number; z: number; w: number; d: number; yaw: number } | null;
  /** Sunrise compound exterior (photo-verified grey wall +
   *  maroon gate + arch; extent parametric, no lettering). */
  sunrise: { walls: WallSeg[]; gate: { x: number; z: number; yaw: number } } | null;
  /** Concrete parapets along bridge-flagged corridor
   *  segments (verified stream bridge at University Rd SW
   *  end; data-flagged only). */
  streamParapets: WallSeg[];
  /** School frontage treatment at named school/college
   *  anchors (paved slab + bench; parametric, capped — no
   *  walls/gates claimed beyond Sunrise). */
  schoolFrontages: { x: number; z: number; yaw: number }[];
  idlerSpots: UniversityRoadIdlerSpot[];
}

/** Nearest point on a corridor's lines, with line index + arclength. */
function nearestOnCorridor(corridor: CorridorZone, px: number, pz: number): { x: number; z: number; d: number; line: number; s: number; dir: XZ; width: number } {
  let best = { x: px, z: pz, d: Infinity, line: 0, s: 0, dir: [1, 0] as XZ, width: corridor.roadWidth };
  corridor.lines.forEach((line, li) => {
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const segLen = Math.hypot(bx - ax, bz - az);
      const n = nearestOnSeg(px, pz, ax, az, bx, bz);
      if (n.d < best.d) {
        const dl = segLen || 1;
        best = { x: n.x, z: n.z, d: n.d, line: li, s: acc + n.t * segLen, dir: [(bx - ax) / dl, (bz - az) / dl], width: corridor.widths[li] };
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

/** Mid-segment point of a corridor's longest line (idler fallback). */
function corridorMid(corridor: CorridorZone): { x: number; z: number; dir: XZ; width: number } {
  const longest = corridor.lines.reduce((a, b) => (lineLength(a) > lineLength(b) ? a : b));
  const p = pointAlong(longest, lineLength(longest) / 2);
  return { ...p, width: corridor.roadWidth };
}

/** Closest approach between two corridors' polylines (the Pusplal meeting). */
function corridorMeeting(a: CorridorZone, b: CorridorZone): { x: number; z: number; d: number; dir: XZ } | null {
  let best: { x: number; z: number; d: number; dir: XZ } | null = null;
  for (const line of a.lines) {
    for (const [x, z] of line) {
      const n = nearestOnCorridor(b, x, z);
      if (!best || n.d < best.d) best = { x: (x + n.x) / 2, z: (z + n.z) / 2, d: n.d, dir: n.dir };
    }
  }
  return best;
}

/**
 * MAH-012 layout, parametric on the derived zone. Positions
 * follow the verified relative arrangement (see the module
 * header); every placement the imagery cannot pin exactly
 * is flagged estimated in the reference. The Pusplal apron
 * appears only where the two data corridors actually meet;
 * the football markings only on a qualifying grass/field
 * area; the Sunrise compound only at a Sunrise-classified
 * anchor; stream parapets only where the data flags bridge
 * segments; nothing is invented. Idler spots are
 * deterministic so the geometry (poiDetails) and the
 * people (people.ts) agree.
 */
export function universityRoadLayout(zone: UniversityRoadZone): UniversityRoadLayout {
  const idlerSpots: UniversityRoadIdlerSpot[] = [];
  const west = zone.university;
  const east = zone.science;

  // Pusplal Chowk: the verified Y/X meeting of the two
  // roads (~30° between arms). Apron slab at the closest
  // approach of the two data corridors; absent when the
  // lines do not meet within 20 m in the data.
  let pusplalApron: UniversityRoadLayout['pusplalApron'] = null;
  if (west && east) {
    const meet = corridorMeeting(west, east);
    if (meet && meet.d <= 20) {
      pusplalApron = { x: meet.x, z: meet.z, w: 24, d: 16, yaw: Math.atan2(-meet.dir[1], meet.dir[0]) };
      const nn = northNormal(meet.dir);
      idlerSpots.push({ at: [meet.x + nn[0] * 6, meet.z + nn[1] * 6], face: [meet.x, meet.z] });
    }
  }

  // Football pitch markings on the maidan candidate (white
  // lines verified in imagery; sized to the data area,
  // clamped to the ~100×60 m EST pitch).
  let footballPitch: UniversityRoadLayout['footballPitch'] = null;
  if (zone.pitch) {
    const p = zone.pitch;
    const w = Math.min(100, Math.max(40, p.w - 10));
    const d = Math.min(60, Math.max(24, p.d - 10));
    const ref = west ?? east;
    const yaw = ref ? Math.atan2(-ref.dir[1], ref.dir[0]) : 0;
    footballPitch = { x: p.cx, z: p.cz, w, d, yaw };
    idlerSpots.push({ at: [p.cx, p.cz + d / 2 + 4], face: [p.cx, p.cz] });
  }

  // Sunrise compound exterior (photo-verified: grey wall,
  // maroon gate, SUNRISE arch, dirt forecourt; the building
  // itself is the data footprint — exterior treatment
  // only, no lettering modelled).
  let sunrise: UniversityRoadLayout['sunrise'] = null;
  const sunriseAnchor = zone.institutions.find((i) => i.cls === 'sunrise');
  if (sunriseAnchor && (west || east)) {
    const corridor = west && east
      ? (corridorDistance(sunriseAnchor.at[0], sunriseAnchor.at[1], west) <= corridorDistance(sunriseAnchor.at[0], sunriseAnchor.at[1], east) ? west : east)
      : (west ?? east)!;
    const near = nearestOnCorridor(corridor, sunriseAnchor.at[0], sunriseAnchor.at[1]);
    const yaw = Math.atan2(-near.dir[1], near.dir[0]);
    const [cx, cz] = sunriseAnchor.at;
    const W2 = 20, D2 = 15; // half-extents (40 × 30 m, parametric)
    const ux = near.dir[0], uz = near.dir[1];
    const nx = -uz, nz = ux;
    const at = (a: number, b: number): XZ => [cx + ux * a + nx * b, cz + uz * a + nz * b];
    const toRoad = (near.x - cx) * nx + (near.z - cz) * nz >= 0 ? 1 : -1;
    const walls: WallSeg[] = [];
    const segAt = (a: number, b: number, len: number, alongRoad: boolean) => {
      const [x, z] = at(a, b);
      walls.push({ x, z, len, yaw: alongRoad ? yaw : yaw + Math.PI / 2 });
    };
    segAt(0, -toRoad * D2, W2 * 2, true); // back wall
    segAt(-W2, 0, D2 * 2, false); // west wall
    segAt(W2, 0, D2 * 2, false); // east wall
    // Front wall in two runs with a 5 m gate gap at the centre.
    segAt(-(W2 + 2.5) / 2 - 1.25, toRoad * D2, W2 - 2.5, true);
    segAt((W2 + 2.5) / 2 + 1.25, toRoad * D2, W2 - 2.5, true);
    const [gx, gz] = at(0, toRoad * D2);
    sunrise = { walls, gate: { x: gx, z: gz, yaw } };
    idlerSpots.push({ at: [gx, gz], face: [cx, cz] });
  }

  // Stream parapets: low concrete walls at both edges of
  // every bridge-flagged corridor segment (data-flagged
  // only; the snapshot carries none).
  const streamParapets: WallSeg[] = [];
  for (const corridor of [west, east]) {
    if (!corridor) continue;
    for (const seg of corridor.bridgeSegs) {
      if (streamParapets.length >= MAX_STREAM_PARAPETS) break;
      const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const dir: XZ = [dx / len, dz / len];
      const nn = northNormal(dir);
      const off = seg.width / 2 + 0.3;
      const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2;
      const yaw = Math.atan2(-dir[1], dir[0]);
      streamParapets.push({ x: mx + nn[0] * off, z: mz + nn[1] * off, len, yaw });
      if (streamParapets.length < MAX_STREAM_PARAPETS) {
        streamParapets.push({ x: mx - nn[0] * off, z: mz - nn[1] * off, len, yaw });
      }
    }
  }

  // School frontage treatment at named school/college
  // anchors (paved slab + bench facing the nearest corridor
  // road; no walls/gates claimed — Sunrise only).
  const schoolFrontages: UniversityRoadLayout['schoolFrontages'] = [];
  for (const inst of zone.institutions) {
    if (schoolFrontages.length >= MAX_SCHOOL_FRONTAGES) break;
    if (inst.cls !== 'school' && inst.cls !== 'college' && inst.cls !== 'other-edu') continue;
    const corridor = west && east
      ? (corridorDistance(inst.at[0], inst.at[1], west) <= corridorDistance(inst.at[0], inst.at[1], east) ? west : east)
      : (west ?? east);
    if (!corridor) break;
    const near = nearestOnCorridor(corridor, inst.at[0], inst.at[1]);
    schoolFrontages.push({ x: inst.at[0], z: inst.at[1], yaw: yawToward(near.x - inst.at[0], near.z - inst.at[1]) });
  }

  // Idler fallbacks (ordinary public activity only):
  // institution frontage, else mid-corridor shopfronts.
  if (idlerSpots.length < 3) {
    const first = schoolFrontages[0];
    if (first) {
      idlerSpots.push({ at: [first.x, first.z], face: [first.x + Math.sin(first.yaw) * 5, first.z + Math.cos(first.yaw) * 5] });
    }
  }
  if (idlerSpots.length < 3 && west) {
    const mid = corridorMid(west);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x - nn[0] * off, mid.z - nn[1] * off], face: [mid.x, mid.z] });
  }
  if (idlerSpots.length < 3 && east) {
    const mid = corridorMid(east);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x + nn[0] * off, mid.z + nn[1] * off], face: [mid.x, mid.z] });
  }
  if (idlerSpots.length < 3 && west) {
    const mid = corridorMid(west);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x + nn[0] * off, mid.z + nn[1] * off], face: [mid.x, mid.z] });
  }

  return { pusplalApron, footballPitch, sunrise, streamParapets, schoolFrontages, idlerSpots: idlerSpots.slice(0, 3) };
}
