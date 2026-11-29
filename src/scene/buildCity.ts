import * as THREE from 'three';
import { clipCityToBBox } from '../data/clip';
import { hashString, rng } from '../data/rand';
import type { CityData } from '../data/types';
import { LocalProjection } from '../geo/projection';
import { buildBuildings } from './buildings';
import { buildLandscape } from './landscape';
import { sampleAlong } from './geometry';
import { buildPowerDetails } from './powerDetails';
import { buildPoiDetails, type PoiSpot } from './poiDetails';
import { centralParkRing } from './park';
import { buildRoads, type RailPath, type RoadPath } from './roads';
import { buildStreetDetails, type VendorSpot } from './streetDetails';

export interface BuiltCity {
  group: THREE.Group;
  paths: RoadPath[];
  railPaths: RailPath[];
  buildings: number;
  trees: number;
  buildingIds: string[];
}

/** Pure geometry generation: CityData → meshes. Runs in the build worker (or inline as a fallback). */
export function buildCity(input: CityData, onProgress: (f: number, detail: string) => void = () => {}): BuiltCity {
  const data = clipCityToBBox(input);
  const proj = new LocalProjection(data.bbox);
  const group = new THREE.Group();
  onProgress(0.05, 'Roads & bridges');
  const roads = buildRoads(data.roads, data.rails, proj);
  group.add(roads.group);
  const roadDist = roadDistanceField(roads.paths);
  group.add(buildStreetDetails(roads.paths, vendorAnchors(data, proj, roadDist), centralParkRing(data, proj)));
  group.add(buildPoiDetails(poiSpots(data, proj)));
  group.add(buildPowerDetails(roads.paths));
  onProgress(0.3, 'Buildings');
  const b = buildBuildings(data.buildings, proj, {
    // Preserve mapped footprint corners in neighborhood models; retain instancing for large areas.
    exactOnly: data.buildings.length <= 2500,
  onProgress: (f) => onProgress(0.3 + f * 0.35, 'Buildings'),
    roadDistance: roadDist,
  });
  group.add(b.mesh, ...b.instanced, b.details);
  onProgress(0.7, 'Trees, rivers & streetlights');
  const land = buildLandscape(data, proj, roads.paths, b.footprints, roads.lampSpots);
  group.add(land.group);
  return { group, paths: roads.paths, railPaths: roads.railPaths, buildings: b.count, trees: land.treeCount, buildingIds: b.ids };
}

/** POI kinds (OSM amenity / OpenFreeMap class) that anchor street-level detail in poiDetails. */
const POI_DETAIL_KINDS = new Set(['fuel', 'charging_station', 'school', 'college', 'university', 'kindergarten', 'bus_station', 'station', 'marketplace']);

/** Projected POI anchors for poiDetails: real POIs only, deterministic yaw per POI id. */
function poiSpots(data: CityData, proj: LocalProjection): PoiSpot[] {
  const spots: PoiSpot[] = [];
  for (const poi of data.pois) {
    if (!POI_DETAIL_KINDS.has(poi.kind)) continue;
    const [x, z] = proj.project(poi.pos);
    const seed = hashString(poi.id);
    spots.push({ x, z, yaw: rng(seed ^ 0x9e37)() * Math.PI * 2, seed, kind: poi.kind });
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
 */
function vendorAnchors(data: CityData, proj: LocalProjection, roadDist: (x: number, z: number) => number): VendorSpot[] {
  const spots: VendorSpot[] = [];
  for (const b of data.buildings) {
    if (spots.length >= 250) break;
    if (b.isPart) continue;
    if (!RETAIL_KINDS.has(b.kind) && b.archetype !== 'shophouse' && !b.tags?.['shop']) continue;
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring || ring.length < 3) continue;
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
    if (!best || best.d > 25) continue; // no road nearby: not a street frontage
    const ox = best.mx - cx, oz = best.mz - cz;
    const ol = Math.hypot(ox, oz) || 1;
    spots.push({
      x: best.mx + (ox / ol) * 1.3,
      z: best.mz + (oz / ol) * 1.3,
      yaw: Math.atan2(ox / ol, oz / ol),
      seed: hashString(b.id),
    });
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
