import { rng } from '../data/rand';
import type { XZ } from './geometry';
import type { HighwayZone } from './highwayFrontage';

/**
 * AREA-007 — NH01 highway corridor (north), Round 71
 * (see docs/areas/AREA-007-GEOGRAPHIC-REFERENCE.md).
 *
 * MAH-009 already owns the corridor band (shelter, speed
 * sign, apron, tempus, power/bench/tree density, fuel/EV
 * via poiDetails), MAH-015 owns the canal-bridge disc at
 * the NW terminus, and generic systems own milestones,
 * decks, drains and shop boards. The genuinely missing
 * slice built here is junction-approach + shoulder verge
 * micro-detail between them: plain NH01 route markers
 * (sign type evidenced MAH-009/015, lettering illegible
 * — plain boards only), B/W kerb blocks at junction
 * corners (type evidenced MAH-007/015), small verge
 * stones, and shrub/grass planting + a few corner trees
 * on the dirt shoulders. No bridges/culverts (only
 * MAH-015's crossing is evidenced), no gates/walls/hand
 * pumps (none evidenced on the shoulders), no invented
 * names or sign texts.
 *
 * Append-last: derived only from the MAH-009 zone plus an
 * optional exclusion disc (MAH-015), with its own rng
 * stream, so every earlier area's geometry and counts are
 * unchanged. Geometry merges into the existing
 * detail-mahendra-highway mesh (poiDetails.ts) — no new
 * draw call. Empty without a highway zone (the bundled
 * snapshot stops south of NH01).
 */

/** Plain route markers (2 per junction approach). */
export const AREA007_MAX_MARKERS = 12;
/** B/W kerb blocks (4 per junction). */
export const AREA007_MAX_KERBS = 24;
/** Small verge stones on the dirt shoulders. */
export const AREA007_MAX_STONES = 48;
/** Shoulder shrubs. */
export const AREA007_MAX_SHRUBS = 32;
/** Shoulder grass tufts. */
export const AREA007_MAX_GRASS = 32;
/** Corner trees at alternate junctions. */
export const AREA007_MAX_TREES = 4;

export interface Nh01Item { x: number; z: number; yaw: number }
export interface Nh01Plant { x: number; z: number; s: number; tone: number }
export interface Nh01Stone { x: number; z: number; s: number; yaw: number }

export interface Nh01CorridorLayout {
  markers: Nh01Item[];
  kerbs: Nh01Item[];
  stones: Nh01Stone[];
  shrubs: Nh01Plant[];
  grass: Nh01Plant[];
  trees: Nh01Plant[];
}

/** Exclusion disc (the MAH-015 canal-bridge zone). */
export interface Nh01Exclusion { x: number; z: number; r: number }

function lineLength(line: XZ[]): number {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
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

/** Nearest point on the zone's lines: line, arclength, direction, width. */
function nearestOnLines(zone: HighwayZone, px: number, pz: number) {
  let best = { d: Infinity, line: 0, s: 0, dir: [1, 0] as XZ, width: zone.roadWidth };
  zone.lines.forEach((line, li) => {
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const dx = bx - ax, dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
      if (d < best.d) {
        const dl = segLen || 1;
        best = { d, line: li, s: acc + t * segLen, dir: [dx / dl, dz / dl], width: zone.widths[li] };
      }
      acc += segLen;
    }
  });
  return best;
}

/** North-side normal of a road direction (toward map north, -z). */
function northNormal(dir: XZ): XZ {
  const n1: XZ = [-dir[1], dir[0]];
  const n2: XZ = [dir[1], -dir[0]];
  return n1[1] <= n2[1] ? n1 : n2;
}

/**
 * AREA-007 layout, parametric on the derived MAH-009
 * zone. Junction items sit on both shoulders; verge
 * scatter runs along the shoulders between junctions
 * (kept 18 m clear of junction centres so corners stay
 * readable). Everything is skip-guarded out of the
 * exclusion disc. Deterministic per seed.
 */
export function nh01CorridorLayout(
  zone: HighwayZone,
  exclude: Nh01Exclusion | null = null,
  seed = 0xa007,
): Nh01CorridorLayout {
  const r = rng(seed ^ 0xa007);
  const markers: Nh01Item[] = [];
  const kerbs: Nh01Item[] = [];
  const stones: Nh01Stone[] = [];
  const shrubs: Nh01Plant[] = [];
  const grass: Nh01Plant[] = [];
  const trees: Nh01Plant[] = [];
  const excluded = (x: number, z: number) =>
    exclude !== null && Math.hypot(x - exclude.x, z - exclude.z) <= exclude.r;

  // --- Junction approaches: plain route markers + B/W kerbs + trees.
  zone.junctions.forEach((j, ji) => {
    if (excluded(j.at[0], j.at[1])) return;
    const near = nearestOnLines(zone, j.at[0], j.at[1]);
    const nn = northNormal(near.dir);
    const yawAlong = Math.atan2(-near.dir[1], near.dir[0]);
    for (const side of [1, -1]) {
      // Marker ~14 m before the junction on each shoulder,
      // facing oncoming traffic (plain board, no numerals).
      if (markers.length < AREA007_MAX_MARKERS) {
        const off = near.width / 2 + 1.6;
        const mx = j.at[0] - near.dir[0] * 14 * side + nn[0] * off * side;
        const mz = j.at[1] - near.dir[1] * 14 * side + nn[1] * off * side;
        if (!excluded(mx, mz)) {
          markers.push({ x: mx, z: mz, yaw: Math.atan2(-near.dir[0] * side, -near.dir[1] * side) });
        }
      }
      // Kerb blocks flanking the junction mouth, both shoulders.
      for (const along of [6, -6]) {
        if (kerbs.length >= AREA007_MAX_KERBS) break;
        const off = near.width / 2 + 0.35;
        const kx = j.at[0] + near.dir[0] * along + nn[0] * off * side;
        const kz = j.at[1] + near.dir[1] * along + nn[1] * off * side;
        if (!excluded(kx, kz)) kerbs.push({ x: kx, z: kz, yaw: yawAlong });
      }
    }
    // Corner tree at alternate junctions, north shoulder set back.
    if (ji % 2 === 0 && trees.length < AREA007_MAX_TREES) {
      const off = near.width / 2 + 7;
      const tx = j.at[0] + near.dir[0] * 18 + nn[0] * off;
      const tz = j.at[1] + near.dir[1] * 18 + nn[1] * off;
      if (!excluded(tx, tz)) trees.push({ x: tx, z: tz, s: 0.95 + r() * 0.35, tone: r() });
    }
  });

  // --- Shoulder verge scatter between junctions.
  const scatter = <T,>(cap: number, make: (x: number, z: number) => T, sink: T[]) => {
    let guard = 0;
    while (sink.length < cap && guard++ < cap * 30) {
      const li = Math.floor(r() * zone.lines.length) % zone.lines.length;
      const line = zone.lines[li];
      const total = lineLength(line);
      if (total < 60) return;
      const s = 25 + r() * (total - 50);
      const p = pointAlong(line, s);
      if (zone.junctions.some((j) => Math.hypot(j.at[0] - p.x, j.at[1] - p.z) < 18)) continue;
      const nn = northNormal(p.dir);
      const side = r() < 0.5 ? 1 : -1;
      const off = zone.widths[li] / 2 + 1.2 + r() * 2.2;
      const x = p.x + nn[0] * off * side;
      const z = p.z + nn[1] * off * side;
      if (excluded(x, z)) continue;
      sink.push(make(x, z));
    }
  };
  scatter(AREA007_MAX_STONES, (x, z) => ({ x, z, s: 0.2 + r() * 0.5, yaw: r() * Math.PI * 2 }), stones);
  scatter(AREA007_MAX_SHRUBS, (x, z) => ({ x, z, s: 0.7 + r() * 0.7, tone: r() }), shrubs);
  scatter(AREA007_MAX_GRASS, (x, z) => ({ x, z, s: 0.8 + r() * 0.8, tone: r() }), grass);

  return { markers, kerbs, stones, shrubs, grass, trees };
}
