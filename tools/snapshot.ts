// Builds a self-contained data snapshot (CityData JSON) for a bbox, used by the offline preview
// build (VITE_PREVIEW=1), where the page cannot reach any external service.
//
//   npx tsx tools/snapshot.ts --id ennam --name "Én Nam – 101 Châu Thị Hoá" --bbox 10.73414,106.67271,10.74138,106.68003 [--heights ennam]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applyHeightGrid, computeStats } from '../src/data/enrich';
import { HeightGrid } from '../src/data/heights';
import { loadCity } from '../src/data/loader';
import { synthesizeFromGrid } from '../src/data/synth';
import type { AreaFeature, Building, Road } from '../src/data/types';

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
// Owner ground-truth features for Bhimdatta (2026-11-29): Central Park's swimming
// pool and monument plaza are missing from OSM/Overture, and the park itself has
// no POI label. Inject them so a regeneration reproduces the verified snapshot.
if (args.id === 'bhimdatta') {
  const addArea = (area: AreaFeature) => {
    if (!data.areas.some((a) => a.id === area.id)) data.areas.push(area);
  };
  addArea({ id: 'manual/park-pool', kind: 'water', polygon: [[[80.178437, 28.963315], [80.178435, 28.963304], [80.178429, 28.963293], [80.17842, 28.963285], [80.178408, 28.96328], [80.178395, 28.963278], [80.178382, 28.96328], [80.178371, 28.963285], [80.178361, 28.963293], [80.178355, 28.963304], [80.178353, 28.963315], [80.178355, 28.963326], [80.178361, 28.963337], [80.178371, 28.963345], [80.178382, 28.96335], [80.178395, 28.963352], [80.178408, 28.96335], [80.17842, 28.963345], [80.178429, 28.963337], [80.178435, 28.963326], [80.178437, 28.963315]]] });
  addArea({ id: 'manual/star-plaza', kind: 'plaza', polygon: [[[80.178232, 28.963059], [80.178283, 28.963027], [80.178263, 28.962974], [80.1782, 28.962974], [80.178181, 28.963027], [80.178232, 28.963059]]] });
  addArea({ id: 'manual/fenced-plot', kind: 'grass', polygon: [[[80.178366, 28.963106], [80.178782, 28.963118], [80.178567, 28.962855], [80.178366, 28.963106]]] });
  const addBuilding = (b: Building) => {
    if (!data.buildings.some((x) => x.id === b.id)) data.buildings.push(b);
  };
  addBuilding({ id: 'manual/monument', polygon: [[[80.178369, 28.963256], [80.178406, 28.963256], [80.178406, 28.963224], [80.178369, 28.963224], [80.178369, 28.963256]]], height: 0.5, minHeight: 0, kind: 'monument', roof: 'flat', color: '#ece5d3', roofColor: '#8a8d90', archetype: 'civic', heightSource: 'heuristic', footprintSource: 'demo', isPart: false, tagged: {}, name: 'Central Park Monument' });
  addBuilding({ id: 'manual/gate-building', polygon: [[[80.178307, 28.962496], [80.17835, 28.962528], [80.178373, 28.962504], [80.17833, 28.962472], [80.178307, 28.962496]]], height: 3.5, minHeight: 0, kind: 'pavilion', roof: 'gabled', color: '#f2f0eb', roofColor: '#7a7d80', archetype: 'generic', heightSource: 'heuristic', footprintSource: 'demo', isPart: false, tagged: {}, name: 'East Gate Building' });
  addBuilding({ id: 'manual/memorial', polygon: [[[80.17842, 28.963106], [80.178446, 28.963106], [80.178446, 28.963083], [80.17842, 28.963083], [80.17842, 28.963106]]], height: 1.0, minHeight: 0, kind: 'memorial', roof: 'flat', color: '#d98c9e', roofColor: '#c4748a', archetype: 'civic', heightSource: 'heuristic', footprintSource: 'demo', isPart: false, tagged: {}, name: 'Memorial' });
  const addRoad = (r: Road) => {
    if (!data.roads.some((x) => x.id === r.id)) data.roads.push(r);
  };
  addRoad({ id: 'manual/park-path-1', line: [[80.177387, 28.9637], [80.177896, 28.963651], [80.17846, 28.96362], [80.178996, 28.963653], [80.179251, 28.963676]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-2', line: [[80.177894, 28.963697], [80.177902, 28.963587], [80.17791, 28.963493]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-3', line: [[80.177387, 28.963505], [80.178192, 28.963498], [80.178996, 28.963517], [80.179291, 28.963528]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-4', line: [[80.177467, 28.963611], [80.177666, 28.963451], [80.17784, 28.963076], [80.177923, 28.962672], [80.178057, 28.962343]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-5', line: [[80.178218, 28.963012], [80.178149, 28.96324], [80.178028, 28.963505]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-6', line: [[80.17824, 28.963024], [80.178387, 28.963153], [80.178589, 28.963169]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-7', line: [[80.178218, 28.962965], [80.178165, 28.962672], [80.17813, 28.962308]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-8', line: [[80.179251, 28.963646], [80.179085, 28.96354], [80.178862, 28.963329], [80.178589, 28.963169], [80.178406, 28.962883], [80.178245, 28.962555], [80.178149, 28.962329]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-9', line: [[80.178084, 28.963423], [80.178218, 28.963376], [80.178331, 28.963329]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-10', line: [[80.178197, 28.962996], [80.177977, 28.962918], [80.177856, 28.962883]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-11', line: [[80.17834, 28.9625], [80.178208, 28.962465]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-12', line: [[80.178401, 28.963301], [80.178385, 28.96323], [80.178374, 28.96316]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-13', line: [[80.178251, 28.963153], [80.17824, 28.963083], [80.178224, 28.963019]], cls: 'path', lanes: 1, width: 2, oneway: false, layer: 0, bridge: false, tunnel: false });
  addRoad({ id: 'manual/park-path-14', line: [[80.178476, 28.962907], [80.178226, 28.962665], [80.17813, 28.962461]], cls: 'path', lanes: 1, width: 1.5, oneway: false, layer: 0, bridge: false, tunnel: false });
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
  if (!data.pois.some((p) => p.id === 'manual/poi-central-park'))
    data.pois.push({ id: 'manual/poi-central-park', pos: [80.17818, 28.963205], name: 'Central Park', kind: 'park' });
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
