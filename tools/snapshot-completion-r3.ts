// Completion Round 3 (2026-12-02): two snapshot-data fixes, both merge-in-place with
// the same preservation assertions as tools/snapshot-enrich.ts (the 721 data trees and
// every existing feature survive; the tool refuses to write on any violation).
//
//   1. PARK A ANCHOR: add the MAH-006-verified Mahendra Statue Park POI
//      (28.9674375, 80.1817179 — Google Maps "Historical landmark" pin, imagery-verified
//      2026-11-30; see MAH-006-GEOGRAPHIC-REFERENCE.md). No OSM/Overture source carries
//      this park, so the verified pin is carried as data (id `verified/...`), never as
//      hardcoded coordinates in code. mahendraParks.ts derives the park rectangle from
//      bounding roads in the data. Nothing else about Park A is asserted: corner
//      coordinates remain UNVERIFIED in the MAH-006 reference.
//
//   2. REMAINING ESTIMATED HEIGHTS: for snapshot buildings still on the heuristic
//      height, try live Overture height/numFloors (same UUIDs — snapshot buildings are
//      `overture/<uuid>`). Only fields present in the live record are applied; nothing
//      is invented. Resolved buildings get heightSource 'osm' (Overture heights derive
//      from OSM tags).
//
//   npx tsx tools/snapshot-completion-r3.ts [--dry-run]
import { readFileSync, writeFileSync } from 'node:fs';
import { computeStats } from '../src/data/enrich';
import { loadOvertureBuildings } from '../src/data/overture';
import type { CityData } from '../src/data/types';

const DRY = process.argv.includes('--dry-run');
const SNAP_PATH = 'public/snapshots/bhimdatta.json';
const data = JSON.parse(readFileSync(SNAP_PATH, 'utf8')) as CityData;
const bbox = data.bbox;

// --- preservation baseline ---
const treesBefore = JSON.stringify(data.trees);
const buildingIdsBefore = data.buildings.map((b) => b.id);
const roadIdsBefore = data.roads.map((r) => r.id);
const areaIdsBefore = data.areas.map((a) => a.id);
const waterwayIdsBefore = data.waterways.map((w) => w.id);
const poiIdsBefore = data.pois.map((p) => p.id);
const heightsSummary = () => JSON.stringify(data.buildings.reduce((m: Record<string, number>, b) => ((m[b.heightSource] = (m[b.heightSource] ?? 0) + 1), m), {}));
console.log(`before: buildings ${data.buildings.length}, pois ${data.pois.length}, trees ${data.trees.length}, heights ${heightsSummary()}`);

// --- 1. Park A verified POI (MAH-006) ---
const PARK_A = {
  id: 'verified/mah006-statue-park',
  pos: [80.1817179, 28.9674375] as [number, number],
  name: 'Mahendra Statue Park',
  kind: 'park',
};
if (data.pois.some((p) => p.id === PARK_A.id)) {
  console.log('Park A POI already present — skipping');
} else {
  data.pois.push(PARK_A);
  console.log(`Park A POI added: ${PARK_A.name} @ ${PARK_A.pos[1]}, ${PARK_A.pos[0]} (MAH-006 verified pin)`);
}

// --- 2. remaining heuristic heights from live Overture ---
const heuristic = data.buildings.filter((b) => b.heightSource === 'heuristic');
console.log(`heuristic-height buildings: ${heuristic.length}`);
const live = await loadOvertureBuildings(bbox, {});
const liveById = new Map(live.buildings.map((b) => [`overture/${b.id}`, b]));
let resolved = 0;
let resolvedFloorsOnly = 0;
for (const b of heuristic) {
  const lb = liveById.get(b.id);
  if (!lb) continue;
  // Live record fields (overture.ts): height / numFloors when tagged.
  const h = (lb as { height?: number }).height;
  const levels = (lb as { numFloors?: number }).numFloors;
  if (typeof h === 'number' && h > 0) {
    b.height = Math.round(h * 10) / 10;
    b.heightSource = 'osm';
    resolved++;
  } else if (typeof levels === 'number' && levels > 0) {
    b.height = Math.round(levels * 3.3 * 10) / 10;
    b.heightSource = 'osm';
    resolved++;
    resolvedFloorsOnly++;
  }
}
console.log(`heights resolved from live Overture: ${resolved} (of which floors-only: ${resolvedFloorsOnly}); still heuristic: ${data.buildings.filter((b) => b.heightSource === 'heuristic').length}`);
console.log('heights after:', heightsSummary());

// --- preservation assertions (refuse to write on violation) ---
const fail = (msg: string): never => {
  throw new Error(`PRESERVATION VIOLATION: ${msg}`);
};
if (JSON.stringify(data.trees) !== treesBefore) fail('trees changed');
if (JSON.stringify(data.buildings.map((b) => b.id)) !== JSON.stringify(buildingIdsBefore)) fail('building ids changed');
if (JSON.stringify(data.roads.map((r) => r.id)) !== JSON.stringify(roadIdsBefore)) fail('road ids changed');
if (JSON.stringify(data.areas.map((a) => a.id)) !== JSON.stringify(areaIdsBefore)) fail('area ids changed');
if (JSON.stringify(data.waterways.map((w) => w.id)) !== JSON.stringify(waterwayIdsBefore)) fail('waterway ids changed');
const poiIdsAfter = data.pois.map((p) => p.id);
for (const id of poiIdsBefore) if (!poiIdsAfter.includes(id)) fail(`POI ${id} lost`);
if (new Set(poiIdsAfter).size !== poiIdsAfter.length) fail('duplicate POI ids');
if (data.pois.length > poiIdsBefore.length + 1) fail('more than one POI added');

data.stats = computeStats(data);
const round = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(round) : typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;

if (DRY) {
  console.log('dry run — nothing written');
} else {
  writeFileSync(SNAP_PATH, JSON.stringify(round(data)));
  const manifestPath = 'public/snapshots/index.json';
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { id: string; created: string }[];
  for (const m of manifest) if (m.id === 'bhimdatta') m.created = new Date().toISOString().slice(0, 10);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`wrote ${SNAP_PATH} + manifest date bump`);
}
