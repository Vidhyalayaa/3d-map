// Map Completion Round (2026-12-02): enrich the bundled Bhimdatta snapshot IN PLACE by
// merging fresh live data — never by regenerating it. The snapshot's 721 data trees have
// unresolved provenance (GAP-REPORT-COMBINED.md) and must survive byte-for-byte; every
// pre-existing non-manual building/road/area/waterway must survive too. The tool asserts
// both before writing and refuses to write on any violation.
//
// What it does, in order:
//   1. Loads public/snapshots/bhimdatta.json.
//   2. Removes the invented manual "Central Park" features (user decision 2026-12-02;
//      MAH-006 verification: no place called Central Park exists; the real triangular
//      park is built from data by mahendraParks.ts). Removed: manual/park-pool,
//      manual/star-plaza, manual/fenced-plot, manual/monument, manual/gate-building,
//      manual/memorial, manual/park-path-*, manual/poi-central-park.
//   3. Fetches live OpenFreeMap POIs, Overture buildings/parts and Overture context
//      (roads/areas/waterways) for the snapshot bbox and merges what is genuinely new:
//      POIs by name+proximity, buildings via mergeOverture (overlap-safe), roads by
//      segment id + geometry guard, areas/waterways by id. Trees are NEVER touched.
//   4. Applies the green-area rule to NEW buildings only (same rule as snapshot.ts).
//   5. Applies measured GOB heights (bundled bhimdatta grid) via applyHeightGrid —
//      the snapshot was frozen without them (1,823/1,825 heuristic). Re-applies the
//      verified park-structure clamps + explicit styles from snapshot.ts.
//   6. Recomputes stats, rounds coordinates like snapshot.ts, writes the file and
//      bumps the manifest `created` date.
//
//   npx tsx tools/snapshot-enrich.ts [--dry-run]
import { readFileSync, writeFileSync } from 'node:fs';
import { applyHeightGrid, computeStats, mergeOverture } from '../src/data/enrich';
import { HeightGrid } from '../src/data/heights';
import { loadOfmPois } from '../src/data/openfreemap';
import { loadOvertureBuildings } from '../src/data/overture';
import { loadOvertureContext } from '../src/data/overtureBase';
import { LocalProjection } from '../src/geo/projection';
import type { CityData, LngLat } from '../src/data/types';

const DRY = process.argv.includes('--dry-run');
const SNAP_PATH = 'public/snapshots/bhimdatta.json';
const data = JSON.parse(readFileSync(SNAP_PATH, 'utf8')) as CityData;
const bbox = data.bbox;
const proj = new LocalProjection(bbox);

// --- preservation baseline (asserted again before writing) ---
const treesBefore = JSON.stringify(data.trees);
const nonManual = <T extends { id: string }>(xs: T[]) => xs.filter((x) => !x.id.startsWith('manual/')).map((x) => x.id);
const buildingsBefore = new Set(nonManual(data.buildings));
const roadsBefore = new Set(nonManual(data.roads));
const areasBefore = new Set(nonManual(data.areas));
const waterwaysBefore = new Set(data.waterways.map((w) => w.id));
const counts = (label: string) =>
  console.log(
    `${label}: buildings ${data.buildings.length}, roads ${data.roads.length}, areas ${data.areas.length}, ` +
      `waterways ${data.waterways.length}, pois ${data.pois.length}, trees ${data.trees.length}`,
  );
counts('before');
console.log('heights before:', JSON.stringify(data.buildings.reduce((m: Record<string, number>, b) => ((m[b.heightSource] = (m[b.heightSource] ?? 0) + 1), m), {})));

// --- 2. remove invented manual park features (user decision 2026-12-02) ---
const removed = {
  areas: data.areas.filter((a) => a.id.startsWith('manual/')).map((a) => a.id),
  buildings: data.buildings.filter((b) => b.id.startsWith('manual/')).map((b) => b.id),
  roads: data.roads.filter((r) => r.id.startsWith('manual/')).map((r) => r.id),
  pois: data.pois.filter((p) => p.id.startsWith('manual/')).map((p) => p.id),
};
data.areas = data.areas.filter((a) => !a.id.startsWith('manual/'));
data.buildings = data.buildings.filter((b) => !b.id.startsWith('manual/'));
data.roads = data.roads.filter((r) => !r.id.startsWith('manual/'));
data.pois = data.pois.filter((p) => !p.id.startsWith('manual/'));
console.log('removed manual features:', JSON.stringify(removed));

// --- 3. fetch live data ---
console.log('fetching live data…');
const [livePois, liveOv, liveCtx] = await Promise.all([
  loadOfmPois(bbox, undefined),
  loadOvertureBuildings(bbox, {}),
  loadOvertureContext(bbox, undefined),
]);
console.log(`live: ${livePois.length} POIs, ${liveOv.buildings.length} buildings (+${liveOv.parts.length} parts), ${liveCtx.roads.length} roads, ${liveCtx.areas.length} areas, ${liveCtx.waterways.length} waterways`);

// --- merge POIs (existing first; dedupe by name, then same-kind proximity) ---
const distM = (a: LngLat, b: LngLat) => {
  const [ax, az] = proj.project(a);
  const [bx, bz] = proj.project(b);
  return Math.hypot(ax - bx, az - bz);
};
let poisAdded = 0;
for (const p of livePois) {
  if (!p.name) continue;
  const name = p.name.trim().toLowerCase();
  if (data.pois.some((q) => q.name?.trim().toLowerCase() === name)) continue;
  if (data.pois.some((q) => q.kind === p.kind && distM(q.pos, p.pos) < 25)) continue;
  data.pois.push(p);
  poisAdded++;
}
console.log(`POIs merged: +${poisAdded} → ${data.pois.length}`);

// --- merge buildings (overlap-safe) + green-area rule on the new ones ---
// Pre-filter by id: Overture conflation churn between releases can shift a footprint
// enough to pass mergeOverture's overlap test while keeping the same UUID — the frozen
// outline wins (preservation), the live copy is the same real building.
const idsBeforeMerge = new Set(data.buildings.map((b) => b.id));
const liveOvFresh = {
  buildings: liveOv.buildings.filter((o) => !idsBeforeMerge.has(`overture/${o.id}`)),
  parts: liveOv.parts.filter((o) => !idsBeforeMerge.has(`overture/${o.id}`)),
};
console.log(`live buildings with new ids: ${liveOvFresh.buildings.length} (+${liveOvFresh.parts.length} parts)`);
const addedBuildings = mergeOverture(data, liveOvFresh);
const newBuildings = data.buildings.filter((b) => !idsBeforeMerge.has(b.id));
const PARK_STRUCTURES = new Map<string, number>([
  ['overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002', 3.5],
  ['overture/fc1949e2-bb3b-4384-883f-0a273cdc094a', 5.0],
]);
{
  const greens = data.areas.filter((a) => a.kind === 'park' || a.kind === 'grass' || a.kind === 'forest');
  const centroid = (ring: LngLat[]): LngLat => ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length] as LngLat, [0, 0] as LngLat);
  const inside = (pt: LngLat, ring: LngLat[]) => {
    let c = false;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      if ((y1 > pt[1]) !== (y2 > pt[1]) && pt[0] < ((x2 - x1) * (pt[1] - y1)) / (y2 - y1) + x1) c = !c;
    }
    return c;
  };
  const drop = new Set(
    newBuildings
      .filter((b) => !PARK_STRUCTURES.has(b.id) && greens.some((a) => inside(centroid(b.polygon[0]), a.polygon[0])))
      .map((b) => b.id),
  );
  if (drop.size) {
    data.buildings = data.buildings.filter((b) => !drop.has(b.id));
    console.log(`green-area rule: dropped ${drop.size} NEW building(s) inside park/grass/forest`);
  }
}
console.log(`buildings merged: +${addedBuildings} (net new kept: ${data.buildings.filter((b) => !idsBeforeMerge.has(b.id)).length}) → ${data.buildings.length}`);

// --- merge roads (segment id + geometry guard) ---
const roadUuid = (id: string) => id.split('/')[1] ?? id;
const existingRoadIds = new Set(data.roads.map((r) => r.id));
const existingRoadUuids = new Set(data.roads.map((r) => roadUuid(r.id)));
const existingRoadLines = data.roads.map((r) => r.line.map((p) => proj.project(p)));
const distToLine = (x: number, z: number, line: [number, number][]) => {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
};
let roadsAdded = 0;
for (const r of liveCtx.roads) {
  if (existingRoadIds.has(r.id) || existingRoadUuids.has(roadUuid(r.id))) continue;
  const pts = r.line.map((p) => proj.project(p));
  const samples: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    samples.push(pts[i]);
    if (i + 1 < pts.length) samples.push([(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]);
  }
  const near = samples.filter(([x, z]) => existingRoadLines.some((l) => distToLine(x, z, l) < 4)).length;
  if (samples.length && near / samples.length >= 0.5) continue; // same street, new id — duplicate geometry
  data.roads.push(r);
  existingRoadIds.add(r.id);
  existingRoadUuids.add(roadUuid(r.id));
  existingRoadLines.push(pts);
  roadsAdded++;
}
console.log(`roads merged: +${roadsAdded} → ${data.roads.length}`);

// --- merge areas + waterways (by id; same-kind centroid guard for areas) ---
let areasAdded = 0;
for (const a of liveCtx.areas) {
  if (data.areas.some((q) => q.id === a.id)) continue;
  const c = a.polygon[0].reduce((s, p) => [s[0] + p[0] / a.polygon[0].length, s[1] + p[1] / a.polygon[0].length] as LngLat, [0, 0] as LngLat);
  const dup = data.areas.some((q) => {
    if (q.kind !== a.kind) return false;
    const qc = q.polygon[0].reduce((s, p) => [s[0] + p[0] / q.polygon[0].length, s[1] + p[1] / q.polygon[0].length] as LngLat, [0, 0] as LngLat);
    return distM(c, qc) < 10;
  });
  if (dup) continue;
  data.areas.push(a);
  areasAdded++;
}
let waterwaysAdded = 0;
for (const w of liveCtx.waterways) {
  if (data.waterways.some((q) => q.id === w.id)) continue;
  data.waterways.push(w);
  waterwaysAdded++;
}
console.log(`areas merged: +${areasAdded} → ${data.areas.length}; waterways merged: +${waterwaysAdded} → ${data.waterways.length}`);

// --- 5. measured heights from the bundled GOB grid ---
const meta = JSON.parse(readFileSync('public/heights/bhimdatta.json', 'utf8'));
const buf = readFileSync('public/heights/bhimdatta.bin');
const grid = new HeightGrid(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
const heightsBefore = data.buildings.map((b) => b.height);
const changed = applyHeightGrid(data.buildings, grid);
console.log(`heights: ${changed} buildings now measured (gob)`);
console.log('heights after:', JSON.stringify(data.buildings.reduce((m: Record<string, number>, b) => ((m[b.heightSource] = (m[b.heightSource] ?? 0) + 1), m), {})));
const dist = (hs: number[]) => {
  const s = [...hs].sort((a, b) => a - b);
  const q = (f: number) => s[Math.min(s.length - 1, Math.floor(s.length * f))];
  return `min ${s[0]} p25 ${q(0.25)} median ${q(0.5)} p75 ${q(0.75)} p95 ${q(0.95)} max ${s[s.length - 1]} mean ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2)}`;
};
console.log('height distribution before:', dist(heightsBefore));
console.log('height distribution after: ', dist(data.buildings.map((b) => b.height)));

// Verified park-structure clamps + explicit styles (mirror tools/snapshot.ts).
for (const b of data.buildings) {
  const max = PARK_STRUCTURES.get(b.id);
  if (max !== undefined && b.height > max) b.height = max;
}
const pavilion = data.buildings.find((b) => b.id === 'overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002');
if (pavilion) {
  pavilion.kind = 'pavilion';
  pavilion.archetype = 'generic';
  pavilion.roof = 'flat';
  pavilion.roofColor = '#494f55';
}
const temple = data.buildings.find((b) => b.id === 'overture/fc1949e2-bb3b-4384-883f-0a273cdc094a');
if (temple) {
  temple.kind = 'temple';
  temple.archetype = 'temple';
  temple.roof = 'pyramidal';
  temple.roofColor = '#d8d2c0';
}

// --- preservation assertions (refuse to write on violation) ---
const fail = (msg: string): never => {
  throw new Error(`PRESERVATION VIOLATION: ${msg}`);
};
if (JSON.stringify(data.trees) !== treesBefore) fail('trees changed');
for (const id of buildingsBefore) if (!data.buildings.some((b) => b.id === id)) fail(`building ${id} lost`);
for (const id of roadsBefore) if (!data.roads.some((r) => r.id === id)) fail(`road ${id} lost`);
for (const id of areasBefore) if (!data.areas.some((a) => a.id === id)) fail(`area ${id} lost`);
for (const id of waterwaysBefore) if (!data.waterways.some((w) => w.id === id)) fail(`waterway ${id} lost`);
if (new Set(data.buildings.map((b) => b.id)).size !== data.buildings.length) fail('duplicate building ids');
if (data.buildings.some((b) => b.id.startsWith('manual/'))) fail('manual building survived');
if (data.areas.some((a) => a.id.startsWith('manual/'))) fail('manual area survived');
if (data.roads.some((r) => r.id.startsWith('manual/'))) fail('manual road survived');
if (data.pois.some((p) => p.id.startsWith('manual/'))) fail('manual POI survived');
const templeCount = data.buildings.filter((b) => b.archetype === 'temple').length;
const bridgeCount = data.roads.filter((r) => r.bridge).length;
console.log(`pins: temple-archetype buildings ${templeCount}, bridge roads ${bridgeCount}`);
counts('after');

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
