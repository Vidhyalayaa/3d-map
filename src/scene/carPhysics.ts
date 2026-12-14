import { MathUtils, Vector3 } from 'three';
import { probeCollision, type CollisionQuery } from './ridePhysics';
import { accelAtSpeed, DRIVE_PROFILES, SURFACE_GRIP, type DriveKind, type DriveProfile, type DriveSurface } from './vehicleDrive';
import { wetGripFactor } from './weather';
import { absJudder, brakeDivePitch, counterSteerRecovery, damageHandling, driftAmount, feelFor, freshSpring, handbrakeGripMul, roadBumpM, springStep, steeringWeight, tyreScreech, wheelspin, type SpringState } from './rideFeel';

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
  /** ROUND 102 ride feel state (exposed for camera/sound/FX). */
  wheelspin01 = 0; drift01 = 0; screech01 = 0; abs01 = 0;
  steeringWeight01 = 0; shake01 = 0; bumpM = 0; damage01 = 0;
  private bodyRoll: SpringState = freshSpring();
  private bodyPitch: SpringState = freshSpring();
  private feelTime = 0; private travelM = 0;
  private accumulator = 0;
  /** Smoothed throttle for acceleration/reverse; braking against motion stays instant. */
  private drive = 0;

  constructor(readonly profile: DriveProfile = DRIVE_PROFILES.car) {}

  static forKind(kind: DriveKind): CarPhysics {
    return new CarPhysics(DRIVE_PROFILES[kind]);
  }
  private impactDamped = false;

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
  update(dt: number, input: CarInput, surface: CarSurface = 'road', collision?: CollisionQuery, wet = 0, grade = 0): void {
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

  private step(input: CarInput, surface: DriveSurface, collision: CollisionQuery | undefined, wet: number, grade: number): void {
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
    // R102: per-kind steering answer + weight at speed; damage pull.
    const feel = feelFor(P.kind);
    const sw = steeringWeight(P.kind, longitudinal);
    this.steeringWeight01 = sw.weight;
    const dmg = damageHandling(this.damage01, longitudinal);
    const steerTarget = MathUtils.clamp(input.steer + dmg.pull, -1, 1) * maxAngle;
    this.steering = MathUtils.damp(this.steering, steerTarget, feel.steerRate * sw.rateMul, STEP);

    this.drive = MathUtils.damp(this.drive, input.throttle, feel.driveLag, STEP);
    this.feelTime += STEP; this.travelM += Math.abs(longitudinal) * STEP;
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
    // R102 wheelspin: spinning tyres waste drive; ABS judder pulses
    // hard braking near the grip limit instead of locking solid.
    this.wheelspin01 = input.throttle > 0 && longitudinal >= -.05
      ? wheelspin(P.kind, Math.max(0, this.drive), longitudinal, gripMul.grip, wet) : 0;
    if (this.wheelspin01 > 0 && acceleration > 0) acceleration *= 1 - this.wheelspin01 * .38;
    const braking01 = input.throttle < 0 && longitudinal > .05 ? Math.abs(input.throttle) : 0;
    const abs = absJudder(braking01, gripMul.grip, longitudinal, this.feelTime);
    this.abs01 = abs.judder;
    if (acceleration < 0 && braking01 > 0) acceleration *= abs.brakeMul;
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
    // R102: handbrake slide builds with speed/drift tendency;
    // counter-steering against the slip catches the slide.
    const slipNow = Math.atan2(lateral, Math.max(1, Math.abs(longitudinal)));
    const recovery = counterSteerRecovery(slipNow, input.steer);
    const grip = input.handbrake
      ? Math.max(.7, P.grip * gripMul.grip * handbrakeGripMul(true, longitudinal, P.kind) * .22)
      : P.grip * gripMul.grip * (1 + recovery * .8);
    lateral *= Math.exp(-grip * STEP);
    this.velocity.set(fx * longitudinal + rx * lateral, 0, fz * longitudinal + rz * lateral);
    this.slip = Math.atan2(lateral, Math.max(1, Math.abs(longitudinal)));
    this.drift01 = driftAmount(P.kind, this.slip, input.handbrake, longitudinal);
    this.screech01 = tyreScreech(this.slip, longitudinal, surface, wet, this.wheelspin01);
    this.bumpM = roadBumpM(this.travelM, surface, longitudinal);
    this.shake01 = Math.min(1, Math.abs(this.bumpM) * 9 * (0.4 + feel.vibration)
      + this.abs01 * .5 + dmg.vibration * .6 + this.wheelspin01 * .25);

    // Keeping velocity in world space while heading changes creates a real slip angle.
    const prevYaw = this.yaw;
    const rawYawRate = -longitudinal / P.wheelbase * Math.tan(this.steering);
    // Main-side lateral-acceleration cap on yaw rate (PR #13 physics),
    // mapped onto branch surfaces: asphalt keeps the road cap.
    const maxLatAccel = surface === 'asphalt' ? 14 : 8.5;
    const maxYawRate = Math.abs(longitudinal) > 1 ? maxLatAccel / Math.abs(longitudinal) : Infinity;
    const yawRate = MathUtils.clamp(rawYawRate, -maxYawRate, maxYawRate);
    this.yaw = Math.atan2(Math.sin(this.yaw + yawRate * STEP), Math.cos(this.yaw + yawRate * STEP));

    // Weight transfer: body rolls out of the turn, pitches under
    // accel/brake; a motorbike leans INTO the turn instead.
    const lateralG = (longitudinal * yawRate) / 9.81;
    const rollTarget = P.leans
      ? MathUtils.clamp(Math.atan(longitudinal * longitudinal / P.wheelbase * Math.tan(this.steering) / 9.81), -.5, .5)
      : MathUtils.clamp(lateralG * P.rollPerG * (P.cogHeight / .55), -.12, .12);
    // R102 body on springs: second-order roll/pitch with per-kind
    // overshoot (heavy kinds wallow, moto snaps), brake dive added.
    this.bodyRoll = springStep(this.bodyRoll, rollTarget, feel.bodyOmega, feel.bodyZeta, STEP);
    this.roll = MathUtils.clamp(this.bodyRoll.x, -.62, .62);
    const pitchTarget = MathUtils.clamp(-this.accel / 9.81 * P.pitchPerG * 4, -.07, .07)
      + brakeDivePitch(P.kind, this.accel) * .45;
    this.bodyPitch = springStep(this.bodyPitch, pitchTarget, feel.bodyOmega * .92, feel.bodyZeta, STEP);
    this.pitch = MathUtils.clamp(this.bodyPitch.x, -.12, .12);

    // Main-side rotation collision probe: turning into an obstacle
    // pushes out along the normal or cancels the rotation.
    if (collision) {
      const beforeRot = probeCollision(collision, this.position.x, this.position.z, prevYaw);
      const afterRot = probeCollision(collision, this.position.x, this.position.z, this.yaw);
      if (!beforeRot.hit && afterRot.hit) {
        if (afterRot.nx !== 0 || afterRot.nz !== 0) {
          const push = Math.min(afterRot.depth > 0 ? afterRot.depth + .01 : .05, .15);
          const px = this.position.x + afterRot.nx * push, pz = this.position.z + afterRot.nz * push;
          if (!probeCollision(collision, px, pz, this.yaw).hit) { this.position.x = px; this.position.z = pz; }
          else this.yaw = prevYaw;
        } else {
          this.yaw = prevYaw;
        }
      }
    }

    const dx = this.velocity.x * STEP, dz = this.velocity.z * STEP;
    if (!collision) {
      this.position.x += dx;
      this.position.z += dz;
      return;
    }
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .1));
    let sx = dx / count, sz = dz / count;
    for (let i = 0; i < count; i++) {
      const nx = this.position.x + sx, nz = this.position.z + sz;
      const hit = probeCollision(collision, nx, nz, this.yaw);
      if (!hit.hit) {
        this.position.x = nx;
        this.position.z = nz;
        continue;
      }
      this.collided = true;
      this.collisions++;
      const cur = probeCollision(collision, this.position.x, this.position.z, this.yaw);
      const hnx = hit.nx !== 0 || hit.nz !== 0 ? hit.nx : cur.nx;
      const hnz = hit.nx !== 0 || hit.nz !== 0 ? hit.nz : cur.nz;
      if (cur.hit && (hnx !== 0 || hnz !== 0) && sx * hnx + sz * hnz > 0) {
        this.position.x = nx;
        this.position.z = nz;
        continue;
      }
      if (hnx !== 0 || hnz !== 0) {
        const vn = this.velocity.x * hnx + this.velocity.z * hnz;
        const sDot = sx * hnx + sz * hnz;
        if (vn < 0) {
          // Strongly dissipate impact energy. The old near-elastic rebound let
          // cars keep most of their speed when hitting smaller road users.
          this.velocity.x -= vn * hnx;
          this.velocity.z -= vn * hnz;
          if (!this.impactDamped) {
            this.velocity.multiplyScalar(0.28);
            this.impactDamped = true;
          }
        }
        const tx = sDot < 0 ? sx - sDot * hnx : sx;
        const tz = sDot < 0 ? sz - sDot * hnz : sz;
        if (Math.hypot(tx, tz) > 1e-6 && !probeCollision(collision, this.position.x + tx, this.position.z + tz, this.yaw).hit) {
          this.position.x += tx;
          this.position.z += tz;
          sx = tx;
          sz = tz;
          continue;
        }
        if (Math.hypot(tx, tz) > 1e-6 && !probeCollision(collision, this.position.x + tx / 2, this.position.z + tz / 2, this.yaw).hit) {
          this.position.x += tx / 2;
          this.position.z += tz / 2;
          sx = tx / 2;
          sz = tz / 2;
          continue;
        }
        break;
      }
      this.velocity.multiplyScalar(-.12);
      break;
    }
    if (!this.collided) this.impactDamped = false;
  }
}
