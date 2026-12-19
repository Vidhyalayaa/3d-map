/**
 * ROUND 102 — real ride feel (pure helpers, no rendering).
 *
 * Audit first: the physics cores already existed and were good —
 * helicopter spool/ground-effect/translational-lift/VRS/
 * autorotation/wind/turbulence, aircraft spool/stall/flap/gear
 * drag, per-kind drive profiles + surface/wet grip, gearbox shift
 * dip, suspension travel, exhaust, layered audio. What was
 * missing was the *feel layer* between input and those cores:
 * everything answered a touch too robotically (first-order damp
 * everywhere, no overshoot, no pendulum, no wheelspin/drift/ABS
 * state, no stall buffet, no speed FOV/shake coupling, no
 * per-kind steering weight / shift jerk / suspension bounce).
 *
 * This module owns that layer as pure, finite-safe functions so
 * it can be guard-tested without a scene. Physics classes and
 * Explore wire it in; nothing here invents a vehicle or place:
 * kinds are exactly the existing drive kinds plus the existing
 * traffic/station variants (coach/minibus/van/microvan/bicycle)
 * mapped onto the same feel table. People are never harmed by
 * any of this — it is camera/body/sound feel only.
 *
 * Hostile-input rule (prior rounds): every public function
 * sanitises NaN/Infinity/out-of-range to a bounded finite result.
 */

import type { DriveKind, DriveSurface } from './vehicleDrive';

const fin = (v: number, fallback = 0): number =>
  (Number.isFinite(v) ? v : fallback);
export const clamp01 = (v: number): number =>
  Math.min(1, Math.max(0, fin(v)));
export const clampRange = (v: number, lo: number, hi: number): number =>
  // R107: NaN fell back to lo = full-lock steering/lean. Neutral 0.
  Math.min(hi, Math.max(lo, fin(v, Math.min(hi, Math.max(lo, 0)))));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/** First-order lag step (exponential approach). dt<=0/hostile = no move. */
export function lagStep(current: number, target: number, rate: number, dt: number): number {
  const c = fin(current), t = fin(target, c);
  const r = clampRange(rate, 0, 60), h = clampRange(dt, 0, 0.25);
  if (h === 0 || r === 0) return c;
  return c + (t - c) * (1 - Math.exp(-r * h));
}

export interface SpringState { x: number; v: number }
export const freshSpring = (x = 0): SpringState => ({ x: fin(x), v: 0 });

/**
 * Second-order spring step (semi-implicit Euler, substepped so a
 * long frame cannot explode it). zeta<1 overshoots and settles —
 * that overshoot is the difference between a body on springs and
 * a value being damped. Bounded output, finite-safe.
 */
export function springStep(
  s: SpringState, target: number, omega: number, zeta: number, dt: number,
): SpringState {
  const t = clampRange(target, -10, 10);
  const w = clampRange(omega, 0.1, 40);
  const z = clampRange(zeta, 0.05, 2);
  let h = clampRange(dt, 0, 0.25);
  let x = clampRange(s?.x, -10, 10), v = clampRange(s?.v, -50, 50);
  while (h > 0) {
    const step = Math.min(h, 1 / 240);
    const a = w * w * (t - x) - 2 * z * w * v;
    v = clampRange(v + a * step, -50, 50);
    x = clampRange(x + v * step, -10, 10);
    h -= step;
  }
  return { x, v };
}

// ---------- Per-kind feel table (existing kinds only) ----------

export type FeelKind = DriveKind
  | 'coach' | 'minibus' | 'van' | 'microvan' | 'bicycle';

export interface FeelProfile {
  /** Throttle/drive lag rate 1/s (heavy = slower answer). */
  driveLag: number;
  /** Steering answer rate 1/s at parking speed. */
  steerRate: number;
  /** Steering weight 0..1 (how heavy the wheel feels at speed). */
  steerWeight: number;
  /** Body roll/pitch spring omega (rad/s) + damping ratio. */
  bodyOmega: number;
  bodyZeta: number;
  /** Suspension bounce amplitude scale (m at full thump). */
  bounceM: number;
  /** Shift jerk scale (accel dip depth 0..1 of drive). */
  shiftJerk: number;
  /** Wheelspin tendency 0..1 (light + torquey spins first). */
  spinTendency: number;
  /** Drift willingness 0..1 (handbrake / loose surface). */
  driftTendency: number;
  /** Brake dive scale (pitch rad at full braking). */
  brakeDive: number;
  /** Engine/road vibration scale 0..1. */
  vibration: number;
  /** Speed (m/s) where FOV widening saturates. */
  fovSpeed: number;
}

/**
 * Distinct weight/power/brake feel per existing kind. Mass/power/
 * brakes themselves stay in DRIVE_PROFILES/POWERTRAINS (audited,
 * already distinct); this table is how that mass *answers*.
 * coach/minibus/van/microvan are the existing station/traffic
 * variants of bus/car geometry — feel only, no new vehicle.
 */
export const FEEL_PROFILES: Record<FeelKind, FeelProfile> = {
  car:       { driveLag: 7,   steerRate: 9,   steerWeight: 0.45, bodyOmega: 7.5, bodyZeta: 0.55, bounceM: 0.035, shiftJerk: 0.35, spinTendency: 0.55, driftTendency: 0.6,  brakeDive: 0.035, vibration: 0.35, fovSpeed: 34 },
  suv:       { driveLag: 6,   steerRate: 8,   steerWeight: 0.6,  bodyOmega: 6.2, bodyZeta: 0.5,  bounceM: 0.05,  shiftJerk: 0.3,  spinTendency: 0.35, driftTendency: 0.4,  brakeDive: 0.045, vibration: 0.4,  fovSpeed: 32 },
  pickup:    { driveLag: 5.8, steerRate: 7.8, steerWeight: 0.62, bodyOmega: 6.8, bodyZeta: 0.48, bounceM: 0.055, shiftJerk: 0.38, spinTendency: 0.6,  driftTendency: 0.55, brakeDive: 0.05,  vibration: 0.5,  fovSpeed: 31 },
  emergency: { driveLag: 6.6, steerRate: 8.4, steerWeight: 0.55, bodyOmega: 6.6, bodyZeta: 0.58, bounceM: 0.045, shiftJerk: 0.28, spinTendency: 0.4,  driftTendency: 0.45, brakeDive: 0.04,  vibration: 0.42, fovSpeed: 34 },
  moto:      { driveLag: 9,   steerRate: 11,  steerWeight: 0.3,  bodyOmega: 9,   bodyZeta: 0.6,  bounceM: 0.04,  shiftJerk: 0.5,  spinTendency: 0.7,  driftTendency: 0.65, brakeDive: 0.06,  vibration: 0.8,  fovSpeed: 30 },
  tempu:     { driveLag: 5.2, steerRate: 8.5, steerWeight: 0.5,  bodyOmega: 8.5, bodyZeta: 0.42, bounceM: 0.06,  shiftJerk: 0.55, spinTendency: 0.45, driftTendency: 0.35, brakeDive: 0.055, vibration: 0.9,  fovSpeed: 18 },
  bus:       { driveLag: 3.4, steerRate: 5,   steerWeight: 0.9,  bodyOmega: 4.2, bodyZeta: 0.45, bounceM: 0.07,  shiftJerk: 0.45, spinTendency: 0.15, driftTendency: 0.12, brakeDive: 0.03,  vibration: 0.55, fovSpeed: 24 },
  truck:     { driveLag: 3.6, steerRate: 5.2, steerWeight: 0.92, bodyOmega: 4.6, bodyZeta: 0.44, bounceM: 0.075, shiftJerk: 0.5,  spinTendency: 0.25, driftTendency: 0.15, brakeDive: 0.035, vibration: 0.65, fovSpeed: 25 },
  coach:     { driveLag: 3.3, steerRate: 4.9, steerWeight: 0.88, bodyOmega: 4.0, bodyZeta: 0.47, bounceM: 0.065, shiftJerk: 0.42, spinTendency: 0.14, driftTendency: 0.11, brakeDive: 0.028, vibration: 0.5,  fovSpeed: 24 },
  minibus:   { driveLag: 4.4, steerRate: 6.4, steerWeight: 0.72, bodyOmega: 5.2, bodyZeta: 0.46, bounceM: 0.06,  shiftJerk: 0.45, spinTendency: 0.3,  driftTendency: 0.25, brakeDive: 0.04,  vibration: 0.6,  fovSpeed: 24 },
  van:       { driveLag: 5,   steerRate: 7,   steerWeight: 0.65, bodyOmega: 5.8, bodyZeta: 0.47, bounceM: 0.055, shiftJerk: 0.4,  spinTendency: 0.4,  driftTendency: 0.3,  brakeDive: 0.045, vibration: 0.55, fovSpeed: 26 },
  microvan:  { driveLag: 5.6, steerRate: 8.2, steerWeight: 0.52, bodyOmega: 7,   bodyZeta: 0.44, bounceM: 0.05,  shiftJerk: 0.48, spinTendency: 0.5,  driftTendency: 0.4,  brakeDive: 0.05,  vibration: 0.7,  fovSpeed: 24 },
  bicycle:   { driveLag: 4,   steerRate: 10,  steerWeight: 0.15, bodyOmega: 6,   bodyZeta: 0.5,  bounceM: 0.02,  shiftJerk: 0,    spinTendency: 0.1,  driftTendency: 0.2,  brakeDive: 0.04,  vibration: 0.25, fovSpeed: 9 },
};

export const feelFor = (kind: FeelKind): FeelProfile =>
  (Object.hasOwn(FEEL_PROFILES, kind) ? FEEL_PROFILES[kind] : FEEL_PROFILES.car);

/** Surface roughness 0..1 (shake/thump/dust source). */
export const SURFACE_ROUGHNESS: Record<DriveSurface, number> = {
  asphalt: 0.12, concrete: 0.2, paving: 0.45, dirt: 0.7,
  gravel: 0.85, sand: 0.55, grass: 0.6, offroad: 0.9,
};
export const surfaceRoughness = (s: DriveSurface): number =>
  (Object.hasOwn(SURFACE_ROUGHNESS, s) ? SURFACE_ROUGHNESS[s] : 0.5);

/** Weather grip multiplier on top of surface grip: rain/wet cuts
 *  grip, standing water cuts more; dry = exactly 1 (legacy). */
export function weatherGrip(wet: number, rain = 0): number {
  const w = clamp01(wet), r = clamp01(rain);
  return clampRange(1 - w * 0.32 - r * 0.12, 0.45, 1);
}

// ---------- Ground vehicle feel ----------

/** Engine torque curve shape 0..1 of peak vs rpm fraction:
 *  weak at idle, fat midrange, tapering to redline. Diesel
 *  (bus/truck/SUV) peaks earlier and flatter than petrol. */
export function torqueCurve(kind: FeelKind, rpm01: number): number {
  const r = clamp01(rpm01);
  const diesel = kind === 'bus' || kind === 'truck' || kind === 'coach'
    || kind === 'suv' || kind === 'pickup' || kind === 'emergency'
    || kind === 'minibus' || kind === 'van';
  const peak = diesel ? 0.42 : 0.62;
  const width = diesel ? 0.55 : 0.42;
  const bell = Math.exp(-((r - peak) ** 2) / (2 * width * width));
  return clamp01(0.35 + 0.65 * bell) * (r < 0.04 ? r / 0.04 * 0.5 + 0.5 : 1);
}

/** Shift jerk: drive multiplier dip right after a shift, deeper
 *  and longer on heavy/manual-feel kinds, recovering smoothly.
 *  sinceShift<0/hostile = no dip. Returns 0.55..1. */
export function shiftJerkMul(kind: FeelKind, sinceShift: number, dir: 'up' | 'down' | null): number {
  if (!dir || !Number.isFinite(sinceShift) || sinceShift < 0) return 1;
  const depth = feelFor(kind).shiftJerk * (dir === 'down' ? 0.7 : 1);
  const recover = kind === 'bus' || kind === 'truck' || kind === 'coach' ? 0.55 : 0.32;
  if (sinceShift > recover) return 1;
  // Dip fast, recover slow (clutch bite then torque returns).
  const t = sinceShift / recover;
  const dip = Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - t) ** 1.5;
  return clampRange(1 - depth * dip, 0.5, 1);
}

/** Wheelspin 0..1: full throttle, low speed, low grip spins.
 *  Wet/loose surfaces spin far earlier. */
export function wheelspin(
  kind: FeelKind, throttle: number, speedMs: number, grip01: number, wet = 0,
): number {
  const th = clamp01(throttle);
  const sp = Math.abs(fin(speedMs));
  const grip = clampRange(grip01, 0.05, 1.2);
  const demand = th * feelFor(kind).spinTendency * 1.6;
  const capacity = grip * weatherGrip(wet) * (0.55 + Math.min(1, sp / 9) * 0.9);
  return clamp01((demand - capacity) * 1.8) * (sp < 14 ? 1 : Math.max(0, 1 - (sp - 14) / 10));
}

/** Drift amount 0..1 from slip angle + handbrake + surface. */
export function driftAmount(
  kind: FeelKind, slipRad: number, handbrake: boolean, speedMs: number,
): number {
  const slip = Math.abs(fin(slipRad));
  const sp = Math.abs(fin(speedMs));
  if (sp < 3) return 0;
  const base = clamp01((slip - 0.06) / 0.34);
  return clamp01(base * (0.55 + feelFor(kind).driftTendency * 0.7)
    + (handbrake && sp > 5 ? 0.25 * feelFor(kind).driftTendency : 0));
}

/** Counter-steer recovery 0..1: steering against the slip
 *  catches the slide (extra lateral grip); steering into it
 *  does nothing. Signs: slip>0 = sliding right, steer<0 = left. */
export function counterSteerRecovery(slipRad: number, steer: number): number {
  const slip = fin(slipRad), st = clampRange(steer, -1, 1);
  if (Math.abs(slip) < 0.05 || st === 0) return 0;
  return slip * st < 0 ? clamp01(Math.abs(st) * Math.abs(slip) * 2.4) : 0;
}

/** Handbrake slide grip factor: rear locks, lateral grip falls
 *  progressively with speed instead of a binary switch. */
export function handbrakeGripMul(handbrake: boolean, speedMs: number, kind: FeelKind): number {
  if (!handbrake) return 1;
  const sp = Math.abs(fin(speedMs));
  const slide = smooth((sp - 2) / 10) * (0.35 + feelFor(kind).driftTendency * 0.55);
  return clampRange(1 - slide, 0.18, 1);
}

/** ABS judder 0..1 + brake multiplier: hard braking near the
 *  grip limit pulses instead of locking; dry gentle braking is
 *  untouched (mul exactly 1, judder 0). */
export function absJudder(
  braking01: number, grip01: number, speedMs: number, timeS: number,
): { judder: number; brakeMul: number } {
  const b = clamp01(braking01), grip = clampRange(grip01, 0.05, 1.2);
  const sp = Math.abs(fin(speedMs));
  const nearLimit = clamp01((b - grip * 0.72) / 0.35) * clamp01(sp / 6);
  if (nearLimit <= 0) return { judder: 0, brakeMul: 1 };
  const pulse = 0.5 + 0.5 * Math.sin(fin(timeS) * 2 * Math.PI * 11);
  return {
    judder: clamp01(nearLimit * (0.45 + pulse * 0.55)),
    brakeMul: clampRange(1 - nearLimit * 0.1 * pulse, 0.82, 1),
  };
}

/** Steering weight 0..1: light parking, heavy at speed, heaviest
 *  on bus/truck; also slows the steering answer (rate mul). */
export function steeringWeight(kind: FeelKind, speedMs: number): { weight: number; rateMul: number } {
  const sp = Math.abs(fin(speedMs));
  const w = feelFor(kind).steerWeight * smooth(sp / 22);
  return { weight: clamp01(w), rateMul: clampRange(1 - w * 0.45, 0.5, 1) };
}

/** Tyre screech 0..1: dry slip screams, wet/loose surfaces
 *  spray/scrabble instead (screech fades, see dustSpraySmoke). */
export function tyreScreech(
  slipRad: number, speedMs: number, surface: DriveSurface, wet = 0, spin = 0,
): number {
  const sp = Math.abs(fin(speedMs));
  if (sp < 4) return clamp01(spin) * 0.5 * (1 - clamp01(wet));
  const slipPart = clamp01((Math.abs(fin(slipRad)) - 0.09) / 0.3);
  const surfaceMul = surface === 'asphalt' || surface === 'concrete' ? 1
    : surface === 'paving' ? 0.55 : 0.12;
  return clamp01(Math.max(slipPart, clamp01(spin) * 0.8)
    * surfaceMul * (1 - clamp01(wet) * 0.8) * clamp01(sp / 12));
}

/** Pothole/kerb thump: heave impulse (m) + shake 0..1 from a
 *  deterministic road-feature depth at speed. Soft kinds soak
 *  it; tempu/bicycle feel every stone. */
export function potholeThump(
  kind: FeelKind, speedMs: number, depthM: number,
): { heaveM: number; shake: number; thumpGain: number } {
  const sp = Math.abs(fin(speedMs));
  const depth = clampRange(depthM, 0, 0.3);
  const energy = clamp01(sp / 16) * clamp01(depth / 0.09);
  const soak = kind === 'bus' || kind === 'coach' || kind === 'suv' ? 0.55
    : kind === 'tempu' || kind === 'bicycle' ? 1.25 : 1;
  return {
    heaveM: energy === 0 ? 0 : clampRange(-depth * energy * soak, -0.12, 0),
    shake: clamp01(energy * soak),
    thumpGain: clamp01(energy * (0.4 + feelFor(kind).vibration * 0.6)),
  };
}

/** Deterministic road roughness height (m) along travel: layered
 *  sines of distance, no RNG stream, amplitude by surface. Used
 *  for suspension bounce/shake so the same road feels the same. */
export function roadBumpM(distanceM: number, surface: DriveSurface, speedMs: number): number {
  const d = fin(distanceM);
  const amp = surfaceRoughness(surface) * 0.028 * clamp01(Math.abs(fin(speedMs)) / 8);
  if (amp === 0) return 0;
  return clampRange(
    amp * (Math.sin(d * 1.7) * 0.6 + Math.sin(d * 4.3 + 1.7) * 0.3 + Math.sin(d * 11.1 + 0.6) * 0.18),
    -0.06, 0.06);
}

/** ROUND 128: player speed-breaker feel. Audit: breakers are
 * placed geometry and NPCs ease down + lift over them (R124),
 * but the player vehicle drove straight through flat — only
 * generic road noise. Now the front/rear axles sample the real
 * placed breaker profile (0.12 m tall, 0.55 m deep stripes):
 * body lift is the axle average (suspension soaks a per-kind
 * share, more at speed when it cannot follow), pitch is the
 * axle height difference over the wheelbase (nose up climbing,
 * nose down dropping off), and shake grows with crossing
 * speed so taking one fast thumps instead of floating. Pure +
 * hostile-safe; spots are streetDetails.breakerSpots. */
export interface BreakerSpotLike { x: number; z: number; yaw: number; halfWidth: number }
export const BREAKER_HEIGHT_M = 0.12;
const BREAKER_SOAK: Record<string, number> = {
  moto: 0.8, bicycle: 0.85, tempu: 0.75, car: 0.55, suv: 0.5,
  pickup: 0.55, emergency: 0.5, van: 0.5, microvan: 0.55,
  minibus: 0.45, bus: 0.4, coach: 0.4, truck: 0.42,
};
function breakerProfileAt(spots: readonly BreakerSpotLike[], x: number, z: number): number {
  let best = 0;
  for (const sp of spots) {
    if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.z)
      || !Number.isFinite(sp.yaw) || !Number.isFinite(sp.halfWidth)) continue;
    const rx = x - sp.x, rz = z - sp.z;
    if (rx * rx + rz * rz > 16) continue; // >4 m away: no profile
    // Instance local axes after yaw about Y: +x across, +z depth.
    const across = rx * Math.cos(sp.yaw) - rz * Math.sin(sp.yaw);
    const along = rx * Math.sin(sp.yaw) + rz * Math.cos(sp.yaw);
    if (Math.abs(across) > Math.max(0.3, sp.halfWidth)) continue;
    const t = Math.abs(along) / 0.45; // 0.55 m stripe + tyre patch
    if (t >= 1) continue;
    const h = BREAKER_HEIGHT_M * (0.5 + 0.5 * Math.cos(Math.PI * t));
    if (h > best) best = h;
  }
  return best;
}
export function playerBreakerFeel(
  spots: readonly BreakerSpotLike[], xIn: number, zIn: number,
  yawIn: number, speedIn: number, kind: string, wheelbaseIn: number,
): { liftM: number; pitchRad: number; shake: number } {
  const zero = { liftM: 0, pitchRad: 0, shake: 0 };
  if (!Array.isArray(spots) || spots.length === 0) return zero;
  const x = fin(xIn, NaN), z = fin(zIn, NaN), yaw = fin(yawIn, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return zero;
  const speed = Math.abs(fin(speedIn));
  const wb = clampRange(wheelbaseIn, 0.8, 8);
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // vehicle forward
  const half = wb / 2;
  const front = breakerProfileAt(spots, x + fx * half, z + fz * half);
  const rear = breakerProfileAt(spots, x - fx * half, z - fz * half);
  if (front === 0 && rear === 0) return zero;
  const soak = BREAKER_SOAK[kind] ?? 0.55;
  const follow = 1 / (1 + speed / 22); // fast: suspension cannot follow
  const liftM = clampRange(((front + rear) / 2) * soak * follow, 0, BREAKER_HEIGHT_M);
  const pitchRad = clampRange(Math.atan2((front - rear) * soak * follow, wb), -0.09, 0.09);
  const shake = clamp01(Math.max(front, rear) / BREAKER_HEIGHT_M
    * clamp01(speed / 11) * (0.35 + 0.65 * soak));
  return { liftM, pitchRad, shake };
}

/** Brake dive / accel squat pitch target (rad, + = nose up). */
export function brakeDivePitch(kind: FeelKind, accelMs2: number): number {
  const a = clampRange(accelMs2, -14, 10);
  return clampRange(-a / 9.81 * feelFor(kind).brakeDive * 2.2, -0.09, 0.09);
}

/** Damage handling: steering pull (steer units) + vibration.
 *  Undamaged = exactly zero (legacy handling preserved). */
export function damageHandling(damage01: number, speedMs: number): { pull: number; vibration: number } {
  const d = clamp01(damage01);
  if (d <= 0.02) return { pull: 0, vibration: 0 };
  const sp = clamp01(Math.abs(fin(speedMs)) / 14);
  return {
    pull: clampRange(d * 0.22 * sp, 0, 0.25),
    vibration: clamp01(d * (0.25 + sp * 0.75)),
  };
}

/** Dust / spray / tyre smoke / exhaust by throttle+surface+wet. */
export function dustSpraySmoke(opts: {
  throttle: number; speedMs: number; surface: DriveSurface;
  wet?: number; slipRad?: number; spin?: number; drift?: number;
}): { dust: number; spray: number; smoke: number } {
  opts = opts ?? ({} as never); const sp = clamp01(Math.abs(fin(opts.speedMs)) / 16);
  const wet = clamp01(opts.wet ?? 0);
  const loose = surfaceRoughness(opts.surface);
  const slip = clamp01(Math.abs(fin(opts.slipRad ?? 0)) / 0.35);
  const spin = clamp01(opts.spin ?? 0), drift = clamp01(opts.drift ?? 0);
  const work = clamp01(Math.max(spin, drift, slip * 0.8, clamp01(opts.throttle) * sp * 0.5));
  return {
    dust: clamp01(work * loose * (1 - wet * 0.85) * (0.3 + sp * 0.7)),
    spray: clamp01(sp * wet * (0.35 + work * 0.65)),
    smoke: clamp01(Math.max(drift, spin * 0.85) * (1 - wet * 0.7)
      * (opts.surface === 'asphalt' || opts.surface === 'concrete' ? 1 : 0.25)),
  };
}

// ---------- Motorcycle / bicycle ----------

/** Moto lean target (rad) with counter-steer flick: to lean
 *  right you first steer left briefly. Returns lean + the
 *  transient counter-steer amount 0..1. */
export function motoLean(
  speedMs: number, steer: number, steerRate: number, wheelbase = 1.35,
): { lean: number; counterSteer: number } {
  const sp = Math.max(0, fin(speedMs));
  const st = clampRange(steer, -1, 1);
  const wb = clampRange(wheelbase, 0.8, 2.2);
  const latG = sp * sp / wb * Math.tan(st * 0.32) / 9.81;
  const lean = clampRange(Math.atan(latG), -0.58, 0.58) * smooth(sp / 4);
  const flick = clamp01(Math.abs(fin(steerRate)) * 0.6) * clamp01(sp / 8)
    * (Math.sign(fin(steerRate)) === Math.sign(st) && st !== 0 ? 1 : 0.3);
  return { lean, counterSteer: flick };
}

/** Wheelie amount 0..1 (pitch-up), controlled: hard throttle at
 *  low-mid speed lifts, speed/lean/brake bring it down. Capped
 *  well below loop-out; never a crash mechanic. */
export function wheelieAmount(
  throttle: number, accelMs2: number, speedMs: number, leanRad = 0, brake = false,
): number {
  if (brake) return 0;
  const th = clamp01(throttle), a = clampRange(accelMs2, -10, 12);
  const sp = Math.abs(fin(speedMs));
  const lift = clamp01((th * 0.65 + clamp01(a / 7) * 0.55 - 0.55) * 2.2);
  const speedFade = sp < 3 ? sp / 3 : Math.max(0, 1 - (sp - 13) / 12);
  const leanFade = Math.max(0, 1 - Math.abs(fin(leanRad)) / 0.45);
  return clamp01(lift * speedFade * leanFade) * 0.85;
}

/** Rear slide 0..1: throttle + lean on low grip steps the rear
 *  out; closing throttle recovers it. */
export function rearSlide(
  throttle: number, leanRad: number, grip01: number, wet = 0,
): number {
  const demand = clamp01(throttle) * (0.45 + clamp01(Math.abs(fin(leanRad)) / 0.5) * 0.75);
  const capacity = clampRange(grip01, 0.05, 1.2) * weatherGrip(wet);
  return clamp01((demand - capacity * 0.85) * 1.7);
}

/** Rider body shift (rad roll offset + lateral m): rider hangs
 *  inside the turn, more at speed; shifts back under braking. */
export function riderShift(
  leanRad: number, speedMs: number, braking01 = 0,
): { rollOffset: number; lateralM: number; forwardM: number } {
  const lean = clampRange(leanRad, -0.6, 0.6);
  const sp = clamp01(Math.abs(fin(speedMs)) / 16);
  return {
    rollOffset: clampRange(lean * 0.28 * (0.4 + sp * 0.6), -0.2, 0.2),
    lateralM: clampRange(-Math.sin(lean) * 0.22 * sp, -0.22, 0.22),
    forwardM: clampRange(clamp01(braking01) * 0.09, 0, 0.09),
  };
}

/** Bicycle pedal effort 0..1 + cadence rpm + coast decel.
 *  Effort rises with speed (aero), grade and headwind feel;
 *  coasting decays gently, never robotic-stop. */
export function bicyclePedal(
  speedMs: number, grade: number, pedalling: boolean,
): { effort: number; cadenceRpm: number; coastDecel: number } {
  const sp = Math.min(30, Math.max(0, fin(speedMs))); // R107 saturate before squaring
  const g = clampRange(grade, -0.35, 0.35);
  const effort = pedalling
    ? clamp01(0.18 + (sp / 9) ** 2 * 0.55 + Math.max(0, g) * 1.9)
    : 0;
  return {
    effort,
    cadenceRpm: pedalling ? clampRange(38 + sp * 9, 0, 115) : 0,
    coastDecel: clampRange(0.12 + sp * sp * 0.012 + g * 9.81 * 0.92, -2.5, 2.2),
  };
}

/** Bicycle low-speed wobble (rad): balance wobble fades with
 *  speed, grows when crawling/steering hard. Deterministic. */
export function bicycleWobble(speedMs: number, steer: number, timeS: number): number {
  const sp = Math.abs(fin(speedMs));
  const amp = 0.055 * Math.max(0, 1 - sp / 4.5) * (0.5 + Math.abs(clampRange(steer, -1, 1)) * 0.8);
  return clampRange(Math.sin(fin(timeS) * 7.3) * amp, -0.08, 0.08);
}

/** Bicycle bell: two-tone ring envelope 0..1 after a ring at t=0
 *  (pure; Explore/audio owns any actual cue). */
export function bellEnvelope(sinceRingS: number): number {
  if (!Number.isFinite(sinceRingS) || sinceRingS < 0 || sinceRingS > 1.6) return 0;
  return clamp01(Math.exp(-sinceRingS * 3.2)
    * (0.65 + 0.35 * Math.sin(sinceRingS * 2 * Math.PI * 9)));
}

// ---------- Helicopter feel ----------

/** Rotor wash strength 0..1: spool + collective near ground,
 *  fading with height; mid-spool on the ground already blows. */
export function rotorWash(rotor01: number, aglM: number, collective = 0): number {
  const rotor = clamp01(rotor01);
  const heightFade = clamp01(1 - Math.max(0, fin(aglM)) / 17);
  const bite = 0.55 + clamp01(Math.max(0, fin(collective))) * 0.45;
  return clamp01(smooth((rotor - 0.32) / 0.55) * heightFade * bite);
}

/** Spool shake 0..1: peaks mid-spool (blade engagement), settles
 *  at full RPM to a fine vibration floor. */
export function spoolShake(rotor01: number, damage01 = 0): number {
  const r = clamp01(rotor01);
  const midPeak = Math.exp(-((r - 0.45) ** 2) / (2 * 0.22 * 0.22));
  return r <= 0.01 ? 0 : clamp01(midPeak * 0.75 + r * 0.18 + clamp01(damage01) * r * 0.5);
}

/** Torque yaw bias (rad/s): raising collective yaws the nose
 *  against rotor torque unless pedal counters it. Small and
 *  bounded; zero at neutral collective (hover trim preserved). */
export function torqueYawBias(collective: number, rotor01: number, pedal: number): number {
  const col = clamp01(Math.max(0, fin(collective)));
  const counter = 1 - clamp01(Math.abs(clampRange(pedal, -1, 1)));
  const bias = clampRange(-0.045 * col * clamp01(rotor01) * counter, -0.05, 0.05);
  return bias === 0 ? 0 : bias;
}

/** Pendulum swing step: fuselage hangs under the disc and
 *  swings after cyclic changes, decaying. Excitation is the
 *  change in tilt target; returns swing angle to add visually. */
export function pendulumStep(
  s: SpringState, tiltTarget: number, dt: number,
): SpringState {
  // ~0.55 Hz pendulum, lightly damped: two visible swings.
  return springStep(s, clampRange(tiltTarget, -0.7, 0.7) * 0.16, 3.45, 0.16, dt);
}

/** Cockpit vibration 0..1 by RPM/load/damage/VRS/ETL shudder. */
export function heliVibration(opts: {
  rotor01: number; load01?: number; damage01?: number;
  vortexRing?: boolean; airspeedMs?: number; grounded?: boolean;
}): number {
  const rotor = clamp01(opts.rotor01);
  const load = clamp01(opts.load01 ?? 0);
  const etlShudder = Math.exp(-((Math.abs(fin(opts.airspeedMs ?? 0)) - 9) ** 2) / 18) * 0.22;
  return clamp01(
    spoolShake(rotor, opts.damage01 ?? 0) * 0.55
    + rotor * load * 0.3
    + (opts.vortexRing ? 0.45 : 0)
    + (opts.grounded ? 0 : etlShudder * rotor),
  );
}

/** Rotor load sound pitch multiplier: loaded rotor droops and
 *  bites (pitch down, chop deeper), unloaded spins freer. */
export function rotorLoadPitch(rotor01: number, load01: number): { pitchMul: number; chopDepth: number } {
  const rotor = clamp01(rotor01), load = clamp01(load01);
  return {
    pitchMul: clampRange(0.72 + rotor * 0.34 - load * 0.07, 0.6, 1.1),
    chopDepth: clamp01(0.25 + load * 0.55) * rotor,
  };
}

// ---------- Fixed-wing feel ----------

export type AircraftFeelKind = 'prop' | 'jet';

/** Throttle spool lag rate (1/s): jet spools far slower than
 *  prop, and slower still from idle (spool-up bite delay). */
export function spoolLagRate(kind: AircraftFeelKind, spool01: number, advancing: boolean): number {
  const base = kind === 'jet' ? 0.55 : 1.5;
  const idleBite = advancing && clamp01(spool01) < 0.25 ? 0.55 : 1;
  return base * idleBite;
}

/** Accel push 0..1 (seat-back feel) from longitudinal accel. */
export const accelPush = (accelMs2: number): number =>
  clamp01(clampRange(accelMs2, -8, 8) / 5.5);

/** Runway bump heave (m): deterministic joints/roughness on the
 *  dirt strip, growing with ground speed, gone at liftoff. */
export function runwayBumpM(distanceM: number, groundSpeedMs: number, airborne: boolean): number {
  if (airborne) return 0;
  const d = fin(distanceM), sp = Math.abs(fin(groundSpeedMs));
  const amp = 0.035 * clamp01(sp / 26) * (1 - clamp01((sp - 42) / 30) * 0.6);
  return clampRange(amp * (Math.sin(d * 0.9) * 0.55 + Math.sin(d * 2.7 + 1.2) * 0.35
    + Math.sin(d * 7.9) * 0.2), -0.06, 0.06);
}

/** Rotation/lift float 0..1: near Vr in ground effect the wing
 *  starts carrying weight and the airframe feels light. */
export function liftFloat(airspeedMs: number, rotationSpeedMs: number, aglM: number, wingspanM: number): number {
  const vr = Math.max(5, fin(rotationSpeedMs, 25));
  const speedPart = smooth((Math.abs(fin(airspeedMs)) / vr - 0.72) / 0.34);
  const gePart = clamp01(1 - Math.max(0, fin(aglM)) / Math.max(4, fin(wingspanM, 11)));
  return clamp01(speedPart * (0.45 + gePart * 0.55));
}

/** Stall buffet 0..1: warning shudder before the break, full
 *  buffet in the stall, scaled by airspeed (no buffet parked). */
export function stallBuffet(alphaRad: number, stalled: boolean, airspeedMs: number): number {
  const alpha = fin(alphaRad);
  const sp = clamp01(Math.abs(fin(airspeedMs)) / 18);
  const pre = clamp01((alpha - 0.19) / 0.08) * 0.55;
  return clamp01((stalled ? 1 : pre) * sp);
}

/** G camera offset (m, + = pressed down/back feel) + grey-out
 *  hint 0..1 at high positive G. Bounded, never sickness. */
export function gCamera(loadFactor: number): { offsetM: number; greyHint: number } {
  const g = clampRange(loadFactor, -1.5, 5);
  return {
    offsetM: clampRange((g - 1) * 0.045, -0.08, 0.16),
    greyHint: clamp01((g - 3.2) / 1.8),
  };
}

/** Control heaviness 0..1: surfaces stiffen with dynamic
 *  pressure; mushy near the stall. rateMul slows surface answer. */
export function controlHeaviness(airspeedMs: number, stallSpeedMs: number): { heaviness: number; rateMul: number } {
  const ratio = Math.abs(fin(airspeedMs)) / Math.max(8, fin(stallSpeedMs, 25));
  const heaviness = clamp01((ratio - 1.1) / 2.4);
  const mush = clamp01((1.15 - ratio) / 0.5) * 0.35;
  return { heaviness, rateMul: clampRange(1 - heaviness * 0.4 - mush, 0.45, 1) };
}

/** Flap/gear drag sound + rumble 0..1 while transiting/deployed
 *  at speed (airframe drag noise, gear thump handled by caller). */
export function flapGearDrag(flap01: number, gearTransit01: number, airspeedMs: number, gearMoving: boolean): number {
  const sp = clamp01(Math.abs(fin(airspeedMs)) / 55);
  return clamp01((clamp01(flap01) * 0.45 + clamp01(gearTransit01) * 0.4
    + (gearMoving ? 0.35 : 0)) * sp);
}

/** Landing bounce: firm arrival at speed rebounds a little,
 *  gentle/hard/crash do not bounce (hard = gear absorbs/collapse
 *  path in physics). Tyre smoke from touchdown spin-up. */
export function landingBounce(
  sinkMs: number, groundSpeedMs: number, kind: 'gentle' | 'firm' | 'hard' | 'crash',
): { bounceVy: number; tyreSmoke: number; gearThump: number } {
  const sink = Math.abs(Math.min(0, fin(sinkMs)));
  const sp = Math.abs(fin(groundSpeedMs));
  const smoke = clamp01(sp / 48) * clamp01(0.35 + sink / 3.4);
  if (kind !== 'firm' || sp < 16) {
    return { bounceVy: 0, tyreSmoke: smoke, gearThump: clamp01(sink / 4.5) };
  }
  return {
    bounceVy: clampRange((sink - 1.6) * 0.42, 0, 1.15),
    tyreSmoke: smoke,
    gearThump: clamp01(sink / 4),
  };
}

/** Brake/reverse feel on the roll: brake judder + reverse-thrust
 *  roar hint (jet) / prop wash reversal. 0 at rest. */
export function brakeReverseFeel(
  braking: boolean, groundSpeedMs: number, kind: AircraftFeelKind, spool01: number,
): { judder: number; roar: number } {
  const sp = Math.abs(fin(groundSpeedMs));
  if (!braking || sp < 1) return { judder: 0, roar: 0 };
  return {
    judder: clamp01(sp / 30) * 0.7,
    roar: clamp01(clamp01(spool01) * clamp01(sp / 38)) * (kind === 'jet' ? 1 : 0.55),
  };
}

// ---------- Camera + sound feel (all vehicles) ----------

/** FOV widening with speed + accel push. Base FOV unchanged at
 *  rest; capped so it reads as speed, not distortion. */
export function fovForSpeed(
  baseFov: number, speedMs: number, saturateMs: number, accelMs2 = 0,
): number {
  const base = clampRange(baseFov, 40, 95);
  const sp = Math.abs(fin(speedMs));
  const sat = Math.max(6, fin(saturateMs, 30));
  const widen = smooth(sp / sat) * 9 + accelPush(accelMs2) * 2.5;
  return clampRange(base + widen, base, base + 12);
}

/** Combined shake amplitude 0..1 from road/engine/wind/buffet/
 *  damage sources (root-sum-square, capped gentle). */
export function shakeAmplitude(sources: {
  road?: number; engine?: number; wind?: number; buffet?: number; damage?: number;
}): number {
  sources = sources ?? {}; const parts = [sources.road, sources.engine, sources.wind, sources.buffet, sources.damage]
    .map(v => clamp01(v ?? 0));
  return clamp01(Math.sqrt(parts.reduce((a, b) => a + b * b, 0)) * 0.82);
}

/** Deterministic shake offset (m) at time t for an amplitude.
 *  Layered sines, no RNG; zero amplitude = exactly zero. */
export function feelShakeOffset(timeS: number, amplitude01: number): { x: number; y: number } {
  const amp = clamp01(amplitude01);
  if (amp === 0) return { x: 0, y: 0 };
  const t = fin(timeS);
  const m = amp * 0.035;
  return {
    x: clampRange((Math.sin(t * 31.7) * 0.6 + Math.sin(t * 47.3 + 1.1) * 0.4) * m, -0.05, 0.05),
    y: clampRange((Math.sin(t * 39.1 + 0.7) * 0.65 + Math.sin(t * 53.9) * 0.35) * m, -0.05, 0.05),
  };
}

/** Sound feel params (pure gains/filters; audio layer applies):
 *  engine load growl, wind rush by speed, tyre by surface/wet,
 *  suspension thump, weather deepening. All 0..1 bounded. */
export function soundFeel(opts: {
  rpm01?: number; load01?: number; speedMs?: number;
  surface?: DriveSurface; wet?: number; rain?: number;
  interior?: boolean; thump?: number;
}): { engineGrowl: number; windRush: number; tyreLevel: number; thumpGain: number; weatherDepth: number } {
  opts = opts ?? {}; const sp = Math.min(80, Math.abs(fin(opts.speedMs ?? 0)));
  const wet = clamp01(opts.wet ?? 0);
  const interiorMul = opts.interior ? 0.45 : 1;
  return {
    engineGrowl: clamp01(clamp01(opts.load01 ?? 0) * (0.35 + clamp01(opts.rpm01 ?? 0) * 0.65)),
    windRush: clamp01((sp / 34) ** 1.6) * interiorMul,
    tyreLevel: clamp01(sp / 26) * (0.35 + surfaceRoughness(opts.surface ?? 'asphalt') * 0.65)
      * (1 + wet * 0.35) * interiorMul,
    thumpGain: clamp01(opts.thump ?? 0),
    weatherDepth: clamp01(wet * 0.5 + clamp01(opts.rain ?? 0) * 0.6),
  };
}
