import { describe, expect, it } from 'vitest';
import { TerrainGrid, type TerrainTileMeta } from '../src/data/terrain';
import { FLAT_Y, terrainColor, terrainOffset } from '../src/scene/terrainBackdrop';

const meta = (over: Partial<TerrainTileMeta> = {}): TerrainTileMeta => ({
  id: 'test', name: 'Test terrain',
  bbox: { south: 28.9, west: 80.1, north: 29.0, east: 80.2 },
  cell: 10, width: 3, depth: 3, minM: 100, maxM: 300, ...over,
});

// Row-major, row 0 = north. Cell (i, j) centre: x = (i + .5)·10 − 15, z = (j + .5)·10 − 15.
const raster = () => Uint16Array.from([
  1000, 1100, 1200, // j=0 (north)
  2000, 2100, 2200, // j=1
  3000, 3100, 0,    // j=2 (south), last cell no data
]);

describe('TerrainGrid', () => {
  it('rejects a raster whose size does not match the metadata', () => {
    expect(() => new TerrainGrid(meta(), new Uint16Array(4))).toThrow(RangeError);
  });

  it('samples exact cell centres in metres', () => {
    const g = new TerrainGrid(meta(), raster());
    expect(g.elevationAt(-10, -10)).toBe(100);
    expect(g.elevationAt(0, 0)).toBeCloseTo(210);
    expect(g.elevationAt(10, 10)).toBeNull(); // no-data cell
  });

  it('interpolates bilinearly between cell centres', () => {
    const g = new TerrainGrid(meta(), raster());
    expect(g.elevationAt(-5, -10)).toBeCloseTo(105); // halfway 100 ↔ 110
    expect(g.elevationAt(-10, -5)).toBeCloseTo(150); // halfway 100 ↔ 200
    expect(g.elevationAt(-5, -5)).toBeCloseTo(155);  // centre of the four cells
  });

  it('returns null outside the grid', () => {
    const g = new TerrainGrid(meta(), raster());
    expect(g.elevationAt(100, 0)).toBeNull();
    expect(g.elevationAt(0, -100)).toBeNull();
  });

  it('skips no-data corners when interpolating', () => {
    const g = new TerrainGrid(meta(), raster());
    const v = g.elevationAt(9.9, 9.9); // near the no-data cell, weighted by the others
    expect(v).not.toBeNull();
    expect(v!).toBeGreaterThan(260);
    expect(v!).toBeLessThan(270);
  });

  it('reports bbox overlap', () => {
    const g = new TerrainGrid(meta(), raster());
    expect(g.covers({ south: 28.95, west: 80.15, north: 28.96, east: 80.16 })).toBe(true);
    expect(g.covers({ south: 27, west: 80.15, north: 27.1, east: 80.16 })).toBe(false);
  });
});

describe('terrain backdrop offset', () => {
  it('stays flat inside the playable radius and reaches true relief after the blend', () => {
    expect(terrainOffset(220, 0, 220)).toBe(FLAT_Y);
    expect(terrainOffset(220, 500, 220)).toBe(FLAT_Y);
    expect(terrainOffset(800, 1600, 220)).toBeCloseTo(580); // elev − spawn at full weight
    expect(terrainOffset(800, 5000, 220)).toBeCloseTo(580);
  });

  it('blends monotonically between the radii', () => {
    const mid = terrainOffset(800, 1050, 220);
    expect(mid).toBeGreaterThan(FLAT_Y);
    expect(mid).toBeLessThan(580);
  });

  it('clamps the tint ramp at both ends', () => {
    expect(terrainColor(0).getHexString()).toBe(terrainColor(150).getHexString());
    expect(terrainColor(9000).getHexString()).toBe(terrainColor(1600).getHexString());
  });
});
