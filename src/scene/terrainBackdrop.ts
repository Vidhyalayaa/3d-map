import * as THREE from 'three';
import type { TerrainGrid } from '../data/terrain';
import { LocalProjection } from '../geo/projection';

/**
 * Distant ground from the real Copernicus DEM, drawn under and around the city.
 *
 * The playable area keeps its flat ground: the terrain offset is forced to
 * `FLAT_Y` inside `inner` metres of the spawn and blends to the true elevation
 * (relative to the spawn) by `outer`, so roads, buildings and collisions never
 * meet a slope. Beyond that the district's real hills and mountains show.
 */
export const FLAT_Y = -1.5;

/** Vertical offset of the terrain at `distM` from the spawn. Pure, unit-tested. */
export function terrainOffset(elevM: number, distM: number, spawnElevM: number, inner = 500, outer = 1600): number {
  const t = Math.max(0, Math.min(1, (distM - inner) / (outer - inner)));
  return FLAT_Y + (elevM - spawnElevM - FLAT_Y) * t;
}

/** Elevation tint ramp: plains green, foothills, then bare rock. */
const RAMP: [number, [number, number, number]][] = [
  [150, [0.36, 0.47, 0.24]],
  [400, [0.31, 0.42, 0.22]],
  [800, [0.42, 0.38, 0.24]],
  [1200, [0.47, 0.45, 0.40]],
  [1600, [0.76, 0.75, 0.71]],
];

export function terrainColor(elevM: number, out = new THREE.Color()): THREE.Color {
  if (elevM <= RAMP[0][0]) return out.setRGB(...RAMP[0][1]);
  for (let i = 1; i < RAMP.length; i++) {
    const [e0, c0] = RAMP[i - 1];
    const [e1, c1] = RAMP[i];
    if (elevM <= e1) {
      const t = (elevM - e0) / (e1 - e0);
      return out.setRGB(c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t);
    }
  }
  return out.setRGB(...RAMP[RAMP.length - 1][1]);
}

export interface TerrainBackdropOptions {
  /** Skip every n-th DEM cell (default 4 → 240 m spacing at a 60 m grid). */
  stride?: number;
  inner?: number;
  outer?: number;
  /** District test in lon/lat: ground outside the boundary is not drawn. */
  contains?: (lon: number, lat: number) => boolean;
}

export function buildTerrainBackdrop(
  grid: TerrainGrid,
  cityProj: LocalProjection,
  spawnLngLat: [number, number],
  opts: TerrainBackdropOptions = {},
): THREE.Mesh {
  const stride = Math.max(1, Math.floor(opts.stride ?? 4));
  const inner = opts.inner ?? 500;
  const outer = opts.outer ?? 1600;
  const { cell, width, depth } = grid.meta;
  const demProj = new LocalProjection(grid.meta.bbox);
  const [sx, sz] = cityProj.project(spawnLngLat);
  const spawnElev = grid.elevationAt(sx, sz) ?? grid.elevationAt(0, 0) ?? 0;

  const cols = Math.floor((width - 1) / stride) + 1;
  const rows = Math.floor((depth - 1) / stride) + 1;
  const pos = new Float32Array(cols * rows * 3);
  const col = new Float32Array(cols * rows * 3);
  const valid = new Uint8Array(cols * rows);
  const c = new THREE.Color();

  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const i = Math.min(width - 1, k * stride);
      const j = Math.min(depth - 1, r * stride);
      const raw = grid.data[j * width + i];
      const v = r * cols + k;
      if (raw === 0) continue;
      const elev = raw / 10;
      const [lon, lat] = demProj.unproject((i + 0.5) * cell - (width * cell) / 2, (j + 0.5) * cell - (depth * cell) / 2);
      if (opts.contains && !opts.contains(lon, lat)) continue;
      const [x, z] = cityProj.project([lon, lat]);
      const dist = Math.hypot(x - sx, z - sz);
      pos[v * 3] = x;
      pos[v * 3 + 1] = terrainOffset(elev, dist, spawnElev, inner, outer);
      pos[v * 3 + 2] = z;
      terrainColor(elev, c);
      col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
      valid[v] = 1;
    }
  }

  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let k = 0; k < cols - 1; k++) {
      const a = r * cols + k, b = a + 1, d = a + cols, e = d + 1;
      if (valid[a] && valid[b] && valid[d]) idx.push(a, d, b);
      if (valid[b] && valid[d] && valid[e]) idx.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'terrain-backdrop';
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return mesh;
}
