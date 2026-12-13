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

  /**
   * AAA STAGE 5 / A7 (round 67): `grade` is the signed road
   * grade along the heading (rise/run, + uphill). Gravity
   * pulls the vehicle downhill; past the surface grip limit
   * the tyres cannot hold it and it slides/rolls downhill
   * even at rest with no throttle. Grade 0 = exact legacy.
   */
  update(dt: number, input: CarInput, surface: CarSurface = 'road', collision?: (x: number, z: number) => boolean, wet = 0, grade = 0): void {
    this.collided = false;
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Drop excess elapsed time after a long stall instead of teleporting across the model.
    this.accumulator += Math.min(dt, .25);
    const throttle = Number.isFinite(input.throttle) ? MathUtils.clamp(input.throttle, -1, 1) : 0;
    const steer = Number.isFinite(input.steer) ? MathUtils.clamp(input.steer, -1, 1) : 0;
    const surf: DriveSurface = surface === 'road' ? 'asphalt' : surface;
    while (this.accumulator + 1e-10 >= STEP) {
      this.step({ throttle, steer, handbrake: input.handbrake }, surf, collision, wet, Number.isFinite(grade) ? MathUtils.clamp(grade, -1.2, 1.2) : 0);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
  }

  private step(input: CarInput, surface: DriveSurface, collision: ((x: number, z: number) => boolean) | undefined, wet: number, grade: number): void {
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
    // Stage 5: handbrake friction is capped by tyre grip on a
    // slope (flat ground keeps the exact legacy 9 m/s²).
    const handbrakeDecel = grade === 0 ? 9 : Math.min(9, Math.max(.12, gripMul.grip * .95) * 9.81);
    const resistance = (rolling + .004 * longitudinal * longitudinal + (input.handbrake ? handbrakeDecel : 0)) * STEP;
    longitudinal = Math.sign(longitudinal) * Math.max(0, Math.abs(longitudinal) - resistance);
    const top = surface === 'offroad' ? P.offroadTopSpeed : P.topSpeed;
    longitudinal = MathUtils.clamp(longitudinal, -P.reverseMax, top);
    // Stage 5 slope: gravity component along the road. The
    // handbrake / service brake holds the vehicle only while
    // the grade is within the surface grip limit (mu ~ grip);
    // past it, the vehicle slides downhill regardless.
    if (grade !== 0) {
      const mu = Math.max(.12, gripMul.grip * .95);
      const gravity = -9.81 * grade / Math.sqrt(1 + grade * grade);
      const held = (input.handbrake || (input.throttle < 0 && longitudinal > -.05)
        || (input.throttle > 0 && longitudinal < .05)) && Math.abs(grade) <= mu;
      if (!held) longitudinal += gravity * STEP;
      else if (Math.abs(longitudinal) < .08 && input.throttle === 0) longitudinal = 0;
      longitudinal = MathUtils.clamp(longitudinal, -P.reverseMax - 6, top + 6);
    }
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
          // Stage 5 wall/corner sliding: keep the tangential
          // component and slide along the obstacle instead of
          // bouncing off it and sticking. Only a head-on hit
          // (both axis moves blocked) keeps the small bounce.
          // Swept axis checks: the destination alone can sit
          // past a narrow wall the path crosses (tunnelling).
          const sweptFree = (alongX: boolean) => {
            const amount = alongX ? dx : dz;
            if (Math.abs(amount) <= 1e-10) return false;
            const n = Math.max(1, Math.ceil(Math.abs(amount) / .05));
            for (let i = 1; i <= n; i++) {
              const t = i / n;
              if (collision(this.position.x + (alongX ? dx * t : 0),
                this.position.z + (alongX ? 0 : dz * t))) return false;
            }
            return true;
          };
          const freeX = sweptFree(true);
          const freeZ = sweptFree(false);
          if (freeX && (!freeZ || Math.abs(dx) >= Math.abs(dz))) {
            this.position.x += dx;
            this.velocity.z *= .35; // scrubbed by the scrape
            return;
          }
          if (freeZ) {
            this.position.z += dz;
            this.velocity.x *= .35;
            return;
          }
          this.velocity.multiplyScalar(-.12);
          return;
        }
      }
    }
    this.position.x += dx;
    this.position.z += dz;
  }
}
