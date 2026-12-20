import { rng } from '../data/rand';
import type { XZ } from './geometry';
import type {
  PlotAnchor,
  ResidentialBlockZone,
} from './residentialBlocks';

/**
 * AREA-009 — Residential South, Stage 3 AAA test area
 * (see docs/areas/AREA-009-GEOGRAPHIC-REFERENCE.md).
 *
 * MAH-013 already covers the residential south at area
 * scale (plot walls/gates, rooftop tanks, corner shops,
 * idlers, parked bikes, pooled mango crowns, real sun).
 * What it never built is a close-up courtyard: one
 * single south-block plot detailed at inspection
 * distance. This module derives that ONE plot — the
 * south-block plot nearest the south-block lane
 * centroid — and lays out only the close-up items
 * MAH-013 did not build: courtyard small stones, clay
 * pots at the wall base, a bucket at the hand-pump
 * side, gate hinge/handle positions, and one
 * individual mango tree in the plot corner farthest
 * from the gate. The resident and the parked bike are
 * the existing MAH-013 systems (idler spot + bike
 * rows); this module only exports the anchor so tests
 * can assert they exist near the plot.
 *
 * Everything is derived from the data zone — no
 * hardcoded coordinates. The plot's walls, gate leaf,
 * tank and lane treatment stay MAH-013's and are
 * never rebuilt here. Positions the imagery cannot
 * pin exactly are parametric, seeded from the plot,
 * and flagged estimated in the reference.
 */

/** Courtyard small stones (24, 0.08–0.22 m). */
export const AREA009_STONE_COUNT = 24;
/** Clay pots at the wall base. */
export const AREA009_POT_COUNT = 3;
/** Stage 6 (A3): shrubs along the plot walls. */
export const AREA009_SHRUB_COUNT = 6;
/** Stage 6 (A3): grass tufts in the courtyard corners. */
export const AREA009_GRASS_COUNT = 10;
/** Stage 6: fallen-leaf litter patches under the mango. */
export const AREA009_LITTER_COUNT = 14;
/** Stage 6: bare-soil / damp-earth patches in the courtyard. */
export const AREA009_SOIL_COUNT = 8;

/**
 * Stage 6 (A3) seeded mango variation: every mango reads
 * as its own tree — crown width/height/asymmetry, trunk
 * lean + direction, leaf tone and hanging-fruit count all
 * derive from the seed, so no two seeded mangoes match.
 * Parametric character only (fruit presence per plot is
 * UNVERIFIED in the reference; counts stay modest).
 */
export interface MangoVariation {
  /** Crown width factor (0.92–1.28). */
  crownW: number;
  /** Crown height factor (0.82–1.08). */
  crownH: number;
  /** Crown asymmetry: side-lobe offset factor (−0.35–0.35). */
  asym: number;
  /** Trunk lean, radians (0–0.07, ~4° max). */
  lean: number;
  /** Lean / yaw direction, radians. */
  yaw: number;
  /** Leaf tone 0..1 across the mango greens. */
  tone: number;
  /** Hanging fruit count (6–18). */
  fruit: number;
}

export function mangoVariation(seed: number): MangoVariation {
  const r = rng(seed ^ 0x6d616e67);
  return {
    crownW: 0.92 + r() * 0.36,
    crownH: 0.82 + r() * 0.26,
    asym: (r() - 0.5) * 0.7,
    lean: r() * 0.07,
    yaw: r() * Math.PI * 2,
    tone: r(),
    fruit: 6 + Math.floor(r() * 13),
  };
}

export interface ResidentialSouthTestAnchor {
  /** The anchor plot (MAH-013 south block). */
  plot: PlotAnchor;
  /** Plot frame: dominant-axis unit vector. */
  ux: number;
  uz: number;
  /** Plot frame: normal unit vector. */
  nx: number;
  nz: number;
  /** Frame half-extents (u0/u1/v0/v1, incl. 3.5 m margin). */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Gate position + yaw (same side rule as MAH-013). */
  gate: { x: number; z: number; yaw: number };
  /** Courtyard centre (between house and gate). */
  courtyard: XZ;
  /** Small stones in the courtyard. */
  stones: { x: number; z: number; s: number; yaw: number }[];
  /** Clay pots at the gate-side wall base. */
  pots: { x: number; z: number; yaw: number }[];
  /** Bucket at the hand-pump side (0.88 toward the gate). */
  bucket: XZ;
  /** Gate hinge positions (leaf top/bottom). */
  hinges: { x: number; z: number; y: number }[];
  /** One individual mango tree, plot corner farthest from the gate. */
  mango: { x: number; z: number; s: number };
  /** Stage 6 seeded variation for that mango. */
  mangoVar: MangoVariation;
  /** Stage 6 shrubs along the non-gate plot walls. */
  shrubs: { x: number; z: number; s: number; yaw: number; tone: number }[];
  /** Stage 6 grass tufts in courtyard corners / wall bases. */
  grass: { x: number; z: number; s: number; yaw: number; tone: number }[];
  /** Stage 6 leaf-litter patches under the mango canopy. */
  litter: { x: number; z: number; s: number; yaw: number; tone: number }[];
  /** Stage 6 bare-soil patches in the courtyard. */
  soil: { x: number; z: number; s: number; yaw: number; tone: number }[];
  /** Resident spot (existing MAH-013 idler, nearest to the plot). */
  resident: { at: XZ; face: XZ } | null;
}

function nearestOnBlock(
  lines: XZ[][],
  px: number,
  pz: number,
): { x: number; z: number; d: number; dir: XZ } {
  let best = { x: px, z: pz, d: Infinity, dir: [1, 0] as XZ };
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      let t = ((px - ax) * dx + (pz - az) * dz) / len2;
      t = Math.max(0, Math.min(1, t));
      const x = ax + t * dx, z = az + t * dz;
      const d = Math.hypot(px - x, pz - z);
      if (d < best.d) {
        const dl = Math.hypot(dx, dz) || 1;
        best = { x, z, d, dir: [dx / dl, dz / dl] };
      }
    }
  }
  return best;
}

/**
 * Derive the Stage 3 test anchor from a residential
 * block zone. Null when the south block is absent or
 * has no plots — without data there is no test plot,
 * nothing is invented.
 */
export function residentialSouthTestAnchor(
  zone: ResidentialBlockZone,
): ResidentialSouthTestAnchor | null {
  const south = zone.south;
  if (!south || south.plots.length === 0) return null;
  // Representative plot: closest to the south-block
  // lane centroid (data-derived, deterministic).
  let plot = south.plots[0];
  let best = Infinity;
  for (const p of south.plots) {
    const d = Math.hypot(p.cx - south.centre[0], p.cz - south.centre[1]);
    if (d < best || (d === best && p.seed < plot.seed)) {
      best = d;
      plot = p;
    }
  }
  // Dominant-axis frame from the footprint's longest edge
  // (same frame rule as residentialBlockLayout).
  let ux = 1, uz = 0, bestLen = -1;
  for (let i = 0; i < plot.ring.length; i++) {
    const a = plot.ring[i];
    const b = plot.ring[(i + 1) % plot.ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) {
      bestLen = len;
      ux = (b[0] - a[0]) / (len || 1);
      uz = (b[1] - a[1]) / (len || 1);
    }
  }
  const nx = -uz, nz = ux;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of plot.ring) {
    const du = (x - plot.cx) * ux + (z - plot.cz) * uz;
    const dv = (x - plot.cx) * nx + (z - plot.cz) * nz;
    minU = Math.min(minU, du);
    maxU = Math.max(maxU, du);
    minV = Math.min(minV, dv);
    maxV = Math.max(maxV, dv);
  }
  const M = 3.5;
  const u0 = minU - M, u1 = maxU + M, v0 = minV - M, v1 = maxV + M;
  const at = (a: number, b: number): XZ => [
    plot.cx + ux * a + nx * b,
    plot.cz + uz * a + nz * b,
  ];
  const yawU = Math.atan2(-uz, ux);
  const yawV = yawU + Math.PI / 2;
  // Gate side = the side facing the nearest lane.
  const near = nearestOnBlock(south.lines, plot.cx, plot.cz);
  const laneU = (near.x - plot.cx) * ux + (near.z - plot.cz) * uz;
  const laneV = (near.x - plot.cx) * nx + (near.z - plot.cz) * nz;
  const gateOnV = Math.abs(laneV) >= Math.abs(laneU);
  const gateSide = gateOnV ? (laneV >= 0 ? v1 : v0) : (laneU >= 0 ? u1 : u0);
  const mid = gateOnV ? (u0 + u1) / 2 : (v0 + v1) / 2;
  const [gx, gz] = gateOnV ? at(mid, gateSide) : at(gateSide, mid);
  const gate = { x: gx, z: gz, yaw: gateOnV ? yawU : yawV };
  // Courtyard: between the house centre and the gate.
  const courtyard: XZ = [
    plot.cx + (gx - plot.cx) * 0.55,
    plot.cz + (gz - plot.cz) * 0.55,
  ];
  // Bucket at the hand-pump side (0.88 toward the gate,
  // the same point groundDetails places plot pumps at).
  const bucket: XZ = [
    plot.cx + (gx - plot.cx) * 0.88,
    plot.cz + (gz - plot.cz) * 0.88,
  ];
  // Mango tree: plot corner farthest from the gate.
  const corners: XZ[] = [at(u0 + 1.5, v0 + 1.5), at(u1 - 1.5, v0 + 1.5), at(u0 + 1.5, v1 - 1.5), at(u1 - 1.5, v1 - 1.5)];
  let mangoCorner = corners[0];
  let mangoBest = -1;
  for (const c of corners) {
    const d = Math.hypot(c[0] - gx, c[1] - gz);
    if (d > mangoBest) {
      mangoBest = d;
      mangoCorner = c;
    }
  }
  const mango = { x: mangoCorner[0], z: mangoCorner[1], s: 1 };
  // Hinges on the gate leaf (top/bottom of the leaf).
  const hinges = [0.5, 1.5].map((y) => ({ x: gx, z: gz, y }));
  // Clay pots at the gate-side wall base, spaced along it.
  const pots: { x: number; z: number; yaw: number }[] = [];
  for (let i = -1; i <= 1; i++) {
    const [px, pz] = gateOnV
      ? at(mid + i * 2.2, gateSide - Math.sign(laneV || 1) * 0.6)
      : at(gateSide - Math.sign(laneU || 1) * 0.6, mid + i * 2.2);
    pots.push({ x: px, z: pz, yaw: gate.yaw });
  }
  // Courtyard stones: deterministic, inside the
  // courtyard rectangle, clear of the footprint (expanded
  // 0.5 m) and of the 1.4 m gate path.
  const r = rng(plot.seed ^ 0xA009);
  const stones: ResidentialSouthTestAnchor['stones'] = [];
  const cu0 = Math.min(plot.cx, courtyard[0]) - 2;
  const cu1 = Math.max(plot.cx, courtyard[0]) + 2;
  const cv0 = Math.min(plot.cz, courtyard[1]) - 2;
  const cv1 = Math.max(plot.cz, courtyard[1]) + 2;
  const gateDir: XZ = [gx - plot.cx, gz - plot.cz];
  const gateLen = Math.hypot(gateDir[0], gateDir[1]) || 1;
  const gux = gateDir[0] / gateLen, guz = gateDir[1] / gateLen;
  for (let i = 0; i < AREA009_STONE_COUNT * 60 && stones.length < AREA009_STONE_COUNT; i++) {
    const x = cu0 + r() * (cu1 - cu0);
    const z = cv0 + r() * (cv1 - cv0);
    // Clear of the footprint (expanded 0.5 m in frame space).
    const du = (x - plot.cx) * ux + (z - plot.cz) * uz;
    const dv = (x - plot.cx) * nx + (z - plot.cz) * nz;
    if (du > minU - 0.5 && du < maxU + 0.5 && dv > minV - 0.5 && dv < maxV + 0.5) continue;
    // Clear of the gate path (1.4 m wide corridor to the gate).
    const along = (x - plot.cx) * gux + (z - plot.cz) * guz;
    const across = Math.abs((x - plot.cx) * -guz + (z - plot.cz) * gux);
    if (along > 0 && across < 0.9) continue;
    // Inside the plot frame.
    if (du < u0 || du > u1 || dv < v0 || dv > v1) continue;
    stones.push({ x, z, s: 0.08 + r() * 0.14, yaw: r() * Math.PI * 2 });
  }
  // Stage 6 (A3 + terrain): seeded planting + ground
  // micro-detail inside the same plot frame. Separate rng
  // stream so the Stage 3 stone draws are untouched.
  // Shrubs hug the non-gate walls, grass tufts sit in
  // courtyard corners/wall bases, leaf litter gathers
  // under the mango canopy, soil patches break up the
  // courtyard earth. All clear of the footprint and the
  // gate path (same guards as the stones).
  const r6 = rng(plot.seed ^ 0x5706);
  const clearOfHouseAndPath = (x: number, z: number): boolean => {
    const du = (x - plot.cx) * ux + (z - plot.cz) * uz;
    const dv = (x - plot.cx) * nx + (z - plot.cz) * nz;
    if (du > minU - 0.5 && du < maxU + 0.5 && dv > minV - 0.5 && dv < maxV + 0.5) return false;
    const along = (x - plot.cx) * gux + (z - plot.cz) * guz;
    const across = Math.abs((x - plot.cx) * -guz + (z - plot.cz) * gux);
    if (along > 0 && across < 0.9) return false;
    return du >= u0 + 0.4 && du <= u1 - 0.4 && dv >= v0 + 0.4 && dv <= v1 - 0.4;
  };
  const shrubs: ResidentialSouthTestAnchor['shrubs'] = [];
  for (let i = 0; i < AREA009_SHRUB_COUNT * 40 && shrubs.length < AREA009_SHRUB_COUNT; i++) {
    // Along a random wall, inset 0.8 m, skipping the gate side.
    const side = Math.floor(r6() * 4);
    const t = 0.12 + r6() * 0.76;
    const a = u0 + (u1 - u0) * t;
    const b = v0 + (v1 - v0) * t;
    const [x, z] = side === 0 ? at(a, v0 + 0.8)
      : side === 1 ? at(a, v1 - 0.8)
      : side === 2 ? at(u0 + 0.8, b)
      : at(u1 - 0.8, b);
    if (Math.hypot(x - gx, z - gz) < 3) continue;
    if (!clearOfHouseAndPath(x, z)) continue;
    if (shrubs.some((s) => Math.hypot(s.x - x, s.z - z) < 1.6)) continue;
    shrubs.push({ x, z, s: 0.7 + r6() * 0.7, yaw: r6() * Math.PI * 2, tone: r6() });
  }
  const grass: ResidentialSouthTestAnchor['grass'] = [];
  for (let i = 0; i < AREA009_GRASS_COUNT * 40 && grass.length < AREA009_GRASS_COUNT; i++) {
    const x = cu0 + r6() * (cu1 - cu0);
    const z = cv0 + r6() * (cv1 - cv0);
    if (!clearOfHouseAndPath(x, z)) continue;
    grass.push({ x, z, s: 0.6 + r6() * 0.8, yaw: r6() * Math.PI * 2, tone: r6() });
  }
  const litter: ResidentialSouthTestAnchor['litter'] = [];
  for (let i = 0; i < AREA009_LITTER_COUNT; i++) {
    const ang = r6() * Math.PI * 2;
    const rad = 0.5 + r6() * 2.4;
    litter.push({
      x: mango.x + Math.cos(ang) * rad,
      z: mango.z + Math.sin(ang) * rad,
      s: 0.35 + r6() * 0.55,
      yaw: r6() * Math.PI * 2,
      tone: r6(),
    });
  }
  const soil: ResidentialSouthTestAnchor['soil'] = [];
  for (let i = 0; i < AREA009_SOIL_COUNT * 40 && soil.length < AREA009_SOIL_COUNT; i++) {
    const x = cu0 + r6() * (cu1 - cu0);
    const z = cv0 + r6() * (cv1 - cv0);
    if (!clearOfHouseAndPath(x, z)) continue;
    soil.push({ x, z, s: 0.6 + r6() * 1.1, yaw: r6() * Math.PI * 2, tone: r6() });
  }
  // Resident: the existing MAH-013 south idler nearest
  // the plot (people.ts) — no new person is added here.
  // The caller (tests) asserts one exists near the plot;
  // this field is filled by residentialSouthTestResident.
  return {
    plot,
    ux, uz, nx, nz,
    u0, u1, v0, v1,
    gate,
    courtyard,
    stones,
    pots,
    bucket,
    hinges,
    mango,
    mangoVar: mangoVariation(plot.seed),
    shrubs,
    grass,
    litter,
    soil,
    resident: null,
  };
}

/**
 * Nearest existing MAH-013 idler spot to the anchor
 * plot (people.ts builds these from
 * residentialBlockLayout). Null when none is within
 * 150 m (same south block — MAH-013 idlers stand at
 * lane corners, not at plot gates, so the nearest one
 * can be a junction away) — the Stage 3 resident check
 * then fails honestly instead of inventing a person.
 */
export function residentialSouthTestResident(
  anchor: ResidentialSouthTestAnchor,
  idlerSpots: { at: XZ; face: XZ }[],
): { at: XZ; face: XZ } | null {
  let best: { at: XZ; face: XZ } | null = null;
  let bestD = 150;
  for (const s of idlerSpots) {
    const d = Math.hypot(s.at[0] - anchor.plot.cx, s.at[1] - anchor.plot.cz);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
