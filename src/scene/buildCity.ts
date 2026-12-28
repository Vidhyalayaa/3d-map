import * as THREE from 'three';
import { clipCityToBBox } from '../data/clip';
import { hashString, rng } from '../data/rand';
import type { CityData } from '../data/types';
import { LocalProjection } from '../geo/projection';
import { BAZAAR_RADIUS, bazaarCentre, inBazaar } from './bazaar';
import { inMarketLanes, marketLanesZone, type MarketLanesZone } from './marketLanes';
import { busParkCentre, busParkYaw } from './busPark';
import { busStationZone } from './busStation';
import { campusCentre, campusYaw } from './campus';
import { hospitalCentre, hospitalYaw } from './hospital';
import { templeCentre, templeYaw } from './temple';
import { municipalAnchors, municipalYaw, municipalZone } from './municipal';
import { districtAdminAnchors, districtAdminYaw, districtAdminZone } from './districtAdmin';
import { mahendraParkAnchors, mahendraParkYaw, mahendraParksZone } from './mahendraParks';
import { madannChowkAnchors, madannChowkYaw, madannChowkZone } from './madannChowk';
import { eyeHospitalAnchors, eyeHospitalZone } from './eyeHospital';
import { highwayAnchors, highwayZone } from './highwayFrontage';
import { airportRoadAnchors, airportRoadZone } from './airportRoad';
import { hospitalRoadAnchors, hospitalRoadZone } from './hospitalRoad';
import { universityRoadAnchors, universityRoadZone } from './universityRoad';
import { residentialBlockAnchors, residentialBlockZone } from './residentialBlocks';
import { westernFrontageAnchors, westernFrontageZone } from './westernFrontage';
import { madanChowkAnchors, madanChowkZone } from './madanChowk';
import { mahakaliRiverfrontAnchors, mahakaliRiverfrontZone } from './mahakaliRiverfront';
import { buildBuildings } from './buildings';
import { buildFwu, FWU_CENTER, FWU_GATE_CLEAR_RECTS, FWU_HERO_RECTS, FWU_OFFSET, fwuInBBox } from './fwu';
import { buildLandscape } from './landscape';
import { sampleAlong } from './geometry';
import { buildPowerDetails } from './powerDetails';
import { buildInfrastructure } from './infrastructure';
import { buildPoiDetails, type PoiSpot } from './poiDetails';
import { fieldsPondsLayout } from './fieldsPonds';
import { airstripLayout } from './airstrip';
import { outskirtsLayout } from './outskirts';
import { campusMaidanLayout } from './campusMaidan';
import { centralParkRing } from './park';
import { buildRoads, type RailPath, type RoadPath } from './roads';
import { buildStreetDetails, type VendorSpot } from './streetDetails';
import type { TrafficZones } from './trafficZones';

export interface BuiltCity {
  group: THREE.Group;
  paths: RoadPath[];
  railPaths: RailPath[];
  buildings: number;
  trees: number;
  buildingIds: string[];
  /** Place zones already derived for the scene, reused by Traffic. */
  zones: TrafficZones;
}

/** Pure geometry generation: CityData → meshes. Runs in the build worker (or inline as a fallback). */
export function buildCity(input: CityData, onProgress: (f: number, detail: string) => void = () => {}): BuiltCity {
  const data = clipCityToBBox(input);
  const proj = new LocalProjection(data.bbox);
  const group = new THREE.Group();
  onProgress(0.05, 'Roads & bridges');
  // The bazaar core as one place (see bazaar.ts): computed from the data,
  // null when the dataset has no bazaar anchor.
  const bazaar = bazaarCentre(data, proj);
  // MAH-002 planned market lanes (see marketLanes.ts): the numbered-lane
  // grid rectangle around the bazaar disc, minus the disc itself. Null
  // when the dataset has no bazaar anchor or lacks the boundary lanes.
  const lanes = marketLanesZone(data, proj, bazaar);
  // The bus park as one place (see busPark.ts): computed from the data,
  // null when the dataset has no bus-station POI.
  const busPark = busParkCentre(data, proj);
  // MAH-003 bus station rectangle (see busStation.ts): the station
  // ground derived from its bounding roads around the POI anchor.
  // Null when the boundary cannot be established — the AREA-003 disc
  // behaviour then stands alone.
  const station = busStationZone(data, proj, busPark);
  // The provincial hospital area as one place (see hospital.ts): computed
  // from the data, null when the dataset has no hospital anchor.
  const hospital = hospitalCentre(data, proj);
  // The Siddhanath temple area as one place (see temple.ts): computed
  // from the data, null when the dataset has no temple anchor.
  const temple = templeCentre(data, proj);
  // The Siddhanath Science Campus / maidan area as one place (see
  // campus.ts): computed from the data, null when the dataset has no
  // campus anchor.
  const campus = campusCentre(data, proj);
  // MAH-004 municipal town hall + institutional surroundings (see
  // municipal.ts): three classified anchors (executive office, City
  // Hall, Multipurpose Building) and the executive compound
  // rectangle derived from its bounding roads. Null when the dataset
  // has no municipal anchor (the bundled snapshot) — nothing is
  // invented.
  const municipal = municipalAnchors(data, proj);
  const muZone = municipalZone(data, proj, municipal);
  // MAH-005 District Administration Office + government cluster (see
  // districtAdmin.ts): name-classified anchors (District Admin, CDO
  // Quarter, Traffic Office, Court, Inland Revenue, Survey, Ayurved,
  // City Police label-only) and the cluster rectangle derived from
  // the anchor extent + bounding roads. Null when the dataset has
  // no District Administration anchor (the bundled snapshot).
  const districtAdmin = districtAdminAnchors(data, proj);
  const daZone = districtAdminZone(data, proj, districtAdmin);
  // MAH-006 Mahendranagar parks (see mahendraParks.ts): the
  // Mahendra Statue Park (name-classified) and the triangular
  // Campus Rd park (park-kind area). The triangular layout is
  // guarded off where park.ts already builds that park (the
  // bundled snapshot's manual features) — park.ts is untouched.
  const mahParks = mahendraParkAnchors(data, proj);
  const mahParksZone = mahendraParksZone(data, proj, mahParks);
  // MAH-007 Madann Chowk (see madannChowk.ts): the bazaar NW
  // junction (Airport Rd × Campus Rd / Street Number 5),
  // name-classified (double-n only — the NH01 "Madan Chowk" is
  // a different junction and never matches), with the junction
  // node and arms derived from the road graph. Null when the
  // dataset has no Madann Chowk anchor.
  const chowk = madannChowkAnchors(data, proj);
  const chowkZone = madannChowkZone(data, proj, chowk);
  // MAH-008 Eye Hospital (see eyeHospital.ts): the Mahendranagar
  // Eye Hospital compound east of the Shalghadi Rd junction,
  // name-classified among hospital POIs so it never steals
  // AREA-004's Provincial anchor (hospital.ts is untouched;
  // the Provincial anchor is classified record-only). Null
  // when the dataset has no eye-named hospital POI (the
  // bundled snapshot carries the fronting road but no POI).
  const eye = eyeHospitalAnchors(data, proj);
  const eyeZone = eyeHospitalZone(data, proj, eye);
  // MAH-009 Mahendra Highway frontage (see highwayFrontage.ts):
  // the NH01 corridor north of the bazaar grid, name-classified
  // among motorway/primary/secondary roads so it never grabs
  // an unnamed arterial. Null when the dataset carries no
  // Mahendra-named highway (the bundled snapshot stops south
  // of NH01 — the corridor lives in the streamed world + demo).
  const hwZone = highwayZone(data, proj, highwayAnchors(data, proj));
  // MAH-010 Airport Road (see airportRoad.ts): the bazaar's
  // northern-edge corridor Madann Chowk → Hospital Link,
  // name-classified (एअरपोर्ट सडक / Airport Road). The
  // bundled snapshot carries the named road west of Madann
  // Chowk (the east arm is unnamed there — no continuity
  // grab); the full segment derives in the streamed world.
  // Null when the dataset carries no Airport-named road.
  const arZone = airportRoadZone(data, proj, airportRoadAnchors(data, proj));
  // MAH-011 Hospital Road + Eye Hospital Marg (see
  // hospitalRoad.ts): TWO parallel E–W corridors ~150–180 m
  // apart, name-classified separately (अस्पताल रोड upper /
  // आँखा अस्पताल मार्ग lower; "Hospital Link" anchors neither).
  // The bundled snapshot carries both named roads but zero
  // medical POIs — facility anchors live in the streamed
  // world + demo. Null when neither corridor derives.
  const hrZone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj));
  // MAH-012 University Road + Science Campus Road (see
  // universityRoad.ts): TWO parallel NW–SE corridors meeting
  // at Pusplal Chowk, name-classified separately (Science
  // pattern first; "University Road" is an OSM-only name on
  // the west road's southern segment). The bundled snapshot
  // carries NEITHER corridor name and zero education POIs —
  // the corridors live in the streamed world + demo. Null
  // when neither corridor derives.
  const urZone = universityRoadZone(data, proj, universityRoadAnchors(data, proj));
  // MAH-013 Central Residential Blocks (see
  // residentialBlocks.ts): the L-shaped Ward 18 housing —
  // WEST block west of Sadak 5/Campus Rd (Janaki Tol side)
  // + SOUTH block south of Eye Marg (unnamed lanes) —
  // derived from the residential lane network against the
  // named boundary roads (no ward polygons in the data;
  // NO north or east block exists and none is derived).
  // The bundled snapshot DOES derive both blocks (most of
  // the west block + the south block's northern slice).
  // Null when neither block derives.
  const rbZone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
  // MAH-014 Western Frontage (see westernFrontage.ts):
  // Option B narrow scope — the Gobralya-18 north
  // frontage + the Airport Rd north institutional strip
  // only. The imagery study found NO distinct western
  // blocks outside MAH-013; the Kiran Tol / Harit Tole
  // rural fringe stays fields + base-layer buildings.
  // MAH-014 begins west of the ditch tree-line / west of
  // Gobralya-18 and north of Airport Rd — the Janaki Tol
  // grid (MAH-013) never classifies. The bundled snapshot
  // derives the north strip only as a thin sliver
  // (Airport Rd at its north bbox edge; the Gobralya
  // north segment west of the bbox) — the full scope
  // lives in the streamed world + demo. Null when
  // neither sub-zone derives.
  const wfZone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj), rbZone);
  // MAH-015 Madan Chowk + NH01 canal bridge (see
  // madanChowk.ts): the single-n junction at the MAH-009
  // corridor's NW terminus — NOT Madann Chowk (MAH-007).
  // Anchored on a bridge-flagged Mahendra segment and/or a
  // Mahendra × canal-waterway crossing; null without a
  // Mahendra-named highway (snapshot stops south of NH01).
  const mdZone = madanChowkZone(data, proj, madanChowkAnchors(data, proj));
  // MAH-016 Mahakali riverfront (see
  // mahakaliRiverfront.ts): the river, its verified long
  // crossings and riverside roads, several km west of the
  // bazaar. Anchored on a bridge/crossing of a river-class
  // (width >= 20 m) waterway — the 12 m canal can never
  // anchor it, so MAH-015 stays separate. Null in the
  // bundled snapshot (stops far east of the river); lives
  // in the streamed world + demo.
  const rfZone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj));
  // Completeness Round: projected water-polygon rings so untagged road
  // crossings of rivers/lakes get bridge decks (see roads.ts).
  const waterRings = data.areas.filter((a) => a.kind === 'water' && a.polygon[0]?.length >= 3).map((a) => a.polygon[0].map((p) => proj.project(p)));
  const roads = buildRoads(data.roads, data.rails, proj, bazaar, busPark, hospital, temple, campus, lanes, station, muZone, daZone, data.waterways, waterRings);
  group.add(roads.group);
  const roadDist = roadDistanceField(roads.paths);
  group.add(buildStreetDetails(roads.paths, vendorAnchors(data, proj, roadDist, bazaar, lanes), centralParkRing(data, proj), bazaar, busPark, hospital, temple, campus, lanes, station, muZone, daZone, mahParksZone, chowkZone, eyeZone, hwZone, arZone, hrZone, urZone, rbZone, wfZone, mdZone, rfZone));
  group.add(buildPoiDetails(poiSpots(data, proj), temple, campus, station, busPark, muZone, municipal, daZone, districtAdmin, mahParksZone, mahParks, chowkZone, chowk, eyeZone, eye, hwZone, arZone, hrZone, urZone, rbZone, wfZone, mdZone, rfZone, fieldsPondsLayout(data, proj), airstripLayout(data, proj), outskirtsLayout(data, proj), campusMaidanLayout(data, proj)));
  // Detail Round 5: house anchors for pole service drops (projected
  // footprint rings + heights, real buildings only, capped).
  const houseAnchors: { ring: [number, number][]; height: number }[] = [];
  for (const b of data.buildings) {
    if (houseAnchors.length >= 6000) break;
    if (b.isPart || b.height < 2.5) continue;
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (ring && ring.length >= 3) houseAnchors.push({ ring, height: b.height });
  }
  group.add(buildPowerDetails(roads.paths, bazaar, busPark, hospital, temple, campus, lanes, station, muZone, daZone, hwZone, arZone, hrZone, urZone, rbZone, wfZone, houseAnchors, mdZone, rfZone));
  // Realism Round 5: mapped walls/fences + transmission network (null
  // when the dataset carries none — frozen snapshot, plain fixtures).
  const infra = buildInfrastructure(data, proj);
  if (infra) group.add(infra);
  onProgress(0.3, 'Buildings');
  // User correction: do NOT remove original buildings inside FWU.
  // Drop only true duplicates: originals whose centroid falls inside a
  // hero-modelled block rect (incl. Engineering compound +12 m crowd).
  const genericBuildings = fwuInBBox(data.bbox)
    ? data.buildings.filter((bd) => {
        const ring = bd.polygon[0] ?? [];
        if (!ring.length) return true;
        const [fx, fz] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
        const cx = ring.reduce((s2, p) => s2 + p[0], 0) / ring.length;
        const cy = ring.reduce((s2, p) => s2 + p[1], 0) / ring.length;
        const [bx, bz] = proj.project([cx, cy]);
        const dx = bx - fx - FWU_OFFSET.x, dz = bz - fz - FWU_OFFSET.z;
        if (FWU_HERO_RECTS.some(([x1, z1, x2, z2]) => dx >= x1 && dx <= x2 && dz >= z1 && dz <= z2)) return false;
        // Gate straight to road, no building in front (user correction):
        // drop any building touching the outside approach/drive corridor.
        return !ring.some((pt) => {
          const [vx, vz] = proj.project(pt);
          const lx = vx - fx - FWU_OFFSET.x, lz = vz - fz - FWU_OFFSET.z;
          return FWU_GATE_CLEAR_RECTS.some(([x1, z1, x2, z2]) => lx >= x1 && lx <= x2 && lz >= z1 && lz <= z2);
        });
      }).map((bd) => {
        // Scale audit: restored originals inside campus keep footprint,
        // but heuristic heights are capped at 11 m (no bank-like tower).
        const ring = bd.polygon[0] ?? [];
        if (!ring.length) return bd;
        const [fx, fz] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
        const cx = ring.reduce((s2, q) => s2 + q[0], 0) / ring.length;
        const cy = ring.reduce((s2, q) => s2 + q[1], 0) / ring.length;
        const [bx, bz] = proj.project([cx, cy]);
        const dx = bx - fx - FWU_OFFSET.x, dz = bz - fz - FWU_OFFSET.z;
        const inCampus = dx >= -298 && dx <= 298 && dz >= -163 && dz <= 168;
        return inCampus && bd.height > 11 ? { ...bd, height: 11 } : bd;
      })
    : data.buildings;
  const b = buildBuildings(genericBuildings, proj, {
    // Preserve mapped footprint corners in neighborhood models; retain instancing for large areas.
    exactOnly: data.buildings.length <= 2500,
  onProgress: (f) => onProgress(0.3 + f * 0.35, 'Buildings'),
    roadDistance: roadDist,
    bazaarCentre: bazaar,
    busParkCentre: busPark,
    hospitalCentre: hospital,
    marketLanesZone: lanes,
    busStationZone: station,
    municipalZone: muZone,
    districtAdminZone: daZone,
  });
  group.add(b.mesh, ...b.instanced, b.details);
  onProgress(0.7, 'Trees, rivers & streetlights');
  const land = buildLandscape(data, proj, roads.paths, b.footprints, roads.lampSpots);
  group.add(land.group);
  // Hero monument: Far Western University at its real location when covered.
  const fwu = buildFwu(proj, data.bbox);
  if (fwu) group.add(fwu);
  return {
    group,
    paths: roads.paths,
    railPaths: roads.railPaths,
    buildings: b.count,
    trees: land.treeCount,
    buildingIds: b.ids,
    zones: {
      bazaar,
      marketLanes: lanes,
      busStation: station,
      municipal: muZone,
      districtAdmin: daZone,
      mahParks: mahParksZone,
      chowk: chowkZone,
      eyeHospital: eyeZone,
      highway: hwZone,
      airportRoad: arZone,
      hospitalRoad: hrZone,
      universityRoad: urZone,
      residential: rbZone,
      western: wfZone,
      madan: mdZone,
      riverfront: rfZone,
    },
  };
}

/** POI kinds (OSM amenity / OpenFreeMap class) that anchor street-level detail in poiDetails. */
const POI_DETAIL_KINDS = new Set(['fuel', 'charging_station', 'school', 'college', 'university', 'kindergarten', 'bus_station', 'station', 'marketplace', 'hospital', 'place_of_worship', 'townhall', 'town_hall', 'government', 'park', 'attraction']);
/**
 * Completeness Round: OpenFreeMap (OpenMapTiles schema) carries worship
 * POIs as class 'place_of_worship' with the religion as subclass, and
 * loadOfmPois keeps the subclass as the kind ('hindu', 'muslim', …) — so
 * every streamed-world temple was filtered out here and rendered nothing.
 * These kinds are normalized to 'place_of_worship' spots below, flagged
 * `generic` so they never take the Siddhanath anchor sanctum (temple.ts
 * reads data.pois kinds directly and is untouched).
 */
const WORSHIP_SUBCLASSES = new Set(['hindu', 'muslim', 'christian', 'buddhist', 'sikh', 'jewish', 'shinto', 'taoist']);
const WORSHIP_BUILDING_KINDS = new Set(['temple', 'shrine', 'pagoda', 'mosque', 'church', 'cathedral', 'chapel', 'religious']);

/** Projected POI anchors for poiDetails: real POIs only, deterministic yaw per POI id.
 *  Bus stations, hospitals, temples and schools instead align to their frontage road (see
 *  busPark.ts / hospital.ts / temple.ts / campus.ts), so the shelter/bus rows, the torana
 *  gate, the mandapa and the cricket pitch sit parallel to the carriageway like the real places. */
function poiSpots(data: CityData, proj: LocalProjection): PoiSpot[] {
  const spots: PoiSpot[] = [];
  // Completeness Round: worship-building centroids, so a worship POI that
  // already has a temple building does not also get a generic shrine.
  const worshipCents: [number, number][] = [];
  for (const b of data.buildings) {
    if (b.isPart || !(WORSHIP_BUILDING_KINDS.has(b.kind) || b.archetype === 'temple' || b.archetype === 'church')) continue;
    const ring = b.polygon[0];
    if (!ring || ring.length < 3) continue;
    let cx = 0, cz = 0;
    for (const p of ring) { const [px, pz] = proj.project(p); cx += px; cz += pz; }
    worshipCents.push([cx / ring.length, cz / ring.length]);
  }
  for (const poi of data.pois) {
    const worship = poi.kind === 'place_of_worship' || WORSHIP_SUBCLASSES.has(poi.kind);
    if (!worship && !POI_DETAIL_KINDS.has(poi.kind)) continue;
    const [x, z] = proj.project(poi.pos);
    const seed = hashString(poi.id);
    const yaw = poi.kind === 'bus_station' || poi.kind === 'station'
      ? busParkYaw(data, proj, [x, z])
      : poi.kind === 'hospital'
        ? hospitalYaw(data, proj, [x, z])
        : worship
          ? templeYaw(data, proj, [x, z])
          : poi.kind === 'school' || poi.kind === 'college' || poi.kind === 'university' || poi.kind === 'kindergarten'
            ? campusYaw(data, proj, [x, z])
            : poi.kind === 'townhall' || poi.kind === 'town_hall'
              ? municipalYaw(data, proj, [x, z])
              : poi.kind === 'government'
                ? districtAdminYaw(data, proj, [x, z])
                : poi.kind === 'park'
                  ? mahendraParkYaw(data, proj, [x, z])
                  : poi.kind === 'attraction'
                    ? madannChowkYaw(data, proj, [x, z])
                    : rng(seed ^ 0x9e37)() * Math.PI * 2;
    if (worship) {
      spots.push({
        x, z, yaw, seed, kind: 'place_of_worship',
        // OFM religion-subclass POIs are real temples but never the
        // Siddhanath anchor (see WORSHIP_SUBCLASSES note above).
        generic: poi.kind !== 'place_of_worship',
        hasBuilding: worshipCents.some(([cx, cz]) => Math.hypot(cx - x, cz - z) <= 18),
      });
    } else {
      spots.push({ x, z, yaw, seed, kind: poi.kind });
    }
  }
  return spots;
}

/** Building kinds that count as real retail frontages for vendor carts. */
const RETAIL_KINDS = new Set(['retail', 'commercial', 'shop', 'supermarket', 'kiosk', 'mall', 'department_store', 'convenience']);
/** POI kinds (OSM amenity) where street vendors cluster. */
const FOOD_POI_KINDS = new Set(['marketplace', 'cafe', 'restaurant', 'fast_food', 'food_court']);

/**
 * Vendor cart anchors from real data only: the road-facing front edge of retail/shop
 * buildings (kind, shophouse archetype or a `shop` tag), plus small clusters at
 * marketplace / cafe / restaurant POIs. Nothing is placed at random locations.
 * Inside the bazaar band (see bazaar.ts) the wall-to-wall tube houses fronting
 * the gallis are the shops — the snapshot carries no retail tags, so they anchor
 * carts by the same established signal buildings.ts uses for shopfronts (tube
 * archetype + road-facing front edge). Band anchors are collected first so the
 * bazaar's street life is never starved by the global cap.
 */
function vendorAnchors(data: CityData, proj: LocalProjection, roadDist: (x: number, z: number) => number, bazaar: [number, number] | null, lanes: MarketLanesZone | null = null): VendorSpot[] {
  const spots: VendorSpot[] = [];
  const added = new Set<string>();
  const frontageSpot = (b: CityData['buildings'][number]): VendorSpot | null => {
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) return null;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= ring.length; cz /= ring.length;
    // Front edge = the edge whose midpoint is closest to a road centreline.
    let best: { mx: number; mz: number; d: number } | null = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      const d = roadDist(mx, mz);
      if (!best || d < best.d) best = { mx, mz, d };
    }
    if (!best || best.d > 25) return null; // no road nearby: not a street frontage
    const ox = best.mx - cx, oz = best.mz - cz;
    const ol = Math.hypot(ox, oz) || 1;
    return {
      x: best.mx + (ox / ol) * 1.3,
      z: best.mz + (oz / ol) * 1.3,
      yaw: Math.atan2(ox / ol, oz / ol),
      seed: hashString(b.id),
    };
  };
  // Pass 1: bazaar-band tube frontages (the shops of the galli grid).
  // About half the frontages carry a cart — vendors cluster, they do not
  // line literally every shop — chosen deterministically by building id.
  if (bazaar) {
    for (const b of data.buildings) {
      if (spots.length >= 250) break;
      if (b.isPart || b.archetype !== 'tube' || hashString(b.id) % 2 === 0) continue;
      const ring = b.polygon[0];
      if (!ring || ring.length < 3) continue;
      let cx = 0, cz = 0;
      for (const p of ring) { const [px, pz] = proj.project(p); cx += px; cz += pz; }
      if (!inBazaar(cx / ring.length, cz / ring.length, bazaar)) continue;
      const spot = frontageSpot(b);
      if (spot) { spots.push(spot); added.add(b.id); }
    }
  }
  // Pass 1b (MAH-002): market-lanes tube frontages outside the bazaar disc
  // — the same shop signal as pass 1 (the planned grid's lanes are lined
  // with the same wall-to-wall shops; RAM SHAH PATH-2's verge stalls sit
  // on these frontages). Collected separately and appended AFTER the
  // tagged-retail and POI passes below, so every pre-existing anchor
  // keeps its exact position in the list (cart placement in
  // streetDetails is order- and cap-sensitive; MAH-001 and outside-grid
  // anchors must not shift).
  const lanesSpots: VendorSpot[] = [];
  if (lanes && bazaar) {
    for (const b of data.buildings) {
      if (lanesSpots.length >= 120) break;
      if (b.isPart || b.archetype !== 'tube' || hashString(b.id) % 2 === 0 || added.has(b.id)) continue;
      const ring = b.polygon[0];
      if (!ring || ring.length < 3) continue;
      let cx = 0, cz = 0;
      for (const p of ring) { const [px, pz] = proj.project(p); cx += px; cz += pz; }
      if (!inMarketLanes(cx / ring.length, cz / ring.length, lanes, bazaar)) continue;
      const spot = frontageSpot(b);
      // Cart/bike placement offsets up to ~8.5 m along the frontage from
      // the anchor; keep lanes anchors 9 m clear of the disc boundary so
      // no lanes cart or bike can land inside the MAH-001 disc.
      if (spot && Math.hypot(spot.x - bazaar[0], spot.z - bazaar[1]) > BAZAAR_RADIUS + 9) {
        lanesSpots.push(spot);
        added.add(b.id);
      }
    }
  }
  // Pass 2: tagged retail frontages anywhere (streamed world carries the tags).
  for (const b of data.buildings) {
    if (spots.length >= 250) break;
    if (b.isPart || added.has(b.id)) continue;
    if (!RETAIL_KINDS.has(b.kind) && b.archetype !== 'shophouse' && !b.tags?.['shop']) continue;
    const spot = frontageSpot(b);
    if (spot) { spots.push(spot); added.add(b.id); }
  }
  for (const poi of data.pois) {
    if (spots.length >= 250) break;
    if (!FOOD_POI_KINDS.has(poi.kind)) continue;
    const [px, pz] = proj.project(poi.pos);
    const r = rng(hashString(poi.id) ^ 0x7e57a);
    const n = poi.kind === 'marketplace' ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const d = 1.5 + r() * 3;
      spots.push({ x: px + Math.cos(a) * d, z: pz + Math.sin(a) * d, yaw: a + Math.PI / 2, seed: hashString(poi.id) + i, food: true });
    }
  }
  // MAH-002 lanes anchors last (see pass 1b): they fill whatever cart
  // capacity remains after the bazaar, tagged-retail and POI anchors.
  for (const s of lanesSpots) {
    if (spots.length >= 250) break;
    spots.push(s);
  }
  return spots;
}

/** Approximate distance to the nearest drivable road centreline (samples every 4 m, 20 m hash). */
export function roadDistanceField(paths: RoadPath[]): (x: number, z: number) => number {
  const cell = 20;
  const grid = new Map<string, number[]>();
  for (const p of paths) {
    if (p.road.cls === 'path') continue;
    sampleAlong(p.pts, 4, (x, z) => {
      const k = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(x, z);
    }, 0);
  }
  return (x, z) => {
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    let best = Infinity;
    for (let i = ci - 2; i <= ci + 2; i++)
      for (let j = cj - 2; j <= cj + 2; j++) {
        const l = grid.get(`${i},${j}`);
        if (!l) continue;
        for (let k = 0; k < l.length; k += 2) best = Math.min(best, Math.hypot(l[k] - x, l[k + 1] - z));
      }
    return best;
  };
}
