import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * AREA-011 — Airstrip area (west), Round 73
 * (see docs/areas/AREA-011-GEOGRAPHIC-REFERENCE.md).
 *
 * The dirt runway is evidenced (OSM way 27281293,
 * aeroway=runway, surface=ground, width=30, endpoints
 * 28.9568024,80.1475412 -> 28.9646475,80.1456200; CAAN
 * 17/35, 884x30 m) but lies ~2.7 km west of the bundled
 * snapshot bbox, so neither snapshot nor demo carries it.
 * The OSM pipeline already turns an aeroway centreline
 * into a wide dirt `path` road (deck owned by roads.ts)
 * and explore.ts owns the gameplay spawn strip. The
 * genuinely missing slice built here is perimeter /
 * approach micro-detail anchored ONLY on such a data
 * centreline: plain edge markers + threshold bars (no
 * painted centreline, no runway-number lettering on a
 * ground surface), parametric perimeter fence + one
 * plain gate, plain poles, one plain signboard (no
 * lettering), fence-line stones/shrubs/grass/trees.
 * No buildings, aircraft, taxiway, windsock or hand
 * pumps invented. Fence/gate/pole/sign placement is
 * parametric — UNVERIFIED, no surveyed claim.
 *
 * Append-last: derived only from data roads with its own
 * rng stream. Geometry merges into the existing
 * detail-residential-blocks mesh (poiDetails.ts) — no new
 * draw call. Empty in snapshot/demo (width-2 paths can
 * never qualify); activates on streamed/live west data.
 */

/** Plain edge-marker blocks outside both runway edges. */
export const AREA011_MAX_EDGE_MARKERS = 64;
/** Plain threshold bars (4 per end). */
export const AREA011_MAX_THRESHOLD_BARS = 8;
/** Perimeter fence segments (posts + rails). */
export const AREA011_MAX_FENCE = 72;
/** Plain perimeter poles. */
export const AREA011_MAX_POLES = 12;
/** Fence-line stones / shrubs / grass / trees. */
export const AREA011_MAX_STONES = 32;
export const AREA011_MAX_SHRUBS = 24;
export const AREA011_MAX_GRASS = 24;
export const AREA011_MAX_TREES = 6;
/** Runway-centreline qualification (OSM aeroway shape). */
export const AREA011_MIN_WIDTH_M = 15;
export const AREA011_MAX_WIDTH_M = 60;
export const AREA011_MIN_LENGTH_M = 300;

export interface A11Item { x: number; z: number; yaw: number }
export interface A11Segment extends A11Item { len: number }
export interface A11Plant { x: number; z: number; s: number; tone: number }
export interface A11Stone { x: number; z: number; s: number; yaw: number }
export interface A11Runway {
  id: string; lengthM: number; widthM: number; mid: XZ;
  /** Scene yaw of the centreline direction (forward -Z convention). */
  yaw: number;
}

export interface AirstripLayout {
  runways: A11Runway[];
  edgeMarkers: A11Item[];
  thresholdBars: A11Segment[];
  fence: A11Segment[];
  gate: A11Item | null;
  poles: A11Item[];
  signboard: A11Item | null;
  stones: A11Stone[];
  shrubs: A11Plant[];
  grass: A11Plant[];
  trees: A11Plant[];
}

interface Centreline { pts: XZ[]; cum: number[]; length: number; width: number }

function centreline(line: XZ[], width: number): Centreline {
  const cum = [0];
  for (let i = 1; i < line.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  }
  return { pts: line, cum, length: cum[cum.length - 1], width };
}

/** Point, unit direction and left normal at arclength s. */
function at(c: Centreline, s: number): { x: number; z: number; dir: XZ; nrm: XZ } {
  const sc = Math.max(0, Math.min(c.length, s));
  let i = 1;
  while (i < c.cum.length - 1 && c.cum[i] < sc) i++;
  const a = c.pts[i - 1], b = c.pts[i];
  const seg = c.cum[i] - c.cum[i - 1] || 1;
  const t = (sc - c.cum[i - 1]) / seg;
  const dir: XZ = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
  return {
    x: a[0] + (b[0] - a[0]) * t,
    z: a[1] + (b[1] - a[1]) * t,
    dir,
    nrm: [-dir[1], dir[0]],
  };
}

const yawOf = (dir: XZ): number => Math.atan2(-dir[1], dir[0]);

/**
 * AREA-011 layout, parametric on data runway centrelines.
 * Deterministic per seed; empty without a qualifying road.
 */
export function airstripLayout(data: CityData, proj: LocalProjection, seed = 0xa011): AirstripLayout {
  const out: AirstripLayout = {
    runways: [], edgeMarkers: [], thresholdBars: [], fence: [],
    gate: null, poles: [], signboard: null,
    stones: [], shrubs: [], grass: [], trees: [],
  };
  const lines: { id: string; c: Centreline }[] = [];
  for (const rd of data.roads) {
    if (rd.cls !== 'path' || rd.tunnel) continue;
    if (rd.width < AREA011_MIN_WIDTH_M || rd.width > AREA011_MAX_WIDTH_M) continue;
    if (rd.surface !== 'dirt' && rd.surface !== 'ground') continue;
    if (rd.line.length < 2) continue;
    const c = centreline(rd.line.map((p) => proj.project(p)), rd.width);
    if (c.length < AREA011_MIN_LENGTH_M) continue;
    lines.push({ id: rd.id, c });
  }
  if (!lines.length) return out;

  const r = rng(seed ^ 0xa011);
  for (const { id, c } of lines) {
    const half = c.width / 2;
    const mid = at(c, c.length / 2);
    out.runways.push({ id, lengthM: c.length, widthM: c.width, mid: [mid.x, mid.z], yaw: Math.atan2(-mid.dir[0], -mid.dir[1]) });

    // Plain edge markers just outside both edges, ~60 m apart.
    const markerStep = Math.max(40, c.length / 24);
    for (let s = markerStep / 2; s < c.length && out.edgeMarkers.length < AREA011_MAX_EDGE_MARKERS; s += markerStep) {
      const p = at(c, s);
      for (const side of [-1, 1]) {
        if (out.edgeMarkers.length >= AREA011_MAX_EDGE_MARKERS) break;
        out.edgeMarkers.push({
          x: p.x + p.nrm[0] * side * (half + 1.2),
          z: p.z + p.nrm[1] * side * (half + 1.2),
          yaw: yawOf(p.dir),
        });
      }
    }

    // Plain threshold bars across each end (no numbers).
    for (const s of [6, c.length - 6]) {
      const p = at(c, s);
      for (let k = 0; k < 4 && out.thresholdBars.length < AREA011_MAX_THRESHOLD_BARS; k++) {
        const off = -half + (k + 0.5) * (c.width / 4);
        out.thresholdBars.push({
          x: p.x + p.nrm[0] * off, z: p.z + p.nrm[1] * off,
          yaw: yawOf(p.dir), len: 9,
        });
      }
    }

    // Parametric perimeter fence outside the strip; the
    // midpoint segment on the +normal side is left open
    // for the single plain gate + signboard.
    const fenceOff = half + 12;
    const fenceStep = Math.max(24, c.length / 30);
    for (let s = fenceStep / 2; s < c.length && out.fence.length < AREA011_MAX_FENCE; s += fenceStep) {
      const p = at(c, s);
      for (const side of [-1, 1]) {
        if (out.fence.length >= AREA011_MAX_FENCE) break;
        if (side === 1 && Math.abs(s - c.length / 2) < fenceStep / 2) continue; // gate gap
        out.fence.push({
          x: p.x + p.nrm[0] * side * fenceOff,
          z: p.z + p.nrm[1] * side * fenceOff,
          yaw: yawOf(p.dir), len: fenceStep * 0.96,
        });
      }
    }
    if (!out.gate) {
      out.gate = {
        x: mid.x + mid.nrm[0] * fenceOff,
        z: mid.z + mid.nrm[1] * fenceOff,
        yaw: yawOf(mid.dir),
      };
      const sp = at(c, c.length / 2 + 9);
      out.signboard = {
        x: sp.x + sp.nrm[0] * (fenceOff + 1.5),
        z: sp.z + sp.nrm[1] * (fenceOff + 1.5),
        yaw: yawOf(sp.dir),
      };
    }

    // Plain perimeter poles inside the fence line.
    const poleStep = Math.max(90, c.length / 5);
    for (let s = poleStep / 2; s < c.length && out.poles.length < AREA011_MAX_POLES; s += poleStep) {
      const p = at(c, s);
      for (const side of [-1, 1]) {
        if (out.poles.length >= AREA011_MAX_POLES) break;
        out.poles.push({
          x: p.x + p.nrm[0] * side * (half + 6),
          z: p.z + p.nrm[1] * side * (half + 6),
          yaw: yawOf(p.dir),
        });
      }
    }

    // Fence-line micro-detail, outside the strip only.
    const scatter = (cap: number, list: { x: number; z: number }[], make: (x: number, z: number) => void) => {
      for (let i = 0; i < cap && list.length < cap; i++) {
        const p = at(c, r() * c.length);
        const side = r() < 0.5 ? -1 : 1;
        const off = fenceOff + 1 + r() * 7;
        make(p.x + p.nrm[0] * side * off, p.z + p.nrm[1] * side * off);
      }
    };
    scatter(AREA011_MAX_STONES, out.stones, (x, z) =>
      out.stones.push({ x, z, s: 0.2 + r() * 0.5, yaw: r() * Math.PI * 2 }));
    scatter(AREA011_MAX_SHRUBS, out.shrubs, (x, z) =>
      out.shrubs.push({ x, z, s: 0.7 + r() * 0.7, tone: r() }));
    scatter(AREA011_MAX_GRASS, out.grass, (x, z) =>
      out.grass.push({ x, z, s: 0.8 + r() * 0.8, tone: r() }));
    // Corner trees near the four strip corners, outside fence.
    for (const s of [10, c.length - 10]) {
      for (const side of [-1, 1]) {
        if (out.trees.length >= AREA011_MAX_TREES) break;
        const p = at(c, s);
        const off = fenceOff + 5 + r() * 4;
        out.trees.push({
          x: p.x + p.nrm[0] * side * off,
          z: p.z + p.nrm[1] * side * off,
          s: 1 + r() * 0.4, tone: r(),
        });
      }
    }
  }
  return out;
}
