/**
 * PRADIP GAIT: procedural walk/run legs for the Pradip AOT scan.
 *
 * The rig's authored Walk/Run clips are biomechanically wrong: the knee
 * bends only while the leg is behind and loaded, and the leg swings
 * forward straight, so the foot scuffs along the ground and contact
 * (stance) is ~25 % of the walk cycle instead of ~60 %. The Run clip
 * also reuses the walk's bob (lowest when the legs are spread, i.e. in
 * flight). Tweaking those clips cannot fix the timing, so the legs are
 * synthesised here from foot trajectories:
 *
 * - stance: the foot is planted (moves back under the hip at exactly
 *   the ground speed, so it never slides) and stays on the ground;
 * - swing: the foot lifts (heel kick when running) and reaches forward;
 * - two-bone IK turns each foot target into hip flexion + knee flexion,
 *   so knee bend is a consequence of where the foot is, not a guess;
 * - hips: walk is highest at mid-stance (inverted pendulum), run is
 *   lowest at mid-stance and highest in flight (spring-mass);
 * - pelvis rotation and hip drop, a side-to-side weight shift over the
 *   stance foot, torso counter-rotation and heel-strike / toe-off foot
 *   roll.
 *
 * Pure maths, in the rig's own units (metres) and sagittal frame:
 * +x forward, +y up. Angles in radians. No three.js.
 */

export interface LegDims {
  /** Hip joint → knee (thigh) length. */
  thigh: number;
  /** Knee → ankle (shin) length. */
  shin: number;
  /** Ankle joint height above the sole with the foot flat. */
  ankle: number;
}

export interface GaitParams {
  /** Gait cycles (two steps) per second. */
  cadence: number;
  /** Distance covered per cycle (m). */
  cycle: number;
  /** Share of the cycle each foot is on the ground. */
  stance: number;
  /** Body travel while one foot is planted (m). */
  contact: number;
  /** Share of that travel the foot lands ahead of the hip. */
  ahead: number;
  /** Peak ankle lift in swing (m) and where in the swing it peaks (0..1). */
  lift: number;
  liftPeak: number;
  /** Hip height below the straight-leg rest height (m). */
  sink: number;
  /** Vertical bob amplitude (m); + = highest at mid-stance (walk), − = lowest (run). */
  bob: number;
  /** Extra hip rise in flight (m), run only. */
  flight: number;
  pelvisYaw: number;
  pelvisList: number;
  /** Side-to-side shift of the hips over the stance foot (m). */
  sway: number;
  spineYaw: number;
  /** Forward lean of the torso (rad). */
  lean: number;
  /** Foot roll: toes up at strike / heel up at toe-off (rad). */
  heelStrike: number;
  toeOff: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const frac = (x: number) => x - Math.floor(x);

/** Walk/run blend from ground speed (m/s): walking up to 2.3, running from 3.3. */
export function runWeight(speed: number) {
  return smooth((speed - 2.3) / 1.0);
}

/**
 * Gait parameters for a ground speed (m/s, rig units) and run weight.
 * Cadence follows measured human data: ~0.95 cycles/s at 1.4 m/s walking
 * rising gently with speed, ~1.4 cycles/s jogging at 4 m/s. Contact length
 * when running is capped near 0.9 m, so faster running shortens the
 * stance share, as it does in people.
 */
export function gaitParams(speed: number, runW = runWeight(speed)): GaitParams {
  const v = Math.max(0.05, speed);
  const walkCadence = 0.95 * Math.pow(v / 1.4, 0.42);
  const runCadence = 1.38 * Math.pow(Math.max(v, 1) / 4, 0.25);
  const cadence = mix(walkCadence, runCadence, runW);
  const cycle = v / cadence;
  const runStance = Math.min(0.36, 0.9 / cycle);
  const stance = mix(0.6, runStance, runW);
  const contact = cycle * stance;
  // The foot lands a little nearer the hip than it leaves (more so when
  // running), which with the heel/toe roll keeps the hips from dipping
  // into a crouch at the ends of a long stride.
  const ahead = mix(0.42, 0.36, runW);
  const pace = clamp01(v / 2);
  return {
    cadence,
    cycle,
    stance,
    contact,
    ahead,
    lift: mix(0.06 + 0.07 * pace, 0.34, runW),
    liftPeak: mix(0.42, 0.33, runW),
    sink: mix(0.01, 0.04, runW),
    bob: mix(0.008, -0.025, runW),
    flight: mix(0, 0.03, runW),
    pelvisYaw: mix(0.05 + 0.03 * pace, 0.1, runW),
    pelvisList: mix(0.035 + 0.025 * pace, 0.05, runW),
    sway: mix(0.012 + 0.012 * pace, 0.008, runW),
    // Torso relative to the pelvis: pelvis swing plus the thorax's own
    // opposite swing, so the shoulders counter-rotate in absolute terms.
    spineYaw: mix(0.11 + 0.05 * pace, 0.22, runW),
    lean: mix(0.04 + 0.03 * pace, 0.24, runW),
    // Heel strike with the toes ~17° up; heel-off at a brisk walk reaches
    // ~50° (more in a run), which lifts the ankle so the trailing leg
    // still reaches its planted toe.
    heelStrike: mix(0.3, 0.1, runW),
    toeOff: mix(0.55 + 0.35 * pace, 1.0, runW),
  };
}

export interface LegPose {
  /** Hip flexion (+ = thigh forward). */
  hip: number;
  /** Knee flexion (+ = bent; 0 straight). */
  knee: number;
  /** Foot pitch relative to the ground (+ = toes up). */
  foot: number;
  /** True while the foot carries weight. */
  stance: boolean;
  /** Ankle target relative to the hip joint (m). */
  ankleX: number;
  ankleY: number;
}

export interface GaitPose {
  /** Hip joint height above the ground (m). */
  hipHeight: number;
  /** Lateral hip shift (m, + = toward the right leg). */
  sway: number;
  /** Pelvis yaw (+ = turns left) and list (+ = right side drops). */
  pelvisYaw: number;
  pelvisList: number;
  /** Torso yaw counter to the pelvis, and forward lean. */
  spineYaw: number;
  lean: number;
  left: LegPose;
  right: LegPose;
}

/** Two-bone IK in the sagittal plane: knee bends forward (human knee). */
export function solveLeg(x: number, drop: number, dims: LegDims): { hip: number; knee: number; reached: boolean } {
  const { thigh: a, shin: b } = dims;
  const max = a + b - 1e-4;
  const min = Math.abs(a - b) + 1e-4;
  const raw = Math.hypot(x, drop);
  const d = Math.min(max, Math.max(min, raw));
  // Angle of the hip→ankle line from straight down (+ forward).
  const toTarget = Math.atan2(x, drop);
  const atHip = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
  const atKnee = Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b))));
  return { hip: toTarget + atHip, knee: Math.PI - atKnee, reached: raw <= max + 1e-6 };
}

/** Heel and toe pivots relative to the ankle (m), for the foot roll. */
export const HEEL = 0.06;
export const TOE = 0.14;

const rot = (dx: number, dy: number, a: number): [number, number] =>
  [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];

/** Foot pitch through the stance (u 0..1): heel strike settles flat,
 *  then the heel peels up before toe-off. */
function stancePitch(u: number, p: GaitParams) {
  return p.heelStrike * (1 - smooth(u / 0.18)) - p.toeOff * smooth((u - 0.62) / 0.38);
}

/** Ankle of a planted foot: the heel (pitch ≥ 0) or toe (pitch < 0) is
 *  the pivot, and the flat-foot heel moves back at ground speed. */
function plantedAnkle(u: number, p: GaitParams, dims: LegDims) {
  const heelX = p.contact * (p.ahead - u) - HEEL;
  const pitch = stancePitch(u, p);
  if (pitch >= 0) {
    const [dx, dy] = rot(HEEL, dims.ankle, pitch);
    return { x: heelX + dx, y: dy, pitch, contactX: heelX };
  }
  const [dx, dy] = rot(-TOE, dims.ankle, pitch);
  return { x: heelX + HEEL + TOE + dx, y: dy, pitch, contactX: heelX + HEEL + TOE };
}

/**
 * Foot at gait phase g (0 = this foot strikes): ankle relative to the
 * hip joint's ground projection, foot pitch, and whether it is planted.
 */
export function footPath(g: number, p: GaitParams, dims: LegDims) {
  const s = p.stance;
  if (g < s) return { ...plantedAnkle(g / s, p, dims), stance: true, u: g / s };
  const u = (g - s) / (1 - s);
  const from = plantedAnkle(1, p, dims), to = plantedAnkle(0, p, dims);
  // Lift peaks early in the swing (heel kick when running).
  const k = Math.log(0.5) / Math.log(p.liftPeak);
  return {
    // Part linear so the foot leaves already moving forward (the knee
    // folds at toe-off instead of the straight leg trailing behind).
    x: mix(from.x, to.x, 0.55 * smooth(u) + 0.45 * u),
    y: mix(from.y, to.y, u) + p.lift * Math.sin(Math.PI * Math.pow(u, k)) * smooth(u / 0.12),
    // Toes stay down off the ground, then come up for the next strike.
    pitch: mix(-p.toeOff, p.heelStrike, smooth((u - 0.15) / 0.75)),
    contactX: NaN,
    stance: false,
    u,
  };
}

/**
 * The full pose at gait phase `phase` (0..1, left foot strikes at 0,
 * right at 0.5).
 */
export function gaitPose(phase: number, p: GaitParams, dims: LegDims): GaitPose {
  const reach = dims.thigh + dims.shin;
  const s = p.stance;
  const gL = frac(phase), gR = frac(phase + 0.5);
  const fL = footPath(gL, p, dims), fR = footPath(gR, p, dims);
  // Hip height: a designed bob around the sunk rest height…
  const midL = frac(gL - s / 2), midR = frac(gR - s / 2);
  const toMid = Math.min(Math.min(midL, 1 - midL), Math.min(midR, 1 - midR)); // 0 at either mid-stance
  let hip = dims.ankle + reach - p.sink + p.bob * Math.cos(Math.min(1, toMid / 0.25) * Math.PI);
  // …plus a lift in flight (neither foot down), running only.
  if (!fL.stance && !fR.stance && p.flight > 0) {
    const flightLen = Math.max(1e-3, 0.5 - s);
    const into = frac(gL - s) < 0.5 ? frac(gL - s) : frac(gR - s);
    hip += p.flight * Math.sin(Math.PI * Math.min(1, into / flightLen));
  }
  // …never higher than a planted leg can reach, so planted feet stay on
  // the ground (this is also what makes the hips dip at double support).
  // A swinging leg eases the same limit in before it lands and out after
  // it leaves, so the hips never jump when a foot touches down.
  const legReach = (f: ReturnType<typeof footPath>) => reach * (f.stance ? 0.995 : mix(0.995, 0.94, smooth(f.u / 0.3) * smooth((1 - f.u) / 0.3)));
  const capped = (f: ReturnType<typeof footPath>) => {
    const cap = f.y + Math.sqrt(Math.max(0, (reach * 0.995) ** 2 - f.x * f.x));
    const w = f.stance ? 1 : Math.max(smooth((f.u - 0.55) / 0.45), 1 - smooth(f.u / 0.3));
    return cap < hip ? mix(hip, cap, w) : hip;
  };
  hip = Math.min(capped(fL), capped(fR)); // order-independent: left/right stay mirror images
  const leg = (f: ReturnType<typeof footPath>): LegPose => {
    let y = f.y;
    // A swinging leg never locks straight: lift the foot instead.
    if (!f.stance) {
      const maxDrop = Math.sqrt(Math.max(0, legReach(f) ** 2 - f.x * f.x));
      y = Math.max(y, hip - maxDrop);
    }
    const r = solveLeg(f.x, hip - y, dims);
    return { hip: r.hip, knee: r.knee, foot: f.pitch, stance: f.stance, ankleX: f.x, ankleY: y };
  };
  // Left stance centres on gL = s/2: pelvis turns so the forward hip
  // leads, drops on the swing side, and the weight shifts over the
  // planted foot.
  const twoPi = Math.PI * 2;
  return {
    hipHeight: hip,
    sway: -p.sway * Math.cos(twoPi * (gL - s / 2)),
    pelvisYaw: -p.pelvisYaw * Math.cos(twoPi * gL),
    pelvisList: p.pelvisList * Math.cos(twoPi * (gL - s / 2)),
    spineYaw: p.spineYaw * Math.cos(twoPi * gL),
    lean: p.lean,
    left: leg(fL),
    right: leg(fR),
  };
}
