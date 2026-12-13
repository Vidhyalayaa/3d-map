/**
 * OVERHAUL PHASE 3 — vehicle drive profiles, surface grip and the
 * entry / exit / takeover state machine (§3/§4/§6/§7).
 *
 * Pure logic, no rendering: Explore owns the models and cameras,
 * Traffic owns the instanced fleet, this module owns the rules so
 * they can be guard-tested without a scene.
 *
 * Conventions match the rest of the project: vehicles face local
 * -Z, up is +Y, yaw rotates around Y, Nepal drives on the left so
 * the driver sits on the right (+X local) in cars/buses/trucks.
 */

export type DriveKind = 'car' | 'moto' | 'tempu' | 'bus' | 'truck' | 'suv' | 'pickup' | 'emergency';
/** Round 78: kinds sharing the car-family body/interior builder
 *  with distinct silhouettes (tall SUV, double-cab pickup with
 *  open bed, plain-marked emergency SUV). Traffic already models
 *  SUV/pickup as car variants 2/1; emergency has no traffic fleet
 *  (none evidenced) and exists only as a player variant. */
export const CAR_FAMILY: ReadonlySet<DriveKind> = new Set(['car', 'suv', 'pickup', 'emergency']);
export type SeatId = 'driver' | 'passenger';
export type DriveSurface = 'asphalt' | 'concrete' | 'paving' | 'dirt' | 'gravel' | 'sand' | 'grass' | 'offroad';

export interface DriveProfile {
  kind: DriveKind;
  label: string;
  /** kg — believable Nepal-common vehicle, drives accel/brake feel. */
  mass: number;
  wheelbase: number;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  /** m/s² at full throttle on asphalt from rest (before curve falloff). */
  accel: number;
  /** m/s² service braking on asphalt. */
  brake: number;
  reverseAccel: number;
  reverseMax: number;
  topSpeed: number;
  offroadTopSpeed: number;
  /** Lateral grip decay rate (1/s) on asphalt; surfaces scale it. */
  grip: number;
  /** Steering lock at parking speed / at speed, radians. */
  steerLockLow: number;
  steerLockHigh: number;
  /** Body roll per lateral g, radians; pitch per longitudinal g. */
  rollPerG: number;
  pitchPerG: number;
  /** Centre-of-gravity height (m) — higher = more roll/weight transfer. */
  cogHeight: number;
  /** Local seat eye positions [x, y, z]; driver on the right (+X). */
  seats: Record<SeatId, [number, number, number]>;
  /** Local door hinge/standing offsets per seat side. */
  doorSide: Record<SeatId, 1 | -1>;
  hasDoors: boolean;
  /** Motorcycle-style lean instead of body roll. */
  leans: boolean;
}

export const DRIVE_PROFILES: Record<DriveKind, DriveProfile> = {
  // Car numbers preserve the pre-Phase-3 CarPhysics feel exactly
  // (accel 8.5, brake 18 via input, reverse 5/10, top 42, grip 11).
  car: {
    kind: 'car', label: 'Car', mass: 1150, wheelbase: 2.65, length: 4.3, width: 1.82, height: 1.5,
    wheelRadius: 0.33, accel: 8.5, brake: 18, reverseAccel: 5, reverseMax: 10,
    topSpeed: 42, offroadTopSpeed: 26, grip: 11, steerLockLow: 0.5, steerLockHigh: 0.16,
    rollPerG: 0.055, pitchPerG: 0.045, cogHeight: 0.55,
    seats: { driver: [0.38, 1.18, 0.25], passenger: [-0.38, 1.18, 0.25] },
    doorSide: { driver: 1, passenger: -1 }, hasDoors: true, leans: false,
  },
  moto: {
    kind: 'moto', label: 'Motorbike', mass: 165, wheelbase: 1.35, length: 2.05, width: 0.75, height: 1.15,
    wheelRadius: 0.32, accel: 6.5, brake: 9, reverseAccel: 1.3, reverseMax: 1.5,
    topSpeed: 100 / 3.6, offroadTopSpeed: 15, grip: 15, steerLockLow: 0.53, steerLockHigh: 0.12,
    rollPerG: 0, pitchPerG: 0.03, cogHeight: 0.6,
    seats: { driver: [0, 1.32, 0.18], passenger: [0, 1.38, 0.62] },
    doorSide: { driver: 1, passenger: 1 }, hasDoors: false, leans: true,
  },
  tempu: {
    kind: 'tempu', label: 'Tempu', mass: 620, wheelbase: 1.86, length: 2.6, width: 1.35, height: 1.95,
    wheelRadius: 0.26, accel: 3.6, brake: 7, reverseAccel: 2, reverseMax: 3,
    topSpeed: 55 / 3.6, offroadTopSpeed: 8.5, grip: 13, steerLockLow: 0.59, steerLockHigh: 0.14,
    rollPerG: 0.09, pitchPerG: 0.06, cogHeight: 0.75,
    seats: { driver: [0, 1.42, -0.35], passenger: [0, 1.45, 0.62] },
    doorSide: { driver: 1, passenger: 1 }, hasDoors: false, leans: false,
  },
  bus: {
    kind: 'bus', label: 'Bus', mass: 9500, wheelbase: 6.8, length: 11, width: 2.5, height: 3.1,
    wheelRadius: 0.48, accel: 2.2, brake: 6.5, reverseAccel: 1.6, reverseMax: 3,
    topSpeed: 80 / 3.6, offroadTopSpeed: 8, grip: 9, steerLockLow: 0.42, steerLockHigh: 0.1,
    rollPerG: 0.07, pitchPerG: 0.035, cogHeight: 1.15,
    seats: { driver: [0.72, 2.05, -4.35], passenger: [-0.55, 1.95, -2.6] },
    doorSide: { driver: 1, passenger: 1 }, hasDoors: true, leans: false,
  },
  truck: {
    kind: 'truck', label: 'Truck', mass: 7200, wheelbase: 4.6, length: 7.6, width: 2.45, height: 3.0,
    wheelRadius: 0.5, accel: 2.6, brake: 7, reverseAccel: 1.8, reverseMax: 3.5,
    topSpeed: 85 / 3.6, offroadTopSpeed: 9, grip: 9.5, steerLockLow: 0.45, steerLockHigh: 0.11,
    rollPerG: 0.075, pitchPerG: 0.04, cogHeight: 1.2,
    seats: { driver: [0.68, 2.1, -2.7], passenger: [-0.68, 2.1, -2.7] },
    doorSide: { driver: 1, passenger: -1 }, hasDoors: true, leans: false,
  },
  // Round 78 variants, dimensioned from the traffic car-variant
  // geometry (SUV 4.56 m tall boxy, pickup 4.60 m double-cab) so
  // the detailed player model matches the instanced one claimed.
  suv: {
    kind: 'suv', label: 'SUV', mass: 1850, wheelbase: 2.8, length: 4.56, width: 1.86, height: 1.82,
    wheelRadius: 0.36, accel: 6.8, brake: 13, reverseAccel: 4, reverseMax: 8,
    topSpeed: 38, offroadTopSpeed: 20, grip: 10, steerLockLow: 0.48, steerLockHigh: 0.15,
    rollPerG: 0.075, pitchPerG: 0.05, cogHeight: 0.72,
    seats: { driver: [0.4, 1.32, 0.15], passenger: [-0.4, 1.32, 0.15] },
    doorSide: { driver: 1, passenger: -1 }, hasDoors: true, leans: false,
  },
  pickup: {
    kind: 'pickup', label: 'Pickup', mass: 1950, wheelbase: 3.0, length: 4.6, width: 1.82, height: 1.68,
    wheelRadius: 0.36, accel: 6.2, brake: 12.5, reverseAccel: 4, reverseMax: 8,
    topSpeed: 36, offroadTopSpeed: 19, grip: 9.8, steerLockLow: 0.46, steerLockHigh: 0.14,
    rollPerG: 0.07, pitchPerG: 0.055, cogHeight: 0.7,
    seats: { driver: [0.4, 1.28, -0.25], passenger: [-0.4, 1.28, -0.25] },
    doorSide: { driver: 1, passenger: -1 }, hasDoors: true, leans: false,
  },
  emergency: {
    // Plain-marked emergency SUV (light bar + plain stripe, no
    // agency name/livery text invented). Slightly uprated brakes
    // and response tune over the SUV it derives from.
    kind: 'emergency', label: 'Emergency vehicle', mass: 1980, wheelbase: 2.8, length: 4.56, width: 1.88, height: 1.95,
    wheelRadius: 0.36, accel: 7.4, brake: 14.5, reverseAccel: 4.2, reverseMax: 8,
    topSpeed: 40, offroadTopSpeed: 20, grip: 10.4, steerLockLow: 0.48, steerLockHigh: 0.15,
    rollPerG: 0.07, pitchPerG: 0.05, cogHeight: 0.74,
    seats: { driver: [0.4, 1.32, 0.15], passenger: [-0.4, 1.32, 0.15] },
    doorSide: { driver: 1, passenger: -1 }, hasDoors: true, leans: false,
  },
};

/** Grip/accel multipliers per road surface kind (OSM `surface`
 *  data via roadSurfaceKind; 'offroad' = not on any mapped road).
 *  Loose surfaces accelerate slower, brake longer and slide more. */
export const SURFACE_GRIP: Record<DriveSurface, { grip: number; accel: number; brake: number }> = {
  asphalt: { grip: 1, accel: 1, brake: 1 },
  concrete: { grip: 0.96, accel: 0.98, brake: 0.97 },
  paving: { grip: 0.88, accel: 0.92, brake: 0.9 },
  dirt: { grip: 0.55, accel: 0.68, brake: 0.72 },
  gravel: { grip: 0.48, accel: 0.6, brake: 0.64 },
  sand: { grip: 0.38, accel: 0.45, brake: 0.55 },
  grass: { grip: 0.42, accel: 0.5, brake: 0.58 },
  offroad: { grip: 0.27, accel: 0.59, brake: 0.7 },
};

/** Engine torque curve: strong from rest, tapering toward top
 *  speed (gear changes are felt as the taper, not simulated). */
export function accelAtSpeed(profile: DriveProfile, speed: number, surface: DriveSurface): number {
  const top = surface === 'offroad' ? profile.offroadTopSpeed : profile.topSpeed;
  const frac = Math.min(1, Math.max(0, speed) / Math.max(top, 0.1));
  const curve = 1 - 0.72 * frac * frac;
  return profile.accel * curve * SURFACE_GRIP[surface].accel;
}

/** Kerb-to-kerb turning circle diameter (m) at full low-speed
 *  lock: bicycle model R = wheelbase / tan(lock), plus body
 *  overhang allowance. Bus/truck circles are far wider than car. */
export function turningCircle(profile: DriveProfile): number {
  const r = profile.wheelbase / Math.tan(profile.steerLockLow);
  return 2 * r + profile.width;
}

/** Braking distance from `speed` on a surface, metres (v²/2a). */
export function brakingDistance(profile: DriveProfile, speed: number, surface: DriveSurface): number {
  const a = profile.brake * SURFACE_GRIP[surface].brake;
  return (speed * speed) / (2 * Math.max(a, 0.1));
}

// ---------- Entry / exit / takeover state machine (§4) ----------

export type EntryPhase =
  | 'onFoot'        // not in a vehicle
  | 'doorOpening'   // door swinging, player at the door side
  | 'seating'       // player moving door-side -> seat (continuous path)
  | 'seated'        // in a seat, engine may be off or on
  | 'unseating'     // seat -> door side
  | 'doorClosing';  // door swinging shut, back on foot at the end

export interface EnterableVehicle {
  /** Stable id from the provider (Traffic index or local id). */
  id: number;
  kind: DriveKind;
  x: number; z: number; yaw: number;
  /** Current speed m/s; entry/takeover only at a standstill. */
  speed: number;
  /** Kerb-parked (empty) vs stopped in traffic (driver aboard). */
  parked: boolean;
  occupied: boolean;
  distance: number;
  /** Round 78: locked parked vehicle (needs its key, or forcing
   *  it is theft with an alarm). Undefined = legacy unlocked. */
  locked?: boolean;
  /** Round 78: player owns/rents this vehicle (has its key). */
  owned?: boolean;
}

export const ENTRY_RANGE = 3.2;
export const ENTRY_MAX_SPEED = 0.6;
const DOOR_TIME = 0.55;
const SEAT_TIME = 0.85;
/** AAA STAGE 5 / A7 (round 67): fraction of the unseating move
 *  spent opening the door BEFORE the body moves, so the player
 *  never clips through a still-closed panel on exit (the old
 *  timing moved the body and door together). */
const EXIT_DOOR_LEAD = 0.38;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * One player's relationship with one vehicle. The player position
 * during seating/unseating follows a continuous arc from the
 * door-side standing point to the seat — no teleport, and the
 * path stays outside the door swing then through the aperture,
 * never through the roof or the closed door panel.
 *
 * Occupied takeover: only at a standstill; the occupant steps out
 * to the kerb point and REMAINS in the world (occupantOut=true,
 * occupantAt set) — occupants never vanish. No violence: the
 * driver yields the vehicle and stands aside (fictional rules).
 */
export class VehicleEntry {
  phase: EntryPhase = 'onFoot';
  seat: SeatId = 'driver';
  engineOn = false;
  /** 0 closed .. 1 fully open. */
  doorOpen = 0;
  occupantOut = false;
  occupantAt: { x: number; z: number } | null = null;
  reaction = '';
  /** Stage 5: why the last exit was refused ('' when it ran). */
  exitRefusal = '';
  /** Stage 5: chosen clear standing point for the current exit
   *  (door side normally; other side / front / rear when the
   *  door side is blocked by a wall or traffic). */
  exitAt: { x: number; z: number } | null = null;
  private t = 0;
  private from = { x: 0, z: 0 };
  /** Player world position during transitions (eye height added by caller). */
  playerAt = { x: 0, z: 0 };

  constructor(readonly vehicle: EnterableVehicle) {}

  get profile(): DriveProfile { return DRIVE_PROFILES[this.vehicle.kind]; }
  get seated(): boolean { return this.phase === 'seated'; }
  get transitioning(): boolean { return this.phase !== 'onFoot' && this.phase !== 'seated'; }

  /** World point beside the door for a seat (standing room).
   *  `extra` stands that much further out from the bodywork. */
  doorPoint(seat: SeatId, extra = 0): { x: number; z: number } {
    const p = this.profile;
    const side = p.doorSide[seat];
    const [, , sz] = p.seats[seat];
    const lx = side * (p.width / 2 + 0.55 + extra);
    const lz = sz + (p.hasDoors ? 0.15 : 0.3);
    return this.localToWorld(lx, lz);
  }

  /**
   * Stage 5: ordered exit standing candidates, best first —
   * own door side, further out on the same side, the other
   * side, then clear of the nose and tail. Every candidate is
   * outside the vehicle footprint, so stepping out can never
   * end inside the bodywork; the caller picks the first one
   * its world query calls clear (no wall, no traffic).
   */
  exitCandidates(): { x: number; z: number }[] {
    const p = this.profile;
    const other: SeatId = this.seat === 'driver' ? 'passenger' : 'driver';
    const side = p.doorSide[this.seat];
    return [
      this.doorPoint(this.seat),
      this.doorPoint(this.seat, 0.65),
      this.doorPoint(other),
      this.localToWorld(side * (p.width / 2 + 0.55), -(p.length / 2 + 0.7)),
      this.localToWorld(side * (p.width / 2 + 0.55), p.length / 2 + 0.7),
      this.localToWorld(0, -(p.length / 2 + 0.85)),
      this.localToWorld(0, p.length / 2 + 0.85),
    ];
  }

  seatPoint(seat: SeatId): { x: number; z: number } {
    const [sx, , sz] = this.profile.seats[seat];
    return this.localToWorld(sx, sz);
  }

  private localToWorld(lx: number, lz: number): { x: number; z: number } {
    const { x, z, yaw } = this.vehicle;
    // Local -Z forward, +X right: world = pos + R(yaw) * local,
    // with R mapping (1,0)->(cos, -sin), (0,1)->(sin, cos) in XZ
    // for a Y-rotation (matches THREE rotation.y = yaw).
    return {
      x: x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
      z: z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
    };
  }

  /** Why entry is refused, or null when it may start. */
  refusal(player: { x: number; z: number }): string | null {
    if (this.phase !== 'onFoot') return 'Already entering';
    if (Math.hypot(player.x - this.vehicle.x, player.z - this.vehicle.z) > ENTRY_RANGE + this.profile.length / 2) {
      return 'Too far from the vehicle';
    }
    if (Math.abs(this.vehicle.speed) > ENTRY_MAX_SPEED) return 'Vehicle is moving — wait for it to stop';
    return null;
  }

  /**
   * Begin entering `seat` from the player's current position.
   * Stage 5: when a world-clear query is supplied and the door
   * side standing point is blocked (wall/traffic tight against
   * the vehicle), entry is refused with a reason instead of
   * arcing the player through the obstruction.
   */
  beginEnter(player: { x: number; z: number }, seat: SeatId = 'driver',
    clear?: (x: number, z: number) => boolean): boolean {
    if (this.refusal(player)) return false;
    if (clear && !clear(this.doorPoint(seat).x, this.doorPoint(seat).z)) {
      this.reaction = 'Door side is blocked — try the other side';
      return false;
    }
    this.seat = seat;
    this.from = { ...player };
    this.playerAt = { ...player };
    this.t = 0;
    this.phase = this.profile.hasDoors ? 'doorOpening' : 'seating';
    if (this.vehicle.occupied && seat === 'driver') {
      // Takeover: occupant yields and steps out to the kerb,
      // remaining present beside the vehicle.
      this.occupantOut = true;
      // Stage 5: the yielding driver steps clear of the door
      // swing and the player's path (rearward along the body),
      // instead of standing in the exact spot the player
      // walks to.
      const dp = this.doorPoint('driver');
      const yaw = this.vehicle.yaw;
      this.occupantAt = { x: dp.x + Math.sin(yaw) * 1.05, z: dp.z + Math.cos(yaw) * 1.05 };
      this.reaction = 'Driver steps out and stands aside';
    } else if (this.vehicle.occupied) {
      this.reaction = 'Driver nods — hop in';
    } else {
      this.reaction = '';
    }
    return true;
  }

  /**
   * Begin getting out. Stage 5: with a world-clear query the
   * exit standing point is the first clear candidate (door
   * side, further out, other side, nose, tail); if every side
   * is blocked the exit is refused with a reason and the
   * player stays seated — never placed inside a wall or in
   * traffic. Without a query the door side is used, as before.
   */
  beginExit(clear?: (x: number, z: number) => boolean): boolean {
    if (this.phase !== 'seated') { this.exitRefusal = 'Not seated'; return false; }
    if (Math.abs(this.vehicle.speed) > ENTRY_MAX_SPEED) {
      this.exitRefusal = 'Stop the vehicle before getting out';
      return false;
    }
    const candidates = this.exitCandidates();
    const chosen = clear ? candidates.find((c) => clear(c.x, c.z)) : candidates[0];
    if (!chosen) {
      this.exitRefusal = 'No clear space to step out — move the vehicle first';
      return false;
    }
    this.exitRefusal = '';
    this.exitAt = chosen;
    this.engineOn = false;
    this.t = 0;
    this.phase = 'unseating';
    return true;
  }

  toggleEngine(): boolean {
    if (this.phase !== 'seated' || this.seat !== 'driver') return false;
    this.engineOn = !this.engineOn;
    return true;
  }

  switchSeat(): boolean {
    if (this.phase !== 'seated' || Math.abs(this.vehicle.speed) > ENTRY_MAX_SPEED) return false;
    this.seat = this.seat === 'driver' ? 'passenger' : 'driver';
    if (this.seat !== 'driver') this.engineOn = false;
    this.playerAt = this.seatPoint(this.seat);
    return true;
  }

  /** Advance transitions; returns true on the frame a phase completes. */
  update(dt: number): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    const door = this.doorPoint(this.seat);
    const seat = this.seatPoint(this.seat);
    switch (this.phase) {
      case 'doorOpening': {
        // Walk the last step to the door while it swings open.
        this.t += dt / DOOR_TIME;
        const k = ease(clamp01(this.t));
        this.doorOpen = k;
        this.playerAt = {
          x: this.from.x + (door.x - this.from.x) * k,
          z: this.from.z + (door.z - this.from.z) * k,
        };
        if (this.t >= 1) { this.phase = 'seating'; this.t = 0; this.from = { ...door }; return true; }
        return false;
      }
      case 'seating': {
        this.t += dt / SEAT_TIME;
        const k = ease(clamp01(this.t));
        // Arc: swing in through the aperture, rising to seat height
        // (caller adds the height profile from seatEyeY()).
        this.playerAt = {
          x: this.from.x + (seat.x - this.from.x) * k,
          z: this.from.z + (seat.z - this.from.z) * k,
        };
        if (this.t >= 1) { this.phase = 'seated'; this.t = 0; return true; }
        return false;
      }
      case 'seated': {
        this.doorOpen = Math.max(0, this.doorOpen - dt / DOOR_TIME);
        this.playerAt = seat;
        return false;
      }
      case 'unseating': {
        this.t += dt / SEAT_TIME;
        const exit = this.exitAt ?? door;
        if (this.profile.hasDoors) {
          // Door first, body second: the panel is fully open
          // before the player starts moving through the
          // aperture, so exit never clips the closed door.
          this.doorOpen = ease(clamp01(this.t / EXIT_DOOR_LEAD));
          const k = ease(clamp01((this.t - EXIT_DOOR_LEAD) / (1 - EXIT_DOOR_LEAD)));
          this.playerAt = {
            x: seat.x + (exit.x - seat.x) * k,
            z: seat.z + (exit.z - seat.z) * k,
          };
        } else {
          const k = ease(clamp01(this.t));
          this.doorOpen = 0;
          this.playerAt = {
            x: seat.x + (exit.x - seat.x) * k,
            z: seat.z + (exit.z - seat.z) * k,
          };
        }
        if (this.t >= 1) {
          this.t = 0;
          this.phase = this.profile.hasDoors ? 'doorClosing' : 'onFoot';
          return true;
        }
        return false;
      }
      case 'doorClosing': {
        this.t += dt / DOOR_TIME;
        this.doorOpen = 1 - ease(clamp01(this.t));
        this.playerAt = this.exitAt ?? door;
        if (this.t >= 1) { this.phase = 'onFoot'; this.t = 0; this.doorOpen = 0; return true; }
        return false;
      }
      default:
        return false;
    }
  }

  /** Eye height above ground during seating (stand -> seat). */
  seatEyeY(standEye: number): number {
    const seatY = this.profile.seats[this.seat][1];
    if (this.phase === 'seated') return seatY;
    if (this.phase === 'seating') return standEye + (seatY - standEye) * ease(clamp01(this.t));
    if (this.phase === 'unseating') {
      // Eye stays at seat height while the door opens first.
      const k = this.profile.hasDoors
        ? ease(clamp01((this.t - EXIT_DOOR_LEAD) / (1 - EXIT_DOOR_LEAD)))
        : ease(clamp01(this.t));
      return seatY + (standEye - seatY) * k;
    }
    return standEye;
  }
}

/** Contextual prompt for the nearest enterable vehicle, or ''. */
export function entryPrompt(v: EnterableVehicle | null): string {
  if (!v || v.distance > ENTRY_RANGE + DRIVE_PROFILES[v.kind].length / 2) return '';
  const label = DRIVE_PROFILES[v.kind].label;
  if (Math.abs(v.speed) > ENTRY_MAX_SPEED) return `${label} moving — wait for it to stop`;
  if (v.parked && v.locked && !v.owned) return `Locked ${label.toLowerCase()} · F force the door (alarm + police)`;
  if (v.parked) return `F — get in the parked ${label.toLowerCase()} · Shift+F passenger seat`;
  if (v.occupied) return `F — ask the ${label.toLowerCase()} driver to step out · Shift+F ride as passenger`;
  return `F — get in the ${label.toLowerCase()}`;
}
