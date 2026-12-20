import type { AreaFeature, CityData, LngLat, ProtectedArea } from './types';
import { pointInRing } from '../geo/projection';

/**
 * ROUND 150 — Shuklaphanta digital-twin habitat data layer.
 * Research DB: goal hidden_files/SHUKLAPHANTA-RESEARCH-DB.md
 * (DNPWC-derived / journal sources cross-checked 2026-12-20).
 * Labels: VERIFIED = OSM tag or cross-checked fact; APPROXIMATION =
 * community boundary geometry / dated counts; PROCEDURAL = engine
 * character; SIMULATED = experience-class wildlife, never a sighting.
 * Habitat class comes ONLY from mapped OSM tags (sub/kind) — untagged
 * forest is 'forest', never promoted to sal/riverine by guess, and no
 * habitat polygon is invented where OSM maps none.
 */
export type HabitatClass =
  | 'phanta-grassland' | 'sal-forest' | 'riverine-forest' | 'forest'
  | 'wetland' | 'tal-lake' | 'river-water' | 'scrub' | 'sand-bar' | 'other';

export const HABITAT_LABELS: Record<HabitatClass, { label: string; evidence: string }> = {
  'phanta-grassland': { label: 'VERIFIED', evidence: 'OSM meadow/grassland; Imperata/Saccharum phanta, ~54 km2 total, Shukla Phanta ~16 km2' },
  'sal-forest': { label: 'VERIFIED', evidence: 'OSM species/genus/name tag Shorea/sal only' },
  'riverine-forest': { label: 'VERIFIED', evidence: 'OSM tag khair/sissoo (Acacia catechu / Dalbergia sissoo) only' },
  forest: { label: 'VERIFIED', evidence: 'OSM forest/wood, composition untagged' },
  wetland: { label: 'VERIFIED', evidence: 'OSM natural=wetland (+ subtype where tagged); Phragmites/Saccharum marsh fringe' },
  'tal-lake': { label: 'VERIFIED', evidence: 'OSM named tal/lake water (Rani/Baba/Salgaudi/Kalikeech/Tara/Ghumauna/Shikari where mapped)' },
  'river-water': { label: 'VERIFIED', evidence: 'OSM water/waterway (Mahakali west+south, Syali east, Chaudhar/Bahuni through park)' },
  scrub: { label: 'VERIFIED', evidence: 'OSM natural=scrub; woody encroachment character' },
  'sand-bar': { label: 'VERIFIED', evidence: 'OSM sand/beach river bars' },
  other: { label: 'APPROXIMATION', evidence: 'non-habitat mapped cover' },
};

export function habitatOfArea(a: AreaFeature): HabitatClass {
  if (a.sub === 'meadow' || a.sub === 'grassland') return 'phanta-grassland';
  if (a.sub === 'sal-forest') return 'sal-forest';
  if (a.sub === 'riverine-forest') return 'riverine-forest';
  if (a.sub === 'wetland' || a.sub?.startsWith('wetland-')) return 'wetland';
  if (a.sub === 'scrub') return 'scrub';
  if (a.kind === 'water') return a.sub === 'tal' ? 'tal-lake' : 'river-water';
  if (a.kind === 'forest') return 'forest';
  if (a.kind === 'sand') return 'sand-bar';
  return 'other';
}

/** Point inside an OSM protected boundary (outer ring, holes excluded). */
export function insideProtected(pos: LngLat, areas: ProtectedArea[] | undefined): ProtectedArea | null {
  if (!areas?.length || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) return null;
  for (const pa of areas) {
    const outer = pa.polygon[0];
    if (!outer || outer.length < 3) continue;
    if (!pointInRing(pos[0], pos[1], outer)) continue;
    if (pa.polygon.slice(1).some((h) => h.length >= 3 && pointInRing(pos[0], pos[1], h))) continue;
    return pa;
  }
  return null;
}

/** Approx polygon area km2 (equirectangular shoelace; APPROXIMATION). */
export function polygonAreaKm2(ring: LngLat[]): number {
  if (!ring || ring.length < 3) return 0;
  const lat0 = ring[0][1] * Math.PI / 180;
  const kx = 111.32 * Math.cos(lat0), ky = 110.57;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
  }
  return Math.abs(a) / 2;
}

export interface HabitatSummary {
  counts: Partial<Record<HabitatClass, number>>;
  areaKm2: Partial<Record<HabitatClass, number>>;
  insideProtected: number;
  protectedAreas: { name?: string; protectClass?: string; areaKm2: number }[];
}

/** Habitat inventory of a loaded dataset; inside-count by area centroid. */
export function habitatSummary(data: CityData): HabitatSummary {
  const counts: HabitatSummary['counts'] = {};
  const areaKm2: HabitatSummary['areaKm2'] = {};
  let inside = 0;
  for (const a of data.areas) {
    const h = habitatOfArea(a);
    counts[h] = (counts[h] ?? 0) + 1;
    areaKm2[h] = (areaKm2[h] ?? 0) + polygonAreaKm2(a.polygon[0] ?? []);
    const ring = a.polygon[0];
    if (ring?.length && data.protectedAreas?.length) {
      let x = 0, y = 0;
      for (const p of ring) { x += p[0]; y += p[1]; }
      if (insideProtected([x / ring.length, y / ring.length], data.protectedAreas)) inside++;
    }
  }
  return {
    counts, areaKm2, insideProtected: inside,
    protectedAreas: (data.protectedAreas ?? []).map((pa) => ({
      name: pa.name, protectClass: pa.protectClass,
      areaKm2: polygonAreaKm2(pa.polygon[0] ?? []),
    })),
  };
}

/** Park facts (VERIFIED cross-checked; counts dated APPROXIMATION). */
export const SHUKLAPHANTA_FACTS = {
  name: 'Shuklaphanta National Park',
  areaKm2: 305, bufferKm2: 243.5, establishedReserve: 1976, nationalPark: 2017,
  grasslandTotalKm2: 54.5, shuklaPhantaKm2: 16, elevationM: [174, 1386] as const,
  boundaries: 'Mahakali River west+south, Syali River east, Mahendra Highway/Siwalik north',
  label: 'VERIFIED', boundaryGeometryLabel: 'APPROXIMATION (OSM community polygon, not gazette survey)',
} as const;

/**
 * ROUND 153: habitat class at a point from mapped areas only
 * (smallest containing habitat polygon wins, holes excluded);
 * null where OSM maps no habitat — never guessed. Callers gate on
 * insideProtected for park claims.
 */
export function habitatAtPoint(pos: LngLat, areas: AreaFeature[] | undefined): HabitatClass | null {
  if (!areas?.length || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1])) return null;
  let best: HabitatClass | null = null, bestArea = Infinity;
  for (const a of areas) {
    const h = habitatOfArea(a);
    if (h === 'other') continue;
    const outer = a.polygon[0];
    if (!outer || outer.length < 3) continue;
    // Cheap bbox reject before the ring test.
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of outer) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }
    if (pos[0] < minX || pos[0] > maxX || pos[1] < minY || pos[1] > maxY) continue;
    if (!pointInRing(pos[0], pos[1], outer)) continue;
    if (a.polygon.slice(1).some((hole) => hole.length >= 3 && pointInRing(pos[0], pos[1], hole))) continue;
    const area = polygonAreaKm2(outer);
    if (area < bestArea) { bestArea = area; best = h; }
  }
  return best;
}
