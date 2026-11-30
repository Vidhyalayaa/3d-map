import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * The Siddhanath temple area as a "place" (AREA-005): a bright yellow
 * sanctum with red trim, a 2-tier pagoda shikhara and a 3-arch mandapa
 * fronting a checkered courtyard, with a peepal tree (Google Earth
 * catalogue). Detailed as one place — packed-earth courtyard ground,
 * dense poles and wires, devotee benches and bike rows, mature peepal
 * shade trees — gated to this band so the rest of the city is untouched,
 * the same pattern as the bazaar core in bazaar.ts, the bus park in
 * busPark.ts and the hospital in hospital.ts. The temple (29.0028,
 * 80.1624) sits north of the offline Bhimdatta snapshot's bbox, so the
 * band activates in the streamed world (OSM place_of_worship POI) and
 * the demo city (demo POI 'Phuc Khanh Temple', kind place_of_worship);
 * where the data has no temple anchor the centre is null and nothing is
 * invented.
 */
export const TEMPLE_RADIUS = 100;

/** True when (x, z) lies inside the temple band around `centre`. */
export function inTemple(x: number, z: number, centre: XZ | null): boolean {
  return centre !== null && Math.hypot(x - centre[0], z - centre[1]) <= TEMPLE_RADIUS;
}

/**
 * The temple-area centre in world XZ, computed from the data — never
 * hardcoded coordinates. Anchors, in order:
 *  1. place_of_worship POIs whose name matches /siddhanath/i (the
 *     Siddhanath temple itself);
 *  2. all place_of_worship POIs;
 *  3. temple buildings (kind 'temple'/'shrine'/'pagoda' or archetype
 *     'temple') when no POI is mapped.
 * When several candidates exist, the one with the most buildings inside
 * TEMPLE_RADIUS wins (the Siddhanath temple sits among its courtyard
 * buildings; a lone roadside shrine does not). The anchor point itself
 * stays the centre — the checkered courtyard is open ground, so refining
 * to a building centroid would drag the band off the sanctum. Returns
 * null when the dataset has no temple anchor.
 */
export function templeCentre(data: CityData, proj: LocalProjection): XZ | null {
  let candidates: XZ[] = [];
  for (const poi of data.pois) {
    if (poi.kind === 'place_of_worship' && /siddhanath/i.test(poi.name ?? '')) candidates.push(proj.project(poi.pos));
  }
  if (!candidates.length) {
    for (const poi of data.pois) {
      if (poi.kind === 'place_of_worship') candidates.push(proj.project(poi.pos));
    }
  }
  if (!candidates.length) {
    for (const b of data.buildings) {
      const isTemple = b.kind === 'temple' || b.kind === 'shrine' || b.kind === 'pagoda' || b.archetype === 'temple';
      if (!isTemple || b.isPart) continue;
      const ring = b.polygon[0];
      if (!ring || ring.length < 3) continue;
      let x = 0, z = 0;
      for (const p of ring) {
        const [px, pz] = proj.project(p);
        x += px; z += pz;
      }
      candidates.push([x / ring.length, z / ring.length]);
    }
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
  const r2 = TEMPLE_RADIUS * TEMPLE_RADIUS;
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
 * Orientation for the temple layout (sanctum and checkered courtyard in
 * poiDetails): local +x runs along the nearest road — the mandapa fronts
 * the approach road, so it sits parallel to the carriageway instead of
 * at a random angle. poiDetails derives local +x as (cos yaw, -sin yaw),
 * so for a road direction (dx, dz) the yaw is atan2(-dz, dx). Returns 0
 * when no road segment lies within 80 m of the centre.
 */
export function templeYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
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
