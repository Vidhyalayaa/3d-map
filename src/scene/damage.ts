/**
 * OVERHAUL PHASE 6 — damage, destruction, emergency response and
 * persistent world state (§12/§19/§25/§27). Pure logic, no
 * rendering: Explore owns models/cameras, this module owns the
 * rules so they can be guard-tested without a scene.
 *
 * Tasteful fictional-game framing: vehicles and props take
 * damage, people never do — pedestrians dodge or fall safely and
 * get up (traffic.ts), police respond to reckless driving and
 * takeovers as a wanted-state foundation, and the only explosion
 * is a cinematic vehicle fire at extreme damage. Damage numbers
 * are parametric dressing, flagged in the QC report; no real
 * business, sign text or place is invented here — errands and
 * respawn/repair points come from real named POI data supplied
 * by the caller.
 */

import type { DriveKind } from './vehicleDrive';

// ---------- Vehicle damage (§12) ----------

export type DamageZone = 'front' | 'rear' | 'left' | 'right' | 'roof';

export interface VehicleDamage {
  /** 100 = pristine, 0 = destroyed. */
  health: number;
  /** Per-panel dent/scuff depth 0..1. */
  zones: Record<DamageZone, number>;
  /** Component damage 0..1 (1 = broken). */
  glass: number;
  headlamp: number;
  taillamp: number;
  mirrorLeft: number;
  mirrorRight: number;
  /** [front-left, front-right, rear-left, rear-right] 0..1. */
  tires: [number, number, number, number];
  engine: number;
  /** Fire intensity 0..1; >0 burns health down to explosion. */
  fire: number;
  burnt: boolean;
  impacts: number;
}

export function freshDamage(): VehicleDamage {
  return {
    health: 100,
    zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0 },
    glass: 0, headlamp: 0, taillamp: 0,
    mirrorLeft: 0, mirrorRight: 0,
    tires: [0, 0, 0, 0], engine: 0, fire: 0, burnt: false, impacts: 0,
  };
}

export type ImpactSeverity = 'none' | 'scuff' | 'dent' | 'heavy' | 'severe';

export interface ImpactInput {
  /** Closing speed into the obstacle, m/s (always positive). */
  closingSpeed: number;
  /** Other party mass / own mass (wall ≈ 4, same car ≈ 1). */
  massRatio: number;
  /** Impact direction in vehicle-local space: forward is -Z,
   *  right is +X. The zone hit is where the blow lands. */
  localX: number;
  localZ: number;
}

export interface ImpactResult {
  severity: ImpactSeverity;
  zone: DamageZone;
  healthLost: number;
  broke: string[];
  caughtFire: boolean;
}

// Round 84 QA: NaN-safe — a NaN input used to poison health/zones
// permanently (repairCost NaN, performance factors stuck).
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Which panel takes the blow, from the local impact direction. */
export function impactZone(localX: number, localZ: number): DamageZone {
  if (Math.abs(localZ) >= Math.abs(localX)) return localZ < 0 ? 'front' : 'rear';
  return localX > 0 ? 'right' : 'left';
}

/**
 * Apply one collision. Energy scales with closing speed squared
 * and the mass ratio, so a parking nudge only scuffs paint while
 * a fast head-on into a wall wrecks the front, breaks lamps and
 * glass, hurts the engine and can start a fire. A minor bump is
 * never destruction: below ~2 m/s nothing structural happens.
 */
export function applyImpact(d: VehicleDamage, input: ImpactInput): ImpactResult {
  const zone = impactZone(input.localX, input.localZ);
  const speed = Number.isFinite(input.closingSpeed) ? Math.max(0, input.closingSpeed) : 0;
  const mass = Number.isFinite(input.massRatio)
    ? Math.min(6, Math.max(0.05, input.massRatio)) : 1;
  if (d.burnt || speed < 1.2) {
    return { severity: 'none', zone, healthLost: 0, broke: [], caughtFire: false };
  }
  d.impacts++;
  // Kinetic severity: ~ (km/h / 10)^2 scaled by mass share.
  const energy = (speed * speed) / 28 * (mass / (1 + mass)) * 2;
  const severity: ImpactSeverity =
    speed < 2.5 ? 'scuff' : energy < 2.2 ? 'dent' : energy < 7 ? 'heavy' : 'severe';
  const broke: string[] = [];
  const before = {
    glass: d.glass, headlamp: d.headlamp, taillamp: d.taillamp,
    mirrorLeft: d.mirrorLeft, mirrorRight: d.mirrorRight, engine: d.engine,
    tires: [...d.tires] as number[],
  };

  const panel = severity === 'scuff' ? 0.08
    : Math.min(1, 0.18 + energy * 0.09);
  d.zones[zone] = clamp01(d.zones[zone] + panel);
  // Glancing blows spread a little to the neighbouring panel.
  if (zone === 'front' || zone === 'rear') {
    const side: DamageZone = input.localX > 0 ? 'right' : 'left';
    d.zones[side] = clamp01(d.zones[side] + panel * 0.3);
  }

  if (severity === 'heavy' || severity === 'severe') {
    if (zone === 'front') {
      d.headlamp = clamp01(d.headlamp + energy * 0.16);
      d.engine = clamp01(d.engine + energy * 0.075);
      d.glass = clamp01(d.glass + energy * 0.07);
    } else if (zone === 'rear') {
      d.taillamp = clamp01(d.taillamp + energy * 0.16);
      d.glass = clamp01(d.glass + energy * 0.04);
    } else {
      const mirror = zone === 'left' ? 'mirrorLeft' : 'mirrorRight';
      d[mirror] = clamp01(d[mirror] + energy * 0.22);
      d.glass = clamp01(d.glass + energy * 0.09);
      // Side hits chew the tyres on that side — handling suffers.
      const idx = zone === 'left' ? [0, 2] : [1, 3];
      for (const i of idx) d.tires[i] = clamp01(d.tires[i] + energy * 0.055);
    }
    if (severity === 'severe') {
      d.zones.roof = clamp01(d.zones.roof + 0.25);
      d.glass = clamp01(d.glass + 0.3);
    }
  }

  const healthLost = severity === 'scuff' ? Math.min(1.5, energy)
    : Math.min(46, 1.5 + energy * 3.1);
  d.health = Math.max(0, d.health - healthLost);

  // Fire only at extreme damage: a wrecked engine bay or a
  // near-destroyed vehicle taking another hard hit.
  let caughtFire = false;
  if (d.fire <= 0 && ((d.engine > 0.72 && severity !== 'scuff' && severity !== 'dent')
    || (d.health < 14 && (severity === 'heavy' || severity === 'severe')))) {
    d.fire = 0.35;
    caughtFire = true;
  }

  const names: [string, number, number][] = [
    ['glass', before.glass, d.glass],
    ['headlamp', before.headlamp, d.headlamp],
    ['taillamp', before.taillamp, d.taillamp],
    ['mirror', Math.max(before.mirrorLeft, before.mirrorRight), Math.max(d.mirrorLeft, d.mirrorRight)],
    ['engine', before.engine, d.engine],
  ];
  for (const [name, b, a] of names) if (b < 0.65 && a >= 0.65) broke.push(name);
  if (before.tires.every((t) => t < 0.65) && d.tires.some((t) => t >= 0.65)) broke.push('tire');

  return { severity, zone, healthLost, broke, caughtFire };
}

export type DamageEvent = 'fire' | 'explosion' | null;

/**
 * Advance fire/smoke state. A burning vehicle loses health; at
 * zero it explodes once (cinematic, fictional) and is left a
 * burnt wreck. Returns the event that fired this tick, if any.
 */
export function tickDamage(d: VehicleDamage, dt: number): DamageEvent {
  // Round 84 QA: negative/NaN dt used to heal a burning vehicle.
  if (!Number.isFinite(dt) || dt <= 0) return null;
  if (d.burnt || d.fire <= 0) return null;
  d.fire = clamp01(d.fire + dt * 0.055);
  d.health = Math.max(0, d.health - dt * (2.2 + d.fire * 5.5));
  if (d.health <= 0) {
    d.burnt = true;
    d.fire = 0;
    d.zones = { front: 1, rear: 1, left: 1, right: 1, roof: 1 };
    d.glass = 1; d.headlamp = 1; d.taillamp = 1;
    d.mirrorLeft = 1; d.mirrorRight = 1; d.engine = 1;
    d.tires = [1, 1, 1, 1];
    return 'explosion';
  }
  return null;
}

export interface PerformanceFactors {
  accelMul: number;
  topMul: number;
  gripMul: number;
  /** Steering pull from uneven tyre damage, -1..1. */
  steerPull: number;
  /** Smoke emission 0..1 (engine damage / fire). */
  smoke: number;
  canDrive: boolean;
}

/** How damage degrades driving: engine → power, tyres → grip. */
export function performanceFactors(d: VehicleDamage): PerformanceFactors {
  const tireAvg = (d.tires[0] + d.tires[1] + d.tires[2] + d.tires[3]) / 4;
  const leftTires = (d.tires[0] + d.tires[2]) / 2;
  const rightTires = (d.tires[1] + d.tires[3]) / 2;
  return {
    accelMul: d.burnt ? 0 : Math.max(0.22, 1 - d.engine * 0.72),
    topMul: d.burnt ? 0 : Math.max(0.3, 1 - d.engine * 0.55 - tireAvg * 0.18),
    gripMul: Math.max(0.45, 1 - tireAvg * 0.5),
    steerPull: (rightTires - leftTires) * 0.55,
    smoke: d.burnt ? 0.12 : clamp01(d.engine * 0.85 + d.fire),
    canDrive: !d.burnt && d.health > 2,
  };
}

/** Workshop repair price in rupees (parametric). Burnt wrecks
 *  cost the most — a full rebuild, never a free reset. */
export function repairCost(d: VehicleDamage): number {
  if (d.health >= 99.5 && d.fire <= 0) return 0;
  const base = (100 - d.health) * 14;
  const parts = (d.glass + d.headlamp + d.taillamp + d.mirrorLeft + d.mirrorRight
    + d.tires.reduce((a, t) => a + t, 0)) * 320;
  return Math.round((base + parts + (d.burnt ? 6500 : 0)) / 10) * 10;
}

export function repairDamage(d: VehicleDamage): void {
  Object.assign(d, freshDamage());
}

/** One-line damage read for the HUD. */
export function damageLabel(d: VehicleDamage): string {
  if (d.burnt) return 'burnt wreck';
  if (d.fire > 0) return 'ON FIRE — get out!';
  if (d.health >= 97) return 'undamaged';
  if (d.health >= 80) return `scuffed (${Math.round(d.health)}%)`;
  if (d.health >= 55) return `dented (${Math.round(d.health)}%)`;
  if (d.health >= 30) return `badly damaged (${Math.round(d.health)}%)`;
  return `nearly wrecked (${Math.round(d.health)}%)`;
}

// ---------- Destructible props (§12) ----------

/** Selected street props (crates, barriers, sign poles, bollards)
 *  topple or break; buildings are never destructible. */
export type PropKind = 'crate' | 'barrier' | 'signPole' | 'bollard' | 'cone';

export const PROP_BREAK_SPEED: Record<PropKind, number> = {
  cone: 1.5, crate: 2.5, barrier: 4, bollard: 6, signPole: 7,
};

export function propBreaks(kind: PropKind, closingSpeed: number): boolean {
  return closingSpeed >= PROP_BREAK_SPEED[kind];
}

// ---------- Wanted state / police response (§25) ----------

export type OffenseKind = 'takeover' | 'reckless' | 'collision' | 'property' | 'explosion' | 'fleeing' | 'theft' | 'forced-entry';

export const OFFENSE_HEAT: Record<OffenseKind, number> = {
  takeover: 45, reckless: 18, collision: 30, property: 12, explosion: 90, fleeing: 25,
  // Round 78: stealing an unlocked parked vehicle / forcing a
  // locked one (alarm). Heat only — nobody is ever harmed.
  theft: 35, 'forced-entry': 60,
};

export interface WantedState {
  /** 0..300 accumulated police attention. */
  heat: number;
  /** Seconds since the last offense (drives decay). */
  sinceOffense: number;
  offenses: number;
}

export function freshWanted(): WantedState {
  return { heat: 0, sinceOffense: 999, offenses: 0 };
}

/** Wanted level 0..3 from accumulated heat. */
export function wantedLevel(w: WantedState): number {
  return w.heat >= 170 ? 3 : w.heat >= 85 ? 2 : w.heat >= 35 ? 1 : 0;
}

export function addOffense(w: WantedState, kind: OffenseKind): number {
  w.heat = Math.min(300, (Number.isFinite(w.heat) ? w.heat : 0) + (OFFENSE_HEAT[kind] ?? 0));
  w.sinceOffense = 0;
  w.offenses++;
  return wantedLevel(w);
}

/**
 * Heat decays once the player stops offending; lying low (slow /
 * on foot, far from the last offense) decays it faster. Police
 * pursuit pressure pauses decay while they are close.
 */
export function tickWanted(w: WantedState, dt: number, opts: { policeNear?: boolean; lyingLow?: boolean } = {}): void {
  // Round 84 QA: NaN/negative dt poisoned heat forever (wanted stuck).
  if (!Number.isFinite(dt) || dt <= 0) return;
  if (!Number.isFinite(w.heat)) w.heat = 0;
  if (!Number.isFinite(w.sinceOffense)) w.sinceOffense = 999;
  w.sinceOffense += dt;
  if (w.heat <= 0 || w.sinceOffense < 6) return;
  const rate = opts.policeNear ? 0.6 : opts.lyingLow ? 7.5 : 3.2;
  w.heat = Math.max(0, w.heat - rate * dt);
}

/** Fine when police stop the player, by wanted level (rupees). */
export function wantedFine(w: WantedState): number {
  return [0, 500, 1500, 4000][wantedLevel(w)] ?? 0;
}

export function clearWanted(w: WantedState): void {
  w.heat = 0;
  w.sinceOffense = 999;
}

// ---------- Inventory (§19) ----------

export type ItemKind = 'key' | 'wallet' | 'phone' | 'document' | 'food' | 'drink' | 'tool' | 'parcel';

export interface InventoryItem {
  id: string;
  kind: ItemKind;
  label: string;
  qty: number;
  /** kg per unit. */
  weight: number;
}

export const INVENTORY_CAPACITY_KG = 18;

export class Inventory {
  items: InventoryItem[] = [];

  constructor(seed = true) {
    if (seed) {
      this.items = [
        { id: 'phone', kind: 'phone', label: 'Mobile phone', qty: 1, weight: 0.2 },
        { id: 'wallet', kind: 'wallet', label: 'Wallet', qty: 1, weight: 0.1 },
        { id: 'citizenship', kind: 'document', label: 'Citizenship card', qty: 1, weight: 0.02 },
      ];
    }
  }

  get weightKg(): number {
    return this.items.reduce((a, i) => a + i.qty * i.weight, 0);
  }

  find(id: string): InventoryItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  /** Add (stacking by id). Returns a status line. */
  add(item: InventoryItem): string {
    // Round 84 QA: NaN/negative qty or weight bypassed the capacity
    // check and poisoned weightKg (unlimited carry thereafter).
    const qty = Number.isFinite(item.qty) ? Math.floor(item.qty) : 0;
    const weight = Number.isFinite(item.weight) ? Math.max(0, item.weight) : 0.5;
    if (qty <= 0) return `Nothing to pick up.`;
    item = { ...item, qty, weight };
    if (this.weightKg + item.qty * item.weight > INVENTORY_CAPACITY_KG) {
      return `Too heavy to carry ${item.label} (${this.weightKg.toFixed(1)}/${INVENTORY_CAPACITY_KG} kg).`;
    }
    const existing = this.find(item.id);
    if (existing) existing.qty += item.qty;
    else this.items.push({ ...item });
    return `Picked up ${item.label}${item.qty > 1 ? ` ×${item.qty}` : ''}.`;
  }

  /** Use one unit. Consumables are eaten/drunk; keys, phone and
   *  documents are inspected. Returns a status line. */
  use(id: string): string {
    const item = this.find(id);
    if (!item) return 'Nothing to use.';
    switch (item.kind) {
      case 'food': this.remove(id, 1); return `Ate the ${item.label.toLowerCase()} — feeling better.`;
      case 'drink': this.remove(id, 1); return `Drank the ${item.label.toLowerCase()} — refreshed.`;
      case 'phone': return 'Phone: no new messages. The map of Mahendranagar is open.';
      case 'wallet': return 'Wallet: cash and cards inside.';
      case 'document': return `${item.label}: your name and photo, Kanchanpur district.`;
      case 'key': return `${item.label}: fits the door it came from.`;
      case 'tool': return `${item.label}: ready for small repairs.`;
      case 'parcel': return `${item.label}: deliver it to finish the errand.`;
      default: return item.label;
    }
  }

  remove(id: string, qty = 1): InventoryItem | null {
    const item = this.find(id);
    if (!item) return null;
    // Round 84 QA: negative qty used to *increase* the stack.
    const want = Number.isFinite(qty) ? Math.floor(qty) : 0;
    if (want <= 0) return null;
    const taken = Math.min(want, item.qty);
    item.qty -= taken;
    if (item.qty <= 0) this.items = this.items.filter((i) => i.id !== id);
    return { ...item, qty: taken };
  }

  /** Drop one unit onto the ground (caller places it in world). */
  drop(id: string): { item: InventoryItem; line: string } | null {
    const item = this.find(id);
    if (!item) return null;
    if (item.kind === 'wallet' || item.kind === 'document') {
      return { item: { ...item, qty: 0 }, line: `Better keep your ${item.label.toLowerCase()} with you.` };
    }
    const dropped = this.remove(id, 1)!;
    return { item: dropped, line: `Dropped ${dropped.label}.` };
  }

  serialize(): InventoryItem[] {
    return this.items.map((i) => ({ ...i }));
  }

  static restore(data: unknown): Inventory {
    const inv = new Inventory(false);
    if (Array.isArray(data)) {
      for (const raw of data.slice(0, 60)) {
        const i = raw as Partial<InventoryItem>;
        if (typeof i.id === 'string' && typeof i.label === 'string'
          && typeof i.qty === 'number' && i.qty > 0) {
          inv.items.push({
            id: i.id.slice(0, 60),
            kind: (['key', 'wallet', 'phone', 'document', 'food', 'drink', 'tool', 'parcel'].includes(i.kind as string)
              ? i.kind : 'tool') as ItemKind,
            label: i.label.slice(0, 80),
            qty: Math.min(99, Math.floor(i.qty)),
            // Stage 8: NaN weight slipped past typeof and poisoned weightKg/UI.
            weight: typeof i.weight === 'number' && Number.isFinite(i.weight) ? Math.min(20, Math.max(0, i.weight)) : 0.5,
          });
        }
      }
    }
    if (!inv.items.length) return new Inventory(true);
    return inv;
  }
}

// ---------- Errands / activities (§25) ----------

export interface ErrandPlace { name: string; x: number; z: number }

export interface Errand {
  id: string;
  kind: 'delivery' | 'taxi';
  fromName: string;
  toName: string;
  fromX: number; fromZ: number;
  toX: number; toZ: number;
  reward: number;
  state: 'pickup' | 'dropoff' | 'done';
  /** Stage 7 (round 69): generous time budget. Optional so
   *  pre-Stage-7 saves restore (budget re-derived on load). */
  timeLeft?: number;
  totalTime?: number;
}

/**
 * Optional free-roam errand between two REAL named places from
 * the data (caller supplies them; nothing is invented). Reward
 * scales with distance. Returns null when fewer than two usable
 * places exist — free roam never depends on errands.
 */
export function generateErrand(
  places: readonly ErrandPlace[],
  player: { x: number; z: number },
  seed: number,
): Errand | null {
  const usable = places.filter((p) => p.name.trim().length >= 2
    && Number.isFinite(p.x) && Number.isFinite(p.z));
  if (usable.length < 2) return null;
  const rand = mulberry(seed);
  const byDist = [...usable].sort((a, b) =>
    Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z));
  const from = byDist[Math.floor(rand() * Math.min(6, byDist.length))];
  const far = usable.filter((p) => p.name !== from.name
    && Math.hypot(p.x - from.x, p.z - from.z) > 350);
  const to = (far.length ? far : usable.filter((p) => p.name !== from.name))[
    Math.floor(rand() * Math.max(1, (far.length ? far : usable).length - (far.length ? 0 : 1)))];
  if (!to || to.name === from.name) return null;
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  const kind = rand() < 0.5 ? 'delivery' : 'taxi';
  // Stage 7: budget covers the walk/drive to pickup plus the
  // leg itself at a stroll, with slack — failure is possible
  // only if the player wanders off for a long while.
  const totalTime = Math.round(300 + dist / 2.2);
  return {
    id: `errand-${seed}`,
    kind,
    fromName: from.name, toName: to.name,
    fromX: from.x, fromZ: from.z, toX: to.x, toZ: to.z,
    reward: Math.round((180 + dist * 0.55) / 10) * 10,
    state: 'pickup',
    timeLeft: totalTime,
    totalTime,
  };
}

export const ERRAND_ARRIVE_M = 16;

/** Advance an errand by player position. Returns a status line
 *  when a stage completes, else null. */
export function errandProgress(
  e: Errand, player: { x: number; z: number },
): string | null {
  if (e.state === 'pickup'
    && Math.hypot(player.x - e.fromX, player.z - e.fromZ) < ERRAND_ARRIVE_M) {
    e.state = 'dropoff';
    return e.kind === 'delivery'
      ? `Parcel collected at ${e.fromName}. Deliver it to ${e.toName}.`
      : `Passenger aboard at ${e.fromName}. Drive to ${e.toName}.`;
  }
  if (e.state === 'dropoff'
    && Math.hypot(player.x - e.toX, player.z - e.toZ) < ERRAND_ARRIVE_M) {
    e.state = 'done';
    return e.kind === 'delivery'
      ? `Delivered to ${e.toName}. Earned Rs ${e.reward}.`
      : `Passenger dropped at ${e.toName}. Earned Rs ${e.reward}.`;
  }
  return null;
}

/**
 * AAA STAGE 7 (round 69) — one errand polished end-to-end
 * (delivery is the reference flow; taxi shares the objective
 * system): a clear current objective at a REAL named POI, live
 * distance + compass, stage progress, a generous timer with an
 * honest failure state, and validated save/load persistence.
 */
export interface ErrandObjective {
  /** Real named place from the data (current stage target). */
  name: string;
  x: number;
  z: number;
  /** 1 = pickup, 2 = dropoff. */
  stage: 1 | 2;
  /** What to do there, plainly. */
  action: string;
  distance: number;
  /** Compass word toward the objective (scene -Z is north). */
  compass: string;
  /** Stage progress 0..1 (pickup done = 0.5). */
  progress: number;
}

const ERRAND_COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

export function errandObjective(
  e: Errand, player: { x: number; z: number },
): ErrandObjective | null {
  if (e.state === 'done') return null;
  const pickup = e.state === 'pickup';
  const x = pickup ? e.fromX : e.toX;
  const z = pickup ? e.fromZ : e.toZ;
  const dx = x - player.x, dz = z - player.z;
  const ang = Math.atan2(dx, -dz);
  const compass = ERRAND_COMPASS[Math.round(((ang * 180 / Math.PI) + 360) / 45) % 8];
  return {
    name: pickup ? e.fromName : e.toName,
    x, z,
    stage: pickup ? 1 : 2,
    action: e.kind === 'delivery'
      ? (pickup ? 'Collect the parcel at' : 'Deliver the parcel to')
      : (pickup ? 'Pick up the passenger at' : 'Drop the passenger at'),
    distance: Math.hypot(dx, dz),
    compass,
    progress: pickup ? 0 : 0.5,
  };
}

/** One-line HUD/status for the active errand (distance, compass,
 *  reward, time left, cancel key) — the objective is never
 *  something the player has to remember from a toast. */
export function errandHudLine(e: Errand, player: { x: number; z: number }): string | null {
  const o = errandObjective(e, player);
  if (!o) return null;
  const dist = o.distance < 1000
    ? `${Math.round(o.distance)} m`
    : `${(o.distance / 1000).toFixed(1)} km`;
  const mins = e.timeLeft !== undefined ? Math.max(0, Math.ceil(e.timeLeft / 60)) : null;
  const time = mins !== null ? ` · ${mins} min left` : '';
  return `${e.kind === 'delivery' ? 'Delivery' : 'Taxi'} ${o.stage}/2 · ${o.action} ${o.name} · ${dist} ${o.compass} · Rs ${e.reward}${time} · T cancel`;
}

/**
 * Tick the errand timer. Returns 'failed' exactly once when the
 * budget runs out (caller clears the errand + parcel, no reward,
 * no penalty beyond that); null otherwise. Old saves without a
 * budget get one re-derived from the remaining leg.
 */
export function tickErrand(e: Errand, dt: number): 'failed' | null {
  if (e.state === 'done' || !Number.isFinite(dt) || dt <= 0) return null;
  if (e.timeLeft === undefined || e.totalTime === undefined) {
    const leg = Math.hypot(e.toX - e.fromX, e.toZ - e.fromZ);
    e.totalTime = Math.round(300 + leg / 2.2);
    e.timeLeft = e.totalTime;
  }
  e.timeLeft -= dt;
  return e.timeLeft <= 0 ? 'failed' : null;
}

/** Validate a restored errand (save/load): finite coords, known
 *  kind/state, sane reward/timer, real-looking names. Anything
 *  else restores as no errand — a corrupt save never breaks
 *  the world or invents a place. */
export function restoreErrand(raw: unknown): Errand | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Errand>;
  if (r.kind !== 'delivery' && r.kind !== 'taxi') return null;
  if (r.state !== 'pickup' && r.state !== 'dropoff') return null;
  if (typeof r.fromName !== 'string' || r.fromName.trim().length < 2) return null;
  if (typeof r.toName !== 'string' || r.toName.trim().length < 2) return null;
  // Stage 8: generateErrand never emits same-place errands; a corrupt
  // save claiming one would complete instantly at the pickup point.
  if (r.fromName.trim() === r.toName.trim()) return null;
  for (const v of [r.fromX, r.fromZ, r.toX, r.toZ]) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  }
  const reward = typeof r.reward === 'number' && Number.isFinite(r.reward)
    ? Math.min(100000, Math.max(0, Math.round(r.reward))) : 0;
  const totalTime = typeof r.totalTime === 'number' && Number.isFinite(r.totalTime)
    ? Math.min(86400, Math.max(30, r.totalTime)) : undefined;
  const timeLeft = typeof r.timeLeft === 'number' && Number.isFinite(r.timeLeft)
    ? Math.min(totalTime ?? 86400, Math.max(1, r.timeLeft)) : undefined;
  return {
    id: typeof r.id === 'string' ? r.id.slice(0, 60) : 'errand-restored',
    kind: r.kind,
    fromName: r.fromName.trim().slice(0, 80),
    toName: r.toName.trim().slice(0, 80),
    // Stage 8: clamp to district scale (local coords); 1e9 m objectives
    // left the marker/HUD pointing outside the world forever.
    fromX: Math.min(30000, Math.max(-30000, r.fromX!)), fromZ: Math.min(30000, Math.max(-30000, r.fromZ!)),
    toX: Math.min(30000, Math.max(-30000, r.toX!)), toZ: Math.min(30000, Math.max(-30000, r.toZ!)),
    reward,
    state: r.state,
    ...(timeLeft !== undefined ? { timeLeft } : {}),
    ...(totalTime !== undefined ? { totalTime } : {}),
  };
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Save / load (§27) ----------

export const SAVE_VERSION = 1;

export interface SavedVehicle {
  kind: DriveKind;
  x: number; z: number; yaw: number;
  damage: VehicleDamage;
  owned: boolean;
  /** Round 78 ownership title (locked/rented/key/trunk). Old
   *  saves omit it and restore via restoreTitle defaults. */
  title?: unknown;
}

export interface SaveGame {
  version: number;
  savedAt: number;
  player: { x: number; z: number; yaw: number; mode: string };
  vehicle: SavedVehicle | null;
  /** InteriorStore snapshot (doors/locks/keys/objects/wallet). */
  interiors: unknown;
  inventory: InventoryItem[];
  wallet: number;
  wantedHeat: number;
  hour: number;
  /** NPC greeting memory counts (rigged cast + crowd). */
  greetings: number[];
  errand: Errand | null;
  /** Round 79 loot/economy snapshot (validated by LootState). */
  loot?: unknown;
  /** Round 80 game-systems snapshot: character, progression,
   *  missions, stats, waypoint (validated by restoreGameState;
   *  old saves omit it and migrate to defaults). */
  game?: unknown;
  stats: { errandsDone: number; repairs: number; explosions: number };
}

export function serializeSave(save: SaveGame): string {
  return JSON.stringify({ ...save, version: SAVE_VERSION });
}

const num = (v: unknown, fallback: number, min = -1e7, max = 1e7): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

function restoreDamage(raw: unknown): VehicleDamage {
  const d = freshDamage();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<VehicleDamage>;
  d.health = num(r.health, 100, 0, 100);
  if (r.zones) for (const z of ['front', 'rear', 'left', 'right', 'roof'] as DamageZone[]) {
    d.zones[z] = num(r.zones[z], 0, 0, 1);
  }
  d.glass = num(r.glass, 0, 0, 1);
  d.headlamp = num(r.headlamp, 0, 0, 1);
  d.taillamp = num(r.taillamp, 0, 0, 1);
  d.mirrorLeft = num(r.mirrorLeft, 0, 0, 1);
  d.mirrorRight = num(r.mirrorRight, 0, 0, 1);
  if (Array.isArray(r.tires)) {
    d.tires = [0, 1, 2, 3].map((i) => num(r.tires![i], 0, 0, 1)) as VehicleDamage['tires'];
  }
  d.engine = num(r.engine, 0, 0, 1);
  d.fire = 0; // never reload mid-fire; the wreck state persists instead
  d.burnt = r.burnt === true || d.health <= 0;
  if (d.burnt) d.health = 0;
  d.impacts = Math.max(0, Math.floor(num(r.impacts, 0, 0, 1e6)));
  return d;
}

/** Parse + validate a save. Returns null on anything unusable —
 *  a corrupt save must never break the world. */
export function parseSave(text: string | null | undefined): SaveGame | null {
  if (!text) return null;
  let raw: Partial<SaveGame>;
  try { raw = JSON.parse(text) as Partial<SaveGame>; } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  // Stage 8 legacy: pre-version saves (missing/0) share this shape and
  // migrate with defaults below; only a FUTURE version is rejected.
  if (raw.version !== undefined && raw.version !== 0 && raw.version !== SAVE_VERSION) return null;
  const p = raw.player;
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  let vehicle: SavedVehicle | null = null;
  if (raw.vehicle && ['car', 'moto', 'tempu', 'bus', 'truck', 'suv', 'pickup', 'emergency'].includes(raw.vehicle.kind)
    && Number.isFinite(raw.vehicle.x) && Number.isFinite(raw.vehicle.z)) {
    vehicle = {
      kind: raw.vehicle.kind,
      x: num(raw.vehicle.x, 0, -30000, 30000), z: num(raw.vehicle.z, 0, -30000, 30000),
      yaw: num(raw.vehicle.yaw, 0, -Math.PI * 4, Math.PI * 4),
      damage: restoreDamage(raw.vehicle.damage),
      owned: raw.vehicle.owned === true,
      title: raw.vehicle.title ?? null,
    };
  }
  return {
    version: SAVE_VERSION,
    savedAt: num(raw.savedAt, 0, 0, 1e15),
    player: {
      // Stage 8: clamp teleport targets to district scale.
      x: num(p.x, 0, -30000, 30000), z: num(p.z, 0, -30000, 30000),
      yaw: num(p.yaw, 0, -Math.PI * 4, Math.PI * 4),
      mode: typeof p.mode === 'string' ? p.mode.slice(0, 20) : 'walk',
    },
    vehicle,
    interiors: raw.interiors ?? null,
    inventory: Inventory.restore(raw.inventory).serialize(),
    wallet: num(raw.wallet, 500, 0, 1e9),
    wantedHeat: num(raw.wantedHeat, 0, 0, 300),
    hour: num(raw.hour, 12, 0, 24),
    greetings: Array.isArray(raw.greetings)
      ? raw.greetings.slice(0, 4000).map((g) => Math.max(0, Math.floor(num(g, 0, 0, 1e6))))
      : [],
    errand: restoreErrand(raw.errand),
    loot: raw.loot ?? null,
    game: raw.game ?? null,
    stats: {
      errandsDone: Math.max(0, Math.floor(num(raw.stats?.errandsDone, 0, 0, 1e6))),
      repairs: Math.max(0, Math.floor(num(raw.stats?.repairs, 0, 0, 1e6))),
      explosions: Math.max(0, Math.floor(num(raw.stats?.explosions, 0, 0, 1e6))),
    },
  };
}

export interface SaveStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const SAVE_SLOTS = [1, 2, 3] as const;
const slotKey = (slot: number) => `kanchanpur-save-${slot}`;

// Stage 8: only the three real slots may touch storage — a stray
// slot number used to mint orphan localStorage keys (0, 99, -1…).
const validSlot = (slot: number) => (SAVE_SLOTS as readonly number[]).includes(slot);

export function writeSave(storage: SaveStorage, slot: number, save: SaveGame): boolean {
  if (!validSlot(slot)) return false;
  try { storage.set(slotKey(slot), serializeSave(save)); return true; } catch { return false; }
}

export function readSave(storage: SaveStorage, slot: number): SaveGame | null {
  if (!validSlot(slot)) return null;
  try { return parseSave(storage.get(slotKey(slot))); } catch { return null; }
}

export function deleteSave(storage: SaveStorage, slot: number): void {
  if (!validSlot(slot)) return;
  try { storage.remove(slotKey(slot)); } catch { /* storage unavailable */ }
}

export function slotSummary(storage: SaveStorage, slot: number): string {
  const save = readSave(storage, slot);
  if (!save) return `Slot ${slot}: empty`;
  const when = new Date(save.savedAt).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
  return `Slot ${slot}: ${when} · Rs ${Math.round(save.wallet)} · ${save.stats.errandsDone} errands`;
}

/** localStorage adapter (browser only; tests inject a fake). */
export function browserSaveStorage(): SaveStorage {
  return {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { localStorage.setItem(k, v); },
    remove: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
}
