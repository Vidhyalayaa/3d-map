import type { NepaliArchetypeId } from './nepaliCast';
import { CAST_PROFILES, type CastProfile, type LifeVariation } from './castRealism';

/**
 * AAA STAGE 4 / A2 (round 66) — one production-quality main
 * character, close-up pass.
 *
 * Archetype chosen: `hoodieYouth` (young man in a hoodie).
 * Justification: he is in the residential cast pool, so he is a
 * resident-appropriate figure for the AREA-009 Residential South
 * test area; he is the sole user of the `hoodie` rigged template
 * (the player wearing that model is the same archetype), so the
 * pass cannot leak into another archetype's appearance — unlike
 * `kurtaWoman`, whose `woman-casual` template is shared with
 * `schoolgirl`; and his 62-bone rig carries individual finger
 * bones plus separate eyebrow/eye materials, the strongest base
 * in the cast for a close-up pass. He is a fictional everyday
 * archetype — parametric dressing only, no invented identity.
 *
 * This module is pure (no THREE state): the additive pose layer
 * that rides on top of the authored Idle/Walk/Run clips, the
 * stride-matching that keeps feet planted, and the greeting
 * envelope. Geometry detail lives in humanModel.ts, merged into
 * the existing per-anchor accessory meshes.
 *
 * Sign conventions match humanModel's additive layer: arm
 * forward is rotateX negative, chest stoop/lean forward is
 * rotateX positive, knee flexion is rotateX positive on the
 * shin (the seated pose's convention).
 *
 * REALISM ROUND 86: the pose layer now serves every archetype,
 * parameterised by its castRealism profile (breath rate, stoop,
 * arm swing, bounce, greeting style — wave / namaste / nod /
 * beckon). The default profile is hoodieYouth's, so round 66
 * behaviour is byte-identical when no profile is passed.
 */

export const CLOSE_UP_ARCHETYPE: NepaliArchetypeId = 'hoodieYouth';

/** Greeting window in seconds (matches PeopleManager greetT). */
export const GREET_DURATION = 2.4;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0); // R96: NaN-safe
const smooth = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

/**
 * Greeting envelope: smooth raise over 0.35 s, hold, smooth
 * lower over the last 0.45 s. 0 outside the window — the arm
 * never snaps up or drops.
 */
export function greetingEnvelope(elapsed: number, duration = GREET_DURATION): number {
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0 || elapsed <= 0 || elapsed >= duration) return 0; // R96
  return Math.min(smooth(elapsed / 0.35), smooth((duration - elapsed) / 0.45));
}

/**
 * Anti-slide stride matching: the clip rate is exactly
 * speed/nominal, so the authored stride length covers exactly
 * the ground travelled — no foot skating at any pace inside
 * the sane clamp. (The shared cast path clamps walk to
 * 0.35–2.2, which skates below ~0.44 m/s; the close-up pass
 * widens the floor so slow turn-creep stays planted too.)
 */
export function strideTimeScale(speed: number, nominal: number, running: boolean): number {
  if (!Number.isFinite(speed) || !Number.isFinite(nominal) || speed <= 0 || nominal <= 0) return running ? 0.5 : 0.25; // R96
  const ratio = speed / nominal;
  return running
    ? Math.min(2.2, Math.max(0.5, ratio))
    : Math.min(2.6, Math.max(0.25, ratio));
}


/**
 * ROUND 93 — face life (pure): blink envelope, stepped gaze
 * holds and talk mouth motion. Before this round faces were
 * frozen (R91 honest limit: no blink/lip motion) and idle gaze
 * was one slow sine every neighbour shared in shape.
 */
const lifeHash = (n: number) => {
  let x = Math.imul((n | 0) + 1, 2654435761) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
};

/** One blink: ~90 ms close, brief hold, ~140 ms open. 0..1. */
function singleBlink(dt: number): number {
  if (dt < 0 || dt > 0.32) return 0;
  if (dt < 0.09) return smooth(dt / 0.09);
  if (dt < 0.16) return 1;
  return 1 - smooth((dt - 0.16) / 0.16);
}

/** Blink amount 0 (open) .. 1 (closed) at time t for this person. */
export function blinkAmount(time: number, life: LifeVariation): number {
  if (!Number.isFinite(time)) return 0;
  // ROUND 100 final QA: hostile life (NaN/Inf/zero period) stuck
  // the blink at 1 (eyes shut forever). Sane life unchanged.
  const period = Number.isFinite(life.blinkPeriod) && life.blinkPeriod > 0.5
    ? Math.min(30, life.blinkPeriod) : 3.5;
  const phase = Number.isFinite(life.blinkPhase) ? life.blinkPhase : 0;
  const local = ((time + phase) % period + period) % period;
  let b = singleBlink(local);
  if (life.doubleBlink) b = Math.max(b, singleBlink(local - 0.42));
  return b;
}

/**
 * Stepped gaze: the eyes settle on a target, hold it a few
 * seconds, then saccade to the next (seeded per person) —
 * instead of drifting in a continuous sine. Yaw ±0.20 rad,
 * pitch −0.06..+0.10 at rest; caller scales by idle/moving.
 */
export function gazeAt(time: number, life: LifeVariation): { yaw: number; pitch: number } {
  if (!Number.isFinite(time)) return { yaw: 0, pitch: 0 };
  const hold = 2.6;
  const idx = Math.floor(time / hold);
  const frac = (time - idx * hold) / hold;
  const target = (i: number) => ({
    yaw: (lifeHash(life.gazeSeed + i * 131) * 2 - 1) * 0.20,
    pitch: (lifeHash(life.gazeSeed + i * 131 + 57) * 2 - 1) * 0.08 + 0.02,
  });
  const cur = target(idx), prev = target(idx - 1);
  // Saccade in the first ~7% of the hold, then still.
  const t = smooth(frac / 0.07);
  return { yaw: prev.yaw + (cur.yaw - prev.yaw) * t, pitch: prev.pitch + (cur.pitch - prev.pitch) * t };
}

/**
 * Talk mouth amount 0..1: irregular syllable envelope with
 * breath pauses (hash-gated), never a metronome sine. Scaled
 * by `talking` (0 silent .. 1 full conversation).
 */
export function mouthAmount(time: number, life: LifeVariation, talking: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(talking) || talking <= 0) return 0; // R96
  const t = time * life.talkRate;
  const syllable = 0.5 + 0.5 * Math.sin(t * 11.3 + Math.sin(t * 3.1) * 2.2);
  const phrase = lifeHash(life.gazeSeed + Math.floor(t / 1.7) * 71);
  const gate = phrase < 0.22 ? 0.12 : 0.55 + phrase * 0.45;
  return clamp01(syllable * gate) * clamp01(talking);
}


/**
 * ROUND 99 — conversation turn-taking (pure): who is speaking.
 * Before this round every member of a standing group/seated pair
 * ran the 'talk' gesture (mouth + arm gestures) simultaneously
 * forever. One 9 s cycle: speak ~4.2 s, 0.6 s hand-over, listen
 * the rest. Pair members offset by phase 0.5 are exact
 * complements, so exactly one of a pair speaks at a time.
 * Returns speaker amount 0..1 (smooth hand-over).
 */
export function talkTurn(time: number, phase01: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(phase01)) return 0;
  const cycle = 9;
  const t = (((time + phase01 * cycle) % cycle) + cycle) % cycle;
  // Trapezoid symmetric about the half-cycle so phase-0.5 pair
  // members sum to exactly 1 through both hand-overs.
  if (t < 3.9) return 1;
  if (t < 4.5) return 1 - smooth((t - 3.9) / 0.6);
  if (t < 8.4) return 0;
  return smooth((t - 8.4) / 0.6);
}

/** ROUND 99 listener nod (pure): occasional small agreement nods
 * while the partner speaks — never a metronome. 0..1. */
export function listenerNod(time: number, life: LifeVariation): number {
  if (!Number.isFinite(time)) return 0;
  const slot = Math.floor(time / 2.3);
  if (lifeHash(life.fidgetSeed + slot * 97) < 0.45) return 0;
  const local = time - slot * 2.3;
  if (local > 0.9) return 0;
  return Math.sin((local / 0.9) * Math.PI * 2) * 0.5 + 0.5 > 0
    ? Math.pow(Math.max(0, Math.sin((local / 0.9) * Math.PI * 2)), 1.5) : 0;
}

/**
 * ROUND 99 idle fidget (pure): every ~11 s a seeded subset of
 * people briefly tilt the head / lift a forearm (adjusting a
 * sleeve, shifting weight) instead of only swaying. Envelope
 * 1.4 s, smooth in/out, 0 while moving (caller scales by idle).
 */
export function fidgetAt(time: number, life: LifeVariation): { headTilt: number; armLift: number } {
  if (!Number.isFinite(time)) return { headTilt: 0, armLift: 0 };
  const slot = Math.floor(time / 11);
  const gate = lifeHash(life.fidgetSeed + slot * 131);
  if (gate < 0.4) return { headTilt: 0, armLift: 0 };
  const start = slot * 11 + 2 + gate * 6;
  const local = time - start;
  if (local < 0 || local > 1.4) return { headTilt: 0, armLift: 0 };
  const env = Math.sin((local / 1.4) * Math.PI);
  const side = lifeHash(life.fidgetSeed + slot * 57) < 0.5 ? -1 : 1;
  return { headTilt: side * 0.06 * env, armLift: 0.16 * env };
}

/**
 * ROUND 112 idle glance-down (pure): every ~17 s a seeded subset
 * briefly drops the gaze (checking footing / a phone-less glance
 * at the ground) instead of holding the horizon forever. 0..1
 * envelope, caller scales by idle. Hostile-safe.
 */
export function glanceDownAt(time: number, life: LifeVariation): number {
  if (!Number.isFinite(time) || !life || !Number.isFinite(life.fidgetSeed)) return 0;
  const slot = Math.floor(time / 17);
  const gate = lifeHash(life.fidgetSeed + slot * 173);
  if (gate < 0.45) return 0;
  const start = slot * 17 + 3 + gate * 9;
  const local = time - start;
  if (local < 0 || local > 1.8) return 0;
  return Math.sin((local / 1.8) * Math.PI);
}

/**
 * ROUND 99 slope pitch (pure): ground pitch along facing from
 * ahead/behind heights, clamped to a walkable ±0.4 rad. Feet
 * were flat on every slope/kerb ramp before (single smoothed
 * foot height only). Hostile-safe.
 */
export function slopePitchFor(dyAhead: number, runM: number): number {
  if (!Number.isFinite(dyAhead) || !Number.isFinite(runM) || runM <= 0.05) return 0;
  return Math.max(-0.4, Math.min(0.4, Math.atan2(dyAhead, runM)));
}

/**
 * ROUND 99 seated transition (pure): blend 0 standing .. 1
 * seated, eased at ~1.5/s. setSeated snapped hip drop + leg
 * rotations in one frame before. Hostile-safe.
 */
export function seatBlendStep(current: number, target: number, dt: number): number {
  const cur = Number.isFinite(current) ? Math.min(1, Math.max(0, current)) : 0;
  const tgt = Number.isFinite(target) ? Math.min(1, Math.max(0, target)) : 0;
  if (!Number.isFinite(dt) || dt <= 0) return cur;
  const step = 1.5 * Math.min(dt, 0.1);
  return cur + Math.max(-step, Math.min(step, tgt - cur));
}

export interface CloseUpPoseInput {
  /** Seconds (any monotonic clock; per-body phase is added by caller). */
  time: number;
  /** Actual ground speed, m/s. */
  speed: number;
  /** Gait cycle progress 0..1 of the dominant locomotion clip. */
  phase: number;
  /** Seconds since the greeting started, or null when not greeting. */
  greeting: number | null;
  /** ROUND 99 ground pitch along facing, radians (+ uphill). */
  slope?: number;
  /** GAIT 2: smoothed forward acceleration, m/s² (+ speeding up). */
  accel?: number;
  /** GAIT 2: smoothed heading rate, rad/s (+ turning left, scene yaw). */
  turnRate?: number;
}

export interface CloseUpPose {
  chestPitch: number;
  chestRoll: number;
  /** ROUND 91: shoulder counter-rotation against the hips (rotateY). */
  chestYaw: number;
  headPitch: number;
  headYaw: number;
  /** ROUND 99 resting head tilt + idle fidget (rotateZ). */
  headRoll: number;
  shoulderL: number;
  shoulderR: number;
  /** R86: inward arm roll (namaste palms together), rotateZ. */
  armRollL: number;
  armRollR: number;
  elbowL: number;
  elbowR: number;
  kneeL: number;
  kneeR: number;
  ankleL: number;
  ankleR: number;
  /** ROUND 93: pelvis counter-yaw/roll (hips were rigid). */
  hipsYaw: number;
  hipsRoll: number;
  /** ROUND 93: wrist lag/relax (hands were rigid extensions). */
  wristL: number;
  wristR: number;
  wristRollL: number;
  wristRollR: number;
  /** GAIT 2: whole-body bank into a turn, radians (applied at the hips). */
  leanRoll: number;
  /** GAIT 2: finger curl 0 (open) .. 1 (loose running fist). */
  fingerCurl: number;
}

/** GAIT 2: running and dynamic-lean tuning (pure numbers, unit-tested). */
export const GAIT_DYNAMICS = {
  /** Extra forward lean at full run, on top of the clip (rad). */
  runLean: 0.16,
  /** Lean per m/s² of acceleration; clamps keep starts/stops subtle. */
  accelLean: 0.035, accelLeanMax: 0.14, brakeLeanMax: 0.1,
  /** Fraction of the physical bank angle atan(v·ω/g) the body shows. */
  bankShare: 0.6, bankMax: 0.32,
  /** Running arm carriage: elbow bend (rad) and extra swing amplitude. */
  runElbow: 0.62, runSwing: 0.2,
} as const;

/**
 * Additive close-up pose layer. Amplitudes are deliberately
 * centimetre/degree-scale: this polishes the authored clips
 * (breathing at rest, weight shift, counter-swing, swing-phase
 * knee lift, ankle roll through stance, a raised-wave greeting
 * with a slight bow), it does not replace them. Everything
 * fades by actual speed so idle → walk → run has no pops.
 */
export function closeUpPose(
  input: CloseUpPoseInput,
  profile: CastProfile = CAST_PROFILES[CLOSE_UP_ARCHETYPE],
  life?: LifeVariation,
): CloseUpPose {
  // R96 final QA: hostile clock/speed/phase must never poison bone
  // rotations with NaN (a NaN pose collapses the body). Finite
  // inputs are byte-identical to before.
  const time = Number.isFinite(input.time) ? input.time : 0;
  const speed = Number.isFinite(input.speed) ? Math.max(0, input.speed) : 0;
  const rawPhase = Number.isFinite(input.phase) ? input.phase : 0;
  const phase = ((rawPhase % 1) + 1) % 1;
  const gait = phase * Math.PI * 2;
  const moving = clamp01(speed / 1.2);
  const runFactor = clamp01((speed - 2.2) / 1.6);
  const idle = 1 - moving;

  // Breathing: profile rate at rest (children quicker, elders
  // slower), shallower and quicker under way; chest rises, head
  // counter-pitches a hint.
  const breathRate = profile.breathRate + runFactor * 0.35;
  const breath = Math.sin(time * Math.PI * 2 * breathRate);
  const breathAmp = 0.02 * idle + 0.008 * moving;

  // ROUND 100 final QA: hostile life fields must never poison the
  // pose with NaN/Infinity (R96 input lesson applied to life).
  // Sane lifeVariation values pass through byte-identical.
  const fin = (v: number | undefined, lo: number, hi: number, fallback: number) =>
    v !== undefined && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  const shiftPeriod = fin(life?.shiftPeriod, 3, 30, 10);
  const stoopJitter = fin(life?.stoopJitter, -0.06, 0.06, 0);
  const shoulderDrop = fin(life?.shoulderDrop, -0.1, 0.1, 0);
  const headTilt = fin(life?.headTilt, -0.1, 0.1, 0);
  // Idle weight shift + wandering gaze (degree-scale, slow).
  // ROUND 93: with a life variation the shift period is the
  // person's own and gaze steps between held targets (gazeAt);
  // without one the round-66 sine behaviour is byte-identical.
  const shift = Math.sin(time * (life ? (Math.PI * 2) / shiftPeriod : 0.45)) * idle;
  const gazeStep = life ? gazeAt(time, life) : null;
  const gaze = gazeStep ? gazeStep.yaw * idle + gazeStep.yaw * 0.25 * moving
    : Math.sin(time * 0.23) * 0.05 * idle;
  const gazePitch = gazeStep ? gazeStep.pitch * idle : 0;
  // ROUND 93 gait asymmetry: favoured side swings/lifts a
  // little more (seeded, ±7% max) — mirror-perfect gait was
  // the robotic tell. No life variation = perfectly symmetric.
  const asym = fin(life?.asym, -1, 1, 0);
  // ROUND 99: personal posture/age/slope. No life = R93 pose.
  const bounce = profile.bounce * fin(life?.bounceScale, 0.5, 1.5, 1);
  const slope = Number.isFinite(input.slope) ? Math.max(-0.4, Math.min(0.4, input.slope!)) : 0;
  const fidget = life ? fidgetAt(time, life) : { headTilt: 0, armLift: 0 };
  const asymL = 1 + asym * 0.07, asymR = 1 - asym * 0.07;
  // GAIT 2 dynamics: a body leans into what it is doing. Forward when
  // it speeds up (and further at a run), back as it brakes, and it banks
  // into a turn by a share of the true balance angle atan(v·ω/g), so a
  // sprinting turn leans visibly and a walking turn barely at all.
  const G = GAIT_DYNAMICS;
  const accel = Number.isFinite(input.accel) ? input.accel! : 0;
  const turnRate = Number.isFinite(input.turnRate) ? input.turnRate! : 0;
  const accelLean = Math.max(-G.brakeLeanMax, Math.min(G.accelLeanMax, accel * G.accelLean))
    * Math.min(1, speed / 0.6 + (accel > 0 ? 0.5 : 0));
  const bank = Math.max(-G.bankMax, Math.min(G.bankMax,
    Math.atan((speed * turnRate) / 9.81) * G.bankShare)) * moving;

  // Locomotion polish, counter-phased like a real gait: arms
  // swing opposite their same-side leg, elbows bend a little
  // more on the forward swing, the swing knee lifts, and the
  // ankle rolls heel-to-toe through stance.
  const swingAmp = (0.07 + runFactor * G.runSwing) * moving * profile.armSwing;
  const swingL = Math.sin(gait);
  const swingR = Math.sin(gait + Math.PI);
  const kneeAmp = (0.10 + runFactor * 0.16) * moving * (0.6 + bounce * 0.4);
  const ankleAmp = (0.08 + runFactor * 0.06) * moving;

  const pose: CloseUpPose = {
    // R86: profile stoop (elders lean, police upright) rides the
    // breathing pitch; chest roll carries the profile bounce.
    chestPitch: breath * breathAmp + runFactor * G.runLean + moving * 0.02 + profile.stoop
      + stoopJitter + slope * 0.30 * moving + accelLean,
    chestRoll: shift * 0.02 + Math.sin(gait) * 0.025 * moving * bounce
      + shoulderDrop * 0.55,
    // ROUND 91: shoulders counter-rotate against the pelvis each
    // stride (the clip alone reads stiff/robotic from the front),
    // head bobs twice per cycle and counter-yaws a hint so gaze
    // stays steadier than the chest, elbows keep a natural idle
    // bend + carry angle instead of hanging dead straight.
    chestYaw: Math.sin(gait) * 0.055 * moving * profile.armSwing,
    // Runner's head stays on the horizon (fighter-p2) + ROUND 112 glance-down.
    headPitch: -breath * breathAmp * 0.4 - runFactor * (G.runLean * 0.7) - accelLean * 0.6 + gazePitch
      + Math.sin(gait * 2 + 0.6) * 0.014 * moving * bounce - slope * 0.18 * moving
      + (life ? glanceDownAt(time, life) * 0.16 * idle : 0),
    headYaw: gaze - Math.sin(gait) * 0.02 * moving,
    headRoll: (headTilt - shoulderDrop * 0.35) + fidget.headTilt * idle - bank * 0.55,
    shoulderL: -swingL * swingAmp * asymL,
    shoulderR: -swingR * swingAmp * asymR,
    // ROUND 112 breathing shoulder rise + fighter-p2 running carriage.
    armRollL: 0.05 + 0.02 * moving + breath * 0.012 * idle,
    armRollR: -0.05 - 0.02 * moving - breath * 0.012 * idle,
    elbowL: -0.07 * idle - fidget.armLift * idle - (0.12 + runFactor * 0.16) * moving * Math.max(0, swingL) * asymL
      - 0.05 * moving - runFactor * G.runElbow,
    elbowR: -0.07 * idle - (0.12 + runFactor * 0.16) * moving * Math.max(0, swingR) * asymR
      - 0.05 * moving - runFactor * G.runElbow,
    kneeL: kneeAmp * asymL * Math.pow(Math.max(0, Math.sin(gait - 0.7)), 1.5),
    kneeR: kneeAmp * asymR * Math.pow(Math.max(0, Math.sin(gait + Math.PI - 0.7)), 1.5),
    // Foot roll with a toe-off push: the extra lobe just before
    // swing-through is the plantar-flexion at push-off, absent
    // before (pure sine read as a rocking foot).
    ankleL: ankleAmp * asymL * (Math.sin(gait + 0.9) + 0.35 * Math.pow(Math.max(0, Math.sin(gait + 2.2)), 3)) + slope * 0.55 * moving,
    ankleR: ankleAmp * asymR * (Math.sin(gait + Math.PI + 0.9) + 0.35 * Math.pow(Math.max(0, Math.sin(gait + Math.PI + 2.2)), 3)) + slope * 0.55 * moving,
    // Pelvis counter-yaws against the chest and rolls through
    // stance; at rest it carries the weight shift (one hip
    // drops a hint, chest counter-rolls via chestRoll above).
    hipsYaw: -Math.sin(gait) * 0.045 * moving * profile.armSwing,
    hipsRoll: shift * 0.03 + Math.sin(gait + 0.4) * 0.02 * moving * bounce,
    // Wrists lag the arm swing and relax at rest instead of
    // holding the clip's rigid angle.
    wristL: -0.10 * idle + Math.sin(gait - 0.8) * 0.09 * moving * asymL,
    wristR: -0.10 * idle + Math.sin(gait + Math.PI - 0.8) * 0.09 * moving * asymR,
    wristRollL: 0.06 * idle + Math.sin(gait - 0.5) * 0.04 * moving,
    wristRollR: -0.06 * idle + Math.sin(gait + Math.PI - 0.5) * 0.04 * moving,
    leanRoll: bank,
    // Relaxed half-curl at rest/walk, loose fist at a run.
    fingerCurl: 0.3 + 0.1 * moving + 0.6 * runFactor,
  };

  // Greeting, enveloped so it eases in and out and overrides the
  // arm swing while active. R86 styles per profile: wave (youth/
  // children, round 66), namaste (palms together at the chest
  // with a bow — elders, kurta, shopkeeper), nod (police/worker:
  // respectful head dip, hand half-raised), beckon (vendor's
  // come-and-look forearm curl). Motion rides the envelope, so
  // it fades instead of stopping mid-gesture.
  if (input.greeting !== null) {
    const env = greetingEnvelope(input.greeting);
    if (env > 0) {
      const mix = (cur: number, target: number) => cur * (1 - env) + target * env;
      if (profile.greet === 'namaste') {
        pose.shoulderL = mix(pose.shoulderL, -0.62);
        pose.shoulderR = mix(pose.shoulderR, -0.62);
        pose.elbowL = mix(pose.elbowL, -1.72);
        pose.elbowR = mix(pose.elbowR, -1.72);
        pose.armRollL = 0.38 * env;
        pose.armRollR = -0.38 * env;
        pose.chestPitch += 0.10 * env;
        pose.headPitch += 0.14 * env;
      } else if (profile.greet === 'nod') {
        pose.shoulderR = mix(pose.shoulderR, -0.85);
        pose.elbowR = mix(pose.elbowR, -0.55);
        pose.chestPitch += 0.05 * env;
        pose.headPitch += 0.16 * env;
      } else if (profile.greet === 'beckon') {
        pose.shoulderR = mix(pose.shoulderR, -0.78);
        pose.elbowR = mix(pose.elbowR, -1.15 + Math.sin(time * 5.2) * 0.34);
        pose.chestPitch += 0.04 * env;
        pose.headPitch += 0.05 * env;
      } else {
        pose.shoulderR = mix(pose.shoulderR, -2.45);
        pose.elbowR = mix(pose.elbowR, Math.sin(time * 7) * 0.42);
        pose.chestPitch += 0.07 * env;
        pose.headPitch += 0.10 * env;
      }
      // ROUND 93 greeting hands: namaste palms press (wrists
      // bend back), wave flicks from the wrist, nod/beckon relax.
      if (profile.greet === 'namaste') { pose.wristL = mix(pose.wristL, 0.55); pose.wristR = mix(pose.wristR, 0.55); }
      else if (profile.greet === 'wave') pose.wristR = mix(pose.wristR, Math.sin(time * 7 + 0.7) * 0.5);
      else if (profile.greet === 'beckon') pose.wristR = mix(pose.wristR, -0.4 + Math.sin(time * 5.2 + 0.6) * 0.3);
      pose.headYaw *= 1 - env;
    }
  }
  return pose;
}
