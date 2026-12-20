import { MathUtils, Vector3 } from 'three';
import { accelPush, brakeReverseFeel, controlHeaviness, flapGearDrag, gCamera, landingBounce, liftFloat, runwayBumpM, spoolLagRate, stallBuffet } from './rideFeel';

/**
 * Round 77 — fixed-wing aircraft flight model (Master Directive
 * §6). Pure logic, no rendering: Explore owns models/cameras,
 * this module owns the aerodynamics so they can be unit-tested
 * without a scene.
 *
 * Experience feature like the helicopter: two neutral-livery
 * aircraft parked beside the real Mahendranagar airstrip (OSM
 * runway way 27281293, 17/35, 884x30 m, ground surface — see
 * docs/areas/AREA-011-GEOGRAPHIC-REFERENCE.md). No airline, terminal,
 * hangar, taxiway or airport building is invented; the parked
 * positions are gameplay placement beside the evidenced strip,
 * not a surveyed claim.
 *
 * Conventions match the scene: forward is -Z at yaw 0, heading
 * degrees = -yaw (0 = north), pitch > 0 is nose up, roll > 0
 * banks LEFT (right wing up, as in playerMotion.ts). Input
 * roll/rudder > 0 means bank/turn RIGHT.
 *
 * Model: point-mass aerodynamics. Lift/drag from dynamic
 * pressure x wing area x coefficients; CL from angle of attack
 * with a stall break past the critical alpha; drag polar +
 * gear + airbrake terms; thrust with engine spool lag (jet
 * spools slower than the prop); flight-surface authority
 * scaling with airspeed; coordinated turn from bank; ground
 * roll with dirt-surface rolling friction, nose-wheel steering
 * and tyre lateral grip; rotation at Vr; flare is pilot pitch
 * trading speed for sink; touchdown classification like the
 * helicopter's; gear transit with drag and gear-up damage;
 * wind acts on airspeed, turbulence is a deterministic
 * (seedless, no shared RNG stream) gust field scaled by the
 * existing weather state. People are never harmed; a crash
 * leaves the player to wake unhurt (Phase 6 rule).
 */

export type AircraftClass = 'prop' | 'jet';

export interface AircraftSpec {
  label: string;
  massKg: number;
  wingAreaM2: number;
  maxThrustN: number;
  /** 1/s spool damping toward the throttle lever. */
  spoolRate: number;
  /** Throttle lever travel rate, fraction per second. */
  throttleRate: number;
  clMax: number;
  cd0: number;
  /** Model origin height when the gear touches flat ground. */
  groundHeightM: number;
  wingspanM: number;
  lengthM: number;
  /** FIGHTER: dry (military power) thrust. When set, `maxThrustN` is
   *  full afterburner and the last `abFrom` of throttle travel lights it. */
  dryThrustN?: number;
  /** Throttle fraction where the afterburner detent starts (default 0.8). */
  abFrom?: number;
  /** Handling: max roll / pitch rate (rad/s at full authority), hands-off
   *  roll and pitch stability, attitude limits (rad), rudder yaw rate. */
  handling?: {
    rollRate: number; pitchRate: number;
    rollStability: number; pitchStability: number;
    maxBank: number; maxPitchUp: number; maxPitchDown: number;
    yawRate: number;
  };
  /** Induced-drag factor k in Cd = Cd0 + k·Cl² (default 0.055). Low
   *  aspect-ratio fighter wings bleed far more energy at high alpha. */
  inducedK?: number;
  /** Transonic drag rise: extra Cd per Mach above `waveFromMach`. */
  waveDrag?: number;
  waveFromMach?: number;
  /** Thrust lapse with airspeed: factor = clamp(1 - v/lapseV, lapseMin, 1). */
  thrustLapseV?: number;
  thrustLapseMin?: number;
}

/** Light trainer handling (the pre-fighter defaults, unchanged). */
const DEFAULT_HANDLING = {
  rollRate: 1.2, pitchRate: 0.45, rollStability: 1.1, pitchStability: 1.4,
  maxBank: 1.2, maxPitchUp: 0.85, maxPitchDown: 0.9, yawRate: 0.24,
} as const;
const SPEED_OF_SOUND = 340;

export const AIRCRAFT_SPECS: Record<AircraftClass, AircraftSpec> = {
  // Light piston trainer class (generic, no make/model claim).
  prop: {
    label: 'Light prop trainer', massKg: 1000, wingAreaM2: 17.5,
    maxThrustN: 4800, spoolRate: 1.5, throttleRate: 0.5,
    clMax: 1.6, cd0: 0.04, groundHeightM: 1.15,
    wingspanM: 11, lengthM: 8.2,
  },
  // FIGHTER JET: US single-engine multirole fighter class (generic
  // airframe, no make/model claim). Combat weight ~12 t, 27.9 m² wing,
  // ~76 kN dry / ~129 kN with afterburner (T/W > 1), fly-by-wire roll
  // ~180°/s that holds the bank hands-off, rotation ~265 km/h, and a
  // transonic drag rise that tops it out near Mach 0.9 at low level
  // (keeps the streamed district world ahead of the jet).
  jet: {
    label: 'Fighter jet', massKg: 12000, wingAreaM2: 27.9,
    maxThrustN: 129000, dryThrustN: 76000, abFrom: 0.8,
    spoolRate: 0.55, throttleRate: 0.6,
    clMax: 1.6, cd0: 0.024, groundHeightM: 1.65,
    wingspanM: 9.8, lengthM: 15,
    handling: {
      rollRate: 3.1, pitchRate: 0.95, rollStability: 0.12, pitchStability: 0.35,
      maxBank: 1.45, maxPitchUp: 1.25, maxPitchDown: 1.2, yawRate: 0.3,
    },
    inducedK: 0.12, // AR ≈ 3.4, e ≈ 0.78
    waveDrag: 0.55, waveFromMach: 0.82,
    thrustLapseV: 900, thrustLapseMin: 0.75,
  },
};

const GRAVITY = 9.81;
const RHO = 1.225;
const STEP = 1 / 120;
const ALPHA_CRIT = 0.27; // rad, stall break
const control = (v: number) => (Number.isFinite(v) ? MathUtils.clamp(v, -1, 1) : 0);

/** Stall speed (level, 1 g) from wing loading and CLmax. */
export function stallSpeed(spec: AircraftSpec): number {
  return Math.sqrt((2 * spec.massKg * GRAVITY) / (RHO * spec.wingAreaM2 * spec.clMax));
}
/** Rotation speed Vr: rotate just above the stall. */
export function rotationSpeed(spec: AircraftSpec): number {
  return stallSpeed(spec) * 1.12;
}

export type AircraftTouchdownKind = 'gentle' | 'firm' | 'hard' | 'crash';

/**
 * Classify a fixed-wing touchdown from sink rate, bank, pitch,
 * lateral drift and gear state. Gear-up arrivals always damage
 * the airframe; only violent arrivals crash. The player always
 * wakes unhurt.
 */
export function assessAircraftTouchdown(
  sinkMs: number, rollRad: number, pitchRad: number,
  lateralMs: number, gearDown: boolean,
): { kind: AircraftTouchdownKind; damage: number } {
  // R88 QA: NaN inputs fell through every comparison to 'gentle'.
  if (![sinkMs, rollRad, pitchRad, lateralMs].every(Number.isFinite)) {
    return { kind: 'crash', damage: 1 };
  }
  const sink = Math.abs(Math.min(0, sinkMs));
  const bank = Math.abs(rollRad), drift = Math.abs(lateralMs);
  if (sink > 6 || bank > 0.55 || pitchRad < -0.22 || drift > 9) {
    return { kind: 'crash', damage: 1 };
  }
  if (!gearDown) {
    // Belly landing: survivable at low sink, always costly.
    return sink > 3.2
      ? { kind: 'hard', damage: 0.65 }
      : { kind: 'hard', damage: 0.45 };
  }
  if (sink > 3.4 || bank > 0.34 || drift > 5) return { kind: 'hard', damage: 0.3 };
  if (sink > 1.9 || bank > 0.18 || drift > 2.6) return { kind: 'firm', damage: 0.08 };
  return { kind: 'gentle', damage: 0 };
}

export interface RunwayAnchor {
  x: number; z: number; yaw: number;
  lengthM: number; widthM: number;
}

export interface RunwayGuidance {
  /** Signed metres along the runway from its centre (+ = past centre toward the far end). */
  alongM: number;
  /** Signed lateral offset from centreline (+ = right of the runway heading). */
  lateralM: number;
  /** Heading error vs runway heading, degrees -180..180 (+ = nose right of runway). */
  headingErrorDeg: number;
  /** Runway compass heading, degrees 0..360. */
  runwayHeadingDeg: number;
  onRunway: boolean;
  aligned: boolean;
}

/** Landing/takeoff guidance relative to the real strip centreline. */
export function runwayGuidance(
  x: number, z: number, yaw: number, runway: RunwayAnchor,
): RunwayGuidance {
  const fx = -Math.sin(runway.yaw), fz = -Math.cos(runway.yaw);
  const rx = Math.cos(runway.yaw), rz = -Math.sin(runway.yaw);
  const dx = x - runway.x, dz = z - runway.z;
  const alongM = dx * fx + dz * fz;
  const lateralM = dx * rx + dz * rz;
  let err = (-(yaw - runway.yaw) * 180) / Math.PI;
  err = ((err + 540) % 360) - 180;
  const runwayHeadingDeg = ((-runway.yaw * 180) / Math.PI % 360 + 360) % 360;
  return {
    alongM, lateralM, headingErrorDeg: err, runwayHeadingDeg,
    onRunway: Math.abs(alongM) <= runway.lengthM / 2 && Math.abs(lateralM) <= runway.widthM / 2,
    aligned: Math.abs(err) < 8 && Math.abs(lateralM) < runway.widthM / 2,
  };
}

export interface AircraftInput {
  /** Throttle lever rate: +1 = advance, -1 = retard. */
  throttle: number;
  /** Elevator: +1 = nose up. */
  pitch: number;
  /** Aileron: +1 = bank right. */
  roll: number;
  /** Rudder / nose-wheel steering: +1 = right. */
  yaw: number;
  /** Wheel brakes on ground, airbrake in flight. */
  brake?: boolean;
  /** Hold-to-level assist (wings level, pitch to trim). */
  level?: boolean;
}

export class AircraftPhysics {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** Throttle lever 0..1 (pilot setting, persists). */
  throttle = 0;
  /** Actual engine output 0..1 after spool lag. */
  spool = 0;
  engineOn = false;
  engineFailed = false;
  gearDown = true;
  /** Gear position 0 (up) .. 1 (down/locked); drag scales with it. */
  gearTransit = 1;
  /** Round 81 flaps: lever target 0 / 0.5 / 1, actual position
   *  transits over ~3 s; lift up, drag up, stall speed down. */
  flapTarget = 0;
  flap = 0;
  grounded = true;
  crashed = false;
  crashReason = '';
  damage = 0;
  /** Air-relative speed, m/s. */
  airspeed = 0;
  groundSpeed = 0;
  verticalSpeed = 0;
  alpha = 0;
  loadFactor = 1;
  stalled = false;
  stallWarning = false;
  lastTouchdown: AircraftTouchdownKind | null = null;
  /** Smoothed control deflections -1..1 (surface animation). */
  elevator = 0;
  aileron = 0;
  rudder = 0;
  /** Ambient wind, m/s world XZ (from the weather system). */
  readonly wind = new Vector3();
  /** Turbulence intensity 0..1 (from weather wind/rain). */
  turbulence = 0;
  /** FIGHTER: afterburner light-up 0..1 (flame FX, HUD 'AB'). */
  afterburner01 = 0;
  /** FIGHTER: Mach number (true airspeed / 340 m/s). */
  mach = 0;
  /** ROUND 102 feel state for camera/sound/FX. */
  buffet01 = 0; push01 = 0; bumpM = 0; float01 = 0;
  gOffsetM = 0; heaviness01 = 0; dragNoise01 = 0;
  tyreSmoke01 = 0; brakeJudder01 = 0; reverseRoar01 = 0;
  private prevGroundSpeed = 0; private travelM = 0; private bounceCooldown = 0;
  private pitchRate = 0;
  private rollRate = 0;
  private time = 0;
  private accumulator = 0;
  readonly spec: AircraftSpec;

  constructor(readonly kind: AircraftClass) {
    this.spec = AIRCRAFT_SPECS[kind];
    this.position.y = this.spec.groundHeightM;
  }

  get agl() { return Math.max(0, this.position.y - this.spec.groundHeightM); }
  get heading() { return ((-this.yaw * 180) / Math.PI % 360 + 360) % 360; }
  get stallSpeedMs() {
    return stallSpeed(this.spec) * (1 - 0.12 * this.flap)
      / Math.sqrt(Math.max(0.4, Math.cos(this.roll)));
  }
  /** Cycle flap lever 0 → ½ → full → 0; returns the new target. */
  cycleFlaps(): number {
    this.flapTarget = this.flapTarget < 0.25 ? 0.5 : this.flapTarget < 0.75 ? 1 : 0;
    return this.flapTarget;
  }
  get rotationSpeedMs() { return rotationSpeed(this.spec); }
  get gearMoving() { return Math.abs(this.gearTransit - (this.gearDown ? 1 : 0)) > 0.01; }

  setEngine(on: boolean) {
    if (this.crashed || this.engineFailed) { this.engineOn = false; return; }
    this.engineOn = on;
  }

  /** Gear lever. Retraction is refused on the ground (weight-on-wheels). */
  setGear(down: boolean): boolean {
    if (!down && this.grounded) return false;
    if (this.crashed) return false;
    this.gearDown = down;
    return true;
  }

  applyDamage(amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0 || this.crashed) return false;
    this.damage = MathUtils.clamp(this.damage + amount, 0, 1);
    if (this.damage >= 1 && !this.engineFailed) {
      this.engineFailed = true;
      this.engineOn = false;
      return true;
    }
    return false;
  }

  crash(reason: string) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.damage = 1;
    this.engineOn = false;
    this.velocity.set(0, 0, 0);
    this.airspeed = this.groundSpeed = this.verticalSpeed = 0;
    this.pitchRate = this.rollRate = 0;
  }

  update(dt: number, raw: AircraftInput) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const input: AircraftInput = {
      throttle: control(raw.throttle), pitch: control(raw.pitch),
      roll: control(raw.roll), yaw: control(raw.yaw),
      brake: !!raw.brake, level: !!raw.level,
    };
    this.accumulator += Math.min(dt, 0.25);
    while (this.accumulator + 1e-10 >= STEP) {
      this.step(input);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
  }

  private step(input: AircraftInput) {
    const spec = this.spec;
    this.time += STEP;
    // Throttle lever + engine spool lag (jet spools slower).
    this.throttle = MathUtils.clamp(
      this.throttle + input.throttle * spec.throttleRate * STEP, 0, 1);
    const spoolTarget = this.engineOn && !this.crashed
      ? this.throttle * (1 - this.damage * 0.35) : 0;
    this.spool = MathUtils.damp(this.spool, spoolTarget, spoolLagRate(this.kind, this.spool, spoolTarget > this.spool), STEP); // R102 spool lag
    // Gear transit ~4 s end to end.
    this.gearTransit = MathUtils.clamp(
      this.gearTransit + (this.gearDown ? 1 : -1) * STEP / 4, 0, 1);
    // Round 81 flap transit ~3 s end to end.
    this.flap = MathUtils.clamp(
      this.flap + MathUtils.clamp(this.flapTarget - this.flap, -STEP / 3, STEP / 3), 0, 1);
    if (this.crashed) return;

    // Smoothed surface deflections.
    // R102 control heaviness at speed / mush near stall.
    const heavy = controlHeaviness(this.airspeed, this.stallSpeedMs);
    this.heaviness01 = heavy.heaviness;
    const surfRate = 7 * heavy.rateMul;
    this.elevator = MathUtils.damp(this.elevator, input.pitch, surfRate, STEP);
    this.aileron = MathUtils.damp(this.aileron, input.roll, surfRate, STEP);
    this.rudder = MathUtils.damp(this.rudder, input.yaw, surfRate, STEP);

    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // Horizontal forward/right unit vectors (forward = -Z at yaw 0).
    const fx = -sinY, fz = -cosY, rx = cosY, rz = -sinY;
    const airVx = this.velocity.x - this.wind.x;
    const airVz = this.velocity.z - this.wind.z;
    const airVy = this.velocity.y;
    const forwardAir = airVx * fx + airVz * fz;
    this.airspeed = Math.hypot(airVx, airVy, airVz);
    this.groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.verticalSpeed = this.velocity.y;

    // Angle of attack: pitch minus flight-path angle.
    const flightPath = Math.atan2(airVy, Math.max(1, forwardAir));
    this.alpha = this.grounded
      ? Math.max(0, this.pitch)
      : MathUtils.clamp(this.pitch - flightPath, -0.5, 0.7);
    const vs = this.stallSpeedMs;
    this.stallWarning = !this.grounded
      && (this.alpha > ALPHA_CRIT * 0.78 || this.airspeed < vs * 1.15);
    this.stalled = !this.grounded && this.alpha > ALPHA_CRIT && this.airspeed > 4;

    // Aerodynamic coefficients.
    let cl = 0.3 + 4.2 * this.alpha + this.flap * 0.35;
    if (this.alpha > ALPHA_CRIT) {
      // Stall break: lift falls off past the critical alpha.
      cl = Math.max(0.25, spec.clMax - (this.alpha - ALPHA_CRIT) * 3.2);
    }
    cl = MathUtils.clamp(cl, -0.5, spec.clMax);
    this.mach = this.airspeed / SPEED_OF_SOUND;
    const wave = spec.waveDrag ? spec.waveDrag * Math.max(0, this.mach - (spec.waveFromMach ?? 0.82)) : 0;
    const cd = spec.cd0 + wave + (spec.inducedK ?? 0.055) * cl * cl
      + 0.028 * this.gearTransit + 0.03 * this.flap
      + (input.brake && !this.grounded ? 0.07 : 0)
      + (this.stalled ? 0.09 : 0);
    const q = 0.5 * RHO * this.airspeed * this.airspeed;
    // Ground effect: within a wingspan of the surface the wing
    // cushions the arrival — this is what makes the flare work.
    const groundEffect = 1 + 0.14 * MathUtils.clamp(1 - this.agl / spec.wingspanM, 0, 1);
    const liftAccel = ((q * spec.wingAreaM2 * cl) / spec.massKg) * groundEffect;
    const dragAccel = (q * spec.wingAreaM2 * cd) / spec.massKg;
    this.loadFactor = liftAccel / GRAVITY;
    // R102 buffet / G / float / drag noise / push / runway bumps.
    this.buffet01 = stallBuffet(this.alpha, this.stalled, this.airspeed);
    this.gOffsetM = gCamera(this.loadFactor).offsetM;
    this.float01 = liftFloat(this.airspeed, this.rotationSpeedMs, this.agl, spec.wingspanM);
    this.dragNoise01 = flapGearDrag(this.flap, this.gearTransit, this.airspeed, this.gearMoving);
    const longAccel = (this.groundSpeed - this.prevGroundSpeed) / STEP;
    this.prevGroundSpeed = this.groundSpeed;
    this.push01 = accelPush(MathUtils.clamp(longAccel, -8, 8));
    this.travelM += this.groundSpeed * STEP;
    this.bumpM = runwayBumpM(this.travelM, this.groundSpeed, !this.grounded);
    const brf = brakeReverseFeel(!!input.brake, this.groundSpeed, this.kind, this.spool);
    this.brakeJudder01 = brf.judder; this.reverseRoar01 = brf.roar;
    this.tyreSmoke01 = Math.max(0, this.tyreSmoke01 - STEP * .8);
    this.bounceCooldown = Math.max(0, this.bounceCooldown - STEP);

    // Thrust along the nose; prop thrust fades with airspeed.
    const thrustFactor = this.kind === 'prop'
      ? MathUtils.clamp(1 - this.airspeed / 105, 0.32, 1)
      : MathUtils.clamp(1 - this.airspeed / (spec.thrustLapseV ?? 420), spec.thrustLapseMin ?? 0.72, 1);
    // FIGHTER: dry power up to the afterburner detent, then reheat
    // adds the rest of the thrust over the last stretch of travel.
    let thrustN = this.spool * spec.maxThrustN;
    if (spec.dryThrustN) {
      const abFrom = spec.abFrom ?? 0.8;
      const ab = MathUtils.clamp((this.spool - abFrom) / (1 - abFrom), 0, 1);
      this.afterburner01 = ab;
      thrustN = this.spool <= abFrom
        ? spec.dryThrustN * (this.spool / abFrom)
        : spec.dryThrustN + (spec.maxThrustN - spec.dryThrustN) * ab;
    }
    const thrustAccel = (thrustN * thrustFactor) / spec.massKg;

    // Flight-surface authority scales with dynamic pressure.
    const authority = MathUtils.clamp((this.airspeed / vs) ** 2, 0, 1.1);

    if (this.grounded) {
      // Rotation: nose rises only near/above Vr with elevator up.
      const canRotate = this.airspeed > this.rotationSpeedMs * 0.82;
      const pitchTarget = canRotate && input.pitch > 0 ? 0.17 * input.pitch : 0;
      this.pitch = MathUtils.damp(this.pitch, pitchTarget, 2.2, STEP);
      this.roll = MathUtils.damp(this.roll, 0, 4, STEP);
      this.pitchRate = this.rollRate = 0;
      // Nose-wheel steering + rudder: authority grows then fades
      // as the rudder takes over; yaw sign: input right = yaw down.
      const steer = MathUtils.clamp(this.groundSpeed / 7, 0, 1)
        * (1 - MathUtils.clamp((this.groundSpeed - 26) / 40, 0, 0.55));
      this.yaw -= input.yaw * 0.5 * steer * STEP;
      this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));

      // Ground roll: thrust - aero drag - rolling friction (dirt
      // strip) - brakes; lift unloads the wheels as speed builds.
      const normalFrac = MathUtils.clamp(1 - liftAccel / GRAVITY, 0, 1);
      const belly = this.gearTransit < 0.5;
      const friction = (belly ? 0.55 : 0.045) * GRAVITY * normalFrac
        + (input.brake && !belly ? 3.4 * normalFrac : 0);
      const forwardGround = this.velocity.x * fx + this.velocity.z * fz;
      const lateralGround = this.velocity.x * rx + this.velocity.z * rz;
      let accel = thrustAccel * Math.cos(this.pitch) - dragAccel;
      if (forwardGround > 0.05) accel -= friction;
      else if (accel < friction * 0.6 && this.spool < 0.08) accel = 0; // parked, no creep
      let nextForward = Math.max(0, forwardGround + accel * STEP);
      if (input.brake && nextForward < 0.4 && this.throttle < 0.1) nextForward = 0;
      // Tyres kill lateral drift quickly (grip), belly slides more.
      const nextLateral = lateralGround * Math.exp(-(belly ? 1.2 : 6) * STEP);
      this.velocity.x = fx * nextForward + rx * nextLateral;
      this.velocity.z = fz * nextForward + rz * nextLateral;
      this.velocity.y = 0;
      this.position.x += this.velocity.x * STEP;
      this.position.z += this.velocity.z * STEP;
      this.position.y = spec.groundHeightM;
      this.groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      this.verticalSpeed = 0;
      // Liftoff: lift carries the weight with the nose rotated,
      // or excess speed floats it off even flat.
      if (liftAccel > GRAVITY * 1.01 && (this.pitch > 0.045 || this.airspeed > this.rotationSpeedMs * 1.18)) {
        this.grounded = false;
        this.velocity.y = Math.max(0.4, (liftAccel - GRAVITY) * 0.12);
        this.lastTouchdown = null;
      }
      return;
    }

    // --- Airborne attitude dynamics ---
    const level = input.level;
    let pitchInput = level ? MathUtils.clamp(-this.pitch * 2.2, -1, 1) : input.pitch;
    // FIGHTER fly-by-wire alpha limiter: back-stick authority fades
    // as the wing nears the stall, so a hard pull turns instead of
    // departing (the trainer keeps the raw, stallable elevator).
    if (spec.handling && pitchInput > 0) {
      const onset = ALPHA_CRIT * 0.8;
      pitchInput *= MathUtils.clamp(1 - (this.alpha - onset) / (ALPHA_CRIT - onset), 0, 1);
      // Landing law (gear down, landing power, inside a wingspan of the runway): once
      // the sink is arrested, more back-stick no longer raises the nose,
      // so the flare settles the jet on instead of ballooning it up.
      if (this.gearTransit > 0.5 && this.agl < spec.wingspanM && this.throttle < 0.6) {
        pitchInput *= MathUtils.clamp(-(this.velocity.y + 0.3) / 1.2, 0, 1);
      }
    }
    const rollInput = level ? MathUtils.clamp(this.roll * 2.4, -1, 1) : input.roll;
    // Elevator: pitch rate from authority, pitch stability toward
    // trim, stall nose-drop.
    // FIGHTER: fly-by-wire landing gains with the gear down (the real
    // switch from up-and-away to take-off/landing control laws): calmer
    // pitch and roll so the flare holds instead of ballooning.
    const base = spec.handling ?? DEFAULT_HANDLING;
    const H = spec.handling && this.gearTransit > 0.5
      ? { ...base, pitchRate: base.pitchRate * 0.5, pitchStability: Math.max(1.2, base.pitchStability), rollRate: base.rollRate * 0.55, rollStability: Math.max(0.6, base.rollStability) }
      : base;
    const pitchRateTarget = pitchInput * H.pitchRate * authority
      - (this.pitch - 0.02) * H.pitchStability * Math.min(1, authority)
      - (this.stalled ? 0.55 : 0);
    this.pitchRate = MathUtils.damp(this.pitchRate, pitchRateTarget, 3.2, STEP);
    this.pitch = MathUtils.clamp(this.pitch + this.pitchRate * STEP, -H.maxPitchDown, H.maxPitchUp);
    // Aileron: roll right = roll decreases (scene convention);
    // dihedral stability gently levels the wings hands-off.
    const rollRateTarget = -rollInput * H.rollRate * authority
      - this.roll * H.rollStability * Math.min(1, authority);
    this.rollRate = MathUtils.damp(this.rollRate, rollRateTarget, 3.4, STEP);
    this.roll = MathUtils.clamp(this.roll + this.rollRate * STEP, -H.maxBank, H.maxBank);
    // Coordinated turn from bank + rudder yaw.
    const turnRate = (GRAVITY * Math.tan(this.roll)) / Math.max(14, this.airspeed)
      * (this.stalled ? 0.35 : 1);
    this.yaw += (turnRate - input.yaw * H.yawRate * authority) * STEP;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));

    // --- Airborne forces ---
    // Lift acts perpendicular to the wings: up, tilted toward
    // the low wing (bank left = roll > 0 tilts lift left).
    const liftX = -rx * Math.sin(this.roll) * liftAccel;
    const liftZ = -rz * Math.sin(this.roll) * liftAccel;
    const liftY = Math.cos(this.roll) * liftAccel;
    // Drag opposes the air-relative velocity.
    const inv = this.airspeed > 0.1 ? dragAccel / this.airspeed : 0;
    // Thrust along the nose (pitch + yaw).
    const noseX = fx * Math.cos(this.pitch), noseZ = fz * Math.cos(this.pitch);
    const noseY = Math.sin(this.pitch);
    // Deterministic turbulence: layered sines, no RNG stream.
    const turb = this.turbulence * MathUtils.clamp(this.airspeed / 45, 0.25, 1.4);
    const t = this.time;
    const gustY = turb * (Math.sin(t * 2.3) * 0.9 + Math.sin(t * 5.7 + 1.3) * 0.55);
    const gustLat = turb * (Math.sin(t * 1.9 + 0.7) * 0.7 + Math.sin(t * 4.3) * 0.4);
    if (turb > 0.01) {
      this.rollRate += Math.sin(t * 3.1 + 2.0) * turb * 0.12 * STEP * 8;
      this.pitchRate += Math.sin(t * 2.6) * turb * 0.05 * STEP * 8;
    }

    this.velocity.x += (liftX - airVx * inv + noseX * thrustAccel + rx * gustLat) * STEP;
    this.velocity.z += (liftZ - airVz * inv + noseZ * thrustAccel + rz * gustLat) * STEP;
    this.velocity.y += (liftY - airVy * inv + noseY * thrustAccel - GRAVITY + gustY) * STEP;
    this.position.addScaledVector(this.velocity, STEP);
    this.groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.verticalSpeed = this.velocity.y;

    // Touchdown / ground contact: never through the ground.
    if (this.position.y <= spec.groundHeightM) {
      this.position.y = spec.groundHeightM;
      const lateral = this.velocity.x * rx + this.velocity.z * rz;
      const touchdown = assessAircraftTouchdown(
        this.velocity.y, this.roll, this.pitch, lateral, this.gearTransit > 0.85);
      this.lastTouchdown = touchdown.kind;
      if (touchdown.kind === 'crash') {
        this.crash(this.gearTransit <= 0.85 && this.velocity.y > -6
          ? 'Gear-up arrival too hard'
          : 'Hard landing: sink rate too high — flare before touchdown');
        return;
      }
      if (touchdown.damage > 0) this.applyDamage(touchdown.damage);
      // R102 firm arrival at speed bounces once, tyres smoke on spin-up.
      const bounce = landingBounce(this.velocity.y, this.groundSpeed, touchdown.kind);
      this.tyreSmoke01 = Math.max(this.tyreSmoke01, bounce.tyreSmoke);
      if (bounce.bounceVy > 0 && this.bounceCooldown === 0) {
        this.bounceCooldown = 2.5;
        this.position.y = spec.groundHeightM + .02;
        this.velocity.y = bounce.bounceVy;
        this.verticalSpeed = bounce.bounceVy;
        this.pitch = Math.min(this.pitch, 0.1);
        this.roll = 0;
        return;
      }
      this.grounded = true;
      this.velocity.y = 0;
      this.verticalSpeed = 0;
      this.pitch = Math.min(this.pitch, 0.1);
      this.roll = 0;
      this.stalled = false;
      this.stallWarning = false;
    }
  }
}
