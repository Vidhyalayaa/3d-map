import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';
import { highwayAnchors } from './highwayFrontage';

/**
 * MAH-015 — Madan Chowk (single-n) and the NH01 canal bridge
 * (see docs/areas/MAH-015-GEOGRAPHIC-REFERENCE.md).
 *
 * This is the NH01 (Mahendra Rajmarg) × Mahakali Canal bridge
 * junction at the NW terminus of the MAH-009 corridor
 * (bridge centre 28.975246, 80.171375; Google pin
 * 28.9754402, 80.1710071 on the NW approach). It is NOT
 * Madann Chowk (double-n, MAH-007, the bazaar NW junction
 * ~1.23 km SE) — the two are never merged or confused, and
 * the name classifiers below keep them separate
 * (test-asserted, as MAH-007 did). The local spoken name at
 * the NH01 junction remains UNVERIFIED (no signboard seen;
 * OSM carries no Madan Chowk there; web sources attach
 * "Madan Chowk" chiefly to the bazaar junction) — the zone
 * therefore anchors on the verified physical form, not on
 * a name: a bridge-flagged Mahendra Highway segment (OSM
 * way 1090311736, ~41 m, layer 1) and/or a Mahendra ×
 * canal-waterway crossing, with side-arm junctions around
 * the bridge ends (north-bank canal-side unclassified road
 * joining the NW approach at an acute angle; residential
 * road ending at the SE bridge end; paths to the south
 * bank). Imagery (Google Maps satellite + Google Earth
 * 1/17/2025 + Street View Sep 2024, MAH-007 §7 / MAH-009
 * studies, cross-checked against fresh OSM 2026-12-08):
 * skewed Y / staggered T, NO island/statue/signals/zebra,
 * white concrete post-and-rail parapet, green direction
 * sign (text illegible — plain board), tall multi-head
 * floodlight pole, widened dirt/paved apron with timber
 * piles on the north side, dirt shoulders, leaning
 * poles/wires, tin-roof 1-storey shops north (Brahmdev
 * market strip), Shiv Mandir south-east of the bridge.
 * Canal water ~16–20 m wide (estimate); NH01 paved
 * 7.5–9.0 m ±1.5 m, 2 lanes, no median (MAH-009).
 *
 * Anchors are derived from data only — no hardcoded
 * coordinates. Candidates are (a) bridge-flagged
 * Mahendra-named highway segments and (b) geometric
 * crossings of Mahendra-named highway lines with data
 * waterways; a candidate must sit within 60 m of a data
 * waterway (the canal) and have at least one side-arm
 * junction within 150 m. Scoring prefers bridge-flagged
 * candidates, then more side arms, then a single-n Madan
 * Chowk POI nearby (never a double-n Madann POI), then
 * the westernmost candidate (the town's canal bridge is
 * the corridor's NW terminus). Without a Mahendra-named
 * highway there is no anchor and the zone is null — the
 * bundled snapshot stops south of NH01, so the zone lives
 * in the streamed world + demo (the demo Mahendra Highway
 * crosses the demo river waterway), same honest
 * non-coverage pattern as MAH-003/004/005/008/009.
 *
 * Boundary ownership: MAH-009 owns the NH01 corridor
 * treatment (carriageway, shoulders, frontage plots,
 * apron opposite the Bus Park, shelter/sign/tempus);
 * MAH-003 owns the Bus Park block + spillover buses;
 * MAH-007 owns Madann Chowk. MAH-015 owns only the
 * bridge-end junction detail inside its disc (parapet
 * post-and-rail dressing, abutment wing walls, approach
 * kerb blocks, direction sign, floodlight, NW dirt apron
 * + timber piles, canal-bank stones) and yields to every
 * earlier zone mask in the density systems
 * (skipEarlier015 + OR'd boosts + appended tiers).
 * MAH-001–014 geometry and counts are untouched.
 *
 * Signboards + planting extension (user direction
 * 2026-12-08, reference §10): the verified green
 * direction sign is refined (brackets, border frame,
 * weathering — still plain, no lettering); two NH01
 * route-marker posts (verified corridor sign type,
 * MAH-009 notes; plain board, placement parametric);
 * canal-bank shrubs/grass, apron-edge + approach-verge
 * shrubs, temple-corner shrubs, and parametric mature
 * corner trees (imagery: vegetated banks, scattered
 * mature broadleaf; fresh OSM maps no sign nodes and no
 * trees at the junction — positions parametric, species
 * unclaimed, data trees never moved or removed).
 */

/** Single-n Madan Chowk name pattern — never matches Madann. */
const MADAN_NAME = /(?<!n)madan(?!n)\s*chowk|मदन\s*चोक/i;
/** Double-n Madann Chowk (MAH-007) — must never classify here. */
const MADANN_NAME = /madann\s*chowk/i;

export function isMadanChowkName(name: string | undefined): boolean {
  return !!name && MADAN_NAME.test(name) && !MADANN_NAME.test(name);
}

export function isMadannChowkName(name: string | undefined): boolean {
  return !!name && MADANN_NAME.test(name);
}

/** Disc radius around the bridge centre (junction + frontages). */
export const MADAN_RADIUS = 130;
/** A candidate further than this from a data waterway is not the canal bridge. */
const CANAL_GATE = 60;
/** Side-arm junctions are counted within this radius of the candidate. */
const ARM_RADIUS = 150;

export interface MadanArm {
  at: XZ;
  /** Crossing road names from the data (never invented). */
  names: string[];
  /** Road classes meeting here (data). */
  classes: string[];
}

export interface MadanAnchors {
  /** Mahendra-named highway polylines (MAH-009's anchor roads). */
  highway: XZ[][];
  highwayWidths: number[];
  /** Bridge-flagged Mahendra segments (projected endpoints). */
  bridgeSegs: { a: XZ; b: XZ; width: number }[];
  /** Data waterway polylines (the canal). */
  waterways: XZ[][];
  waterwayWidths: number[];
  /** Single-n Madan Chowk POIs (never double-n). */
  madanPois: { at: XZ; name: string }[];
  /** Temple / school / shop POIs near the highway (frontage anchors). */
  frontagePois: { at: XZ; name: string; kind: string }[];
}

const NO_ANCHORS: MadanAnchors = {
  highway: [], highwayWidths: [], bridgeSegs: [], waterways: [], waterwayWidths: [],
  madanPois: [], frontagePois: [],
};

const HIGHWAY_CLASSES = new Set(['motorway', 'primary', 'secondary']);
const HIGHWAY_NAME = /mahendra(?![a-z])|महेन्द्र(?!नगर)/i;

/**
 * Classify the MAH-015 anchors from the dataset. The highway
 * reuses MAH-009's name classification; bridge segments must
 * be bridge-flagged AND Mahendra-named (a generic flyover
 * never anchors). POI names are evidence only.
 */
export function madanChowkAnchors(data: CityData, proj: LocalProjection): MadanAnchors {
  const hw = highwayAnchors(data, proj);
  if (!hw.lines.length) return NO_ANCHORS;
  const bridgeSegs: MadanAnchors['bridgeSegs'] = [];
  for (const r of data.roads) {
    if (!r.bridge || !r.name || !HIGHWAY_NAME.test(r.name) || !HIGHWAY_CLASSES.has(r.cls)) continue;
    const line = r.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      bridgeSegs.push({ a: line[i - 1], b: line[i], width: r.width });
    }
  }
  const waterways: XZ[][] = [];
  const waterwayWidths: number[] = [];
  for (const w of data.waterways) {
    const line = w.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    waterways.push(line);
    waterwayWidths.push(w.width);
  }
  const madanPois: MadanAnchors['madanPois'] = [];
  const frontagePois: MadanAnchors['frontagePois'] = [];
  for (const poi of data.pois) {
    const at = proj.project(poi.pos);
    if (isMadanChowkName(poi.name)) madanPois.push({ at, name: poi.name });
    if (['place_of_worship', 'hindu', 'school', 'college', 'marketplace', 'cafe', 'restaurant'].includes(poi.kind)) {
      frontagePois.push({ at, name: poi.name, kind: poi.kind });
    }
  }
  return {
    highway: hw.lines, highwayWidths: hw.widths, bridgeSegs,
    waterways, waterwayWidths, madanPois, frontagePois,
  };
}

export interface MadanZone {
  /** Bridge centre (candidate point). */
  centre: XZ;
  /** Disc radius for predicates. */
  radius: number;
  /** Highway direction at the bridge, east-normalised. */
  dir: XZ;
  /** Bridge segment endpoints (data bridge segment, else crossing ±20 m). */
  bridgeA: XZ;
  bridgeB: XZ;
  bridgeWidth: number;
  /** True when the anchor is a data bridge-flagged segment. */
  bridgeFlagged: boolean;
  /** Canal polyline nearest the bridge (clipped points inside ~2×radius). */
  canal: XZ[];
  canalWidth: number;
  /** Side-arm junctions within ARM_RADIUS (data names/classes). */
  arms: MadanArm[];
  /** Frontage POIs inside the disc. */
  frontagePois: MadanAnchors['frontagePois'];
}

function segDist(px: number, pz: number, a: XZ, b: XZ): { d: number; x: number; z: number; t: number } {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  const x = a[0] + dx * t, z = a[1] + dz * t;
  return { d: Math.hypot(px - x, pz - z), x, z, t };
}

function lineDist(px: number, pz: number, line: XZ[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, segDist(px, pz, line[i - 1], line[i]).d);
  return best;
}

function segIntersect(a: XZ, b: XZ, c: XZ, d: XZ): XZ | null {
  const d1x = b[0] - a[0], d1z = b[1] - a[1];
  const d2x = d[0] - c[0], d2z = d[1] - c[1];
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * d2z - (c[1] - a[1]) * d2x) / den;
  const u = ((c[0] - a[0]) * d1z - (c[1] - a[1]) * d1x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + d1x * t, a[1] + d1z * t];
}

/**
 * Derive the MAH-015 zone: pick the best canal-bridge
 * candidate on the Mahendra Highway (see module header for
 * scoring), then collect its side-arm junctions and canal
 * line. Returns null without a qualifying candidate.
 */
export function madanChowkZone(data: CityData, proj: LocalProjection, anchors: MadanAnchors): MadanZone | null {
  if (!anchors.highway.length || !anchors.waterways.length) return null;

  // Side-arm junctions: shared vertices (degree ≥ 3) and
  // geometric crossings where a non-highway road meets the
  // highway — the MAH-009 junction derivation, local copy so
  // MAH-009 stays untouched.
  const degree = new Map<string, number>();
  const vertexInfo = new Map<string, { names: Set<string>; classes: Set<string> }>();
  const key = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const isHighwayRoad = (name: string | undefined, cls: string) =>
    !!name && HIGHWAY_NAME.test(name) && HIGHWAY_CLASSES.has(cls);
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    const hw = isHighwayRoad(r.name, r.cls);
    line.forEach(([x, z], i) => {
      const k = key(x, z);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i === line.length - 1 ? 1 : 2));
      if (!hw) {
        let v = vertexInfo.get(k);
        if (!v) vertexInfo.set(k, (v = { names: new Set(), classes: new Set() }));
        if (r.name) v.names.add(r.name);
        v.classes.add(r.cls);
      }
    });
  }
  const armsAll: MadanArm[] = [];
  const addArm = (x: number, z: number, names: string[], classes: string[]) => {
    for (const a of armsAll) {
      if (Math.hypot(a.at[0] - x, a.at[1] - z) < 15) {
        for (const n of names) if (!a.names.includes(n)) a.names.push(n);
        for (const c of classes) if (!a.classes.includes(c)) a.classes.push(c);
        return;
      }
    }
    armsAll.push({ at: [x, z], names: [...names], classes: [...classes] });
  };
  for (const line of anchors.highway) {
    for (const [x, z] of line) {
      const k = key(x, z);
      if ((degree.get(k) ?? 0) >= 3) {
        const v = vertexInfo.get(k);
        addArm(x, z, v ? [...v.names] : [], v ? [...v.classes] : []);
      }
    }
  }
  for (const r of data.roads) {
    if (isHighwayRoad(r.name, r.cls)) continue;
    const line = r.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      for (const hwLine of anchors.highway) {
        for (let j = 1; j < hwLine.length; j++) {
          const hit = segIntersect(hwLine[j - 1], hwLine[j], line[i - 1], line[i]);
          if (hit) addArm(hit[0], hit[1], r.name ? [r.name] : [], [r.cls]);
        }
      }
    }
  }

  interface Candidate { at: XZ; bridgeFlagged: boolean; a: XZ; b: XZ; width: number; score: number }
  const candidates: Candidate[] = [];
  const consider = (at: XZ, bridgeFlagged: boolean, a: XZ, b: XZ, width: number) => {
    // Must sit by a data waterway (the canal).
    let canalD = Infinity;
    for (const w of anchors.waterways) canalD = Math.min(canalD, lineDist(at[0], at[1], w));
    if (canalD > CANAL_GATE) return;
    const arms = armsAll.filter((arm) => Math.hypot(arm.at[0] - at[0], arm.at[1] - at[1]) <= ARM_RADIUS);
    if (arms.length < 1) return;
    let score = (bridgeFlagged ? 4 : 0) + Math.min(arms.length, 4);
    if (anchors.madanPois.some((p) => Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) <= ARM_RADIUS)) score += 3;
    candidates.push({ at, bridgeFlagged, a, b, width, score });
  };
  for (const seg of anchors.bridgeSegs) {
    consider([(seg.a[0] + seg.b[0]) / 2, (seg.a[1] + seg.b[1]) / 2], true, seg.a, seg.b, seg.width);
  }
  anchors.highway.forEach((line, li) => {
    for (let i = 1; i < line.length; i++) {
      for (const w of anchors.waterways) {
        for (let j = 1; j < w.length; j++) {
          const hit = segIntersect(line[i - 1], line[i], w[j - 1], w[j]);
          if (!hit) continue;
          const dx = line[i][0] - line[i - 1][0], dz = line[i][1] - line[i - 1][1];
          const dl = Math.hypot(dx, dz) || 1;
          const ux = dx / dl, uz = dz / dl;
          consider(hit, false,
            [hit[0] - ux * 20, hit[1] - uz * 20],
            [hit[0] + ux * 20, hit[1] + uz * 20],
            anchors.highwayWidths[li]);
        }
      }
    }
  });
  if (!candidates.length) return null;
  // Best score wins; ties break westernmost (corridor NW terminus).
  candidates.sort((p, q) => q.score - p.score || p.at[0] - q.at[0]);
  const best = candidates[0];

  // Highway direction at the bridge, east-normalised.
  let ux = best.b[0] - best.a[0], uz = best.b[1] - best.a[1];
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul; uz /= ul;
  if (ux < 0) { ux = -ux; uz = -uz; }

  // Canal line nearest the bridge, points within ~2×radius.
  let canal: XZ[] = [];
  let canalWidth = 16;
  let canalBest = Infinity;
  anchors.waterways.forEach((w, wi) => {
    const d = lineDist(best.at[0], best.at[1], w);
    if (d < canalBest) {
      canalBest = d;
      canal = w.filter((p) => Math.hypot(p[0] - best.at[0], p[1] - best.at[1]) <= MADAN_RADIUS * 2.2);
      canalWidth = anchors.waterwayWidths[wi];
    }
  });
  if (canal.length < 2) canal = [];

  const arms = armsAll
    .filter((arm) => Math.hypot(arm.at[0] - best.at[0], arm.at[1] - best.at[1]) <= ARM_RADIUS)
    .sort((p, q) => Math.hypot(p.at[0] - best.at[0], p.at[1] - best.at[1])
      - Math.hypot(q.at[0] - best.at[0], q.at[1] - best.at[1]));

  return {
    centre: best.at,
    radius: MADAN_RADIUS,
    dir: [ux, uz],
    bridgeA: best.a,
    bridgeB: best.b,
    bridgeWidth: best.width,
    bridgeFlagged: best.bridgeFlagged,
    canal,
    canalWidth,
    arms,
    frontagePois: anchors.frontagePois.filter(
      (p) => Math.hypot(p.at[0] - best.at[0], p.at[1] - best.at[1]) <= MADAN_RADIUS),
  };
}

/** Shortest distance from (x, z) to the bridge centre (Infinity without a zone). */
export function madanDistance(x: number, z: number, zone: MadanZone | null): number {
  if (!zone) return Infinity;
  return Math.hypot(x - zone.centre[0], z - zone.centre[1]);
}

/** True when (x, z) lies inside the MAH-015 disc. */
export function inMadanChowk(x: number, z: number, zone: MadanZone | null): boolean {
  return zone !== null && madanDistance(x, z, zone) <= zone.radius;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface MadanIdlerSpot { at: XZ; face: XZ }

/** Parametric planting anchor (shrub or grass clump). */
export interface MadanPlant {
  x: number; z: number;
  /** Scale ~0.7–1.6. */
  s: number;
  /** Foliage tone 0–1 (palette pick in poiDetails). */
  tone: number;
  kind: 'shrub' | 'grass';
}

export interface MadanLayout {
  /** White post-and-rail parapet runs (both bridge edges). */
  parapets: { x: number; z: number; yaw: number; len: number }[];
  /** Abutment wing walls at the four bridge corners. */
  wingWalls: { x: number; z: number; yaw: number; len: number }[];
  /** Black/white approach kerb blocks flanking both bridge ends. */
  kerbBlocks: { x: number; z: number; yaw: number }[];
  /** Green direction sign at the NW approach (plain board, no lettering). */
  directionSign: { x: number; z: number; yaw: number };
  /** Tall multi-head floodlight pole on the north apron. */
  floodlight: { x: number; z: number };
  /** Widened dirt apron NW of the bridge (verified; extent parametric). */
  apron: { x: number; z: number; w: number; d: number; yaw: number };
  /** Timber log piles on the apron (verified piles; count parametric). */
  timberPiles: { x: number; z: number; yaw: number }[];
  /** Canal-bank stones along the canal inside the disc. */
  bankStones: { x: number; z: number; s: number }[];
  /**
   * NH01 route-marker posts, one per bridge approach
   * (verified corridor sign type, MAH-009 notes; plain
   * board, no numerals; placement parametric).
   */
  routeMarkers: { x: number; z: number; yaw: number }[];
  /** Shrubs + grass clumps along both canal banks in the disc. */
  bankPlanting: MadanPlant[];
  /** Shrubs along the apron edge, approach verges, temple corner. */
  vergePlanting: MadanPlant[];
  /** Parametric mature broadleaf trees at junction corners. */
  cornerTrees: { x: number; z: number; s: number; tone: number; yaw: number }[];
  idlerSpots: MadanIdlerSpot[];
}

/** North-side normal of a road direction (toward map north, -z). */
function northNormal(dir: XZ): XZ {
  const n1: XZ = [-dir[1], dir[0]];
  const n2: XZ = [dir[1], -dir[0]];
  return n1[1] <= n2[1] ? n1 : n2;
}

function yawToward(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/**
 * MAH-015 layout, parametric on the derived zone. Positions
 * follow the verified relative arrangement (module header);
 * placements imagery cannot pin exactly are flagged
 * estimated in the reference. Rng-free idler spots so the
 * geometry (poiDetails) and the people (people.ts) agree.
 */
export function madanChowkLayout(zone: MadanZone, seed = 0x15015): MadanLayout {
  const r = rng(seed);
  const [cx, cz] = zone.centre;
  const dir = zone.dir;
  const nn = northNormal(dir);
  const half = zone.bridgeWidth / 2;
  const bridgeLen = Math.hypot(zone.bridgeB[0] - zone.bridgeA[0], zone.bridgeB[1] - zone.bridgeA[1]);
  const yaw = Math.atan2(-dir[1], dir[0]);

  // Parapets: one run per bridge edge, just outside the
  // carriageway edge (white concrete post-and-rail).
  const parapets = [1, -1].map((side) => ({
    x: cx + nn[0] * side * (half + 0.35),
    z: cz + nn[1] * side * (half + 0.35),
    yaw,
    len: Math.max(bridgeLen, 24),
  }));

  // Wing walls splaying from each bridge corner.
  const wingWalls: MadanLayout['wingWalls'] = [];
  for (const end of [-1, 1]) {
    for (const side of [1, -1]) {
      const ex = cx + dir[0] * end * (bridgeLen / 2) + nn[0] * side * (half + 0.4);
      const ez = cz + dir[1] * end * (bridgeLen / 2) + nn[1] * side * (half + 0.4);
      wingWalls.push({
        x: ex + dir[0] * end * 2.5 + nn[0] * side * 1.2,
        z: ez + dir[1] * end * 2.5 + nn[1] * side * 1.2,
        yaw: yaw + end * side * 0.5,
        len: 6,
      });
    }
  }

  // Approach kerb blocks: B/W blocks flanking both ends.
  const kerbBlocks: MadanLayout['kerbBlocks'] = [];
  for (const end of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      for (const side of [1, -1]) {
        const along = bridgeLen / 2 + 2 + i * 2.2;
        kerbBlocks.push({
          x: cx + dir[0] * end * along + nn[0] * side * (half + 0.5),
          z: cz + dir[1] * end * along + nn[1] * side * (half + 0.5),
          yaw,
        });
      }
    }
  }

  // NW approach = west end (dir is east-normalised), north side.
  const nwX = cx - dir[0] * (bridgeLen / 2 + 10);
  const nwZ = cz - dir[1] * (bridgeLen / 2 + 10);
  const directionSign = {
    x: nwX + nn[0] * (half + 2.5),
    z: nwZ + nn[1] * (half + 2.5),
    yaw: yawToward(-dir[0], -dir[1]),
  };
  const apron = {
    x: nwX + nn[0] * (half + 9),
    z: nwZ + nn[1] * (half + 9),
    w: 34, d: 13, yaw,
  };
  const floodlight = { x: apron.x + dir[0] * 6, z: apron.z + dir[1] * 6 };
  const timberPiles: MadanLayout['timberPiles'] = [];
  for (let i = 0; i < 3; i++) {
    timberPiles.push({
      x: apron.x - dir[0] * (4 + i * 5) + nn[0] * (i - 1) * 2,
      z: apron.z - dir[1] * (4 + i * 5) + nn[1] * (i - 1) * 2,
      yaw: yaw + (r() - 0.5) * 0.3,
    });
  }

  // Bank stones along the canal line inside the disc,
  // offset to both banks, clear of the bridge deck.
  const bankStones: MadanLayout['bankStones'] = [];
  if (zone.canal.length >= 2) {
    for (let i = 1; i < zone.canal.length; i++) {
      const a = zone.canal[i - 1], b = zone.canal[i];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.floor(segLen / 7);
      for (let s = 0; s <= steps; s++) {
        const t = steps ? s / steps : 0;
        const px = a[0] + (b[0] - a[0]) * t;
        const pz = a[1] + (b[1] - a[1]) * t;
        if (Math.hypot(px - cx, pz - cz) > zone.radius) continue;
        if (Math.hypot(px - cx, pz - cz) < bridgeLen / 2 + 4) continue;
        const dx = (b[0] - a[0]) / (segLen || 1), dz = (b[1] - a[1]) / (segLen || 1);
        for (const side of [1, -1]) {
          if (r() > 0.55) continue;
          bankStones.push({
            x: px - dz * side * (zone.canalWidth / 2 + 0.8) + (r() - 0.5) * 2,
            z: pz + dx * side * (zone.canalWidth / 2 + 0.8) + (r() - 0.5) * 2,
            s: 0.7 + r() * 0.9,
          });
        }
      }
    }
  }

  const idlerSpots: MadanIdlerSpot[] = [
    // North apron edge, facing the bridge.
    { at: [apron.x, apron.z], face: [cx, cz] },
    // SE bridge end shoulder, facing along the highway.
    {
      at: [cx + dir[0] * (bridgeLen / 2 + 6) + nn[0] * (half + 2),
           cz + dir[1] * (bridgeLen / 2 + 6) + nn[1] * (half + 2)],
      face: [cx, cz],
    },
    // South bank path side, facing the canal/bridge.
    {
      at: [cx - nn[0] * (half + 6), cz - nn[1] * (half + 6)],
      face: [cx, cz],
    },
  ];

  /* -- Roadside signboards + planting (user direction
   * 2026-12-08; evidence in the reference §10). Appended
   * after every existing layout element so prior rng
   * consumption — and therefore prior placements — is
   * unchanged. Guards keep everything off the carriageway
   * and out of the canal water. */
  const at = (along: number, offset: number): XZ => [
    cx + dir[0] * along + nn[0] * offset,
    cz + dir[1] * along + nn[1] * offset,
  ];
  const inDisc = (x: number, z: number) =>
    Math.hypot(x - cx, z - cz) <= zone.radius - 2;
  const perpOf = (x: number, z: number) =>
    Math.abs((x - cx) * nn[0] + (z - cz) * nn[1]);
  const clearOfCanal = (x: number, z: number, margin: number) =>
    zone.canal.length < 2 || lineDist(x, z, zone.canal) > zone.canalWidth / 2 + margin;

  // NH01 route markers (verified corridor sign type,
  // MAH-009 notes; plain board, no numerals modelled):
  // one per approach on the left-hand-traffic side,
  // facing approaching drivers. Placement parametric.
  const routeMarkers: MadanLayout['routeMarkers'] = [];
  {
    const [mx, mz] = at(-(bridgeLen / 2 + 24), half + 1.8);
    routeMarkers.push({ x: mx, z: mz, yaw: yawToward(-dir[0], -dir[1]) });
    const [ex, ez] = at(bridgeLen / 2 + 24, -(half + 1.8));
    routeMarkers.push({ x: ex, z: ez, yaw: yawToward(dir[0], dir[1]) });
  }

  // Canal-bank planting: shrubs + grass clumps along both
  // banks inside the disc (imagery: vegetated banks,
  // scattered mature broadleaf; species UNVERIFIED —
  // parametric undergrowth, flagged in the reference).
  const bankPlanting: MadanPlant[] = [];
  if (zone.canal.length >= 2) {
    for (let i = 1; i < zone.canal.length && bankPlanting.length < 90; i++) {
      const a = zone.canal[i - 1], b = zone.canal[i];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.floor(segLen / 4.5);
      for (let s = 0; s <= steps && bankPlanting.length < 90; s++) {
        const t = steps ? s / steps : 0;
        const px = a[0] + (b[0] - a[0]) * t;
        const pz = a[1] + (b[1] - a[1]) * t;
        const dx = (b[0] - a[0]) / (segLen || 1), dz = (b[1] - a[1]) / (segLen || 1);
        for (const side of [1, -1]) {
          if (r() > 0.62) continue;
          const off = zone.canalWidth / 2 + 2.0 + r() * 1.6;
          const x = px - dz * side * off + (r() - 0.5) * 2;
          const z = pz + dx * side * off + (r() - 0.5) * 2;
          if (!inDisc(x, z)) continue;
          if (Math.hypot(x - cx, z - cz) < bridgeLen / 2 + 5) continue;
          if (perpOf(x, z) <= half + 3.2) continue; // carriageway corridor
          bankPlanting.push({
            x, z, s: 0.75 + r() * 0.85, tone: r(),
            kind: r() < 0.65 ? 'shrub' : 'grass',
          });
        }
      }
    }
  }

  // Verge planting: apron north edge, approach verges
  // (skipping the apron-occupied NW-north verge), and a
  // small planted corner at each worship frontage POI.
  const vergePlanting: MadanPlant[] = [];
  const addVerge = (along: number, offset: number) => {
    const [x, z] = at(along + (r() - 0.5) * 2, offset + (r() - 0.5) * 1.2);
    if (!inDisc(x, z) || !clearOfCanal(x, z, 1.2)) return;
    vergePlanting.push({
      x, z, s: 0.7 + r() * 0.8, tone: r(),
      kind: r() < 0.7 ? 'shrub' : 'grass',
    });
  };
  for (let a = -(bridgeLen / 2 + 24); a <= -(bridgeLen / 2 - 4); a += 4) {
    if (r() < 0.7) addVerge(a, half + 15.6); // apron north edge
  }
  for (const end of [-1, 1]) {
    for (let d = bridgeLen / 2 + 10; d <= bridgeLen / 2 + 48; d += 7) {
      for (const side of [1, -1]) {
        if (end < 0 && side > 0) continue; // NW-north verge = apron
        if (r() < 0.5) addVerge(end * d, side * (half + 3.4));
      }
    }
  }
  for (const poi of zone.frontagePois) {
    if (poi.kind !== 'place_of_worship' && poi.kind !== 'hindu') continue;
    for (let i = 0; i < 3; i++) {
      const ang = Math.atan2(cz - poi.at[1], cx - poi.at[0]) + (i - 1) * 0.9;
      const x = poi.at[0] + Math.cos(ang) * 5.5;
      const z = poi.at[1] + Math.sin(ang) * 5.5;
      if (!inDisc(x, z) || perpOf(x, z) <= half + 3.2 || !clearOfCanal(x, z, 1.2)) continue;
      vergePlanting.push({ x, z, s: 0.8 + r() * 0.6, tone: r(), kind: 'shrub' });
    }
  }

  // Corner trees: parametric mature broadleaf at the
  // junction corners (imagery: scattered mature trees at
  // the corners/canal banks; OSM maps no trees here, so
  // positions are parametric and species unclaimed).
  // Data trees are never moved or removed — the landscape
  // mature boost already covers any that exist.
  const cornerTrees: MadanLayout['cornerTrees'] = [];
  const treeSpots: [number, number][] = [
    [-(bridgeLen / 2 + 32), half + 9],
    [bridgeLen / 2 + 16, half + 11],
    [bridgeLen / 2 + 20, -(half + 8)],
    [-(bridgeLen / 2 + 14), -(half + 10)],
    [bridgeLen / 2 + 40, half + 7],
    [-(bridgeLen / 2 + 44), -(half + 7)],
  ];
  for (const [along, offset] of treeSpots) {
    const [x, z] = at(along, offset);
    if (!inDisc(x, z) || !clearOfCanal(x, z, 3.5)) continue;
    // Never on the apron slab.
    if (along > -(bridgeLen / 2 + 28) && along < -(bridgeLen / 2 - 8)
      && offset > half + 2 && offset < half + 16) continue;
    cornerTrees.push({ x, z, s: 1.05 + r() * 0.4, tone: r(), yaw: r() * Math.PI * 2 });
  }

  return {
    parapets, wingWalls, kerbBlocks, directionSign, floodlight,
    apron, timberPiles, bankStones, routeMarkers, bankPlanting,
    vergePlanting, cornerTrees, idlerSpots,
  };
}
