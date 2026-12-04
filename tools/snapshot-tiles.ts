// Completion Round 3 (2026-12-02): wider offline snapshot coverage for Bhimdatta.
//
// The bundled centre snapshot (public/snapshots/bhimdatta.json, 0.64 km²) is NEVER
// touched by this tool — its 721 data trees have unresolved provenance (see
// GAP-REPORT-COMBINED.md) and the file is test-pinned byte-for-byte. Instead this
// tool generates 8 neighbour snapshot tiles (the 3×3 grid around the centre, same
// tile size, total coverage ~5.8 km²) from one wide live fetch, split with
// seam-safe ownership so the runtime merge (src/data/snapshotMerge.ts) can never
// double a building at a seam:
//
//   - Buildings: owned by the tile whose CORE contains the footprint centroid
//     (whole footprint kept). Buildings owned by the centre core, already in the
//     centre snapshot, or outside every core are excluded from all tiles.
//   - Roads/rails/waterways: stored WHOLE in every tile they touch; the merge
//     dedupes identical ids, so shared lines collapse to one copy (no gaps,
//     no duplicates).
//   - Areas: owned by the tile containing the ring centroid (whole polygon).
//   - Trees/POIs: owned by the tile containing the point.
//
// Heights come from the bundled bhimdatta-wide GOB grid + synthesis, exactly like
// tools/snapshot.ts --heights bhimdatta-wide (the grid extent is the 3×3 area).
// The green-area rule from snapshot.ts is applied before splitting.
//
//   npx tsx tools/snapshot-tiles.ts [--dry-run]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applyHeightGrid, computeStats } from '../src/data/enrich';
import { HeightGrid } from '../src/data/heights';
import { loadCity } from '../src/data/loader';
import { synthesizeFromGrid } from '../src/data/synth';
import { LocalProjection } from '../src/geo/projection';
import type { BBox, CityData, LngLat } from '../src/data/types';

const DRY = process.argv.includes('--dry-run');
const CENTRE_PATH = 'public/snapshots/bhimdatta.json';
const OUT_DIR = 'public/snapshots/bhimdatta-tiles';
const centreBefore = createHash('md5').update(readFileSync(CENTRE_PATH)).digest('hex');
const centre = JSON.parse(readFileSync(CENTRE_PATH, 'utf8')) as CityData;
const cb = centre.bbox;
const dLat = cb.north - cb.south;
const dLng = cb.east - cb.west;

interface TileDef { id: string; core: BBox }
const tiles: TileDef[] = [];
for (const dy of [-1, 0, 1]) {
  for (const dx of [-1, 0, 1]) {
    if (dx === 0 && dy === 0) continue;
    const ns = dy > 0 ? 'n' : dy < 0 ? 's' : '';
    const ew = dx > 0 ? 'e' : dx < 0 ? 'w' : '';
    const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
    tiles.push({
      id: `${ns}${ew}`,
      core: {
        south: r6(cb.south + dy * dLat),
        north: r6(cb.north + dy * dLat),
        west: r6(cb.west + dx * dLng),
        east: r6(cb.east + dx * dLng),
      },
    });
  }
}
const wide: BBox = {
  south: cb.south - dLat - 0.001,
  north: cb.north + dLat + 0.001,
  west: cb.west - dLng - 0.001,
  east: cb.east + dLng + 0.001,
};
console.log(`centre bbox ${JSON.stringify(cb)}; wide fetch ${JSON.stringify(wide)}; ${tiles.length} tiles`);

// --- one wide live fetch ---
const data = await loadCity(wide, {}, (p) => process.stderr.write(`\r${p.step}: ${Math.round(p.f * 100)}% ${p.detail}        `));
process.stderr.write('\n');
console.log(`live wide: ${data.buildings.length} buildings, ${data.roads.length} roads, ${data.areas.length} areas, ${data.trees.length} trees, ${data.pois.length} pois, source ${data.source}`);

// --- green-area rule (mirror tools/snapshot.ts) ---
const PARK_STRUCTURES = new Map<string, number>([
  ['overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002', 3.5],
  ['overture/fc1949e2-bb3b-4384-883f-0a273cdc094a', 5.0],
]);
const centroid = (ring: LngLat[]): LngLat =>
  ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length] as LngLat, [0, 0] as LngLat);
const inside = (pt: LngLat, ring: LngLat[]) => {
  let c = false;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    if ((y1 > pt[1]) !== (y2 > pt[1]) && pt[0] < ((x2 - x1) * (pt[1] - y1)) / (y2 - y1) + x1) c = !c;
  }
  return c;
};
{
  const greens = data.areas.filter((a) => a.kind === 'park' || a.kind === 'grass' || a.kind === 'forest');
  if (greens.length) {
    const before = data.buildings.length;
    data.buildings = data.buildings.filter(
      (b) => PARK_STRUCTURES.has(b.id) || !greens.some((a) => inside(centroid(b.polygon[0]), a.polygon[0])),
    );
    if (data.buildings.length < before) console.log(`green-area rule: dropped ${before - data.buildings.length} building(s)`);
  }
}

// --- measured heights + synthesis (bhimdatta-wide grid) ---
{
  const meta = JSON.parse(readFileSync('public/heights/bhimdatta-wide.json', 'utf8'));
  const buf = readFileSync('public/heights/bhimdatta-wide.bin');
  const grid = new HeightGrid(meta, new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  applyHeightGrid(data.buildings, grid);
  synthesizeFromGrid(data, grid);
  for (const b of data.buildings) {
    const max = PARK_STRUCTURES.get(b.id);
    if (max !== undefined && b.height > max) b.height = max;
  }
  console.log(`after heights+synthesis: ${data.buildings.length} buildings`);
}

// --- split by core ownership ---
const proj = new LocalProjection(wide);
const centreIds = new Set(centre.buildings.map((b) => b.id));
const inCore = (pt: LngLat, core: BBox) => pt[0] >= core.west && pt[0] < core.east && pt[1] >= core.south && pt[1] < core.north;
const ownerOf = (pt: LngLat): TileDef | null => tiles.find((t) => inCore(pt, t.core)) ?? null;
const lineTouches = (line: LngLat[], core: BBox): boolean => {
  // Sample at ≤20 m so segments crossing a core without a vertex inside still count.
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = proj.project(line[i]);
    const [bx, bz] = proj.project(line[i + 1]);
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 20));
    for (let s = 0; s <= steps; s++) {
      const lng = line[i][0] + ((line[i + 1][0] - line[i][0]) * s) / steps;
      const lat = line[i][1] + ((line[i + 1][1] - line[i][1]) * s) / steps;
      if (inCore([lng, lat], core)) return true;
    }
  }
  return line.length === 1 && inCore(line[0], core);
};

const round = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(round) : typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;

const seenBuildingIds = new Set<string>();
let totalTileBuildings = 0;
mkdirSync(OUT_DIR, { recursive: true });
for (const tile of tiles) {
  const buildings = data.buildings.filter((b) => {
    if (centreIds.has(b.id)) return false;
    const c = centroid(b.polygon[0]);
    if (inCore(c, cb)) return false; // centre core owns it
    return ownerOf(c) === tile;
  });
  for (const b of buildings) {
    if (seenBuildingIds.has(b.id)) throw new Error(`building ${b.id} in two tiles`);
    seenBuildingIds.add(b.id);
  }
  const tileData: CityData = {
    bbox: tile.core,
    source: data.source,
    buildings,
    roads: data.roads.filter((r) => lineTouches(r.line, tile.core)),
    rails: data.rails.filter((r) => lineTouches(r.line, tile.core)),
    waterways: data.waterways.filter((w) => lineTouches(w.line, tile.core)),
    areas: data.areas.filter((a) => ownerOf(centroid(a.polygon[0])) === tile),
    pois: data.pois.filter((p) => ownerOf(p.pos) === tile),
    trees: data.trees.filter((t) => ownerOf(t) === tile),
    stats: undefined as never,
  };
  for (const b of tileData.buildings) delete b.tags;
  tileData.stats = computeStats(tileData);
  totalTileBuildings += buildings.length;
  console.log(`tile ${tile.id}: ${buildings.length} buildings, ${tileData.roads.length} roads, ${tileData.areas.length} areas, ${tileData.trees.length} trees, ${tileData.pois.length} pois`);
  if (!DRY) writeFileSync(`${OUT_DIR}/${tile.id}.json`, JSON.stringify(round(tileData)));
}
console.log(`total tile buildings: ${totalTileBuildings} (centre snapshot: ${centre.buildings.length})`);

// --- manifest: bhimdatta entry gains the tile list ---
if (!DRY) {
  const manifestPath = 'public/snapshots/index.json';
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { id: string; tiles?: { id: string; bbox: BBox }[] }[];
  for (const m of manifest) {
    if (m.id === 'bhimdatta') m.tiles = tiles.map((t) => ({ id: t.id, bbox: t.core }));
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log('manifest updated with tiles');
}

// --- centre snapshot untouched assertion ---
const centreAfter = createHash('md5').update(readFileSync(CENTRE_PATH)).digest('hex');
if (centreAfter !== centreBefore) throw new Error('CENTRE SNAPSHOT CHANGED — refusing (tool bug)');
console.log(`centre snapshot untouched (md5 ${centreAfter})`);
