/**
 * ROUND 101 — GTA-feel aircraft crash/blast realism (pure logic).
 * Audit finding: vehicle explosion existed (Phase 6 damageFx),
 * but jet/prop/helicopter crashes produced NO blast at all —
 * just a status line. This module turns impact physics into a
 * crash plan: severity from speed + vertical speed + surface,
 * tiered light/medium/hard/catastrophic, fire-then-smoke-then-
 * burnt-wreck timeline, shockwave/scorch/shake radii, NPC flee
 * and traffic-stop radii, and distance-delayed boom timing.
 * Water crashes splash and steam — never an underwater fireball.
 * People are never harmed; the player wakes unhurt (existing
 * recovery). Hand pumps/heritage are never blast targets.
 */

export type CrashKind = 'jet' | 'prop' | 'helicopter';
export type CrashSurface = 'road' | 'field' | 'water' | 'building';
export type CrashTier = 'light' | 'medium' | 'hard' | 'catastrophic';

export interface CrashInput {
  kind: CrashKind;
  /** Total impact speed m/s. */
  speedMs: number;
  /** Vertical speed m/s (negative = descending). */
  verticalMs: number;
  surface: CrashSurface;
  /** Helicopter main/tail rotor struck an obstacle. */
  rotorStrike?: boolean;
}

export interface CrashPlan {
  tier: CrashTier;
  /** 0..1 overall severity. */
  severity: number;
  /** Fireball blast happens (never on water, never light). */
  blast: boolean;
  /** Visual scale multiplier for fireball/debris/flash. */
  blastScale: number;
  debrisCount: number;
  shockwaveRadiusM: number;
  scorchRadiusM: number;
  /** Seconds of open ground/wreck fire, then smoke, then burnt. */
  fireSeconds: number;
  smokeSeconds: number;
  /** Camera shake amplitude 0..1 and duration seconds. */
  shake: number;
  shakeSeconds: number;
  /** NPCs flee inside this radius; traffic stops inside this. */
  fleeRadiusM: number;
  trafficStopRadiusM: number;
  /** Rotor/blade breakage + spin-down (helicopter strikes). */
  rotorBreak: boolean;
  /** Water entry: splash + steam + sinking, no fireball. */
  splash: boolean;
}

const finite = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const clamp01 = (v: number) => Math.min(1, Math.max(0, finite(v)));

/** Fuel/energy factor per airframe: jet carries the most. */
const KIND_ENERGY: Record<CrashKind, number> = { jet: 1, helicopter: 0.72, prop: 0.58 };
/** Surface hardness: buildings/roads hit hardest, fields absorb. */
const SURFACE_HARDNESS: Record<CrashSurface, number> = {
  building: 1, road: 0.92, field: 0.78, water: 0.55,
};

export function assessCrash(input: CrashInput): CrashPlan {
  input = input ?? ({} as CrashInput); // R107 null/hostile guard
  const speed = Math.min(300, Math.max(0, finite(input.speedMs)));
  const descent = Math.min(300, Math.max(0, -finite(input.verticalMs)));
  const energy = Object.hasOwn(KIND_ENERGY, input.kind) ? KIND_ENERGY[input.kind] : 0.6;
  const hardness = Object.hasOwn(SURFACE_HARDNESS, input.surface) ? SURFACE_HARDNESS[input.surface] : 0.85;
  // Kinetic severity: speed dominates, steep descent adds,
  // rotor strike at speed destroys the disc (existing >11 m/s
  // crash threshold in explore.ts feeds in here).
  let severity = clamp01(
    (speed / 55) * 0.72 + (descent / 22) * 0.38,
  ) * (0.55 + energy * 0.45) * hardness;
  if (input.rotorStrike) severity = clamp01(severity + 0.18 + speed / 160);
  severity = clamp01(severity);

  const splash = input.surface === 'water';
  const tier: CrashTier = severity >= 0.78 ? 'catastrophic'
    : severity >= 0.52 ? 'hard'
    : severity >= 0.28 ? 'medium' : 'light';
  const blast = !splash && (tier === 'hard' || tier === 'catastrophic'
    || (tier === 'medium' && input.kind === 'jet'));
  const blastScale = blast ? 0.7 + severity * 1.9 : 0;
  return {
    tier,
    severity,
    blast,
    blastScale,
    debrisCount: Math.round(blast ? 140 + severity * 420 : 18 + severity * 90),
    shockwaveRadiusM: blast ? 14 + severity * 46 : 0,
    scorchRadiusM: splash ? 0 : 2.2 + severity * 8.5,
    fireSeconds: splash ? 0 : tier === 'light' ? 0
      : 6 + severity * 38,
    smokeSeconds: splash ? 5 + severity * 8 : 10 + severity * 55,
    shake: clamp01(0.15 + severity * 0.85),
    shakeSeconds: 0.5 + severity * 1.8,
    fleeRadiusM: 25 + severity * 85,
    trafficStopRadiusM: 18 + severity * 62,
    rotorBreak: input.kind === 'helicopter'
      && (!!input.rotorStrike || tier === 'hard' || tier === 'catastrophic'),
    splash,
  };
}

export type CrashFirePhase = 'fire' | 'smoke' | 'burnt';

/** Burning timeline: open fire, then smoke column, then the
 *  burnt wreck stays. Intensity 0..1 within the phase. */
export function crashFireAt(plan: CrashPlan, elapsedS: number):
  { phase: CrashFirePhase; intensity: number } {
  const t = Math.max(0, finite(elapsedS));
  plan = plan ?? ({} as CrashPlan);
  if (plan.fireSeconds > 0 && t < plan.fireSeconds) {
    // Fire grows fast, holds, dies down into the smoke phase.
    const grow = Math.min(1, t / 1.2);
    const die = t > plan.fireSeconds * 0.75
      ? 1 - (t - plan.fireSeconds * 0.75) / (plan.fireSeconds * 0.25) * 0.7 : 1;
    return { phase: 'fire', intensity: clamp01(grow * die) };
  }
  const smokeT = t - plan.fireSeconds;
  if (smokeT < plan.smokeSeconds) {
    return { phase: 'smoke', intensity: clamp01(1 - smokeT / plan.smokeSeconds) };
  }
  return { phase: 'burnt', intensity: 0 };
}

/** Boom arrival delay: sound travels ~343 m/s; capped so far
 *  blasts still register in gameplay time. */
export function boomDelaySeconds(distanceM: number): number {
  const d = Math.max(0, finite(distanceM));
  return Math.min(2.5, d / 343);
}

/** Camera shake offset sample (deterministic given t): decaying
 *  multi-frequency jolt, never sickness sway. */
export function shakeOffset(plan: CrashPlan, elapsedS: number):
  { x: number; y: number } {
  const t = Math.max(0, finite(elapsedS));
  const shake = clamp01(plan?.shake), secs = Math.max(0, finite(plan?.shakeSeconds));
  if (secs <= 0 || t >= secs) return { x: 0, y: 0 };
  const decay = (1 - t / secs) ** 2;
  const a = shake * decay * 0.55;
  return {
    x: Math.sin(t * 47) * a + Math.sin(t * 83) * a * 0.5,
    y: Math.cos(t * 59) * a * 0.8 + Math.sin(t * 97) * a * 0.4,
  };
}
