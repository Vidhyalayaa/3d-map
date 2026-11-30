import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalProjection, bboxSizeMeters, pointInRing } from '../src/geo/projection';
import { toUtm } from '../src/geo/utm';
import type { Building, CityData, LngLat } from '../src/data/types';
import { loadHeightGrid, tileBBox } from '../src/data/heights';
import { synthesizeFromGrid } from '../src/data/synth';
import { buildLandscape, MAX_PLOT_CANOPY } from '../src/scene/landscape';
import { SpatialGrid } from '../src/scene/spatial';
import type { XZ } from '../src/scene/geometry';
import { WORLD_BBOX } from '../src/world/kanchanpur';

// GAP FILL ROUND 3 — district-wide tiled synthesis. R1/R2 static grids
// cover ~5×5 km around Mahendranagar; the streamed world spans the whole
// Kanchanpur district (~55×65 km), where static 2 m grids would cost
// ~1.9 GB. This round wires the existing z14 height-tile route
// (tools/height-tiles.mjs --bbox + loader's loadTiledGrid) for the
// district: a Nepal GOB tile index covering the district, CI generation
// of z14 tiles fetched on demand per streamed tile, and the bundled
// static grids kept as the fast path where they exist. Synthesis still
// comes from the real 2023 height raster — nothing invented;
// post-2023 construction is absent (recorded limit).

const CENTRE_BBOX = { south: 28.9604, west: 80.1739, north: 28.9676, east: 80.1821 };
const FRINGE_BBOX = { south: 28.944, west: 80.155, north: 28.986, east: 80.205 };
// District generation rectangle: WORLD_BBOX + 0.03° buffer (streamed
// 800 m tiles can overhang the district polygon; z14 tiles are ~2.2 km).
const GEN_BBOX = {
  south: WORLD_BBOX.south - 0.03,
  west: WORLD_BBOX.west - 0.03,
  north: WORLD_BBOX.north + 0.03,
  east: WORLD_BBOX.east + 0.03,
};
// A streamed 800 m tile ~12 km east of town, far outside every static grid.
const DISTRICT_TILE = { south: 28.9864, west: 80.2959, north: 28.9936, east: 80.3041 };

// Slippy-map z14 addressing (mirrors src/data/heights.ts + tools/height-tiles.mjs).
const N14 = 2 ** 14;
const tileX = (lon: number) => Math.floor(((lon + 180) / 360) * N14);
const tileY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N14);
};
const tilesFor = (b: typeof DISTRICT_TILE) => {
  const keys: string[] = [];
  for (let x = tileX(b.west); x <= tileX(b.east); x++) {
    for (let y = tileY(b.north); y <= tileY(b.south); y++) keys.push(`${x}-${y}`);
  }
  return keys;
};

describe('GAP FILL R3 — district GOB tile index', () => {
  const centreTiles = JSON.parse(readFileSync('tools/data/gob-npl-bhimdatta-2023-index.json', 'utf8'));
  const neighbourTiles = JSON.parse(readFileSync('tools/data/gob-npl-kanchanpur-2023-index.json', 'utf8'));
  const districtTiles = JSON.parse(readFileSync('tools/data/gob-npl-district-2023-index.json', 'utf8'));
  const all = [...centreTiles, ...neighbourTiles, ...districtTiles];

  it('keeps the pinned Bhimdatta and R2 neighbour indexes untouched', () => {
    expect(centreTiles).toHaveLength(1);
    expect(centreTiles[0].bbox).toEqual([408576, 3192868, 421076, 3205368]);
    expect(neighbourTiles).toHaveLength(3);
  });

  it('adds 45 district tiles with no URL repeated across the Nepal indexes', () => {
    expect(districtTiles).toHaveLength(45);
    const urls = all.map((t: { url: string }) => t.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const t of districtTiles) {
      expect(t.epsg).toBe(32644);
      expect(t.url).toContain('storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/');
      expect(t.url).toContain('_2023_06_30/');
    }
    // Four shards contribute: the town shard plus the three neighbours
    // whose differently-aligned grids cover the west strip and NW corner.
    const shards = new Set(districtTiles.map((t: { url: string }) => t.url.split('/')[6]));
    expect(shards).toEqual(new Set(['39a04_2023_06_30', '39a0c_2023_06_30', '39a14_2023_06_30', '39a1c_2023_06_30']));
  });

  it('the combined 49 tiles cover the whole district generation rectangle', () => {
    expect(all).toHaveLength(49);
    const corners: LngLat[] = [
      [GEN_BBOX.west, GEN_BBOX.south],
      [GEN_BBOX.east, GEN_BBOX.south],
      [GEN_BBOX.east, GEN_BBOX.north],
      [GEN_BBOX.west, GEN_BBOX.north],
    ].map(([lon, lat]) => toUtm(lon, lat, 44) as unknown as LngLat);
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let checked = 0;
    for (let x = x0; x < x1; x += 2000) {
      for (let y = y0; y < y1; y += 2000) {
        checked++;
        const covered = all.some((t: { bbox: number[] }) => x >= t.bbox[0] && x < t.bbox[2] && y >= t.bbox[1] && y < t.bbox[3]);
        expect(covered).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(900);
  });

  it('covers every sampled point inside the district polygon (incl. the NW corner)', () => {
    const gj = JSON.parse(readFileSync('public/world/kanchanpur.geojson', 'utf8'));
    const feat = gj.type === 'Feature' ? gj : gj.features[0];
    const polys: LngLat[][][] = feat.geometry.type === 'Polygon' ? [feat.geometry.coordinates] : feat.geometry.coordinates;
    const inDistrict = (lon: number, lat: number) =>
      polys.some((poly) => pointInRing(lon, lat, poly[0]) && !poly.slice(1).some((r) => pointInRing(lon, lat, r)));
    let inside = 0, missing = 0;
    for (let lon = WORLD_BBOX.west; lon < WORLD_BBOX.east; lon += 0.01) {
      for (let lat = WORLD_BBOX.south; lat < WORLD_BBOX.north; lat += 0.01) {
        if (!inDistrict(lon, lat)) continue;
        inside++;
        const [x, y] = toUtm(lon, lat, 44);
        if (!all.some((t: { bbox: number[] }) => x >= t.bbox[0] && x < t.bbox[2] && y >= t.bbox[1] && y < t.bbox[3])) missing++;
      }
    }
    expect(inside).toBeGreaterThan(1400);
    expect(missing).toBe(0);
  });
});

describe('GAP FILL R3 — z14 tile addressing for the district', () => {
  it('the generation rectangle needs a bounded, sane number of z14 tiles', () => {
    const keys = tilesFor(GEN_BBOX);
    expect(keys.length).toBeGreaterThan(800);
    expect(keys.length).toBeLessThan(950);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('every streamed tile at the district corners is inside the generated set', () => {
    const gen = new Set(tilesFor(GEN_BBOX));
    const dLat = 400 / 110574;
    const dLon = 400 / (111320 * Math.cos((28.85 * Math.PI) / 180));
    const corners: LngLat[] = [
      [WORLD_BBOX.west, WORLD_BBOX.south],
      [WORLD_BBOX.east, WORLD_BBOX.south],
      [WORLD_BBOX.east, WORLD_BBOX.north],
      [WORLD_BBOX.west, WORLD_BBOX.north],
      [(WORLD_BBOX.west + WORLD_BBOX.east) / 2, (WORLD_BBOX.south + WORLD_BBOX.north) / 2],
    ];
    for (const [lon, lat] of corners) {
      const tile = { south: lat - dLat, west: lon - dLon, north: lat + dLat, east: lon + dLon };
      for (const k of tilesFor(tile)) expect(gen.has(k)).toBe(true);
    }
  });

  it('tileBBox round-trips: a point lies in its own z14 tile', () => {
    for (const [lon, lat] of [[80.178, 28.964], [80.3, 28.99], [80.07, 29.12], [80.55, 28.56]] as LngLat[]) {
      const b = tileBBox(tileX(lon), tileY(lat));
      expect(lon).toBeGreaterThanOrEqual(b.west);
      expect(lon).toBeLessThan(b.east);
      expect(lat).toBeGreaterThanOrEqual(b.south);
      expect(lat).toBeLessThan(b.north);
    }
  });
});

// Synthetic z14 tile set over DISTRICT_TILE: real addressing + gzip
// uint16le decimetres, with a built block (6 m) in each tile's middle.
function syntheticZ14(bbox: typeof DISTRICT_TILE, dropKey?: string) {
  const tiles: Record<string, [number, number]> = {};
  const files = new Map<string, Buffer>();
  for (const k of tilesFor(bbox)) {
    if (k === dropKey) continue;
    const [x, y] = k.split('-').map(Number);
    const tb = tileBBox(x, y);
    const { width: wm, depth: dm } = bboxSizeMeters(tb);
    const width = Math.ceil(wm / 2), depth = Math.ceil(dm / 2);
    const data = new Uint16Array(width * depth);
    for (let j = Math.floor(depth * 0.4); j < Math.floor(depth * 0.6); j++) {
      for (let i = Math.floor(width * 0.4); i < Math.floor(width * 0.6); i++) data[j * width + i] = 60;
    }
    tiles[k] = [width, depth];
    files.set(k, gzipSync(Buffer.from(data.buffer)));
  }
  const index = {
    z: 14,
    cell: 2,
    encoding: 'uint16le-decimetres+gzip',
    source: 'Google Open Buildings 2.5D Temporal (2023), CC BY 4.0',
    tiles,
    empty: [] as string[],
  };
  return { index, files };
}

describe('GAP FILL R3 — loader tiled route for district tiles', () => {
  afterEach(() => vi.unstubAllGlobals());

  const serve = (z14: ReturnType<typeof syntheticZ14> | null) => async (u: string) => {
    const url = String(u);
    if (url.includes('z14/index.json')) {
      return z14 ? { ok: true, json: async () => z14.index } : { ok: false, status: 404 };
    }
    const gz = url.match(/z14\/(\d+-\d+)\.bin\.gz$/);
    if (gz && z14?.files.has(gz[1])) {
      const buf = z14.files.get(gz[1])!;
      return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    }
    // Static grids + manifest from disk (the fast path).
    const name = url.split('/').pop()!;
    try {
      const buf = readFileSync(`public/heights/${name}`);
      return {
        ok: true,
        json: async () => JSON.parse(buf.toString('utf8')),
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      };
    } catch {
      return { ok: false, status: 404 };
    }
  };

  it('assembles a grid from z14 tiles for a tile outside every static grid', async () => {
    vi.stubGlobal('fetch', serve(syntheticZ14(DISTRICT_TILE)));
    const grid = await loadHeightGrid(DISTRICT_TILE, { staticBase: 'http://r3-tiled/heights/' });
    expect(grid).not.toBeNull();
    expect(grid!.meta.bbox).toEqual(DISTRICT_TILE);
    expect(grid!.meta.cell).toBe(2);
    expect(grid!.meta.source).toContain('Google Open Buildings 2.5D Temporal (2023)');
    expect(grid!.data.some((v) => v === 60)).toBe(true);
  });

  it('returns null when a needed z14 tile is unknown (gap → another source tries)', async () => {
    const keys = tilesFor(DISTRICT_TILE);
    vi.stubGlobal('fetch', serve(syntheticZ14(DISTRICT_TILE, keys[0])));
    const grid = await loadHeightGrid(DISTRICT_TILE, { staticBase: 'http://r3-gap/heights/' });
    expect(grid).toBeNull();
  });

  it('keeps the static fast path: centre tile still uses the centre grid', async () => {
    vi.stubGlobal('fetch', serve(syntheticZ14(DISTRICT_TILE)));
    const grid = await loadHeightGrid(CENTRE_BBOX, { staticBase: 'http://r3-static/heights/' });
    expect(grid?.meta.bbox).toEqual(CENTRE_BBOX);
    // And a fringe tile still uses the fringe static grid, not z14.
    const neTile = { south: 28.9764, west: 80.1929, north: 28.9836, east: 80.2011 };
    const fringe = await loadHeightGrid(neTile, { staticBase: 'http://r3-static/heights/' });
    expect(fringe?.meta.bbox).toEqual(FRINGE_BBOX);
  });
});

describe('GAP FILL R3 — synthesis on district tiles keeps the no-duplicate rule', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('synthesizes from the tiled grid without duplicating an existing footprint', async () => {
    const z14 = syntheticZ14(DISTRICT_TILE);
    vi.stubGlobal('fetch', async (u: string) => {
      const url = String(u);
      if (url.includes('z14/index.json')) return { ok: true, json: async () => z14.index };
      const gz = url.match(/z14\/(\d+-\d+)\.bin\.gz$/);
      if (gz && z14.files.has(gz[1])) {
        const buf = z14.files.get(gz[1])!;
        return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
      }
      const name = url.split('/').pop()!;
      try {
        const buf = readFileSync(`public/heights/${name}`);
        return {
          ok: true,
          json: async () => JSON.parse(buf.toString('utf8')),
          arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        };
      } catch {
        return { ok: false, status: 404 };
      }
    });
    const grid = await loadHeightGrid(DISTRICT_TILE, { staticBase: 'http://r3-synth/heights/' });
    expect(grid).not.toBeNull();
    // Locate a real built cell in the assembled grid.
    const proj = new LocalProjection(DISTRICT_TILE);
    const { width: W, depth: D, cell } = grid!.meta;
    let found: LngLat | null = null;
    for (let j = 0; j < D && !found; j++) {
      for (let i = 0; i < W; i++) {
        if (!grid!.data[j * W + i]) continue;
        found = proj.unproject((i + 0.5) * cell - (W * cell) / 2, (j + 0.5) * cell - (D * cell) / 2);
        break;
      }
    }
    expect(found).not.toBeNull();
    const [cx, cz] = proj.project(found!);
    const existing: Building = {
      id: 'osm/existing-district',
      polygon: [[
        proj.unproject(cx - 10, cz - 10),
        proj.unproject(cx + 10, cz - 10),
        proj.unproject(cx + 10, cz + 10),
        proj.unproject(cx - 10, cz + 10),
      ]],
      height: 6,
      minHeight: 0,
      kind: 'house',
      roof: 'flat',
      heightSource: 'heuristic',
      footprintSource: 'osm',
    };
    const data: CityData = {
      bbox: DISTRICT_TILE, buildings: [existing], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
    };
    const res = synthesizeFromGrid(data, grid!);
    expect(res.added).toBeGreaterThan(0);
    const synth = data.buildings.filter((b) => b.id.startsWith('gob/'));
    expect(synth.length).toBeGreaterThan(0);
    const ring = existing.polygon[0].map((p) => proj.project(p));
    for (const b of synth) {
      const pts = b.polygon[0].map((p) => proj.project(p));
      const bx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const bz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      expect(pointInRing(bx, bz, ring)).toBe(false);
      expect(b.height).toBeGreaterThanOrEqual(2.5);
    }
  });
});

describe('GAP FILL R3 — default-class plot canopy works district-wide', () => {
  // District tiles derive no MAH zones, so R1's plot canopy uses the
  // 'default' class (p=0.45, 1–2 trees). Synthesized farmsteads are
  // house-like footprints, so they must receive garden canopy there too.
  const proj = new LocalProjection(DISTRICT_TILE);
  const mkHouse = (id: string, cx: number, cz: number): Building => ({
    id,
    polygon: [[
      proj.unproject(cx - 5, cz - 4),
      proj.unproject(cx + 5, cz - 4),
      proj.unproject(cx + 5, cz + 4),
      proj.unproject(cx - 5, cz + 4),
    ]],
    height: 6,
    minHeight: 0,
    kind: 'house',
    roof: 'flat',
    heightSource: 'gob',
    footprintSource: 'gob',
  });

  it('plants garden trees around district houses with no MAH zone derived', () => {
    const houses: Building[] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) houses.push(mkHouse(`gob/d-${i}-${j}`, -300 + i * 120, -180 + j * 120));
    const data: CityData = {
      bbox: DISTRICT_TILE, buildings: houses, roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
    };
    const { treeCount } = buildLandscape(data, proj, [], new SpatialGrid<XZ[]>(25), []);
    expect(treeCount).toBeGreaterThan(5);
    expect(treeCount).toBeLessThanOrEqual(MAX_PLOT_CANOPY);
  });
});
