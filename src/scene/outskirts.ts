import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * AREA-012 — Remaining outskirts, Round 74
 * (see docs/areas/AREA-012-GEOGRAPHIC-REFERENCE.md).
 *
 * The residual roadmap area, defined by exclusion from
 * data — no village name, settlement boundary or building
 * is invented. Completed areas own the bazaar, lanes,
 * named corridors, NH01 (AREA-007), riverfront
 * (AREA-008/MAH-016), residential south (AREA-009),
 * south fields/ponds (AREA-010) and the airstrip
 * (AREA-011); generic systems own road decks, mapped
 * walls/fences, plot gates/hand pumps (kept, none added)
 * and data trees. The genuinely missing slice built here
 * is verge micro-detail where the built town thins into
 * open land: unnamed, low-density (<=8 building centroids
 * within 60 m) residential/service/path samples within
 * 35 m of a data open-land polygon (farmland/orchard/
 * vineyard, forest, scrub/meadow/wetland) — plain kerb
 * blocks, plain marker posts, up to 4 plain signboards
 * (no lettering), wall stubs + plain gate posts ONLY at
 * data barrier endpoints, and verge stones/shrubs/grass/
 * sparse trees on the open-land side. Samples adjoining
 * only a south-half farmland polygon are skipped: that
 * edge is AREA-010's, never duplicated.
 *
 * Append-last: derived only from data roads/areas/
 * buildings/barriers/trees with its own rng stream.
 * Geometry merges into the existing
 * detail-residential-blocks mesh (poiDetails.ts) — no new
 * draw call.
 */

/** Plain verge kerb blocks (open-land side). */
export const AREA012_MAX_KERBS = 40;
/** Plain verge marker posts (no lettering). */
export const AREA012_MAX_MARKERS = 24;
/** Plain signboards (no lettering). */
export const AREA012_MAX_SIGNBOARDS = 4;
/** Wall stubs / gate posts at data barrier endpoints. */
export const AREA012_MAX_WALLS = 12;
export const AREA012_MAX_GATES = 12;
/** Verge stones / shrubs / grass / trees. */
export const AREA012_MAX_STONES = 48;
export const AREA012_MAX_SHRUBS = 32;
export const AREA012_MAX_GRASS = 32;
export const AREA012_MAX_TREES = 6;
/** Fringe qualification (see geographic reference). */
export const AREA012_OPEN_LAND_M = 35;
export const AREA012_MAX_BUILDINGS_60M = 8;
export const AREA012_MAX_ROAD_WIDTH_M = 9;
export const AREA012_SAMPLE_STEP_M = 18;

export interface A12Item { x: number; z: number; yaw: number }
export interface A12Segment extends A12Item { len: number }
export interface A12Plant { x: number; z: number; s: number; tone: number }
export interface A12Stone { x: number; z: number; s: number; yaw: number }
export interface A12Sample { x: number; z: number; roadId: string; buildings60m: number }

export interface OutskirtsLayout {
  /** Qualifying fringe samples / roads / open-land polygons. */
  samples: A12Sample[];
  roads: number;
  openPolygons: number;
  kerbs: A12Item[];
  markers: A12Item[];
  signboards: A12Item[];
  walls: A12Segment[];
  gates: A12Item[];
  stones: A12Stone[];
  shrubs: A12Plant[];
  grass: A12Plant[];
  trees: A12Plant[];
}

interface OpenRing { ring: XZ[]; centroid: XZ; southField: boolean }
interface FringeSample extends A12Sample {
  dir: XZ; side: number; halfWidth: number;
}

const OPEN_SUBS = new Set(['scrub', 'meadow', 'wetland']);

function isOpenLand(kind: string, sub?: string): boolean {
  if (kind === 'forest') return true;
  if (kind === 'field') return !sub || sub === 'orchard' || sub === 'vineyard';
  if (kind === 'grass') return !!sub && OPEN_SUBS.has(sub);
  return false;
}

/** Distance to a ring + closest ring point (0 inside). */
function ringDist(x: number, z: number, ring: XZ[]): { d: number; px: number; pz: number } {
  let best = Infinity, px = ring[0][0], pz = ring[0][1];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const cx = a[0] + dx * t, cz = a[1] + dz * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < best) { best = d; px = cx; pz = cz; }
  }
  return { d: pointInRing(x, z, ring) ? 0 : best, px, pz };
}

/**
 * AREA-012 layout, parametric on data fringe samples.
 * Deterministic per seed; empty without qualifying samples.
 */
export function outskirtsLayout(data: CityData, proj: LocalProjection, seed = 0xa012): OutskirtsLayout {
  const out: OutskirtsLayout = {
    samples: [], roads: 0, openPolygons: 0,
    kerbs: [], markers: [], signboards: [], walls: [], gates: [],
    stones: [], shrubs: [], grass: [], trees: [],
  };

  const open: OpenRing[] = [];
  for (const a of data.areas) {
    if (!isOpenLand(a.kind, a.sub)) continue;
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    let cx = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cz += p[1]; }
    const centroid: XZ = [cx / ring.length, cz / ring.length];
    // AREA-010 owns south-half farmland edges (its gate).
    open.push({ ring, centroid, southField: a.kind === 'field' && !a.sub && centroid[1] > 0 });
  }
  out.openPolygons = open.length;
  if (!open.length) return out;

  // Building centroids in a 60 m grid for the density gate.
  const cell = 60;
  const grid = new Map<string, XZ[]>();
  for (const b of data.buildings) {
    if (b.isPart) continue;
    const ring = b.polygon[0];
    if (!ring?.length) continue;
    let cx = 0, cz = 0;
    for (const p of ring) { const q = proj.project(p); cx += q[0]; cz += q[1]; }
    const c: XZ = [cx / ring.length, cz / ring.length];
    const key = `${Math.floor(c[0] / cell)},${Math.floor(c[1] / cell)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(c); else grid.set(key, [c]);
  }
  const buildingsWithin60 = (x: number, z: number): number => {
    let n = 0;
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
    for (let i = gx - 1; i <= gx + 1; i++) {
      for (let j = gz - 1; j <= gz + 1; j++) {
        for (const c of grid.get(`${i},${j}`) ?? []) {
          if (Math.hypot(c[0] - x, c[1] - z) <= 60) n++;
        }
      }
    }
    return n;
  };

  const fringe: FringeSample[] = [];
  const roadIds = new Set<string>();
  for (const rd of data.roads) {
    if (rd.name || rd.bridge || rd.tunnel) continue; // named = MAH corridor
    if (rd.cls !== 'residential' && rd.cls !== 'service' && rd.cls !== 'path') continue;
    if (rd.width > AREA012_MAX_ROAD_WIDTH_M) continue; // wide path = AREA-011 runway
    const line = rd.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg < 4) continue;
      const dir: XZ = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
      const n = Math.max(1, Math.floor(seg / AREA012_SAMPLE_STEP_M));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        // Nearest qualifying open land; south fields never
        // qualify a sample on their own (AREA-010's edge).
        let best: { d: number; px: number; pz: number; centroid: XZ } | null = null;
        for (const o of open) {
          if (o.southField) continue;
          const r = ringDist(x, z, o.ring);
          if (r.d <= AREA012_OPEN_LAND_M && (!best || r.d < best.d)) {
            best = { ...r, centroid: o.centroid };
          }
        }
        if (!best) continue;
        const buildings60m = buildingsWithin60(x, z);
        if (buildings60m > AREA012_MAX_BUILDINGS_60M) continue;
        // Open-land side: toward the closest ring point
        // (toward the centroid when the road crosses it).
        const vx = (best.d > 0 ? best.px : best.centroid[0]) - x;
        const vz = (best.d > 0 ? best.pz : best.centroid[1]) - z;
        const cross = dir[0] * vz - dir[1] * vx;
        fringe.push({
          x, z, roadId: rd.id, buildings60m,
          dir, side: cross >= 0 ? 1 : -1, halfWidth: rd.width / 2,
        });
        roadIds.add(rd.id);
      }
    }
  }
  if (!fringe.length) return out;
  out.samples = fringe.map(({ x, z, roadId, buildings60m }) => ({ x, z, roadId, buildings60m }));
  out.roads = roadIds.size;

  const r = rng(seed ^ 0xa012);
  const yawOf = (dir: XZ): number => Math.atan2(-dir[1], dir[0]);
  /** Point offset to the open-land side of a sample. */
  const verge = (s: FringeSample, off: number, along = 0): { x: number; z: number } => ({
    x: s.x - s.dir[1] * s.side * off + s.dir[0] * along,
    z: s.z + s.dir[0] * s.side * off + s.dir[1] * along,
  });

  // Plain kerb blocks + marker posts along the verge.
  for (let i = 0; i < fringe.length && out.kerbs.length < AREA012_MAX_KERBS; i++) {
    const s = fringe[i];
    const p = verge(s, s.halfWidth + 0.35);
    out.kerbs.push({ x: p.x, z: p.z, yaw: yawOf(s.dir) });
    if (i % 2 === 0 && out.markers.length < AREA012_MAX_MARKERS) {
      const m = verge(s, s.halfWidth + 1.1);
      out.markers.push({ x: m.x, z: m.z, yaw: yawOf(s.dir) });
    }
  }

  // Plain signboards, spaced along the fringe (no lettering).
  for (const s of fringe) {
    if (out.signboards.length >= AREA012_MAX_SIGNBOARDS) break;
    if (out.signboards.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 80)) continue;
    const p = verge(s, s.halfWidth + 1.6);
    out.signboards.push({ x: p.x, z: p.z, yaw: yawOf(s.dir) });
  }

  // Wall stubs + plain gate posts ONLY at data barrier
  // endpoints near a qualifying sample — mapped barriers
  // themselves stay infrastructure.ts, nothing invented.
  const seenEnds = new Set<string>();
  for (const bar of data.barriers ?? []) {
    if (out.gates.length >= AREA012_MAX_GATES) break;
    const line = bar.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    for (const end of [0, line.length - 1]) {
      if (out.gates.length >= AREA012_MAX_GATES) break;
      const e = line[end];
      const next = line[end === 0 ? 1 : line.length - 2];
      const key = `${Math.round(e[0])},${Math.round(e[1])}`;
      if (seenEnds.has(key)) continue;
      if (!fringe.some((s) => Math.hypot(s.x - e[0], s.z - e[1]) <= 20)) continue;
      seenEnds.add(key);
      const dl = Math.hypot(next[0] - e[0], next[1] - e[1]) || 1;
      const dir: XZ = [(next[0] - e[0]) / dl, (next[1] - e[1]) / dl];
      out.gates.push({ x: e[0], z: e[1], yaw: yawOf(dir) });
      if (out.walls.length < AREA012_MAX_WALLS) {
        out.walls.push({
          x: e[0] + dir[0] * 2.5, z: e[1] + dir[1] * 2.5,
          yaw: yawOf(dir), len: 4,
        });
      }
    }
  }

  // Verge scatter on the open-land side only.
  const scatter = (cap: number, make: (x: number, z: number) => void) => {
    for (let i = 0; i < cap; i++) {
      const s = fringe[Math.floor(r() * fringe.length) % fringe.length];
      const p = verge(s, s.halfWidth + 0.8 + r() * 2.4, (r() - 0.5) * 12);
      make(p.x, p.z);
    }
  };
  // Scatter scales with fringe length so a single sample
  // never saturates the caps in one cluster.
  scatter(Math.min(AREA012_MAX_STONES, fringe.length * 2), (x, z) =>
    out.stones.push({ x, z, s: 0.2 + r() * 0.5, yaw: r() * Math.PI * 2 }));
  scatter(Math.min(AREA012_MAX_SHRUBS, fringe.length), (x, z) =>
    out.shrubs.push({ x, z, s: 0.7 + r() * 0.7, tone: r() }));
  scatter(Math.min(AREA012_MAX_GRASS, fringe.length), (x, z) =>
    out.grass.push({ x, z, s: 0.8 + r() * 0.8, tone: r() }));

  // Sparse verge trees, spaced, clear of data trees.
  const dataTrees = data.trees.map((p) => proj.project(p));
  for (const s of fringe) {
    if (out.trees.length >= AREA012_MAX_TREES) break;
    const p = verge(s, s.halfWidth + 4.5);
    if (out.trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 60)) continue;
    if (dataTrees.some((t) => Math.hypot(t[0] - p.x, t[1] - p.z) < 12)) continue;
    out.trees.push({ x: p.x, z: p.z, s: 1 + r() * 0.4, tone: r() });
  }
  return out;
}
