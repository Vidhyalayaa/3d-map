import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { inBazaar } from './bazaar';
import type { XZ } from './geometry';

/**
 * MAH-002 — the planned market lanes of central Mahendranagar as a "place":
 * the regular grid of numbered lanes (Street-1…5 / सडक १–५, Galli No. 3)
 * around the bazaar core, verified from Google Maps/Earth imagery
 * 2026-11-30 (see docs/areas/MAH-002-GEOGRAPHIC-REFERENCE.md). The MAH-001 bazaar disc
 * sits INSIDE this grid, so the MAH-002 zone is the grid rectangle MINUS
 * the MAH-001 disc: objects inside the disc stay MAH-001-owned and
 * untouched, the rest of the grid gets the same deep market treatment.
 *
 * The rectangle is computed from the data — never hardcoded coordinates:
 * its edges are the median centrelines of the bounding roads (west =
 * Street Number 5 / सडक ५, east = Street-1 / सडक १, north = Airport Rd /
 * एअरपोर्ट सडक, south = Eye Hospital Marg / आँखा अस्पताल मार्ग) plus a
 * small margin so the boundary roads' own carriageways and frontages are
 * inside. The lanes lean a few degrees (their x drifts ~30 m across the
 * grid), so an axis-aligned rectangle approximates the slightly rotated
 * grid to within ~15 m — inside the imagery read tolerance and softened
 * by the shader edge fades. Returns null when the dataset has no bazaar
 * anchor or lacks the boundary lanes (sparse streamed tiles get no
 * market-lanes zone — nothing is invented).
 */
export interface MarketLanesZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Margin (m) added beyond the bounding-road centrelines. */
const MARGIN = 15;
/** Lane/boundary vertices further than this from the bazaar centre are ignored. */
const SEARCH_R = 500;

const DEV_DIGITS = '०१२३४५६७८९';

/**
 * Lane number from a road name: "सडक ५" (Devanagari digit), "Street-5",
 * "Galli No.3" — the numbered lanes of the planned grid. Plain "सडक"
 * (road) alone does not count: एअरपोर्ट सडक is Airport Road.
 */
export function laneNumber(name: string | undefined): number | null {
  if (!name) return null;
  const m = name.match(/सडक\s*([०-९0-9])|street[-\s]*([0-9])|galli(?:\s*no\.?)?\s*([0-9])/i);
  if (!m) return null;
  const d = m[1] ?? m[2] ?? m[3];
  const dev = DEV_DIGITS.indexOf(d);
  const n = dev >= 0 ? dev : parseInt(d, 10);
  return n >= 1 && n <= 9 ? n : null;
}

const AIRPORT_NAME = /एअरपोर्ट|airport/i;
const EYE_HOSPITAL_NAME = /आँखा अस्पताल|eye hospital/i;

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** True when (x, z) lies inside the grid rectangle (disc not excluded). */
export function inMarketLanesRect(x: number, z: number, zone: MarketLanesZone | null): boolean {
  return zone !== null && x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ;
}

/**
 * True when (x, z) belongs to MAH-002: inside the grid rectangle and
 * OUTSIDE the MAH-001 bazaar disc. The disc exclusion is what keeps
 * MAH-001 behaviour byte-identical — every MAH-002 gate uses this.
 */
export function inMarketLanes(x: number, z: number, zone: MarketLanesZone | null, bazaar: XZ | null): boolean {
  return inMarketLanesRect(x, z, zone) && !inBazaar(x, z, bazaar);
}

/**
 * The MAH-002 grid rectangle in world XZ, derived from the named lanes
 * and bounding roads around the MAH-001 bazaar centre. Requires the
 * bazaar anchor plus both boundary lanes (1 = east, 5 = west) and at
 * least three numbered lanes in total; sanity-checks the rectangle's
 * size and position so a stray named road elsewhere can never fabricate
 * a zone. Returns null when the grid cannot be established from the data.
 */
export function marketLanesZone(data: CityData, proj: LocalProjection, bazaar: XZ | null): MarketLanesZone | null {
  if (!bazaar) return null;
  const [cx, cz] = bazaar;
  const lanes = new Map<number, XZ[]>();
  const airportZs: number[] = [];
  const eyeZs: number[] = [];
  for (const r of data.roads) {
    if (!r.name) continue;
    const n = laneNumber(r.name);
    const isAirport = AIRPORT_NAME.test(r.name);
    const isEye = EYE_HOSPITAL_NAME.test(r.name);
    if (n === null && !isAirport && !isEye) continue;
    for (const p of r.line) {
      const [x, z] = proj.project(p);
      if (Math.hypot(x - cx, z - cz) > SEARCH_R) continue;
      if (n !== null) {
        if (!lanes.has(n)) lanes.set(n, []);
        lanes.get(n)!.push([x, z]);
      }
      if (isAirport) airportZs.push(z);
      if (isEye) eyeZs.push(z);
    }
  }
  // Both boundary lanes and at least three lanes in total must be present.
  if (!lanes.has(1) || !lanes.has(5) || lanes.size < 3) return null;
  const allLanePts = [...lanes.values()].flat();
  if (allLanePts.length < 8) return null;

  // North edge: Airport Rd centreline; fallback: the lanes' northern ends
  // (they terminate at Airport Rd in the data).
  const northZ = airportZs.length ? median(airportZs) : Math.min(...allLanePts.map((p) => p[1]));
  // South edge: Eye Hospital Marg centreline (the southern boundary road
  // in the snapshot data); fallback: the lanes' southern ends near the
  // centre (lane 5 continues far south beyond the grid, so only vertices
  // within 300 m of the bazaar centre count).
  const nearSouth = allLanePts.filter(([x, z]) => Math.hypot(x - cx, z - cz) <= 300);
  const southZ = eyeZs.length ? median(eyeZs) : nearSouth.length ? Math.max(...nearSouth.map((p) => p[1])) : NaN;
  if (!Number.isFinite(southZ)) return null;

  // West/east edges: median lane centrelines over the grid's z-range only
  // (lane 5 bends away west/south beyond the grid; its out-of-grid
  // vertices must not drag the edge).
  const laneX = (n: number): number => {
    const xs = (lanes.get(n) ?? []).filter(([, z]) => z >= northZ - 30 && z <= southZ + 30).map((p) => p[0]);
    return xs.length ? median(xs) : NaN;
  };
  const westX = laneX(5);
  const eastX = laneX(1);
  if (!Number.isFinite(westX) || !Number.isFinite(eastX)) return null;

  const zone: MarketLanesZone = {
    minX: westX - MARGIN,
    maxX: eastX + MARGIN,
    minZ: northZ - MARGIN,
    maxZ: southZ + MARGIN,
  };
  // Sanity: the verified grid is ~235 m × ~390 m (centrelines); allow a
  // generous band, and require the bazaar disc to sit inside the grid
  // (its centre within the rectangle, near the middle).
  const w = zone.maxX - zone.minX;
  const d = zone.maxZ - zone.minZ;
  if (w < 150 || w > 420 || d < 250 || d > 620) return null;
  if (!inMarketLanesRect(cx, cz, zone)) return null;
  const rcx = (zone.minX + zone.maxX) / 2;
  const rcz = (zone.minZ + zone.maxZ) / 2;
  if (Math.hypot(rcx - cx, rcz - cz) > 250) return null;
  return zone;
}
