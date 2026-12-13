/**
 * Round 76 — swim + climb/mantle/vault (Master Directive §1/§10).
 *
 * Pure logic, no rendering and no invented geography: water bodies
 * are exactly the data the scene already draws — `kind:'water'`
 * area polygons (ponds) and non-intermittent waterway ribbons
 * (Mahakali river / canals / streams) from landscape.ts, whose
 * surface is the flat y=0 plane. Depth is a recorded parametric
 * profile over that existing geometry (0 at the bank, deepest
 * mid-channel / pond centre, scaled by the mapped width/area) —
 * no new water body, name or structure is created. Intermittent
 * channels are dry beds in landscape.ts, so they are not swimmable.
 *
 * Mantle/vault works only over colliders that already exist
 * (park fence 0.9 m, memorial railing 0.95 m, benches/bollards and
 * other low prop colliders); tall walls/buildings/trees refuse.
 * Ladder volumes are generic: no ladder is evidenced/modelled in
 * the data (grep 2026-12-12: none), so none is placed by default —
 * the volume/climb logic exists for a future evidenced placement.
 * Tree climbing is not registered: trunk colliders are tall with
 * canopy above and no branch/platform data, so a climb would float.
 */

export type XZ = readonly [number, number];

// R88 QA: NaN used to flow through clamp into pace/pose outputs.
const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const smooth = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
const finite = (...vs: number[]) => vs.every(Number.isFinite);

// ------------------------------------------------------------------
// Water index over existing data geometry
// ------------------------------------------------------------------

export type WaterKind = 'pond' | 'river' | 'canal' | 'stream';

export interface WaterSample {
  kind: WaterKind;
  /** Metres of water above the bed at this point (>0 in water). */
  depth: number;
  /** Water surface height — the flat plane landscape.ts draws. */
  surfaceY: number;
  /** Bed height (surfaceY - depth); wading feet rest here. */
  bedY: number;
  /** Downstream flow vector (m/s, data line direction; 0 in ponds). */
  flowX: number;
  flowZ: number;
  /** Distance to the nearest bank/edge (m, >=0 inside). */
  edgeDist: number;
}

export interface WaterPolygonInput { rings: XZ[][] }
export interface WaterLineInput { pts: XZ[]; width: number; intermittent?: boolean }

/** Depth at which wading becomes swimming (chest-deep on 1.72 m). */
export const SWIM_DEPTH = 1.25;
/** Hysteresis: swimming ends only below this depth. */
export const SWIM_EXIT_DEPTH = 1.0;
/** Shallowest depth that counts as wading (wet feet / splash). */
export const WADE_DEPTH = 0.12;
/** Fraction of the visual flow speed that pushes a swimmer. Kept
 *  gentle: worst-case river push 1.4*0.35 = 0.49 m/s, always
 *  slower than swim pace, so the player can always exit upstream. */
export const CURRENT_PUSH = 0.35;

function ringAreaAbs(ring: XZ[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return Math.abs(a / 2);
}

function pointInRing(x: number, z: number, ring: XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number):
  { d: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1) : 0;
  return { d: Math.hypot(px - ax - dx * t, pz - az - dz * t), t };
}

type Entry =
  | { type: 'poly'; rings: XZ[][]; maxDepth: number }
  | { type: 'seg'; ax: number; az: number; bx: number; bz: number; half: number; width: number };

const CELL = 40;
/** Entries whose bbox covers more cells than this are always checked
 *  (a district-scale river polygon must not explode the grid). */
const MAX_ENTRY_CELLS = 4096;

export class WaterIndex {
  readonly size: number;
  private cells = new Map<string, number[]>();
  private always: number[] = [];
  private entries: Entry[] = [];

  constructor(polygons: readonly WaterPolygonInput[] = [], lines: readonly WaterLineInput[] = []) {
    for (const p of polygons) {
      const rings = (p.rings ?? []).filter((r) => r && r.length >= 3);
      if (!rings.length) continue;
      // Fish-pond scale by mapped area: a small pond is wadeable,
      // a large one is swimmable in the middle. Parametric, recorded.
      const area = ringAreaAbs(rings[0]);
      const maxDepth = clamp(0.8 + Math.sqrt(area) / 18, 0.8, 2.2);
      const xs = rings[0].map((q) => q[0]), zs = rings[0].map((q) => q[1]);
      this.add({ type: 'poly', rings, maxDepth },
        Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
    }
    for (const w of lines) {
      // Intermittent = dry gravel bed most of the year (landscape.ts).
      if (!w || w.intermittent || !w.pts || w.pts.length < 2 || !(w.width > 0)) continue;
      const half = w.width / 2;
      for (let i = 1; i < w.pts.length; i++) {
        const [ax, az] = w.pts[i - 1];
        const [bx, bz] = w.pts[i];
        if (!finite(ax, az, bx, bz)) continue;
        this.add({ type: 'seg', ax, az, bx, bz, half, width: w.width },
          Math.min(ax, bx) - half, Math.min(az, bz) - half,
          Math.max(ax, bx) + half, Math.max(az, bz) + half);
      }
    }
    this.size = this.entries.length;
  }

  private add(entry: Entry, minX: number, minZ: number, maxX: number, maxZ: number) {
    const idx = this.entries.length;
    this.entries.push(entry);
    const cx0 = Math.floor(minX / CELL), cx1 = Math.floor(maxX / CELL);
    const cz0 = Math.floor(minZ / CELL), cz1 = Math.floor(maxZ / CELL);
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > MAX_ENTRY_CELLS) { this.always.push(idx); return; }
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const key = `${cx}:${cz}`;
      const cell = this.cells.get(key) ?? [];
      cell.push(idx);
      this.cells.set(key, cell);
    }
  }

  /** Deepest water at a point, or null on dry land. */
  sample(x: number, z: number): WaterSample | null {
    if (!finite(x, z) || !this.entries.length) return null;
    let best: WaterSample | null = null;
    const consider = (s: WaterSample | null) => {
      if (s && s.depth > 0 && (!best || s.depth > best.depth)) best = s;
    };
    const cell = this.cells.get(`${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`);
    const ids = cell ? [...cell, ...this.always] : this.always;
    for (const idx of ids) {
      const e = this.entries[idx];
      if (e.type === 'poly') {
        if (!pointInRing(x, z, e.rings[0])) continue;
        if (e.rings.slice(1).some((hole) => pointInRing(x, z, hole))) continue;
        let edge = Infinity;
        for (const ring of e.rings) {
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            edge = Math.min(edge, segDist(x, z, ring[j][0], ring[j][1], ring[i][0], ring[i][1]).d);
          }
        }
        // Bank profile: depth grows over ~6 m from the edge.
        const depth = e.maxDepth * smooth(edge / 6);
        consider({ kind: 'pond', depth, surfaceY: 0, bedY: -depth, flowX: 0, flowZ: 0, edgeDist: edge });
      } else {
        const { d } = segDist(x, z, e.ax, e.az, e.bx, e.bz);
        if (d > e.half) continue;
        const lateral = 1 - d / e.half; // 0 at bank, 1 mid-channel
        const kind: WaterKind = e.width >= 20 ? 'river' : e.width >= 8 ? 'canal' : 'stream';
        const maxDepth = kind === 'river' ? 3.0
          : kind === 'canal' ? 1.9
          : clamp(e.width * 0.22, 0.35, 1.5);
        const depth = maxDepth * Math.pow(smooth(lateral), 0.9);
        // Same flow-speed rule as the landscape water shader.
        const speed = Math.min(1.4, Math.max(0.35, e.width / 12));
        const len = Math.hypot(e.bx - e.ax, e.bz - e.az) || 1;
        consider({
          kind, depth, surfaceY: 0, bedY: -depth,
          flowX: ((e.bx - e.ax) / len) * speed, flowZ: ((e.bz - e.az) / len) * speed,
          edgeDist: e.half - d,
        });
      }
    }
    return best;
  }
}

// ------------------------------------------------------------------
// Swim / wade state
// ------------------------------------------------------------------

export type WaterMode = 'dry' | 'wade' | 'swim';

export interface WaterTransition {
  mode: WaterMode;
  /** Just entered water (dry -> wade/swim): splash + cue. */
  entered: boolean;
  /** Just left water (wade/swim -> dry): splash + cue. */
  exited: boolean;
  /** Stroke/step splash due this frame. */
  stroke: boolean;
}

/** Pace in water (m/s): wading slows with depth; swimming is
 *  slower than the 2 m/s walk / 5 m/s run, sprint-swim included. */
export function waterPace(mode: WaterMode, depth: number, sprint: boolean): number {
  if (mode === 'swim') return sprint ? 2.15 : 1.55;
  if (mode === 'wade') {
    const t = clamp((depth - WADE_DEPTH) / (SWIM_DEPTH - WADE_DEPTH), 0, 1);
    return (sprint ? 2.6 : 1.7) * (1 - 0.45 * t);
  }
  return 0;
}

/** Current push velocity on the player (m/s); zero in still ponds. */
export function currentPush(sample: WaterSample | null, mode: WaterMode): { x: number; z: number } {
  if (!sample || mode === 'dry') return { x: 0, z: 0 };
  const f = CURRENT_PUSH * (mode === 'swim' ? 1 : 0.5);
  const fx = Number.isFinite(sample.flowX) ? sample.flowX : 0;
  const fz = Number.isFinite(sample.flowZ) ? sample.flowZ : 0;
  return { x: fx * f, z: fz * f };
}

/** Swimming eye height: head above the surface with a gentle bob. */
export function swimEyeY(surfaceY: number, bobPhase: number): number {
  const y = Number.isFinite(surfaceY) ? surfaceY : 0;
  const bob = Number.isFinite(bobPhase) ? bobPhase : 0;
  return y + 0.34 + Math.sin(bob) * 0.045;
}

export interface SwimBodyPose {
  /** Walker root (feet) height relative to the surface. */
  rootY: number;
  /** Root pitch (rad, negative = head forward/prone in -Z facing). */
  pitch: number;
  /** Root roll from the stroke (rad). */
  roll: number;
  /** Metres to shift the root back so the prone body centres on
   *  the player point instead of extending ahead through banks. */
  backShift: number;
}

export function swimBodyPose(mode: WaterMode, depthIn: number, bobIn: number, speed: number): SwimBodyPose {
  const depth = Number.isFinite(depthIn) ? Math.max(0, depthIn) : 0;
  const bobPhase = Number.isFinite(bobIn) ? bobIn : 0;
  if (mode === 'swim') {
    const moving = clamp(speed / 1.55, 0, 1);
    return {
      rootY: -0.35 + Math.sin(bobPhase) * 0.04,
      pitch: -(0.95 + 0.4 * moving),
      roll: Math.sin(bobPhase) * 0.10 * moving,
      backShift: 0.75,
    };
  }
  if (mode === 'wade') {
    // Feet on the bed, slight forward lean as the water deepens.
    return { rootY: -depth, pitch: -0.10 * clamp(depth / SWIM_DEPTH, 0, 1), roll: 0, backShift: 0 };
  }
  return { rootY: 0, pitch: 0, roll: 0, backShift: 0 };
}

export class SwimState {
  mode: WaterMode = 'dry';
  depth = 0;
  sample: WaterSample | null = null;
  bobPhase = 0;
  /** 0..1 wetness for cues; rises in water, dries slowly after. */
  wet = 0;
  private strokeT = 0;

  reset(): void {
    this.mode = 'dry'; this.depth = 0; this.sample = null;
    this.bobPhase = 0; this.wet = 0; this.strokeT = 0;
  }

  /**
   * Advance from the water sample under the player (null = dry
   * land / bridge deck / interior, decided by the caller).
   * Hysteresis stops mode flicker at the swim threshold; there is
   * no drowning — the player can always swim/wade back out.
   */
  update(sample: WaterSample | null, dt: number, speed: number): WaterTransition {
    const prev = this.mode;
    this.sample = sample;
    // R88 QA: a NaN depth fell through every comparison into wade.
    const depth = sample && Number.isFinite(sample.depth) ? Math.max(0, sample.depth) : 0;
    this.depth = depth;
    if (!sample || depth < WADE_DEPTH) this.mode = 'dry';
    else if (depth >= SWIM_DEPTH) this.mode = 'swim';
    else if (prev === 'swim' && depth >= SWIM_EXIT_DEPTH) this.mode = 'swim';
    else this.mode = 'wade';

    const step = finite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    if (this.mode === 'swim') this.bobPhase += step * (2.2 + clamp(speed, 0, 2.2) * 1.6);
    else if (this.mode === 'wade') this.bobPhase += step * 3;
    this.wet = this.mode === 'dry'
      ? Math.max(0, this.wet - step * 0.03)
      : Math.min(1, this.wet + step * 2);

    // Stroke/step splashes while moving through water.
    let stroke = false;
    if (this.mode !== 'dry' && speed > 0.35) {
      this.strokeT -= step;
      if (this.strokeT <= 0) {
        stroke = true;
        this.strokeT = this.mode === 'swim' ? 0.55 : 0.42;
      }
    } else this.strokeT = Math.min(this.strokeT, 0.15);

    return {
      mode: this.mode,
      entered: prev === 'dry' && this.mode !== 'dry',
      exited: prev !== 'dry' && this.mode === 'dry',
      stroke,
    };
  }
}

// ------------------------------------------------------------------
// Mantle / vault over existing low colliders
// ------------------------------------------------------------------

export interface ClimbCollider { ring: XZ[]; height: number }

/** Lowest obstacle worth mantling (kerbs/steps already step up). */
export const MANTLE_MIN_H = 0.35;
/** Highest mantle: chest-height fence/railing. The 1.7 m park wall,
 *  1.9 m compound walls and buildings stay unclimbable. */
export const MANTLE_MAX_H = 1.25;
/** At/below this, a running player vaults instead of mantling. */
export const VAULT_MAX_H = 0.8;
/** Thickest obstacle that can be crossed (a building is not thin). */
export const MANTLE_MAX_THICK = 1.7;

export interface MantlePlan {
  kind: 'vault' | 'mantle';
  fromX: number; fromZ: number; fromY: number;
  topX: number; topZ: number; topY: number;
  landX: number; landZ: number; landY: number;
  height: number;
  duration: number;
}

/**
 * Find a mantle/vault over the low collider directly ahead.
 * `isBlocked(x,z,radius)` is the caller's full collision query, used
 * to prove the landing (and the start) are clear — never teleport
 * into a wall, a building interior or another obstacle.
 */
export function findMantle(
  x: number, z: number, dirX: number, dirZ: number,
  colliders: readonly ClimbCollider[],
  isBlocked: (x: number, z: number, radius: number) => boolean,
  opts: { running?: boolean; fromY?: number; landY?: number } = {},
): MantlePlan | null {
  const len = Math.hypot(dirX, dirZ);
  if (!finite(x, z, dirX, dirZ) || len < 0.01) return null;
  const ux = dirX / len, uz = dirZ / len;
  if (isBlocked(x, z, 0.32)) return null;
  // Probe ahead for the first collider face.
  for (let probe = 0.4; probe <= 0.95; probe += 0.1) {
    const px = x + ux * probe, pz = z + uz * probe;
    const hit = colliders.find((c) => c.ring.length >= 3 && pointInRing(px, pz, c.ring));
    if (!hit) continue;
    if (hit.height < MANTLE_MIN_H || hit.height > MANTLE_MAX_H) return null;
    // March through the obstacle to its far face.
    let exit = -1;
    for (let d = probe; d <= probe + MANTLE_MAX_THICK; d += 0.05) {
      if (!pointInRing(x + ux * d, z + uz * d, hit.ring)) { exit = d; break; }
    }
    if (exit < 0) return null; // too thick: a building/plot, not a fence
    const landD = exit + 0.5;
    const landX = x + ux * landD, landZ = z + uz * landD;
    if (isBlocked(landX, landZ, 0.32)) return null;
    const kind = opts.running && hit.height <= VAULT_MAX_H ? 'vault' : 'mantle';
    return {
      kind,
      fromX: x, fromZ: z, fromY: opts.fromY ?? 0,
      topX: x + ux * ((probe + exit) / 2), topZ: z + uz * ((probe + exit) / 2),
      topY: hit.height,
      landX, landZ, landY: opts.landY ?? 0,
      height: hit.height,
      duration: kind === 'vault' ? 0.38 : 0.55 + hit.height * 0.25,
    };
  }
  return null;
}

export interface MantlePose { x: number; y: number; z: number; pitch: number; crouch: number }

/**
 * Procedural traversal pose at t01 0..1: hands plant and knees lift
 * (rise), cross the top with feet clear of it, then drop to the
 * landing with a crouch absorb. Feet never clip the obstacle top.
 */
export function mantlePose(plan: MantlePlan, t01: number): MantlePose {
  const t = clamp(finite(t01) ? t01 : 0, 0, 1);
  const ease = smooth(t);
  const x = plan.fromX + (plan.landX - plan.fromX) * ease;
  const z = plan.fromZ + (plan.landZ - plan.fromZ) * ease;
  const clearY = Math.max(plan.topY, plan.fromY, plan.landY) + 0.04;
  let y: number;
  if (t < 0.45) y = plan.fromY + (clearY - plan.fromY) * smooth(t / 0.45);
  else if (t < 0.65) y = clearY;
  else y = clearY + (plan.landY - clearY) * smooth((t - 0.65) / 0.35);
  const lean = plan.kind === 'vault' ? 0.55 : 0.38;
  return {
    x, y, z,
    pitch: -lean * Math.sin(Math.PI * t),
    crouch: 1 - 0.22 * Math.sin(Math.PI * clamp((t - 0.55) / 0.45, 0, 1)),
  };
}

// ------------------------------------------------------------------
// Ladder volumes (generic; none placed — none evidenced in data)
// ------------------------------------------------------------------

export interface LadderVolume {
  x: number; z: number;
  /** Facing direction while climbing (toward the structure). */
  yaw: number;
  baseY: number;
  topY: number;
  width?: number;
}

export const LADDER_SPEED = 1.1;

export class LadderClimb {
  ladder: LadderVolume | null = null;
  /** Feet height while attached. */
  y = 0;

  get active(): boolean { return this.ladder !== null; }

  reset(): void { this.ladder = null; this.y = 0; }

  /** Attach if a ladder face is within reach and roughly faced. */
  tryAttach(x: number, z: number, yaw: number, ladders: readonly LadderVolume[]): boolean {
    for (const l of ladders) {
      const d = Math.hypot(l.x - x, l.z - z);
      if (d > 0.85 || !(l.topY > l.baseY)) continue;
      const facing = Math.cos(yaw - l.yaw);
      if (facing < 0.5) continue;
      this.ladder = l;
      this.y = l.baseY;
      return true;
    }
    return false;
  }

  /** Player stand point while attached (0.35 m off the face). */
  standPoint(): { x: number; z: number } | null {
    if (!this.ladder) return null;
    const fx = -Math.sin(this.ladder.yaw), fz = -Math.cos(this.ladder.yaw);
    return { x: this.ladder.x - fx * 0.35, z: this.ladder.z - fz * 0.35 };
  }

  /**
   * Climb up/down. Exiting at the top steps forward onto the
   * structure; at the bottom steps back to the ground.
   */
  update(dt: number, up: boolean, down: boolean):
    { y: number; exited: 'top' | 'bottom' | null; exitX: number; exitZ: number; exitY: number } {
    const l = this.ladder;
    if (!l) return { y: this.y, exited: null, exitX: 0, exitZ: 0, exitY: 0 };
    const step = finite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.y += ((up ? 1 : 0) - (down ? 1 : 0)) * LADDER_SPEED * step;
    const fx = -Math.sin(l.yaw), fz = -Math.cos(l.yaw);
    if (this.y >= l.topY) {
      const out = { y: l.topY, exited: 'top' as const, exitX: l.x + fx * 0.55, exitZ: l.z + fz * 0.55, exitY: l.topY };
      this.reset();
      return out;
    }
    if (this.y <= l.baseY && down) {
      const out = { y: l.baseY, exited: 'bottom' as const, exitX: l.x - fx * 0.6, exitZ: l.z - fz * 0.6, exitY: l.baseY };
      this.reset();
      return out;
    }
    this.y = clamp(this.y, l.baseY, l.topY);
    return { y: this.y, exited: null, exitX: 0, exitZ: 0, exitY: this.y };
  }
}

// ------------------------------------------------------------------
// Pooled splash particles (pure arrays; explore.ts renders them)
// ------------------------------------------------------------------

export const SPLASH_CAP = 160;

export class SplashPool {
  readonly positions = new Float32Array(SPLASH_CAP * 3);
  private vel = new Float32Array(SPLASH_CAP * 3);
  private life = new Float32Array(SPLASH_CAP);
  private cursor = 0;
  alive = 0;

  constructor() { this.positions.fill(-999); }

  /** Deterministic-ish burst (seeded by caller phase, no RNG stream
   *  shared with world generation). */
  spawn(x: number, y: number, z: number, strength: number, phase: number): void {
    const n = Math.round(clamp(strength, 0.2, 1) * 22);
    for (let i = 0; i < n; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % SPLASH_CAP;
      const a = phase + i * 2.39996; // golden-angle spread
      const r = 0.25 + ((i * 37) % 10) / 10 * 0.75;
      const o = idx * 3;
      this.positions[o] = x + Math.cos(a) * 0.18;
      this.positions[o + 1] = y + 0.03;
      this.positions[o + 2] = z + Math.sin(a) * 0.18;
      this.vel[o] = Math.cos(a) * r * strength;
      this.vel[o + 1] = (0.9 + ((i * 53) % 10) / 10 * 1.1) * strength;
      this.vel[o + 2] = Math.sin(a) * r * strength;
      this.life[idx] = 0.45 + ((i * 29) % 10) / 10 * 0.3;
    }
  }

  update(dt: number): void {
    const step = finite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    let alive = 0;
    for (let i = 0; i < SPLASH_CAP; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= step;
      const o = i * 3;
      if (this.life[i] <= 0) { this.positions[o + 1] = -999; continue; }
      alive++;
      this.vel[o + 1] -= 5.5 * step;
      this.positions[o] += this.vel[o] * step;
      this.positions[o + 1] += this.vel[o + 1] * step;
      this.positions[o + 2] += this.vel[o + 2] * step;
    }
    this.alive = alive;
  }

  clear(): void {
    this.life.fill(0);
    this.positions.fill(-999);
    this.alive = 0;
  }
}
