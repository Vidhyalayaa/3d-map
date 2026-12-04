import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection, pointInRing } from '../src/geo/projection';
import type { AreaFeature, Building, CityData, LngLat, Road, RoadClass } from '../src/data/types';
import type { XZ } from '../src/scene/geometry';
import {
  buildLandscape,
  MAX_CORRIDOR_TREES,
  MAX_FOREST_TOPUP,
  MAX_PLOT_CANOPY,
  plotCanopyParams,
} from '../src/scene/landscape';
import { SpatialGrid } from '../src/scene/spatial';
import { westernFrontageAnchors, westernFrontageZone } from '../src/scene/westernFrontage';
import { HeightGrid, type HeightGridMeta } from '../src/data/heights';
import { synthesizeFromGrid } from '../src/data/synth';

// GAP FILL ROUND 1 — trees (plot canopy / forest top-up / Gobralya
// corridor) + building-synthesis coverage (wide GOB height grid).
// Densities from GAP-ANALYSIS-IMAGERY-SIDE (satellite canopy cover);
// placements parametric (hash-scattered in real plots/polygons).

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

let seq = 0;
const mkCity = (partial: Partial<CityData> = {}): CityData => ({
  bbox,
  buildings: [],
  roads: [],
  rails: [],
  areas: [],
  waterways: [],
  trees: [],
  pois: [],
  source: 'test',
  ...partial,
});
const mkArea = (ring: XZ[], kind: AreaFeature['kind']): AreaFeature => ({
  id: `test/area/${seq++}`,
  polygon: [ring.map(([x, z]) => proj.unproject(x, z))],
  kind,
});
const mkHouse = (id: string, cx: number, cz: number, w = 10, d = 8, height = 6): Building => ({
  id,
  polygon: [[
    proj.unproject(cx - w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz + d / 2),
    proj.unproject(cx - w / 2, cz + d / 2),
  ]],
  height,
  minHeight: 0,
  kind: 'house',
  roof: 'flat',
  heightSource: 'heuristic',
  footprintSource: 'demo',
});
const build = (data: CityData) => buildLandscape(data, proj, [], new SpatialGrid<XZ[]>(25), []);
const crownPositions = (group: THREE.Group): XZ[] => {
  let crowns: THREE.InstancedMesh | undefined;
  group.traverse((o) => { if (o.name === 'crowns') crowns = o as THREE.InstancedMesh; });
  if (!crowns) return [];
  const out: XZ[] = [];
  const m = new THREE.Matrix4();
  for (let i = 0; i < crowns.count; i++) {
    crowns.getMatrixAt(i, m);
    out.push([m.elements[12], m.elements[14]]);
  }
  return out;
};

describe('GAP FILL R1 — plot canopy parameters (imagery densities)', () => {
  it('orders densities west > south > frontage > default > bazaar', () => {
    const w = plotCanopyParams('west'), s = plotCanopyParams('south'), f = plotCanopyParams('frontage');
    const d = plotCanopyParams('default'), b = plotCanopyParams('bazaar');
    expect(w.p).toBeGreaterThan(s.p);
    expect(s.p).toBeGreaterThan(f.p);
    expect(f.p).toBeGreaterThan(d.p);
    expect(d.p).toBeGreaterThan(b.p);
    expect(w.max).toBeGreaterThanOrEqual(s.max);
    expect(b.max).toBe(1);
    for (const p of [w, s, f, d, b]) {
      expect(p.p).toBeGreaterThan(0);
      expect(p.p).toBeLessThanOrEqual(1);
      expect(p.min).toBeGreaterThanOrEqual(1);
      expect(p.max).toBeGreaterThanOrEqual(p.min);
    }
  });
});

describe('GAP FILL R1 — residential plot canopy', () => {
  const houses: Building[] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) houses.push(mkHouse(`h/${i}-${j}`, -350 + i * 100, -200 + j * 100));

  it('plants garden trees around houses where data has none', () => {
    const { treeCount } = build(mkCity({ buildings: houses }));
    expect(treeCount).toBeGreaterThan(10);
    expect(treeCount).toBeLessThanOrEqual(MAX_PLOT_CANOPY);
  });

  it('is deterministic: two builds give identical crown matrices', () => {
    const a = crownPositions(build(mkCity({ buildings: houses })).group);
    const b = crownPositions(build(mkCity({ buildings: houses })).group);
    expect(a.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });

  it('never plants inside a house footprint', () => {
    const positions = crownPositions(build(mkCity({ buildings: houses })).group);
    expect(positions.length).toBeGreaterThan(0);
    for (const [x, z] of positions) {
      for (const h of houses) {
        const ring = h.polygon[0].map((p) => proj.project(p));
        expect(pointInRing(x, z, ring)).toBe(false);
      }
    }
  });

  it('respects the cap with many houses', () => {
    const many: Building[] = [];
    for (let i = 0; i < 50; i++) for (let j = 0; j < 40; j++) many.push(mkHouse(`m/${i}-${j}`, -490 + i * 20, -390 + j * 20, 8, 7));
    const { treeCount } = build(mkCity({ buildings: many }));
    expect(treeCount).toBeGreaterThan(300);
    expect(treeCount).toBeLessThanOrEqual(MAX_PLOT_CANOPY);
  });

  it('skips industrial archetypes and tall buildings', () => {
    const ind = mkHouse('x/ind', 0, 0, 40, 20);
    ind.archetype = 'industrial';
    const tall = mkHouse('x/tall', 200, 0, 12, 10, 30);
    const { treeCount } = build(mkCity({ buildings: [ind, tall] }));
    expect(treeCount).toBe(0);
  });
});

describe('GAP FILL R1 — forest canopy top-up', () => {
  const ring: XZ[] = [[-150, -150], [150, -150], [150, 150], [-150, 150]];

  it('pushes forest canopy beyond the Round 3 caps, within the new combined cap', () => {
    const forest = build(mkCity({ areas: [mkArea(ring, 'forest')] }));
    // Round 3 alone capped one ring at 400 (base) + 500 (infill) = 900;
    // the top-up (≤600/ring) must take the same ring past that.
    expect(forest.treeCount).toBeGreaterThan(900);
    expect(forest.treeCount).toBeLessThanOrEqual(400 + 500 + 600);
    expect(MAX_FOREST_TOPUP).toBe(1200);
  });

  it('does not top up park landuse', () => {
    const park = build(mkCity({ areas: [mkArea(ring, 'park')] }));
    expect(park.treeCount).toBeLessThanOrEqual(400);
  });
});

describe('GAP FILL R1 — Gobralya-18 corridor canopy', () => {
  // Minimal MAH-014 scene (pattern from westernFrontage.test.ts):
  // Sadak ५ west boundary, Airport Rd north, unnamed diagonal,
  // ditch waterway. No buildings/trees, no RoadPaths → road rows
  // and plot canopy plant nothing; stream trees are identical in
  // both builds, so the difference is the corridor pass alone.
  const vbbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
  const vproj = new LocalProjection(vbbox);
  const ll = (x: number, z: number): LngLat => vproj.unproject(x, z);
  const vroad = (id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 5): Road => ({
    id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 1, name, oneway: false, layer: 0, bridge: false, tunnel: false,
  });
  const vcity = (withDiagonal: boolean): CityData => ({
    bbox: vbbox,
    buildings: [],
    roads: [
      vroad('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
      vroad('r/airport', [[-600, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
      vroad('r/eye', [[-400, 100], [500, 100]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
      ...(withDiagonal ? [
        vroad('r/g1', [[-400, -300], [-250, -100]], 'residential'),
        vroad('r/g2', [[-250, -100], [-100, 100]], 'residential'),
        vroad('r/g3', [[-100, 100], [0, 300]], 'residential'),
      ] : []),
      vroad('r/j-ns1', [[-50, -280], [-50, 380]], 'residential'),
      vroad('r/j-ns2', [[-120, -280], [-120, 380]], 'residential'),
      vroad('r/j-ew1', [[-300, 0], [0, 0]], 'residential'),
    ],
    rails: [],
    areas: [],
    waterways: [{ id: 'w/ditch', line: [ll(-280, -300), ll(-100, 100), ll(-60, 300)], width: 3 }],
    trees: [],
    pois: [],
    source: 'test',
  });
  const vbuild = (data: CityData) => buildLandscape(data, vproj, [], new SpatialGrid<XZ[]>(25), []);

  it('derives the Gobralya zone in the fixture (precondition)', () => {
    const zone = westernFrontageZone(vcity(true), vproj, westernFrontageAnchors(vcity(true), vproj));
    expect(zone?.gobralya).toBeTruthy();
    expect(zone!.gobralya!.lines.length).toBeGreaterThan(0);
  });

  it('plants a dense tree-line along the diagonal, within cap', () => {
    const withDiag = vbuild(vcity(true)).treeCount;
    const without = vbuild(vcity(false)).treeCount;
    expect(withDiag - without).toBeGreaterThan(20);
    expect(withDiag - without).toBeLessThanOrEqual(MAX_CORRIDOR_TREES);
  });
});

describe('GAP FILL R1 — wide height grid bundle', () => {
  const meta: HeightGridMeta = JSON.parse(readFileSync('public/heights/bhimdatta-wide.json', 'utf8'));
  const bytes = readFileSync('public/heights/bhimdatta-wide.bin');

  it('covers the 9-tile town extent at 2 m cells', () => {
    expect(meta.bbox).toEqual({ south: 28.9532, west: 80.1657, north: 28.9748, east: 80.1903 });
    expect(meta.cell).toBe(2);
    expect(meta.source).toContain('Google Open Buildings 2.5D Temporal (2023)');
    expect(bytes.byteLength).toBe(meta.width * meta.depth * 2);
  });

  it('has real built cells across the wider extent (not just the centre)', () => {
    const data = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
    let filled = 0;
    for (const v of data) if (v > 0) filled++;
    expect(filled).toBeGreaterThan(100_000);
    // West third of the grid (Janaki Tol / Gobralya fringe) has buildings too.
    let west = 0;
    const w3 = Math.floor(meta.width / 3);
    for (let j = 0; j < meta.depth; j++) for (let i = 0; i < w3; i++) if (data[j * meta.width + i] > 0) west++;
    expect(west).toBeGreaterThan(5_000);
  });

  it('is registered in the heights manifest next to the centre grid', () => {
    const manifest = JSON.parse(readFileSync('public/heights/index.json', 'utf8'));
    expect(manifest).toContainEqual({ id: 'bhimdatta-wide', name: 'Bhimdatta (Mahendranagar) town extent, Kanchanpur', bbox: meta.bbox });
    expect(manifest.map((m: { id: string }) => m.id)).toContain('bhimdatta');
  });
});

describe('GAP FILL R1 — synthesis fills gaps without duplicating footprints', () => {
  // 200×200 m grid @ 2 m. Blob A (uncovered) must become buildings;
  // blob B is covered by an existing OSM footprint → no duplicates.
  const gbbox = { south: 28.96, west: 80.17, north: 28.9618, east: 80.172 };
  const gproj = new LocalProjection(gbbox);
  const W = 100, D = 100, CELL = 2;
  const cells = new Uint16Array(W * D);
  const fill = (i0: number, i1: number, j0: number, j1: number, dm: number) => {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * W + i] = dm;
  };
  fill(10, 25, 10, 25, 60); // blob A: 32×32 m, 6 m tall
  fill(60, 80, 60, 80, 80); // blob B: 42×42 m, 8 m tall
  const grid = new HeightGrid({ bbox: gbbox, cell: CELL, width: W, depth: D, source: 'test' }, cells);
  const cellCentre = (i: number, j: number): XZ => [(i + 0.5) * CELL - (W * CELL) / 2, (j + 0.5) * CELL - (D * CELL) / 2];
  const [bx, bz] = cellCentre(70, 70);
  const existing: Building = {
    id: 'osm/existing',
    polygon: [[
      gproj.unproject(bx - 12, bz - 12),
      gproj.unproject(bx + 12, bz - 12),
      gproj.unproject(bx + 12, bz + 12),
      gproj.unproject(bx - 12, bz + 12),
    ]],
    height: 8,
    minHeight: 0,
    kind: 'house',
    roof: 'flat',
    heightSource: 'heuristic',
    footprintSource: 'osm',
  };
  const data: CityData = {
    bbox: gbbox, buildings: [existing], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
  };

  it('adds buildings on uncovered built cells only', () => {
    const res = synthesizeFromGrid(data, grid);
    expect(res.added).toBeGreaterThan(0);
    const synth = data.buildings.filter((b) => b.id.startsWith('gob/'));
    expect(synth.length).toBeGreaterThan(0);
    // The existing OSM building is kept, unsplit.
    expect(data.buildings.some((b) => b.id === 'osm/existing')).toBe(true);
    // No synthesized building centroid inside the existing footprint.
    const ring = existing.polygon[0].map((p) => gproj.project(p));
    for (const b of synth) {
      const pts = b.polygon[0].map((p) => gproj.project(p));
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      expect(pointInRing(cx, cz, ring)).toBe(false);
    }
    // Synthesized heights come from the raster (6 m blob A).
    for (const b of synth) expect(b.height).toBeGreaterThanOrEqual(2.5);
  });
});
