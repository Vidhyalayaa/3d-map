import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-016 — Mahakali riverfront (AREA-008): the river, its
 * bridges and the riverside roads at Mahendranagar/Bhimdatta
 * (see docs/areas/MAH-016-GEOGRAPHIC-REFERENCE.md).
 *
 * Verified geography (fresh OSM API extracts + Nominatim +
 * published sources, 2026-12-08; no live Google Maps/Earth
 * browser session was available to this build — see the
 * reference for exactly what was and was not accessed):
 * the Mahakali/Sharda river runs several km west of the
 * bazaar as a braided channel system with sand/shingle bars,
 * scrub/wood/wetland banks, mapped dykes and groynes. Two
 * long crossings are verified in data: (1) the Dodhara
 * Chandani suspension bridge (OSM way 256828640, footway,
 * bridge:structure=suspension, length 1452.96 m, width
 * 1.6 m; four suspension spans, eight pylons 32.72 m,
 * longest span 225.40 m — published figures; reported
 * flood-damaged/severed 2026-09-30, reconstruction not
 * begun by late Nov 2026 — the mapped structure is dressed
 * as mapped, the damage is recorded, no broken geometry is
 * invented); (2) the Banbasa Barrage road crossing at
 * Gaddachauki (OSM way 60869503, trunk, bridge=yes,
 * ref NH109D; border posts + Immigration Office
 * Gaddachauki nearby). NH05 four-lane access carriageways
 * under construction run south from Gaddachauki toward the
 * Bhimdatta–Dodhara Chandani four-lane bridge (published
 * 800 m / ~23.9 m; exact alignment/status wording varies
 * by source — recorded UNVERIFIED in detail). The AREA-008
 * catalogue name "Gaddigoth Pul" could NOT be verified in
 * data or web sources and is never modelled or named.
 *
 * Section boundary: ONE town-facing reach disc (radius
 * 420 m) centred on the best verified long crossing of a
 * wide (river-class) data waterway — east landing, river
 * channel and part of the far bank — rather than equal
 * detailing along the ~8 km between the crossings. The
 * bundled snapshot stops far east of the river, so the
 * zone lives in the streamed world + demo (the demo river
 * is 34 m wide with road crossings), the same honest
 * non-coverage pattern as MAH-003/004/005/008/009/015.
 *
 * Anchors are data-derived only — no hardcoded coordinates.
 * A river-class waterway is width >= 20 m (OSM river
 * default 25, demo 34; the 12 m Mahakali Canal and other
 * canals stay below the gate, so MAH-015's canal bridge
 * can never anchor here). Candidates are bridge-flagged
 * roads and geometric road×river crossings whose line
 * passes within 80 m of a river-class waterway; scoring
 * prefers verified named crossings (Dodhara / Banbasa /
 * Mahakali bridge names — never "Gaddigoth"), then
 * bridge-flagged, then length, then road class. A generic
 * flyover away from a wide river never anchors.
 *
 * Boundary ownership: Completeness Round 1 owns bridge
 * decks/abutments/piers on hump bridges, flat decks +
 * parapets at untagged wide-water crossings, mapped sand
 * bars, ditches and riverine vegetation areas; landscape.ts
 * owns water ribbons, sand/gravel banks and stream
 * tree-lines; MAH-009 owns the NH01 corridor; MAH-015 owns
 * the canal-bridge junction. MAH-016 deepens only the
 * riverfront disc: suspension pylons/cables (parabolic main spans,
 * side spans to the anchors, suspender hangers, wind stays)/anchor blocks
 * or motorable/barrage pier rows + parapet rails along the
 * data bridge line, stone groynes and dyke-crest stones
 * along the data river line (OSM maps groynes/dykes on
 * both reaches), sand-bar stones on data sand areas,
 * plain signboards at the bridge approach + riverside
 * route markers (evidenced corridor sign type, text
 * UNVERIFIED — plain boards, no lettering), bank
 * shrubs/grass + corner trees (parametric positions,
 * species unclaimed, data trees untouched), and three
 * fictional idlers at the east landing. It yields to every
 * earlier zone mask in the density systems (skipEarlier016
 * + OR'd boosts + appended tiers). MAH-001–015 geometry
 * and counts are untouched.
 */

export const RIVERFRONT_RADIUS = 420;
/** Waterway width at/above which a data waterway is river-class. */
export const RIVER_MIN_WIDTH = 20;
/** A candidate further than this from a river-class waterway is not a river crossing. */
const RIVER_GATE = 80;
/** Riverside roads are collected within this distance of the river line. */
const RIVERSIDE_GATE = 140;

/** Verified crossing names — "Gaddigoth" is deliberately absent (UNVERIFIED). */
const CROSSING_NAME = /dodhara|banbasa|mahakali\s*(river\s*)?(bridge|pul)|दोधारा|बनबसा|महाकाली\s*पुल/i;
const FRONTAGE_NAME = /mahakali|dodhara|banbasa|gaddachauki|border|immigration|महाकाली|दोधारा/i;

export type RiverfrontKind = 'suspension' | 'barrage' | 'motorable';

export interface RiverfrontAnchors {
  /** River-class waterway polylines (width >= RIVER_MIN_WIDTH). */
  rivers: XZ[][];
  riverWidths: number[];
  /** Bridge-flagged road lines near a river (candidate crossings). */
  bridges: { line: XZ[]; name: string; cls: string; width: number }[];
  /** Non-bridge road lines crossing a river (demo arterials). */
  crossings: { line: XZ[]; name: string; cls: string; width: number }[];
  /** Non-bridge roads running near the river (riverside roads). */
  riversideRoads: { line: XZ[]; name: string; cls: string; width: number }[];
  /** Data sand-area centroids + approx radius (sand bars). */
  sandAreas: { at: XZ; r: number }[];
  /** Named riverfront POIs (border/immigration/temple/school). */
  frontagePois: { at: XZ; name: string; kind: string }[];
}

const NO_ANCHORS: RiverfrontAnchors = {
  rivers: [], riverWidths: [], bridges: [], crossings: [],
  riversideRoads: [], sandAreas: [], frontagePois: [],
};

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

function lineLength(line: XZ[]): number {
  let n = 0;
  for (let i = 1; i < line.length; i++) n += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return n;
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

function linesCross(a: XZ[], b: XZ[]): XZ | null {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      const hit = segIntersect(a[i - 1], a[i], b[j - 1], b[j]);
      if (hit) return hit;
    }
  }
  return null;
}

/** Closest approach between a road line and any river line. */
function riverApproach(line: XZ[], rivers: XZ[][]): { d: number; at: XZ } {
  let best = Infinity;
  let at: XZ = line[Math.floor(line.length / 2)];
  for (const river of rivers) {
    const hit = linesCross(line, river);
    if (hit) return { d: 0, at: hit };
    for (const p of line) {
      for (let j = 1; j < river.length; j++) {
        const s = segDist(p[0], p[1], river[j - 1], river[j]);
        if (s.d < best) { best = s.d; at = p; }
      }
    }
    for (const p of river) {
      const d = lineDist(p[0], p[1], line);
      if (d < best) {
        // Project the river point back onto the road line.
        let bd = Infinity; let bp: XZ = at;
        for (let i = 1; i < line.length; i++) {
          const s = segDist(p[0], p[1], line[i - 1], line[i]);
          if (s.d < bd) { bd = s.d; bp = [s.x, s.z]; }
        }
        best = d; at = bp;
      }
    }
  }
  return { d: best, at };
}

/**
 * Classify the MAH-016 anchors from the dataset. Rivers are
 * width-gated; bridges/crossings/riverside roads must sit
 * by a river-class waterway. Without a river there are no
 * anchors and the zone is null.
 */
export function mahakaliRiverfrontAnchors(data: CityData, proj: LocalProjection): RiverfrontAnchors {
  const rivers: XZ[][] = [];
  const riverWidths: number[] = [];
  for (const w of data.waterways) {
    if (w.width < RIVER_MIN_WIDTH) continue;
    const line = w.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    rivers.push(line);
    riverWidths.push(w.width);
  }
  if (!rivers.length) return NO_ANCHORS;

  const bridges: RiverfrontAnchors['bridges'] = [];
  const crossings: RiverfrontAnchors['crossings'] = [];
  const riversideRoads: RiverfrontAnchors['riversideRoads'] = [];
  for (const r of data.roads) {
    const line = r.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    const len = lineLength(line);
    const approach = riverApproach(line, rivers);
    if (r.bridge) {
      if (approach.d <= RIVER_GATE && len >= 40) {
        bridges.push({ line, name: r.name ?? '', cls: r.cls, width: r.width });
      }
      continue;
    }
    if (approach.d === 0 && len >= 120 && r.cls !== 'path') {
      crossings.push({ line, name: r.name ?? '', cls: r.cls, width: r.width });
    } else if (approach.d <= RIVERSIDE_GATE && len >= 100) {
      riversideRoads.push({ line, name: r.name ?? '', cls: r.cls, width: r.width });
    }
  }
  // Nearest riverside roads first, capped — the disc only
  // ever dresses a handful of approach/verge lines.
  riversideRoads.sort((p, q) =>
    riverApproach(p.line, rivers).d - riverApproach(q.line, rivers).d);
  riversideRoads.length = Math.min(riversideRoads.length, 24);

  const sandAreas: RiverfrontAnchors['sandAreas'] = [];
  for (const a of data.areas) {
    if (a.kind !== 'sand' || !a.polygon[0] || a.polygon[0].length < 3) continue;
    const ring = a.polygon[0].map((p) => proj.project(p));
    let cx = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cz += p[1]; }
    cx /= ring.length; cz /= ring.length;
    let r = 0;
    for (const p of ring) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cz));
    if (lineDist(cx, cz, rivers[0]) <= RIVERFRONT_RADIUS * 2
      || rivers.some((rv) => lineDist(cx, cz, rv) <= RIVERFRONT_RADIUS * 2)) {
      sandAreas.push({ at: [cx, cz], r });
    }
  }

  const frontagePois: RiverfrontAnchors['frontagePois'] = [];
  for (const poi of data.pois) {
    if (!FRONTAGE_NAME.test(poi.name)
      && !['place_of_worship', 'hindu', 'school', 'college'].includes(poi.kind)) continue;
    const at = proj.project(poi.pos);
    if (rivers.some((rv) => lineDist(at[0], at[1], rv) <= RIVERFRONT_RADIUS * 1.5)) {
      frontagePois.push({ at, name: poi.name, kind: poi.kind });
    }
  }

  return { rivers, riverWidths, bridges, crossings, riversideRoads, sandAreas, frontagePois };
}

export interface RiverfrontZone {
  /** Crossing point on the bridge line nearest the river. */
  centre: XZ;
  radius: number;
  kind: RiverfrontKind;
  /** Verified crossing name from data ('' when unnamed — never invented). */
  bridgeName: string;
  bridgeCls: string;
  bridgeWidth: number;
  /** Full data bridge/crossing line length (m). */
  bridgeLength: number;
  /** Bridge line points clipped to the disc (+margin), in data order. */
  bridgeLine: XZ[];
  /** Nearest river line points clipped to ~1.2×radius. */
  river: XZ[];
  riverWidth: number;
  /** Riverside road lines clipped to the disc. */
  riversideRoads: { line: XZ[]; name: string; cls: string; width: number }[];
  sandAreas: RiverfrontAnchors['sandAreas'];
  frontagePois: RiverfrontAnchors['frontagePois'];
}

const CLASS_SCORE: Record<string, number> = {
  motorway: 3, trunk: 3, primary: 2.5, secondary: 2, tertiary: 1.5,
  unclassified: 1, residential: 1, service: 0.5, path: 0.5,
};

/**
 * Derive the MAH-016 zone: pick the best verified long
 * crossing of a river-class waterway (see module header
 * for scoring), then clip its bridge/river/riverside
 * lines to the section disc. Null without a qualifying
 * crossing.
 */
export function mahakaliRiverfrontZone(
  data: CityData, proj: LocalProjection, anchors: RiverfrontAnchors,
): RiverfrontZone | null {
  void data; void proj;
  if (!anchors.rivers.length) return null;

  interface Candidate {
    line: XZ[]; name: string; cls: string; width: number;
    flagged: boolean; len: number; at: XZ; score: number;
  }
  const candidates: Candidate[] = [];
  const consider = (c: { line: XZ[]; name: string; cls: string; width: number }, flagged: boolean) => {
    const len = lineLength(c.line);
    const approach = riverApproach(c.line, anchors.rivers);
    if (approach.d > RIVER_GATE) return;
    let score = (CROSSING_NAME.test(c.name) ? 8 : 0)
      + (flagged ? 4 : 0)
      + Math.min(len / 150, 6)
      + (CLASS_SCORE[c.cls] ?? 0);
    // A long narrow footway bridge is the suspension
    // signature (Dodhara: 1452.96 m × 1.6 m) — prefer it
    // over a short generic crossing even unnamed.
    if (flagged && c.cls === 'path' && c.width <= 2.5 && len >= 300) score += 5;
    candidates.push({ ...c, flagged, len, at: approach.at, score });
  };
  for (const b of anchors.bridges) consider(b, true);
  for (const c of anchors.crossings) consider(c, false);
  if (!candidates.length) return null;
  candidates.sort((p, q) => q.score - p.score || q.len - p.len);
  const best = candidates[0];

  const kind: RiverfrontKind =
    /dodhara|दोधारा/i.test(best.name)
    || (best.flagged && best.cls === 'path' && best.width <= 2.5 && best.len >= 300)
      ? 'suspension'
      : /banbasa|barrage|बनबसा/i.test(best.name) ? 'barrage' : 'motorable';

  const centre = best.at;
  const clip = (line: XZ[], r: number) =>
    line.filter((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= r);
  let bridgeLine = clip(best.line, RIVERFRONT_RADIUS + 60);
  if (bridgeLine.length < 2) bridgeLine = best.line;

  let river: XZ[] = [];
  let riverWidth = 25;
  let riverBest = Infinity;
  anchors.rivers.forEach((rv, i) => {
    const d = lineDist(centre[0], centre[1], rv);
    if (d < riverBest) {
      riverBest = d;
      river = clip(rv, RIVERFRONT_RADIUS * 1.2);
      riverWidth = anchors.riverWidths[i];
    }
  });
  if (river.length < 2) return null;

  const riversideRoads = anchors.riversideRoads
    .map((r) => ({ ...r, line: clip(r.line, RIVERFRONT_RADIUS) }))
    .filter((r) => r.line.length >= 2 && lineLength(r.line) >= 40)
    .slice(0, 8);

  return {
    centre,
    radius: RIVERFRONT_RADIUS,
    kind,
    bridgeName: best.name,
    bridgeCls: best.cls,
    bridgeWidth: best.width,
    bridgeLength: best.len,
    bridgeLine,
    river,
    riverWidth,
    riversideRoads,
    sandAreas: anchors.sandAreas.filter(
      (s) => Math.hypot(s.at[0] - centre[0], s.at[1] - centre[1]) <= RIVERFRONT_RADIUS),
    frontagePois: anchors.frontagePois.filter(
      (p) => Math.hypot(p.at[0] - centre[0], p.at[1] - centre[1]) <= RIVERFRONT_RADIUS),
  };
}

/** Shortest distance from (x, z) to the crossing centre (Infinity without a zone). */
export function riverfrontDistance(x: number, z: number, zone: RiverfrontZone | null): number {
  if (!zone) return Infinity;
  return Math.hypot(x - zone.centre[0], z - zone.centre[1]);
}

/** True when (x, z) lies inside the MAH-016 disc. */
export function inRiverfront(x: number, z: number, zone: RiverfrontZone | null): boolean {
  return zone !== null && riverfrontDistance(x, z, zone) <= zone.radius;
}

/* ------------------------------------------------------------------ */
/* Layout (pure anchors, no THREE — poiDetails builds the geometry)    */
/* ------------------------------------------------------------------ */

export interface RiverfrontIdlerSpot { at: XZ; face: XZ }
export interface RiverfrontPlant { x: number; z: number; s: number; tone: number; kind: 'shrub' | 'grass' }

export interface RiverfrontLayout {
  /** Motorable/barrage pier rows under the data bridge line. */
  piers: { x: number; z: number; yaw: number; w: number }[];
  /** Suspension pylon pairs (geometry offsets ± across the deck). */
  pylons: { x: number; z: number; yaw: number; h: number }[];
  /** Suspension cable sub-segments with sag (pitch in radians). */
  cables: { x: number; z: number; yaw: number; len: number; y: number; pitch: number }[];
  /** Vertical suspender cables from the main cable down to the deck. */
  hangers: { x: number; z: number; yaw: number; y: number; len: number }[];
  /** Diagonal wind stays from the pylon mid-height to the deck. */
  stays: { x: number; z: number; yaw: number; y: number; len: number; pitch: number }[];
  /** Suspension anchor blocks at the clipped bridge-line ends. */
  anchorBlocks: { x: number; z: number; yaw: number }[];
  /** Parapet rail runs along both bridge edges (segmented). */
  parapets: { x: number; z: number; yaw: number; len: number }[];
  /** Stone groynes spurring from the bank into the channel. */
  groynes: { x: number; z: number; yaw: number; len: number }[];
  /** Dyke-crest / bank riprap stones along the river line. */
  bankStones: { x: number; z: number; s: number }[];
  /** Stones scattered on data sand areas. */
  sandStones: { x: number; z: number; s: number }[];
  /** Plain direction sign at the east bridge approach. */
  directionSign: { x: number; z: number; yaw: number } | null;
  /** Plain route markers on the riverside roads. */
  routeMarkers: { x: number; z: number; yaw: number }[];
  planting: RiverfrontPlant[];
  cornerTrees: { x: number; z: number; yaw: number; s: number; tone: number }[];
  idlerSpots: RiverfrontIdlerSpot[];
}

/** Walk a polyline at fixed arc-length steps; cb gets point + unit direction. */
function sampleLine(
  line: XZ[], step: number, offset: number,
  cb: (x: number, z: number, dx: number, dz: number, d: number) => void,
): void {
  let acc = 0;
  let next = offset;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    const dx = (bx - ax) / seg, dz = (bz - az) / seg;
    while (next <= acc + seg) {
      const t = next - acc;
      cb(ax + dx * t, az + dz * t, dx, dz, next);
      next += step;
    }
    acc += seg;
  }
}

/** Point + unit direction at arc length d along a polyline (clamped). */
function pointAt(line: XZ[], d: number): { x: number; z: number; dx: number; dz: number } {
  let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    if (d <= acc + seg || i === line.length - 1) {
      const t = Math.max(0, Math.min(seg, d - acc));
      return { x: ax + ((bx - ax) / seg) * t, z: az + ((bz - az) / seg) * t, dx: (bx - ax) / seg, dz: (bz - az) / seg };
    }
    acc += seg;
  }
  const last = line[line.length - 1];
  return { x: last[0], z: last[1], dx: 1, dz: 0 };
}

export function mahakaliRiverfrontLayout(zone: RiverfrontZone, seed = 0x16016): RiverfrontLayout {
  const r = rng(seed);
  // Hostile data must never leak NaN or Infinity into the scene graph.
  const bridgeLine = zone.bridgeLine.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const rawLen = lineLength(bridgeLine);
  const bridgeLen = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : 0;
  const width = Number.isFinite(zone.bridgeWidth) ? Math.max(zone.bridgeWidth, 1.6) : 1.6;
  const deckHalf = width / 2;

  // --- Bridge structure dressing along the data line ---
  const piers: RiverfrontLayout['piers'] = [];
  const pylons: RiverfrontLayout['pylons'] = [];
  const cables: RiverfrontLayout['cables'] = [];
  const hangers: RiverfrontLayout['hangers'] = [];
  const stays: RiverfrontLayout['stays'] = [];
  const anchorBlocks: RiverfrontLayout['anchorBlocks'] = [];
  if (zone.kind === 'suspension') {
    // Pylon pairs every ~110 m along the clipped line,
    // capped at the verified eight. Height: published
    // 32.72 m for the named Dodhara bridge; parametric
    // 24 m for an unnamed suspension-signature crossing.
    const h = /dodhara|दोधारा/i.test(zone.bridgeName) ? 32.72 : 24;
    const n = bridgeLen >= 40 ? Math.max(2, Math.min(8, Math.floor(bridgeLen / 110))) : 0;
    for (let i = 0; i < n; i++) {
      const d = ((i + 0.5) / n) * bridgeLen;
      const p = pointAt(bridgeLine, d);
      pylons.push({ x: p.x, z: p.z, yaw: Math.atan2(-p.dz, p.dx), h });
      // Wind stays steady the narrow footway: one short diagonal cable
      // from the pylon mid-height to the deck fore and aft.
      for (const dir of [-1, 1]) {
        const q = pointAt(bridgeLine, Math.max(0, Math.min(bridgeLen, d + dir * 14)));
        const span = Math.hypot(q.x - p.x, q.z - p.z);
        if (span < 4 || stays.length >= 32) continue;
        const yTop = h * 0.55;
        stays.push({
          x: (p.x + q.x) / 2,
          z: (p.z + q.z) / 2,
          yaw: Math.atan2(-(q.z - p.z), q.x - p.x),
          y: (yTop + 1) / 2,
          len: Math.hypot(span, yTop - 1) + 0.15,
          pitch: Math.atan2(1 - yTop, span),
        });
      }
    }
    // Main cables: sagging sub-segments between consecutive
    // pylon tops (both deck edges share the layout; the
    // geometry offsets ±deckHalf). Sag ~12% of span.
    for (let i = 1; i < pylons.length; i++) {
      const a = pylons[i - 1], b = pylons[i];
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
      const sub = 5;
      for (let k = 0; k < sub; k++) {
        const t0 = k / sub, t1 = (k + 1) / sub;
        // The deck load is uniform, so the cable hangs as a parabola,
        // not a sine wave.
        const y0 = h - 4 * t0 * (1 - t0) * span * 0.12;
        const y1 = h - 4 * t1 * (1 - t1) * span * 0.12;
        cables.push({
          x: a.x + (b.x - a.x) * ((t0 + t1) / 2),
          z: a.z + (b.z - a.z) * ((t0 + t1) / 2),
          yaw,
          len: Math.hypot(span / sub, y1 - y0) + 0.2,
          y: (y0 + y1) / 2,
          pitch: Math.atan2(y1 - y0, span / sub),
        });
      }
      // Vertical suspenders between the cable and the deck, evenly along
      // the span and capped for the tri budget.
      const deckY = 1;
      const m = Math.max(2, Math.min(12, Math.floor(span / 12)));
      for (let k = 1; k < m && hangers.length < 72; k++) {
        const t = k / m;
        const cableY = h - 4 * t * (1 - t) * span * 0.12;
        const len = cableY - deckY;
        if (len < 1.5) continue;
        hangers.push({
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          yaw,
          y: deckY + len / 2,
          len,
        });
      }
    }
    for (const d of bridgeLen > 0 ? [4, Math.max(4, bridgeLen - 4)] : []) {
      const p = pointAt(bridgeLine, d);
      anchorBlocks.push({ x: p.x, z: p.z, yaw: Math.atan2(-p.dz, p.dx) });
    }
    // Side spans: the main cable runs from each end pylon down to its
    // anchor block, with a shallow sag. Same sub-segment shape as the
    // main span so the geometry builder needs no special case.
    const anchorY = 3.9;
    const sideSpan = (pylon: { x: number; z: number; h: number }, toward: number) => {
      const p = pointAt(bridgeLine, toward);
      const dx = p.x - pylon.x, dz = p.z - pylon.z;
      const span = Math.hypot(dx, dz);
      if (span < 1) return;
      const yaw = Math.atan2(-dz, dx);
      const sub = 4;
      for (let k = 0; k < sub; k++) {
        const t0 = k / sub, t1 = (k + 1) / sub;
        const y0 = pylon.h + (anchorY - pylon.h) * t0 - Math.sin(Math.PI * t0) * span * 0.02;
        const y1 = pylon.h + (anchorY - pylon.h) * t1 - Math.sin(Math.PI * t1) * span * 0.02;
        cables.push({
          x: pylon.x + dx * ((t0 + t1) / 2),
          z: pylon.z + dz * ((t0 + t1) / 2),
          yaw,
          len: Math.hypot(span / sub, y1 - y0) + 0.2,
          y: (y0 + y1) / 2,
          pitch: Math.atan2(y1 - y0, span / sub),
        });
      }
    };
    if (pylons.length >= 2) {
      sideSpan(pylons[0], 4);
      sideSpan(pylons[pylons.length - 1], Math.max(4, bridgeLen - 4));
    }
  } else {
    // Pier rows every ~55 m under the deck, capped; ends
    // stay clear (abutments are Completeness R1's).
    sampleLine(bridgeLine, 55, 40, (x, z, dx, dz) => {
      if (piers.length < 10) {
        piers.push({ x, z, yaw: Math.atan2(-dx, -dz), w: Math.max(width, 4) });
      }
    });
  }

  // Parapet rails along both deck edges, segmented with
  // the data line (post spacing handled in geometry).
  const parapets: RiverfrontLayout['parapets'] = [];
  for (let i = 1; i < bridgeLine.length && parapets.length < 60; i++) {
    const [ax, az] = bridgeLine[i - 1];
    const [bx, bz] = bridgeLine[i];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 6) continue;
    const dx = (bx - ax) / seg, dz = (bz - az) / seg;
    for (const side of [-1, 1]) {
      parapets.push({
        x: (ax + bx) / 2 - dz * side * deckHalf,
        z: (az + bz) / 2 + dx * side * deckHalf,
        yaw: Math.atan2(-dz, dx),
        len: seg,
      });
    }
  }

  // --- River bank works along the data river line ---
  // Groynes: OSM maps stone groynes/dykes on both reaches;
  // spurs every ~90 m alternating banks, pointing
  // downstream-ish into the channel. Positions parametric
  // along the data line, capped.
  const groynes: RiverfrontLayout['groynes'] = [];
  let groyneSide = 1;
  sampleLine(zone.river, 90, 45, (x, z, dx, dz) => {
    if (groynes.length >= 10) return;
    groyneSide = -groyneSide;
    const off = zone.riverWidth / 2 + 4;
    groynes.push({
      x: x - dz * groyneSide * off * 0.55,
      z: z + dx * groyneSide * off * 0.55,
      yaw: Math.atan2(-(dx * groyneSide + dz * 0.35), -dz * groyneSide + dx * 0.35),
      len: 16 + r() * 8,
    });
  });

  // Dyke-crest / riprap stones along both banks.
  const bankStones: RiverfrontLayout['bankStones'] = [];
  for (const side of [-1, 1]) {
    sampleLine(zone.river, 14, side > 0 ? 4 : 11, (x, z, dx, dz) => {
      if (bankStones.length >= 140 || r() > 0.75) return;
      const off = side * (zone.riverWidth / 2 + 2.5 + r() * 2);
      bankStones.push({ x: x - dz * off, z: z + dx * off, s: 0.7 + r() * 1.1 });
    });
  }

  // Sand-bar stones on data sand areas only.
  const sandStones: RiverfrontLayout['sandStones'] = [];
  for (const s of zone.sandAreas) {
    const n = Math.min(24, Math.max(4, Math.floor(s.r / 6)));
    for (let i = 0; i < n && sandStones.length < 72; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * Math.min(s.r, 60) * 0.8;
      sandStones.push({ x: s.at[0] + Math.cos(a) * d, z: s.at[1] + Math.sin(a) * d, s: 0.5 + r() * 0.9 });
    }
  }

  // --- Signboards (plain, no lettering — user rule) ---
  // Direction sign at the east (town-side) bridge approach:
  // the bridge-line end nearer the disc edge on the +x
  // side, offset clear of the deck. Evidenced corridor
  // sign type; exact board/position parametric.
  let directionSign: RiverfrontLayout['directionSign'] = null;
  {
    const a = pointAt(bridgeLine, 10);
    const b = pointAt(bridgeLine, Math.max(10, bridgeLen - 10));
    const east = a.x >= b.x ? a : b;
    const side = east === a ? 1 : -1;
    directionSign = {
      x: east.x - east.dz * side * (deckHalf + 2.2),
      z: east.z + east.dx * side * (deckHalf + 2.2),
      yaw: Math.atan2(east.dx * side, east.dz * side),
    };
  }
  // Route markers along the riverside roads.
  const routeMarkers: RiverfrontLayout['routeMarkers'] = [];
  for (const road of zone.riversideRoads) {
    sampleLine(road.line, 180, 60, (x, z, dx, dz) => {
      if (routeMarkers.length >= 6) return;
      const off = road.width / 2 + 1.4;
      routeMarkers.push({ x: x - dz * off, z: z + dx * off, yaw: Math.atan2(dx, dz) });
    });
    if (routeMarkers.length >= 6) break;
  }

  // --- Planting: bank shrubs/grass + corner trees ---
  // Riverine scrub/wood/wetland is mapped on both reaches;
  // positions parametric along the data river line and
  // riverside verges, clear of the channel and carriageway.
  const planting: RiverfrontPlant[] = [];
  for (const side of [-1, 1]) {
    sampleLine(zone.river, 11, side > 0 ? 2 : 7, (x, z, dx, dz) => {
      if (planting.length >= 120 || r() > 0.62) return;
      const off = side * (zone.riverWidth / 2 + 5 + r() * 9);
      const px = x - dz * off, pz = z + dx * off;
      if (lineDist(px, pz, bridgeLine) < deckHalf + 3) return;
      planting.push({
        x: px, z: pz, s: 0.8 + r() * 0.9, tone: r(),
        kind: r() < 0.55 ? 'shrub' : 'grass',
      });
    });
  }
  for (const road of zone.riversideRoads) {
    sampleLine(road.line, 16, 5, (x, z, dx, dz) => {
      if (planting.length >= 140 || r() > 0.4) return;
      const side = r() < 0.5 ? 1 : -1;
      const off = side * (road.width / 2 + 2 + r() * 2.5);
      planting.push({
        x: x - dz * off, z: z + dx * off, s: 0.7 + r() * 0.8, tone: r(),
        kind: r() < 0.5 ? 'shrub' : 'grass',
      });
    });
  }

  const cornerTrees: RiverfrontLayout['cornerTrees'] = [];
  sampleLine(zone.river, 95, 30, (x, z, dx, dz) => {
    if (cornerTrees.length >= 8) return;
    const side = cornerTrees.length % 2 === 0 ? 1 : -1;
    const off = side * (zone.riverWidth / 2 + 13 + r() * 8);
    const px = x - dz * off, pz = z + dx * off;
    if (lineDist(px, pz, bridgeLine) < deckHalf + 6) return;
    if (zone.riversideRoads.some((rd) => lineDist(px, pz, rd.line) < rd.width / 2 + 3)) return;
    cornerTrees.push({ x: px, z: pz, yaw: r() * Math.PI * 2, s: 1.05 + r() * 0.45, tone: r() });
  });

  // --- Idlers at the east landing (fictional) ---
  const idlerSpots: RiverfrontIdlerSpot[] = [];
  if (directionSign) {
    const base = pointAt(bridgeLine, bridgeLen / 2);
    for (let i = 0; i < 3; i++) {
      const at: XZ = [
        directionSign.x + (r() - 0.5) * 7 + i * 1.6,
        directionSign.z + (r() - 0.5) * 7,
      ];
      idlerSpots.push({ at, face: [base.x, base.z] });
    }
  }

  return {
    piers, pylons, cables, hangers, stays, anchorBlocks, parapets, groynes,
    bankStones, sandStones, directionSign, routeMarkers,
    planting, cornerTrees, idlerSpots,
  };
}
