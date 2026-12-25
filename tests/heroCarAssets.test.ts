import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  HERO_CAR_NODE_NAMES, HERO_CAR_PATH, createHeroCar, createHeroCarMaterials, heroCarReady,
} from '../src/scene/heroCar';
import {
  PHOTO_SCAN_SPECS, addPhotoScanInstances, scanTemplate,
} from '../src/scene/photoScans';
import { createDriveVehicle, updateDriveVehicle } from '../src/scene/driveVehicles';

interface GlbJson {
  nodes?: { name?: string }[];
  materials?: { name?: string }[];
  images?: unknown[];
  extensionsUsed?: string[];
}

function readGlbJson(file: string): GlbJson {
  const buf = fs.readFileSync(file);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as GlbJson;
}

const manifestPath = path.resolve('public/models/asset-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
  assets: {
    id: string; kind: string; input: string; output: string;
    sourceBytes: number; sourceTriangles: number;
    bytes: number; triangles: number; textures: number;
    budget: { maxTriangles: number; maxBytes: number; textureSize: number | null };
    ok: boolean;
  }[];
};

describe('photoscanned assets + hero car asset pipeline', () => {
  it('ships optimised outputs that exist and stay inside every budget', () => {
    expect(manifest.assets.length).toBe(4);
    for (const asset of manifest.assets) {
      expect(asset.ok).toBe(true);
      expect(fs.existsSync(asset.output), asset.output).toBe(true);
      expect(fs.statSync(asset.output).size).toBe(asset.bytes);
      expect(asset.bytes).toBeLessThanOrEqual(asset.budget.maxBytes);
      expect(asset.triangles).toBeLessThanOrEqual(asset.budget.maxTriangles);
      // The whole point of the pipeline: heavy source -> much smaller output.
      expect(asset.bytes).toBeLessThan(asset.sourceBytes / 5);
    }
    const totalBytes = manifest.assets.reduce((n, a) => n + a.bytes, 0);
    expect(totalBytes).toBeLessThan(1_600_000);
  });

  it('keeps scan budgets and runtime registry in sync', () => {
    const scans = manifest.assets.filter((a) => a.kind === 'scan');
    const specs = Object.values(PHOTO_SCAN_SPECS);
    expect(scans.length).toBe(specs.length);
    for (const spec of specs) {
      const asset = scans.find((a) => a.output.endsWith(spec.file.replace('models/', '')));
      expect(asset, spec.file).toBeTruthy();
      expect(asset!.budget.maxTriangles).toBe(spec.maxTriangles);
      expect(asset!.budget.maxBytes).toBe(spec.maxBytes);
      expect(spec.licence).toBe('CC0 1.0');
      expect(spec.source).toMatch(/^https:\/\/polyhaven\.com\/a\//);
    }
  });

  it('hero car GLB carries every animated node and only known materials', () => {
    const asset = manifest.assets.find((a) => a.id === 'hero-car')!;
    expect(asset.output).toBe(`public/${HERO_CAR_PATH}`);
    expect(asset.triangles).toBeLessThanOrEqual(150000);
    expect(asset.textures).toBe(0);
    const glb = readGlbJson(asset.output);
    const nodes = new Set((glb.nodes ?? []).map((n) => n.name));
    for (const name of HERO_CAR_NODE_NAMES) expect(nodes.has(name), name).toBe(true);
    const glbMaterials = new Set((glb.materials ?? []).map((m) => m.name));
    const runtimeMaterials = new Set(Object.keys(createHeroCarMaterials()));
    for (const name of glbMaterials) expect(runtimeMaterials.has(name!), String(name)).toBe(true);
    expect(glb.extensionsUsed).toContain('EXT_meshopt_compression');
  });

  it('builds clearcoat paint, distinct indicators and shared vehicle params', () => {
    const mats = createHeroCarMaterials('#123456');
    expect(mats.paint.color.getHexString()).toBe('123456');
    expect(mats.paint.clearcoat).toBe(1);
    expect(mats.paint.clearcoatRoughness).toBeCloseTo(0.06, 5);
    expect(mats.glass.transparent).toBe(true);
    expect(mats.glass.opacity).toBeLessThan(1);
    expect(mats.chrome.metalness).toBeGreaterThan(0.9);
    expect(mats.rubber.roughness).toBeGreaterThan(0.9);
    expect(mats.indicatorL).not.toBe(mats.indicatorR);
    expect(mats.headlamp.emissiveIntensity).toBeGreaterThan(0);
    expect(mats.brakeLamp).not.toBe(mats.tailLamp);
  });

  it('falls back to the procedural car until the GLB is loaded', () => {
    expect(heroCarReady()).toBe(false);
    expect(createHeroCar()).toBeNull();
    const car = createDriveVehicle('car');
    expect(car.name).toBe('drive-car');
    expect(car.userData.kind).toBe('car');
    expect(car.getObjectByName('r104-body')).toBeTruthy();
    expect(car.getObjectByName('steer-left')).toBeTruthy();
    expect(car.getObjectByName('wheel-left-front')).toBeTruthy();
    expect(car.getObjectByName('steering-wheel')).toBeTruthy();
    expect(car.userData.lamps).toBeTruthy();
  });

  it('spins GLB wheel nodes even when GLTFLoader makes them plain Object3D', () => {
    const root = new THREE.Group();
    root.userData.kind = 'car';
    const body = new THREE.Group(); body.name = 'r104-body'; root.add(body);
    const wheel = new THREE.Object3D(); wheel.name = 'wheel-left-front'; root.add(wheel);
    const steer = new THREE.Object3D(); steer.name = 'steer-left'; root.add(steer);
    updateDriveVehicle(root, { steering: 0.3, speed: 10, brake: false, reverse: false, indicator: 0, engineOn: true, doorOpen: 0 }, 0.1);
    expect(wheel.rotation.x).toBeLessThan(-2);
    expect(steer.rotation.y).toBeCloseTo(-0.3, 5);
  });

  it('does not load a scan until an instance is actually needed', () => {
    for (const spec of Object.values(PHOTO_SCAN_SPECS)) expect(scanTemplate(spec.id)).toBeNull();
    const parent = new THREE.Group();
    const holder = addPhotoScanInstances(parent, 'moonRock', []);
    expect(holder.children.length).toBe(0);
    expect(holder.parent).toBeNull();
  });
});
