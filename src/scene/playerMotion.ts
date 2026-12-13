import { MathUtils, Vector3 } from 'three';

export type AircraftKind = 'helicopter' | 'jet';
export interface FlightInput {
  throttle: number;
  /** Positive banks/turns left. */
  turn: number;
  /** Positive pitches the nose up. */
  pitch: number;
  /** Helicopter lift; jet rudder (positive turns right). */
  lift: number;
  boost: boolean;
  brake?: boolean;
  level?: boolean;
}
const FLIGHT_STEP = 1 / 120;
const control = (v: number) => Number.isFinite(v) ? MathUtils.clamp(v, -1, 1) : 0;

/** Arcade flight: coordinated banked turns and energy exchange, not a flight simulator. */
export class FlightMotion {
  readonly position = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  verticalSpeed = 0;
  /** Jet engine setting persists after throttle keys are released. */
  throttle = .55;
  stallRatio = 0;
  private accumulator = 0;

  get stalled() { return this.kind === 'jet' && this.stallRatio > .08; }

  constructor(readonly kind: AircraftKind) { this.speed = kind === 'jet' ? 40 : 0; }

  update(dt: number, raw: FlightInput) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const input = { ...raw, throttle: control(raw.throttle), turn: control(raw.turn), pitch: control(raw.pitch), lift: control(raw.lift) };
    // A bounded fixed step prevents frame rate changing throttle, pitch or turn response.
    this.accumulator += Math.min(dt, .25);
    while (this.accumulator + 1e-10 >= FLIGHT_STEP) {
      if (this.kind === 'helicopter') this.heliStep(input);
      else this.jetStep(input);
      this.accumulator = Math.max(0, this.accumulator - FLIGHT_STEP);
    }
  }

  private heliStep(input: FlightInput) {
    const dt = FLIGHT_STEP;
    this.speed = MathUtils.damp(this.speed, input.throttle * (input.boost ? 38 : 22), 1.4, dt);
    this.roll = MathUtils.damp(this.roll, -input.turn * .25, 4, dt);
    this.yaw += input.turn * dt;
    this.pitch = MathUtils.damp(this.pitch, -.12 * input.throttle, 3, dt);
    this.verticalSpeed = MathUtils.damp(this.verticalSpeed, input.lift * 12, 2, dt);
    this.position.x -= Math.sin(this.yaw) * this.speed * dt;
    this.position.z -= Math.cos(this.yaw) * this.speed * dt;
    this.position.y += this.verticalSpeed * dt;
  }

  private jetStep(input: FlightInput) {
    const dt = FLIGHT_STEP;
    this.throttle = MathUtils.clamp(this.throttle + input.throttle * .28 * dt, 0, 1);
    const authority = MathUtils.clamp(this.speed / 28, .15, 1);
    const bankTarget = input.level ? 0 : input.turn * .95;
    this.roll = MathUtils.damp(this.roll, bankTarget, 2.6 * authority, dt);
    if (input.level) this.pitch = MathUtils.damp(this.pitch, 0, 1.8, dt);
    else {
      // Banked pitch input shares authority between vertical climb and turn tightening.
      const verticalPitch = input.pitch * .5 * authority * Math.cos(this.roll);
      this.pitch = MathUtils.clamp(this.pitch + verticalPitch * dt - this.stallRatio * .32 * dt, -.85, .85);
    }

    // Wing loading in a steep bank raises stall speed; loss of lift is gradual.
    const stallSpeed = 21 / Math.sqrt(Math.max(.45, Math.cos(this.roll)));
    this.stallRatio = MathUtils.clamp((stallSpeed - this.speed) / stallSpeed, 0, 1);
    const drag = .6 + .0058 * this.speed * this.speed + Math.abs(Math.sin(this.roll)) * 1.5;
    const thrust = this.throttle * 18 + (input.boost ? 28 : 0);
    const airbrake = input.brake ? 9 + this.speed * .12 : 0;
    const stallDiveRecovery = Math.max(0, -this.verticalSpeed) * .22 * this.stallRatio;
    const acceleration = thrust - drag - 9.81 * Math.sin(this.pitch) + stallDiveRecovery - airbrake;
    this.speed = MathUtils.clamp(this.speed + acceleration * dt, 0, 110);

    // Positive roll raises the right wing, giving a left coordinated turn in our -Z frame.
    const bankedPull = input.level ? 0 : input.pitch * .45 * authority * Math.sin(this.roll);
    const turnRate = (9.81 * Math.tan(this.roll) / Math.max(14, this.speed) + bankedPull) * (1 - this.stallRatio * .8);
    this.yaw += (turnRate - input.lift * .22 * authority) * dt;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    const desiredClimb = this.speed * Math.sin(this.pitch) - 14 * this.stallRatio * this.stallRatio;
    this.verticalSpeed = MathUtils.damp(this.verticalSpeed, desiredClimb, 3, dt);
    const horizontalSpeed = this.speed * Math.cos(this.pitch);
    this.position.x -= Math.sin(this.yaw) * horizontalSpeed * dt;
    this.position.z -= Math.cos(this.yaw) * horizontalSpeed * dt;
    this.position.y += this.verticalSpeed * dt;
  }
}

export function advanceCarSpeed(speed: number, throttle: number, dt: number): number {
  // Braking is stronger than coasting; the race never reverses through checkpoints.
  return MathUtils.clamp(speed + (throttle > 0 ? 8 : throttle < 0 ? -16 : -2) * dt, 0, 32);
}
