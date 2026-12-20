import * as THREE from 'three';
import type { RegionProfile } from '../regions';
import { MovingObstacleIndex, shouldYieldToPlayerAt, type TrafficPlayer } from './movingObstacles';
import { vehiclePathOffset } from './trafficSide';
import type { DriveKind, EnterableVehicle } from './vehicleDrive';
import { parkedLocked } from './vehicleSystems';
import { bicyclePedal } from './rideFeel'; // ROUND 109 pedal effort/cadence/coast
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../data/rand';
import { visualUniforms } from './colorMode';
import type { RoadClass } from '../data/types';
import { MeshBuilder, ribbon, type XZ } from './geometry';
import { pointAt, type RailPath, type RoadPath, TUNNEL_COVERED } from './roads';
import { FREE_SPEED, kindMix, loadColor, roadLoad, VEHICLE_KINDS, type VehicleKind, walkProfile } from './trafficModel';
import { BAZAAR_RADIUS } from './bazaar';
import { inMarketLanes, type MarketLanesZone } from './marketLanes';
import { inBusStation, type BusStationZone } from './busStation';
import { inMunicipal, type MunicipalZone } from './municipal';
import { inDistrictAdmin, type DistrictAdminZone } from './districtAdmin';
import { inMahendraParksBand, type MahendraParksZone } from './mahendraParks';
import { inMadannChowk, type MadannChowkZone } from './madannChowk';
import { inEyeHospital, type EyeHospitalZone } from './eyeHospital';
import { inHighwayFrontage, type HighwayZone } from './highwayFrontage';
import { inAirportRoad, type AirportRoadZone } from './airportRoad';
import { inHospitalRoad, type HospitalRoadZone } from './hospitalRoad';
import { inUniversityRoad, type UniversityRoadZone } from './universityRoad';
import { inResidentialBlocks, type ResidentialBlockZone } from './residentialBlocks';
import { inWesternFrontage, type WesternFrontageZone } from './westernFrontage';
import { inMadanChowk, type MadanZone } from './madanChowk';
import { inRiverfront, type RiverfrontZone } from './mahakaliRiverfront';
import {
  NEPALI_CAST, archetypeColour, chooseArchetype, circlesCollide, placeHintFor,
  playerAvoidOffset, talkPrompt, TALK_RANGE,
  type CastContext, type PlaceHint,
} from './nepaliCast';
import {
  activityFor, chooseDestination, contextualGreeting, identityFor,
  sanitizeLifePlaces, schedulePhase, spawnAllowed, stopDwellSeconds,
  stopLineCapSpeed, vehicleReaction, PASSENGER_CAPACITY,
  type LifePlace, type NpcActivity,
} from './cityLife';
import {
  NPC_CAPS, chooseShelter, dayPlanFor, driverTheftReaction, jobForArchetype,
  planAt, queueOrder, reactionFor, stuckDecision,
  type NpcJob, type NpcState,
} from './npcLife';

export { hourProfile as densityAt } from './trafficModel';

interface Vehicle {
  path: number;
  d: number;
  dir: 1 | -1;
  /** Lane offset in the right-driving template; mirrored at placement for left driving. */
  lateral: number;
  /** Personal speed factor (riders differ). */
  pace: number;
  kind: VehicleKind;
  /** Index within the instanced mesh of its kind. */
  slot: number;
  /** Skin-tone variant (index into WALKER_SKINS) for kinds with a visible rider/driver head. */
  skin: number;
  /** Key of the instanced body mesh this vehicle is packed into (kind + skin tone). */
  bodyKey: string;
  /** Shown when the current road's load ratio exceeds it. */
  threshold: number;
  /**
   * Whether it is drawn. Re-evaluated only when it turns onto another road (or when the hour
   * jumps), so vehicles enter and leave at junctions and map edges instead of popping up in the
   * middle of a street.
   */
  shown: boolean;
  /** 0–1, eased towards `shown` so the few that do change in place fade instead of pop. */
  fade: number;
  color: THREE.Color;
  /** Beyond ~160 m from the focus last frame: integrated at half rate (2×dt). */
  far?: boolean;
  /** SMOOTHNESS ROUND: integration tier from last frame's focus distance —
   *  1 = every frame, 2 = half rate, 4 = quarter rate (beyond the draw
   *  radius, or far from the map-mode view centre). Behaviour grouping
   *  follows the same tier, so far traffic costs a fraction of the CPU.
   *  `accDt` accumulates real elapsed time between integrations, so a
   *  tier change or a low-fps frame never gains/loses simulation time. */
  tier?: 1 | 2 | 4;
  accDt?: number;
  /** P2: frame-start position + index in its sorted path bucket (follow clamp). */
  bd0?: number;
  bix?: number;
  /** SMOOTHNESS ROUND: last fully-packed instance (matrix 16 + phase +
   *  wheel + anim 3 + pos 3 + dir 3) and lights (3 matrices + 3 colours),
   *  reused verbatim on tiered map-mode frames — the vehicle has not
   *  moved since it was packed, so recomputing pointAt/trig/matrix was
   *  pure waste. Only used at steady fade in map mode (no player focus). */
  packedCache?: Float32Array;
  lightCache?: Float32Array;
  /** R90 LOD: packed into the pooled far mesh last frame (moto/tempu
   *  beyond VEHICLE_NEAR_R); packKey is the actual bodies-map key. */
  lodFar?: boolean;
  packKey?: string;
  /** Animation Round 1: current speed (m/s), eased toward the cruise target
   *  with per-kind accel/brake limits. -1 = not yet initialised (snap to cruise). */
  speed: number;
  /** Smoothed heading (radians); NaN until first placement. Turns at a
   *  per-kind rate limit instead of snapping to the path direction. */
  yaw: number;
  /** Smoothed body roll/pitch (radians) and last longitudinal acceleration (m/s²). */
  roll: number;
  pitch: number;
  accel: number;
  /** Pedal phase (radians) for bicycles. ROUND 109: advanced by
   * cadence while pedalling, eased to level cranks while coasting. */
  pedal: number;
  /** ROUND 109 pedal leg-swing amplitude 0..1 (aAnim.x) + effort. */
  pedalAmp: number;
  pedalEffort: number;
  /** Animation Round 2: wheel angle (radians), advanced by distance / radius. */
  wheel: number;
  /** Animation Round 2: current suspension bounce offset (m). Recomputed
   *  only while moving — a stopped vehicle (incl. the instant player-yield
   *  stop) keeps its last offset, so its position never snaps vertically. */
  bounceY: number;
  /** Animation Round 3: current lateral offset, eased toward the lane
   *  target (+ filtering offset) so junction entries and lane changes
   *  glide sideways instead of snapping. */
  latCur: number;
  /** Animation Round 3: two-wheeler filtering offset toward the kerb while
   *  passing a slower leader on a wide road (0 = in lane). */
  filterOff: number;
  /** Vehicle Round 1: front-wheel steering angle (radians), damped toward
   *  steerFor(yawRate, speed); held at a standstill. Written to aAnim.y. */
  steer: number;
  /** Vehicle Completion: car body variant (0 sedan, 1 pickup, 2 SUV,
   *  3 microvan; 0 for other kinds), from the spawn-index hash. */
  variant: number;
  /** Vehicle Completion: kerb-parking cycle state — 0 cruising,
   *  1 pulling over, 2 parked at the kerb, 3 rejoining traffic.
   *  Realism Completion: 4 reversing into the spot (the car overshoots
   *  by ~4 m in state 1, then backs in at walking pace). */
  parkState: 0 | 1 | 2 | 3 | 4;
  /** Time in the current park state (s); in state 2, time left parked. */
  parkT: number;
  /** Path distance to stop at while pulling over (overshoot point). */
  parkStopD: number;
  /** Realism Completion: final kerb spot (path distance) the car
   *  reverses back to in state 4. */
  parkSpotD: number;
  /** Traffic clock time at which this vehicle next considers parking. */
  nextParkAt: number;
  /** Whether this vehicle ever kerb-parks (hash subset of cars). */
  parkCapable: boolean;
  /** Current turn-indicator side: +1 left, -1 right, 0 off. The blink
   *  phase is applied when writing aAnim.z. */
  ind: number;
  /** Completion Round 3: kerb-side door openness 0..1 (eased); written
   *  to aAnim.x as a hinge angle for cars. 0 for other kinds. */
  door: number;
  /** Realism Round 11: brake-light hold timer (s) — set while braking
   *  hard, held while the car waits in traffic, decays once rolling. */
  brakeHold: number;
  /** ROUND 121: queued-driver horn state — seconds held up behind a
   *  stopped leader (or yielding to the player) and cooldown left
   *  before this driver may tap again. */
  hornWait: number;
  hornCool: number;
  /** ROUND 123: seconds until the next reversing beep. */
  beepT: number;
  /** ROUND 132: air-brake hiss cooldown (bus/truck). */
  hissCool: number;
  /** ROUND 141: bicycle bell cooldown (bicycle only). */
  bellCool: number;
  /** OVERHAUL PHASE 3: claimed by the player (entry/takeover) —
   *  the instanced copy fades out and never rejoins traffic; the
   *  detailed player model becomes this vehicle in the world. */
  claimed?: boolean;
  /** OVERHAUL PHASE 5 (§18): bus/tempu stop cycle — 0 cruising,
   *  1 rolling to a stop line, 2 dwelling while passengers board/
   *  alight. `passengers` holds aboard walker indices (they ride
   *  hidden inside and alight at a later stop — never vanish). */
  stopState: 0 | 1 | 2;
  stopD: number;
  stopT: number;
  nextStopAfter: number;
  passengers: number[];
  /** OVERHAUL PHASE 6 (§12): light damage state 0..1 from player
   *  collisions — paint darkens and the driver slows, carefully. */
  damage?: number;
  /** ROUND 82: walker index of the NPC who owns/drives this
   *  vehicle on a scheduled trip (-1 = ambient traffic). The
   *  owner parks at the kerb near a real place, exits, goes in,
   *  later returns and drives on. Capped (NPC_CAPS.ownerTrips). */
  owner: number;
}

/**
 * CROWD CLOSE-UP: optional drawer for the nearest walkers as rigged bodies
 * (crowdCloseUp.ts, injected by CityScene so this module never imports the
 * GLB character code). A walker it `wants` skips its box instance.
 */
export interface CloseUpCrowd {
  beginFrame(): void;
  consider(id: number, dist: number, archetype: number): void;
  wants(id: number): boolean;
  place(id: number, pos: THREE.Vector3, yaw: number, speed: number, headYaw: number, hScale: number, colour: THREE.Color, dt: number): void;
  endFrame(): void;
}

interface Walker {
  path: number;
  d: number;
  dir: 1 | -1;
  lateral: number;
  speed: number;
  threshold: number;
  color: THREE.Color;
  /** Skin-tone variant (index into WALKER_SKINS). */
  skin: number;
  /** Detail Round 4: carries a backpack (bag geometry variant). */
  bag: boolean;
  /** Height scale (0.92–1.08) and build/width scale (0.9–1.12). */
  hScale: number;
  wScale: number;
  /** Animation Round 1: walk-cycle phase (radians, advanced by distance),
   *  smoothed heading (NaN until placed), and eased current speed (-1 = snap). */
  phase: number;
  yaw: number;
  curSpeed: number;
  /** Animation Round 2: damped head-lead angle (radians) and per-person arm
   *  swing variety factor (0.75–1.25, from the spawn-index hash). */
  headYaw: number;
  armVar: number;
  /** Animation Round 3: avoidance sidestep offset (m, eased), added to the
   *  sidewalk lateral so walkers step around each other instead of passing
   *  through. Clamped so the walker stays on the footpath. */
  latOff: number;
  /** Animation Round 3: crossing state — 0 walking, 1 waiting at the kerb,
   *  2 crossing the road to the opposite footpath. */
  cross: 0 | 1 | 2;
  /** Time left in the kerb-wait state, total time waited, and the junction
   *  key while waiting/crossing (vehicles yield to it). */
  crossT: number;
  waitTotal: number;
  crossKey: string;
  /** Lateral at crossing start/end (opposite footpaths), completed
   *  crossings (hash input for choices), and the crossing progress. */
  crossFrom: number;
  crossTo: number;
  crossings: number;
  /** ROUND 142: current crossing pace (m/s, eased toward
   * crossingPaceFor); drives the hurry glance at packing. */
  crossPace?: number;
  /** Animation Round 3: idle-pause timer (s) and metres walked since the
   *  last pause; pause count feeds the deterministic pause hashes. */
  pauseT: number;
  sincePause: number;
  pauseCount: number;
  /** Animation Round 3: paired companion (index into people, -1 = solo)
   *  and which side of them this walker walks on. */
  mate: number;
  mateSide: 1 | -1;
  /** SMOOTHNESS ROUND: squared distance to the focus last frame (local
   *  coords) and accumulated dt while quarter-rate tiered beyond the
   *  walker draw radius. Crossing walkers always integrate full-rate. */
  distSq?: number;
  pendingDt?: number;
  /** OVERHAUL PHASE 2: Nepali archetype index (NEPALI_CAST), greeting
   * timer, and last packed world position for interaction/collision. */
  archetype: number;
  greetT: number;
  wx: number;
  wz: number;
  /** SMOOTHNESS ROUND: last packed instance (matrix 16 + phase + anim 3),
   *  reused on tiered map-mode frames like the vehicle cache. */
  packedCache?: Float32Array;
  /** OVERHAUL PHASE 5 (§17): living-city state — schedule activity,
   *  real-place destination, dwell/inside timers, visit counter,
   *  greeting memory, vehicle-reaction timer, and the vehicle index
   *  while riding a bus/tempu (-1 = on foot). */
  activity: NpcActivity;
  destName: string | null;
  destX: number;
  destZ: number;
  dwellT: number;
  insideT: number;
  visit: number;
  greetCount: number;
  lastGreetAt: number;
  reactT: number;
  aboard: number;
  /** OVERHAUL PHASE 6 (§12): safe-fall timer after a near-miss —
   *  the walker goes down, then gets up unhurt; flee timer after
   *  danger (fire/explosion) — hurry away from the spot. People
   *  are never injured in this world. */
  fallT: number;
  fleeT: number;
  /** ROUND 82: job + day-plan state, own-vehicle link, shelter /
   *  event routing, door-use pause, gather-watch and stuck timers. */
  job: NpcJob;
  npcState: NpcState;
  ownerVehicle: number;
  doorT: number;
  sheltered: boolean;
  watchT: number;
  stuckT: number;
  awayT: number;
}

/** Skin tones across the local range; walkers are split across one mesh per tone. */
const WALKER_SKINS = ['#b07a52', '#8a5a3b'];

/** Kinds whose rider/driver head is bare skin (moto riders wear helmets): split per skin tone. */
const SKIN_KINDS = new Set<VehicleKind>(['bicycle', 'tempu']);
/** Instanced-mesh key: skin tone for SKIN_KINDS, body variant for cars
 *  (Vehicle Completion), 0 otherwise. */
const bodyKeyOf = (kind: VehicleKind, skin: number, variant = 0) => (SKIN_KINDS.has(kind) ? `${kind}:${skin}` : `${kind}:${variant}`);

/**
 * SMOOTHNESS ROUND: upload only the packed front of an instanced buffer.
 * Instances are packed at the front and `count` bounds the draw, so the
 * tail of each buffer is never read by the GPU — re-uploading the whole
 * capacity every frame (the old `needsUpdate = true`) wasted bandwidth
 * proportional to capacity, not to what is on screen.
 */
export function markPackedUpdate(attr: THREE.BufferAttribute, packedFloats: number): void {
  attr.clearUpdateRanges();
  if (packedFloats > 0) {
    attr.addUpdateRange(0, packedFloats);
    attr.needsUpdate = true;
  }
}

/** SMOOTHNESS ROUND: integration tier for a focus distance. Pure + tested. */
export function tierForDistance(dist: number, farR: number, quarterR: number): 1 | 2 | 4 {
  return dist > quarterR ? 4 : dist > farR ? 2 : 1;
}

/**
 * SMOOTHNESS ROUND: vehicle/walker base geometries are identical for
 * every Traffic instance, but rebuilding them (detailed merged geometry
 * per kind/variant/tone) was part of the ~270 ms Traffic construction
 * slice on every world rebuild. Cache the base once per page and clone
 * per instance — the clone carries the per-instance aPhase/aAnim/aWheel
 * attributes, so instances never share mutable attribute state.
 */
const geometryCache = new Map<string, THREE.BufferGeometry>();
function cachedGeometry(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let base = geometryCache.get(key);
  if (!base) { base = build(); geometryCache.set(key, base); }
  return base.clone();
}

/** Every base geometry the Traffic constructor clones, under the same keys. */
function trafficGeometryRecipes(): [string, () => THREE.BufferGeometry][] {
  const out: [string, () => THREE.BufferGeometry][] = [];
  for (const kind of VEHICLE_KINDS) {
    const tones = SKIN_KINDS.has(kind) ? [0, 1] : [0];
    const variants = kind === 'car' ? [0, 1, 2, 3] : [0];
    for (const tone of tones) {
      for (const variant of variants) out.push([`veh:${kind}:${tone}:${variant}`, () => kind === 'car' ? carVariantGeometry(variant) : vehicleGeometry(kind, WALKER_SKINS[tone])]);
      if (LOD_SPLIT_KINDS.has(kind)) out.push([`vehfar:${kind}:${tone}`, () => vehicleGeometryFar(kind, WALKER_SKINS[tone])]);
    }
  }
  for (const skin of WALKER_SKINS) for (const bag of [false, true]) {
    out.push([`walker:${skin}:${bag ? 1 : 0}`, () => walkerGeometry(skin, bag)]);
    out.push([`walkerfar:${skin}:${bag ? 1 : 0}`, () => walkerGeometryFar(skin, bag)]);
  }
  return out;
}

/**
 * Builds the cached base geometries ahead of the first Traffic, one at a
 * time while `more()` allows. The scene calls it while the city worker
 * runs (the main thread is idle then), so the Traffic construction slice
 * only clones instead of generating ~30 meshes cold. Returns true once
 * every base is cached.
 */
export function warmTrafficGeometry(more: () => boolean = () => true): boolean {
  for (const [key, build] of trafficGeometryRecipes()) {
    if (geometryCache.has(key)) continue;
    if (!more()) return false;
    geometryCache.set(key, build());
  }
  return true;
}

/** Number of cached base geometries (tests). */
export function trafficGeometryCacheSize(): number { return geometryCache.size; }

/** Length (m) of each kind, for headlights and spacing. */
const LENGTH: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
const MAX_LENGTH = Math.max(...Object.values(LENGTH));
const byFrameStartD = (a: Vehicle, b: Vehicle) => a.bd0! - b.bd0!;
const WIDTH: Record<VehicleKind, number> = { moto: .46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: .42, tempu: 1.35 };
const PACE: Record<VehicleKind, number> = { moto: 1, car: 1.05, bus: 0.75, truck: 0.8, bicycle: 0.45, tempu: 0.7 };

/** Animation Round 1 per-kind motion limits: acceleration and braking (m/s²),
 *  and the heading turn-rate limit (rad/s). Heavy kinds change speed and
 *  direction slowly; two-wheelers are nimble. */
const ACCEL: Record<VehicleKind, number> = { moto: 3.2, car: 2.6, bus: 1.4, truck: 1.5, bicycle: 1.2, tempu: 2.0 };
const BRAKE: Record<VehicleKind, number> = { moto: 4.5, car: 4.0, bus: 2.8, truck: 3.0, bicycle: 2.5, tempu: 3.5 };
const TURN_RATE: Record<VehicleKind, number> = { moto: 2.6, car: 1.6, bus: 1.0, truck: 1.1, bicycle: 2.4, tempu: 1.8 };

/** Box with its base at y0, centred on x/z, with one vertex colour; no bottom face (never seen). */
function box(w: number, h: number, l: number, y0: number, z = 0, shade = 1, openTop = false): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l).translate(0, y0 + h / 2, z).toNonIndexed();
  // BoxGeometry faces: +x, -x, +y, -y, +z, -z (6 vertices each once non-indexed); drop -y.
  // REALISM ROUND 6 (Part A): openTop also drops the +y face for boxes whose
  // top is sealed inside another body box (underbody slabs) — never visible.
  const pos = g.getAttribute('position').array as Float32Array;
  const nor = g.getAttribute('normal').array as Float32Array;
  const keep = openTop
    ? (a: Float32Array) => new Float32Array([...a.slice(0, 12 * 3), ...a.slice(24 * 3)])
    : (a: Float32Array) => new Float32Array([...a.slice(0, 18 * 3), ...a.slice(24 * 3)]);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(keep(pos), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(keep(nor), 3));
  // Road dust: vertices near the base are darkened so bodies look used, not showroom-new.
  const kept = out.getAttribute('position');
  const col = new Float32Array(kept.count * 3);
  for (let i = 0; i < kept.count; i++) {
    const t = Math.min(1, Math.max(0, (kept.getY(i) - y0) / Math.max(h * 0.6, 0.01)));
    const s = shade * (0.8 + 0.2 * t);
    col.set([s, s, s], i * 3);
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count).fill(1), 1));
  // Animation Round 1: per-vertex limb tag for the shader-driven limb swing
  // (0 = static body; walker/bicycle parts are re-tagged before merging).
  out.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count).fill(0), 1));
  // Animation Round 2: per-vertex rotation pivot for the limb shader
  // (y, z) for YZ-plane swings and wheel spin; (x, z) for the head yaw.
  // Riding in the geometry keeps one shader config valid for every kind
  // and both the colour and real-mode materials.
  out.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
  // Vehicle Round 1: wheel-centre x for the front-wheel steering yaw
  // (0 on body parts; wheel() fills its centre x).
  out.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(out.getAttribute('position').count), 1));
  return out;
}

/** Animation Round 1: mark every vertex of a part as belonging to a limb the
 *  vertex shader swings (see applyLimbMotion). Geometry is unchanged — same
 *  triangles, one extra float attribute. Animation Round 2 adds the
 *  rotation pivot (py, pz) the part swings/spins around. */
function tagLimb(g: THREE.BufferGeometry, tag: number, py = 0, pz = 0): THREE.BufferGeometry {
  (g.getAttribute('limb').array as Float32Array).fill(tag);
  const piv = g.getAttribute('pivot').array as Float32Array;
  for (let i = 0; i < piv.length; i += 2) { piv[i] = py; piv[i + 1] = pz; }
  return g;
}

/**
 * Animation Round 2: a real wheel — short 8-segment cylinder with its axle
 * along X, tagged for the vertex shader to spin around the axle pivot by
 * the per-instance `aWheel` angle (advanced by distance / radius, so the
 * tyre rolls without slipping). Vertex colours alternate segment shades
 * and lighten the hub so the rotation reads at street distance. Merged
 * into the vehicle body: zero extra draw calls.
 *
 * Vehicle Round 1: built as tread band + cap(s) instead of a closed
 * cylinder. Side wheels (|x| > 0) keep only the OUTER cap (24 tris): the
 * inner cap faces the dark underbody and is never seen, and the 8 tris
 * saved per side wheel fund the mirrors/bumpers this round adds.
 * Centre-line wheels (moto/bicycle/tempu front) keep both caps (32 tris)
 * — both faces are visible. The fragment detail shader draws the rim,
 * spokes, sidewall ring and tread grooves on top of these base colours.
 *
 * REALISM ROUND 7 (Part A): `capSeg` decouples the flat cap's segment
 * count from the tread band's. Car/bus/truck keep the 8-segment band
 * (close-up sidewall quality, Quality R2 precedent) but drop the cap to
 * 6 segments (side wheel 24→22 tris): the Completion R3 fragment
 * circle-clip keeps the cap perfectly round regardless of segment
 * count, so nothing visible changes. Moto/bicycle/tempu already pass
 * seg 6 (capSeg defaults to seg) and are untouched.
 */
function wheel(r: number, w: number, x: number, y: number, z: number, tag: number, seg = 8, capSeg = seg, dish = false): THREE.BufferGeometry {
  const band = new THREE.CylinderGeometry(r, r, w, seg, 1, true).rotateZ(Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [band];
  // REALISM ROUND 90: dished cap — sidewall step in from the tread
  // shoulder to a recessed rim face with a raised hub, real depth
  // instead of one flat disc (the shader still paints spokes/rim/
  // sidewall rings on it; onCap x-gate still passes at the recess).
  // Ring radii stay <= r so the circle-clip never eats the shoulder.
  if (dish) {
    const capDish = (side: 1 | -1) => {
      const rings: [number, number][] = [
        [r * 1.055, w / 2], [r * 0.62, w / 2 - 0.032],
      ];
      const cp: number[] = [], cn: number[] = [];
      const pt = (rad: number, xo: number, a: number): [number, number, number] =>
        [side * xo, Math.cos(a) * rad, Math.sin(a) * rad];
      const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
        const t = side > 0 ? [a, b, c] : [a, c, b];
        for (const v of t) cp.push(...v);
        const u = new THREE.Vector3().subVectors(new THREE.Vector3(...t[1]), new THREE.Vector3(...t[0]));
        const v2 = new THREE.Vector3().subVectors(new THREE.Vector3(...t[2]), new THREE.Vector3(...t[0]));
        const n = new THREE.Vector3().crossVectors(u, v2).normalize();
        for (let i = 0; i < 3; i++) cn.push(n.x, n.y, n.z);
      };
      for (let i = 0; i < capSeg; i++) {
        const a0 = ((i + 0.5) / capSeg) * Math.PI * 2, a1 = ((i + 1.5) / capSeg) * Math.PI * 2; // flat-down: scaled ring never dips below road
        for (let k = 0; k + 1 < rings.length; k++) {
          const [r0, x0] = rings[k], [r1, x1] = rings[k + 1];
          tri(pt(r0, x0, a0), pt(r0, x0, a1), pt(r1, x1, a1));
          tri(pt(r0, x0, a0), pt(r1, x1, a1), pt(r1, x1, a0));
        }
        tri(pt(rings[1][0], rings[1][1], a0), pt(rings[1][0], rings[1][1], a1), [side * (w / 2 - 0.014), 0, 0]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cp), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cn), 3));
      return g;
    };
    if (x >= 0) parts.push(capDish(1));
    if (x <= 0) parts.push(capDish(-1));
    const g = mergeGeometries(parts.map((p2) => { const n = p2.index ? p2.toNonIndexed() : p2; n.deleteAttribute('uv'); return n; }))!;
    if ((seg / 2) % 2 === 1) g.rotateX(-Math.PI / seg);
    g.translate(x, y, z);
    return finishWheel(g, r, x, y, z, tag);
  }
  // Completion Round 3: caps are scaled by 1/cos(π/capSeg) so their flats
  // sit ON the true circle; the detail fragment shader then discards
  // cap fragments beyond r, clipping the polygon outline to a perfect
  // circle — wheels read round at close zoom for 0 extra triangles
  // (the band keeps smooth radial normals; its chord flats read as
  // sidewall bulge behind the clipped cap edge).
  // Flat-down contact: the cap's NET rotation (pre-rotation + the merged
  // half-segment rotation below, which stays keyed to the BAND seg) must
  // leave a FLAT facing down so the scaled flat lands exactly at y=0.
  // A capSeg ≡ 0 (mod 4) cap starts vertex-down and needs +π/capSeg;
  // a capSeg ≡ 2 (mod 4) cap (6/10/14) already starts flat-down and
  // needs net 0 — so the pre-rotation compensates whatever the merged
  // band rotation will add. (R7: seg 8 + capSeg 6 → pre-rotation 0;
  // a naive π/capSeg would put a vertex 0.15·r BELOW the road.)
  const bandRot = (seg / 2) % 2 === 1 ? -Math.PI / seg : 0;
  const capPreRot = ((capSeg / 2) % 2 === 1 ? 0 : Math.PI / capSeg) - bandRot;
  const capScale = 1 / Math.cos(Math.PI / capSeg);
  const cap = (side: 1 | -1) => new THREE.CircleGeometry(r, capSeg).rotateY(side * Math.PI / 2).rotateX(capPreRot).scale(1, capScale, capScale).translate(side * w / 2, 0, 0);
  if (x >= 0) parts.push(cap(1));
  if (x <= 0) parts.push(cap(-1));
  const g = mergeGeometries(parts.map((p) => { const n = (p.index ? p.toNonIndexed() : p); n.deleteAttribute('uv'); return n; }))!;
  // Vehicle Completion: with 6 (or 10, 14…) band segments no vertex lands
  // at the bottom of the tyre — rotate half a segment so one does,
  // keeping the contact patch on the ground (y=0) at every segment count.
  if (bandRot !== 0) g.rotateX(bandRot);
  g.translate(x, y, z);
  return finishWheel(g, r, x, y, z, tag);
}

/** R90: shared wheel vertex-colour/attribute finish (flat + dish). */
function finishWheel(g: THREE.BufferGeometry, r: number, x: number, y: number, z: number, tag: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const tyre = new THREE.Color(TYRE);
  const hub = new THREE.Color('#6a6f76');
  for (let i = 0; i < pos.count; i++) {
    const dy = pos.getY(i) - y, dz = pos.getZ(i) - z;
    const rad = Math.hypot(dy, dz);
    if (rad < r * 0.2) {
      col.set([hub.r, hub.g, hub.b], i * 3);
    } else {
      // Alternate segment shades: a spinning wheel shows moving segments.
      const sector = Math.floor(((Math.atan2(dz, dy) + Math.PI) / (Math.PI / 4)) % 2);
      const s = sector === 0 ? 0.8 : 1.25;
      col.set([tyre.r * s, tyre.g * s, tyre.b * s], i * 3);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(pos.count).fill(tag), 1));
  const piv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { piv[i * 2] = y; piv[i * 2 + 1] = z; }
  g.setAttribute('pivot', new THREE.BufferAttribute(piv, 2));
  // Vehicle Round 1: wheel-centre x so the shader can yaw front wheels
  // around their own vertical axis (steering).
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(pos.count).fill(x), 1));
  return g;
}

/**
 * Vehicle Round 1: a flat plate quad (2 tris instead of a 10-tri box) with
 * the same attribute set as box(), facing +z (or −z when `rear`). Used for
 * blank number plates and the bus destination board — no text invented.
 */
function plate(w: number, h: number, y0: number, z: number, hex: string, rear = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h).rotateY(rear ? Math.PI : 0).translate(0, y0 + h / 2, z).toNonIndexed();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

/**
 * Vehicle Round 2: two crossed vertical quads (4 tris) with the full
 * attribute set — reads as a thin fin/post from every angle at a third
 * of a box's cost. Base sits at y=0, centred on x/z=0; translate after.
 * `hex` null = instance-coloured (tint 1, e.g. a body-colour shark-fin
 * antenna); a hex keeps its own colour (tint 0, e.g. canopy posts).
 */
function fin(w: number, h: number, hex: string | null): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const b = new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2).translate(0, h / 2, 0);
  const g = mergeGeometries([a, b].map((p) => { const n = (p.index ? p.toNonIndexed() : p); n.deleteAttribute('uv'); return n; }))!;
  const c = hex ? new THREE.Color(hex) : new THREE.Color(1, 1, 1);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(hex ? 0 : 1), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

/**
 * Completion Round 3: a kerb-side front door panel (2 tris) for cars,
 * hinged at its front edge (limb tag 7; the vertex shader yaws it open
 * around the hinge by aAnim.x while the car is kerb-parked). Faces +x
 * (the kerb side when driving on the left; Nepal is RHD so this is the
 * passenger door). Sits 12 mm proud of the body side so it never
 * z-fights when closed; body-coloured (tint 1) so the detail shader
 * paints it like the panel it covers.
 */
function doorPanel(halfW: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(z1 - z0, y1 - y0).rotateY(Math.PI / 2).translate(halfW + 0.012, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3).fill(0.96);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
  return tagLimb(g, 7, halfW + 0.012, z1);
}

/** Wheel radius per kind (m) — wheel angle advances by distance / radius. */
export const WHEEL_R: Record<VehicleKind, number> = { moto: 0.32, car: 0.33, bus: 0.48, truck: 0.5, bicycle: 0.34, tempu: 0.26 };

/**
 * Vehicle Completion: real interior geometry (seats, dashboard, steering
 * wheel, rearview mirror) merged into the vehicle bodies. It shows
 * through the glass at close range via the detail shader's see-through
 * pane (applyVehicleDetail); at distance the R2 silhouettes remain the
 * fallback. Colours are warm-neutral darks (tint=0) chosen so the glass
 * detector (blue-dominant, r<0.03 in linear space) never mistakes them
 * for glass: '#2e2a26' has b<r, unlike the blue glass '#10141c'.
 */
const SEAT = '#2e2a26', DASHC = '#26221e', STEERW = '#1e1c1a', MIRRORC = '#201d1a';
/** A seat back (10 tris) centred on x, base at y0. */
function seatBack(w: number, h: number, y0: number, z: number, x = 0): THREE.BufferGeometry {
  return fixed(w, h, 0.12, y0, z, SEAT).translate(x, 0, 0);
}
/** A dashboard slab (10 tris) across the cabin front. */
function dashBox(w: number, y0: number, z: number): THREE.BufferGeometry {
  return fixed(w, 0.18, 0.35, y0, z, DASHC);
}
/** A steering wheel as tilted crossed quads (4 tris) at the RHD driver seat. */
function steeringWheel(x: number, y: number, z: number): THREE.BufferGeometry {
  return fin(0.36, 0.36, STEERW).rotateX(-0.5).translate(x, y, z);
}



/** Like box(), but keeps its own colour (glass, tyres, skin, helmets) instead of the instance colour. */
function fixed(w: number, h: number, l: number, y0: number, z: number, hex: string, openTop = false): THREE.BufferGeometry {
  const g = box(w, h, l, y0, z, 1, openTop);
  const c = new THREE.Color(hex);
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, c.r, c.g, c.b);
  (g.getAttribute('tint').array as Float32Array).fill(0);
  return g;
}

/** Like box(), but tint=2: the dark desaturated derivative of the instance
 *  colour (trousers under a coloured shirt — Detail Round 4). Vertex colour
 *  keeps box()'s dust gradient, so the result is tintCol × dust. */
function trousersBox(w: number, h: number, l: number, y0: number, z = 0, openTop = false): THREE.BufferGeometry {
  const g = box(w, h, l, y0, z, 1, openTop);
  (g.getAttribute('tint').array as Float32Array).fill(2);
  return g;
}

/** REALISM ROUND 6: finish a hand-built part with the attribute set every
 * merged vehicle/walker part carries (flat fixed colour, tint 0, limb 0,
 * zero pivots) so mergeGeometries accepts it beside box()/wheel() parts. */
function finishPart(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

/** REALISM ROUND 6: flat contact-shadow quad merged under every moving
 * vehicle (2 tris). Moving vehicles cast no shadow-map shadow (the map is
 * rendered on demand), so without this they float on bright roads. The
 * quad sits 5 cm over the road plane; applyVehicleDetail clips it to a
 * soft ellipse (detected by its up-facing normal below wheel height) and
 * darkens the centre. Half-extents match the detail-shader constants. */
function contactQuad(hw: number, hl: number): THREE.BufferGeometry {
  const y = 0.05;
  const pos = new Float32Array([
    -hw, y, -hl, -hw, y, hl, hw, y, hl,
    -hw, y, -hl, hw, y, hl, hw, y, -hl,
  ]);
  const nor = new Float32Array(18);
  for (let i = 0; i < 6; i++) nor.set([0, 1, 0], i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return finishPart(g, '#23201c');
}

/** REALISM ROUND 6: pedestrian contact shadow under the feet (walkers
 * cast no shadow-map shadow either). People Realism Round: the 4-tri
 * fan became a 2-tri diamond quad — a 4-segment fan IS a diamond, so
 * the silhouette is unchanged at half the triangles. */
function contactDisc(r: number): THREE.BufferGeometry {
  const y = 0.04;
  const pos = new Float32Array([
    0, y, -r, -r, y, 0, r, y, 0,
    0, y, -r, r, y, 0, 0, y, r,
  ]);
  const nor = new Float32Array(18);
  for (let i = 0; i < 6; i++) nor.set([0, 1, 0], i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return finishPart(g, '#23201c');
}

/**
 * REALISM ROUND 90 — vehicle GEOMETRY uplift. R85 QC: bodies were
 * stacked boxes under shader detail (sedan 202 tris, bus 212, moto
 * 108) and read toy/plastic at close zoom. Bodies are now LOFTED:
 * a chamfered cross-section swept through profile stations, so the
 * nose drops and tapers, the tail tucks, shoulders roll into the
 * roof/glasshouse (tumblehome), sills tuck under, and the lower
 * edge rises over each axle — a real wheel-arch opening in the
 * silhouette with the dark underbody as the wheel well, instead of
 * only a painted recess. Smooth (averaged) normals along the loft
 * make panels read pressed/curved; end caps stay flat so the
 * detail shader's lamp/grille/glass painting (vn.z / |vn.x| gates)
 * keeps landing exactly where it did. Dimensions, wheel positions,
 * glass bands and door apertures are unchanged from the box models
 * (shader constants in VEHICLE_DETAIL stay valid); instance colour
 * (tint 1), fixed colour (tint 0), limb/pivot attributes and the
 * seeded R85 variation are preserved. Procedural in-code geometry
 * (no glTF): the merged instanced attribute set (tint/limb/pivot/
 * pivotX) has no glTF equivalent without a loader rewrite, and one
 * pooled geometry per kind/variant keeps 1 draw call each — the
 * far LOD is the existing cull radius + shader micro fade.
 *
 * Station: [z, halfW, yBottom, yTop, topHalfW?, botHalfW?], z
 * ascending (rear -> front, forward is +z). Cross-section (6 pts):
 * (-bot,y0) (-hw,mid) (-top,y1) (top,y1) (hw,mid) (bot,y0) with
 * mid at 55% height — the character crease line. Bottom face is
 * omitted (never seen; underbody slab closes the underside).
 */
export type LoftStation = [number, number, number, number, number?, number?];
export function loftBody(stations: LoftStation[], hex: string | null, shade = 1): THREE.BufferGeometry {
  const ring = (s: LoftStation): [number, number][] => {
    const [, hw, y0, y1, top = hw * 0.86, bot = hw * 0.88] = s;
    const mid = y0 + (y1 - y0) * 0.55;
    return [[-bot, y0], [-hw, mid], [-top, y1], [top, y1], [hw, mid], [bot, y0]];
  };
  const rings = stations.map(ring);
  const pos: number[] = [];
  const idx: number[] = [];
  stations.forEach((s, i) => { for (const [x, y] of rings[i]) pos.push(x, y, s[0]); });
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j < 5; j++) {
      const a = i * 6 + j, b = (i + 1) * 6 + j;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  side.setIndex(idx);
  side.computeVertexNormals(); // smooth along the loft = curved panels
  const parts: THREE.BufferGeometry[] = [(side.index ? side.toNonIndexed() : side)];
  // Flat end caps (duplicated rim verts, flat normal) so lamp/glass
  // shader painting on the front/rear faces is unchanged.
  const cap = (i: number, front: boolean) => {
    const s = stations[i];
    const cy = (s[2] + s[3]) / 2;
    const cp: number[] = [], cn: number[] = [];
    for (let j = 0; j < 6; j++) {
      const p = rings[i][j], q = rings[i][(j + 1) % 6];
      const tri: [number, number][] = front ? [[0, cy], p, q] : [[0, cy], q, p];
      for (const [x, y] of tri) { cp.push(x, y, s[0]); cn.push(0, 0, front ? 1 : -1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cp), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(cn), 3));
    return g;
  };
  parts.push(cap(0, false), cap(stations.length - 1, true));
  const g = mergeGeometries(parts)!;
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = hex ? new THREE.Color(hex) : null;
  const yLo = Math.min(...stations.map((s) => s[2]));
  const yHi = Math.max(...stations.map((s) => s[3]));
  for (let i = 0; i < p.count; i++) {
    if (c) col.set([c.r, c.g, c.b], i * 3);
    else {
      // Road-dust gradient low on the body, as box() had.
      const t = Math.min(1, Math.max(0, (p.getY(i) - yLo) / Math.max((yHi - yLo) * 0.6, 0.01)));
      const s = shade * (0.8 + 0.2 * t);
      col.set([s, s, s], i * 3);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(p.count).fill(hex ? 0 : 1), 1));
  g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  return g;
}

/** R90: lower-body stations with real arch openings over both axles,
 *  dropped/tapered nose, tucked tail. `belt` is the sill/glass base
 *  height the shader constants assume; nose/tail tops sit below it. */
export function bodyStations(o: {
  len: number; hw: number; y0: number; belt: number; noseY: number; tailY: number;
  wheelF: number; wheelR: number; archR: number; archTop: number;
}): LoftStation[] {
  const { len, hw, y0, belt, noseY, tailY, wheelF, wheelR, archR, archTop } = o;
  const rise = y0 + (archTop - y0) * 0.55;
  const st: LoftStation[] = [
    [-len / 2, hw * 0.93, y0 + 0.06, tailY - 0.05, hw * 0.8, hw * 0.82],
    [-len / 2 + 0.22, hw * 0.99, y0, tailY, hw * 0.88],
    [wheelR - archR, hw, y0, belt, hw * 0.9],
    [wheelR - archR * 0.5, hw, rise, belt, hw * 0.9, hw * 0.97],
    [wheelR, hw, archTop, belt, hw * 0.9, hw * 0.98],
    [wheelR + archR, hw, y0, belt, hw * 0.9],
    [wheelF - archR, hw, y0, belt, hw * 0.9],
    [wheelF, hw, archTop, belt, hw * 0.9, hw * 0.98],
    [wheelF + archR * 0.5, hw, rise, belt, hw * 0.9, hw * 0.97],
    [wheelF + archR, hw, y0, belt, hw * 0.9],
    [len / 2, hw * 0.94, y0 + 0.07, noseY - 0.06, hw * 0.8, hw * 0.84],
  ];
  // Keep z strictly ascending even when an arch meets the nose/tail
  // shoulder (short-wheelbase kinds): nudge duplicates apart.
  for (let i = 1; i < st.length; i++) if (st[i][0] <= st[i - 1][0] + 0.02) st[i][0] = st[i - 1][0] + 0.02;
  return st;
}

/** R90: glasshouse loft — raked windscreen, tumblehome sides,
 *  sloped rear glass. Stations rear-base -> roof-rear -> roof-front
 *  -> windscreen-base; the roof panel loft caps the top. */
export function glasshouse(o: {
  belt: number; roofY: number; hw: number; zRearBase: number; zRoofRear: number;
  zRoofFront: number; zFrontBase: number;
}): THREE.BufferGeometry {
  const { belt, roofY, hw } = o;
  return loftBody([
    [o.zRearBase, hw * 0.97, belt, belt + 0.07, hw * 0.9],
    [o.zRoofRear, hw, belt, roofY, hw * 0.82],
    [o.zRoofFront, hw, belt, roofY, hw * 0.82],
    [o.zFrontBase, hw * 0.97, belt, belt + 0.07, hw * 0.9],
  ], GLASS);
}

/** R90: roof panel loft (paint) with rolled edges, sitting over the
 *  glasshouse top; ends taper down toward the screens. */
export function roofPanel(z0: number, z1: number, hw: number, y: number): THREE.BufferGeometry {
  return loftBody([
    [z0, hw * 0.94, y - 0.05, y + 0.015, hw * 0.8],
    [(z0 + z1) / 2, hw, y - 0.02, y + 0.05, hw * 0.84],
    [z1, hw * 0.94, y - 0.05, y + 0.015, hw * 0.8],
  ], null);
}

/** R90: centred beam/box with the merged-attribute set, for pillars,
 *  mirror housings, lamp housings, handles. Caller rotates/translates.
 *  hex null = body paint (tint 1, shader lamp paint lands on it). */
export function beam(w: number, h: number, l: number, hex: string | null, shade = 1): THREE.BufferGeometry {
  const g = hex ? fixed(w, h, l, -h / 2, 0, hex) : box(w, h, l, -h / 2, 0, shade);
  return g;
}

/** R90: bumper loft — wraps the corners (tapered ends) instead of a
 *  slab box. `front` mirrors it to the rear. */
export function bumper(len: number, hw: number, y0: number, y1: number, front: boolean): THREE.BufferGeometry {
  const zc = front ? len / 2 : -len / 2;
  const s = front ? 1 : -1;
  const st: LoftStation[] = [
    [zc - s * 0.3, hw, y0, y1, hw * 0.92],
    [zc + s * 0.0, hw * 0.95, y0 + 0.04, y1 - 0.05, hw * 0.86, hw * 0.88],
  ];
  if (!front) st.reverse();
  return loftBody(st, '#26282c');
}

/** R90: side door panel plate with real edge depth (proud of the
 *  flank, slightly darker shade) + handle plate. Both flanks. */
export function doorPlates(hw: number, y0: number, y1: number, spans: [number, number][], handleY: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    for (const [z0, z1] of spans) {
      const g = new THREE.PlaneGeometry(z1 - z0 - 0.04, y1 - y0)
        .rotateY(side * Math.PI / 2)
        .translate(side * (hw + 0.007), (y0 + y1) / 2, (z0 + z1) / 2)
        .toNonIndexed();
      g.deleteAttribute('uv');
      const n = g.getAttribute('position').count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.95), 3));
      g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
      g.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
      g.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
      out.push(g);
      // Handle: small dark plate near the trailing top corner.
      const hg = new THREE.PlaneGeometry(0.17, 0.035)
        .rotateY(side * Math.PI / 2)
        .translate(side * (hw + 0.014), handleY, z0 + 0.16)
        .toNonIndexed();
      hg.deleteAttribute('uv');
      const hn = hg.getAttribute('position').count;
      const hc = new THREE.Color('#1e2023');
      const hcol = new Float32Array(hn * 3);
      for (let i = 0; i < hn; i++) hcol.set([hc.r, hc.g, hc.b], i * 3);
      hg.setAttribute('color', new THREE.BufferAttribute(hcol, 3));
      hg.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(hn), 1));
      hg.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(hn), 1));
      hg.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(hn * 2), 2));
      hg.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(hn), 1));
      out.push(hg);
    }
  }
  return out;
}

/** R90: mirror on a stalk — housing box + rear-facing glass plate,
 *  replacing the crossed-quad fin on car/bus/truck. */
export function mirrorUnit(side: number, x: number, y: number, z: number, tall = 0.13): THREE.BufferGeometry[] {
  const housing = beam(0.16, tall, 0.07, '#26282c').translate(side * x, y, z);
  const glassP = plate(0.13, tall - 0.03, y - (tall - 0.03) / 2, z - 0.04, '#9fb4c0', true).translate(side * x, 0, 0);
  return [housing, glassP];
}

/** REALISM ROUND 6: hair colour per skin tone (dark brown / near-black). */
const hairFor = (skin: string): string => (skin === WALKER_SKINS[1] ? '#120d0a' : '#241812');

/** REALISM ROUND 6: hair cap for the procedural heads (8 tris: top, back
 * and two side quads sitting 1 cm proud of the head box, no front face —
 * the forehead stays skin, reading as a hairline). Heads were bare
 * skin-coloured boxes before this round. `topY` is the head box's top. */
function hairCap(w: number, d: number, topY: number, z: number, hex: string): THREE.BufferGeometry {
  const hw = w / 2 + 0.01, hd = d / 2 + 0.01, ty = topY + 0.01;
  const byB = topY - 0.15, byS = topY - 0.13;
  const pos: number[] = [], nor: number[] = [];
  const quad = (
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], e: [number, number, number],
    n: [number, number, number],
  ) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...e);
    for (let i = 0; i < 6; i++) nor.push(...n);
  };
  quad([-hw, ty, z - hd], [-hw, ty, z + hd], [hw, ty, z + hd], [hw, ty, z - hd], [0, 1, 0]); // top
  quad([-hw, ty, z - hd], [hw, ty, z - hd], [hw, byB, z - hd], [-hw, byB, z - hd], [0, 0, -1]); // back
  quad([hw, ty, z - hd], [hw, ty, z + hd], [hw, byS, z + hd], [hw, byS, z - hd], [1, 0, 0]); // +x side
  quad([-hw, ty, z + hd], [-hw, ty, z - hd], [-hw, byS, z - hd], [-hw, byS, z + hd], [-1, 0, 0]); // −x side
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return finishPart(g, hex);
}

/**
 * Pedestrian body (Detail Round 4): trousers (tint=2, varied per person),
 * shirt + arms (tint=1 instance colour), skin-tone head. The bag variant
 * adds a dark backpack box. 60 tris plain / 70 with bag (Animation Round 2:
 * the trousers are two stacked boxes so the shader can hinge a knee at
 * y 0.45 — was one 50/60-tri box in Round 1).
 */
/** ROUND 130: walker umbrella (tag 32) — 8-segment canopy cone +
 * crossed-fin shaft held at the right hand (x 0.28). Merged into
 * near and far walker geometry; the limb shader collapses it
 * inside the torso unless live rain puts it up (umbrellaShareFor),
 * so dry streets carry zero visible umbrellas. Canopy takes the
 * instance colour (tint 1, alternate segment shades) so umbrellas
 * vary person to person like the clothes do. +12 tris/walker. */
function umbrellaPart(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const apex: [number, number, number] = [0.22, 2.04, 0];
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const rim = (a: number): [number, number, number] =>
      [0.22 + Math.cos(a) * 0.52, 1.86, Math.sin(a) * 0.52];
    const tri = [apex, rim(a1), rim(a0)];
    const u = new THREE.Vector3().subVectors(new THREE.Vector3(...tri[1]), new THREE.Vector3(...tri[0]));
    const v = new THREE.Vector3().subVectors(new THREE.Vector3(...tri[2]), new THREE.Vector3(...tri[0]));
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    if (n.y < 0) n.negate();
    const shade = i % 2 === 0 ? 0.82 : 1.08;
    for (const t of tri) { pos.push(...t); nor.push(n.x, n.y, n.z); col.push(shade, shade, shade); }
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  canopy.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  const n = canopy.getAttribute('position').count;
  canopy.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  canopy.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  canopy.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
  canopy.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  canopy.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
  const shaft = fin(0.03, 1.02, '#26282c').translate(0.28, 0.98, 0);
  return tagLimb(mergeGeometries([canopy, shaft])!, 32, 1.05, 0);
}

export function walkerGeometry(skin: string, bag: boolean): THREE.BufferGeometry {
  // Limb tags (Animation Round 1): 3 = trousers (the shader splits the swing
  // by vertex x sign, so the trousers read as two stepping legs),
  // 1/2 = left/right arm (swung opposite the same-side leg).
  // Animation Round 2: pivots ride in the geometry (hip y 0.85, shoulder
  // y 1.44); tag 6 = head, yawed around the neck by the per-instance
  // head-yaw so walkers look into their turns.
  // PEOPLE REALISM ROUND: arms split at the elbow (sleeve tags 1/2 +
  // bare forearm fins tags 10/11 flexed in the shader), a hash-selected
  // ponytail (tag 12), and two sealed faces dropped (head top under the
  // hair cap, upper-trouser top inside the torso) to fund most of it.
  const hair = hairFor(skin);
  const head = fixed(0.24, 0.26, 0.24, 1.47, 0, skin, true);
  {
    // Soft form shading on the head box: crown a touch lighter than
    // the jaw so the face plane reads rounded, not a flat slab.
    const hp = head.getAttribute('position'), hc = head.getAttribute('color');
    for (let i = 0; i < hp.count; i++) {
      const s = 0.93 + 0.12 * ((hp.getY(i) - 1.47) / 0.26);
      hc.setXYZ(i, hc.getX(i) * s, hc.getY(i) * s, hc.getZ(i) * s);
    }
  }
  const parts = [
    tagLimb(trousersBox(0.38, 0.45, 0.24, 0.0, 0), 3, 0.85, 0),
    tagLimb(trousersBox(0.4, 0.4, 0.26, 0.45, 0, true), 3, 0.85, 0),
    box(0.46, 0.6, 0.28, 0.85, 0),
    // Sleeves are crossed fins (tint=1 shirt colour) like the R6 moto
    // rider legs — at 9 cm wide they read as arms from every angle and
    // fund the forearm fins + ponytail inside the bench budget.
    tagLimb(fin(0.09, 0.30, null).translate(-0.28, 1.14, 0), 1, 1.44, 0),
    tagLimb(fin(0.09, 0.30, null).translate(0.28, 1.14, 0), 2, 1.44, 0),
    tagLimb(fin(0.085, 0.26, skin).translate(-0.28, 0.90, 0), 10, 1.44, 0),
    tagLimb(fin(0.085, 0.26, skin).translate(0.28, 0.90, 0), 11, 1.44, 0),
    tagLimb(head, 6, 0, 0),
    // REALISM ROUND 6: hair cap (rides the head-yaw tag) + contact disc.
    tagLimb(hairCap(0.24, 0.24, 1.73, 0, hair), 6, 0, 0),
    tagLimb(fin(0.09, 0.30, hair).rotateX(0.15).translate(0, 1.40, -0.15), 12, 0, 0),
    contactDisc(0.34),
  ];
  // People Realism Round: backpack as a crossed fin (was a 10-tri box).
  // Peak Detailing Round: tagged 13 with a shoulder pivot so the bag
  // counter-sways in the limb shader (geometry unchanged).
  if (bag) parts.push(tagLimb(fin(0.24, 0.42, '#3a3f47').translate(0, 0.95, -0.22), 13, 1.30, -0.22));
  // OVERHAUL PHASE 2: Nepali cast accessory fins (tags 20-31, 4 tris
  // each = +48 tris/walker, documented pin re-baseline 66->114 plain,
  // 70->118 bag). The limb shader collapses each fin unless the
  // per-instance aCast archetype wears it: 20 kurta/skirt flare,
  // 21 Dhaka topi, 22 police cap, 23 shawl drape, 24 vest front,
  // 25 vendor apron, 26 school tie, 27 hood, 28 shopping bag,
  // 29 phone, 30 bun, 31 jersey band. Front is +Z.
  parts.push(
    tagLimb(fin(0.54, 0.58, null).translate(0, 0.36, 0), 20, 0, 0),
    tagLimb(fin(0.25, 0.17, '#9a3b4f').translate(0, 1.69, 0), 21, 0, 0),
    tagLimb(fin(0.27, 0.11, '#142f57').translate(0, 1.71, 0.02), 22, 0, 0),
    tagLimb(fin(0.50, 0.56, '#6d213c').translate(0.03, 0.84, 0.17), 23, 0, 0),
    tagLimb(fin(0.40, 0.56, '#4a4038').translate(0, 0.86, 0.155), 24, 0, 0),
    tagLimb(fin(0.38, 0.62, '#d6cdb8').translate(0, 0.66, 0.16), 25, 0, 0),
    tagLimb(fin(0.075, 0.36, '#1d4e89').translate(0, 1.04, 0.16), 26, 0, 0),
    tagLimb(fin(0.32, 0.30, null).translate(0, 1.34, -0.17), 27, 0, 0),
    tagLimb(fin(0.23, 0.32, '#7c4a2d').translate(0.36, 0.52, 0), 28, 0, 0),
    tagLimb(fin(0.085, 0.16, '#111827').translate(0.31, 0.94, 0.10), 29, 0, 0),
    tagLimb(fin(0.14, 0.14, hair).translate(0, 1.60, -0.15), 30, 0, 0),
    tagLimb(fin(0.50, 0.11, '#f8fafc').translate(0, 1.27, 0), 31, 0, 0),
    umbrellaPart(), // ROUND 130 tag 32, shader-collapsed when dry
  );
  return mergeGeometries(parts)!;
}

/**
 * ROUND 100 far walker (beyond WALKER_NEAR_R camera distance):
 * same limb tags/pivots and cloth shader, fin body instead of
 * boxes, and only the big-silhouette cast fins (kurta flare,
 * Dhaka topi, shawl, hood, bun) — the seven small accessory fins
 * (cap/vest/apron/tie/bag/phone/jersey band, 28 tris, mostly
 * shader-collapsed) are sub-pixel at that range. Head box and
 * hair cap keep the exact near envelope so the face shader and
 * silhouette match; nobody is removed, close-up unchanged.
 */
export function walkerGeometryFar(skin: string, bag: boolean): THREE.BufferGeometry {
  const hair = hairFor(skin);
  const parts = [
    tagLimb(fin(0.38, 0.85, null), 3, 0.85, 0),
    fin(0.46, 0.6, null).translate(0, 0.85, 0),
    tagLimb(fin(0.09, 0.30, null).translate(-0.28, 1.14, 0), 1, 1.44, 0),
    tagLimb(fin(0.09, 0.30, null).translate(0.28, 1.14, 0), 2, 1.44, 0),
    tagLimb(fin(0.085, 0.26, skin).translate(-0.28, 0.90, 0), 10, 1.44, 0),
    tagLimb(fin(0.085, 0.26, skin).translate(0.28, 0.90, 0), 11, 1.44, 0),
    tagLimb(fixed(0.24, 0.26, 0.24, 1.47, 0, skin, true), 6, 0, 0),
    tagLimb(hairCap(0.24, 0.24, 1.73, 0, hair), 6, 0, 0),
    tagLimb(fin(0.09, 0.30, hair).rotateX(0.15).translate(0, 1.40, -0.15), 12, 0, 0),
    contactDisc(0.34),
    tagLimb(fin(0.54, 0.58, null).translate(0, 0.36, 0), 20, 0, 0),
    tagLimb(fin(0.25, 0.17, '#9a3b4f').translate(0, 1.69, 0), 21, 0, 0),
    tagLimb(fin(0.50, 0.56, '#6d213c').translate(0.03, 0.84, 0.17), 23, 0, 0),
    tagLimb(fin(0.32, 0.30, null).translate(0, 1.34, -0.17), 27, 0, 0),
    tagLimb(fin(0.14, 0.14, hair).translate(0, 1.60, -0.15), 30, 0, 0),
    umbrellaPart(), // ROUND 130: canopy silhouette reads at range too
  ];
  // Trousers tint=2 like the near geometry (fin() defaults tint=1
  // for null hex; the legs must take the trousers derivative).
  const legTint = parts[0].getAttribute('tint').array as Float32Array;
  legTint.fill(2);
  if (bag) parts.push(tagLimb(fin(0.24, 0.42, '#3a3f47').translate(0, 0.95, -0.22), 13, 1.30, -0.22));
  return mergeGeometries(parts)!;
}

/**
 * Per-vertex `tint`: 1 takes the instance colour (paint, clothes), 0 keeps the vertex colour,
 * so one instanced mesh per kind can mix painted and fixed-colour parts (#28).
 * Detail Round 4 adds tint=2: a dark, desaturated derivative of the instance
 * colour — trousers under a coloured shirt, passengers in a coloured tempu —
 * so clothing varies per person without a second colour channel. Tint 0/1
 * behaviour is byte-identical to before (clamp + same mix).
 */
export function applyTint(mat: THREE.Material, cloth = false) {
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float tint;${cloth ? '\nvarying vec3 vClothPos;\nvarying float vClothTint;\nvarying float vClothHash;\nvarying float vClothSunFace;\nuniform vec3 uPeopleSunDir;' : ''}`)
      .replace(
        '#include <color_vertex>',
        `${cloth ? 'vClothPos = position;\nvClothTint = tint;\n#ifdef USE_INSTANCING\nvClothHash = fract(sin(float(gl_InstanceID) * 39.7) * 24634.6);\n#else\nvClothHash = 0.3;\n#endif\nvClothSunFace = 0.0;\n#ifdef USE_INSTANCING\n{ vec3 face135 = normalize(mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0)); float sl135 = length(uPeopleSunDir.xz); if (sl135 > 0.001) vClothSunFace = dot(normalize(face135.xz + vec2(0.0001)), uPeopleSunDir.xz / sl135); }\n#endif\n' : ''}vColor = vec4(1.0);
        #ifdef USE_COLOR
          vColor.rgb *= color.rgb;
          // DETAIL ROUND 6: glass tint variety — glass-coloured vertices
          // (dark, blue-dominant; tyres/trim stay neutral) shift smoky /
          // green-blue per instance, so no two windscreens match.
          #ifdef USE_INSTANCING
            if (tint < 0.5 && color.b > color.r * 1.6 && color.r < 0.03) {
              float gHash = fract(sin(float(gl_InstanceID) * 78.233) * 12543.21);
              vColor.rgb *= mix(vec3(0.9, 1.0, 1.05), vec3(1.05, 1.0, 0.85), gHash);
            }
          #endif
          ${cloth ? `// PEOPLE REALISM ROUND: per-instance skin-tone + hair-colour
          // variety for walkers. Skin verts (tint=0, warm mid-brown)
          // take a 5-step tone ramp around the two base tones so the
          // crowd shows a full skin-tone range instead of two clones;
          // hair verts (tint=0, near-black warm, high on the body)
          // shift black->brown with a grey subset (older reads).
          #ifdef USE_INSTANCING
            if (tint < 0.5 && color.r > 0.12 && color.r < 0.6 && color.r > color.g * 1.6 && color.g > color.b * 1.5) {
              float sHash = fract(sin(float(gl_InstanceID) * 17.31) * 31415.9);
              float sMul = 0.74 + floor(sHash * 5.0) * 0.12;
              vColor.rgb *= vec3(sMul, sMul * 0.985, sMul * 0.96);
            } else if (tint < 0.5 && color.r < 0.05 && color.r > color.b && position.y > 1.35) {
              float hHash = fract(sin(float(gl_InstanceID) * 23.77) * 27183.1);
              float hMul = 0.85 + hHash * 1.1;
              vColor.rgb *= vec3(hMul, hMul * 0.95, hMul * 0.88);
              vColor.rgb = mix(vColor.rgb, vec3(0.16, 0.15, 0.14), step(0.92, hHash) * 0.55);
            }
          #endif` : ''}
        #endif
        #ifdef USE_INSTANCING_COLOR
          vec3 tintCol = mix(vec3(1.0), instanceColor.rgb, clamp(tint, 0.0, 1.0));
          // DETAIL ROUND 6: per-instance condition — sun-faded paint /
          // worn cloth on the tint=1 parts (vehicle bodies, shirts):
          // a hash subset desaturates and lifts, the rest vary ±6%.
          if (tint > 0.5 && tint < 1.5) {
            float instHash = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
            float fadeAmt = smoothstep(0.55, 0.95, instHash);
            float fadeGrey = dot(tintCol, vec3(0.333));
            tintCol = mix(tintCol, vec3(fadeGrey) * 1.06, fadeAmt * 0.35);
            tintCol *= 0.94 + 0.12 * instHash;
          }
          if (tint > 1.5) {
            float tintGrey = dot(instanceColor.rgb, vec3(0.333));
            tintCol = mix(instanceColor.rgb, vec3(tintGrey), 0.7) * 0.42;
            // PEOPLE REALISM ROUND: trousers take an independent
            // per-instance hue family (navy / brown / olive / charcoal
            // shifts) so legs are not all the same desaturated
            // derivative of the shirt.
            float tHash = fract(sin(float(gl_InstanceID) * 31.17) * 14142.1);
            vec3 tShift = vec3(1.0);
            if (tHash < 0.25) tShift = vec3(0.78, 0.88, 1.3);
            else if (tHash < 0.5) tShift = vec3(1.25, 0.98, 0.72);
            else if (tHash < 0.75) tShift = vec3(0.88, 1.08, 0.8);
            else tShift = vec3(0.82, 0.84, 0.9);
            tintCol *= tShift;
          }
          vColor.rgb *= tintCol;
        #endif`,
      );
    if (cloth) {
      shader.uniforms.uTime = visualUniforms.uTime; // ROUND 93 walker blink clock
      shader.uniforms.uWet = visualUniforms.uWet; // ROUND 125 cloth soak
      shader.uniforms.uHeatSquint = visualUniforms.uHeatSquint; // ROUND 135
      shader.uniforms.uHeatSweat = visualUniforms.uHeatSweat; // ROUND 135
      shader.uniforms.uPeopleSunDir = visualUniforms.uPeopleSunDir; // ROUND 135
      // QUALITY ROUND 2: clothing pattern breakup (deferred in Detail R6).
      // A per-instance hash subset of shirts (tint=1) gets woven stripes or
      // checks in local space; the pattern fades to plain cloth when its
      // period goes sub-pixel, so distant crowds never sparkle.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vClothPos;\nvarying float vClothTint;\nvarying float vClothHash;\nvarying float vClothSunFace;\nuniform float uTime;\nuniform float uWet;\nuniform float uHeatSquint;\nuniform float uHeatSweat;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (vClothTint > 0.5 && vClothTint < 1.5) {
            float patOn = step(0.45, vClothHash);
            float patKind = step(0.72, vClothHash);
            float stripes = step(0.5, fract(vClothPos.y * 5.0));
            float checks = mod(floor(vClothPos.x * 7.0) + floor(vClothPos.y * 7.0), 2.0);
            float pat = mix(stripes, checks, patKind);
            float patFw = max(fwidth(vClothPos.x), fwidth(vClothPos.y)) * 7.0;
            float patFade = clamp(1.0 - patFw * 1.2, 0.0, 1.0);
            diffuseColor.rgb *= 1.0 - patOn * patFade * 0.16 * pat;
          }
          // REALISM ROUND 3: trousers (tint=2) get a finer, subtler
          // woven check so legs are not flat colour blocks either.
          if (vClothTint > 1.5) {
            float weave = mod(floor(vClothPos.x * 14.0) + floor(vClothPos.y * 14.0), 2.0);
            float wFw = max(fwidth(vClothPos.x), fwidth(vClothPos.y)) * 14.0;
            diffuseColor.rgb *= 1.0 - clamp(1.0 - wFw * 1.2, 0.0, 1.0) * 0.10 * weave;
          }
          // PEOPLE REALISM ROUND: shoe/sandal band at the trouser hem
          // (dark shoe or tan sandal by hash) and shirt hem/collar
          // shadow lines, so garments read as garments at street range.
          if (vClothTint > 1.5 && vClothPos.y < 0.1) {
            float shoeAmt = smoothstep(0.1, 0.06, vClothPos.y);
            vec3 shoeCol = mix(vec3(0.045, 0.035, 0.028), vec3(0.22, 0.15, 0.09), step(0.68, vClothHash));
            diffuseColor.rgb = mix(diffuseColor.rgb, shoeCol, shoeAmt * 0.9);
          }
          if (vClothTint > 0.5 && vClothTint < 1.5) {
            float hem = smoothstep(0.035, 0.0, abs(vClothPos.y - 0.9));
            float collar = smoothstep(0.03, 0.0, abs(vClothPos.y - 1.43));
            diffuseColor.rgb *= 1.0 - hem * 0.12 - collar * 0.08;
          }
          // REALISM ROUND 86: instanced-crowd close-up detail at
          // zero triangles. Face shading on the head front plane
          // (eyes/brows/nose/mouth, distance-faded so the crowd
          // never sparkles), garment folds/placket/pocket on the
          // torso front, trouser creases. Local-space only; the
          // rigged cast carries the full 2 m detail.
          {
            float faceFw = max(fwidth(vClothPos.x), fwidth(vClothPos.y));
            float faceFade = clamp(1.0 - faceFw * 55.0, 0.0, 1.0);
            if (vClothTint < 0.5 && vClothPos.z > 0.105 && vClothPos.y > 1.46 && vClothPos.y < 1.74 && abs(vClothPos.x) < 0.125) {
              // ROUND 109 per-instance face layout: eye spacing/
              // height, mouth width and brow height vary by hash
              // (every walker shared one face layout before).
              float eyeX109 = 0.045 + (fract(vClothHash * 7.13) - 0.5) * 0.008;
              float eyeY109 = 1.605 + (fract(vClothHash * 13.71) - 0.5) * 0.010;
              float mouthW109 = 0.024 * (0.85 + fract(vClothHash * 29.31) * 0.3);
              // ROUND 135 heat squint (squintForPerson mirror):
              // eyelids narrow in bright heat, strongest facing
              // the sun, per-person seeded, never fully shut.
              float squint135 = min(0.85, uHeatSquint * (0.3 + 0.7 * max(vClothSunFace, 0.0)) * (0.7 + 0.55 * fract(vClothHash * 9.31)));
              float lidHalf135 = mix(0.011, 0.0045, squint135);
              float lid135 = 1.0 - smoothstep(lidHalf135, lidHalf135 + 0.004, abs(vClothPos.y - eyeY109));
              float eyeD = length(vec2((abs(vClothPos.x) - eyeX109) * 1.6, vClothPos.y - eyeY109));
              float eye = 1.0 - smoothstep(0.008, 0.016, eyeD);
              // ROUND 93 instanced walkers blink: per-instance
              // period/phase from the cloth hash, eyes close to a
              // lash line for ~0.3 s (riders under helmets and the
              // rigged cast have their own face paths).
              float blinkPeriod = 2.8 + vClothHash * 2.6;
              float blinkLocal = mod(uTime + vClothHash * 23.0, blinkPeriod);
              float blink = smoothstep(0.0, 0.09, blinkLocal) * (1.0 - smoothstep(0.16, 0.32, blinkLocal));
              float lash = (1.0 - smoothstep(0.003, 0.007, abs(vClothPos.y - (eyeY109 - 0.003))))
                * (1.0 - smoothstep(0.016, 0.026, abs(abs(vClothPos.x) - eyeX109)));
              eye = mix(eye, lash * 0.9, blink) * (1.0 - 0.45 * squint135);
              float brow = (1.0 - smoothstep(0.006, 0.013, abs(vClothPos.y - (eyeY109 + 0.047 - 0.008 * squint135))))
                * (1.0 - smoothstep(0.02, 0.032, abs(abs(vClothPos.x) - eyeX109)));
              float nose = (1.0 - smoothstep(0.006, 0.014, abs(vClothPos.x)))
                * step(eyeY109 - 0.08, vClothPos.y) * step(vClothPos.y, eyeY109 - 0.005);
              float mouth = (1.0 - smoothstep(0.004, 0.009, abs(vClothPos.y - (eyeY109 - 0.10))))
                * (1.0 - smoothstep(mouthW109 * 0.58, mouthW109, abs(vClothPos.x)));
              float cheek = (1.0 - smoothstep(0.02, 0.05, length(vec2(abs(vClothPos.x) - (eyeX109 + 0.025), vClothPos.y - (eyeY109 - 0.055)))));
              diffuseColor.rgb *= 1.0 - faceFade * (eye * 0.75 + brow * 0.65 + nose * 0.22 + mouth * 0.45 + cheek * 0.08);
              // ROUND 99 walker eye catchlight + lip tint: eyes
              // were flat dark dots, mouth a dark line only.
              float catchD = length(vec2((abs(vClothPos.x) - (eyeX109 - 0.008)) * 1.6, vClothPos.y - (eyeY109 + 0.008)));
              float catch99 = (1.0 - smoothstep(0.002, 0.006, catchD)) * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.96), faceFade * catch99 * 0.85);
              // ROUND 131 eyes alive: sclera almond, brown iris
              // (per-person shade) and pupil, gaze stepping between
              // held targets (gazeOffsetFor mirror) instead of a
              // flat dark dot staring straight ahead forever.
              {
                float gazeHold = floor((uTime + vClothHash * 37.0) / 2.7);
                float gazeFrac = fract((uTime + vClothHash * 37.0) / 2.7);
                float gk0 = clamp(gazeFrac / 0.045, 0.0, 1.0);
                float gk = gk0 * gk0 * (3.0 - 2.0 * gk0);
                vec2 gazeA = vec2(fract(sin((gazeHold - 1.0) * 12.9898 + vClothHash * 78.233) * 43758.5453) * 2.0 - 1.0,
                                  fract(sin((gazeHold - 1.0) * 26.651 + vClothHash * 39.425) * 28001.8384) * 2.0 - 1.0);
                vec2 gazeB = vec2(fract(sin(gazeHold * 12.9898 + vClothHash * 78.233) * 43758.5453) * 2.0 - 1.0,
                                  fract(sin(gazeHold * 26.651 + vClothHash * 39.425) * 28001.8384) * 2.0 - 1.0);
                vec2 gaze = mix(gazeA, gazeB, gk) * vec2(0.006, 0.003);
                float almond = 1.0 - smoothstep(0.010, 0.016, length(vec2((abs(vClothPos.x) - eyeX109) * 1.15, (vClothPos.y - eyeY109) * 1.9)));
                float irisD = length(vec2((abs(vClothPos.x) - eyeX109 - gaze.x) * 1.35, vClothPos.y - eyeY109 - gaze.y));
                float iris = (1.0 - smoothstep(0.0055, 0.0085, irisD)) * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint));
                float pupil = (1.0 - smoothstep(0.0022, 0.0042, irisD)) * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint));
                vec3 irisCol = mix(vec3(0.10, 0.06, 0.035), vec3(0.23, 0.14, 0.08), fract(vClothHash * 17.77));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.86, 0.82), faceFade * almond * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint)) * 0.85);
                diffuseColor.rgb = mix(diffuseColor.rgb, irisCol, faceFade * iris * 0.95);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015, 0.012, 0.01), faceFade * pupil * 0.97);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.96), faceFade * catch99 * 0.85);
              }
              float lip = (1.0 - smoothstep(0.006, 0.012, abs(vClothPos.y - (eyeY109 - 0.109))))
                * (1.0 - smoothstep(mouthW109 * 0.67, mouthW109 * 1.08, abs(vClothPos.x)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.20, 0.16), faceFade * lip * 0.55);
              // ROUND 135 sweat sheen (sweatSheenFor mirror): a
              // continuous forehead-led sheen in genuine heat,
              // never droplets; eases with the shared uniform
              // (cloud shade / wet / rain / night all zero it).
              if (uHeatSweat > 0.001) {
                float fore135 = smoothstep(eyeY109 + 0.045, eyeY109 + 0.075, vClothPos.y)
                  * (1.0 - smoothstep(eyeY109 + 0.105, eyeY109 + 0.135, vClothPos.y))
                  * (1.0 - smoothstep(0.05, 0.10, abs(vClothPos.x)));
                float sheen135 = min(0.3, uHeatSweat * (0.65 + 0.6 * fract(vClothHash * 5.77)) * (0.3 + 0.7 * fore135) * 0.3);
                float eyeZone135 = 1.0 - smoothstep(0.02, 0.035, abs(vClothPos.y - eyeY109));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.90, 0.80), faceFade * sheen135 * (1.0 - 0.85 * eyeZone135) * 0.35);
              }
            }
            if (vClothTint > 0.5 && vClothTint < 1.5 && vClothPos.z > 0.13 && vClothPos.y > 0.88 && vClothPos.y < 1.45) {
              float folds = 0.5 + 0.5 * sin(vClothPos.x * 46.0 + vClothHash * 19.0);
              float placket = 1.0 - smoothstep(0.004, 0.01, abs(vClothPos.x));
              float pocket = step(abs(vClothPos.x + 0.11), 0.045) * step(abs(vClothPos.y - 1.24), 0.055);
              float pocketEdge = pocket * step(0.04, max(abs(vClothPos.x + 0.11) * 1.22, abs(vClothPos.y - 1.24)));
              diffuseColor.rgb *= 1.0 - faceFade * (folds * 0.07 + placket * 0.22 + pocketEdge * 0.3);
            }
            if (vClothTint > 1.5 && vClothPos.z > 0.11 && vClothPos.y > 0.12 && vClothPos.y < 0.85) {
              float crease = 1.0 - smoothstep(0.003, 0.009, abs(abs(vClothPos.x) - 0.09));
              diffuseColor.rgb *= 1.0 + faceFade * crease * 0.16;
            }
            // ROUND 109 walker hands: the bare forearm fin ended
            // in a featureless skin paddle. Finger separation
            // grooves + knuckle shading in the lower fin band
            // suggest fingers at street range, zero triangles.
            if (vClothTint < 0.5 && abs(vClothPos.x) > 0.20 && vClothPos.y > 0.88 && vClothPos.y < 1.04 && diffuseColor.r > diffuseColor.b * 1.3) {
              float handU = (abs(vClothPos.x) - 0.28) + vClothPos.z;
              float groove = smoothstep(0.35, 0.5, abs(fract(handU * 52.0) - 0.5) * 2.0);
              float fingerBand = smoothstep(1.01, 0.97, vClothPos.y) * smoothstep(0.885, 0.915, vClothPos.y);
              float knuckle = 1.0 - smoothstep(0.004, 0.010, abs(vClothPos.y - 0.995));
              diffuseColor.rgb *= 1.0 - faceFade * (groove * fingerBand * 0.34 + knuckle * 0.18);
            }
          }
          // ROUND 125 rain soak: cloth darkens and saturates
          // top-down as it gets wet (shoulders first, hems last),
          // skin/hair take a smaller damp darkening. uWet is the
          // shared ground wetness, so clothes stay damp after
          // the rain eases instead of drying in a frame.
          if (uWet > 0.001) {
            float soakTop = smoothstep(0.2, 1.5, vClothPos.y);
            if (vClothTint > 0.5) {
              float soak = uWet * (0.35 + 0.65 * soakTop);
              float soakGrey = dot(diffuseColor.rgb, vec3(0.333));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 - soakGrey * 0.25, soak * 0.5);
              diffuseColor.rgb *= 1.0 - 0.38 * soak;
            } else {
              diffuseColor.rgb *= 1.0 - 0.10 * uWet * soakTop;
            }
          }`,
        );
      // PEOPLE REALISM ROUND: wrap lighting for people — direct light
      // wraps 0.35 around the terminator so skin (and cloth) does not
      // read as hard plastic under the sun. Guarded: only when the
      // three lighting chunk matches (Lambert stylised / Physical real).
      const DOTNL = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
      if (shader.fragmentShader.includes(DOTNL)) {
        shader.fragmentShader = shader.fragmentShader.replace(DOTNL, 'float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );');
      }
    }
  };
  mat.customProgramCacheKey = () => 'tinted-' + mat.type + (cloth ? '-cloth-r86-r109-r125-r131-r135' : '');
  return mat;
}

// ---------- Animation Round 1: motion quality ----------

/** Shortest signed angle from `from` to `to`, in (-π, π]. */
export function angleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Move `cur` toward `target` with separate accel/brake limits (m/s²); never overshoots. */
export function approachSpeed(cur: number, target: number, accel: number, brake: number, dt: number): number {
  if (dt <= 0) return cur;
  const limit = (target > cur ? accel : brake) * dt;
  return cur + Math.max(-limit, Math.min(limit, target - cur));
}

/** Rotate `cur` toward `target` at most `maxRate` rad/s (smooth turns, no yaw snaps). */
export function turnToward(cur: number, target: number, maxRate: number, dt: number): number {
  if (dt <= 0) return cur;
  return cur + Math.max(-maxRate * dt, Math.min(maxRate * dt, angleDelta(cur, target)));
}

/** Walk-cycle phase (radians) for a distance travelled: one full cycle (two
 *  steps) per 1.5 m, so feet plant on the ground instead of skating. */
export const WALK_RAD_PER_M = (Math.PI * 2) / 1.5;
export const walkPhaseFor = (dist: number) => dist * WALK_RAD_PER_M;

/** Pedal phase (radians) for a distance travelled: 0.3 crank revolutions per
 *  metre (≈72 rpm at the 4 m/s bicycle cruise). */
export const PEDAL_RAD_PER_M = Math.PI * 2 * 0.3;
export const pedalPhaseFor = (dist: number) => dist * PEDAL_RAD_PER_M;

/**
 * ROUND 109 bicycle pedal state (wires the R102 bicyclePedal
 * helper, previously test-only): riders pedal under power, coast
 * with level cranks when braking or rolling downhill, and pedal
 * harder (bigger leg swing) with speed/grade effort. Before this
 * legs turned at a fixed distance gear ratio in every state —
 * pedalling through braking and downhill alike.
 */
export function bicyclePedalState(speed: number, accel: number, grade: number): {
  pedalling: boolean; effort: number; cadenceRpm: number; amp: number;
} {
  const sp = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const ac = Number.isFinite(accel) ? accel : 0;
  const gr = Number.isFinite(grade) ? Math.max(-0.35, Math.min(0.35, grade)) : 0;
  const pedalling = sp > 0.4 && ac > -0.4 && !(gr < -0.025 && sp > 2.5 && ac < 0.25);
  const bp = bicyclePedal(sp, gr, pedalling);
  return {
    pedalling,
    effort: bp.effort,
    cadenceRpm: bp.cadenceRpm,
    amp: pedalling ? Math.min(1, 0.3 + bp.effort * 0.85) * Math.min(1, sp / 2.5) : 0.1,
  };
}

/** Signed grade (rise/run) of a road path at distance d, dir-aware. */
export function gradeAtPath(path: { heights: number[]; dist: number[] }, d: number, dir: number): number {
  const { heights, dist } = path;
  if (!heights?.length || dist.length < 2 || !Number.isFinite(d)) return 0;
  let lo = 0, hi = dist.length - 1;
  const dd = Math.max(0, Math.min(dist[hi], d));
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (dist[mid] <= dd) lo = mid; else hi = mid; }
  const seg = dist[hi] - dist[lo];
  if (!(seg > 0.01)) return 0;
  const g = ((heights[hi] ?? 0) - (heights[lo] ?? 0)) / seg;
  return Number.isFinite(g) ? Math.max(-0.35, Math.min(0.35, g * (dir < 0 ? -1 : 1))) : 0;
}

/** Body roll for a turn: two-wheelers lean INTO the turn, four-wheelers roll
 *  slightly OUT. Sign: positive yawRate turns the nose toward +X (yaw grows);
 *  leaning the top toward +X is a negative rotation.z, hence the minus. */
export function bankFor(yawRate: number, speed: number, kind: VehicleKind): number {
  const lean = Math.atan2(speed * yawRate, 9.81);
  if (kind === 'moto' || kind === 'bicycle') return THREE.MathUtils.clamp(-lean, -0.5, 0.5);
  return THREE.MathUtils.clamp(lean * 0.22, -0.07, 0.07);
}

/** Body pitch from longitudinal acceleration: nose rises under power, dives
 *  under braking (positive rotation.x pitches the +Z nose down). */
export function pitchFor(accel: number): number {
  return THREE.MathUtils.clamp(-accel * 0.018, -0.05, 0.07);
}

/**
 * Realism Round 11: brake-light hold timer (s) — set to 1.2 s while
 * braking hard, held while the car waits in traffic (stopped,
 * parkState 0), decays once it rolls again. Parked cars (state 2)
 * never hold: their lamps are off.
 */
export function brakeHoldFor(accel: number, speed: number, parkState: number, prevHold: number, dt: number): number {
  if (accel < -0.8) return 1.2;
  if (speed < 0.1 && parkState === 0) return 1.2;
  return Math.max(0, prevHold - dt);
}

/**
 * Realism Round 11: taillight state — white reverse lamp while the
 * car is in reverse gear (parkState 4 reverse-in; the manoeuvre moves
 * via distance, not negative speed, so the state is the signal) or
 * whenever speed does go negative, bright brake lamp while braking
 * hard or held waiting in traffic, dim running lamp otherwise.
 */
export function taillightFor(speed: number, accel: number, brakeHold: number, parkState: number): 'reverse' | 'brake' | 'dim' {
  if (parkState === 4 || speed < -0.05) return 'reverse';
  if (accel < -0.8 || (brakeHold > 0 && speed < 0.5)) return 'brake';
  return 'dim';
}

/** Animation Round 2: wheel angle (radians) for a distance travelled — the
 *  tyre rolls without slipping, so angle = distance / radius. */
export const wheelPhaseFor = (dist: number, radius: number) => dist / radius;

/** Animation Round 2: cruise-speed factor for an upcoming turn of `ang`
 *  radians — vehicles ease off for sharp corners and junctions instead of
 *  carrying full speed into the (already rate-limited) heading change.
 *  Straight ahead = 1, a right-angle corner ≈ 0.4, a hairpin ≈ 0.35. */
export function curvatureFactor(ang: number): number {
  return 1 - 0.65 * THREE.MathUtils.clamp(Math.abs(ang) / (Math.PI / 2), 0, 1);
}

/** Vehicle Round 1: wheelbase (m) per kind — front/rear axle distance in
 *  the models, for the steering geometry below. */
export const WHEELBASE: Record<VehicleKind, number> = { moto: 1.24, car: 2.7, bus: 6.8, truck: 4.6, bicycle: 1.1, tempu: 1.6 };

/**
 * Vehicle Round 1: front-wheel steering angle (radians) for a yaw rate —
 * the bicycle-model relation steer = atan(wheelbase · yawRate / speed).
 * Sign matches the codebase yaw convention: a positive yaw rate (nose
 * turning toward +X, a left turn) gives a positive steer (wheels yaw
 * toward +X). Clamped to a believable ±0.55 rad lock. Speed is floored
 * so a crawling turn still steers instead of dividing by ~0; callers hold
 * the last angle at a standstill (parked wheels stay turned, like real
 * ones).
 */
export function steerFor(yawRate: number, speed: number, kind: VehicleKind): number {
  return THREE.MathUtils.clamp(Math.atan((WHEELBASE[kind] * yawRate) / Math.max(speed, 0.6)), -0.55, 0.55);
}

/**
 * ROUND 136 (MASTER REALISM PROMPT 3 VEHICLES): driver hands on the
 * wheel. Audit: NPC front wheels already steer (Vehicle Round 1,
 * aAnim.y), interiors/seats/dashboard/steering-wheel geometry and
 * driver/passenger silhouettes exist (R2/R113), whole-body bounce,
 * roll and pitch exist — but the windscreen driver was a floating
 * head/shoulders behind a STATIC steering ring: no arms, no hands,
 * and the ring never turned while the road wheels did. This pure
 * mirror gives the cabin wheel angle from the real road-wheel steer
 * (rack ratio per kind: car matches the player car's 2.6, bus/truck
 * slower heavier steering) and the two hand offsets on the rim.
 * Hands start at 9-and-3 and ride the rim as the wheel turns; in
 * vehicle coordinates (+x = vehicle left, driver at -x) a left turn
 * (positive steer) drops the left hand and lifts the right, exactly
 * as seen through the windscreen. Kinds with real rider geometry
 * (moto/bicycle/tempu) have no silhouette driver and return null.
 * Hostile-safe: non-finite steer reads as straight ahead.
 */
const WHEEL_RATIO: Partial<Record<VehicleKind, number>> = { car: 2.6, bus: 3.4, truck: 3.2 };
export const DRIVER_WHEEL_R = 0.165; // rim radius (m), matches the R2 ring
export function driverWheelFor(steer: number, kind: VehicleKind): {
  wheelAngle: number;
  leftHand: [number, number];
  rightHand: [number, number];
} | null {
  const ratio = WHEEL_RATIO[kind];
  if (ratio === undefined) return null;
  const st = Number.isFinite(steer) ? THREE.MathUtils.clamp(steer, -0.55, 0.55) : 0;
  const wheelAngle = st * ratio;
  const c = Math.cos(wheelAngle), sn = Math.sin(wheelAngle);
  // Rim is drawn as an ellipse (y compressed by 1/1.35, R2 ring).
  return {
    wheelAngle,
    leftHand: [DRIVER_WHEEL_R * c, -DRIVER_WHEEL_R * sn / 1.35],
    rightHand: [-DRIVER_WHEEL_R * c, DRIVER_WHEEL_R * sn / 1.35],
  };
}

/**
 * Vehicle Round 1: cruise-speed factor on narrow data roads for large
 * vehicles — a bus or truck on a 5 m lane cannot carry full cruise; it
 * threads through slowly. Other kinds are unaffected (they fit).
 */
export function narrowFactor(kind: VehicleKind, roadWidth: number): number {
  if (kind !== 'bus' && kind !== 'truck') return 1;
  if (roadWidth < 5) return 0.55;
  if (roadWidth < 6.5) return 0.75;
  if (roadWidth < 8) return 0.9;
  return 1;
}

/**
 * Vehicle Round 1: turn slowdown — large vehicles take wider, slower
 * turns (the curvature factor squared), everything else keeps the
 * Animation Round 2 curve.
 */
export function turnSpeedFactor(kind: VehicleKind, ang: number): number {
  const cf = curvatureFactor(ang);
  return kind === 'bus' || kind === 'truck' ? cf * cf : cf;
}

/** Animation Round 2: suspension bounce (metres) as a deterministic function
 *  of distance along the path — every vehicle feels the same bumps at the
 *  same spots; `seed` (slot hash) keeps neighbouring vehicles out of sync.
 *  Amplitude scales with speed and is gone at a standstill. */
const BOUNCE_AMP: Record<VehicleKind, number> = { moto: 0.018, car: 0.012, bus: 0.016, truck: 0.016, bicycle: 0.008, tempu: 0.018 };
export function bounceFor(dist: number, speed: number, kind: VehicleKind, seed: number): number {
  const s = Math.min(1, speed / 6);
  if (s <= 0) return 0;
  return (Math.sin(dist * 2.1 + seed) + 0.6 * Math.sin(dist * 3.7 + seed * 1.7)) * BOUNCE_AMP[kind] * s;
}

/** ROUND 121: queued-driver horn taps. Mahendranagar traffic talks
 *  with the horn — a driver held in a queue (or stopped for the
 *  player standing in the road) gives a short tap after a personal
 *  patience runs out, then waits a long cooldown before tapping
 *  again. Only the player's own horn existed before; NPC queues
 *  were silent. Bicycles never horn (bell, not horn). Patience is
 *  per kind — tempu/moto drivers tap soonest, bus/truck latest —
 *  spread by a per-driver seed, and roughly doubles at night when
 *  drivers keep it down. Pure + hostile-safe. */
const HORN_PATIENCE: Record<VehicleKind, number> = { moto: 5, tempu: 5.5, car: 8, truck: 11, bus: 12, bicycle: Infinity };
export function hornPatienceFor(kind: VehicleKind, seed01: number, night01: number): number {
  const base = HORN_PATIENCE[kind] ?? 8;
  if (!Number.isFinite(base)) return Infinity;
  const seed = Number.isFinite(seed01) ? Math.min(1, Math.max(0, seed01)) : 0.5;
  const night = Number.isFinite(night01) ? Math.min(1, Math.max(0, night01)) : 0;
  return base * (0.7 + 0.9 * seed) * (1 + night);
}
export interface HornState { wait: number; cool: number; tap: boolean }
export function hornTapStep(wait: number, cool: number, heldUp: boolean, dt: number, patience: number, seed01: number): HornState {
  const step = Number.isFinite(dt) ? Math.min(1, Math.max(0, dt)) : 0;
  let w = Number.isFinite(wait) ? Math.max(0, wait) : 0;
  let c = Number.isFinite(cool) ? Math.max(0, cool - step) : 0;
  if (!heldUp || !Number.isFinite(patience)) return { wait: 0, cool: c, tap: false };
  w += step;
  if (w >= patience && c <= 0) {
    const seed = Number.isFinite(seed01) ? Math.min(1, Math.max(0, seed01)) : 0.5;
    return { wait: 0, cool: 14 + 16 * seed, tap: true };
  }
  return { wait: w, cool: c, tap: false };
}
/** Minimum seconds between any two NPC horn taps town-wide, so a
 *  long queue reads as occasional taps, never a chorus. */
export const NPC_HORN_MIN_GAP_S = 3.5;

/** ROUND 123: reversing beeper. The reverse-in parking
 * manoeuvre lit the white reverse lamp but was silent — in
 * Mahendranagar a car backing into a kerb spot beeps (the
 * familiar periodic warning tone) so pedestrians behind it
 * know. Beeps only while actually rolling backward (the
 * follower-guard hold is silent), first beep as it starts to
 * roll, then every ~0.9 s (a touch slower at night), stopping
 * the moment the manoeuvre ends. Pure + hostile-safe. */
export const REVERSE_BEEP_INTERVAL_S = 0.9;
/** Minimum seconds between any two reversing beeps town-wide,
 * so two cars backing at once never chorus in phase. */
export const REVERSE_BEEP_MIN_GAP_S = 0.45;
export interface BeepState { timer: number; beep: boolean }
export function reverseBeepStep(timerIn: number, reversing: boolean, dtIn: number, nightIn = 0): BeepState {
  if (!reversing) return { timer: 0, beep: false };
  const dt = Number.isFinite(dtIn) ? Math.min(1, Math.max(0, dtIn)) : 0;
  const night = Number.isFinite(nightIn) ? Math.min(1, Math.max(0, nightIn)) : 0;
  const timer = (Number.isFinite(timerIn) ? timerIn : 0) - dt;
  if (timer <= 0) {
    return { timer: REVERSE_BEEP_INTERVAL_S * (1 + 0.25 * night), beep: true };
  }
  return { timer, beep: false };
}

/** ROUND 132: bus/truck air-brake hiss. Audit: NPC horn taps
 * (R121) and the reversing beeper (R123) gave traffic a voice,
 * but a bus pulling into a stop or a truck easing to a queue
 * stopped in silence — in Mahendranagar the air brake exhales
 * audibly as it comes to rest. Hiss once when a bus/truck that
 * was genuinely braking rolls below walking pace, long per-
 * vehicle cooldown so stop-start queues do not sigh constantly.
 * Cars/tempus/motos (hydraulic brakes) never hiss. Pure +
 * hostile-safe. */
export const AIR_BRAKE_MIN_GAP_S = 2.5;
export interface HissState { cool: number; hiss: boolean }
export function airBrakeHissStep(coolIn: number, kind: VehicleKind, prevSpeedIn: number, speedIn: number, accelIn: number, dtIn: number): HissState {
  const dt = Number.isFinite(dtIn) ? Math.min(1, Math.max(0, dtIn)) : 0;
  const cool = Math.max(0, (Number.isFinite(coolIn) ? coolIn : 0) - dt);
  if (kind !== 'bus' && kind !== 'truck') return { cool, hiss: false };
  const prev = Number.isFinite(prevSpeedIn) ? prevSpeedIn : 0;
  const speed = Number.isFinite(speedIn) ? speedIn : 0;
  const accel = Number.isFinite(accelIn) ? accelIn : 0;
  const settling = prev >= 1.2 && speed < 1.2 && accel < -0.35;
  if (settling && cool <= 0) return { cool: 12, hiss: true };
  return { cool, hiss: false };
}

/** ROUND 141: bicycle bell (Prompt 8 SOUND). Audit: NPC horn
 * taps (R121) explicitly excluded bicycles -- "bell, not horn" --
 * but no bell ever sounded, so a cyclist closing on a slower
 * rider, a queue or the player in the road approached in silence.
 * In Mahendranagar the thumb bell is the bicycle's voice: a quick
 * ding-ding while still rolling toward whoever is ahead, never at
 * a standstill (a stopped rider just waits), never from motorised
 * kinds (they horn). Long per-rider cooldown, seeded, so a lane
 * of cyclists never choruses. Pure + hostile-safe. */
export const BICYCLE_BELL_MIN_GAP_S = 2.0;
export interface BellState { cool: number; ring: boolean }
export function bicycleBellStep(coolIn: number, kind: VehicleKind, speedIn: number,
  blockedAhead: boolean, dtIn: number, seed01: number): BellState {
  const dt = Number.isFinite(dtIn) ? Math.min(1, Math.max(0, dtIn)) : 0;
  const cool = Math.max(0, (Number.isFinite(coolIn) ? coolIn : 0) - dt);
  if (kind !== 'bicycle' || !blockedAhead) return { cool, ring: false };
  const speed = Number.isFinite(speedIn) ? speedIn : 0;
  if (speed < 0.8) return { cool, ring: false }; // stopped: waits, no bell
  if (cool > 0) return { cool, ring: false };
  const seed = Number.isFinite(seed01) ? Math.min(1, Math.max(0, seed01)) : 0.5;
  return { cool: 7 + 8 * seed, ring: true };
}

/** ROUND 142: crossing hurry (MASTER REALISM PROMPT 9 TRAFFIC &
 * BEHAVIOUR). Audit: bus/tempu stop dwell with boarding, kerb-wait
 * look-both-ways head scan, junction yielding, left-side mixed
 * traffic/overtaking/filtering, kerb-parking cycle and schedule
 * rush hours already existed — but a walker already out in the
 * carriageway crossed at a fixed 1.25 m/s however close traffic
 * bore down, never quickening or glancing at it. Real Mahendranagar
 * pedestrians hurry the last metres and watch the approaching lane.
 * Pace: exactly the old 1.25 m/s with nothing bearing down within
 * 24 m, rising smoothly to a per-person brisk cap (1.72-2.05 m/s,
 * never a run, nobody panics) as the nearest approaching vehicle
 * closes to 6 m. Glance: head turn toward that traffic, 0 at base
 * pace up to 0.55 rad at full hurry. Pure + hostile-safe. */
export const CROSSING_BASE_PACE = 1.25;
export const CROSSING_HURRY_FAR_M = 24;
export const CROSSING_HURRY_NEAR_M = 6;
export function crossingPaceFor(nearestIn: number, seedIn: number): number {
  const nearest = Number.isFinite(nearestIn) ? Math.max(0, nearestIn) : Infinity;
  if (nearest >= CROSSING_HURRY_FAR_M) return CROSSING_BASE_PACE;
  const seed = Number.isFinite(seedIn) ? Math.min(1, Math.max(0, seedIn)) : 0.5;
  const cap = 1.72 + 0.33 * seed;
  const t = Math.min(1, (CROSSING_HURRY_FAR_M - nearest)
    / (CROSSING_HURRY_FAR_M - CROSSING_HURRY_NEAR_M));
  return CROSSING_BASE_PACE + (cap - CROSSING_BASE_PACE) * (t * t * (3 - 2 * t));
}
export function crossingGlanceFor(paceIn: number): number {
  const pace = Number.isFinite(paceIn) ? paceIn : CROSSING_BASE_PACE;
  if (pace <= 1.4) return 0;
  return Math.min(0.55, ((pace - 1.4) / 0.65) * 0.55);
}

/** ROUND 134: NPC diesel exhaust. Audit: the player's vehicle
 * already exhales pooled puffs (R78 exhaustEmission +
 * DamageFx.emitExhaust, diesel dark under load) and NPC bus/truck
 * bodies carry a shader exhaust outlet + soot tip, but NPC heavy
 * vehicles pulled away from stops/queues in clean air — no
 * visible breath at all. A real Mahendranagar bus/truck exhales
 * a dark puff as it pulls away or accelerates hard under load,
 * then runs near-clear at cruise. So: bus/truck only (tempu is
 * petrol in POWERTRAINS, car/moto petrol — never), only while
 * genuinely accelerating, strongest at pull-away speeds, tapering
 * as speed rises; idle/cruise/braking emit nothing (no constant
 * smoke). Pure + hostile-safe; wiring reuses the pooled Points. */
export const DIESEL_EXHAUST_MAX_DIST_M = 90;
export interface DieselExhaust { rate: number; darkness: number; opacity: number; exitSpeed: number }
const NO_EXHAUST: DieselExhaust = { rate: 0, darkness: 0, opacity: 0, exitSpeed: 0 };
export function npcDieselExhaust(kind: VehicleKind, speedIn: number, accelIn: number): DieselExhaust {
  if (kind !== 'bus' && kind !== 'truck') return NO_EXHAUST;
  const speed = Number.isFinite(speedIn) ? Math.max(0, speedIn) : 0;
  const accel = Number.isFinite(accelIn) ? accelIn : 0;
  if (accel <= 0.3) return NO_EXHAUST; // idle/cruise/braking: near-clear
  const load = Math.min(1, (accel - 0.3) / 1.1); // ACCEL bus 1.4 / truck 1.5
  const pullAway = Math.min(1, Math.max(0.35, 1.15 - speed / 14));
  const strength = load * pullAway;
  return {
    rate: 6 + strength * 24,
    darkness: 0.35 + strength * 0.55,
    opacity: 0.16 + strength * 0.46,
    exitSpeed: 2 + strength * 3.2,
  };
}

/** ROUND 124: speed-breaker / chowk approach. Breakers sit ~6 m
 * before residential/tertiary junctions (streetDetails) but NPC
 * traffic carried full cruise straight over them and through the
 * junction. Now drivers ease down to a per-kind crawl at the
 * breaker line and pull away after, and the body lifts a few cm
 * crossing it. Bicycles already roll slow and keep their pace.
 * Pure + hostile-safe; Infinity = no cap. */
export const BREAKER_LINE_M = 6;
export const BREAKER_ZONE_M = 16;
const BREAKER_CRAWL: Record<VehicleKind, number> = { moto: 2.6, car: 2.4, tempu: 2.2, bus: 2.0, truck: 2.0, bicycle: Infinity };
export function breakerApproachCap(kind: VehicleKind, cls: RoadClass, toJunctionIn: number): number {
  if (cls !== 'residential' && cls !== 'tertiary') return Infinity;
  const crawl = BREAKER_CRAWL[kind] ?? Infinity;
  if (!Number.isFinite(crawl)) return Infinity;
  const toJunction = Number.isFinite(toJunctionIn) ? Math.max(0, toJunctionIn) : Infinity;
  if (toJunction >= BREAKER_ZONE_M) return Infinity;
  return crawl + Math.max(0, toJunction - BREAKER_LINE_M) * 0.55;
}
const BREAKER_LIFT: Record<VehicleKind, number> = { moto: 0.035, car: 0.03, tempu: 0.04, bus: 0.025, truck: 0.025, bicycle: 0.02 };
export function breakerLiftFor(kind: VehicleKind, cls: RoadClass, toJunctionIn: number, speedIn: number): number {
  if (cls !== 'residential' && cls !== 'tertiary') return 0;
  const toJunction = Number.isFinite(toJunctionIn) ? toJunctionIn : Infinity;
  const speed = Number.isFinite(speedIn) ? Math.max(0, speedIn) : 0;
  const off = (toJunction - BREAKER_LINE_M) / 1.1;
  return (BREAKER_LIFT[kind] ?? 0) * Math.exp(-off * off) * Math.min(1, speed / 3);
}

/** ROUND 125: rain-soaked walkers. Audit: walkers already pace
 * up in rain and storm routes some to shelter, but everybody
 * stayed bolt upright in dry, bright clothes — no hunch, no
 * wet cloth. Now a walker hunches forward against the rain
 * (shoulders up, head down read through the whole-body pitch),
 * stronger while moving than standing, per-person varied, and
 * cloth darkens top-down as it soaks (shader, uWet ground
 * wetness so clothes stay damp a while after the rain eases).
 * Pure + hostile-safe; radians of forward pitch, 0 = upright. */
export function rainHunchFor(rainIn: number, seedIn: number, movingIn: number): number {
  const rain = Number.isFinite(rainIn) ? Math.min(1, Math.max(0, rainIn)) : 0;
  if (rain <= 0.08) return 0; // drizzle: nobody hunches
  const moving = Number.isFinite(movingIn) ? Math.min(1, Math.max(0, movingIn)) : 0;
  const seed = Number.isFinite(seedIn) ? seedIn : 0;
  const person = 0.75 + 0.4 * (0.5 + 0.5 * Math.sin(seed * 12.9898));
  const dose = Math.min(1, (rain - 0.08) / 0.55);
  return 0.11 * dose * dose * (3 - 2 * dose) * person * (0.55 + 0.45 * moving);
}
/** ROUND 125 JS mirror of the walker cloth soak shader: diffuse
 * multiplier for cloth at local height y (m) under wetness 0..1.
 * Shoulders soak first and darkest; hems stay nearer dry. */
export function wetClothFactor(wetIn: number, yIn: number): number {
  const wet = Number.isFinite(wetIn) ? Math.min(1, Math.max(0, wetIn)) : 0;
  const y = Number.isFinite(yIn) ? yIn : 0;
  const top = Math.min(1, Math.max(0, (y - 0.2) / 1.3));
  const soak = wet * (0.35 + 0.65 * top * top * (3 - 2 * top));
  return 1 - 0.38 * soak;
}

/** ROUND 130: walker umbrellas. Audit: weather.umbrellas() said
 * umbrellas above 0.3 rain and walkers hurried/hunched/soaked
 * (R125), but nobody actually carried one — npcLife recorded the
 * missing model. Share of walkers with an umbrella up: none in
 * drizzle (<=0.3, matching weather.umbrellas), ramping to most
 * of the crowd in a downpour; a hash subset stays umbrella-less
 * and keeps hurrying, like a real street. Pure + hostile-safe;
 * mirrored in the limb vertex shader (tag 32). */
export function umbrellaShareFor(rainIn: number): number {
  const rain = Number.isFinite(rainIn) ? Math.min(1, Math.max(0, rainIn)) : 0;
  if (rain <= 0.3) return 0;
  const t = Math.min(1, (rain - 0.3) / 0.5);
  return 0.25 + 0.5 * (t * t * (3 - 2 * t));
}
export function umbrellaUpFor(rainIn: number, hashIn: number): boolean {
  const hash = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 1;
  return hash < umbrellaShareFor(rainIn);
}

/** ROUND 131: crowd eyes alive (MASTER REALISM PROMPT 1
 * PEOPLE). Audit: rigged cast has stepped gaze (closeUpCharacter
 * gazeAt) and crowd eyes blink with a catchlight (R93/R99), but
 * the instanced crowd eye was a flat dark dot — no sclera, iris,
 * pupil or gaze direction, so faces read doll-like up close.
 * Stepped gaze offset (metres in face-local space): eyes hold a
 * target a few seconds, saccade quickly to the next, per-person
 * seeded; mirrored in the cloth fragment shader. Pure +
 * hostile-safe; offsets stay inside the eye almond. */
export function gazeOffsetFor(timeIn: number, hashIn: number): { x: number; y: number } {
  const time = Number.isFinite(timeIn) ? Math.max(0, timeIn) : 0;
  const hash = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 0.5;
  const holdS = 2.7;
  const t = time + hash * 37.0;
  const idx = Math.floor(t / holdS);
  const frac = (t - idx * holdS) / holdS;
  const target = (i: number) => {
    const h1 = Math.sin(i * 12.9898 + hash * 78.233) * 43758.5453;
    const h2 = Math.sin(i * 26.651 + hash * 39.425) * 28001.8384;
    return { x: ((h1 - Math.floor(h1)) * 2 - 1) * 0.006, y: ((h2 - Math.floor(h2)) * 2 - 1) * 0.003 };
  };
  const a = target(idx - 1), b = target(idx);
  const k0 = Math.min(1, frac / 0.045); // ~0.12 s saccade, then hold
  const k = k0 * k0 * (3 - 2 * k0);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** ROUND 135: heat squint + sweat (people). Audit: crowd eyes
 * blink/gaze (R93/R99/R131), sun glare is camera-only (R119),
 * exertion breath is the player (R118), rain-soaked walkers
 * hunch/darken (R125) and heat haze shimmers the sky (R114) —
 * but people themselves never reacted to Terai heat: eyes wide
 * open facing the midday sun, skin bone-dry. Squint follows
 * bright sun (ramps earlier, like real glare response); sweat
 * needs genuine high-sun heat (the heatHazeAmount window).
 * Both ease to exactly 0 at night, under cloud (shade), on wet
 * ground and in rain. Pure + hostile-safe; mirrored in the
 * cloth fragment shader, cast eyelids read the same uniform. */
function heatSmooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export function heatResponseFor(
  sunDirYIn: number, wetIn: number, cloudIn: number, nightIn: number, rainIn: number,
): { squint: number; sweat: number } {
  const y = Number.isFinite(sunDirYIn) ? Math.min(1, Math.max(-1, sunDirYIn)) : -1;
  const c01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  const dry = (1 - heatSmooth(0.05, 0.45, c01(wetIn)))
    * (1 - heatSmooth(0.03, 0.35, c01(rainIn)));
  const day = 1 - c01(nightIn);
  const squint = heatSmooth(0.10, 0.55, y)
    * (1 - heatSmooth(0.25, 0.75, c01(cloudIn))) * dry * day;
  const sweat = heatSmooth(0.42, 0.78, y)
    * (1 - heatSmooth(0.35, 0.8, c01(cloudIn))) * dry * day;
  return { squint: Math.min(1, Math.max(0, squint)), sweat: Math.min(1, Math.max(0, sweat)) };
}
/** Per-person squint 0..0.85 (never fully shut — people still
 * see where they walk): strongest facing the sun, a mild
 * ambient narrowing with the sun behind, seeded variation so
 * the crowd never squints in unison. Shader mirror. */
export function squintForPerson(heatSquintIn: number, sunFacingIn: number, hashIn: number): number {
  const base = Number.isFinite(heatSquintIn) ? Math.min(1, Math.max(0, heatSquintIn)) : 0;
  const facing = Number.isFinite(sunFacingIn) ? Math.min(1, Math.max(-1, sunFacingIn)) : 0;
  const hash = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 0.5;
  const person = 0.7 + 0.55 * hash;
  return Math.min(0.85, base * (0.3 + 0.7 * Math.max(0, facing)) * person);
}
/** Sweat sheen mix amount 0..0.3: a continuous forehead-led
 * sheen, never cartoon droplets; forehead 1 = brow band,
 * 0 = general face skin. Shader mirror. */
export function sweatSheenFor(heatSweatIn: number, hashIn: number, foreheadIn: number): number {
  const base = Number.isFinite(heatSweatIn) ? Math.min(1, Math.max(0, heatSweatIn)) : 0;
  const hash = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 0.5;
  const forehead = Number.isFinite(foreheadIn) ? Math.min(1, Math.max(0, foreheadIn)) : 0;
  return Math.min(0.3, base * (0.65 + 0.6 * hash) * (0.3 + 0.7 * forehead) * 0.3);
}

/** ROUND 127: NPC windscreen wipers. Audit: the player's wipers
 * sweep in rain (R104 wiperAngle) and NPC glass already carries
 * rain runnels/speckle (R96), but every NPC blade stayed parked
 * at the base in any rain — the one moving part a driver watches
 * in a downpour never moved. Pure mirror of the glass-shader
 * sweep in applyVehicleDetail (same constants): drizzle runs
 * intermittent (short duty, long parked pause), heavy rain runs
 * near-continuous and faster; per-vehicle phase so a queue never
 * sweeps in lockstep. Returns blade angle from parked, radians
 * (0 = parked; parked vehicles never call this — shader gates
 * on the moving-traffic variant). Hostile-safe. */
export function npcWiperSweepFor(rainIn: number, timeIn: number, phaseIn: number): number {
  const rain = Number.isFinite(rainIn) ? Math.min(1, Math.max(0, rainIn)) : 0;
  if (rain <= 0.04) return 0;
  const time = Number.isFinite(timeIn) ? Math.max(0, timeIn) : 0;
  const phase = Number.isFinite(phaseIn) ? phaseIn - Math.floor(phaseIn) : 0;
  const rate = 0.35 + 0.85 * rain; // cycles/s incl. intermittent pause
  const duty = 0.35 + 0.65 * Math.min(1, rain * 1.6); // sweeping share
  const cyc = (time * rate + phase) % 1;
  if (cyc >= duty) return 0; // intermittent pause, blade parked
  const p = cyc / duty;
  const tri = p < 0.5 ? p * 2 : 2 - p * 2;
  return 1.15 * tri * tri * (3 - 2 * tri);
}

/** ROUND 129: NPC lamps in rain/fog. Wipers swept in a daytime
 *  downpour (R127) but every NPC head/tail/fog lamp and the beam
 *  pool stayed night-only, so monsoon traffic ran dark. Real
 *  Mahendranagar drivers switch lamps on in proper rain and in
 *  Terai fog. Level 0..1: night as before; rain ramps lamps in
 *  from steady rain (0.15) to full by the rain state (0.55),
 *  drizzle stays dark; fog ramps 0.25 to 0.8. Weather lamps sit
 *  a touch under night brightness. Pure + hostile-safe. */
function lampRamp(x: number, lo: number, hi: number): number {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}
export function npcLampLevelFor(nightIn: number, rainIn: number, fogIn: number): number {
  const night = Number.isFinite(nightIn) ? Math.min(1, Math.max(0, nightIn)) : 0;
  const rain = Number.isFinite(rainIn) ? Math.min(1, Math.max(0, rainIn)) : 0;
  const fog = Number.isFinite(fogIn) ? Math.min(1, Math.max(0, fogIn)) : 0;
  return Math.max(night, lampRamp(rain, 0.15, 0.55) * 0.85, lampRamp(fog, 0.25, 0.8) * 0.9);
}
/** Beam pool on the road: full at night, only a faint wet-road
 *  sheen by day so a rainy noon does not grow night light pools. */
export function npcBeamLevelFor(nightIn: number, rainIn: number, fogIn: number): number {
  const night = Number.isFinite(nightIn) ? Math.min(1, Math.max(0, nightIn)) : 0;
  return Math.max(night, npcLampLevelFor(0, rainIn, fogIn) * 0.35);
}

/** Animation Round 2: head-lead angle (radians) for a walker whose body is
 *  still turning toward the travel direction — the head looks into the turn
 *  ahead of the body, clamped to a natural ±0.55 rad. */
export function headYawFor(bodyYaw: number, targetYaw: number): number {
  return THREE.MathUtils.clamp(angleDelta(bodyYaw, targetYaw) * 0.7, -0.55, 0.55);
}

// ---------- Animation Round 3: believable traffic behaviour ----------

/** Minimum bumper-to-bumper gap (m) the positional clamp enforces between
 *  a follower and its leader — vehicles queue, they never overlap. */
export const MIN_FOLLOW_GAP = 1.2;

/** Desired following gap (bumper to bumper, m) at a speed: a standstill
 *  gap plus a time headway, the standard car-following shape. */
export function desiredGapFor(speed: number): number {
  return 2.2 + Math.max(0, speed) * 0.9;
}

/**
 * Speed cap for a follower `gap` metres behind a leader doing
 * `leaderSpeed`: unconstrained (Infinity) at or beyond the desired gap,
 * scaling down proportionally as the gap closes, so queues compress
 * smoothly and pull away with the normal accel limits. The hard
 * no-overlap guarantee comes from the positional clamp in update();
 * this cap is what makes the approach look driven rather than clamped.
 */
export function followCapSpeed(leaderSpeed: number, gap: number, desiredGap: number): number {
  if (desiredGap <= 0) return leaderSpeed;
  const r = gap / desiredGap;
  if (r >= 1) return Infinity;
  return leaderSpeed * Math.max(0, r);
}

/** ROUND 105: safe overtaking offset (m, negative = toward road
 *  centre / right side in left-hand traffic). Cars/tempus only,
 *  wide roads only, leader much slower than cruise and close —
 *  otherwise 0 (follow). Bus/truck never overtake in town traffic;
 *  moto/bicycle filter kerb-side instead. The lateral body-band
 *  clamp in update() still guards the move, and the no-overlap
 *  leader clamp still applies until laterally clear. */
export function overtakeOffset(
  kind: VehicleKind, roadWidth: number, leaderRatio: number, gapRatio: number,
  leaderWidth = 1.9, oncomingClear = false,
): number {
  // R107: the R105 cap (1.6 m) never cleared lanesOverlap (2.2 m
  // car-vs-car), so overtakers weaved into the oncoming lane and
  // fell back. A real pass needs lateral clearance beyond the
  // overlap threshold, which crosses the centre line — only when
  // the oncoming lane is verified clear.
  if (kind !== 'car' && kind !== 'tempu') return 0;
  if (!oncomingClear) return 0;
  if (!Number.isFinite(roadWidth) || roadWidth < 7) return 0;
  if (!Number.isFinite(leaderRatio) || leaderRatio < 0 || leaderRatio > 0.62) return 0;
  if (!Number.isFinite(gapRatio) || gapRatio < 0 || gapRatio > 1.6) return 0;
  const lw = Number.isFinite(leaderWidth) && leaderWidth > 0 ? leaderWidth : 1.9;
  const need = (WIDTH[kind] + lw) / 2 + 0.45; // > lanesOverlap threshold
  // Keep the body on the road: lane centre ~width/4, far edge limit.
  const maxOff = roadWidth * 0.75 - WIDTH[kind] / 2 - 0.2;
  return need <= maxOff ? -need : 0;
}

/** Whether two vehicles share a lane closely enough to follow each other
 *  (lateral overlap of their bodies plus a small margin). */
export function lanesOverlap(latA: number, widthA: number, latB: number, widthB: number): boolean {
  return Math.abs(latA - latB) < (widthA + widthB) / 2 + 0.3;
}

export interface LimbMotionConfig {
  /** Swing amplitude (radians) for limb tags 1/2 (arms on walkers, pedal legs on bicycles). */
  amp12: number;
  /** Swing amplitude for limb tag 3 (walker trousers, split by vertex x sign). 0 disables. */
  amp3: number;
  /** Animation Round 2: knee-bend amplitude for tag 3 (radians). The shin
   *  hinges backward at `kneeY` during swing-through. 0 = rigid leg. */
  kneeAmp?: number;
  /** Knee hinge height for tag 3. */
  kneeY?: number;
  /** Which `aAnim` component scales tags 1/2 ('x' legs/pedals, 'y' arms);
   *  undefined = full amplitude always. Gait blending: as a walker slows
   *  into a turn the stride shortens instead of skating at full swing. */
  gait12?: 'x' | 'y';
  /** People Realism Round: forearm tags 10/11 ride the shoulder swing
   *  (pivot = shoulder) then flex at the elbow (y 1.16). Walkers only. */
  elbows?: boolean;
  /** Scale tag 3 (trousers) by aAnim.x. */
  gait3?: boolean;
  /** Tag 6 head yaw from aAnim.z (walkers look into their turns). */
  head?: boolean;
  /** Tags 4/5 wheel spin from the per-instance `aWheel` angle. */
  wheels?: boolean;
  /** Vehicle Round 1: tag 4 (front wheels) additionally yaws around its
   *  own vertical axis by aAnim.y — real steering, tied to the turn rate. */
  steer?: boolean;
  /** Completion Round 3: tag 7 (kerb-side door panel) yaws around its
   *  front-edge hinge (pivot.x, pivot.y) by aAnim.x — doors open while
   *  a car is kerb-parked. Only car geometries carry tag 7. */
  door?: boolean;
  /** Peak Detailing Round: ankle pitch for tag 3 — verts below y 0.10
   *  rotate around the ankle so the foot rolls heel→toe through the
   *  step instead of staying flat. Walkers only. */
  ankle?: boolean;
  /** Peak Detailing Round: tag 13 (walker backpack) counter-sways
   *  around its shoulder pivot, lagging the step. Walkers only. */
  bagSway?: boolean;
  /** OVERHAUL PHASE 2: per-instance aCast archetype — accessory fins
   * (tags 20-31) collapse unless the archetype wears them, elders
   * stoop. Walkers only. */
  cast?: boolean;
}

/**
 * Animation Round 1: vertex-shader limb swing for instanced bodies. Tagged
 * vertices rotate around a pivot in the body's local frame by an angle
 * driven by the per-instance `aPhase` attribute (walk cycle / pedal phase,
 * both advanced by DISTANCE travelled so limbs stay planted). Tags 1 and 2
 * swing in opposite phase; tag 3 swings by the sign of the vertex x (one
 * trousers box reads as two legs). Zero extra draw calls.
 *
 * Animation Round 2: pivots ride in the geometry (`pivot` attribute) so one
 * config serves every kind and both colour/real materials; tag 3 gains a
 * knee hinge (shin bends backward during swing-through); per-instance
 * `aAnim` (leg gait, arm gait, head yaw) blends stride amplitude with speed
 * and turns the head (tag 6) into direction changes; tags 4/5 spin real
 * wheel geometry by the per-instance `aWheel` angle.
 */
export function applyLimbMotion(mat: THREE.Material, cfg: LimbMotionConfig) {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  const useAnim = cfg.gait12 !== undefined || cfg.gait3 === true || cfg.head === true || cfg.steer === true || cfg.door === true || cfg.elbows === true;
  const gait12 = cfg.gait12 === 'x' ? 'aAnim.x' : cfg.gait12 === 'y' ? 'aAnim.y' : '1.0';
  const gait3 = cfg.gait3 ? 'aAnim.x' : '1.0';
  const kneeY = (cfg.kneeY ?? 0.45).toFixed(3);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    if (cfg.cast) shader.uniforms.uRain = visualUniforms.uRain; // ROUND 130 umbrellas
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float limb;
        ${cfg.cast ? 'uniform float uRain;' : ''}
        attribute vec2 pivot;
        attribute float aPhase;
        ${cfg.steer ? 'attribute float pivotX;' : ''}
        ${useAnim ? 'attribute vec3 aAnim;' : ''}
        ${cfg.wheels ? 'attribute float aWheel;' : ''}
        ${cfg.cast ? 'attribute float aCast;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${cfg.cast ? `
        // ROUND 130: umbrella up for a hash share of walkers once
        // rain passes drizzle (umbrellaShareFor mirror); the right
        // arm then holds the shaft instead of swinging.
        float r130Hash = 1.0;
        #ifdef USE_INSTANCING
        r130Hash = fract(sin(float(gl_InstanceID) * 53.17) * 17123.9);
        #endif
        float r130Share = uRain <= 0.3 ? 0.0 : 0.25 + 0.5 * smoothstep(0.3, 0.8, uRain);
        float r130Umb = step(r130Hash, r130Share - 0.001) * step(0.001, r130Share);
        ` : ''}
        if (limb > 0.5 && limb < 2.5) {
          float limbAng = (limb < 1.5 ? sin(aPhase) : -sin(aPhase)) * ${cfg.amp12.toFixed(3)} * ${gait12};
          ${cfg.cast ? 'if (limb > 1.5 && r130Umb > 0.5) limbAng = -0.12; // ROUND 130 shaft hold' : ''}
          float lc = cos(limbAng), ls = sin(limbAng);
          vec2 lyz = vec2(transformed.y, transformed.z) - pivot;
          transformed.y = pivot.x + lyz.x * lc - lyz.y * ls;
          transformed.z = pivot.y + lyz.x * ls + lyz.y * lc;
        } else if (limb > 2.5 && limb < 3.5) {
          float legPh = aPhase + (position.x < 0.0 ? 3.14159265 : 0.0);
          vec2 legV = vec2(transformed.y, transformed.z);
          ${cfg.kneeAmp ? `
          if (legV.x < ${kneeY}) {
            float kneeAng = ${cfg.kneeAmp.toFixed(3)} * max(0.0, -cos(legPh)) * ${gait3};
            float kc = cos(kneeAng), ks = sin(kneeAng);
            vec2 kv = legV - vec2(${kneeY}, 0.0);
            legV = vec2(${kneeY}, 0.0) + vec2(kv.x * kc - kv.y * ks, kv.x * ks + kv.y * kc);
          }` : ''}
          ${cfg.ankle ? `
          // PEAK DETAILING ROUND: ankle pitch — the foot (verts below
          // y 0.10) rolls around the ankle through the step: toe down
          // at push-off, heel first at landing. Small angle + high
          // pivot keeps the sole within ~1 cm of the ground plane.
          if (legV.x < 0.10) {
            float ankleAng = 0.14 * sin(legPh + 0.9) * ${gait3};
            float ac = cos(ankleAng), as2 = sin(ankleAng);
            vec2 av = legV - vec2(0.10, 0.0);
            legV = vec2(0.10, 0.0) + vec2(av.x * ac - av.y * as2, av.x * as2 + av.y * ac);
          }` : ''}
          float hipAng = sin(legPh) * ${cfg.amp3.toFixed(3)} * ${gait3};
          float hc = cos(hipAng), hs = sin(hipAng);
          vec2 hv = legV - pivot;
          legV = pivot + vec2(hv.x * hc - hv.y * hs, hv.x * hs + hv.y * hc);
          transformed.y = legV.x;
          transformed.z = legV.y;
        }
        ${cfg.bagSway ? `
        if (limb > 12.5 && limb < 13.5) {
          // PEAK DETAILING ROUND: the backpack (tag 13) counter-sways
          // around its shoulder pivot, lagging the step by ~0.6 rad,
          // so the bag feels carried instead of welded to the torso.
          float bagAng = sin(aPhase - 0.6) * 0.07 * ${gait3};
          float bc = cos(bagAng), bs = sin(bagAng);
          vec2 bv = vec2(transformed.y, transformed.z) - pivot;
          transformed.y = pivot.x + bv.x * bc - bv.y * bs;
          transformed.z = pivot.y + bv.x * bs + bv.y * bc;
        }` : ''}
        ${cfg.elbows ? `
        if (limb > 9.5 && limb < 11.5) {
          // PEOPLE REALISM ROUND: forearms (tags 10/11) ride the
          // shoulder swing (pivot = shoulder) then flex at the elbow —
          // the forward bend grows as the arm swings forward, with a
          // resting bend at idle so arms never hang like sticks.
          float shAng = (limb < 10.5 ? sin(aPhase) : -sin(aPhase)) * ${cfg.amp12.toFixed(3)} * ${gait12};
          ${cfg.cast ? 'if (limb > 10.5 && r130Umb > 0.5) shAng = -0.12;' : ''}
          float sc2 = cos(shAng), ss2 = sin(shAng);
          vec2 sv2 = vec2(transformed.y, transformed.z) - pivot;
          transformed.y = pivot.x + sv2.x * sc2 - sv2.y * ss2;
          transformed.z = pivot.y + sv2.x * ss2 + sv2.y * sc2;
          vec2 ev = vec2(1.16, 0.0) - pivot;
          vec2 elbow = pivot + vec2(ev.x * sc2 - ev.y * ss2, ev.x * ss2 + ev.y * sc2);
          float flex = -(0.16 + 0.5 * ${gait12} * (0.5 + 0.5 * (limb < 10.5 ? -sin(aPhase) : sin(aPhase))));
          ${cfg.cast ? 'if (limb > 10.5 && r130Umb > 0.5) flex = -0.62; // ROUND 130 forearm up to the shaft' : ''}
          float ec = cos(flex), es = sin(flex);
          vec2 fv = vec2(transformed.y, transformed.z) - elbow;
          transformed.y = elbow.x + fv.x * ec - fv.y * es;
          transformed.z = elbow.y + fv.x * es + fv.y * ec;
        }` : ''}
        ${cfg.wheels ? `
        if (limb > 3.5 && limb < 5.5) {
          float wc = cos(aWheel), ws = sin(aWheel);
          vec2 wv = vec2(transformed.y, transformed.z) - pivot;
          transformed.y = pivot.x + wv.x * wc - wv.y * ws;
          transformed.z = pivot.y + wv.x * ws + wv.y * wc;
        }` : ''}
        ${cfg.steer ? `
        if (limb > 3.5 && limb < 4.5) {
          // Vehicle Round 1: front wheels steer — yaw around the wheel's
          // own vertical axis (pivotX, pivot.y) by aAnim.y, applied after
          // the spin so the tyre rolls in the steered direction. Positive
          // aAnim.y turns the wheel toward +X (a left turn, matching a
          // positive yaw rate in this codebase).
          float sc = cos(aAnim.y), ss = sin(aAnim.y);
          vec2 sv = vec2(transformed.x, transformed.z) - vec2(pivotX, pivot.y);
          transformed.x = pivotX + sv.x * sc + sv.y * ss;
          transformed.z = pivot.y - sv.x * ss + sv.y * sc;
        }` : ''}
        ${cfg.head ? `
        if ((limb > 5.5 && limb < 6.5) || (limb > 11.5 && limb < 12.5)) {
          // PEOPLE REALISM ROUND: the optional ponytail (tag 12)
          // collapses into the head unless the per-instance hash
          // selects it (~27% of walkers), so one geometry carries two
          // hairstyles. It then rides the same head yaw as tag 6.
          #ifdef USE_INSTANCING
          if (limb > 11.5) {
            float hsHash = fract(sin(float(gl_InstanceID) * 41.13) * 19231.7);
            float show = step(0.58, hsHash) * step(hsHash, 0.85);
            transformed = mix(vec3(0.0, 1.62, -0.04), transformed, show);
          }
          #endif
          float hyc = cos(aAnim.z), hys = sin(aAnim.z);
          vec2 hyv = vec2(transformed.x, transformed.z) - pivot;
          transformed.x = pivot.x + hyv.x * hyc + hyv.y * hys;
          transformed.z = pivot.y - hyv.x * hys + hyv.y * hyc;
          // PEOPLE REALISM ROUND: gentle head nod at twice the step
          // frequency, scaled by leg gait so it settles at a standstill.
          float nod = sin(aPhase * 2.0) * 0.035 * aAnim.x;
          float nc = cos(nod), ns = sin(nod);
          vec2 nv = vec2(transformed.y, transformed.z) - vec2(1.47, 0.0);
          transformed.y = 1.47 + nv.x * nc - nv.y * ns;
          transformed.z = nv.x * ns + nv.y * nc;
        }` : ''}
        ${cfg.cast ? `
        if (limb > 19.5) {
          // OVERHAUL PHASE 2: archetype accessory fins — each tag
          // shows only for the archetypes that wear it (aCast index
          // into NEPALI_CAST), everything else collapses to a point
          // inside the torso. No extra draw calls.
          float show = 0.0;
          if (limb < 20.5) show = step(abs(aCast - 1.0), 0.5) + step(abs(aCast - 3.0), 0.5) + step(abs(aCast - 5.0), 0.5) + step(abs(aCast - 8.0), 0.5);
          else if (limb < 21.5) show = step(abs(aCast - 4.0), 0.5);
          else if (limb < 22.5) show = step(abs(aCast - 9.0), 0.5);
          else if (limb < 23.5) show = step(abs(aCast - 5.0), 0.5);
          else if (limb < 24.5) show = step(abs(aCast - 4.0), 0.5);
          else if (limb < 25.5) show = step(abs(aCast - 10.0), 0.5);
          else if (limb < 26.5) show = step(abs(aCast - 3.0), 0.5);
          else if (limb < 27.5) show = step(abs(aCast - 0.0), 0.5);
          else if (limb < 28.5) show = step(abs(aCast - 1.0), 0.5) + step(abs(aCast - 5.0), 0.5) + step(abs(aCast - 6.0), 0.5) + step(abs(aCast - 11.0), 0.5);
          else if (limb < 29.5) show = step(abs(aCast - 0.0), 0.5) + step(abs(aCast - 11.0), 0.5);
          else if (limb < 30.5) show = step(abs(aCast - 1.0), 0.5) + step(abs(aCast - 5.0), 0.5);
          else if (limb < 31.5) show = step(abs(aCast - 7.0), 0.5);
          else show = r130Umb; // ROUND 130 umbrella canopy + shaft
          transformed = mix(vec3(0.0, 1.05, 0.0), transformed, clamp(show, 0.0, 1.0));
          if (limb > 31.5 && r130Umb > 0.5) {
            // Canopy sways gently with the step around the hand.
            float uAng = sin(aPhase) * 0.035 * ${gait3};
            float uc = cos(uAng), us = sin(uAng);
            vec2 uv2 = vec2(transformed.y, transformed.z) - pivot;
            transformed.y = pivot.x + uv2.x * uc - uv2.y * us;
            transformed.z = pivot.y + uv2.x * us + uv2.y * uc;
          }
        }
        // GAIT 2: adult weight transfer. The body rides highest at
        // mid-stance (legs together, aPhase 0/π) and dips at double
        // support, and shifts sideways over the stance leg (+x leg is in
        // stance while cos(aPhase) > 0: a positive hip angle swings the
        // foot back). Faded out below the knee so soles stay planted.
        {
          float gw = smoothstep(0.4, 0.95, position.y) * aAnim.x;
          transformed.y += (abs(cos(aPhase)) - 0.64) * 0.032 * gw;
          transformed.x += cos(aPhase) * 0.022 * gw;
        }
        // Elder stoop: upper body leans gently forward (+Z front).
        if ((abs(aCast - 4.0) < 0.5 || abs(aCast - 5.0) < 0.5) && transformed.y > 0.85) {
          transformed.z += (transformed.y - 0.85) * 0.11;
        }
        // REALISM ROUND 86: gait character per archetype in the
        // instanced crowd — children bounce, elders and police
        // swing their arms less. Zero triangles/draw calls.
        float r86Child = step(abs(aCast - 7.0), 0.5) + step(abs(aCast - 8.0), 0.5);
        transformed.y += r86Child * abs(sin(aPhase)) * 0.028 * aAnim.x;
        if ((limb > 0.5 && limb < 2.5) || (limb > 9.5 && limb < 11.5)) {
          float r86Elder = step(abs(aCast - 4.0), 0.5) + step(abs(aCast - 5.0), 0.5);
          float r86Police = step(abs(aCast - 9.0), 0.5);
          transformed.z *= 1.0 - clamp(r86Elder, 0.0, 1.0) * 0.3 - r86Police * 0.18;
        }` : ''}
        ${cfg.door ? `
        if (limb > 6.5 && limb < 7.5) {
          // Completion Round 3: kerb-side door swings on its front-edge
          // hinge (pivot.x, pivot.y) by aAnim.x (negative = opens
          // outward on the +x side, rear edge swinging toward +x).
          float doc = cos(aAnim.x), dos = sin(aAnim.x);
          vec2 dov = vec2(transformed.x, transformed.z) - pivot;
          transformed.x = pivot.x + dov.x * doc + dov.y * dos;
          transformed.z = pivot.y - dov.x * dos + dov.y * doc;
        }` : ''}`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|limb2/${cfg.amp12}/${cfg.amp3}/${cfg.kneeAmp ?? 0}/${cfg.kneeY ?? 0}/${cfg.gait12 ?? '-'}/${cfg.gait3 ? 1 : 0}/${cfg.head ? 1 : 0}/${cfg.wheels ? 1 : 0}/${cfg.steer ? 1 : 0}/${cfg.door ? 1 : 0}/${cfg.elbows ? 1 : 0}/${cfg.cast ? 1 : 0}${cfg.cast ? '/r86-r130/g2' : ''}`;
  return mat;
}

/** Walker limb config: arms swing ±0.45 rad around the shoulder (y 1.44,
 *  pivot in geometry), trousers ±0.38 rad around the hip (y 0.85) with a
 *  ±0.85 rad knee hinge at y 0.45 (Animation Round 2). Arms use tags 1/2
 *  with the sign flipped by the tag assignment (left arm opposite the left
 *  leg); gait from aAnim (x legs, y arms with per-person variety), head
 *  (tag 6) yaws from aAnim.z. */
export const WALKER_LIMBS: LimbMotionConfig = { amp12: 0.45, amp3: 0.38, kneeAmp: 0.85, kneeY: 0.45, gait12: 'y', gait3: true, head: true, elbows: true, ankle: true, bagSway: true, cast: true };
/** Bicycle limb config: legs pedal ±0.55 rad around the hip (y 0.88, z −0.05,
 *  pivot in geometry), gait-scaled; wheels spin (tags 4/5). In real mode
 *  this config is applied to every vehicle mesh — non-bicycle kinds simply
 *  have no tags 1–3, and their wheels still spin. Vehicle Round 1 adds
 *  front-wheel steering (aAnim.y) to both vehicle configs. */
export const BICYCLE_LIMBS: LimbMotionConfig = { amp12: 0.55, amp3: 0, gait12: 'x', wheels: true, steer: true, door: true };
/** Non-bicycle vehicles (Animation Round 2): no limb swing, wheels spin. */
export const VEHICLE_LIMBS: LimbMotionConfig = { amp12: 0, amp3: 0, wheels: true, steer: true, door: true };

// ---------- Vehicle Round 1: fragment-level vehicle detail ----------

/** Per-kind shader constants for applyVehicleDetail, measured from the
 *  vehicleGeometry models (glass box, body faces, wheel size). Door seam
 *  and headrest z positions follow each kind's real layout (car doors
 *  between the wheel arches, bus front door ahead of the front wheel,
 *  truck cab door + cargo panel joints). */
interface VehicleDetailParams {
  glassY0: number; glassY1: number; glassZ0: number; glassZ1: number;
  frontZ: number; rearZ: number;
  lampY0: number; lampY1: number; lampX0: number; lampX1: number;
  grilleHalf: number; grilleY0: number; grilleY1: number;
  tailY0: number; tailY1: number; tailX0: number; tailX1: number;
  seams: number[]; sillY: number; handleZ: number[]; handleY: number;
  seatZ: number[]; headrestY0: number; headrestY1: number;
  busWindows: boolean; cargoSeams: boolean;
  wheelR: number; wheelW: number;
  // Vehicle Round 2: close-range detail anchors, measured from the models.
  wheelZ: number[]; // axle z positions that get arch recess shading (side wheels only)
  hood: { z0: number; z1: number; half: number } | null; // panel-gap lines on the top face
  trunk: { z0: number; z1: number; half: number } | null;
  exhaustX: number; // |x| of the exhaust outlet on the rear face (0 = none)
  fuelCap: { y: number; z: number } | null; // filler cap on the +x rear quarter
  indicatorZ: number; // side indicator z on the front fender (0 = none)
  // Completion Round 3: kerb-side front door aperture on the +x face
  // (darkened while the door panel is open); null = no opening door.
  door: { z0: number; z1: number; y0: number; y1: number; halfW: number } | null;
  // REALISM ROUND 6: contact-shadow ellipse half-extents (match the
  // contactQuad merged under each moving vehicle; parked vehicles have
  // no quad and never trigger the clip).
  contactHW: number; contactHL: number;
}
const VEHICLE_DETAIL: Record<VehicleKind, VehicleDetailParams> = {
  car: {
    glassY0: 0.94, glassY1: 1.49, glassZ0: -1.325, glassZ1: 0.925,
    frontZ: 2.15, rearZ: -2.15,
    lampY0: 0.58, lampY1: 0.8, lampX0: 0.52, lampX1: 0.86,
    grilleHalf: 0.48, grilleY0: 0.52, grilleY1: 0.78,
    tailY0: 0.62, tailY1: 0.8, tailX0: 0.55, tailX1: 0.87,
    seams: [0.88, 0.02, -0.98], sillY: 0.94, handleZ: [0.16, -0.84], handleY: 0.8,
    seatZ: [0.35, -0.75], headrestY0: 1.12, headrestY1: 1.36,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.car, wheelW: 0.2,
    wheelZ: [1.35, -1.35], hood: { z0: 0.98, z1: 2.08, half: 0.62 }, trunk: { z0: -2.08, z1: -1.38, half: 0.62 },
    exhaustX: 0.55, fuelCap: { y: 0.74, z: -1.62 }, indicatorZ: 1.0, door: { z0: 0.02, z1: 0.88, y0: 0.4, y1: 0.92, halfW: 0.9 },
    contactHW: 0.95, contactHL: 2.2,
  },
  bus: {
    glassY0: 1.65, glassY1: 2.65, glassZ0: -5.1, glassZ1: 5.3,
    frontZ: 5.5, rearZ: -5.5,
    lampY0: 0.72, lampY1: 1.0, lampX0: 0.8, lampX1: 1.18,
    grilleHalf: 0.7, grilleY0: 0.65, grilleY1: 1.15,
    tailY0: 0.8, tailY1: 1.1, tailX0: 0.85, tailX1: 1.2,
    seams: [4.7, 3.9], sillY: 1.65, handleZ: [], handleY: 0,
    seatZ: [], headrestY0: 2.05, headrestY1: 2.35,
    busWindows: true, cargoSeams: false, wheelR: WHEEL_R.bus, wheelW: 0.28,
    wheelZ: [3.4, -3.4], hood: null, trunk: null,
    exhaustX: 0.85, fuelCap: null, indicatorZ: 4.55, door: null,
    contactHW: 1.38, contactHL: 5.55,
  },
  truck: {
    glassY0: 1.7, glassY1: 2.4, glassZ0: 1.75, glassZ1: 3.65,
    frontZ: 3.7, rearZ: -3.8,
    lampY0: 0.78, lampY1: 1.05, lampX0: 0.68, lampX1: 1.08,
    grilleHalf: 0.62, grilleY0: 0.7, grilleY1: 1.1,
    tailY0: 0.6, tailY1: 0.85, tailX0: 0.8, tailX1: 1.15,
    seams: [3.55, 1.85], sillY: 1.7, handleZ: [2.0], handleY: 1.55,
    seatZ: [2.6], headrestY0: 1.98, headrestY1: 2.22,
    busWindows: false, cargoSeams: true, wheelR: WHEEL_R.truck, wheelW: 0.28,
    wheelZ: [2.7, -1.9], hood: null, trunk: null,
    exhaustX: 0.8, fuelCap: null, indicatorZ: 3.62, door: null,
    contactHW: 1.28, contactHL: 3.8,
  },
  moto: {
    glassY0: 0, glassY1: 0, glassZ0: 0, glassZ1: 0,
    frontZ: 0.75, rearZ: -0.75,
    lampY0: 0, lampY1: 0, lampX0: 0, lampX1: 0,
    grilleHalf: 0, grilleY0: 0, grilleY1: 0,
    tailY0: 0, tailY1: 0, tailX0: 0, tailX1: 0,
    seams: [], sillY: 0, handleZ: [], handleY: 0,
    seatZ: [], headrestY0: 0, headrestY1: 0,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.moto, wheelW: 0.09,
    wheelZ: [], hood: null, trunk: null,
    exhaustX: 0, fuelCap: null, indicatorZ: 0, door: null,
    contactHW: 0.34, contactHL: 0.94,
  },
  bicycle: {
    glassY0: 0, glassY1: 0, glassZ0: 0, glassZ1: 0,
    frontZ: 0.7, rearZ: -0.7,
    lampY0: 0, lampY1: 0, lampX0: 0, lampX1: 0,
    grilleHalf: 0, grilleY0: 0, grilleY1: 0,
    tailY0: 0, tailY1: 0, tailX0: 0, tailX1: 0,
    seams: [], sillY: 0, handleZ: [], handleY: 0,
    seatZ: [], headrestY0: 0, headrestY1: 0,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.bicycle, wheelW: 0.045,
    wheelZ: [], hood: null, trunk: null,
    exhaustX: 0, fuelCap: null, indicatorZ: 0, door: null,
    contactHW: 0.24, contactHL: 0.88,
  },
  tempu: {
    // Vehicle Completion reshape: raked windshield plate + front cowl.
    glassY0: 1.02, glassY1: 1.57, glassZ0: 0.9, glassZ1: 1.02,
    frontZ: 1.28, rearZ: -1.2,
    lampY0: 0.52, lampY1: 0.78, lampX0: 0.18, lampX1: 0.38,
    grilleHalf: 0, grilleY0: 0, grilleY1: 0,
    tailY0: 0.5, tailY1: 0.72, tailX0: 0.4, tailX1: 0.62,
    seams: [], sillY: 0, handleZ: [], handleY: 0,
    seatZ: [], headrestY0: 0, headrestY1: 0,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.tempu, wheelW: 0.1,
    wheelZ: [-0.8], hood: null, trunk: null,
    exhaustX: 0.3, fuelCap: null, indicatorZ: 0.95, door: null,
    contactHW: 0.74, contactHL: 1.36,
  },
};

/** Vehicle Completion: detail-shader constants for the three added car
 *  body variants, measured from carVariantGeometry (glass box, body
 *  faces, wheel positions). Variant 0 (sedan) uses VEHICLE_DETAIL.car. */
const CAR_VARIANT_DETAIL: Record<number, VehicleDetailParams> = {
  1: { // double-cab pickup
    glassY0: 0.94, glassY1: 1.6, glassZ0: -0.4, glassZ1: 1.5,
    frontZ: 2.3, rearZ: -2.3,
    lampY0: 0.62, lampY1: 0.85, lampX0: 0.52, lampX1: 0.86,
    grilleHalf: 0.48, grilleY0: 0.55, grilleY1: 0.82,
    tailY0: 0.65, tailY1: 0.85, tailX0: 0.55, tailX1: 0.87,
    seams: [1.42, 0.5, -0.35], sillY: 0.94, handleZ: [0.6, -0.2], handleY: 0.82,
    seatZ: [0.75, -0.15], headrestY0: 1.2, headrestY1: 1.45,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.car, wheelW: 0.2,
    wheelZ: [1.5, -1.5], hood: { z0: 1.55, z1: 2.25, half: 0.62 }, trunk: null,
    exhaustX: 0.55, fuelCap: { y: 1.1, z: -0.8 }, indicatorZ: 1.6, door: { z0: 0.5, z1: 1.42, y0: 0.4, y1: 0.92, halfW: 0.9 },
    contactHW: 0.95, contactHL: 2.2,
  },
  2: { // tall SUV
    glassY0: 1.0, glassY1: 1.72, glassZ0: -1.9, glassZ1: 1.2,
    frontZ: 2.28, rearZ: -2.28,
    lampY0: 0.62, lampY1: 0.86, lampX0: 0.54, lampX1: 0.88,
    grilleHalf: 0.5, grilleY0: 0.55, grilleY1: 0.82,
    tailY0: 0.7, tailY1: 0.95, tailX0: 0.58, tailX1: 0.9,
    seams: [1.12, 0.2, -0.85, -1.9], sillY: 1.0, handleZ: [0.32, -0.72], handleY: 0.86,
    seatZ: [0.5, -0.7], headrestY0: 1.28, headrestY1: 1.52,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.car, wheelW: 0.2,
    wheelZ: [1.4, -1.4], hood: { z0: 1.25, z1: 2.2, half: 0.64 }, trunk: { z0: -2.2, z1: -1.95, half: 0.64 },
    exhaustX: 0.58, fuelCap: { y: 0.82, z: -1.7 }, indicatorZ: 1.25, door: { z0: 0.2, z1: 1.12, y0: 0.4, y1: 0.98, halfW: 0.91 },
    contactHW: 0.95, contactHL: 2.2,
  },
  3: { // cab-forward microvan
    glassY0: 0.92, glassY1: 1.7, glassZ0: -2.05, glassZ1: 1.55,
    frontZ: 2.2, rearZ: -2.2,
    lampY0: 0.55, lampY1: 0.78, lampX0: 0.48, lampX1: 0.8,
    grilleHalf: 0.42, grilleY0: 0.5, grilleY1: 0.72,
    tailY0: 0.65, tailY1: 0.9, tailX0: 0.5, tailX1: 0.82,
    seams: [1.5, 0.6, -0.4], sillY: 0.92, handleZ: [0.75], handleY: 0.8,
    seatZ: [0.85, -0.5], headrestY0: 1.22, headrestY1: 1.46,
    busWindows: false, cargoSeams: false, wheelR: WHEEL_R.car, wheelW: 0.2,
    wheelZ: [1.3, -1.3], hood: null, trunk: { z0: -2.18, z1: -2.02, half: 0.6 },
    exhaustX: 0.5, fuelCap: { y: 0.76, z: -1.2 }, indicatorZ: 1.55, door: { z0: 0.6, z1: 1.5, y0: 0.4, y1: 0.9, halfW: 0.85 },
    contactHW: 0.95, contactHL: 2.2,
  },
};
const detailParamsFor = (kind: VehicleKind, variant: number): VehicleDetailParams =>
  kind === 'car' && variant > 0 ? CAR_VARIANT_DETAIL[variant] : VEHICLE_DETAIL[kind];

/** Shared night factor for vehicle lens glow (Traffic.setNight drives it;
 *  real-mode materials rebuilt outside Traffic read the same object). */
export const VEH_NIGHT = { value: 0 };
/** ROUND 129: shared NPC lamp level (night or rain/fog, see
 *  npcLampLevelFor) for lens glow; VEH_NIGHT still gates the
 *  night-only cabin/env shading. */
export const VEH_LAMP = { value: 0 };

/**
 * REALISM ROUND 85 — vehicle close-up uplift (procedural, in-engine;
 * Higgsfield unavailable, no external asset). Audit inventory of every
 * vehicle kind present in code (see QC): traffic moto/car(sedan,
 * pickup, SUV, microvan)/bus/truck/bicycle/tempu; drive car/moto/
 * tempu/bus/truck/SUV/pickup/emergency; ride tuktuk(=tempu)/bike
 * (=moto); station coach/minibus/van (scaled bus geometry); parked
 * car variants; ambient + player helicopter; prop + jet aircraft.
 * No tractor exists in code — none invented. Helicopter/aircraft
 * audited OK (rounds 63/77 detail), not reworked.
 */
export const VEHICLE_AUDIT_R85 = [
  'moto', 'car-sedan', 'pickup', 'suv', 'microvan', 'emergency',
  'bus', 'coach', 'minibus', 'van', 'truck', 'tempu', 'bicycle',
  'helicopter', 'aircraft-prop', 'aircraft-jet',
] as const;

/** R85 seeded per-vehicle variation (deterministic, no RNG stream):
 *  dirt amount, paint value shift, glass tint shift and tyre wear in
 *  0..1 / signed ranges, so no two neighbours read identical. The
 *  fragment shader derives the same family of hashes from
 *  gl_InstanceID; this JS mirror is the testable contract. */
export function vehicleVariationR85(seed: number): {
  dirt: number; paintShift: number; glassShift: number; tyreWear: number; rimStyle: number;
} {
  const h = (n: number) => {
    let x = (Math.imul(seed | 0, 2654435761) ^ Math.imul(n, 40503)) >>> 0;
    x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995) >>> 0; x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
  };
  return {
    dirt: 0.25 + h(1) * 0.75,
    paintShift: (h(2) - 0.5) * 0.14,
    glassShift: (h(3) - 0.5) * 0.2,
    tyreWear: h(4),
    rimStyle: Math.floor(h(5) * 3),
  };
}

/**
 * ROUND 110 brake-caliper profile (JS mirror of the wheel-shader
 * constants): the caliper sits fixed to the hub carrier at the
 * rear-upper quadrant (vehicle-space direction, so it does not
 * rotate with the spokes/disc pattern), plain dark grey on most
 * vehicles and dull red on a hash subset — generic hardware, no
 * logos/text. `v` is the shader's per-instance vVehVar2 in 0..1;
 * hostile values sanitise to the plain-grey majority.
 */
export function caliperProfile(v: number): { red: boolean; dirUp: number; dirFwd: number } {
  const t = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  const len = Math.hypot(0.35, 1);
  return { red: t >= 0.72, dirUp: 0.35 / len, dirFwd: -1 / len };
}

/** ROUND 113 vehicle-age profile (JS mirror of the shader hash
 *  gates on vVehVar/vVehVar2): sun-bleached top panels, yellowed /
 *  condensation-fogged headlamp lenses, kerb-rashed rim lips and
 *  shoulder-worn tyres each appear on a seeded subset only, so a
 *  street of vehicles mixes fresh and tired examples. Hostile
 *  values sanitise to the fresh majority. */
export function vehicleAgeProfile(v: number, v2: number): {
  bleached: boolean; lampYellow: boolean; lampFog: boolean;
  kerbRash: boolean; shoulderWear: boolean;
} {
  const t = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  const u = Number.isFinite(v2) ? Math.min(1, Math.max(0, v2)) : 0;
  return {
    bleached: t >= 0.68, lampYellow: u >= 0.62, lampFog: t >= 0.8,
    kerbRash: u >= 0.7, shoulderWear: t >= 0.55,
  };
}

/**
 * Vehicle Round 1: fragment-shader vehicle detail at zero triangle cost —
 * glass with sky gradient, frames and interior silhouettes (seat backs,
 * headrests, dashboard band; bus window pillars + seat rows); painted
 * bodies with door seams, handles, sill lines, cargo panel joints, lower
 * dust and scratch wear; headlight/grille/taillight lenses drawn on the
 * body faces; wheels with 5-spoke rims, hubs, sidewall rings and tread
 * grooves (the pattern rides the post-spin position, so spokes rotate
 * with the wheel). Per-kind constants are baked into the shader string.
 *
 * Vehicle Round 2 (close-range depth, still zero triangles): fresnel
 * clearcoat sheen + metallic flake on paint; environment-reflecting
 * glass (sky/ground gradient by view angle) with wipers, rearview
 * mirror, steering wheel and driver silhouette (moving traffic only),
 * bus passenger heads; wheel-arch recesses with lip highlights and mud
 * spray; curved-panel shading; hood/trunk panel gaps, fuel cap, side
 * indicators, blank grille badge; exhaust outlet + soot; brake discs,
 * lug nuts, rubber variation and contact-patch darkening on wheels;
 * moto exhaust pipe/muffler and engine fins. Quality Round 2's sharp
 * rendering is what makes this detail resolve at close range.
 *
 * Must be applied AFTER applyTint (uses its `tint` attribute declaration
 * and the vertex `color` gate). `limbs` says whether applyLimbMotion is
 * also on the material (moving traffic) — when false (parked vehicles)
 * this patch declares the limb/pivot/pivotX attributes itself; the
 * geometry always carries them.
 *
 * ROUND 110: brake caliper fixed at the rear-upper quadrant behind
 * the spokes + vented/swept/rust-ring disc detail (caliperProfile).
 *
 * Vehicle Completion additions: per-variant constants for the four car
 * bodies; blinking turn indicators (front/side/rear, plus moto plate
 * strips) driven by aAnim.z; night lens brightening + emissive glow
 * (uVehNight); and the close-range see-through pane — at close range
 * the near glass goes screen-door transparent head-on so the real
 * interior geometry (seats, dashboard, steering wheel) reads, with the
 * R2 silhouettes kept as the far-LOD fallback and the driver/passenger
 * silhouettes kept on the pane. Materials become DoubleSide so the far
 * pane's inner surface can act as the dark cabin backdrop.
 */
export function applyVehicleDetail(mat: THREE.Material, kind: VehicleKind, limbs: boolean, variant = 0) {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  const P = detailParamsFor(kind, variant);
  const f = (n: number) => n.toFixed(3);
  const hasGlass = P.glassY1 > P.glassY0;
  const hasLamps = P.lampX1 > P.lampX0;
  // Vehicle Round 2: Nepal is right-hand drive — the driver sits on the
  // vehicle's right, which is -x when forward is +z. 0 = no driver drawn
  // (two-wheelers/tempu carry real rider geometry instead). Vehicle
  // Completion: the silhouette aligns with each variant's real
  // steering-wheel geometry.
  const driverX = kind === 'bus' ? -0.7 : kind === 'truck' ? -0.55 : kind === 'car' ? (variant === 2 ? -0.4 : variant === 3 ? -0.37 : -0.38) : 0;
  // Vehicle Completion: DoubleSide so the glass see-through (near pane
  // discarded head-on at close range) can show the real interior
  // geometry and the far pane's dark inner surface. Closed body boxes
  // are unaffected (inner faces stay depth-hidden).
  mat.side = THREE.DoubleSide;
  const seamGLSL = P.seams.map((s) => `seam = max(seam, 1.0 - smoothstep(0.0, 0.014, abs(vp.z - ${f(s)})));`).join('\n      ');
  const handleGLSL = P.handleZ.map((hz) => `hnd = max(hnd, (1.0 - smoothstep(0.05, 0.075, abs(vp.z - ${f(hz)}))) * (1.0 - smoothstep(0.012, 0.022, abs(vp.y - ${f(P.handleY)}))));`).join('\n      ');
  const seatGLSL = P.seatZ.map((sz) => `hr = max(hr, (1.0 - smoothstep(0.10, 0.17, abs(vp.z - ${f(sz)}))) * smoothstep(${f(P.headrestY0 - 0.04)}, ${f(P.headrestY0 + 0.04)}, vp.y) * (1.0 - smoothstep(${f(P.headrestY1 - 0.05)}, ${f(P.headrestY1 + 0.05)}, vp.y)));`).join('\n      ');
  // Vehicle Round 2: wheel-arch recesses painted on the body side faces
  // (the body boxes have no arch cutouts — R1 honest limit; a dark recess
  // + lip highlight around each axle reads as the arch at close range).
  const archR = P.wheelR * 1.25;
  const archGLSL = P.wheelZ.map((wz) => `archD = min(archD, length(vec2(vp.y - ${f(P.wheelR)}, vp.z - ${f(wz)})));`).join('\n              ');
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uVehNight = VEH_NIGHT;
    shader.uniforms.uVehLamp = VEH_LAMP; // ROUND 129 rain/fog lamps
    // ROUND 96: live sky + wetness (shared visualUniforms, mono-
    // adjusted in CityScene.applySky; wet synced with real mode).
    // Glass/paint used to mirror hardcoded day-blue at midnight
    // and vehicles stayed dry while roads/foliage wetted (R95).
    shader.uniforms.uVehSkyHorizon = visualUniforms.uSkyHorizon;
    shader.uniforms.uVehSkyZenith = visualUniforms.uSkyZenith;
    shader.uniforms.uVehWet = visualUniforms.uWet;
    shader.uniforms.uVehTime = visualUniforms.uTime; // ROUND 127 wiper clock
    shader.uniforms.uVehRain = visualUniforms.uRain; // ROUND 127 live rain
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${limbs ? '' : 'attribute float limb;\n        attribute vec2 pivot;\n        attribute float pivotX;'}
        varying vec3 vVehPos;
        varying vec3 vVehNor;
        varying vec3 vVehViewNormal;
        varying vec3 vVehPivot;
        varying float vVehGlass;
        varying float vVehPaint;
        varying float vVehLimb;
        varying float vVehVar;
        varying float vVehVar2;
        varying float vVehInd;
        varying float vVehDoor;
        varying float vVehSteer;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vVehNor = objectNormal;`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
        // Vehicle Round 2: view-space normal (instance-aware) for the
        // fresnel clearcoat/glass reflections in the fragment detail.
        vVehViewNormal = transformedNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vVehLimb = limb;
        vVehPivot = vec3(pivotX, pivot.x, pivot.y);
        vVehPaint = (tint > 0.5 && tint < 1.5) ? 1.0 : 0.0;
        #ifdef USE_COLOR
          vVehGlass = (tint < 0.5 && color.b > color.r * 1.6 && color.r < 0.03) ? 1.0 : 0.0;
        #else
          vVehGlass = 0.0;
        #endif
        #ifdef USE_INSTANCING
          vVehVar = fract(sin(float(gl_InstanceID) * 78.233) * 12543.21);
          vVehVar2 = fract(sin(float(gl_InstanceID) * 39.425 + 17.17) * 24634.63);
        #else
          vVehVar = 0.5;
          vVehVar2 = 0.5;
        #endif
        // Vehicle Completion: turn-indicator signal (aAnim.z: sign =
        // side, magnitude = blink on/off). Parked vehicles have no
        // aAnim and stay dark.
        ${limbs ? 'vVehInd = aAnim.z;' : 'vVehInd = 0.0;'}
        // Completion Round 3: door openness 0..1 (aAnim.x hinge angle
        // for cars; parked vehicles have no aAnim and stay closed).
        ${limbs ? 'vVehDoor = clamp(abs(aAnim.x) / 0.7, 0.0, 1.0);' : 'vVehDoor = 0.0;'}
        // ROUND 136: road-wheel steer (aAnim.y) for the cabin wheel
        // + driver hands; parked vehicles stay straight and empty.
        ${limbs ? 'vVehSteer = clamp(aAnim.y, -0.55, 0.55);' : 'vVehSteer = 0.0;'}`,
      )
      .replace(
        '#include <project_vertex>',
        `vVehPos = transformed;
        #include <project_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vVehPos;
        varying vec3 vVehNor;
        varying vec3 vVehViewNormal;
        varying vec3 vVehPivot;
        varying float vVehGlass;
        varying float vVehPaint;
        varying float vVehLimb;
        varying float vVehVar;
        varying float vVehVar2;
        varying float vVehInd;
        varying float vVehDoor;
        varying float vVehSteer;
        uniform float uVehNight;
        uniform float uVehLamp;
        uniform vec3 uVehSkyHorizon;
        uniform vec3 uVehSkyZenith;
        uniform float uVehWet;
        uniform float uVehTime;
        uniform float uVehRain;
        vec3 vehGlow = vec3(0.0);
        float vehHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vehSeg(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a, ba = b - a;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
          return length(pa - ba * h);
        }
        float vehNoise(vec2 p) {
          vec2 i = floor(p), q = fract(p);
          q = q * q * (3.0 - 2.0 * q);
          return mix(mix(vehHash(i), vehHash(i + vec2(1.0, 0.0)), q.x), mix(vehHash(i + vec2(0.0, 1.0)), vehHash(i + vec2(1.0, 1.0)), q.x), q.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 vp = vVehPos;
          vec3 vn = normalize(vVehNor);
          float micro = 1.0 - smoothstep(25.0, 60.0, length(vViewPosition));
          // REALISM ROUND 6: contact shadow — the flat quad merged under
          // every moving vehicle is clipped to an ellipse here (detected
          // by its up-facing normal below wheel height; no body part has
          // an up-facing face under y 0.08) and darkened toward the
          // centre so the edge reads soft. Parked vehicles carry no quad.
          if (vn.y > 0.9 && vp.y < 0.08) {
            float ce = length(vec2(vp.x / ${f(P.contactHW)}, vp.z / ${f(P.contactHL)}));
            float caa = fwidth(ce) + 0.001;
            if (ce > 1.0 + caa) discard;
            float cedge = 1.0 - smoothstep(1.0 - caa * 2.0, 1.0, ce);
            // REALISM ROUND 8: night contact shadows soften — moonlight
            // and lamp pools are diffuse, so the blob lifts from the
            // hard daytime 0.4 toward 0.68 as uVehNight rises (same
            // uniform as the night lens glow; geometry unchanged).
            float cDark = mix(0.4, 0.68, uVehNight);
            diffuseColor.rgb *= mix(1.8, cDark, cedge);
          }
          // Vehicle Round 2: fresnel from the view-space normal — grazing
          // angles reflect the sky (clearcoat sheen on paint, env mirror
          // on glass), head-on angles show the surface/interior.
          vec3 vDir = normalize(vViewPosition);
          float fres = pow(1.0 - abs(dot(normalize(vVehViewNormal), vDir)), 3.0);
          // Vehicle Completion: indicator blink state for this fragment's
          // side (+x = vehicle left; vVehInd > 0 = left turn signalling).
          float indOn = (vp.x * sign(vVehInd) > 0.0) ? abs(vVehInd) : 0.0;
          ${hasGlass ? `
          if (vVehGlass > 0.5) {
            // Glass (Round 2): dark interior with silhouettes, mixed
            // toward a sky/ground environment gradient by fresnel —
            // head-on you see seats/driver/dashboard, at grazing angles
            // the pane mirrors the sky. Frames stay dark rubber.
            float gy = clamp((vp.y - ${f(P.glassY0)}) / ${f(P.glassY1 - P.glassY0)}, 0.0, 1.0);
            vec3 interior = mix(vec3(0.028, 0.030, 0.036), vec3(0.055, 0.062, 0.075), gy);
            interior *= mix(vec3(0.92, 1.0, 1.08), vec3(1.06, 1.0, 0.88), vVehVar);
            float shade = 1.0;
            // Vehicle Completion: silhouette mask that stays painted on
            // the pane even when it goes see-through (driver/passengers
            // are shapes on the glass; seats/dash are real geometry).
            float vehKeep = 0.0;
            float vehCleared = 0.0; // ROUND 127 wiper-cleared sector
            // Interior silhouettes: dashboard band on the windshield,
            // seat backs + headrests behind the side glass.
            if (vn.z > 0.5) {
              shade *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.22, vp.y - ${f(P.glassY0)}));
              // Windscreen wipers (close range only). ROUND 127:
              // moving traffic sweeps in live rain — drizzle
              // intermittent with a parked pause, heavy rain
              // near-continuous, per-vehicle phase (vVehVar) so a
              // queue never sweeps in lockstep; parked vehicles
              // (engine off) keep blades parked. Constants mirror
              // npcWiperSweepFor. The swept sector also clears the
              // R96 rain runnels (vehCleared, used below).
              float wiperAng = 0.0;
              ${limbs ? `
              if (uVehRain > 0.04) {
                float wRate = 0.35 + 0.85 * uVehRain;
                float wDuty = 0.35 + 0.65 * min(1.0, uVehRain * 1.6);
                float wCyc = fract(uVehTime * wRate + vVehVar);
                if (wCyc < wDuty) {
                  float wP = wCyc / wDuty;
                  float wTri = wP < 0.5 ? wP * 2.0 : 2.0 - wP * 2.0;
                  wiperAng = 1.15 * wTri * wTri * (3.0 - 2.0 * wTri);
                }
              }` : ''}
              float wCos = cos(wiperAng), wSin = sin(wiperAng);
              vec2 wDir = vec2(0.423 * wCos - 0.906 * wSin, 0.423 * wSin + 0.906 * wCos);
              vec2 wNor = vec2(0.906 * wCos + 0.423 * wSin, 0.906 * wSin - 0.423 * wCos);
              float wiper = 0.0;
              for (int wi = 0; wi < 2; wi++) {
                float wb = wi == 0 ? ${f(driverX - 0.06)} : ${f(driverX + 0.52)};
                vec2 wq = vec2(vp.x - wb, vp.y - ${f(P.glassY0)});
                float wd = abs(dot(wq, wNor));
                float wl = dot(wq, wDir);
                wiper = max(wiper, (1.0 - smoothstep(0.006, 0.018, wd)) * step(0.0, wl) * (1.0 - smoothstep(0.36, 0.46, wl)));
                ${limbs ? `
                float wAng = atan(wq.y, wq.x);
                vehCleared = max(vehCleared, step(1.134, wAng) * step(wAng, 2.284)
                  * (1.0 - smoothstep(0.40, 0.48, length(wq))) * step(0.04, uVehRain));` : ''}
              }
              shade *= 1.0 - 0.65 * wiper * micro;
              // Rearview mirror at the top centre of the windscreen.
              float mir = step(abs(vp.x), 0.11) * step(${f(P.glassY1 - 0.16)}, vp.y) * step(vp.y, ${f(P.glassY1 - 0.05)});
              shade *= 1.0 - 0.55 * mir * micro;
              // REALISM ROUND 3: tinted sun strip across the top of the
              // windscreen on a per-vehicle hash subset (common local
              // fitment; parametric, no markings).
              float sunStrip = step(0.45, vVehVar) * smoothstep(0.80, 0.86, gy);
              shade *= 1.0 - 0.35 * sunStrip;
              // ROUND 113 interior through the windscreen: twin sun
              // visors folded at the top corners and dashboard vent
              // slits. Plain shapes only, micro-faded.
              float visor = step(0.86, gy) * step(gy, 0.97)
                * step(0.18, abs(vp.x)) * step(abs(vp.x), 0.62);
              shade *= 1.0 - 0.42 * visor * micro;
              float vent = step(0.06, vp.y - ${f(P.glassY0)}) * step(vp.y - ${f(P.glassY0)}, 0.16)
                * step(0.5, fract(abs(vp.x) * 9.0)) * step(abs(vp.x), 0.55);
              shade *= 1.0 - 0.30 * vent * micro;
              ${driverX !== 0 && limbs ? `
              // Driver (moving traffic only — parked vehicles stay empty):
              // steering-wheel ring + head/shoulders silhouette.
              float swD = length(vec2(vp.x - ${f(driverX)}, (vp.y - ${f(P.glassY0 + 0.30)}) * 1.35));
              float swheel = 1.0 - smoothstep(0.012, 0.032, abs(swD - 0.165));
              float dHead = 1.0 - smoothstep(0.07, 0.11, length(vec2(vp.x - ${f(driverX)}, vp.y - ${f(P.glassY0 + 0.44)})));
              float dSh = step(abs(vp.x - ${f(driverX)}), 0.19) * step(${f(P.glassY0 + 0.06)}, vp.y) * step(vp.y, ${f(P.glassY0 + 0.36)});
              shade *= 1.0 - (0.6 * swheel + 0.62 * max(dHead, dSh)) * micro;
              vehKeep = max(vehKeep, max(swheel, max(dHead, dSh)));
              // ROUND 113 seatbelt: diagonal strap shoulder-to-hip
              // across the driver silhouette, kept on the pane.
              float beltD = abs((vp.x - ${f(driverX)}) * 0.8 + (vp.y - ${f(P.glassY0 + 0.22)}) * 0.6);
              float belt = (1.0 - smoothstep(0.018, 0.034, beltD))
                * step(${f(P.glassY0 + 0.05)}, vp.y) * step(vp.y, ${f(P.glassY0 + 0.42)});
              shade *= 1.0 - 0.55 * belt * micro;
              vehKeep = max(vehKeep, belt);
              // ROUND 136 driver hands on the wheel (driverWheelFor
              // mirror): the cabin wheel turns with the real
              // road-wheel steer (vVehSteer, rack ratio baked per
              // kind) and both hands ride the rim from 9-and-3,
              // forearms reaching from the shoulders. Spokes + hub
              // rotate inside the R2 ring so the turn reads even
              // before the hands resolve. Silhouette only, kept on
              // the pane like the head/shoulders.
              float wheelAng136 = vVehSteer * ${f(driverX === -0.7 ? 3.4 : driverX === -0.55 ? 3.2 : 2.6)};
              vec2 wc136 = vec2(${f(driverX)}, ${f(P.glassY0 + 0.30)});
              vec2 lh136 = wc136 + vec2(0.165 * cos(wheelAng136), -0.165 * sin(wheelAng136) / 1.35);
              vec2 rh136 = wc136 + vec2(-0.165 * cos(wheelAng136), 0.165 * sin(wheelAng136) / 1.35);
              float hand136 = max(
                1.0 - smoothstep(0.030, 0.052, length(vec2(vp.x - lh136.x, (vp.y - lh136.y) * 1.2))),
                1.0 - smoothstep(0.030, 0.052, length(vec2(vp.x - rh136.x, (vp.y - rh136.y) * 1.2))));
              float arm136 = max(
                1.0 - smoothstep(0.022, 0.045, vehSeg(vp.xy, vec2(${f(driverX + 0.17)}, ${f(P.glassY0 + 0.30)}), lh136)),
                1.0 - smoothstep(0.022, 0.045, vehSeg(vp.xy, vec2(${f(driverX - 0.17)}, ${f(P.glassY0 + 0.30)}), rh136)));
              float spoke136 = (1.0 - smoothstep(0.010, 0.026, vehSeg(vp.xy, lh136, rh136)))
                * step(swD, 0.165);
              float hub136 = 1.0 - smoothstep(0.028, 0.048, swD);
              shade *= 1.0 - (0.62 * hand136 + 0.50 * arm136 + 0.55 * max(spoke136, hub136)) * micro;
              vehKeep = max(vehKeep, max(hand136, max(arm136, max(spoke136, hub136))));` : ''}
            }
            if (vn.z < -0.5) {
              // Rear glass: two headrest bumps seen from behind.
              float rh = (1.0 - smoothstep(0.09, 0.19, abs(abs(vp.x) - ${f(Math.abs(driverX) || 0.38)}))) * smoothstep(${f(P.headrestY0 - 0.04)}, ${f(P.headrestY0 + 0.04)}, vp.y) * (1.0 - smoothstep(${f(P.headrestY1 - 0.05)}, ${f(P.headrestY1 + 0.05)}, vp.y));
              shade *= 1.0 - 0.45 * rh * micro;
              // ROUND 113 parcel-shelf band under the rear glass,
              // so the rear pane has furniture depth.
              float shelf = 1.0 - smoothstep(0.0, 0.14, vp.y - ${f(P.glassY0)});
              shade *= 1.0 - 0.38 * shelf * micro;
            }
            if (abs(vn.x) > 0.5) {
              shade *= 1.0 - 0.30 * (1.0 - smoothstep(0.0, 0.35, vp.y - ${f(P.glassY0)}));
              ${P.seatZ.length ? `float hr = 0.0;\n              ${seatGLSL}\n              shade *= 1.0 - 0.5 * hr;` : ''}
              ${driverX !== 0 && limbs && P.seatZ.length ? `
              float dHeadS = 1.0 - smoothstep(0.06, 0.10, length(vec2(vp.z - ${f(P.seatZ[0])}, vp.y - ${f(P.headrestY1 + 0.10)})));
              shade *= 1.0 - 0.45 * dHeadS * micro;
              vehKeep = max(vehKeep, dHeadS);` : ''}
              ${P.busWindows ? `
              float pd = abs(fract((vp.z - ${f(P.glassZ0)}) / 1.15 + 0.5) - 0.5) * 1.15;
              shade *= 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.035, pd));
              float hb = smoothstep(${f(P.headrestY0 - 0.03)}, ${f(P.headrestY0 + 0.07)}, vp.y) * (1.0 - smoothstep(${f(P.headrestY1 - 0.05)}, ${f(P.headrestY1 + 0.07)}, vp.y)) * (0.5 + 0.5 * sin((vp.z - ${f(P.glassZ0)}) * 5.464));
              shade *= 1.0 - 0.35 * hb;
              // Passenger heads above the headrests, hash-occupied seats.
              float seatI = floor((vp.z - ${f(P.glassZ0)}) / 0.55);
              float occ = step(0.4, vehHash(vec2(seatI, 3.7)));
              float pHead = (1.0 - smoothstep(0.06, 0.11, length(vec2(fract((vp.z - ${f(P.glassZ0)}) / 0.55) * 0.55 - 0.275, vp.y - ${f(P.headrestY1 + 0.13)})))) * occ;
              shade *= 1.0 - 0.4 * pHead * micro;
              vehKeep = max(vehKeep, pHead);` : ''}
            }
            // R85: per-vehicle glass tint, B-pillar band on side
            // glass, rear defroster lines + high brake light, and a
            // bright chrome/rubber edge so panes read as fitted
            // glazing, not a painted band.
            interior *= vec3(0.92 + 0.16 * vVehVar2, 0.96 + 0.08 * vVehVar, 1.04 - 0.12 * vVehVar2);
            if (abs(vn.x) > 0.5) {
              float bpillar = 1.0 - smoothstep(0.03, 0.06, abs(vp.z - ${f((P.glassZ0 + P.glassZ1) / 2)}));
              shade *= 1.0 - 0.55 * bpillar * micro;
            }
            if (vn.z < -0.5) {
              float defrost = (0.5 + 0.5 * sin(vp.y * 90.0)) * micro;
              shade *= 1.0 - 0.12 * defrost;
              float hbl = step(abs(vp.x), 0.22) * smoothstep(0.90, 0.94, gy) * (1.0 - smoothstep(0.97, 1.0, gy));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.03, 0.03), hbl * 0.8);
              vehGlow += hbl * vec3(1.0, 0.07, 0.05) * max(uVehNight, uVehLamp) * 0.7;
            }
            // R96: pane mirrors the LIVE sky (dusk orange, overcast
            // grey, night-dark, mono tint) instead of hardcoded
            // day-blue; ground bounce stays warm-neutral dark.
            vec3 env = mix(vec3(0.045, 0.042, 0.040) * (0.35 + 0.65 * (1.0 - uVehNight)),
              mix(uVehSkyHorizon * 0.42, uVehSkyZenith * 0.60, gy), 0.25 + 0.75 * gy);
            vec3 gcol = mix(interior * shade, env, 0.22 + 0.70 * fres);
            float edgeD = min(min(vp.y - ${f(P.glassY0)}, ${f(P.glassY1)} - vp.y), min(vp.z - ${f(P.glassZ0)}, ${f(P.glassZ1)} - vp.z));
            gcol *= 0.5 + 0.5 * smoothstep(0.0, 0.07, edgeD);
            gcol += (1.0 - smoothstep(0.0, 0.025, abs(edgeD - 0.035))) * vec3(0.10, 0.11, 0.12) * (0.4 + fres) * micro;
            // R96 rain on glass: vertical runnels + speckle while
            // wet (micro-faded, seeded per vehicle), dry = untouched.
            if (uVehWet > 0.001) {
              float runnel = smoothstep(0.72, 0.95, vehNoise(vec2((vp.x + vp.z) * 26.0 + vVehVar * 31.0, vp.y * 3.0)));
              float speckle = step(0.86, vehNoise(vec2((vp.x + vp.z) * 90.0, vp.y * 90.0 + vVehVar2 * 47.0)));
              gcol += (runnel * 0.05 + speckle * 0.07) * uVehWet * micro * (0.4 + fres) * (1.0 - 0.85 * vehCleared); // ROUND 127 swept arc stays clear
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, gcol, 0.94);
            ${limbs ? `
            // Vehicle Completion: real interior geometry behind the
            // glass. At close range the NEAR pane goes see-through
            // head-on (screen-door by fresnel) so the modelled seats,
            // dashboard and steering wheel read; grazing angles keep
            // the reflective pane; far away (micro→0) the pane stays
            // opaque with the R2 silhouettes (far-LOD fallback). The
            // FAR pane's inner surface is a dark cabin backdrop.
            // Driver/passenger silhouettes stay on the pane (vehKeep).
            // Completion Round 3: interleaved-gradient ordered dither
            // (finer than the old per-pixel hash) and, within ~8 m,
            // the discard fraction rises to 1.0 — at road level the
            // head-on pane is fully clear, no speckle over the
            // interior; the fresnel gate still keeps grazing angles
            // reflective, and far behaviour is unchanged.
            float vehNdv = dot(normalize(vVehViewNormal), vDir);
            if (vehNdv <= 0.0) {
              diffuseColor.rgb = vec3(0.015, 0.016, 0.020);
            } else {
              float vehSee = (1.0 - smoothstep(0.12, 0.50, fres)) * micro;
              float vehNear = 1.0 - smoothstep(3.0, 8.0, length(vViewPosition));
              float vehIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
              if (vehIgn < vehSee * (1.0 - vehKeep) * mix(0.94, 1.0, vehNear)) discard;
            }` : ''}
          }` : ''}
          if (vVehPaint > 0.5) {
            // Road dust low on the body + faint scratch/wear noise.
            float dust = (1.0 - smoothstep(0.02, 0.55, vp.y)) * (0.7 + 0.3 * vehNoise(vp.xz * 2.5 + vp.yy * 1.7));
            // R96: Terai road dust is pale tan — it LIGHTENS dark
            // paint and dulls light paint (multiply-dark alone was
            // invisible on dark cars, read as grime on white ones).
            // Rain washes it off the upper dust band first.
            float dustAmt = dust * (0.35 + 0.45 * vVehVar) * (1.0 - uVehWet * 0.75);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.27), dustAmt * 0.38);
            diffuseColor.rgb *= 1.0 - 0.10 * dust * (0.6 + 0.7 * vVehVar);
            // R96 wet paint: rain darkens + saturates the body the
            // way it darkens roads/foliage (R95) — vehicles were dry.
            diffuseColor.rgb *= 1.0 - uVehWet * 0.16;
            // R85: seeded paint value/hue shift + vertical dirt
            // streaks below panel edges — neighbours never identical.
            diffuseColor.rgb *= vec3(0.94 + 0.12 * vVehVar2, 0.97 + 0.06 * vVehVar, 1.03 - 0.08 * vVehVar2);
            float streak = (1.0 - smoothstep(0.0, 0.75, vp.y)) * smoothstep(0.55, 0.85, vehNoise(vec2(vp.z * 9.0 + vVehVar2 * 40.0, vp.x * 9.0)));
            diffuseColor.rgb *= 1.0 - 0.13 * streak * (0.4 + 0.6 * vVehVar) * micro;
            diffuseColor.rgb *= 1.0 - 0.045 * micro * mix(0.5, vehNoise(vp.xy * 34.0 + vp.zz * 21.0), clamp(1.0 - max(fwidth(vp.x), fwidth(vp.y)) * 34.0 * 1.2, 0.0, 1.0));
            // Vehicle Round 2: clearcoat-style fresnel sheen + metallic
            // flake sparkle (hash subset of vehicles; fwidth-faded so it
            // never sparkles at distance) — paint stops reading as flat
            // plastic at close range.
            // R96: clearcoat sheen takes the live sky colour (warm
            // at dusk, near-zero at night) and strengthens wet.
            diffuseColor.rgb += fres * uVehSkyZenith * 0.11 * (0.5 + 0.6 * vVehVar) * (1.0 + uVehWet * 0.9);
            // R106 horizon reflection: side panels mirror the bright
            // horizon band at shoulder height, top panels mirror sky;
            // uniform fresnel alone still read flat/plastic close up.
            float horizonBand = exp(-pow((vn.y - 0.08) / 0.34, 2.0));
            float shoulder = ${P.sillY > 0 ? `exp(-pow((vp.y - ${f(P.sillY * 0.82)}) / 0.16, 2.0)) * step(0.5, abs(vn.x))` : '0.0'};
            diffuseColor.rgb += (uVehSkyHorizon * horizonBand * (0.05 + 0.10 * fres)
              + uVehSkyHorizon * shoulder * (0.04 + 0.08 * fres)
              + uVehSkyZenith * pow(max(vn.y, 0.0), 2.0) * (0.04 + 0.09 * fres))
              * (0.6 + 0.5 * vVehVar) * (1.0 + 0.8 * uVehWet);
            float metallic = step(0.4, vVehVar);
            float flakeFade = clamp(1.0 - max(fwidth(vp.x), fwidth(vp.z)) * 150.0, 0.0, 1.0);
            diffuseColor.rgb *= 1.0 + (vehNoise(vp.xz * 150.0 + vp.yy * 130.0) - 0.5) * 0.09 * flakeFade * metallic * micro;
            // Curved-panel shading: a soft highlight rolling across the
            // panel mid-height, darker at the panel edges, so flat box
            // sides read as pressed steel rather than slabs.
            ${P.sillY > 0 ? `
            if (abs(vn.x) > 0.5) {
              float panelT = clamp((vp.y - 0.30) / ${f(Math.max(P.sillY - 0.30, 0.05))}, 0.0, 1.0);
              diffuseColor.rgb *= 0.93 + 0.11 * sin(panelT * 3.14159);
            }` : ''}
            // Underbody contact shading: the lowest band of the body sits
            // in its own shadow (with GTAO this grounds the vehicle).
            diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.28, 0.5, vp.y));
            // ROUND 113 age/wear: sun-bleached roof/bonnet on the
            // older subset, wax water-beading speckle on up-facing
            // paint while wet, primer-grey stone chips low on the
            // flanks. Micro-faded, no markings invented.
            float bleach = step(0.68, vVehVar) * pow(max(vn.y, 0.0), 2.0);
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * 1.22 + vec3(0.035, 0.032, 0.026), bleach * 0.55);
            float bead = step(0.90, vehNoise(vp.xz * 85.0 + vp.yy * 60.0))
              * pow(max(vn.y, 0.0), 2.0) * uVehWet;
            diffuseColor.rgb += bead * vec3(0.10, 0.11, 0.12) * micro;
            float primer = (1.0 - smoothstep(0.32, 0.62, vp.y))
              * step(0.93, vehNoise(vp.yz * 70.0 + vp.xx * 41.0)) * step(0.5, vVehVar2);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.31, 0.29), primer * 0.7 * micro);
            if (abs(vn.x) > 0.5) {
              ${P.door ? `
              // Completion Round 3: open-door aperture — while the
              // kerb-side door panel (tag 7, proud of this face) is
              // swung open, the body face behind it reads as the dark
              // doorway. The panel itself (vp.x beyond the face) keeps
              // its body colour.
              float doorRect = step(${f(P.door.z0)}, vp.z) * step(vp.z, ${f(P.door.z1)}) * step(${f(P.door.y0)}, vp.y) * step(vp.y, ${f(P.door.y1)}) * step(0.5, vp.x) * step(vp.x, ${f(P.door.halfW + 0.005)});
              diffuseColor.rgb *= 1.0 - 0.78 * doorRect * vVehDoor;` : ''}
              ${P.seams.length ? `
              float seam = 0.0;
              ${seamGLSL}
              float sill = (1.0 - smoothstep(0.0, 0.012, abs(vp.y - ${f(P.sillY)}))) * step(${f(Math.min(...P.seams))}, vp.z) * step(vp.z, ${f(Math.max(...P.seams))});
              diffuseColor.rgb *= 1.0 - 0.38 * max(seam, sill);
              // R96 panel-gap depth: a hairline highlight on the
              // sunward edge of each shut line (gap has two walls,
              // not one painted stripe). Offset toward +z/+y.
              float seamHi = 0.0;
              ${P.seams.map((sz) => `seamHi = max(seamHi, 1.0 - smoothstep(0.0, 0.010, abs(vp.z - ${f(sz + 0.016)})));`).join('\n              ')}
              float sillHi = (1.0 - smoothstep(0.0, 0.010, abs(vp.y - ${f(P.sillY + 0.016)}))) * step(${f(Math.min(...P.seams))}, vp.z) * step(vp.z, ${f(Math.max(...P.seams))});
              diffuseColor.rgb *= 1.0 + 0.10 * max(seamHi, sillHi) * micro;` : ''}
              ${P.handleZ.length ? `
              float hnd = 0.0;
              ${handleGLSL}
              diffuseColor.rgb *= 1.0 - 0.5 * hnd;` : ''}
              ${P.sillY > 0 ? `
              // OVERHAUL PHASE 3: side rubbing strip + pressed
              // character crease + lower stone-chip band, so the
              // flank reads as layered panels close up (shader-only,
              // zero triangles, distance-faded by micro).
              float rubStrip = (1.0 - smoothstep(0.028, 0.05, abs(vp.y - ${f(P.sillY * 0.62)}))) * step(0.34, vp.y);
              diffuseColor.rgb *= 1.0 - 0.34 * rubStrip * micro;
              float crease = 1.0 - smoothstep(0.0, 0.02, abs(vp.y - ${f(P.sillY * 0.84)}));
              diffuseColor.rgb *= 1.0 + 0.07 * crease * micro;
              float chip = (1.0 - smoothstep(0.3, 0.48, vp.y)) * step(0.62, vehNoise(vp.yz * 46.0));
              diffuseColor.rgb *= 1.0 - 0.16 * chip * micro;` : ''}
              ${P.cargoSeams ? `
              float cd = abs(fract((vp.z + 3.8) / 1.3 + 0.5) - 0.5) * 1.3;
              float cs = (1.0 - smoothstep(0.0, 0.02, cd)) * step(vp.z, 1.4) * step(0.55, vp.y);
              diffuseColor.rgb *= 1.0 - 0.3 * cs;` : ''}
              ${P.wheelZ.length ? `
              // Vehicle Round 2: wheel-arch recesses — dark wheel well +
              // pressed lip highlight around each axle, mud spray fanned
              // behind the rear wheel. Band-limited with fwidth.
              float archD = 1e5;
              ${archGLSL}
              float archAa = max(fwidth(archD), 0.004) * 1.5;
              float archIn = 1.0 - smoothstep(${f(archR)} - archAa, ${f(archR)} + archAa, archD);
              // R106 arch depth gradient: crown darkest, easing to lip.
              diffuseColor.rgb *= 1.0 - archIn * (0.45 + 0.40 * pow(max(0.0, 1.0 - archD / ${f(archR)}), 0.65));
              float archLip = 1.0 - smoothstep(0.0, 0.028 + archAa, abs(archD - ${f(archR + 0.02)}));
              diffuseColor.rgb *= 1.0 + 0.10 * archLip * (1.0 - archIn);
              float sprayT = ${f(P.wheelZ[P.wheelZ.length - 1])} - vp.z;
              float spray = smoothstep(0.05, 0.45, sprayT) * (1.0 - smoothstep(0.55, 1.15, sprayT)) * (1.0 - smoothstep(0.08, 0.7, vp.y)) * (0.5 + 0.5 * vehNoise(vp.yz * 6.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.62, 0.5), spray * 0.55 * (0.5 + 0.6 * vVehVar));` : ''}
              ${P.fuelCap ? `
              // Fuel filler cap on the +x rear quarter (ring + lid).
              float fcD = length(vec2(vp.y - ${f(P.fuelCap.y)}, vp.z - ${f(P.fuelCap.z)}));
              float fc = (1.0 - smoothstep(0.006, 0.016, abs(fcD - 0.07))) * step(0.5, vp.x);
              diffuseColor.rgb *= 1.0 - 0.4 * fc * micro;` : ''}
              ${P.indicatorZ ? `
              // Side indicator on the front fender (blinks while turning).
              float sInd = step(abs(vp.z - ${f(P.indicatorZ)}), 0.05) * step(abs(vp.y - ${f(P.sillY > 0 ? P.sillY - 0.22 : 0.72)}), 0.028);
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.5, 0.26, 0.05), vec3(1.15, 0.52, 0.06), indOn), sInd * 0.85 * micro);
              vehGlow += sInd * indOn * vec3(1.0, 0.45, 0.05) * (0.35 + uVehNight * 0.9) * micro;` : ''}
              ${P.wheelZ.length ? `
              // ROUND 113 mudflap: dark rubber flap hanging behind
              // the rearmost wheel on the flank.
              float flap = step(${f(P.wheelZ[P.wheelZ.length - 1] - 0.62)}, vp.z)
                * step(vp.z, ${f(P.wheelZ[P.wheelZ.length - 1] - 0.40)})
                * step(0.06, vp.y) * step(vp.y, 0.42);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.042, 0.04), flap * 0.92 * micro);
              ` : ''}
              ${kind === 'bus' || kind === 'truck' ? `
              // R85: amber side marker lamps along the flank;
              // bus luggage-door outlines / truck side-guard rail.
              float marker = step(abs(fract(vp.z / 2.2 + 0.5) - 0.5) * 2.2, 0.07) * step(abs(vp.y - 0.62), 0.035);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.3, 0.05), marker * 0.9);
              vehGlow += marker * vec3(1.0, 0.5, 0.08) * max(uVehNight, uVehLamp) * 0.7;
              ${kind === 'bus' ? `
              float lugD = abs(fract((vp.z + 4.4) / 2.2 + 0.5) - 0.5) * 2.2;
              float lug = max(1.0 - smoothstep(0.0, 0.02, lugD), 1.0 - smoothstep(0.0, 0.02, abs(vp.y - 1.25))) * step(0.45, vp.y) * step(vp.y, 1.3) * step(vp.z, 3.4);
              diffuseColor.rgb *= 1.0 - 0.32 * lug * micro;
              // ROUND 113 plain side route board by the front door
              // (blank panel + frame, never lettering) and a rub
              // rail along the lower flank.
              float routeBd = step(3.85, vp.z) * step(vp.z, 4.75)
                * step(1.28, vp.y) * step(vp.y, 1.58);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.70, 0.64), routeBd * 0.85 * micro);
              float routeFr = routeBd * max(1.0 - smoothstep(0.0, 0.02, min(vp.z - 3.85, 4.75 - vp.z)),
                1.0 - smoothstep(0.0, 0.02, min(vp.y - 1.28, 1.58 - vp.y)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10), routeFr * 0.8 * micro);
              diffuseColor.rgb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.025, abs(vp.y - 0.42))) * micro;` : `
              float guard = (1.0 - smoothstep(0.0, 0.03, abs(vp.y - 0.55))) * step(vp.z, 1.4);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16), guard * 0.8 * micro);
              float rib = (0.5 + 0.5 * sin(vp.z * 24.0)) * step(vp.z, 1.4) * step(0.9, vp.y);
              diffuseColor.rgb *= 1.0 - 0.10 * rib * micro;
              // ROUND 113 cargo tarpaulin character on the upper
              // box: horizontal seam, diagonal tie ropes and a
              // dustier sun-faded tarp tone above the side rail.
              float tarp = step(vp.z, 1.4) * step(1.85, vp.y);
              diffuseColor.rgb = mix(diffuseColor.rgb,
                diffuseColor.rgb * vec3(0.92, 0.90, 0.84) + vec3(0.02), tarp * 0.5);
              float tarpSeam = tarp * (1.0 - smoothstep(0.0, 0.02, abs(vp.y - 2.55)));
              diffuseColor.rgb *= 1.0 - 0.30 * tarpSeam * micro;
              float rope = tarp * (1.0 - smoothstep(0.0, 0.03,
                abs(fract((vp.z + vp.y * 0.55) / 1.3) - 0.5) * 1.3));
              diffuseColor.rgb *= 1.0 - 0.34 * rope * micro;`}` : ''}
              ${kind === 'tempu' ? `
              // R85 tempu: side panel seam, bench-back top edge and
              // canopy drip trim on the open flank.
              float tSeam = max(1.0 - smoothstep(0.0, 0.014, abs(vp.y - 0.62)), 1.0 - smoothstep(0.0, 0.014, abs(vp.z + 0.2)));
              diffuseColor.rgb *= 1.0 - 0.3 * tSeam * micro;
              float bench = step(0.95, vp.y) * step(vp.y, 1.12) * step(vp.z, -0.55);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.07, 0.06), bench * 0.7 * micro);
              // ROUND 113 canopy canvas: stitched seam + sun-faded
              // tone on the canopy flank above the open side.
              float canopy = step(1.55, vp.y) * step(vp.z, 0.9);
              float stitch = canopy * step(0.5, fract(vp.z * 14.0))
                * (1.0 - smoothstep(0.0, 0.02, abs(vp.y - 1.68)));
              diffuseColor.rgb *= 1.0 - 0.35 * stitch * micro;
              diffuseColor.rgb = mix(diffuseColor.rgb,
                diffuseColor.rgb * 1.14 + vec3(0.02), canopy * step(0.6, vVehVar) * 0.5);` : ''}
            }
            ${P.hood || P.trunk ? `
            if (vn.y > 0.5) {
              // Vehicle Round 2: hood/trunk panel-gap lines on the top
              // face (two longitudinal seams + the shut edge).
              ${P.hood ? `
              float hoodGap = (1.0 - smoothstep(0.0, 0.014, abs(abs(vp.x) - ${f(P.hood.half)}))) * step(${f(P.hood.z0)}, vp.z) * step(vp.z, ${f(P.hood.z1)});
              hoodGap = max(hoodGap, (1.0 - smoothstep(0.0, 0.014, abs(vp.z - ${f(P.hood.z1)}))) * step(abs(vp.x), ${f(P.hood.half)}));
              diffuseColor.rgb *= 1.0 - 0.35 * hoodGap;` : ''}
              ${P.trunk ? `
              float trunkGap = (1.0 - smoothstep(0.0, 0.014, abs(abs(vp.x) - ${f(P.trunk.half)}))) * step(${f(P.trunk.z0)}, vp.z) * step(vp.z, ${f(P.trunk.z1)});
              trunkGap = max(trunkGap, (1.0 - smoothstep(0.0, 0.014, abs(vp.z - ${f(P.trunk.z0)}))) * step(abs(vp.x), ${f(P.trunk.half)}));
              diffuseColor.rgb *= 1.0 - 0.35 * trunkGap;` : ''}
            }` : ''}
            ${hasLamps ? `
            if (vn.z > 0.5 && vp.z > ${f(P.frontZ - 0.06)}) {
              float lamp = step(${f(P.lampX0)}, abs(vp.x)) * step(abs(vp.x), ${f(P.lampX1)}) * step(${f(P.lampY0)}, vp.y) * step(vp.y, ${f(P.lampY1)});
              float refl = lamp * (1.0 - smoothstep(0.0, 0.09, length(vec2(abs(vp.x) - ${f((P.lampX0 + P.lampX1) / 2)}, vp.y - ${f((P.lampY0 + P.lampY1) / 2)}))));
              // Vehicle Completion: lenses brighten and glow at night.
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.58, 0.6) * (1.0 + uVehNight * 0.7), lamp * 0.9);
              diffuseColor.rgb += refl * vec3(0.25) * (1.0 + uVehNight * 1.5);
              // R96 lens depth: fluted ribs across the lens, a dark
              // housing gasket at the lamp border and faceted
              // reflector shading — the lens was one flat wash with
              // a painted circle (plastic tell at close range).
              float flute = 0.5 + 0.5 * sin(abs(vp.x) * 210.0);
              diffuseColor.rgb *= 1.0 - lamp * (0.10 + 0.08 * flute) * micro;
              float lampEdge = lamp * max(
                1.0 - smoothstep(0.0, 0.018, min(abs(vp.x) - ${f(P.lampX0)}, ${f(P.lampX1)} - abs(vp.x))),
                1.0 - smoothstep(0.0, 0.018, min(vp.y - ${f(P.lampY0)}, ${f(P.lampY1)} - vp.y)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.05, 0.055), lampEdge * 0.85 * micro);
              float facet = step(0.5, fract(abs(vp.x) * 14.0)) * step(0.5, fract(vp.y * 14.0));
              diffuseColor.rgb += lamp * facet * vec3(0.035) * micro * (0.5 + fres);
              vehGlow += lamp * vec3(1.0, 0.95, 0.78) * max(uVehNight, uVehLamp) * 1.35;
              // ROUND 113 lamp ageing: yellowed lens on the older
              // subset, condensation fog low in the housing on the
              // damp subset — fresh lamps untouched.
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.44, 0.26),
                lamp * step(0.62, vVehVar2) * 0.38 * micro);
              float cond = lamp * step(0.8, vVehVar)
                * (1.0 - smoothstep(${f(P.lampY0)}, ${f((P.lampY0 + P.lampY1) / 2)}, vp.y))
                * (0.5 + 0.5 * vehNoise(vp.xy * 60.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.68), cond * 0.45 * micro);
              float ind = step(${f(P.lampX1)}, abs(vp.x)) * step(abs(vp.x), ${f(P.lampX1 + 0.07)}) * step(${f(P.lampY0)}, vp.y) * step(vp.y, ${f(P.lampY1)});
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.45, 0.22, 0.04), vec3(1.15, 0.52, 0.06), indOn), ind * 0.9);
              vehGlow += ind * indOn * vec3(1.0, 0.45, 0.05) * (0.35 + uVehNight * 0.9);
              // R85: DRL strip across the lamp top, projector rings,
              // fog lamps low in the bumper, bumper shut seam and a
              // PLAIN plate recess (no text/livery invented).
              float drl = lamp * smoothstep(${f(P.lampY1 - 0.045)}, ${f(P.lampY1 - 0.02)}, vp.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.9, 0.95), drl * 0.9);
              vehGlow += drl * vec3(0.9, 0.95, 1.0) * (0.25 + uVehNight * 1.1);
              float proj = lamp * (1.0 - smoothstep(0.0, 0.02, abs(length(vec2(abs(vp.x) - ${f((P.lampX0 + P.lampX1) / 2)}, (vp.y - ${f((P.lampY0 + P.lampY1) / 2)}) * 1.4)) - 0.055)));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.2, 0.24), proj * 0.85 * micro);
              float fog = (1.0 - smoothstep(0.05, 0.075, length(vec2(abs(vp.x) - ${f(P.lampX1 - 0.08)}, (vp.y - 0.34) * 1.5)))) * step(0.2, vp.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.62, 0.6), fog * 0.9);
              vehGlow += fog * vec3(1.0, 0.92, 0.7) * max(uVehNight, uVehLamp) * 0.8;
              float bSeam = 1.0 - smoothstep(0.0, 0.012, abs(vp.y - 0.46));
              diffuseColor.rgb *= 1.0 - 0.3 * bSeam * micro;
              float plateRecess = step(abs(vp.x), 0.27) * step(0.26, vp.y) * step(vp.y, 0.42);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), plateRecess * 0.55 * micro);
              ${P.grilleHalf > 0 ? `
              float grille = step(abs(vp.x), ${f(P.grilleHalf)}) * step(${f(P.grilleY0)}, vp.y) * step(vp.y, ${f(P.grilleY1)});
              // Chrome slats catch the sky at grazing angles (Round 2).
              vec3 grilleCol = vec3(0.03) * (0.7 + 0.3 * sin(vp.x * 90.0) * sin(vp.y * 70.0)) + fres * vec3(0.10, 0.11, 0.13) * (0.5 + 0.5 * sin(vp.x * 90.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, grilleCol, grille * 0.92);
              // Blank badge shape at the grille centre (no logo/text).
              float badge = (1.0 - smoothstep(0.03, 0.055, length(vec2(vp.x, (vp.y - ${f((P.grilleY0 + P.grilleY1) / 2)}) * 1.5)))) * grille;
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.36, 0.38) + fres * 0.2, badge * 0.85 * micro);` : ''}
            }
            if (vn.z < -0.5 && vp.z < ${f(P.rearZ + 0.06)}) {
              float tail = step(${f(P.tailX0)}, abs(vp.x)) * step(abs(vp.x), ${f(P.tailX1)}) * step(${f(P.tailY0)}, vp.y) * step(vp.y, ${f(P.tailY1)});
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.03, 0.03) * (1.0 + uVehNight * 0.6), tail * 0.92);
              // R96 tail-lens ribs + segment break (moulded lens,
              // not flat red paint).
              float tailRib = 0.5 + 0.5 * sin(vp.y * 190.0);
              diffuseColor.rgb *= 1.0 - tail * 0.14 * tailRib * micro;
              diffuseColor.rgb *= 1.0 - tail * (1.0 - smoothstep(0.0, 0.012, abs(vp.y - ${f((P.tailY0 + P.tailY1) / 2)}))) * 0.35 * micro;
              vehGlow += tail * vec3(1.0, 0.07, 0.05) * max(uVehNight, uVehLamp) * 0.9;
              // ROUND 113 reverse-light segment (pale inner block
              // of the tail cluster) + plain plate-lamp night glow.
              float revSeg = tail * step(abs(vp.x), ${f(P.tailX0 + 0.14)});
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.62), revSeg * 0.85 * micro);
              float plateLamp = step(abs(vp.x), 0.20) * step(0.56, vp.y) * step(vp.y, 0.62);
              vehGlow += plateLamp * vec3(0.9, 0.88, 0.75) * max(uVehNight, uVehLamp) * 0.35 * micro;
              // Vehicle Completion: rear indicator segment outboard of
              // the taillight, blinking with the front/side lenses.
              float rInd = step(${f(P.tailX1)}, abs(vp.x)) * step(abs(vp.x), ${f(P.tailX1 + 0.08)}) * step(${f(P.tailY0)}, vp.y) * step(vp.y, ${f(P.tailY1)});
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.45, 0.22, 0.04), vec3(1.15, 0.52, 0.06), indOn), rInd * 0.9);
              vehGlow += rInd * indOn * vec3(1.0, 0.45, 0.05) * (0.35 + uVehNight * 0.9);
              // QUALITY ROUND 2: rear panel seams (centre door seam +
              // horizontal panel break above the lamps) and low mud spray
              // behind the rear wheels — the rear face was the plainest
              // side of every vehicle.
              float rSeamV = 1.0 - smoothstep(0.0, 0.014, abs(vp.x));
              float rSeamH = 1.0 - smoothstep(0.0, 0.014, abs(vp.y - ${f(P.tailY1 + 0.28)}));
              diffuseColor.rgb *= 1.0 - 0.30 * max(rSeamV, rSeamH);
              float mud = (1.0 - smoothstep(0.0, 0.5, vp.y)) * (0.6 + 0.4 * vehNoise(vp.xy * 3.0));
              diffuseColor.rgb *= 1.0 - 0.18 * mud;
              // R85: rear reflectors, plain plate recess, bumper seam.
              float reflR = step(${f(P.tailX0)}, abs(vp.x)) * step(abs(vp.x), ${f(P.tailX1)}) * step(0.3, vp.y) * step(vp.y, 0.4);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.04, 0.04), reflR * 0.85);
              float plateRecessR = step(abs(vp.x), 0.27) * step(0.42, vp.y) * step(vp.y, 0.58);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), plateRecessR * 0.5 * micro);
              diffuseColor.rgb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.012, abs(vp.y - 0.46))) * micro;
              ${kind === 'bus' || kind === 'truck' ? `
              // ROUND 113 plain reflective tape strip low on the
              // rear (segmented red/pale, no lettering).
              float tape = step(0.52, vp.y) * step(vp.y, 0.60) * step(0.35, abs(vp.x));
              vec3 tapeCol = mix(vec3(0.55, 0.06, 0.05), vec3(0.75, 0.74, 0.70),
                step(0.5, fract(vp.x * 2.2)));
              diffuseColor.rgb = mix(diffuseColor.rgb, tapeCol, tape * 0.85 * micro);
              vehGlow += tape * tapeCol * max(uVehNight, uVehLamp) * 0.55 * micro;
              ` : ''}
              ${P.exhaustX ? `
              // Vehicle Round 2: exhaust outlet (dark bore + metal rim)
              // with a soot streak above it.
              float exD = length(vec2(abs(vp.x) - ${f(P.exhaustX)}, vp.y - 0.24));
              float exBore = 1.0 - smoothstep(0.028, 0.045, exD);
              float exRim = (1.0 - smoothstep(0.0, 0.016, abs(exD - 0.052))) * (0.6 + 0.6 * fres);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), exBore * 0.95);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.33, 0.35), exRim * 0.8);
              // R96 heat tint straw/blue-grey ring just inside the
              // rim + bore depth gradient (hot metal, not a decal).
              float exHeat = (1.0 - smoothstep(0.0, 0.012, abs(exD - 0.040))) * micro;
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.30, 0.24, 0.16), vec3(0.20, 0.23, 0.30), vVehVar), exHeat * 0.55);
              float soot = (1.0 - smoothstep(0.0, 0.09, abs(abs(vp.x) - ${f(P.exhaustX)}))) * smoothstep(0.24, 0.3, vp.y) * (1.0 - smoothstep(0.3, 0.62, vp.y)) * (0.5 + 0.5 * vehNoise(vp.xy * 5.0));
              diffuseColor.rgb *= 1.0 - 0.28 * soot * micro;` : ''}
            }` : ''}
          }
          ${kind === 'moto' ? `
          if (vVehPaint < 0.5 && vVehGlass < 0.5 && vVehLimb < 0.5 && abs(vn.x) > 0.5) {
            // Vehicle Round 2: moto exhaust — header pipe sweeping low
            // along the engine slab into a wider muffler at the rear,
            // plus cooling-fin lines on the engine block.
            float pipe = (1.0 - smoothstep(0.015, 0.035, abs(vp.y - 0.44))) * step(-0.72, vp.z) * step(vp.z, 0.35);
            float muff = step(-0.72, vp.z) * step(vp.z, -0.3) * step(0.36, vp.y) * step(vp.y, 0.52);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33) * (0.8 + 0.6 * fres), max(pipe, muff * 0.9) * 0.9);
            float fins = (0.5 + 0.5 * sin(vp.y * 160.0)) * step(0.45, vp.y) * step(vp.y, 0.85) * step(-0.15, vp.z) * step(vp.z, 0.45);
            diffuseColor.rgb *= 1.0 - 0.18 * fins * micro;
          }
          if (vVehLimb < 0.5 && vn.z > 0.5 && vp.z > 0.7) {
            // Vehicle Completion: indicator strips at the edges of the
            // headlight plate, blinking with the turn signal; the plate
            // itself glows at night.
            float mInd = step(0.055, abs(vp.x)) * step(abs(vp.x), 0.085) * step(0.76, vp.y) * step(vp.y, 0.94);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.45, 0.22, 0.04), vec3(1.15, 0.52, 0.06), indOn), mInd * 0.9);
            vehGlow += mInd * indOn * vec3(1.0, 0.45, 0.05) * (0.35 + uVehNight * 0.9);
            vehGlow += (1.0 - mInd) * vec3(1.0, 0.95, 0.78) * max(uVehNight, uVehLamp) * 0.9 * step(0.76, vp.y) * step(vp.y, 0.94);
          }` : ''}
          ${kind === 'moto' || kind === 'bicycle' ? `
          // R85 two-wheeler close-up: seat stitching band, tank
          // knee-pad shading (moto), chain run + chainring (bicycle),
          // disc-brake ring handled in the wheel block below.
          if (vVehLimb < 0.5 && abs(vn.x) > 0.5) {
            float seatBand = step(1.08, vp.y) * step(vp.y, 1.22) * step(-0.55, vp.z) * step(vp.z, 0.35);
            diffuseColor.rgb *= 1.0 - 0.25 * seatBand * micro;
            ${kind === 'moto' ? `
            float knee = (1.0 - smoothstep(0.1, 0.22, length(vec2(vp.z - 0.05, vp.y - 0.95)))) * micro;
            diffuseColor.rgb *= 1.0 - 0.3 * knee;
            float chain = (1.0 - smoothstep(0.012, 0.03, abs(vp.y - 0.34))) * step(-0.62, vp.z) * step(vp.z, 0.1);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12), chain * 0.85);
            // ROUND 113 chrome fork stanchion sheen on the flank.
            float fork = (1.0 - smoothstep(0.015, 0.04, abs((vp.z - 0.62) * 0.94 + (vp.y - 0.32) * 0.34)))
              * step(0.35, vp.y) * step(vp.y, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.60) * (0.7 + 0.6 * fres), fork * 0.8 * micro);` : `
            float chainB = (1.0 - smoothstep(0.01, 0.025, abs(vp.y - 0.36))) * step(-0.55, vp.z) * step(vp.z, 0.05);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1), chainB * 0.85);
            float ringB = 1.0 - smoothstep(0.0, 0.02, abs(length(vec2(vp.z - 0.02, vp.y - 0.38)) - 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.31, 0.33), ringB * 0.8 * micro);
            // ROUND 113 rear mudguard edge highlight + spoke-ring
            // glints inside the wheel circles (micro only).
            float guardB = (1.0 - smoothstep(0.0, 0.025,
              abs(length(vec2(vp.z + 0.55, vp.y - 0.34)) - 0.40))) * step(0.34, vp.y);
            diffuseColor.rgb *= 1.0 + 0.20 * guardB * micro;
            float spokeB = max(
              1.0 - smoothstep(0.0, 0.012, abs(length(vec2(vp.z - 0.55, vp.y - 0.34)) - 0.20)),
              1.0 - smoothstep(0.0, 0.012, abs(length(vec2(vp.z + 0.55, vp.y - 0.34)) - 0.20)));
            diffuseColor.rgb *= 1.0 + 0.14 * spokeB * micro;`}
          }
          // REALISM ROUND 86: rider close-up shading (zero tris).
          ${kind === 'moto' ? `
          // Helmeted rider: tinted visor band + chin bar + crown
          // stripe + vents on the helmet front, jacket zip/collar/
          // pocket on the torso front. Plain, no logos/text.
          if (vn.z > 0.5 && vp.y > 1.3 && vp.y < 1.65 && abs(vp.x) < 0.16) {
            float visor = step(1.46, vp.y) * step(vp.y, 1.59) * step(abs(vp.x), 0.125);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.07, 0.1) * (0.8 + fres), visor * 0.92 * micro);
            float chin = step(1.32, vp.y) * step(vp.y, 1.42);
            diffuseColor.rgb *= 1.0 - chin * 0.18 * micro;
            float vent = step(abs(abs(vp.x) - 0.06), 0.014) * step(abs(vp.y - 1.62), 0.012);
            diffuseColor.rgb *= 1.0 - vent * 0.5 * micro;
          }
          if (vn.y > 0.5 && vp.y > 1.6 && abs(vp.x) < 0.045 && vp.z > -0.24 && vp.z < 0.08) {
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.08, 0.1), 0.75 * micro); // crown stripe
          }
          if (vVehPaint > 0.5 && vn.z > 0.5 && vp.y > 0.85 && vp.y < 1.47) {
            float zip = 1.0 - smoothstep(0.005, 0.012, abs(vp.x));
            float collar = step(1.36, vp.y);
            float pocketR = step(abs(vp.x + 0.12), 0.05) * step(abs(vp.y - 1.18), 0.06)
              * step(0.045, max(abs(vp.x + 0.12) * 1.2, abs(vp.y - 1.18)));
            diffuseColor.rgb *= 1.0 - micro * (zip * 0.35 + collar * 0.2 + pocketR * 0.3);
            // ROUND 91 rider cloth: elbow/shoulder fold creases and
            // a matte fabric grain on the jacket so it stops reading
            // as painted plastic (shader only, plain, no logos).
            float foldR = smoothstep(0.75, 1.0, sin(vp.y * 34.0 + abs(vp.x) * 18.0)) * step(0.14, abs(vp.x));
            diffuseColor.rgb *= 1.0 - micro * foldR * 0.16;
            diffuseColor.rgb *= 1.0 + micro * (vehNoise(vp.xy * 90.0) - 0.5) * 0.08;
          }` : `
          // Bicycle rider: face shading on the head front, shirt
          // placket/buttons on the torso front.
          if (vn.z > 0.5 && vp.y > 1.45 && vp.y < 1.74 && abs(vp.x) < 0.13) {
            float eyeB = 1.0 - smoothstep(0.008, 0.016, length(vec2((abs(vp.x) - 0.045) * 1.6, vp.y - 1.62)));
            float browB = (1.0 - smoothstep(0.006, 0.013, abs(vp.y - 1.665)))
              * (1.0 - smoothstep(0.02, 0.032, abs(abs(vp.x) - 0.045)));
            float mouthB = (1.0 - smoothstep(0.004, 0.009, abs(vp.y - 1.52)))
              * (1.0 - smoothstep(0.014, 0.024, abs(vp.x)));
            diffuseColor.rgb *= 1.0 - micro * (eyeB * 0.75 + browB * 0.65 + mouthB * 0.45);
          }
          if (vVehPaint > 0.5 && vn.z > 0.5 && vp.y > 0.85 && vp.y < 1.47) {
            float placketB = 1.0 - smoothstep(0.005, 0.012, abs(vp.x));
            diffuseColor.rgb *= 1.0 - micro * placketB * 0.28;
          }`}` : ''}
          if (vVehLimb > 3.5 && vVehLimb < 5.5) {
            // Wheels: 5-spoke rim + hub on the caps, sidewall ring,
            // tread grooves on the band. vVehPos is post-spin, so the
            // pattern rotates with the tyre.
            vec2 wc = vec2(vp.y - vVehPivot.y, vp.z - vVehPivot.z);
            float rad = length(wc);
            // Completion Round 3: circle-clip — cap geometry is scaled
            // past r (see wheel()); discarding beyond the true radius
            // leaves a round silhouette at any segment count. Band
            // fragments never exceed r, so only cap corners clip.
            if (rad > ${f(P.wheelR * 1.002)}) discard;
            float ang = atan(wc.y, wc.x);
            float onCap = step(${f(P.wheelW * 0.3)}, abs(vp.x - vVehPivot.x));
            // R85: rim style varies per vehicle (spoke width family),
            // plain sidewall tick ring (no lettering invented), valve
            // stem dot, chevron tread, seeded tyre wear.
            float spokeW = mix(0.10, 0.30, step(0.66, vVehVar2)) + 0.06 * step(0.33, vVehVar2);
            float spoke = 1.0 - smoothstep(spokeW, spokeW + 0.12, abs(fract(ang * 0.795775) - 0.5));
            // Vehicle Round 2: real rubber — grey variation, never pure
            // black; per-vehicle wear (some tyres greyer than others).
            float tyreZone = max(1.0 - onCap, smoothstep(${f(P.wheelR * 0.6)}, ${f(P.wheelR * 0.7)}, rad));
            diffuseColor.rgb *= 1.0 + tyreZone * ((vehNoise(wc * 20.0) - 0.5) * 0.22 + (vVehVar - 0.5) * 0.18);
            // Brake disc visible in the gaps between spokes.
            float disc = onCap * smoothstep(${f(P.wheelR * 0.2)}, ${f(P.wheelR * 0.28)}, rad) * (1.0 - smoothstep(${f(P.wheelR * 0.5)}, ${f(P.wheelR * 0.58)}, rad)) * (1.0 - spoke);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.17, 0.18), disc * 0.85);
            // ROUND 110 disc close-up: vent slots around the disc
            // face, fine swept grooves from the pads, and a rusty
            // outer ring the pads never touch (rustier on the
            // high-vVehVar — older/dirtier — subset). Micro-faded
            // so distant wheels stay clean; no lettering invented.
            float discVent = smoothstep(0.35, 0.5, abs(fract(ang * 4.7746) - 0.5));
            diffuseColor.rgb *= 1.0 - disc * discVent * 0.28 * micro;
            diffuseColor.rgb *= 1.0 - disc * (0.5 + 0.5 * sin(rad * 240.0)) * 0.10 * micro;
            float discRust = onCap * (1.0 - spoke)
              * smoothstep(${f(P.wheelR * 0.46)}, ${f(P.wheelR * 0.54)}, rad)
              * (1.0 - smoothstep(${f(P.wheelR * 0.56)}, ${f(P.wheelR * 0.62)}, rad));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.19, 0.12),
              discRust * (0.25 + 0.55 * vVehVar) * micro);
            // ROUND 110 brake caliper: fixed to the carrier at the
            // rear-upper quadrant (vehicle-space mask, so it stays
            // put while the disc/spoke pattern reads as rotating),
            // painted before the rim mask so spokes pass in front.
            // Plain grey majority, dull-red hash subset, no logos.
            float calAng = dot(wc / max(rad, 0.001), normalize(vec2(0.35, -1.0)));
            float caliper = onCap * smoothstep(0.84, 0.93, calAng)
              * smoothstep(${f(P.wheelR * 0.30)}, ${f(P.wheelR * 0.37)}, rad)
              * (1.0 - smoothstep(${f(P.wheelR * 0.52)}, ${f(P.wheelR * 0.59)}, rad));
            vec3 calCol = mix(vec3(0.16, 0.16, 0.17), vec3(0.42, 0.10, 0.08), step(0.72, vVehVar2));
            diffuseColor.rgb = mix(diffuseColor.rgb, calCol * (0.8 + 0.4 * fres), caliper * 0.9);
            float rimZone = smoothstep(${f(P.wheelR * 0.18)}, ${f(P.wheelR * 0.24)}, rad) * (1.0 - smoothstep(${f(P.wheelR * 0.58)}, ${f(P.wheelR * 0.64)}, rad));
            float rimRing = 1.0 - smoothstep(0.0, 0.035, abs(rad - ${f(P.wheelR * 0.62)}));
            float hub = 1.0 - smoothstep(${f(P.wheelR * 0.14)}, ${f(P.wheelR * 0.2)}, rad);
            float rimMask = onCap * max(max(rimZone * spoke, rimRing), hub);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33) * (0.85 + 0.5 * fres), rimMask * 0.92);
            // Lug nuts on the hub circle, aligned with the spokes.
            float lug = onCap * spoke * (1.0 - smoothstep(0.0, 0.032, abs(rad - ${f(P.wheelR * 0.30)})));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.43, 0.45), lug * 0.8 * micro);
            float ring = (1.0 - smoothstep(0.0, 0.018, abs(rad - ${f(P.wheelR * 0.8)}))) * onCap;
            diffuseColor.rgb *= 1.0 + 0.22 * ring;
            float ring2 = (1.0 - smoothstep(0.0, 0.014, abs(rad - ${f(P.wheelR * 0.93)}))) * onCap;
            diffuseColor.rgb *= 1.0 + 0.12 * ring2;
            float tread = (1.0 - onCap) * smoothstep(0.38, 0.5, abs(fract(ang * 3.8197 + abs(vp.x - vVehPivot.x) * 2.2) - 0.5));
            diffuseColor.rgb *= 1.0 - 0.34 * tread * micro;
            // R96 tread close-up: three circumferential main grooves
            // across the band (the grooves that channel water),
            // shoulder block breaks, dust lodged in the tread when
            // dry and a darker wet band in rain. Band-local x only.
            float bandT = clamp(abs(vp.x - vVehPivot.x) / ${f(Math.max(P.wheelW * 0.5, 0.01))}, 0.0, 1.0);
            float mainGroove = (1.0 - onCap) * max(
              1.0 - smoothstep(0.0, 0.07, abs(bandT - 0.28)),
              max(1.0 - smoothstep(0.0, 0.07, abs(bandT - 0.55)),
                  1.0 - smoothstep(0.0, 0.07, abs(bandT - 0.82))));
            diffuseColor.rgb *= 1.0 - 0.42 * mainGroove * micro;
            float shoulder = (1.0 - onCap) * smoothstep(0.86, 0.98, bandT)
              * smoothstep(0.35, 0.5, abs(fract(ang * 5.7296) - 0.5));
            diffuseColor.rgb *= 1.0 - 0.30 * shoulder * micro;
            float treadDust = (1.0 - onCap) * smoothstep(0.45, 0.8, vehNoise(wc * 34.0 + vVehVar * 23.0)) * (1.0 - uVehWet);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.26, 0.20), treadDust * 0.30 * micro);
            diffuseColor.rgb *= 1.0 - uVehWet * 0.22 * tyreZone;
            // R96 sidewall raised-ring shading: light on the ring's
            // outer shoulder, shadow inside it (moulded rubber).
            float ringShade = onCap * (smoothstep(0.0, 0.012, rad - ${f(P.wheelR * 0.80)}) - smoothstep(0.012, 0.03, rad - ${f(P.wheelR * 0.80)}));
            diffuseColor.rgb *= 1.0 + 0.10 * ringShade * micro;
            float sideTicks = onCap * smoothstep(0.42, 0.5, abs(fract(ang * 7.6394) - 0.5)) * (1.0 - smoothstep(0.0, 0.02, abs(rad - ${f(P.wheelR * 0.86)})));
            diffuseColor.rgb *= 1.0 + 0.18 * sideTicks * micro;
            float valve = onCap * (1.0 - smoothstep(0.012, 0.03, length(vec2(rad - ${f(P.wheelR * 0.66)}, (fract(ang / 6.28318) - 0.5) * ${f(P.wheelR * 4)}))));
            diffuseColor.rgb *= 1.0 - 0.5 * valve * micro;
            diffuseColor.rgb *= 1.0 + tyreZone * (vVehVar2 - 0.5) * 0.16;
            // Contact patch: the tyre darkens where it meets the road
            // (position-based, so it stays at the bottom while spinning).
            float contact = (1.0 - onCap) * (1.0 - smoothstep(${f(-P.wheelR * 0.92)}, ${f(-P.wheelR * 0.5)}, wc.x));
            diffuseColor.rgb *= 1.0 - 0.30 * contact;
            float scuff = onCap * (1.0 - smoothstep(${f(-P.wheelR * 0.95)}, ${f(-P.wheelR * 0.6)}, wc.x)) * smoothstep(${f(P.wheelR * 0.6)}, ${f(P.wheelR * 0.95)}, rad);
            diffuseColor.rgb *= 1.0 - 0.15 * scuff;
            // ROUND 111 brake-dust film on the rim (brown-grey,
            // heavier on the older/dirtier vVehVar subset, washed
            // thinner in rain) + moulded bead line where tyre
            // meets rim. Micro-faded, no lettering invented.
            float brakeDust = rimMask * (0.25 + 0.55 * vVehVar)
              * (1.0 - uVehWet * 0.6) * micro;
            diffuseColor.rgb = mix(diffuseColor.rgb,
              vec3(0.26, 0.20, 0.15), brakeDust * 0.55);
            float beadLine = onCap
              * (1.0 - smoothstep(0.0, 0.012, abs(rad - ${f(P.wheelR * 0.66)})));
            diffuseColor.rgb *= 1.0 - 0.28 * beadLine * micro;
            // ROUND 113 tyre/rim wear: tread wear-indicator bars
            // in the main grooves, paler shoulder wear on the
            // older subset, kerb-rash scuff arc on the rim lip.
            float wearBar = (1.0 - onCap) * mainGroove
              * smoothstep(0.42, 0.5, abs(fract(ang * 1.9099) - 0.5));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.30, 0.31), wearBar * 0.6 * micro);
            float shWear = (1.0 - onCap) * smoothstep(0.80, 0.98, bandT) * step(0.55, vVehVar);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.32, 0.29), shWear * 0.35 * micro);
            float rash = onCap * step(0.7, vVehVar2)
              * (1.0 - smoothstep(0.0, 0.02, abs(rad - ${f(P.wheelR * 0.62)})))
              * smoothstep(0.55, 0.95, vehNoise(vec2(ang * 2.4, vVehVar * 31.0)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.59, 0.60), rash * 0.8 * micro);
          }
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Vehicle Completion: lens glow accumulated in color_fragment
        // (headlights/taillights at night, indicators while blinking).
        totalEmissiveRadiance += vehGlow;`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|vehdetail-r96-r113-r127-r129-r136/${kind}/${limbs ? 1 : 0}/${variant}`;
  return mat;
}

const GLASS = '#10141c', TYRE = '#131315', SKIN = '#c99a7a', HELMET = '#e6e6e6';

/**
 * Vehicle Completion: car body variant from the spawn-index hash (no RNG
 * draws — the spawn stream and pinned densities are unchanged). The
 * distribution is parametric (sedan/hatch most common, then SUV, pickup,
 * microvan), not a surveyed fleet count.
 */
export function carVariantFor(index: number): number {
  const h = (((index + 1) * 3266489917) >>> 9) % 100;
  return h < 40 ? 0 : h < 65 ? 2 : h < 85 ? 1 : 3;
}

/**
 * REALISM ROUND 90: shared car-family builder — lofted lower body
 * (arch openings, dropped nose, tucked tail), lofted glasshouse
 * with raked screens + tumblehome, rolled roof panel, dished
 * wheels, mirror housings with glass, swept lamp housings (paint,
 * so the detail shader lenses land on them), door plates with
 * handles, A/B pillars. Dimensions/glass bands/door apertures match
 * the pre-R90 box models so VEHICLE_DETAIL shader constants, queue
 * gaps and class ranges are unchanged.
 */
interface CarSpec {
  len: number; hw: number; y0: number; belt: number; noseY: number; tailY: number;
  wheelZ: number; wheelX: number;
  glassHw: number; roofY: number; zRearBase: number; zRoofRear: number; zRoofFront: number; zFrontBase: number;
  roofZ0: number; roofZ1: number; roofHw: number;
  doorSpans: [number, number][]; handleY: number; mirrorY: number; mirrorZ: number;
  lampY: number; lampX: number;
}
function carFamily(s: CarSpec): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [
    loftBody(bodyStations({
      len: s.len, hw: s.hw, y0: s.y0, belt: s.belt, noseY: s.noseY, tailY: s.tailY,
      wheelF: s.wheelZ, wheelR: -s.wheelZ, archR: 0.46, archTop: 0.72,
    }), null),
    glasshouse({
      belt: s.belt, roofY: s.roofY, hw: s.glassHw,
      zRearBase: s.zRearBase, zRoofRear: s.zRoofRear, zRoofFront: s.zRoofFront, zFrontBase: s.zFrontBase,
    }),
    roofPanel(s.roofZ0, s.roofZ1, s.roofHw, s.roofY + 0.01),
    fixed(s.hw * 1.66, 0.45, s.len - 1.3, 0.12, 0, TYRE, true), // underbody / wheel wells
    bumper(s.len, s.hw + 0.02, 0.26, 0.52, true),
    bumper(s.len, s.hw + 0.02, 0.26, 0.52, false),
    plate(0.52, 0.13, 0.33, s.len / 2 + 0.012, '#a52a2a'),
    plate(0.52, 0.13, 0.33, -s.len / 2 - 0.012, '#a52a2a', true),
    ...doorPlates(s.hw, 0.5, s.belt - 0.04, s.doorSpans, s.handleY),
  ];
  for (const side of [1, -1]) {
    parts.push(...mirrorUnit(side, s.hw - 0.01, s.mirrorY, s.mirrorZ));
    // Swept lamp housings, paint-tinted so shader lenses/DRL land.
    parts.push(beam(0.38, 0.25, 0.1, null).rotateY(-side * 0.16).translate(side * s.lampX, s.lampY, s.len / 2 - 0.07));
    // A-pillar (paint fin along the windscreen edge) + B-pillar plate.
    const aLen = Math.hypot(s.zFrontBase - s.zRoofFront, s.roofY - s.belt);
    const aAng = Math.atan2(s.zFrontBase - s.zRoofFront, s.roofY - s.belt);
    parts.push(fin(0.07, aLen, null).rotateX(-aAng).translate(side * (s.glassHw - 0.02), s.belt + 0.02, s.zFrontBase - 0.03));
    const bp = new THREE.PlaneGeometry(0.07, s.roofY - s.belt - 0.04)
      .rotateY(side * Math.PI / 2)
      .translate(side * (s.glassHw + 0.006), (s.belt + s.roofY) / 2, (s.zRoofRear + s.zRoofFront) / 2)
      .toNonIndexed();
    bp.deleteAttribute('uv');
    const bn = bp.getAttribute('position').count;
    const bc = new THREE.Color('#1e2023');
    const bcol = new Float32Array(bn * 3);
    for (let i = 0; i < bn; i++) bcol.set([bc.r, bc.g, bc.b], i * 3);
    bp.setAttribute('color', new THREE.BufferAttribute(bcol, 3));
    bp.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(bn), 1));
    bp.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(bn), 1));
    bp.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(bn * 2), 2));
    bp.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(bn), 1));
    parts.push(bp);
    parts.push(wheel(WHEEL_R.car, 0.2, side * s.wheelX, WHEEL_R.car, s.wheelZ, 4, 8, 8, true));
    parts.push(wheel(WHEEL_R.car, 0.2, side * s.wheelX, WHEEL_R.car, -s.wheelZ, 5, 8, 8, true));
  }
  parts.push(contactQuad(0.95, 2.2));
  return parts;
}

export function carVariantGeometry(variant: number): THREE.BufferGeometry {
  switch (variant) {
    case 1: // Double-cab pickup, open bed (Bolero class).
      return mergeGeometries([
        ...carFamily({
          len: 4.6, hw: 0.9, y0: 0.32, belt: 0.94, noseY: 0.9, tailY: 0.94,
          wheelZ: 1.5, wheelX: 0.78, glassHw: 0.81, roofY: 1.6,
          zRearBase: -0.4, zRoofRear: -0.2, zRoofFront: 1.05, zFrontBase: 1.5,
          roofZ0: -0.28, roofZ1: 1.12, roofHw: 0.8,
          doorSpans: [[0.5, 1.42], [-0.35, 0.5]], handleY: 0.82, mirrorY: 1.14, mirrorZ: 1.35,
          lampY: 0.74, lampX: 0.68,
        }),
        // Open bed: walls with a top rail + tailgate (bed floor is
        // the body top; the cab rear closes the front of the bed).
        box(0.08, 0.42, 1.9, 0.94, -1.25).translate(-0.86, 0, 0),
        box(0.08, 0.42, 1.9, 0.94, -1.25).translate(0.86, 0, 0),
        beam(0.12, 0.05, 1.94, null).translate(-0.86, 1.36, -1.25),
        beam(0.12, 0.05, 1.94, null).translate(0.86, 1.36, -1.25),
        box(1.8, 0.42, 0.08, 0.94, -2.26),
        fin(0.13, 0.18, '#26282c').translate(0.72, 0.94, 1.95),
        dashBox(1.4, 1.0, 1.15),
        seatBack(0.5, 0.52, 0.98, 0.75, -0.38),
        seatBack(0.5, 0.52, 0.98, 0.75, 0.38),
        seatBack(1.35, 0.52, 0.98, -0.15),
        steeringWheel(-0.38, 1.04, 0.98),
        plate(0.24, 0.08, 1.46, 1.42, MIRRORC, true),
        doorPanel(0.9, 0.4, 0.92, 0.5, 1.42),
      ])!;
    case 2: // Tall boxy SUV with roof rails (Scorpio class).
      return mergeGeometries([
        ...carFamily({
          len: 4.56, hw: 0.91, y0: 0.32, belt: 1.0, noseY: 0.94, tailY: 1.0,
          wheelZ: 1.4, wheelX: 0.79, glassHw: 0.83, roofY: 1.72,
          zRearBase: -1.9, zRoofRear: -1.7, zRoofFront: 0.75, zFrontBase: 1.2,
          roofZ0: -1.78, roofZ1: 0.85, roofHw: 0.82,
          doorSpans: [[0.2, 1.12], [-0.85, 0.2]], handleY: 0.86, mirrorY: 1.16, mirrorZ: 1.05,
          lampY: 0.74, lampX: 0.7,
        }),
        box(0.06, 0.07, 2.2, 1.8, -0.4).translate(-0.62, 0, 0),
        box(0.06, 0.07, 2.2, 1.8, -0.4).translate(0.62, 0, 0),
        dashBox(1.45, 1.04, 0.95),
        seatBack(0.52, 0.55, 1.0, 0.5, -0.4),
        seatBack(0.52, 0.55, 1.0, 0.5, 0.4),
        seatBack(1.4, 0.55, 1.0, -0.7),
        steeringWheel(-0.4, 1.08, 0.78),
        plate(0.24, 0.08, 1.58, 1.12, MIRRORC, true),
        doorPanel(0.91, 0.4, 0.98, 0.2, 1.12),
      ])!;
    case 3: // Cab-forward microvan (Eeco class).
      return mergeGeometries([
        ...carFamily({
          len: 4.4, hw: 0.85, y0: 0.3, belt: 0.92, noseY: 0.86, tailY: 0.92,
          wheelZ: 1.3, wheelX: 0.74, glassHw: 0.78, roofY: 1.7,
          zRearBase: -2.05, zRoofRear: -1.85, zRoofFront: 1.05, zFrontBase: 1.55,
          roofZ0: -1.92, roofZ1: 1.15, roofHw: 0.77,
          doorSpans: [[0.6, 1.5], [-0.4, 0.6]], handleY: 0.8, mirrorY: 1.12, mirrorZ: 1.45,
          lampY: 0.67, lampX: 0.63,
        }),
        dashBox(1.35, 0.98, 1.25),
        seatBack(0.5, 0.52, 0.96, 0.85, -0.37),
        seatBack(0.5, 0.52, 0.96, 0.85, 0.37),
        seatBack(1.3, 0.52, 0.96, -0.5),
        steeringWheel(-0.37, 1.02, 1.08),
        plate(0.24, 0.08, 1.56, 1.48, MIRRORC, true),
        doorPanel(0.85, 0.4, 0.9, 0.6, 1.5),
      ])!;
    default: // 0: sedan/hatch.
      return mergeGeometries([
        ...carFamily({
          len: 4.3, hw: 0.9, y0: 0.32, belt: 0.94, noseY: 0.88, tailY: 0.92,
          wheelZ: 1.35, wheelX: 0.78, glassHw: 0.81, roofY: 1.49,
          zRearBase: -1.325, zRoofRear: -0.95, zRoofFront: 0.35, zFrontBase: 0.925,
          roofZ0: -1.0, roofZ1: 0.42, roofHw: 0.8,
          doorSpans: [[0.02, 0.88], [-0.98, 0.02]], handleY: 0.8, mirrorY: 1.06, mirrorZ: 0.82,
          lampY: 0.69, lampX: 0.68,
        }),
        fin(0.15, 0.13, null).translate(0, 1.56, -1.02),
        dashBox(1.4, 0.98, 0.72),
        seatBack(0.5, 0.5, 0.95, 0.25, -0.38),
        seatBack(0.5, 0.5, 0.95, 0.25, 0.38),
        steeringWheel(-0.38, 1.0, 0.55),
        plate(0.24, 0.08, 1.36, 0.86, MIRRORC, true),
        doorPanel(0.9, 0.4, 0.92, 0.02, 0.88),
      ])!;
  }
}

/** R90: tube between two points with the merged-attribute set
 *  (bicycle frame, moto fork/swingarm/exhaust). */
export function tubePart(a: [number, number, number], b: [number, number, number], r: number, hex: string, seg = 5): THREE.BufferGeometry {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const d = new THREE.Vector3().subVectors(end, start);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true).toNonIndexed();
  g.deleteAttribute('uv');
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  const mid = start.add(end).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return finishPart(g, hex);
}

/** R90: arc band (fender) over a wheel, in the YZ plane. */
export function fenderArc(r: number, w: number, y: number, z: number, hex: string, a0 = -0.5, a1 = 1.15): THREE.BufferGeometry {
  const seg = 6, pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < seg; i++) {
    const t0 = a0 + (a1 - a0) * (i / seg), t1 = a0 + (a1 - a0) * ((i + 1) / seg);
    const p = (t: number, x: number): [number, number, number] => [x, y + Math.cos(t) * r, z + Math.sin(t) * r];
    const quad: [number, number, number][] = [p(t0, -w / 2), p(t0, w / 2), p(t1, w / 2), p(t0, -w / 2), p(t1, w / 2), p(t1, -w / 2)];
    for (const v of quad) pos.push(...v);
    for (let k = 0; k < 6; k++) nor.push(0, Math.cos((t0 + t1) / 2), Math.sin((t0 + t1) / 2));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return finishPart(g, hex);
}

export function vehicleGeometry(kind: VehicleKind, skin: string = SKIN): THREE.BufferGeometry {
  switch (kind) {
    case 'moto': {
      // R90: lofted tank/seat body, engine block, fork + swingarm
      // tubes, fenders, exhaust, round helmet with visor, mirror
      // housings, 8-seg wheels. Rider shirt = instance colour.
      const helmet = new THREE.SphereGeometry(0.165, 8, 5).scale(1, 1.05, 1.05).translate(0, 1.62, -0.08).toNonIndexed();
      helmet.deleteAttribute('uv');
      return mergeGeometries([
        loftBody([
          [-0.78, 0.13, 0.62, 0.86, 0.1], [-0.45, 0.19, 0.52, 0.92, 0.15],
          [-0.05, 0.21, 0.48, 0.98, 0.16], [0.35, 0.2, 0.5, 1.02, 0.15],
          [0.62, 0.15, 0.58, 0.98, 0.11], [0.78, 0.09, 0.68, 0.9, 0.06],
        ], '#2f3238'),
        loftBody([ // tank + seat spine in paint (instance colour)
          [-0.72, 0.14, 0.84, 0.94, 0.11], [-0.3, 0.17, 0.86, 0.98, 0.13],
          [0.15, 0.19, 0.88, 1.04, 0.14], [0.5, 0.16, 0.86, 1.0, 0.12],
        ], null),
        fixed(0.34, 0.34, 0.55, 0.3, 0.02, '#24272c'), // engine
        tubePart([-0.07, 0.32, 0.62], [-0.07, 1.02, 0.42], 0.028, '#3a3d42'),
        tubePart([0.07, 0.32, 0.62], [0.07, 1.02, 0.42], 0.028, '#3a3d42'),
        tubePart([0.14, 0.42, 0.25], [0.16, 0.5, -0.72], 0.045, '#7d838a'), // exhaust
        fenderArc(0.37, 0.16, WHEEL_R.moto, 0.62, '#2f3238', -0.9, 0.75),
        fenderArc(0.37, 0.18, WHEEL_R.moto, -0.62, '#2f3238', -1.25, 0.35),
        beam(0.52, 0.05, 0.06, '#1c1e22').translate(0, 1.14, 0.4), // handlebar
        plate(0.17, 0.15, 0.8, 0.8, '#d8d4c0'), // headlight lens
        beam(0.2, 0.18, 0.09, '#1c1e22').translate(0, 0.87, 0.74),
        plate(0.14, 0.09, 0.78, -0.8, '#a3242c', true), // tail light
        ...mirrorUnit(1, 0.27, 1.3, 0.4, 0.11),
        ...mirrorUnit(-1, 0.27, 1.3, 0.4, 0.11),
        // Rider: lofted torso (shirt), arms to the bars, legs, helmet.
        loftBody([
          [-0.34, 0.2, 0.9, 1.34, 0.16], [-0.18, 0.23, 0.88, 1.44, 0.18], [0.02, 0.21, 0.9, 1.42, 0.17],
        ], null),
        fin(0.09, 0.56, skin).rotateX(-0.85).translate(-0.23, 1.02, 0.2),
        fin(0.09, 0.56, skin).rotateX(-0.85).translate(0.23, 1.02, 0.2),
        fin(0.12, 0.55, '#2d3138').rotateX(0.7).translate(-0.24, 0.45, 0.1),
        fin(0.12, 0.55, '#2d3138').rotateX(0.7).translate(0.24, 0.45, 0.1),
        finishPart(helmet, HELMET),
        plate(0.24, 0.1, 1.58, 0.1, '#20242c'), // visor
        wheel(WHEEL_R.moto, 0.09, 0, WHEEL_R.moto, 0.62, 4, 8),
        wheel(WHEEL_R.moto, 0.09, 0, WHEEL_R.moto, -0.62, 5, 8),
        contactQuad(0.34, 0.94),
      ])!;
    }
    case 'bicycle': {
      // R90: real tube frame (down/top/seat tubes, fork, stays),
      // handlebar, saddle, cranks; rider arms/legs as before,
      // 8-seg wheels with hub cylinders.
      const head = new THREE.SphereGeometry(0.13, 8, 5).scale(0.92, 1.08, 0.98).translate(0, 1.6, -0.1).toNonIndexed();
      head.deleteAttribute('uv');
      const frameC = '#3a3f45';
      return mergeGeometries([
        tubePart([0, 0.92, 0.42], [0, 0.42, -0.02], 0.026, frameC), // down tube
        tubePart([0, 0.95, 0.4], [0, 0.98, -0.32], 0.024, frameC), // top tube
        tubePart([0, 0.98, -0.32], [0, 0.42, -0.02], 0.024, frameC), // seat tube
        tubePart([0, 0.34, 0.55], [0, 0.94, 0.43], 0.022, frameC), // fork
        tubePart([-0.04, 0.34, -0.55], [-0.04, 0.96, -0.33], 0.016, frameC), // seat stays
        tubePart([0.04, 0.34, -0.55], [0.04, 0.96, -0.33], 0.016, frameC),
        beam(0.46, 0.04, 0.05, '#1c1e22').translate(0, 1.04, 0.4), // handlebar
        beam(0.2, 0.06, 0.3, '#26221e').translate(0, 1.02, -0.36), // saddle
        tubePart([-0.09, 0.42, -0.02], [0.09, 0.42, -0.02], 0.035, '#555b62'), // bottom bracket
        fenderArc(0.38, 0.07, WHEEL_R.bicycle, -0.55, frameC, -1.2, 0.4),
        // Rider
        loftBody([
          [-0.34, 0.19, 0.9, 1.32, 0.15], [-0.18, 0.22, 0.88, 1.44, 0.17], [0.0, 0.2, 0.9, 1.4, 0.16],
        ], null),
        finishPart(head, skin),
        hairCap(0.24, 0.26, 1.73, -0.1, hairFor(skin)),
        fin(0.07, 0.68, skin).rotateX(-0.91).translate(-0.2, 0.98, 0.42),
        fin(0.07, 0.68, skin).rotateX(-0.91).translate(0.2, 0.98, 0.42),
        contactQuad(0.24, 0.88),
        tagLimb(fin(0.11, 0.52, '#2d3138').rotateX(0.55).translate(-0.1, 0.55, 0.02), 1, 0.88, -0.05),
        tagLimb(fin(0.11, 0.52, '#2d3138').rotateX(-0.55).translate(0.1, 0.55, -0.18), 2, 0.88, -0.05),
        wheel(WHEEL_R.bicycle, 0.045, 0, WHEEL_R.bicycle, 0.55, 4, 6),
        wheel(WHEEL_R.bicycle, 0.045, 0, WHEEL_R.bicycle, -0.55, 5, 6),
      ])!;
    }
    case 'car':
      return carVariantGeometry(0);
    case 'bus': {
      // R90: lofted body with arch openings, raked windscreen
      // glasshouse, rolled pale roof, dished wheels, mirror
      // housings, lamp housings, front-door plates. Station
      // coach/minibus/van reuse this geometry scaled (busStation).
      const parts: THREE.BufferGeometry[] = [
        loftBody(bodyStations({
          len: 11, hw: 1.25, y0: 0.35, belt: 1.65, noseY: 1.6, tailY: 1.65,
          wheelF: 3.4, wheelR: -3.4, archR: 0.62, archTop: 1.02,
        }), null),
        glasshouse({
          belt: 1.65, roofY: 2.65, hw: 1.26,
          zRearBase: -5.1, zRoofRear: -4.9, zRoofFront: 4.7, zFrontBase: 5.3,
        }),
        loftBody([
          [-5.45, 1.18, 2.6, 2.92, 1.02], [0, 1.25, 2.62, 3.05, 1.08], [5.45, 1.18, 2.6, 2.92, 1.02],
        ], '#e9e7e0'),
        fixed(2.0, 0.3, 9.6, 0.25, 0, TYRE, true),
        bumper(11, 1.27, 0.28, 0.6, true),
        bumper(11, 1.27, 0.28, 0.6, false),
        plate(1.1, 0.35, 0, 0, '#e9e7e0').rotateX(-0.54).translate(0, 2.08, 5.04), // blank destination board
        fixed(1.2, 0.18, 3.0, 3.04, -0.5, '#d8d5cc'), // roof AC pod
        fixed(0.45, 0.55, 8.5, 1.7, -0.3, SEAT).translate(-0.75, 0, 0),
        fixed(0.45, 0.55, 8.5, 1.7, -0.3, SEAT).translate(0.75, 0, 0),
        seatBack(0.55, 0.6, 1.7, 4.6, -0.7),
        dashBox(1.8, 1.75, 5.0),
        steeringWheel(-0.7, 1.95, 4.82),
        ...doorPlates(1.25, 0.5, 1.6, [[3.95, 4.65]], 1.3),
        contactQuad(1.38, 5.55),
      ];
      for (const side of [1, -1]) {
        parts.push(...mirrorUnit(side, 1.28, 2.32, 5.3, 0.34));
        parts.push(beam(0.42, 0.34, 0.1, null).rotateY(-side * 0.14).translate(side * 0.99, 0.86, 5.47));
        parts.push(beam(0.36, 0.3, 0.09, null).rotateY(side * 0.12).translate(side * 1.0, 0.95, -5.47));
        parts.push(wheel(WHEEL_R.bus, 0.28, side * 1.05, WHEEL_R.bus, 3.4, 4, 8, 8, true));
        parts.push(wheel(WHEEL_R.bus, 0.28, side * 1.05, WHEEL_R.bus, -3.4, 5, 8, 8, true));
      }
      return mergeGeometries(parts)!;
    }
    case 'truck': {
      // R90: lofted cab (arch over front axle, raked glasshouse)
      // + lofted cargo body with arch over the rear axle, corner
      // posts and top rails, dished wheels, mirror housings.
      const parts: THREE.BufferGeometry[] = [
        loftBody([
          [1.58, 1.12, 0.56, 1.66, 1.0], [2.08, 1.15, 0.5, 1.7, 1.04, 1.12],
          [2.7, 1.15, 1.08, 1.7, 1.04, 1.13], [3.32, 1.15, 0.5, 1.68, 1.04],
          [3.7, 1.07, 0.58, 1.6, 0.95, 0.98],
        ], null),
        glasshouse({
          belt: 1.7, roofY: 2.4, hw: 1.16,
          zRearBase: 1.75, zRoofRear: 1.9, zRoofFront: 3.3, zFrontBase: 3.65,
        }),
        roofPanel(1.82, 3.38, 1.12, 2.41),
        loftBody([
          [-3.8, 1.16, 0.62, 3.08, 1.06], [-3.55, 1.2, 0.55, 3.15, 1.1],
          [-2.52, 1.2, 0.55, 3.15, 1.1, 1.17], [-1.9, 1.2, 1.12, 3.15, 1.1, 1.18],
          [-1.28, 1.2, 0.55, 3.15, 1.1, 1.17], [1.4, 1.2, 0.55, 3.15, 1.1],
        ], null, 0.82),
        fixed(2.0, 0.5, 6.6, 0.3, 0.4, TYRE),
        bumper(7.5, 1.18, 0.32, 0.62, true).translate(0, 0, 0.05),
        fixed(2.44, 0.24, 0.16, 0.4, -3.78, '#26282c'),
        dashBox(1.9, 1.75, 3.35),
        seatBack(0.55, 0.55, 1.75, 2.5, -0.55),
        seatBack(0.55, 0.55, 1.75, 2.5, 0.55),
        steeringWheel(-0.55, 1.95, 3.12),
        plate(0.26, 0.09, 2.24, 3.58, MIRRORC, true),
        fixed(0.12, 2.2, 0.12, 0.8, 1.5, '#3a3d42').translate(1.05, 0, 0),
        fin(0.14, 0.15, null).translate(0, 2.44, 2.0),
        ...doorPlates(1.15, 0.65, 1.65, [[1.85, 3.5]], 1.55),
        contactQuad(1.28, 3.8),
      ];
      for (const side of [1, -1]) {
        parts.push(...mirrorUnit(side, 1.18, 2.02, 3.5, 0.32));
        parts.push(beam(0.4, 0.3, 0.1, null).rotateY(-side * 0.14).translate(side * 0.88, 0.92, 3.67));
        // Cargo corner posts + top rail (panel depth on the box body).
        parts.push(beam(0.07, 2.5, 0.07, null, 0.74).translate(side * 1.19, 1.85, -3.72));
        parts.push(beam(0.07, 2.5, 0.07, null, 0.74).translate(side * 1.19, 1.85, 1.34));
        parts.push(beam(0.06, 0.09, 5.1, null, 0.74).translate(side * 1.2, 3.1, -1.2));
        parts.push(wheel(WHEEL_R.truck, 0.28, side * 1.05, WHEEL_R.truck, 2.7, 4, 8, 8, true));
        parts.push(wheel(WHEEL_R.truck, 0.28, side * 1.05, WHEEL_R.truck, -1.9, 5, 8, 8, true));
      }
      return mergeGeometries(parts)!;
    }
    case 'tempu': {
      // R90: lofted body with rear arch openings, lofted front
      // cowl, curved canopy roof loft, mirror housings, lamp
      // housings, mudflaps, 8-seg wheels. Bajaj RE proportions,
      // driver + two passengers as before.
      const parts: THREE.BufferGeometry[] = [
        loftBody(bodyStations({
          len: 2.3, hw: 0.675, y0: 0.32, belt: 0.87, noseY: 0.82, tailY: 0.87,
          wheelF: 0.85, wheelR: -0.8, archR: 0.36, archTop: 0.6,
        }), null).translate(0, 0, -0.05),
        loftBody([ // front cowl over the single front wheel
          [0.72, 0.4, 0.42, 0.95, 0.34], [1.0, 0.42, 0.45, 1.12, 0.35],
          [1.3, 0.28, 0.58, 0.92, 0.22, 0.25],
        ], null),
        bumper(2.62, 0.62, 0.24, 0.44, true),
        plate(1.15, 0.55, 0, 0, GLASS).rotateX(-0.12).translate(0, 1.02, 1.0),
        loftBody([ // canopy roof, rolled edges
          [-1.12, 0.66, 1.82, 1.9, 0.56], [-0.1, 0.71, 1.84, 1.95, 0.6], [0.92, 0.66, 1.82, 1.9, 0.56],
        ], null, 0.8),
        fin(0.05, 0.85, '#2f3238').translate(-0.62, 0.85, 0.8),
        fin(0.05, 0.85, '#2f3238').translate(0.62, 0.85, 0.8),
        fin(0.05, 0.85, '#2f3238').translate(-0.62, 0.85, -1.0),
        fin(0.05, 0.85, '#2f3238').translate(0.62, 0.85, -1.0),
        wheel(WHEEL_R.tempu, 0.1, 0, WHEEL_R.tempu, 0.8, 4, 8),
        wheel(WHEEL_R.tempu, 0.1, -0.55, WHEEL_R.tempu, -0.8, 5, 8),
        wheel(WHEEL_R.tempu, 0.1, 0.55, WHEEL_R.tempu, -0.8, 5, 8),
        box(0.42, 0.55, 0.3, 0.85, 0.62),
        fixed(0.24, 0.26, 0.24, 1.42, 0.62, skin),
        hairCap(0.24, 0.24, 1.68, 0.62, hairFor(skin)),
        fin(0.5, 0.08, '#1c1e22').translate(0, 1.02, 0.78),
        fin(0.07, 0.36, skin).rotateX(-0.41).translate(-0.18, 1.02, 0.76),
        fin(0.07, 0.36, skin).rotateX(-0.41).translate(0.18, 1.02, 0.76),
        trousersBox(0.4, 0.5, 0.26, 0.85, -0.55).translate(-0.32, 0, 0),
        trousersBox(0.4, 0.5, 0.26, 0.85, -0.55).translate(0.32, 0, 0),
        fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(-0.32, 0, 0),
        fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(0.32, 0, 0),
        fin(0.2, 0.14, hairFor(skin)).translate(-0.32, 1.5, -0.55),
        fin(0.2, 0.14, hairFor(skin)).translate(0.32, 1.5, -0.55),
        fin(1.1, 0.4, SEAT).translate(0, 0.9, -0.78),
        contactQuad(0.74, 1.36),
      ];
      for (const side of [1, -1]) {
        parts.push(...mirrorUnit(side, 0.58, 1.42, 0.86, 0.12));
        parts.push(beam(0.2, 0.16, 0.08, null).translate(side * 0.28, 0.65, 1.26));
        parts.push(plate(0.2, 0.28, 0.06, -1.14, '#1e2023', true).translate(side * 0.55, 0, 0)); // mudflap
      }
      return mergeGeometries(parts)!;
    }
  }
}

/**
 * R90 LOD: pooled far geometry for the two highest-count kinds
 * (moto ~550 + tempu ~174 packed in the bench frame). Beyond
 * VEHICLE_NEAR_R the pre-R90 box models draw (same shader detail,
 * same silhouette envelope); inside it the lofted models above.
 * One extra instanced mesh per split kind/skin — bench draw calls
 * 36 -> 39, inside the <=40 gate. Cars/bus/truck/bicycle counts are
 * small enough to draw detailed at every range.
 *
 * ROUND 94 headroom reclaim (bench audit at midday density: traffic
 * ~202k of 308k bench tris; cars drew the 518-578-tri lofted models
 * at EVERY range — 62 cars ≈ 34k tris, most >60 m from the focus).
 * Cars join the LOD split beyond CAR_NEAR_R, pooled across all four
 * body variants into ONE extra instanced mesh (+1 draw call, 38->39
 * at the bench framing) with a per-variant envelope scale
 * (carFarScale) so a pickup/SUV/microvan keeps its length/height/
 * width silhouette; the far geometry is the variant-average envelope
 * (len 4.45, roof 1.60, hw 0.89) so wheel ellipse from the scale
 * stays <=7.5% at >=60 m. Bus/truck/bicycle counts (11/20/40 at
 * midday) stay detailed at every range. Moto/tempu far wheels drop
 * the cap to 4 segments (the detail shader circle-clips caps to a
 * perfect round outline, R7 precedent — nothing visible changes)
 * and tempu passenger trousers become fins (silhouette kept).
 */
export const VEHICLE_NEAR_R = 50;
export const CAR_NEAR_R = 60;
/**
 * ROUND 100 performance reclaim (final master-prompt pass; bench
 * audit: evening-peak sim traffic alone ~457k tris, truck 60x554 +
 * bicycle 119x272 + bus 17x528 drew detailed models at EVERY range
 * — the last kinds without a far LOD). Bus/truck/bicycle join the
 * split (bus/truck are 7.5-11 m long, so their near radius is
 * 70 m; bicycle shares the 50 m moto/tempu radius). Far geometry
 * keeps the silhouette envelope + detail shader; wheels drop to
 * 6-seg band / 4-seg circle-clipped caps. Empty instanced meshes
 * cost no draw call (three returns on primcount 0), so at the
 * bench framing the far meshes simply replace the near ones.
 * LOD distance is now the true CAMERA distance when the caller
 * passes it (map mode used ground distance to the view centre, so
 * a moto at the centre of an 880 m-high bench view drew the
 * 396-tri near model for a ~4 px silhouette).
 */
export const LARGE_VEHICLE_NEAR_R = 70;
export const LOD_SPLIT_KINDS = new Set<VehicleKind>(['moto', 'tempu', 'car', 'bicycle', 'bus', 'truck']);
export function vehicleLodFar(kind: VehicleKind, dist: number): boolean {
  if (!LOD_SPLIT_KINDS.has(kind)) return false;
  const r = kind === 'car' ? CAR_NEAR_R
    : kind === 'bus' || kind === 'truck' ? LARGE_VEHICLE_NEAR_R
    : VEHICLE_NEAR_R;
  return dist > r;
}
/** ROUND 100: walkers beyond this camera distance pack the far
 *  geometry (same limb tags/shader, fin body, big-silhouette cast
 *  fins kept). Pure. */
export const WALKER_NEAR_R = 60;
export function walkerLodFar(dist: number): boolean {
  return Number.isFinite(dist) && dist > WALKER_NEAR_R;
}
/** R94: per-variant envelope scale for the pooled car far mesh,
 *  relative to the far geometry's average envelope. Pure. */
export function carFarScale(variant: number): [number, number, number] {
  // [hw, roofY, len] per variant, from carVariantGeometry specs.
  const spec: [number, number, number][] = [
    [0.90, 1.49, 4.3], [0.90, 1.60, 4.6], [0.91, 1.72, 4.56], [0.85, 1.70, 4.4],
  ];
  const s = spec[variant] ?? spec[0];
  return [s[0] / 0.89, s[1] / 1.60, s[2] / 4.45];
}
export function vehicleGeometryFar(kind: VehicleKind, skin: string = SKIN): THREE.BufferGeometry {
  if (kind === 'moto') {
    return mergeGeometries([
      fixed(0.4, 0.55, 1.5, 0.35, 0, '#2f3238'),
      box(0.46, 0.62, 0.36, 0.85, -0.12),
      box(0.44, 0.14, 0.55, 1.15, 0.18),
      fixed(0.3, 0.3, 0.32, 1.47, -0.08, HELMET),
      fin(0.12, 0.55, '#2d3138').rotateX(0.7).translate(-0.24, 0.45, 0.1),
      fin(0.12, 0.55, '#2d3138').rotateX(0.7).translate(0.24, 0.45, 0.1),
      plate(0.16, 0.14, 0.78, 0.76, '#d8d4c0'),
      fin(0.12, 0.2, '#1c1e22').translate(-0.3, 1.18, 0.38),
      fin(0.12, 0.2, '#1c1e22').translate(0.3, 1.18, 0.38),
      // R94: capSeg 6->4 (shader circle-clips the cap round; -8 tris).
      wheel(WHEEL_R.moto, 0.09, 0, WHEEL_R.moto, 0.62, 4, 6, 4),
      wheel(WHEEL_R.moto, 0.09, 0, WHEEL_R.moto, -0.62, 5, 6, 4),
      contactQuad(0.34, 0.94),
    ])!;
  }
  if (kind === 'car') {
    // R94 pooled car far model: variant-average envelope (len 4.45,
    // roof 1.60, hw 0.89; per-variant scale in carFarScale), lofted
    // body with arch openings + glasshouse so the silhouette and the
    // detail-shader glass/lamp bands match the near models at >=60 m.
    // No interior/mirrors/door plates (sub-pixel at that range).
    const parts: THREE.BufferGeometry[] = [
      loftBody([
        [-2.225, 0.83, 0.38, 0.92, 0.71, 0.73],
        [-1.4, 0.89, 0.72, 0.96, 0.80, 0.87],
        [-0.2, 0.89, 0.32, 0.96, 0.80],
        [1.4, 0.89, 0.72, 0.96, 0.80, 0.87],
        [2.225, 0.84, 0.39, 0.90, 0.71, 0.75],
      ], null),
      glasshouse({ belt: 0.96, roofY: 1.60, hw: 0.81, zRearBase: -1.55, zRoofRear: -1.05, zRoofFront: 0.75, zFrontBase: 1.35 }),
      box(1.34, 0.07, 1.95, 1.585, -0.15, 0.96),
      fixed(1.48, 0.45, 3.15, 0.12, 0, TYRE, true),
      beam(1.8, 0.26, 0.24, '#26282c').translate(0, 0.39, 2.18),
      beam(1.8, 0.26, 0.24, '#26282c').translate(0, 0.39, -2.18),
      plate(0.52, 0.13, 0.33, 2.31, '#a52a2a'),
      plate(0.52, 0.13, 0.33, -2.31, '#a52a2a', true),
      contactQuad(0.95, 2.25),
    ];
    for (const side of [1, -1]) {
      parts.push(fin(0.14, 0.13, '#26282c').translate(side * 0.9, 1.08, 1.15));
      parts.push(wheel(WHEEL_R.car, 0.2, side * 0.78, WHEEL_R.car, 1.4, 4, 6, 4));
      parts.push(wheel(WHEEL_R.car, 0.2, side * 0.78, WHEEL_R.car, -1.4, 5, 6, 4));
    }
    return mergeGeometries(parts)!;
  }
  if (kind === 'bicycle') {
    // ROUND 100 far bicycle: fin frame triangle + rider silhouette,
    // pedal limb tags kept so legs still turn; 6-seg band / 4-seg
    // circle-clipped caps. Same envelope as the near model.
    return mergeGeometries([
      fin(0.05, 1.05, '#3a3f45').rotateX(1.25).translate(0, 0.55, 0),
      fin(0.05, 0.62, '#3a3f45').rotateX(-0.5).translate(0, 0.72, -0.18),
      beam(0.46, 0.04, 0.05, '#1c1e22').translate(0, 1.04, 0.4),
      beam(0.2, 0.06, 0.3, '#26221e').translate(0, 1.02, -0.36),
      box(0.4, 0.54, 0.3, 0.9, -0.16),
      fixed(0.24, 0.26, 0.24, 1.47, -0.1, skin),
      hairCap(0.24, 0.26, 1.73, -0.1, hairFor(skin)),
      fin(0.07, 0.68, skin).rotateX(-0.91).translate(-0.2, 0.98, 0.42),
      fin(0.07, 0.68, skin).rotateX(-0.91).translate(0.2, 0.98, 0.42),
      tagLimb(fin(0.11, 0.52, '#2d3138').rotateX(0.55).translate(-0.1, 0.55, 0.02), 1, 0.88, -0.05),
      tagLimb(fin(0.11, 0.52, '#2d3138').rotateX(-0.55).translate(0.1, 0.55, -0.18), 2, 0.88, -0.05),
      wheel(WHEEL_R.bicycle, 0.045, 0, WHEEL_R.bicycle, 0.55, 4, 6, 4),
      wheel(WHEEL_R.bicycle, 0.045, 0, WHEEL_R.bicycle, -0.55, 5, 6, 4),
      contactQuad(0.24, 0.88),
    ])!;
  }
  if (kind === 'bus') {
    // ROUND 100 far bus: lofted envelope + glasshouse (detail
    // shader glass/lamp bands match), pale roof, blank destination
    // board, 6-seg band / 4-seg caps. No interior (behind glass
    // at >=70 m the seat blocks are sub-pixel).
    const parts: THREE.BufferGeometry[] = [
      loftBody([
        [-5.45, 1.18, 0.38, 1.65, 1.05], [-3.4, 1.25, 0.35, 1.65, 1.12, 1.2],
        [0, 1.25, 0.35, 1.65, 1.12], [3.4, 1.25, 0.35, 1.65, 1.12, 1.2],
        [5.45, 1.18, 0.38, 1.6, 1.05],
      ], null),
      glasshouse({
        belt: 1.65, roofY: 2.65, hw: 1.26,
        zRearBase: -5.1, zRoofRear: -4.9, zRoofFront: 4.7, zFrontBase: 5.3,
      }),
      box(2.3, 0.45, 10.6, 2.6, 0, 0.92),
      fixed(1.2, 0.18, 3.0, 3.04, -0.5, '#d8d5cc'), // roof AC pod
      fixed(2.0, 0.3, 9.6, 0.25, 0, TYRE, true),
      beam(2.5, 0.28, 0.24, '#26282c').translate(0, 0.6, 5.42),
      beam(2.5, 0.28, 0.24, '#26282c').translate(0, 0.6, -5.42),
      plate(1.1, 0.35, 0, 0, '#e9e7e0').rotateX(-0.54).translate(0, 2.08, 5.04),
      plate(0.52, 0.13, 0.33, 5.56, '#a52a2a'),
      contactQuad(1.38, 5.55),
    ];
    for (const side of [1, -1]) {
      parts.push(fin(0.16, 0.34, '#26282c').translate(side * 1.32, 2.32, 5.3));
      parts.push(wheel(WHEEL_R.bus, 0.28, side * 1.05, WHEEL_R.bus, 3.4, 4, 6, 4));
      parts.push(wheel(WHEEL_R.bus, 0.28, side * 1.05, WHEEL_R.bus, -3.4, 5, 6, 4));
    }
    return mergeGeometries(parts)!;
  }
  if (kind === 'truck') {
    // ROUND 100 far truck: cab loft + glasshouse + cargo box
    // envelope, 6-seg band / 4-seg caps, no interior/door plates.
    const parts: THREE.BufferGeometry[] = [
      loftBody([
        [1.58, 1.12, 0.56, 1.66, 1.0], [2.7, 1.15, 0.5, 1.7, 1.04, 1.13],
        [3.7, 1.07, 0.58, 1.6, 0.95, 0.98],
      ], null),
      glasshouse({
        belt: 1.7, roofY: 2.4, hw: 1.16,
        zRearBase: 1.75, zRoofRear: 1.9, zRoofFront: 3.3, zFrontBase: 3.65,
      }),
      box(2.24, 0.08, 1.6, 2.38, 2.6, 0.95),
      box(2.4, 2.6, 5.2, 0.55, -1.2, 0.9),
      fixed(2.0, 0.5, 6.6, 0.3, 0.4, TYRE),
      beam(2.36, 0.32, 0.24, '#26282c').translate(0, 0.62, 3.72),
      fixed(2.44, 0.24, 0.16, 0.4, -3.78, '#26282c'),
      plate(0.52, 0.13, 0.33, 3.86, '#a52a2a'),
      contactQuad(1.28, 3.8),
    ];
    for (const side of [1, -1]) {
      parts.push(fin(0.16, 0.32, '#26282c').translate(side * 1.22, 2.02, 3.5));
      parts.push(wheel(WHEEL_R.truck, 0.28, side * 1.05, WHEEL_R.truck, 2.7, 4, 6, 4));
      parts.push(wheel(WHEEL_R.truck, 0.28, side * 1.05, WHEEL_R.truck, -1.9, 5, 6, 4));
    }
    return mergeGeometries(parts)!;
  }
  // tempu far (pre-R90 Bajaj RE box model)
  return mergeGeometries([
    box(1.35, 0.55, 2.3, 0.32, -0.05),
    box(0.85, 0.5, 0.45, 0.45, 1.05),
    box(0.68, 0.28, 0.32, 0.9, 0.98),
    fixed(1.38, 0.18, 0.12, 0.26, 1.3, '#26282c'),
    plate(1.15, 0.55, 0, 0, GLASS).rotateX(-0.12).translate(0, 1.02, 1.0),
    box(1.42, 0.09, 2.0, 1.86, -0.1, 0.8),
    fin(0.05, 0.85, '#2f3238').translate(-0.62, 0.85, 0.8),
    fin(0.05, 0.85, '#2f3238').translate(0.62, 0.85, 0.8),
    fin(0.05, 0.85, '#2f3238').translate(-0.62, 0.85, -1.0),
    fin(0.05, 0.85, '#2f3238').translate(0.62, 0.85, -1.0),
    // R94: capSeg 6->4 (shader circle-clips the cap round; -8 tris).
    wheel(WHEEL_R.tempu, 0.1, 0, WHEEL_R.tempu, 0.8, 4, 6, 4),
    wheel(WHEEL_R.tempu, 0.1, -0.55, WHEEL_R.tempu, -0.8, 5, 6, 4),
    wheel(WHEEL_R.tempu, 0.1, 0.55, WHEEL_R.tempu, -0.8, 5, 6, 4),
    box(0.42, 0.55, 0.3, 0.85, 0.62),
    fixed(0.24, 0.26, 0.24, 1.42, 0.62, skin),
    hairCap(0.24, 0.24, 1.68, 0.62, hairFor(skin)),
    fin(0.5, 0.08, '#1c1e22').translate(0, 1.02, 0.78),
    fin(0.07, 0.36, skin).rotateX(-0.41).translate(-0.18, 1.02, 0.76),
    fin(0.07, 0.36, skin).rotateX(-0.41).translate(0.18, 1.02, 0.76),
    // R94: passenger trousers as crossed fins at far range (the
    // seated silhouette behind the canopy posts is unchanged; -12 tris).
    fin(0.4, 0.5, '#3a3f46').translate(-0.32, 0.85, -0.55),
    fin(0.4, 0.5, '#3a3f46').translate(0.32, 0.85, -0.55),
    fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(-0.32, 0, 0),
    fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(0.32, 0, 0),
    fin(0.2, 0.14, hairFor(skin)).translate(-0.32, 1.5, -0.55),
    fin(0.2, 0.14, hairFor(skin)).translate(0.32, 1.5, -0.55),
    fin(1.1, 0.4, SEAT).translate(0, 0.9, -0.78),
    contactQuad(0.74, 1.36),
  ])!;
}

/** Detail Round 4 widens every palette (appended colours only — the spawn
 *  stream draws the same number of r() values; only the lookup changes). */
const PALETTE: Record<VehicleKind, string[]> = {
  moto: ['#e9e9e9', '#1f2024', '#c0392b', '#2e86de', '#8e44ad', '#d35400', '#7f8c8d', '#e84393', '#16a085', '#f39c12', '#5d6d7e', '#7b241c', '#145a32', '#b7950b'],
  bicycle: ['#2d3436', '#0984e3', '#00b894', '#fdcb6e', '#d63031', '#6c5ce7', '#e17055', '#636e72'],
  car: ['#f2f2f2', '#2b2d33', '#bdc3c7', '#c0392b', '#2e86de', '#7f8c8d', '#ffffff', '#1e3799', '#7b241c', '#b7950b', '#145a32', '#5d6d7e', '#95a5a6', '#4a4e69', '#8d6e63', '#37474f'],
  bus: ['#27ae60', '#2e86de', '#16a085', '#e67e22', '#c0392b', '#f5f5f5', '#7d3c98', '#d35400', '#1e8449'],
  truck: ['#f0f0f0', '#2980b9', '#c0392b', '#f39c12', '#1e8449', '#e67e22', '#5d6d7e', '#7b241c'],
  tempu: ['#1f9d55', '#f5c542', '#2e86de', '#e74c3c', '#f2f2f2', '#e67e22', '#12a5a0', '#27ae60', '#d35400'],
};
const CLOTHES = ['#2d3436', '#0984e3', '#d63031', '#fdcb6e', '#00b894', '#e17055', '#f5f6fa', '#6c5ce7', '#b03a5b', '#1abc9c', '#e67e22', '#8e6e53', '#34495e', '#c2185b', '#7b2d26', '#d9a441', '#7fb3d5', '#1e6b52', '#e5989b', '#606c38', '#283618', '#dda15e'];
/** MAH-001 deep pass: bazaar-band pedestrians draw from a wider everyday
 *  palette (kurta/sari/shirt colour blocks) so the crowd reads varied. */
const BAZAAR_CLOTHES = [...CLOTHES, '#efe6d0', '#3d348b', '#b5542c', '#f4f1de', '#9b2226', '#ee9b00', '#005f73', '#94d2bd'];

/**
 * R90: parked variants get the same lofted silhouette as traffic
 * (arch openings, raked glasshouse, rolled roof, mirrors, lamp
 * housings, door plates) in lean form — 8-station body, tyre discs
 * in the arches instead of spinning wheels, no interior — because
 * kerbside chunks instance hundreds at once. Dimensions match
 * carVariantGeometry; hash selection in streetDetails unchanged.
 */
function parkedLean(s: CarSpec, bed: boolean): THREE.BufferGeometry {
  const archTop = 0.72, archR = 0.46;
  const st: LoftStation[] = [
    [-s.len / 2, s.hw * 0.93, s.y0 + 0.06, s.tailY - 0.05, s.hw * 0.8, s.hw * 0.82],
    [-s.wheelZ - archR, s.hw, s.y0, s.belt, s.hw * 0.9],
    [-s.wheelZ, s.hw, archTop, s.belt, s.hw * 0.9, s.hw * 0.98],
    [-s.wheelZ + archR, s.hw, s.y0, s.belt, s.hw * 0.9],
    [s.wheelZ - archR, s.hw, s.y0, s.belt, s.hw * 0.9],
    [s.wheelZ, s.hw, archTop, s.belt, s.hw * 0.9, s.hw * 0.98],
    [s.wheelZ + archR, s.hw, s.y0, s.belt, s.hw * 0.9],
    [s.len / 2, s.hw * 0.94, s.y0 + 0.07, s.noseY - 0.06, s.hw * 0.8, s.hw * 0.84],
  ];
  const parts: THREE.BufferGeometry[] = [
    loftBody(st, null),
    glasshouse({
      belt: s.belt, roofY: s.roofY, hw: s.glassHw,
      zRearBase: s.zRearBase, zRoofRear: s.zRoofRear, zRoofFront: s.zRoofFront, zFrontBase: s.zFrontBase,
    }),
    roofPanel(s.roofZ0, s.roofZ1, s.roofHw, s.roofY + 0.01),
    fixed(s.hw * 1.66, 0.45, s.len - 1.3, 0.12, 0, TYRE, true),
    bumper(s.len, s.hw + 0.02, 0.26, 0.52, true),
    bumper(s.len, s.hw + 0.02, 0.26, 0.52, false),
    plate(0.52, 0.13, 0.33, s.len / 2 + 0.012, '#a52a2a'),
    plate(0.52, 0.13, 0.33, -s.len / 2 - 0.012, '#a52a2a', true),
    ...doorPlates(s.hw, 0.5, s.belt - 0.04, s.doorSpans, s.handleY),
  ];
  if (bed) {
    parts.push(
      box(0.08, 0.42, 1.9, 0.94, -1.25).translate(-0.86, 0, 0),
      box(0.08, 0.42, 1.9, 0.94, -1.25).translate(0.86, 0, 0),
      beam(0.12, 0.05, 1.94, null).translate(-0.86, 1.36, -1.25),
      beam(0.12, 0.05, 1.94, null).translate(0.86, 1.36, -1.25),
      box(1.8, 0.42, 0.08, 0.94, -2.26),
    );
  }
  for (const side of [1, -1]) {
    parts.push(...mirrorUnit(side, s.hw - 0.01, s.mirrorY, s.mirrorZ));
    parts.push(beam(0.38, 0.25, 0.1, null).rotateY(-side * 0.16).translate(side * s.lampX, s.lampY, s.len / 2 - 0.07));
    // Tyre + hub discs seated in the arch openings.
    for (const wz of [s.wheelZ, -s.wheelZ]) {
      const disc = new THREE.CircleGeometry(WHEEL_R.car, 10)
        .rotateZ(Math.PI / 10).rotateY(side * Math.PI / 2).translate(side * (s.hw - 0.04), WHEEL_R.car, wz).toNonIndexed();
      disc.deleteAttribute('uv');
      parts.push(finishPart(disc, TYRE));
      const hub = new THREE.CircleGeometry(WHEEL_R.car * 0.55, 8)
        .rotateY(side * Math.PI / 2).translate(side * (s.hw - 0.03), WHEEL_R.car, wz).toNonIndexed();
      hub.deleteAttribute('uv');
      parts.push(finishPart(hub, '#565c63'));
    }
  }
  return mergeGeometries(parts)!;
}

const PARKED_SPECS: CarSpec[] = [
  { len: 4.3, hw: 0.9, y0: 0.32, belt: 0.94, noseY: 0.88, tailY: 0.92, wheelZ: 1.35, wheelX: 0.78, glassHw: 0.81, roofY: 1.49, zRearBase: -1.325, zRoofRear: -0.95, zRoofFront: 0.35, zFrontBase: 0.925, roofZ0: -1.0, roofZ1: 0.42, roofHw: 0.8, doorSpans: [[0.02, 0.88], [-0.98, 0.02]], handleY: 0.8, mirrorY: 1.06, mirrorZ: 0.82, lampY: 0.69, lampX: 0.68 },
  { len: 4.6, hw: 0.9, y0: 0.32, belt: 0.94, noseY: 0.9, tailY: 0.94, wheelZ: 1.5, wheelX: 0.78, glassHw: 0.81, roofY: 1.6, zRearBase: -0.4, zRoofRear: -0.2, zRoofFront: 1.05, zFrontBase: 1.5, roofZ0: -0.28, roofZ1: 1.12, roofHw: 0.8, doorSpans: [[0.5, 1.42], [-0.35, 0.5]], handleY: 0.82, mirrorY: 1.14, mirrorZ: 1.35, lampY: 0.74, lampX: 0.68 },
  { len: 4.56, hw: 0.91, y0: 0.32, belt: 1.0, noseY: 0.94, tailY: 1.0, wheelZ: 1.4, wheelX: 0.79, glassHw: 0.83, roofY: 1.72, zRearBase: -1.9, zRoofRear: -1.7, zRoofFront: 0.75, zFrontBase: 1.2, roofZ0: -1.78, roofZ1: 0.85, roofHw: 0.82, doorSpans: [[0.2, 1.12], [-0.85, 0.2]], handleY: 0.86, mirrorY: 1.16, mirrorZ: 1.05, lampY: 0.74, lampX: 0.7 },
  { len: 4.4, hw: 0.85, y0: 0.3, belt: 0.92, noseY: 0.86, tailY: 0.92, wheelZ: 1.3, wheelX: 0.74, glassHw: 0.78, roofY: 1.7, zRearBase: -2.05, zRoofRear: -1.85, zRoofFront: 1.05, zFrontBase: 1.55, roofZ0: -1.92, roofZ1: 1.15, roofHw: 0.77, doorSpans: [[0.6, 1.5], [-0.4, 0.6]], handleY: 0.8, mirrorY: 1.12, mirrorZ: 1.45, lampY: 0.67, lampX: 0.63 },
];

export function parkedCarGeometry(): THREE.BufferGeometry {
  return parkedLean(PARKED_SPECS[0], false);
}

export function parkedVariantGeometry(variant: number): THREE.BufferGeometry {
  return parkedLean(PARKED_SPECS[variant] ?? PARKED_SPECS[0], variant === 1);
}

/**
 * Completion Round 3: peak-hour draw-radius tiering. Drawn vehicle
 * triangles scale with the area inside the cull radius, so at peak
 * density (17:48 shows ~2× the noon vehicles) the radius shrinks by
 * sqrt(750/shown) — holding the drawn vehicle count roughly at the
 * noon level without touching densities or behaviour. Floor 0.55×
 * (121 m) keeps street-level views populated; noon (≤750 shown)
 * keeps the full 220 m, so the noon bench is unchanged.
 *
 * Realism Completion: exponent steepened 0.5 → 0.6 and the floor
 * lowered 0.55 → 0.50, so the 17:48 peak draws ~150 m instead of
 * ~160 m (≈12% fewer peak vehicle triangles) while noon (≤750
 * shown) still clamps to the full 220 m — the noon bench and all
 * densities/behaviour are untouched. The boundary scale-fade
 * (item 7) hides the tighter radius at street level.
 */
export function cullRadiusFor(shownVehicles: number): number {
  return 220 * THREE.MathUtils.clamp(Math.pow(750 / Math.max(1, shownVehicles), 0.6), 0.5, 1);
}

/** Free-flow speed for the kind on a road class, m/s. */
const speedOf = (kind: VehicleKind, cls: RoadClass) => (kind === 'bicycle' ? 4 : FREE_SPEED[cls] * PACE[kind]);

/** Writes an instance colour only when it differs from the buffer's current value;
 * returns true when the buffer changed, so callers can flag the GPU upload only then.
 * In steady state (same vehicles packed in the same order) colours never change, so
 * the per-frame instanceColor re-upload disappears. */
function writeInstanceColor(mesh: THREE.InstancedMesh, slot: number, c: THREE.Color): boolean {
  const attr = mesh.instanceColor;
  if (!attr) { mesh.setColorAt(slot, c); return true; }
  const a = attr.array as Float32Array;
  const i = slot * 3;
  if (a[i] === c.r && a[i + 1] === c.g && a[i + 2] === c.b) return false;
  a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b;
  return true;
}

const SIDEWALK_ROADS = new Set<RoadClass>(['primary', 'secondary', 'tertiary', 'residential']);



export class Traffic {
  readonly group = new THREE.Group();
  /** Instanced body meshes keyed by kind + skin tone (see bodyKeyOf). */
  readonly bodies = new Map<string, THREE.InstancedMesh>();
  readonly lights: THREE.InstancedMesh;
  /** One instanced mesh per skin tone × bag variant (WALKER_SKINS × 2, Detail
   *  Round 4), indexed skin * 2 + (bag ? 1 : 0); null when a variant is empty. */
  readonly walkers: (THREE.InstancedMesh | null)[] = [];
  /** Animation Round 1: per-instance limb phase attributes (walk cycle for
   *  pedestrians, pedal phase for bicycles), written in packed order each frame. */
  private bodyPhase = new Map<string, THREE.InstancedBufferAttribute>();
  private walkerPhase: (THREE.InstancedBufferAttribute | null)[] = [];
  /** Animation Round 2: per-instance gait/head (aAnim vec3) and wheel-angle
   *  (aWheel) attributes, written in packed order each frame. */
  private bodyAnim = new Map<string, THREE.InstancedBufferAttribute>();
  private bodyWheel = new Map<string, THREE.InstancedBufferAttribute>();
  private walkerAnim: (THREE.InstancedBufferAttribute | null)[] = [];
  /** OVERHAUL PHASE 2: per-instance archetype index, packed order. */
  private walkerCast: (THREE.InstancedBufferAttribute | null)[] = [];
  /** Animation Round 2: per-path polyline vertex turn angles (radians at
   *  each interior vertex, by path distance) for curvature slowdown. */
  private turns: { d: number; ang: number }[][] = [];
  readonly trains: THREE.InstancedMesh | null = null;
  overlay: THREE.Mesh | null = null;
  private vehicles: Vehicle[] = [];
  private people: Walker[] = [];
  private ends = new Map<string, { path: number; atStart: boolean }[]>();
  /** Animation Round 3: junction connections among walkable paths (the
   *  vehicle `ends` map covers drivable paths only), so walkers can
   *  continue onto a connected footpath after crossing at a junction. */
  private walkEnds = new Map<string, { path: number; atStart: boolean }[]>();
  /** Animation Round 3: per-frame behaviour scratch (allocated once,
   *  reused): leader index + bumper gap per vehicle, junction claims,
   *  and junctions where a walker is currently crossing. */
  private leaderOf = new Int32Array(0);
  private gapOf = new Float32Array(0);
  /** Realism Completion: reverse of leaderOf (who follows me), for
   *  the reverse-in parking guard. Rebuilt with leaderOf each frame. */
  private followerOf = new Int32Array(0);
  /** Realism Completion: recently vacated kerb spots per path (path
   *  distances), so the next parking car can take a freed spot —
   *  spot turnover inside Traffic. The static street-parked set
   *  (streetDetails) is separate dressing and does not exchange
   *  (documented in the QC note). */
  private kerbSpots = new Map<number, number[]>();
  /** Per-vehicle mirror check: 1 = don't ease sideways this frame
   *  (another vehicle is alongside in the target lateral band). */
  private latHold = new Uint8Array(0);
  /** Completion Round 3: hard lateral keep-out bounds per vehicle —
   *  the nearest alongside vehicle's body edge on each side. Easing
   *  latCur is clamped to [latLo, latHi] so a filtering two-wheeler
   *  easing back can never clip the vehicle beside it (the R3 graze:
   *  the binary mirror check froze latCur only after it had already
   *  entered the band by up to ~7 cm). */
  private latLo = new Float32Array(0);
  private latHi = new Float32Array(0);
  /** Per-vehicle travel coordinate (dir × d) scratch for group sorting,
   *  and reusable (path, direction) group arrays. */
  private sKey = new Float32Array(0);
  private groupScratch = new Map<number, number[]>();
  /** SMOOTHNESS ROUND: walker update scratch (was a fresh Map + arrays
   *  allocated every frame — steady GC pressure at 60 fps). */
  private walkerByPath = new Map<number, Walker[]>();
  private walkerCounts: number[] = [];
  /** CROWD CLOSE-UP drawer (null: every walker is an instance). */
  closeUp: CloseUpCrowd | null = null;
  private walkerDirty: boolean[] = [];
  /** Animation Round 3: cached junction keys per path end ([start, end])
   *  and whether each end connects to another drivable path — avoids
   *  rebuilding key strings in the per-frame yield checks. */
  private pathEndKey: [string, string][] = [];
  private junctionOther: [boolean, boolean][] = [];
  private endClaims = new Map<string, { dist: number; path: number; idx: number }>();
  private crossingAt = new Set<string>();
  private trainState: { path: number; d: number; dir: 1 | -1; speed: number; cur: number }[] = [];
  private overlayRanges: { path: number; start: number; count: number }[] = [];
  /** Per path: share of its peak load shown now, and speed ratio. */
  private ratio: Float32Array;
  private speedRatio: Float32Array;
  private boost: Float32Array;
  private peak: Float32Array;
  private night = 0;
  private lampRain = 0; // ROUND 129
  private lampFog = 0;
  private lampLevel = 0;
  private beamLevel = 0;
  private walk = 0.5;
  private r = rng(99);
  private tmp = new THREE.Object3D();
  /** OVERHAUL PHASE 2: scratch for walker world positions. */
  private scratchWorld = new THREE.Vector3();
  /** Scratch colour for per-frame brake-light writes (Animation Round 2). */
  private tmpColor = new THREE.Color();
  private pos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private localFocus = new THREE.Vector3();
  private tierLocalFocus = new THREE.Vector3();
  private localCam = new THREE.Vector3();
  /** Frame counter for half-rate integration of far vehicles. */
  private frame = 0;
  /** Vehicle Completion: accumulated simulation time (s) — drives the
   *  indicator blink phase and the kerb-parking cycle. */
  private time = 0;
  /** Per body-mesh packed-instance counters, reset each frame (no per-frame Map). */
  private writtenCount: Record<string, number> = {};
  private colorChanged: Record<string, boolean> = {};
  /** OVERHAUL PHASE 5: real named places (data POIs) NPCs head to,
   *  bus/tempu stop distances per path, current schedule phase, and
   *  the player's local position (spawn keep-out + reactions). */
  private lifePlaces: LifePlace[] = [];
  private stopsByPath = new Map<number, number[]>();
  private lifePhase = schedulePhase(12);
  private playerLocal: { x: number; z: number } | null = null;
  /** ROUND 121: queued NPC driver tapped the horn at world (x, z).
   *  Wired by CityScene to the pooled horn one-shot (distance/pan);
   *  silent until the user enables sound, like every cue. */
  onNpcHorn: ((x: number, z: number) => void) | null = null;
  private lastNpcHornAt = -Infinity;
  /** ROUND 123: a car is rolling backward into its kerb spot at
   * world (x, z) and its beeper fired. Wired by CityScene to
   * the pooled reverse-beep one-shot (distance/pan). */
  onReverseBeep: ((x: number, z: number) => void) | null = null;
  private lastReverseBeepAt = -Infinity;
  /** ROUND 132: a bus/truck air brake hissed settling to a stop
   * at world (x, z). Wired by CityScene to the pooled air-brake
   * one-shot (distance/pan), sound-toggle gated like every cue. */
  onAirBrake: ((x: number, z: number) => void) | null = null;
  private lastAirBrakeAt = -Infinity;
  /** ROUND 141: a cyclist rang the thumb bell at world (x, z).
   * Wired by CityScene to the pooled bicycle-bell one-shot
   * (distance/pan), sound-toggle gated like every cue. */
  onBicycleBell: ((x: number, z: number) => void) | null = null;
  private lastBicycleBellAt = -Infinity;
  /** ROUND 134: an NPC bus/truck is exhaling diesel exhaust at
   * world (x, y, z) with puff velocity (vx, vz). Wired by
   * CityScene to Explore's pooled DamageFx.emitExhaust (same
   * Points pool as the player's R78 exhaust; zero new tris/calls). */
  onDieselExhaust: ((x: number, y: number, z: number, vx: number, vz: number,
    rate: number, darkness: number, opacity: number, dt: number) => void) | null = null;
  private exhaustTmp = new THREE.Vector3();
  private exhaustDirTmp = new THREE.Vector3();
  private obstaclePosition=new THREE.Vector3();
  private obstacleDirection=new THREE.Vector3();
  private obstacleScale=new THREE.Vector3();
  private obstacles=new MovingObstacleIndex();
  private pathBuckets: Vehicle[][];
  /** P2: every vehicle per path (any fade), rebuilt each update; a vehicle
   *  that changes path mid-frame is appended to its new path's list. Only
   *  valid while `pathAllLive` (inside update). Readers re-check u.path. */
  private pathAll: Vehicle[][] = [];
  private pathAllLive = false;

  blocksCircle(x:number,z:number,radius:number):boolean {return this.obstacles.blocksCircle(x,z,radius);}
  /** OVERHAUL PHASE 3 (§4): nearest vehicle the player could enter
   *  — kerb-parked cars (empty) or vehicles stopped in traffic
   *  (driver aboard, takeover/passenger). Bicycles excluded.
   *  Positions are world XZ (traffic group transform applied);
   *  yaw is converted to the player convention (forward -Z). */
  nearestEnterable(x:number,z:number,maxDist=14): EnterableVehicle | null {
    let best: EnterableVehicle | null = null;
    const pos=new THREE.Vector3(), dir=new THREE.Vector3();
    for(let i=0;i<this.vehicles.length;i++){
      const v=this.vehicles[i];
      if(v.claimed||!v.shown||v.fade<.6||v.kind==='bicycle')continue;
      const p=this.paths[v.path];
      pointAt(p,v.d,vehiclePathOffset(v.latCur,v.dir,this.drivingSide),pos,dir);
      pos.applyMatrix4(this.group.matrixWorld);
      const distance=Math.hypot(pos.x-x,pos.z-z);
      if(distance>maxDist||(best&&distance>=best.distance))continue;
      if(v.dir<0)dir.negate();
      const parked=v.parkState===2;
      // Round 78: car body variants claim as their real kind
      // (1 pickup, 2 SUV; 0 sedan / 3 microvan stay 'car'), and
      // kerb-parked vehicles carry a deterministic locked state.
      const driveKind: DriveKind = v.kind === 'car'
        ? (v.variant === 1 ? 'pickup' : v.variant === 2 ? 'suv' : 'car')
        : v.kind as DriveKind;
      best={id:i,kind:driveKind,x:pos.x,z:pos.z,
        yaw:Math.atan2(dir.x,dir.z)+Math.PI,
        speed:parked?0:Math.max(0,v.speed),parked,occupied:!parked,distance,
        locked:parkedLocked(i,parked,!parked)};
    }
    return best;
  }
  /** ROUND 98: nearest moving vehicle for the spatial pass-by
   *  audio layer (traffic was completely silent). Read-only scan,
   *  called only while sound runs (~8 Hz from CityScene), never on
   *  the bench path. Bicycles excluded (no engine), parked/creeping
   *  excluded. Velocity is world-space for Doppler/pan. */
  nearestAudibleVehicle(x: number, z: number, maxDist = 90):
    { x: number; z: number; vx: number; vz: number; speed: number; kind: VehicleKind; distance: number } | null {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    let best: { x: number; z: number; vx: number; vz: number; speed: number; kind: VehicleKind; distance: number } | null = null;
    const pos = new THREE.Vector3(), dir = new THREE.Vector3();
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.claimed || !v.shown || v.fade < .6 || v.kind === 'bicycle') continue;
      const speed = Math.max(0, v.speed);
      if (speed < 2 || v.parkState === 2) continue;
      const p = this.paths[v.path];
      pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), pos, dir);
      pos.applyMatrix4(this.group.matrixWorld);
      const distance = Math.hypot(pos.x - x, pos.z - z);
      if (distance > maxDist || (best && distance >= best.distance)) continue;
      const sgn = v.dir < 0 ? -1 : 1;
      best = { x: pos.x, z: pos.z, vx: dir.x * sgn * speed, vz: dir.z * sgn * speed, speed, kind: v.kind, distance };
    }
    return best;
  }

  /** OVERHAUL PHASE 3: hand a vehicle to the player. The instanced
   *  copy fades out, stops claiming junctions/obstacles, and never
   *  rejoins — the detailed model the player drives IS this vehicle
   *  from now on (it stays where the player leaves it). */
  claimVehicle(id:number):boolean {
    const v=this.vehicles[id];
    if(!v||v.claimed)return false;
    // ROUND 82: taking an NPC's own vehicle — the driver gets out
    // and flees/calls police (wanted heat is explore's existing
    // takeover/theft offense); nobody is harmed, nobody fights.
    if (v.owner >= 0) {
      const w = this.people[v.owner];
      if (w && w.npcState === 'driving') {
        const p = this.paths[v.path];
        w.path = v.path;
        w.d = Math.min(Math.max(v.d + v.dir * 2, 0.5), Math.max(0.5, p.length - 0.5));
        w.dir = v.dir;
        w.lateral = p.road.width / 2 + 0.9;
        w.latOff = 0; w.cross = 0; w.curSpeed = 0.3;
        w.wx = NaN; w.wz = NaN;
        const r = driverTheftReaction(true, 0);
        w.fleeT = Math.max(w.fleeT, 4);
        w.reactT = Math.max(w.reactT, r.paceMul);
        w.ownerVehicle = -1;
        w.npcState = 'fleeing';
        v.owner = -1;
      }
      // Owner away inside: they find it gone on return (ownerBoard).
    }
    this.alightPassengers(v, true);
    v.claimed=true;v.shown=false;v.speed=0;v.parkState=2;v.parkT=1e9;v.ind=0;v.door=0;v.stopState=0;
    return true;
  }
  /** OVERHAUL PHASE 6 (§12): a player collision scuffs the
   *  nearest traffic vehicle — paint darkens toward grey and the
   *  driver proceeds carefully. Light states only; traffic
   *  vehicles are never destroyed. Returns true if one was hit. */
  damageVehicleNear(x: number, z: number, severity: number): boolean {
    let best: Vehicle | null = null, bestD = 7;
    const pos = new THREE.Vector3(), dir = new THREE.Vector3();
    for (const v of this.vehicles) {
      if (v.claimed || !v.shown) continue;
      const p = this.paths[v.path];
      pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), pos, dir);
      pos.applyMatrix4(this.group.matrixWorld);
      const d = Math.hypot(pos.x - x, pos.z - z);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (!best) return false;
    best.damage = Math.min(1, (best.damage ?? 0) + 0.25 + severity * 0.6);
    best.color.lerp(new THREE.Color('#3a3a3a'), 0.35 + severity * 0.4);
    best.speed = Math.min(best.speed, 2.5);
    return true;
  }

  /** OVERHAUL PHASE 6 (§12): danger nearby (fire/explosion) —
   *  pedestrians hurry away, drivers slow. Nobody is harmed. */
  fleeFrom(x: number, z: number, radius = 45): number {
    let reacted = 0;
    for (const w of this.people) {
      if (w.aboard >= 0 || w.ownerVehicle >= 0 && w.npcState === 'driving' || Number.isNaN(w.wx)) continue;
      const d = Math.hypot(w.wx - x, w.wz - z);
      const r = reactionFor({ dangerDist: d });
      if (d < radius) {
        w.fleeT = Math.max(w.fleeT, 4);
        w.reactT = Math.max(w.reactT, 1.5);
        w.watchT = Math.max(w.watchT, 7); // then gather/watch safe
        if (w.npcState !== 'attendingEvent') w.npcState = 'fleeing';
        reacted++;
      } else if (r.kind === 'gatherWatch') {
        // ROUND 82: ring beyond the danger gathers at a safe
        // distance and watches instead of walking through.
        w.watchT = Math.max(w.watchT, 6);
        w.reactT = Math.max(w.reactT, 1.2);
        reacted++;
      }
    }
    return reacted;
  }

  /** OVERHAUL PHASE 7 (§13): rotor wash — people under a low
   *  helicopter step back from the downwash and look up. */
  private rotorWash: { x: number; z: number; radius: number; strength: number } | null = null;
  setRotorWash(x: number, z: number, radius: number, strength: number) {
    this.rotorWash = strength > 0.01 ? { x, z, radius, strength } : null;
  }

  /** OVERHAUL PHASE 6 (§27): greeting-memory persistence. */
  greetingsSnapshot(): number[] {
    return this.people.map((w) => w.greetCount);
  }
  restoreGreetings(counts: readonly number[]): void {
    const n = Math.min(counts.length, this.people.length);
    for (let i = 0; i < n; i++) {
      if (counts[i] > 0) this.people[i].greetCount = counts[i];
    }
  }

  /** Animation Round 3: additive debug views for behaviour tests
   *  (precedent: PeopleManager.debugPositions). Read-only snapshots. */
  debugVehicles() {
    return this.vehicles.map((v) => ({ path: v.path, d: v.d, dir: v.dir, speed: v.speed, lateral: v.latCur, kind: v.kind, fade: v.fade, steer: v.steer, park: v.parkState, ind: v.ind, variant: v.variant, door: v.door, accel: v.accel, brakeHold: v.brakeHold, stopState: v.stopState, passengers: v.passengers.length }));
  }

  /** Realism Completion test view: vacated kerb spots per path. */
  debugKerbSpots(): Map<number, number[]> {
    return this.kerbSpots;
  }
  debugWalkers() {
    return this.people.map((w) => ({ path: w.path, d: w.d, dir: w.dir, lateral: w.lateral + w.latOff, cross: w.cross, speed: w.curSpeed, mate: w.mate }));
  }

  /** OVERHAUL PHASE 5 (§18): bus/tempu stop points. Real bus places
   *  from the data are projected onto their nearest drivable path;
   *  through roads without a mapped stop keep the parametric shelter
   *  spacing streetDetails already builds (~every 250 m on primary/
   *  secondary, flagged parametric in QC — no stop is claimed as a
   *  surveyed location). */
  private buildStops() {
    const add = (path: number, d: number) => {
      const list = this.stopsByPath.get(path) ?? [];
      if (!list.some((x) => Math.abs(x - d) < 40)) list.push(d);
      this.stopsByPath.set(path, list);
    };
    for (const place of this.lifePlaces) {
      if (place.kind !== 'bus') continue;
      let bestPath = -1, bestD = 0, bestDist = 70;
      for (let i = 0; i < this.paths.length; i++) {
        const p = this.paths[i];
        if (FREE_SPEED[p.road.cls] <= 0) continue;
        for (let j = 0; j < p.pts.length; j++) {
          const dist = Math.hypot(p.pts[j][0] - place.x, p.pts[j][1] - place.z);
          if (dist < bestDist) { bestDist = dist; bestPath = i; bestD = p.dist[j]; }
        }
      }
      if (bestPath >= 0) add(bestPath, bestD);
    }
    for (let i = 0; i < this.paths.length; i++) {
      const p = this.paths[i];
      if (p.road.cls !== 'primary' && p.road.cls !== 'secondary') continue;
      if (this.stopsByPath.has(i)) continue;
      for (let d = 140; d < p.length - 20; d += 250) add(i, d);
    }
    for (const list of this.stopsByPath.values()) list.sort((a, b) => a - b);
  }

  /** OVERHAUL PHASE 5 (§17): (re)assign one walker's schedule
   *  activity + real-place destination for the current hour. Called
   *  on schedule-phase changes and after each dwell/ride — never
   *  per frame. No destination in the data → stays local. */
  private assignLife(w: Walker, wi: number) {
    if (w.aboard >= 0 || w.insideT > 0 || w.dwellT > 0) return;
    // ROUND 82: owner-driver / shelter / event walkers keep their
    // routed state; the schedule resumes when that trip ends.
    if (w.ownerVehicle >= 0 || w.sheltered || w.npcState === 'attendingEvent') return;
    const arch = NEPALI_CAST[w.archetype];
    // ROUND 82: the seeded day plan (home/commute/work/break/
    // social by job) drives the activity; activityFor remains the
    // fallback dressing when the plan has no destination kinds.
    const day = dayPlanFor(arch.id, wi + 1);
    const seg = planAt(day, this.lastHour);
    const busPeak = (this.lastHour >= 6.5 && this.lastHour < 9.5)
      || (this.lastHour >= 16.5 && this.lastHour < 19.5);
    const plan = day.mode === 'bus' && (seg.phase === 'commute' || busPeak)
      // Bus commuters wait at a real bus place and board (Phase 5).
      ? { activity: 'waitBus' as NpcActivity, destinationKinds: ['bus'] as const, dwellSeconds: 120, indoors: false }
      : seg.destinationKinds.length || seg.phase === 'home'
      ? { activity: seg.activity, destinationKinds: seg.destinationKinds, dwellSeconds: 240, indoors: seg.indoors }
      : activityFor(arch.id, this.lastHour, wi + 1, w.visit);
    w.job = day.job;
    w.activity = plan.activity;
    w.npcState = seg.phase === 'home' ? 'atHome'
      : seg.phase === 'work' ? 'working'
      : seg.phase === 'break' ? 'onBreak'
      : seg.phase === 'social' ? 'socializing' : 'walking';
    const p = this.paths[w.path];
    const mid = p.pts[Math.floor(p.pts.length / 2)];
    const from = Number.isNaN(w.wx) ? { x: mid[0], z: mid[1] } : { x: w.wx, z: w.wz };
    let dest = chooseDestination(this.lifePlaces, from, plan.destinationKinds, wi + 1 + w.visit * 131);
    // ROUND 82: bus commuters wait at their local kerb stop, not
    // hundreds of metres away at the named bus park — the bus
    // stops along the road and they board from the queue there.
    if (plan.activity === 'waitBus' && dest
      && Math.hypot(dest.x - from.x, dest.z - from.z) > 140) dest = null;
    w.destName = dest?.name ?? null;
    w.destX = dest?.x ?? NaN;
    w.destZ = dest?.z ?? NaN;
    w.dwellT = 0;
    w.insideT = 0;
  }

  private assignAllLife() {
    for (let wi = 0; wi < this.people.length; wi++) this.assignLife(this.people[wi], wi);
  }

  /**
   * ROUND 82: link a capped minority of walkers to their own
   * car/moto/tempu. The owner rides hidden (like a bus passenger),
   * the vehicle follows normal traffic discipline, parks at the
   * kerb near a real place for their job, the owner exits and
   * goes in, then returns and drives on. Only in the real city
   * (named places present) — the demo/bench scene is untouched.
   * Hash-chosen, no RNG draws, spawn stream pinned.
   */
  private assignOwnerTrips() {
    if (this.lifePlaces.length < 8 || !this.people.length) return;
    let linked = 0;
    for (let vi = 0; vi < this.vehicles.length && linked < NPC_CAPS.ownerTrips; vi++) {
      const v = this.vehicles[vi];
      if (v.kind !== 'car' && v.kind !== 'moto' && v.kind !== 'tempu') continue;
      if ((((vi + 1) * 2654435761) >>> 9) % 7 !== 0) continue;
      // Find a free adult walker whose job plausibly drives.
      for (let k = 0; k < this.people.length; k++) {
        const wi = (vi * 31 + k * 17) % this.people.length;
        const w = this.people[wi];
        if (w.ownerVehicle >= 0 || w.aboard >= 0) continue;
        const arch = NEPALI_CAST[w.archetype].id;
        if (arch === 'studentBoy' || arch === 'schoolgirl' || arch === 'jerseyBoy' || arch === 'floralGirl' || arch === 'police') continue;
        const day = dayPlanFor(arch, wi + 1);
        if (day.mode !== v.kind && !(day.mode === 'car' && v.kind === 'moto')) continue;
        w.ownerVehicle = vi;
        w.npcState = 'driving';
        w.job = day.job;
        v.owner = wi;
        v.parkCapable = true;
        v.nextParkAt = Math.min(v.nextParkAt, 20 + ((vi * 37) % 60));
        linked++;
        break;
      }
    }
  }

  /** ROUND 82: owner vehicle reached its kerb spot — the driver
   *  exits (door window first), walks to a real workplace place
   *  near the spot and goes inside / dwells there. */
  private ownerParked(_vi: number, v: Vehicle) {
    const w = this.people[v.owner];
    if (!w) return;
    const p = this.paths[v.path];
    pointAt(p, v.d, 0, this.pos, this.dir);
    const day = dayPlanFor(NEPALI_CAST[w.archetype].id, v.owner + 1);
    const seg = planAt(day, this.lastHour);
    const kinds = seg.destinationKinds.length ? seg.destinationKinds : ['shop', 'market', 'office'] as const;
    const dest = chooseDestination(this.lifePlaces, { x: this.pos.x, z: this.pos.z }, kinds, v.owner + 1 + w.visit * 131, 110);
    w.path = v.path;
    w.d = Math.min(Math.max(v.d, 0.5), Math.max(0.5, p.length - 0.5));
    w.lateral = (Math.sign(v.latCur) || 1) * (p.road.width / 2 + 0.9);
    w.latOff = 0;
    w.cross = 0;
    w.curSpeed = 0.3;
    w.wx = NaN; w.wz = NaN;
    w.doorT = 1.4; // door opens before the driver steps out
    w.awayT = 0;
    w.npcState = 'walkToDoor';
    if (dest) {
      w.destName = dest.name; w.destX = dest.x; w.destZ = dest.z;
      // Walk the way along the footpath that leads to the place.
      const dot = (dest.x - this.pos.x) * this.dir.x + (dest.z - this.pos.z) * this.dir.z;
      w.dir = (dot >= 0 ? 1 : -1) as 1 | -1;
    } else {
      w.destName = null; w.destX = NaN; w.destZ = NaN;
      w.dwellT = 45; // kerbside errand, then back to the vehicle
    }
    // Stay parked until the owner returns (bounded in update).
    v.parkT = 600;
  }

  /** ROUND 82: owner is back at their vehicle — board and drive
   *  on; if it was taken while they were inside, react and resume
   *  the schedule on foot (flee/call, never fight). */
  private ownerBoard(_vi: number, v: Vehicle) {
    const w = this.people[v.owner];
    if (!w) return;
    if (v.claimed) {
      const r = driverTheftReaction(false, 0);
      w.fleeT = Math.max(w.fleeT, r.paceMul);
      w.reactT = Math.max(w.reactT, 2.2);
      w.ownerVehicle = -1;
      v.owner = -1;
      w.npcState = 'walking';
      w.visit++;
      this.assignLife(w, this.people.indexOf(w));
      return;
    }
    w.npcState = 'driving';
    w.destName = null; w.destX = NaN; w.destZ = NaN;
    w.dwellT = 0; w.insideT = 0; w.awayT = 0;
    v.parkState = 3;
    v.parkT = 0;
  }

  /** ROUND 82: a dwell/inside visit ended — owner drivers head
   *  back to their vehicle, event attendees and everyone else
   *  resume their schedule. */
  private finishVisit(w: Walker, wi: number) {
    w.visit++;
    if (w.ownerVehicle >= 0 && w.npcState !== 'driving') {
      const v = this.vehicles[w.ownerVehicle];
      if (v && !v.claimed) {
        const p = this.paths[v.path];
        pointAt(p, v.d, 0, this.pos, this.dir);
        this.scratchWorld.copy(this.pos).applyMatrix4(this.group.matrixWorld);
        w.destName = null;
        w.destX = this.scratchWorld.x;
        w.destZ = this.scratchWorld.z;
        w.npcState = 'walkToVehicle';
        // Same footpath back: walk toward the vehicle along it.
        if (w.path === v.path) w.dir = (v.d >= w.d ? 1 : -1) as 1 | -1;
        return;
      }
      this.ownerBoard(w.ownerVehicle, v);
      return;
    }
    if (w.npcState === 'attendingEvent') w.npcState = 'walking';
    this.assignLife(w, wi);
  }

  /** ROUND 82: send a capped set of nearby walkers to a world
   *  event (market busy hour / gathering / bus arrival). They
   *  dwell there, then resume their schedule. */
  attendEvent(x: number, z: number): number {
    let sent = 0;
    for (let wi = 0; wi < this.people.length && sent < NPC_CAPS.eventAttendees; wi++) {
      const w = this.people[wi];
      if (w.aboard >= 0 || w.ownerVehicle >= 0 || w.insideT > 0 || w.sheltered || Number.isNaN(w.wx)) continue;
      const d = Math.hypot(w.wx - x, w.wz - z);
      const r = reactionFor({ eventDist: d });
      if (r.kind !== 'attendEvent' || d < 25) continue;
      if ((((wi + 1) * 2246822519) >>> 9) % 3 !== 0) continue;
      w.destName = null; w.destX = x; w.destZ = z;
      w.npcState = 'attendingEvent';
      w.dwellT = 0;
      sent++;
    }
    return sent;
  }

  /** ROUND 82: police chase passing — pedestrians step aside and
   *  watch from the footpath (existing react step-back). */
  policeChase(x: number, z: number): number {
    let reacted = 0;
    for (const w of this.people) {
      if (w.aboard >= 0 || w.ownerVehicle >= 0 || Number.isNaN(w.wx)) continue;
      const d = Math.hypot(w.wx - x, w.wz - z);
      if (reactionFor({ policeDist: d }).kind === 'stepAside') {
        w.reactT = Math.max(w.reactT, 1.6);
        w.watchT = Math.max(w.watchT, 3);
        reacted++;
      }
    }
    return reacted;
  }

  /** OVERHAUL PHASE 5 (§2): player horn — nearby pedestrians look
   *  toward it and step back from the kerb. */
  honk(x: number, z: number): number {
    let reacted = 0;
    for (const w of this.people) {
      if (w.aboard >= 0 || w.insideT > 0 || (w.ownerVehicle >= 0 && w.npcState === 'driving') || Number.isNaN(w.wx)) continue;
      const d = Math.hypot(w.wx - x, w.wz - z);
      if (vehicleReaction(d, 0, true) !== 'none') { w.reactT = Math.max(w.reactT, 1.4); reacted++; }
    }
    return reacted;
  }

  /** OVERHAUL PHASE 5 test/QC view of the living city. */
  debugLife() {
    return {
      phase: this.lifePhase,
      places: this.lifePlaces.length,
      stops: [...this.stopsByPath.values()].reduce((a, l) => a + l.length, 0),
      walkers: this.people.map((w, wi) => ({
        identity: identityFor(wi, NEPALI_CAST[w.archetype].id),
        activity: w.activity, destination: w.destName,
        dwell: w.dwellT, inside: w.insideT, aboard: w.aboard, x: w.wx, z: w.wz,
        greetCount: w.greetCount, job: w.job, npcState: w.npcState,
        ownerVehicle: w.ownerVehicle, sheltered: w.sheltered,
      })),
      ownerTrips: this.vehicles.filter((v) => v.owner >= 0).length,
      vehicles: this.vehicles.map((v) => ({
        kind: v.kind, stopState: v.stopState, passengers: v.passengers.length,
      })),
    };
  }

  /** Round 83: capped nearby on-foot walkers for NPC footprints
   *  (world pos from the last pack, heading, current speed).
   *  Aboard/inside/sheltered walkers leave no prints. */
  nearbyWalkers(x: number, z: number, radius: number, cap: number):
    { id: number; x: number; z: number; yaw: number; speed: number }[] {
    const out: { id: number; x: number; z: number; yaw: number; speed: number }[] = [];
    const r2 = radius * radius;
    for (let i = 0; i < this.people.length && out.length < cap; i++) {
      const w = this.people[i];
      if (w.aboard >= 0 || w.insideT > 0 || w.sheltered) continue;
      if (!Number.isFinite(w.wx) || !Number.isFinite(w.wz)) continue;
      const dx = w.wx - x, dz = w.wz - z;
      if (dx * dx + dz * dz > r2) continue;
      const speed = Math.max(0, w.curSpeed);
      if (speed < 0.3 || !Number.isFinite(w.yaw)) continue;
      out.push({ id: i, x: w.wx, z: w.wz, yaw: w.yaw, speed });
    }
    return out;
  }

  /** Round 83: how many on-foot NPCs could see a spot (property
   *  damage heat only when witnessed). */
  witnessCount(x: number, z: number, radius: number): number {
    let n = 0;
    const r2 = radius * radius;
    for (const w of this.people) {
      if (w.aboard >= 0 || w.insideT > 0) continue;
      if (!Number.isFinite(w.wx) || !Number.isFinite(w.wz)) continue;
      const dx = w.wx - x, dz = w.wz - z;
      if (dx * dx + dz * dz <= r2) n++;
    }
    return n;
  }

  /** OVERHAUL PHASE 5 (§18): alight passengers at a stop — they
   *  emerge on the footpath beside the vehicle and resume their
   *  schedule. `all` releases everyone (claim/end of service). */
  private alightPassengers(v: Vehicle, all = false): number {
    if (!v.passengers.length) return 0;
    const p = this.paths[v.path];
    let released = 0;
    const keep: number[] = [];
    for (const wi of v.passengers) {
      const w = this.people[wi];
      if (!w) continue;
      const leave = all || keep.length === 0
        || ((((wi + 1) * 2654435761 + Math.round(v.d)) >>> 9) % 2) === 0;
      if (!leave) { keep.push(wi); continue; }
      w.aboard = -1;
      w.path = v.path;
      w.dir = v.dir;
      w.d = Math.min(Math.max(v.d + v.dir * 2, 0.5), Math.max(0.5, p.length - 0.5));
      w.lateral = p.road.width / 2 + 0.9;
      w.latOff = 0;
      w.cross = 0;
      w.curSpeed = 0.3;
      w.wx = NaN; w.wz = NaN;
      w.visit++;
      this.assignLife(w, wi);
      released++;
    }
    v.passengers = keep;
    return released;
  }

  /** OVERHAUL PHASE 5 (§18): waiting walkers near the stop board —
   *  they ride hidden inside and alight at a later stop. */
  private boardPassengers(vi: number, v: Vehicle): number {
    if (v.kind !== 'bus' && v.kind !== 'tempu') return 0;
    const cap = PASSENGER_CAPACITY[v.kind];
    if (v.passengers.length >= cap) return 0;
    const p = this.paths[v.path];
    pointAt(p, v.d, 0, this.pos, this.dir);
    this.scratchWorld.copy(this.pos).applyMatrix4(this.group.matrixWorld);
    const sx = this.scratchWorld.x, sz = this.scratchWorld.z;
    let boarded = 0;
    const maxBoard = v.kind === 'bus' ? 6 : 3;
    // ROUND 82: queue order — nearest waiter boards first.
    const queue = queueOrder(this.people.map((w) =>
      w.aboard < 0 && w.insideT <= 0 && w.activity === 'waitBus' && !Number.isNaN(w.wx)
        ? Math.hypot(w.wx - sx, w.wz - sz) : Infinity), this.people.length);
    for (const wi of queue) {
      if (boarded >= maxBoard || v.passengers.length >= cap) break;
      const w = this.people[wi];
      if (Math.hypot(w.wx - sx, w.wz - sz) > 30) continue; // queue at the stop
      w.aboard = vi;
      w.activity = 'rideBus';
      w.dwellT = 0;
      v.passengers.push(wi);
      boarded++;
    }
    return boarded;
  }

  resolveCircle(x:number,z:number,radius:number):{hit:boolean;nx:number;nz:number;depth:number} {return this.obstacles.resolveCircle(x,z,radius);}
  stats = { vehicles: 0, segments: 0, flow: 1, people: 0, byKind: {} as Record<VehicleKind, number>, observed: 0 };

  /**
   * @param attractors local x/z of markets, schools, hospitals… (raise traffic nearby)
   * @param maxVehicles cap on simulated vehicles (fewer on phones)
   */
  constructor(readonly paths: RoadPath[], private readonly rails: RailPath[], attractors: XZ[] = [], maxVehicles = 2400, maxPeople = 700, private readonly drivingSide: RegionProfile['drivingSide'] = 'right', private readonly bazaarCentre: XZ | null = null, private readonly marketLanesZone: MarketLanesZone | null = null, private readonly busStationZone: BusStationZone | null = null, private readonly municipalZone: MunicipalZone | null = null, private readonly districtAdminZone: DistrictAdminZone | null = null, private readonly mahParksZone: MahendraParksZone | null = null, private readonly chowkZone: MadannChowkZone | null = null, private readonly eyeHospitalZone: EyeHospitalZone | null = null, private readonly highwayZone: HighwayZone | null = null, private readonly airportRoadZone: AirportRoadZone | null = null, private readonly hospitalRoadZone: HospitalRoadZone | null = null, private readonly universityZone: UniversityRoadZone | null = null, private readonly residentialZone: ResidentialBlockZone | null = null, private readonly westernZone: WesternFrontageZone | null = null, private readonly madanZone: MadanZone | null = null, private readonly riverfrontZone: RiverfrontZone | null = null, places: readonly LifePlace[] = []) {
    this.group.name = 'traffic';
    this.lifePlaces = sanitizeLifePlaces(places);
    // Animation Round 1: yaw-first Euler order so body pitch/roll compose
    // around the vehicle's own axes (yaw-only uses are unaffected).
    this.tmp.rotation.order = 'YXZ';
    const n = paths.length;
    this.pathBuckets = Array.from({ length: n }, () => []);
    this.pathAll = Array.from({ length: n }, () => []);
    this.ratio = new Float32Array(n);
    this.speedRatio = new Float32Array(n).fill(1);
    this.boost = new Float32Array(n).fill(1);
    this.peak = new Float32Array(n);
    const drivable = paths.map((p, i) => ({ p, i })).filter(({ p }) => FREE_SPEED[p.road.cls] > 0 && p.length > 8);
    for (const { p, i } of drivable) {
      for (const [pt, atStart] of [[p.pts[0], true], [p.pts[p.pts.length - 1], false]] as const) {
        const k = endKey(pt);
        let l = this.ends.get(k);
        if (!l) this.ends.set(k, (l = []));
        l.push({ path: i, atStart });
      }
    }
    // Animation Round 3: cache junction keys + connectivity per path end.
    this.pathEndKey = paths.map((p) => [endKey(p.pts[0]), endKey(p.pts[p.pts.length - 1])]);
    this.junctionOther = paths.map((_, i) => {
      const has = (k: string) => (this.ends.get(k) ?? []).some((c) => c.path !== i);
      return [has(this.pathEndKey[i][0]), has(this.pathEndKey[i][1])] as [boolean, boolean];
    });
    // Busier near attractors and where a street meets a major road.
    const major = new Set<string>();
    for (const { p } of drivable) if (['motorway', 'primary', 'secondary'].includes(p.road.cls)) for (const pt of [p.pts[0], p.pts[p.pts.length - 1]]) major.add(endKey(pt));
    for (const { p, i } of drivable) {
      const mid = p.pts[Math.floor(p.pts.length / 2)];
      let b = 1;
      for (const [ax, az] of attractors) if (Math.hypot(ax - mid[0], az - mid[1]) < 160) b += 0.12;
      if (major.has(endKey(p.pts[0])) || major.has(endKey(p.pts[p.pts.length - 1]))) b += 0.12;
      // MAH-001 deep pass: the bazaar band is the commercial heart — streets
      // inside it carry market-level traffic even where the snapshot has no
      // market POI to act as an attractor. MAH-002 extends the same load
      // to the planned market lanes outside the disc. MAH-003 adds the
      // bus-station rectangle: the highway frontage, Campus Rd and
      // Adarsh road carry terminus-level traffic (buses/tempos arrive
      // and leave along the surrounding roads; the station interior
      // itself has no mapped drivable paths). MAH-004 adds the
      // municipal frontages (Airport Rd, Street-1, Hospital Link,
      // City Hall Road): office-hour visitor/staff traffic. MAH-005
      // adds the government-cluster frontages (NH01, Hospital Link,
      // City Hall Road, the junction road): the same office-hour
      // visitor/staff traffic to the District Admin compound and
      // the adjoining offices. MAH-006 adds the two parks and
      // their ~120 m surroundings bands: park-visitor traffic on
      // the bordering streets.
      if (this.inBazaarBand(mid) || this.inLanesBand(mid) || this.inStationBand(mid) || this.inMunicipalBand(mid) || this.inDistrictAdminBand(mid) || this.inMahParksBand(mid) || this.inChowkBand(mid) || this.inEyeHospitalBand(mid) || this.inHighwayBand(mid) || this.inAirportBand(mid) || this.inHospitalRoadBand(mid) || this.inUniversityBand(mid) || this.inResidentialBand(mid) || this.inWesternBand(mid) || this.inMadanBand(mid) || this.inRiverfrontBand(mid)) b += 0.24;
      this.boost[i] = Math.min(1.5, b);
    }

    // Vehicles per road at its own busiest hour; the hour then shows a share of them.
    const want = drivable.map(({ p, i }) => {
      let best = 0;
      for (const h of [7.6, 17.8]) best = Math.max(best, roadLoad(p.road.cls, h, this.boost[i]).density);
      this.peak[i] = best;
      const lanes = Math.max(1, p.road.lanes);
      return (best * lanes * p.length) / 1000;
    });
    const total = want.reduce((a, b) => a + b, 0);
    const scale = total > maxVehicles ? maxVehicles / total : 1;
    const r = this.r;
    const perKey = new Map<string, number>();
    drivable.forEach(({ p, i }, j) => {
      const count = Math.floor(want[j] * scale + r());
      const mix = kindMix(p.road.cls);
      for (let c = 0; c < count; c++) {
        let roll = r();
        let kind: VehicleKind = 'moto';
        for (const k of VEHICLE_KINDS) {
          if (roll < mix[k]) {
            kind = k;
            break;
          }
          roll -= mix[k];
        }
        const dir: 1 | -1 = p.road.oneway || r() < 0.5 ? 1 : -1;
        // Skin tone from the spawn index hash, not the shared RNG stream (keeps the
        // deterministic spawn sequence — and its tests — exactly as before).
        const skin = ((this.vehicles.length * 2654435761) >>> 8) % 2;
        // Vehicle Completion: car body variant + kerb-parking capability,
        // also from spawn-index hashes (no RNG draws).
        const variant = kind === 'car' ? carVariantFor(this.vehicles.length) : 0;
        const bodyKey = bodyKeyOf(kind, skin, variant);
        const slot = perKey.get(bodyKey) ?? 0;
        perKey.set(bodyKey, slot + 1);
        this.vehicles.push({ path: i, d: r() * p.length, dir, lateral: 0, pace: 0.8 + r() * 0.4, kind, slot, skin, bodyKey, threshold: r(), shown: false, fade: 0, color: new THREE.Color(), speed: -1, yaw: NaN, roll: 0, pitch: 0, accel: 0, brakeHold: 0, hornWait: 0, hornCool: 0, beepT: 0, hissCool: 0, bellCool: 0, pedal: (((this.vehicles.length + 1) * 2654435761) >>> 10) % 628 / 100, pedalAmp: 0.6, pedalEffort: 0, wheel: (((this.vehicles.length + 1) * 2246822519) >>> 10) % 628 / 100, bounceY: 0, latCur: 0, filterOff: 0, steer: 0, variant, parkState: 0, parkT: 0, parkStopD: 0, parkSpotD: 0, nextParkAt: 25 + (((this.vehicles.length + 1) * 3266489917) >>> 9) % 140, parkCapable: kind === 'car' && (((this.vehicles.length + 1) * 2246822519) >>> 10) % 4 === 0, ind: 0, door: 0, stopState: 0, stopD: 0, stopT: 0, nextStopAfter: 0, passengers: [], owner: -1 });
        this.placeInLane(this.vehicles[this.vehicles.length - 1]);
        this.vehicles[this.vehicles.length - 1].latCur = this.vehicles[this.vehicles.length - 1].lateral;
      }
    });

    // Animation Round 2: precompute each path's vertex turn angles so
    // vehicles can ease off for sharp corners (curvatureFactor).
    // Animation Round 3: spawn separation — random spawn distances can
    // overlap two vehicles in the same lane; push followers back to a
    // standstill gap so traffic never starts inside itself. Deterministic,
    // no RNG draws (counts and spawn stream unchanged).
    {
      const byLane = new Map<string, Vehicle[]>();
      for (const v of this.vehicles) {
        const k = `${v.path}:${v.dir}`;
        const arr = byLane.get(k) ?? [];
        arr.push(v);
        byLane.set(k, arr);
      }
      for (const arr of byLane.values()) {
        arr.sort((a, b) => a.dir * a.d - b.dir * b.d);
        // Completion Round 3: more passes, and when the follower is
        // clamped at the path start the leader moves forward instead —
        // dense spawns at a path end used to keep a residual overlap.
        for (let pass = 0; pass < 4; pass++) {
          for (let i = 0; i < arr.length; i++) {
            const fol = arr[i];
            for (let j = i + 1; j < arr.length; j++) {
              const lead = arr[j];
              const gap = lead.dir * lead.d - fol.dir * fol.d - (LENGTH[lead.kind] + LENGTH[fol.kind]) / 2;
              if (gap > MIN_FOLLOW_GAP + 2) break;
              if (!lanesOverlap(fol.lateral, WIDTH[fol.kind], lead.lateral, WIDTH[lead.kind])) continue;
              if (gap < MIN_FOLLOW_GAP) {
                const need = MIN_FOLLOW_GAP - gap;
                const back = fol.d - fol.dir * need;
                const clamped = Math.min(Math.max(back, 0), paths[fol.path].length);
                fol.d = clamped;
                const moved = Math.abs(back - clamped);
                if (moved > 0) {
                  lead.d += lead.dir * moved;
                  lead.d = Math.min(Math.max(lead.d, 0), paths[lead.path].length);
                }
              }
              break;
            }
          }
        }
      }
    }

    this.turns = paths.map((p) => {
      const out: { d: number; ang: number }[] = [];
      for (let i = 1; i < p.pts.length - 1; i++) {
        const ax = p.pts[i][0] - p.pts[i - 1][0], az = p.pts[i][1] - p.pts[i - 1][1];
        const bx = p.pts[i + 1][0] - p.pts[i][0], bz = p.pts[i + 1][1] - p.pts[i][1];
        if ((ax === 0 && az === 0) || (bx === 0 && bz === 0)) continue;
        out.push({ d: p.dist[i], ang: angleDelta(Math.atan2(ax, az), Math.atan2(bx, bz)) });
      }
      return out;
    });

    for (const kind of VEHICLE_KINDS) {
      const tones = SKIN_KINDS.has(kind) ? [0, 1] : [0];
      // Vehicle Completion: cars split across four body-variant meshes.
      const variants = kind === 'car' ? [0, 1, 2, 3] : [0];
      for (const tone of tones) for (const variant of variants) {
        const key = bodyKeyOf(kind, tone, variant);
        const cap = perKey.get(key) ?? 0;
        const geo = cachedGeometry(`veh:${kind}:${tone}:${variant}`, () => kind === 'car' ? carVariantGeometry(variant) : vehicleGeometry(kind, WALKER_SKINS[tone]));
        const mat = applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })); // R104 specular/env paint (Lambert read flat toy)
        // Animation Round 1: bicycle riders pedal (limb shader + per-instance
        // phase). Animation Round 2: every kind spins its wheels; attributes
        // are present on all kinds (zeros where unused) so the real-mode
        // material (BICYCLE_LIMBS on every vehicle mesh) always finds them.
        applyLimbMotion(mat, kind === 'bicycle' ? BICYCLE_LIMBS : VEHICLE_LIMBS);
        // Vehicle Round 1: fragment-level body/glass/wheel detail.
        applyVehicleDetail(mat, kind, true, variant);
        const phase = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap)), 1);
        phase.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aPhase', phase);
        this.bodyPhase.set(key, phase);
        const anim = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap) * 3), 3);
        anim.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aAnim', anim);
        this.bodyAnim.set(key, anim);
        const wheelAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap)), 1);
        wheelAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aWheel', wheelAttr);
        this.bodyWheel.set(key, wheelAttr);
        const m = new THREE.InstancedMesh(geo, mat, Math.max(1, cap));
        m.count = cap;
        // Shadow maps are rendered on demand, so moving vehicles must not cast shadows.
        m.castShadow = false;
        m.name = 'vehicles';
        // Vehicle Round 1: real mode rebuilds materials by mesh name; the
        // kind rides here so its detail shader uses the right constants.
        // Vehicle Completion: the car variant rides along too.
        m.userData.vehicleKind = kind;
        m.userData.carVariant = variant;
        m.frustumCulled = false;
        this.bodies.set(key, m);
        this.writtenCount[key] = 0;
        this.colorChanged[key] = false;
        this.group.add(m);
        // R90 LOD: pooled far mesh for moto/tempu (pre-R90 geometry,
        // same material/shader, same capacity). +3 draw calls total
        // (moto x1 skin, tempu x2 skins), bench 36 -> 39 <= 40 gate.
        // R94: cars pool ALL variants into one far mesh (created on
        // variant 0 with the summed capacity, +1 call); pack routing
        // sends every far car to `car:0:far` with its envelope scale.
        if (LOD_SPLIT_KINDS.has(kind) && (kind !== 'car' || variant === 0)) {
          const farKey = `${key}:far`;
          const farCap = kind === 'car'
            ? [0, 1, 2, 3].reduce((sum, v) => sum + (perKey.get(bodyKeyOf('car', 0, v)) ?? 0), 0)
            : cap;
          const farGeo = cachedGeometry(`vehfar:${kind}:${tone}`, () => vehicleGeometryFar(kind, WALKER_SKINS[tone]));
          const farMat = applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, envMapIntensity: 0.9 })); // R104
          // ROUND 100: far bicycles keep pedal limb motion.
          applyLimbMotion(farMat, kind === 'bicycle' ? BICYCLE_LIMBS : VEHICLE_LIMBS);
          applyVehicleDetail(farMat, kind, true, variant);
          const fPhase = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, farCap)), 1);
          fPhase.setUsage(THREE.DynamicDrawUsage);
          farGeo.setAttribute('aPhase', fPhase);
          this.bodyPhase.set(farKey, fPhase);
          const fAnim = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, farCap) * 3), 3);
          fAnim.setUsage(THREE.DynamicDrawUsage);
          farGeo.setAttribute('aAnim', fAnim);
          this.bodyAnim.set(farKey, fAnim);
          const fWheel = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, farCap)), 1);
          fWheel.setUsage(THREE.DynamicDrawUsage);
          farGeo.setAttribute('aWheel', fWheel);
          this.bodyWheel.set(farKey, fWheel);
          const fm = new THREE.InstancedMesh(farGeo, farMat, Math.max(1, farCap));
          fm.count = 0;
          fm.castShadow = false;
          fm.name = 'vehicles';
          fm.userData.vehicleKind = kind;
          fm.userData.carVariant = variant;
          fm.frustumCulled = false;
          this.bodies.set(farKey, fm);
          this.writtenCount[farKey] = 0;
          this.colorChanged[farKey] = false;
          this.group.add(fm);
        }
      }
    }
    for (const v of this.vehicles) {
      const pal = v.kind === 'moto' || v.kind === 'bicycle' ? CLOTHES : PALETTE[v.kind];
      v.color.set(pal[Math.floor(r() * pal.length)]);
      this.bodies.get(v.bodyKey)!.setColorAt(v.slot, v.color);
    }

    // One flat quad per lamp (2 tris instead of a 12-tri box), facing local +z;
    // taillights get a 180° yaw in update() so the single-sided plane reads correctly.
    // Vehicle Completion: a third instance per vehicle is the headlight
    // beam pool — a flat additive quad on the road ahead, gradient-faded
    // in the shader (aBeam attribute marks beam instances). No per-vehicle
    // lights; the whole mesh stays hidden by day, so beams are fully off
    // in daylight.
    const lightGeo = new THREE.PlaneGeometry(1, 1);
    const beamAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.vehicles.length * 3)), 1);
    for (let i = 0; i < this.vehicles.length; i++) beamAttr.setX(i * 3 + 2, 1);
    lightGeo.setAttribute('aBeam', beamAttr);
    const lightMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    lightMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aBeam;\nvarying float vBeam;\nvarying vec2 vBeamPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBeam = aBeam;\nvBeamPos = position.xy;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBeam;\nvarying vec2 vBeamPos;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vBeam > 0.5) {
            // Headlight pool: brightest at the lamp end, fading forward
            // and to the sides. Beam instances are pitched flat with
            // plane-local +y pointing back toward the vehicle, so
            // 'along' runs 0 at the lamps to 1 at the far end.
            float along = 0.5 - vBeamPos.y;
            float lat = abs(vBeamPos.x) * 2.0;
            diffuseColor.a *= pow(max(0.0, 1.0 - along), 1.7) * (1.0 - smoothstep(0.5, 1.0, lat)) * smoothstep(0.0, 0.06, along);
          }`);
    };
    lightMat.customProgramCacheKey = () => 'vehbeams';
    this.lights = new THREE.InstancedMesh(lightGeo, lightMat, Math.max(1, this.vehicles.length * 3));
    const head = new THREE.Color(3.2, 2.9, 2.2);
    const tail = new THREE.Color(3, 0.15, 0.1);
    const beamOff = new THREE.Color(0, 0, 0);
    for (let i = 0; i < this.vehicles.length; i++) {
      this.lights.setColorAt(i * 3, head);
      this.lights.setColorAt(i * 3 + 1, tail);
      this.lights.setColorAt(i * 3 + 2, beamOff);
    }
    this.lights.count = this.vehicles.length * 3;
    this.lights.visible = false;
    this.lights.frustumCulled = false;
    this.lights.name = 'vehicleLights';
    this.group.add(this.lights);

    // Pedestrians on the sidewalks of city streets and on footpaths.
    const walkable = paths.map((p, i) => ({ p, i })).filter(({ p }) => (SIDEWALK_ROADS.has(p.road.cls) || p.road.cls === 'path') && p.length > 10 && !p.heights.some((h) => Math.abs(h) > 0.8));
    // MAH-001 deep pass: bazaar gallis are the busiest pedestrian streets in
    // town — denser crowds, a tighter footpath line (wall-to-wall frontages
    // leave no room for the usual sidewalk offset; measured frontages sit
    // ~4 m from the centreline), and the wider everyday clothing palette.
    // MAH-003: station streets (Campus Rd, Adarsh road, the highway
    // frontage) carry the same passenger density and palette — people
    // heading to and from the buses — but keep the normal sidewalk
    // offset (these are wide roads, not gallis).
    const bandOf = (p: RoadPath) => this.inBazaarBand(p.pts[Math.floor(p.pts.length / 2)]) || this.inLanesBand(p.pts[Math.floor(p.pts.length / 2)]);
    const stationOf = (p: RoadPath) => this.inStationBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-004: municipal frontages carry the same visitor density and
    // everyday-clothing palette as the station streets (people
    // walking to and from the offices), normal sidewalk offset.
    const municipalOf = (p: RoadPath) => this.inMunicipalBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-005: government-cluster frontages carry the same visitor
    // density and palette (people walking to and from the District
    // Admin compound and the adjoining offices).
    const districtAdminOf = (p: RoadPath) => this.inDistrictAdminBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-006: the two parks and their surroundings bands carry
    // the same visitor density and everyday palette (people
    // walking the park paths and the bordering streets).
    const mahParksOf = (p: RoadPath) => this.inMahParksBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-007: the Madann Chowk junction frontages carry the same
    // visitor density and palette (people crossing between the
    // shop rows, the island and the Khula Manch field). The
    // boost ORs with the earlier bands — paths already boosted
    // by MAH-001/002/006 are unchanged; only the junction's own
    // N/W arms gain.
    const chowkOf = (p: RoadPath) => this.inChowkBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-008: the Eye Hospital frontages carry the same visitor
    // density and everyday palette (people walking to and from
    // the compound entrance, the footpath and the surrounding
    // blocks — ordinary public activity only). The boost ORs
    // with the earlier bands — paths already boosted are
    // unchanged; only the compound's own frontages gain.
    const eyeOf = (p: RoadPath) => this.inEyeHospitalBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-009: the NH01 corridor frontages carry the same
    // traveller density and everyday palette (people walking
    // the shoulders and shopfronts, waiting at the shelters).
    // The boost ORs with the earlier bands — paths already
    // boosted are unchanged; the highway's own paths and its
    // frontage streets gain. Vehicles use the existing
    // per-class mixes (buses/trucks/tempus on the highway) —
    // no routes or volumes invented.
    const highwayOf = (p: RoadPath) => this.inHighwayBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-010: the Airport Rd corridor frontages carry the
    // same shopper density and everyday palette (people
    // walking the bazaar's northern edge, waiting at the
    // Governments Parking forecourt). The boost ORs with
    // the earlier bands — paths already boosted are
    // unchanged; the corridor's own paths east of the
    // lanes rectangle gain. Vehicles use the existing
    // per-class mixes — no routes or volumes invented.
    const airportOf = (p: RoadPath) => this.inAirportBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-011: the Hospital Road + Eye Marg corridor
    // frontages carry the same shopper density and everyday
    // palette (people walking to the pharmacies and clinics
    // along the two medical roads). The boost ORs with the
    // earlier bands — paths already boosted are unchanged;
    // the corridors' own paths east of the lanes rectangle
    // gain. Vehicles use the existing per-class mixes — no
    // routes, volumes or emergency vehicles invented.
    const hospitalRoadOf = (p: RoadPath) => this.inHospitalRoadBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-012: the University Road + Science Campus Road
    // corridor frontages carry the same student/visitor
    // density and everyday palette (people walking to the
    // campuses and schools along the two education roads —
    // generic adult-proportioned figures in everyday
    // clothing; no uniforms, no child depictions). The
    // boost ORs with the earlier bands — paths already
    // boosted are unchanged. Vehicles use the existing
    // per-class mixes — no routes or volumes invented.
    const universityOf = (p: RoadPath) => this.inUniversityBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-013: the residential lanes carry the same everyday
    // density and palette (residents walking their own
    // lanes — fictional background characters only; no
    // exaggerated traffic or artificial crowds). The boost
    // ORs with the earlier bands — paths already boosted
    // are unchanged. Vehicles use the existing per-class
    // mixes — no routes or volumes invented.
    const residentialOf = (p: RoadPath) => this.inResidentialBand(p.pts[Math.floor(p.pts.length / 2)]);
    const westernOf = (p: RoadPath) => this.inWesternBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-015: the canal-bridge junction disc carries the
    // same everyday density (market/bridge foot traffic;
    // fictional background characters only). ORs with the
    // MAH-009 corridor band — no double boost.
    const madanOf = (p: RoadPath) => this.inMadanBand(p.pts[Math.floor(p.pts.length / 2)]);
    // MAH-016: the riverfront disc (bridge approach /
    // riverside roads) carries the same everyday density.
    // ORs with every earlier band — no double boost.
    const riverfrontOf = (p: RoadPath) => this.inRiverfrontBand(p.pts[Math.floor(p.pts.length / 2)]);
    const wWant = walkable.map(({ p, i }) => (p.length / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * this.boost[i] ** 2 * (bandOf(p) || stationOf(p) || municipalOf(p) || districtAdminOf(p) || mahParksOf(p) || chowkOf(p) || eyeOf(p) || highwayOf(p) || airportOf(p) || hospitalRoadOf(p) || universityOf(p) || residentialOf(p) || westernOf(p) || madanOf(p) || riverfrontOf(p) ? 1.8 : 1));
    const wTotal = wWant.reduce((a, b) => a + b, 0);
    const wScale = wTotal > maxPeople ? maxPeople / wTotal : 1;
    walkable.forEach(({ p, i }, j) => {
      const band = bandOf(p);
      const station = stationOf(p);
      const municipal = municipalOf(p);
      const districtAdmin = districtAdminOf(p);
      const mahParks = mahParksOf(p);
      const chowk = chowkOf(p);
      const eye = eyeOf(p);
      const highway = highwayOf(p);
      const airport = airportOf(p);
      const hospitalRoad = hospitalRoadOf(p);
      const university = universityOf(p);
      const count = Math.floor(wWant[j] * wScale + r());
      // OVERHAUL PHASE 2: cast context from the area bands; the
      // per-path recent window stops the same character repeating
      // along one visible street.
      const castContext: CastContext = station ? 'station'
        : municipal || districtAdmin || eye ? 'office'
        : mahParks ? 'park'
        : university ? 'education'
        : residentialOf(p) ? 'residential'
        : band ? 'shopfront'
        : highway || airport || hospitalRoad || westernOf(p) || madanOf(p) || riverfrontOf(p) ? 'travel'
        : 'street';
      const recentCast: (typeof NEPALI_CAST)[number]['id'][] = [];
      for (let c = 0; c < count; c++) {
        const side = r() < 0.5 ? -1 : 1;
        const lateral = p.road.cls === 'path' ? (r() - 0.5) * 1.2 : side * (p.road.width / 2 + (band ? 0.3 + r() * 0.6 : 0.7 + r() * 1.1));
        const palette = band || station || municipal || districtAdmin || mahParks || chowk || eye || highway || airport || hospitalRoad || university ? BAZAAR_CLOTHES : CLOTHES;
        // Detail Round 4: backpack carriers (~25%) from the spawn-index
        // hash, not the shared RNG stream — spawn sequence unchanged.
        const bag = (((this.people.length + 1) * 2246822519) >>> 9) % 4 === 0;
        this.people.push({ path: i, d: r() * p.length, dir: r() < 0.5 ? 1 : -1, lateral, speed: 1.1 + r() * 0.5, threshold: r(), color: new THREE.Color(palette[Math.floor(r() * palette.length)]), skin: r() < 0.5 ? 0 : 1, bag, hScale: 0.92 + r() * 0.16, wScale: 0.9 + r() * 0.22, phase: (((this.people.length + 1) * 2246822519) >>> 10) % 628 / 100, yaw: NaN, curSpeed: -1, headYaw: 0, armVar: 0.75 + ((((this.people.length + 1) * 3266489917) >>> 8) % 51) / 100, latOff: 0, cross: 0, crossT: 0, waitTotal: 0, crossKey: '', crossFrom: 0, crossTo: 0, crossings: 0, pauseT: 0, sincePause: 0, pauseCount: 0, mate: -1, mateSide: 1, archetype: 0, greetT: 0, wx: NaN, wz: NaN, activity: 'stroll', destName: null, destX: NaN, destZ: NaN, dwellT: 0, insideT: 0, visit: 0, greetCount: 0, lastGreetAt: -1e9, reactT: 0, aboard: -1, fallT: 0, fleeT: 0, job: 'retired', npcState: 'walking', ownerVehicle: -1, doorT: 0, sheltered: false, watchT: 0, stuckT: 0, awayT: 0 });
        // Phase 2 dressing override (after every RNG draw, so the
        // spawn stream/positions/counts are unchanged): archetype
        // height/build/pace/clothing colour/bag from the cast sheet.
        const w = this.people[this.people.length - 1];
        const arch = chooseArchetype(castContext, this.people.length, recentCast);
        recentCast.push(arch.id);
        w.archetype = NEPALI_CAST.indexOf(arch);
        w.hScale = arch.height / 1.73;
        w.wScale = arch.build;
        w.speed *= arch.speed;
        w.color.set(archetypeColour(arch, this.people.length).top);
        w.job = jobForArchetype(arch.id, this.people.length);
        w.bag = arch.accessory === 'backpack' || arch.accessory === 'uniform'
          ? true
          : arch.id === 'worker' || arch.id === 'shopkeeper' ? w.bag : false;
      }
    });
    // Animation Round 3: junction connections among walkable paths, and
    // walking pairs — every ~5th walker (spawn-index hash, no RNG draws)
    // walks with the next walker on the same path/direction at matched
    // pace, the way people actually walk in twos.
    for (const { p, i } of walkable) {
      const a = p.pts[0], b = p.pts[p.pts.length - 1];
      const ka = endKey(a), kb = endKey(b);
      const la = this.walkEnds.get(ka) ?? [];
      la.push({ path: i, atStart: true });
      this.walkEnds.set(ka, la);
      const lb = this.walkEnds.get(kb) ?? [];
      lb.push({ path: i, atStart: false });
      this.walkEnds.set(kb, lb);
    }
    for (let i = 0; i + 1 < this.people.length; i++) {
      const a = this.people[i];
      if (a.mate >= 0) continue;
      if ((((i + 1) * 2654435761) >>> 9) % 4 !== 0) continue;
      for (let j = i + 1; j <= Math.min(i + 3, this.people.length - 1); j++) {
        const b = this.people[j];
        if (b.mate >= 0 || a.path !== b.path || a.dir !== b.dir) continue;
        if (Math.abs(a.d - b.d) > 30) continue;
        b.mate = i;
        b.mateSide = (((i + 1) * 2246822519) >>> 10) % 2 === 0 ? 1 : -1;
        break;
      }
    }
    if (this.people.length) {
      // One mesh per skin tone so heads vary across the crowd; shirts take the
      // instance colour, trousers are its dark derivative (tint=2, Round 4).
      // Detail Round 4 splits each tone into plain / backpack variants, so
      // walkers[skin * 2 + (bag ? 1 : 0)] is a person's mesh (+2 draw calls).
      WALKER_SKINS.forEach((skin, si) => {
        for (const bag of [false, true]) {
          const mine = this.people.filter((w) => w.skin === si && w.bag === bag);
          if (!mine.length) { this.walkers.push(null); this.walkerPhase.push(null); this.walkerAnim.push(null); this.walkerCast.push(null); continue; }
          // Animation Round 1: legs step and arms swing (limb shader + phase).
          // Animation Round 2: aAnim carries leg gait, arm gait (with
          // per-person variety) and head-lead yaw.
          const geo = cachedGeometry(`walker:${skin}:${bag ? 1 : 0}`, () => walkerGeometry(skin, bag));
          const phase = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
          phase.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aPhase', phase);
          this.walkerPhase.push(phase);
          const anim = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 3), 3);
          anim.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aAnim', anim);
          this.walkerAnim.push(anim);
          const cast = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
          cast.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aCast', cast);
          this.walkerCast.push(cast);
          const mesh = new THREE.InstancedMesh(geo, applyLimbMotion(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true), WALKER_LIMBS), mine.length);
          mesh.name = 'pedestrians';
          mesh.castShadow = false;
          mesh.frustumCulled = false;
          mine.forEach((w, k) => mesh.setColorAt(k, w.color));
          this.walkers.push(mesh);
          this.group.add(mesh);
        }
      });
      // ROUND 100 walker far LOD: indices 4..7 mirror 0..3 (same
      // skin/bag split, far geometry). Empty meshes cost no draw
      // call, so the bench framing swaps near for far 1:1.
      WALKER_SKINS.forEach((skin, si) => {
        for (const bag of [false, true]) {
          const mine = this.people.filter((w) => w.skin === si && w.bag === bag);
          if (!mine.length) { this.walkers.push(null); this.walkerPhase.push(null); this.walkerAnim.push(null); this.walkerCast.push(null); continue; }
          const geo = cachedGeometry(`walkerfar:${skin}:${bag ? 1 : 0}`, () => walkerGeometryFar(skin, bag));
          const phase = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
          phase.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aPhase', phase);
          this.walkerPhase.push(phase);
          const anim = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 3), 3);
          anim.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aAnim', anim);
          this.walkerAnim.push(anim);
          const cast = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
          cast.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('aCast', cast);
          this.walkerCast.push(cast);
          const mesh = new THREE.InstancedMesh(geo, applyLimbMotion(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true), WALKER_LIMBS), mine.length);
          mesh.name = 'pedestrians';
          mesh.castShadow = false;
          mesh.frustumCulled = false;
          mesh.count = 0;
          mine.forEach((w, k) => mesh.setColorAt(k, w.color));
          this.walkers.push(mesh);
          this.group.add(mesh);
        }
      });
    }

    // Trains on rail lines longer than 200 m.
    const trainCars = 4;
    rails.forEach((rp, i) => {
      if (rp.length > 200) this.trainState.push({ path: i, d: r() * rp.length, dir: r() < 0.5 ? 1 : -1, speed: 14, cur: 14 });
    });
    if (this.trainState.length) {
      const geo = new THREE.BoxGeometry(2.9, 3.4, 18).translate(0, 1.7, 0);
      this.trains = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#f2f2f2' }), this.trainState.length * trainCars);
      this.trains.name = 'trains';
      this.group.add(this.trains);
    }

    // Merge: overlay geometry is lazy (main) — built on first enable.
    this.buildStops();
    this.assignOwnerTrips();
    this.assignAllLife();
    this.stats.segments = this.paths.filter((p) => p.road.cls !== 'path' && p.road.cls !== 'service' && p.road.cls !== 'residential').length;
    this.setHour(12);
  }

  /** True when a path midpoint lies inside the MAH-001 bazaar band (no band → false). */
  private inBazaarBand(mid: XZ): boolean {
    return this.bazaarCentre !== null && Math.hypot(mid[0] - this.bazaarCentre[0], mid[1] - this.bazaarCentre[1]) <= BAZAAR_RADIUS;
  }

  /** True when a path midpoint lies in the MAH-002 market lanes (grid
   *  rectangle outside the bazaar disc; no zone → false). */
  private inLanesBand(mid: XZ): boolean {
    return inMarketLanes(mid[0], mid[1], this.marketLanesZone, this.bazaarCentre);
  }

  /** True when a path midpoint lies in the MAH-003 bus-station
   *  rectangle (no zone → false). */
  private inStationBand(mid: XZ): boolean {
    return inBusStation(mid[0], mid[1], this.busStationZone);
  }

  /** True when a path midpoint lies in the MAH-004 municipal zone
   *  (compound rectangle or satellite discs; no zone → false). */
  private inMunicipalBand(mid: XZ): boolean {
    return inMunicipal(mid[0], mid[1], this.municipalZone);
  }

  /** True when a path midpoint lies in the MAH-005 District Admin
   *  cluster rectangle (no zone → false). */
  private inDistrictAdminBand(mid: XZ): boolean {
    return inDistrictAdmin(mid[0], mid[1], this.districtAdminZone);
  }

  /** True when a path midpoint lies inside either MAH-006 park
   *  or within its ~120 m surroundings band (no zone → false). */
  private inMahParksBand(mid: XZ): boolean {
    return inMahendraParksBand(mid[0], mid[1], this.mahParksZone);
  }

  /** MAH-007: path midpoint inside the Madann Chowk junction disc. */
  private inChowkBand(mid: XZ): boolean {
    return inMadannChowk(mid[0], mid[1], this.chowkZone);
  }

  /** MAH-008: path midpoint inside the Eye Hospital disc. */
  private inEyeHospitalBand(mid: XZ): boolean {
    return inEyeHospital(mid[0], mid[1], this.eyeHospitalZone);
  }

  /** MAH-009: path midpoint inside the Mahendra Highway corridor. */
  private inHighwayBand(mid: XZ): boolean {
    return inHighwayFrontage(mid[0], mid[1], this.highwayZone);
  }

  /** MAH-010: path midpoint inside the Airport Road corridor. */
  private inAirportBand(mid: XZ): boolean {
    return inAirportRoad(mid[0], mid[1], this.airportRoadZone);
  }

  /** MAH-011: path midpoint inside either medical corridor. */
  private inHospitalRoadBand(mid: XZ): boolean {
    return inHospitalRoad(mid[0], mid[1], this.hospitalRoadZone);
  }

  /** MAH-012: path midpoint inside either education corridor. */
  private inUniversityBand(mid: XZ): boolean {
    return inUniversityRoad(mid[0], mid[1], this.universityZone);
  }

  /** MAH-013: path midpoint inside either residential block. */
  private inResidentialBand(mid: XZ): boolean {
    return inResidentialBlocks(mid[0], mid[1], this.residentialZone);
  }

  private inWesternBand(mid: XZ): boolean {
    return inWesternFrontage(mid[0], mid[1], this.westernZone);
  }

  /** MAH-015: path midpoint inside the canal-bridge disc. */
  private inMadanBand(mid: XZ): boolean {
    return inMadanChowk(mid[0], mid[1], this.madanZone);
  }

  /** MAH-016: path midpoint inside the riverfront disc. */
  private inRiverfrontBand(mid: XZ): boolean {
    return inRiverfront(mid[0], mid[1], this.riverfrontZone);
  }

  /** Lane position: cars and buses in lanes, motorbikes and bicycles spread towards the kerb. */
  private placeInLane(v: Vehicle) {
    const p = this.paths[v.path];
    const half = p.road.width / 2;
    const two = !p.road.oneway;
    const usable = two ? half : p.road.width;
    const left = two ? 0 : -half;
    const r = this.r();
    let off: number;
    if (v.kind === 'moto' || v.kind === 'bicycle') off = left + usable * (0.35 + 0.6 * Math.sqrt(r));
    else {
      const lanes = Math.max(1, Math.floor(usable / 3.2));
      off = left + (Math.floor(r * lanes) + 0.5) * (usable / lanes);
    }
    v.lateral = Math.min(off, half - 0.5);
  }

  private buildOverlay(): THREE.Mesh | null {
    const mb = new MeshBuilder();
    this.paths.forEach((p, i) => {
      if (p.road.cls === 'path' || p.road.cls === 'service') return;
      const start = mb.positions.length / 3;
      const y = p.heights.map((h) => Math.max(h, 0) + 0.12);
      ribbon(mb.setColor('#2ecc71'), p.pts, y, Math.min(p.road.width * 0.35, 3.5));
      this.overlayRanges.push({ path: i, start, count: mb.positions.length / 3 - start });
    });
    if (mb.empty) return null;
    const m = new THREE.Mesh(
      mb.build(),
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }),
    );
    m.renderOrder = -4;
    m.visible = false;
    m.name = 'trafficOverlay';
    return m;
  }

  /** Roads with live speeds (e.g. from Google, #11): path index → speed ratio. */
  private observed = new Map<number, number>();
  private lastHour = 12;
  private dealt = false;
  /** Extra share of the hour's traffic actually shown (adaptive quality, 1 = full). */
  private densityScale = 1;
  /** Completion Round 3: adaptive draw radius (m) around the focus —
   *  shrinks at peak density so drawn vehicle triangles stay bounded
   *  (see cullRadiusFor). Noon density keeps the full 220 m. */
  private cullR = 220;
  observedSource = '';

  /**
   * Scale how much of the modelled traffic is on the street (slow devices thin out).
   * Vehicles keep their per-vehicle threshold, so the same subset fades in/out and
   * the hour profile (ratio per road) is untouched.
   */
  setDensityScale(scale: number) {
    this.densityScale = Math.min(1, Math.max(0.1, scale));
    const byKind = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, 0])) as Record<VehicleKind, number>;
    let visible = 0;
    for (const v of this.vehicles) {
      v.shown = !v.claimed && v.threshold < this.ratio[v.path] * this.densityScale;
      if (v.shown) (visible++, byKind[v.kind]++);
    }
    this.stats.vehicles = visible;
    this.stats.byKind = byKind;
    this.cullR = cullRadiusFor(visible);
  }

  /** Replaces the model with observed speeds on some roads; the hour profile still drives the rest. */
  setObserved(speeds: Map<number, number>, source: string) {
    this.observed = speeds;
    this.observedSource = source;
    this.setHour(this.lastHour);
  }

  /** OVERHAUL PHASE 8 (§20): rain pace for walkers, caution for vehicles. */
  private weatherPace = 1;
  private weatherSlow = 1;
  /** ROUND 82: thunderstorm intensity for shelter routing. */
  private stormNow = 0;
  private shelterRouted = 0;
  /** Stage 7 (A6): weather channels for context-aware greetings. */
  private dialogueWeather = { rain: 0, fog: 0, wind: 0 };
  setWeather(rain: number, fog = 0, wind = 0, storm = 0) {
    // Round 81: storm adds shelter pace for walkers and extra
    // caution for vehicles on top of the rain terms.
    const st = Math.min(1, Math.max(0, storm));
    this.weatherPace = 1 + Math.min(1, Math.max(0, rain)) * 0.35 + st * 0.2;
    this.weatherSlow = 1 - Math.min(1, Math.max(0, rain)) * 0.18 - st * 0.14;
    this.dialogueWeather.rain = rain;
    this.dialogueWeather.fog = fog;
    this.dialogueWeather.wind = wind;
    // ROUND 82: storm onset routes a capped set of outdoor
    // walkers to real cover (indoors/awning); clearing releases
    // them back to their schedules. Transition-guarded — this is
    // called every frame and must stay O(1) in steady state.
    const was = this.stormNow;
    this.stormNow = st;
    if (was <= 0.35 && st > 0.35) this.routeToShelter();
    else if (was > 0.1 && st <= 0.1 && this.shelterRouted > 0) {
      this.shelterRouted = 0;
      for (let wi = 0; wi < this.people.length; wi++) {
        const w = this.people[wi];
        if (!w.sheltered) continue;
        w.sheltered = false;
        if (w.insideT > 0) w.insideT = Math.min(w.insideT, 3);
        if (w.npcState === 'sheltering') w.npcState = 'walking';
        this.assignLife(w, wi);
      }
    }
  }

  /** ROUND 82: thunderstorm shelter routing (see setWeather). */
  private routeToShelter() {
    let routed = 0;
    for (let wi = 0; wi < this.people.length && routed < NPC_CAPS.shelterRouted; wi++) {
      const w = this.people[wi];
      if (w.aboard >= 0 || w.ownerVehicle >= 0 || w.insideT > 0 || w.sheltered || Number.isNaN(w.wx)) continue;
      if (w.activity === 'waitBus') continue; // already under the shelter
      const choice = chooseShelter(this.lifePlaces, { x: w.wx, z: w.wz });
      if (!choice) continue; // no real cover nearby: hurry (pace)
      w.sheltered = true;
      w.npcState = 'sheltering';
      w.destName = choice.place.name;
      w.destX = choice.place.x;
      w.destZ = choice.place.z;
      w.dwellT = 0;
      routed++;
    }
    this.shelterRouted = routed;
  }

  setHour(hour: number) {
    const prev = this.lastHour;
    this.lastHour = hour;
    // OVERHAUL PHASE 5: schedules re-evaluate on phase change only
    // (morning/midday/afternoon/evening/night), never per frame.
    const phase = schedulePhase(hour);
    if (phase !== this.lifePhase) {
      this.lifePhase = phase;
      this.assignAllLife();
    }
    this.walk = walkProfile(hour);
    let flow = 0, flowRoads = 0;
    for (let i = 0; i < this.paths.length; i++) {
      const roadClass = this.paths[i].road.cls;
      const reportsFlow = roadClass !== 'path' && roadClass !== 'service' && roadClass !== 'residential';
      if (!this.peak[i]) {
        if (reportsFlow) (flow += this.speedRatio[i], flowRoads++);
        continue;
      }
      const load = roadLoad(this.paths[i].road.cls, hour, this.boost[i]);
      this.ratio[i] = Math.min(1, load.density / this.peak[i]);
      this.speedRatio[i] = load.speedRatio;
      const obs = this.observed.get(i);
      if (obs !== undefined) {
        // Slow traffic means a full street.
        this.speedRatio[i] = obs;
        this.ratio[i] = obs < 0.3 ? 1 : obs < 0.6 ? Math.max(this.ratio[i], 0.85) : this.ratio[i];
      }
      if (reportsFlow) (flow += this.speedRatio[i], flowRoads++);
    }
    this.stats.flow = flowRoads ? flow / flowRoads : 1;
    this.stats.observed = this.observed.size;
    const byKind = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, 0])) as Record<VehicleKind, number>;
    let visible = 0;
    // A real jump of the clock (slider, first build) re-deals who is on the street; small steps
    // of the running clock only act through junctions.
    const first = !this.dealt;
    this.dealt = true;
    const jump = first || Math.abs(hour - prev) > 0.75;
    for (const v of this.vehicles) {
      if (jump) {
        v.shown = !v.claimed && v.threshold < this.ratio[v.path] * this.densityScale;
        if (first) v.fade = v.shown ? 1 : 0;
      }
      if (v.threshold < this.ratio[v.path] * this.densityScale) (visible++, byKind[v.kind]++);
    }
    this.stats.vehicles = visible;
    this.stats.byKind = byKind;
    this.cullR = cullRadiusFor(visible);
    this.stats.people = this.people.filter((w) => w.threshold < this.walk * (1 - this.night * 0.6)).length;
    if (!this.overlay) return;
    this.updateOverlayColors();
  }

  private updateOverlayColors() {
    if (!this.overlay) return;
    const col = this.overlay.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (const rg of this.overlayRanges) {
      const f = this.speedRatio[rg.path];
      c.set(loadColor(f));
      for (let i = rg.start; i < rg.start + rg.count; i++) col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  setNight(night: number) {
    this.night = night;
    VEH_NIGHT.value = night;
    this.refreshLamps();
    if (this.overlay) (this.overlay.material as THREE.MeshBasicMaterial).color.setScalar(0.9 + night * 0.25);
  }

  /** ROUND 129: live rain/fog for NPC lamps (CityScene feeds the
   *  same weather that drives the R127 wipers). */
  setLampWeather(rain: number, fog: number) {
    this.lampRain = rain;
    this.lampFog = fog;
    this.refreshLamps();
  }
  private refreshLamps() {
    this.lampLevel = npcLampLevelFor(this.night, this.lampRain, this.lampFog);
    this.beamLevel = npcBeamLevelFor(this.night, this.lampRain, this.lampFog);
    VEH_LAMP.value = this.lampLevel;
    this.lights.visible = this.lampLevel > 0.05;
  }

  setOverlayVisible(v: boolean) {
    if (v && !this.overlay) {
      this.overlay = this.buildOverlay();
      if (this.overlay) {
        this.group.add(this.overlay);
        this.overlay.material instanceof THREE.MeshBasicMaterial && this.overlay.material.color.setScalar(0.9 + this.night * 0.25);
        this.updateOverlayColors();
      }
    }
    if (this.overlay) this.overlay.visible = v;
  }

  /**
   * SMOOTHNESS ROUND: `tierFocus`/`tierFarR`/`tierQuarterR` drive the
   * integration tiers in map mode, where there is no player focus to cull
   * against — vehicles far from the view centre integrate at half/quarter
   * rate instead of every frame. Drawing is untouched (map mode still
   * draws every shown vehicle); only how often far ones think changes.
   * With a player `focus`, tiers derive from it (quarter rate beyond the
   * draw radius, where nothing is drawn at all).
   */
  update(dt: number, focus?: THREE.Vector3, player?:TrafficPlayer, tierFocus?: THREE.Vector3, tierFarR = 160, tierQuarterR = 340, camPos?: THREE.Vector3) {
    this.frame++;
    // OVERHAUL PHASE 5: player position in traffic-local coords for
    // spawn keep-out and pedestrian reactions.
    if (focus) {
      const local = this.group.worldToLocal(this.scratchWorld.copy(focus));
      this.playerLocal = { x: local.x, z: local.z };
    } else this.playerLocal = null;
    this.time += dt;
    this.obstacles.clear();
    this.group.updateWorldMatrix(true,false);
    this.group.getWorldScale(this.obstacleScale);
    const horizontalScale=Math.max(Math.abs(this.obstacleScale.x),Math.abs(this.obstacleScale.z));
    let ancestor:THREE.Object3D|null=this.group,trafficVisible=true;
    while(ancestor){if(!ancestor.visible){trafficVisible=false;break;}ancestor=ancestor.parent;}
    const showLights = this.lights.visible;
    const t = this.tmp;
    // Visible instances are packed at the front of each mesh and `count` is set to them, so
    // hidden vehicles cost nothing on the GPU (#22).
    const written = this.writtenCount;
    const changed = this.colorChanged;
    // Branch: written/changed are keyed by packKey (kind:skin[:far]),
    // so reset every key, not just VEHICLE_KINDS (main).
    for (const k of Object.keys(written)) { written[k] = 0; changed[k] = false; }
    for (let i = 0; i < this.pathBuckets.length; i++) this.pathBuckets[i].length = 0;
    // P2 traffic: buckets are sorted by frame-start position so the hard
    // follow clamp scans only nearby vehicles (it was all-pairs per road:
    // 12 ms/frame for ~360 vehicles on one long road). `moveWindow` bounds
    // how far any vehicle can travel this frame, so the local scan sees
    // every vehicle the all-pairs loop could have clamped against.
    let moveWindow = 0;
    if (dt > 0) {
      let maxSpeed = 0, maxAcc = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v.speed > maxSpeed) maxSpeed = v.speed;
        if ((v.accDt ?? 0) > maxAcc) maxAcc = v.accDt!;
        if (this.peak[v.path] && v.fade > 0.6 && !v.far) { v.bd0 = v.d; this.pathBuckets[v.path].push(v); }
      }
      for (let i = 0; i < this.pathBuckets.length; i++) {
        const b = this.pathBuckets[i];
        if (b.length > 1) b.sort(byFrameStartD);
        for (let j = 0; j < b.length; j++) b[j].bix = j;
      }
      moveWindow = maxSpeed * (maxAcc + dt) * 1.5 + 2;
    }
    for (let i = 0; i < this.pathAll.length; i++) this.pathAll[i].length = 0;
    for (let i = 0; i < this.vehicles.length; i++) this.pathAll[this.vehicles[i].path]?.push(this.vehicles[i]);
    this.pathAllLive = true;
    let lit = 0;
    // Animation Round 3: behaviour pass — car-following groups, junction
    // claims and pedestrian crossings, rebuilt each frame from current
    // positions before anything integrates. Grouping by (path, direction)
    // keeps this O(n log n) at district densities (no all-pairs checks).
    if (this.leaderOf.length !== this.vehicles.length) {
      this.leaderOf = new Int32Array(this.vehicles.length).fill(-1);
      this.gapOf = new Float32Array(this.vehicles.length);
      this.followerOf = new Int32Array(this.vehicles.length).fill(-1);
      this.latHold = new Uint8Array(this.vehicles.length);
      this.latLo = new Float32Array(this.vehicles.length).fill(-Infinity);
      this.latHi = new Float32Array(this.vehicles.length).fill(Infinity);
      this.sKey = new Float32Array(this.vehicles.length);
    } else { this.leaderOf.fill(-1); this.followerOf.fill(-1); this.latHold.fill(0); this.latLo.fill(-Infinity); this.latHi.fill(Infinity); }
    this.endClaims.clear();
    this.crossingAt.clear();
    for (const w of this.people) if (w.cross === 2 && w.crossKey) this.crossingAt.add(w.crossKey);
    {
      const groups = this.groupScratch;
      for (const arr of groups.values()) arr.length = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (!this.peak[v.path]) continue;
        // Tiered vehicles integrate at half/quarter rate (see `slow`
        // below); their behaviour is computed on the same frames they
        // integrate, so grouping cost scales with the tier too.
        if (((this.frame + i) % (v.tier ?? 1)) !== 0) continue;
        this.sKey[i] = v.dir * v.d;
        const key = v.path * 2 + (v.dir > 0 ? 1 : 0);
        const arr = groups.get(key) ?? [];
        arr.push(i);
        groups.set(key, arr);
      }
      const sKey = this.sKey;
      for (const arr of groups.values()) {
        if (arr.length < 2) continue;
        arr.sort((a, b) => sKey[a] - sKey[b] || a - b);
        for (let j = 0; j < arr.length; j++) {
          const v = this.vehicles[arr[j]];
          const s = sKey[arr[j]];
          // Vehicle Completion: a car pulling over / parked at the kerb
          // eases toward the kerb lateral, not its lane.
          const latT = (v.parkState === 1 || v.parkState === 2 || v.parkState === 4) ? this.paths[v.path].road.width / 2 - 1.05 : v.lateral + v.filterOff;
          const needHold = latT !== v.latCur;
          // Following only matters within the desired gap (+ margin for
          // one frame of travel); beyond it the cap is unconstrained.
          const scanMax = desiredGapFor(v.speed < 0 ? 10 : v.speed) + 8;
          let leaderFound = false;
          // Forward scan: leader (first overlapping vehicle in range)
          // plus the mirror check ahead (don't ease sideways into a
          // vehicle travelling alongside).
          for (let k = j + 1; k < arr.length; k++) {
            const u = this.vehicles[arr[k]];
            const ds = sKey[arr[k]] - s;
            const halfLens = (LENGTH[v.kind] + LENGTH[u.kind]) / 2;
            const gap = ds - halfLens;
            if (gap > scanMax) break;
            if (needHold && !this.latHold[arr[j]] && ds <= halfLens + 1.5 && lanesOverlap(latT, WIDTH[v.kind], u.latCur, WIDTH[u.kind]) && Math.abs(latT - u.latCur) < Math.abs(v.latCur - u.latCur)) this.latHold[arr[j]] = 1;
            // Don't queue behind an invisible vehicle.
            if (!leaderFound && u.fade >= 0.3 && lanesOverlap(v.latCur, WIDTH[v.kind], u.latCur, WIDTH[u.kind])) {
              this.leaderOf[arr[j]] = arr[k];
              this.gapOf[arr[j]] = gap;
              this.followerOf[arr[k]] = arr[j];
              leaderFound = true;
            }
            if (leaderFound && (!needHold || this.latHold[arr[j]] || ds > halfLens + 1.5)) break;
          }
          // Mirror check behind.
          if (needHold && !this.latHold[arr[j]]) {
            for (let k = j - 1; k >= 0; k--) {
              const u = this.vehicles[arr[k]];
              const ds = s - sKey[arr[k]];
              const halfLens = (LENGTH[v.kind] + LENGTH[u.kind]) / 2;
              if (ds > halfLens + 1.5) break;
              if (lanesOverlap(latT, WIDTH[v.kind], u.latCur, WIDTH[u.kind]) && Math.abs(latT - u.latCur) < Math.abs(v.latCur - u.latCur)) { this.latHold[arr[j]] = 1; break; }
            }
          }
          // Completion Round 3: lateral keep-out bounds from every
          // alongside vehicle (longitudinal overlap ±0.5 m). The bound
          // is the neighbour's near body edge (+2 cm clearance); the
          // integration step clamps latCur inside [latLo, latHi] so
          // bodies can never intersect laterally while alongside —
          // the hard guarantee behind the mirror check.
          {
            let lo = -Infinity, hi = Infinity;
            const scan = (u: Vehicle) => {
              const hw = (WIDTH[v.kind] + WIDTH[u.kind]) / 2 + 0.02;
              // Equal centres (spawn residue) impose no bound: any
              // lateral move exits the band; the longitudinal clamp
              // and spawn separation own that case.
              if (u.latCur > v.latCur) hi = Math.min(hi, u.latCur - hw);
              else if (u.latCur < v.latCur) lo = Math.max(lo, u.latCur + hw);
            };
            for (let k = j + 1; k < arr.length; k++) {
              const u = this.vehicles[arr[k]];
              if (sKey[arr[k]] - s > (LENGTH[v.kind] + LENGTH[u.kind]) / 2 + 0.5) break;
              scan(u);
            }
            for (let k = j - 1; k >= 0; k--) {
              const u = this.vehicles[arr[k]];
              if (s - sKey[arr[k]] > (LENGTH[v.kind] + LENGTH[u.kind]) / 2 + 0.5) break;
              scan(u);
            }
            this.latLo[arr[j]] = lo;
            this.latHi[arr[j]] = hi;
          }
        }
      }
      // Junction claims: the closest visible vehicle to each path end.
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        // Vehicle Completion: a kerb-parked car doesn't claim the junction.
        if (!this.peak[v.path] || v.fade < 0.3 || v.parkState === 2 || v.parkState === 4) continue;
        if (((this.frame + i) % (v.tier ?? 1)) !== 0) continue;
        const p = this.paths[v.path];
        const toEnd = v.dir > 0 ? p.length - v.d : v.d;
        if (toEnd > 20) continue;
        const key = this.pathEndKey[v.path][v.dir > 0 ? 1 : 0];
        const cur = this.endClaims.get(key);
        if (!cur || toEnd < cur.dist) this.endClaims.set(key, { dist: toEnd, path: v.path, idx: i });
      }
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!this.peak[v.path]) continue;
      let p = this.paths[v.path];
      // Tiered vehicles integrate on a fraction of frames with the real
      // elapsed time accumulated in accDt: a fraction of the junction/
      // yield work for traffic nobody can see move smoothly anyway.
      // Their matrix is still written every frame from the unchanged
      // position, so drawn motion never judders from the tiering.
      v.accDt = (v.accDt ?? 0) + dt;
      const slow = ((this.frame + i) % (v.tier ?? 1)) !== 0;
      // Animation Round 1: speed is a state eased toward the cruise target
      // with per-kind accel/brake limits — no more instant starts, stops or
      // speed jumps at junctions. First frame snaps to cruise (traffic is
      // already flowing when the scene loads).
      const effDt = slow ? dt : v.accDt;
      if (!slow) v.accDt = 0;
      const cruise = speedOf(v.kind, p.road.cls) * v.pace * this.speedRatio[v.path] * this.weatherSlow;
      if (v.speed < 0) v.speed = cruise;
      let step = slow ? 0 : v.speed * effDt;
      // Main-side hard car-following clamp (path buckets): never
      // close inside the leader's gap in one step, on top of the
      // branch speed-easing following below.
      if (!slow && step > 0 && v.fade > 0.6 && !v.far) {
        const bucket = this.pathBuckets[v.path];
        // Window of frame-start positions that can still be "ahead within
        // minGap + step" now: up to `reach` ahead, and up to moveWindow
        // behind (a same-direction vehicle that moved past this frame).
        const reach = (LENGTH[v.kind] + MAX_LENGTH) * 0.5 + 1.5 + step;
        const lo = v.dir > 0 ? v.d - moveWindow : v.d - reach;
        const hi = v.dir > 0 ? v.d + reach : v.d + moveWindow;
        const clampTo = (other: Vehicle) => {
          if (other === v || other.dir !== v.dir) return;
          if (Math.abs(other.lateral - v.lateral) > (WIDTH[v.kind] + WIDTH[other.kind]) * 0.52) return;
          const ahead = (other.d - v.d) * v.dir;
          if (ahead <= 0) return;
          const minGap = (LENGTH[v.kind] + LENGTH[other.kind]) * 0.5 + 1.5;
          if (ahead < minGap + step) step = Math.max(0, Math.min(step, ahead - minGap));
        };
        const ix = bucket[v.bix ?? -1] === v ? v.bix! : -1;
        if (ix < 0) {
          for (let j = 0; j < bucket.length && step > 0; j++) clampTo(bucket[j]);
        } else {
          for (let j = ix + 1; j < bucket.length && step > 0 && bucket[j].bd0! <= hi; j++) clampTo(bucket[j]);
          for (let j = ix - 1; j >= 0 && step > 0 && bucket[j].bd0! >= lo; j--) clampTo(bucket[j]);
        }
      }
      let yieldToPlayer=false;
      let posFresh=false;
      if(!slow&&player&&trafficVisible&&v.fade>.6&&this.bodies.get(v.bodyKey)!.visible){
        pointAt(p,v.d,vehiclePathOffset(v.latCur,v.dir,this.drivingSide),this.pos,this.dir);
        posFresh=true;
        this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
        this.obstacleDirection.copy(this.dir).multiplyScalar(v.dir).transformDirection(this.group.matrixWorld);
        if(this.pos.y>=TUNNEL_COVERED&&Math.abs(this.obstaclePosition.y-(player.y??0))<3){
          yieldToPlayer=shouldYieldToPlayerAt(this.obstaclePosition.x,this.obstaclePosition.z,this.obstacleDirection.x,this.obstacleDirection.z,LENGTH[v.kind]*v.fade*horizontalScale,WIDTH[v.kind]*v.fade*horizontalScale,player,step*horizontalScale);
        }
      }
      if (!slow) {
        // Vehicle Completion: kerb-parking cycle for a hash subset of
        // cars — pull over to the kerb, stop a while, rejoin. All
        // transitions are hash-timed (no RNG draws, densities pinned);
        // car-following, the no-overlap clamp and the instant
        // player-yield stop are untouched (a parked car is just a
        // stopped leader at the kerb lateral).
        if (v.parkCapable) {
          if (v.parkState === 0) {
            if (this.time >= v.nextParkAt && v.speed > 2 && p.road.width >= 7.5 && !p.road.oneway) {
              const toEndP = v.dir > 0 ? p.length - v.d : v.d;
              if (toEndP > 45) {
                v.parkState = 1;
                // Realism Completion: reverse-in parking. The car
                // overshoots its spot by ~4 m (parkStopD), stops,
                // then backs into the spot (parkSpotD) in state 4.
                // A recently vacated spot on this path is preferred
                // when one lies ahead (spot turnover).
                let spot = v.d + v.dir * Math.min(14, 5 + v.speed * 1.0);
                const freed = this.kerbSpots.get(v.path);
                if (freed) {
                  const idx = freed.findIndex((s) => { const ahead = (s - v.d) * v.dir; return ahead > 6 && ahead < 32; });
                  if (idx >= 0) { spot = freed[idx]; freed.splice(idx, 1); }
                }
                v.parkSpotD = spot;
                v.parkStopD = spot + v.dir * 4;
                v.parkT = 0;
              } else v.nextParkAt = this.time + 30;
            }
          } else if (v.parkState === 1) {
            v.parkT += effDt;
            const kerb = p.road.width / 2 - 1.05;
            if (v.speed < 0.12 && Math.abs(v.latCur - kerb) < 0.45) {
              if (v.kind !== 'car') {
                // ROUND 82: moto/tempu owners pull straight to the
                // kerb (no reverse-in manoeuvre for two-wheelers).
                v.parkState = 2;
                v.parkT = 18 + ((v.slot * 37) % 25);
                if (v.owner >= 0) this.ownerParked(i, v);
              } else {
                v.parkState = 4;
                v.parkT = 0;
              }
            } else if (v.parkT > 12) {
              v.parkState = 0;
              v.nextParkAt = this.time + 60;
            }
          } else if (v.parkState === 4) {
            v.parkT += effDt;
            const rem = (v.d - v.parkSpotD) * v.dir;
            if (rem <= 0.05 || v.parkT > 10) {
              v.parkState = 2;
              v.parkT = 18 + ((v.slot * 37) % 25);
              if (v.owner >= 0) this.ownerParked(i, v);
            }
          } else if (v.parkState === 2) {
            v.parkT -= effDt;
            // ROUND 82: an owner vehicle waits for its driver to
            // return (ownerBoard rejoins); the timer is only a
            // safety bound if the owner somehow never comes back.
            if (v.owner >= 0 && this.people[v.owner]?.npcState !== 'driving' && v.parkT > 0) {
              // wait
            } else if (v.parkT <= 0) {
              v.parkState = 3; v.parkT = 0;
              // Realism Completion: record the vacated spot so the
              // next parking car on this path can take it.
              const list = this.kerbSpots.get(v.path) ?? [];
              if (!list.some((s) => Math.abs(s - v.d) < 3)) list.push(v.d);
              if (list.length > 4) list.shift();
              this.kerbSpots.set(v.path, list);
            }
          } else {
            v.parkT += effDt;
            if ((Math.abs(v.latCur - v.lateral) < 0.3 && v.speed > 1) || v.parkT > 15) {
              v.parkState = 0;
              v.nextParkAt = this.time + (v.owner >= 0 ? 240 + ((v.slot * 53) % 240) : 150 + ((v.slot * 53) % 120));
            }
          }
        }
        // OVERHAUL PHASE 5 (§18): bus/tempu stop cycle. Roll to the
        // stop line, dwell while passengers board/alight, then pull
        // away. Leader following, junction yield and the no-overlap
        // clamp below are untouched — a dwelling bus is a stopped
        // leader, exactly like a kerb-parked car.
        if ((v.kind === 'bus' || v.kind === 'tempu') && v.parkState === 0 && !v.claimed) {
          if (v.stopState === 2) {
            v.stopT -= effDt;
            if (v.stopT <= 0) {
              v.stopState = 0;
              v.nextStopAfter = this.time + (v.kind === 'bus' ? 35 : 22) + ((i * 37) % 20);
            }
          } else {
            const stops = this.stopsByPath.get(v.path);
            if (stops && stops.length && this.time >= v.nextStopAfter && v.fade > 0.3) {
              let aheadStop = Infinity, stopAt = 0;
              for (const sd of stops) {
                const ahead = (sd - v.d) * v.dir;
                if (ahead > -1 && ahead < aheadStop) { aheadStop = ahead; stopAt = sd; }
              }
              if (v.stopState === 0) {
                const wantStop = v.passengers.length > 0
                  || ((((i + 1) * 2654435761 + Math.round(stopAt) * 40503) >>> 9) % 100) < (v.kind === 'bus' ? 55 : 70);
                if (wantStop && aheadStop < Math.max(20, v.speed * 2.4) && aheadStop > 0.5) {
                  v.stopState = 1;
                  v.stopD = stopAt;
                }
              } else {
                const toStop = (v.stopD - v.d) * v.dir;
                if (toStop < -2.5) { v.stopState = 0; v.nextStopAfter = this.time + 20; }
                else if (toStop <= 0.45 && v.speed < 0.2) {
                  v.stopState = 2;
                  const alighted = this.alightPassengers(v);
                  const boarded = this.boardPassengers(i, v);
                  posFresh = false;
                  v.stopT = stopDwellSeconds(v.kind, boarded, alighted);
                }
              }
            } else if (v.stopState === 1) v.stopState = 0;
          }
        }
        const prevSpeed = v.speed;
        const li = this.leaderOf[i];
        const leader = li >= 0 ? this.vehicles[li] : null;
        const leaderSpeed = leader ? (leader.speed < 0 ? cruise : leader.speed) : 0;
        if (yieldToPlayer) {
          // Safety contract (trafficCollisions.test): a yielding vehicle
          // stops NOW, before its front reaches the player — this one case
          // stays an instant emergency stop. Pulling away again still eases
          // from rest through the normal accel limit.
          v.speed = 0;
        } else {
          // Animation Round 2: ease off for sharp corners and junctions
          // ahead instead of carrying full cruise into the turn.
          // Vehicle Round 1: buses/trucks slow harder for turns (wider
          // arcs) and thread narrow data roads at reduced speed.
          let target = cruise * turnSpeedFactor(v.kind, this.upcomingTurn(v, p)) * narrowFactor(v.kind, p.road.width);
          // Animation Round 3: follow the leader with a safe gap, and
          // yield at real junctions — to closer traffic, and to a
          // pedestrian on the crossing ahead.
          if (leader) target = Math.min(target, followCapSpeed(leaderSpeed, this.gapOf[i], desiredGapFor(v.speed)));
          // R107: committed overtake may close at leader+2 until
          // laterally clear (hard clamp still prevents overlap).
          if (leader && v.filterOff < -0.3 && this.gapOf[i] > MIN_FOLLOW_GAP + 0.5)
            target = Math.max(target, Math.min(cruise, leaderSpeed + 2));
          const toEnd = v.dir > 0 ? p.length - v.d : v.d;
          // ROUND 124: ease to a crawl at the speed-breaker line
          // before a residential/tertiary junction (see
          // breakerApproachCap); pull-away eases via accel limits.
          if (v.parkState === 0 && this.junctionOther[v.path][v.dir > 0 ? 1 : 0])
            target = Math.min(target, breakerApproachCap(v.kind, p.road.cls, toEnd));
          if (toEnd < Math.max(9, v.speed * 1.3) && this.junctionOther[v.path][v.dir > 0 ? 1 : 0]) {
            const key = this.pathEndKey[v.path][v.dir > 0 ? 1 : 0];
            if (this.crossingAt.has(key)) {
              // Pedestrian crossing at this junction: roll to a stop
              // ~3 m short of it and wait.
              target = Math.min(target, Math.max(0, (toEnd - 3) * 0.7));
            } else {
              const claim = this.endClaims.get(key);
              if (claim && claim.path !== v.path && claim.idx !== i && claim.dist < toEnd + 1.5) {
                // Another vehicle reaches the junction first: creep.
                target = Math.min(target, 1.2);
              }
            }
          }
          // Vehicle Completion: kerb-parking speed profile — roll to a
          // stop at the chosen spot, stay stopped while parked.
          if (v.parkState === 1) target = Math.min(target, Math.max(0, (v.parkStopD - v.d) * v.dir * 0.45));
          else if (v.parkState === 2 || v.parkState === 4) target = 0;
          // Phase 5: smooth stop-line profile for bus/tempu stops.
          if (v.stopState === 1) target = Math.min(target, stopLineCapSpeed((v.stopD - v.d) * v.dir));
          else if (v.stopState === 2) target = 0;
          v.speed = approachSpeed(v.speed, target, ACCEL[v.kind], BRAKE[v.kind], effDt);
        }
        v.accel = effDt > 0 ? (v.speed - prevSpeed) / effDt : 0;
        // Realism Round 11: brake-light hold (see brakeHoldFor).
        v.brakeHold = brakeHoldFor(v.accel, v.speed, v.parkState, v.brakeHold, effDt);
        // ROUND 121: queued-driver horn tap (see hornTapStep). Held
        // up = stopped behind a stopped leader in a close queue, or
        // stopped yielding to the player in the road. Parked,
        // stop-dwelling, claimed and bicycle riders never tap; the
        // town-wide gap keeps queues from chorusing.
        {
          const seed01 = (((i + 1) * 2654435761) >>> 10) % 1000 / 1000;
          const heldUp = v.kind !== 'bicycle' && !v.claimed && v.parkState === 0 && v.stopState === 0
            && v.fade > 0.6 && v.speed < 0.5 && cruise > 1
            && (yieldToPlayer || (!!leader && leaderSpeed < 0.5 && this.gapOf[i] < desiredGapFor(0) + 2.5));
          const hs = hornTapStep(v.hornWait, v.hornCool, heldUp, effDt,
            hornPatienceFor(v.kind, seed01, this.night), seed01);
          v.hornWait = hs.wait; v.hornCool = hs.cool;
          if (hs.tap && this.onNpcHorn && this.time - this.lastNpcHornAt >= NPC_HORN_MIN_GAP_S) {
            this.lastNpcHornAt = this.time;
            pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
            const wp = this.pos.clone().applyMatrix4(this.group.matrixWorld);
            this.onNpcHorn(wp.x, wp.z);
            this.honk(wp.x, wp.z); // nearby pedestrians glance/step back
          }
        }
        let dist = v.speed * effDt;
        // Realism Completion: reverse-in segment (state 4). The car
        // backs toward its spot at ≤0.8 m/s with speed held at 0.
        // Moving away from the leader needs no leader clamp; the
        // follower guard holds the reverse while anyone is close
        // behind, so the zero-overlap guarantee is preserved (the
        // follower's own clamp also stops it at MIN_FOLLOW_GAP).
        if (v.parkState === 4) {
          const rem = Math.max(0, (v.d - v.parkSpotD) * v.dir);
          const fol = this.followerOf[i];
          const folGap = fol >= 0 ? this.gapOf[fol] : Infinity;
          dist = folGap < MIN_FOLLOW_GAP + 1.5 ? 0 : -Math.min(0.8 * effDt, rem);
        }
        // ROUND 123: reversing beeper (see reverseBeepStep) —
        // only while actually rolling backward, never while the
        // follower guard holds the car, claimed cars excluded;
        // town-wide gap keeps simultaneous beepers out of phase.
        {
          const reversing = v.parkState === 4 && dist < -0.001 && !v.claimed && v.fade > 0.6;
          const bs = reverseBeepStep(v.beepT, reversing, effDt, this.night);
          v.beepT = bs.timer;
          if (bs.beep && this.onReverseBeep && this.time - this.lastReverseBeepAt >= REVERSE_BEEP_MIN_GAP_S) {
            this.lastReverseBeepAt = this.time;
            pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
            const wp = this.pos.clone().applyMatrix4(this.group.matrixWorld);
            this.onReverseBeep(wp.x, wp.z);
          }
        }
        // ROUND 132: air-brake hiss as a bus/truck settles to a
        // stop (stop line, queue, junction); claimed/faded excluded,
        // town-wide gap so two buses never sigh in chorus.
        {
          const hs2 = airBrakeHissStep(v.hissCool, v.kind, prevSpeed, v.speed, v.accel, effDt);
          v.hissCool = hs2.cool;
          if (hs2.hiss && !v.claimed && v.fade > 0.6 && this.onAirBrake
            && this.time - this.lastAirBrakeAt >= AIR_BRAKE_MIN_GAP_S) {
            this.lastAirBrakeAt = this.time;
            pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
            const wp = this.pos.clone().applyMatrix4(this.group.matrixWorld);
            this.onAirBrake(wp.x, wp.z);
          }
        }
        // ROUND 141: bicycle bell (see bicycleBellStep) — a
        // cyclist still rolling toward a slower leader close ahead
        // or yielding to the player in the road rings ding-ding;
        // claimed/faded excluded, town-wide gap against chorus.
        if (v.kind === 'bicycle') {
          const seed01 = (((i + 1) * 2246822519) >>> 10) % 1000 / 1000;
          const blockedAhead = yieldToPlayer
            || (!!leader && leaderSpeed < v.speed - 0.4 && this.gapOf[i] < 8);
          const bl = bicycleBellStep(v.bellCool, v.kind, v.speed,
            blockedAhead && !v.claimed && v.fade > 0.6 && v.parkState === 0, effDt, seed01);
          v.bellCool = bl.cool;
          if (bl.ring && this.onBicycleBell
            && this.time - this.lastBicycleBellAt >= BICYCLE_BELL_MIN_GAP_S) {
            this.lastBicycleBellAt = this.time;
            pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
            const wp = this.pos.clone().applyMatrix4(this.group.matrixWorld);
            this.onBicycleBell(wp.x, wp.z);
            this.honk(wp.x, wp.z); // nearby pedestrians glance/step aside
          }
        }
        // ROUND 134: NPC diesel exhaust on pull-away / hard
        // acceleration (see npcDieselExhaust) — puffs leave the
        // real rear outlet (VEHICLE_DETAIL exhaustX/rearZ) with
        // backward exit velocity; claimed/faded excluded. The
        // distance/mode gate lives in CityScene.
        {
          const ex = npcDieselExhaust(v.kind, v.speed, v.accel);
          if (ex.rate > 0 && !v.claimed && v.fade > 0.6 && this.onDieselExhaust) {
            pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
            const fx2 = this.dir.x * v.dir, fz2 = this.dir.z * v.dir;
            const det = VEHICLE_DETAIL[v.kind];
            this.exhaustTmp.set(
              this.pos.x - fx2 * Math.abs(det.rearZ) + fz2 * det.exhaustX,
              this.pos.y + 0.42,
              this.pos.z - fz2 * Math.abs(det.rearZ) - fx2 * det.exhaustX,
            ).applyMatrix4(this.group.matrixWorld);
            this.exhaustDirTmp.set(fx2, 0, fz2).transformDirection(this.group.matrixWorld);
            const back = v.speed - ex.exitSpeed;
            this.onDieselExhaust(this.exhaustTmp.x, this.exhaustTmp.y, this.exhaustTmp.z,
              this.exhaustDirTmp.x * back, this.exhaustDirTmp.z * back,
              ex.rate, ex.darkness, ex.opacity, effDt);
          }
        }
        // Animation Round 3: hard no-overlap clamp behind the leader —
        // queues compress to MIN_FOLLOW_GAP and never pass through each
        // other, whatever the eased speeds did.
        if (leader && dist > 0) {
          const maxDist = this.gapOf[i] - MIN_FOLLOW_GAP;
          if (dist > maxDist) {
            dist = Math.max(0, maxDist);
            if (leaderSpeed >= 0 && v.speed > leaderSpeed) v.speed = leaderSpeed;
          }
        }
        // Animation Round 3: two-wheelers filter toward the kerb past a
        // slower leader on wide roads; every vehicle eases its lateral
        // position to the lane target (lane discipline through junctions
        // instead of sideways snaps).
        let filterTarget = 0;
        if ((v.kind === 'moto' || v.kind === 'bicycle') && leader && v.speed > 0.5) {
          if (p.road.width >= 5 && leaderSpeed < cruise * 0.85 && this.gapOf[i] < desiredGapFor(v.speed) * 1.3) {
            filterTarget = Math.max(0, Math.min(1.1, p.road.width / 2 - 0.45 - v.lateral));
          }
        } else if (leader && (v.speed > 0.2 || v.filterOff < -0.3) && v.parkState === 0 && cruise > 0.5) {
          // R105/R107: car/tempu overtake a much slower leader on
          // wide roads only with the oncoming lane clear for the
          // whole manoeuvre window; committed passes finish even
          // as speed eases toward the leader's.
          let oncomingClear = true;
          // P2: path-local (was every vehicle in the city, per overtaker).
          for (const u of this.pathAll[v.path] ?? this.vehicles) {
            if (u.path !== v.path || u.dir === v.dir || u.fade < 0.3) continue;
            if (Math.abs(u.d - v.d) < 38) { oncomingClear = false; break; }
          }
          filterTarget = overtakeOffset(v.kind, p.road.width,
            leaderSpeed / cruise, this.gapOf[i] / Math.max(1, desiredGapFor(v.speed)),
            WIDTH[leader.kind], oncomingClear);
        }
        if (!this.latHold[i]) {
          v.filterOff = approachSpeed(v.filterOff, filterTarget, 1.0, 1.0, effDt);
          // Vehicle Completion: pulling over / parked cars ease to the
          // kerb lateral (the mirror check above still guards the move).
          const latTarget = (v.parkState === 1 || v.parkState === 2 || v.parkState === 4) ? p.road.width / 2 - 1.05 : v.lateral + v.filterOff;
          const easedLat = approachSpeed(v.latCur, latTarget, 1.4, 1.4, effDt);
          // Completion Round 3: hard lateral clamp — never ease into
          // an alongside vehicle's body band (the R3 filtering graze).
          // Movement away from a band (already inside it) stays free.
          if (easedLat > v.latCur) v.latCur = Math.min(easedLat, Math.max(this.latHi[i], v.latCur));
          else if (easedLat < v.latCur) v.latCur = Math.max(easedLat, Math.min(this.latLo[i], v.latCur));
        }
        if (dist !== 0) { v.d += dist * v.dir; posFresh = false; }
        if (v.kind === 'bicycle') {
          // ROUND 109: cadence/effort/coast from bicyclePedalState
          // (grade from the path heights) instead of a fixed gear.
          const ps = bicyclePedalState(v.speed, v.accel, gradeAtPath(p, v.d, v.dir));
          v.pedalEffort = ps.effort;
          v.pedalAmp = THREE.MathUtils.damp(v.pedalAmp, ps.amp, 4, Math.max(effDt, 0.001));
          if (ps.pedalling) v.pedal += (ps.cadenceRpm / 60) * Math.PI * 2 * effDt;
          else {
            // Coast: cranks ease to level (nearest half-turn).
            const level = Math.round(v.pedal / Math.PI) * Math.PI;
            v.pedal += (level - v.pedal) * Math.min(1, effDt * 3);
          }
        }
        v.wheel += wheelPhaseFor(dist, WHEEL_R[v.kind]);
      }
      if (v.d > p.length || v.d < 0) {
        // Animation Round 3: advance() may refuse an occupied entry —
        // wait at the junction (creep speed) and retry next frame.
        if (!this.advance(v)) {
          v.d = Math.min(Math.max(v.d, 0), p.length);
          if (v.speed > 0.6) v.speed = 0.6;
        }
        p = this.paths[v.path];
        posFresh=false;
      }
      v.fade = v.shown ? Math.min(1, v.fade + dt * 2) : Math.max(0, v.fade - dt * 2);
      if (v.fade <= 0) continue;
      // SMOOTHNESS ROUND: tiered map-mode frame — repack the cached
      // instance verbatim (position/attitude/phase unchanged since the
      // last integrate frame). Obstacle index still fed from the cached
      // pos/dir so collision queries stay correct every frame.
      if (slow && !focus && tierFocus && v.shown && v.fade >= 1 && v.packedCache) {
        const c = v.packedCache;
        const packKey = v.packKey ?? v.bodyKey;
        const mesh = this.bodies.get(packKey)!;
        const k = written[packKey]++;
        (mesh.instanceMatrix.array as Float32Array).set(c.subarray(0, 16), k * 16);
        const phaseAttr = this.bodyPhase.get(packKey);
        if (phaseAttr) (phaseAttr.array as Float32Array)[k] = c[16];
        const wheelAttr = this.bodyWheel.get(packKey);
        if (wheelAttr) (wheelAttr.array as Float32Array)[k] = c[17];
        const animAttr = this.bodyAnim.get(packKey);
        if (animAttr) (animAttr.array as Float32Array).set(c.subarray(18, 21), k * 3);
        if (writeInstanceColor(mesh, k, v.color)) changed[packKey] = true;
        this.pos.set(c[21], c[22], c[23]);
        this.dir.set(c[24], c[25], c[26]);
        this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
        if (trafficVisible && mesh.visible && v.fade > .6 && (!player || Math.abs(this.obstaclePosition.y - (player.y ?? 0)) < 3)) {
          this.obstacleDirection.copy(this.dir).transformDirection(this.group.matrixWorld);
          this.obstacles.addCapsule(this.obstaclePosition.x, this.obstaclePosition.z, this.obstacleDirection.x, this.obstacleDirection.z, LENGTH[v.kind] * v.fade * horizontalScale, WIDTH[v.kind] * v.fade * horizontalScale);
        }
        if (showLights && v.lightCache) {
          const lc = v.lightCache;
          (this.lights.instanceMatrix.array as Float32Array).set(lc.subarray(0, 48), lit * 3 * 16);
          if (this.lights.instanceColor) (this.lights.instanceColor.array as Float32Array).set(lc.subarray(48, 57), lit * 3 * 3);
          lit++;
        }
        continue;
      }
      if (!posFresh) pointAt(p, v.d, vehiclePathOffset(v.latCur, v.dir, this.drivingSide), this.pos, this.dir);
      this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
      // Realism Completion (LOD smoothing): vehicles shrink out over
      // the last 18 m inside the draw radius instead of popping at
      // the boundary (same scale mechanism as the density fade).
      // Collision/obstacle size keeps the full fade — only the drawn
      // scale eases.
      let cullFade = 1;
      let focusDist = 0;
      if (focus) {
        const distSq = this.obstaclePosition.distanceToSquared(focus);
        // Completion Round 3: the draw radius (and the far half-rate
        // threshold with it) shrinks at peak density — densities and
        // behaviour are untouched, only how far vehicles are drawn.
        const farR = 160 * (this.cullR / 220);
        v.far = distSq > farR * farR;
        // SMOOTHNESS ROUND: beyond the draw radius nothing is drawn, so
        // quarter rate; between farR and the radius, half rate as before.
        focusDist = Math.sqrt(distSq);
        v.tier = tierForDistance(focusDist, farR, this.cullR);
        if (distSq > this.cullR * this.cullR) continue;
        cullFade = THREE.MathUtils.clamp((this.cullR - Math.sqrt(distSq)) / 18, 0, 1);
        if (cullFade <= 0) continue;
      } else if (tierFocus) {
        // Map mode: no draw culling, but tier by distance from the view
        // centre (radii scale with camera distance, set by CityScene).
        const dist = this.obstaclePosition.distanceTo(tierFocus);
        focusDist = dist;
        v.far = dist > tierFarR;
        v.tier = tierForDistance(dist, tierFarR, tierQuarterR);
      } else { v.far = false; v.tier = 1; }
      if (v.dir < 0) this.dir.negate();
      // Inside a covered tunnel: not visible from above.
      if (this.pos.y < TUNNEL_COVERED) continue;
      // R90 LOD: moto/tempu beyond VEHICLE_NEAR_R pack into the
      // pooled far mesh; everything else draws the detailed model.
      // R94: cars beyond CAR_NEAR_R pool into the single car far mesh.
      // ROUND 100: LOD distance is the true camera distance when
      // given (map mode focusDist is ground distance to the view
      // centre — at bench height every vehicle is far from the
      // camera whatever its ground offset); bus/truck/bicycle far.
      const lodDist = camPos ? this.obstaclePosition.distanceTo(camPos) : focusDist;
      v.lodFar = vehicleLodFar(v.kind, lodDist);
      const packKey = v.lodFar ? (v.kind === 'car' ? 'car:0:far' : `${v.bodyKey}:far`) : v.bodyKey;
      v.packKey = packKey;
      const mesh = this.bodies.get(packKey)!;
      const k = written[packKey]++;
      // Animation Round 1: heading turns at a per-kind rate limit (no snaps
      // at polyline corners or U-turns); body roll follows the turn (riders
      // lean in, cars roll out), pitch follows acceleration. Far vehicles
      // keep last frame's attitude on their skipped frames.
      const targetYaw = Math.atan2(this.dir.x, this.dir.z);
      if (Number.isNaN(v.yaw)) v.yaw = targetYaw;
      else if (!slow) {
        const prevYaw = v.yaw;
        v.yaw = turnToward(v.yaw, targetYaw, TURN_RATE[v.kind], effDt);
        const yawRate = effDt > 0 ? angleDelta(prevYaw, v.yaw) / effDt : 0;
        v.roll = THREE.MathUtils.damp(v.roll, bankFor(yawRate, v.speed, v.kind), 5, effDt);
        v.pitch = THREE.MathUtils.damp(v.pitch, pitchFor(v.accel), 5, effDt);
        // Vehicle Round 1: front wheels steer with the turn (bicycle-model
        // angle, damped). Held while stopped — parked/stopped wheels keep
        // their angle instead of snapping straight.
        if (v.speed > 0.5) v.steer = THREE.MathUtils.damp(v.steer, steerFor(yawRate, v.speed, v.kind), 8, effDt);
      }
      // Animation Round 2: suspension bounce over road unevenness — a
      // deterministic function of path distance, so the same bumps recur
      // at the same spots for every vehicle. Frozen while stopped so the
      // instant player-yield stop never snaps the body vertically.
      if (v.speed > 0) v.bounceY = bounceFor(v.d, v.speed, v.kind, v.slot * 1.37)
        // ROUND 124: body lifts crossing the breaker line.
        + (this.junctionOther[v.path][v.dir > 0 ? 1 : 0]
          ? breakerLiftFor(v.kind, p.road.cls, v.dir > 0 ? p.length - v.d : v.d, v.speed) : 0);
      // Vehicle Round 1: ride height 0.05 → 0.04 — tyres sit closer to the
      // road surface (worst-case bounce still keeps the contact patch at
      // or above the surface point: 0.04 − 1.6·0.018 ≈ 0.011 m).
      t.position.copy(this.pos).setY(this.pos.y + 0.04 + (v.kind === 'bicycle' ? Math.abs(Math.sin(v.pedal)) * 0.015 * v.pedalAmp : 0) + v.bounceY); // ROUND 109 effort bob
      t.rotation.set(v.pitch, v.yaw, v.roll);
      // R94: far cars carry their variant envelope scale on the
      // pooled average-envelope geometry (see carFarScale).
      if (v.lodFar && v.kind === 'car') {
        const fs = carFarScale(v.variant);
        const s = v.fade * cullFade;
        t.scale.set(s * fs[0], s * fs[1], s * fs[2]);
      } else t.scale.setScalar(v.fade * cullFade);
      t.updateMatrix();
      mesh.setMatrixAt(k, t.matrix);
      const phaseAttr = this.bodyPhase.get(packKey);
      if (phaseAttr) (phaseAttr.array as Float32Array)[k] = v.pedal;
      const wheelAttr = this.bodyWheel.get(packKey);
      if (wheelAttr) (wheelAttr.array as Float32Array)[k] = v.wheel;
      // Vehicle Completion: turn-indicator state — blink toward the
      // kerb while pulling over, away while rejoining; otherwise follow
      // the steering angle, or the signed upcoming bend while approaching
      // it. Parked and stopped-straight vehicles stay dark.
      {
        let ind = 0;
        const kerbInd = this.drivingSide === 'left' ? 1 : -1;
        if (v.filterOff < -0.25) ind = -kerbInd; // R105 overtaking
        else if (v.parkState === 1 || v.parkState === 4 || v.stopState !== 0) ind = kerbInd;
        else if (v.parkState === 3) ind = -kerbInd;
        else if (v.parkState === 0) {
          if (Math.abs(v.steer) > 0.06) ind = Math.sign(v.steer);
          else if (v.speed > 0.5) {
            const ut = this.upcomingTurnSigned(v);
            if (Math.abs(ut) > 0.3) ind = Math.sign(ut);
          }
        }
        v.ind = ind;
      }
      // Completion Round 3: kerb-side door opens briefly during the
      // kerb stop (a passenger getting out), then closes before the
      // car rejoins. Timing is hash-derived from the park duration —
      // no RNG draws. Parked street cars (static set) have no door
      // geometry and stay closed.
      {
        let doorTarget = 0;
        if (v.kind === 'car' && v.parkState === 2) {
          const parkedFor = 18 + ((v.slot * 37) % 25) - v.parkT;
          if (parkedFor > 1.5 && parkedFor < 6) doorTarget = 1;
        }
        v.door = approachSpeed(v.door, doorTarget, 2.2, 2.2, dt);
      }
      const animAttr = this.bodyAnim.get(packKey);
      if (animAttr) {
        const arr = animAttr.array as Float32Array;
        if (v.kind === 'bicycle') arr[k * 3] = v.pedalAmp; // ROUND 109 effort/coast amplitude
        // Completion Round 3: door hinge angle (aAnim.x, cars only;
        // negative opens the +x door outward — see applyLimbMotion).
        else if (v.kind === 'car') arr[k * 3] = -v.door * 0.7;
        // Vehicle Round 1: steering angle for the front wheels (aAnim.y).
        arr[k * 3 + 1] = v.steer;
        // Vehicle Completion: indicator (aAnim.z) — side × blink phase
        // (per-vehicle phase offset so traffic doesn't blink in unison).
        arr[k * 3 + 2] = v.ind * (((this.time * 1.5 + (v.slot % 9) * 0.11) % 1) < 0.55 ? 1 : 0);
      }
      if (writeInstanceColor(mesh, k, v.color)) changed[packKey] = true;
      if(trafficVisible&&mesh.visible&&v.fade>.6&&(!player||Math.abs(this.obstaclePosition.y-(player.y??0))<3)){
        this.obstacleDirection.copy(this.dir).transformDirection(this.group.matrixWorld);
        this.obstacles.addCapsule(this.obstaclePosition.x,this.obstaclePosition.z,this.obstacleDirection.x,this.obstacleDirection.z,LENGTH[v.kind]*v.fade*horizontalScale,WIDTH[v.kind]*v.fade*horizontalScale);
      }
      // SMOOTHNESS ROUND: refresh the packed-instance cache (map mode).
      if (!focus && tierFocus && v.shown && v.fade >= 1) {
        const c = v.packedCache ??= new Float32Array(27);
        c.set((mesh.instanceMatrix.array as Float32Array).subarray(k * 16, k * 16 + 16), 0);
        c[16] = v.pedal; c[17] = v.wheel;
        const animAttr = this.bodyAnim.get(packKey);
        if (animAttr) c.set((animAttr.array as Float32Array).subarray(k * 3, k * 3 + 3), 18);
        c[21] = this.pos.x; c[22] = this.pos.y; c[23] = this.pos.z;
        c[24] = this.dir.x; c[25] = this.dir.y; c[26] = this.dir.z;
      }
      if (showLights) {
        const l = LENGTH[v.kind];
        const fx = this.dir.x * (l / 2 + 0.05);
        const fz = this.dir.z * (l / 2 + 0.05);
        const w = v.kind === 'moto' || v.kind === 'bicycle' ? 0.25 : v.kind === 'tempu' ? 1.1 : 1.6;
        const hy = v.kind === 'bus' || v.kind === 'truck' ? 0.9 : 0.6;
        t.scale.set(w, 0.22, 1);
        t.position.set(this.pos.x + fx, this.pos.y + hy, this.pos.z + fz);
        t.updateMatrix();
        this.lights.setMatrixAt(lit * 3, t.matrix);
        // Taillight: same quad yawed 180° so its front faces backwards.
        t.rotation.y += Math.PI;
        t.position.set(this.pos.x - fx, this.pos.y + hy, this.pos.z - fz);
        t.updateMatrix();
        this.lights.setMatrixAt(lit * 3 + 1, t.matrix);
        // Animation Round 2: brake lights brighten under braking (the
        // yield emergency stop reads instantly, eased braking glows).
        // Realism Round 11: white reverse lamp while the car is in
        // reverse gear (parkState 4 reverse-in), and the brake hold
        // keeps the lamps bright while the car waits in traffic.
        // ROUND 129: head/tail quads scale with the lamp level so
        // dusk and rainy-day lamps glow under full night; brake
        // and reverse stay full-bright (they read by day too).
        const lampDim = 0.25 + 0.75 * this.lampLevel;
        this.lights.setColorAt(lit * 3, this.tmpColor.setRGB(3.2, 2.9, 2.2).multiplyScalar(lampDim));
        const tail = taillightFor(v.speed, v.accel, v.brakeHold, v.parkState);
        if (tail === 'reverse') this.tmpColor.setRGB(2.6, 2.6, 2.3);
        else if (tail === 'brake') this.tmpColor.setRGB(6, 0.35, 0.25);
        else this.tmpColor.setRGB(3, 0.15, 0.1).multiplyScalar(lampDim);
        this.lights.setColorAt(lit * 3 + 1, this.tmpColor);
        // Vehicle Completion: headlight beam pool — a flat additive quad
        // on the road ahead (gradient in the shader, intensity from the
        // instance colour × night × fade). Bicycles get no beam.
        const beamLen = v.kind === 'bus' || v.kind === 'truck' ? 11 : v.kind === 'moto' || v.kind === 'tempu' ? 6.5 : 8.5;
        const beamW = v.kind === 'moto' ? 1.1 : v.kind === 'tempu' ? 1.7 : 2.6;
        t.rotation.set(-Math.PI / 2, v.yaw, 0);
        t.scale.set(beamW, beamLen, 1);
        t.position.set(this.pos.x + this.dir.x * (l / 2 + beamLen / 2 - 0.4), this.pos.y + 0.07, this.pos.z + this.dir.z * (l / 2 + beamLen / 2 - 0.4));
        t.updateMatrix();
        this.lights.setMatrixAt(lit * 3 + 2, t.matrix);
        if (v.kind === 'bicycle') this.tmpColor.setRGB(0, 0, 0);
        else this.tmpColor.setRGB(0.30, 0.28, 0.23).multiplyScalar(this.beamLevel * v.fade); // ROUND 129 faint wet sheen by day
        this.lights.setColorAt(lit * 3 + 2, this.tmpColor);
        if (!focus && tierFocus && v.shown && v.fade >= 1) {
          const lc = v.lightCache ??= new Float32Array(57);
          lc.set((this.lights.instanceMatrix.array as Float32Array).subarray(lit * 48, lit * 48 + 48), 0);
          if (this.lights.instanceColor) lc.set((this.lights.instanceColor.array as Float32Array).subarray(lit * 9, lit * 9 + 9), 48);
        }
        lit++;
      }
    }
    for (const [key, m] of this.bodies) {
      const packed = written[key] ?? 0;
      m.count = packed;
      markPackedUpdate(m.instanceMatrix, packed * 16);
      if (changed[key] && m.instanceColor) markPackedUpdate(m.instanceColor, packed * 3);
      const phaseAttr = this.bodyPhase.get(key);
      if (phaseAttr) markPackedUpdate(phaseAttr, packed);
      const wheelAttr = this.bodyWheel.get(key);
      if (wheelAttr) markPackedUpdate(wheelAttr, packed);
      const animAttr = this.bodyAnim.get(key);
      if (animAttr) markPackedUpdate(animAttr, packed * 3);
    }
    if (showLights) {
      this.lights.count = lit * 3;
      markPackedUpdate(this.lights.instanceMatrix, lit * 3 * 16);
      if (this.lights.instanceColor) markPackedUpdate(this.lights.instanceColor, lit * 3 * 3);
    }
    this.updateWalkers(
      dt,
      focus ? this.group.worldToLocal(this.localFocus.copy(focus)) : undefined,
      tierFocus ? this.group.worldToLocal(this.tierLocalFocus.copy(tierFocus)) : undefined,
      tierFarR,
      tierQuarterR,
      player?.speed ?? 0,
      camPos ? this.group.worldToLocal(this.localCam.copy(camPos)) : undefined,
      player,
    );
    this.pathAllLive = false;
    this.updateTrains(dt);
  }

  private updateWalkers(frameDt: number, focus?: THREE.Vector3, tierFocus?: THREE.Vector3, tierFarR = 160, tierQuarterR = 340, playerSpeed = 0, camLocal?: THREE.Vector3, player?: TrafficPlayer) {
    if (!this.walkers.length) return;
    const t = this.tmp;
    const active = this.walk * (1 - this.night * 0.6);
    const counts = this.walkerCounts;
    const dirty = this.walkerDirty;
    // CROWD CLOSE-UP: only in ground modes (a player focus); in map view
    // nobody is considered, so endFrame releases every rigged body.
    const closeUp = this.closeUp;
    closeUp?.beginFrame();
    counts.length = this.walkers.length; counts.fill(0);
    dirty.length = this.walkers.length; dirty.fill(false);
    // SMOOTHNESS ROUND: walker integration tier from last frame's focus
    // distance. Beyond the draw radius (player focus) quarter rate;
    // in map mode half/quarter rate beyond the view-centre radii.
    // Crossing walkers always integrate full-rate (junction safety).
    // Drawn walkers still pack a matrix every frame below — only the
    // behaviour/integration is tiered, so nobody flickers.
    const walkR0 = 140 * (this.cullR / 220);
    const tierOf = (w: Walker): 1 | 2 | 4 => {
      if (w.cross !== 0 || w.distSq === undefined || (!focus && !tierFocus)) return 1;
      const dist = Math.sqrt(w.distSq);
      return focus ? (dist > walkR0 ? 4 : 1) : tierForDistance(dist, tierFarR, tierQuarterR);
    };
    const integrates = (w: Walker, wi: number) => ((this.frame + wi) % tierOf(w)) === 0;
    // Animation Round 3: neighbours grouped per path (sorted by d) so
    // avoidance stays O(n log n) at district densities. SMOOTHNESS:
    // only full-rate or integrating walkers are grouped — a near
    // walker's neighbours are near (full-rate) too.
    const byPath = this.walkerByPath;
    for (const arr of byPath.values()) arr.length = 0;
    for (let wi = 0; wi < this.people.length; wi++) {
      const w = this.people[wi];
      if (w.threshold >= active) continue;
      if (tierOf(w) !== 1 && !integrates(w, wi)) continue;
      const arr = byPath.get(w.path) ?? [];
      arr.push(w);
      byPath.set(w.path, arr);
    }
    for (const arr of byPath.values()) if (arr.length > 1) arr.sort((a, b) => a.d - b.d);
    for (let wi = 0; wi < this.people.length; wi++) {
      const w = this.people[wi];
      if (w.threshold >= active) continue;
      const p = this.paths[w.path];
      w.pendingDt = (w.pendingDt ?? 0) + frameDt;
      const integrate = integrates(w, wi);
      const dt = integrate ? w.pendingDt : frameDt;
      if (integrate) w.pendingDt = 0;
      // Animation Round 1: eased pace, distance-tied walk phase (feet plant
      // instead of skating), and a slow-down into the turn at path ends.
      if (w.curSpeed < 0) w.curSpeed = w.speed;
      // Animation Round 3: believable street behaviour — kerb waits and
      // junction crossings, mutual avoidance, pairs at matched pace, and
      // brief idle pauses. All choices are spawn-index hashes (no RNG
      // draws), so the simulation stays deterministic.
      if (integrate) {
      let target = w.speed * this.weatherPace;
      // OVERHAUL PHASE 5 (§17): schedule life — dwell at the
      // destination, step inside buildings (hidden, then exit and
      // head to the next activity), wait at bus stops, and react to
      // a fast player vehicle nearby. All O(1) per integrating
      // walker; far walkers tier exactly as before.
      if (w.aboard >= 0 || (w.ownerVehicle >= 0 && w.npcState === 'driving')) {
        // Riding a bus/tempu or driving their own vehicle: hidden
        // inside it, the vehicle model carries the person.
        target = 0;
        w.curSpeed = 0;
      } else {
        if (w.reactT > 0) w.reactT = Math.max(0, w.reactT - dt);
        if (w.watchT > 0) w.watchT = Math.max(0, w.watchT - dt);
        if (w.ownerVehicle >= 0) w.awayT += dt;
        if (w.fallT > 0) w.fallT = Math.max(0, w.fallT - dt);
        if (w.fleeT > 0) w.fleeT = Math.max(0, w.fleeT - dt);
        if (focus && playerSpeed >= 4 && !Number.isNaN(w.wx)) {
          const local = this.group.worldToLocal(this.scratchWorld.set(w.wx, 0, w.wz));
          const pd = Math.hypot(focus.x - local.x, focus.z - local.z);
          if (vehicleReaction(pd, playerSpeed) === 'stepBack') w.reactT = Math.max(w.reactT, 1.2);
          else if (vehicleReaction(pd, playerSpeed) === 'look') w.reactT = Math.max(w.reactT, 0.7);
          // Phase 6: a vehicle brushing past knocks the walker
          // down safely — they get up unhurt a moment later.
          if (pd < 1.7 && playerSpeed >= 5 && w.fallT <= 0 && w.aboard < 0) w.fallT = 1.8;
        }
        if (w.fallT > 0) {
          target = 0;
        } else if (w.doorT > 0) {
          // ROUND 82: door-use pause — stand at the threshold
          // while the shared door swings, then step through.
          w.doorT -= dt;
          target = 0;
        } else if (w.insideT > 0) {
          // Shelter hold: stay inside until the storm passes.
          if (!(w.sheltered && this.stormNow > 0.35)) w.insideT -= dt;
          target = 0;
          if (w.insideT <= 0) { w.doorT = 1.0; this.finishVisit(w, wi); }
        } else if (w.dwellT > 0) {
          w.dwellT -= dt;
          target = 0;
          if (w.dwellT <= 0) this.finishVisit(w, wi);
        } else if (w.cross === 0 && (w.destName || w.npcState === 'attendingEvent' || w.npcState === 'walkToVehicle') && !Number.isNaN(w.wx)) {
          const dx = w.destX - w.wx, dz = w.destZ - w.wz;
          const arriveR = w.npcState === 'walkToVehicle' ? 36
            : w.activity === 'waitBus' ? 900 : 225; // queue at the stop
          if (dx * dx + dz * dz < arriveR) {
            if (w.npcState === 'walkToVehicle' && w.ownerVehicle >= 0) {
              this.ownerBoard(w.ownerVehicle, this.vehicles[w.ownerVehicle]);
              target = 0;
            } else if (w.npcState === 'attendingEvent') {
              w.dwellT = 60;
              w.greetT = Math.max(w.greetT, 2.4);
              target = 0;
            } else {
            // Arrived at the real place. Indoor activities step
            // inside (unless the player is right there watching the
            // door); outdoor ones dwell visibly — park sitting/
            // socializing, temple visit, bus-stop waiting.
            const plan = activityFor(NEPALI_CAST[w.archetype].id, this.lastHour, wi + 1, w.visit);
            // ROUND 82: indoor-ness from the job day plan (teacher/
            // student/shopkeeper go inside), not the legacy table.
            const segIndoors = planAt(dayPlanFor(NEPALI_CAST[w.archetype].id, wi + 1), this.lastHour).indoors;
            const dwell = Math.min(90, Math.max(18, plan.dwellSeconds * 0.35));
            const playerNear = focus !== undefined
              && Math.hypot(focus.x - w.wx, focus.z - w.wz) < 30;
            if (w.sheltered || (w.activity !== 'waitBus' && (plan.indoors || segIndoors) && !playerNear)) {
              w.insideT = dwell;
              w.doorT = 1.2;
              if (w.ownerVehicle >= 0) w.npcState = 'indoors';
            } else w.dwellT = w.activity === 'waitBus' ? 120 : dwell;
            target = 0;
            }
          }
        } else if (w.activity === 'waitBus' && !w.destName && w.dwellT <= 0) {
          // No mapped bus place in the data: wait at the kerb here;
          // a bus/tempu stopping nearby can still pick them up.
          w.dwellT = 120;
          target = 0;
        }
        // ROUND 82 navigation: head along the footpath toward the
        // real destination instead of the random spawn direction
        // (junction choice already prefers the destination side).
        // Pairs keep their shared direction; near the destination
        // the arrival/dwell logic owns the walker.
        if (w.cross === 0 && w.mate < 0 && w.dwellT <= 0 && w.insideT <= 0
          && (w.destName || w.npcState === 'attendingEvent' || w.npcState === 'walkToVehicle')
          && !Number.isNaN(w.wx) && !Number.isNaN(w.destX)) {
          const dx = w.destX - w.wx, dz = w.destZ - w.wz;
          if (dx * dx + dz * dz > 400) {
            pointAt(p, w.d, 0, this.pos, this.dir);
            const dot = dx * this.dir.x + dz * this.dir.z;
            if (Math.abs(dot) > 10) w.dir = (dot >= 0 ? 1 : -1) as 1 | -1;
          }
        }
        if (w.reactT > 0 && w.cross === 0) target = Math.min(target, 0.15);
        // ROUND 82: gather/watch at a safe distance after fleeing
        // or during a police chase — stand, do not walk through.
        if (w.watchT > 0 && w.fleeT <= 0 && w.cross === 0) target = 0;
        // ROUND 82: stuck recovery — blocked far longer than a
        // passing pedestrian explains: repath (turn around), or
        // relocate only far out of view. Never a visible pop.
        if (target > 0.4 && w.curSpeed < 0.08 && w.cross === 0 && w.dwellT <= 0 && w.insideT <= 0) {
          w.stuckT += dt;
          if (w.stuckT > 8) {
            const pd = focus && !Number.isNaN(w.wx) ? Math.hypot(focus.x - w.wx, focus.z - w.wz) : Infinity;
            const action = stuckDecision({ stuckSeconds: w.stuckT, distToPlayerM: pd, visible: pd < 80 });
            if (action === 'teleportOutOfView') {
              w.d = Math.min(Math.max(w.d + w.dir * 6, 0.5), Math.max(0.5, p.length - 0.5));
            } else {
              w.dir = (w.dir * -1) as 1 | -1;
            }
            w.stuckT = 0;
          }
        } else w.stuckT = Math.max(0, w.stuckT - dt * 2);
      }
      if (w.fleeT > 0 && w.fallT <= 0 && w.cross === 0 && w.aboard < 0) target = Math.max(target, w.speed * 2.3);
      if (w.cross === 1) {
        // Waiting at the kerb: stand, look both ways (head scan below),
        // step out when no vehicle is bearing down on the junction — or
        // after a patient timeout (vehicles yield to crossings too).
        target = 0;
        w.crossT -= dt;
        w.waitTotal += dt;
        if (w.crossT <= 0) {
          if (!this.trafficApproaching(w.path, w.dir, 16) || w.waitTotal > 5) w.cross = 2;
          else w.crossT = 0.4;
        }
      } else if (w.cross === 2) {
        // Crossing: walk laterally to the opposite footpath.
        // ROUND 142: hurry (eased, never a snap) when traffic bears
        // down on the junction; exactly the old pace when clear.
        const paceTarget = crossingPaceFor(
          this.nearestApproachingDist(w.path, w.dir), w.threshold);
        w.crossPace = approachSpeed(w.crossPace ?? CROSSING_BASE_PACE,
          paceTarget, 1.1, 0.7, dt);
        const remain = w.crossTo - (w.lateral + w.latOff);
        const move = Math.sign(remain) * Math.min(Math.abs(remain), w.crossPace * dt);
        w.latOff += move;
        // Peak Detailing Round: stride length follows body height, so
        // tall walkers take longer steps instead of skating at the
        // same cadence (phase is visual-only; positions untouched).
        w.phase += walkPhaseFor(Math.abs(move) / w.hScale);
        target = w.crossPace;
        if (Math.abs(remain) <= 0.02) this.finishCrossing(w);
      } else {
        // Brief idle pauses (generic standing — no invented activities).
        if (w.greetT > 0) { w.greetT -= dt; target = 0; }
        else if (w.pauseT > 0) {
          target = 0;
          w.pauseT -= dt;
        } else {
          const interval = 45 + ((((wi + 1) * 2654435761 + w.pauseCount * 40503) >>> 9) % 50);
          if (w.sincePause > interval) {
            w.pauseT = 2 + ((((wi + 1) * 2246822519 + w.pauseCount * 668265263) >>> 10) % 36) / 10;
            w.sincePause = 0;
            w.pauseCount++;
          }
        }
        // Pairs walk at matched pace.
        const mate = w.mate >= 0 ? this.people[w.mate] : null;
        const mateNear = mate && mate.path === w.path && mate.dir === w.dir && mate.cross === 0;
        if (mateNear) target = Math.min(target, Math.max(0, mate.curSpeed));
        // Mutual avoidance: sidestep around anyone within 2.5 m ahead
        // whose line overlaps ours (step right when head-on), and don't
        // walk into someone slower directly ahead.
        let latTarget = 0;
        const effLat = w.lateral + w.latOff;
        for (const o of byPath.get(w.path) ?? []) {
          if (o === w || o.cross !== 0) continue;
          const ahead = (o.d - w.d) * w.dir;
          if (ahead <= 0 || ahead > 2.5) continue;
          const dLat = (o.lateral + o.latOff) - effLat;
          if (Math.abs(dLat) >= 0.85) continue;
          latTarget = Math.abs(dLat) > 0.12 ? -Math.sign(dLat) * 0.55 : -w.dir * 0.55;
          if (o.dir === w.dir && ahead < 1.0 && Math.abs(dLat) < 0.6) target = Math.min(target, Math.max(0.2, o.curSpeed));
        }
        // Side-by-side with the companion when nothing needs avoiding.
        if (mateNear && latTarget === 0) latTarget = (mate.lateral + mate.latOff + w.mateSide * 0.75) - w.lateral;
        // OVERHAUL PHASE 2: step aside for the player (focus, local
        // coords) instead of walking through them; ease off close in.
        if (focus && !Number.isNaN(w.wx) && !Number.isNaN(w.yaw)) {
          const local = this.group.worldToLocal(this.scratchWorld.set(w.wx, 0, w.wz));
          const heading = { x: Math.sin(w.yaw), z: Math.cos(w.yaw) };
          const off = playerAvoidOffset({ x: local.x, z: local.z }, heading, { x: focus.x, z: focus.z });
          if (off !== 0) {
            latTarget = off * w.dir;
            const ahead = (focus.x - local.x) * heading.x + (focus.z - local.z) * heading.z;
            if (ahead < 1.1) target = Math.min(target, Math.max(0.15, ahead / 1.1) * w.speed);
          }
        }
        // Phase 5: step back from the kerb when reacting to a horn
        // or a fast vehicle (away from the carriageway).
        if (w.reactT > 0 && p.road.cls !== 'path') {
          latTarget = (Math.sign(w.lateral) || 1) * 0.65;
        }
        w.latOff = approachSpeed(w.latOff, latTarget, 1.6, 1.6, dt);
        // Stay on the footpath: never sidestep into the carriageway.
        if (p.road.cls !== 'path') {
          const minLat = p.road.width / 2 + 0.25;
          const side = Math.sign(w.lateral) || 1;
          const eff = w.lateral + w.latOff;
          if (Math.sign(eff) !== side || Math.abs(eff) < minLat) w.latOff = side * minLat - w.lateral;
        }
      }
      w.curSpeed = approachSpeed(w.curSpeed, target, 1.4, 2.2, dt);
      if (w.cross !== 2) {
        const step = w.curSpeed * dt;
        w.d += step * w.dir;
        w.phase += walkPhaseFor(step / w.hScale); // stride ∝ height (Peak Detailing)
        if (w.cross === 0) w.sincePause += step;
      }
      if (w.cross === 0 && (w.d > p.length || w.d < 0)) {
        w.d = Math.min(Math.max(w.d, 0), p.length);
        if (p.road.cls === 'path') {
          // Footpath end: continue onto a connected walkable path, else turn back.
          if (!this.continueOnPath(w)) {
            w.dir = w.dir > 0 ? -1 : 1;
            w.curSpeed *= 0.25;
          }
        } else {
          // Road junction: pause at the kerb, then cross to the other side.
          w.cross = 1;
          w.crossT = 0.6 + ((((wi + 1) * 3266489917 + w.crossings * 668265263) >>> 10) % 10) / 11;
          w.waitTotal = 0;
          w.crossFrom = w.lateral + w.latOff;
          w.crossTo = -w.crossFrom;
          w.crossKey = this.pathEndKey[w.path][w.dir > 0 ? 1 : 0];
          w.curSpeed *= 0.25;
        }
      }
      }
      // Phase 5: riding inside a bus/tempu or inside a building —
      // not drawn, not collidable, not greetable until they emerge.
      if (w.aboard >= 0 || (w.insideT > 0 && w.doorT <= 0)
        || (w.ownerVehicle >= 0 && w.npcState === 'driving')) continue;
      // SMOOTHNESS ROUND: tiered map-mode frame — repack cached instance.
      if (!integrate && !focus && tierFocus && w.packedCache) {
        // ROUND 100: cache[21] is the packed mesh index (near/far).
        const mi = w.packedCache.length > 21 ? w.packedCache[21] : w.skin * 2 + (w.bag ? 1 : 0);
      const mesh = this.walkers[mi];
        if (mesh) {
          const k = counts[mi]++;
          const c = w.packedCache;
          (mesh.instanceMatrix.array as Float32Array).set(c.subarray(0, 16), k * 16);
          const phaseAttr = this.walkerPhase[mi];
          if (phaseAttr) (phaseAttr.array as Float32Array)[k] = c[16];
          const animAttr = this.walkerAnim[mi];
          if (animAttr) (animAttr.array as Float32Array).set(c.subarray(17, 20), k * 3);
          const castAttr = this.walkerCast[mi];
          if (castAttr) (castAttr.array as Float32Array)[k] = c[20];
          if (writeInstanceColor(mesh, k, w.color)) dirty[mi] = true;
          continue;
        }
      }
      pointAt(p, w.d, w.lateral + w.latOff, this.pos, this.dir);
      // Completion Round 3: walker draw radius scales with the vehicle
      // cull radius (140 m at noon density, ~102 m at peak).
      const walkR = 140 * (this.cullR / 220);
      // Realism Completion (LOD smoothing): walkers shrink out over
      // the last 12 m inside their draw radius instead of popping.
      let walkFade = 1;
      if (focus) {
        const wdSq = this.pos.distanceToSquared(focus);
        w.distSq = wdSq;
        if (wdSq > walkR * walkR) continue;
        walkFade = THREE.MathUtils.clamp((walkR - Math.sqrt(wdSq)) / 12, 0, 1);
        if (walkFade <= 0) continue;
      } else if (tierFocus) {
        w.distSq = this.pos.distanceToSquared(tierFocus);
      } else w.distSq = undefined;
      // ROUND 100 walker far LOD by true camera distance (local
      // space, like focus); without a camera, ground focus distance.
      const camDist = camLocal ? this.pos.distanceTo(camLocal)
        : w.distSq !== undefined ? Math.sqrt(w.distSq) : 0;
      const mi = w.skin * 2 + (w.bag ? 1 : 0) + (walkerLodFar(camDist) ? 4 : 0);
      // Main-side: nearby visible pedestrians join the same spatial
      // index as traffic, so ride physics resolves person impacts
      // without scanning the full crowd every substep.
      if (player && walkFade > 0.02 && active > 0.02) {
        this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
        const dx = this.obstaclePosition.x - player.x, dz = this.obstaclePosition.z - player.z;
        if (dx * dx + dz * dz < 24 * 24 && Math.abs(this.obstaclePosition.y - (player.y ?? 0)) < 2.5) {
          this.obstacleDirection.copy(this.dir).multiplyScalar(w.dir).transformDirection(this.group.matrixWorld);
          this.obstacles.addCapsule(this.obstaclePosition.x, this.obstaclePosition.z, this.obstacleDirection.x, this.obstacleDirection.z, .55, .5);
        }
      }
      const mesh = this.walkers[mi];
      if (!mesh) continue;
      const k = counts[mi]++;
      let targetYaw: number;
      if (w.cross === 2) {
        // Face across the road (lateral axis of the path direction).
        const sgn = Math.sign(w.crossTo - w.crossFrom) || 1;
        targetYaw = Math.atan2(-this.dir.z * sgn, this.dir.x * sgn);
      } else {
        if (w.dir < 0) this.dir.negate();
        targetYaw = Math.atan2(this.dir.x, this.dir.z);
      }
      w.yaw = Number.isNaN(w.yaw) ? targetYaw : turnToward(w.yaw, targetYaw, 3.2, dt);
      // Animation Round 2: the head leads the body into turns (damped), and
      // the gait scales the shader stride so slowing into a turn shortens
      // steps instead of skating at full swing. Animation Round 3: at the
      // kerb the head scans both ways instead.
      let headTarget = w.cross === 1 ? (w.crossT > 0.35 ? 0.55 : -0.55) : headYawFor(w.yaw, targetYaw);
      if (w.cross === 2) {
        // ROUND 142: while hurrying, glance toward the approaching
        // lane (traffic travels w.dir along the path, so it comes
        // from the opposite bearing); calm crossings look ahead.
        const glance = crossingGlanceFor(w.crossPace ?? CROSSING_BASE_PACE);
        if (glance > 0) {
          const lookYaw = Math.atan2(-this.dir.x * w.dir, -this.dir.z * w.dir);
          headTarget = Math.sign(angleDelta(w.yaw, lookYaw)) * glance;
        }
      }
      // OVERHAUL PHASE 2: notice the player — look toward them when
      // close (focus is the player in ground modes, local coords).
      if (focus && w.cross === 0) {
        const dx = focus.x - this.pos.x, dz = focus.z - this.pos.z;
        const pd = Math.hypot(dx, dz);
        if (pd < 6.5 && pd > 0.01) {
          const rel = angleDelta(w.yaw, Math.atan2(dx, dz));
          const fade = Math.min(1, Math.max(0, (6.5 - pd) / 3));
          headTarget = Math.max(-0.75, Math.min(0.75, rel)) * fade;
        }
      }
      w.headYaw = THREE.MathUtils.damp(w.headYaw, headTarget, 6, dt);
      // Last packed world position for greeting/collision queries.
      this.scratchWorld.copy(this.pos).applyMatrix4(this.group.matrixWorld);
      w.wx = this.scratchWorld.x; w.wz = this.scratchWorld.z;
      if (closeUp && focus) {
        closeUp.consider(wi, camDist, w.archetype);
        // Falling and rotor-wash pushes stay on the instance (they move the
        // drawn figure off the path position the rigged body would use).
        if (closeUp.wants(wi) && walkFade >= 1 && w.fallT <= 0 && !this.rotorWash) {
          closeUp.place(wi, this.pos, w.yaw, w.curSpeed, w.headYaw, w.hScale, w.color, frameDt);
          counts[mi]--; // the slot taken above is reused by the next walker
          continue;
        }
      }
      const gait = Math.min(1, w.curSpeed / 1.2);
      t.position.copy(this.pos);
      t.position.y += Math.abs(Math.sin(w.phase)) * 0.035 * gait;
      // PEOPLE REALISM ROUND: standing people shift their weight (slow
      // lateral sway + roll, faded out as gait rises) instead of
      // freezing mid-pose at crossings and pauses; walking gains a
      // slight whole-body yaw wobble at step frequency. Visual only —
      // the path position and all behaviour are untouched.
      const idleAmt = 1 - gait;
      const swayPh = this.time * 0.45 + w.phase * 3.1;
      const sway = Math.sin(swayPh) * 0.02 * idleAmt;
      t.position.x += Math.cos(w.yaw) * sway;
      t.position.z -= Math.sin(w.yaw) * sway;
      // Phase 7 rotor wash: step back out of the downwash.
      if (this.rotorWash) {
        const dx = this.pos.x - this.rotorWash.x, dz = this.pos.z - this.rotorWash.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.01 && d < this.rotorWash.radius) {
          const push = (1 - d / this.rotorWash.radius) * this.rotorWash.strength * 1.6;
          t.position.x += dx / d * push;
          t.position.z += dz / d * push;
        }
      }
      const fallAmt = w.fallT > 0
        ? (w.fallT > 1.4 ? (1.8 - w.fallT) / 0.4 : w.fallT < 0.5 ? w.fallT / 0.5 : 1)
        : 0;
      t.rotation.set(
        // ROUND 125: hunch forward against the rain (never
        // while fallen); pace-up already existed, posture did not.
        0.045 * gait + fallAmt * 1.3
          + rainHunchFor(this.dialogueWeather.rain, w.phase, gait) * (1 - fallAmt),
        w.yaw + Math.sin(w.phase) * 0.04 * gait,
        Math.sin(w.phase) * 0.05 * gait + Math.sin(swayPh) * 0.015 * idleAmt,
      );
      t.scale.set(w.wScale * walkFade, w.hScale * walkFade, w.wScale * walkFade);
      t.updateMatrix();
      mesh.setMatrixAt(k, t.matrix);
      const phaseAttr = this.walkerPhase[mi];
      if (phaseAttr) (phaseAttr.array as Float32Array)[k] = w.phase;
      const animAttr = this.walkerAnim[mi];
      if (animAttr) {
        const a = animAttr.array as Float32Array;
        const legGait = Math.min(1, w.curSpeed / w.speed);
        a[k * 3] = legGait;
        a[k * 3 + 1] = legGait * w.armVar;
        a[k * 3 + 2] = w.headYaw;
      }
      const castAttr = this.walkerCast[mi];
      if (castAttr) (castAttr.array as Float32Array)[k] = w.archetype;
      if (writeInstanceColor(mesh, k, w.color)) dirty[mi] = true;
      if (!focus && tierFocus) {
        const c = w.packedCache ??= new Float32Array(22);
        c.set((mesh.instanceMatrix.array as Float32Array).subarray(k * 16, k * 16 + 16), 0);
        c[16] = w.phase;
        const animAttr = this.walkerAnim[mi];
        if (animAttr) c.set((animAttr.array as Float32Array).subarray(k * 3, k * 3 + 3), 17);
        c[20] = w.archetype;
        c[21] = mi; // ROUND 100 near/far mesh index
      }
    }
    closeUp?.endFrame();
    this.walkers.forEach((mesh, si) => {
      if (!mesh) return;
      mesh.count = counts[si];
      if (dirty[si] && mesh.instanceColor) markPackedUpdate(mesh.instanceColor, counts[si] * 3);
      markPackedUpdate(mesh.instanceMatrix, counts[si] * 16);
      const phaseAttr = this.walkerPhase[si];
      if (phaseAttr) markPackedUpdate(phaseAttr, counts[si]);
      const animAttr = this.walkerAnim[si];
      if (animAttr) markPackedUpdate(animAttr, counts[si] * 3);
      const castAttr = this.walkerCast[si];
      if (castAttr) markPackedUpdate(castAttr, counts[si]);
    });
  }

  /** OVERHAUL PHASE 2: cast mix of the instanced crowd (tests/QC). */
  debugWalkerArchetypes(): string[] { return this.people.map((w) => NEPALI_CAST[w.archetype].id); }

  /** Player body collision against instanced pedestrians. */
  walkerBlocksCircle(x: number, z: number, radius: number): boolean {
    for (const w of this.people) {
      if (Number.isNaN(w.wx) || w.aboard >= 0 || w.insideT > 0 || (w.ownerVehicle >= 0 && w.npcState === 'driving')) continue;
      if (circlesCollide(x, z, radius, w.wx, w.wz, 0.32)) return true;
    }
    return false;
  }

  /** Nearest instanced pedestrian inside talking range. */
  nearestWalkerTalk(player: { x: number; z: number }): { archetype: (typeof NEPALI_CAST)[number]; distance: number; prompt: string } | null {
    let best: Walker | null = null;
    let bestD = Infinity;
    for (const w of this.people) {
      if (Number.isNaN(w.wx) || w.aboard >= 0 || w.insideT > 0 || (w.ownerVehicle >= 0 && w.npcState === 'driving')) continue;
      const d = Math.hypot(w.wx - player.x, w.wz - player.z);
      if (d < bestD) { best = w; bestD = d; }
    }
    if (!best) return null;
    const arch = NEPALI_CAST[best.archetype];
    const prompt = talkPrompt(arch, bestD);
    return prompt ? { archetype: arch, distance: bestD, prompt } : null;
  }

  /** Greet the nearest instanced pedestrian: they pause, look at
   * the player, and answer with a varied line + real place hint. */
  interactWalker(player: { x: number; z: number }, places: readonly PlaceHint[] = []): string | null {
    let best: Walker | null = null;
    let bestD = Infinity;
    for (const w of this.people) {
      if (Number.isNaN(w.wx) || w.aboard >= 0 || w.insideT > 0 || (w.ownerVehicle >= 0 && w.npcState === 'driving')) continue;
      const d = Math.hypot(w.wx - player.x, w.wz - player.z);
      if (d < bestD) { best = w; bestD = d; }
    }
    if (!best || bestD > TALK_RANGE) return null;
    // Stage 7: gesture window = round-66 GREET_DURATION (2.4 s),
    // same frame as the line; context-aware composition with
    // returning memory and their real destination/errand talk.
    best.greetT = 2.4;
    best.pauseT = Math.max(best.pauseT, 1.8);
    const composed = contextualGreeting({
      archetype: NEPALI_CAST[best.archetype].id,
      hour: this.lastHour,
      rain: this.dialogueWeather.rain,
      fog: this.dialogueWeather.fog,
      wind: this.dialogueWeather.wind,
      activity: best.activity,
      destinationName: best.destName,
      memory: { count: best.greetCount, lastAt: best.lastGreetAt },
      now: this.time,
      seed: best.phase * 1000 + best.greetCount * 31,
    });
    // Direction hint only when they did not already name their
    // destination — one place per line keeps it readable.
    const hint = best.destName ? null : placeHintFor({ x: best.wx, z: best.wz }, places);
    const line = hint ? `${composed} ${hint}` : composed;
    best.greetCount++;
    best.lastGreetAt = this.time;
    return line;
  }

  /** Animation Round 3: is a visible vehicle bearing down on the path end
   *  a waiting walker is about to cross at (or just entering it)? */
  /** ROUND 142: metres to the nearest vehicle bearing down on the
   * junction end a walker is crossing at (same rule as
   * trafficApproaching: same-direction traffic approaching the end,
   * opposite-direction traffic just entering from it); Infinity
   * when the road is clear. Only crossing walkers pay the scan. */
  private nearestApproachingDist(path: number, dir: 1 | -1): number {
    const p = this.paths[path];
    let best = Infinity;
    for (const v of this.vehicles) {
      if (v.path !== path || v.fade < 0.3 || v.speed <= 0.4) continue;
      const toEnd = dir > 0 ? p.length - v.d : v.d;
      if (v.dir === dir ? toEnd < best : toEnd < 6 && toEnd < best) best = toEnd;
    }
    return best;
  }

  private trafficApproaching(path: number, dir: 1 | -1, dist: number): boolean {
    const p = this.paths[path];
    for (const v of this.vehicles) {
      if (v.path !== path || v.fade < 0.3 || v.speed <= 0.4) continue;
      const toEnd = dir > 0 ? p.length - v.d : v.d;
      if (v.dir === dir ? toEnd < dist : toEnd < 6) return true;
    }
    return false;
  }

  /** Animation Round 3: put a walker onto a connected walkable path at a
   *  junction, keeping them on the same physical side (lateral derived
   *  from their actual position, clamped to that path's footpath band). */
  private enterPath(w: Walker, c: { path: number; atStart: boolean }, jx: number, jz: number, px: number, pz: number) {
    const np = this.paths[c.path];
    const nxt = c.atStart ? np.pts[1] : np.pts[np.pts.length - 2];
    let ux = nxt[0] - jx, uz = nxt[1] - jz;
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul; uz /= ul;
    let lat = (px - jx) * -uz + (pz - jz) * ux;
    const isPath = np.road.cls === 'path';
    const minLat = isPath ? 0 : np.road.width / 2 + 0.5;
    const maxLat = isPath ? 0.6 : np.road.width / 2 + 2;
    if (Math.abs(lat) < minLat) lat = (lat < 0 ? -1 : 1) * (minLat + 0.2);
    w.path = c.path;
    w.dir = c.atStart ? 1 : -1;
    w.d = c.atStart ? 0.01 : np.length - 0.01;
    w.lateral = THREE.MathUtils.clamp(lat, -maxLat, maxLat);
    w.latOff = 0;
  }

  /** OVERHAUL PHASE 5 (§17): at a junction, prefer the connected
   *  footpath whose far end leads toward the walker's real-place
   *  destination (greedy wayfinding on the existing path graph).
   *  Null when they have no destination — hash choice as before. */
  private lifeConnection(w: Walker, conns: { path: number; atStart: boolean }[]) {
    if (!w.destName || Number.isNaN(w.destX)) return null;
    let best: { path: number; atStart: boolean } | null = null;
    let bestD = Infinity;
    for (const c of conns) {
      const np = this.paths[c.path];
      const far = c.atStart ? np.pts[np.pts.length - 1] : np.pts[0];
      const d = Math.hypot(far[0] - w.destX, far[1] - w.destZ);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  /** Animation Round 3: a crossing finished — continue onto a connected
   *  walkable path (~2/3 of the time, hash-chosen) or walk back along the
   *  same road on the opposite footpath. */
  private finishCrossing(w: Walker) {
    w.cross = 0;
    w.crossings++;
    w.latOff = 0;
    const p = this.paths[w.path];
    const endPt = w.dir > 0 ? p.pts[p.pts.length - 1] : p.pts[0];
    pointAt(p, w.d, w.crossTo, this.pos, this.dir);
    const px = this.pos.x, pz = this.pos.z;
    const conns = (this.walkEnds.get(endKey(endPt)) ?? []).filter((c) => c.path !== w.path);
    const goOn = conns.length > 0 && ((((w.crossings * 2654435761) + w.path * 40503) >>> 9) % 3) !== 0;
    if (goOn) {
      const c = this.lifeConnection(w, conns)
        ?? conns[(((w.crossings * 2246822519) + w.path * 668265263) >>> 10) % conns.length];
      this.enterPath(w, c, endPt[0], endPt[1], px, pz);
    } else {
      w.lateral = w.crossTo;
      w.dir = w.dir > 0 ? -1 : 1;
      w.d = Math.min(Math.max(w.d, 0.01), p.length - 0.01);
    }
    w.curSpeed = Math.min(w.curSpeed, 0.6);
  }

  /** Animation Round 3: at a footpath end, continue onto a connected
   *  walkable path if one exists (hash-chosen); false = turn back. */
  private continueOnPath(w: Walker): boolean {
    const p = this.paths[w.path];
    const endPt = w.dir > 0 ? p.pts[p.pts.length - 1] : p.pts[0];
    const conns = (this.walkEnds.get(endKey(endPt)) ?? []).filter((c) => c.path !== w.path);
    if (!conns.length) return false;
    pointAt(p, w.d, w.lateral + w.latOff, this.pos, this.dir);
    const px = this.pos.x, pz = this.pos.z;
    const c = this.lifeConnection(w, conns)
      ?? conns[(((w.crossings * 2246822519) + w.path * 668265263 + w.pauseCount * 40503) >>> 10) % conns.length];
    w.crossings++;
    this.enterPath(w, c, endPt[0], endPt[1], px, pz);
    w.curSpeed *= 0.6;
    return true;
  }

  /** Animation Round 2: sharpest upcoming turn (radians, absolute) within
   *  braking lookahead of the vehicle's travel — polyline vertices ahead,
   *  plus a gentle junction slowdown near path ends. */
  private upcomingTurn(v: Vehicle, p: RoadPath): number {
    const look = Math.min(25, Math.max(6, v.speed * 1.4));
    let worst = 0;
    for (const t of this.turns[v.path]) {
      const ahead = (t.d - v.d) * v.dir;
      if (ahead > 0 && ahead < look) worst = Math.max(worst, Math.abs(t.ang));
    }
    const toEnd = v.dir > 0 ? p.length - v.d : v.d;
    if (toEnd < look) worst = Math.max(worst, 0.35);
    return worst;
  }

  /** Vehicle Completion: sharpest upcoming turn WITH sign (+ = left in
   *  the vehicle's travel direction), for the turn-indicator signal. */
  private upcomingTurnSigned(v: Vehicle): number {
    const look = Math.min(25, Math.max(6, v.speed * 1.4));
    let worst = 0;
    for (const t of this.turns[v.path]) {
      const ahead = (t.d - v.d) * v.dir;
      if (ahead > 0 && ahead < look && Math.abs(t.ang) > Math.abs(worst)) worst = t.ang;
    }
    return worst * v.dir;
  }

  /** At a junction, continue on a connected road, preferring busier (bigger) ones. */
  /** Animation Round 3: is the entry point of a path (at distance `d`,
   *  travelling `dir`) occupied by a visible same-direction vehicle too
   *  close ahead? Vehicles wait at the junction instead of entering on
   *  top of each other. */
  private entryBlocked(pathIdx: number, dir: 1 | -1, d: number, kind: VehicleKind, self: Vehicle): boolean {
    for (const u of (this.pathAllLive && this.pathAll[pathIdx]) || this.vehicles) {
      if (u === self || u.path !== pathIdx || u.dir !== dir || u.fade < 0.3) continue;
      const gap = (u.d - d) * dir - (LENGTH[kind] + LENGTH[u.kind]) / 2;
      if (gap < MIN_FOLLOW_GAP) return true;
    }
    return false;
  }

  /** Move a vehicle onto its next path at a junction. Returns false when
   *  the entry is occupied — the caller keeps the vehicle waiting at the
   *  end of its current path and retries next frame (junction queueing). */
  /** OVERHAUL PHASE 5 (§18): never pop a vehicle into view in front
   *  of the player — a re-deal near them defers to the next junction. */
  private shownAllowed(v: Vehicle, x: number, z: number): boolean {
    if (v.claimed || v.threshold >= this.ratio[v.path] * this.densityScale) return false;
    if (this.playerLocal && !spawnAllowed(Math.hypot(x - this.playerLocal.x, z - this.playerLocal.z))) return false;
    return true;
  }

  private advance(v: Vehicle): boolean {
    // Vehicle Completion: reaching a junction mid-pull-over aborts the
    // parking manoeuvre (the stop point was on the old path).
    if (v.parkState === 1) { v.parkState = 0; v.nextParkAt = this.time + 30; }
    const p = this.paths[v.path];
    const end = v.d > p.length ? p.pts[p.pts.length - 1] : p.pts[0];
    const options = (this.ends.get(endKey(end)) ?? []).filter((o) => {
      if (o.path === v.path) return false;
      const road = this.paths[o.path].road;
      if (road.cls === 'motorway' && (v.kind === 'bicycle' || v.kind === 'moto' || v.kind === 'tempu')) return false;
      return o.atStart || !road.oneway;
    });
    if (options.length) {
      const weights = options.map((o) => this.peak[o.path] * Math.max(1, this.paths[o.path].road.lanes) + 0.5);
      let x = this.r() * weights.reduce((a, b) => a + b, 0);
      let j = 0;
      while (j < options.length - 1 && x > weights[j]) x -= weights[j++];
      const o = options[j];
      const np = this.paths[o.path];
      const ndir = o.atStart ? 1 : -1;
      const nd = o.atStart ? 0.01 : np.length - 0.01;
      if (this.entryBlocked(o.path, ndir as 1 | -1, nd, v.kind, v)) return false;
      v.path = o.path;
      if (this.pathAllLive) this.pathAll[o.path]?.push(v);
      v.dir = ndir as 1 | -1;
      v.d = nd;
      v.shown = this.shownAllowed(v, end[0], end[1]);
      this.placeInLane(v);
    } else if (!p.road.oneway) {
      // Dead end: U-turn. Animation Round 1: slow right down for it — the
      // rate-limited heading then swings the body around instead of snapping.
      const ndir = (v.dir > 0 ? -1 : 1) as 1 | -1;
      const nd = Math.min(Math.max(v.d, 0.01), p.length - 0.01);
      if (this.entryBlocked(v.path, ndir, nd, v.kind, v)) return false;
      v.dir = ndir;
      v.d = nd;
      if (v.speed > 0) v.speed *= 0.25;
    } else {
      // One-way dead end (usually the edge of the model): leave, and come back in at the start.
      v.d = v.dir > 0 ? 0.01 : p.length - 0.01;
      v.fade = 0;
      const endPt = v.dir > 0 ? p.pts[0] : p.pts[p.pts.length - 1];
      v.shown = this.shownAllowed(v, endPt[0], endPt[1]);
    }
    return true;
  }

  private updateTrains(dt: number) {
    if (!this.trains) return;
    const t = this.tmp;
    this.trainState.forEach((s, ti) => {
      const rp = this.rails[s.path];
      // The train occupies [s.d - span, s.d] and shuttles between the line's ends.
      // Animation Round 1: ease into and out of the termini instead of an
      // instant reverse at full speed.
      const span = 4 * 18.6;
      const toEnd = s.dir > 0 ? rp.length - s.d : s.d - span;
      const target = s.speed * THREE.MathUtils.clamp(toEnd / 140, 0.12, 1);
      s.cur = approachSpeed(s.cur, target, 0.7, 1.1, dt);
      s.d += s.cur * dt * s.dir;
      if (s.d > rp.length) { s.d = rp.length; s.dir = -1; }
      if (s.d < span) { s.d = Math.min(span, rp.length); s.dir = 1; }
      for (let c = 0; c < 4; c++) {
        const d = s.d - 9.3 - c * 18.6;
        pointAt(rp, Math.min(Math.max(d, 0), rp.length), 0, this.pos, this.dir);
        t.position.copy(this.pos).setY(this.pos.y + 0.2);
        t.rotation.set(0, Math.atan2(this.dir.x, this.dir.z), 0);
        t.scale.setScalar(1);
        t.updateMatrix();
        this.trains!.setMatrixAt(ti * 4 + c, t.matrix);
      }
    });
    this.trains.instanceMatrix.needsUpdate = true;
  }

  get nightLevel() {
    return this.night;
  }
}

const endKey = (pt: XZ) => `${pt[0].toFixed(1)},${pt[1].toFixed(1)}`;
