import { MathUtils, Vector3 } from 'three';
import { doesNotDeepen } from './ridePhysics';
import { accelAtSpeed, DRIVE_PROFILES, SURFACE_GRIP, type DriveKind, type DriveProfile, type DriveSurface } from './vehicleDrive';
import { wetGripFactor } from './weather';

export interface CarInput {
  /** -1 brakes, then reverses; +1 accelerates forwards. */
  throttle: number;
  /** Positive turns right. */
  steer: number;
  handbrake: boolean;
}
/** Legacy two-value surface, still accepted ('road' = asphalt). */
export type CarSurface = 'road' | 'offroad' | DriveSurface;

const STEP = 1 / 120;

/**
 * Bicycle-model vehicle physics with finite lateral grip and fixed
 * steps. OVERHAUL PHASE 3: per-kind profiles (mass, wheelbase,
 * accel/brake curves, steering lock, roll/pitch) and per-surface
 * grip from road `surface` data. The default car profile preserves
 * the pre-Phase-3 numbers exactly, so the road race feels the same.
 */
export class CarPhysics {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  /** Actual front-wheel steering angle, radians, positive right. */
  steering = 0;
  collided = false;
  collisions = 0;
  /** Body roll/pitch (radians) from weight transfer; moto lean. */
  roll = 0;
  pitch = 0;
  /** Lateral slip angle (radians) — wheel slip at the grip limit. */
  slip = 0;
  /** Longitudinal acceleration last step (m/s²), for pitch/lamps. */
  accel = 0;
  private accumulator = 0;
  /** Smoothed throttle for acceleration/reverse; braking against motion stays instant. */
  private drive = 0;

  constructor(readonly profile: DriveProfile = DRIVE_PROFILES.car) {}

  static forKind(kind: DriveKind): CarPhysics {
    return new CarPhysics(DRIVE_PROFILES[kind]);
  }

  /** Signed longitudinal speed in m/s. Vehicles face local -Z. */
  get speed(): number {
    return this.velocity.x * -Math.sin(this.yaw) + this.velocity.z * -Math.cos(this.yaw);
  }

  update(dt: number, input: CarInput, surface: CarSurface = 'road', collision?: (x: number, z: number) => boolean, wet = 0): void {
    this.collided = false;
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Drop excess elapsed time after a long stall instead of teleporting across the model.
    this.accumulator += Math.min(dt, .25);
    const throttle = Number.isFinite(input.throttle) ? MathUtils.clamp(input.throttle, -1, 1) : 0;
    const steer = Number.isFinite(input.steer) ? MathUtils.clamp(input.steer, -1, 1) : 0;
    const surf: DriveSurface = surface === 'road' ? 'asphalt' : surface;
    while (this.accumulator + 1e-10 >= STEP) {
      this.step({ throttle, steer, handbrake: input.handbrake }, surf, collision, wet);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
  }

  private step(input: CarInput, surface: DriveSurface, collision: ((x: number, z: number) => boolean) | undefined, wet: number): void {
    const P = this.profile;
    // OVERHAUL PHASE 8 (§20): wet ground cuts grip/braking (dry = exact legacy).
    const wf = wetGripFactor(wet);
    const base = SURFACE_GRIP[surface];
    const gripMul = wf === 1 ? base : { grip: base.grip * wf, accel: base.accel * (0.85 + 0.15 * wf), brake: base.brake * wf };
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let longitudinal = this.velocity.x * fx + this.velocity.z * fz;
    let lateral = this.velocity.x * rx + this.velocity.z * rz;
    // Steering lock shrinks with speed; heavy/long vehicles also
    // answer the wheel more slowly (mass + wheelbase inertia).
    const maxAngle = MathUtils.lerp(P.steerLockLow, P.steerLockHigh, Math.min(Math.abs(longitudinal) / 35, 1));
    const steerRate = P.mass > 3000 ? 5.5 : P.leans ? 10 : 9;
    this.steering = MathUtils.damp(this.steering, input.steer * maxAngle, steerRate, STEP);

    this.drive = MathUtils.damp(this.drive, input.throttle, 7, STEP);
    let acceleration = 0;
    if (input.throttle > 0) {
      // Braking reverse motion stays instant; accelerating ramps
      // through the smoothed drive and the engine torque curve.
      acceleration = longitudinal < -.05
        ? input.throttle * P.brake * gripMul.brake
        : Math.max(0, this.drive) * accelAtSpeed(P, longitudinal, surface);
    } else if (input.throttle < 0) {
      acceleration = longitudinal > .05
        ? input.throttle * P.brake * gripMul.brake
        : Math.min(0, this.drive) * P.reverseAccel * gripMul.accel;
    }
    this.accel = MathUtils.damp(this.accel, acceleration, 8, STEP);
    const oldLongitudinal = longitudinal;
    longitudinal += acceleration * STEP;
    // A brake step reaches rest before the opposite input engages the reverse gear.
    if (oldLongitudinal * longitudinal < 0 && oldLongitudinal * acceleration < 0) longitudinal = 0;
    const rolling = surface === 'offroad' || surface === 'sand' || surface === 'grass' ? .55 : .2;
    const resistance = (rolling + .004 * longitudinal * longitudinal + (input.handbrake ? 9 : 0)) * STEP;
    longitudinal = Math.sign(longitudinal) * Math.max(0, Math.abs(longitudinal) - resistance);
    const top = surface === 'offroad' ? P.offroadTopSpeed : P.topSpeed;
    longitudinal = MathUtils.clamp(longitudinal, -P.reverseMax, top);
    const grip = input.handbrake ? 1.2 : P.grip * gripMul.grip;
    lateral *= Math.exp(-grip * STEP);
    this.velocity.set(fx * longitudinal + rx * lateral, 0, fz * longitudinal + rz * lateral);
    this.slip = Math.atan2(lateral, Math.max(1, Math.abs(longitudinal)));

    // Keeping velocity in world space while heading changes creates a real slip angle.
    const yawRate = -longitudinal / P.wheelbase * Math.tan(this.steering);
    this.yaw += yawRate * STEP;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));

    // Weight transfer: body rolls out of the turn, pitches under
    // accel/brake; a motorbike leans INTO the turn instead.
    const lateralG = (longitudinal * yawRate) / 9.81;
    const rollTarget = P.leans
      ? MathUtils.clamp(Math.atan(longitudinal * longitudinal / P.wheelbase * Math.tan(this.steering) / 9.81), -.5, .5)
      : MathUtils.clamp(lateralG * P.rollPerG * (P.cogHeight / .55), -.12, .12);
    this.roll = MathUtils.damp(this.roll, rollTarget, 6, STEP);
    const pitchTarget = MathUtils.clamp(-this.accel / 9.81 * P.pitchPerG * 4, -.07, .07);
    this.pitch = MathUtils.damp(this.pitch, pitchTarget, 6, STEP);

    const dx = this.velocity.x * STEP, dz = this.velocity.z * STEP;
    if (collision) {
      // Sub-sample fast motion so a narrow footprint cannot be skipped between physics ticks.
      const samples = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .15));
      let hit = false;
      for (let i = 1; i <= samples; i++) {
        if (collision(this.position.x + dx * i / samples, this.position.z + dz * i / samples)) { hit = true; break; }
      }
      if (hit) {
        this.collided = true;
        this.collisions++;
        // A step that does not deepen the overlap is always
        // allowed (no bounce, no pin): the car's own test span
        // reaches ~1 m around the centre, so reversing out of
        // the span it stopped in must not keep re-tripping the
        // impact response. Deepening steps keep the bounce.
        if (!doesNotDeepen(collision, this.position.x, this.position.z, this.position.x + dx, this.position.z + dz)) {
          this.velocity.multiplyScalar(-.12);
          return;
        }
      }
    }
    this.position.x += dx;
    this.position.z += dz;
  }
}
