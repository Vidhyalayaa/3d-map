import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, ringArea, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * AREA-010 — Fields / rural south + fish ponds, Round 72
 * (see docs/areas/AREA-010-GEOGRAPHIC-REFERENCE.md).
 *
 * The landscape base layer already tints farmland, draws a
 * FLAT bund ribbon on field edges, renders water areas and
 * narrow-waterway ribbons/moisture banks; MAH-013/014 own
 * the residential south block and Gobralya paddy patches.
 * The genuinely missing slice built here is raised edge
 * micro-detail on data polygons in the rural south: bund
 * crest profile on farmland edges, pond-bank crests +
 * water-edge reeds/stones on pond-scale water areas
 * (fish-pond type evidenced SW/south; per-pond identity
 * UNVERIFIED unless sub='aquaculture'), and bank/track
 * edge dressing only where a narrow data waterway or a
 * data path track adjoins a qualifying field/pond — no
 * channel, track, crop, signboard or hand pump invented.
 *
 * Append-last: derived only from data areas/waterways/
 * path roads with its own rng stream. Geometry merges
 * into the existing detail-residential-blocks mesh
 * (poiDetails.ts) — no new draw call.
 */

/** Raised bund crest segments along farmland edges. */
export const AREA010_MAX_BUNDS = 160;
/** Raised pond-bank crest segments along water-area edges. */
export const AREA010_MAX_POND_BANKS = 120;
/** Reed clumps at pond/channel water edges. */
export const AREA010_MAX_REEDS = 48;
/** Small stones on bunds/banks/channel/track edges. */
export const AREA010_MAX_STONES = 48;
/** Bund/bank shrubs. */
export const AREA010_MAX_SHRUBS = 32;
/** Grass tufts on bunds/banks/track edges. */
export const AREA010_MAX_GRASS = 32;
/** Corner trees at field/pond corners. */
export const AREA010_MAX_TREES = 6;
/** Pond-scale water area window (m²): ponds, not lakes/rivers. */
export const AREA010_POND_MIN_M2 = 100;
export const AREA010_POND_MAX_M2 = 30000;
/** Channel/track dressing only within this of a field/pond. */
export const AREA010_ADJACENT_M = 30;

export interface A10Segment { x: number; z: number; yaw: number; len: number }
export interface A10Plant { x: number; z: number; s: number; tone: number }
export interface A10Stone { x: number; z: number; s: number; yaw: number }
export interface A10Polygon { id: string; kind: 'field' | 'pond'; aquaculture: boolean; areaM2: number; centroid: XZ }

export interface FieldsPondsLayout {
  polygons: A10Polygon[];
  bunds: A10Segment[];
  pondBanks: A10Segment[];
  reeds: A10Plant[];
  stones: A10Stone[];
  shrubs: A10Plant[];
  grass: A10Plant[];
  trees: A10Plant[];
  /** Qualifying narrow waterways / path tracks dressed. */
  channels: number;
  tracks: number;
}

interface Ring { poly: A10Polygon; ring: XZ[]; perim: number }

function centroid(ring: XZ[]): XZ {
  let x = 0, z = 0;
  for (const p of ring) { x += p[0]; z += p[1]; }
  return [x / ring.length, z / ring.length];
}
function perimeter(ring: XZ[]): number {
  let L = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    L += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return L;
}
/** Point + direction at arclength s around a closed ring. */
function ringPoint(ring: XZ[], s: number): { x: number; z: number; dir: XZ } {
  let acc = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + seg >= s || i === ring.length - 1) {
      const t = seg > 0 ? Math.max(0, Math.min(1, (s - acc) / seg)) : 0;
      const dl = seg || 1;
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dir: [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl] };
    }
    acc += seg;
  }
  return { x: ring[0][0], z: ring[0][1], dir: [1, 0] };
}
function distToRing(x: number, z: number, ring: XZ[]): number {
  if (pointInRing(x, z, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)));
  }
  return best;
}
/** Crest pieces (~18 m) subdividing a ring's edges. */
function crestSegments(rings: Ring[], cap: number): A10Segment[] {
  const out: A10Segment[] = [];
  for (const { ring } of rings) {
    for (let i = 0; i < ring.length && out.length < cap; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg < 4) continue;
      const pieces = Math.max(1, Math.round(seg / 18));
      const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      for (let k = 0; k < pieces && out.length < cap; k++) {
        const t = (k + 0.5) / pieces;
        out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, yaw, len: seg / pieces });
      }
    }
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * AREA-010 layout, parametric on data polygons/lines.
 * South gate: centroid in the southern half of the bbox
 * (projected z > 0). Deterministic per seed.
 */
export function fieldsPondsLayout(data: CityData, proj: LocalProjection, seed = 0xa010): FieldsPondsLayout {
  const r = rng(seed ^ 0xa010);
  const fields: Ring[] = [];
  const ponds: Ring[] = [];
  for (const a of data.areas) {
    const isField = a.kind === 'field' && !a.sub; // orchard/vineyard/cover: no bunds
    const isPond = a.kind === 'water';
    if (!isField && !isPond) continue;
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    const c = centroid(ring);
    if (c[1] <= 0) continue; // rural south only
    const areaM2 = Math.abs(ringArea(ring));
    if (isPond && (areaM2 < AREA010_POND_MIN_M2 || areaM2 > AREA010_POND_MAX_M2)) continue;
    if (isField && areaM2 < 400) continue;
    const entry: Ring = {
      poly: { id: a.id, kind: isField ? 'field' : 'pond', aquaculture: a.sub === 'aquaculture', areaM2, centroid: c },
      ring, perim: perimeter(ring),
    };
    (isField ? fields : ponds).push(entry);
  }
  const all = [...fields, ...ponds];
  const empty: FieldsPondsLayout = {
    polygons: [], bunds: [], pondBanks: [], reeds: [], stones: [],
    shrubs: [], grass: [], trees: [], channels: 0, tracks: 0,
  };
  if (!all.length) return empty;

  // Adjoining narrow waterways (channels) + path tracks:
  // sampled points within AREA010_ADJACENT_M of a polygon.
  const lineSamples = (lines: XZ[][], step: number): { pts: { x: number; z: number; dir: XZ }[]; used: number } => {
    const pts: { x: number; z: number; dir: XZ }[] = [];
    let used = 0;
    for (const line of lines) {
      let lineUsed = false;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const dl = seg || 1;
        const dir: XZ = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
        for (let s = step / 2; s < seg; s += step) {
          const x = a[0] + dir[0] * s, z = a[1] + dir[1] * s;
          if (all.some((e) => distToRing(x, z, e.ring) <= AREA010_ADJACENT_M)) {
            pts.push({ x, z, dir });
            lineUsed = true;
          }
        }
      }
      if (lineUsed) used++;
    }
    return { pts, used };
  };
  const channelLines = data.waterways
    .filter((w) => w.width <= 6)
    .map((w) => w.line.map((p) => proj.project(p)));
  const trackLines = data.roads
    .filter((rd) => rd.cls === 'path' && !rd.tunnel)
    .map((rd) => rd.line.map((p) => proj.project(p)));
  const channels = lineSamples(channelLines, 14);
  const tracks = lineSamples(trackLines, 14);

  // Edge scatter sources. Offset perpendicular to the edge;
  // side is parametric (bund/bank dressing reads either side).
  type Src = () => { x: number; z: number } | null;
  const ringSrc = (rings: Ring[], offMin: number, offMax: number): Src => () => {
    if (!rings.length) return null;
    const e = rings[Math.floor(r() * rings.length) % rings.length];
    const p = ringPoint(e.ring, r() * e.perim);
    const side = r() < 0.5 ? 1 : -1;
    const off = (offMin + r() * (offMax - offMin)) * side;
    return { x: p.x - p.dir[1] * off, z: p.z + p.dir[0] * off };
  };
  const lineSrc = (pts: { x: number; z: number; dir: XZ }[], off: number): Src => () => {
    if (!pts.length) return null;
    const p = pts[Math.floor(r() * pts.length) % pts.length];
    const side = r() < 0.5 ? 1 : -1;
    const o = off * (0.7 + r() * 0.6) * side;
    return { x: p.x - p.dir[1] * o + (r() - 0.5) * 4, z: p.z + p.dir[0] * o + (r() - 0.5) * 4 };
  };
  const scatter = <T,>(cap: number, quotas: [Src, number][], make: (x: number, z: number) => T): T[] => {
    const out: T[] = [];
    for (const [src, quota] of quotas) {
      let guard = 0;
      const target = Math.min(cap, out.length + quota);
      while (out.length < target && guard++ < quota * 20 + 20) {
        const p = src();
        if (!p) break;
        out.push(make(p.x, p.z));
      }
    }
    // Backfill from the first source that yields points.
    let guard = 0;
    while (out.length < cap && guard++ < cap * 20) {
      let placed = false;
      for (const [src] of quotas) {
        const p = src();
        if (p) { out.push(make(p.x, p.z)); placed = true; break; }
      }
      if (!placed) break;
    }
    return out;
  };

  const reeds = scatter<A10Plant>(AREA010_MAX_REEDS, [
    [ringSrc(ponds, 0.2, 0.9), 32],
    [lineSrc(channels.pts, 2.2), 16],
  ], (x, z) => ({ x, z, s: 0.8 + r() * 0.7, tone: r() }));
  // Reeds need a pond or channel; field-only scenes get none.
  const stones = scatter<A10Stone>(AREA010_MAX_STONES, [
    [ringSrc(all, 0.5, 1.5), 28],
    [lineSrc(channels.pts, 2.6), 10],
    [lineSrc(tracks.pts, 1.6), 10],
  ], (x, z) => ({ x, z, s: 0.2 + r() * 0.5, yaw: r() * Math.PI * 2 }));
  const shrubs = scatter<A10Plant>(AREA010_MAX_SHRUBS, [
    [ringSrc(all, 0.8, 2.0), AREA010_MAX_SHRUBS],
  ], (x, z) => ({ x, z, s: 0.7 + r() * 0.7, tone: r() }));
  const grass = scatter<A10Plant>(AREA010_MAX_GRASS, [
    [ringSrc(all, 0.4, 1.8), 22],
    [lineSrc(tracks.pts, 1.4), 10],
  ], (x, z) => ({ x, z, s: 0.8 + r() * 0.8, tone: r() }));

  // Corner trees: alternate polygon corners, ≥40 m apart.
  const trees: A10Plant[] = [];
  for (const e of all) {
    e.ring.forEach((p, i) => {
      if (trees.length >= AREA010_MAX_TREES || i % 2 !== 0) return;
      if (trees.some((t) => Math.hypot(t.x - p[0], t.z - p[1]) < 40)) return;
      trees.push({ x: p[0], z: p[1], s: 0.95 + r() * 0.35, tone: r() });
    });
    if (trees.length >= AREA010_MAX_TREES) break;
  }

  return {
    polygons: all.map((e) => e.poly),
    bunds: crestSegments(fields, AREA010_MAX_BUNDS),
    pondBanks: crestSegments(ponds, AREA010_MAX_POND_BANKS),
    reeds, stones, shrubs, grass, trees,
    channels: channels.used,
    tracks: tracks.used,
  };
}
