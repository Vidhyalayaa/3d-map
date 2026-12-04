import { MathUtils, Vector3 } from 'three';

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

const STEP = 1 / 120;
const GRAVITY = 9.81;
const NEUTRAL_SINK_SPEED = 1.4;
const VERTICAL_DAMPING = .8;
// A small low-speed loss and speed-squared aerodynamic drag let cyclic input
// build airspeed over time, while bounding cruise speed without a hard clamp.
const PLANAR_LINEAR_DRAG = .045;
const PLANAR_QUADRATIC_DRAG = .0024;
const control = (value: number) => Number.isFinite(value) ? MathUtils.clamp(value, -1, 1) : 0;

/** Assisted helicopter dynamics: cyclic tilt, momentum, pedals and collective.
 * Ground height is the model origin's height when its skids touch flat terrain.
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
    this.rotorSpeed = MathUtils.damp(this.rotorSpeed, this.crashed ? 0 : 1, this.crashed ? 1.4 : 2.2, STEP);
    if (this.crashed) return;
    if (this.position.y > this.activeGroundHeight + .015) this.grounded = false;

    // A real cyclic tilts the rotor plane. Normalizing its disc prevents diagonal boosts.
    const magnitude = Math.max(1, Math.hypot(input.forward, input.lateral));
    const tilt = input.boost ? .6 : .42;
    const authority = this.grounded ? 0 : this.rotorSpeed;
    this.pitch = MathUtils.damp(this.pitch, -input.forward / magnitude * tilt * authority, 3.2, STEP);
    this.roll = MathUtils.damp(this.roll, -input.lateral / magnitude * tilt * authority, 3.2, STEP);
    this.yawRate = MathUtils.damp(this.yawRate, input.yaw * 1.05 * authority, 3, STEP);
    this.yaw = Math.atan2(Math.sin(this.yaw + this.yawRate * STEP), Math.cos(this.yaw + this.yawRate * STEP));

    // Releasing collective leaves lift slightly below weight: the helicopter
    // settles smoothly into a 1.4 m/s descent instead of holding altitude.
    // Raising collective restores lift immediately, while velocity changes with
    // acceleration rather than snapping. Rotor spool-up still limits authority.
    const rotorAuthority = MathUtils.clamp((this.rotorSpeed - .6) / .35, 0, 1);
    const releasedLiftDeficit = NEUTRAL_SINK_SPEED * VERTICAL_DAMPING * (1 - Math.max(0, input.lift));
    const verticalAcceleration = (input.lift * (input.boost ? 7 : 5) - releasedLiftDeficit) * rotorAuthority
      - this.velocity.y * VERTICAL_DAMPING - GRAVITY * (1 - rotorAuthority);
    if (this.grounded && verticalAcceleration <= 0) {
      this.position.y = this.activeGroundHeight;
      this.velocity.set(0, 0, 0);
      this.speed = this.verticalSpeed = 0;
      return;
    }
    this.grounded = false;

    const forwardAcceleration = -Math.tan(this.pitch) * GRAVITY;
    const rightAcceleration = -Math.tan(this.roll) * GRAVITY;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    this.velocity.x += (-sin * forwardAcceleration + cos * rightAcceleration) * STEP;
    this.velocity.z += (-cos * forwardAcceleration - sin * rightAcceleration) * STEP;
    // Releasing the stick levels the rotor but does not engage an invisible
    // brake. Retained velocity decays with air resistance; opposite cyclic is
    // needed to slow quickly, and reverses travel only after braking through zero.
    const planarSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const drag = PLANAR_LINEAR_DRAG + PLANAR_QUADRATIC_DRAG * planarSpeed;
    const attenuation = Math.exp(-drag * STEP);
    this.velocity.x *= attenuation;
    this.velocity.z *= attenuation;
    this.velocity.y += verticalAcceleration * STEP;
    this.position.addScaledVector(this.velocity, STEP);

    if (this.position.y <= this.activeGroundHeight) {
      this.position.y = this.activeGroundHeight;
      const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.velocity.y < -4 || horizontalSpeed > 5 || Math.hypot(this.pitch, this.roll) > .32) {
        this.crash(this.velocity.y < -4 ? 'Hard landing: descent too fast' : 'Hard landing: slow down and level the helicopter');
      } else {
        this.grounded = true;
        this.velocity.set(0, 0, 0);
        this.pitch = this.roll = 0;
      }
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.verticalSpeed = this.velocity.y;
  }
}
