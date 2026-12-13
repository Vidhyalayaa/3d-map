/**
 * ROUND 78 — vehicle completion systems (Master Directive §4).
 *
 * Pure logic, no rendering: per-kind gearbox + engine RPM,
 * exhaust emission, indicator/hazard blink, suspension travel,
 * headlight cone parameters, ownership/locking/theft rules,
 * buy/rent pricing at existing workshop/garage POIs, and the
 * trunk/storage capacity model (contents arrive in R79).
 *
 * Ground-truth notes: SUV/pickup already exist in traffic as car
 * variants 2/1, so they are real Mahendranagar-common kinds. The
 * emergency kind is a plain-marked SUV derivative (light bar +
 * plain stripe, NO agency name or livery text invented); no
 * emergency traffic fleet is evidenced, so none is added to
 * traffic. A sports/supercar kind is deliberately NOT added: no
 * such traffic model exists and it is not a believable common
 * vehicle in Mahendranagar (recorded in the R78 QC).
 */

import { DRIVE_PROFILES, type DriveKind } from './vehicleDrive';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

// ---------- Per-kind powertrain table ----------

export interface Powertrain {
  fuel: 'petrol' | 'diesel';
  /** Forward gear count (automatic; manual override uses same). */
  gears: number;
  idleRpm: number;
  redlineRpm: number;
  /** Speed (m/s) at redline in 1st gear; higher gears scale by
   *  the geometric ratio step below. */
  firstGearTop: number;
  /** Ratio step between gears (>1 = taller). */
  ratioStep: number;
  /** Upshift at this fraction of redline under light throttle;
   *  full throttle holds to near redline (kickdown logic). */
  shiftUpFrac: number;
  /** Exhaust outlet local offset [x, y, z] (forward -Z). */
  exhaustAt: [number, number, number];
  /** Trunk / load-bed / luggage capacity for the R79 hook. */
  trunkKg: number;
  trunkLitres: number;
  /** Headlight cone: range m, half-angle rad, at full night. */
  beamRange: number;
  beamAngle: number;
  /** Suspension travel (m) and stiffness feel per kind. */
  suspensionTravel: number;
  /** Legal acquisition at a workshop/garage POI (rupees). Bus
   *  and truck are rent-only in practice (buy = null). */
  buyPrice: number | null;
  rentPerDay: number;
}

export const POWERTRAINS: Record<DriveKind, Powertrain> = {
  car: {
    fuel: 'petrol', gears: 5, idleRpm: 800, redlineRpm: 6000,
    firstGearTop: 11, ratioStep: 1.42, shiftUpFrac: 0.62,
    exhaustAt: [0.55, 0.24, 2.1], trunkKg: 120, trunkLitres: 350,
    beamRange: 42, beamAngle: 0.42, suspensionTravel: 0.09,
    buyPrice: 2_800_000, rentPerDay: 4500,
  },
  moto: {
    fuel: 'petrol', gears: 5, idleRpm: 1400, redlineRpm: 9000,
    firstGearTop: 9, ratioStep: 1.35, shiftUpFrac: 0.66,
    exhaustAt: [0.18, 0.32, 0.95], trunkKg: 8, trunkLitres: 18,
    beamRange: 30, beamAngle: 0.36, suspensionTravel: 0.11,
    buyPrice: 320_000, rentPerDay: 1200,
  },
  tempu: {
    fuel: 'petrol', gears: 4, idleRpm: 1100, redlineRpm: 5500,
    firstGearTop: 6.5, ratioStep: 1.4, shiftUpFrac: 0.6,
    exhaustAt: [0.4, 0.22, 1.25], trunkKg: 60, trunkLitres: 160,
    beamRange: 30, beamAngle: 0.4, suspensionTravel: 0.07,
    buyPrice: 650_000, rentPerDay: 1800,
  },
  bus: {
    fuel: 'diesel', gears: 6, idleRpm: 650, redlineRpm: 2600,
    firstGearTop: 5, ratioStep: 1.45, shiftUpFrac: 0.72,
    exhaustAt: [0.9, 0.3, 5.4], trunkKg: 600, trunkLitres: 1800,
    beamRange: 48, beamAngle: 0.44, suspensionTravel: 0.14,
    buyPrice: null, rentPerDay: 14000,
  },
  truck: {
    fuel: 'diesel', gears: 6, idleRpm: 650, redlineRpm: 2800,
    firstGearTop: 5.5, ratioStep: 1.44, shiftUpFrac: 0.72,
    exhaustAt: [0.85, 0.32, 3.7], trunkKg: 2500, trunkLitres: 6500,
    beamRange: 48, beamAngle: 0.44, suspensionTravel: 0.15,
    buyPrice: null, rentPerDay: 12000,
  },
  suv: {
    fuel: 'diesel', gears: 6, idleRpm: 750, redlineRpm: 4200,
    firstGearTop: 9.5, ratioStep: 1.4, shiftUpFrac: 0.62,
    exhaustAt: [0.58, 0.26, 2.23], trunkKg: 220, trunkLitres: 650,
    beamRange: 46, beamAngle: 0.43, suspensionTravel: 0.13,
    buyPrice: 6_500_000, rentPerDay: 9000,
  },
  pickup: {
    fuel: 'diesel', gears: 6, idleRpm: 750, redlineRpm: 4200,
    firstGearTop: 9, ratioStep: 1.4, shiftUpFrac: 0.62,
    exhaustAt: [0.58, 0.26, 2.25], trunkKg: 900, trunkLitres: 1400,
    beamRange: 46, beamAngle: 0.43, suspensionTravel: 0.14,
    buyPrice: 5_200_000, rentPerDay: 8000,
  },
  emergency: {
    fuel: 'diesel', gears: 6, idleRpm: 750, redlineRpm: 4400,
    firstGearTop: 9.5, ratioStep: 1.4, shiftUpFrac: 0.64,
    exhaustAt: [0.58, 0.26, 2.23], trunkKg: 260, trunkLitres: 700,
    beamRange: 50, beamAngle: 0.45, suspensionTravel: 0.13,
    buyPrice: null, rentPerDay: 10000,
  },
};

/** Speed at redline in gear `g` (1-based), m/s. */
export function gearTopSpeed(kind: DriveKind, gear: number): number {
  const pt = POWERTRAINS[kind];
  const g = clamp(Math.round(gear), 1, pt.gears);
  return pt.firstGearTop * Math.pow(pt.ratioStep, g - 1);
}

// ---------- Gearbox + RPM ----------

export type Selector = 'P' | 'R' | 'N' | 'D' | 'M';

export interface GearboxState {
  selector: Selector;
  /** Current forward gear 1..gears (meaningful in D/M). */
  gear: number;
  rpm: number;
  /** Seconds since last shift (shift cue + torque dip). */
  sinceShift: number;
  /** Set on the frame a shift happens (cue hook), then cleared. */
  shifted: 'up' | 'down' | null;
  /** Engine run time since start (cold-start vapour window). */
  runTime: number;
}

export function freshGearbox(): GearboxState {
  return { selector: 'P', gear: 1, rpm: 0, sinceShift: 9, shifted: null, runTime: 0 };
}

/** Display label for the cluster: P / R / N / D3 / M2 … */
export function gearLabel(gb: GearboxState): string {
  if (gb.selector === 'D' || gb.selector === 'M') return `${gb.selector}${gb.gear}`;
  return gb.selector;
}

/**
 * Advance the gearbox one step. `speed` is signed longitudinal
 * m/s, `throttle` -1..1 (driver demand), `engineOn` gates RPM.
 * Automatic logic: upshift at shiftUpFrac of redline under light
 * throttle, hold gears toward redline at full throttle, kickdown
 * one (or two) gears on a full-throttle demand at cruise, down-
 * shift as speed falls. Manual (M) holds the chosen gear except
 * redline protection upshift and anti-stall downshift. Selector
 * changes are refused at speed except D<->M and N (see
 * setSelector). RPM is a real model: road speed through the
 * gear ratio, floored at idle with the engine on, plus a flare
 * under throttle at low speed (torque converter / clutch slip).
 */
export function updateGearbox(
  gb: GearboxState, kind: DriveKind, dt: number,
  speed: number, throttle: number, engineOn: boolean,
): GearboxState {
  const pt = POWERTRAINS[kind];
  const step = clamp(dt, 0, 0.25);
  gb.shifted = null;
  gb.sinceShift += step;
  if (!engineOn) {
    gb.rpm = Math.max(0, gb.rpm - pt.redlineRpm * step * 1.6);
    gb.runTime = 0;
    return gb;
  }
  gb.runTime += step;
  const v = Math.abs(speed);
  const demand = clamp(throttle, -1, 1);

  if (gb.selector === 'D') {
    // Kickdown: full demand at cruise drops gears for overtaking.
    if (demand > 0.85 && v > 6 && gb.gear > 1 && gb.sinceShift > 0.7) {
      const targetTop = gearTopSpeed(kind, gb.gear - 1);
      if (v < targetTop * 0.99) {
        gb.gear -= v < gearTopSpeed(kind, Math.max(1, gb.gear - 2)) * 0.8 && gb.gear > 2 ? 2 : 1;
        gb.shifted = 'down'; gb.sinceShift = 0;
      }
    }
    // Upshift: light throttle shifts early, full throttle holds.
    const upFrac = pt.shiftUpFrac + Math.max(0, demand) * (0.97 - pt.shiftUpFrac);
    if (gb.gear < pt.gears && gb.sinceShift > 0.55
      && v > gearTopSpeed(kind, gb.gear) * upFrac) {
      gb.gear++; gb.shifted = 'up'; gb.sinceShift = 0;
    }
    // Downshift as speed falls below this gear's usable band.
    if (gb.gear > 1 && gb.sinceShift > 0.55
      && v < gearTopSpeed(kind, gb.gear - 1) * 0.42) {
      gb.gear--; gb.shifted = 'down'; gb.sinceShift = 0;
    }
  } else if (gb.selector === 'M') {
    // Redline protection + anti-stall only; driver chooses rest.
    if (gb.gear < pt.gears && v > gearTopSpeed(kind, gb.gear) * 0.99) {
      gb.gear++; gb.shifted = 'up'; gb.sinceShift = 0;
    } else if (gb.gear > 1 && v < gearTopSpeed(kind, gb.gear - 1) * 0.3) {
      gb.gear--; gb.shifted = 'down'; gb.sinceShift = 0;
    }
  }

  // RPM from road speed through the selected gear.
  let target: number;
  if (gb.selector === 'P' || gb.selector === 'N') {
    // Free-revving in park/neutral with throttle blips.
    target = pt.idleRpm + Math.max(0, demand) * (pt.redlineRpm - pt.idleRpm) * 0.75;
  } else if (gb.selector === 'R') {
    const frac = clamp(v / Math.max(DRIVE_PROFILES[kind].reverseMax, 0.5), 0, 1);
    target = pt.idleRpm + frac * (pt.redlineRpm * 0.55 - pt.idleRpm)
      + Math.max(0, -demand) * 500;
  } else {
    const frac = clamp(v / gearTopSpeed(kind, gb.gear), 0, 1.05);
    target = pt.idleRpm + frac * (pt.redlineRpm - pt.idleRpm);
    // Converter/clutch flare pulling away under throttle.
    if (v < 4 && demand > 0) target += demand * (pt.redlineRpm - pt.idleRpm) * 0.16 * (1 - v / 4);
  }
  // Shift torque dip: RPM settles quickly but not instantly.
  const rate = gb.sinceShift < 0.3 ? 9 : 5;
  gb.rpm += (clamp(target, pt.idleRpm * 0.92, pt.redlineRpm) - gb.rpm)
    * (1 - Math.exp(-rate * step));
  return gb;
}

/** Selector change rules. Returns true when accepted. P/R only
 *  near standstill (real interlock); D/M/N any time; leaving P
 *  needs the engine on for D/R (brake interlock simplified). */
export function setSelector(
  gb: GearboxState, next: Selector, speed: number, engineOn: boolean,
): boolean {
  if (next === gb.selector) return true;
  const moving = Math.abs(speed) > 0.8;
  if ((next === 'P' || next === 'R') && moving) return false;
  if (gb.selector === 'R' && next === 'D' && speed < -0.8) return false;
  if ((next === 'D' || next === 'R' || next === 'M') && !engineOn) return false;
  gb.selector = next;
  if (next === 'D' || next === 'M') gb.gear = Math.max(1, gb.gear);
  return true;
}

/** Manual override shift (M only, or D flips to M first). */
export function manualShift(gb: GearboxState, kind: DriveKind, dir: 1 | -1): boolean {
  if (gb.selector === 'D') gb.selector = 'M';
  if (gb.selector !== 'M') return false;
  const next = clamp(gb.gear + dir, 1, POWERTRAINS[kind].gears);
  if (next === gb.gear) return false;
  gb.gear = next;
  gb.shifted = dir > 0 ? 'up' : 'down';
  gb.sinceShift = 0;
  return true;
}

/** Normalized RPM 0..1 for synth pitch / tach needle. */
export function rpm01(gb: GearboxState, kind: DriveKind): number {
  const pt = POWERTRAINS[kind];
  return clamp((gb.rpm - pt.idleRpm) / (pt.redlineRpm - pt.idleRpm), 0, 1);
}

/** Engine synth fundamental per kind: diesel idles lower and
 *  growls; petrol revs higher; moto highest. Hz. */
export function engineHzFor(kind: DriveKind, gb: GearboxState): number {
  const pt = POWERTRAINS[kind];
  const base = pt.fuel === 'diesel' ? 34 : kind === 'moto' ? 62 : 48;
  const span = pt.fuel === 'diesel' ? 95 : kind === 'moto' ? 210 : 165;
  return base + rpm01(gb, kind) * span + (gb.rpm > 0 ? 6 : 0);
}

// ---------- Exhaust ----------

export interface ExhaustEmission {
  /** Particles per second to spawn (0 = none). */
  rate: number;
  /** 0 clear vapour .. 1 dense dark smoke. */
  darkness: number;
  /** Initial puff size (m) and opacity 0..1. */
  size: number;
  opacity: number;
  /** Backward exit speed m/s (plus vehicle motion handled by caller). */
  exitSpeed: number;
}

/**
 * Exhaust model: cold-start vapour for the first ~25 s of engine
 * run (white, visible at idle), petrol nearly clear when warm
 * except a puff on hard throttle, diesel smoke under load
 * (bus/truck/SUV/pickup/emergency) scaling with throttle × RPM,
 * worst on a full-throttle pull-away. Engine off = nothing.
 */
export function exhaustEmission(
  kind: DriveKind, gb: GearboxState, throttle: number, engineOn: boolean,
): ExhaustEmission {
  if (!engineOn || gb.rpm <= 0) return { rate: 0, darkness: 0, size: 0, opacity: 0, exitSpeed: 0 };
  const pt = POWERTRAINS[kind];
  const load = clamp(Math.abs(throttle), 0, 1);
  const rev = rpm01(gb, kind);
  const cold = clamp(1 - gb.runTime / 25, 0, 1);
  if (pt.fuel === 'diesel') {
    const smoke = clamp(load * (0.35 + rev * 0.85) + cold * 0.25, 0, 1);
    return {
      rate: 6 + load * 26 + rev * 10,
      darkness: smoke,
      size: 0.16 + smoke * 0.3,
      opacity: 0.1 + smoke * 0.5,
      exitSpeed: 2.2 + load * 4.5,
    };
  }
  const vapour = cold * (0.5 + load * 0.5);
  const puff = load > 0.8 && rev > 0.5 ? 0.25 : 0;
  return {
    rate: 3 + vapour * 14 + load * 8,
    darkness: puff * 0.4,
    size: 0.12 + vapour * 0.16,
    opacity: 0.05 + vapour * 0.34 + puff * 0.2,
    exitSpeed: 2 + load * 4,
  };
}

// ---------- Indicators / hazard ----------

export type IndicatorState = -1 | 0 | 1 | 'hazard';

export interface BlinkState {
  leftOn: boolean;
  rightOn: boolean;
  /** True on the frame the lamps switch (click cue hook). */
  clicked: boolean;
}

/** ~1.6 Hz flasher (matches the existing lamp blink phase);
 *  hazard flashes both sides. `phase` is seconds. */
export function blinkAt(indicator: IndicatorState, phase: number, prevPhase = phase): BlinkState {
  const on = Math.floor(phase * 1.6) % 2 === 0;
  const wasOn = Math.floor(prevPhase * 1.6) % 2 === 0;
  const active = indicator !== 0;
  return {
    leftOn: active && on && (indicator === -1 || indicator === 'hazard'),
    rightOn: active && on && (indicator === 1 || indicator === 'hazard'),
    clicked: active && on !== wasOn,
  };
}

// ---------- Suspension ----------

export interface SuspensionState {
  /** Compression per corner [FL, FR, RL, RR], metres (+ = compressed). */
  corners: [number, number, number, number];
  /** Body heave (m, + up) and extra pitch/roll beyond physics. */
  heave: number;
  pitch: number;
  roll: number;
}

/**
 * Visible suspension: nose dive under braking, squat under
 * acceleration, outer-corner compression in turns, scaled by
 * per-kind travel (bus/truck soft and long, car short). Inputs
 * are longitudinal accel m/s² (+ accelerating) and lateral g.
 * Pure + clamped to travel; caller applies corner offsets to
 * wheel groups and heave/pitch/roll to the body.
 */
export function suspensionFor(
  kind: DriveKind, accel: number, lateralG: number,
): SuspensionState {
  const travel = POWERTRAINS[kind].suspensionTravel;
  const long = clamp(accel / 6, -1, 1);      // + accel squats rear
  const lat = clamp(lateralG, -1, 1);        // + turning right loads left
  const front = clamp(-long, -1, 1) * travel * 0.55;
  const rear = clamp(long, -1, 1) * travel * 0.55;
  const left = lat * travel * 0.5;
  const right = -lat * travel * 0.5;
  const c = (v: number) => clamp(v, -travel, travel);
  const corners: [number, number, number, number] = [
    c(front + left), c(front + right), c(rear + left), c(rear + right),
  ];
  const wheelbase = DRIVE_PROFILES[kind].wheelbase;
  const track = DRIVE_PROFILES[kind].width;
  return {
    corners,
    heave: -(corners[0] + corners[1] + corners[2] + corners[3]) / 4 * 0.6,
    pitch: Math.atan2((corners[0] + corners[1]) / 2 - (corners[2] + corners[3]) / 2, wheelbase),
    roll: Math.atan2((corners[0] + corners[2]) / 2 - (corners[1] + corners[3]) / 2, track),
  };
}

// ---------- Headlights ----------

/** Player headlight cone strength at a night factor 0..1.
 *  One SpotLight for the player vehicle only (bench-safe: it
 *  exists in explore drive mode, never in the map bench). */
export function headlightIntensity(kind: DriveKind, night: number, engineOn: boolean): number {
  if (!engineOn) return 0;
  const n = clamp(night, 0, 1);
  if (n < 0.15) return 0;
  return (n - 0.15) / 0.85 * (kind === 'moto' || kind === 'tempu' ? 55 : 90);
}

// ---------- Ownership / locking / theft ----------

export type Ownership = 'none' | 'owned' | 'rented';

export interface VehicleTitle {
  kind: DriveKind;
  ownership: Ownership;
  locked: boolean;
  /** Inventory key item id when the player holds the key. */
  keyId: string | null;
  /** Rent expiry (epoch ms); 0 = not rented / no expiry. */
  rentUntil: number;
  /** Alarm seconds remaining (theft of a locked vehicle). */
  alarmT: number;
  /** Trunk state for the R79 storage hook. */
  trunkOpen: boolean;
  trunkKgUsed: number;
}

export function freshTitle(kind: DriveKind): VehicleTitle {
  return {
    kind, ownership: 'none', locked: false, keyId: null,
    rentUntil: 0, alarmT: 0, trunkOpen: false, trunkKgUsed: 0,
  };
}

export const keyIdFor = (kind: DriveKind) => `vehicle-key-${kind}`;

/** Deterministic locked state for a parked traffic vehicle:
 *  most kerb-parked cars are locked, some are not. Hash of the
 *  traffic id only — no RNG stream is touched. Occupied/stopped
 *  vehicles are never "locked" (driver aboard). */
export function parkedLocked(trafficId: number, parked: boolean, occupied: boolean): boolean {
  if (!parked || occupied) return false;
  return (((trafficId + 1) * 2654435761) >>> 10) % 10 < 7;
}

export type EntryLegality =
  | 'own'          // player vehicle / has key — no offense
  | 'unlocked'     // unlocked parked vehicle — taking it is theft
  | 'forced'       // locked, no key — forced entry, alarm
  | 'takeover'     // occupied, driver yields — existing offense
  | 'passenger';   // riding along — no offense

export function entryLegality(opts: {
  parked: boolean; occupied: boolean; locked: boolean;
  hasKey: boolean; seat: 'driver' | 'passenger';
}): EntryLegality {
  if (opts.seat === 'passenger') return 'passenger';
  if (opts.hasKey) return 'own';
  if (opts.occupied) return 'takeover';
  if (opts.parked && opts.locked) return 'forced';
  return 'unlocked';
}

/** Wanted heat for a legality class, mapped onto the existing
 *  offense table by the caller ('takeover' heat = 45 today).
 *  Forced entry with alarm is hottest; own/passenger = 0.
 *  Stealing never harms people — heat only. */
export function theftHeat(legality: EntryLegality): number {
  switch (legality) {
    case 'forced': return 60;
    case 'takeover': return 45;
    case 'unlocked': return 35;
    default: return 0;
  }
}

/** Lock/unlock with the key. Without the key nothing changes. */
export function setLocked(title: VehicleTitle, locked: boolean, hasKey: boolean): boolean {
  if (!hasKey) return false;
  title.locked = locked;
  if (locked) title.trunkOpen = false;
  return true;
}

// ---------- Buy / rent at a workshop/garage POI ----------

export interface AcquireResult {
  ok: boolean;
  line: string;
  cost: number;
  title: VehicleTitle | null;
}

/**
 * Legally acquire a vehicle at an existing workshop/garage POI
 * (the caller supplies the real named place; no business name is
 * invented here). Buying needs the full price; bus/truck/
 * emergency are rent-only. Renting charges one day up front and
 * sets an expiry; the key goes to inventory either way.
 */
export function acquireVehicle(
  kind: DriveKind, mode: 'buy' | 'rent', wallet: number,
  placeName: string, now: number,
): AcquireResult {
  const pt = POWERTRAINS[kind];
  const label = DRIVE_PROFILES[kind].label.toLowerCase();
  if (mode === 'buy' && pt.buyPrice === null) {
    return {
      ok: false, cost: 0, title: null,
      line: `The ${label} is rent-only here at ${placeName} — Rs ${pt.rentPerDay.toLocaleString('en-IN')} a day.`,
    };
  }
  const cost = mode === 'buy' ? pt.buyPrice! : pt.rentPerDay;
  // Round 84 QA: NaN wallet made `wallet < cost` false — a free car.
  if (!Number.isFinite(wallet) || wallet < cost) {
    return {
      ok: false, cost, title: null,
      line: `${mode === 'buy' ? 'Buying' : 'Renting'} the ${label} costs Rs ${cost.toLocaleString('en-IN')} — wallet has Rs ${wallet.toLocaleString('en-IN')}. Earn with errands (T).`,
    };
  }
  const title = freshTitle(kind);
  title.ownership = mode === 'buy' ? 'owned' : 'rented';
  title.keyId = keyIdFor(kind);
  title.locked = false;
  title.rentUntil = mode === 'rent'
    ? (Number.isFinite(now) ? now : 0) + 24 * 3600 * 1000 : 0;
  return {
    ok: true, cost, title,
    line: mode === 'buy'
      ? `Bought the ${label} at ${placeName} for Rs ${cost.toLocaleString('en-IN')}. Key in your pocket — K locks/unlocks, it stays yours.`
      : `Rented the ${label} at ${placeName} for Rs ${cost.toLocaleString('en-IN')} (24 h). Key in your pocket — K locks/unlocks.`,
  };
}

/** Rent expiry check; expired rental reverts to unowned+locked
 *  (the yard takes it back — caller parks/retires the vehicle). */
export function rentExpired(title: VehicleTitle, now: number): boolean {
  return title.ownership === 'rented' && title.rentUntil > 0 && now > title.rentUntil;
}

// ---------- Trunk / storage hook (contents in R79) ----------

export function trunkCapacity(kind: DriveKind): { kg: number; litres: number } {
  const pt = POWERTRAINS[kind];
  return { kg: pt.trunkKg, litres: pt.trunkLitres };
}

/** Open/close the trunk. Locked vehicle = trunk stays shut
 *  unless the player holds the key. Contents/looting = R79. */
export function setTrunkOpen(title: VehicleTitle, open: boolean, hasKey: boolean): boolean {
  if (open && title.locked && !hasKey) return false;
  title.trunkOpen = open;
  return true;
}

export function trunkCanStore(title: VehicleTitle, addKg: number): boolean {
  return title.trunkOpen
    && title.trunkKgUsed + Math.max(0, addKg) <= POWERTRAINS[title.kind].trunkKg;
}

// ---------- Save / restore of the title ----------

/** Validate a restored title (save/load). Anything malformed
 *  restores as a plain unowned title for `fallbackKind` — a
 *  corrupt save never invents ownership or a key. */
export function restoreTitle(raw: unknown, fallbackKind: DriveKind): VehicleTitle {
  const title = freshTitle(fallbackKind);
  if (!raw || typeof raw !== 'object') return title;
  const r = raw as Partial<VehicleTitle>;
  if (r.kind !== fallbackKind) return title;
  if (r.ownership === 'owned' || r.ownership === 'rented') {
    title.ownership = r.ownership;
    title.keyId = keyIdFor(fallbackKind);
  }
  title.locked = r.locked === true && title.ownership !== 'none';
  title.rentUntil = typeof r.rentUntil === 'number' && Number.isFinite(r.rentUntil)
    ? Math.min(4e12, Math.max(0, r.rentUntil)) : 0;
  title.trunkKgUsed = typeof r.trunkKgUsed === 'number' && Number.isFinite(r.trunkKgUsed)
    ? clamp(r.trunkKgUsed, 0, POWERTRAINS[fallbackKind].trunkKg) : 0;
  return title;
}
