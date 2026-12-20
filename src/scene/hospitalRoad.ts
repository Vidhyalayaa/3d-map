import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-011 — Hospital Road and Medical Facilities
 * (see docs/areas/MAH-011-GEOGRAPHIC-REFERENCE.md).
 *
 * The 2026-11-30 imagery study (MAH-011-verification-notes.md)
 * corrected the earlier single-road picture: there are TWO
 * distinct parallel E–W roads ~150–180 m apart, and prior
 * studies had merged them.
 *
 * UPPER = Hospital Road (अस्पताल रोड, OSM Way 249854464):
 * Airport Rd junction (W) → SE through the bazaar grid
 * (Street 5/4, Galli 3, Street-1) → bridge/culvert segment
 * (OSM Way 477239675, bridge=yes) → Hospital Chowk
 * (28.9651313, 80.1849164; Hospital Link joins from N;
 * zebras on 3 arms; triangular splitter island NW corner)
 * → past the Government Veterinary Hospital → Y-merge with
 * the Airport Rd SE diagonal (~28.9648, 80.1890 EST) →
 * Jhilke Chowk (28.9649573, 80.1915365) → NE to NH01.
 * Length ~2.0–2.2 km EST; built-up segment Campus Rd →
 * Jhilke ~1.1 km EST. Carriageway ~6.5–8.0 m EST (±1.5 m),
 * 2 lanes, NO median, B/W kerbs + raised footpaths both
 * sides near Hospital Chowk, intermittent verges/open
 * drains elsewhere. Ward boundary Bhimdatta-04/18 follows it.
 *
 * LOWER = Eye Hospital Marg (आँखा अस्पताल मार्ग, OSM Way
 * 1106794017): Campus Rd triangle apex → Shalghadi Rd
 * (28.9636, 80.1821) → Eye Hospital (S side) → Sunil lane →
 * SE curve along the Mahakali compound S wall + Eco Park
 * forest edge → Healthpost N–S road. Length ~0.65 km EST,
 * ~5.5–7.0 m, no median. The Eye Hospital fronts THIS road,
 * NOT Hospital Road (MAH-008 owns its compound).
 *
 * Medical facilities are verified SEPARATELY and never
 * merged: Shaubhagya Medico, Himal Dental Hospital,
 * Wellcare Pharmacy and JK Medicare front Hospital Road;
 * the Government Veterinary Hospital is ANIMAL care and is
 * classified separately from human medical; the Mahakali
 * Provincial Hospital is ONE compound BETWEEN the two roads
 * (AREA-004 — record-only here, hospital.ts untouched, its
 * torana gate over the access loop is never duplicated);
 * Nepal Red Cross is TWO facilities (Blood Transfusion on
 * the compound's N edge; district office/warehouse W of the
 * compound — record-only); Mahakali Optical fronts Hospital
 * Link, not Hospital Road. "Sunil Bakery" and Jyoti
 * Community Center are UNVERIFIED (not modelled/plotted).
 * NO ambulances were verified — none are invented; no
 * departments, patients, or signs are invented.
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. The two corridors are name-classified
 * SEPARATELY: an Eye-named road never anchors the Hospital
 * corridor and vice versa (test-asserted), and "Hospital
 * Link" anchors NEITHER corridor — it is a connector,
 * recorded as a junction name only. Medical POI anchors are
 * name-classified (pharmacy/medico/medicare/dental/optical
 * patterns; veterinary separate; Provincial/Zonal and the
 * Eye Hospital record-only) and gated to ≤150 m of a
 * corridor line. Without a named corridor road there is no
 * zone — no unnamed-continuation fallback is invented. The
 * bundled snapshot carries both named roads (अस्पताल रोड +
 * आँखा अस्पताल मार्ग, 8 segments each, 6.6 m) but ZERO
 * medical POIs and zero bridge-flagged roads, so the
 * corridors derive in the snapshot while facility anchors
 * and culvert parapets live in the streamed world + demo.
 *
 * Boundary ownership: MAH-001/002 own the bazaar grid
 * interior (Hospital Rd's grid segment frontages keep their
 * treatment); MAH-004 owns the Municipality compound N of
 * Hospital Chowk; MAH-005 owns the Court compound set back
 * N; MAH-008 owns the Eye Hospital compound S of Eye Marg;
 * AREA-004 owns the Mahakali compound between the roads
 * (interior + torana untouched); MAH-010 owns the Airport
 * Rd SE diagonal beyond the Y-merge. MAH-011 owns the two
 * carriageways + kerbs/footpaths + frontage treatment +
 * the inter-road block's exterior lines (Sunil lane, NRCS
 * exterior, Veterinary exterior). Every MAH-011 system
 * yields to all earlier zone masks — see the wiring in
 * traffic.ts / streetDetails.ts / people.ts / landscape.ts /
 * powerDetails.ts. MAH-001–010 geometry and counts are
 * untouched.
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
  /** Bridge flags per line (parallel to `lines`) — culvert segments. */
  bridges: boolean[];
}

export interface MedicalAnchor {
  /** Projected POI position. */
  at: XZ;
  /** POI name from the data (never invented). */
  name: string;
  /** POI kind from the data. */
  kind: string;
}

export interface HospitalRoadAnchors {
  /** Hospital Road (upper) anchor roads. */
  hospital: CorridorAnchors;
  /** Eye Hospital Marg (lower) anchor roads. */
  eye: CorridorAnchors;
  /** Human medical POIs (pharmacy/medico/medicare/dental/optical) near a corridor. */
  medical: MedicalAnchor[];
  /** Veterinary POIs (ANIMAL care — always separate from human medical). */
  veterinary: MedicalAnchor[];
  /** Red Cross / blood-transfusion POIs — record-only, never built. */
  redCross: MedicalAnchor[];
  /**
   * Name-classified Provincial/Zonal hospital POI (AREA-004's
   * anchor), record-only: classified so the inventory and
   * tests can prove the facilities stay distinct. MAH-011
   * builds nothing here and never modifies hospital.ts.
   */
  provincial: XZ | null;
  /**
   * Name-classified Eye Hospital POI (MAH-008's anchor),
   * record-only: MAH-011 builds nothing here and never
   * modifies eyeHospital.ts.
   */
  eyeHospital: XZ | null;
}

const NO_CORRIDOR: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
const NO_ANCHORS: HospitalRoadAnchors = {
  hospital: NO_CORRIDOR, eye: NO_CORRIDOR,
  medical: [], veterinary: [], redCross: [], provincial: null, eyeHospital: null,
};

/**
 * Eye Hospital Marg road pattern. Matches "आँखा अस्पताल मार्ग",
 * "Eye Hospital Marg/Road", "Aakha Aspatal …" — the same
 * narrow pattern eyeHospital.ts uses for the POI. Checked
 * FIRST so an Eye-named road can never anchor the Hospital
 * corridor.
 */
const EYE_MARG_NAME = /आँखा\s*अस्पताल|eye\s*hospital|aakha\s*aspatal/i;

/**
 * Hospital Road pattern. Matches "अस्पताल रोड", "अस्पताल सडक",
 * "Hospital Road", "Hospital Rd" — but NOT "Hospital Link"
 * (the connector: no road/rd suffix) and never an Eye-named
 * road (the eye pattern is checked first). "आँखा अस्पताल मार्ग"
 * cannot match: अस्पताल is followed by मार्ग, not रोड/सडक.
 */
const HOSPITAL_ROAD_NAME = /अस्पताल\s*(रोड|सडक)|hospital\s*(road|rd\b)/i;

/** Hospital Link pattern — junction-name gate only; never an anchor. */
const HOSPITAL_LINK_NAME = /hospital\s*link/i;

/** Veterinary POI pattern (ANIMAL care — checked before every human class). */
const VETERINARY_NAME = /veterinary|पशु\s*अस्पताल|पशु\s*चिकित्सा/i;
/** Provincial/Zonal hospital POI pattern (record-only — AREA-004's anchor). */
const PROVINCIAL_NAME = /provincial\s*hospital|zonal\s*hospital|प्रादेशिक\s*अस्पताल/i;
/** Red Cross / blood-transfusion POI pattern (record-only). */
const RED_CROSS_NAME = /red\s*cross|blood\s*transfusion|रेडक्रस/i;
/**
 * Human medical POI pattern (pharmacies + small clinics on
 * the verified frontages: Shaubhagya Medico, Wellcare
 * Pharmacy, JK Medicare, Himal Dental Hospital, Mahakali
 * Optical). "Medical Hall" is deliberately NOT matched —
 * Prashant Medical Hall is UNVERIFIED in the imagery study
 * and is not plotted.
 */
const MEDICAL_NAME = /pharmacy|medico|medicare|dental|optical|औषधि/i;

/** Corridor half-width for the density systems (carriageway +
 *  kerbs/footpaths + one plot of frontage; the two roads sit
 *  ~150–180 m apart, so 45 m bands never merge across the
 *  Mahakali compound between them). */
export const HOSPITAL_ROAD_HALF_WIDTH = 45;
/** A named stub shorter than this is not a corridor. */
const CORRIDOR_MIN_LENGTH = 200;
/** Junction list cap per corridor (inventory + layout anchors). */
const MAX_JUNCTIONS = 48;
/** Medical anchors must sit within this of a corridor centreline. */
const ANCHOR_MAX_DIST = 150;
/** Pharmacy frontage treatment cap (poiDetails). */
export const MAX_PHARMACY_FRONTAGES = 12;
/** Culvert parapet cap (poiDetails). */
export const MAX_CULVERT_PARAPETS = 24;

/** Which corridor a road name belongs to (null = neither). */
export function classifyCorridorRoad(name: string | undefined): 'hospital' | 'eye' | null {
  if (!name) return null;
  if (EYE_MARG_NAME.test(name)) return 'eye';
  if (HOSPITAL_ROAD_NAME.test(name)) return 'hospital';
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
 * Classify the MAH-011 anchors from the dataset: the two
 * corridors' named roads (kept strictly separate), and the
 * medical POIs near them (veterinary separate; Provincial/
 * Zonal + Eye Hospital + Red Cross record-only). No
 * fallback to unnamed roads or generic hospital POIs —
 * without a named corridor road there are no anchors at
 * all (nothing invented).
 */
export function hospitalRoadAnchors(data: CityData, proj: LocalProjection): HospitalRoadAnchors {
  const hospital: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
  const eye: CorridorAnchors = { lines: [], widths: [], names: [], classes: [], bridges: [] };
  for (const r of data.roads) {
    if (r.cls === 'path' || r.cls === 'service' || !r.name) continue;
    const which = classifyCorridorRoad(r.name);
    if (!which) continue;
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    const target = which === 'hospital' ? hospital : eye;
    target.lines.push(line);
    target.widths.push(r.width);
    target.names.push(r.name);
    target.classes.push(r.cls);
    target.bridges.push(r.bridge);
  }
  if (!hospital.lines.length && !eye.lines.length) return NO_ANCHORS;
  const allLines = [...hospital.lines, ...eye.lines];
  const medical: MedicalAnchor[] = [];
  const veterinary: MedicalAnchor[] = [];
  const redCross: MedicalAnchor[] = [];
  let provincial: XZ | null = null;
  let provincialD = ANCHOR_MAX_DIST;
  let eyeHospital: XZ | null = null;
  let eyeHospitalD = ANCHOR_MAX_DIST;
  for (const poi of data.pois) {
    if (!poi.name) continue;
    const at = proj.project(poi.pos);
    const d = distToLines(at[0], at[1], allLines);
    if (d > ANCHOR_MAX_DIST) continue;
    if (VETERINARY_NAME.test(poi.name)) {
      veterinary.push({ at, name: poi.name, kind: poi.kind });
    } else if (PROVINCIAL_NAME.test(poi.name)) {
      if (d <= provincialD) { provincialD = d; provincial = at; }
    } else if (EYE_MARG_NAME.test(poi.name)) {
      if (d <= eyeHospitalD) { eyeHospitalD = d; eyeHospital = at; }
    } else if (RED_CROSS_NAME.test(poi.name)) {
      redCross.push({ at, name: poi.name, kind: poi.kind });
    } else if (MEDICAL_NAME.test(poi.name)) {
      medical.push({ at, name: poi.name, kind: poi.kind });
    }
  }
  return { hospital, eye, medical, veterinary, redCross, provincial, eyeHospital };
}

export interface HospitalRoadJunction {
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
  junctions: HospitalRoadJunction[];
  /** Bridge-flagged segments of the corridor roads (culverts). */
  bridgeSegs: BridgeSeg[];
  /** Polyline centroid (all vertices). */
  centre: XZ;
  /** Overall corridor direction, east-normalised (ux >= 0). */
  dir: XZ;
  /** Corridor bounding box (cheap predicate prefilter). */
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface HospitalRoadZone {
  /** Hospital Road (upper) corridor, null when absent/short. */
  hospital: CorridorZone | null;
  /** Eye Hospital Marg (lower) corridor, null when absent/short. */
  eye: CorridorZone | null;
  /** Classified medical POI anchors (carried from the anchors). */
  medical: MedicalAnchor[];
  veterinary: MedicalAnchor[];
  redCross: MedicalAnchor[];
  provincial: XZ | null;
  eyeHospital: XZ | null;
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
 * (culvert) segments. Crossing names come from the data.
 * Sanity gate: total length ≥ 200 m. Returns null without
 * anchors.
 */
function corridorZone(data: CityData, proj: LocalProjection, anchors: CorridorAnchors, which: 'hospital' | 'eye'): CorridorZone | null {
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
  const junctions: HospitalRoadJunction[] = [];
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

  // Bridge-flagged (culvert) segments of the corridor roads.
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
  const hw = HOSPITAL_ROAD_HALF_WIDTH;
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
 * Derive the MAH-011 zone: both corridors (each gated
 * independently) plus the classified medical anchors.
 * Returns null when neither corridor derives.
 */
export function hospitalRoadZone(data: CityData, proj: LocalProjection, anchors: HospitalRoadAnchors): HospitalRoadZone | null {
  const hospital = corridorZone(data, proj, anchors.hospital, 'hospital');
  const eye = corridorZone(data, proj, anchors.eye, 'eye');
  if (!hospital && !eye) return null;
  return {
    hospital, eye,
    medical: anchors.medical,
    veterinary: anchors.veterinary,
    redCross: anchors.redCross,
    provincial: anchors.provincial,
    eyeHospital: anchors.eyeHospital,
  };
}

/** Shortest distance from (x, z) to one corridor's polylines (Infinity without it). */
export function corridorDistance(x: number, z: number, corridor: CorridorZone | null): number {
  if (!corridor) return Infinity;
  if (x < corridor.bbox.minX || x > corridor.bbox.maxX || z < corridor.bbox.minZ || z > corridor.bbox.maxZ) return Infinity;
  return distToLines(x, z, corridor.lines);
}

/** Shortest distance from (x, z) to either corridor (Infinity without a zone). */
export function hospitalRoadDistance(x: number, z: number, zone: HospitalRoadZone | null): number {
  if (!zone) return Infinity;
  return Math.min(corridorDistance(x, z, zone.hospital), corridorDistance(x, z, zone.eye));
}

/** True when (x, z) lies inside either corridor band. */
export function inHospitalRoad(x: number, z: number, zone: HospitalRoadZone | null): boolean {
  if (!zone) return false;
  return corridorDistance(x, z, zone.hospital) <= HOSPITAL_ROAD_HALF_WIDTH
    || corridorDistance(x, z, zone.eye) <= HOSPITAL_ROAD_HALF_WIDTH;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface HospitalRoadIdlerSpot { at: XZ; face: XZ }
export interface WallSeg { x: number; z: number; len: number; yaw: number }

export interface HospitalRoadLayout {
  /** Triangular splitter island at Hospital Chowk (verified NW
   *  corner; extent parametric). Name-gated (Hospital Link). */
  splitterIsland: { x: number; z: number; r: number; yaw: number } | null;
  /** Bus shelter, east side of Hospital Link just north of the
   *  chowk (verified red/blue roof; chainage parametric). */
  busShelter: { x: number; z: number; yaw: number } | null;
  /** Concrete culvert parapets along bridge-flagged corridor
   *  segments (verified: Hospital Rd bridge segment + Eye Marg
   *  culvert; data-flagged only). */
  culvertParapets: WallSeg[];
  /** Veterinary compound exterior (verified walled compound,
   *  gate N, open waiting shed; extent parametric). */
  veterinary: { walls: WallSeg[]; gate: { x: number; z: number; yaw: number }; shed: { x: number; z: number; len: number; dep: number; yaw: number } } | null;
  /** Pharmacy shopfront treatment at named medical POIs
   *  (slab + awning; parametric, capped). */
  pharmacyFrontages: { x: number; z: number; yaw: number }[];
  idlerSpots: HospitalRoadIdlerSpot[];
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

/** East-side normal of a road direction (toward map east, +x). */
function eastNormal(dir: XZ): XZ {
  const n1: XZ = [-dir[1], dir[0]];
  const n2: XZ = [dir[1], -dir[0]];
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

/**
 * MAH-011 layout, parametric on the derived zone. Positions
 * follow the verified relative arrangement (see the module
 * header); every placement the imagery cannot pin exactly
 * is flagged estimated in the reference. Name-gated items
 * (splitter island, bus shelter) appear only where the data
 * carries the Hospital Link junction name; culvert
 * parapets only where the data flags bridge segments;
 * nothing is invented. Idler spots are deterministic so the
 * geometry (poiDetails) and the people (people.ts) agree.
 */
export function hospitalRoadLayout(zone: HospitalRoadZone): HospitalRoadLayout {
  const idlerSpots: HospitalRoadIdlerSpot[] = [];
  const hosp = zone.hospital;
  const eye = zone.eye;

  // Hospital Chowk: the Hospital-Link-named junction on the
  // Hospital corridor (verified 4-way, zebras on 3 arms —
  // roads.ts' generic junction treatment — triangular
  // splitter island NW corner; the bus shelter sits on the
  // east side of Hospital Link just north of the chowk).
  let splitterIsland: HospitalRoadLayout['splitterIsland'] = null;
  let busShelter: HospitalRoadLayout['busShelter'] = null;
  const chowkJ = hosp?.junctions.find((j) => j.names.some((n) => HOSPITAL_LINK_NAME.test(n)));
  if (hosp && chowkJ) {
    const near = nearestOnCorridor(hosp, chowkJ.at[0], chowkJ.at[1]);
    const nn = northNormal(near.dir);
    // NW corner: north side, west of the junction centre.
    const ix = chowkJ.at[0] + nn[0] * (near.width / 2 - 0.5) - near.dir[0] * 5;
    const iz = chowkJ.at[1] + nn[1] * (near.width / 2 - 0.5) - near.dir[1] * 5;
    splitterIsland = { x: ix, z: iz, r: 3.2, yaw: Math.atan2(-near.dir[1], near.dir[0]) };
    if (chowkJ.crossDir) {
      const cd = chowkJ.crossDir;
      const en = eastNormal(cd);
      const off = (chowkJ.crossWidth || near.width) / 2 + 2.2;
      const sx = chowkJ.at[0] + cd[0] * (near.width / 2 + 18) + en[0] * off;
      const sz = chowkJ.at[1] + cd[1] * (near.width / 2 + 18) + en[1] * off;
      busShelter = { x: sx, z: sz, yaw: yawToward(-en[0], -en[1]) };
    }
    // Idlers: chowk corner by the island + the hospital
    // forecourt mouth (SE corner, the access-loop side).
    idlerSpots.push({ at: [ix + nn[0] * 2, iz + nn[1] * 2], face: chowkJ.at });
    idlerSpots.push({
      at: [chowkJ.at[0] - nn[0] * (near.width / 2 + 2) + near.dir[0] * 4, chowkJ.at[1] - nn[1] * (near.width / 2 + 2) + near.dir[1] * 4],
      face: chowkJ.at,
    });
  }

  // Culvert parapets: low concrete walls at both edges of
  // every bridge-flagged corridor segment (data-flagged
  // only; the snapshot carries none).
  const culvertParapets: WallSeg[] = [];
  for (const corridor of [hosp, eye]) {
    if (!corridor) continue;
    for (const seg of corridor.bridgeSegs) {
      if (culvertParapets.length >= MAX_CULVERT_PARAPETS) break;
      const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const dir: XZ = [dx / len, dz / len];
      const nn = northNormal(dir);
      const off = seg.width / 2 + 0.3;
      const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2;
      const yaw = Math.atan2(-dir[1], dir[0]);
      culvertParapets.push({ x: mx + nn[0] * off, z: mz + nn[1] * off, len, yaw });
      if (culvertParapets.length < MAX_CULVERT_PARAPETS) {
        culvertParapets.push({ x: mx - nn[0] * off, z: mz - nn[1] * off, len, yaw });
      }
    }
  }

  // Veterinary compound exterior (verified: walled compound,
  // gate on the road side, open waiting shed; the building
  // itself is the data footprint — exterior treatment only).
  let veterinary: HospitalRoadLayout['veterinary'] = null;
  const vetAnchor = zone.veterinary[0];
  if (vetAnchor && (hosp || eye)) {
    const corridor = hosp ?? eye!;
    const near = nearestOnCorridor(corridor, vetAnchor.at[0], vetAnchor.at[1]);
    const yaw = Math.atan2(-near.dir[1], near.dir[0]);
    const [cx, cz] = vetAnchor.at;
    const W2 = 17, D2 = 13; // half-extents (34 × 26 m, parametric)
    const ux = near.dir[0], uz = near.dir[1];
    const nx = -uz, nz = ux;
    const at = (a: number, b: number): XZ => [cx + ux * a + nx * b, cz + uz * a + nz * b];
    // Gate on the side facing the road (toward the nearest corridor point).
    const toRoad = (near.x - cx) * nx + (near.z - cz) * nz >= 0 ? 1 : -1;
    const walls: WallSeg[] = [];
    const segAt = (a: number, b: number, len: number, alongRoad: boolean) => {
      const [x, z] = at(a, b);
      walls.push({ x, z, len, yaw: alongRoad ? yaw : yaw + Math.PI / 2 });
    };
    segAt(0, -toRoad * D2, W2 * 2, true); // back wall
    segAt(-W2, 0, D2 * 2, false); // west wall
    segAt(W2, 0, D2 * 2, false); // east wall
    // Front wall in two runs with a 4 m gate gap at the centre.
    segAt(-(W2 + 2) / 2 - 1, toRoad * D2, W2 - 2, true);
    segAt((W2 + 2) / 2 + 1, toRoad * D2, W2 - 2, true);
    const [gx, gz] = at(0, toRoad * D2);
    const [shx, shz] = at(-W2 + 6, -toRoad * (D2 - 5));
    veterinary = {
      walls,
      gate: { x: gx, z: gz, yaw },
      shed: { x: shx, z: shz, len: 6, dep: 4, yaw },
    };
  }

  // Pharmacy shopfront treatment at named medical POIs
  // (slab + awning facing the nearest corridor road).
  const pharmacyFrontages: HospitalRoadLayout['pharmacyFrontages'] = [];
  for (const m of zone.medical) {
    if (pharmacyFrontages.length >= MAX_PHARMACY_FRONTAGES) break;
    const corridor = hosp && eye
      ? (corridorDistance(m.at[0], m.at[1], hosp) <= corridorDistance(m.at[0], m.at[1], eye) ? hosp : eye)
      : (hosp ?? eye);
    if (!corridor) break;
    const near = nearestOnCorridor(corridor, m.at[0], m.at[1]);
    pharmacyFrontages.push({ x: m.at[0], z: m.at[1], yaw: yawToward(near.x - m.at[0], near.z - m.at[1]) });
  }

  // Idler fallbacks (ordinary public activity only): the
  // pharmacy frontage, else mid-corridor shopfronts.
  if (idlerSpots.length < 3) {
    const firstPharmacy = pharmacyFrontages[0];
    if (firstPharmacy) {
      idlerSpots.push({ at: [firstPharmacy.x, firstPharmacy.z], face: [firstPharmacy.x + Math.sin(firstPharmacy.yaw) * 5, firstPharmacy.z + Math.cos(firstPharmacy.yaw) * 5] });
    }
  }
  if (idlerSpots.length < 3 && hosp) {
    const mid = corridorMid(hosp);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x - nn[0] * off, mid.z - nn[1] * off], face: [mid.x, mid.z] });
  }
  if (idlerSpots.length < 3 && eye) {
    const mid = corridorMid(eye);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x + nn[0] * off, mid.z + nn[1] * off], face: [mid.x, mid.z] });
  }
  if (idlerSpots.length < 3 && hosp) {
    const mid = corridorMid(hosp);
    const nn = northNormal(mid.dir);
    const off = mid.width / 2 + 1.5;
    idlerSpots.push({ at: [mid.x + nn[0] * off, mid.z + nn[1] * off], face: [mid.x, mid.z] });
  }

  return { splitterIsland, busShelter, culvertParapets, veterinary, pharmacyFrontages, idlerSpots: idlerSpots.slice(0, 3) };
}
