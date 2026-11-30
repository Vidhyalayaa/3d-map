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
import { inTemple } from './temple';
import { MeshBuilder, sampleAlong, type XZ } from './geometry';
import type { RoadPath } from './roads';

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

/** Concrete pole: tapered shaft with two crossarms (local x = crossarm direction). */
function poleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.13, 0.19, POLE_H, 5, 1, true).translate(0, POLE_H / 2, 0),
    new THREE.BoxGeometry(1.7, 0.12, 0.12).translate(0, 8.6, 0),
    new THREE.BoxGeometry(1.3, 0.1, 0.1).translate(0, 7.9, 0),
  ])!;
}

/**
 * Bazaar pole head: the standard pole plus insulator bumps on both crossarms
 * (where the wires actually attach) and a short telecom bracket lower down —
 * the cluttered pole tops of the gallis, readable at street level.
 */
function bazaarPoleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.13, 0.19, POLE_H, 5, 1, true).translate(0, POLE_H / 2, 0),
    // Concrete foundation block at the foot.
    new THREE.BoxGeometry(0.55, 0.3, 0.55).translate(0, 0.15, 0),
    new THREE.BoxGeometry(1.7, 0.12, 0.12).translate(0, 8.6, 0),
    new THREE.BoxGeometry(1.3, 0.1, 0.1).translate(0, 7.9, 0),
    new THREE.BoxGeometry(0.9, 0.08, 0.08).translate(0, 6.95, 0),
  ];
  for (const x of [-ARM_HALF, ARM_HALF]) {
    parts.push(new THREE.BoxGeometry(0.09, 0.16, 0.09).translate(x, 8.72, 0));
    parts.push(new THREE.BoxGeometry(0.09, 0.14, 0.09).translate(x * 0.8, 8.01, 0));
  }
  return mergeGeometries(parts)!;
}

/** Pole transformer: grey cylindrical can, base at y=0. */
function transformerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.42, 0.42, 1.15, 7).translate(0, 0.575, 0),
    new THREE.CylinderGeometry(0.46, 0.46, 0.08, 7).translate(0, 1.19, 0),
  ])!;
}

interface PoleSpot {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/**
 * Electricity poles with sagging wire spans and pole transformers along ground-level roads —
 * the overhead wiring seen on every street in Mahendranagar. Poles sit on the sidewalk side
 * (one side per road), wires connect consecutive poles of the same road. Everything is
 * instanced or merged ('detail-' names, so the distance toggling in CityScene applies),
 * deterministic per road id, and hard-capped. Visual only — no colliders.
 */
export function buildPowerDetails(paths: RoadPath[], bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null, highwayZone: HighwayZone | null = null, airportZone: AirportRoadZone | null = null, hospitalRoadZone: HospitalRoadZone | null = null, universityZone: UniversityRoadZone | null = null, residentialZone: ResidentialBlockZone | null = null, westernZone: WesternFrontageZone | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powerDetails';
  const poles: THREE.Matrix4[] = [];
  const bazaarPoles: THREE.Matrix4[] = [];
  const transformers: THREE.Matrix4[] = [];
  const poleTotal = () => poles.length + bazaarPoles.length;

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

  // One sagging wire span between two attach points (thin vertical ribbon, 3 segments).
  const span = (ax: number, az: number, bx: number, bz: number, y: number, sag = SAG) => {
    const pts: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      pts.push({ x: ax + (bx - ax) * t, y: y - sag * 4 * t * (1 - t), z: az + (bz - az) * t });
    }
    for (let i = 0; i < 3; i++) {
      const a = pts[i], b = pts[i + 1];
      wires.quad(
        { x: a.x, y: a.y, z: a.z },
        { x: b.x, y: b.y, z: b.z },
        { x: b.x, y: b.y - 0.05, z: b.z },
        { x: a.x, y: a.y - 0.05, z: a.z },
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
    const inBand = inBazaar(mid[0], mid[1], bazaarCentre) || lanesBand || inBusPark(mid[0], mid[1], busParkCentre) || inBusStation(mid[0], mid[1], busStationZone) || inMunicipal(mid[0], mid[1], municipalZone) || inDistrictAdmin(mid[0], mid[1], districtAdminZone) || inHospital(mid[0], mid[1], hospitalCentre) || inTemple(mid[0], mid[1], templeCentre) || inCampus(mid[0], mid[1], campusCentre) || inHighwayFrontage(mid[0], mid[1], highwayZone) || inAirportRoad(mid[0], mid[1], airportZone) || inHospitalRoad(mid[0], mid[1], hospitalRoadZone) || inUniversityRoad(mid[0], mid[1], universityZone) || inResidentialBlocks(mid[0], mid[1], residentialZone) || inWesternFrontage(mid[0], mid[1], westernZone);
    const spacing = inBand ? BAZAAR_POLE_SPACING : POLE_SPACING;
    let prev: PoleSpot | null = null;
    sampleAlong(pts, spacing, (x, z, dx, dz, _i, d) => {
      if (poleTotal() >= MAX_POLES || d <= 5 || d >= length - 5) return;
      const px = x - dz * off, pz = z + dx * off;
      // Crossarm (local x) ends up perpendicular to the road with this yaw.
      place(inBand ? bazaarPoles : poles, px, 0, pz, Math.atan2(dx, dz));
      const wantsTransformer = inBand ? nearJunction(px, pz) || r() < 0.2 : r() < 0.12;
      if (wantsTransformer) {
        // Transformer can mounted on the road-facing side of the pole.
        place(transformers, px + dz * side * 0.35, 6.3, pz - dx * side * 0.35, Math.atan2(dx, dz));
      }
      if (prev) {
        for (const end of [-ARM_HALF, ARM_HALF]) {
          span(prev.x - prev.dz * end, prev.z + prev.dx * end, px - dz * end, pz + dx * end, WIRE_Y[0]);
        }
        span(prev.x, prev.z, px, pz, WIRE_Y[1]);
        if (inBand) {
          // Low telecom cable with a deeper sag — the tangled layer.
          span(prev.x, prev.z, px, pz, TELECOM_Y, TELECOM_SAG);
        }
      }
      prev = { x: px, z: pz, dx, dz };
    });
  }

  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => inst.setMatrixAt(i, mm));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  };
  add('detail-power-poles', poleGeometry(), new THREE.MeshLambertMaterial({ color: '#a9a49a' }), poles);
  add('detail-power-poles-bazaar', bazaarPoleGeometry(), new THREE.MeshLambertMaterial({ color: '#a9a49a' }), bazaarPoles);
  add('detail-transformers', transformerGeometry(), new THREE.MeshLambertMaterial({ color: '#7d848c' }), transformers);
  if (!wires.empty) {
    const m = new THREE.Mesh(wires.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.name = 'detail-power-wires';
    group.add(m);
  }
  return group;
}
