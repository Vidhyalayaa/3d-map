import type { NepaliArchetypeId } from './nepaliCast';
import { CAST_PROFILES, type CastProfile } from './castRealism';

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

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

/**
 * Greeting envelope: smooth raise over 0.35 s, hold, smooth
 * lower over the last 0.45 s. 0 outside the window — the arm
 * never snaps up or drops.
 */
export function greetingEnvelope(elapsed: number, duration = GREET_DURATION): number {
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= duration) return 0;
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
  if (!Number.isFinite(speed) || speed <= 0 || nominal <= 0) return running ? 0.5 : 0.25;
  const ratio = speed / nominal;
  return running
    ? Math.min(2.2, Math.max(0.5, ratio))
    : Math.min(2.6, Math.max(0.25, ratio));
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
}

export interface CloseUpPose {
  chestPitch: number;
  chestRoll: number;
  /** ROUND 91: shoulder counter-rotation against the hips (rotateY). */
  chestYaw: number;
  headPitch: number;
  headYaw: number;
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
}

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
): CloseUpPose {
  const { time, speed } = input;
  const phase = ((input.phase % 1) + 1) % 1;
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

  // Idle weight shift + wandering gaze (degree-scale, slow).
  const shift = Math.sin(time * 0.45) * idle;
  const gaze = Math.sin(time * 0.23) * 0.05 * idle;

  // Locomotion polish, counter-phased like a real gait: arms
  // swing opposite their same-side leg, elbows bend a little
  // more on the forward swing, the swing knee lifts, and the
  // ankle rolls heel-to-toe through stance.
  const swingAmp = (0.07 + runFactor * 0.10) * moving * profile.armSwing;
  const swingL = Math.sin(gait);
  const swingR = Math.sin(gait + Math.PI);
  const kneeAmp = (0.10 + runFactor * 0.16) * moving * (0.6 + profile.bounce * 0.4);
  const ankleAmp = (0.08 + runFactor * 0.06) * moving;

  const pose: CloseUpPose = {
    // R86: profile stoop (elders lean, police upright) rides the
    // breathing pitch; chest roll carries the profile bounce.
    chestPitch: breath * breathAmp + runFactor * 0.09 + moving * 0.02 + profile.stoop,
    chestRoll: shift * 0.02 + Math.sin(gait) * 0.025 * moving * profile.bounce,
    // ROUND 91: shoulders counter-rotate against the pelvis each
    // stride (the clip alone reads stiff/robotic from the front),
    // head bobs twice per cycle and counter-yaws a hint so gaze
    // stays steadier than the chest, elbows keep a natural idle
    // bend + carry angle instead of hanging dead straight.
    chestYaw: Math.sin(gait) * 0.055 * moving * profile.armSwing,
    headPitch: -breath * breathAmp * 0.4 - runFactor * 0.04
      + Math.sin(gait * 2 + 0.6) * 0.014 * moving * profile.bounce,
    headYaw: gaze - Math.sin(gait) * 0.02 * moving,
    shoulderL: -swingL * swingAmp,
    shoulderR: -swingR * swingAmp,
    armRollL: 0.05 + 0.02 * moving,
    armRollR: -0.05 - 0.02 * moving,
    elbowL: -0.07 * idle - 0.12 * moving * Math.max(0, swingL) - 0.05 * moving,
    elbowR: -0.07 * idle - 0.12 * moving * Math.max(0, swingR) - 0.05 * moving,
    kneeL: kneeAmp * Math.pow(Math.max(0, Math.sin(gait - 0.7)), 1.5),
    kneeR: kneeAmp * Math.pow(Math.max(0, Math.sin(gait + Math.PI - 0.7)), 1.5),
    ankleL: ankleAmp * Math.sin(gait + 0.9),
    ankleR: ankleAmp * Math.sin(gait + Math.PI + 0.9),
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
      pose.headYaw *= 1 - env;
    }
  }
  return pose;
}
