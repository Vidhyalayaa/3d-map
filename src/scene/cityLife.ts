/**
 * OVERHAUL PHASE 5 — NPC intelligence, schedules and city life
 * (spec §17 living city, §18 traffic simulation, §2 interaction depth).
 *
 * Pure logic, no THREE scene state: identities, occupations, daily
 * schedule phases, destination choice from REAL named places in the
 * data, greeting memory, vehicle-reaction rules, bus-stop dwell and
 * density factors. Traffic (instanced crowd + vehicles) and
 * PeopleManager (rigged cast) consume this; everything here is
 * deterministic from a seed so tests can pin it and the simulation
 * never draws from the shared spawn RNG stream.
 *
 * Ground truth: destinations are only ever places passed in from the
 * data (POIs with real names/kinds). Schedules, occupations and
 * personalities are parametric dressing for fictional everyday
 * archetypes — never a real person's identity or routine. No traffic
 * lights are invented anywhere (no signal data exists).
 */

import type { NepaliArchetypeId } from './nepaliCast';

const hash01 = (n: number) => {
  let x = Math.imul(Math.floor(n) + 1, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
};

/** Kinds of real place an NPC can head to. Derived from POI kind/name. */
export type LifePlaceKind =
  | 'shop' | 'school' | 'hospital' | 'bus' | 'temple' | 'park'
  | 'office' | 'restaurant' | 'market' | 'home' | 'other';

export interface LifePlace {
  /** Real name from the data (never invented). */
  name: string;
  kind: LifePlaceKind;
  x: number;
  z: number;
}

/** Classify a data POI into a life-place kind. Unknown → 'other'. */
export function classifyLifePlace(kind: string, name = ''): LifePlaceKind {
  const k = `${kind} ${name}`.toLowerCase();
  if (/bus_stop|bus_station|bus park|buspark|station/.test(k)) return 'bus';
  if (/school|college|university|campus|kindergarten/.test(k)) return 'school';
  if (/hospital|clinic|pharmacy|health|eye/.test(k)) return 'hospital';
  if (/place_of_worship|temple|mandir|church|mosque|stupa|gumba/.test(k)) return 'temple';
  if (/park|garden|playground|pitch|stadium|maidan/.test(k)) return 'park';
  if (/restaurant|cafe|fast_food|hotel|bakery|tea/.test(k)) return 'restaurant';
  if (/market|bazaar|mall/.test(k)) return 'market';
  if (/shop|store|retail|supermarket|bank|atm/.test(k)) return 'shop';
  if (/office|government|municipal|police|post|library|townhall/.test(k)) return 'office';
  return 'other';
}

/** Keep only usable real places: named, finite, de-duplicated by name+cell. */
export function sanitizeLifePlaces(places: readonly LifePlace[]): LifePlace[] {
  const seen = new Set<string>();
  const out: LifePlace[] = [];
  for (const p of places) {
    if (!p.name || p.name.trim().length < 2) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const key = `${p.name.trim().toLowerCase()}@${Math.round(p.x / 50)},${Math.round(p.z / 50)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: p.name.trim(), kind: p.kind, x: p.x, z: p.z });
  }
  return out;
}

export type SchedulePhase = 'night' | 'morning' | 'midday' | 'afternoon' | 'evening';

/** Daily rhythm: school/work morning, midday errands, evening social. */
export function schedulePhase(hour: number): SchedulePhase {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5.5 || h >= 21.5) return 'night';
  if (h < 10) return 'morning';
  if (h < 14) return 'midday';
  if (h < 17) return 'afternoon';
  return 'evening';
}

export type NpcActivity =
  | 'home' | 'school' | 'work' | 'shop' | 'waitBus' | 'rideBus'
  | 'park' | 'temple' | 'socialize' | 'eat' | 'patrol' | 'vendor'
  | 'hospital' | 'stroll';

export interface NpcIdentity {
  /** Fictional stable id (never a personal name). */
  id: string;
  occupation: string;
  /** 0..1 deterministic personality traits (parametric). */
  sociability: number;
  patience: number;
  /** Home is a residential area category, not an invented address. */
  homeKind: 'residential';
}

const OCCUPATIONS: Record<NepaliArchetypeId, readonly string[]> = {
  hoodieYouth: ['student', 'shop assistant', 'delivery rider'],
  kurtaWoman: ['teacher', 'shopkeeper', 'health worker', 'homemaker'],
  studentBoy: ['student'],
  schoolgirl: ['student'],
  elderTopi: ['retired teacher', 'farmer', 'retired clerk'],
  elderShawl: ['homemaker', 'retired weaver', 'farmer'],
  worker: ['mason', 'driver', 'electrician', 'carpenter'],
  jerseyBoy: ['school student'],
  floralGirl: ['school student'],
  police: ['traffic police officer'],
  vendor: ['street vendor'],
  shopkeeper: ['shopkeeper'],
};

export function identityFor(index: number, archetype: NepaliArchetypeId): NpcIdentity {
  const occ = OCCUPATIONS[archetype];
  return {
    id: `npc-${index}`,
    occupation: occ[Math.floor(hash01(index * 13 + 5) * occ.length) % occ.length],
    sociability: hash01(index * 29 + 7),
    patience: hash01(index * 37 + 11),
    homeKind: 'residential',
  };
}

export interface ActivityPlan {
  activity: NpcActivity;
  /** Real-place kinds this activity heads to (empty = stay local/home). */
  destinationKinds: readonly LifePlaceKind[];
  /** Seconds spent at the destination once arrived (parametric). */
  dwellSeconds: number;
  /** True when the dwell happens inside the building (hidden, then exits). */
  indoors: boolean;
}

const plan = (
  activity: NpcActivity,
  destinationKinds: readonly LifePlaceKind[],
  dwellSeconds: number,
  indoors = false,
): ActivityPlan => ({ activity, destinationKinds, dwellSeconds, indoors });

/**
 * What this archetype is doing in this phase of the day. Deterministic
 * per seed+visit so an NPC's day varies without any RNG stream.
 * Students go to school in the morning, shopkeepers/vendors work the
 * day, elders take morning/evening park and temple walks, everyone
 * socializes in the evening and is home at night.
 */
export function activityFor(
  archetype: NepaliArchetypeId,
  hour: number,
  seed: number,
  visit = 0,
): ActivityPlan {
  const phase = schedulePhase(hour);
  const roll = hash01(seed * 101 + visit * 17 + phase.length * 7);
  if (phase === 'night') return plan('home', [], 0, true);
  switch (archetype) {
    case 'studentBoy':
    case 'schoolgirl':
    case 'jerseyBoy':
    case 'floralGirl':
      if (phase === 'morning' || phase === 'afternoon') {
        return roll < 0.75 ? plan('school', ['school'], 240, true) : plan('waitBus', ['bus'], 45);
      }
      if (phase === 'midday') return roll < 0.5 ? plan('eat', ['restaurant', 'shop'], 60, true) : plan('school', ['school'], 180, true);
      return roll < 0.55 ? plan('park', ['park'], 90) : plan('socialize', ['park', 'market'], 75);
    case 'shopkeeper':
      if (phase === 'evening' && roll < 0.3) return plan('socialize', ['market', 'restaurant'], 60);
      return plan('work', ['shop', 'market'], 300, true);
    case 'vendor':
      if (phase === 'evening' && roll < 0.25) return plan('eat', ['restaurant'], 45, true);
      return plan('vendor', ['market', 'shop'], 240);
    case 'police':
      return plan('patrol', ['office', 'market', 'bus'], 120);
    case 'elderTopi':
    case 'elderShawl':
      if (phase === 'morning') return roll < 0.5 ? plan('temple', ['temple'], 120) : plan('park', ['park'], 120);
      if (phase === 'midday') return roll < 0.4 ? plan('shop', ['shop', 'market'], 75, true) : plan('home', [], 0, true);
      if (phase === 'evening') return roll < 0.6 ? plan('park', ['park'], 105) : plan('socialize', ['park', 'temple'], 90);
      return plan('stroll', ['park', 'temple'], 90);
    case 'kurtaWoman':
      if (phase === 'morning') return roll < 0.45 ? plan('work', ['school', 'hospital', 'office', 'shop'], 240, true) : plan('shop', ['market', 'shop'], 90, true);
      if (phase === 'midday') return roll < 0.55 ? plan('shop', ['market', 'shop'], 90, true) : plan('eat', ['restaurant'], 60, true);
      if (phase === 'evening') return roll < 0.5 ? plan('socialize', ['park', 'market'], 75) : plan('shop', ['market', 'shop'], 75, true);
      return plan('work', ['school', 'hospital', 'office', 'shop'], 240, true);
    case 'worker':
      if (phase === 'evening') return roll < 0.45 ? plan('socialize', ['restaurant', 'market', 'park'], 75) : plan('shop', ['shop', 'market'], 60, true);
      if (phase === 'midday' && roll < 0.4) return plan('eat', ['restaurant', 'shop'], 45, true);
      return roll < 0.2 ? plan('waitBus', ['bus'], 45) : plan('work', ['office', 'market', 'shop'], 270, true);
    case 'hoodieYouth':
    default:
      if (phase === 'morning') return roll < 0.5 ? plan('school', ['school'], 210, true) : plan('waitBus', ['bus'], 45);
      if (phase === 'midday') return roll < 0.5 ? plan('eat', ['restaurant', 'shop'], 60, true) : plan('shop', ['shop', 'market'], 75, true);
      if (phase === 'evening') return roll < 0.6 ? plan('socialize', ['park', 'market', 'restaurant'], 90) : plan('park', ['park'], 90);
      return plan('stroll', ['park', 'market'], 75);
  }
}

/**
 * Choose a destination among REAL places only: nearest few of the
 * wanted kinds within range, hash-picked so neighbours don't all
 * converge on one door. Null when the data has no such place nearby —
 * the NPC then stays local instead of heading to an invented place.
 */
export function chooseDestination(
  places: readonly LifePlace[],
  from: { x: number; z: number },
  kinds: readonly LifePlaceKind[],
  seed: number,
  maxDist = 900,
): LifePlace | null {
  if (!kinds.length) return null;
  const wanted = new Set(kinds);
  const near: { p: LifePlace; d: number }[] = [];
  for (const p of places) {
    if (!wanted.has(p.kind)) continue;
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d <= maxDist) near.push({ p, d });
  }
  if (!near.length) return null;
  near.sort((a, b) => a.d - b.d);
  const pool = near.slice(0, Math.min(4, near.length));
  return pool[Math.floor(hash01(seed * 53 + 3) * pool.length) % pool.length].p;
}

/** Interaction memory: how often / how recently the player greeted them. */
export interface GreetMemory { count: number; lastAt: number }

/**
 * Greeting line with memory (§2/§17): a first hello, a warmer
 * "again" soon after, and a familiar line for regulars — plus where
 * they are actually heading when they have a real destination.
 */
export function greetingWithMemory(
  base: string,
  memory: GreetMemory,
  now: number,
  destinationName?: string | null,
  activity?: NpcActivity,
): string {
  let line = base;
  if (memory.count >= 3) line = 'Namaste again! You are becoming a familiar face here.';
  else if (memory.count >= 1 && now - memory.lastAt < 600) line = 'Namaste again! We just met a little while ago.';
  else if (memory.count >= 1) line = 'Namaste! Good to see you again.';
  if (destinationName && activity && activity !== 'home') {
    const verb = activity === 'school' ? 'I am heading to'
      : activity === 'waitBus' || activity === 'rideBus' ? 'I am waiting for a bus near'
      : activity === 'work' || activity === 'vendor' || activity === 'patrol' ? 'I am on my way to work near'
      : activity === 'shop' ? 'I am going shopping near'
      : 'I am heading to';
    line = `${line} ${verb} ${destinationName}.`;
  }
  return line;
}

export type VehicleReaction = 'none' | 'look' | 'stepBack';

/**
 * How a pedestrian reacts to a nearby vehicle (§2): a horn or a fast
 * vehicle close by makes them look and step back from the kerb; a
 * slow vehicle at a distance is ignored. Pure distance/speed rule.
 */
export function vehicleReaction(distance: number, speed: number, horn = false): VehicleReaction {
  if (!Number.isFinite(distance) || distance > 14) return 'none';
  if (horn && distance <= 12) return distance <= 6 ? 'stepBack' : 'look';
  if (speed >= 7 && distance <= 7) return 'stepBack';
  if (speed >= 4 && distance <= 10) return 'look';
  return 'none';
}

/**
 * Speed cap approaching a stop line `toStop` metres ahead (§18):
 * roll to a smooth stop at the line, never overshoot it at speed.
 */
export function stopLineCapSpeed(toStop: number): number {
  if (toStop <= 0.15) return 0;
  return Math.min(6, Math.max(0, (toStop - 0.15) * 0.55));
}

/** Bus/tempu dwell at a stop, by kind and how many board/alight. */
export function stopDwellSeconds(kind: 'bus' | 'tempu', boarding: number, alighting: number): number {
  const base = kind === 'bus' ? 4 : 2.5;
  return Math.min(kind === 'bus' ? 10 : 6, base + (boarding + alighting) * 0.7);
}

/** Passenger capacity used by the boarding system (parametric). */
export const PASSENGER_CAPACITY: Record<'bus' | 'tempu', number> = { bus: 24, tempu: 8 };

/**
 * City-life ambience factors (§17): how busy a place kind is at an
 * hour — school gates at school hours, shopfronts through the day
 * into the evening, parks/temples morning + evening, bus stops at
 * commute peaks. 0..1, used to weight activity/dwell, never to
 * invent crowds beyond the pinned population.
 */
export function placeActivityFactor(kind: LifePlaceKind, hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const g = (c: number, w: number) => Math.exp(-((h - c) ** 2) / w);
  switch (kind) {
    case 'school': return Math.min(1, 0.05 + 0.95 * g(8, 1.2) + 0.9 * g(15.5, 1.5));
    case 'shop': case 'market': return Math.min(1, 0.04 + 0.65 * g(11, 6) + 0.85 * g(18, 3.5));
    case 'park': return Math.min(1, 0.03 + 0.7 * g(7, 2) + 0.95 * g(17.5, 3));
    case 'temple': return Math.min(1, 0.03 + 0.9 * g(6.5, 1.5) + 0.7 * g(18, 2));
    case 'bus': return Math.min(1, 0.05 + 0.9 * g(7.6, 1.6) + 0.9 * g(17.8, 2));
    case 'hospital': return Math.min(1, 0.1 + 0.8 * g(10.5, 5));
    case 'restaurant': return Math.min(1, 0.04 + 0.8 * g(12.5, 2) + 0.9 * g(19, 2.5));
    case 'office': return Math.min(1, 0.03 + 0.9 * g(10, 4) + 0.5 * g(15, 3));
    default: return Math.min(1, 0.05 + 0.6 * g(12, 8) + 0.6 * g(18, 4));
  }
}

/**
 * AI distance tier (§28 smoothness): rich behaviour nearby, cheap far
 * away. Mirrors the Smoothness traffic tiers (1/2/4 integration).
 */
export function aiTierForDistance(distance: number, nearR = 90, farR = 220): 1 | 2 | 4 {
  if (!Number.isFinite(distance) || distance <= nearR) return 1;
  return distance <= farR ? 2 : 4;
}

/** Schedule re-evaluation is phase-driven, not per-frame (cost pin). */
export const SCHEDULE_TICK = 'phase-change' as const;

/**
 * No spawning in front of the player (§18): a vehicle/walker becoming
 * visible within this radius of the player is deferred to a junction
 * or a later re-deal instead of popping in.
 */
export const SPAWN_KEEP_OUT_M = 20;
export function spawnAllowed(distanceToPlayer: number): boolean {
  return !Number.isFinite(distanceToPlayer) || distanceToPlayer >= SPAWN_KEEP_OUT_M;
}
