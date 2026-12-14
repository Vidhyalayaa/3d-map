import { MathUtils, Vector3 } from 'three';
import { freshSpring, heliVibration, pendulumStep, rotorWash, spoolShake, springStep, torqueYawBias, type SpringState } from './rideFeel';

export interface HelicopterInput {
  /** Positive tilts the nose forward; lateral positive moves right. */
  forward: number;
  lateral: number;
  /** Positive rotates left, matching the scene's -Z forward convention. */
  yaw: number;
  /** Collective: positive climbs, negative descends; release settles into a gentle sink. */
  lift: number;
  boost?: boolean;
}

export type TouchdownKind = 'gentle' | 'firm' | 'hard' | 'crash';

/** OVERHAUL PHASE 7 (§13): classify a touchdown from descent rate,
 *  horizontal speed and tilt. Firm/hard arrivals damage the airframe
 *  instead of the old binary gentle-or-crash; only truly violent
 *  arrivals crash. The player always wakes unhurt (Phase 6 rule). */
export function assessTouchdown(verticalSpeed: number, horizontalSpeed: number, tilt: number):
  { kind: TouchdownKind; damage: number } {
  // R88 QA: NaN inputs fell through every comparison to 'gentle'.
  if (![verticalSpeed, horizontalSpeed, tilt].every(Number.isFinite)) {
    return { kind: 'crash', damage: 1 };
  }
  const sink = Math.abs(Math.min(0, verticalSpeed));
  if (sink > 7 || horizontalSpeed > 17 || tilt > .5) return { kind: 'crash', damage: 1 };
  if (sink > 4 || horizontalSpeed > 9 || tilt > .32) return { kind: 'hard', damage: .3 };
  if (sink > 2.2 || horizontalSpeed > 2.5 || tilt > .18) return { kind: 'firm', damage: .08 };
  return { kind: 'gentle', damage: 0 };
}

/** AAA STAGE 5 / A7 (round 67): main-rotor disc geometry of
 *  the modelled helicopter — blade radius and disc height
 *  above the physics origin (playerVehicles.ts: blades reach
 *  4.58 m, rotor group at +1.65 m). Rotor strike is assessed
 *  against obstacles/ground only; people are never harmed
 *  (the disc sits ~2.9 m up at rest, above head height, and
 *  no person is ever a strike target). */
export const ROTOR_RADIUS_M = 4.58;
export const ROTOR_PLANE_OFFSET_M = 1.65;

export type RotorStrikeKind = 'none' | 'graze' | 'strike' | 'severe';
/**
 * Classify a rotor-disc contact from airspeed and rotor speed.
 * A slow graze at low RPM damages the blades; a fast strike
 * at full RPM can break the engine (damage 1 via applyDamage
 * path in Explore). Returns airframe damage 0..1.
 */
export function assessRotorStrike(airspeed: number, rotorSpeed: number):
  { kind: RotorStrikeKind; damage: number } {
  const v = Number.isFinite(airspeed) ? Math.abs(airspeed) : 0;
  const rpm = Number.isFinite(rotorSpeed) ? MathUtils.clamp(rotorSpeed, 0, 1) : 0;
  if (rpm < .25) return { kind: 'none', damage: 0 };
  const energy = v * rpm;
  if (energy > 11) return { kind: 'severe', damage: .55 };
  if (energy > 4.5) return { kind: 'strike', damage: .22 };
  return { kind: 'graze', damage: .07 };
}

/**
 * Lowest rotor-tip height above the skid-touch plane for a
 * given tilt: the disc tilts with the fuselage, so the low
 * tip drops by sin(tilt) * radius. Negative = tip in ground.
 */
export function rotorTipClearance(agl: number, groundHeight: number, tilt: number): number {
  const a = Number.isFinite(agl) ? agl : 0;
  const g = Number.isFinite(groundHeight) ? groundHeight : 0;
  const t = Number.isFinite(tilt) ? tilt : 0;
  return a + g + ROTOR_PLANE_OFFSET_M
    - Math.sin(Math.min(Math.abs(t), 1.2)) * ROTOR_RADIUS_M;
}

const STEP = 1 / 120;
const GRAVITY = 9.81;
const NEUTRAL_SINK_SPEED = 1.4;
const VERTICAL_DAMPING = .8;
// A small low-speed loss and speed-squared aerodynamic drag let cyclic input
// build airspeed over time, while bounding cruise speed without a hard clamp.
const PLANAR_LINEAR_DRAG = .045;
const PLANAR_QUADRATIC_DRAG = .0024;
/** Rotor diameter of the light turbine model, metres — sets the
 *  height band where ground effect is felt. */
export const ROTOR_DIAMETER_M = 9.2;
const control = (value: number) => Number.isFinite(value) ? MathUtils.clamp(value, -1, 1) : 0;

/** Assisted helicopter dynamics: cyclic tilt, momentum, pedals and collective.
 * Ground height is the model origin's height when its skids touch flat terrain.
 *
 * Phase 7 adds the believable layer around that core: engine
 * start/stop with rotor spool, ground effect, translational lift,
 * wind drift with weathervaning, altitude power loss, vortex-ring
 * state, autorotation after engine failure, hover position-hold
 * assist, skid gear compression, and accumulated airframe damage
 * that degrades lift and can force an emergency landing.
 */
export class HelicopterPhysics {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  verticalSpeed = 0;
  grounded = true;
  crashed = false;
  crashReason = '';
  /** Normalized rotor RPM, including spool-up and crash spool-down. */
  rotorSpeed = 0;
  /** Engine running (default on, as before Phase 7). G toggles it
   *  in Explore; shutdown in flight means autorotation. */
  engineOn = true;
  /** Accumulated airframe damage 0..1. Degrades lift and rotor
   *  target; at 1 the engine fails and the helicopter must
   *  autorotate down. */
  damage = 0;
  engineFailed = false;
  /** In vortex-ring state: fast descent at low airspeed, lift
   *  partially lost until forward cyclic flies out of it. */
  vortexRing = false;
  /** Smoothed collective actually applied, -1..1 (cockpit lever). */
  collective = 0;
  /** Skid compression 0..1 from touchdown load, springs back. */
  gearCompression = 0;
  /** Ambient wind, m/s in world XZ. Drag acts on airspeed
   *  (velocity minus wind), so the helicopter drifts with it. */
  readonly wind = new Vector3();
  /** Round 81 turbulence intensity 0..1 (storm gusts buffet the
   *  disc deterministically; 0 = pre-R81 behaviour exactly). */
  turbulence = 0;
  private turbTime = 0;
  /** Last touchdown classification, for status/QC. */
  lastTouchdown: TouchdownKind | null = null;
  /** Stage 5: rotor strikes recorded (ground tip contact in
   *  the physics step; obstacle strikes counted by Explore). */
  rotorStrikes = 0;
  private rotorStrikeCooldown = 0;
  /** ROUND 102 feel: pendulum swing (visual), wash, vibration, load. */
  swingPitch = 0; swingRoll = 0; wash01 = 0; vibration01 = 0; rotorLoad01 = 0;
  private swingP: SpringState = freshSpring();
  private swingR: SpringState = freshSpring();
  private cyclicP: SpringState = freshSpring();
  private cyclicR: SpringState = freshSpring();
  private yawRate = 0;
  private accumulator = 0;
  private activeGroundHeight: number;

  get groundHeight(): number {
    return this.activeGroundHeight;
  }

  constructor(readonly baseGroundHeight = 1.6) {
    this.activeGroundHeight = baseGroundHeight;
    this.position.y = baseGroundHeight;
  }

  /** Height above the skid-touch plane, metres. */
  get agl() { return Math.max(0, this.position.y - this.groundHeight); }
  /** Compass heading, degrees 0..360 (0 = north / -Z). */
  get heading() { return ((-this.yaw * 180 / Math.PI) % 360 + 360) % 360; }

  setEngine(on: boolean) {
    if (this.crashed || this.engineFailed) { this.engineOn = false; return; }
    this.engineOn = on;
  }

  /** Add airframe damage; returns true if this broke the engine. */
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
    this.velocity.set(0, 0, 0);
    this.speed = this.verticalSpeed = this.yawRate = 0;
  }

  update(dt: number, raw: HelicopterInput, groundHeight = this.baseGroundHeight) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (Number.isFinite(groundHeight)) this.activeGroundHeight = groundHeight;
    const input = {
      forward: control(raw.forward), lateral: control(raw.lateral),
      yaw: control(raw.yaw), lift: control(raw.lift), boost: !!raw.boost,
    };
    this.accumulator += Math.min(dt, .25);
    while (this.accumulator + 1e-10 >= STEP) {
      this.step(input);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
  }

  private step(input: HelicopterInput) {
    // Rotor spool: fast enough to be ready in ~2 s from a start
    // (pre-Phase-7 behaviour), slower to wind down on shutdown,
    // and in autorotation the descent itself keeps the rotor
    // turning at a reduced, usable speed.
    const airborne = this.position.y > this.groundHeight + .015;
    let rotorTarget = 0, spoolRate = .55;
    if (this.crashed) { rotorTarget = 0; spoolRate = 1.4; }
    else if (this.engineOn) { rotorTarget = 1 - this.damage * .18; spoolRate = 2.2; }
    else if (airborne) {
      // Autorotation: airflow through the disc sustains RPM in
      // proportion to descent; a flare (collective near the
      // ground) spends that stored energy.
      const flare = this.agl < 12 ? Math.max(0, input.lift) : 0;
      rotorTarget = MathUtils.clamp(.55 + Math.abs(Math.min(0, this.velocity.y)) * .05 - flare * .35, .3, .92);
      spoolRate = 1.1;
    }
    this.rotorSpeed = MathUtils.damp(this.rotorSpeed, rotorTarget, spoolRate, STEP);
    this.gearCompression = MathUtils.damp(this.gearCompression, this.grounded ? .12 : 0, 6, STEP);
    if (this.crashed) return;
    if (airborne) this.grounded = false;
    this.collective = MathUtils.damp(this.collective, input.lift, 5.5, STEP); // R102 collective lag/inertia

    // A real cyclic tilts the rotor plane. Normalizing its disc prevents diagonal boosts.
    const magnitude = Math.max(1, Math.hypot(input.forward, input.lateral));
    const tilt = input.boost ? .6 : .42;
    const authority = this.grounded ? 0 : this.rotorSpeed;
    // R102 cyclic lag+inertia (second-order, slight overshoot) and
    // pendulum swing of the fuselage under the disc after inputs.
    const pitchTarget = -input.forward / magnitude * tilt * authority;
    const rollTarget = -input.lateral / magnitude * tilt * authority;
    // External pitch/roll sets (strike levelling, tests, spawns)
    // re-seed the springs instead of being overridden by them.
    if (Math.abs(this.pitch - this.cyclicP.x) > .2) this.cyclicP = freshSpring(this.pitch);
    if (Math.abs(this.roll - this.cyclicR.x) > .2) this.cyclicR = freshSpring(this.roll);
    this.cyclicP = springStep(this.cyclicP, pitchTarget, 3.6, .72, STEP);
    this.cyclicR = springStep(this.cyclicR, rollTarget, 3.6, .72, STEP);
    this.pitch = MathUtils.clamp(this.cyclicP.x, -.75, .75);
    this.roll = MathUtils.clamp(this.cyclicR.x, -.75, .75);
    this.swingP = pendulumStep(this.swingP, pitchTarget, STEP);
    this.swingR = pendulumStep(this.swingR, rollTarget, STEP);
    this.swingPitch = this.swingP.x - pitchTarget * .16;
    this.swingRoll = this.swingR.x - rollTarget * .16;
    // Pedal authority grows with collective (more torque to
    // counter) and fades as the rotor slows.
    this.yawRate = MathUtils.damp(this.yawRate,
      input.yaw * 1.05 * authority * (0.75 + .25 * Math.max(0, input.lift))
      + (this.grounded ? 0 : torqueYawBias(this.collective, this.rotorSpeed, input.yaw)), 3, STEP);
    // Weathervaning: at airspeed the fuselage aligns itself with
    // the airflow unless the pilot holds pedal against it.
    const airVx = this.velocity.x - this.wind.x, airVz = this.velocity.z - this.wind.z;
    const airspeed = Math.hypot(airVx, airVz);
    if (airspeed > 10 && Math.abs(input.yaw) < .05 && !this.grounded) {
      const flowYaw = Math.atan2(-airVx, -airVz);
      let diff = flowYaw - this.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.yawRate += diff * Math.min(.25, (airspeed - 10) * .004) * STEP * 10;
    }
    this.yaw = Math.atan2(Math.sin(this.yaw + this.yawRate * STEP), Math.cos(this.yaw + this.yawRate * STEP));

    // Releasing collective leaves lift slightly below weight: the helicopter
    // settles smoothly into a 1.4 m/s descent instead of holding altitude.
    // Raising collective restores lift immediately, while velocity changes with
    // acceleration rather than snapping. Rotor spool-up still limits authority.
    const rotorAuthority = MathUtils.clamp((this.rotorSpeed - .6) / .35, 0, 1);
    // Ground effect: the rotor cushion within one rotor diameter
    // of the surface softens arrivals and eases liftoff.
    const groundEffect = MathUtils.clamp(1 - this.agl / ROTOR_DIAMETER_M, 0, 1) ** 1.5;
    // Translational lift: clean air through the disc at speed
    // makes the same collective bite harder.
    const etl = MathUtils.smoothstep(airspeed, 4, 14);
    // Thin air up high: climb power fades with altitude.
    const powerFactor = MathUtils.clamp(1 - Math.max(0, this.position.y - 500) / 2500, .65, 1);
    // Vortex-ring state: descending fast into your own downwash
    // at low airspeed robs lift until you fly forward out of it.
    if (!this.grounded && this.velocity.y < -3.5 && airspeed < 4 && rotorAuthority > .5) this.vortexRing = true;
    if (airspeed > 6 || this.velocity.y > -2 || this.grounded) this.vortexRing = false;

    let verticalAcceleration: number;
    if (!this.engineOn && !this.grounded) {
      // Autorotation: settle toward a steady descent the rotor
      // can sustain; collective flare near the ground trades
      // rotor energy for a soft arrival.
      const flare = this.agl < 12 ? Math.max(0, input.lift) : 0;
      const targetSink = -(6.2 - flare * 4.6) * (1.15 - this.rotorSpeed * .3);
      verticalAcceleration = (targetSink - this.velocity.y) * .9
        + groundEffect * .8 * this.rotorSpeed;
    } else {
      const releasedLiftDeficit = NEUTRAL_SINK_SPEED * VERTICAL_DAMPING * (1 - Math.max(0, input.lift));
      const liftAccel = input.lift * (input.boost ? 7 : 5) * powerFactor * (1 - this.damage * .45);
      const bonus = (groundEffect * .7 + etl * .45) * rotorAuthority;
      verticalAcceleration = (liftAccel - releasedLiftDeficit) * rotorAuthority
        + bonus * (this.vortexRing ? .2 : 1)
        - this.velocity.y * VERTICAL_DAMPING
        - GRAVITY * (1 - rotorAuthority)
        - (this.vortexRing ? 1.6 : 0);
    }
    // R102 wash / load / vibration state for camera, dust, sound.
    this.rotorLoad01 = MathUtils.clamp(
      Math.max(0, this.collective) * .65 + Math.hypot(this.pitch, this.roll) * .55
      + (this.vortexRing ? .35 : 0), 0, 1) * this.rotorSpeed;
    this.wash01 = rotorWash(this.rotorSpeed, this.agl, this.collective);
    this.vibration01 = heliVibration({
      rotor01: this.rotorSpeed, load01: this.rotorLoad01, damage01: this.damage,
      vortexRing: this.vortexRing, airspeedMs: airspeed, grounded: this.grounded,
    }) + spoolShake(this.rotorSpeed, this.damage) * (this.grounded ? .35 : 0);
    this.vibration01 = MathUtils.clamp(this.vibration01, 0, 1);
    if (this.grounded && verticalAcceleration <= 0) {
      this.position.y = this.groundHeight;
      // Run-on landing: skids slide with friction instead of
      // stopping dead (autorotation arrivals carry airspeed).
      const slide = Math.hypot(this.velocity.x, this.velocity.z);
      if (slide > 0) {
        const next = Math.max(0, slide - 4.2 * STEP);
        this.velocity.x *= next / slide; this.velocity.z *= next / slide;
        this.position.x += this.velocity.x * STEP;
        this.position.z += this.velocity.z * STEP;
      }
      this.velocity.y = 0;
      this.speed = Math.hypot(this.velocity.x, this.velocity.z);
      this.verticalSpeed = 0;
      return;
    }
    this.grounded = false;

    // Stage 5 rotor-vs-ground strike: at extreme tilt very low
    // the descending blade tip reaches the ground plane. The
    // strike damages the airframe, levels the disc (the pilot
    // instinctively centres cyclic) and is rate-limited so one
    // contact is one event, not per-step shredding. People are
    // never involved: this is disc-vs-ground only.
    this.rotorStrikeCooldown = Math.max(0, this.rotorStrikeCooldown - STEP);
    if (this.rotorSpeed > .3 && this.rotorStrikeCooldown === 0
      && rotorTipClearance(this.agl, this.groundHeight, Math.hypot(this.pitch, this.roll)) <= .05) {
      const strike = assessRotorStrike(Math.hypot(this.velocity.x, this.velocity.z), this.rotorSpeed);
      if (strike.kind !== 'none') {
        this.rotorStrikes++;
        this.rotorStrikeCooldown = 1.2;
        this.applyDamage(strike.damage);
        this.pitch *= .35;
        this.roll *= .35;
      }
    }

    // Round 81 storm buffet: layered-sine accelerations scaled by
    // turbulence and rotor authority, capped gentle — the pilot
    // feels the storm and is warned (Explore status), never thrown.
    this.turbTime += STEP;
    const turb = MathUtils.clamp(this.turbulence, 0, 1) * rotorAuthority;
    const turbX = turb * 1.15 * Math.sin(this.turbTime * 1.7);
    const turbZ = turb * 0.95 * Math.sin(this.turbTime * 2.3 + 1.3);
    const forwardAcceleration = -Math.tan(this.pitch) * GRAVITY;
    const rightAcceleration = -Math.tan(this.roll) * GRAVITY;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    this.velocity.x += (-sin * forwardAcceleration + cos * rightAcceleration + turbX) * STEP;
    this.velocity.z += (-cos * forwardAcceleration - sin * rightAcceleration + turbZ) * STEP;
    // Releasing the stick levels the rotor but does not engage an invisible
    // brake. Retained velocity decays with air resistance; opposite cyclic is
    // needed to slow quickly, and reverses travel only after braking through zero.
    // Drag acts on airspeed, so a steady wind carries the
    // helicopter with it instead of anchoring it to the ground.
    const drag = PLANAR_LINEAR_DRAG + PLANAR_QUADRATIC_DRAG * airspeed;
    const attenuation = Math.exp(-drag * STEP);
    this.velocity.x = this.wind.x + (this.velocity.x - this.wind.x) * attenuation;
    this.velocity.z = this.wind.z + (this.velocity.z - this.wind.z) * attenuation;
    // Hover position-hold assist: centred cyclic at low speed
    // gently damps drift so the helicopter sits still over a
    // landing spot instead of wandering.
    if (Math.hypot(input.forward, input.lateral) < .08 && airspeed < 3.5 && this.agl < 60) {
      const hold = Math.exp(-.35 * STEP);
      this.velocity.x = this.wind.x + (this.velocity.x - this.wind.x) * hold;
      this.velocity.z = this.wind.z + (this.velocity.z - this.wind.z) * hold;
    }
    this.velocity.y += (verticalAcceleration
      + turb * 0.8 * Math.sin(this.turbTime * 2.9 + 0.6)) * STEP;
    this.position.addScaledVector(this.velocity, STEP);

    if (this.position.y <= this.activeGroundHeight) {
      this.position.y = this.activeGroundHeight;
      const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const touchdown = assessTouchdown(this.velocity.y, horizontalSpeed, Math.hypot(this.pitch, this.roll));
      this.lastTouchdown = touchdown.kind;
      this.gearCompression = MathUtils.clamp(Math.abs(Math.min(0, this.velocity.y)) / 6 + .15, .15, 1);
      if (touchdown.kind === 'crash') {
        this.damage = 1;
        this.crash(this.velocity.y < -7 ? 'Hard landing: descent too fast' : 'Hard landing: slow down and level the helicopter');
      } else {
        if (touchdown.damage > 0) this.applyDamage(touchdown.damage);
        this.grounded = true;
        this.velocity.y = 0;
        this.pitch = this.roll = 0;
        this.cyclicP = freshSpring(); this.cyclicR = freshSpring();
        this.vortexRing = false;
      }
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.verticalSpeed = this.velocity.y;
  }
}
