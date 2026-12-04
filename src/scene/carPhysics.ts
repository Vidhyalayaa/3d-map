import { MathUtils, Vector3 } from 'three';
import { probeCollision, type CollisionQuery } from './ridePhysics';

export interface CarInput {
  /** -1 brakes, then reverses; +1 accelerates forwards. */
  throttle: number;
  /** Positive turns right. */
  steer: number;
  handbrake: boolean;
}
export type CarSurface = 'road' | 'offroad';

const STEP = 1 / 120;
const WHEELBASE = 2.65;

/** Arcade bicycle model: free world-space motion, finite lateral grip, fixed physics steps. */
export class CarPhysics {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  /** Actual front-wheel steering angle, radians, positive right. */
  steering = 0;
  collided = false;
  collisions = 0;
  private accumulator = 0;
  private impactDamped = false;

  /** Signed longitudinal speed in m/s. Vehicles face local -Z. */
  get speed(): number {
    return this.velocity.x * -Math.sin(this.yaw) + this.velocity.z * -Math.cos(this.yaw);
  }

  update(dt: number, input: CarInput, surface: CarSurface = 'road', collision?: CollisionQuery): void {
    this.collided = false;
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Drop excess elapsed time after a long stall instead of teleporting across the model.
    this.accumulator += Math.min(dt, .25);
    const throttle = Number.isFinite(input.throttle) ? MathUtils.clamp(input.throttle, -1, 1) : 0;
    const steer = Number.isFinite(input.steer) ? MathUtils.clamp(input.steer, -1, 1) : 0;
    while (this.accumulator + 1e-10 >= STEP) {
      this.step({ throttle, steer, handbrake: input.handbrake }, surface, collision);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
  }

  private step(input: CarInput, surface: CarSurface, collision?: CollisionQuery): void {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let longitudinal = this.velocity.x * fx + this.velocity.z * fz;
    let lateral = this.velocity.x * rx + this.velocity.z * rz;
    const maxAngle = MathUtils.lerp(.48, .12, Math.min(Math.abs(longitudinal) / 30, 1));
    this.steering = MathUtils.damp(this.steering, input.steer * maxAngle, 9, STEP);

    let acceleration = 0;
    if (input.throttle > 0) {
      acceleration = input.throttle * (longitudinal < -.05 ? 18 : surface === 'road' ? 8.5 : 5);
    } else if (input.throttle < 0) {
      acceleration = input.throttle * (longitudinal > .05 ? 18 : 5);
    }
    const oldLongitudinal = longitudinal;
    longitudinal += acceleration * STEP;
    // A brake step reaches rest before the opposite input engages the reverse gear.
    if (oldLongitudinal * longitudinal < 0 && oldLongitudinal * acceleration < 0) longitudinal = 0;
    const resistance = (.2 + .004 * longitudinal * longitudinal + (input.handbrake ? 9 : 0)) * STEP;
    longitudinal = Math.sign(longitudinal) * Math.max(0, Math.abs(longitudinal) - resistance);
    longitudinal = MathUtils.clamp(longitudinal, -10, surface === 'road' ? 42 : 26);
    const grip = input.handbrake ? 1.2 : surface === 'road' ? 11 : 3;
    lateral *= Math.exp(-grip * STEP);
    this.velocity.set(fx * longitudinal + rx * lateral, 0, fz * longitudinal + rz * lateral);

    // Keeping velocity in world space while heading changes creates a real slip angle.
    const prevYaw = this.yaw;
    const rawYawRate = -longitudinal / WHEELBASE * Math.tan(this.steering);
    const maxLatAccel = surface === 'road' ? 14 : 8.5;
    const maxYawRate = Math.abs(longitudinal) > 1 ? maxLatAccel / Math.abs(longitudinal) : Infinity;
    const yawRate = MathUtils.clamp(rawYawRate, -maxYawRate, maxYawRate);
    this.yaw = Math.atan2(Math.sin(this.yaw + yawRate * STEP), Math.cos(this.yaw + yawRate * STEP));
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
