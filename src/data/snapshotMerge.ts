import { computeStats } from './enrich';
import type { BBox, CityData } from './types';

/**
 * Completion Round 3: wider offline snapshot coverage. The bundled
 * centre snapshot (bhimdatta.json, 0.64 km², frozen 2026-11-28) is
 * authoritative in its own bbox — its 721 data trees have unresolved
 * provenance and must never be regenerated. Neighbour snapshot tiles
 * (tools/snapshot-tiles.ts) extend coverage to the 3×3 extent
 * (~5.8 km²) with seam-safe ownership: buildings belong to the tile
 * whose core contains their centroid, lines/areas are stored whole in
 * every tile they touch. This merge therefore dedupes by id (base
 * first, then tiles in order) and can never double a building at a
 * seam; identical whole lines shared between tiles collapse to one.
 */
export function mergeSnapshotTiles(base: CityData, tiles: CityData[]): CityData {
  if (!tiles.length) return base;
  const merged: CityData = {
    ...base,
    buildings: [...base.buildings],
    roads: [...base.roads],
    rails: [...base.rails],
    waterways: [...base.waterways],
    areas: [...base.areas],
    pois: [...base.pois],
    trees: [...base.trees],
    // Realism Round 5: infrastructure merges like other line features
    // (frozen snapshot tiles carry none today; future regeneration-safe).
    barriers: [...(base.barriers ?? [])],
    powerTowers: [...(base.powerTowers ?? [])],
    powerLines: [...(base.powerLines ?? [])],
  };
  const seen = {
    buildings: new Set(base.buildings.map((b) => b.id)),
    roads: new Set(base.roads.map((r) => r.id)),
    rails: new Set(base.rails.map((r) => r.id)),
    waterways: new Set(base.waterways.map((w) => w.id)),
    areas: new Set(base.areas.map((a) => a.id)),
    pois: new Set(base.pois.map((p) => p.id)),
    trees: new Set(base.trees.map((t) => `${t[0]},${t[1]}`)),
    barriers: new Set((base.barriers ?? []).map((w) => w.id)),
    powerTowers: new Set((base.powerTowers ?? []).map((t) => `${t[0]},${t[1]}`)),
    powerLines: new Set((base.powerLines ?? []).map((w) => w.id)),
  };
  let bbox: BBox = { ...base.bbox };
  for (const tile of tiles) {
    bbox = {
      south: Math.min(bbox.south, tile.bbox.south),
      west: Math.min(bbox.west, tile.bbox.west),
      north: Math.max(bbox.north, tile.bbox.north),
      east: Math.max(bbox.east, tile.bbox.east),
    };
    for (const b of tile.buildings) if (!seen.buildings.has(b.id)) { seen.buildings.add(b.id); merged.buildings.push(b); }
    for (const r of tile.roads) if (!seen.roads.has(r.id)) { seen.roads.add(r.id); merged.roads.push(r); }
    for (const r of tile.rails) if (!seen.rails.has(r.id)) { seen.rails.add(r.id); merged.rails.push(r); }
    for (const w of tile.waterways) if (!seen.waterways.has(w.id)) { seen.waterways.add(w.id); merged.waterways.push(w); }
    for (const a of tile.areas) if (!seen.areas.has(a.id)) { seen.areas.add(a.id); merged.areas.push(a); }
    for (const p of tile.pois) if (!seen.pois.has(p.id)) { seen.pois.add(p.id); merged.pois.push(p); }
    for (const t of tile.trees) {
      const key = `${t[0]},${t[1]}`;
      if (!seen.trees.has(key)) { seen.trees.add(key); merged.trees.push(t); }
    }
    for (const w of tile.barriers ?? []) if (!seen.barriers.has(w.id)) { seen.barriers.add(w.id); merged.barriers!.push(w); }
    for (const w of tile.powerLines ?? []) if (!seen.powerLines.has(w.id)) { seen.powerLines.add(w.id); merged.powerLines!.push(w); }
    for (const t of tile.powerTowers ?? []) {
      const key = `${t[0]},${t[1]}`;
      if (!seen.powerTowers.has(key)) { seen.powerTowers.add(key); merged.powerTowers!.push(t); }
    }
  }
  merged.bbox = bbox;
  merged.stats = computeStats(merged);
  return merged;
}
