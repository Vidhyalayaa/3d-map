import * as THREE from 'three';
import { hashString } from '../data/rand';
import type { Building } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { LEVEL_H } from '../data/buildings';
import { inBazaar } from './bazaar';
import { inBusPark } from './busPark';
import { inHospital } from './hospital';
import { inMarketLanes, type MarketLanesZone } from './marketLanes';
import { inBusStation, type BusStationZone } from './busStation';
import { inMunicipal, type MunicipalZone } from './municipal';
import { inDistrictAdmin, type DistrictAdminZone } from './districtAdmin';
import { DetailCollector } from './details';
import { visualUniforms } from './colorMode';
import { patchTextureDetail } from './texturePipeline';
import { BUILDING_WET_GLSL } from './lightingGrade'; // ROUND 144
import { MeshBuilder, type XZ } from './geometry';
import { PrototypeCollector } from './prototypes';
import { buildRoof, flatCap, minAreaRect } from './roofs';
import { SpatialGrid } from './spatial';

/** Integer codes of HeightSource stored in aSeed (see the "theo nguồn chiều cao" view, #3). */
export const HEIGHT_SOURCE_CODE: Record<Building['heightSource'], number> = { osm: 0, gob: 1, overture: 2, heuristic: 3 };
export const HEIGHT_SOURCE_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#9ca3af'];

export interface BuildingsResult {
  /** Exactly modelled buildings (landmarks, complex shapes, parts). */
  mesh: THREE.Mesh;
  /** Ordinary houses drawn from shared prototypes (#22). */
  instanced: THREE.InstancedMesh[];
  material: THREE.MeshLambertMaterial;
  footprints: SpatialGrid<XZ[]>;
  details: THREE.Group;
  count: number;
  /** Index i of aBid → building (for picking, #10). */
  ids: string[];
}

/** Facade material codes packed into aSeed (see the shader). */
const MATERIAL_CODE: Record<NonNullable<Building['material']> | 'none', number> = { none: 0, glass: 1, brick: 2, metal: 3, concrete: 0 };

/**
 * Archetype codes packed into aSeed (DETAIL ROUND 1): the integer seed code is
 * `heightSource + 4 × material + 16 × archetype`, so the facade shaders can
 * treat houses, shops, civic and industrial buildings differently instead of
 * drawing one generic facade everywhere. The random fraction is unchanged, so
 * existing hash patterns (lit windows, paint variance) are preserved.
 */
export const ARCHETYPE_CODE: Record<NonNullable<Building['archetype']>, number> = {
  generic: 0, tube: 1, shophouse: 2, villa: 3, apartment: 4, office: 5, civic: 6, industrial: 7, temple: 8, church: 9,
};

/** TS mirror of the shader's aSeed decode (kept in sync with both building shaders). */
export function seedParts(seed: number): { source: number; material: number; archetype: number; frac: number } {
  const code = Math.floor(seed + 0.001);
  return {
    source: code % 4,
    material: Math.floor(code / 4) % 4,
    archetype: Math.floor(code / 16),
    frac: seed - Math.floor(seed),
  };
}

const signedArea = (r: XZ[]) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, z1] = r[i];
    const [x2, z2] = r[(i + 1) % r.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
};

/** Removes consecutive near-duplicate points. */
function clean(r: XZ[]): XZ[] {
  const out: XZ[] = [];
  for (const p of r) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.05) out.pop();
  return out;
}

/** Orients rings for wall emission: outer ring negative signed area (outward = right of travel), holes positive. */
const orient = (ring: XZ[], outer: boolean) => ((outer === signedArea(ring) > 0) ? ring.slice().reverse() : ring);

function walls(mb: MeshBuilder, rings: XZ[][], y0: number, y1: number) {
  rings.forEach((ring, ri) => {
    const r = orient(ring, ri === 0);
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i];
      const [bx, bz] = r[(i + 1) % r.length];
      mb.quad({ x: ax, y: y0, z: az }, { x: bx, y: y0, z: bz }, { x: bx, y: y1, z: bz }, { x: ax, y: y1, z: az });
    }
  });
}

const scaleRing = (r: XZ[], c: XZ, k: number): XZ[] => r.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);

export interface BuildOptions {
  onProgress?: (f: number) => void;
  /** Distance (m) from a point to the nearest road, used to find a house's street front. */
  roadDistance?: (x: number, z: number) => number;
  /** Model every building exactly (no prototypes), e.g. for comparison. */
  exactOnly?: boolean;
  /** Bazaar-core centre (see bazaar.ts): tube houses fronting streets inside
   *  the band are modelled as shops (signboards, roller shutters). */
  bazaarCentre?: XZ | null;
  /** Bus-park centre (see busPark.ts): tube houses fronting streets inside
   *  the band are the lodges/restaurants/banks around the terminus and get
   *  the same shopfront treatment. */
  busParkCentre?: XZ | null;
  /** Hospital centre (see hospital.ts): tube houses fronting streets inside
   *  the band are the pharmacies and clinics around the provincial hospital
   *  and get the same shopfront treatment. */
  hospitalCentre?: XZ | null;
  /** MAH-002 market-lanes zone (see marketLanes.ts): the planned grid
   *  rectangle around the bazaar disc. Tube houses fronting the numbered
   *  lanes outside the disc get the same deep shopfront treatment as the
   *  bazaar core; the disc itself is excluded by the predicate, so
   *  MAH-001 behaviour is unchanged. */
  marketLanesZone?: MarketLanesZone | null;
  /** MAH-003 bus-station zone (see busStation.ts): tube houses inside
   *  the station rectangle (the eastern shop row on Campus Rd and the
   *  southern-edge sheds) get the same deep shopfront treatment; the
   *  rectangle is far from the bazaar disc, so MAH-001/002 behaviour
   *  is unchanged. */
  busStationZone?: BusStationZone | null;
  /** MAH-004 municipal zone (see municipal.ts): civic-archetype
   *  buildings inside the compound rectangle / satellite discs (the
   *  institutional surroundings on real footprints — education
   *  office, Red Cross warehouse) get utility boxes and downpipes
   *  plus per-building paint jitter. The MAH-002 lanes rect and the
   *  AREA-004 hospital band are excluded, so those areas keep their
   *  established treatment byte-identical. */
  municipalZone?: MunicipalZone | null;
  /** MAH-005 District Admin cluster zone (see districtAdmin.ts):
   *  civic-archetype buildings inside the cluster rectangle (the
   *  government offices on real footprints — Court, Inland
   *  Revenue, Survey, Ayurved) get the same institutional hardware
   *  plus per-building paint jitter. The MAH-002 lanes rect, the
   *  AREA-004 hospital band and the MAH-004 municipal zone are
   *  excluded, so those areas keep their established treatment
   *  byte-identical. */
  districtAdminZone?: DistrictAdminZone | null;
}

export interface BuildingUniforms {
  uNight: { value: number };
  uSourceView: { value: number };
  uSelected: { value: number };
  uLit: { value: number };
}

/** Kinds that are public, civic or national landmarks and deserve exact geometry. */
const LANDMARK_KINDS = new Set([
  'government', 'public', 'civic', 'townhall', 'church', 'cathedral', 'chapel', 'temple', 'pagoda', 'shrine', 'mosque', 'religious',
  'school', 'university', 'college', 'kindergarten', 'hospital', 'train_station', 'transportation', 'stadium', 'sports_hall', 'museum',
  'theatre', 'palace', 'castle', 'monument', 'memorial', 'mausoleum', 'market', 'grandstand', 'library', 'fire_station', 'police',
]);

/** Building kinds that get a shopfront (awning + signboard) in the detailing pass. */
const RETAIL_KINDS = new Set(['retail', 'commercial', 'shop', 'supermarket', 'kiosk', 'mall', 'department_store', 'convenience']);

/** Public buildings, national landmarks and big buildings are modelled exactly from their data (#22). */
/** ROUND 113 facade-age gates (JS mirror of the shader hashes on
 *  the per-building random fraction, both building shaders):
 *  mosquito-mesh windows, a meter/conduit run, repaint patches and
 *  red-oxide terrace tiles each appear on a seeded subset only.
 *  Hostile values sanitise to the plain majority. */
export function facadeAgeProfile(rnd: number): {
  meshWindows: boolean; meterRun: boolean; repaintPatch: boolean;
  terraceTiles: boolean;
} {
  const t = Number.isFinite(rnd) ? Math.min(1, Math.max(0, rnd)) : 0;
  const h = (n: number) => {
    const x = Math.sin(t * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    meshWindows: h(1) >= 0.55, meterRun: h(2) >= 0.45,
    repaintPatch: h(3) >= 0.6, terraceTiles: h(4) >= 0.62,
  };
}

export function isLandmark(b: Building, area: number): boolean {
  if (LANDMARK_KINDS.has(b.kind) || b.archetype === 'civic' || b.archetype === 'temple' || b.archetype === 'church') return true;
  if (b.height > 40 || area > 2500) return true;
  return !!b.name && area > 600;
}

/** Simple enough to be a scaled box with a standard roof. */
function isPrototypeCandidate(b: Building, rings: XZ[][], fill: number, short: number): boolean {
  if (b.isPart || rings.length !== 1 || b.minHeight > 0.5 || fill < 0.88 || short < 2.5) return false;
  return b.roof === 'flat' || b.roof === 'gabled' || b.roof === 'hipped';
}

export function buildBuildings(list: Building[], proj: LocalProjection, opts: BuildOptions = {}): BuildingsResult {
  const mb = new MeshBuilder();
  const footprints = new SpatialGrid<XZ[]>(25);
  const details = new DetailCollector();
  const facade = new THREE.Color();
  const roofCol = new THREE.Color();
  const ids: string[] = [];
  const protos = new PrototypeCollector();
  let count = 0;

  list.forEach((b, idx) => {
    if (idx % 200 === 0) opts.onProgress?.(idx / list.length);
    const rings = b.polygon.map((r) => clean(r.map((p) => proj.project(p)))).filter((r) => r.length >= 3);
    if (!rings.length) return;
    const area = Math.abs(signedArea(rings[0]));
    if (area < 1) return;
    count++;
    const bid = ids.length;
    ids.push(b.id);

    // aSeed = heightSource code + 4 × material code + 16 × archetype code + per-building random fraction.
    const h = hashString(b.id);
    const seed = HEIGHT_SOURCE_CODE[b.heightSource] + 4 * MATERIAL_CODE[b.material ?? 'none']
      + 16 * ARCHETYPE_CODE[b.archetype ?? 'generic'] + (h % 10007) / 10008;
    const y0 = b.minHeight;
    const y1 = b.height;
    // MAH-001 deep pass: per-building paint jitter inside the bazaar band so no
    // two adjacent frontages read identical. Deterministic from the building
    // id hash; outside the band colours are untouched. The vertex-average
    // centroid is used here because setColor copies values immediately and
    // the min-area rect is only computed afterwards.
    const ccx = rings[0].reduce((s, p) => s + p[0], 0) / rings[0].length;
    const ccz = rings[0].reduce((s, p) => s + p[1], 0) / rings[0].length;
    const inBz = opts.bazaarCentre ? inBazaar(ccx, ccz, opts.bazaarCentre) : false;
    // MAH-002: the same per-building paint jitter on the planned lanes
    // outside the disc (the predicate excludes the disc, so inBz buildings
    // are untouched).
    const inLanes = inMarketLanes(ccx, ccz, opts.marketLanesZone ?? null, opts.bazaarCentre ?? null);
    // MAH-004: the same per-building paint jitter on the municipal
    // compound + satellite discs, excluding the MAH-002 lanes rect
    // and the AREA-004 hospital band (shared boundary strips keep
    // their established colours).
    const inMu = inMunicipal(ccx, ccz, opts.municipalZone ?? null)
      && !inMarketLanes(ccx, ccz, opts.marketLanesZone ?? null, opts.bazaarCentre ?? null)
      && !inHospital(ccx, ccz, opts.hospitalCentre ?? null);
    // MAH-005: the same per-building paint jitter on the government
    // cluster, excluding the MAH-002 lanes rect, the AREA-004
    // hospital band and the MAH-004 municipal zone (shared boundary
    // strips keep their established colours).
    const inDa = inDistrictAdmin(ccx, ccz, opts.districtAdminZone ?? null)
      && !inMarketLanes(ccx, ccz, opts.marketLanesZone ?? null, opts.bazaarCentre ?? null)
      && !inHospital(ccx, ccz, opts.hospitalCentre ?? null)
      && !inMunicipal(ccx, ccz, opts.municipalZone ?? null);
    facade.set(b.color ?? '#f0e6d2');
    // Facade deepening (realism): palest dull facades washed out to pastel;
    // lift only those in saturation/depth, strong colours untouched.
    { const hsl = { h: 0, s: 0, l: 0 }; facade.getHSL(hsl);
      if (hsl.l > 0.72 && hsl.s < 0.38) facade.offsetHSL(0, 0.13, -0.07); }
    roofCol.set(b.roofColor ?? '#d2cbbb');
    if (inBz || inLanes || inMu || inDa) {
      facade.offsetHSL(((h % 21) - 10) / 500, (((h >> 5) % 21) - 10) / 250, (((h >> 10) % 21) - 10) / 200);
      roofCol.offsetHSL((((h >> 3) % 15) - 7) / 600, (((h >> 8) % 15) - 7) / 300, (((h >> 13) % 15) - 7) / 250);
    }
    mb.setColor(facade).setSeed(seed).setBid(bid);
    footprints.insert(rings[0], rings[0]);

    const arch = b.archetype ?? 'generic';
    const rect = minAreaRect(rings[0]);
    const fill = area / Math.max(rect.area, 1e-6);

    // Ordinary boxy houses share prototypes; landmarks and complex shapes are modelled exactly (#22).
    const proto = !opts.exactOnly && isPrototypeCandidate(b, rings, fill, rect.short) && !isLandmark(b, area);
    if (proto) {
      const pitchedRoof = b.roof === 'gabled' || b.roof === 'hipped';
      const lowPitch = arch === 'industrial' || arch === 'tube' || arch === 'shophouse';
      protos.add({
        centre: rect.centre,
        angle: Math.atan2(rect.axis[0], rect.axis[1]),
        w: rect.short,
        l: rect.long,
        height: y1,
        roof: pitchedRoof ? (b.roof as 'gabled' | 'hipped') : 'flat',
        rise: b.roofHeight ?? Math.min(rect.short * (lowPitch ? 0.16 : 0.4), lowPitch ? 3 : 5),
        facade: facade.clone(),
        roofColor: roofCol.clone(),
        seed,
        bid,
      });
    }
    // Tall blocks get a wider podium and a set-back tower (khối đế), when the shape allows it.
    const podium = !proto && !b.isPart && rings.length === 1 && y0 === 0 && y1 > 30 && area > 600 && fill > 0.75 && (arch === 'apartment' || arch === 'office');
    if (podium) {
      const ph = LEVEL_H * (3 + (h % 2));
      const tower = scaleRing(rings[0], rect.centre, 0.72);
      walls(mb, rings, 0, ph);
      mb.setColor(roofCol);
      flatCap(mb, rings, ph);
      mb.setColor(facade);
      walls(mb, [tower], ph, y1);
      buildRoof(mb, { shape: b.roof, rings: [tower], y: y1, roof: roofCol, facade, height: b.roofHeight });
    } else if (!proto) {
      walls(mb, rings, y0, y1);
      buildRoof(mb, { shape: b.roof, rings, y: y1, roof: roofCol, facade, height: b.roofHeight, lowPitch: arch === 'industrial' || arch === 'tube' || arch === 'shophouse' });
    }
    if (y0 > 0.5) {
      mb.setColor('#8d877c');
      const contour = rings[0];
      const tris = THREE.ShapeUtils.triangulateShape(contour.map(([x, z]) => new THREE.Vector2(x, z)), []);
      for (const [a, c, d] of tris) mb.triDown(V(contour[a], y0), V(contour[c], y0), V(contour[d], y0));
    }

    // Street-level detail for houses (#5).
    if ((arch === 'tube' || arch === 'shophouse') && !b.isPart && y1 < 30 && rect.short > 2.5) {
      const levels = Math.max(1, Math.round(y1 / LEVEL_H));
      const [c0, c1, c2, c3] = rect.corners;
      // The two short sides of the rectangle; the one nearer a road is the street front.
      const d01 = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
      const sides: [XZ, XZ][] = d01 < rect.long - 1e-6 ? [[c0, c1], [c2, c3]] : [[c1, c2], [c3, c0]];
      const mid = (s: [XZ, XZ]): XZ => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
      const dist = (s: [XZ, XZ]) => opts.roadDistance?.(...mid(s)) ?? 0;
      const [front, rear] = dist(sides[0]) <= dist(sides[1]) ? sides : [sides[1], sides[0]];
      // Orient the front edge so that its right-hand side points away from the rectangle centre.
      const m = mid(front);
      const [a, c] = (front[1][0] - front[0][0]) * (rect.centre[1] - m[1]) - (front[1][1] - front[0][1]) * (rect.centre[0] - m[0]) > 0 ? [front[1], front[0]] : front;
      details.balconies(a, c, levels, LEVEL_H, h);
      details.acUnits(a, c, levels, LEVEL_H, h);
      // Bazaar core: the wall-to-wall tube houses fronting the gallis ARE the
      // shops (roller shutters, flex signboards — Google Earth catalogue).
      // The snapshot carries no retail tags, so the signal is the established
      // one: tube archetype + a front edge on the street, inside the band.
      // The tube houses around the bus park are its lodges, restaurants and
      // banks — the same frontages, the same treatment. Around the
      // provincial hospital they are the pharmacies and clinics that line
      // Hospital Link (catalogue: clinics on the NH01 frontage, eye
      // hospital / Ayurved / veterinary nearby) — same treatment again.
      const inBzShop = arch === 'tube' && inBazaar(rect.centre[0], rect.centre[1], opts.bazaarCentre ?? null);
      // MAH-002: the tube houses lining the numbered lanes outside the
      // disc are the same wall-to-wall shops (imagery: continuous
      // shopfronts on every lane) — same signal, same deep treatment.
      const inLanesShop = arch === 'tube' && inMarketLanes(rect.centre[0], rect.centre[1], opts.marketLanesZone ?? null, opts.bazaarCentre ?? null);
      // MAH-003: the tube houses inside the station rectangle are the
      // Campus Rd shop row and the southern-edge sheds (imagery:
      // continuous single-storey shops along the eastern building's
      // frontage) — same signal, same deep treatment.
      const inStationShop = arch === 'tube' && inBusStation(rect.centre[0], rect.centre[1], opts.busStationZone ?? null);
      const bandShop = arch === 'tube'
        && (inBzShop || inLanesShop || inStationShop || inBusPark(rect.centre[0], rect.centre[1], opts.busParkCentre ?? null) || inHospital(rect.centre[0], rect.centre[1], opts.hospitalCentre ?? null))
        && dist(front) <= 10;
      if (arch === 'shophouse' || RETAIL_KINDS.has(b.kind)) details.shopFront(a, c, h);
      else if (bandShop) {
        // MAH-001 deep pass applies inside the bazaar band; MAH-002 extends
        // it to the market lanes outside the disc; MAH-003 extends it to
        // the bus-station shop row. The bus-park disc and hospital bands
        // keep the established treatment byte-identical.
        // (Rooftop deep stays bazaar-only below: its only effect is
        // clotheslines, whose shared cap is already saturated city-wide.)
        const deep = inBzShop || inLanesShop || inStationShop;
        details.shopFront(a, c, h, true, deep);
        const shuttered = details.rollerShutter(a, c, h, deep);
        if (deep && !shuttered) details.displayWindow(a, c, h);
        details.utilityBox(a, c, h);
        details.downpipe(a, c, y1, h);
        // DETAIL ROUND 1: external staircase to the first-floor balcony on a
        // hash subset of band frontages (catalogue character).
        details.externalStair(a, c, LEVEL_H, h);
      } else details.canopy(a, c, h);
      if (b.roof === 'flat') {
        details.rooftop(rect.centre, mid(rear), Math.atan2(-rect.axis[1], rect.axis[0]), y1, facade, h, inBz);
        details.parapet(rings[0], y1, facade);
      }
    } else if (arch === 'civic' && !b.isPart && y1 < 30 && rect.short > 2.5
      && (inMunicipal(rect.centre[0], rect.centre[1], opts.municipalZone ?? null)
        || inDistrictAdmin(rect.centre[0], rect.centre[1], opts.districtAdminZone ?? null))
      && !inMarketLanes(rect.centre[0], rect.centre[1], opts.marketLanesZone ?? null, opts.bazaarCentre ?? null)
      && !inHospital(rect.centre[0], rect.centre[1], opts.hospitalCentre ?? null)) {
      // MAH-004/005: civic buildings on real footprints inside the
      // municipal zone (institutional surroundings — education
      // office, Red Cross warehouse) or the MAH-005 government
      // cluster (Court, Inland Revenue, Survey, Ayurved on real
      // footprints) get institutional hardware (entrance canopy,
      // meter/junction box, downpipe), not shopfronts. The MAH-002
      // lanes rect and AREA-004 hospital band are excluded so those
      // areas keep their established treatment byte-identical.
      const [c0, c1, c2, c3] = rect.corners;
      const d01 = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
      const sides: [XZ, XZ][] = d01 < rect.long - 1e-6 ? [[c0, c1], [c2, c3]] : [[c1, c2], [c3, c0]];
      const mid = (s: [XZ, XZ]): XZ => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
      const dist = (s: [XZ, XZ]) => opts.roadDistance?.(...mid(s)) ?? 0;
      const front = dist(sides[0]) <= dist(sides[1]) ? sides[0] : sides[1];
      const m = mid(front);
      const [a, c] = (front[1][0] - front[0][0]) * (rect.centre[1] - m[1]) - (front[1][1] - front[0][1]) * (rect.centre[0] - m[0]) > 0 ? [front[1], front[0]] : front;
      details.canopy(a, c, h);
      details.utilityBox(a, c, h);
      details.downpipe(a, c, y1, h);
    } else if ((arch === 'villa' || arch === 'generic') && !b.isPart && y1 < 25 && rect.short > 3) {
      // DETAIL ROUND 1: detached houses (the west/south residential blocks)
      // previously got no street-level detail at all. Road-facing frontage:
      // porch on pillars + steps, balcony on a hash subset, downpipe/AC.
      // Flat-roof houses keep the established rooftop + parapet treatment
      // (same area gate as the old generic-only branch).
      const levels = Math.max(1, Math.round(y1 / LEVEL_H));
      const [c0, c1, c2, c3] = rect.corners;
      const d01 = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
      const sides: [XZ, XZ][] = d01 < rect.long - 1e-6 ? [[c0, c1], [c2, c3]] : [[c1, c2], [c3, c0]];
      const mid = (s: [XZ, XZ]): XZ => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
      const dist = (s: [XZ, XZ]) => opts.roadDistance?.(...mid(s)) ?? 0;
      const front = dist(sides[0]) <= dist(sides[1]) ? sides[0] : sides[1];
      const m = mid(front);
      const [a, c] = (front[1][0] - front[0][0]) * (rect.centre[1] - m[1]) - (front[1][1] - front[0][1]) * (rect.centre[0] - m[0]) > 0 ? [front[1], front[0]] : front;
      details.houseFront(a, c, levels, LEVEL_H, h);
      if (b.roof === 'flat' && area < 400) {
        details.rooftop(rect.centre, rect.corners[2], Math.atan2(-rect.axis[1], rect.axis[0]), y1, facade, h, inBz);
        details.parapet(rings[0], y1, facade);
      }
    }
    // Terai signature: compound wall + gate around detached generic homes
    // (synthetic seeded yard offset; real plot lines are not in OSM).
    if (!b.isPart && fill > 0.78 && arch === 'generic' && y1 <= 13 && area >= 35 && area < 420 && rect.short > 3 && !isLandmark(b, area)) {
      let front = 0, best = Infinity;
      for (let i = 0; i < 4; i++) {
        const a = rect.corners[i], c = rect.corners[(i + 1) % 4];
        const d = opts.roadDistance?.((a[0] + c[0]) / 2, (a[1] + c[1]) / 2) ?? i;
        if (d < best) { best = d; front = i; }
      }
      details.compound(rect.corners, rect.centre, front, facade, h);
    }
  });

  const geom = mb.empty ? new THREE.BufferGeometry() : mb.build(true, true);
  const material = createBuildingMaterial();
  // Same uniforms (night, selection, source view) for both; flat shading for the scaled prototypes.
  const instanced = protos.build(createBuildingMaterial(material.userData.uniforms, true));
  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'buildings';
  opts.onProgress?.(1);
  return { mesh, instanced, material, footprints, details: details.build(), count, ids };
}

const V = (p: XZ, y: number) => new THREE.Vector3(p[0], y, p[1]);

/**
 * Lambert material with procedural windows: glazing by day, randomly lit
 * windows at night. Window grid is derived from world position so it needs no UVs.
 */
export function createBuildingMaterial(shared?: BuildingUniforms, flat = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: flat });
  // uLit: share of windows lit at the current hour (#25).
  const uniforms: BuildingUniforms = shared ?? { uNight: { value: 0 }, uSourceView: { value: 0 }, uSelected: { value: -1 }, uLit: { value: 0.35 } };
  mat.userData.uniforms = uniforms;
  mat.userData.isBuildingMaterial = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uSourceView = uniforms.uSourceView;
    shader.uniforms.uSelected = uniforms.uSelected;
    shader.uniforms.uLit = uniforms.uLit;
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uWet = visualUniforms.uWet; // ROUND 144 wet walls/roofs
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSeed;
        attribute float aBid;
        uniform float uSelected;
        varying float vSelected;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vSeed;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 bp = vec4(transformed, 1.0);
          vec3 bn = objectNormal;
          #ifdef USE_INSTANCING
            bp = instanceMatrix * bp;
            bn = mat3(instanceMatrix) * bn;
          #endif
          vWPos = (modelMatrix * bp).xyz;
          vWNormal = normalize(mat3(modelMatrix) * bn);
        }
        vSeed = aSeed;
        vSelected = abs(aBid - uSelected) < 0.5 ? 1.0 : 0.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        uniform float uSourceView;
        uniform float uLit;
        uniform float uTime;
        uniform float uWet;
        varying float vSelected;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vSeed;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
        // QUALITY ROUND 2: band-limited FBM — higher octaves fade to their
        // mean (0.5) as their screen-space period approaches a pixel, so
        // weathering stays clean at distance instead of sparkling into dot
        // noise (the user's dithered-window screenshots). Close up, fwidth
        // is tiny and every octave renders at full strength.
        float fbm3(vec2 p) {
          float fw = max(fwidth(p.x), fwidth(p.y));
          float w2 = clamp(1.0 - fw * 2.1 * 1.6, 0.0, 1.0);
          float w3 = clamp(1.0 - fw * 4.3 * 1.6, 0.0, 1.0);
          return 0.5 * vn(p) + 0.3 * mix(0.5, vn(p * 2.1 + 7.0), w2) + 0.2 * mix(0.5, vn(p * 4.3 + 3.0), w3);
        }
        float winMask; float winLit; vec3 winColor; float winBright; float spillLit;
        ${BUILDING_WET_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Geometric normal from derivatives: exact for flat faces, also for scaled prototypes.
        vec3 bN = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        // QUALITY ROUND 2 (speckle root cause): bN comes from screen-space
        // derivatives of vWPos, whose magnitude is hundreds of metres —
        // derivative cancellation makes bN jitter ~0.1° per pixel, and any
        // tangent derived from it makes the along-wall coordinate jitter by
        // ~0.5 m per pixel, turning every world-space pattern (window grid,
        // weathering noise) into per-pixel dot speckle — the user's
        // "dithered windows". bN stays only for the coarse wall/roof branch
        // test; all tangents and the glass fresnel use the smoothly
        // interpolated vertex normal instead.
        vec3 sN = normalize(vWNormal);
        float code = floor(vSeed + 0.001);
        float src = mod(code, 4.0);
        float matCode = mod(floor(code / 4.0 + 0.001), 4.0);
        // DETAIL ROUND 1: archetype code (0 generic, 1 tube, 2 shophouse, 3 villa,
        // 4 apartment, 5 office, 6 civic, 7 industrial, 8 temple, 9 church).
        float archCode = floor(code / 16.0 + 0.001);
        // QUALITY ROUND 2 (speckle root cause, found by shader bisection):
        // vSeed is interpolated across each triangle; even with identical
        // vertex values the interpolated result carries ~1e-3 error, and the
        // h21 hashes below amplify it ×~860 — so cellW/window proportions
        // were effectively random per pixel (the user's dithered windows).
        // Snap the random fraction to a 1/32 grid before hashing: the snap
        // absorbs interpolation error while keeping per-building variety
        // (seeds are k/10008; 32 steps still decorrelate every hash).
        float rndB = fract(floor(fract(vSeed) * 32.0 + 0.5) / 32.0);
        // Facade materials (#5): 1 glass curtain wall, 2 brick, 3 metal cladding.
        if (matCode > 1.5 && matCode < 2.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.13, 0.07), 0.55);
        if (matCode > 2.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.41, 0.45), 0.6);
        if (uSourceView > 0.5) {
          diffuseColor.rgb = src < 0.5 ? vec3(${hexToVec(HEIGHT_SOURCE_COLORS[0])}) : src < 1.5 ? vec3(${hexToVec(HEIGHT_SOURCE_COLORS[1])})
            : src < 2.5 ? vec3(${hexToVec(HEIGHT_SOURCE_COLORS[2])}) : vec3(${hexToVec(HEIGHT_SOURCE_COLORS[3])});
        }
        winMask = 0.0; winLit = 0.0; winColor = vec3(0.0); winBright = 0.0; spillLit = 0.0;
        if (abs(bN.y) < 0.3 && vWPos.y > 0.6) {
          vec2 t = normalize(vec2(-sN.z, sN.x));
          float u = dot(vWPos.xz, t);
          // DETAIL ROUND 1: per-building window grid — cell width and window
          // proportions vary by seed so no two facades repeat the same rhythm;
          // industrial buildings get sparse small openings, civic taller ones.
          float cellW = 2.7 + 1.3 * h21(vec2(rndB * 7.0, 2.3));
          float cellH = 3.3;
          vec2 cell = vec2(floor(u / cellW), floor(vWPos.y / cellH));
          vec2 f = vec2(fract(u / cellW), fract(vWPos.y / cellH));
          float aa = fwidth(u / cellW) * 1.5;
          float aay = fwidth(vWPos.y / cellH) * 1.5;
          bool glassWall = matCode > 0.5 && matCode < 1.5;
          float winHalf = 0.20 + 0.10 * h21(vec2(rndB * 11.0, 4.1)); // window half-width in cell units
          float winTop = 0.78 + 0.10 * h21(vec2(rndB * 13.0, 6.7));
          if (archCode > 5.5 && archCode < 6.5) winTop = 0.88; // civic: taller openings
          float wx0 = glassWall ? 0.05 : 0.5 - winHalf, wx1 = glassWall ? 0.95 : 0.5 + winHalf;
          float wy0 = glassWall ? 0.08 : 0.32, wy1 = glassWall ? 0.92 : winTop;
          float mx = smoothstep(wx0 - aa, wx0 + aa, f.x) * (1.0 - smoothstep(wx1 - aa, wx1 + aa, f.x));
          float my = smoothstep(wy0 - aay, wy0 + aay, f.y) * (1.0 - smoothstep(wy1 - aay, wy1 + aay, f.y));
          // Some cells are blank wall (stairwells, party walls, storage): a hash
          // subset per building; industrial sheds are mostly blank.
          float blankP = archCode > 6.5 && archCode < 7.5 ? 0.55 : 0.10;
          float hasWin = glassWall ? 1.0 : step(blankP, h21(cell * 1.3 + rndB * 23.0));
          // Ground-floor door cells (same hash as the established doorway) draw a
          // door instead of a window (DETAIL ROUND 1).
          float doorCell = (cell.y < 0.5 && !glassWall) ? step(0.3, h21(vec2(cell.x * 5.0, rndB * 19.0))) : 0.0;
          winMask = mx * my * hasWin * (1.0 - doorCell);
          // Exposed brick with mortar joints on brick-material walls.
          if (matCode > 1.5 && matCode < 2.5) {
            vec2 bp = vec2(u / 0.25, vWPos.y / 0.075);
            bp.x += mod(floor(bp.y), 2.0) * 0.5;
            vec2 bf = fract(bp);
            // QUALITY ROUND 2: the 7.5 cm brick courses aliased into a dot
            // grid at mid-distance (the user's dithered facades). Widen the
            // mortar edge by the screen derivative and fade the whole
            // pattern's contrast to its mean colour as a course approaches
            // pixel size, so brick reads as clean brick tone from afar.
            float bFw = max(fwidth(bp.x), fwidth(bp.y));
            float bFade = clamp(1.0 - bFw * 1.8, 0.0, 1.0);
            float mortar = smoothstep(0.0, 0.10 + bFw, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y) * 3.0));
            vec3 brickCol = mix(vec3(0.55, 0.52, 0.47), mix(vec3(0.40, 0.15, 0.08), vec3(0.52, 0.22, 0.12), h21(floor(bp))), mortar);
            vec3 meanBrick = mix(vec3(0.55, 0.52, 0.47), vec3(0.46, 0.185, 0.10), 0.85);
            brickCol = mix(meanBrick, brickCol, bFade);
            float bAA = clamp(1.0 - bFw * 1.2, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, brickCol, max(bAA, 0.8));
          }
          float r = h21(cell + rndB * 97.0);
          // REALISM ROUND 11: living windows — the lit threshold wobbles
          // slowly (±0.05 over ~5 min, per-window phase), so windows near
          // the lit share switch on/off through the evening instead of
          // staying frozen all night. Zero-mean, so the average lit share
          // stays uLit; only the winLit steps below use rLit.
          float rLit = r + 0.05 * sin(uTime * 0.021 + r * 47.0);
          float floorDark = step(0.82, h21(vec2(cell.y, rndB * 31.0)));
          // REALISM ROUND 3: open windows — a hash subset of panes read
          // as swung open: dark flat interior, no sky sheen, never lit
          // at night (mirrors the real-mode shader).
          float openWin = step(0.92, h21(cell * 2.9 + rndB * 61.0)) * (glassWall ? 0.0 : 1.0);
          winLit = step(rLit, uLit) * (1.0 - floorDark) * (1.0 - openWin);
          winBright = 0.3 + 0.7 * h21(cell * 1.7 + 3.1);
          winColor = mix(vec3(1.0, 0.72, 0.42), vec3(0.9, 0.93, 1.0), step(0.8, h21(cell.yx + rndB)));
          vec3 glass = mix(vec3(0.42, 0.52, 0.62), vec3(0.08, 0.1, 0.16), uNight);
          // No two panes weather the same: per-window brightness variation.
          glass *= 0.86 + 0.28 * h21(cell * 2.3 + rndB * 17.0);
          // Warm curtains behind some panes, drawn towards the top of the window.
          float curtain = step(0.62, h21(cell + 7.0)) * smoothstep(0.5, 0.85, f.y);
          glass = mix(glass, vec3(0.45, 0.38, 0.29), curtain * 0.45 * (1.0 - uNight));
          // Cheap sky sheen: panes brighten at grazing view angles, like real glass.
          vec3 vDirB = normalize(vWPos - cameraPosition);
          float fresB = pow(1.0 - abs(dot(vDirB, sN)), 3.0);
          glass += vec3(0.30, 0.40, 0.50) * fresB * 0.4 * (1.0 - uNight) * (1.0 - openWin);
          // ROUND 94: per-pane reflection variation — a diagonal sky
          // streak at a hash offset/angle per window plus dust film
          // settling at the pane foot, so neighbouring panes never
          // mirror identically. AA/distance faded, day only.
          {
            vec2 guv = vec2((f.x - wx0) / max(wx1 - wx0, 0.01), (f.y - wy0) / max(wy1 - wy0, 0.01));
            float gAng = 0.45 + 0.5 * h21(cell * 4.7 + rndB * 83.0);
            float gOff = 0.25 + 0.6 * h21(cell * 6.1 + rndB * 89.0);
            float gStreak = smoothstep(0.82, 1.0, 1.0 - abs(guv.x * gAng + guv.y * (1.0 - gAng) - gOff));
            float gFade = clamp(1.0 - length(vWPos - cameraPosition) / 180.0, 0.0, 1.0);
            glass += vec3(0.13, 0.16, 0.19) * gStreak * gFade * (1.0 - uNight) * (1.0 - openWin) * (0.4 + 0.6 * fresB);
            float gDust = (1.0 - smoothstep(0.0, 0.22, guv.y)) * (0.3 + 0.7 * h21(cell * 8.3 + rndB * 97.0));
            glass = mix(glass, glass * vec3(1.04, 0.98, 0.88) + vec3(0.03, 0.025, 0.015), gDust * 0.5 * gFade * (1.0 - uNight));
          }
          // DETAIL ROUND 6: glass gradient — panes mirror more sky at the
          // top and read darker at the bottom (interior shadow), so a
          // window is never one flat rectangle of colour.
          glass *= 0.82 + 0.36 * clamp((f.y - wy0) / max(wy1 - wy0, 0.01), 0.0, 1.0);
          // REALISM COMPLETION: interior depth — a fake room behind
          // the pane (interior mapping). The view ray in window space
          // shifts a back-wall UV by parallax, so the room reads with
          // depth as the camera moves; hash furniture blocks
          // silhouette against the back wall, with a floor band at
          // the bottom and a brighter ceiling. Distance-faded so far
          // panes keep the established glass read; curtains and open
          // panes keep theirs. Plain blocks only — no text/signs.
          if (!glassWall) {
            vec2 wuv = vec2((f.x - wx0) / max(wx1 - wx0, 0.01), (f.y - wy0) / max(wy1 - wy0, 0.01));
            vec3 vDirI = normalize(vWPos - cameraPosition);
            float parDen = max(dot(-vDirI, sN), 0.2);
            vec2 par = vec2(dot(vDirI.xz, t), vDirI.y) / parDen;
            vec2 buv = wuv + par * 0.32;
            vec3 room = mix(vec3(0.15, 0.12, 0.09), vec3(0.32, 0.27, 0.20), h21(cell * 3.1 + rndB * 7.0));
            room *= 0.7 + 0.55 * clamp(buv.y, 0.0, 1.0);
            vec2 fp1 = vec2(0.15 + 0.5 * h21(cell * 5.3 + rndB), 0.0);
            vec2 fs1 = vec2(0.25 + 0.3 * h21(cell * 7.7 + rndB * 3.0), 0.35 + 0.3 * h21(cell * 9.1 + rndB * 5.0));
            float furn = step(fp1.x, buv.x) * step(buv.x, fp1.x + fs1.x) * step(buv.y, fs1.y);
            room *= 1.0 - 0.45 * furn;
            // ROUND 94: interior side-wall shading (the room's flanks
            // darken toward the reveal), a second smaller block and a
            // plain doorway rectangle on the back wall — depth cues
            // only, no invented objects/text.
            float sideWall = smoothstep(0.28, 0.0, min(buv.x, 1.0 - buv.x));
            room *= 1.0 - 0.38 * sideWall;
            vec2 fp2 = vec2(0.55 + 0.35 * h21(cell * 11.3 + rndB * 5.0), 0.0);
            float furn2 = step(fp2.x, buv.x) * step(buv.x, fp2.x + 0.16) * step(buv.y, 0.3 + 0.25 * h21(cell * 12.7 + rndB));
            room *= 1.0 - 0.35 * furn2;
            float doorWay = step(0.08, buv.x) * step(buv.x, 0.26) * step(buv.y, 0.78)
              * step(0.6, h21(cell * 14.9 + rndB * 11.0));
            room = mix(room, room * 0.55, doorWay * 0.7);
            room = mix(room, vec3(0.09, 0.07, 0.05), smoothstep(0.22, 0.0, buv.y));
            float intFade = clamp(1.0 - length(vWPos - cameraPosition) / 160.0, 0.0, 1.0);
            glass = mix(glass, room, 0.5 * intFade * (1.0 - curtain) * (1.0 - openWin));
          }
          // REALISM ROUND 3: open panes lose the glass read entirely.
          glass = mix(glass, vec3(0.05, 0.05, 0.06), openWin * 0.85);
          if (glassWall) {
            // Curtain wall: bluish, a little brighter towards the top (sky reflection).
            glass = mix(vec3(0.30, 0.45, 0.62) + 0.12 * clamp(vWPos.y / 120.0, 0.0, 1.0), vec3(0.06, 0.08, 0.14), uNight);
            winLit = step(rLit, uLit * 1.25) * (1.0 - floorDark);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, winMask * (glassWall ? 0.9 : 0.75));
          if (!glassWall) {
            // Window depth: shadowed reveal at the top of the opening, a sunlit sill
            // line under it, and a grime streak running down from some sills.
            float recess = smoothstep(wy1 - 0.12, wy1, f.y) * winMask;
            diffuseColor.rgb *= 1.0 - 0.38 * recess;
            // DETAIL ROUND 6: side reveals — the opening's left/right edges
            // shade like the top, so the window reads set into the wall
            // instead of pasted on it.
            float sideRev = (1.0 - smoothstep(0.0, 0.06 + aa, min(f.x - wx0, wx1 - f.x))) * winMask;
            diffuseColor.rgb *= 1.0 - 0.22 * sideRev;
            float sill = step(wy0 - 0.055, f.y) * (1.0 - smoothstep(wy0 - 0.02, wy0, f.y)) * mx;
            diffuseColor.rgb *= 1.0 + 0.12 * sill;
            // ROUND 94: sill drip groove + end-cap shade under the sill.
            float dripG = step(wy0 - 0.085, f.y) * (1.0 - smoothstep(wy0 - 0.07, wy0 - 0.055, f.y)) * mx;
            diffuseColor.rgb *= 1.0 - 0.20 * dripG;
            float sillEnd = (1.0 - smoothstep(0.0, 0.03, min(f.x - wx0, wx1 - f.x))) * sill;
            diffuseColor.rgb *= 1.0 - 0.15 * sillEnd;
            float underWin = mx * (1.0 - smoothstep(0.0, wy0, f.y)) * step(0.55, h21(vec2(cell.x * 1.3, cell.y + rndB * 41.0)));
            diffuseColor.rgb *= 1.0 - 0.14 * underWin * clamp(f.y / wy0, 0.0, 1.0);
            // ROUND 111 splash zone: rain/road splash darkens and
            // browns the wall foot (bottom ~0.55 m, patchy by
            // hash) — street-level walls no longer meet the
            // pavement at full clean paint value.
            float splash111 = (1.0 - smoothstep(0.0, 0.55, vWPos.y))
              * (0.45 + 0.55 * h21(vec2(cell.x * 2.7, rndB * 53.0)));
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * vec3(0.62, 0.56, 0.48), splash111 * 0.55);
            // DETAIL ROUND 1: window frame (white / dark wood / grey per building)
            // and iron grills on a hash subset of buildings (Terai house character).
            vec3 frameCol = mix(vec3(0.82, 0.80, 0.74), vec3(0.23, 0.16, 0.10), step(0.55, h21(vec2(rndB * 19.0, 3.3))));
            frameCol = mix(frameCol, vec3(0.45, 0.46, 0.48), step(0.8, h21(vec2(rndB * 19.0, 3.3))) * 0.7);
            float frx = smoothstep(wx0 - 0.045 - aa, wx0 - 0.045 + aa, f.x) * (1.0 - smoothstep(wx1 + 0.045 - aa, wx1 + 0.045 + aa, f.x));
            float fry = smoothstep(wy0 - 0.035, wy0 - 0.005, f.y) * (1.0 - smoothstep(wy1 + 0.005, wy1 + 0.035, f.y));
            float frameRing = max(frx * fry * hasWin * (1.0 - doorCell) - winMask, 0.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, frameRing * 0.9);
            float grillOn = step(0.45, h21(vec2(rndB * 17.0, 8.9)));
            float lx = (f.x - wx0) / max(wx1 - wx0, 0.01);
            float ly = (f.y - wy0) / max(wy1 - wy0, 0.01);
            // QUALITY ROUND 2: band-limit the grill bars — widen the edge by
            // the screen derivative and fade to mean coverage when a bar
            // period approaches a pixel, so distant windows read as clean
            // glass with a hint of grill instead of dot noise.
            float barFw = fwidth(lx * 5.0);
            float barsV = smoothstep(0.78 - barFw, 0.92 + barFw, fract(lx * 5.0));
            barsV = mix(0.30, barsV, clamp(1.0 - barFw * 1.8, 0.0, 1.0));
            float barsH = (1.0 - smoothstep(0.03, 0.09 + fwidth(ly), abs(ly - 0.5))) * 0.9;
            float bars = max(barsV, barsH);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.10, 0.11), bars * winMask * grillOn * 0.9);
            winBright *= 1.0 - 0.35 * bars * grillOn;
            // DETAIL ROUND 6: window joinery — a centre mullion and a
            // transom bar in the frame colour divide every pane, the way
            // real timber/aluminium windows are built. Wider windows get
            // two mullions (thirds) on a per-building hash.
            // QUALITY ROUND 2: mullion edges widen with the screen
            // derivative (never thinner than a pixel) and their contrast
            // fades when deeply sub-pixel, so joinery stays a clean line
            // at close zoom and melts into the pane at distance.
            float mfw = max(fwidth(lx), fwidth(ly)) * 1.5;
            float mullV = (1.0 - smoothstep(0.015, 0.015 + mfw, abs(lx - 0.5)))
              + step(0.6, h21(vec2(rndB * 43.0, 5.1))) * (1.0 - smoothstep(0.015, 0.015 + mfw, min(abs(lx - 0.33), abs(lx - 0.67))));
            float mullH = 1.0 - smoothstep(0.02, 0.02 + mfw, abs(ly - 0.58));
            float mull = clamp(max(mullV, mullH), 0.0, 1.0) * winMask;
            mull *= 1.0 - 0.55 * smoothstep(0.06, 0.18, mfw);
            diffuseColor.rgb = mix(diffuseColor.rgb, frameCol * 0.92, mull * 0.9);
            winBright *= 1.0 - 0.25 * mull;
            // ROUND 87: open louvre shutters flanking the window on a
            // seeded subset of buildings (Terai house character) —
            // slatted panels in faded green/blue/wood, never over glass.
            float louvreOn = step(0.70, h21(vec2(rndB * 53.0, 4.7))) * hasWin * (1.0 - doorCell);
            float louvL = smoothstep(wx0 - 0.20 - aa, wx0 - 0.20 + aa, f.x) * (1.0 - smoothstep(wx0 - 0.06 - aa, wx0 - 0.06 + aa, f.x));
            float louvR = smoothstep(wx1 + 0.06 - aa, wx1 + 0.06 + aa, f.x) * (1.0 - smoothstep(wx1 + 0.20 - aa, wx1 + 0.20 + aa, f.x));
            float louvY = smoothstep(wy0 - aay, wy0 + aay, f.y) * (1.0 - smoothstep(wy1 - aay, wy1 + aay, f.y));
            float louv = max(louvL, louvR) * louvY * louvreOn;
            float louvSlat = mix(0.5, fract(f.y * 16.0), clamp(1.0 - fwidth(f.y * 16.0) * 1.6, 0.0, 1.0));
            vec3 louvCol = mix(vec3(0.16, 0.32, 0.24), vec3(0.14, 0.26, 0.42), step(0.5, h21(vec2(rndB * 59.0, 2.1))));
            louvCol = mix(louvCol, vec3(0.30, 0.20, 0.12), step(0.8, h21(vec2(rndB * 59.0, 2.1))));
            diffuseColor.rgb = mix(diffuseColor.rgb, louvCol * (0.72 + 0.45 * louvSlat), louv * 0.92);
          }
          // Some windows are shuttered / boarded (common in the bazaar): darker
          // brown-grey instead of glass, and never lit at night.
          float shuttered = step(0.88, h21(cell * 3.1 + rndB * 53.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.1), winMask * shuttered * (1.0 - step(0.5, uNight)) * 0.85);
          winLit *= 1.0 - shuttered;
          // REALISM ROUND 11: warm spill — the wall below a lit window
          // catches its light at night (emissive, so it reads after
          // dark), strongest just under the sill and fading over ~0.8 m.
          // Same cell's lit state, so no new data; doors, blank cells,
          // shuttered panes and curtain walls stay dark.
          spillLit = winLit * mx * (1.0 - smoothstep(0.0, 0.25, wy0 - f.y)) * step(f.y, wy0) * (1.0 - doorCell) * (glassWall ? 0.0 : 1.0);
          // Ground floor door (DETAIL ROUND 1): framed, panelled double leaf with
          // centre seam and lintel shadow, colour per building (dark wood / blue /
          // green / maroon). Same cells as the established doorway, so the
          // geometry canopies/steps still line up with it.
          if (doorCell > 0.5) {
            float dx0 = 0.38, dx1 = 0.62, dy1 = 0.74;
            float dFrame = smoothstep(dx0 - 0.05 - aa, dx0 - 0.05 + aa, f.x) * (1.0 - smoothstep(dx1 + 0.05 - aa, dx1 + 0.05 + aa, f.x))
              * (1.0 - smoothstep(dy1 + 0.02, dy1 + 0.06, f.y));
            float dLeaf = smoothstep(dx0 - aa, dx0 + aa, f.x) * (1.0 - smoothstep(dx1 - aa, dx1 + aa, f.x))
              * (1.0 - smoothstep(dy1 - 0.02, dy1 + 0.02, f.y));
            float dPick = h21(vec2(rndB * 29.0, 1.9));
            vec3 doorCol = dPick < 0.45 ? vec3(0.20, 0.13, 0.08) : dPick < 0.65 ? vec3(0.10, 0.22, 0.45) : dPick < 0.85 ? vec3(0.10, 0.30, 0.18) : vec3(0.35, 0.10, 0.12);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.75, 0.68), dFrame * 0.9);
            diffuseColor.rgb = mix(diffuseColor.rgb, doorCol, dLeaf * 0.95);
            float seam = (1.0 - smoothstep(0.0, 0.02, abs(f.x - 0.5))) * dLeaf;
            float panel = (smoothstep(0.10, 0.12, f.y) * (1.0 - smoothstep(0.30, 0.32, f.y))
              + smoothstep(0.42, 0.44, f.y) * (1.0 - smoothstep(0.62, 0.64, f.y))) * dLeaf;
            diffuseColor.rgb *= 1.0 - 0.25 * seam - 0.10 * panel;
            float lintel = smoothstep(dy1 + 0.06, dy1 + 0.10, f.y) * (1.0 - smoothstep(dy1 + 0.14, dy1 + 0.20, f.y)) * dFrame;
            diffuseColor.rgb *= 1.0 - 0.18 * lintel;
            // ROUND 94: door hardware + depth — reveal shade at the
            // leaf edges, lever handles by the centre seam, hinges on
            // the outer edges, kick plate, transom vent above the
            // leaf, threshold shadow at the foot. AA-faded lines.
            float dReveal = (1.0 - smoothstep(0.0, 0.035 + aa, min(f.x - dx0, dx1 - f.x))) * dLeaf;
            diffuseColor.rgb *= 1.0 - 0.28 * dReveal;
            float dHandle = (1.0 - smoothstep(0.0, 0.018 + aa, abs(abs(f.x - 0.5) - 0.045)))
              * (1.0 - smoothstep(0.0, 0.035, abs(f.y - 0.34))) * dLeaf;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.52, 0.46), dHandle * 0.9);
            float dHinge = (1.0 - smoothstep(0.0, 0.016 + aa, min(f.x - dx0, dx1 - f.x)))
              * min(1.0, (1.0 - smoothstep(0.0, 0.03, abs(f.y - 0.14)))
                + (1.0 - smoothstep(0.0, 0.03, abs(f.y - 0.58)))) * dLeaf;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), dHinge * 0.85);
            float kick = step(f.y, 0.09) * dLeaf;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.04), kick * 0.8);
            float transom = smoothstep(dx0, dx0 + aa, f.x) * (1.0 - smoothstep(dx1 - aa, dx1, f.x))
              * smoothstep(dy1 + 0.015, dy1 + 0.03, f.y) * (1.0 - smoothstep(dy1 + 0.09, dy1 + 0.11, f.y));
            float transomSlat = mix(0.5, fract(f.y * 90.0), clamp(1.0 - fwidth(f.y * 90.0) * 1.6, 0.0, 1.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.13, 0.12) * (0.7 + 0.6 * transomSlat), transom * 0.9);
            float thresh = (1.0 - smoothstep(0.0, 0.025, f.y)) * dFrame;
            diffuseColor.rgb *= 1.0 - 0.3 * thresh;
          }
          // ROUND 94: vent jali — a small louvred vent high on blank
          // wall cells of a hash subset (stairwell/bathroom vent
          // character; plain slats, never lettering).
          {
            float jaliOn = step(0.82, h21(cell * 6.7 + rndB * 101.0)) * (1.0 - hasWin) * (1.0 - doorCell)
              * step(0.5, cell.y) * (glassWall ? 0.0 : 1.0);
            float jali = smoothstep(0.40, 0.42, f.x) * (1.0 - smoothstep(0.58, 0.60, f.x))
              * smoothstep(0.66, 0.68, f.y) * (1.0 - smoothstep(0.82, 0.84, f.y)) * jaliOn;
            float jaliSlat = mix(0.5, fract(f.y * 55.0), clamp(1.0 - fwidth(f.y * 55.0) * 1.6, 0.0, 1.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.28, 0.25) * (0.55 + 0.7 * jaliSlat), jali * 0.9);
          }
        }
        // Weathering so walls and roofs read as plaster, concrete and metal rather than plastic (#28):
        // less saturated paint, blotches, rain streaks under each floor, dark splash zone at the foot.
        {
          float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 0.82);
          float seedOff = rndB * 61.0;
          // Per-building paint variance: neighbouring houses are never painted quite
          // the same cream — a gentle brightness/warmth shift per building breaks up
          // the flat "one colour per street" look without leaving the palette.
          float bVar = h21(vec2(floor(vSeed * 7.0), 3.7));
          diffuseColor.rgb *= 0.90 + 0.20 * bVar;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 1.0, 0.93), step(0.55, bVar) * 0.5);
          // Saturation varies per building too: fresh paint next to sun-faded paint.
          float satVar = h21(vec2(floor(vSeed * 13.0), 8.1));
          float lum2 = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(vec3(lum2), diffuseColor.rgb, 0.76 + 0.46 * satVar);
          if (abs(bN.y) < 0.3) {
            vec2 t2 = normalize(vec2(-sN.z, sN.x));
            float u2 = dot(vWPos.xz, t2);
            diffuseColor.rgb *= 0.88 + 0.2 * fbm3(vec2(u2, vWPos.y) * 0.35 + seedOff);
            float fy = fract(vWPos.y / 3.3);
            float streakN = mix(0.5, vn(vec2(u2 * 1.4, floor(vWPos.y / 3.3) + seedOff)), clamp(1.0 - fwidth(u2 * 1.4) * 1.6, 0.0, 1.0));
            float streak = smoothstep(0.55, 0.95, streakN) * (1.0 - fy);
            diffuseColor.rgb *= 1.0 - 0.16 * streak;
            // Floor slab edge: a shadow line at each storey with a lit lip under it.
            diffuseColor.rgb *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.03, fy)) + 0.06 * smoothstep(0.03, 0.06, fy) * (1.0 - smoothstep(0.06, 0.1, fy));
            // DETAIL ROUND 6: shadow band just under each slab (the wall
            // strip the slab above shades), deepening the storey rhythm.
            diffuseColor.rgb *= 1.0 - 0.10 * smoothstep(0.86, 1.0, fy);
            // ROUND 87: painted floor band under the slab on a seeded
            // subset (the coloured stripe Terai houses carry between
            // storeys) — teal/maroon/ochre by building hash, weathered
            // with the wall, never over glass.
            float bandOn = step(0.74, h21(vec2(rndB * 67.0, 6.3)));
            float band = smoothstep(0.80, 0.83, fy) * (1.0 - smoothstep(0.90, 0.93, fy)) * bandOn;
            vec3 bandCol = mix(vec3(0.08, 0.38, 0.40), vec3(0.42, 0.12, 0.14), step(0.45, h21(vec2(rndB * 71.0, 3.9))));
            bandCol = mix(bandCol, vec3(0.62, 0.42, 0.14), step(0.8, h21(vec2(rndB * 71.0, 3.9))));
            diffuseColor.rgb = mix(diffuseColor.rgb, bandCol * (0.85 + 0.3 * fbm3(vec2(u2, vWPos.y) * 0.4 + seedOff)), band * 0.75 * (1.0 - winMask));
            // Terai dust splash zone: warm tan grime near the ground.
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 0.96, 0.86), (1.0 - smoothstep(0.0, 1.6, vWPos.y)) * 0.45);
            // DETAIL ROUND 6: plinth — the darker base band every Terai
            // house sits on, with a sunlit lip along its top edge.
            float plinth = 1.0 - smoothstep(0.42, 0.5, vWPos.y);
            diffuseColor.rgb *= 1.0 - 0.26 * plinth * (1.0 - winMask);
            float plinthLip = smoothstep(0.48, 0.52, vWPos.y) * (1.0 - smoothstep(0.52, 0.58, vWPos.y));
            diffuseColor.rgb *= 1.0 + 0.07 * plinthLip * (1.0 - winMask);
            // DETAIL ROUND 6: algae/moss tint where damp lingers low on
            // the wall, and pale efflorescence (salt bloom) patches
            // higher up — both patchy, never over glass.
            float algae = (1.0 - smoothstep(0.0, 1.1, vWPos.y)) * smoothstep(0.55, 0.8, fbm3(vec2(u2, vWPos.y) * 0.5 + seedOff + 77.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.86, 0.66), algae * 0.5 * (1.0 - winMask));
            float effl = smoothstep(0.68, 0.85, fbm3(vec2(u2, vWPos.y) * 0.28 + seedOff + 91.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.77, 0.72), effl * 0.32 * (1.0 - winMask));
            // DETAIL ROUND 1: peeling paint — patches where the coat has failed
            // to bare plaster (never over window glass).
            float peelAmt = 0.55 * h21(vec2(rndB * 23.0, 9.4));
            float peel = smoothstep(0.66, 0.82, fbm3(vec2(u2, vWPos.y) * 0.45 + seedOff + 41.0)) * peelAmt;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.57, 0.50), peel * (1.0 - winMask));
            // OVERHAUL PHASE 1 (§15 facades / §21 materials): plaster
            // micro-grain and hairline shrinkage cracks at close
            // range (parametric weathering, never over glass),
            // AA-faded so distant facades stay clean and sharp.
            float p1GrainAA = clamp(1.0 - max(fwidth(u2), fwidth(vWPos.y)) * 18.0 * 1.4, 0.0, 1.0);
            float p1Grain = mix(0.5, h21(floor(vec2(u2, vWPos.y) * 18.0) + seedOff), p1GrainAA);
            diffuseColor.rgb *= 1.0 + (p1Grain - 0.5) * 0.10 * (1.0 - winMask);
            float p1CrackN = abs(fbm3(vec2(u2 * 0.8, vWPos.y * 0.35) + seedOff + 701.0) - 0.5);
            float p1Crack = (1.0 - smoothstep(0.0, 0.018, p1CrackN)) * smoothstep(0.45, 0.75, fbm3(vec2(u2, vWPos.y) * 0.12 + seedOff + 709.0));
            float p1CrackFade = clamp(1.0 - length(vWPos - cameraPosition) / 140.0, 0.0, 1.0);
            diffuseColor.rgb *= 1.0 - 0.20 * p1Crack * p1CrackFade * (1.0 - winMask);
            // ROUND 113 facade furniture/wear (mirrors real mode):
            // mosquito-mesh screen over the panes on a subset,
            // plain meter box + conduit run at the ground floor,
            // and a repaint patch rectangle in a fresher tone.
            // Parametric dressing only, never lettering.
            float meshOn = step(0.55, h21(vec2(rndB * 113.0, 4.7)));
            float meshAA = clamp(1.0 - max(fwidth(u2), fwidth(vWPos.y)) * 55.0 * 1.4, 0.0, 1.0);
            float meshGrid = step(0.5, fract(u2 * 55.0)) * step(0.5, fract(vWPos.y * 55.0));
            diffuseColor.rgb *= 1.0 - 0.22 * winMask * meshOn * meshGrid * meshAA;
            float meterOn = step(0.45, h21(vec2(rndB * 127.0, 8.3)));
            float meterU = fract(u2 / 7.0 + rndB * 3.1) * 7.0;
            float meterBox = step(0.25, meterU) * step(meterU, 0.62)
              * step(1.15, vWPos.y) * step(vWPos.y, 1.72) * meterOn;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.18),
              meterBox * (1.0 - winMask) * 0.9);
            float conduit = (1.0 - smoothstep(0.0, 0.025, abs(meterU - 0.44)))
              * step(1.72, vWPos.y) * meterOn;
            diffuseColor.rgb *= 1.0 - 0.35 * conduit * (1.0 - winMask);
            float repaintOn = step(0.6, h21(vec2(rndB * 131.0, 2.1)));
            vec2 rp = vec2(fract(u2 / 9.0 + rndB * 5.7), fract(vWPos.y / 6.6 + rndB * 2.3));
            float repaint = step(0.15, rp.x) * step(rp.x, 0.55)
              * step(0.2, rp.y) * step(rp.y, 0.62) * repaintOn;
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * 1.16 + vec3(0.025), repaint * (1.0 - winMask) * 0.8);
          } else if (bN.y > 0.97) {
            diffuseColor.rgb *= 0.8 + 0.3 * fbm3(vWPos.xz * 0.3 + seedOff);
            // Damp stains pooling on flat concrete roofs.
            float stain = smoothstep(0.62, 0.85, fbm3(vWPos.xz * 0.22 + seedOff + 29.0));
            diffuseColor.rgb *= 1.0 - 0.18 * stain;
            // DETAIL ROUND 1: weathered black-grey flat roofs are very common in
            // the catalogue — a per-building dark variant.
            float darkRoof = step(0.55, h21(vec2(floor(vSeed * 3.0), 5.9)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.05), darkRoof * 0.6);
            // DETAIL ROUND 6: flat-roof expansion joints (the grid every
            // concrete roof slab is cast in) and per-building roof tint
            // variety — warm grey, cool grey, faint red-oxide wash.
            vec2 rj = fract(vWPos.xz / 3.0);
            float rJfw = max(fwidth(rj.x), fwidth(rj.y));
            float rJoint = smoothstep(0.0, 0.03 + rJfw, min(min(rj.x, 1.0 - rj.x), min(rj.y, 1.0 - rj.y)));
            diffuseColor.rgb *= mix(0.80, 1.0, rJoint);
            float roofTint = h21(vec2(floor(vSeed * 5.0), 7.7));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 0.98, 0.86), step(0.62, roofTint) * 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.91, 0.97, 1.06), (1.0 - step(0.30, roofTint)) * 0.5);
            // OVERHAUL PHASE 1: flat-roof gravel aggregate speckle
            // and shallow ponding sheen in the low spots (parametric
            // dressing; AA/distance faded).
            float p1RoofAA = clamp(1.0 - max(fwidth(vWPos.x), fwidth(vWPos.z)) * 12.0 * 1.4, 0.0, 1.0);
            float p1Gravel = mix(0.5, h21(floor(vWPos.xz * 12.0) + seedOff), p1RoofAA);
            diffuseColor.rgb *= 1.0 + (p1Gravel - 0.5) * 0.18;
            float p1Pond = smoothstep(0.66, 0.82, fbm3(vWPos.xz * 0.16 + seedOff + 719.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.6 + vec3(0.10, 0.13, 0.17), p1Pond * 0.45);
            // ROUND 94: roof drain outlet — dark ring + damp tail
            // where ponding water leaves the slab (seeded per roof).
            {
              vec2 drainC = vec2(h21(vec2(rndB * 103.0, 1.3)), h21(vec2(rndB * 107.0, 2.9))) * 6.0;
              vec2 drainRel = mod(vWPos.xz - drainC, 6.0) - 3.0;
              float drainD = length(drainRel);
              float drainFade = clamp(1.0 - length(vWPos - cameraPosition) / 160.0, 0.0, 1.0);
              float drainRing = (1.0 - smoothstep(0.10, 0.16, drainD)) * drainFade;
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.10, 0.10), drainRing * 0.8);
              float drainTail = (1.0 - smoothstep(0.0, 0.35, abs(drainRel.x)))
                * smoothstep(0.0, 0.8, drainRel.y) * (1.0 - smoothstep(0.8, 1.6, drainRel.y)) * drainFade;
              diffuseColor.rgb *= 1.0 - 0.18 * drainTail;
            }
            // ROUND 113 red-oxide terrace tiles on a subset of flat
            // roofs (the chequered tile finish common on Terai
            // terraces), AA-faded; plain roofs untouched.
            float terraceOn = step(0.62, h21(vec2(rndB * 137.0, 6.9)));
            vec2 tt = vWPos.xz / 0.32;
            float ttAA = clamp(1.0 - max(fwidth(tt.x), fwidth(tt.y)) * 1.6, 0.0, 1.0);
            float ttCheck = mod(floor(tt.x) + floor(tt.y), 2.0);
            vec3 ttCol = mix(vec3(0.42, 0.20, 0.13), vec3(0.52, 0.27, 0.17), ttCheck)
              * (0.85 + 0.3 * fbm3(vWPos.xz * 0.5 + seedOff));
            diffuseColor.rgb = mix(diffuseColor.rgb, ttCol, terraceOn * ttAA * 0.75);
          } else {
            // Pitched roofs: corrugated tin / tile rows with rust weathering
            // (satellite: blue tin dominant, rust patches and down-slope streaks).
            vec2 d2 = normalize(sN.xz + vec2(1e-4));
            vec2 ac = vec2(-d2.y, d2.x);
            float a2 = dot(vWPos.xz, ac);
            float s2 = dot(vWPos.xz, d2);
            // ROUND 87: clay-tile rows where the roof colour is
            // reddish (mirrors the real-mode tile branch) instead of
            // tin corrugation on every pitched roof.
            float tileM = smoothstep(0.10, 0.20, diffuseColor.r - diffuseColor.b) * smoothstep(0.18, 0.30, diffuseColor.r);
            if (tileM > 0.001) {
              vec2 tp = vec2(a2 / 0.22, s2 / 0.30);
              tp.x += mod(floor(tp.y), 2.0) * 0.5;
              vec2 tf = fract(tp);
              float tileAA = clamp(1.0 - max(fwidth(tp.x), fwidth(tp.y)) * 1.6, 0.0, 1.0);
              vec3 tileCol = diffuseColor.rgb * (0.78 + 0.40 * h21(floor(tp) + seedOff));
              tileCol *= mix(0.86, mix(0.62, 1.05, tf.y) * mix(0.82, 1.0, smoothstep(0.0, 0.18, min(tf.x, 1.0 - tf.x))), tileAA);
              diffuseColor.rgb = mix(diffuseColor.rgb, tileCol, tileM);
            }
            float wave = 0.5 + 0.5 * sin(a2 * 6.2831 / 0.19);
            float aa2 = clamp(1.0 - fwidth(a2 / 0.19) * 3.0, 0.0, 1.0);
            diffuseColor.rgb *= 1.0 + (0.85 + 0.15 * wave * aa2 - 1.0) * (1.0 - tileM);
            // DETAIL ROUND 1: sheet seams every ~0.9 m, each sheet weathering at
            // its own rate (the real-mode shader already had these).
            float sheet = h21(vec2(floor(a2 / 0.9), rndB * 31.0));
            float seam = smoothstep(0.0, 0.05 + fwidth(a2 / 0.9) * 2.0, abs(fract(a2 / 0.9) - 0.5) * 2.0);
            diffuseColor.rgb *= (0.88 + 0.22 * sheet) * mix(0.82, 1.0, seam);
            // DETAIL ROUND 6: moss creeping over shaded pitched roofs on
            // a hash subset of buildings (monsoon character).
            float moss = smoothstep(0.62, 0.85, fbm3(vWPos.xz * 0.35 + seedOff + 53.0)) * step(0.5, h21(vec2(rndB * 37.0, 2.9)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.38, 0.20), moss * 0.35);
            float rust = smoothstep(0.6, 0.9, fbm3(vWPos.xz * 0.45 + seedOff + 13.0));
            float streak = smoothstep(0.6, 0.95, vn(vec2(a2 * 2.5, s2 * 0.12 + seedOff)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.2, 0.11), max(rust * 0.55, streak * 0.3));
            diffuseColor.rgb *= 0.82 + 0.26 * fbm3(vWPos.xz * 0.3 + seedOff);
            // ROUND 94: tin sheet screw rows (fixings along the sheet
            // seams, rust-bleeding) + eave shadow where the slope
            // meets the wall head. AA/distance faded.
            {
              float screwFade = clamp(1.0 - length(vWPos - cameraPosition) / 120.0, 0.0, 1.0)
                * clamp(1.0 - max(fwidth(a2), fwidth(s2)) * 9.0 * 1.4, 0.0, 1.0);
              float screwRow = 1.0 - smoothstep(0.0, 0.05, abs(fract(s2 / 0.9) - 0.5) * 0.9);
              float screwDot = step(0.82, h21(floor(vec2(a2 / 0.19, s2 / 0.9)) + seedOff));
              float screw = screwRow * screwDot * screwFade * (1.0 - tileM);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.18, 0.10), screw * 0.7);
              // Algae-darkened lower slope band (splash-back zone).
              diffuseColor.rgb *= 1.0 - 0.10 * screwFade * smoothstep(0.75, 0.95, fbm3(vWPos.xz * 0.2 + seedOff + 733.0));
              // ROUND 113 horizontal sheet-overlap seams down the
              // slope + a faded repaint patch on the tin.
              float overlap = 1.0 - smoothstep(0.0, 0.03, abs(fract(s2 / 1.8) - 0.5) * 1.8);
              diffuseColor.rgb *= 1.0 - 0.16 * overlap * screwFade * (1.0 - tileM);
              float tinPatch = smoothstep(0.68, 0.85, fbm3(vWPos.xz * 0.14 + seedOff + 751.0))
                * step(0.5, h21(vec2(rndB * 139.0, 3.3)));
              diffuseColor.rgb = mix(diffuseColor.rgb,
                diffuseColor.rgb * 1.18 + vec3(0.02), tinPatch * (1.0 - tileM) * 0.6);
            }
          }
          // ROUND 144: rain-soaked walls/roofs darken like the wet
          // streets below (roofs full dose, walls wind-driven +
          // splash-back at the base, glass excluded; dry unchanged).
          float wet144 = r144BuildingWet(uWet, sN.y, vWPos.y, winMask) * (1.0 - step(0.5, uSourceView));
          diffuseColor.rgb *= 1.0 - 0.30 * wet144;
          // Ambient occlusion where walls meet the ground.
          diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 2.2, vWPos.y));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.32, 0.08), vSelected * 0.85);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += winColor * winMask * winLit * winBright * uNight * 0.9;
        // REALISM ROUND 11: warm spill from lit windows onto the wall below.
        totalEmissiveRadiance += vec3(1.0, 0.62, 0.30) * spillLit * uNight * 0.9;
        // Selected building (#10): warm accent tint + glow.
        totalEmissiveRadiance += vec3(0.55, 0.14, 0.0) * vSelected;`,
      );
  };
  // ROUND 89: plaster grain + clay-tile (pitched reddish roofs) +
  // brick (vertical reddish walls) textures under the facade paint.
  patchTextureDetail(mat, 'plaster', { roof: 'rooftile', wall: 'brick' });
  return mat;
}

/** Linear-space GLSL vec3 literal for a hex colour. */
function hexToVec(hex: string): string {
  const c = new THREE.Color(hex);
  return `${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}`;
}
