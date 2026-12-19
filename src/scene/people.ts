import * as THREE from 'three';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { createCharacterBody, charactersReady, type CharacterBody, type CharacterModel } from './humanModel';
import { headYawFor, rainHunchFor } from './traffic'; // ROUND 125 rain hunch
import { centralParkColliders } from './park';
import { BAZAAR_RADIUS, bazaarCentre } from './bazaar';
import { inMarketLanes, marketLanesZone } from './marketLanes';
import { busParkCentre, busParkYaw } from './busPark';
import { busStationLayout, busStationZone, inBusStation } from './busStation';
import { cityHallLayout, executiveLayout, inMunicipal, municipalAnchors, municipalYaw, municipalZone, multipurposeLayout } from './municipal';
import { cdoQuarterLayout, districtAdminAnchors, districtAdminLayout, districtAdminYaw, districtAdminZone, inDistrictAdmin, trafficOfficeLayout } from './districtAdmin';
import { inStatuePark, mahendraParkAnchors, mahendraParksZone, statueParkLayout, triangularParkLayout } from './mahendraParks';
import { inMadannChowk, madannChowkAnchors, madannChowkLayout, madannChowkZone } from './madannChowk';
import { eyeHospitalAnchors, eyeHospitalLayout, eyeHospitalZone, inEyeHospital } from './eyeHospital';
import { highwayAnchors, highwayLayout, highwayZone, inHighwayFrontage } from './highwayFrontage';
import { airportRoadAnchors, airportRoadLayout, airportRoadZone, inAirportRoad } from './airportRoad';
import { hospitalRoadAnchors, hospitalRoadLayout, hospitalRoadZone, inHospitalRoad } from './hospitalRoad';
import { inUniversityRoad, universityRoadAnchors, universityRoadLayout, universityRoadZone } from './universityRoad';
import { inResidentialBlocks, residentialBlockAnchors, residentialBlockLayout, residentialBlockZone } from './residentialBlocks';
import { inWesternFrontage, westernFrontageAnchors, westernFrontageLayout, westernFrontageZone } from './westernFrontage';
import { inMadanChowk, madanChowkAnchors, madanChowkLayout, madanChowkZone } from './madanChowk';
import { inRiverfront, mahakaliRiverfrontAnchors, mahakaliRiverfrontLayout, mahakaliRiverfrontZone } from './mahakaliRiverfront';
import {
  archetypeColour, chooseArchetype, circlesCollide, noticeHeadYaw, placeHintFor,
  playerAvoidOffset, talkPrompt, TALK_RANGE,
  type CastContext, type GestureKind, type NepaliArchetype, type PlaceHint,
} from './nepaliCast';
import { activityFor, ambientGreetAllowed, AMBIENT_GREET_COOLDOWN_S, contextualGreeting, identityFor, vehicleReaction, type NpcActivity } from './cityLife';
import { castVariation } from './castRealism';
import { JOB_DEFS, dayPlanFor, jobForArchetype, planAt, reactionFor, type NpcJob } from './npcLife';
import { canStepUp } from './groundContact';
import { slopePitchFor, talkTurn } from './closeUpCharacter'; // ROUND 99

/**
 * Ambient people: locals who live in the scene — walking
 * the park avenue and a few bazaar streets, standing at the
 * pavilion, the basin and the memorial.
 *
 * The manager drives BODIES through a small facade
 * ({ root, update(dt, speed) }). The bodies are the rigged
 * GLTF characters from humanModel.ts (Path B) — routes,
 * collision and pacing live here and do not care which
 * body implementation is behind the facade.
 *
 * Physics: the same collider set the player obeys —
 * building footprints plus the park's wall / fence /
 * memorial bands from park.ts. Park routes run on the
 * park's own paths (inside the wall), street routes are
 * filtered to stay outside it, and every step is checked:
 * a blocked step turns the walker around instead of
 * letting them through a wall or a house.
 */

type Body = CharacterBody;

interface CastSpec { model: CharacterModel; height: number; speed?: number }

/** OVERHAUL PHASE 2: which rigged template carries each Nepali
 * archetype (accessories + colours + proportions do the rest). */
export const ARCHETYPE_MODEL: Record<NepaliArchetype['id'], CharacterModel> = {
  hoodieYouth: 'hoodie', kurtaWoman: 'woman-casual', studentBoy: 'casual',
  schoolgirl: 'woman-casual', elderTopi: 'farmer', elderShawl: 'woman-dress',
  worker: 'worker', jerseyBoy: 'casual', floralGirl: 'woman-dress',
  police: 'worker', vendor: 'farmer', shopkeeper: 'businessman',
};

function makeBody(spec: CastSpec, tint?: { top?: string; trousers?: string }, archetype?: NepaliArchetype, seed = 0): Body {
  // R86: the spawn index seeds per-instance variation (skin, hair,
  // build, accessories) inside the body; no RNG stream is consumed.
  if (archetype) return createCharacterBody(ARCHETYPE_MODEL[archetype.id], archetype.height, tint, archetype, seed);
  return createCharacterBody(spec.model, spec.height, tint);
}

/** Everyday clothing colours for the cast (deterministic per person at spawn).
 *  Detail Round 4 widens both palettes to local everyday wear (kurta/sari/
 *  shirt blocks, school-day brights, work clothes). The spawn stream draws
 *  the same number of rnd() values as before — only the colour lookup
 *  changes, so every existing person's route, speed and start is untouched. */
const TOP_TINTS = ['#b03a5b', '#1abc9c', '#e67e22', '#34495e', '#c2185b', '#f5f6fa', '#2e86de', '#27ae60', '#8e6e53', '#fdcb6e', '#7d3c98', '#c0392b', '#7b2d26', '#d9a441', '#7fb3d5', '#efe6d0', '#1e6b52', '#e5989b', '#3d348b', '#b5542c', '#606c38', '#f4f1de', '#283618', '#dda15e'];
const TROUSER_TINTS = ['#2d3138', '#3d3428', '#1f3a5f', '#4a4a4a', '#5d4037', '#23272e', '#4a3728', '#2f3e46', '#6b705c', '#3a2e2a'];

/**
 * Detail Round 4 per-person variety, derived from the person's
 * existing seed (already drawn from the spawn stream — these
 * helpers consume NO new rnd() draws, so the cast's routes,
 * speeds, starts and tints are exactly as before).
 *
 * Skin tones multiply the model's own skin colour (warm local
 * range, lightest first). Hair colours run black/brown with a
 * grey tail for older reads (biased dark). Phase desyncs the
 * walk/idle cycles so the cast does not move in lock-step.
 * Body scale is a ±5% height / ±6% width jitter around the
 * cast spec — build variety, feet stay on the ground.
 */
export const SKIN_TONES = ['#ffffff', '#f0d7b8', '#e3bc8f', '#cb9a68', '#a9764a'];
export const HAIR_COLOURS = ['#17120e', '#241a12', '#33241a', '#4a3826', '#7d7468', '#a49a8c'];
const frac = (x: number) => x - Math.floor(x);
export function skinToneFor(seed: number): string {
  return SKIN_TONES[Math.min(SKIN_TONES.length - 1, Math.floor(frac(seed) * SKIN_TONES.length))];
}
export function hairColourFor(seed: number): string {
  return HAIR_COLOURS[Math.min(HAIR_COLOURS.length - 1, Math.floor(Math.pow(frac(seed * 3.7), 1.8) * HAIR_COLOURS.length))];
}
export function phaseFor(seed: number): number {
  return frac(seed * 7.3) * 1.33;
}
/** [width, height] scale jitter around the cast spec. */
export function bodyScaleFor(seed: number): [number, number] {
  return [0.94 + frac(seed * 9.7) * 0.12, 0.95 + frac(seed * 5.1) * 0.1];
}

type XZ = [number, number];

interface Person {
  body: Body;
  mode: 'walk' | 'idle';
  route: XZ[];
  cum: number[]; // cumulative route length at each point
  total: number;
  dist: number; // metres along the route from its start
  dir: 1 | -1;
  speed: number;
  /** Animation Round 1: eased current pace (m/s). Movement and the body's
   *  clip rate both use this, so feet match the ground through starts,
   *  stops and turns. Starts at cruise (the cast is already walking). */
  curSpeed: number;
  /** Animation Round 2: damped head-lead yaw (radians) toward the route
   *  direction, so walkers look into corners ahead of their bodies. */
  headYaw: number;
  blend: number;
  offset: number; // lateral offset from the route line, metres
  /** Animation Round 3: eased sidestep added to `offset` while passing
   *  another person, so cast members step around each other instead of
   *  walking through. */
  avoidOff: number;
  yaw: number;
  baseYaw: number;
  seed: number;
  pos: THREE.Vector3;
  /** Stage 5 (round 67): smoothed ground height under the feet;
   *  null until first sampled (then snapped, never popped). */
  groundY: number | null;
  /** ROUND 99 damped ground pitch along facing (slope ankle/body). */
  slopePitch: number;
  /** Realism Completion: seated on a bench (body pose via setSeated). */
  seated?: boolean;
  /** OVERHAUL PHASE 2: Nepali cast archetype + spawn context. */
  archetype: NepaliArchetype;
  /** R86: spawn index seeding this person's cast variation. */
  castIndex: number;
  context: CastContext;
  /** Greeting wave timer after the player talks to this person. */
  greetT: number;
  /** OVERHAUL PHASE 5: schedule activity, greeting memory, horn/
   *  vehicle reaction timer. */
  activity: NpcActivity;
  /** ROUND 82: job + work/social state from the seeded day plan. */
  job: NpcJob;
  workPhase: string;
  watchT: number;
  greetCount: number;
  lastGreetAt: number;
  reactT: number;
  /** Stage 7: NPC-to-NPC ambient greeting cooldown (seconds). */
  ambientT: number;
  /** Player shove: decaying visual offset from being bumped. */
  shoveX: number;
  shoveZ: number;
  /** Startled hurry timer: short run burst after a bump. */
  hurryT: number;
}

/** Player shove: a person standing inside `minDist` of the player is pushed
 *  away at a bounded rate. Returns the offset to add this frame. Pure and
 *  finite-safe so it can be tested alone. */
export function pushAside(
  playerX: number, playerZ: number, x: number, z: number, minDist: number, dt: number,
): { x: number; z: number; hit: boolean } {
  if (!Number.isFinite(playerX + playerZ + x + z + minDist + dt) || dt <= 0 || minDist <= 0) {
    return { x: 0, z: 0, hit: false };
  }
  const dx = x - playerX, dz = z - playerZ;
  const d = Math.hypot(dx, dz);
  if (d >= minDist) return { x: 0, z: 0, hit: false };
  const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
  const push = Math.min(2.4, (minDist - d) * 8) * dt;
  return { x: nx * push, z: nz * push, hit: true };
}

const PARK_CAST: CastSpec[] = [
  { model: 'hoodie', height: 1.70 }, { model: 'farmer', height: 1.78 },
  { model: 'casual', height: 1.75 }, { model: 'worker', height: 1.82 },
  { model: 'businessman', height: 1.84 }, { model: 'adventurer', height: 1.64 },
  { model: 'woman-casual', height: 1.65, speed: 1.15 }, { model: 'farmer', height: 1.72, speed: .75 },
];
const STREET_CAST: CastSpec[] = [
  { model: 'worker', height: 1.90 }, { model: 'woman-dress', height: 1.68 },
  { model: 'businessman', height: 1.86 }, { model: 'adventurer', height: 1.71 },
];
const IDLE_CAST: CastSpec[] = [
  { model: 'farmer', height: 1.74 }, { model: 'anne', height: 1.66 }, { model: 'casual', height: 1.80 },
];
// MAH-003: passengers standing at the bus station — under the northern
// shelter, at the ticket counter, and by the waiting benches. Appended
// after every existing cast member so the shared rnd() stream (and
// therefore every existing person's tints/starts) is unchanged.
const STATION_IDLE_CAST: CastSpec[] = [
  { model: 'worker', height: 1.76 }, { model: 'woman-casual', height: 1.63 }, { model: 'farmer', height: 1.71 },
];
// MAH-004: visitors standing at the municipal buildings — at the
// compound gateway, the west-block portico, and the City Hall foyer.
// Appended after the station cast so the rnd() stream for every
// existing person is unchanged. Fictional background characters —
// no real person's identity is modelled (user directive 2026-11-30).
const MUNICIPAL_IDLE_CAST: CastSpec[] = [
  { model: 'businessman', height: 1.78 }, { model: 'woman-casual', height: 1.65 }, { model: 'casual', height: 1.73 },
];
// MAH-005: visitors standing at the District Admin compound gate +
// portico, the CDO Quarter gate, and the Traffic Office yard.
// Appended after the municipal cast so the rnd() stream for every
// existing person is unchanged. Fictional background characters —
// no real person's identity is modelled (user directive 2026-11-30).
const DISTRICT_ADMIN_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.74 }, { model: 'woman-casual', height: 1.66 }, { model: 'businessman', height: 1.77 },
  { model: 'worker', height: 1.72 }, { model: 'casual', height: 1.7 },
];
// MAH-006: visitors at the two parks — by the statue park's
// platform and gate, and the triangular park's pavilion, basin
// and play area. Appended after the district-admin cast so the
// rnd() stream for every existing person is unchanged. Fictional
// background characters — no real person's identity is modelled.
const MAH_PARKS_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.74 }, { model: 'woman-casual', height: 1.66 }, { model: 'worker', height: 1.78 },
  { model: 'woman-casual', height: 1.64 }, { model: 'casual', height: 1.72 }, { model: 'businessman', height: 1.76 },
];
// MAH-007: people at Madann Chowk — by the island, the Khula
// Manch field corner and the SE shopfront corner. Appended
// after the parks cast so the rnd() stream for every existing
// person is unchanged. Fictional background characters — no
// real person's identity is modelled.
const CHOWK_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.73 }, { model: 'woman-casual', height: 1.65 }, { model: 'worker', height: 1.77 },
];
// MAH-008: people at the Eye Hospital — on the veranda, at
// the entrance and on the footpath (ordinary public activity
// only: visitors and staff standing/waiting — no patients, no
// medical activity). Appended after the chowk cast so the
// rnd() stream for every existing person is unchanged.
// Fictional background characters — no real person's identity
// is modelled.
const EYE_IDLE_CAST: CastSpec[] = [
  { model: 'woman-casual', height: 1.64 }, { model: 'casual', height: 1.72 }, { model: 'businessman', height: 1.75 },
];
// MAH-009: people along the Mahendra Highway — waiting at
// the bus shelter, standing at the spillover apron, and at
// the Hospital Link junction corner (ordinary public
// activity only). Appended after the eye cast so the rnd()
// stream for every existing person is unchanged. Fictional
// background characters only — no real person's identity
// is modelled.
const HIGHWAY_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.71 }, { model: 'woman-casual', height: 1.63 }, { model: 'worker', height: 1.76 },
];
// MAH-010: people along Airport Road — sitting at the
// Governments Parking forecourt, at the Hospital Link
// crossroads corner, and outside the bazaar shopfronts
// (ordinary public activity only). Appended after the
// highway cast so the rnd() stream for every existing
// person is unchanged. Fictional background characters
// only — no real person's identity is modelled.
const AIRPORT_IDLE_CAST: CastSpec[] = [
  { model: 'woman-casual', height: 1.62 }, { model: 'casual', height: 1.74 }, { model: 'worker', height: 1.7 },
];
// MAH-011: people along Hospital Road + Eye Marg — at the
// Hospital Chowk corner, at the hospital forecourt mouth,
// and outside the pharmacy frontages (ordinary public
// activity only — no patients, no medical activity).
// Appended after the airport cast so the rnd() stream for
// every existing person is unchanged. Fictional background
// characters only — no real person's identity is modelled.
const HOSPITAL_ROAD_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.73 }, { model: 'woman-casual', height: 1.65 }, { model: 'businessman', height: 1.77 },
];
// MAH-012: people along University Road + Science Campus
// Road — at the Pusplal Chowk corner, at the maidan edge,
// and outside the school frontages (ordinary public
// activity only — generic adult-proportioned figures in
// everyday clothing; no school uniforms invented, no
// identifiable children, no real student identities).
// Appended after the hospital-road cast so the rnd()
// stream for every existing person is unchanged. Fictional
// background characters only — no real person's identity
// is modelled.
const UNIVERSITY_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.7 }, { model: 'woman-casual', height: 1.64 }, { model: 'worker', height: 1.72 },
];
// MAH-013: residents in the central residential blocks —
// at a west-block lane corner, at a south-block lane
// corner, and outside a main-road corner shop (ordinary
// everyday activity only — fictional residents with the
// real-human treatment; no real identities, no household
// details, no exaggerated crowds). Appended after the
// university cast so the rnd() stream for every existing
// person is unchanged. Fictional background characters
// only — no real person's identity is modelled.
const RESIDENTIAL_IDLE_CAST: CastSpec[] = [
  { model: 'woman-casual', height: 1.63 }, { model: 'casual', height: 1.71 }, { model: 'worker', height: 1.74 },
];
// MAH-014: people on the western frontage — at a ribbon
// shop front on Airport Rd, at an institution gate, and at
// the cricket ground edge (ordinary everyday activity
// only — fictional people with the real-human treatment;
// no real identities, no exaggerated crowds). Appended
// after the residential cast so the rnd() stream for every
// existing person is unchanged. Fictional background
// characters only — no real person's identity is modelled.
const WESTERN_IDLE_CAST: CastSpec[] = [
  { model: 'casual', height: 1.72 }, { model: 'woman-casual', height: 1.65 }, { model: 'worker', height: 1.73 },
];
// Realism Completion: seated bench-sitters (park avenue benches +
// station waiting benches) and conversation pairs (pavilion +
// ticket counter). Appended after every existing cast member so
// the rnd() stream for every existing person is unchanged.
const SEATED_CAST: CastSpec[] = [
  { model: 'farmer', height: 1.72 }, { model: 'woman-casual', height: 1.64 }, { model: 'casual', height: 1.79 },
];
const STATION_SEATED_CAST: CastSpec[] = [
  { model: 'worker', height: 1.77 }, { model: 'anne', height: 1.67 },
];
const GROUP_CAST: CastSpec[] = [
  { model: 'businessman', height: 1.80 }, { model: 'woman-dress', height: 1.69 },
  { model: 'hoodie', height: 1.71 }, { model: 'farmer', height: 1.75 },
];
// Realism Round 11: shopfront standing groups — pairs that flank the
// single idler at three verified shopfronts (see spawn()).
// MAH-015 canal-bridge idlers: at the north apron, the SE
// bridge-end shoulder and the south-bank path (ordinary
// public activity only — fictional background characters
// with the real-human treatment; no real identities).
// Appended after the shopfront groups so the rnd() stream
// for every existing person is unchanged.
const MADAN_IDLE_CAST: CastSpec[] = [
  { model: 'worker', height: 1.74 }, { model: 'woman-casual', height: 1.66 }, { model: 'casual', height: 1.77 },
];
// MAH-016 riverfront idlers: three fictional background
// characters at the east bridge landing (travellers
// waiting by the approach sign, real-human treatment; no
// real identities). Appended after the MAH-015 idlers so
// the rnd() stream for every existing person is unchanged.
const RIVERFRONT_IDLE_CAST: CastSpec[] = [
  { model: 'farmer', height: 1.72 }, { model: 'woman-dress', height: 1.64 }, { model: 'hoodie', height: 1.75 },
];
const SHOPFRONT_GROUP_CAST: CastSpec[] = [
  { model: 'worker', height: 1.74 }, { model: 'woman-casual', height: 1.66 },
  { model: 'casual', height: 1.78 }, { model: 'farmer', height: 1.71 },
  { model: 'hoodie', height: 1.73 }, { model: 'woman-dress', height: 1.68 },
];

/**
 * Realism Round 11: flank positions for a shopfront standing group —
 * two people 0.95 m either side of the spot along the footpath
 * (perpendicular to the shop-facing direction), both facing the
 * spot's idler, so the pair + idler read as one chatting group.
 * Pure (unit-testable); the spot itself comes from the same layout
 * the geometry uses. A zero-length facing direction falls back to
 * the +x axis so the pair never collapses onto the spot.
 */
export function shopfrontGroupFlanks(spot: { at: XZ; face: XZ }): { at: XZ; face: XZ }[] {
  const dx = spot.face[0] - spot.at[0], dz = spot.face[1] - spot.at[1];
  const len = Math.hypot(dx, dz);
  // Zero-length facing falls back to +x so the pair never collapses.
  const ux = len > 0 ? dx / len : 1, uz = len > 0 ? dz / len : 0;
  const px = -uz, pz = ux;
  return [-0.95, 0.95].map((side) => ({ at: [spot.at[0] + px * side, spot.at[1] + pz * side] as XZ, face: spot.at }));
}

interface Collider { ring: XZ[]; height: number; minX: number; maxX: number; minZ: number; maxZ: number }
const COLLIDER_CELL = 40;

export class PeopleManager {
  private people: Person[] = [];
  private colliders: Collider[] = [];
  /** Colliders binned by 40 m cell so blocked() tests a handful, not every building. */
  private colliderGrid = new Map<string, Collider[]>();
  private group = new THREE.Group();
  /** Realism Round 11: cast members placed in shopfront standing groups. */
  private shopfrontGroup = 0;
  private scratch = new THREE.Vector3();
  /**
   * Animation Round 3: optional traffic check (world coords) — a walker
   * whose next step would enter a moving vehicle's space waits instead
   * of stepping into it. Wired by CityScene to Traffic.blocksCircle;
   * null (default) keeps the old behaviour exactly.
   */
  trafficBlocks: ((x: number, z: number, r: number) => boolean) | null = null;
  /**
   * AAA STAGE 5 / A7 (round 67): ground-height sampler (road
   * heights + kerb blend) wired by CityScene. Feet follow it
   * with a step-up limit and a rate limit, so NPCs neither
   * float over a raised carriageway nor sink into it, and
   * never climb a bridge deck from the street below. Null
   * (default) keeps the flat-plane behaviour exactly.
   */
  groundAt: ((x: number, z: number) => number) | null = null;

  /** Smoothed foot height for a person at their current spot. */
  private footY(person: Person, dt: number): number {
    if (!this.groundAt) return 0;
    const target = this.groundAt(person.pos.x, person.pos.z);
    if (!Number.isFinite(target)) return person.groundY ?? 0;
    if (person.groundY === null) { person.groundY = target; return target; }
    // A jump beyond step-up height is a deck/wall above, not
    // ground: hold current height (route ramps rise gradually
    // and are followed normally).
    if (!canStepUp(person.groundY, target)) return person.groundY;
    const maxStep = 2.4 * Math.max(dt, 0);
    const diff = target - person.groundY;
    person.groundY += Math.max(-maxStep, Math.min(maxStep, diff));
    return person.groundY;
  }
  /** OVERHAUL PHASE 2: player ground position (scene coords) when
   * walking, null otherwise — NPCs notice, look, step aside. */
  private playerPos: { x: number; z: number } | null = null;
  setPlayer(pos: { x: number; z: number } | null): void { this.playerPos = pos; }

  /** The player bumps people aside instead of being stopped by them.
   *  Walkers and idlers stumble away and hurry off; seated people stay. */
  private shoveFromPlayer(dt: number): void {
    const player = this.playerPos;
    if (!player) return;
    for (const person of this.people) {
      if (person.seated) continue;
      const push = pushAside(player.x, player.z, person.pos.x, person.pos.z, 0.75, dt);
      if (!push.hit) continue;
      person.shoveX += push.x;
      person.shoveZ += push.z;
      person.hurryT = Math.max(person.hurryT, 0.9);
    }
  }
  /** OVERHAUL PHASE 5 (§17): schedule activity per cast member for
   *  the world-clock hour (phase-driven; cheap, called on setTime). */
  setHour(hour: number): void {
    this.dialogueHour = hour;
    this.people.forEach((person, i) => {
      // ROUND 82: seeded day plan (job routine) with the phase
      // activity table as fallback dressing.
      const day = dayPlanFor(person.archetype.id, i + 1);
      const seg = planAt(day, hour);
      person.job = day.job;
      person.workPhase = seg.phase;
      person.activity = seg.phase === 'commute' && day.mode === 'bus'
        ? 'waitBus'
        : seg.destinationKinds.length || seg.phase === 'home'
        ? seg.activity
        : activityFor(person.archetype.id, hour, i + 1).activity;
    });
  }
  /** Stage 7 (A6): dialogue context — local hour + weather
   *  channels for context-aware greetings. Cheap assignment,
   *  called from CityScene's loop; no per-frame allocation. */
  private dialogueHour = 12;
  private dialogueWeather = { rain: 0, fog: 0, wind: 0, storm: 0 };
  setDialogueWeather(rain: number, fog: number, wind: number, storm = 0): void {
    this.dialogueWeather.rain = rain;
    this.dialogueWeather.fog = fog;
    this.dialogueWeather.wind = wind;
    this.dialogueWeather.storm = Math.min(1, Math.max(0, storm));
  }
  /** OVERHAUL PHASE 5 (§2): horn reaction — look and step aside. */
  reactToHorn(x: number, z: number): number {
    let reacted = 0;
    for (const person of this.people) {
      const d = Math.hypot(person.pos.x - x, person.pos.z - z);
      if (vehicleReaction(d, 0, true) !== 'none') { person.reactT = Math.max(person.reactT, 1.4); reacted++; }
    }
    return reacted;
  }
  /** OVERHAUL PHASE 6 (§12): danger nearby — cast members react
   *  and step back; nobody is harmed. Returns how many reacted. */
  fleeFrom(x: number, z: number, radius = 45): number {
    let reacted = 0;
    for (const person of this.people) {
      const d = Math.hypot(person.pos.x - x, person.pos.z - z);
      if (d < radius) {
        person.reactT = Math.max(person.reactT, 2.2);
        person.watchT = Math.max(person.watchT, 7);
        reacted++;
      } else if (reactionFor({ dangerDist: d }).kind === 'gatherWatch') {
        // ROUND 82: gather/watch ring at a safe distance.
        person.watchT = Math.max(person.watchT, 6);
        person.reactT = Math.max(person.reactT, 1.2);
        reacted++;
      }
    }
    return reacted;
  }

  /** ROUND 82: world event nearby — cast members turn toward it
   *  and chat/greet (capped); the crowd routes there in traffic. */
  eventReaction(x: number, z: number): number {
    let reacted = 0;
    for (const person of this.people) {
      if (reacted >= 8) break;
      const d = Math.hypot(person.pos.x - x, person.pos.z - z);
      if (reactionFor({ eventDist: d }).kind !== 'attendEvent') continue;
      person.greetT = Math.max(person.greetT, 2.4);
      if (person.mode === 'idle' && !person.seated) {
        person.baseYaw = Math.atan2(-(x - person.pos.x), -(z - person.pos.z));
      }
      reacted++;
    }
    return reacted;
  }
  /** OVERHAUL PHASE 6 (§27): greeting-memory persistence. */
  greetingsSnapshot(): number[] { return this.people.map((p) => p.greetCount); }
  restoreGreetings(counts: readonly number[]): void {
    const n = Math.min(counts.length, this.people.length);
    for (let i = 0; i < n; i++) if (counts[i] > 0) this.people[i].greetCount = counts[i];
  }

  /** Phase 5 test/QC view: identity + activity per cast member. */
  debugLife() {
    return this.people.map((person, i) => ({
      identity: identityFor(i, person.archetype.id),
      activity: person.activity, greetCount: person.greetCount,
      job: person.job, workPhase: person.workPhase,
    }));
  }

  private addCollider(ring: XZ[], height: number): void {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const c: Collider = { ring, height, minX, maxX, minZ, maxZ };
    this.colliders.push(c);
    for (let cx = Math.floor(minX / COLLIDER_CELL); cx <= Math.floor(maxX / COLLIDER_CELL); cx++)
      for (let cz = Math.floor(minZ / COLLIDER_CELL); cz <= Math.floor(maxZ / COLLIDER_CELL); cz++) {
        const key = `${cx},${cz}`;
        let list = this.colliderGrid.get(key);
        if (!list) this.colliderGrid.set(key, (list = []));
        list.push(c);
      }
  }

  private constructor() { /* use spawn() */ }

  static spawn(scene: THREE.Scene, data: CityData, proj: LocalProjection): PeopleManager | null {
    // Map Completion Round (2026-12-02): the cast used to gate on park.ts's manual
    // "Central Park" features (manual/star-plaza). Those were invented (MAH-006
    // verification: no Central Park exists) and are removed; the cast now anchors on
    // the real triangular Campus Rd park derived from data by mahendraParks.ts.
    // The demo city is excluded (its park anchors are synthetic; the cast is
    // Bhimdatta's) — same net behaviour as the old manual-feature gate.
    if (data.source === 'Demo (offline)') return null;
    const mahAnchors = mahendraParkAnchors(data, proj);
    if (!mahAnchors.triangularRing || !mahAnchors.triangularCentre) return null;
    if (!charactersReady()) return null;
    const m = new PeopleManager();

    // Collision: building footprints (ground-level parts
    // only, the player's rule) + the park's own bands.
    for (const b of data.buildings) {
      if (b.isPart || b.minHeight >= 2) continue;
      m.addCollider(b.polygon[0].map((pt) => proj.project(pt)), b.height);
    }
    for (const c of centralParkColliders(data, proj)) {
      m.addCollider(c.ring.map((v) => [v.x, v.y] as XZ), c.height);
    }

    // The park centre/ring come from the MAH-006 data-derived anchors
    // (the mapped triangular park polygon), replacing the removed
    // manual star-plaza anchor.
    const centre = mahAnchors.triangularCentre;
    const parkRing = mahAnchors.triangularRing;

    const routeOf = (line: [number, number][]): XZ[] => line.map((pt) => proj.project(pt));
    const lengthOf = (r: XZ[]) => r.reduce((acc, pt, i) => (i ? acc + Math.hypot(pt[0] - r[i - 1][0], pt[1] - r[i - 1][1]) : 0), 0);

    // Park routes: any path lying wholly inside the park ring.
    // Generic 'path'-class roads elsewhere in town are NOT park
    // paths. (The hand-traced manual park paths were removed
    // with the invented Central Park, 2026-12-02; datasets with
    // no mapped interior paths simply have no park routes and
    // the park cast stands at the MAH-006 layout spots instead.)
    const parkRoutes = data.roads
      .filter((r) => r.cls === 'path')
      .map((r) => routeOf(r.line))
      .filter((route) => lengthOf(route) >= 25 && route.every((pt) => pointInRing(pt[0], pt[1], parkRing)));
    // No mapped interior paths (the Bhimdatta snapshot after the
    // manual-path removal): the park cast walks the MAH-006
    // avenue instead — the same E–W avenue the geometry builds
    // (triangularParkLayout), endpoints pulled inside the ring.
    if (!parkRoutes.length) {
      const av = triangularParkLayout(parkRing, 0x6006).avenue;
      const dx = Math.cos(av.yaw), dz = -Math.sin(av.yaw);
      const clamp = (x: number, z: number): XZ => {
        let px = x, pz = z;
        for (let i = 0; i < 8 && !pointInRing(px, pz, parkRing); i++) {
          px = centre[0] + (px - centre[0]) * 0.8;
          pz = centre[1] + (pz - centre[1]) * 0.8;
        }
        return [px, pz];
      };
      const a = clamp(av.x - dx * av.w * 0.45, av.z - dz * av.w * 0.45);
      const b = clamp(av.x + dx * av.w * 0.45, av.z + dz * av.w * 0.45);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 25) parkRoutes.push([a, [av.x, av.z], b]);
    }
    // MAH-001 deep pass: when the dataset has a bazaar band, street routes
    // that pass through it come first so the rigged cast actually walks the
    // bazaar streets (previously the first four routes in data order never
    // touched the band). Same eligibility, same cap of four; without a
    // bazaar centre the order is exactly as before.
    const bz = bazaarCentre(data, proj);
    const touchesBazaar = (route: XZ[]): boolean => {
      if (!bz) return false;
      for (let i = 0; i < route.length; i++) {
        if (Math.hypot(route[i][0] - bz[0], route[i][1] - bz[1]) <= BAZAAR_RADIUS) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (Math.hypot(mx - bz[0], mz - bz[1]) <= BAZAAR_RADIUS) return true;
        }
      }
      return false;
    };
    // MAH-002: routes through the planned market lanes (outside the
    // disc) rank second — bazaar routes keep absolute priority, so the
    // MAH-001 cast routes are unchanged whenever four bazaar routes
    // exist; lanes routes only fill slots the bazaar cannot.
    const lanes = marketLanesZone(data, proj, bz);
    const touchesLanes = (route: XZ[]): boolean => {
      if (!lanes) return false;
      for (let i = 0; i < route.length; i++) {
        if (inMarketLanes(route[i][0], route[i][1], lanes, bz)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inMarketLanes(mx, mz, lanes, bz)) return true;
        }
      }
      return false;
    };
    // MAH-003: routes through the bus-station rectangle (Campus Rd,
    // Adarsh road, the highway frontage) rank third — below bazaar and
    // lanes routes — and are exempt from the 320 m park-centre filter
    // (the station sits ~600 m north of the park; without the
    // exemption no station route could ever be picked). Bazaar/lanes
    // priority is untouched: station routes only fill free slots.
    const stationCentre = busParkCentre(data, proj);
    const station = busStationZone(data, proj, stationCentre);
    const touchesStation = (route: XZ[]): boolean => {
      if (!station) return false;
      for (let i = 0; i < route.length; i++) {
        if (inBusStation(route[i][0], route[i][1], station)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inBusStation(mx, mz, station)) return true;
        }
      }
      return false;
    };
    // MAH-004: routes through the municipal zone (Airport Rd,
    // Street-1, Hospital Link, City Hall Road) rank fourth — below
    // bazaar, lanes and station routes — and are exempt from the
    // 320 m park-centre filter (City Hall sits ~555 m from the
    // executive office). Earlier priorities are untouched: municipal
    // routes only fill free slots.
    const muAnchors = municipalAnchors(data, proj);
    const muZone = municipalZone(data, proj, muAnchors);
    const touchesMunicipal = (route: XZ[]): boolean => {
      if (!muZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inMunicipal(route[i][0], route[i][1], muZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inMunicipal(mx, mz, muZone)) return true;
        }
      }
      return false;
    };
    // MAH-005: routes through the government cluster (NH01, Hospital
    // Link, City Hall Road, the junction road) rank fifth — below
    // bazaar, lanes, station and municipal routes — and are exempt
    // from the 320 m park-centre filter. Earlier priorities are
    // untouched: district-admin routes only fill free slots.
    const daAnchors = districtAdminAnchors(data, proj);
    const daZone = districtAdminZone(data, proj, daAnchors);
    const touchesDistrictAdmin = (route: XZ[]): boolean => {
      if (!daZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inDistrictAdmin(route[i][0], route[i][1], daZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inDistrictAdmin(mx, mz, daZone)) return true;
        }
      }
      return false;
    };
    // MAH-006: routes through the Mahendra Statue Park's rectangle
    // rank sixth — below every earlier tier — and are exempt from
    // the 320 m park-centre filter. Triangular-park interior
    // routes are already excluded by the parkRing filter in the
    // snapshot (the ring IS the park there); the park idlers
    // appended at the end cover the interior.
    const mahZone = mahendraParksZone(data, proj, mahAnchors);
    const touchesMahParks = (route: XZ[]): boolean => {
      if (!mahZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inStatuePark(route[i][0], route[i][1], mahZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inStatuePark(mx, mz, mahZone)) return true;
        }
      }
      return false;
    };
    // MAH-007: routes touching the Madann Chowk junction disc
    // rank seventh — below every earlier tier — and are exempt
    // from the 320 m park-centre filter. The junction idlers
    // appended at the end populate the island and corners.
    const chowkZone = madannChowkZone(data, proj, madannChowkAnchors(data, proj));
    const touchesChowk = (route: XZ[]): boolean => {
      if (!chowkZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inMadannChowk(route[i][0], route[i][1], chowkZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inMadannChowk(mx, mz, chowkZone)) return true;
        }
      }
      return false;
    };
    // MAH-008: routes touching the Eye Hospital disc rank
    // eighth — below every earlier tier — and are exempt from
    // the 320 m park-centre filter. The compound idlers
    // appended at the end populate the veranda and entrance.
    const eyeZone = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj));
    const touchesEye = (route: XZ[]): boolean => {
      if (!eyeZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inEyeHospital(route[i][0], route[i][1], eyeZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inEyeHospital(mx, mz, eyeZone)) return true;
        }
      }
      return false;
    };
    // MAH-009: routes touching the Mahendra Highway corridor
    // rank ninth — below every earlier tier — and are exempt
    // from the 320 m park-centre filter. The corridor idlers
    // appended at the end populate the shelter and apron.
    const hwZone = highwayZone(data, proj, highwayAnchors(data, proj));
    const touchesHighway = (route: XZ[]): boolean => {
      if (!hwZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inHighwayFrontage(route[i][0], route[i][1], hwZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inHighwayFrontage(mx, mz, hwZone)) return true;
        }
      }
      return false;
    };
    // MAH-010: routes touching the Airport Road corridor
    // rank tenth — below every earlier tier — and are exempt
    // from the 320 m park-centre filter. The corridor idlers
    // appended at the end populate the forecourt and the
    // shopfronts.
    const arZone = airportRoadZone(data, proj, airportRoadAnchors(data, proj));
    const touchesAirport = (route: XZ[]): boolean => {
      if (!arZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inAirportRoad(route[i][0], route[i][1], arZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inAirportRoad(mx, mz, arZone)) return true;
        }
      }
      return false;
    };
    // MAH-011: routes touching either medical corridor
    // (Hospital Road / Eye Marg) rank eleventh — below every
    // earlier tier — and are exempt from the 320 m
    // park-centre filter. The corridor idlers appended at
    // the end populate the chowk corner and the pharmacy
    // frontages.
    const hrZone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj));
    const touchesHospitalRoad = (route: XZ[]): boolean => {
      if (!hrZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inHospitalRoad(route[i][0], route[i][1], hrZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inHospitalRoad(mx, mz, hrZone)) return true;
        }
      }
      return false;
    };
    // MAH-012: routes touching either education corridor
    // (University Road / Science Campus Road) rank twelfth
    // — below every earlier tier — and are exempt from the
    // 320 m park-centre filter. The corridor idlers
    // appended at the end populate the Pusplal corner, the
    // maidan edge and the school frontages.
    const urZone = universityRoadZone(data, proj, universityRoadAnchors(data, proj));
    const touchesUniversity = (route: XZ[]): boolean => {
      if (!urZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inUniversityRoad(route[i][0], route[i][1], urZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inUniversityRoad(mx, mz, urZone)) return true;
        }
      }
      return false;
    };
    // MAH-013: routes touching either residential block
    // (west Janaki Tol side / south unnamed lanes) rank
    // thirteenth — below every earlier tier — and are
    // exempt from the 320 m park-centre filter. The block
    // idlers appended at the end populate the lane corners
    // and the corner-shop front.
    const rbZone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
    const touchesResidential = (route: XZ[]): boolean => {
      if (!rbZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inResidentialBlocks(route[i][0], route[i][1], rbZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inResidentialBlocks(mx, mz, rbZone)) return true;
        }
      }
      return false;
    };
    // MAH-014: routes touching either western-frontage
    // sub-zone (Airport Rd north strip / Gobralya-18 north
    // frontage) rank fourteenth — below every earlier
    // tier — and are exempt from the 320 m park-centre
    // filter. The frontage idlers appended at the end
    // populate the shop front, the institution gate and
    // the cricket edge.
    const wfZone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj));
    const touchesWestern = (route: XZ[]): boolean => {
      if (!wfZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inWesternFrontage(route[i][0], route[i][1], wfZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inWesternFrontage(mx, mz, wfZone)) return true;
        }
      }
      return false;
    };
    // MAH-015: routes touching the canal-bridge disc rank
    // fifteenth — below every earlier tier — and are
    // exempt from the 320 m park-centre filter. The disc
    // idlers appended at the end populate the apron, the
    // bridge-end shoulder and the south-bank path.
    const mdZone = madanChowkZone(data, proj, madanChowkAnchors(data, proj));
    const touchesMadan = (route: XZ[]): boolean => {
      if (!mdZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inMadanChowk(route[i][0], route[i][1], mdZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inMadanChowk(mx, mz, mdZone)) return true;
        }
      }
      return false;
    };
    // MAH-016: routes touching the riverfront disc rank
    // sixteenth — below every earlier tier — and are
    // exempt from the 320 m park-centre filter. The
    // landing idlers appended at the end populate the
    // east bridge approach.
    const rfZone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj));
    const touchesRiverfront = (route: XZ[]): boolean => {
      if (!rfZone) return false;
      for (let i = 0; i < route.length; i++) {
        if (inRiverfront(route[i][0], route[i][1], rfZone)) return true;
        if (i > 0) {
          const mx = (route[i - 1][0] + route[i][0]) / 2, mz = (route[i - 1][1] + route[i][1]) / 2;
          if (inRiverfront(mx, mz, rfZone)) return true;
        }
      }
      return false;
    };
    const routeScore = (route: XZ[]) => (touchesBazaar(route) ? 2 : touchesLanes(route) ? 1 : touchesStation(route) ? 0.5 : touchesMunicipal(route) ? 0.25 : touchesDistrictAdmin(route) ? 0.125 : touchesMahParks(route) ? 0.0625 : touchesChowk(route) ? 0.03125 : touchesEye(route) ? 0.015625 : touchesHighway(route) ? 0.0078125 : touchesAirport(route) ? 0.00390625 : touchesHospitalRoad(route) ? 0.001953125 : touchesUniversity(route) ? 0.0009765625 : touchesResidential(route) ? 0.00048828125 : touchesWestern(route) ? 0.000244140625 : touchesMadan(route) ? 0.0001220703125 : touchesRiverfront(route) ? 0.00006103515625 : 0);
    const streetRoutes = data.roads
      .filter((r) => r.cls !== 'path')
      .map((r) => routeOf(r.line))
      .filter((r) => lengthOf(r) >= 120)
      .filter((r) => parkRing ? r.every((pt) => !pointInRing(pt[0], pt[1], parkRing)) : true)
      .filter((r) => touchesStation(r) || touchesMunicipal(r) || touchesDistrictAdmin(r) || touchesMahParks(r) || touchesChowk(r) || touchesEye(r) || touchesHighway(r) || touchesAirport(r) || touchesHospitalRoad(r) || touchesUniversity(r) || touchesResidential(r) || touchesWestern(r) || touchesMadan(r) || touchesRiverfront(r) || Math.hypot(r[Math.floor(r.length / 2)][0] - centre[0], r[Math.floor(r.length / 2)][1] - centre[1]) < 320)
      .sort((r1, r2) => routeScore(r2) - routeScore(r1))
      .slice(0, 4);

    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // Detail Round 4: per-person skin tone, hair colour, animation
    // phase and build scale from the person's existing seed — no
    // new rnd() draws, so the cast stream is unchanged.
    const dress = (person: Person) => {
      // R86: skin/hair/phase/build from the same seeded variation
      // the body's authored detail used, so face, hands and body
      // skin agree and neighbours differ. (skinToneFor/hairColourFor/
      // bodyScaleFor remain exported for their existing tests.)
      const variation = castVariation(person.archetype, person.castIndex);
      person.body.setSkinTone(variation.skinMul);
      person.body.setHairColour(variation.hairHex);
      person.body.setPhase(variation.phase);
      person.body.root.scale.set(
        variation.buildScale * person.archetype.build,
        variation.heightScale,
        variation.buildScale * person.archetype.build,
      );
    };
    // OVERHAUL PHASE 2: archetype assignment sequence — the recent
    // window is excluded so no character repeats in one visible area.
    let spawnIndex = 0;
    const recentCast: NepaliArchetype['id'][] = [];
    const nextArchetype = (context: CastContext): { archetype: NepaliArchetype; index: number } => {
      const archetype = chooseArchetype(context, spawnIndex, recentCast);
      recentCast.push(archetype.id);
      return { archetype, index: spawnIndex++ };
    };
    const addWalker = (spec: CastSpec, route: XZ[], speed: number, context: CastContext = 'street') => {
      if (route.length < 2) return;
      const { archetype, index } = nextArchetype(context);
      // Tint draws still consumed (spawn stream unchanged); the
      // archetype palette dresses the person.
      void TOP_TINTS[Math.floor(rnd() * TOP_TINTS.length)];
      void TROUSER_TINTS[Math.floor(rnd() * TROUSER_TINTS.length)];
      const colours = archetypeColour(archetype, index);
      const body = makeBody(spec, { top: colours.top, trousers: colours.bottom }, archetype, index);
      speed *= archetype.speed;
      const cum = [0];
      for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]));
      const person: Person = {
        body, mode: 'walk', route, cum, total: cum[cum.length - 1], dist: 0, dir: rnd() > .5 ? 1 : -1,
        speed, curSpeed: speed, headYaw: 0, blend: 0, offset: (rnd() - .5) * 1.1, avoidOff: 0,
        yaw: 0, baseYaw: 0, seed: rnd() * 10, pos: new THREE.Vector3(), groundY: null, slopePitch: 0,
        archetype, castIndex: index, context, greetT: 0, activity: 'stroll', job: jobForArchetype(archetype.id, seed * 1000), workPhase: 'social', watchT: 0, greetCount: 0, lastGreetAt: -1e9, reactT: 0, ambientT: 0, shoveX: 0, shoveZ: 0, hurryT: 0,
      };
      person.dist = rnd() * person.total;
      const start = m.sample(person, person.dist); // place at the start spot
      person.pos.set(start.x, 0, start.z);
      person.yaw = Math.atan2(-start.ux * person.dir, -start.uz * person.dir);
      body.root.position.copy(person.pos);
      body.root.rotation.y = person.yaw;
      m.people.push(person);
      dress(person);
      m.group.add(body.root);
    };
    const addIdler = (spec: CastSpec, at: XZ, face: XZ, seated = false, context: CastContext = 'street') => {
      const { archetype, index } = nextArchetype(context);
      void TOP_TINTS[Math.floor(rnd() * TOP_TINTS.length)];
      void TROUSER_TINTS[Math.floor(rnd() * TROUSER_TINTS.length)];
      const colours = archetypeColour(archetype, index);
      const body = makeBody(spec, { top: colours.top, trousers: colours.bottom }, archetype, index);
      const yaw = Math.atan2(-(face[0] - at[0]), -(face[1] - at[1]));
      body.root.position.set(at[0], 0, at[1]);
      body.root.rotation.y = yaw;
      if (seated) body.setSeated(true);
      const person: Person = {
        body, mode: 'idle', route: [], cum: [0], total: 0, dist: 0, dir: 1, speed: 0, curSpeed: 0, headYaw: 0, blend: 0, avoidOff: 0,
        offset: 0, yaw, baseYaw: yaw, seed: rnd() * 10, pos: new THREE.Vector3(at[0], 0, at[1]), groundY: null, slopePitch: 0, seated,
        archetype, castIndex: index, context, greetT: 0, activity: 'stroll', job: jobForArchetype(archetype.id, seed * 1000), workPhase: 'social', watchT: 0, greetCount: 0, lastGreetAt: -1e9, reactT: 0, ambientT: 0, shoveX: 0, shoveZ: 0, hurryT: 0,
      };
      m.people.push(person);
      dress(person);
      m.group.add(body.root);
    };

    PARK_CAST.forEach((spec, i) => {
      if (parkRoutes.length) addWalker(spec, parkRoutes[i % parkRoutes.length], spec.speed ?? .95 + rnd() * .35, 'park');
    });
    STREET_CAST.forEach((spec, i) => {
      if (streetRoutes.length) addWalker(spec, streetRoutes[i % streetRoutes.length], spec.speed ?? 1.0 + rnd() * .35, 'street');
    });
    // Idlers at the real park's features (MAH-006 layout spots:
    // memorial, play area, avenue centre — the pavilion/obelisk/
    // basin spots are used by the MAH-006 idler block below).
    // Replaces the removed manual memorial building + hardcoded
    // pool coordinate (Map Completion Round, 2026-12-02).
    const layoutSpots = triangularParkLayout(parkRing, 0x6006).idlerSpots;
    const idleSpots = [layoutSpots[3], layoutSpots[4], layoutSpots[5]].filter(Boolean);
    IDLE_CAST.forEach((spec, i) => {
      const s = idleSpots[i % idleSpots.length];
      if (s) addIdler(spec, s.at, s.face, false, 'park');
    });

    // MAH-003 station idlers: passengers waiting at the terminus —
    // under the northern shelter, at the ticket counter, by the
    // waiting benches (spots from the same layout the geometry uses,
    // busStation.ts). Appended last so the rnd() stream for every
    // existing person is unchanged.
    if (station && stationCentre) {
      const lay = busStationLayout(stationCentre, busParkYaw(data, proj, stationCentre), station, 0x3b57a);
      STATION_IDLE_CAST.forEach((spec, i) => {
        const spot = lay.idlerSpots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'station');
      });
    }

    // MAH-004 municipal idlers: visitors at the executive compound
    // gateway + west-block portico, and at the City Hall foyer
    // (spots from the same layouts the geometry uses, municipal.ts).
    // Appended after the station idlers so the rnd() stream for
    // every existing person is unchanged. Fictional background
    // characters only.
    {
      const spots: { at: XZ; face: XZ }[] = [];
      if (muZone) spots.push(...executiveLayout(muZone, 0x4d75a).idlerSpots.slice(0, 2));
      if (muAnchors.cityHall) spots.push(...cityHallLayout(muAnchors.cityHall, municipalYaw(data, proj, muAnchors.cityHall)).idlerSpots.slice(0, 1));
      else if (muAnchors.multipurpose) spots.push(...multipurposeLayout(muAnchors.multipurpose, municipalYaw(data, proj, muAnchors.multipurpose)).idlerSpots);
      MUNICIPAL_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'office');
      });
    }

    // MAH-005 District Admin idlers: visitors at the compound gate
    // + portico + forecourt, the CDO Quarter gate, and the Traffic
    // Office yard (spots from the same layouts the geometry uses,
    // districtAdmin.ts). Appended after the municipal idlers so the
    // rnd() stream for every existing person is unchanged.
    // Fictional background characters only.
    {
      const spots: { at: XZ; face: XZ }[] = [];
      if (daZone) {
        const lay = districtAdminLayout(daZone, 0xda11);
        if (lay) spots.push(...lay.idlerSpots);
      }
      if (daAnchors.cdoQuarter) spots.push(...cdoQuarterLayout(daAnchors.cdoQuarter, districtAdminYaw(data, proj, daAnchors.cdoQuarter)).idlerSpots);
      if (daAnchors.trafficOffice) spots.push(...trafficOfficeLayout(daAnchors.trafficOffice, districtAdminYaw(data, proj, daAnchors.trafficOffice)).idlerSpots);
      DISTRICT_ADMIN_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'office');
      });
    }

    // MAH-006 park idlers: visitors at the statue park's platform
    // and gate, and the triangular park's pavilion, basin and
    // play area (spots from the same layouts the geometry uses,
    // mahendraParks.ts). Appended after the district-admin idlers
    // so the rnd() stream for every existing person is unchanged.
    // In the bundled snapshot the statue park still has no
    // anchor (no POI/polygon in OSM-derived data), but the
    // triangular layout now builds there too (the invented
    // park.ts park was removed 2026-12-02), so its three
    // visitors appear. Fictional background characters only.
    {
      const spots: { at: XZ; face: XZ }[] = [];
      if (mahZone) {
        const lay = statueParkLayout(mahZone, 0x6006);
        if (lay) spots.push(...lay.idlerSpots);
        if (mahZone.triangularLayout && mahZone.triangularRing) {
          spots.push(...triangularParkLayout(mahZone.triangularRing, 0x6006).idlerSpots.slice(0, 3));
        }
      }
      MAH_PARKS_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'park');
      });
    }

    // MAH-007 Madann Chowk idlers: at the island edge, the
    // Khula Manch field corner and the SE shopfront corner
    // (spots from the same layout the geometry uses,
    // madannChowk.ts). Appended after the park idlers so the
    // rnd() stream for every existing person is unchanged.
    // Fictional background characters only.
    if (chowkZone) {
      const spots = madannChowkLayout(chowkZone, 0x7007).idlerSpots;
      CHOWK_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'street');
      });
    }

    // MAH-008 Eye Hospital idlers: on the veranda, at the
    // entrance and on the footpath (spots from the same layout
    // the geometry uses, eyeHospital.ts). Ordinary public
    // activity only — visitors/staff standing or waiting, no
    // patients and no medical activity. Appended after the
    // chowk idlers so the rnd() stream for every existing
    // person is unchanged. Fictional background characters
    // only.
    if (eyeZone) {
      const spots = eyeHospitalLayout(eyeZone, 0x8008).idlerSpots;
      EYE_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'street');
      });
    }

    // MAH-009 Mahendra Highway idlers: waiting at the bus
    // shelter, standing at the spillover apron, and at the
    // Hospital Link junction corner (spots from the same
    // layout the geometry uses, highwayFrontage.ts).
    // Ordinary public activity only. Appended after the eye
    // idlers so the rnd() stream for every existing person
    // is unchanged. Fictional background characters only.
    if (hwZone) {
      const spots = highwayLayout(hwZone, stationCentre, 0x9009).idlerSpots;
      HIGHWAY_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'travel');
      });
    }

    // MAH-010 Airport Road idlers: at the Governments
    // Parking forecourt, at the Hospital Link crossroads
    // corner, and outside the bazaar shopfronts (spots from
    // the same layout the geometry uses, airportRoad.ts).
    // Ordinary public activity only. Appended after the
    // highway idlers so the rnd() stream for every existing
    // person is unchanged. Fictional background characters
    // only.
    if (arZone) {
      const spots = airportRoadLayout(arZone).idlerSpots;
      AIRPORT_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'shopfront');
      });
    }

    // MAH-011 Hospital Road + Eye Marg idlers: at the
    // Hospital Chowk corner, at the hospital forecourt
    // mouth, and outside the pharmacy frontages (spots from
    // the same layout the geometry uses, hospitalRoad.ts).
    // Ordinary public activity only — no patients and no
    // medical activity. Appended after the airport idlers
    // so the rnd() stream for every existing person is
    // unchanged. Fictional background characters only.
    if (hrZone) {
      const spots = hospitalRoadLayout(hrZone).idlerSpots;
      HOSPITAL_ROAD_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'street');
      });
    }

    // MAH-012 University Road + Science Campus Road idlers:
    // at the Pusplal Chowk corner, at the maidan edge, and
    // outside the school frontages (spots from the same
    // layout the geometry uses, universityRoad.ts).
    // Ordinary public activity only — generic adult-
    // proportioned figures in everyday clothing; no school
    // uniforms invented, no identifiable children, no real
    // student identities. Appended after the hospital-road
    // idlers so the rnd() stream for every existing person
    // is unchanged. Fictional background characters only.
    if (urZone) {
      const spots = universityRoadLayout(urZone).idlerSpots;
      UNIVERSITY_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'education');
      });
    }

    // MAH-013 residential-block idlers: at a west-block
    // lane corner, at a south-block lane corner, and
    // outside a main-road corner shop (spots from the same
    // layout the geometry uses, residentialBlocks.ts).
    // Ordinary everyday activity only — fictional residents
    // with the real-human treatment; no real identities, no
    // household details. Appended after the university
    // idlers so the rnd() stream for every existing person
    // is unchanged. Fictional background characters only.
    if (rbZone) {
      const spots = residentialBlockLayout(rbZone).idlerSpots;
      RESIDENTIAL_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'residential');
      });
    }

    // MAH-014 western-frontage idlers: at an Airport Rd
    // ribbon shop front, at an institution gate, and at
    // the cricket ground edge (spots from the same layout
    // the geometry uses, westernFrontage.ts). Ordinary
    // everyday activity only — fictional people with the
    // real-human treatment; no real identities, no
    // exaggerated crowds. Appended after the residential
    // idlers so the rnd() stream for every existing person
    // is unchanged. Fictional background characters only.
    if (wfZone) {
      const spots = westernFrontageLayout(wfZone).idlerSpots;
      WESTERN_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'shopfront');
      });
    }

    // Realism Completion: people life — seated bench-sitters and
    // conversation pairs, appended last so the rnd() stream for
    // every existing person is unchanged. Spots come from the same
    // layouts the geometry uses (park avenue benches, station
    // waiting benches, pavilion + ticket-counter idler spots).
    // Fictional background characters only.
    {
      const parkLay = triangularParkLayout(parkRing, 0x6006);
      SEATED_CAST.forEach((spec, i) => {
        const b = parkLay.benches[i % Math.max(1, parkLay.benches.length)];
        if (b) addIdler(spec, [b.x, b.z], [b.x + Math.sin(b.yaw) * 2, b.z + Math.cos(b.yaw) * 2], true, 'seated');
      });
      if (station && stationCentre) {
        const lay = busStationLayout(stationCentre, busParkYaw(data, proj, stationCentre), station, 0x3b57a);
        const w = lay.waiting;
        const fx = Math.cos(w.yaw), fz = -Math.sin(w.yaw);
        STATION_SEATED_CAST.forEach((spec, i) => {
          const off = (i - 0.5) * 1.6;
          const at: XZ = [w.x + fx * off, w.z + fz * off];
          addIdler(spec, at, [at[0] + Math.sin(w.yaw) * 2, at[1] + Math.cos(w.yaw) * 2], true, 'seated');
        });
      }
      // Conversation pairs: two people facing each other ~1.1 m
      // apart at the pavilion and the ticket counter.
      const pairSpots: XZ[] = [];
      if (parkLay.idlerSpots[0]) pairSpots.push(parkLay.idlerSpots[0].at);
      if (station && stationCentre) {
        const lay = busStationLayout(stationCentre, busParkYaw(data, proj, stationCentre), station, 0x3b57a);
        if (lay.idlerSpots[1]) pairSpots.push(lay.idlerSpots[1].at);
      }
      GROUP_CAST.forEach((spec, i) => {
        const c = pairSpots[Math.floor(i / 2) % Math.max(1, pairSpots.length)];
        if (!c) return;
        const side = i % 2 === 0 ? -0.55 : 0.55;
        const at: XZ = [c[0] + side, c[1]];
        const face: XZ = [c[0] - side, c[1]];
        addIdler(spec, at, face, false, 'group');
      });
    }

    // Realism Round 11: shopfront standing groups — a pair flanking
    // the single idler at three verified shopfronts (bazaar shopfronts,
    // corner shop, pharmacy frontage), each pair facing the idler so
    // the three read as a group chatting outside the shop. Spots come
    // from the same layouts the geometry uses — the shopfront point
    // itself, not an idler-spot index, so a missing junction cannot
    // shift the group onto the wrong spot. Appended last so the rnd()
    // stream for every existing person is unchanged. Fictional
    // background characters only.
    {
      const shopSpots: { at: XZ; face: XZ }[] = [];
      if (arZone) {
        // Airport Road: the bazaar-shopfront idler is the last spot
        // the layout pushes (always present, after the junction spots).
        const spots = airportRoadLayout(arZone).idlerSpots;
        const shop = spots[spots.length - 1];
        if (shop) shopSpots.push(shop);
      }
      if (rbZone) {
        // Residential blocks: the corner-shop frontage point, the same
        // coordinates the layout's own shop idler uses.
        const lay = residentialBlockLayout(rbZone);
        const s = lay.cornerShops[0];
        if (s) shopSpots.push({ at: [s.x, s.z], face: [s.x + Math.sin(s.yaw) * 5, s.z + Math.cos(s.yaw) * 5] });
      }
      if (hrZone) {
        // Hospital Road: the pharmacy frontage point, the same
        // coordinates the layout's own pharmacy idler uses.
        const lay = hospitalRoadLayout(hrZone);
        const p = lay.pharmacyFrontages[0];
        if (p) shopSpots.push({ at: [p.x, p.z], face: [p.x + Math.sin(p.yaw) * 5, p.z + Math.cos(p.yaw) * 5] });
      }
      SHOPFRONT_GROUP_CAST.forEach((spec, i) => {
        const spot = shopSpots[Math.floor(i / 2) % Math.max(1, shopSpots.length)];
        if (!spot) return;
        const flanks = shopfrontGroupFlanks(spot);
        const flank = flanks[i % 2];
        if (!flank) return;
        addIdler(spec, flank.at, flank.face, false, 'shopfront');
        m.shopfrontGroup++;
      });
    }

    // MAH-015 canal-bridge idlers (see MADAN_IDLE_CAST):
    // appended after the shopfront groups so the rnd()
    // stream for every existing person is unchanged.
    // Fictional background characters only.
    if (mdZone) {
      const spots = madanChowkLayout(mdZone).idlerSpots;
      MADAN_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'travel');
      });
    }

    // MAH-016 riverfront idlers (see RIVERFRONT_IDLE_CAST):
    // appended after the MAH-015 idlers so the rnd()
    // stream for every existing person is unchanged.
    // Fictional background characters only.
    if (rfZone) {
      const spots = mahakaliRiverfrontLayout(rfZone).idlerSpots;
      RIVERFRONT_IDLE_CAST.forEach((spec, i) => {
        const spot = spots[i];
        if (spot) addIdler(spec, spot.at, spot.face, false, 'travel');
      });
    }

    scene.add(m.group);
    return m;
  }

  get count(): number { return this.people.length; }

  /** Realism Completion: how many cast members sit on benches. */
  get seatedCount(): number { return this.people.filter((p) => p.seated).length; }

  /** Realism Round 11: how many cast members stand in shopfront groups. */
  get shopfrontGroupCount(): number { return this.shopfrontGroup; }

  /** Test/debug view of where everyone is. */
  debugPositions(): { x: number; z: number; mode: string }[] {
    return this.people.map((p) => ({ x: p.pos.x, z: p.pos.z, mode: p.mode }));
  }

  /** OVERHAUL PHASE 2: cast archetypes in spawn order (tests/QC). */
  debugArchetypes(): string[] { return this.people.map((p) => p.archetype.id); }

  /** Player body collision: seated people stay solid; everyone else is
   *  pushed aside by the player instead of stopping them. */
  blocksCircle(x: number, z: number, radius: number): boolean {
    for (const person of this.people) {
      if (!person.seated) continue;
      if (circlesCollide(x, z, radius, person.pos.x, person.pos.z, 0.32)) return true;
    }
    return false;
  }

  /** Nearest person inside talking range, with its prompt. */
  nearestTalk(player: { x: number; z: number }): { archetype: NepaliArchetype; distance: number; prompt: string } | null {
    let best: Person | null = null;
    let bestD = Infinity;
    for (const person of this.people) {
      const d = Math.hypot(person.pos.x - player.x, person.pos.z - player.z);
      if (d < bestD) { best = person; bestD = d; }
    }
    if (!best) return null;
    const prompt = talkPrompt(best.archetype, bestD);
    return prompt ? { archetype: best.archetype, distance: bestD, prompt } : null;
  }

  /**
   * Greet the nearest person: they turn to the player, wave, and
   * answer with their archetype's varied line plus a direction
   * hint from real named places in the data (passed in).
   */
  interact(player: { x: number; z: number }, places: readonly PlaceHint[] = []): string | null {
    let best: Person | null = null;
    let bestD = Infinity;
    for (const person of this.people) {
      const d = Math.hypot(person.pos.x - player.x, person.pos.z - player.z);
      if (d < bestD) { best = person; bestD = d; }
    }
    if (!best || bestD > TALK_RANGE) return null;
    // Stage 7: gesture window = round-66 GREET_DURATION (2.4 s),
    // set in the same frame the line is composed so the wave/bow
    // envelope and the greeting stay in sync.
    best.greetT = 2.4;
    const faceYaw = Math.atan2(-(player.x - best.pos.x), -(player.z - best.pos.z));
    if (best.mode === 'idle' && !best.seated) best.baseYaw = faceYaw;
    const now = performance.now() / 1000;
    const composed = contextualGreeting({
      archetype: best.archetype.id,
      hour: this.dialogueHour,
      rain: this.dialogueWeather.rain,
      fog: this.dialogueWeather.fog,
      wind: this.dialogueWeather.wind,
      storm: this.dialogueWeather.storm,
      context: best.context,
      activity: best.activity,
      destinationName: null,
      memory: { count: best.greetCount, lastAt: best.lastGreetAt },
      now,
      seed: best.seed * 1000 + best.greetCount * 31,
    });
    const hint = placeHintFor(best.pos, places);
    const line = hint ? `${composed} ${hint}` : composed;
    best.greetCount++;
    best.lastGreetAt = now;
    return line;
  }

  /**
   * Stage 7 (A6): two cast members standing close greet each
   * other — both enter the same 2.4 s greeting-gesture window in
   * the same frame (round-66 envelope), then cool down. Gesture
   * only; no text, no dialogue tree. At most one pair per scan.
   */
  private ambientGreetings(camPos: THREE.Vector3): void {
    for (let i = 0; i < this.people.length; i++) {
      const a = this.people[i];
      if (a.mode !== 'idle' || a.seated) continue;
      for (let j = i + 1; j < this.people.length; j++) {
        const b = this.people[j];
        if (b.mode !== 'idle' || b.seated) continue;
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        const camD = Math.min(
          Math.hypot(camPos.x - a.pos.x, camPos.z - a.pos.z),
          Math.hypot(camPos.x - b.pos.x, camPos.z - b.pos.z),
        );
        if (!ambientGreetAllowed(d,
          { greetT: a.greetT, reactT: a.reactT, cooldownT: a.ambientT },
          { greetT: b.greetT, reactT: b.reactT, cooldownT: b.ambientT },
          camD)) continue;
        a.greetT = 2.4;
        b.greetT = 2.4;
        a.ambientT = AMBIENT_GREET_COOLDOWN_S;
        b.ambientT = AMBIENT_GREET_COOLDOWN_S;
        a.baseYaw = Math.atan2(-(b.pos.x - a.pos.x), -(b.pos.z - a.pos.z));
        b.baseYaw = Math.atan2(-(a.pos.x - b.pos.x), -(a.pos.z - b.pos.z));
        return;
      }
    }
  }

  private gestureFor(person: Person, now = performance.now() / 1000): GestureKind {
    if (person.greetT > 0) return 'greet';
    // ROUND 82: work-routine idle — vendor at the stall, teacher/
    // health worker talking, carrier with bag, office phone.
    if (person.mode === 'idle' && person.workPhase === 'work') {
      return JOB_DEFS[person.job].gesture;
    }
    if (person.watchT > 0) return 'talk';
    if (person.context === 'group' || person.context === 'shopfront'
      || (person.mode === 'idle' && person.context === 'seated')) {
      // ROUND 99 conversation turn-taking: pair members (consecutive
      // cast indices) alternate speaker/listener instead of every
      // group member talking + gesturing simultaneously forever.
      const speaking = talkTurn(now + Math.floor(person.castIndex / 2) * 1.37,
        (person.castIndex % 2) * 0.5) > 0.5;
      if (!speaking) return 'listen';
      return person.archetype.id === 'vendor' ? 'vendor' : 'talk';
    }
    if (person.mode === 'idle' && person.archetype.gesture === 'phone') return 'phone';
    if (person.archetype.gesture === 'carry') return 'carry';
    return 'none';
  }

  /** Resolve a small ground vehicle against nearby ambient pedestrians. */
  resolveCircle(x: number, z: number, radius: number): { hit: boolean; nx: number; nz: number; depth: number } {
    let bestDepth = 0, nx = 0, nz = 0;
    for (const person of this.people) {
      if (!person.body.root.visible) continue;
      const dx = x - person.pos.x, dz = z - person.pos.z;
      const distance = Math.hypot(dx, dz), depth = radius + 0.32 - distance;
      if (depth <= bestDepth) continue;
      bestDepth = depth;
      if (distance > 1e-6) { nx = dx / distance; nz = dz / distance; }
      else { nx = Math.cos(person.yaw); nz = Math.sin(person.yaw); }
    }
    return bestDepth > 0 ? { hit: true, nx, nz, depth: bestDepth } : { hit: false, nx: 0, nz: 0, depth: 0 };
  }

  private blocked(x: number, z: number): boolean {
    const list = this.colliderGrid.get(`${Math.floor(x / COLLIDER_CELL)},${Math.floor(z / COLLIDER_CELL)}`);
    if (!list) return false;
    for (const c of list) {
      if (c.height < .9) continue;
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (pointInRing(x, z, c.ring)) return true;
    }
    return false;
  }

  private ambientScanT = 0;
  update(dt: number, camPos: THREE.Vector3): void {
    const step = Math.min(dt, .05);
    // Stage 7: NPC-to-NPC ambient greetings on a throttled scan
    // (every ~2.5 s, cast is small; never per frame per pair).
    this.ambientScanT -= step;
    if (this.ambientScanT <= 0) {
      this.ambientScanT = 2.5;
      this.ambientGreetings(camPos);
    }
    this.shoveFromPlayer(step);
    const now = performance.now() / 1000;
    for (const person of this.people) {
      const root = person.body.root;
      const visible = camPos.distanceToSquared(person.pos) < 280 * 280;
      person.greetT = Math.max(0, person.greetT - step);
      person.reactT = Math.max(0, person.reactT - step);
      person.watchT = Math.max(0, person.watchT - step);
      person.ambientT = Math.max(0, person.ambientT - step);
      // OVERHAUL PHASE 2: notice the player — head (and, for
      // standing idlers, a slight body turn) toward them nearby.
      let noticeYaw = 0;
      let playerDist = Infinity;
      if (this.playerPos) {
        playerDist = Math.hypot(this.playerPos.x - person.pos.x, this.playerPos.z - person.pos.z);
        const bodyYaw = person.mode === 'idle' ? person.baseYaw : person.yaw;
        const toPlayer = Math.atan2(-(this.playerPos.x - person.pos.x), -(this.playerPos.z - person.pos.z));
        noticeYaw = noticeHeadYaw(bodyYaw, toPlayer, playerDist);
      }
      if (person.mode === 'idle') {
        person.blend = Math.max(0, person.blend - step * 3);
        root.rotation.y = person.baseYaw + Math.sin(now * .3 + person.seed) * .05 + noticeYaw * 0.35;
        // Animation Round 1: subtle weight shift — a slow sway perpendicular
        // to facing plus a hint of roll, so idlers stand like people, not statues.
        const sway = Math.sin(now * .45 + person.seed * 1.7) * .022;
        root.position.set(
          person.pos.x + Math.cos(person.baseYaw) * sway + person.shoveX,
          this.footY(person, step),
          person.pos.z - Math.sin(person.baseYaw) * sway + person.shoveZ,
        );
        root.rotation.z = Math.sin(now * .45 + person.seed * 1.7) * .012;
        // Skip the skeletal animation while off-screen; it resumes on return.
        // PEOPLE REALISM ROUND: idlers slowly look around (wandering
        // gaze, per-person phase) instead of staring dead ahead.
        const gesture = this.gestureFor(person, now);
        // ROUND 99 head tracking: talkers/listeners/greeters look
        // at their partner (small natural shifts), not the wide
        // wandering gaze that turned faces away mid-conversation.
        const conversing = gesture === 'talk' || gesture === 'listen'
          || gesture === 'vendor' || gesture === 'greet';
        const gaze = noticeYaw !== 0
          ? noticeYaw * 0.65
          : conversing
            ? Math.sin(now * .5 + person.seed * 3.1) * .08
            : Math.sin(now * .23 + person.seed * 2.7) * .4 * (.5 + .5 * Math.sin(now * .061 + person.seed));
        // ROUND 125: standing cast hunches against rain too
        // (cast faces -Z, so forward pitch is negative x).
        root.rotation.x = -rainHunchFor(this.dialogueWeather.rain, person.seed, 0);
        if (visible) person.body.update(step, 0, gaze, gesture);
      } else {
        person.blend = Math.min(1, person.blend + step * 3);
        this.advance(person, step);
        // The clip rate follows the ACTUAL eased pace, so feet stay planted
        // through starts, stops and turns. Animation Round 2: the head
        // leads into turns (damped in advance()).
        // ROUND 99 slope adaptation: sample ground ahead/behind
        // along facing; body pitches a share, ankles/chest take
        // the rest in the pose layer (feet were flat on ramps).
        if (this.groundAt) {
          const fx = -Math.sin(person.yaw), fz = -Math.cos(person.yaw);
          const ahead = this.groundAt(person.pos.x + fx * 0.4, person.pos.z + fz * 0.4);
          const behind = this.groundAt(person.pos.x - fx * 0.4, person.pos.z - fz * 0.4);
          const target = Number.isFinite(ahead) && Number.isFinite(behind)
            && canStepUp(behind, ahead) ? slopePitchFor(ahead - behind, 0.8) : 0;
          person.slopePitch = THREE.MathUtils.damp(person.slopePitch, target, 5, step);
        }
        if (visible) person.body.update(step, person.curSpeed, noticeYaw !== 0 ? noticeYaw : person.headYaw, this.gestureFor(person, now), person.slopePitch);
        person.pos.y = this.footY(person, step);
        root.position.set(person.pos.x + person.shoveX, person.pos.y, person.pos.z + person.shoveZ);
        root.rotation.y = person.yaw;
        root.rotation.x = person.slopePitch * 0.35 - rainHunchFor(this.dialogueWeather.rain, person.seed, 1); // ROUND 125
      }
      // The shove offset decays back to the route; the hurry fades too.
      const shoveDecay = Math.pow(0.02, step);
      person.shoveX *= shoveDecay;
      person.shoveZ *= shoveDecay;
      person.hurryT = Math.max(0, person.hurryT - step);
      root.visible = visible;
    }
  }

  /** Position (with lateral offset) and heading at a route distance. */
  private sample(person: Person, dist: number): { x: number; z: number; ux: number; uz: number } {
    const { route, cum } = person;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < dist) i++;
    const segLen = Math.max(.0001, cum[i + 1] - cum[i]);
    const f = THREE.MathUtils.clamp((dist - cum[i]) / segLen, 0, 1);
    const ux = (route[i + 1][0] - route[i][0]) / segLen;
    const uz = (route[i + 1][1] - route[i][1]) / segLen;
    const off = person.offset + person.avoidOff;
    return {
      x: route[i][0] + ux * segLen * f - uz * off,
      z: route[i][1] + uz * segLen * f + ux * off,
      ux, uz,
    };
  }

  private advance(person: Person, dt: number): void {
    // Animation Round 1: ease the pace (gentle accel/brake) and slow down
    // while the heading is far from the route direction, so corners and
    // U-turns at route ends read as slow-turn-walk instead of a snap-reverse.
    const probe = this.sample(person, person.dist);
    const probeYaw = Math.atan2(-probe.ux * person.dir, -probe.uz * person.dir);
    // Animation Round 2: head looks toward the route direction ahead of
    // the (rate-limited) body turn.
    person.headYaw = THREE.MathUtils.damp(person.headYaw, headYawFor(person.yaw, probeYaw), 6, dt);
    let dy0 = probeYaw - person.yaw;
    while (dy0 > Math.PI) dy0 -= Math.PI * 2;
    while (dy0 < -Math.PI) dy0 += Math.PI * 2;
    const turnFactor = Math.max(0.25, 1 - (Math.abs(dy0) / Math.PI) * 1.1);
    // Round 81: storm shelter hurry for the rigged cast (traffic
    // walkers already pace up in rain; the cast only hurries when
    // a thunderstorm is actually overhead).
    let target = person.speed * turnFactor * (1 + this.dialogueWeather.storm * 0.25);
    // Bumped by the player: hurry out of the way for a moment.
    if (person.hurryT > 0) target *= 2.2;
    // Animation Round 3: step around other people instead of through
    // them — slow down behind someone close ahead and sidestep (to the
    // right when head-on, so both parties pass cleanly).
    const tx = probe.ux * person.dir, tz = probe.uz * person.dir;
    let avoidTarget = 0;
    for (const other of this.people) {
      if (other === person) continue;
      const rx = other.pos.x - person.pos.x, rz = other.pos.z - person.pos.z;
      const ahead = rx * tx + rz * tz;
      if (ahead <= 0.1 || ahead > 1.3) continue;
      const latComp = rx * -probe.uz + rz * probe.ux;
      if (Math.abs(latComp) >= 0.6) continue;
      target *= Math.max(0.15, ahead / 1.3);
      avoidTarget = Math.abs(latComp) > 0.1 ? -Math.sign(latComp) * 0.5 : -person.dir * 0.5;
    }
    // OVERHAUL PHASE 2: step aside for the player too, and ease
    // off rather than walking through them.
    if (this.playerPos) {
      const off = playerAvoidOffset(person.pos, { x: tx, z: tz }, this.playerPos);
      if (off !== 0) {
        // playerAvoidOffset is signed in heading-lateral space;
        // route offset space flips with travel direction.
        avoidTarget = off * person.dir;
        const ahead = (this.playerPos.x - person.pos.x) * tx + (this.playerPos.z - person.pos.z) * tz;
        if (ahead < 1.1) target *= Math.max(0.15, ahead / 1.1);
      }
    }
    const avoidStep = 1.2 * dt;
    person.avoidOff += Math.max(-avoidStep, Math.min(avoidStep, avoidTarget - person.avoidOff));
    const limit = (target > person.curSpeed ? 1.1 : 1.8) * dt;
    person.curSpeed += Math.max(-limit, Math.min(limit, target - person.curSpeed));
    let next = person.dist + person.dir * person.curSpeed * dt;
    if (next >= person.total) { next = person.total; person.dir = -1; }
    else if (next <= 0) { next = 0; person.dir = 1; }
    const cand = this.sample(person, next);
    // Animation Round 3: don't step into a moving vehicle's space — wait.
    if (this.trafficBlocks) {
      this.scratch.set(cand.x, 0, cand.z).applyMatrix4(this.group.matrixWorld);
      if (this.trafficBlocks(this.scratch.x, this.scratch.z, 0.45)) {
        person.curSpeed = Math.max(0, person.curSpeed - 1.8 * dt);
        return;
      }
    }
    if (this.blocked(cand.x, cand.z)) {
      // Blocked: try the route line without the lateral
      // offset; if that is blocked too, turn around.
      const noOffset = { ...person, offset: 0, avoidOff: 0 };
      const line = this.sample(noOffset as Person, next);
      if (!this.blocked(line.x, line.z)) {
        person.pos.set(line.x, 0, line.z);
        person.dist = next;
      } else {
        person.dir = (person.dir * -1) as 1 | -1;
        return;
      }
    } else {
      person.pos.set(cand.x, 0, cand.z);
      person.dist = next;
    }
    const targetYaw = Math.atan2(-cand.ux * person.dir, -cand.uz * person.dir);
    let dy = targetYaw - person.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    // Rate-limited turn (~2.6 rad/s): a person turns their body, they do not snap.
    person.yaw += Math.max(-2.6 * dt, Math.min(2.6 * dt, dy));
  }

  dispose(): void {
    for (const person of this.people) person.body.dispose();
    this.group.removeFromParent();
    this.people = [];
  }
}
