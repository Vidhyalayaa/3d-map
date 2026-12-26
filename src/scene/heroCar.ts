import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { APP_ROOT } from '../config';
import { ensureVertexNormals } from './gltfSafety';
import { applyVehicleFinish } from './vehicleFinish';
import { patchCarPaintFlakes } from './carPaint';
import { PAINT_PARAMS, GLASS_PARAMS, CHROME_PARAMS, RUBBER_PARAMS, addContactShadow } from './vehicleRealism';
import { DRIVE_PROFILES } from './vehicleDrive';

/**
 * Photoscanned-assets item 1 (docs/plans/REALISM-ROADMAP.md): the detailed
 * hero car is a single Meshopt-compressed GLB built and optimised by
 * tools/build-hero-car.mjs + tools/optimize-assets.mjs. It carries the same
 * named nodes updateDriveVehicle() animates (wheels, steering wheel, doors,
 * trunk, wipers, needles, body group) and material names mapped onto the
 * shared vehicleRealism.ts params. If the GLB is missing or fails to load,
 * createHeroCar() returns null and driveVehicles.ts keeps the procedural car.
 */

export const HERO_CAR_PATH = 'models/cars/hero-car.glb';

export const HERO_CAR_NODE_NAMES = [
  'r104-body', 'steer-left', 'steer-right', 'wheel-fixed-left', 'wheel-fixed-right',
  'wheel-left-front', 'wheel-right-front', 'wheel-left-rear', 'wheel-right-rear',
  'steering-wheel', 'door-driver', 'door-passenger', 'trunk-lid',
  'wiper', 'wiper-right', 'speed-needle', 'tach-needle', 'gear-selector',
] as const;

export interface HeroCarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  chrome: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  cabin: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  caliper: THREE.MeshStandardMaterial;
  headlamp: THREE.MeshStandardMaterial;
  tailLamp: THREE.MeshStandardMaterial;
  brakeLamp: THREE.MeshStandardMaterial;
  reverseLamp: THREE.MeshStandardMaterial;
  indicatorL: THREE.MeshStandardMaterial;
  indicatorR: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
}

/** Same material vocabulary and seeds as the procedural car in driveVehicles.ts. */
export function createHeroCarMaterials(paint?: string): HeroCarMaterials {
  const paintMat = new THREE.MeshPhysicalMaterial({ name: 'paint', color: paint ?? '#b3202c', ...PAINT_PARAMS });
  const glass = new THREE.MeshPhysicalMaterial({ name: 'glass', ...GLASS_PARAMS });
  const chrome = new THREE.MeshStandardMaterial({ name: 'chrome', ...CHROME_PARAMS });
  const rubber = new THREE.MeshStandardMaterial({ name: 'rubber', ...RUBBER_PARAMS });
  const dark = new THREE.MeshStandardMaterial({ name: 'dark', color: '#23272c', roughness: .8, metalness: .1 });
  const cabin = new THREE.MeshStandardMaterial({ name: 'cabin', color: '#3a3f45', roughness: .9 });
  const seat = new THREE.MeshStandardMaterial({ name: 'seat', color: '#4a4238', roughness: .95 });
  const caliper = new THREE.MeshStandardMaterial({ name: 'caliper', color: '#b3202c', roughness: .4, metalness: .2 });
  const headlamp = new THREE.MeshStandardMaterial({ name: 'headlamp', color: '#f4ecd2', emissive: '#ffe9b0', emissiveIntensity: .15 });
  const tailLamp = new THREE.MeshStandardMaterial({ name: 'tailLamp', color: '#8e1f24', emissive: '#c1272d', emissiveIntensity: .25 });
  const brakeLamp = new THREE.MeshStandardMaterial({ name: 'brakeLamp', color: '#a3242c', emissive: '#ff2a30', emissiveIntensity: .2 });
  const reverseLamp = new THREE.MeshStandardMaterial({ name: 'reverseLamp', color: '#d8dde2', emissive: '#ffffff', emissiveIntensity: .05 });
  const indicatorL = new THREE.MeshStandardMaterial({ name: 'indicatorL', color: '#8a5a14', emissive: '#ff9d1c', emissiveIntensity: .1 });
  const indicatorR = new THREE.MeshStandardMaterial({ name: 'indicatorR', color: '#8a5a15', emissive: '#ff9d1c', emissiveIntensity: .1 });
  const plate = new THREE.MeshStandardMaterial({ name: 'plate', color: '#e8e8e2', roughness: .6 });

  applyVehicleFinish(paintMat, 'paint', 11);
  patchCarPaintFlakes(paintMat, 11); // REALISM item 2: clearcoat flake layer
  applyVehicleFinish(glass, 'glass', 12);
  applyVehicleFinish(rubber, 'rubber', 13);
  applyVehicleFinish(chrome, 'metal', 14);
  applyVehicleFinish(dark, 'plastic', 15);
  applyVehicleFinish(seat, 'fabric', 16);
  applyVehicleFinish(cabin, 'fabric', 17);

  return {
    paint: paintMat, glass, chrome, rubber, dark, cabin, seat, caliper,
    headlamp, tailLamp, brakeLamp, reverseLamp, indicatorL, indicatorR, plate,
  };
}

let template: THREE.Group | null = null;
let loadPromise: Promise<void> | null = null;

/** True once the hero-car GLB has been decoded and is safe to clone. */
export function heroCarReady(): boolean {
  return template !== null;
}

/** Decodes the hero-car GLB once; the first frame never waits on it. */
export function loadHeroCar(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL(HERO_CAR_PATH, APP_ROOT).href);
      ensureVertexNormals(gltf.scene);
      const names = new Set<string>();
      gltf.scene.traverse((o) => { if (o.name) names.add(o.name); });
      const missing = HERO_CAR_NODE_NAMES.filter((n) => !names.has(n));
      if (missing.length) throw new Error(`hero-car.glb is missing nodes: ${missing.join(', ')}`);
      template = gltf.scene as THREE.Group;
    })().catch((error: unknown) => {
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

/**
 * Returns a fresh car using the shared GLB geometry, or null when the asset
 * is not loaded yet / failed to load (caller keeps the procedural fallback).
 */
export function createHeroCar(paint?: string): THREE.Group | null {
  if (!template) return null;
  const materials = createHeroCarMaterials(paint);
  const byName: Record<string, THREE.Material> = materials as unknown as Record<string, THREE.Material>;
  const root = template.clone(true) as THREE.Group;

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let key = src?.name || 'dark';
    if (mesh.name.endsWith('-indicatorR')) key = 'indicatorR';
    else if (mesh.name.endsWith('-indicatorL')) key = 'indicatorL';
    const mat = byName[key] ?? materials.dark;
    mesh.material = mat;
    mesh.castShadow = key !== 'glass';
    mesh.receiveShadow = key !== 'glass';
  });

  const P = DRIVE_PROFILES.car;
  root.name = 'drive-car';
  root.userData.kind = 'car';
  root.userData.wheelRadius = P.wheelRadius;
  root.userData.bodyGroup = root.getObjectByName('r104-body') ?? root;
  root.userData.lamps = {
    headlamp: materials.headlamp,
    tailLamp: materials.tailLamp,
    brakeLamp: materials.brakeLamp,
    reverseLamp: materials.reverseLamp,
    indicatorL: materials.indicatorL,
    indicatorR: materials.indicatorR,
  };
  addContactShadow(root, P.width, P.length, 0.46);
  return root;
}
