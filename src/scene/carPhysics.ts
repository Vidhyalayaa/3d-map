import { MathUtils, Vector3 } from 'three';
import { doesNotDeepen } from './ridePhysics';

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
  /** Smoothed throttle for acceleration/reverse; braking against motion stays instant. */
  private drive = 0;

  /** Signed longitudinal speed in m/s. Vehicles face local -Z. */
  get speed(): number {
    return this.velocity.x * -Math.sin(this.yaw) + this.velocity.z * -Math.cos(this.yaw);
  }

  update(dt: number, input: CarInput, surface: CarSurface = 'road', collision?: (x: number, z: number) => boolean): void {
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

  private step(input: CarInput, surface: CarSurface, collision?: (x: number, z: number) => boolean): void {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let longitudinal = this.velocity.x * fx + this.velocity.z * fz;
    let lateral = this.velocity.x * rx + this.velocity.z * rz;
    const maxAngle = MathUtils.lerp(.5, .16, Math.min(Math.abs(longitudinal) / 35, 1));
    this.steering = MathUtils.damp(this.steering, input.steer * maxAngle, 9, STEP);

    this.drive = MathUtils.damp(this.drive, input.throttle, 7, STEP);
    let acceleration = 0;
    if (input.throttle > 0) {
      // Braking reverse motion stays instant; accelerating ramps through the smoothed drive.
      acceleration = longitudinal < -.05 ? input.throttle * 18 : Math.max(0, this.drive) * (surface === 'road' ? 8.5 : 5);
    } else if (input.throttle < 0) {
      acceleration = longitudinal > .05 ? input.throttle * 18 : Math.min(0, this.drive) * 5;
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
    this.yaw -= longitudinal / WHEELBASE * Math.tan(this.steering) * STEP;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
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
