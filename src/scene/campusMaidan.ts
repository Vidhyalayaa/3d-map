import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * AREA-006 — Campus / maidan edge, Round 75
 * (see docs/areas/AREA-006-GEOGRAPHIC-REFERENCE.md).
 *
 * MAH-012 corrected the roadmap line: the huge maidan
 * between Campus Rd and Science Campus Road is Far-Western
 * University / Siddhanath Multiple Campus ground, NOT
 * Siddhanath Science Campus (east), and the catalogue's
 * dirt cricket pitch was not observed. Pradip's FWU work
 * is on main, not this branch — never duplicated here:
 * Multiple Campus / Far-Western / FWU POIs never anchor,
 * and the 200 m maidan gate keeps the FWU pitch (≈500 m
 * west of the Science anchor) out of a merged section.
 * Already built and untouched: the campus.ts band
 * (shader/poles/benches/trees/stones/cricket pavilion)
 * and MAH-012 (corridors, football markings, frontages).
 *
 * The genuinely missing slice: edge micro-detail at the
 * Science Campus data anchor — plain kerbs/benches/
 * signboards (no lettering) and stones/shrubs/grass/trees
 * along data campus paths (path/service within 140 m)
 * and around a qualifying data maidan ring (grass
 * >= 4,000 m² within 200 m of the anchor). Plain
 * goalposts ONLY when that maidan is data-classed
 * sub:'pitch'. Wall stubs + plain gates ONLY at data
 * barrier endpoints (campus boundary UNVERIFIED). No
 * poles (powerDetails owns the band), no hand pumps
 * (none evidenced; existing kept), no institution or
 * building name beyond the data POI.
 *
 * Append-last: own rng stream; geometry merges into the
 * existing detail-residential-blocks mesh (poiDetails.ts)
 * — no new draw call.
 */

export const AREA006_MAX_KERBS = 32;
export const AREA006_MAX_BENCHES = 8;
export const AREA006_MAX_SIGNBOARDS = 2;
export const AREA006_MAX_GOALS = 2;
export const AREA006_MAX_WALLS = 8;
export const AREA006_MAX_GATES = 8;
export const AREA006_MAX_STONES = 36;
export const AREA006_MAX_SHRUBS = 24;
export const AREA006_MAX_GRASS = 24;
export const AREA006_MAX_TREES = 6;
/** Campus-path samples must sit within this of the anchor. */
export const AREA006_ANCHOR_RADIUS_M = 140;
/** Maidan ring must lie within this of the anchor. */
export const AREA006_MAIDAN_MAX_DIST_M = 200;
export const AREA006_MAIDAN_MIN_AREA_M2 = 4000;
export const AREA006_MAX_PATH_WIDTH_M = 9;
export const AREA006_SAMPLE_STEP_M = 18;

export interface A06Item { x: number; z: number; yaw: number }
export interface A06Segment extends A06Item { len: number }
export interface A06Plant { x: number; z: number; s: number; tone: number }
export interface A06Stone { x: number; z: number; s: number; yaw: number }

export interface CampusMaidanLayout {
  /** Data POI name of the anchor ('' when none; never invented). */
  anchorName: string;
  /** Qualifying campus-path samples / roads. */
  pathSamples: number;
  pathRoads: number;
  /** Qualifying maidan (null without one near the anchor). */
  maidan: { areaM2: number; kind: string; pitch: boolean } | null;
  kerbs: A06Item[];
  benches: A06Item[];
  signboards: A06Item[];
  goals: A06Item[];
  walls: A06Segment[];
  gates: A06Item[];
  stones: A06Stone[];
  shrubs: A06Plant[];
  grass: A06Plant[];
  trees: A06Plant[];
}

const EDU_KINDS = new Set(['school', 'college', 'university', 'kindergarten', 'education']);
/** Science Campus only — Multiple/FWU are Pradip-on-main / MAH-012. */
const SCIENCE_NAME = /science\s*campus/i;
const EXCLUDED_NAME = /multiple\s*campus|far[\s-]*western|\bfwu\b/i;

export function isScienceCampusAnchor(name: string, kind: string): boolean {
  return EDU_KINDS.has(kind) && SCIENCE_NAME.test(name) && !EXCLUDED_NAME.test(name);
}

function ringDist(x: number, z: number, ring: XZ[]): number {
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

interface EdgeSample { x: number; z: number; dir: XZ; halfWidth: number; face: XZ }

/**
 * AREA-006 layout, parametric on the data anchor / paths /
 * maidan ring. Deterministic per seed; empty without a
 * Science Campus anchor plus a qualifying path or maidan.
 */
export function campusMaidanLayout(data: CityData, proj: LocalProjection, seed = 0xa006): CampusMaidanLayout {
  const out: CampusMaidanLayout = {
    anchorName: '', pathSamples: 0, pathRoads: 0, maidan: null,
    kerbs: [], benches: [], signboards: [], goals: [],
    walls: [], gates: [], stones: [], shrubs: [], grass: [], trees: [],
  };

  // Anchor: Science-Campus-named education POI with the most
  // buildings inside the campus radius (campus.ts pattern).
  const candidates = data.pois
    .filter((p) => isScienceCampusAnchor(p.name ?? '', p.kind))
    .map((p) => ({ name: p.name, at: proj.project(p.pos) }));
  if (!candidates.length) return out;
  const cents: XZ[] = [];
  for (const b of data.buildings) {
    if (b.isPart) continue;
    const ring = b.polygon[0];
    if (!ring?.length) continue;
    let x = 0, z = 0;
    for (const p of ring) { const q = proj.project(p); x += q[0]; z += q[1]; }
    cents.push([x / ring.length, z / ring.length]);
  }
  let anchor = candidates[0];
  let bestN = -1;
  for (const c of candidates) {
    const n = cents.filter(([x, z]) => Math.hypot(x - c.at[0], z - c.at[1]) <= AREA006_ANCHOR_RADIUS_M).length;
    if (n > bestN) { bestN = n; anchor = c; }
  }
  const [ax, az] = anchor.at;
  out.anchorName = anchor.name;

  // Campus paths: data path/service within the anchor radius.
  const pathSamples: EdgeSample[] = [];
  const roadIds = new Set<string>();
  for (const rd of data.roads) {
    if (rd.cls !== 'path' && rd.cls !== 'service') continue;
    if (rd.bridge || rd.tunnel || rd.width > AREA006_MAX_PATH_WIDTH_M) continue;
    const line = rd.line.map((p) => proj.project(p));
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg < 4) continue;
      const dir: XZ = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
      const n = Math.max(1, Math.floor(seg / AREA006_SAMPLE_STEP_M));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        if (Math.hypot(x - ax, z - az) > AREA006_ANCHOR_RADIUS_M) continue;
        pathSamples.push({ x, z, dir, halfWidth: rd.width / 2, face: [ax, az] });
        roadIds.add(rd.id);
      }
    }
  }
  out.pathSamples = pathSamples.length;
  out.pathRoads = roadIds.size;

  // Maidan: largest qualifying grass/field near the anchor.
  let maidanRing: XZ[] | null = null;
  let maidanCentroid: XZ = [ax, az];
  for (const a of data.areas) {
    if (a.kind !== 'grass') continue; // field = farmland (AREA-010), never a maidan
    if (a.sub && a.sub !== 'pitch') continue; // scrub/meadow/cover-* never
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
    let twice = 0, cx = 0, cz = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
      twice += x1 * z2 - x2 * z1; cx += x1; cz += z1;
    }
    const areaM2 = Math.abs(twice) / 2;
    if (areaM2 < AREA006_MAIDAN_MIN_AREA_M2) continue;
    if (ringDist(ax, az, ring) > AREA006_MAIDAN_MAX_DIST_M) continue;
    if (!out.maidan || areaM2 > out.maidan.areaM2) {
      out.maidan = { areaM2, kind: a.kind, pitch: a.sub === 'pitch' };
      maidanRing = ring;
      maidanCentroid = [cx / ring.length, cz / ring.length];
    }
  }

  if (!pathSamples.length && !maidanRing) {
    out.anchorName = '';
    return out;
  }

  // Edge samples: maidan perimeter first, then campus paths.
  const edge: EdgeSample[] = [];
  if (maidanRing) {
    const ring = maidanRing;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg < 6) continue;
      const dir: XZ = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
      const n = Math.max(1, Math.floor(seg / 24));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        edge.push({
          x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t,
          dir, halfWidth: 0, face: maidanCentroid,
        });
      }
    }
  }
  const r = rng(seed ^ 0xa006);
  const yawOf = (dir: XZ): number => Math.atan2(-dir[1], dir[0]);
  /** Offset away from the faced ground (outside the ring / path verge). */
  const outward = (s: EdgeSample, off: number, along = 0): { x: number; z: number } => {
    let nx = -s.dir[1], nz = s.dir[0];
    if ((s.x + nx - s.face[0]) ** 2 + (s.z + nz - s.face[1]) ** 2
      < (s.x - nx - s.face[0]) ** 2 + (s.z - nz - s.face[1]) ** 2) { nx = -nx; nz = -nz; }
    return { x: s.x + nx * off + s.dir[0] * along, z: s.z + nz * off + s.dir[1] * along };
  };
  const all = [...edge, ...pathSamples];

  for (let i = 0; i < all.length && out.kerbs.length < AREA006_MAX_KERBS; i++) {
    const s = all[i];
    const p = outward(s, s.halfWidth + 0.4);
    out.kerbs.push({ x: p.x, z: p.z, yaw: yawOf(s.dir) });
  }
  // Benches spaced along the edge, facing the ground/anchor.
  for (const s of all) {
    if (out.benches.length >= AREA006_MAX_BENCHES) break;
    const p = outward(s, s.halfWidth + 1.6);
    if (out.benches.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 28)) continue;
    out.benches.push({ x: p.x, z: p.z, yaw: Math.atan2(s.face[0] - p.x, s.face[1] - p.z) });
  }
  // Plain signboards at the path samples nearest the anchor.
  const nearPaths = [...pathSamples].sort((a, b) =>
    Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az));
  for (const s of nearPaths) {
    if (out.signboards.length >= AREA006_MAX_SIGNBOARDS) break;
    const p = outward(s, s.halfWidth + 1.4);
    if (out.signboards.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 40)) continue;
    out.signboards.push({ x: p.x, z: p.z, yaw: yawOf(s.dir) });
  }

  // Goalposts ONLY on a data pitch maidan, at the long-axis ends.
  if (out.maidan?.pitch && maidanRing) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of maidanRing) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const [cx, cz] = maidanCentroid;
    if (maxX - minX >= maxZ - minZ) {
      const inset = Math.min(12, (maxX - minX) * 0.12);
      out.goals.push({ x: minX + inset, z: cz, yaw: Math.PI / 2 });
      out.goals.push({ x: maxX - inset, z: cz, yaw: Math.PI / 2 });
    } else {
      const inset = Math.min(12, (maxZ - minZ) * 0.12);
      out.goals.push({ x: cx, z: minZ + inset, yaw: 0 });
      out.goals.push({ x: cx, z: maxZ - inset, yaw: 0 });
    }
  }

  // Walls/gates ONLY at data barrier endpoints near the anchor.
  const seenEnds = new Set<string>();
  for (const bar of data.barriers ?? []) {
    if (out.gates.length >= AREA006_MAX_GATES) break;
    const line = bar.line.map((p) => proj.project(p));
    if (line.length < 2) continue;
    for (const end of [0, line.length - 1]) {
      if (out.gates.length >= AREA006_MAX_GATES) break;
      const e = line[end];
      const next = line[end === 0 ? 1 : line.length - 2];
      const key = `${Math.round(e[0])},${Math.round(e[1])}`;
      if (seenEnds.has(key)) continue;
      if (Math.hypot(e[0] - ax, e[1] - az) > AREA006_ANCHOR_RADIUS_M) continue;
      seenEnds.add(key);
      const dl = Math.hypot(next[0] - e[0], next[1] - e[1]) || 1;
      const dir: XZ = [(next[0] - e[0]) / dl, (next[1] - e[1]) / dl];
      out.gates.push({ x: e[0], z: e[1], yaw: yawOf(dir) });
      if (out.walls.length < AREA006_MAX_WALLS) {
        out.walls.push({ x: e[0] + dir[0] * 2.5, z: e[1] + dir[1] * 2.5, yaw: yawOf(dir), len: 4 });
      }
    }
  }

  // Edge scatter, scaled by sample count.
  const scatter = (cap: number, make: (x: number, z: number) => void) => {
    for (let i = 0; i < cap; i++) {
      const s = all[Math.floor(r() * all.length) % all.length];
      const p = outward(s, s.halfWidth + 0.8 + r() * 2.2, (r() - 0.5) * 12);
      make(p.x, p.z);
    }
  };
  scatter(Math.min(AREA006_MAX_STONES, all.length * 2), (x, z) =>
    out.stones.push({ x, z, s: 0.2 + r() * 0.5, yaw: r() * Math.PI * 2 }));
  scatter(Math.min(AREA006_MAX_SHRUBS, all.length), (x, z) =>
    out.shrubs.push({ x, z, s: 0.7 + r() * 0.7, tone: r() }));
  scatter(Math.min(AREA006_MAX_GRASS, all.length), (x, z) =>
    out.grass.push({ x, z, s: 0.8 + r() * 0.8, tone: r() }));

  const dataTrees = data.trees.map((p) => proj.project(p));
  for (const s of all) {
    if (out.trees.length >= AREA006_MAX_TREES) break;
    const p = outward(s, s.halfWidth + 4.5);
    if (out.trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 36)) continue;
    if (dataTrees.some((t) => Math.hypot(t[0] - p.x, t[1] - p.z) < 12)) continue;
    out.trees.push({ x: p.x, z: p.z, s: 1 + r() * 0.4, tone: r() });
  }
  return out;
}
