import * as THREE from 'three';
import type { RegionProfile } from '../regions';
import { MovingObstacleIndex, shouldYieldToPlayerAt, type TrafficPlayer } from './movingObstacles';
import { vehiclePathOffset } from './trafficSide';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../data/rand';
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
}

/** Skin tones across the local range; walkers are split across one mesh per tone. */
const WALKER_SKINS = ['#b07a52', '#8a5a3b'];

/** Kinds whose rider/driver head is bare skin (moto riders wear helmets): split per skin tone. */
const SKIN_KINDS = new Set<VehicleKind>(['bicycle', 'tempu']);
const bodyKeyOf = (kind: VehicleKind, skin: number) => (SKIN_KINDS.has(kind) ? `${kind}:${skin}` : `${kind}:0`);

/** Length (m) of each kind, for headlights and spacing. */
const LENGTH: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
const WIDTH: Record<VehicleKind, number> = { moto: .46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: .42, tempu: 1.35 };
const PACE: Record<VehicleKind, number> = { moto: 1, car: 1.05, bus: 0.75, truck: 0.8, bicycle: 0.45, tempu: 0.7 };

/** Box with its base at y0, centred on x/z, with one vertex colour; no bottom face (never seen). */
function box(w: number, h: number, l: number, y0: number, z = 0, shade = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l).translate(0, y0 + h / 2, z).toNonIndexed();
  // BoxGeometry faces: +x, -x, +y, -y, +z, -z (6 vertices each once non-indexed); drop -y.
  const pos = g.getAttribute('position').array as Float32Array;
  const nor = g.getAttribute('normal').array as Float32Array;
  const keep = (a: Float32Array) => new Float32Array([...a.slice(0, 18 * 3), ...a.slice(24 * 3)]);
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
  return out;
}



/** Like box(), but keeps its own colour (glass, tyres, skin, helmets) instead of the instance colour. */
function fixed(w: number, h: number, l: number, y0: number, z: number, hex: string): THREE.BufferGeometry {
  const g = box(w, h, l, y0, z);
  const c = new THREE.Color(hex);
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, c.r, c.g, c.b);
  (g.getAttribute('tint').array as Float32Array).fill(0);
  return g;
}

/** Like box(), but tint=2: the dark desaturated derivative of the instance
 *  colour (trousers under a coloured shirt — Detail Round 4). Vertex colour
 *  keeps box()'s dust gradient, so the result is tintCol × dust. */
function trousersBox(w: number, h: number, l: number, y0: number, z = 0): THREE.BufferGeometry {
  const g = box(w, h, l, y0, z);
  (g.getAttribute('tint').array as Float32Array).fill(2);
  return g;
}

/**
 * Pedestrian body (Detail Round 4): trousers (tint=2, varied per person),
 * shirt + arms (tint=1 instance colour), skin-tone head. The bag variant
 * adds a dark backpack box. 50 tris plain / 60 with bag (was 30).
 */
export function walkerGeometry(skin: string, bag: boolean): THREE.BufferGeometry {
  const parts = [
    trousersBox(0.4, 0.85, 0.26, 0.0, 0),
    box(0.46, 0.6, 0.28, 0.85, 0),
    box(0.09, 0.52, 0.11, 0.92, 0).translate(-0.28, 0, 0),
    box(0.09, 0.52, 0.11, 0.92, 0).translate(0.28, 0, 0),
    fixed(0.24, 0.26, 0.24, 1.47, 0, skin),
  ];
  if (bag) parts.push(fixed(0.32, 0.42, 0.15, 0.95, -0.22, '#3a3f47'));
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
export function applyTint(mat: THREE.Material) {
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;')
      .replace(
        '#include <color_vertex>',
        `vColor = vec4(1.0);
        #ifdef USE_COLOR
          vColor.rgb *= color.rgb;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vec3 tintCol = mix(vec3(1.0), instanceColor.rgb, clamp(tint, 0.0, 1.0));
          if (tint > 1.5) {
            float tintGrey = dot(instanceColor.rgb, vec3(0.333));
            tintCol = mix(instanceColor.rgb, vec3(tintGrey), 0.7) * 0.42;
          }
          vColor.rgb *= tintCol;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'tinted-' + mat.type;
  return mat;
}

const GLASS = '#10141c', TYRE = '#131315', SKIN = '#c99a7a', HELMET = '#e6e6e6';

/** Low-poly models, one per kind; the instance colour tints the shade 1 parts.
 *  Detail Round 4 additions (same meshes, no new draw calls): rider legs on
 *  moto/bicycle, blank red plates on cars (no readable text invented), bus
 *  underbody + blank destination box, truck cargo takes the cab colour
 *  (shade 0.82) instead of one fixed pale, tempu rear passengers. */
export function vehicleGeometry(kind: VehicleKind, skin: string = SKIN): THREE.BufferGeometry {
  switch (kind) {
    case 'moto':
      // Dark bike with wheels; rider = torso in a coloured shirt, arms reaching forward
      // to the handlebar, light helmet, legs angled down to the pegs either side.
      return mergeGeometries([
        fixed(0.42, 0.85, 1.8, 0.0, 0, '#2f3238'),
        box(0.46, 0.62, 0.36, 0.85, -0.12),
        box(0.44, 0.14, 0.55, 1.15, 0.18),
        fixed(0.3, 0.3, 0.32, 1.47, -0.08, HELMET),
        fixed(0.1, 0.55, 0.12, 0, 0, '#2d3138').rotateX(0.7).translate(-0.24, 0.45, 0.1),
        fixed(0.1, 0.55, 0.12, 0, 0, '#2d3138').rotateX(0.7).translate(0.24, 0.45, 0.1),
      ])!;
    case 'bicycle':
      // Frame slab, rider torso + head, legs frozen mid-pedal (one forward,
      // one back — reads as pedalling at street distance).
      return mergeGeometries([
        fixed(0.1, 0.8, 1.65, 0.0, 0, '#3a3a3a'),
        box(0.42, 0.62, 0.3, 0.85, -0.15),
        fixed(0.24, 0.26, 0.26, 1.47, -0.1, skin),
        fixed(0.11, 0.52, 0.13, 0, 0, '#2d3138').rotateX(0.55).translate(-0.1, 0.55, 0.02),
        fixed(0.11, 0.52, 0.13, 0, 0, '#2d3138').rotateX(-0.55).translate(0.1, 0.55, -0.18),
      ])!;
    case 'car':
      // Painted body and roof, dark glass cabin, one dark underbody slab for the tyres
      // (reads the same as two axle boxes at street distance, 12 tris cheaper),
      // blank red plates front/rear (Nepal plates are red; no text invented).
      return mergeGeometries([
        box(1.8, 0.62, 4.3, 0.32),
        fixed(1.62, 0.55, 2.25, 0.94, -0.2, GLASS),
        box(1.56, 0.08, 1.9, 1.49, -0.25),
        fixed(1.9, 0.6, 3.32, 0.0, 0, TYRE),
        fixed(0.52, 0.13, 0.03, 0.42, 2.16, '#a52a2a'),
        fixed(0.52, 0.13, 0.03, 0.42, -2.16, '#a52a2a'),
      ])!;
    case 'bus':
      // Two-tone like Nepal's local buses: painted lower body, dark window band,
      // pale roof that stays pale whatever the livery colour is, dark underbody
      // slab, blank pale destination box on the front (no text invented).
      return mergeGeometries([
        box(2.5, 1.3, 11, 0.35),
        fixed(2.52, 1.0, 10.4, 1.65, 0.1, GLASS),
        fixed(2.5, 0.4, 11, 2.65, 0, '#e9e7e0'),
        fixed(2.4, 0.35, 10.2, 0.0, 0, TYRE),
        fixed(1.1, 0.35, 0.06, 2.05, 5.52, '#e9e7e0'),
      ])!;
    case 'truck':
      // Cab + glass, cargo box in the cab colour at shade 0.82 (painted cargo
      // bodies are the local norm; the old fixed pale read as one fleet).
      return mergeGeometries([box(2.3, 1.2, 2.1, 0.5, 2.65), fixed(2.32, 0.7, 1.9, 1.7, 2.7, GLASS), box(2.4, 2.6, 5.2, 0.55, -1.2, 0.82), fixed(2.5, 0.75, 7.0, 0.0, 0.4, TYRE)])!;
    case 'tempu':
      // E-rickshaw: boxy three-wheeler, open sides under a canopy, driver up front (+z),
      // two passengers on the rear bench (tint=2 clothing, skin-tone heads).
      // Proportions follow the player tuktuk in rideVehicles.ts (1.3 m wide, ~2.4 m long,
      // canopy top ~1.95 m).
      return mergeGeometries([
        box(1.3, 0.5, 2.2, 0.35, -0.05),
        box(0.78, 0.38, 0.4, 0.5, 1.12),
        fixed(1.1, 0.5, 0.06, 1.05, 0.92, GLASS),
        box(1.42, 0.09, 1.95, 1.86, -0.12, 0.8),
        fixed(0.05, 0.85, 0.05, 0.85, 0.8, '#2f3238').translate(-0.62, 0, 0),
        fixed(0.05, 0.85, 0.05, 0.85, 0.8, '#2f3238').translate(0.62, 0, 0),
        fixed(0.05, 0.85, 0.05, 0.85, -1.0, '#2f3238').translate(-0.62, 0, 0),
        fixed(0.05, 0.85, 0.05, 0.85, -1.0, '#2f3238').translate(0.62, 0, 0),
        fixed(1.36, 0.5, 0.45, 0.0, 0.78, TYRE),
        fixed(1.36, 0.5, 0.45, 0.0, -0.82, TYRE),
        box(0.42, 0.55, 0.3, 0.85, 0.62),
        fixed(0.24, 0.26, 0.24, 1.42, 0.62, skin),
        trousersBox(0.4, 0.5, 0.26, 0.85, -0.55).translate(-0.32, 0, 0),
        trousersBox(0.4, 0.5, 0.26, 0.85, -0.55).translate(0.32, 0, 0),
        fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(-0.32, 0, 0),
        fixed(0.22, 0.24, 0.22, 1.37, -0.55, skin).translate(0.32, 0, 0),
      ])!;
  }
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

/** Parked cars are static dressing: same silhouette as the traffic car minus the
 * separate roof slab (30 tris instead of 40), which funds richer tree crowns. */
export function parkedCarGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    box(1.8, 0.62, 4.3, 0.32),
    fixed(1.62, 0.62, 2.25, 0.94, -0.2, GLASS),
    fixed(1.9, 0.6, 3.32, 0.0, 0, TYRE),
  ])!;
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
  readonly trains: THREE.InstancedMesh | null = null;
  readonly overlay: THREE.Mesh | null = null;
  private vehicles: Vehicle[] = [];
  private people: Walker[] = [];
  private ends = new Map<string, { path: number; atStart: boolean }[]>();
  private trainState: { path: number; d: number; dir: 1 | -1; speed: number }[] = [];
  private overlayRanges: { path: number; start: number; count: number }[] = [];
  /** Per path: share of its peak load shown now, and speed ratio. */
  private ratio: Float32Array;
  private speedRatio: Float32Array;
  private boost: Float32Array;
  private peak: Float32Array;
  private night = 0;
  private walk = 0.5;
  private r = rng(99);
  private tmp = new THREE.Object3D();
  private pos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private localFocus = new THREE.Vector3();
  /** Frame counter for half-rate integration of far vehicles. */
  private frame = 0;
  /** Per body-mesh packed-instance counters, reset each frame (no per-frame Map). */
  private writtenCount: Record<string, number> = {};
  private colorChanged: Record<string, boolean> = {};
  private obstaclePosition=new THREE.Vector3();
  private obstacleDirection=new THREE.Vector3();
  private obstacleScale=new THREE.Vector3();
  private obstacles=new MovingObstacleIndex();

  blocksCircle(x:number,z:number,radius:number):boolean {return this.obstacles.blocksCircle(x,z,radius);}
  stats = { vehicles: 0, segments: 0, flow: 1, people: 0, byKind: {} as Record<VehicleKind, number>, observed: 0 };

  /**
   * @param attractors local x/z of markets, schools, hospitals… (raise traffic nearby)
   * @param maxVehicles cap on simulated vehicles (fewer on phones)
   */
  constructor(readonly paths: RoadPath[], private readonly rails: RailPath[], attractors: XZ[] = [], maxVehicles = 2400, maxPeople = 700, private readonly drivingSide: RegionProfile['drivingSide'] = 'right', private readonly bazaarCentre: XZ | null = null, private readonly marketLanesZone: MarketLanesZone | null = null, private readonly busStationZone: BusStationZone | null = null, private readonly municipalZone: MunicipalZone | null = null, private readonly districtAdminZone: DistrictAdminZone | null = null, private readonly mahParksZone: MahendraParksZone | null = null, private readonly chowkZone: MadannChowkZone | null = null, private readonly eyeHospitalZone: EyeHospitalZone | null = null, private readonly highwayZone: HighwayZone | null = null, private readonly airportRoadZone: AirportRoadZone | null = null, private readonly hospitalRoadZone: HospitalRoadZone | null = null, private readonly universityZone: UniversityRoadZone | null = null, private readonly residentialZone: ResidentialBlockZone | null = null, private readonly westernZone: WesternFrontageZone | null = null) {
    this.group.name = 'traffic';
    const n = paths.length;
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
      if (this.inBazaarBand(mid) || this.inLanesBand(mid) || this.inStationBand(mid) || this.inMunicipalBand(mid) || this.inDistrictAdminBand(mid) || this.inMahParksBand(mid) || this.inChowkBand(mid) || this.inEyeHospitalBand(mid) || this.inHighwayBand(mid) || this.inAirportBand(mid) || this.inHospitalRoadBand(mid) || this.inUniversityBand(mid) || this.inResidentialBand(mid) || this.inWesternBand(mid)) b += 0.24;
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
        const bodyKey = bodyKeyOf(kind, skin);
        const slot = perKey.get(bodyKey) ?? 0;
        perKey.set(bodyKey, slot + 1);
        this.vehicles.push({ path: i, d: r() * p.length, dir, lateral: 0, pace: 0.8 + r() * 0.4, kind, slot, skin, bodyKey, threshold: r(), shown: false, fade: 0, color: new THREE.Color() });
        this.placeInLane(this.vehicles[this.vehicles.length - 1]);
      }
    });

    for (const kind of VEHICLE_KINDS) {
      const tones = SKIN_KINDS.has(kind) ? [0, 1] : [0];
      for (const tone of tones) {
        const key = bodyKeyOf(kind, tone);
        const cap = perKey.get(key) ?? 0;
        const m = new THREE.InstancedMesh(vehicleGeometry(kind, WALKER_SKINS[tone]), applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), Math.max(1, cap));
        m.count = cap;
        // Shadow maps are rendered on demand, so moving vehicles must not cast shadows.
        m.castShadow = false;
        m.name = 'vehicles';
        m.frustumCulled = false;
        this.bodies.set(key, m);
        this.writtenCount[key] = 0;
        this.colorChanged[key] = false;
        this.group.add(m);
      }
    }
    for (const v of this.vehicles) {
      const pal = v.kind === 'moto' || v.kind === 'bicycle' ? CLOTHES : PALETTE[v.kind];
      v.color.set(pal[Math.floor(r() * pal.length)]);
      this.bodies.get(v.bodyKey)!.setColorAt(v.slot, v.color);
    }

    // One flat quad per lamp (2 tris instead of a 12-tri box), facing local +z;
    // taillights get a 180° yaw in update() so the single-sided plane reads correctly.
    const lightGeo = new THREE.PlaneGeometry(1, 1);
    this.lights = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, this.vehicles.length * 2));
    const head = new THREE.Color(3.2, 2.9, 2.2);
    const tail = new THREE.Color(3, 0.15, 0.1);
    for (let i = 0; i < this.vehicles.length; i++) {
      this.lights.setColorAt(i * 2, head);
      this.lights.setColorAt(i * 2 + 1, tail);
    }
    this.lights.count = this.vehicles.length * 2;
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
    const wWant = walkable.map(({ p, i }) => (p.length / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * this.boost[i] ** 2 * (bandOf(p) || stationOf(p) || municipalOf(p) || districtAdminOf(p) || mahParksOf(p) || chowkOf(p) || eyeOf(p) || highwayOf(p) || airportOf(p) || hospitalRoadOf(p) || universityOf(p) || residentialOf(p) || westernOf(p) ? 1.8 : 1));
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
      for (let c = 0; c < count; c++) {
        const side = r() < 0.5 ? -1 : 1;
        const lateral = p.road.cls === 'path' ? (r() - 0.5) * 1.2 : side * (p.road.width / 2 + (band ? 0.3 + r() * 0.6 : 0.7 + r() * 1.1));
        const palette = band || station || municipal || districtAdmin || mahParks || chowk || eye || highway || airport || hospitalRoad || university ? BAZAAR_CLOTHES : CLOTHES;
        // Detail Round 4: backpack carriers (~25%) from the spawn-index
        // hash, not the shared RNG stream — spawn sequence unchanged.
        const bag = (((this.people.length + 1) * 2246822519) >>> 9) % 4 === 0;
        this.people.push({ path: i, d: r() * p.length, dir: r() < 0.5 ? 1 : -1, lateral, speed: 1.1 + r() * 0.5, threshold: r(), color: new THREE.Color(palette[Math.floor(r() * palette.length)]), skin: r() < 0.5 ? 0 : 1, bag, hScale: 0.92 + r() * 0.16, wScale: 0.9 + r() * 0.22 });
      }
    });
    if (this.people.length) {
      // One mesh per skin tone so heads vary across the crowd; shirts take the
      // instance colour, trousers are its dark derivative (tint=2, Round 4).
      // Detail Round 4 splits each tone into plain / backpack variants, so
      // walkers[skin * 2 + (bag ? 1 : 0)] is a person's mesh (+2 draw calls).
      WALKER_SKINS.forEach((skin, si) => {
        for (const bag of [false, true]) {
          const mine = this.people.filter((w) => w.skin === si && w.bag === bag);
          if (!mine.length) { this.walkers.push(null); continue; }
          const mesh = new THREE.InstancedMesh(walkerGeometry(skin, bag), applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), mine.length);
          mesh.name = 'pedestrians';
          mesh.castShadow = false;
          mesh.frustumCulled = false;
          mine.forEach((w, k) => mesh.setColorAt(k, w.color));
          this.walkers.push(mesh);
          this.group.add(mesh);
        }
      });
    }

    // Trains on rail lines longer than 200 m.
    const trainCars = 4;
    rails.forEach((rp, i) => {
      if (rp.length > 200) this.trainState.push({ path: i, d: r() * rp.length, dir: r() < 0.5 ? 1 : -1, speed: 14 });
    });
    if (this.trainState.length) {
      const geo = new THREE.BoxGeometry(2.9, 3.4, 18).translate(0, 1.7, 0);
      this.trains = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#f2f2f2' }), this.trainState.length * trainCars);
      this.trains.name = 'trains';
      this.group.add(this.trains);
    }

    this.overlay = this.buildOverlay();
    if (this.overlay) this.group.add(this.overlay);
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
    this.stats.segments = this.overlayRanges.filter((o) => this.paths[o.path].road.cls !== 'residential').length;
    return m;
  }

  /** Roads with live speeds (e.g. from Google, #11): path index → speed ratio. */
  private observed = new Map<number, number>();
  private lastHour = 12;
  private dealt = false;
  /** Extra share of the hour's traffic actually shown (adaptive quality, 1 = full). */
  private densityScale = 1;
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
      v.shown = v.threshold < this.ratio[v.path] * this.densityScale;
      if (v.shown) (visible++, byKind[v.kind]++);
    }
    this.stats.vehicles = visible;
    this.stats.byKind = byKind;
  }

  /** Replaces the model with observed speeds on some roads; the hour profile still drives the rest. */
  setObserved(speeds: Map<number, number>, source: string) {
    this.observed = speeds;
    this.observedSource = source;
    this.setHour(this.lastHour);
  }

  setHour(hour: number) {
    const prev = this.lastHour;
    this.lastHour = hour;
    this.walk = walkProfile(hour);
    for (let i = 0; i < this.paths.length; i++) {
      if (!this.peak[i]) continue;
      const load = roadLoad(this.paths[i].road.cls, hour, this.boost[i]);
      this.ratio[i] = Math.min(1, load.density / this.peak[i]);
      this.speedRatio[i] = load.speedRatio;
      const obs = this.observed.get(i);
      if (obs !== undefined) {
        // Slow traffic means a full street.
        this.speedRatio[i] = obs;
        this.ratio[i] = obs < 0.3 ? 1 : obs < 0.6 ? Math.max(this.ratio[i], 0.85) : this.ratio[i];
      }
    }
    const byKind = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, 0])) as Record<VehicleKind, number>;
    let visible = 0;
    // A real jump of the clock (slider, first build) re-deals who is on the street; small steps
    // of the running clock only act through junctions.
    const first = !this.dealt;
    this.dealt = true;
    const jump = first || Math.abs(hour - prev) > 0.75;
    for (const v of this.vehicles) {
      if (jump) {
        v.shown = v.threshold < this.ratio[v.path] * this.densityScale;
        if (first) v.fade = v.shown ? 1 : 0;
      }
      if (v.threshold < this.ratio[v.path] * this.densityScale) (visible++, byKind[v.kind]++);
    }
    this.stats.vehicles = visible;
    this.stats.byKind = byKind;
    this.stats.people = this.people.filter((w) => w.threshold < this.walk * (1 - this.night * 0.6)).length;
    if (!this.overlay) return;
    const col = this.overlay.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    let sum = 0, n = 0;
    for (const rg of this.overlayRanges) {
      const f = this.speedRatio[rg.path];
      if (this.paths[rg.path].road.cls !== 'residential') (sum += f, n++);
      c.set(loadColor(f));
      for (let i = rg.start; i < rg.start + rg.count; i++) col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.stats.flow = n ? sum / n : 1;
    this.stats.observed = this.observed.size;
  }

  setNight(night: number) {
    this.night = night;
    this.lights.visible = night > 0.3;
    if (this.overlay) (this.overlay.material as THREE.MeshBasicMaterial).color.setScalar(0.9 + night * 0.25);
  }

  setOverlayVisible(v: boolean) {
    if (this.overlay) this.overlay.visible = v;
  }

  update(dt: number, focus?: THREE.Vector3, player?:TrafficPlayer) {
    this.frame++;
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
    for (const k of Object.keys(written)) { written[k] = 0; changed[k] = false; }
    let lit = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!this.peak[v.path]) continue;
      let p = this.paths[v.path];
      // Far vehicles (>160 m from the focus) integrate on alternate frames with 2×dt:
      // half the junction/yield work for traffic nobody can see move smoothly anyway.
      // Their matrix is still written every frame from the unchanged position.
      const slow = !!v.far && ((this.frame + i) & 1) === 1;
      const step = slow ? 0 : speedOf(v.kind,p.road.cls)*v.pace*this.speedRatio[v.path]*dt*(v.far ? 2 : 1);
      let yieldToPlayer=false;
      let posFresh=false;
      if(!slow&&player&&trafficVisible&&v.fade>.6&&this.bodies.get(v.bodyKey)!.visible){
        pointAt(p,v.d,vehiclePathOffset(v.lateral,v.dir,this.drivingSide),this.pos,this.dir);
        posFresh=true;
        this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
        this.obstacleDirection.copy(this.dir).multiplyScalar(v.dir).transformDirection(this.group.matrixWorld);
        if(this.pos.y>=TUNNEL_COVERED&&Math.abs(this.obstaclePosition.y-(player.y??0))<3){
          yieldToPlayer=shouldYieldToPlayerAt(this.obstaclePosition.x,this.obstaclePosition.z,this.obstacleDirection.x,this.obstacleDirection.z,LENGTH[v.kind]*v.fade*horizontalScale,WIDTH[v.kind]*v.fade*horizontalScale,player,step*horizontalScale);
        }
      }
      if(!yieldToPlayer&&step!==0){ v.d+=step*v.dir; posFresh=false; }
      if (v.d > p.length || v.d < 0) {
        this.advance(v);
        p = this.paths[v.path];
        posFresh=false;
      }
      v.fade = v.shown ? Math.min(1, v.fade + dt * 2) : Math.max(0, v.fade - dt * 2);
      if (v.fade <= 0) continue;
      if (!posFresh) pointAt(p, v.d, vehiclePathOffset(v.lateral, v.dir, this.drivingSide), this.pos, this.dir);
      this.obstaclePosition.copy(this.pos).applyMatrix4(this.group.matrixWorld);
      if (focus) {
        const distSq = this.obstaclePosition.distanceToSquared(focus);
        v.far = distSq > 160 * 160;
        if (distSq > 220 * 220) continue;
      } else v.far = false;
      if (v.dir < 0) this.dir.negate();
      // Inside a covered tunnel: not visible from above.
      if (this.pos.y < TUNNEL_COVERED) continue;
      const mesh = this.bodies.get(v.bodyKey)!;
      const k = written[v.bodyKey]++;
      t.position.copy(this.pos).setY(this.pos.y + 0.05);
      t.rotation.set(0, Math.atan2(this.dir.x, this.dir.z), 0);
      t.scale.setScalar(v.fade);
      t.updateMatrix();
      mesh.setMatrixAt(k, t.matrix);
      if (writeInstanceColor(mesh, k, v.color)) changed[v.bodyKey] = true;
      if(trafficVisible&&mesh.visible&&v.fade>.6&&(!player||Math.abs(this.obstaclePosition.y-(player.y??0))<3)){
        this.obstacleDirection.copy(this.dir).transformDirection(this.group.matrixWorld);
        this.obstacles.addCapsule(this.obstaclePosition.x,this.obstaclePosition.z,this.obstacleDirection.x,this.obstacleDirection.z,LENGTH[v.kind]*v.fade*horizontalScale,WIDTH[v.kind]*v.fade*horizontalScale);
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
        this.lights.setMatrixAt(lit * 2, t.matrix);
        // Taillight: same quad yawed 180° so its front faces backwards.
        t.rotation.y += Math.PI;
        t.position.set(this.pos.x - fx, this.pos.y + hy, this.pos.z - fz);
        t.updateMatrix();
        this.lights.setMatrixAt(lit * 2 + 1, t.matrix);
        lit++;
      }
    }
    for (const [key, m] of this.bodies) {
      m.count = written[key] ?? 0;
      m.instanceMatrix.needsUpdate = true;
      if (changed[key] && m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    if (showLights) {
      this.lights.count = lit * 2;
      this.lights.instanceMatrix.needsUpdate = true;
    }
    this.updateWalkers(dt, focus ? this.group.worldToLocal(this.localFocus.copy(focus)) : undefined);
    this.updateTrains(dt);
  }

  private updateWalkers(dt: number, focus?: THREE.Vector3) {
    if (!this.walkers.length) return;
    const t = this.tmp;
    const active = this.walk * (1 - this.night * 0.6);
    const counts = this.walkers.map(() => 0);
    const dirty = this.walkers.map(() => false);
    for (const w of this.people) {
      if (w.threshold >= active) continue;
      const p = this.paths[w.path];
      w.d += w.speed * dt * w.dir;
      if (w.d > p.length || w.d < 0) {
        w.dir = w.dir > 0 ? -1 : 1;
        w.d = Math.min(Math.max(w.d, 0), p.length);
      }
      pointAt(p, w.d, w.lateral, this.pos, this.dir);
      if (focus && this.pos.distanceToSquared(focus) > 140 * 140) continue;
      if (w.dir < 0) this.dir.negate();
      const mi = w.skin * 2 + (w.bag ? 1 : 0);
      const mesh = this.walkers[mi];
      if (!mesh) continue;
      const k = counts[mi]++;
      t.position.copy(this.pos);
      t.rotation.set(0, Math.atan2(this.dir.x, this.dir.z), 0);
      t.scale.set(w.wScale, w.hScale, w.wScale);
      t.updateMatrix();
      mesh.setMatrixAt(k, t.matrix);
      if (writeInstanceColor(mesh, k, w.color)) dirty[mi] = true;
    }
    this.walkers.forEach((mesh, si) => {
      if (!mesh) return;
      mesh.count = counts[si];
      if (dirty[si] && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  /** At a junction, continue on a connected road, preferring busier (bigger) ones. */
  private advance(v: Vehicle) {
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
      v.path = o.path;
      v.dir = o.atStart ? 1 : -1;
      v.d = o.atStart ? 0.01 : np.length - 0.01;
      v.shown = v.threshold < this.ratio[v.path] * this.densityScale;
      this.placeInLane(v);
    } else if (!p.road.oneway) {
      // Dead end: U-turn.
      v.dir = v.dir > 0 ? -1 : 1;
      v.d = Math.min(Math.max(v.d, 0.01), p.length - 0.01);
    } else {
      // One-way dead end (usually the edge of the model): leave, and come back in at the start.
      v.d = v.dir > 0 ? 0.01 : p.length - 0.01;
      v.fade = 0;
      v.shown = v.threshold < this.ratio[v.path] * this.densityScale;
    }
  }

  private updateTrains(dt: number) {
    if (!this.trains) return;
    const t = this.tmp;
    this.trainState.forEach((s, ti) => {
      const rp = this.rails[s.path];
      // The train occupies [s.d - span, s.d] and shuttles between the line's ends.
      const span = 4 * 18.6;
      s.d += s.speed * dt * s.dir;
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
