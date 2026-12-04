// Builds a self-contained data snapshot (CityData JSON) for a bbox, used by the offline preview
// build (VITE_PREVIEW=1), where the page cannot reach any external service.
//
//   npx tsx tools/snapshot.ts --id ennam --name "Én Nam – 101 Châu Thị Hoá" --bbox 10.73414,106.67271,10.74138,106.68003 [--heights ennam]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applyHeightGrid, computeStats } from '../src/data/enrich';
import { HeightGrid } from '../src/data/heights';
import { loadCity } from '../src/data/loader';
import { synthesizeFromGrid } from '../src/data/synth';

const args: Record<string, string> = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? '' : argv[i + 1];
const [south, west, north, east] = args.bbox.split(',').map(Number);
const bbox = { south, west, north, east };

const data = await loadCity(bbox, {}, (p) => process.stderr.write(`\r${p.step}: ${Math.round(p.f * 100)}% ${p.detail}        `));
process.stderr.write('\n');
// Green-area rule: a footprint whose centroid falls inside a park, grass or forest
// polygon is a data error (Overture plots inside Mahendranagar's triangular park
// rendered as 10-16 m houses). Drop it before heights and stats are computed.
// Verified exceptions: two real structures (owner-confirmed from ground knowledge,
// 2026-11-29) sit inside the park polygon — a single-storey rectangular building
// and a small temple. Keep their footprints and clamp them to their true heights
// instead of the heuristic multi-storey values.
const PARK_STRUCTURES = new Map<string, number>([
  ['overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002', 3.5],
  ['overture/fc1949e2-bb3b-4384-883f-0a273cdc094a', 5.0],
]);
{
  const greens = data.areas.filter((a) => a.kind === 'park' || a.kind === 'grass' || a.kind === 'forest');
  if (greens.length) {
    const centroid = (ring: [number, number][]) =>
      ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
    const inside = (pt: number[], ring: [number, number][]) => {
      let c = false;
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        if ((y1 > pt[1]) !== (y2 > pt[1]) && pt[0] < ((x2 - x1) * (pt[1] - y1)) / (y2 - y1) + x1) c = !c;
      }
      return c;
    };
    const before = data.buildings.length;
    data.buildings = data.buildings.filter(
      (b) => PARK_STRUCTURES.has(b.id) || !greens.some((a) => inside(centroid(b.polygon[0]), a.polygon[0])),
    );
    for (const b of data.buildings) {
      const max = PARK_STRUCTURES.get(b.id);
      if (max !== undefined && b.height > max) b.height = max;
    }
    if (data.buildings.length < before)
      console.log(`green-area rule: dropped ${before - data.buildings.length} building(s) inside park/grass/forest`);
  }
}
// Bhimdatta park structures (owner-confirmed real buildings, 2026-11-29): keep their
// explicit styles on regeneration. The hand-built "Central Park" features this block
// used to inject (pool, star plaza, monument/memorial/gate base blocks, traced paths,
// "Central Park" POI) were REMOVED by user decision 2026-12-02 (Map Completion Round):
// the MAH-006 imagery study verified no place called Central Park exists — the real
// triangular Campus Rd park is built from data by mahendraParks.ts. Do not re-inject.
if (args.id === 'bhimdatta') {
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
}
if (args.heights) {
  const meta = JSON.parse(readFileSync(`public/heights/${args.heights}.json`, 'utf8'));
  const buf = readFileSync(`public/heights/${args.heights}.bin`);
  const grid = new HeightGrid(meta, new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  applyHeightGrid(data.buildings, grid);
  if (!('raw' in args)) synthesizeFromGrid(data, grid);
}
// Re-apply the verified park-structure height clamps after any height grid.
for (const b of data.buildings) {
  const max = PARK_STRUCTURES.get(b.id);
  if (max !== undefined && b.height > max) b.height = max;
}
data.stats = computeStats(data);
// Drop fields the renderer does not need to keep the file small.
for (const b of data.buildings) delete b.tags;
const round = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(round) : typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;

if ('raw' in args) {
  // Test fixture: data before inference (#16), gzipped.
  const { gzipSync } = await import('node:zlib');
  mkdirSync('tests/fixtures', { recursive: true });
  writeFileSync(`tests/fixtures/${args.id}-raw.json.gz`, gzipSync(JSON.stringify(round(data))));
  console.log(`fixture tests/fixtures/${args.id}-raw.json.gz: ${data.buildings.length} buildings`);
  process.exit(0);
}
mkdirSync('public/snapshots', { recursive: true });
writeFileSync(`public/snapshots/${args.id}.json`, JSON.stringify(round(data)));
const manifestPath = 'public/snapshots/index.json';
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : [];
const entry = { id: args.id, name: args.name ?? args.id, bbox, created: new Date().toISOString().slice(0, 10) };
writeFileSync(manifestPath, JSON.stringify([...manifest.filter((m: { id: string }) => m.id !== args.id), entry], null, 2) + '\n');
const st = data.stats;
console.log(`${args.id}: ${data.buildings.length} buildings, ${data.roads.length} roads, ${data.areas.length} areas, ${data.trees.length} trees; heights ${JSON.stringify(st.heights)}; source ${data.source}`);
