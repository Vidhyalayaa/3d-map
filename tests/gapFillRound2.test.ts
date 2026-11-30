import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalProjection, pointInRing } from '../src/geo/projection';
import { toUtm } from '../src/geo/utm';
import type { Building, CityData, LngLat } from '../src/data/types';
import { HeightGrid, loadHeightGrid, type HeightGridMeta } from '../src/data/heights';
import { synthesizeFromGrid } from '../src/data/synth';
import { buildLandscape, MAX_PLOT_CANOPY } from '../src/scene/landscape';
import { SpatialGrid } from '../src/scene/spatial';
import type { XZ } from '../src/scene/geometry';

// GAP FILL ROUND 2 — wider GOB height-grid coverage (bhimdatta-fringe,
// ~5×5 km) so building synthesis fills footprints OSM/Overture miss in
// the fringe: Kiran/Harit Tol west, Salghadi village edge east, NH01
// strip north, FWU south. The single Bhimdatta GOB tile ends at the old
// wide grid's N/E edges, so the three neighbouring tiles (N/E/NE) were
// added to the tooling index (tools/data/gob-npl-kanchanpur-2023-*).
// Synthesis comes from the real 2023 height raster — nothing invented;
// post-2023 construction is absent (recorded limit).

const FRINGE_BBOX = { south: 28.944, west: 80.155, north: 28.986, east: 80.205 };
const WIDE_BBOX = { south: 28.9532, west: 80.1657, north: 28.9748, east: 80.1903 };
const CENTRE_BBOX = { south: 28.9604, west: 80.1739, north: 28.9676, east: 80.1821 };

const fringeMeta: HeightGridMeta = JSON.parse(readFileSync('public/heights/bhimdatta-fringe.json', 'utf8'));
const fringeBytes = readFileSync('public/heights/bhimdatta-fringe.bin');
const fringeData = new Uint16Array(fringeBytes.buffer, fringeBytes.byteOffset, fringeBytes.byteLength / 2);
const fringeGrid = new HeightGrid(fringeMeta, fringeData);
const fringeProj = new LocalProjection(FRINGE_BBOX);
const cellLonLat = (i: number, j: number): LngLat => {
  const x = (i + 0.5) * fringeMeta.cell - (fringeMeta.width * fringeMeta.cell) / 2;
  const z = (j + 0.5) * fringeMeta.cell - (fringeMeta.depth * fringeMeta.cell) / 2;
  return fringeProj.unproject(x, z);
};

describe('GAP FILL R2 — fringe height grid bundle', () => {
  it('covers the ~5×5 km fringe extent at 2 m cells, within the bundle budget', () => {
    expect(fringeMeta.bbox).toEqual(FRINGE_BBOX);
    expect(fringeMeta.cell).toBe(2);
    expect(fringeMeta.source).toContain('Google Open Buildings 2.5D Temporal (2023)');
    expect(fringeBytes.byteLength).toBe(fringeMeta.width * fringeMeta.depth * 2);
    expect(fringeBytes.byteLength).toBeLessThan(15 * 1024 * 1024);
    // Task targets: west to Kiran/Harit Tol, east past Salghadi village
    // edge, north past NH01, south past FWU.
    expect(fringeMeta.bbox.west).toBeLessThanOrEqual(80.165);
    expect(fringeMeta.bbox.east).toBeGreaterThanOrEqual(80.195);
    expect(fringeMeta.bbox.north).toBeGreaterThanOrEqual(28.978);
    expect(fringeMeta.bbox.south).toBeLessThanOrEqual(28.95);
    const kx = 111320 * Math.cos((28.965 * Math.PI) / 180);
    const wM = (FRINGE_BBOX.east - FRINGE_BBOX.west) * kx;
    const dM = (FRINGE_BBOX.north - FRINGE_BBOX.south) * 110574;
    expect(wM).toBeGreaterThan(4500);
    expect(wM).toBeLessThan(5200);
    expect(dM).toBeGreaterThan(4500);
    expect(dM).toBeLessThan(5200);
  });

  it('has real built cells in every newly covered band outside the old wide extent', () => {
    const { width: W, depth: D } = fringeMeta;
    let total = 0, west = 0, east = 0, north = 0, south = 0, ne = 0;
    for (let j = 0; j < D; j++) {
      for (let i = 0; i < W; i++) {
        if (!fringeData[j * W + i]) continue;
        total++;
        const [lon, lat] = cellLonLat(i, j);
        if (lon < WIDE_BBOX.west) west++;
        if (lon > WIDE_BBOX.east) east++;
        if (lat > WIDE_BBOX.north) north++;
        if (lat < WIDE_BBOX.south) south++;
        if (lon > WIDE_BBOX.east && lat > WIDE_BBOX.north) ne++;
      }
    }
    expect(total).toBeGreaterThan(300_000);
    expect(west).toBeGreaterThan(10_000); // Kiran/Harit Tol farmsteads
    expect(east).toBeGreaterThan(10_000); // Salghadi village + east fabric
    expect(north).toBeGreaterThan(10_000); // NH01 strip
    expect(south).toBeGreaterThan(10_000); // FWU south
    expect(ne).toBeGreaterThan(5_000); // only reachable via the NE neighbour tile
  });

  it('is registered in the manifest after the centre/wide grids (smaller grids win ties)', () => {
    const manifest = JSON.parse(readFileSync('public/heights/index.json', 'utf8'));
    expect(manifest).toContainEqual({
      id: 'bhimdatta-fringe',
      name: 'Bhimdatta (Mahendranagar) fringe extent, Kanchanpur',
      bbox: FRINGE_BBOX,
    });
    const ids = manifest.map((m: { id: string }) => m.id);
    expect(ids).toContain('bhimdatta');
    expect(ids).toContain('bhimdatta-wide');
    // loadHeightGrid picks max overlap, first on ties: fringe last means
    // centre tiles keep using the small centre/wide grids.
    expect(ids.indexOf('bhimdatta-fringe')).toBeGreaterThan(ids.indexOf('bhimdatta-wide'));
    expect(ids.indexOf('bhimdatta-wide')).toBeGreaterThan(ids.indexOf('bhimdatta'));
  });
});

describe('GAP FILL R2 — GOB tile index extension', () => {
  const centreTiles = JSON.parse(readFileSync('tools/data/gob-npl-bhimdatta-2023-index.json', 'utf8'));
  const neighbourTiles = JSON.parse(readFileSync('tools/data/gob-npl-kanchanpur-2023-index.json', 'utf8'));

  it('keeps the pinned single-tile Bhimdatta index untouched', () => {
    expect(centreTiles).toHaveLength(1);
    expect(centreTiles[0].bbox).toEqual([408576, 3192868, 421076, 3205368]);
  });

  it('adds the N/E/NE neighbour tiles on the same 12.5 km UTM grid', () => {
    expect(neighbourTiles).toHaveLength(3);
    const boxes = neighbourTiles.map((t: { bbox: number[] }) => t.bbox.map(Math.round));
    expect(boxes).toContainEqual([408576, 3205368, 421076, 3217868]); // north
    expect(boxes).toContainEqual([421076, 3192868, 433576, 3205368]); // east
    expect(boxes).toContainEqual([421076, 3205368, 433576, 3217868]); // NE
    for (const t of neighbourTiles) expect(t.epsg).toBe(32644);
  });

  it('the four tiles together cover the fringe grid extent', () => {
    const corners: LngLat[] = [
      [FRINGE_BBOX.west, FRINGE_BBOX.south],
      [FRINGE_BBOX.east, FRINGE_BBOX.south],
      [FRINGE_BBOX.east, FRINGE_BBOX.north],
      [FRINGE_BBOX.west, FRINGE_BBOX.north],
    ];
    const projected = corners.map(([lon, lat]) => toUtm(lon, lat, 44));
    const xs = projected.map(([x]) => x), ys = projected.map(([, y]) => y);
    const all = [...centreTiles, ...neighbourTiles];
    const ux0 = Math.min(...all.map((t: { bbox: number[] }) => t.bbox[0]));
    const uy0 = Math.min(...all.map((t: { bbox: number[] }) => t.bbox[1]));
    const ux1 = Math.max(...all.map((t: { bbox: number[] }) => t.bbox[2]));
    const uy1 = Math.max(...all.map((t: { bbox: number[] }) => t.bbox[3]));
    expect(ux0).toBeLessThan(Math.min(...xs));
    expect(uy0).toBeLessThan(Math.min(...ys));
    expect(ux1).toBeGreaterThan(Math.max(...xs));
    expect(uy1).toBeGreaterThan(Math.max(...ys));
  });
});

describe('GAP FILL R2 — loader picks the smallest sufficient grid', () => {
  const serveFromDisk = (url: string) => {
    const name = url.split('/').pop()!;
    if (name === 'index.json' && url.includes('z14')) return { ok: false, status: 404 };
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

  afterEach(() => vi.unstubAllGlobals());

  it('centre tile → centre grid, wide tile → wide grid, fringe tile → fringe grid', async () => {
    vi.stubGlobal('fetch', async (u: string) => serveFromDisk(String(u)));
    const base = 'http://test/heights/';
    const centre = await loadHeightGrid(CENTRE_BBOX, { staticBase: base });
    expect(centre?.meta.bbox).toEqual(CENTRE_BBOX);
    // Inside the wide grid, outside the centre grid (west block).
    const wideTile = { south: 28.9604, west: 80.1665, north: 28.9676, east: 80.172 };
    const wide = await loadHeightGrid(wideTile, { staticBase: base });
    expect(wide?.meta.bbox).toEqual(WIDE_BBOX);
    // NE quadrant: outside the wide grid entirely.
    const neTile = { south: 28.9764, west: 80.1929, north: 28.9836, east: 80.2011 };
    const fringe = await loadHeightGrid(neTile, { staticBase: base });
    expect(fringe?.meta.bbox).toEqual(FRINGE_BBOX);
    // Far outside every grid → no grid (synthesis off, heights estimated).
    const outside = await loadHeightGrid({ south: 28.9, west: 80.1, north: 28.907, east: 80.108 }, { staticBase: base });
    expect(outside).toBeNull();
  });
});

describe('GAP FILL R2 — synthesis on newly covered tiles keeps the no-duplicate rule', () => {
  it('synthesizes in the NE quadrant without duplicating an existing footprint', () => {
    // Find a real built cell in the NE quadrant (outside the old wide
    // extent, only covered by the new NE GOB tile).
    const { width: W, depth: D } = fringeMeta;
    let found: LngLat | null = null;
    for (let j = 0; j < D && !found; j++) {
      for (let i = 0; i < W; i++) {
        if (!fringeData[j * W + i]) continue;
        const ll = cellLonLat(i, j);
        if (ll[0] > 80.195 && ll[1] > 28.979) { found = ll; break; }
      }
    }
    expect(found).not.toBeNull();
    const [clon, clat] = found!;
    const dLon = 200 / (111320 * Math.cos((clat * Math.PI) / 180));
    const dLat = 200 / 110574;
    const bbox = { south: clat - dLat, west: clon - dLon, north: clat + dLat, east: clon + dLon };
    const proj = new LocalProjection(bbox);
    const [cx, cz] = proj.project(found!);
    const existing: Building = {
      id: 'osm/existing-ne',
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
      bbox, buildings: [existing], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
    };
    const res = synthesizeFromGrid(data, fringeGrid);
    expect(res.added).toBeGreaterThan(0);
    expect(data.buildings.some((b) => b.id === 'osm/existing-ne')).toBe(true);
    const synth = data.buildings.filter((b) => b.id.startsWith('gob/'));
    expect(synth.length).toBeGreaterThan(0);
    const ring = existing.polygon[0].map((p) => proj.project(p));
    let outsideWide = 0;
    for (const b of synth) {
      const pts = b.polygon[0].map((p) => proj.project(p));
      const bx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const bz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      expect(pointInRing(bx, bz, ring)).toBe(false);
      const [lon, lat] = proj.unproject(bx, bz);
      if (lon > WIDE_BBOX.east || lat > WIDE_BBOX.north) outsideWide++;
      expect(b.height).toBeGreaterThanOrEqual(2.5);
    }
    // Synthesis really happens on the newly covered tile, not just inside
    // the old wide extent.
    expect(outsideWide).toBeGreaterThan(0);
  });
});

describe('GAP FILL R2 — default-class plot canopy works in the extended area', () => {
  // Fringe tiles derive no MAH zones, so R1's plot canopy falls back to
  // the 'default' class (p=0.45, 1–2 trees). Synthesized farmsteads are
  // house-like footprints, so they must receive garden canopy there too.
  const bbox = { south: 28.9764, west: 80.1929, north: 28.9836, east: 80.2011 }; // NE quadrant
  const proj = new LocalProjection(bbox);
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

  it('plants garden trees around fringe houses with no MAH zone derived', () => {
    const houses: Building[] = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) houses.push(mkHouse(`gob/ne-${i}-${j}`, -300 + i * 120, -180 + j * 120));
    const data: CityData = {
      bbox, buildings: houses, roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
    };
    const { treeCount } = buildLandscape(data, proj, [], new SpatialGrid<XZ[]>(25), []);
    expect(treeCount).toBeGreaterThan(5);
    expect(treeCount).toBeLessThanOrEqual(MAX_PLOT_CANOPY);
  });
});
