/**
 * ROUND 82 — NPC completion: drive/park, enter/exit buildings,
 * work routines, event reactions (Master Directive §8).
 *
 * Pure schedule/decision logic, no THREE scene state: seeded day
 * plans (home → commute → work → break → social → home), archetype
 * jobs tied to REAL place kinds from the data, an explicit NPC
 * state machine, shelter/event/danger/theft reactions, queues,
 * social groups, stuck recovery and performance caps/tiering.
 * Traffic (instanced crowd + vehicles), PeopleManager (rigged
 * cast) and interiors consume this; everything is deterministic
 * from a seed so tests can pin it and no shared spawn RNG stream
 * is touched. No LLM-per-NPC: decisions are small pure rules run
 * on phase changes / throttled scans, never per frame per agent.
 *
 * Ground truth: destinations are only ever real named places the
 * caller passes in (LifePlace). Jobs, routines and reactions are
 * parametric dressing for fictional everyday archetypes — never
 * a real person's identity, home or routine. No traffic lights
 * are invented (no signal data exists); drivers obey the
 * existing junction-yield / crossing / following discipline.
 */

import type { LifePlace, LifePlaceKind, NpcActivity } from './cityLife';
import { spawnAllowed } from './cityLife';
import type { GestureKind, NepaliArchetypeId } from './nepaliCast';

const hash01 = (n: number) => {
  let x = Math.imul(Math.floor(n) + 1, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const hourOf = (h: number) => ((h % 24) + 24) % 24;

// ------------------------------------------------------------------
// Jobs: archetype work tied to real POI kinds
// ------------------------------------------------------------------

export type NpcJob =
  | 'shopkeeper' | 'vendor' | 'teacher' | 'student' | 'healthWorker'
  | 'patientVisitor' | 'officeWorker' | 'farmer' | 'busDriver'
  | 'conductor' | 'police' | 'mechanic' | 'homemaker' | 'retired';

export type CommuteMode = 'walk' | 'bus' | 'moto' | 'car' | 'tempu' | 'driveBus';

export interface JobDef {
  /** Real-place kinds this job works at (empty = local/fields). */
  workplaceKinds: readonly LifePlaceKind[];
  /** Work window, local hours (start < end, same day). */
  start: number;
  end: number;
  /** Midday break length in hours (0 = none). */
  breakHours: number;
  /** Commute modes this job plausibly uses. */
  modes: readonly CommuteMode[];
  /** Work happens inside the building (hidden, then exits). */
  indoors: boolean;
  /** Procedural work-idle gesture (existing cast gestures only). */
  gesture: GestureKind;
  /** Everyday prop the routine reads with (existing dressing). */
  prop: 'counter' | 'stall' | 'bag' | 'broom' | 'desk' | 'none';
  activity: NpcActivity;
}

export const JOB_DEFS: Record<NpcJob, JobDef> = {
  // Shop hours match lootEconomy VENUE_HOURS (shop 7–21).
  shopkeeper: { workplaceKinds: ['shop', 'market'], start: 7, end: 21, breakHours: 1, modes: ['walk', 'moto', 'car'], indoors: true, gesture: 'vendor', prop: 'counter', activity: 'work' },
  vendor: { workplaceKinds: ['market', 'shop'], start: 7, end: 19, breakHours: 0.5, modes: ['walk', 'tempu'], indoors: false, gesture: 'vendor', prop: 'stall', activity: 'vendor' },
  teacher: { workplaceKinds: ['school'], start: 7.5, end: 16, breakHours: 0.75, modes: ['walk', 'bus', 'moto'], indoors: true, gesture: 'talk', prop: 'bag', activity: 'work' },
  student: { workplaceKinds: ['school'], start: 7.5, end: 15.5, breakHours: 0.5, modes: ['walk', 'bus'], indoors: true, gesture: 'carry', prop: 'bag', activity: 'school' },
  healthWorker: { workplaceKinds: ['hospital'], start: 7, end: 19, breakHours: 1, modes: ['walk', 'bus', 'moto'], indoors: true, gesture: 'talk', prop: 'none', activity: 'hospital' },
  patientVisitor: { workplaceKinds: ['hospital'], start: 9, end: 17, breakHours: 0, modes: ['walk', 'bus', 'tempu'], indoors: true, gesture: 'carry', prop: 'bag', activity: 'hospital' },
  officeWorker: { workplaceKinds: ['office'], start: 9, end: 17, breakHours: 1, modes: ['walk', 'bus', 'moto', 'car'], indoors: true, gesture: 'phone', prop: 'desk', activity: 'work' },
  // Fields (AREA-010) are not named POIs: the farmer works local
  // ground near home — no field or farm name is invented.
  farmer: { workplaceKinds: [], start: 6, end: 17, breakHours: 1.5, modes: ['walk'], indoors: false, gesture: 'carry', prop: 'broom', activity: 'work' },
  busDriver: { workplaceKinds: ['bus'], start: 6, end: 20, breakHours: 1, modes: ['driveBus'], indoors: false, gesture: 'none', prop: 'none', activity: 'patrol' },
  conductor: { workplaceKinds: ['bus'], start: 6, end: 20, breakHours: 1, modes: ['driveBus'], indoors: false, gesture: 'talk', prop: 'bag', activity: 'patrol' },
  police: { workplaceKinds: ['office', 'market', 'bus'], start: 7, end: 19, breakHours: 1, modes: ['walk', 'moto'], indoors: false, gesture: 'none', prop: 'none', activity: 'patrol' },
  // Workshop/garage POIs classify as 'other' in cityLife; the name
  // shown is still only ever the real data name.
  mechanic: { workplaceKinds: ['other', 'shop'], start: 8, end: 19, breakHours: 1, modes: ['walk', 'moto'], indoors: true, gesture: 'carry', prop: 'none', activity: 'work' },
  homemaker: { workplaceKinds: ['market', 'shop'], start: 8, end: 18, breakHours: 2, modes: ['walk'], indoors: false, gesture: 'carry', prop: 'bag', activity: 'shop' },
  retired: { workplaceKinds: ['park', 'temple'], start: 6, end: 18, breakHours: 3, modes: ['walk'], indoors: false, gesture: 'talk', prop: 'none', activity: 'stroll' },
};

const ARCHETYPE_JOBS: Record<NepaliArchetypeId, readonly NpcJob[]> = {
  hoodieYouth: ['student', 'officeWorker', 'mechanic', 'conductor'],
  kurtaWoman: ['teacher', 'shopkeeper', 'healthWorker', 'homemaker'],
  studentBoy: ['student'],
  schoolgirl: ['student'],
  elderTopi: ['retired', 'farmer'],
  elderShawl: ['homemaker', 'retired', 'farmer'],
  worker: ['mechanic', 'busDriver', 'farmer', 'officeWorker'],
  jerseyBoy: ['student'],
  floralGirl: ['student'],
  police: ['police'],
  vendor: ['vendor'],
  shopkeeper: ['shopkeeper'],
};

/** Deterministic job for a cast archetype + seed (no RNG stream). */
export function jobForArchetype(archetype: NepaliArchetypeId, seed: number): NpcJob {
  // Round 84 QA: unknown archetype (tampered cast) crashed day plans.
  const pool = ARCHETYPE_JOBS[archetype] ?? ARCHETYPE_JOBS.hoodieYouth;
  return pool[Math.floor(hash01(seed * 19 + 3) * pool.length) % pool.length];
}

export const isWorkHour = (job: NpcJob, hour: number): boolean => {
  const h = hourOf(hour);
  const d = JOB_DEFS[job];
  return h >= d.start && h < d.end;
};

// ------------------------------------------------------------------
// Seeded day plan: home → commute → work → break → work → social
// ------------------------------------------------------------------

export type DayPhase = 'home' | 'commute' | 'work' | 'break' | 'social';

export interface DaySegment {
  phase: DayPhase;
  from: number;
  to: number;
  /** Real-place kinds to head to (empty = home/local). */
  destinationKinds: readonly LifePlaceKind[];
  activity: NpcActivity;
  indoors: boolean;
}

export interface DayPlan {
  job: NpcJob;
  mode: CommuteMode;
  segments: DaySegment[];
}

/**
 * Commute mode for a trip: short trips walk; longer ones split
 * deterministically across the job's plausible modes. Students
 * never drive; only a minority own a car/moto/tempu — that
 * minority is the NPC-driver population traffic links to vehicles.
 */
export function commuteModeFor(job: NpcJob, seed: number, distanceM = 600): CommuteMode {
  const modes = JOB_DEFS[job].modes;
  if (modes.length === 1) return modes[0];
  if (distanceM < 350) return 'walk';
  const roll = hash01(seed * 41 + 7);
  // Weighted: walk stays common, vehicles are the minority.
  const weights: Record<CommuteMode, number> = {
    walk: 0.45, bus: 0.25, moto: 0.16, car: 0.08, tempu: 0.06, driveBus: 0,
  };
  let total = 0;
  for (const m of modes) total += weights[m];
  let acc = 0;
  for (const m of modes) {
    acc += weights[m] / total;
    if (roll < acc) return m;
  }
  return modes[modes.length - 1];
}

export const drivesOwnVehicle = (mode: CommuteMode): boolean =>
  mode === 'car' || mode === 'moto' || mode === 'tempu';

/** One NPC's deterministic day. Jitter is seeded, never streamed. */
export function dayPlanFor(archetype: NepaliArchetypeId, seed: number): DayPlan {
  const job = jobForArchetype(archetype, seed);
  const def = JOB_DEFS[job];
  const jitter = (salt: number, span: number) => (hash01(seed * 97 + salt) - 0.5) * span;
  const depart = Math.max(4.5, def.start - 0.75 + jitter(1, 0.6));
  const arrive = Math.min(def.start + 0.4, depart + 0.5 + Math.abs(jitter(2, 0.5)));
  const breakAt = def.breakHours > 0
    ? (def.start + def.end) / 2 + jitter(3, 1)
    : -1;
  const leave = def.end + jitter(4, 0.5);
  const homeBy = Math.min(22, leave + 0.75 + Math.abs(jitter(5, 0.5)));
  const socialKinds: LifePlaceKind[] = ['park', 'market', 'temple'];
  const segments: DaySegment[] = [
    { phase: 'home', from: 0, to: depart, destinationKinds: [], activity: 'home', indoors: true },
    { phase: 'commute', from: depart, to: arrive, destinationKinds: def.workplaceKinds, activity: def.activity, indoors: false },
  ];
  if (breakAt > arrive && breakAt + def.breakHours < leave) {
    segments.push(
      { phase: 'work', from: arrive, to: breakAt, destinationKinds: def.workplaceKinds, activity: def.activity, indoors: def.indoors },
      { phase: 'break', from: breakAt, to: breakAt + def.breakHours, destinationKinds: ['restaurant', 'shop', 'park'], activity: 'eat', indoors: false },
      { phase: 'work', from: breakAt + def.breakHours, to: leave, destinationKinds: def.workplaceKinds, activity: def.activity, indoors: def.indoors },
    );
  } else {
    segments.push({ phase: 'work', from: arrive, to: leave, destinationKinds: def.workplaceKinds, activity: def.activity, indoors: def.indoors });
  }
  segments.push(
    { phase: 'commute', from: leave, to: homeBy, destinationKinds: [], activity: 'home', indoors: false },
    { phase: 'social', from: homeBy, to: 21.5, destinationKinds: socialKinds, activity: 'socialize', indoors: false },
    { phase: 'home', from: 21.5, to: 24, destinationKinds: [], activity: 'home', indoors: true },
  );
  return { job, mode: commuteModeFor(job, seed), segments };
}

/** The segment an NPC is in at a clock hour (plan is sorted). */
export function planAt(plan: DayPlan, hour: number): DaySegment {
  const h = hourOf(hour);
  for (const s of plan.segments) if (h >= s.from && h < s.to) return s;
  return plan.segments[plan.segments.length - 1];
}

// ------------------------------------------------------------------
// NPC state machine (drive / park / door / work / shelter / event)
// ------------------------------------------------------------------

export type NpcState =
  | 'atHome' | 'walking' | 'waitingBus' | 'ridingBus'
  | 'driving' | 'parking' | 'exitingVehicle' | 'walkToDoor'
  | 'enteringDoor' | 'indoors' | 'working' | 'onBreak'
  | 'exitingDoor' | 'walkToVehicle' | 'enteringVehicle'
  | 'sheltering' | 'fleeing' | 'watching' | 'attendingEvent'
  | 'queueing' | 'socializing';

export type NpcEvent =
  | 'departWalk' | 'departDrive' | 'departBus' | 'busArrived'
  | 'busStopped' | 'arriveWorkplace' | 'parked' | 'vehicleExited'
  | 'arriveDoor' | 'doorOpened' | 'entered' | 'workStarted'
  | 'breakStarted' | 'breakEnded' | 'workDone' | 'doorExited'
  | 'arriveVehicle' | 'vehicleEntered' | 'arriveHome'
  | 'stormStart' | 'stormEnd' | 'danger' | 'dangerClear'
  | 'eventStart' | 'eventEnd' | 'theftWitnessed' | 'queueJoined'
  | 'queueServed' | 'socialStart' | 'socialEnd';

const TRANSITIONS: Partial<Record<NpcState, Partial<Record<NpcEvent, NpcState>>>> = {
  atHome: { departWalk: 'walking', departDrive: 'driving', departBus: 'waitingBus', socialStart: 'socializing' },
  walking: {
    arriveDoor: 'enteringDoor', arriveWorkplace: 'working',
    stormStart: 'sheltering', danger: 'fleeing', eventStart: 'attendingEvent',
    queueJoined: 'queueing', socialStart: 'socializing', arriveHome: 'atHome',
    theftWitnessed: 'fleeing',
  },
  waitingBus: { busArrived: 'ridingBus', stormStart: 'sheltering', danger: 'fleeing' },
  ridingBus: { busStopped: 'walking', danger: 'fleeing' },
  driving: { parked: 'exitingVehicle', theftWitnessed: 'fleeing' },
  parking: { parked: 'exitingVehicle' },
  exitingVehicle: { vehicleExited: 'walkToDoor', theftWitnessed: 'fleeing' },
  walkToDoor: { arriveDoor: 'enteringDoor', arriveWorkplace: 'working', stormStart: 'sheltering', danger: 'fleeing' },
  enteringDoor: { entered: 'indoors', doorOpened: 'enteringDoor' },
  indoors: { workStarted: 'working', breakStarted: 'onBreak', workDone: 'exitingDoor', danger: 'watching' },
  working: { breakStarted: 'onBreak', workDone: 'exitingDoor', danger: 'watching', stormStart: 'indoors' },
  onBreak: { breakEnded: 'working', workDone: 'exitingDoor', stormStart: 'sheltering' },
  exitingDoor: { doorExited: 'walkToVehicle' },
  walkToVehicle: { arriveVehicle: 'enteringVehicle', stormStart: 'sheltering', danger: 'fleeing', theftWitnessed: 'fleeing' },
  enteringVehicle: { vehicleEntered: 'driving' },
  sheltering: { stormEnd: 'walking', danger: 'fleeing' },
  fleeing: { dangerClear: 'watching' },
  watching: { dangerClear: 'walking', eventEnd: 'walking', stormStart: 'sheltering' },
  attendingEvent: { eventEnd: 'walking', danger: 'fleeing', stormStart: 'sheltering' },
  queueing: { queueServed: 'walking', danger: 'fleeing', stormStart: 'sheltering' },
  socializing: { socialEnd: 'walking', danger: 'fleeing', stormStart: 'sheltering', eventStart: 'attendingEvent' },
};

/**
 * Next state for an event, or the current state when the event
 * does not apply (an NPC indoors at work does not teleport out
 * for a street event; a driver mid-trip does not shelter).
 */
export function transition(state: NpcState, event: NpcEvent): NpcState {
  return TRANSITIONS[state]?.[event] ?? state;
}

// ------------------------------------------------------------------
// Reactions: weather shelter, danger, police, events, theft
// ------------------------------------------------------------------

export type ReactionKind =
  | 'none' | 'shelter' | 'hurry' | 'flee' | 'gatherWatch'
  | 'stepAside' | 'attendEvent' | 'fleeAndCall' | 'greet';

export interface ReactionInput {
  /** Thunderstorm intensity 0..1 (weather.stormFactor). */
  storm?: number;
  rain?: number;
  /** Distance to a danger spot (accident/explosion), metres. */
  dangerDist?: number;
  /** Distance to a police chase, metres. */
  policeDist?: number;
  /** Distance to a world-event spot, metres. */
  eventDist?: number;
  /** Distance to a witnessed theft/looting, metres. */
  theftDist?: number;
  /** Already under cover (indoors / awning / bus shelter). */
  sheltered?: boolean;
  /** Indoors at work — street reactions mostly do not apply. */
  indoors?: boolean;
}

export interface Reaction {
  kind: ReactionKind;
  paceMul: number;
  /** Stand-off distance for gather/watch reactions, metres. */
  safeDistance: number;
  /** Witnessed crime raises wanted heat (caller applies it). */
  callPolice: boolean;
}

/**
 * One reaction decision, priority-ordered: danger and witnessed
 * crime first, then storm shelter routing, police-chase
 * step-aside, event attendance, rain hurry. Nobody is ever
 * harmed and nobody fights: every strong reaction is flee,
 * shelter, step aside or watch from a safe distance.
 */
export function reactionFor(input: ReactionInput): Reaction {
  const storm = clamp01(input.storm ?? 0);
  const rain = clamp01(input.rain ?? 0);
  const danger = input.dangerDist ?? Infinity;
  const theft = input.theftDist ?? Infinity;
  if (theft < 25 && !input.indoors) {
    return { kind: 'fleeAndCall', paceMul: 2.1, safeDistance: 30, callPolice: true };
  }
  if (danger < 45) {
    return input.indoors
      ? { kind: 'gatherWatch', paceMul: 0, safeDistance: 45, callPolice: false }
      : { kind: 'flee', paceMul: 2.3, safeDistance: 55, callPolice: false };
  }
  if (danger < 100) {
    return { kind: 'gatherWatch', paceMul: 0, safeDistance: 55, callPolice: false };
  }
  if (storm > 0.35 && !input.sheltered && !input.indoors) {
    return { kind: 'shelter', paceMul: 1.55, safeDistance: 0, callPolice: false };
  }
  if ((input.policeDist ?? Infinity) < 30 && !input.indoors) {
    return { kind: 'stepAside', paceMul: 0.2, safeDistance: 6, callPolice: false };
  }
  if ((input.eventDist ?? Infinity) < 220 && !input.indoors && storm <= 0.35) {
    return { kind: 'attendEvent', paceMul: 1.1, safeDistance: 0, callPolice: false };
  }
  if (rain > 0.3 && !input.sheltered && !input.indoors) {
    // No clean umbrella model on the instanced walker (adding one
    // would break the bench/GLSL pins): hurry, recorded in QC.
    return { kind: 'hurry', paceMul: 1 + rain * 0.35, safeDistance: 0, callPolice: false };
  }
  return { kind: 'none', paceMul: 1, safeDistance: 0, callPolice: false };
}

/** Driver whose vehicle is being taken: flee + call, never fight. */
export function driverTheftReaction(occupied: boolean, distToPlayer: number): Reaction {
  if (!occupied && distToPlayer > 40) {
    return { kind: 'none', paceMul: 1, safeDistance: 0, callPolice: false };
  }
  return { kind: 'fleeAndCall', paceMul: 2.1, safeDistance: 30, callPolice: true };
}

// ------------------------------------------------------------------
// Shelter routing: nearest real cover, indoors before awning
// ------------------------------------------------------------------

export type ShelterCover = 'indoors' | 'awning';
const SHELTER_KINDS: Partial<Record<LifePlaceKind, ShelterCover>> = {
  shop: 'indoors', restaurant: 'indoors', office: 'indoors',
  school: 'indoors', hospital: 'indoors', temple: 'awning',
  market: 'awning', bus: 'awning',
};

export interface ShelterChoice { place: LifePlace; cover: ShelterCover; distance: number }

/**
 * Nearest real shelter within range: indoor places beat awnings
 * at similar distance (score = distance, awning +25 m penalty).
 * Null when the data has no cover nearby — the NPC hurries
 * instead of heading to an invented building.
 */
export function chooseShelter(
  places: readonly LifePlace[],
  from: { x: number; z: number },
  maxDist = 260,
): ShelterChoice | null {
  let best: ShelterChoice | null = null;
  let bestScore = Infinity;
  for (const p of places) {
    const cover = SHELTER_KINDS[p.kind];
    if (!cover) continue;
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d > maxDist) continue;
    const score = d + (cover === 'awning' ? 25 : 0);
    if (score < bestScore) { bestScore = score; best = { place: p, cover, distance: d }; }
  }
  return best;
}

// ------------------------------------------------------------------
// Doors, parking, queues, groups
// ------------------------------------------------------------------

/** Door-use sequence timing (shared DoorSwing does the panel). */
export const DOOR_USE = { approachS: 0.8, openS: 0.8, passS: 1.1, closeS: 0.62 } as const;

/**
 * May this NPC use that door? Staff/residents use their own
 * workplace/home door even when locked to the player; visitors
 * and customers only use unlocked public doors. Nobody breaks in.
 */
export function npcDoorAllowed(input: {
  locked: boolean;
  buildingKind: 'house' | 'shop' | 'restaurant' | 'office' | 'school' | 'hospital';
  role: 'staff' | 'resident' | 'customer' | 'visitor' | 'student';
  hour: number;
}): boolean {
  const h = hourOf(input.hour);
  if (input.role === 'staff' || input.role === 'resident') return true;
  if (input.locked) return false;
  switch (input.buildingKind) {
    case 'shop': return h >= 7 && h < 21;
    case 'restaurant': return h >= 7 && h < 22;
    case 'office': return h >= 9 && h < 17;
    case 'school': return h >= 7.5 && h < 16.5;
    case 'hospital': return h >= 6 && h < 21;
    case 'house': return input.role === 'visitor' && h >= 8 && h < 20;
  }
}

/**
 * Kerb-parking spot sanity for an NPC driver trip: wide enough
 * road, clear of the junction, not occupied, and the vehicle
 * never pops in inside the spawn keep-out of the player.
 */
export function parkingSpotOk(input: {
  roadWidth: number;
  distToJunctionM: number;
  distToPlayerM: number;
  occupied: boolean;
  kind: 'car' | 'moto' | 'tempu';
}): boolean {
  if (input.occupied) return false;
  const minWidth = input.kind === 'car' ? 7.5 : 5.5;
  if (input.roadWidth < minWidth) return false;
  if (input.distToJunctionM < 18) return false;
  return spawnAllowed(input.distToPlayerM);
}

/** Queue slot offset behind the head of the queue, metres. */
export function queueSlot(index: number, spacingM = 0.85): number {
  return Math.max(0, Math.floor(index)) * spacingM;
}

/**
 * Boarding/service order: nearest first, capped — the queue
 * advances in order instead of a scramble. Pure index picker.
 */
export function queueOrder(distances: readonly number[], cap: number): number[] {
  return distances
    .map((d, i) => ({ d, i }))
    .filter((e) => Number.isFinite(e.d))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, Math.max(0, cap))
    .map((e) => e.i);
}

/** Side-by-side offsets for a walking pair/group (same plane). */
export function groupOffsets(count: number, spacingM = 0.75): number[] {
  const n = Math.max(1, Math.min(5, Math.floor(count)));
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * spacingM);
}

export type SocialKind = 'pairWalk' | 'familyPark' | 'queueBus' | 'queueShop' | 'benchSit' | 'childrenPlay' | 'solo';

/**
 * Ambient social behaviour for a place/hour. Children play only
 * in daytime near homes/school/park (generic, safe); queues form
 * at bus stops and shop counters in busy hours; families use the
 * park in the evening.
 */
export function socialKindFor(input: {
  placeKind: LifePlaceKind;
  hour: number;
  seed: number;
  child?: boolean;
}): SocialKind {
  const h = hourOf(input.hour);
  const roll = hash01(input.seed * 53 + 11);
  if (input.child) {
    if (h >= 7 && h < 18.5 && (input.placeKind === 'park' || input.placeKind === 'school' || input.placeKind === 'home')) {
      return roll < 0.6 ? 'childrenPlay' : 'pairWalk';
    }
    return 'pairWalk';
  }
  if (input.placeKind === 'bus' && h >= 6 && h < 20) return roll < 0.7 ? 'queueBus' : 'benchSit';
  if ((input.placeKind === 'shop' || input.placeKind === 'market') && h >= 8 && h < 20) {
    return roll < 0.45 ? 'queueShop' : 'pairWalk';
  }
  if (input.placeKind === 'park') {
    if (h >= 16 && h < 19.5) return roll < 0.5 ? 'familyPark' : 'benchSit';
    return roll < 0.4 ? 'benchSit' : 'pairWalk';
  }
  return roll < 0.35 ? 'pairWalk' : 'solo';
}

// ------------------------------------------------------------------
// Interior presence by role + hour (shopkeeper behind the counter
// during hours, customers browse, workers at desks, students…)
// ------------------------------------------------------------------

export type InteriorKindName = 'house' | 'shop' | 'restaurant' | 'office' | 'school' | 'hospital';

const PRESENCE: Record<InteriorKindName, Record<string, [number, number]>> = {
  shop: { shopkeeper: [7, 21], customer: [8, 20.5] },
  restaurant: { cook: [7, 22], server: [7, 22], customer: [8, 21.5] },
  office: { clerk: [9, 17], visitor: [10, 15.5] },
  school: { teacher: [7.5, 16], student: [7.5, 15.5] },
  hospital: { 'health worker': [6, 22], visitor: [8, 19] },
  house: { 'family member': [0, 24], cook: [6, 21], student: [15.5, 22] },
};

/** Is this interior occupant present at this hour? Unknown roles
 *  (future dressing) stay present — never hide by accident. */
export function occupantPresent(kind: InteriorKindName, role: string, hour: number): boolean {
  const window = PRESENCE[kind]?.[role];
  if (!window) return true;
  const h = hourOf(hour);
  return h >= window[0] && h < window[1];
}

/** Roles present in a building kind at an hour (QC/debug view). */
export function interiorPresence(kind: InteriorKindName, hour: number): string[] {
  return Object.keys(PRESENCE[kind]).filter((role) => occupantPresent(kind, role, hour));
}

// ------------------------------------------------------------------
// Navigation robustness + performance caps/tiering
// ------------------------------------------------------------------

/**
 * Route sanity: never through buildings, never through water
 * except on a bridge. The path graph already encodes this; the
 * rule pins it for any future shortcut/repath logic.
 */
export function routeAllowed(input: {
  throughBuilding: boolean;
  crossesWater: boolean;
  onBridge: boolean;
}): boolean {
  if (input.throughBuilding) return false;
  if (input.crossesWater && !input.onBridge) return false;
  return true;
}

export type StuckAction = 'wait' | 'repath' | 'teleportOutOfView';

/**
 * Stuck recovery: wait briefly (someone is passing), then repath
 * (turn / connected footpath), and only as a last resort relocate
 * — and only far out of the player's view, never a visible pop.
 */
export function stuckDecision(input: {
  stuckSeconds: number;
  distToPlayerM: number;
  visible: boolean;
}): StuckAction {
  if (input.stuckSeconds < 4) return 'wait';
  if (input.stuckSeconds < 20) return 'repath';
  return !input.visible && input.distToPlayerM > 60 ? 'teleportOutOfView' : 'repath';
}

/** Hard caps: rich NPC behaviour is a bounded population. */
export const NPC_CAPS = {
  /** NPCs linked to their own car/moto/tempu at once. */
  ownerTrips: 24,
  /** Walkers re-routed to shelter per storm. */
  shelterRouted: 80,
  /** Walkers sent to attend one world event. */
  eventAttendees: 12,
  /** Ambient building-door uses near the player at once. */
  doorUsers: 1,
} as const;

export interface AgentBudget {
  tier: 1 | 2 | 4;
  /** Seconds between decision re-evaluations at this tier. */
  decisionIntervalS: number;
  /** Rich behaviour (reactions/groups/queues) vs plain walking. */
  rich: boolean;
}

/**
 * Distance-tiered AI budget: full decisions near the player,
 * quarter-rate far away. Mirrors the traffic integration tiers
 * (1/2/4) so CPU cost scales with what can be seen.
 */
export function agentBudget(distanceM: number): AgentBudget {
  if (!Number.isFinite(distanceM) || distanceM <= 90) {
    return { tier: 1, decisionIntervalS: 0.5, rich: true };
  }
  if (distanceM <= 220) return { tier: 2, decisionIntervalS: 1.5, rich: true };
  return { tier: 4, decisionIntervalS: 4, rich: false };
}

/**
 * Cap a candidate set to the nearest N agents (stable order for
 * equal distances) — the active-agent ceiling every rich system
 * (shelter, events, owner trips) shares.
 */
export function capNearest<T extends { distance: number }>(candidates: readonly T[], cap: number): T[] {
  return candidates
    .map((c, i) => ({ c, i }))
    .filter((e) => Number.isFinite(e.c.distance))
    .sort((a, b) => a.c.distance - b.c.distance || a.i - b.i)
    .slice(0, Math.max(0, cap))
    .map((e) => e.c);
}
