import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, rng } from '../data/rand';
import { BAZAAR_RADIUS, inBazaar } from './bazaar';
import { inBusPark } from './busPark';
import { inCampus } from './campus';
import { inHospital } from './hospital';
import { inMarketLanes, type MarketLanesZone } from './marketLanes';
import { inBusStation, type BusStationZone } from './busStation';
import { inMunicipal, type MunicipalZone } from './municipal';
import { inDistrictAdmin, type DistrictAdminZone } from './districtAdmin';
import { inHighwayFrontage, type HighwayZone } from './highwayFrontage';
import { inAirportRoad, type AirportRoadZone } from './airportRoad';
import { inHospitalRoad, type HospitalRoadZone } from './hospitalRoad';
import { inUniversityRoad, type UniversityRoadZone } from './universityRoad';
import { inResidentialBlocks, type ResidentialBlockZone } from './residentialBlocks';
import { inWesternFrontage, type WesternFrontageZone } from './westernFrontage';
import { inMadanChowk, type MadanZone } from './madanChowk';
import { inRiverfront, type RiverfrontZone } from './mahakaliRiverfront';
import { inTemple } from './temple';
import { MeshBuilder, sampleAlong, type XZ } from './geometry';
import type { RoadPath } from './roads';
import { patchWireSway, wireSpanSeed } from './visualPatches';

const MAX_POLES = 900;
const POLE_SPACING = 35;
/** Bazaar core: poles closer together, plus a low telecom wire — the tangled
 *  overhead wiring that dominates the gallis at ground level (catalogue). */
const BAZAAR_POLE_SPACING = 24;
const TELECOM_Y = 6.9;
const TELECOM_SAG = 0.7;
const POLE_H = 9;
/** Wire attach heights at the two crossarms. */
const WIRE_Y = [8.55, 7.85] as const;
/** Crossarm half-length: wires run at both ends of the top crossarm. */
const ARM_HALF = 0.75;
const SAG = 0.45;
/** Detail Round 5: pole-mounted telecom/junction boxes (Street View SV2
 *  character, MAH-013 notes) on a hash subset of poles — parametric. */
export const MAX_TELECOM_BOXES = 200;
/** Detail Round 5: service drops from poles to nearby houses — capped. */
export const MAX_SERVICE_DROPS = 400;
/** A house a service drop can land on: projected footprint ring + height. */
export interface HouseAnchor {
  ring: XZ[];
  height: number;
}

/** Deterministic 0–1 hash of a world position (Round 5 variation consumes
 *  no RNG draws, so every established per-road draw is preserved). */
function posHash(x: number, z: number, salt = 0): number {
  const s = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Per-pole build variation (Detail Round 5): height, crossarm length,
 * shaft thickness and a slight lean, all pure functions of position —
 * concrete poles are never identical (verified character as a class;
 * which pole leans how is parametric, flagged). Wire attach heights
 * follow hScale/armScale in the span builder below.
 */
export function poleVariation(x: number, z: number): { hScale: number; armScale: number; thickScale: number; lean: number; leanAxis: number } {
  return {
    hScale: 0.92 + posHash(x, z, 1) * 0.16,
    armScale: 0.88 + posHash(x, z, 2) * 0.24,
    thickScale: 0.92 + posHash(x, z, 3) * 0.16,
    lean: (posHash(x, z, 4) - 0.5) * 0.021, // ±0.6°
    leanAxis: posHash(x, z, 5) * Math.PI * 2,
  };
}

/** Per-span sag variety (Detail Round 5): ±35% around the base sag. */
export function sagFor(x: number, z: number, base: number): number {
  return base * (0.65 + posHash(x, z, 6) * 0.7);
}


/** Square crossarm tube along local X (Detail Round 5 trim): an open
 *  4-sided tube (8 tris) reads identically to the old 12-tri box at
 *  pole-top distance. Cross-section `thick` metres, faces axis-aligned. */
function armTube(len: number, thick: number): THREE.BufferGeometry {
  const r = thick / Math.SQRT2;
  return new THREE.CylinderGeometry(r, r, len, 4, 1, true).rotateZ(Math.PI / 2).rotateX(Math.PI / 4);
}

/** True when any segment of the road passes within the bazaar disc. */
function roadCrossesDisc(pts: XZ[], centre: XZ): boolean {
  const [cx, cz] = centre;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.min(1, Math.max(0, ((cx - ax) * dx + (cz - az) * dz) / l2));
    if (Math.hypot(cx - (ax + dx * t), cz - (az + dz * t)) <= BAZAAR_RADIUS) return true;
  }
  return false;
}

/** Concrete pole: tapered shaft with two crossarms (local x = crossarm
 *  direction). Detail Round 5 trim: crossarm boxes → square tubes,
 *  34 → 26 tris, same silhouette. */
export function poleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.13, 0.19, POLE_H, 5, 1, true).translate(0, POLE_H / 2, 0),
    armTube(1.7, 0.12).translate(0, 8.6, 0),
    armTube(1.3, 0.1).translate(0, 7.9, 0),
  ])!;
}

/**
 * Bazaar pole head: the standard pole plus a concrete plinth at the foot
 * and a short telecom bracket lower down — the cluttered pole tops of
 * the gallis, readable at street level. Detail Round 5 trim: 106 → 44
 * tris (crossarm/bracket boxes → square tubes, plinth box → capped
 * tube, insulator bumps dropped — 9 cm boxes at 8.6 m are sub-pixel
 * from the street; the wires still land on the crossarm ends).
 */
export function bazaarPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.13, 0.19, POLE_H, 5, 1, true).translate(0, POLE_H / 2, 0),
    // Concrete plinth at the foot: open square tube + cap quad.
    new THREE.CylinderGeometry(0.389, 0.389, 0.3, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.15, 0),
    new THREE.PlaneGeometry(0.55, 0.55).rotateX(-Math.PI / 2).translate(0, 0.3, 0),
    armTube(1.7, 0.12).translate(0, 8.6, 0),
    armTube(1.3, 0.1).translate(0, 7.9, 0),
    armTube(0.9, 0.08).translate(0, 6.95, 0),
  ])!;
}

/** Pole transformer: grey cylindrical can, base at y=0. Detail Round 5
 *  trim: 7 → 6 radial segments (56 → 48 tris), same silhouette. */
export function transformerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.42, 0.42, 1.15, 6).translate(0, 0.575, 0),
    new THREE.CylinderGeometry(0.46, 0.46, 0.08, 6).translate(0, 1.19, 0),
  ])!;
}

/** Telecom/junction box on a pole (Detail Round 5): flat cabinet with a
 *  conduit stub running up the shaft — SV2 character (MAH-013 notes).
 *  Base of the cabinet at y=0; the conduit rises 2.6 m above it. */
export function telecomBoxGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.5, 0.7, 0.22).translate(0, 0.35, 0),
    new THREE.BoxGeometry(0.06, 2.6, 0.06).translate(0.18, 1.95, -0.05),
  ])!;
}

interface PoleSpot {
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Round 5 per-pole variation (wire attach heights/offsets follow). */
  hScale: number;
  armScale: number;
}

/**
 * Electricity poles with sagging wire spans and pole transformers along ground-level roads —
 * the overhead wiring seen on every street in Mahendranagar. Poles sit on the sidewalk side
 * (one side per road), wires connect consecutive poles of the same road. Everything is
 * instanced or merged ('detail-' names, so the distance toggling in CityScene applies),
 * deterministic per road id, and hard-capped. Visual only — no colliders.
 */
export function buildPowerDetails(paths: RoadPath[], bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null, highwayZone: HighwayZone | null = null, airportZone: AirportRoadZone | null = null, hospitalRoadZone: HospitalRoadZone | null = null, universityZone: UniversityRoadZone | null = null, residentialZone: ResidentialBlockZone | null = null, westernZone: WesternFrontageZone | null = null, houses: HouseAnchor[] = [], madanZone: MadanZone | null = null, riverfrontZone: RiverfrontZone | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powerDetails';
  const poles: THREE.Matrix4[] = [];
  const bazaarPoles: THREE.Matrix4[] = [];
  const transformers: THREE.Matrix4[] = [];
  const telecomBoxes: THREE.Matrix4[] = [];
  const poleTotal = () => poles.length + bazaarPoles.length;

  // Detail Round 5 service drops: spatial hash of house anchors (20 m
  // cells) so each pole can find its nearest house wall cheaply. Empty
  // when no anchors are passed — drops simply never derive.
  const HOUSE_CELL = 20;
  const houseGrid = new Map<string, HouseAnchor[]>();
  for (const h of houses) {
    if (h.ring.length < 3 || h.height < 2.5) continue;
    let cx = 0, cz = 0;
    for (const [x, z] of h.ring) { cx += x; cz += z; }
    const key = `${Math.floor(cx / h.ring.length / HOUSE_CELL)},${Math.floor(cz / h.ring.length / HOUSE_CELL)}`;
    const list = houseGrid.get(key);
    if (list) list.push(h); else houseGrid.set(key, [h]);
  }
  /** Nearest point on any house ring within `maxDist` of (x, z). */
  const nearestHouseWall = (x: number, z: number, maxDist: number): { x: number; z: number; height: number } | null => {
    let best: { x: number; z: number; height: number } | null = null;
    let bestD = maxDist;
    const gx = Math.floor(x / HOUSE_CELL), gz = Math.floor(z / HOUSE_CELL);
    for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) {
      const list = houseGrid.get(`${ix},${iz}`);
      if (!list) continue;
      for (const h of list) {
        for (let i = 0; i < h.ring.length; i++) {
          const [ax, az] = h.ring[i];
          const [bx, bz] = h.ring[(i + 1) % h.ring.length];
          const dx = bx - ax, dz = bz - az;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          const px = ax + dx * t, pz = az + dz * t;
          const d = Math.hypot(x - px, z - pz);
          if (d < bestD) { bestD = d; best = { x: px, z: pz, height: h.height }; }
        }
      }
    }
    return best;
  };
  let serviceDrops = 0;

  // Junction vertices (graph degree ≥ 3, same counting as streetDetails):
  // in the bazaar band, poles near a chowk carry the transformer cans.
  const nodeDegree = new Map<string, number>();
  const nodeKey = (p: [number, number]) => `${Math.round(p[0])},${Math.round(p[1])}`;
  for (const { pts } of paths) {
    if (pts.length < 2) continue;
    pts.forEach((p, i) => {
      const ends = i === 0 || i === pts.length - 1 ? 1 : 2;
      nodeDegree.set(nodeKey(p), (nodeDegree.get(nodeKey(p)) ?? 0) + ends);
    });
  }
  const junctions: [number, number][] = [];
  for (const [k, deg] of nodeDegree) {
    if (deg < 3) continue;
    const [x, z] = k.split(',').map(Number);
    junctions.push([x, z]);
  }
  const nearJunction = (x: number, z: number) => junctions.some(([jx, jz]) => Math.hypot(jx - x, jz - z) < 10);
  const wires = new MeshBuilder().setColor('#26282c');
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));
  // Round 5: pole placement with per-pole variation — height/arm/thickness
  // scale plus a slight lean (tilt around a hash-chosen horizontal axis).
  const tiltQ = new THREE.Quaternion();
  const placePole = (list: THREE.Matrix4[], x: number, z: number, yaw: number, v: ReturnType<typeof poleVariation>) => {
    tiltQ.setFromAxisAngle(new THREE.Vector3(Math.sin(v.leanAxis), 0, Math.cos(v.leanAxis)), v.lean);
    const qq = new THREE.Quaternion().setFromAxisAngle(up, yaw).multiply(tiltQ);
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), qq, new THREE.Vector3(v.armScale, v.hScale, v.thickScale)));
  };

  // One sagging wire span between two attach points (thin vertical ribbon,
  // 3 segments). Round 5: per-end heights (pole height variation) and
  // per-span sag variety from the span midpoint hash.
  const span = (ax: number, az: number, ay: number, bx: number, bz: number, by: number, baseSag = SAG) => {
    const sag = sagFor((ax + bx) / 2, (az + bz) / 2, baseSag);
    const pts: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      pts.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t - sag * 4 * t * (1 - t), z: az + (bz - az) * t });
    }
    // ROUND 126: per-span phase bucket from the midpoint hash (no
    // rng draws); seeds pin both attach ends, mid-span sways.
    const phaseBucket = Math.floor(posHash((ax + bx) / 2, (az + bz) / 2, 9) * 64);
    for (let i = 0; i < 3; i++) {
      const a = pts[i], b = pts[i + 1];
      const sa = wireSpanSeed(i / 3, phaseBucket);
      const sb = wireSpanSeed((i + 1) / 3, phaseBucket);
      wires.quadS(
        { x: a.x, y: a.y, z: a.z },
        { x: b.x, y: b.y, z: b.z },
        { x: b.x, y: b.y - 0.05, z: b.z },
        { x: a.x, y: a.y - 0.05, z: a.z },
        sa, sb, sb, sa,
      );
    }
  };

  for (const { road, pts, heights, length } of paths) {
    if (poleTotal() >= MAX_POLES) break;
    if (road.tunnel || heights.some((y) => y > 0.8)) continue;
    if (road.cls === 'path' || road.cls === 'service' || road.cls === 'motorway') continue;
    const r = rng(hashString(road.id) ^ 0x5eed90);
    const side = r() < 0.5 ? 1 : -1;
    const off = side * (road.width / 2 + 0.9);
    // Bazaar-, bus-park-, hospital-, temple- and campus-band roads
    // (midpoint inside a band) get the dense treatment: closer poles
    // with detailed heads, an extra low telecom wire, and transformers
    // anchored to junction poles. The bus park's NH01 frontage and
    // Hospital Link carry the same tangled overhead wiring (catalogue:
    // poles on every main road).
    const mid = pts[Math.floor(pts.length / 2)];
    // MAH-002: the lanes band wraps around the MAH-001 disc, so a road
    // whose midpoint sits in the lanes but which crosses the disc would
    // otherwise change pole spacing inside the disc too. Those roads
    // keep their pre-MAH-002 treatment whole (the disc stays untouched;
    // their lanes portions keep standard spacing).
    const lanesBand = inMarketLanes(mid[0], mid[1], marketLanesZone, bazaarCentre)
      && !(bazaarCentre && roadCrossesDisc(pts, bazaarCentre));
    // MAH-003: roads inside the station rectangle (Campus Rd frontage,
    // Adarsh road, the highway edge) get the same dense detailed poles
    // as the bus-park disc. MAH-004: the municipal frontages (Airport
    // Rd, Street-1, Hospital Link, City Hall Road) get them too.
    // MAH-009: the NH01 corridor gets the same dense detailed
    // poles (imagery: concrete poles both sides, denser in
    // the east segment, dense wire bundles, H-pole
    // transformer at the Hospital Link junction — the
    // junction-anchored transformer rule below). Yields to
    // every earlier band (already-banded roads unchanged).
    // MAH-010: the Airport Rd corridor gets the same dense
    // detailed poles (imagery: concrete poles both sides,
    // dense wire bundles, transformers at Madann + Street-1
    // — the junction-anchored transformer rule below).
    // Yields to every earlier band (already-banded roads
    // unchanged; the lanes band already covers the road
    // west of Street-1 via the grid rectangle).
    // MAH-011: the Hospital Road + Eye Marg corridors get
    // the same dense detailed poles (imagery: concrete
    // poles both sides at Hospital Chowk, predominantly
    // S/E elsewhere, dense wire bundles — the
    // junction-anchored transformer rule below). Yields to
    // every earlier band (already-banded roads unchanged;
    // the lanes band already covers the grid segment).
    // MAH-012: the University Road + Science Campus Road
    // corridors get the same dense detailed poles (ground
    // furniture is UNVERIFIED in the imagery study — poles
    // follow the generic corridor rule, positions are
    // data-anchored spacing, never surveyed). Yields to
    // every earlier band (already-banded roads unchanged;
    // the AREA-006 campus band already covers the maidan
    // frontage where it applies).
    // MAH-013: the residential lanes get the same dense
    // detailed poles (poles + dense overhead wires + pole
    // lights verified at the study's 3 Street View points;
    // positions elsewhere are data-anchored spacing, never
    // surveyed). Yields to every earlier band
    // (already-banded roads unchanged).
    const inBand = inBazaar(mid[0], mid[1], bazaarCentre) || lanesBand || inBusPark(mid[0], mid[1], busParkCentre) || inBusStation(mid[0], mid[1], busStationZone) || inMunicipal(mid[0], mid[1], municipalZone) || inDistrictAdmin(mid[0], mid[1], districtAdminZone) || inHospital(mid[0], mid[1], hospitalCentre) || inTemple(mid[0], mid[1], templeCentre) || inCampus(mid[0], mid[1], campusCentre) || inHighwayFrontage(mid[0], mid[1], highwayZone) || inAirportRoad(mid[0], mid[1], airportZone) || inHospitalRoad(mid[0], mid[1], hospitalRoadZone) || inUniversityRoad(mid[0], mid[1], universityZone) || inResidentialBlocks(mid[0], mid[1], residentialZone) || inWesternFrontage(mid[0], mid[1], westernZone) || inMadanChowk(mid[0], mid[1], madanZone) || inRiverfront(mid[0], mid[1], riverfrontZone);
    const spacing = inBand ? BAZAAR_POLE_SPACING : POLE_SPACING;
    let prev: PoleSpot | null = null;
    sampleAlong(pts, spacing, (x, z, dx, dz, _i, d) => {
      if (poleTotal() >= MAX_POLES || d <= 5 || d >= length - 5) return;
      const px = x - dz * off, pz = z + dx * off;
      // Crossarm (local x) ends up perpendicular to the road with this yaw.
      // Round 5: per-pole variation from position hash (no RNG draws).
      const v = poleVariation(px, pz);
      placePole(inBand ? bazaarPoles : poles, px, pz, Math.atan2(dx, dz), v);
      const wantsTransformer = inBand ? nearJunction(px, pz) || r() < 0.2 : r() < 0.12;
      if (wantsTransformer) {
        // Transformer can mounted on the road-facing side of the pole.
        place(transformers, px + dz * side * 0.35, 6.3 * v.hScale, pz - dx * side * 0.35, Math.atan2(dx, dz));
      }
      // Round 5: telecom/junction box on a hash subset of poles, facing
      // the road at ~3.1 m (SV2 character; parametric, flagged).
      if (telecomBoxes.length < MAX_TELECOM_BOXES && posHash(px, pz, 7) < 0.15) {
        place(telecomBoxes, px + dz * side * 0.24, 3.1 * v.hScale, pz - dx * side * 0.24, Math.atan2(dx, dz));
      }
      // Round 5: service drop to the nearest house wall within 18 m on a
      // hash subset of poles — the last-metre wires over every lane.
      // Topology stays pole-to-house only; no network is invented.
      if (serviceDrops < MAX_SERVICE_DROPS && posHash(px, pz, 8) < 0.55) {
        const wall = nearestHouseWall(px, pz, 18);
        if (wall) {
          span(px, pz, 6.4 * v.hScale, wall.x, wall.z, Math.max(2.6, Math.min(4.6, wall.height * 0.7)), 0.35);
          serviceDrops++;
        }
      }
      if (prev) {
        for (const end of [-ARM_HALF, ARM_HALF]) {
          span(prev.x - prev.dz * end * prev.armScale, prev.z + prev.dx * end * prev.armScale, WIRE_Y[0] * prev.hScale, px - dz * end * v.armScale, pz + dx * end * v.armScale, WIRE_Y[0] * v.hScale);
        }
        span(prev.x, prev.z, WIRE_Y[1] * prev.hScale, px, pz, WIRE_Y[1] * v.hScale);
        if (inBand) {
          // Low telecom cable with a deeper sag — the tangled layer.
          span(prev.x, prev.z, TELECOM_Y * prev.hScale, px, pz, TELECOM_Y * v.hScale, TELECOM_SAG);
        }
      }
      prev = { x: px, z: pz, dx, dz, hScale: v.hScale, armScale: v.armScale };
    });
  }

  // Round 5 materials polish: per-instance weathering tint (grey
  // multiplier 0.82–1.06 from the instance position hash) so concrete
  // and metal furniture never reads as one flat colour.
  const weatherTint = new THREE.Color();
  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], weatherSalt?: number) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => {
      inst.setMatrixAt(i, mm);
      if (weatherSalt !== undefined) {
        const t = 0.82 + posHash(mm.elements[12], mm.elements[14], weatherSalt) * 0.24;
        inst.setColorAt(i, weatherTint.setRGB(t, t * 0.99, t * 0.96));
      }
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  };
  add('detail-power-poles', poleGeometry(), new THREE.MeshLambertMaterial({ color: '#a9a49a' }), poles, 11);
  add('detail-power-poles-bazaar', bazaarPoleGeometry(), new THREE.MeshLambertMaterial({ color: '#a9a49a' }), bazaarPoles, 11);
  add('detail-transformers', transformerGeometry(), new THREE.MeshLambertMaterial({ color: '#7d848c' }), transformers, 12);
  add('detail-telecom-boxes', telecomBoxGeometry(), new THREE.MeshLambertMaterial({ color: '#5d6d63' }), telecomBoxes, 13);
  if (!wires.empty) {
    const wireMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    patchWireSway(wireMat); // ROUND 126: spans ride the shared wind
    const m = new THREE.Mesh(wires.build(true), wireMat);
    m.name = 'detail-power-wires';
    group.add(m);
  }
  return group;
}
