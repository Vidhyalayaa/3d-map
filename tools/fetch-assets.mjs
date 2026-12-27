// Downloads the heavy source models for the photoscanned props into
// assets-source/scans/ (gitignored). The outputs shipped by the app are
// produced by tools/optimize-assets.mjs (public/models/scans/*.glb).
//
// Usage: node tools/fetch-assets.mjs [--force]
//
// Sources are Poly Haven models, CC0 (public domain). Provenance for every
// downloaded asset is written next to it as metadata.json and collected in
// public/models/LICENCES.md by the optimizer.

import fs from 'node:fs';
import path from 'node:path';

const SRC = 'assets-source/scans';
const FORCE = process.argv.includes('--force');

/** name: Poly Haven asset id, resolution: glTF texture set to download. */
export const SCANS = [
  { id: 'moon_rock_01', resolution: '4k' },
  { id: 'modular_street_seating', resolution: '2k' },
  { id: 'brass_pot_01', resolution: '4k' },
];

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function download(url, dest, expectedSize) {
  if (!FORCE && fs.existsSync(dest) && (expectedSize == null || fs.statSync(dest).size === expectedSize)) {
    return fs.statSync(dest).size;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

const summary = [];
for (const scan of SCANS) {
  const dir = path.join(SRC, scan.id);
  const info = await fetchJson(`https://api.polyhaven.com/info/${scan.id}`);
  const files = await fetchJson(`https://api.polyhaven.com/files/${scan.id}`);
  const entry = files?.gltf?.[scan.resolution]?.gltf;
  if (!entry) throw new Error(`Poly Haven has no glTF ${scan.resolution} for ${scan.id}`);

  const gltfDest = path.join(dir, `${scan.id}.gltf`);
  let bytes = await download(entry.url, gltfDest, entry.size);
  const includes = [];
  for (const [rel, item] of Object.entries(entry.include ?? {})) {
    const dest = path.join(dir, rel);
    const size = await download(item.url, dest, item.size);
    bytes += size;
    includes.push({ file: rel, bytes: size, url: item.url });
  }
  const metadata = {
    id: scan.id,
    name: info.name ?? scan.id,
    authors: info.authors ?? {},
    licence: 'CC0 1.0 Universal (public domain)',
    source: `https://polyhaven.com/a/${scan.id}`,
    api: `https://api.polyhaven.com/files/${scan.id}`,
    resolution: scan.resolution,
    downloadedBytes: bytes,
    gltf: gltfDest,
    includes,
  };
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n');
  summary.push({ id: scan.id, resolution: scan.resolution, bytes, files: includes.length + 1 });
  console.log(`fetched ${scan.id} (${scan.resolution}): ${(bytes / 1e6).toFixed(2)} MB, ${includes.length + 1} files`);
}

console.log(JSON.stringify({ source: SRC, totalBytes: summary.reduce((n, s) => n + s.bytes, 0), assets: summary }, null, 2));
