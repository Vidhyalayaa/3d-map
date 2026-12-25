// Optimises the heavy source assets into web-ready GLBs and enforces budgets.
//
// Usage:
//   node tools/optimize-assets.mjs            # build all outputs + manifest
//   node tools/optimize-assets.mjs --check    # verify outputs against manifest/budgets
//   node tools/optimize-assets.mjs --only hero-car
//
// Sources live in assets-source/ (gitignored); outputs go in public/models/.
// Pipeline per asset:
//   dedup -> prune -> weld -> [join] -> simplify (meshoptimizer)
//   -> texture resize + WebP (sharp) -> meshquantize + EXT_meshopt_compression
//
// The hero car keeps its node hierarchy (named wheels, steering wheel, doors,
// trunk, needles) because updateDriveVehicle() animates those nodes; scans are
// joined per material so one InstancedMesh per material draws every copy.

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const MANIFEST = 'public/models/asset-manifest.json';
const LICENCES = 'public/models/LICENCES.md';

const HERO_CAR_NODES = [
  'r104-body', 'steer-left', 'steer-right', 'wheel-fixed-left', 'wheel-fixed-right',
  'wheel-left-front', 'wheel-right-front', 'wheel-left-rear', 'wheel-right-rear',
  'steering-wheel', 'door-driver', 'door-passenger', 'trunk-lid',
  'wiper', 'wiper-right', 'speed-needle', 'tach-needle', 'gear-selector',
];

const JOBS = [
  {
    id: 'hero-car',
    kind: 'car',
    input: 'assets-source/cars/hero-car-source.glb',
    output: 'public/models/cars/hero-car.glb',
    maxTriangles: 150000,
    maxBytes: 2_000_000,
    textureSize: null,
    simplifyError: 0.002,
    requiredNodes: HERO_CAR_NODES,
  },
  {
    id: 'moon_rock_01',
    kind: 'scan',
    input: 'assets-source/scans/moon_rock_01/moon_rock_01.gltf',
    output: 'public/models/scans/moon_rock_01.glb',
    maxTriangles: 20000,
    maxBytes: 450_000,
    textureSize: 1024,
    simplifyError: 0.05,
    joinMeshes: true,
  },
  {
    id: 'brass_pot_01',
    kind: 'scan',
    input: 'assets-source/scans/brass_pot_01/brass_pot_01.gltf',
    output: 'public/models/scans/brass_pot_01.glb',
    maxTriangles: 20000,
    maxBytes: 200_000,
    textureSize: 512,
    simplifyError: 0.02,
    joinMeshes: true,
  },
  {
    id: 'modular_street_seating',
    kind: 'scan',
    input: 'assets-source/scans/modular_street_seating/modular_street_seating.gltf',
    output: 'public/models/scans/modular_street_seating.glb',
    maxTriangles: 20000,
    maxBytes: 600_000,
    textureSize: 512,
    simplifyError: 0.05,
    joinMeshes: true,
  },
];

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;

function docStats(doc) {
  const root = doc.getRoot();
  let triangles = 0, vertices = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      triangles += Math.floor(count / 3);
      vertices += pos.getCount();
    }
  }
  return {
    triangles,
    vertices,
    meshes: root.listMeshes().length,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    nodes: root.listNodes().length,
  };
}

function sourceBytes(input) {
  if (!input.endsWith('.gltf')) return fs.statSync(input).size;
  const dir = path.dirname(input);
  let total = 0;
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.name === 'metadata.json') continue;
      if (ent.isDirectory()) walk(p);
      else total += fs.statSync(p).size;
    }
  };
  walk(dir);
  return total;
}

async function optimize(job) {
  if (!fs.existsSync(job.input)) {
    throw new Error(`Missing source for ${job.id}: ${job.input} (run tools/fetch-assets.mjs / tools/build-hero-car.mjs)`);
  }
  const srcBytes = sourceBytes(job.input);
  const doc = await io.read(job.input);
  const before = docStats(doc);

  const ratio = job.maxTriangles ? Math.min(1, (job.maxTriangles * 0.92) / Math.max(1, before.triangles)) : 1;
  const transforms = [dedup(), prune(), weld()];
  if (job.joinMeshes) transforms.push(join({ keepNamed: false, keepMeshes: false }), dedup());
  if (ratio < 1) transforms.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: job.simplifyError ?? 0.002 }));
  if (job.textureSize) {
    transforms.push(
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [job.textureSize, job.textureSize], quality: 90, effort: 5, slots: /^normalTexture$/ }),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [job.textureSize, job.textureSize], quality: 80, effort: 5, slots: /^(?!normalTexture).*$/ }),
    );
  }
  transforms.push(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await doc.transform(...transforms);

  fs.mkdirSync(path.dirname(job.output), { recursive: true });
  await io.write(job.output, doc);

  // Re-read the written file: measure the real artifact, not the in-memory doc.
  const outDoc = await io.read(job.output);
  const after = docStats(outDoc);
  const bytes = fs.statSync(job.output).size;

  if (job.requiredNodes) {
    const names = new Set(outDoc.getRoot().listNodes().map((n) => n.getName()));
    const missing = job.requiredNodes.filter((n) => !names.has(n));
    if (missing.length) throw new Error(`${job.id}: optimizer dropped required nodes: ${missing.join(', ')}`);
  }
  if (after.triangles > job.maxTriangles) {
    throw new Error(`${job.id}: ${after.triangles} triangles exceeds budget ${job.maxTriangles}`);
  }
  if (bytes > job.maxBytes) {
    throw new Error(`${job.id}: ${bytes} bytes exceeds budget ${job.maxBytes}`);
  }

  return {
    id: job.id,
    kind: job.kind,
    input: job.input,
    output: job.output,
    sourceBytes: srcBytes,
    sourceTriangles: before.triangles,
    bytes,
    triangles: after.triangles,
    vertices: after.vertices,
    meshes: after.meshes,
    materials: after.materials,
    textures: after.textures,
    budget: { maxTriangles: job.maxTriangles, maxBytes: job.maxBytes, textureSize: job.textureSize },
    ok: true,
  };
}

function writeLicences(manifest) {
  const lines = [
    '# Model assets: sources and licences',
    '',
    'Generated by `tools/optimize-assets.mjs`. Do not edit by hand; re-run the optimizer.',
    '',
    '## Hero car',
    '',
    '- `cars/hero-car.glb` — built in this repository by `tools/build-hero-car.mjs` (the heavy source lives in the gitignored `assets-source/cars/hero-car-source.glb`), then optimised with gltf-transform + meshoptimizer. No third-party geometry or textures.',
    '',
    '## Photoscanned props',
    '',
    'All scans are Poly Haven models, licence **CC0 1.0 Universal (public domain)**. Source files were downloaded at full resolution into `assets-source/scans/` and optimised to `public/models/scans/`.',
    '',
    '| Output | Poly Haven asset | Author(s) | Licence | Source |',
    '|---|---|---|---|---|',
  ];
  for (const asset of manifest.assets.filter((a) => a.kind === 'scan')) {
    const metaPath = path.join('assets-source/scans', asset.id, 'metadata.json');
    if (!fs.existsSync(metaPath)) continue;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const authors = Object.keys(meta.authors ?? {}).join(', ') || 'Poly Haven';
    lines.push(`| \`${asset.output.replace('public/models/', '')}\` | ${meta.name} | ${authors} | CC0 1.0 | ${meta.source} |`);
  }
  lines.push('', 'Icon licence details: `ICONS-README.md` (Tabler Icons, MIT).', '');
  fs.writeFileSync(LICENCES, lines.join('\n'));
}

if (CHECK) {
  if (!fs.existsSync(MANIFEST)) {
    console.error(`No manifest at ${MANIFEST}; run node tools/optimize-assets.mjs first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  let failed = false;
  for (const asset of manifest.assets) {
    const exists = fs.existsSync(asset.output);
    const bytes = exists ? fs.statSync(asset.output).size : -1;
    const ok = exists && bytes === asset.bytes && bytes <= asset.budget.maxBytes && asset.triangles <= asset.budget.maxTriangles;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${asset.id}: ${bytes} bytes, ${asset.triangles} tris (budget ${asset.budget.maxBytes} B / ${asset.budget.maxTriangles} tris)`);
    if (!ok) failed = true;
  }
  process.exit(failed ? 1 : 0);
}

const previous = ONLY || !fs.existsSync(MANIFEST)
  ? []
  : JSON.parse(fs.readFileSync(MANIFEST, 'utf8')).assets;

const results = [];
for (const job of JOBS) {
  if (ONLY && job.id !== ONLY) continue;
  const result = await optimize(job);
  results.push(result);
  const reduction = result.sourceBytes ? `${(result.sourceBytes / result.bytes).toFixed(1)}x smaller` : '';
  console.log(
    `${job.id}: ${(result.sourceBytes / 1e6).toFixed(2)} MB -> ${(result.bytes / 1024).toFixed(0)} KB (${reduction}), ` +
    `${result.sourceTriangles} -> ${result.triangles} tris, ${result.textures} textures`,
  );
}

const byId = new Map();
for (const a of previous) byId.set(a.id, a);
for (const r of results) byId.set(r.id, r);
const manifest = {
  schema: 1,
  generator: 'tools/optimize-assets.mjs',
  assets: JOBS.map((j) => byId.get(j.id)).filter(Boolean),
};
fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
writeLicences(manifest);
console.log(`wrote ${MANIFEST} (${manifest.assets.length} assets, ${(manifest.assets.reduce((n, a) => n + a.bytes, 0) / 1024).toFixed(0)} KB total)`);
