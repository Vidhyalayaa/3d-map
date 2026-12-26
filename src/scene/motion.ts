/** Smooth-motion helpers (user 10 Dec 2026: movement too much/jerky).
 * One stable frame dt feeds camera, vehicles, gates and exploration so a
 * single long frame (GC, tile load) cannot teleport anything, and speed
 * changes are acceleration-capped instead of instant. Feels real, not
 * excessive: caps are ordinary city driving values. */

export const MOTION = {
  /** Longest simulated frame: ~30 fps floor, no 100 ms jumps. */
  maxDt: 1 / 30,
  minDt: 1 / 240,
  /** EMA weight for the newest raw dt (jitter smoothing). */
  dtSmoothing: 0.25,
  /** Vehicle acceleration / braking caps, m/s² (gentle city driving). */
  accel: 2.0,
  brake: 3.2,
  /** Heading turn cap, rad/s (~63°/s — no instant snap at junctions). */
  maxTurnRate: 1.1,
  /** Camera control speeds (MapControls defaults are 1.0 = too much). */
  rotateSpeed: 0.55,
  panSpeed: 0.8,
  zoomSpeed: 0.7,
  dampingFactor: 0.07,
} as const;

/** Clamp + smooth a raw frame delta. Pass previous smoothed dt (0 first). */
export function stableDt(rawDt: number, prevDt = 0): number {
  const clamped = Math.min(Math.max(rawDt || MOTION.minDt, MOTION.minDt), MOTION.maxDt);
  if (!prevDt) return clamped;
  const smoothed = prevDt + (clamped - prevDt) * MOTION.dtSmoothing;
  return Math.min(Math.max(smoothed, MOTION.minDt), MOTION.maxDt);
}

/** Move `current` speed towards `target`, capped by accel/brake. */
export function approachSpeed(current: number, target: number, dt: number): number {
  const cap = (target > current ? MOTION.accel : MOTION.brake) * dt;
  return current + Math.max(-cap, Math.min(cap, target - current));
}

/** Frame-rate independent exponential damping factor. */
export function dampFactor(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** Turn heading (rad) towards target along shortest arc, rate-capped. */
export function approachHeading(current: number, target: number, dt: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  const cap = MOTION.maxTurnRate * dt;
  return current + Math.max(-cap, Math.min(cap, diff));
}

/** Smootherstep ease (zero velocity + acceleration at both ends). */
export function smootherstep(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Human walking feel (user 10 Dec 2026: human view too much movement).
 * Ordinary walking pace, gentle start/stop instead of instant velocity,
 * damped arrow-key turning, small head bob that fades with the stride
 * blend instead of popping on/off. */
export const WALK = {
  /** Normal walking pace, m/s (~5.8 km/h, was 2.0 = brisk march). */
  speed: 1.6,
  /** Shift-run pace, m/s (was 5.0). */
  runSpeed: 4.2,
  /** Velocity approach rates /s: soft start, slightly firmer stop. */
  accelRate: 6,
  stopRate: 8,
  /** Arrow-key turn cap, rad/s, reached through damping not instantly.
   *  ~2.4 rad/s ≈ 138°/s so a 180° turn-around takes ~1.3 s instead of ~3 s;
   *  firmer damping (10) makes it respond at once instead of easing in slowly. */
  turnRate: 2.4,
  turnDamp: 10,
  pitchRate: 0.65,
  /** Head bob amplitude, m (was 0.025 popping on/off). */
  bobAmplitude: 0.016,
} as const;

export interface WalkVelocity { x: number; z: number }

/** Exponentially approach the target walk velocity; no instant start/stop. */
export function smoothWalkVelocity(current: WalkVelocity, target: WalkVelocity, dt: number): WalkVelocity {
  const rate = Math.hypot(target.x, target.z) > 0.01 ? WALK.accelRate : WALK.stopRate;
  const f = dampFactor(rate, Math.min(Math.max(dt, 0), MOTION.maxDt));
  const next = { x: current.x + (target.x - current.x) * f, z: current.z + (target.z - current.z) * f };
  // Settle fully so a stopped walker does not creep forever.
  if (Math.hypot(target.x, target.z) <= 0.01 && Math.hypot(next.x, next.z) < 0.02) return { x: 0, z: 0 };
  return next;
}

/** Damped arrow-key turn rate towards the held direction (-1, 0, 1). */
export function smoothTurnRate(current: number, direction: number, dt: number): number {
  const target = Math.max(-1, Math.min(1, direction)) * WALK.turnRate;
  const f = dampFactor(WALK.turnDamp, Math.min(Math.max(dt, 0), MOTION.maxDt));
  const next = current + (target - current) * f;
  return Math.abs(target) < 0.01 && Math.abs(next) < 0.01 ? 0 : next;
}

/** Stride phase advance from actual ground speed (steps match movement). */
export function stridePhaseAdvance(speed: number, dt: number): number {
  return Math.min(Math.max(speed, 0), WALK.runSpeed) * 4.4 * Math.min(Math.max(dt, 0), MOTION.maxDt);
}

/** ROUND 116 — landing feel: knees absorb a jump/fall landing as
 * a short damped camera dip instead of the eye stopping dead at
 * ground level. Strength scales with impact speed (a hop barely
 * dips, a hard landing dips ~9 cm), spring-decays in ~0.45 s,
 * never overshoots upward. Hostile-safe. */
export function landingStrength(impactVyIn: number): number {
  const v = Number.isFinite(impactVyIn) ? Math.abs(impactVyIn) : 0;
  return Math.min(1, Math.max(0, (v - 1.2) / 4.5));
}
export function landingDip(strengthIn: number, tIn: number): number {
  const strength = Number.isFinite(strengthIn) ? Math.min(1, Math.max(0, strengthIn)) : 0;
  const t = Number.isFinite(tIn) ? Math.max(0, tIn) : 0;
  if (strength === 0 || t > 0.6) return 0;
  // Fast down (knees bend), slower recover, tiny settle — all >= 0.
  const down = 1 - Math.exp(-t * 22);
  const recover = Math.exp(-t * 7.5);
  return 0.09 * strength * down * recover;
}

/** ROUND 117 — body lean: a real walker leans into acceleration,
 * banks against lateral push in a turn/strafe, and pitches into
 * an uphill grade instead of gliding upright like a chess piece.
 * Pitch negative = lean forward (walker faces -Z, YXZ order, same
 * convention as the wade pose); roll negative = lean to the
 * walker's right. All capped small (<= ~6 deg) so it reads as
 * weight, not falling. Hostile-safe, zero cost. */
export interface WalkLean { pitch: number; roll: number }
const finOr0 = (v: number): number => (Number.isFinite(v) ? v : 0);
export function walkLean(accelForwardIn: number, accelLateralIn: number, speedIn: number, gradeIn: number): WalkLean {
  const accelF = Math.max(-6, Math.min(6, finOr0(accelForwardIn)));
  const accelL = Math.max(-6, Math.min(6, finOr0(accelLateralIn)));
  const speed = Math.max(0, Math.min(WALK.runSpeed, finOr0(speedIn)));
  const grade = Math.max(-0.45, Math.min(0.45, finOr0(gradeIn)));
  const moving = Math.min(1, speed / WALK.speed);
  // Acceleration lean (inertia) + steady run lean + uphill pitch-in.
  const pitch = -(Math.atan(accelF / 9.81) * 0.55)
    - 0.028 * Math.max(0, (speed - WALK.speed) / (WALK.runSpeed - WALK.speed))
    - grade * 0.16 * moving;
  const roll = -(Math.atan(accelL / 9.81) * 0.5);
  return {
    pitch: Math.max(-0.11, Math.min(0.08, pitch)) + 0,
    roll: Math.max(-0.09, Math.min(0.09, roll)) + 0,
  };
}

/** Damp lean state toward its target so weight shifts, never snaps. */
export function leanStep(current: WalkLean, target: WalkLean, dt: number): WalkLean {
  const f = dampFactor(7, Math.min(Math.max(finOr0(dt), 0), MOTION.maxDt));
  const next = {
    pitch: finOr0(current.pitch) + (finOr0(target.pitch) - finOr0(current.pitch)) * f,
    roll: finOr0(current.roll) + (finOr0(target.roll) - finOr0(current.roll)) * f,
  };
  if (Math.abs(target.pitch) < 0.001 && Math.abs(next.pitch) < 0.001) next.pitch = 0;
  if (Math.abs(target.roll) < 0.001 && Math.abs(next.roll) < 0.001) next.roll = 0;
  return next;
}

/** ROUND 118 — exertion feel: vehicles/aircraft already widen
 * FOV with speed (R102) and rest breathing rides the eye, but
 * running felt like walking faster through the same lens with
 * the same calm breath, and stopping after a sprint recovered
 * instantly. Exertion builds while running, decays in recovery;
 * breathing quickens/deepens with it and the lens widens a
 * little at sprint pace. Hostile-safe, zero cost. */
export function exertionStep(currentIn: number, speedIn: number, dtIn: number): number {
  const current = Math.max(0, Math.min(1, finOr0(currentIn)));
  const speed = Math.max(0, Math.min(8, finOr0(speedIn)));
  const dt = Math.min(Math.max(finOr0(dtIn), 0), MOTION.maxDt);
  // Only pace above a brisk walk loads the body; full sprint = 1.
  const target = Math.max(0, Math.min(1, (speed - 2.2) / 2.8));
  // Breath rises over ~15 s of running, recovers over ~25 s.
  const rate = target > current ? 0.09 : 0.055;
  const next = current + (target - current) * dampFactor(rate, dt);
  return target === 0 && next < 0.002 ? 0 : Math.max(0, Math.min(1, next));
}

/** Breathing rate (rad/s of phase) and depth (m of eye rise). */
export function breathFor(exertionIn: number): { rate: number; depth: number } {
  const e = Math.max(0, Math.min(1, finOr0(exertionIn)));
  return { rate: 1.55 + 2.05 * e, depth: 0.006 + 0.014 * e };
}

/** Extra eye rise from exertion breathing, on top of the calm
 * rest breath in eyeHeightFor; partly masked by stride bob. */
export function breathOffset(phaseIn: number, exertionIn: number, movingIn: number): number {
  const e = Math.max(0, Math.min(1, finOr0(exertionIn)));
  if (e === 0) return 0;
  const moving = Math.max(0, Math.min(1, finOr0(movingIn)));
  return Math.sin(finOr0(phaseIn)) * (breathFor(e).depth - 0.006) * (1 - moving * 0.4);
}

/** Sprint lens: no change at walk pace, +4.5 deg at full run. */
export function sprintFov(baseIn: number, speedIn: number): number {
  const base = Number.isFinite(baseIn) && baseIn > 0 ? baseIn : 62;
  const speed = Math.max(0, Math.min(8, finOr0(speedIn)));
  const k = Math.max(0, Math.min(1, (speed - 2.4) / 2.6));
  return base + 4.5 * k * k * (3 - 2 * k);
}
