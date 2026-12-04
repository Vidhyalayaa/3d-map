import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * The Mahakali Provincial Hospital area as a "place" (AREA-004): blue-tin
 * and flat-concrete blocks around a dirt courtyard with a circular garden,
 * entered through an ornate torana gate (green pillars, two shikhara
 * finials, Devanagari sign), fronting Hospital Link — Mahendranagar's dual
 * carriageway with a grass median, white railing and double-arm lamps
 * (Google Earth catalogue). Detailed as one place — swept dirt courtyard
 * ground, dense poles and wires, pharmacy/clinic shopfronts, mature grove
 * trees — gated to this band so the rest of the city is untouched, the
 * same pattern as the bazaar core in bazaar.ts and the bus park in
 * busPark.ts. The hospital (28.9640, 80.1848) sits ~260 m east of the
 * offline Bhimdatta snapshot's bbox, so the band activates in the streamed
 * world (OSM hospital POI) and the demo city; where the data has no
 * hospital anchor the centre is null and nothing is invented.
 */
export const HOSPITAL_RADIUS = 130;

/** True when (x, z) lies inside the hospital band around `centre`. */
export function inHospital(x: number, z: number, centre: XZ | null): boolean {
  return centre !== null && Math.hypot(x - centre[0], z - centre[1]) <= HOSPITAL_RADIUS;
}

/**
 * The hospital-area centre in world XZ, computed from the data — never
 * hardcoded coordinates. Anchors, in order:
 *  1. hospital POIs (the OSM amenity, e.g. "Mahakali Provincial Hospital");
 *  2. hospital buildings (kind 'hospital') when no POI is mapped.
 * When several candidates exist, the one with the most buildings inside
 * HOSPITAL_RADIUS wins (the provincial hospital sits among its blocks,
 * pharmacies and clinics; a lone clinic does not). The anchor point itself
 * stays the centre — the campus courtyard is open ground, so refining to a
 * building centroid would drag the band into the surrounding blocks.
 * Returns null when the dataset has no hospital anchor.
 */
export function hospitalCentre(data: CityData, proj: LocalProjection): XZ | null {
  const candidates: XZ[] = [];
  for (const poi of data.pois) {
    if (poi.kind === 'hospital') candidates.push(proj.project(poi.pos));
  }
  if (!candidates.length) {
    for (const b of data.buildings) {
      if (b.kind !== 'hospital' || b.isPart) continue;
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
  const r2 = HOSPITAL_RADIUS * HOSPITAL_RADIUS;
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
 * Orientation for the hospital layout (torana gate and circular garden in
 * poiDetails): local +x runs along the nearest road — the gate fronts
 * Hospital Link, so it sits parallel to the carriageway instead of at a
 * random angle. poiDetails derives local +x as (cos yaw, -sin yaw), so
 * for a road direction (dx, dz) the yaw is atan2(-dz, dx). Returns 0
 * when no road segment lies within 80 m of the centre.
 */
export function hospitalYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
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
