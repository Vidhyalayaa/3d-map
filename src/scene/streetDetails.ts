import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, pick, rng } from '../data/rand';
import type { RoadClass } from '../data/types';
import { inBazaar } from './bazaar';
import { inBusPark } from './busPark';
import { inBusStation, type BusStationZone } from './busStation';
import { inCampus } from './campus';
import { inHospital } from './hospital';
import { inMarketLanes, type MarketLanesZone } from './marketLanes';
import { inMunicipal, type MunicipalZone } from './municipal';
import { inDistrictAdmin, type DistrictAdminZone } from './districtAdmin';
import { inStatuePark, type MahendraParksZone } from './mahendraParks';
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
import { pointInRing } from '../geo/projection';
import { inTemple } from './temple';
import { sampleAlong, type XZ } from './geometry';
import { nearestOnRing } from './park';
import type { RoadPath } from './roads';
import { applyTint, applyVehicleDetail, fenderArc, loftBody, parkedVariantGeometry, tubePart } from './traffic';

/** Muted colours for parked cars, as in the traffic palette but duller.
 *  Detail Round 4 appends a few more everyday tones (lookup only). */
const PARKED_COLORS = ['#d8d8d8', '#3a3d44', '#9aa0a6', '#7d2e2e', '#33506e', '#5d6d5a', '#8a7a5b', '#4c4c4c', '#6e7f8d', '#8d6e63', '#546e7a', '#a1887f'] as const;
const BIKE_COLORS = ['#2f3238', '#5b3a3a', '#33506e', '#3f4a3f', '#7a2e2e', '#2e4a7a', '#c8c8c8'] as const;
/** Wood / painted-metal tones for vendor carts (thelas). */
const CART_COLORS = ['#8a6f4d', '#7a7f85', '#6d5a44', '#5d6d5a', '#9a4a38'] as const;
/** Bright tarp colours over street-vendor carts. */
const TARP_COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00', '#ec407a'] as const;

const MAX_CARTS = 200;
const MAX_BUS_STOPS = 40;
const MAX_UMBRELLAS = 160;
const MAX_CAFE_SEATING = 80;
const MAX_BIKES = 1200;
const MAX_BREAKERS = 120;

/** ROUND 128: placed speed-breaker spots, exported so the player
 * vehicle feels the same breakers NPCs slow for (R124). yaw is
 * the instance yaw (local +x across the road, scaled to
 * road.width*0.85, local +z the 0.55 m crossing depth);
 * halfWidth = road.width*0.85/2. Rebuilt with the dressing. */
export interface BreakerSpot { x: number; z: number; yaw: number; halfWidth: number }
export const breakerSpots: BreakerSpot[] = [];
const MAX_BILLBOARDS = 60;
const MAX_MILESTONES = 80;
const MAX_DIR_SIGNS = 60;
const MAX_MANHOLES = 250;
const MAX_KERB_STONES = 250;
/** River-gravel greys for kerb stones (catalogue: road-edge gravel). */
const KERB_STONE_COLORS = ['#9a968e', '#8a867e', '#a8a49a', '#7d7a72'] as const;

/** A real retail frontage or food POI where vendor carts cluster (computed in buildCity). */
export interface VendorSpot {
  x: number;
  z: number;
  /** Direction the cart faces (towards the road), radians around Y. */
  yaw: number;
  seed: number;
  /** True when the spot comes from a cafe / restaurant / marketplace POI (seating fits). */
  food?: boolean;
}

/** Paint every vertex of a geometry one colour (for merged multi-part props). */
function tintGeo(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Chance that a 7 m curb slot holds a parked car, by road class. */
const PARK_CHANCE: Partial<Record<RoadClass, number>> = {
  residential: 0.3,
  tertiary: 0.22,
  secondary: 0.12,
  primary: 0.06,
};

/** Simple bench: two leg blocks, a seat slab and a backrest, facing +z. */
function benchGeometry(): THREE.BufferGeometry {
  const leg = (x: number) => new THREE.BoxGeometry(0.12, 0.45, 0.5).translate(x, 0.225, 0);
  return mergeGeometries([
    leg(-0.75),
    leg(0.75),
    new THREE.BoxGeometry(1.8, 0.08, 0.5).translate(0, 0.47, 0),
    new THREE.BoxGeometry(1.8, 0.45, 0.07).translate(0, 0.78, -0.24),
  ])!;
}

/** Dustbin: tapered cylinder with a slightly wider rim. Detail Round 5
 *  trim: 7 → 6 radial segments and an open rim band (the closed body cap
 *  sits inside it), 56 → 36 tris, same silhouette. QUALITY ROUND 2 trim:
 *  6 → 5 segments and the invisible bottom cap dropped (open body + top
 *  disc), 36 → 25 tris, same silhouette. */
export function binGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.3, 0.24, 0.65, 5, 1, true).translate(0, 0.325, 0),
    new THREE.CircleGeometry(0.3, 5).rotateX(-Math.PI / 2).translate(0, 0.65, 0),
    new THREE.CylinderGeometry(0.33, 0.33, 0.07, 5, 1, true).translate(0, 0.66, 0),
  ])!;
}

/** Weathered dustbin tones (Detail Round 5): faded municipal greens/greys
 *  and rust-browns, assigned per bin by position hash (no RNG draws). */
export const BIN_COLORS = ['#4a5560', '#55604a', '#5d5348', '#46525e', '#6b5a4a', '#3f4a3f'] as const;

/** Parked motorbike without a rider: dark body block and seat.
 *  Vehicle Round 1: a dark wheel-line box grounds it — the body block alone
 *  floated ~0.15 m above the road. QUALITY ROUND 2 trim: the 8 cm handlebar
 *  nub dropped (sub-pixel beyond a few metres), 48 → 36 tris. */
function bikeGeometry(): THREE.BufferGeometry {
  // R90: lofted tank/seat body, engine, fork tubes, fenders and
  // real wheel discs instead of three stacked boxes. Attribute set
  // (position/normal/color/tint/limb/pivot/pivotX) matches the
  // traffic merged parts; instance colour tints the paint loft.
  const disc = (z: number) => {
    const d = new THREE.CircleGeometry(0.3, 10).rotateZ(Math.PI / 10).rotateY(Math.PI / 2).translate(0, 0.3, z).toNonIndexed();
    d.deleteAttribute('uv');
    const n = d.getAttribute('position').count;
    const c = new THREE.Color('#17181a');
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    d.setAttribute('color', new THREE.BufferAttribute(col, 3));
    d.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n), 1));
    d.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
    d.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    d.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
    return d;
  };
  return mergeGeometries([
    loftBody([
      [-0.78, 0.12, 0.6, 0.84, 0.09], [-0.4, 0.18, 0.5, 0.9, 0.14],
      [0.1, 0.2, 0.46, 0.96, 0.15], [0.5, 0.16, 0.54, 0.94, 0.12], [0.75, 0.09, 0.66, 0.86, 0.06],
    ], '#2f3238'),
    loftBody([
      [-0.7, 0.13, 0.82, 0.92, 0.1], [-0.25, 0.16, 0.84, 0.96, 0.12], [0.3, 0.17, 0.86, 1.0, 0.13],
    ], null),
    tubePart([-0.06, 0.3, 0.62], [-0.06, 0.98, 0.42], 0.026, '#3a3d42'),
    tubePart([0.06, 0.3, 0.62], [0.06, 0.98, 0.42], 0.026, '#3a3d42'),
    tubePart([0.13, 0.4, 0.2], [0.15, 0.48, -0.7], 0.042, '#7d838a'),
    fenderArc(0.35, 0.15, 0.3, 0.62, '#2f3238', -0.9, 0.75),
    fenderArc(0.35, 0.17, 0.3, -0.62, '#2f3238', -1.25, 0.35),
    disc(0.62), disc(-0.62),
  ])!;
}

/** Parked scooter (Detail Round 4): step-through silhouette — rear body and
 *  seat, sloped front shield, handlebar. Vehicle Round 1 adds the grounding
 *  wheel-line box (was floating ~0.18 m). QUALITY ROUND 2 trim: the thin
 *  floorboard slab dropped (hidden between body and shield at map range),
 *  72 → 60 tris. */
export function scooterGeometry(): THREE.BufferGeometry {
  // R90: lofted step-through body + curved front shield + seat,
  // wheel discs and fender instead of stacked boxes.
  const disc = (z: number, r: number) => {
    const d = new THREE.CircleGeometry(r, 10).rotateZ(Math.PI / 10).rotateY(Math.PI / 2).translate(0, r, z).toNonIndexed();
    d.deleteAttribute('uv');
    const n = d.getAttribute('position').count;
    const c = new THREE.Color('#17181a');
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    d.setAttribute('color', new THREE.BufferAttribute(col, 3));
    d.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n), 1));
    d.setAttribute('limb', new THREE.BufferAttribute(new Float32Array(n), 1));
    d.setAttribute('pivot', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    d.setAttribute('pivotX', new THREE.BufferAttribute(new Float32Array(n), 1));
    return d;
  };
  return mergeGeometries([
    loftBody([
      [-0.85, 0.15, 0.42, 0.78, 0.12], [-0.45, 0.19, 0.36, 0.84, 0.15],
      [0.05, 0.17, 0.34, 0.62, 0.13], [0.45, 0.15, 0.4, 0.78, 0.11],
    ], null),
    loftBody([ // seat
      [-0.78, 0.15, 0.78, 0.88, 0.12], [-0.35, 0.17, 0.8, 0.9, 0.14], [0.02, 0.14, 0.78, 0.86, 0.11],
    ], '#26221e'),
    loftBody([ // raked front shield
      [0.42, 0.17, 0.45, 0.72, 0.14], [0.58, 0.18, 0.5, 0.98, 0.14], [0.66, 0.15, 0.62, 1.04, 0.11],
    ], null),
    tubePart([-0.22, 1.02, 0.52], [0.22, 1.02, 0.52], 0.024, '#1c1e22'),
    tubePart([0.12, 0.34, -0.1], [0.14, 0.4, -0.78], 0.04, '#7d838a'),
    fenderArc(0.3, 0.14, 0.25, 0.58, '#2f3238', -0.9, 0.8),
    disc(0.58, 0.25), disc(-0.62, 0.25),
  ])!;
}

/** Vehicle Round 1: side-stand lean (radians, signed) for a parked
 *  two-wheeler at a world position — deterministic position hash, no RNG
 *  draws. Magnitude 0.09–0.16 rad (~5–9°), side hash-chosen. */
export function parkedLeanFor(x: number, z: number): number {
  const side = positionHash(x * 2.3 + 5.1, z * 1.9 - 3.7) < 0.5 ? -1 : 1;
  return side * (0.09 + 0.07 * positionHash(x * 0.7 - 11.3, z * 1.1 + 7.9));
}

/** Deterministic 0–1 hash of a world position (Detail Round 4 post-passes:
 *  scooter split + parked-car variant split consume no RNG draws). */
export function positionHash(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** ~40% of parked two-wheelers are scooters (position-hash split). */
export function isScooterAt(x: number, z: number): boolean {
  return positionHash(x, z) < 0.4;
}

/**
 * Completion Round 3: parked-car body variant at a placement — the
 * same four real classes as moving traffic (0 sedan, 1 pickup, 2 SUV,
 * 3 microvan; ~40/20/25/15 mix by position hash). Replaces the old
 * fake scale variety (parkedCarScale): kerbsides now mix real vehicle
 * silhouettes instead of one stretched sedan.
 */
export function parkedVariantFor(x: number, z: number): number {
  const h = positionHash(x * 1.7 + 31.7, z * 1.3 - 17.3);
  if (h < 0.4) return 0;
  if (h < 0.6) return 1;
  if (h < 0.85) return 2;
  return 3;
}

/** Vendor pushcart (thela): bed with a goods pile, two wheels and two legs, front +z. */
function cartGeometry(): THREE.BufferGeometry {
  const wheel = (x: number) => new THREE.CylinderGeometry(0.2, 0.2, 0.07, 8).rotateZ(Math.PI / 2).translate(x, 0.2, -0.1);
  const leg = (x: number) => new THREE.BoxGeometry(0.07, 0.55, 0.07).translate(x, 0.275, 0.38);
  return mergeGeometries([
    new THREE.BoxGeometry(1.7, 0.5, 0.95).translate(0, 0.8, 0),
    new THREE.BoxGeometry(1.55, 0.28, 0.8).translate(0, 1.19, 0),
    wheel(-0.8),
    wheel(0.8),
    leg(-0.72),
    leg(0.72),
  ])!;
}

/** Tarp canopy on four thin poles, sized to straddle a vendor cart. */
function tarpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.65, 0.65]) parts.push(new THREE.BoxGeometry(0.05, 2.1, 0.05).translate(sx, 1.05, sz));
  parts.push(new THREE.BoxGeometry(2.05, 0.05, 1.6).rotateX(0.1).translate(0, 2.16, 0));
  return mergeGeometries(parts)!;
}

/** Vendor umbrella: 8-segment cone canopy + finial tip on a pole (pole dark, canopy takes the instance colour). */
function umbrellaGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.03, 0.035, 2.2, 6).translate(0, 1.1, 0), '#4a4a4a'),
    tintGeo(new THREE.ConeGeometry(1.15, 0.42, 8).translate(0, 2.05, 0), '#ffffff'),
    tintGeo(new THREE.SphereGeometry(0.06, 5, 3).translate(0, 2.32, 0), '#ffffff'),
  ])!;
}

/** Cafe cluster: round-ish table (top + leg) with two chairs (seat + backrest). */
function cafeSeatingGeometry(): THREE.BufferGeometry {
  const chair = (x: number, z: number, rotY: number) => {
    const seat = new THREE.BoxGeometry(0.42, 0.05, 0.42).translate(0, 0.45, 0);
    const back = new THREE.BoxGeometry(0.42, 0.5, 0.05).translate(0, 0.75, -0.2);
    const leg = new THREE.BoxGeometry(0.36, 0.45, 0.36).translate(0, 0.225, 0);
    return [seat, back, leg].map((g) => tintGeo(g.rotateY(rotY).translate(x, 0, z), '#5d4a36'));
  };
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.85, 0.05, 0.85).translate(0, 0.72, 0), '#8a6f4d'),
    tintGeo(new THREE.CylinderGeometry(0.05, 0.07, 0.72, 6).translate(0, 0.36, 0), '#3a3a3a'),
    ...chair(0, 0.75, Math.PI),
    ...chair(0.75, 0, -Math.PI / 2),
  ])!;
}

/** Speed breaker: four alternating yellow/black stripes across a 1 m-wide unit (scaled to road width). */
function breakerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.25, 0.12, 0.55).translate(-0.375 + i * 0.25, 0.06, 0), i % 2 ? '#26262a' : '#f2c230'));
  }
  return mergeGeometries(parts)!;
}

/** Hoarding: big board on two poles (poles grey, board face takes the instance colour), facing +z. */
function billboardGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.14, 3.4, 0.14).translate(-1.6, 1.7, 0), '#6a6e73'),
    tintGeo(new THREE.BoxGeometry(0.14, 3.4, 0.14).translate(1.6, 1.7, 0), '#6a6e73'),
    tintGeo(new THREE.BoxGeometry(4.4, 2.1, 0.1).translate(0, 3.6, 0), '#ffffff'),
  ])!;
}

/** NH01-style milestone: squat concrete block with a yellow top band, facing +z. */
function milestoneGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.35, 0.55, 0.22).translate(0, 0.28, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(0.37, 0.14, 0.24).translate(0, 0.62, 0), '#f2c230'),
  ])!;
}

/** Direction sign: pole with two green boards pointing opposite ways, facing +z. */
function directionSignGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.045, 0.055, 2.9, 5).translate(0, 1.45, 0), '#5a5e63'),
    tintGeo(new THREE.BoxGeometry(1.5, 0.32, 0.05).translate(0.4, 2.75, 0), '#1f7a3d'),
    tintGeo(new THREE.BoxGeometry(1.3, 0.32, 0.05).translate(-0.3, 2.38, 0), '#1f7a3d'),
  ])!;
}

/** Manhole cover: flat dark octagon sitting just above the asphalt. */
function manholeGeometry(): THREE.BufferGeometry {
  return new THREE.CircleGeometry(0.35, 8).rotateX(-Math.PI / 2).translate(0, 0.05, 0);
}

/** Bus stop shelter: roof on two back posts with a bench, open side facing +z (the road). */
function busStopGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(3.6, 0.08, 1.5).translate(0, 2.45, 0),
    new THREE.BoxGeometry(0.1, 2.45, 0.1).translate(-1.6, 1.225, -0.6),
    new THREE.BoxGeometry(0.1, 2.45, 0.1).translate(1.6, 1.225, -0.6),
    new THREE.BoxGeometry(3.2, 0.07, 0.45).translate(0, 0.5, -0.45),
    new THREE.BoxGeometry(0.12, 0.5, 0.4).translate(-1.4, 0.25, -0.45),
    new THREE.BoxGeometry(0.12, 0.5, 0.4).translate(1.4, 0.25, -0.45),
  ])!;
}

/**
 * Street-level dressing along ground-level roads: benches and dustbins on the sidewalks,
 * parked cars and motorbikes at the kerb, bus stop shelters on through roads, and vendor
 * carts (thelas) at real retail frontages / food POIs passed in as `vendorSpots`.
 * Everything is instanced ('detail-' names, so the distance toggling in CityScene
 * applies), deterministic per road id / spot seed, and capped so huge scenes stay cheap.
 */
export function buildStreetDetails(paths: RoadPath[], vendorSpots: VendorSpot[] = [], parkRing: XZ[] | null = null, bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null, mahParksZone: MahendraParksZone | null = null, chowkZone: MadannChowkZone | null = null, eyeZone: EyeHospitalZone | null = null, highwayZone: HighwayZone | null = null, airportZone: AirportRoadZone | null = null, hospitalRoadZone: HospitalRoadZone | null = null, universityZone: UniversityRoadZone | null = null, residentialZone: ResidentialBlockZone | null = null, westernZone: WesternFrontageZone | null = null, madanZone: MadanZone | null = null, riverfrontZone: RiverfrontZone | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'streetDetails';
  breakerSpots.length = 0; // ROUND 128 registry rebuild
  // Central Park surroundings band (~120 m from the boundary ring): the
  // streets around the park carry denser benches/bins, and benches on the
  // park side of those streets face the park instead of the traffic.
  const PARK_BAND = 120;
  const parkNear = (x: number, z: number) => (parkRing ? nearestOnRing(x, z, parkRing) : null);
  // Bazaar core band (see bazaar.ts): busier kerbs — denser dustbins,
  // motorbikes parked along the narrow gallis, gravel stones at the edges.
  const inBz = (x: number, z: number) => inBazaar(x, z, bazaarCentre);
  // MAH-002 market lanes (see marketLanes.ts): the numbered-lane grid
  // outside the bazaar disc — same busy kerbs as the bazaar core.
  const inMl = (x: number, z: number) => inMarketLanes(x, z, marketLanesZone, bazaarCentre);
  // Bus park band (see busPark.ts): waiting crowds — denser benches and
  // dustbins, motorbike rows and apron gravel along the frontage roads.
  const inBp = (x: number, z: number) => inBusPark(x, z, busParkCentre);
  // MAH-003 station rectangle: the same dense bench/bin/bike-row
  // treatment as the bus-park disc, over the full station ground.
  const inBs = (x: number, z: number) => inBusStation(x, z, busStationZone);
  // Hospital band (see hospital.ts): patients and visitors wait outside —
  // denser benches and dustbins, motorbike rows and courtyard gravel
  // along Hospital Link and the campus streets.
  const inHs = (x: number, z: number) => inHospital(x, z, hospitalCentre);
  // Temple band (see temple.ts): devotees wait in the courtyard shade —
  // denser benches and dustbins, motorbike rows at the gate and
  // courtyard gravel along the approach roads.
  const inTm = (x: number, z: number) => inTemple(x, z, templeCentre);
  // Campus band (see campus.ts): students gather at the maidan edge —
  // denser benches and dustbins, motorbike/cycle rows at the gate and
  // maidan gravel along Campus Rd.
  const inCm = (x: number, z: number) => inCampus(x, z, campusCentre);
  // MAH-004 municipal zone (see municipal.ts): visitors and staff
  // wait at the compound gates and satellite entrances — denser
  // benches and dustbins, motorbike rows and forecourt gravel along
  // the institutional frontages.
  const inMu = (x: number, z: number) => inMunicipal(x, z, municipalZone);
  const inDa = (x: number, z: number) => inDistrictAdmin(x, z, districtAdminZone);
  const inMc = (x: number, z: number) => inMadannChowk(x, z, chowkZone);
  // MAH-008 Eye Hospital disc (see eyeHospital.ts): visitors
  // wait on the footpath and veranda — denser benches and
  // dustbins, motorbike rows and forecourt gravel along the
  // fronting road and the surrounding blocks. Yields to every
  // earlier band (the AREA-004 hospital band is separate and
  // keeps its own treatment where the discs touch).
  const inEh = (x: number, z: number) => inEyeHospital(x, z, eyeZone);
  // MAH-009 Mahendra Highway corridor (see highwayFrontage.ts):
  // travellers wait at the shelters and shopfronts along NH01 —
  // denser benches and dustbins, motorbike rows and shoulder
  // gravel along the highway and its frontage streets. Yields
  // to every earlier band (the MAH-003 station rectangle and
  // the MAH-005 cluster keep their own treatment where the
  // corridor overlaps them).
  const inHw = (x: number, z: number) => inHighwayFrontage(x, z, highwayZone);
  // MAH-010 Airport Road corridor (see airportRoad.ts):
  // shoppers and travellers wait along the bazaar's northern
  // edge — denser benches and dustbins, motorbike rows and
  // kerb gravel along Airport Rd and its frontage streets.
  // Yields to every earlier band (the MAH-002 lanes and the
  // MAH-007 chowk keep their own treatment where the
  // corridor overlaps them).
  const inAr = (x: number, z: number) => inAirportRoad(x, z, airportZone);
  // MAH-011 Hospital Road + Eye Marg corridors (see
  // hospitalRoad.ts): visitors and shoppers wait along the
  // two medical frontages — denser benches and dustbins,
  // motorbike rows and kerb gravel along both roads and
  // their frontage streets. Yields to every earlier band
  // (the MAH-001/002 grid, AREA-004 hospital band and
  // MAH-008 eye disc keep their own treatment where the
  // corridors overlap them).
  const inHr = (x: number, z: number) => inHospitalRoad(x, z, hospitalRoadZone);
  // MAH-012 University Road + Science Campus Road corridors
  // (see universityRoad.ts): students and visitors gather
  // along the campus frontages — denser benches and
  // dustbins, motorbike rows and kerb gravel along both
  // roads and their frontage streets. Yields to every
  // earlier band (the MAH-001/002 grid, the MAH-006 park
  // band, the AREA-006 campus band and the MAH-011
  // corridors keep their own treatment where they overlap).
  const inUr = (x: number, z: number) => inUniversityRoad(x, z, universityZone);
  // MAH-013 Central Residential Blocks (see
  // residentialBlocks.ts): residents gather at lane
  // corners, gates and the main-road corner shops —
  // denser benches and dustbins, motorbike rows and kerb
  // gravel along the residential lanes. Yields to every
  // earlier band (the MAH-001/002 grid, the MAH-006 park
  // band, the AREA-006 campus band and the MAH-011/012
  // corridors keep their own treatment where they
  // overlap).
  const inRb = (x: number, z: number) => inResidentialBlocks(x, z, residentialZone);
  const inWf = (x: number, z: number) => inWesternFrontage(x, z, westernZone);
  // MAH-015 Madan Chowk + canal bridge disc (see
  // madanChowk.ts): travellers and market-goers wait at the
  // bridge ends and north-bank shops — denser benches and
  // dustbins, motorbike rows and kerb gravel on the side
  // arms. Yields to every earlier band (the MAH-009
  // corridor keeps its own treatment on the highway).
  const inMd = (x: number, z: number) => inMadanChowk(x, z, madanZone);
  // MAH-016 Mahakali riverfront disc (see
  // mahakaliRiverfront.ts): bridge-approach and riverside
  // roads carry denser benches/bins, motorbike rows and
  // shoulder gravel. Yields to every earlier band.
  const inRf = (x: number, z: number) => inRiverfront(x, z, riverfrontZone);
  // MAH-006 parks (see mahendraParks.ts): the statue park's ring
  // always counts; the triangular park's ring counts only when
  // AREA-002's centralParkRing is absent (in the bundled snapshot
  // parkRing IS the triangular ring and already carries the
  // band — counting it twice would double the density and shift
  // every RNG draw in a completed area).
  const mahNearPt = (x: number, z: number): { d: number; x: number; z: number; ring: XZ[] } | null => {
    if (!mahParksZone) return null;
    let best: { d: number; x: number; z: number; ring: XZ[] } | null = null;
    const consider = (ring: XZ[] | null, inside: boolean) => {
      if (!ring) return;
      const n = nearestOnRing(x, z, ring);
      const d = inside ? 0 : n.d;
      if (!best || d < best.d) best = { d, x: n.x, z: n.z, ring };
    };
    consider(mahParksZone.statueRing, inStatuePark(x, z, mahParksZone));
    if (!parkRing) consider(mahParksZone.triangularRing, mahParksZone.triangularRing ? pointInRing(x, z, mahParksZone.triangularRing) : false);
    return best;
  };
  const benches: THREE.Matrix4[] = [];
  const bins: THREE.Matrix4[] = [];
  const cars: THREE.Matrix4[] = [];
  const carColors: THREE.Color[] = [];
  const bikes: THREE.Matrix4[] = [];
  const bikeColors: THREE.Color[] = [];
  const busStops: THREE.Matrix4[] = [];
  const carts: THREE.Matrix4[] = [];
  const cartColors: THREE.Color[] = [];
  const tarps: THREE.Matrix4[] = [];
  const tarpColors: THREE.Color[] = [];
  const umbrellas: THREE.Matrix4[] = [];
  const umbrellaColors: THREE.Color[] = [];
  const cafeSeating: THREE.Matrix4[] = [];
  const cafeColors: THREE.Color[] = [];
  const breakers: THREE.Matrix4[] = [];
  const billboards: THREE.Matrix4[] = [];
  const billboardColors: THREE.Color[] = [];
  const milestones: THREE.Matrix4[] = [];
  const dirSigns: THREE.Matrix4[] = [];
  const manholes: THREE.Matrix4[] = [];
  const kerbStones: THREE.Matrix4[] = [];
  const kerbStoneColors: THREE.Color[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));
  const placeS = (list: THREE.Matrix4[], x: number, z: number, yaw: number, sx: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(sx, 1, 1)));
  const placeV = (list: THREE.Matrix4[], x: number, z: number, yaw: number, s: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s)));

  // Junction nodes (degree ≥ 3) from the real road graph — anchors for speed breakers
  // and hoardings, both of which in Mahendranagar sit at chowks and along through roads.
  // Degree counts segment-ends: a mid-path vertex contributes 2, an endpoint 1, so a
  // T-junction (through road + side road endpoint) scores 3.
  const nodeDegree = new Map<string, number>();
  const nodeKey = (p: [number, number]) => `${Math.round(p[0])},${Math.round(p[1])}`;
  for (const { pts } of paths) {
    if (pts.length < 2) continue;
    pts.forEach((p, i) => {
      const ends = i === 0 || i === pts.length - 1 ? 1 : 2;
      nodeDegree.set(nodeKey(p), (nodeDegree.get(nodeKey(p)) ?? 0) + ends);
    });
  }
  const isJunction = (p: [number, number]) => (nodeDegree.get(nodeKey(p)) ?? 0) >= 3;
  /** Distances along a path where it meets a junction (for breaker/hoarding placement). */
  const junctionDistances = (pts: [number, number][]): number[] => {
    const out: number[] = [];
    let d = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (isJunction(pts[i])) out.push(d);
    }
    return out;
  };

  for (const { road, pts, heights, length } of paths) {
    if (road.tunnel || heights.some((y) => y > 0.8)) continue;
    if (road.cls === 'path' || road.cls === 'service' || road.cls === 'motorway') continue;
    const r = rng(hashString(road.id) ^ 0x51ab3c);
    const clearOfEnds = (d: number) => d > 7 && d < length - 7;

    // Benches on the sidewalk (ribbon extends 2 m past the kerb), facing the road.
    // In the Central Park band they are denser, and park-side benches face the park.
    // In the bus park, hospital, temple and campus bands they are denser too —
    // passengers, patients, visitors, devotees and students wait at the kerb.
    if (benches.length < 500) {
      sampleAlong(pts, 45, (x, z, dx, dz, _i, d) => {
        if (benches.length >= 500 || !clearOfEnds(d)) return;
        const pd = parkNear(x, z);
        const inBand = pd !== null && pd.d < PARK_BAND;
        const md = mahNearPt(x, z);
        const inMahBand = md !== null && md.d < PARK_BAND;
        if (r() > (inBand || inMahBand || inBp(x, z) || inBs(x, z) || inHs(x, z) || inTm(x, z) || inCm(x, z) || inMu(x, z) || inDa(x, z) || inMc(x, z) || inEh(x, z) || inHw(x, z) || inAr(x, z) || inHr(x, z) || inUr(x, z) || inRb(x, z) || inWf(x, z) || inMd(x, z) ? 0.8 : 0.35)) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 1.15);
        const bx = x - dz * off, bz = z + dx * off;
        // Bench front (+z local) points back towards the carriageway —
        // unless the bench sits on the park side in the band, where people
        // sit looking at the green instead of the traffic.
        let yaw = Math.atan2(dz * side, -dx * side);
        if (inBand && pd && parkRing) {
          const bd = nearestOnRing(bx, bz, parkRing);
          if (bd.d < pd.d) yaw = Math.atan2(bd.x - bx, bd.z - bz);
        } else if (inMahBand && md) {
          const bd = nearestOnRing(bx, bz, md.ring);
          if (bd.d < md.d) yaw = Math.atan2(bd.x - bx, bd.z - bz);
        }
        place(benches, bx, bz, yaw);
      });
    }

    // Dustbins near the kerb, a little denser than benches — and denser
    // still on the streets around Central Park, in the bazaar core, at
    // the bus park, around the hospital, around the temple and around
    // the campus.
    if (bins.length < 700) {
      sampleAlong(pts, 35, (x, z, dx, dz, _i, d) => {
        if (bins.length >= 700 || !clearOfEnds(d)) return;
        const pd = parkNear(x, z);
        const md = mahNearPt(x, z);
        if (r() > ((pd !== null && pd.d < PARK_BAND) || (md !== null && md.d < PARK_BAND) || inBz(x, z) || inMl(x, z) || inBp(x, z) || inBs(x, z) || inHs(x, z) || inTm(x, z) || inCm(x, z) || inMu(x, z) || inDa(x, z) || inMc(x, z) || inEh(x, z) || inHw(x, z) || inAr(x, z) || inHr(x, z) || inUr(x, z) || inRb(x, z) || inWf(x, z) || inMd(x, z) ? 0.65 : 0.3)) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 0.75);
        place(bins, x - dz * off, z + dx * off, r() * Math.PI * 2);
      });
    }

    // Bus stop shelters on through roads, roughly every 250 m, open side facing the road.
    if ((road.cls === 'primary' || road.cls === 'secondary') && busStops.length < MAX_BUS_STOPS) {
      sampleAlong(pts, 250, (x, z, dx, dz, _i, d) => {
        if (busStops.length >= MAX_BUS_STOPS || d <= 15 || d >= length - 15) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 1.3);
        place(busStops, x - dz * off, z + dx * off, Math.atan2(dz * side, -dx * side));
      });
    }

    // Speed breakers on residential / tertiary streets just before a junction (chowk):
    // one on each approach side of every junction vertex along the path.
    if ((road.cls === 'residential' || road.cls === 'tertiary') && breakers.length < MAX_BREAKERS && pts.length >= 2) {
      for (const dj of junctionDistances(pts)) {
        if (breakers.length >= MAX_BREAKERS || r() > 0.55) continue;
        for (const target of [dj - 6, dj + 6]) {
          if (target < 3 || target > length - 3 || breakers.length >= MAX_BREAKERS) continue;
          sampleAlong(pts, 2, (x, z, dx, dz, _i, d) => {
            if (Math.abs(d - target) > 1) return;
            const bYaw = Math.atan2(dx, dz); // R128 fix: +PI/2 ran the long axis ALONG the road
            placeS(breakers, x, z, bYaw, road.width * 0.85);
            breakerSpots.push({ x, z, yaw: bYaw, halfWidth: road.width * 0.425 }); // ROUND 128
          }, 0);
        }
      }
    }

    // Hoardings: near junctions on through roads, plus sparse sampling along them.
    if ((road.cls === 'primary' || road.cls === 'secondary' || road.cls === 'tertiary') && billboards.length < MAX_BILLBOARDS && pts.length >= 2) {
      for (const dj of junctionDistances(pts)) {
        if (billboards.length >= MAX_BILLBOARDS || r() > 0.4) continue;
        const target = dj > length / 2 ? dj - 10 : dj + 10; // on the approach side
        if (target < 4 || target > length - 4) continue;
        sampleAlong(pts, 2, (x, z, dx, dz, _i, d) => {
          if (Math.abs(d - target) > 1 || billboards.length >= MAX_BILLBOARDS) return;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 + 3.2);
          // Board face (+z local) points towards the junction.
          const toward = dj > length / 2 ? 1 : -1;
          place(billboards, x - dz * off, z + dx * off, Math.atan2(dx * toward, dz * toward));
          billboardColors.push(new THREE.Color(pick(r, TARP_COLORS)));
        }, 0);
      }
      if (road.cls === 'primary' || road.cls === 'secondary') {
        sampleAlong(pts, 300, (x, z, dx, dz, _i, d) => {
          if (billboards.length >= MAX_BILLBOARDS || d <= 20 || d >= length - 20 || r() > 0.5) return;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 + 3.2);
          place(billboards, x - dz * off, z + dx * off, Math.atan2(dz * side, -dx * side));
          billboardColors.push(new THREE.Color(pick(r, TARP_COLORS)));
        });
      }
    }

    // Milestones along the highway-class roads (NH01/NH05): a concrete block about
    // every kilometre on the shoulder, facing the carriageway. (Motorway-class
    // paths are skipped above, so primary is the highway class that reaches here.)
    if (road.cls === 'primary' && milestones.length < MAX_MILESTONES) {
      sampleAlong(pts, 1000, (x, z, dx, dz, _i, d) => {
        if (milestones.length >= MAX_MILESTONES || d <= 30 || d >= length - 30) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 0.9);
        place(milestones, x - dz * off, z + dx * off, Math.atan2(dz * side, -dx * side));
      });
    }

    // Manhole covers in the carriageway of the highway-class roads (seen on NH01).
    if (road.cls === 'primary' && manholes.length < MAX_MANHOLES) {
      sampleAlong(pts, 60, (x, z, dx, dz, _i, d) => {
        if (manholes.length >= MAX_MANHOLES || !clearOfEnds(d)) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * road.width * 0.25;
        place(manholes, x - dz * off, z + dx * off, r() * Math.PI);
      });
    }

    // Direction signs at junctions on through roads: a green board pair on the
    // approach corner, facing traffic coming into the chowk.
    if ((road.cls === 'primary' || road.cls === 'secondary') && dirSigns.length < MAX_DIR_SIGNS && pts.length >= 2) {
      for (const dj of junctionDistances(pts)) {
        if (dirSigns.length >= MAX_DIR_SIGNS || r() > 0.5) continue;
        const target = dj > length / 2 ? dj - 14 : dj + 14;
        if (target < 4 || target > length - 4) continue;
        sampleAlong(pts, 2, (x, z, dx, dz, _i, d) => {
          if (Math.abs(d - target) > 1 || dirSigns.length >= MAX_DIR_SIGNS) return;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 + 1.6);
          const toward = dj > length / 2 ? 1 : -1;
          place(dirSigns, x - dz * off, z + dx * off, Math.atan2(dx * toward, dz * toward));
        }, 0);
      }
    }

    // Parked cars at the kerb edge of wider roads, aligned with the road direction.
    const parkChance = PARK_CHANCE[road.cls] ?? 0;
    if (parkChance > 0 && road.width >= 7 && cars.length < 900) {
      sampleAlong(pts, 7, (x, z, dx, dz, _i, d) => {
        if (cars.length >= 900 || !clearOfEnds(d)) return;
        const roll = r();
        if (roll < parkChance) {
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 - 1.05);
          const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
          place(cars, x - dz * off, z + dx * off, yaw);
          carColors.push(new THREE.Color(pick(r, PARKED_COLORS)));
        } else if (roll < parkChance + 0.08 && bikes.length < MAX_BIKES) {
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 - 0.45);
          const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
          place(bikes, x - dz * off, z + dx * off, yaw);
          bikeColors.push(new THREE.Color(pick(r, BIKE_COLORS)));
        }
      });
    }

    // Bazaar core kerbs: the narrow gallis (too tight for the parked-car
    // logic above) still line up with motorbikes outside the shops, and
    // gravel stones gather along the drain/shoulder line (catalogue:
    // road-edge gravel). The bus park frontage gets the same treatment —
    // bikes outside the lodges, apron gravel at the shoulder — and so do
    // the hospital streets: bikes outside the pharmacies, courtyard
    // gravel at the shoulder (catalogue: motorbike parking clusters
    // under trees) — the temple approach roads: bikes at the gate,
    // courtyard gravel at the shoulder — and Campus Rd: bikes at the
    // campus gate, maidan gravel at the shoulder. Band-gated; outside
    // the bands nothing changes.
    const roadMid = pts[Math.floor(pts.length / 2)];
    const roadInBz = inBz(roadMid[0], roadMid[1]);
    const roadInMl = inMl(roadMid[0], roadMid[1]);
    const roadInMc = inMc(roadMid[0], roadMid[1]);
    const roadInEh = inEh(roadMid[0], roadMid[1]);
    const roadInHw = inHw(roadMid[0], roadMid[1]);
    const roadInAr = inAr(roadMid[0], roadMid[1]);
    const roadInHr = inHr(roadMid[0], roadMid[1]);
    const roadInUr = inUr(roadMid[0], roadMid[1]);
    const roadInRb = inRb(roadMid[0], roadMid[1]);
    const roadInWf = inWf(roadMid[0], roadMid[1]);
    const roadInMd = inMd(roadMid[0], roadMid[1]);
    const roadInRf = inRf(roadMid[0], roadMid[1]);
    if (roadInBz || roadInMl || roadInMc || roadInEh || roadInHw || roadInAr || roadInHr || roadInUr || roadInRb || roadInWf || roadInMd || roadInRf || inBp(roadMid[0], roadMid[1]) || inBs(roadMid[0], roadMid[1]) || inHs(roadMid[0], roadMid[1]) || inTm(roadMid[0], roadMid[1]) || inCm(roadMid[0], roadMid[1]) || inMu(roadMid[0], roadMid[1]) || inDa(roadMid[0], roadMid[1])) {
      // MAH-002: a lanes-qualified road may cross the MAH-001 disc;
      // keep the disc's own kerb treatment untouched by skipping disc
      // sample points on such roads.
      const skipDisc = roadInMl && !roadInBz;
      // MAH-007: a chowk-qualified road may cross the MAH-001 disc
      // or the MAH-002 lanes rectangle (the junction is the grid's
      // NW corner); keep those areas' own kerb treatment untouched
      // by skipping their sample points on such roads.
      const skipEarlier = roadInMc && !roadInMl && !roadInBz;
      // MAH-008: an eye-qualified road may cross the MAH-002 lanes
      // (west), the AREA-004 hospital band (NE), the MAH-004
      // municipal zone (N) or other earlier zones; keep those
      // areas' own kerb treatment untouched by skipping their
      // sample points on such roads.
      const skipEarlier008 = roadInEh && !roadInBz && !roadInMl && !roadInMc
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier008 = (x: number, z: number) => inBz(x, z) || inMl(x, z) || inMc(x, z) || inBp(x, z) || inBs(x, z) || inHs(x, z) || inTm(x, z) || inCm(x, z) || inMu(x, z) || inDa(x, z);
      // MAH-009: a highway-qualified road may cross the
      // MAH-003 station rectangle, the MAH-004/005 zones or
      // other earlier zones along the corridor; keep those
      // areas' own kerb treatment untouched by skipping
      // their sample points on such roads.
      const skipEarlier009 = roadInHw && !roadInBz && !roadInMl && !roadInMc && !roadInEh
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier009 = (x: number, z: number) => inEarlier008(x, z) || inEh(x, z);
      // MAH-010: an Airport-Road-qualified road may cross the
      // MAH-002 lanes (south frontage block), the MAH-007
      // chowk disc (west end) or other earlier zones along
      // the corridor; keep those areas' own kerb treatment
      // untouched by skipping their sample points on such
      // roads.
      const skipEarlier010 = roadInAr && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier010 = (x: number, z: number) => inEarlier009(x, z) || inHw(x, z);
      // MAH-011: a Hospital-Road/Eye-Marg-qualified road may
      // cross the MAH-001/002 grid (west segment), the
      // AREA-004 hospital band (inter-road block), the
      // MAH-008 eye disc or other earlier zones along the
      // corridors; keep those areas' own kerb treatment
      // untouched by skipping their sample points on such
      // roads.
      const skipEarlier011 = roadInHr && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier011 = (x: number, z: number) => inEarlier010(x, z) || inAr(x, z);
      // MAH-012: a University/Science-Campus-qualified road
      // may cross the MAH-006 park band (Pusplal apexes),
      // the AREA-006 campus band, the MAH-011 corridors
      // (north ends) or other earlier zones along the
      // corridors; keep those areas' own kerb treatment
      // untouched by skipping their sample points on such
      // roads.
      const skipEarlier012 = roadInUr && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr && !roadInHr
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier012 = (x: number, z: number) => inEarlier011(x, z) || inHr(x, z);
      // MAH-013: a residential-lane-qualified road may cross
      // the MAH-002 lanes rect margin (Sadak 5 edge), the
      // MAH-006 park band, the AREA-006 campus band, the
      // MAH-011/012 corridors (block edges) or other earlier
      // zones along the lanes; keep those areas' own kerb
      // treatment untouched by skipping their sample points
      // on such roads.
      const skipEarlier013 = roadInRb && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr && !roadInHr && !roadInUr
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier013 = (x: number, z: number) => inEarlier012(x, z) || inUr(x, z);
      // MAH-014: a western-frontage-qualified road (the
      // Airport Rd north strip / Gobralya-18 diagonal) may
      // cross the MAH-010 Airport Rd corridor (its spine),
      // the MAH-013 west block (east of the ditch) or other
      // earlier zones along the frontage; keep those areas'
      // own kerb treatment untouched by skipping their
      // sample points on such roads.
      const skipEarlier014 = roadInWf && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr && !roadInHr && !roadInUr && !roadInRb
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier014 = (x: number, z: number) => inEarlier013(x, z) || inRb(x, z);
      // MAH-015: a canal-bridge-disc road (the side arms)
      // may cross the MAH-009 corridor band; keep the
      // corridor's own kerb treatment untouched by
      // skipping its sample points on such roads.
      const skipEarlier015 = roadInMd && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr && !roadInHr && !roadInUr && !roadInRb && !roadInWf
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier015 = (x: number, z: number) => inEarlier014(x, z) || inWf(x, z) || inHw(x, z);
      // MAH-016: a riverfront-disc road (bridge approach /
      // riverside road) may cross earlier bands; keep those
      // areas' own kerb treatment untouched by skipping
      // their sample points on such roads.
      const skipEarlier016 = roadInRf && !roadInBz && !roadInMl && !roadInMc && !roadInEh && !roadInHw && !roadInAr && !roadInHr && !roadInUr && !roadInRb && !roadInWf && !roadInMd
        && !inBp(roadMid[0], roadMid[1]) && !inBs(roadMid[0], roadMid[1]) && !inHs(roadMid[0], roadMid[1])
        && !inTm(roadMid[0], roadMid[1]) && !inCm(roadMid[0], roadMid[1]) && !inMu(roadMid[0], roadMid[1]) && !inDa(roadMid[0], roadMid[1]);
      const inEarlier016 = (x: number, z: number) => inEarlier015(x, z) || inMd(x, z);
      if (road.width >= 5.5 && bikes.length < MAX_BIKES) {
        sampleAlong(pts, 9, (x, z, dx, dz, _i, d) => {
          if (skipDisc && inBz(x, z)) return;
          if (skipEarlier && (inMl(x, z) || inBz(x, z))) return;
          if (skipEarlier008 && inEarlier008(x, z)) return;
          if (skipEarlier009 && inEarlier009(x, z)) return;
          if (skipEarlier010 && inEarlier010(x, z)) return;
          if (skipEarlier011 && inEarlier011(x, z)) return;
          if (skipEarlier012 && inEarlier012(x, z)) return;
          if (skipEarlier013 && inEarlier013(x, z)) return;
          if (skipEarlier014 && inEarlier014(x, z)) return;
          if (skipEarlier015 && inEarlier015(x, z)) return;
          if (skipEarlier016 && inEarlier016(x, z)) return;
          if (bikes.length >= MAX_BIKES || !clearOfEnds(d) || r() > 0.18) return;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 - 0.45);
          const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
          place(bikes, x - dz * off, z + dx * off, yaw);
          bikeColors.push(new THREE.Color(pick(r, BIKE_COLORS)));
        });
      }
      if (kerbStones.length < MAX_KERB_STONES) {
        sampleAlong(pts, 7, (x, z, dx, dz, _i, d) => {
          if (skipDisc && inBz(x, z)) return;
          if (skipEarlier && (inMl(x, z) || inBz(x, z))) return;
          if (skipEarlier008 && inEarlier008(x, z)) return;
          if (skipEarlier009 && inEarlier009(x, z)) return;
          if (skipEarlier010 && inEarlier010(x, z)) return;
          if (skipEarlier011 && inEarlier011(x, z)) return;
          if (skipEarlier012 && inEarlier012(x, z)) return;
          if (skipEarlier013 && inEarlier013(x, z)) return;
          if (skipEarlier014 && inEarlier014(x, z)) return;
          if (skipEarlier015 && inEarlier015(x, z)) return;
          if (skipEarlier016 && inEarlier016(x, z)) return;
          if (kerbStones.length >= MAX_KERB_STONES || !clearOfEnds(d) || r() > 0.25) return;
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 + 0.35);
          placeV(kerbStones, x - dz * off, z + dx * off, r() * Math.PI * 2, 0.7 + r() * 0.9);
          kerbStoneColors.push(new THREE.Color(pick(r, KERB_STONE_COLORS)));
        });
      }
    }
  }

  // Vendor carts cluster only at real retail frontages / food POIs (spots from buildCity):
  // one cart, sometimes two side by side along the frontage, shaded by a bright tarp or
  // an umbrella. Food POI spots may instead hold a small cafe seating cluster, and most
  // frontages get a tight row of parked motorbikes, as outside real bazaar shops.
  for (const spot of vendorSpots) {
    const r = rng(spot.seed ^ 0x3f7a1);
    const fx = Math.cos(spot.yaw), fz = -Math.sin(spot.yaw); // along the frontage
    if (spot.food && cafeSeating.length < MAX_CAFE_SEATING && r() < 0.5) {
      const yaw = spot.yaw + (r() - 0.5) * 0.6;
      place(cafeSeating, spot.x, spot.z, yaw);
      cafeColors.push(new THREE.Color(pick(r, ['#ffffff', '#f2e8d8', '#e8eef2', '#f6e3c8'])));
      if (umbrellas.length < MAX_UMBRELLAS) {
        place(umbrellas, spot.x, spot.z, yaw);
        umbrellaColors.push(new THREE.Color(pick(r, TARP_COLORS)));
      }
    } else if (carts.length < MAX_CARTS) {
      const n = r() < 0.35 ? 2 : 1;
      for (let i = 0; i < n && carts.length < MAX_CARTS; i++) {
        const along = (r() - 0.5) * 2 + i * 2.3;
        const yaw = spot.yaw + (r() - 0.5) * 0.3;
        const px = spot.x + fx * along, pz = spot.z + fz * along;
        place(carts, px, pz, yaw);
        cartColors.push(new THREE.Color(pick(r, CART_COLORS)));
        if (umbrellas.length < MAX_UMBRELLAS && r() < 0.45) {
          place(umbrellas, px, pz, yaw);
          umbrellaColors.push(new THREE.Color(pick(r, TARP_COLORS)));
        } else {
          place(tarps, px, pz, yaw);
          tarpColors.push(new THREE.Color(pick(r, TARP_COLORS)));
        }
      }
    }
    // Parked-bike cluster along the same frontage, a few metres from the cart.
    if (bikes.length < MAX_BIKES && r() < 0.55) {
      const count = 3 + Math.floor(r() * 4);
      const start = 2.6 + r() * 1.5;
      for (let i = 0; i < count && bikes.length < MAX_BIKES; i++) {
        const along = start + i * 0.85;
        place(bikes, spot.x + fx * along, spot.z + fz * along, spot.yaw + Math.PI / 2 + (r() - 0.5) * 0.25);
        bikeColors.push(new THREE.Color(pick(r, BIKE_COLORS)));
      }
    }
  }

  // Detail Round 4 post-passes (position-hash only — no RNG draws, so every
  // established placement above is byte-identical):
  // 1) ~40% of parked two-wheelers become scooters (step-through variant).
  const scooters: THREE.Matrix4[] = [];
  const scooterColors: THREE.Color[] = [];
  for (let i = bikes.length - 1; i >= 0; i--) {
    const e = bikes[i].elements;
    if (isScooterAt(e[12], e[14])) {
      scooters.push(bikes[i]);
      scooterColors.push(bikeColors[i]);
      bikes.splice(i, 1);
      bikeColors.splice(i, 1);
    }
  }
  // 2) Completion Round 3: parked cars split into the four real body
  // variants by position hash (sedan / pickup / SUV / microvan),
  // replacing the old fake scale variety. Positions and the placement
  // RNG stream are untouched; order within each variant is preserved.
  const carVariants: THREE.Matrix4[][] = [[], [], [], []];
  const carVariantColors: THREE.Color[][] = [[], [], [], []];
  cars.forEach((mm, i) => {
    const v = parkedVariantFor(mm.elements[12], mm.elements[14]);
    carVariants[v].push(mm);
    carVariantColors[v].push(carColors[i]);
  });
  // 3) Vehicle Round 1: parked two-wheelers lean on their side stands
  // (roll around the forward axis at the ground point; positions and the
  // placement RNG stream are untouched).
  {
    const p = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3();
    const leanQ = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);
    for (const list of [bikes, scooters]) {
      for (const mm of list) {
        mm.decompose(p, qq, ss);
        leanQ.setFromAxisAngle(zAxis, parkedLeanFor(p.x, p.z));
        qq.multiply(leanQ);
        mm.compose(p, qq, ss);
      }
    }
  }

  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: THREE.Color[]) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => inst.setMatrixAt(i, mm));
    colors?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  };
  // DETAIL ROUND 6: per-instance weathering colours for benches, bus
  // stops and manholes (position-hash post-pass like the R5 bins — no
  // RNG draws, placements untouched). Instance colours multiply the
  // material colour, so values hover around 1.0.
  const weatherColors = (list: THREE.Matrix4[], salt: number, rusty = false) => list.map((mm) => {
    const h = positionHash(mm.elements[12] * 1.7 + salt, mm.elements[14] * 1.3 - salt * 0.7);
    const v = 0.82 + 0.3 * h;
    const c = new THREE.Color().setRGB(v * 1.02, v, v * 0.96);
    if (rusty && h > 0.62) c.setRGB(v * 1.18, v * 0.92, v * 0.78); // rust-brown subset
    return c;
  });
  add('detail-benches', benchGeometry(), new THREE.MeshLambertMaterial({ color: '#6d5a44' }), benches, weatherColors(benches, 11.3));
  // Detail Round 5: per-bin weathering colours by position hash — a
  // post-pass over the placed matrices, so the placement RNG streams
  // (and every established position) are untouched.
  const binColors = bins.map((mm) => new THREE.Color(BIN_COLORS[Math.floor(positionHash(mm.elements[12] * 1.3 + 7.7, mm.elements[14] * 0.9 - 3.1) * BIN_COLORS.length) % BIN_COLORS.length]));
  add('detail-dustbins', binGeometry(), new THREE.MeshLambertMaterial(), bins, binColors);
  // Vehicle Round 1: parked cars get the same fragment detail as moving
  // traffic (glass gradient/interior, seams, lamps, dust) — geometry and
  // placements unchanged. Completion Round 3: four body-variant meshes
  // (sedan keeps the original name; parked glass stays opaque).
  const PARKED_CAR_NAMES = ['detail-parked-cars', 'detail-parked-cars-pickup', 'detail-parked-cars-suv', 'detail-parked-cars-van'];
  for (let v = 0; v < 4; v++) {
    add(PARKED_CAR_NAMES[v], parkedVariantGeometry(v), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'car', false, v), carVariants[v], carVariantColors[v]);
  }
  add('detail-parked-bikes', bikeGeometry(), new THREE.MeshLambertMaterial(), bikes, bikeColors);
  add('detail-parked-scooters', scooterGeometry(), new THREE.MeshLambertMaterial(), scooters, scooterColors);
  add('detail-bus-stops', busStopGeometry(), new THREE.MeshLambertMaterial({ color: '#5f6a72' }), busStops, weatherColors(busStops, 23.9));
  add('detail-vendor-carts', cartGeometry(), new THREE.MeshLambertMaterial(), carts, cartColors);
  add('detail-vendor-tarps', tarpGeometry(), new THREE.MeshLambertMaterial(), tarps, tarpColors);
  add('detail-vendor-umbrellas', umbrellaGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), umbrellas, umbrellaColors);
  add('detail-cafe-seating', cafeSeatingGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), cafeSeating, cafeColors);
  // REALISM ROUND 3: the last unweathered prop types join the
  // per-instance weathering post-pass (speed breakers, milestones,
  // direction signs — position hash, placements untouched).
  add('detail-speed-breakers', breakerGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), breakers, weatherColors(breakers, 41.7));
  add('detail-billboards', billboardGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), billboards, billboardColors);
  add('detail-milestones', milestoneGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), milestones, weatherColors(milestones, 53.9));
  add('detail-direction-signs', directionSignGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), dirSigns, weatherColors(dirSigns, 67.3));
  add('detail-manholes', manholeGeometry(), new THREE.MeshLambertMaterial({ color: '#2e2e30' }), manholes, weatherColors(manholes, 37.1, true));
  add('detail-kerb-stones', new THREE.IcosahedronGeometry(0.14, 0).translate(0, 0.08, 0), new THREE.MeshLambertMaterial({ flatShading: true }), kerbStones, kerbStoneColors);
  return group;
}
