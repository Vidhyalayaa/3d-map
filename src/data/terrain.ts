import type { BBox } from './types';

/**
 * Ground-elevation raster (Copernicus GLO-30 DEM) on the local projection of its bbox.
 * uint16 decimetres above sea level, row-major with row 0 at the north edge; 0 = no data.
 * Produced by tools/terrain-tiles.mjs and served from public/terrain/.
 */
export interface TerrainTileMeta {
  id: string;
  name: string;
  bbox: BBox;
  cell: number;
  width: number;
  depth: number;
  minM: number;
  maxM: number;
  source?: string;
}

export class TerrainGrid {
  constructor(readonly meta: TerrainTileMeta, readonly data: Uint16Array) {
    if (data.length !== meta.width * meta.depth) {
      throw new RangeError(`Terrain raster ${meta.id}: ${data.length} samples for ${meta.width}x${meta.depth}`);
    }
  }

  /** Metres at a cell, or null when the cell has no data. */
  private at(i: number, j: number): number | null {
    if (i < 0 || j < 0 || i >= this.meta.width || j >= this.meta.depth) return null;
    const v = this.data[j * this.meta.width + i];
    return v > 0 ? v / 10 : null;
  }

  covers(b: BBox): boolean {
    const g = this.meta.bbox;
    return b.west < g.east && b.east > g.west && b.south < g.north && b.north > g.south;
  }

  /**
   * Bilinear elevation in metres at local x/z, or null outside the grid / over no data.
   * Cell (i, j) is centred at ((i + .5)·cell − width·cell/2, (j + .5)·cell − depth·cell/2).
   */
  elevationAt(x: number, z: number): number | null {
    const { cell, width, depth } = this.meta;
    const fx = (x + (width * cell) / 2) / cell - 0.5;
    const fz = (z + (depth * cell) / 2) / cell - 0.5;
    if (fx < -0.5 || fz < -0.5 || fx > width - 0.5 || fz > depth - 0.5) return null;
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(fx)));
    const z0 = Math.max(0, Math.min(depth - 1, Math.floor(fz)));
    const x1 = Math.min(width - 1, x0 + 1);
    const z1 = Math.min(depth - 1, z0 + 1);
    const tx = Math.min(1, Math.max(0, fx - x0));
    const tz = Math.min(1, Math.max(0, fz - z0));
    const corners: [number | null, number][] = [
      [this.at(x0, z0), (1 - tx) * (1 - tz)],
      [this.at(x1, z0), tx * (1 - tz)],
      [this.at(x0, z1), (1 - tx) * tz],
      [this.at(x1, z1), tx * tz],
    ];
    let sum = 0, weight = 0;
    for (const [v, w] of corners) if (v != null) { sum += v * w; weight += w; }
    return weight > 0 ? sum / weight : null;
  }
}

/**
 * Fetch one terrain tile (index.json + <id>.bin, uint16 decimetres) from a
 * static folder. Resolves null when the tile is absent, so a missing terrain
 * pack never blocks the world.
 */
export async function loadTerrainGrid(base: string, id: string, signal?: AbortSignal): Promise<TerrainGrid | null> {
  const indexRes = await fetch(new URL('index.json', base), { signal });
  if (!indexRes.ok) return null;
  const index = (await indexRes.json()) as TerrainTileMeta[];
  const meta = index.find((t) => t.id === id);
  if (!meta) return null;
  const binRes = await fetch(new URL(`${id}.bin`, base), { signal });
  if (!binRes.ok) return null;
  return new TerrainGrid(meta, new Uint16Array(await binRes.arrayBuffer()));
}
