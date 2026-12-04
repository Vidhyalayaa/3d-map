import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * The bus park as a "place": Mahendranagar's bus terminus (Google Earth
 * catalogue: large dirt/gravel apron south of NH01, two long corrugated
 * shelters, rows of 30+ parked buses, ticket kiosks, lodges/restaurants/
 * banks around) detailed as one place — gravel-and-oil apron ground,
 * dense poles and wires, lodge shopfronts, bike rows — gated to this band
 * so the rest of the city is untouched, the same pattern as the bazaar
 * core in bazaar.ts. The offline Bhimdatta snapshot's bbox stops south of
 * the bus park, so the band activates in the streamed world (OSM
 * bus_station POI) and the demo city; where the data has no such POI the
 * centre is null and nothing is invented.
 */
export const BUS_PARK_RADIUS = 110;

/** True when (x, z) lies inside the bus-park band around `centre`. */
export function inBusPark(x: number, z: number, centre: XZ | null): boolean {
  return centre !== null && Math.hypot(x - centre[0], z - centre[1]) <= BUS_PARK_RADIUS;
}

/**
 * The bus-park centre in world XZ, computed from the data — never
 * hardcoded coordinates. Anchors are bus_station / station POIs (the OSM
 * terminus, e.g. "Mahendranagar Bus Park"). When several exist, the one
 * with the most buildings inside BUS_PARK_RADIUS wins (the real terminus
 * sits among its lodges and banks; a minor stop does not). The POI point
 * itself stays the centre — the apron is open ground, so refining to a
 * building centroid would drag the band into the surrounding blocks.
 * Returns null when the dataset has no bus-station POI.
 */
export function busParkCentre(data: CityData, proj: LocalProjection): XZ | null {
  const candidates: XZ[] = [];
  for (const poi of data.pois) {
    if (poi.kind === 'bus_station' || poi.kind === 'station') candidates.push(proj.project(poi.pos));
  }
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];

  const cents: XZ[] = [];
  for (const b of data.buildings) {
    const ring = b.polygon[0];
    if (!ring || ring.length < 3) continue;
    let x = 0, z = 0;
    for (const p of ring) {
      const [px, pz] = proj.project(p);
      x += px; z += pz;
    }
    cents.push([x / ring.length, z / ring.length]);
  }
  const r2 = BUS_PARK_RADIUS * BUS_PARK_RADIUS;
  let best: XZ | null = null;
  let bestN = -1;
  for (const [cx, cz] of candidates) {
    let n = 0;
    for (const [x, z] of cents) {
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz <= r2) n++;
    }
    if (n > bestN) { bestN = n; best = [cx, cz]; }
  }
  return best;
}

/**
 * Orientation for the bus-park layout (shelters and bus rows in
 * poiDetails): local +x runs along the nearest road — the terminus
 * fronts its highway, so the rows sit parallel to it instead of at a
 * random angle. poiDetails derives local +x as (cos yaw, -sin yaw), so
 * for a road direction (dx, dz) the yaw is atan2(-dz, dx). Returns 0
 * when no road segment lies within 80 m of the centre.
 */
export function busParkYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
  let bestD = Infinity;
  let yaw = 0;
  for (const r of data.roads) {
    if (r.line.length < 2) continue;
    const pts = r.line.map((p) => proj.project(p));
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((centre[0] - ax) * dx + (centre[1] - az) * dz) / l2));
      const d = Math.hypot(centre[0] - (ax + dx * t), centre[1] - (az + dz * t));
      if (d < bestD) {
        bestD = d;
        yaw = Math.atan2(-dz, dx);
      }
    }
  }
  return bestD <= 80 ? yaw : 0;
}
