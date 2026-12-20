#!/usr/bin/env node
// Ground terrain tiles from Copernicus GLO-30 DEM (AWS open data, no key needed).
// Resamples 1-arcsec (~30 m) GeoTIFF elevation onto the app's local projection grid
// and writes uint16 little-endian decimetres next to an index.json
// (same layout as public/heights).
//
//   node tools/terrain-tiles.mjs
//   node tools/terrain-tiles.mjs --cell 60 --out public/terrain/kanchanpur \
//        --dem /tmp/dem/*.tif --bbox s,w,n,e
//
// Download the source tiles first (1°x1° COGs, ~40 MB each):
//   https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N28_00_E080_00_DEM/Copernicus_DSM_COG_10_N28_00_E080_00_DEM.tif
//
// Values are metres above sea level in decimetres; 0 means no data.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fromFile } from 'geotiff';
import { LocalProjection } from '../src/geo/projection.ts';

// Kanchanpur district bbox (src/world/kanchanpur.ts WORLD_BBOX).
const DEFAULT_BBOX = { south: 28.5507237, west: 80.0570812, north: 29.1373657, east: 80.5572489 };

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1];

const OUT = args.out ?? 'public/terrain/kanchanpur';
const CELL = Number(args.cell ?? 60);
const ID = args.id ?? 'kanchanpur';
const NAME = args.name ?? 'Kanchanpur terrain (Copernicus GLO-30)';
const demArg = args.dem ?? '/var/folders/yz/frg7klg55kv603g9pb_0r0gr0000gn/T/opencode/dem';
const bbox = args.bbox
  ? (([s, w, n, e]) => ({ south: s, west: w, north: n, east: e }))(args.bbox.split(',').map(Number))
  : DEFAULT_BBOX;

const demPaths = demArg.endsWith('.tif') ? [demArg]
  : readdirSync(demArg).filter((f) => f.endsWith('.tif')).map((f) => join(demArg, f));
if (!demPaths.length) throw new Error(`No .tif DEM tiles in ${demArg}`);

// Load every DEM tile once: origin, resolution, raster band.
const dems = [];
for (const path of demPaths) {
  const img = await (await fromFile(path)).getImage();
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution();
  const w = img.getWidth(), h = img.getHeight();
  dems.push({ path, ox, oy, rx, ry, w, h, band: (await img.readRasters({ interleave: false }))[0], nodata: img.getGDALNoData() });
}

function demAt(lon, lat) {
  for (const d of dems) {
    const fx = (lon - d.ox) / d.rx;
    const fy = (lat - d.oy) / d.ry;
    if (fx < 0 || fy < 0 || fx > d.w - 1 || fy > d.h - 1) continue;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(d.w - 1, x0 + 1), y1 = Math.min(d.h - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const v = (xx, yy) => {
      const s = d.band[yy * d.w + xx];
      return s === d.nodata || s < -1000 ? null : s;
    };
    const v00 = v(x0, y0), v10 = v(x1, y0), v01 = v(x0, y1), v11 = v(x1, y1);
    if (v00 == null || v10 == null || v01 == null || v11 == null) return v00 ?? v10 ?? v01 ?? v11;
    return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
  }
  return null;
}

const proj = new LocalProjection(bbox);
const { width, depth } = (() => ({
  width: Math.ceil(((bbox.east - bbox.west) * proj.kx) / CELL),
  depth: Math.ceil(((bbox.north - bbox.south) * proj.ky) / CELL),
}))();

const data = new Uint16Array(width * depth);
let min = Infinity, max = -Infinity, sum = 0, n = 0, missing = 0;
for (let j = 0; j < depth; j++) {
  for (let i = 0; i < width; i++) {
    const x = (i + 0.5) * CELL - (width * CELL) / 2;
    const z = (j + 0.5) * CELL - (depth * CELL) / 2;
    const [lon, lat] = proj.unproject(x, z);
    const e = demAt(lon, lat);
    if (e == null) { missing++; continue; }
    data[j * width + i] = Math.min(65535, Math.max(1, Math.round(e * 10)));
    min = Math.min(min, e); max = Math.max(max, e); sum += e; n++;
  }
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `${ID}.bin`), Buffer.from(data.buffer));
const index = [{
  id: ID, name: NAME, bbox, cell: CELL, width, depth,
  minM: +min.toFixed(1), maxM: +max.toFixed(1),
  source: 'Copernicus GLO-30 DEM (ESA / Airbus, AWS open data)',
}];
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2));

const at = (lon, lat) => {
  const [x, z] = proj.project([lon, lat]);
  const i = Math.floor((x + (width * CELL) / 2) / CELL);
  const j = Math.floor((z + (depth * CELL) / 2) / CELL);
  return data[j * width + i] / 10;
};
console.log(JSON.stringify({
  out: OUT, grid: `${width}x${depth}`, cell: CELL, samples: n, missing,
  minM: +min.toFixed(1), maxM: +max.toFixed(1), meanM: +(sum / n).toFixed(1),
  mahendranagarM: at(80.178, 28.964), shuklaphantaM: at(80.35, 28.85),
}, null, 2));
