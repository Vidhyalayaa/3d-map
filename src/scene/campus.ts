import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * The Siddhanath Science Campus / maidan area as a "place" (AREA-006):
 * L-shaped dark flat-roof blocks, library, boys hostel and staff quarters
 * (small grey tin houses) around a huge grass maidan with a dirt cricket
 * pitch, plus peach 2-storey veranda buildings (Google Earth catalogue).
 * Detailed as one place — worn maidan grass ground, dense poles and
 * wires, student benches and bike rows, mature shade trees — gated to
 * this band so the rest of the city is untouched, the same pattern as
 * the bazaar core in bazaar.ts, the bus park in busPark.ts, the hospital
 * in hospital.ts and the temple in temple.ts. The band activates in the
 * streamed world (OSM school/college/university POI) and the demo city
 * (demo school/college POIs); where the data has no campus anchor the
 * centre is null and nothing is invented.
 */
export const CAMPUS_RADIUS = 140;

/** True when (x, z) lies inside the campus band around `centre`. */
export function inCampus(x: number, z: number, centre: XZ | null): boolean {
  return centre !== null && Math.hypot(x - centre[0], z - centre[1]) <= CAMPUS_RADIUS;
}

/**
 * The campus-area centre in world XZ, computed from the data — never
 * hardcoded coordinates. Anchors, in order:
 *  1. school / college / university POIs whose name matches
 *     /siddhanath|science campus/i (the Science Campus itself);
 *  2. all school / college / university POIs;
 *  3. school buildings (kind 'school'/'college'/'university'/
 *     'kindergarten') when no POI is mapped.
 * When several candidates exist, the one with the most buildings inside
 * CAMPUS_RADIUS wins (the Science Campus sits among its blocks, hostel
 * and staff quarters; a lone small school does not). The anchor point
 * itself stays the centre — the maidan is open ground, so refining to a
 * building centroid would drag the band off the pitch. Returns null
 * when the dataset has no campus anchor.
 */
export function campusCentre(data: CityData, proj: LocalProjection): XZ | null {
  const isEduPoi = (kind: string) => kind === 'school' || kind === 'college' || kind === 'university' || kind === 'kindergarten';
  let candidates: XZ[] = [];
  for (const poi of data.pois) {
    if (isEduPoi(poi.kind) && /siddhanath|science campus/i.test(poi.name ?? '')) candidates.push(proj.project(poi.pos));
  }
  if (!candidates.length) {
    for (const poi of data.pois) {
      if (isEduPoi(poi.kind)) candidates.push(proj.project(poi.pos));
    }
  }
  if (!candidates.length) {
    for (const b of data.buildings) {
      if (!isEduPoi(b.kind) || b.isPart) continue;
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
  const r2 = CAMPUS_RADIUS * CAMPUS_RADIUS;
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
 * Orientation for the campus layout (cricket pitch and pavilion in
 * poiDetails): local +x runs along the nearest road — the maidan's long
 * axis and the pitch sit parallel to Campus Rd instead of at a random
 * angle. poiDetails derives local +x as (cos yaw, -sin yaw), so for a
 * road direction (dx, dz) the yaw is atan2(-dz, dx). Returns 0 when no
 * road segment lies within 80 m of the centre.
 */
export function campusYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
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
