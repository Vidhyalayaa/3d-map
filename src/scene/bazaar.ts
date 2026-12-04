import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * The bazaar core as a "place": the galli grid and its first surrounding
 * blocks (~150 m radius). Mahendranagar's commercial heart (Mama Bhanja
 * Chowk area) is detailed as one place — shopfronts with roller shutters,
 * vendor thelas, dense tangled wires, mature street trees — gated to this
 * band so the rest of the city is untouched, the same pattern as the
 * Central Park surroundings band in park.ts.
 */
export const BAZAAR_RADIUS = 150;

/** Minimum buildings inside the disc for a candidate to count as a bazaar core. */
const MIN_BUILDINGS = 120;

/**
 * Galli street names in the data: "सडक ५" (Sadak 5, Devanagari digit),
 * "Street-5", "Galli No.3" — the numbered lanes of the bazaar grid
 * (Google Earth catalogue: Street-1,2,4,5, Galli No.3). Plain "सडक"
 * (road) alone does not count: एअरपोर्ट सडक is Airport Road.
 */
const GALLI_NAME = /सडक\s*[०-९0-9]|street[-\s]*[0-9]|galli/i;

/** True when (x, z) lies inside the bazaar band around `centre`. */
export function inBazaar(x: number, z: number, centre: XZ | null): boolean {
  return centre !== null && Math.hypot(x - centre[0], z - centre[1]) <= BAZAAR_RADIUS;
}

/**
 * The bazaar core centre in world XZ, computed from the data — never
 * hardcoded coordinates. Anchors, in order:
 *  1. marketplace POIs (the vegetable market sits in the bazaar core);
 *  2. galli-named roads (the numbered bazaar lanes).
 * The winning anchor is the candidate with the most buildings inside
 * BAZAAR_RADIUS, refined to the centroid of those buildings. Returns null
 * when the dataset has no such anchor or no candidate is dense enough
 * (sparse streamed tiles get no bazaar band — nothing is invented).
 */
export function bazaarCentre(data: CityData, proj: LocalProjection): XZ | null {
  // Building centroids (vertex average of the outer ring), projected once.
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
  if (cents.length < MIN_BUILDINGS) return null;

  const candidates: XZ[] = [];
  for (const poi of data.pois) {
    if (poi.kind === 'marketplace') candidates.push(proj.project(poi.pos));
  }
  if (!candidates.length) {
    // Galli vertices, deduped onto a 25 m grid so the search stays cheap.
    const seen = new Set<string>();
    for (const r of data.roads) {
      if (!r.name || !GALLI_NAME.test(r.name)) continue;
      for (const p of r.line) {
        const [x, z] = proj.project(p);
        const k = `${Math.round(x / 25)},${Math.round(z / 25)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        candidates.push([x, z]);
      }
    }
  }
  if (!candidates.length) return null;

  const r2 = BAZAAR_RADIUS * BAZAAR_RADIUS;
  let best: XZ | null = null;
  let bestN = 0;
  for (const [cx, cz] of candidates) {
    let n = 0;
    for (const [x, z] of cents) {
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz <= r2) n++;
    }
    if (n > bestN) { bestN = n; best = [cx, cz]; }
  }
  if (!best || bestN < MIN_BUILDINGS) return null;

  // Refine to the centroid of the buildings inside the winning disc.
  let x = 0, z = 0, n = 0;
  for (const [px, pz] of cents) {
    const dx = px - best[0], dz = pz - best[1];
    if (dx * dx + dz * dz <= r2) { x += px; z += pz; n++; }
  }
  return n ? [x / n, z / n] : best;
}
