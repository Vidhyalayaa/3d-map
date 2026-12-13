import type { BBox, CityData } from '../data/types';
import { metersPerDegLat, metersPerDegLon, pointInRing } from '../geo/projection';

export const WORLD_ID = 'kanchanpur';
export const WORLD_NAME = 'Kanchanpur';
export const WORLD_SPAWN = { lat: 28.964, lon: 80.178 };
export const WORLD_TILE_METRES = 800;
export const WORLD_BBOX: BBox = {south:28.5507237,west:80.0570812,north:29.1373657,east:80.5572489};
export const START_BBOX: BBox = {
  south:WORLD_SPAWN.lat-400/metersPerDegLat(WORLD_SPAWN.lat),north:WORLD_SPAWN.lat+400/metersPerDegLat(WORLD_SPAWN.lat),
  west:WORLD_SPAWN.lon-400/metersPerDegLon(WORLD_SPAWN.lat),
  east:WORLD_SPAWN.lon+400/metersPerDegLon(WORLD_SPAWN.lat),
};
export interface WorldLocation { lat: number; lon: number }
export type DistrictFeature = GeoJSON.Feature<GeoJSON.Polygon|GeoJSON.MultiPolygon>;

export function parseWorldLocationHash(hash: string): WorldLocation | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  if (params.get('world') !== WORLD_ID) return null;
  const coordinates = params.get('at')?.split(',');
  if (!coordinates || coordinates.length !== 2 || coordinates.some((coordinate) => !coordinate.trim())) return null;
  const [lat, lon] = coordinates.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export function worldLocationHash(location: WorldLocation): string {
  if (!Number.isFinite(location.lat) || !Number.isFinite(location.lon) || Math.abs(location.lat) > 90 || Math.abs(location.lon) > 180) {
    throw new RangeError('World location must contain valid latitude and longitude');
  }
  return `#world=${WORLD_ID}&at=${location.lat.toFixed(5)},${location.lon.toFixed(5)}`;
}

export function districtContains(feature: DistrictFeature, lon: number, lat: number): boolean {
  const polygons = feature.geometry.type==='Polygon'?[feature.geometry.coordinates]:feature.geometry.coordinates;
  return polygons.some(rings=>pointInRing(lon,lat,rings[0] as [number,number][]) && !rings.slice(1).some(r=>pointInRing(lon,lat,r as [number,number][])));
}

/** A lightweight data filter at district edges; movement uses the exact boundary. */
export function filterDistrictData(data: CityData, district: DistrictFeature): CityData {
  const box=data.bbox;
  const corners=[[box.west,box.south],[box.west,box.north],[box.east,box.south],[box.east,box.north]];
  const polygons=district.geometry.type==='Polygon'?[district.geometry.coordinates]:district.geometry.coordinates;
  const boundaryNear=polygons.some(poly=>poly.some(ring=>ring.some((a,i)=>{
    const b=ring[(i+1)%ring.length];
    return Math.max(a[0],b[0])>=box.west&&Math.min(a[0],b[0])<=box.east&&Math.max(a[1],b[1])>=box.south&&Math.min(a[1],b[1])<=box.north;
  })));
  // Interior sections need no per-feature polygon scan; only district-edge sections do.
  if(!boundaryNear&&corners.every(p=>districtContains(district,p[0],p[1])))return data;
  const inside=(p:number[])=>districtContains(district,p[0],p[1]);
  return {...data,
    buildings:data.buildings.filter(b=>b.polygon[0].some(inside)),
    roads:data.roads.filter(r=>r.line.some(inside)),
    rails:data.rails.filter(r=>r.line.some(inside)),
    trees:data.trees.filter(inside),pois:data.pois.filter(p=>inside(p.pos)),
    waterways:data.waterways.filter(w=>w.line.some(inside)),
    areas:data.areas.filter(a=>a.polygon[0].some(inside)),
  };
}
