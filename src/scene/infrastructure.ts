import * as THREE from 'three';
import type { CityData, LngLat } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { MeshBuilder } from './geometry';
import { patchWireSway, wireSpanSeed } from './visualPatches';

/**
 * Realism Round 5: mapped infrastructure the pipelines used to drop —
 * compound walls/fences (OSM barrier ways, Overture infrastructure layer)
 * and the transmission network (power towers + lines). All geometry is
 * placed from real mapped lines/points; only heights, lattice form and
 * per-object tone are parametric character (flagged in the QC note).
 *
 * One merged vertex-coloured mesh (+1 draw call when data exists, none
 * otherwise). Walls/fences are extruded ribbons; towers are crossed-quad
 * lattice pylons (~52 tris each) oriented by the nearest mapped line;
 * conductors are sagging vertical strips between consecutive towers.
 */

const WALL_H = 1.9;
const FENCE_H = 1.4;
const WALL_HALF = 0.075;
const FENCE_HALF = 0.03;
const TOWER_H = 27;
const TOWER_TOP_Y = 24;
const ARM_Y = 21;
const ARM_HALF = 4.5;
const BASE_HALF = 3;
const TOP_HALF = 0.75;
const WIRE_SAG_MAX = 2.5;
/** Safety caps so a pathological tile can never blow the tri budget. */
export const MAX_BARRIER_SEGMENTS = 1500;
export const MAX_TOWERS = 120;
export const MAX_SPANS = 200;

/** Deterministic 0–1 hash of a world position (no RNG draws consumed). */
function posHash(x: number, z: number, salt = 0): number {
  const s = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

type V3 = { x: number; y: number; z: number };
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });

/** A vertical quad strip (beam face) between two points, width w, facing (nx, nz). */
function beam(mb: MeshBuilder, a: V3, b: V3, w: number, nx: number, nz: number) {
  const hw = w / 2;
  mb.quad(
    v(a.x - nx * hw, a.y, a.z - nz * hw),
    v(b.x - nx * hw, b.y, b.z - nz * hw),
    v(b.x + nx * hw, b.y, b.z + nz * hw),
    v(a.x + nx * hw, a.y, a.z + nz * hw),
  );
}

/** Sagging conductor strip between two attach points (vertical quads, like powerDetails spans). */
function conductor(mb: MeshBuilder, a: V3, b: V3) {
  const spanLen = Math.hypot(b.x - a.x, b.z - a.z);
  const sag = Math.min(WIRE_SAG_MAX, spanLen * 0.02);
  const SEG = 4;
  // ROUND 126: same wire-sway seeds as powerDetails spans; every
  // other vertex in this merged mesh keeps seed 0 (weight 0), so
  // towers/walls stay rigid and only conductors move.
  const phaseBucket = Math.floor(posHash((a.x + b.x) / 2, (a.z + b.z) / 2, 126) * 64);
  let prev: V3 | null = null;
  let prevT = 0;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const p = v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
    if (prev) {
      const sa = wireSpanSeed(prevT, phaseBucket);
      const sb = wireSpanSeed(t, phaseBucket);
      mb.quadS(
        v(prev.x, prev.y, prev.z),
        v(p.x, p.y, p.z),
        v(p.x, p.y - 0.06, p.z),
        v(prev.x, prev.y - 0.06, prev.z),
        sa, sb, sb, sa,
      );
    }
    prev = p;
    prevT = t;
  }
}

interface TowerFrame {
  x: number;
  z: number;
  /** Unit bearing along the line (arms are perpendicular to this). */
  dx: number;
  dz: number;
  /** Arc-length position along its line (for span ordering); -1 when lineless. */
  along: number;
  line: number;
}

/** Nearest point on a polyline (XZ): distance, arc length, and segment bearing. */
function nearestOnLine(pts: [number, number][], x: number, z: number): { dist: number; along: number; dx: number; dz: number } {
  let best = { dist: Infinity, along: 0, dx: 1, dz: 0 };
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const sx = bx - ax, sz = bz - az;
    const len2 = sx * sx + sz * sz;
    const len = Math.sqrt(len2) || 1;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / len2)) : 0;
    const px = ax + sx * t, pz = az + sz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.dist) best = { dist: d, along: acc + len * t, dx: sx / len, dz: sz / len };
    acc += len;
  }
  return best;
}

function buildTower(mb: MeshBuilder, t: TowerFrame) {
  const { x, z, dx, dz } = t;
  const px = -dz, pz = dx; // perpendicular (crossarm axis)
  const tone = 0.92 + posHash(x, z, 71) * 0.16;
  const steel = new THREE.Color('#8a9097').multiplyScalar(tone);
  mb.setColor(steel);
  // Corner offsets at a given height (square tapers BASE_HALF → TOP_HALF).
  const corner = (sx: number, sz: number, y: number): V3 => {
    const h = BASE_HALF + (TOP_HALF - BASE_HALF) * (y / TOWER_TOP_Y);
    return v(x + (dx * sx + px * sz) * h, y, z + (dz * sx + pz * sz) * h);
  };
  const corners: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  // Legs: two crossed quads each (read as lattice members at map scale).
  for (const [sx, sz] of corners) {
    const base = corner(sx, sz, 0);
    const top = corner(sx, sz, TOWER_TOP_Y);
    beam(mb, base, top, 0.34, dx, dz);
    beam(mb, base, top, 0.34, px, pz);
  }
  // Horizontal braces on the four faces at three heights.
  for (const y of [6, 12, 18]) {
    const c = corners.map(([sx, sz]) => corner(sx, sz, y));
    beam(mb, c[0], c[1], 0.22, dx, dz);
    beam(mb, c[2], c[3], 0.22, dx, dz);
    beam(mb, c[0], c[2], 0.22, px, pz);
    beam(mb, c[1], c[3], 0.22, px, pz);
  }
  // Crossarms (vertical + horizontal faces) at ARM_Y and near the top.
  for (const y of [ARM_Y, TOWER_TOP_Y - 0.6]) {
    const a = v(x - px * ARM_HALF, y, z - pz * ARM_HALF);
    const b = v(x + px * ARM_HALF, y, z + pz * ARM_HALF);
    beam(mb, a, b, 0.5, dx, dz);
    mb.quad(
      v(a.x - dx * 0.25, y, a.z - dz * 0.25),
      v(b.x - dx * 0.25, y, b.z - dz * 0.25),
      v(b.x + dx * 0.25, y, b.z + dz * 0.25),
      v(a.x + dx * 0.25, y, a.z + dz * 0.25),
    );
  }
  // Peak: crossed quads from the top square to the apex.
  const apex = v(x, TOWER_H, z);
  for (const [sx, sz] of corners) beam(mb, corner(sx, sz, TOWER_TOP_Y), apex, 0.3, dx, dz);
}

/** Conductor attach points for one tower: two arm ends + the peak earth wire. */
function attachPoints(t: TowerFrame): V3[] {
  const px = -t.dz, pz = t.dx;
  return [
    v(t.x - px * ARM_HALF, ARM_Y, t.z - pz * ARM_HALF),
    v(t.x + px * ARM_HALF, ARM_Y, t.z + pz * ARM_HALF),
    v(t.x, TOWER_H, t.z),
  ];
}

/**
 * Builds the infrastructure mesh for one CityData, or null when the data
 * carries none (frozen snapshot, demo without infra) — zero cost then.
 */
export function buildInfrastructure(data: CityData, proj: LocalProjection): THREE.Mesh | null {
  const barriers = data.barriers ?? [];
  const towerPts = data.powerTowers ?? [];
  const powerLines = data.powerLines ?? [];
  if (!barriers.length && !towerPts.length) return null;

  const mb = new MeshBuilder();
  const toXZ = (p: LngLat): [number, number] => proj.project(p);

  // --- Walls & fences: extruded ribbons (two faces + top cap). ---
  let segments = 0;
  for (const b of barriers) {
    if (segments >= MAX_BARRIER_SEGMENTS) break;
    const pts = b.line.map(toXZ);
    if (pts.length < 2) continue;
    const isWall = b.kind === 'wall';
    const h = isWall ? WALL_H : FENCE_H;
    const half = isWall ? WALL_HALF : FENCE_HALF;
    const tone = 0.9 + posHash(pts[0][0], pts[0][1], isWall ? 81 : 83) * 0.16;
    const base = new THREE.Color(isWall ? '#b3aa9c' : '#66705f').multiplyScalar(tone);
    const dark = base.clone().multiplyScalar(0.8);
    for (let i = 1; i < pts.length && segments < MAX_BARRIER_SEGMENTS; i++, segments++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const sx = bx - ax, sz = bz - az;
      const len = Math.hypot(sx, sz);
      if (len < 0.05) continue;
      const nx = -sz / len, nz = sx / len;
      const aL = v(ax + nx * half, 0, az + nz * half), bL = v(bx + nx * half, 0, bz + nz * half);
      const aR = v(ax - nx * half, 0, az - nz * half), bR = v(bx - nx * half, 0, bz - nz * half);
      const aLt = v(aL.x, h, aL.z), bLt = v(bL.x, h, bL.z);
      const aRt = v(aR.x, h, aR.z), bRt = v(bR.x, h, bR.z);
      // Sides (base verts darker — ground splash zone), then the cap.
      mb.setColor(dark);
      mb.quad(aL, bL, bLt, aLt);
      mb.quad(bR, aR, aRt, bRt);
      mb.setColor(base);
      mb.quad(aLt, bLt, bRt, aRt);
    }
  }

  // --- Transmission towers + conductors. ---
  const lineXZ = powerLines.map((l) => l.line.map(toXZ)).filter((l) => l.length >= 2);
  const towers: TowerFrame[] = towerPts.slice(0, MAX_TOWERS).map((p) => {
    const [x, z] = toXZ(p);
    let frame: TowerFrame = { x, z, dx: 1, dz: 0, along: -1, line: -1 };
    let bestDist = Infinity;
    lineXZ.forEach((pts, li) => {
      const n = nearestOnLine(pts, x, z);
      if (n.dist <= 80 && n.dist < bestDist) {
        bestDist = n.dist;
        frame = { x, z, dx: n.dx, dz: n.dz, along: n.along, line: li };
      }
    });
    return frame;
  });
  for (const t of towers) buildTower(mb, t);

  // Conductors between consecutive towers on the same mapped line.
  mb.setColor(new THREE.Color('#2e3236'));
  let spans = 0;
  const byLine = new Map<number, TowerFrame[]>();
  for (const t of towers) {
    if (t.line < 0) continue;
    const list = byLine.get(t.line) ?? [];
    list.push(t);
    byLine.set(t.line, list);
  }
  for (const list of byLine.values()) {
    list.sort((a, b) => a.along - b.along);
    for (let i = 1; i < list.length && spans < MAX_SPANS; i++, spans++) {
      const a = attachPoints(list[i - 1]);
      const b = attachPoints(list[i]);
      const gap = Math.hypot(list[i].x - list[i - 1].x, list[i].z - list[i - 1].z);
      if (gap > 700) continue; // not really the same span (data gap)
      for (let k = 0; k < 3; k++) conductor(mb, a[k], b[k]);
    }
  }

  if (mb.empty) return null;
  const infraMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patchWireSway(infraMat); // ROUND 126: conductors only (seed-0 verts pinned)
  const mesh = new THREE.Mesh(mb.build(true), infraMat);
  mesh.name = 'infrastructure';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
