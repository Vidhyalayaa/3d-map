import * as THREE from 'three';
import { softParticleTexture } from './particleTexture';

/**
 * Round 83 — environment interactions: footprints, tire marks,
 * mud/dust, water splashes + rain ripples, destructible props and
 * deepened vegetation wind.
 *
 * Pure pooled logic first (unit-tested, no RNG stream shared with
 * world generation — every scatter is a deterministic hash of the
 * spawn index), then one pooled renderer (`EnvFx`): two instanced
 * decal meshes (footprints, tire segments), one instanced ring
 * mesh (rain ripples) and one Points cloud (dust / mud spray /
 * puddle spray / falling leaves / debris). All four draws exist
 * only inside explore mode and hide themselves when their pool is
 * empty, so the map bench pays nothing.
 *
 * Ground truth: marks are dressing on the surfaces the data
 * already carries (roadSurfaceKind / off-road soil); no new place,
 * sign text or object is invented. Buildings, temples, heritage
 * and hand pumps are never destructible; people are never harmed.
 */

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const finite = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);

// ------------------------------------------------------------------
// Ground classification
// ------------------------------------------------------------------

export type GroundKind =
  | 'asphalt' | 'concrete' | 'paving'
  | 'dirt' | 'gravel' | 'sand' | 'grass' | 'soil' | 'mud' | 'water';

/** Hard surfaces take no footprint (except a brief wet print);
 *  soft Terai soil/dirt turns to mud once the ground is soaked. */
export function classifyGround(surface: string, wet: number, inWater = false): GroundKind {
  if (inWater) return 'water';
  const w = clamp01(wet);
  switch (surface) {
    case 'asphalt': case 'concrete': case 'paving': return surface;
    case 'gravel': return 'gravel';
    case 'sand': return 'sand';
    case 'grass': return w > 0.75 ? 'mud' : 'grass';
    case 'dirt': return w > 0.55 ? 'mud' : 'dirt';
    default: return w > 0.55 ? 'mud' : 'soil'; // offroad / unknown
  }
}

export const HARD_GROUND: ReadonlySet<GroundKind> = new Set(['asphalt', 'concrete', 'paving']);

/** How deep a print presses, 0..1 (mud deepest, gravel barely). */
export function printDepth(kind: GroundKind, wet: number): number {
  const w = clamp01(wet);
  switch (kind) {
    case 'mud': return 0.75 + 0.25 * w;
    case 'soil': return 0.45 + 0.35 * w;
    case 'dirt': return 0.4 + 0.35 * w;
    case 'sand': return 0.65;
    case 'grass': return 0.22 + 0.2 * w;
    case 'gravel': return 0.14;
    default: return 0;
  }
}

// ------------------------------------------------------------------
// Footprints
// ------------------------------------------------------------------

export interface PrintStamp {
  stamp: boolean;
  /** 0..1 darkness of the decal. */
  alpha: number;
  depth: number;
  /** Wet sole print left on hard ground after water/mud. */
  wetPrint: boolean;
  ttl: number;
}

/**
 * Per-actor gait tracker: stride length grows with pace, feet
 * alternate left/right (R67 foot placement), and wet feet keep
 * stamping fading wet prints for a few steps after leaving
 * water or mud onto hard ground.
 */
export class FootstepTracker {
  private acc = 0;
  side: 1 | -1 = 1;
  wetFeet = 0; // seconds of wet-sole prints remaining
  steps = 0;

  /** Advance by distance walked; returns the foot that landed
   *  (-1 left, +1 right) or 0 when no step completed. */
  advance(dist: number, speed: number, dt: number): -1 | 0 | 1 {
    this.wetFeet = Math.max(0, this.wetFeet - Math.max(0, finite(dt)));
    if (!Number.isFinite(dist) || dist <= 0 || speed < 0.25) return 0;
    const stride = speed > 3.2 ? 1.15 : speed > 1.8 ? 0.82 : 0.66;
    this.acc += dist;
    if (this.acc < stride) return 0;
    this.acc %= stride;
    this.side = this.side === 1 ? -1 : 1;
    this.steps++;
    return this.side;
  }

  /** Decide the decal for a landed foot on this ground. */
  stampFor(kind: GroundKind, wet: number): PrintStamp {
    if (kind === 'water') {
      this.wetFeet = 6;
      return { stamp: false, alpha: 0, depth: 0, wetPrint: false, ttl: 0 };
    }
    if (kind === 'mud') this.wetFeet = Math.max(this.wetFeet, 4);
    const depth = printDepth(kind, wet);
    if (depth > 0) {
      return {
        stamp: true, depth, wetPrint: false,
        alpha: 0.25 + 0.55 * depth,
        // Clear within a short walk instead of lingering for minutes: dry
        // prints fade in ~1 min, sand ~1.3 min, mud ~2 min (was 240/300/420 s).
        ttl: kind === 'mud' ? 120 : kind === 'sand' ? 80 : 60,
      };
    }
    // Hard ground: only a wet sole leaves a brief print, fading
    // as the feet dry (alpha tracks remaining wetness).
    if (this.wetFeet > 0) {
      const a = clamp01(this.wetFeet / 6);
      return { stamp: true, depth: 0.1, wetPrint: true, alpha: 0.5 * a, ttl: 25 + 35 * a };
    }
    return { stamp: false, alpha: 0, depth: 0, wetPrint: false, ttl: 0 };
  }
}

export interface Footprint {
  x: number; z: number; y: number; yaw: number; side: number;
  alpha: number; depth: number; wetPrint: boolean;
  age: number; ttl: number; alive: boolean;
}

export const FOOTPRINT_CAP = 220;

/** Ring pool: the oldest print is overwritten first (LRU), so after a long
 *  walk only the most recent ~110 steps of trail remain. Rain washes prints
 *  away faster; dry prints fade out within about a minute. */
export class FootprintPool {
  readonly prints: Footprint[] = [];
  private cursor = 0;
  alive = 0;
  stamped = 0;

  constructor(cap = FOOTPRINT_CAP) {
    for (let i = 0; i < cap; i++) {
      this.prints.push({ x: 0, z: 0, y: -50, yaw: 0, side: 1, alpha: 0, depth: 0, wetPrint: false, age: 0, ttl: 0, alive: false });
    }
  }

  stamp(x: number, y: number, z: number, yaw: number, side: number, s: PrintStamp): void {
    if (!s.stamp || !Number.isFinite(x) || !Number.isFinite(z)) return;
    // Lateral foot offset from the body centre line.
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const p = this.prints[this.cursor];
    this.cursor = (this.cursor + 1) % this.prints.length;
    p.x = x + rx * side * 0.11;
    p.z = z + rz * side * 0.11;
    p.y = finite(y);
    p.yaw = yaw; p.side = side;
    p.alpha = s.alpha; p.depth = s.depth; p.wetPrint = s.wetPrint;
    p.age = 0; p.ttl = Math.max(5, s.ttl); p.alive = true;
    this.stamped++;
  }

  update(dt: number, rain: number): void {
    const step = Math.max(0, finite(dt)) * (1 + clamp01(rain) * 2.5);
    let alive = 0;
    for (const p of this.prints) {
      if (!p.alive) continue;
      p.age += step;
      if (p.age >= p.ttl) { p.alive = false; continue; }
      alive++;
    }
    this.alive = alive;
  }

  /** Current decal alpha (fades over the last third of life). */
  alphaOf(p: Footprint): number {
    if (!p.alive) return 0;
    const t = p.age / p.ttl;
    return p.alpha * (t < 0.66 ? 1 : Math.max(0, 1 - (t - 0.66) / 0.34));
  }

  clear(): void {
    for (const p of this.prints) p.alive = false;
    this.alive = 0;
  }
}

// ------------------------------------------------------------------
// Tire marks
// ------------------------------------------------------------------

export interface SlipInput {
  speed: number;        // m/s, signed
  steer: number;        // radians at the front wheels
  brake: boolean;
  handbrake: boolean;
  accel: number;        // m/s² longitudinal
  wet: number;
}

/** 0..1 how hard the tyres are sliding: hard braking, handbrake,
 *  fast cornering and wheelspin all leave rubber; wet ground
 *  slides earlier. */
export function slipIntensity(s: SlipInput): number {
  const v = Math.abs(finite(s.speed));
  if (v < 1.2) return 0;
  let slip = 0;
  if (s.handbrake) slip = Math.max(slip, Math.min(1, v / 9));
  if (s.brake) slip = Math.max(slip, clamp01((v - 4) / 14) * (0.75 + 0.25 * clamp01(s.wet)));
  // Lateral load ~ v²·tan(steer)/wheelbase, normalised loosely.
  const lat = (v * v * Math.abs(Math.tan(finite(s.steer)))) / 26;
  slip = Math.max(slip, clamp01((lat - 0.55) / 1.1));
  if (s.accel > 4.5 && v < 9) slip = Math.max(slip, clamp01((s.accel - 4.5) / 4) * 0.8);
  return clamp01(slip * (1 + clamp01(s.wet) * 0.25));
}

export interface TireSegment {
  x1: number; z1: number; x2: number; z2: number; y: number;
  width: number; alpha: number; track: boolean;
  age: number; ttl: number; alive: boolean;
}

export const TIRE_CAP = 1400;

/**
 * Pooled ribbon segments, one chain per wheel key. Skid/drift/
 * braking marks on hard ground, continuous tracks on dirt/soil/
 * sand/grass (darker and deeper when wet, mud carried onto the
 * road for a few metres after leaving a field). LRU ring cap.
 */
export class TireMarkPool {
  readonly segments: TireSegment[] = [];
  private cursor = 0;
  private last = new Map<string, { x: number; z: number; mud: number }>();
  alive = 0;
  emitted = 0;

  constructor(cap = TIRE_CAP) {
    for (let i = 0; i < cap; i++) {
      this.segments.push({ x1: 0, z1: 0, x2: 0, z2: 0, y: -50, width: 0.22, alpha: 0, track: false, age: 0, ttl: 0, alive: false });
    }
  }

  /**
   * Feed one wheel's ground position. Emits a segment once the
   * wheel has travelled ~0.55 m and either it is sliding, the
   * ground is soft (track), or the tyre still carries field mud.
   */
  feedWheel(key: string, x: number, y: number, z: number, opts: {
    slip: number; ground: GroundKind; wet: number; width: number;
  }): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    // Round 84 QA soak: bound the per-wheel chain map — unique keys
    // (future traffic wheels) must not grow it for a whole session.
    if (!this.last.has(key) && this.last.size >= 64) {
      const oldest = this.last.keys().next().value;
      if (oldest !== undefined) this.last.delete(oldest);
    }
    const prev = this.last.get(key);
    if (!prev) { this.last.set(key, { x, z, mud: 0 }); return false; }
    const dist = Math.hypot(x - prev.x, z - prev.z);
    if (dist > 6) { prev.x = x; prev.z = z; return false; } // teleport
    if (dist < 0.55) return false;
    const soft = !HARD_GROUND.has(opts.ground) && opts.ground !== 'water';
    if (soft && (opts.ground === 'mud' || opts.ground === 'soil' || opts.ground === 'dirt')) {
      prev.mud = 1;
    }
    const slip = clamp01(opts.slip);
    const mudTrail = !soft && prev.mud > 0.05;
    const mark = slip > 0.22 || soft || mudTrail;
    const from = { x: prev.x, z: prev.z };
    prev.x = x; prev.z = z;
    if (!mark) { prev.mud = Math.max(0, prev.mud - dist * 0.08); return false; }
    const wet = clamp01(opts.wet);
    const seg = this.segments[this.cursor];
    this.cursor = (this.cursor + 1) % this.segments.length;
    seg.x1 = from.x; seg.z1 = from.z; seg.x2 = x; seg.z2 = z;
    seg.y = finite(y);
    seg.width = Math.max(0.12, finite(opts.width, 0.22));
    seg.track = soft || mudTrail;
    seg.alpha = soft
      ? 0.3 + 0.45 * Math.max(wet, printDepth(opts.ground, wet))
      : mudTrail && slip <= 0.22
        ? 0.45 * prev.mud
        : Math.min(0.92, 0.3 + 0.65 * slip) * (0.8 + 0.35 * wet); // darker on wet
    seg.age = 0;
    seg.ttl = seg.track ? 300 : 360; // persist for minutes
    seg.alive = true;
    this.emitted++;
    if (mudTrail) prev.mud = Math.max(0, prev.mud - dist * 0.14);
    return true;
  }

  /** Forget a wheel chain (vehicle exited / swapped). */
  releaseWheel(key: string): void { this.last.delete(key); }
  releasePrefix(prefix: string): void {
    for (const k of [...this.last.keys()]) if (k.startsWith(prefix)) this.last.delete(k);
  }

  update(dt: number, rain: number): void {
    const step = Math.max(0, finite(dt)) * (1 + clamp01(rain) * 1.6);
    let alive = 0;
    for (const s of this.segments) {
      if (!s.alive) continue;
      s.age += step;
      if (s.age >= s.ttl) { s.alive = false; continue; }
      alive++;
    }
    this.alive = alive;
  }

  alphaOf(s: TireSegment): number {
    if (!s.alive) return 0;
    const t = s.age / s.ttl;
    return s.alpha * (t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3));
  }

  clear(): void {
    for (const s of this.segments) s.alive = false;
    this.last.clear();
    this.alive = 0;
  }
}

// ------------------------------------------------------------------
// Dust / mud spray / puddle spray / wash emission rates
// ------------------------------------------------------------------

/** Dry dirt/soil dust plume behind a moving vehicle (particles/s). */
export function dustRate(ground: GroundKind, wet: number, speed: number): number {
  const v = Math.abs(finite(speed));
  if (v < 2.5 || clamp01(wet) > 0.45) return 0;
  const softness = ground === 'dirt' || ground === 'soil' ? 1
    : ground === 'sand' ? 0.8 : ground === 'gravel' ? 0.55
    : ground === 'grass' ? 0.3 : 0;
  return softness * Math.min(46, (v - 2.5) * 4.2) * (1 - clamp01(wet) * 1.6);
}

/** Wet mud spray off the wheels (particles/s). */
export function mudSprayRate(ground: GroundKind, wet: number, speed: number): number {
  const v = Math.abs(finite(speed));
  if (v < 2 || clamp01(wet) < 0.35) return 0;
  const softness = ground === 'mud' ? 1 : ground === 'soil' || ground === 'dirt' ? 0.75
    : ground === 'grass' ? 0.4 : ground === 'sand' ? 0.3 : 0;
  return softness * Math.min(40, (v - 2) * 3.6) * clamp01(wet);
}

/** Spray through standing water / deep puddles on hard ground. */
export function puddleSprayRate(ground: GroundKind, wet: number, speed: number): number {
  const v = Math.abs(finite(speed));
  if (v < 3.5) return 0;
  const standing = ground === 'water' ? 1 : clamp01((clamp01(wet) - 0.62) / 0.38);
  if (standing <= 0) return 0;
  return standing * Math.min(52, (v - 3.5) * 4.5);
}

/** Dust kicked up by running feet on dry soil. */
export function footDustRate(ground: GroundKind, wet: number, speed: number): number {
  if (speed < 3.2 || clamp01(wet) > 0.4) return 0;
  const softness = ground === 'soil' || ground === 'dirt' || ground === 'sand' ? 1
    : ground === 'gravel' ? 0.5 : 0;
  return softness * Math.min(10, (speed - 3.2) * 4);
}

/** Rotor / prop / jet wash dust strength 0..1 near the ground.
 *  Helicopter wash already existed (R76-era points + NPC reaction);
 *  this is the shared strength curve, extended to fixed-wing. */
export function washDustStrength(
  kind: 'helicopter' | 'prop' | 'jet', heightM: number, throttle01: number,
): number {
  const reach = kind === 'helicopter' ? 16 : kind === 'jet' ? 11 : 8;
  const h = clamp01(1 - Math.max(0, finite(heightM)) / reach);
  return clamp01(h * h * (0.25 + 0.75 * clamp01(throttle01)) * (kind === 'jet' ? 1.15 : 1));
}

/** Mud coating on a vehicle body: builds on wet soft ground,
 *  washes off in rain or standing water. Tint only — the body
 *  geometry/materials are the existing drive models. */
export class MudCoat {
  amount = 0; // 0..1

  update(dt: number, ground: GroundKind, wet: number, speed: number, rain: number): number {
    const step = Math.max(0, finite(dt));
    const v = Math.abs(finite(speed));
    const soft = ground === 'mud' ? 1 : ground === 'soil' || ground === 'dirt' ? 0.7
      : ground === 'grass' || ground === 'sand' ? 0.35 : 0;
    if (soft > 0 && v > 1.5) {
      this.amount = clamp01(this.amount + step * soft * clamp01(wet + 0.25) * Math.min(1, v / 9) * 0.05);
    }
    const wash = clamp01(rain) * 0.05 + (ground === 'water' && v > 1 ? 0.09 : 0);
    if (wash > 0) this.amount = clamp01(this.amount - step * wash);
    return this.amount;
  }

  /** 0..0.55 brown tint mix for body materials. */
  tintMix(): number { return this.amount * 0.55; }
  clear(): void { this.amount = 0; }
}

// ------------------------------------------------------------------
// Rain ripples
// ------------------------------------------------------------------

export interface Ripple { x: number; z: number; y: number; age: number; ttl: number; alive: boolean }
export const RIPPLE_CAP = 220;

/** Expanding rings on puddles/ponds/river while it rains. Spawn
 *  positions are supplied by the caller (near the player, on wet
 *  ground or water); the pool only owns lifetime/expansion. */
export class RipplePool {
  readonly rings: Ripple[] = [];
  private cursor = 0;
  private acc = 0;
  private spawnIndex = 0;
  alive = 0;

  constructor(cap = RIPPLE_CAP) {
    for (let i = 0; i < cap; i++) this.rings.push({ x: 0, z: 0, y: -50, age: 0, ttl: 1, alive: false });
  }

  /** Rings per second for a rain level (0 = dry). */
  static spawnRate(rain: number): number {
    const r = clamp01(rain);
    return r < 0.08 ? 0 : 6 + r * 46;
  }

  /** Advance spawning around (cx,cz); deterministic hash scatter
   *  in a disc of `radius`. Returns rings spawned this step. */
  feed(dt: number, rain: number, cx: number, cy: number, cz: number, radius = 14): number {
    const rate = RipplePool.spawnRate(rain);
    if (rate <= 0) return 0;
    this.acc += Math.max(0, finite(dt)) * rate;
    let spawned = 0;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.spawnIndex++;
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = radius * Math.sqrt(((i * 37) % 100) / 100);
      const ring = this.rings[this.cursor];
      this.cursor = (this.cursor + 1) % this.rings.length;
      ring.x = cx + Math.cos(a) * r;
      ring.z = cz + Math.sin(a) * r;
      ring.y = finite(cy);
      ring.age = 0;
      ring.ttl = 0.9 + ((i * 29) % 10) / 10 * 0.7;
      ring.alive = true;
      spawned++;
    }
    return spawned;
  }

  radiusOf(ring: Ripple): number { return 0.06 + (ring.age / ring.ttl) * 0.42; }
  alphaOf(ring: Ripple): number {
    return ring.alive ? 0.55 * Math.max(0, 1 - ring.age / ring.ttl) : 0;
  }

  update(dt: number): void {
    const step = Math.max(0, finite(dt));
    let alive = 0;
    for (const ring of this.rings) {
      if (!ring.alive) continue;
      ring.age += step;
      if (ring.age >= ring.ttl) { ring.alive = false; continue; }
      alive++;
    }
    this.alive = alive;
  }

  clear(): void {
    for (const ring of this.rings) ring.alive = false;
    this.alive = 0;
  }
}

// ------------------------------------------------------------------
// Pooled particles (dust / mud / spray / leaves / debris)
// ------------------------------------------------------------------

export type EnvParticleKind = 'dust' | 'mud' | 'spray' | 'leaf' | 'debris' | 'smoke'; // ROUND 109 tyre smoke
export const ENV_PARTICLE_CAP = 900;

const PARTICLE_STYLE: Record<EnvParticleKind, {
  rgb: [number, number, number]; gravity: number; drag: number; life: number; up: number; spread: number;
}> = {
  dust: { rgb: [0.72, 0.63, 0.47], gravity: 0.25, drag: 1.1, life: 1.5, up: 0.7, spread: 1.1 },
  mud: { rgb: [0.32, 0.24, 0.15], gravity: -6.5, drag: 0.25, life: 0.8, up: 2.2, spread: 1.6 },
  spray: { rgb: [0.78, 0.88, 0.94], gravity: -7.5, drag: 0.35, life: 0.65, up: 2.6, spread: 2.0 },
  leaf: { rgb: [0.35, 0.52, 0.22], gravity: -1.1, drag: 1.6, life: 2.6, up: 0.4, spread: 0.8 },
  debris: { rgb: [0.55, 0.44, 0.3], gravity: -8, drag: 0.3, life: 0.9, up: 2.4, spread: 2.2 },
  // ROUND 109 tyre smoke: pale grey, rises and hangs (drift/spin).
  smoke: { rgb: [0.62, 0.62, 0.64], gravity: 0.55, drag: 1.4, life: 1.15, up: 0.5, spread: 0.7 },
};

/** One Points cloud for every environment particle. Deterministic
 *  golden-angle scatter from a spawn counter (no shared RNG). */
export class EnvParticlePool {
  readonly positions = new Float32Array(ENV_PARTICLE_CAP * 3);
  readonly colors = new Float32Array(ENV_PARTICLE_CAP * 3);
  private vel = new Float32Array(ENV_PARTICLE_CAP * 3);
  private base = new Float32Array(ENV_PARTICLE_CAP * 3);
  private life = new Float32Array(ENV_PARTICLE_CAP);
  private maxLife = new Float32Array(ENV_PARTICLE_CAP);
  private gravity = new Float32Array(ENV_PARTICLE_CAP);
  private drag = new Float32Array(ENV_PARTICLE_CAP);
  private cursor = 0;
  private spawnIndex = 0;
  alive = 0;

  constructor() { this.positions.fill(-999); }

  spawn(kind: EnvParticleKind, x: number, y: number, z: number,
    vx: number, vy: number, vz: number, strength = 1): void {
    const style = PARTICLE_STYLE[kind];
    const i = this.spawnIndex++;
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % ENV_PARTICLE_CAP;
    const o = idx * 3;
    const a = i * 2.39996;
    const r = ((i * 37) % 10) / 10;
    this.positions[o] = x + Math.cos(a) * 0.16 * r;
    this.positions[o + 1] = Math.max(0.05, finite(y));
    this.positions[o + 2] = z + Math.sin(a) * 0.16 * r;
    const s = Math.max(0.1, finite(strength, 1));
    this.vel[o] = finite(vx) + Math.cos(a) * style.spread * r * s;
    this.vel[o + 1] = finite(vy) + style.up * (0.4 + r) * s;
    this.vel[o + 2] = finite(vz) + Math.sin(a) * style.spread * r * s;
    const shade = 0.82 + ((i * 53) % 10) / 10 * 0.3;
    this.base[o] = style.rgb[0] * shade;
    this.base[o + 1] = style.rgb[1] * shade;
    this.base[o + 2] = style.rgb[2] * shade;
    this.maxLife[idx] = style.life * (0.65 + r * 0.7);
    this.life[idx] = this.maxLife[idx];
    this.gravity[idx] = style.gravity;
    this.drag[idx] = style.drag;
  }

  burst(kind: EnvParticleKind, x: number, y: number, z: number,
    count: number, vx = 0, vy = 0, vz = 0, strength = 1): void {
    const n = Math.min(90, Math.max(0, Math.round(finite(count))));
    for (let i = 0; i < n; i++) this.spawn(kind, x, y, z, vx, vy, vz, strength);
  }

  update(dt: number, windX = 0, windZ = 0): void {
    const step = Math.min(0.1, Math.max(0, finite(dt)));
    let alive = 0;
    for (let i = 0; i < ENV_PARTICLE_CAP; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= step;
      const o = i * 3;
      if (this.life[i] <= 0) { this.positions[o + 1] = -999; continue; }
      alive++;
      const dragF = Math.max(0, 1 - this.drag[i] * step);
      this.vel[o] = this.vel[o] * dragF + windX * step * 0.55;
      this.vel[o + 2] = this.vel[o + 2] * dragF + windZ * step * 0.55;
      this.vel[o + 1] = this.vel[o + 1] * dragF + this.gravity[i] * step;
      this.positions[o] += this.vel[o] * step;
      this.positions[o + 1] += this.vel[o + 1] * step;
      this.positions[o + 2] += this.vel[o + 2] * step;
      if (this.positions[o + 1] < 0.04) {
        this.positions[o + 1] = 0.04;
        this.vel[o + 1] = Math.abs(this.vel[o + 1]) * 0.25;
      }
      const fade = Math.min(1, this.life[i] / (this.maxLife[i] * 0.55));
      this.colors[o] = this.base[o] * fade;
      this.colors[o + 1] = this.base[o + 1] * fade;
      this.colors[o + 2] = this.base[o + 2] * fade;
    }
    this.alive = alive;
  }

  clear(): void {
    this.life.fill(0);
    this.positions.fill(-999);
    this.alive = 0;
  }
}

// ------------------------------------------------------------------
// ROUND 138: dust devils in dry wind (MASTER REALISM PROMPT 5
// STREETS & GROUND). Audit: vehicle/foot dust, mud/puddle spray,
// tyre smoke, gust leaves and rain ripples already existed; the
// dry-season street whirlwind itself was absent. One rare, short-
// lived funnel rides the SAME pooled dust Points (zero new tris/
// calls): it only forms in dry daylight with light-moderate wind,
// feeds strongest on loose dirt/soil/sand/gravel (a dusty film on
// paved streets feeds weakly), wanders downwind with a meander,
// and dies in rain, wet ground, storm wind or night. Generic
// weather dressing only — no place/object invented, nobody harmed.
// ------------------------------------------------------------------

export interface DustDevilEnv {
  night: number; wet: number; rain: number;
  wind01: number; gust: number; storm: number;
}

const smooth138 = (a: number, b: number, v: number) => {
  const t = clamp01((finite(v) - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** How favourable the weather is for a dust devil, 0..1: dry
 *  daylight, no rain, light-to-moderate wind (calm air gives no
 *  shear, storm wind tears the column apart), gust-assisted. */
export function dustDevilStrength(env: DustDevilEnv): number {
  const day = 1 - smooth138(0.25, 0.75, env.night);
  const dry = 1 - smooth138(0.18, 0.45, env.wet);
  const noRain = 1 - smooth138(0.02, 0.12, env.rain);
  const windBand = smooth138(0.06, 0.28, env.wind01)
    * (1 - smooth138(0.72, 0.95, env.wind01));
  const gustBoost = 0.75 + 0.35 * clamp01(finite(env.gust, 1) - 0.6);
  const calm = 1 - smooth138(0.15, 0.5, env.storm);
  return clamp01(day * dry * noRain * windBand * gustBoost * calm);
}

/** Loose-dust feed by ground kind: bare Terai dirt/soil/sand feeds
 *  fully, gravel less, a dust film on paving weakly, wet/mud/water
 *  never. */
export function dustDevilFeed(ground: GroundKind): number {
  switch (ground) {
    case 'dirt': case 'soil': return 1;
    case 'sand': return 0.9;
    case 'gravel': return 0.65;
    case 'asphalt': return 0.45;
    case 'paving': return 0.35;
    case 'concrete': return 0.3;
    case 'grass': return 0.25;
    default: return 0; // mud / water
  }
}

export type DustDevilEmit = (
  x: number, y: number, z: number,
  vx: number, vy: number, vz: number, strength: number,
) => void;

/** One wandering dust devil at a time. Deterministic seeded
 *  placement/lifetime (no shared RNG stream); emission is handed
 *  to the caller so it lands in the existing EnvParticlePool. */
export class DustDevil {
  active = false;
  x = 0; z = 0;
  /** Current funnel strength 0..1 (envelope x weather x feed). */
  strength = 0;
  radius = 0; height = 0;
  private age = 0; private life = 0;
  private cooldown = 14; // first possible devil ~14 s into dry daylight
  private emitAcc = 0;
  private seed = 0;
  private spawnIndex = 0;
  private phase = 0;

  reset(): void {
    this.active = false; this.strength = 0;
    this.age = 0; this.cooldown = 14; this.emitAcc = 0;
  }

  private rand(shift: number): number {
    let h = (Math.imul(this.seed + 1, 0x9e3779b1)
      ^ Math.imul(shift + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
    return (((h ^ (h >>> 16)) >>> 0) % 1000) / 1000;
  }

  update(dt: number, env: DustDevilEnv,
    player: { x: number; z: number } | null,
    groundAt: (x: number, z: number) => { kind: GroundKind; height: number },
    emit: DustDevilEmit, wind: { x: number; z: number }): void {
    const step = Math.min(0.5, Math.max(0, finite(dt)));
    if (step <= 0 || !player) { this.strength = 0; return; }
    const favour = dustDevilStrength(env);
    if (!this.active) {
      this.strength = 0;
      if (favour < 0.25) return; // cooldown only runs in devil weather
      this.cooldown -= step * favour;
      if (this.cooldown > 0) return;
      // Try seeded spots on a ring around the player; the funnel
      // must stand on ground that can feed it.
      for (let k = 0; k < 8; k++) {
        const a = this.rand(k) * Math.PI * 2 + k * 0.785;
        const d = 20 + this.rand(20 + k) * 24;
        const cx = player.x + Math.cos(a) * d;
        const cz = player.z + Math.sin(a) * d;
        if (dustDevilFeed(groundAt(cx, cz).kind) < 0.25) continue;
        this.active = true;
        this.x = cx; this.z = cz;
        this.age = 0;
        this.life = 16 + this.rand(40) * 12;
        this.phase = this.rand(41) * Math.PI * 2;
        break;
      }
      if (!this.active) { this.cooldown = 6; this.seed++; }
      return;
    }
    this.age += step;
    const t = this.age / this.life;
    const dist = Math.hypot(this.x - player.x, this.z - player.z);
    if (t >= 1 || favour < 0.08 || dist > 95) {
      this.active = false; this.strength = 0;
      this.seed++;
      this.cooldown = 45 + this.rand(50) * 55; // rare: ~1 a minute at most
      return;
    }
    // Grow, hold, decay; wander downwind with a slow meander.
    const envelope = Math.sin(Math.PI * Math.min(1, t)) ** 0.7;
    const ground = groundAt(this.x, this.z);
    const feed = dustDevilFeed(ground.kind);
    this.strength = clamp01(favour * envelope * (0.35 + 0.65 * feed));
    this.radius = (0.8 + 1.5 * envelope) * (0.7 + 0.5 * feed);
    this.height = (6 + 5.5 * envelope) * (0.7 + 0.5 * feed);
    const meander = this.phase + this.age * 0.35;
    this.x += (finite(wind.x) * 0.32 + Math.cos(meander) * 0.55) * step;
    this.z += (finite(wind.z) * 0.32 + Math.sin(meander) * 0.55) * step;
    if (this.strength < 0.04) return;
    this.emitAcc += 58 * this.strength * step;
    while (this.emitAcc >= 1) {
      this.emitAcc -= 1;
      const i = this.spawnIndex++;
      const frac = ((i * 37) % 100) / 100;
      const hFrac = frac ** 1.6; // base-heavy column
      const a = i * 2.39996 + this.age * 2.2;
      const rAt = this.radius * (0.5 + 0.8 * hFrac); // funnel widens upward
      const spin = (3.2 + 4.2 * this.strength) * (1 - hFrac * 0.35);
      emit(
        this.x + Math.cos(a) * rAt,
        ground.height + 0.15 + hFrac * this.height,
        this.z + Math.sin(a) * rAt,
        -Math.sin(a) * spin - Math.cos(a) * 0.4,
        1.5 + 2.8 * this.strength * (1 - hFrac * 0.5),
        Math.cos(a) * spin - Math.sin(a) * 0.4,
        0.55 + 0.7 * this.strength,
      );
    }
  }
}

// ------------------------------------------------------------------
// Destructible props
// ------------------------------------------------------------------

export type DestructibleKind =
  | 'crate' | 'pot' | 'cone' | 'bollard' | 'signPole' | 'barrier'
  | 'awning' | 'fence' | 'haystack' | 'bush'
  | 'building' | 'temple' | 'heritage' | 'handPump' | 'tree';

export type DestructibleMode = 'topple' | 'shatter' | 'bend' | 'collapse' | 'shake' | 'protected';

export interface DestructibleSpec {
  mode: DestructibleMode;
  /** Closing speed (m/s) that bends/shakes it. */
  bendSpeed: number;
  /** Closing speed that topples/breaks it (Infinity = never). */
  breakSpeed: number;
  /** Seconds until it is set right / replaced. */
  respawnS: number;
  /** Police heat when the damage is witnessed. */
  heat: number;
  label: string;
}

export const DESTRUCTIBLES: Record<DestructibleKind, DestructibleSpec> = {
  crate: { mode: 'topple', bendSpeed: 1.2, breakSpeed: 2.5, respawnS: 150, heat: 12, label: 'crate' },
  pot: { mode: 'shatter', bendSpeed: 0.8, breakSpeed: 1.4, respawnS: 240, heat: 10, label: 'clay pot' },
  cone: { mode: 'topple', bendSpeed: 0.7, breakSpeed: 1.5, respawnS: 90, heat: 6, label: 'traffic cone' },
  bollard: { mode: 'bend', bendSpeed: 3, breakSpeed: 6, respawnS: 300, heat: 14, label: 'bollard' },
  signPole: { mode: 'bend', bendSpeed: 4, breakSpeed: 7, respawnS: 300, heat: 16, label: 'sign pole' },
  barrier: { mode: 'topple', bendSpeed: 2, breakSpeed: 4, respawnS: 180, heat: 12, label: 'barrier' },
  awning: { mode: 'collapse', bendSpeed: 2.5, breakSpeed: 5, respawnS: 300, heat: 18, label: 'market stall awning' },
  fence: { mode: 'collapse', bendSpeed: 2, breakSpeed: 4.5, respawnS: 300, heat: 14, label: 'fence' },
  haystack: { mode: 'collapse', bendSpeed: 2, breakSpeed: 4, respawnS: 420, heat: 10, label: 'haystack' },
  bush: { mode: 'shake', bendSpeed: 0.6, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'bush' },
  // Never destructible: buildings, temples, heritage, hand pumps
  // (kept by standing rule) and tree trunks (canopy only shakes).
  building: { mode: 'protected', bendSpeed: Infinity, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'building' },
  temple: { mode: 'protected', bendSpeed: Infinity, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'temple' },
  heritage: { mode: 'protected', bendSpeed: Infinity, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'heritage structure' },
  handPump: { mode: 'protected', bendSpeed: Infinity, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'hand pump' },
  tree: { mode: 'shake', bendSpeed: 1.5, breakSpeed: Infinity, respawnS: 0, heat: 0, label: 'tree' },
};

export type DestructibleStateName = 'intact' | 'bent' | 'toppled' | 'broken' | 'shaken';

export interface HitOutcome {
  changed: boolean;
  state: DestructibleStateName;
  /** Heat to add — only when somebody saw it happen. */
  heat: number;
  leaves: number;
  debris: number;
  notice: string;
}

/**
 * One prop's damage state with simple impulse/tumble physics
 * (slide + tip + bounce + settle — no ragdoll, no Chaos claim).
 * Broken pots stay broken until respawn; everything resets on
 * save load via `reset()`.
 */
export class DestructibleState {
  state: DestructibleStateName = 'intact';
  /** Offset from the home spot while tumbling/settled. */
  dx = 0; dz = 0; dy = 0;
  tilt = 0; // radians from upright
  shake = 0; // 0..1 canopy/bush shake envelope
  respawnIn = 0;
  private vx = 0; private vz = 0; private vy = 0;
  private tiltVel = 0;
  private fallDir = 0;

  constructor(readonly kind: DestructibleKind) {}

  get spec(): DestructibleSpec { return DESTRUCTIBLES[this.kind]; }
  get down(): boolean { return this.state === 'toppled' || this.state === 'broken'; }

  hit(speed: number, dirX: number, dirZ: number, witnessed: boolean): HitOutcome {
    const spec = this.spec;
    const v = Math.abs(finite(speed));
    const none: HitOutcome = { changed: false, state: this.state, heat: 0, leaves: 0, debris: 0, notice: '' };
    if (spec.mode === 'protected' || this.down) return none;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len, nz = dirZ / len;
    if (spec.mode === 'shake') {
      if (v < spec.bendSpeed) return none;
      this.state = 'shaken';
      this.shake = Math.min(1, 0.35 + v * 0.12);
      return {
        changed: true, state: this.state, heat: 0,
        leaves: Math.round(6 + this.shake * 22), debris: 0, notice: '',
      };
    }
    if (v >= spec.breakSpeed) {
      this.state = spec.mode === 'shatter' ? 'broken' : 'toppled';
      this.respawnIn = spec.respawnS;
      this.fallDir = Math.atan2(nx, nz);
      const kick = Math.min(3.2, v * 0.32);
      this.vx = nx * kick; this.vz = nz * kick;
      this.vy = spec.mode === 'shatter' ? 0.6 : 1.1;
      this.tiltVel = 2.6 + Math.min(2.4, v * 0.22);
      return {
        changed: true, state: this.state,
        heat: witnessed ? spec.heat : 0,
        leaves: 0,
        debris: spec.mode === 'shatter' ? 26 : 14,
        notice: spec.mode === 'shatter'
          ? `You smashed a ${spec.label}.`
          : `You knocked over a ${spec.label}.`,
      };
    }
    if (v >= spec.bendSpeed && this.state === 'intact') {
      this.state = 'bent';
      this.respawnIn = Math.min(120, spec.respawnS);
      this.fallDir = Math.atan2(nx, nz);
      this.tilt = spec.mode === 'bend' ? 0.28 : 0.16;
      this.dx = nx * 0.14; this.dz = nz * 0.14;
      return {
        changed: true, state: this.state,
        heat: witnessed ? Math.round(spec.heat * 0.5) : 0,
        leaves: 0, debris: 4,
        notice: `You bent a ${spec.label}.`,
      };
    }
    return none;
  }

  /** Advance tumble/shake/respawn. Returns true on the frame the
   *  prop is set right again (caller re-syncs its matrix). */
  update(dt: number): boolean {
    const step = Math.min(0.1, Math.max(0, finite(dt)));
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - step * 0.55);
      if (this.shake === 0 && this.state === 'shaken') this.state = 'intact';
    }
    if (this.down) {
      // Slide with friction, tip to rest, small bounce.
      const friction = Math.max(0, 1 - step * 2.6);
      this.vx *= friction; this.vz *= friction;
      this.dx += this.vx * step; this.dz += this.vz * step;
      this.vy -= 9.8 * step;
      this.dy += this.vy * step;
      if (this.dy <= 0) { this.dy = 0; this.vy = Math.abs(this.vy) > 1.2 ? -this.vy * 0.3 : 0; }
      const rest = this.state === 'broken' ? 1.35 : 1.5;
      this.tiltVel += (rest - this.tilt) * step * 9 - this.tiltVel * step * 3.2;
      this.tilt = Math.min(rest + 0.12, this.tilt + this.tiltVel * step);
    }
    if (this.respawnIn > 0) {
      this.respawnIn -= step;
      if (this.respawnIn <= 0) { this.reset(); return true; }
    }
    return false;
  }

  /** Fall direction (radians) for the renderer's tilt axis. */
  get fallYaw(): number { return this.fallDir; }

  reset(): void {
    this.state = 'intact';
    this.dx = 0; this.dz = 0; this.dy = 0;
    this.tilt = 0; this.shake = 0; this.respawnIn = 0;
    this.vx = 0; this.vz = 0; this.vy = 0; this.tiltVel = 0;
  }
}

// ------------------------------------------------------------------
// Vegetation wind (pure mirror of the shader gust model)
// ------------------------------------------------------------------

/** Travelling gust wave: phase from world position so gusts sweep
 *  across fields/canopies instead of pulsing in lockstep. */
export function gustWave(x: number, z: number, timeS: number, wind01: number): number {
  const phase = x * 0.055 + z * 0.038 - finite(timeS) * (0.55 + clamp01(wind01) * 1.5);
  return 0.62 + 0.38 * Math.sin(phase) * Math.sin(phase * 0.37 + 1.3);
}

export type VegKind = 'grass' | 'crop' | 'shrub' | 'canopy';

/** Sway amplitude in metres by vegetation kind and weather. The
 *  shader patches (patchCrownSway / patchCloseUpSurface) use the
 *  same curve via the shared uWind uniform; storm leans hardest. */
export function swayAmplitude(kind: VegKind, wind01: number, gust: number, storm01 = 0): number {
  const base = kind === 'canopy' ? 0.07 : kind === 'shrub' ? 0.035 : kind === 'crop' ? 0.055 : 0.03;
  const w = clamp01(wind01);
  return base * (0.7 + 2 * Math.min(1.15, w * Math.max(0.4, finite(gust, 1))))
    * (1 + clamp01(storm01) * 0.7);
}

/** Falling leaves per second around the player in gusts. */
export function leafFallRate(wind01: number, gust: number): number {
  const eff = clamp01(wind01) * Math.max(0, finite(gust, 1));
  return eff < 0.32 ? 0 : Math.min(26, (eff - 0.32) * 42);
}

// ------------------------------------------------------------------
// Pooled renderer
// ------------------------------------------------------------------

const MUD_RGB = new THREE.Color('#4a3826');
const WET_PRINT_RGB = new THREE.Color('#5d6a72');
const SKID_RGB = new THREE.Color('#1c1a18');
const TRACK_RGB = new THREE.Color('#4f3d29');
const PRINT_FADE_RGB = new THREE.Color('#8a7a63');
const TIRE_FADE_RGB = new THREE.Color('#7d7468');

/**
 * Four pooled draws, all hidden while their pool is empty.
 * Decal fade is baked into instance colour (dark decal over
 * lighter ground reads as alpha); geometry is unit-sized and
 * scaled per instance.
 */
export class EnvFx {
  readonly group = new THREE.Group();
  private prints: THREE.InstancedMesh;
  private tires: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh;
  private points: THREE.Points;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor() {
    this.group.name = 'round83-env-fx';
    const decalMat = () => new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.85, depthWrite: false,
    });
    this.prints = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2), decalMat(), FOOTPRINT_CAP);
    this.prints.name = 'env-footprints';
    this.tires = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), decalMat(), TIRE_CAP);
    this.tires.name = 'env-tire-marks';
    this.rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.82, 1, 18).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
      RIPPLE_CAP);
    this.rings.name = 'env-rain-ripples';
    for (const mesh of [this.prints, this.tires, this.rings]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.count = 0;
      mesh.visible = false;
      this.group.add(mesh);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ENV_PARTICLE_CAP * 3).fill(-999), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ENV_PARTICLE_CAP * 3), 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.34, vertexColors: true, transparent: true, opacity: 0.72,
      depthWrite: false, sizeAttenuation: true,
      map: softParticleTexture(),
    }));
    this.points.name = 'env-particles';
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.group.add(this.points);
  }

  sync(pool: {
    footprints: FootprintPool; tires: TireMarkPool;
    ripples: RipplePool; particles: EnvParticlePool;
  }): void {
    // Footprints: ellipse ~0.11 × 0.27 m, toe forward.
    let n = 0;
    for (const p of pool.footprints.prints) {
      if (!p.alive) continue;
      const a = pool.footprints.alphaOf(p);
      if (a <= 0.01) continue;
      this.e.set(0, p.yaw, 0); this.q.setFromEuler(this.e);
      this.v.set(p.x, p.y + 0.025, p.z);
      this.s.set(0.13 + p.depth * 0.05, 1, 0.3 + p.depth * 0.06);
      this.m.compose(this.v, this.q, this.s);
      this.prints.setMatrixAt(n, this.m);
      this.c.copy(p.wetPrint ? WET_PRINT_RGB : MUD_RGB).lerp(PRINT_FADE_RGB, 1 - a);
      this.prints.setColorAt(n, this.c);
      n++;
    }
    this.prints.count = n;
    this.prints.visible = n > 0;
    if (n > 0) {
      this.prints.instanceMatrix.needsUpdate = true;
      if (this.prints.instanceColor) this.prints.instanceColor.needsUpdate = true;
    }
    // Tire segments: unit plane stretched along the segment.
    n = 0;
    for (const seg of pool.tires.segments) {
      if (!seg.alive) continue;
      const a = pool.tires.alphaOf(seg);
      if (a <= 0.01) continue;
      const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      this.e.set(0, Math.atan2(dx, dz), 0); this.q.setFromEuler(this.e);
      this.v.set((seg.x1 + seg.x2) / 2, seg.y + 0.02, (seg.z1 + seg.z2) / 2);
      this.s.set(seg.width, 1, len + seg.width * 0.6);
      this.m.compose(this.v, this.q, this.s);
      this.tires.setMatrixAt(n, this.m);
      this.c.copy(seg.track ? TRACK_RGB : SKID_RGB).lerp(TIRE_FADE_RGB, 1 - a);
      this.tires.setColorAt(n, this.c);
      n++;
    }
    this.tires.count = n;
    this.tires.visible = n > 0;
    if (n > 0) {
      this.tires.instanceMatrix.needsUpdate = true;
      if (this.tires.instanceColor) this.tires.instanceColor.needsUpdate = true;
    }
    // Rain ripples.
    n = 0;
    for (const ring of pool.ripples.rings) {
      if (!ring.alive) continue;
      const r = pool.ripples.radiusOf(ring);
      this.q.identity();
      this.v.set(ring.x, ring.y + 0.03, ring.z);
      this.s.set(r, 1, r);
      this.m.compose(this.v, this.q, this.s);
      this.rings.setMatrixAt(n, this.m);
      const a = pool.ripples.alphaOf(ring);
      this.c.setRGB(0.75 * a + 0.25, 0.85 * a + 0.25, 0.92 * a + 0.25);
      this.rings.setColorAt(n, this.c);
      n++;
    }
    this.rings.count = n;
    this.rings.visible = n > 0;
    if (n > 0) {
      this.rings.instanceMatrix.needsUpdate = true;
      if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    }
    // Particles share the pool's arrays.
    const pos = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.points.geometry.getAttribute('color') as THREE.BufferAttribute;
    (pos.array as Float32Array).set(pool.particles.positions);
    (col.array as Float32Array).set(pool.particles.colors);
    this.points.visible = pool.particles.alive > 0;
    if (this.points.visible) { pos.needsUpdate = true; col.needsUpdate = true; }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | undefined;
      if (mat) mat.dispose();
    });
  }
}
