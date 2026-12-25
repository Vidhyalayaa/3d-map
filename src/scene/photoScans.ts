import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { APP_ROOT } from '../config';
import { ensureVertexNormals } from './gltfSafety';

/**
 * Photoscanned props (docs/plans/REALISM-ROADMAP.md item 1).
 *
 * The shipped files are Poly Haven CC0 scans optimised by
 * tools/optimize-assets.mjs (see public/models/LICENCES.md and
 * public/models/asset-manifest.json for the before/after sizes and budgets).
 * They load asynchronously after the world is visible:
 *   - every scan is decoded once and cached,
 *   - repeated props share one InstancedMesh per source mesh/material, so
 *     N copies cost one draw call per material,
 *   - a missing/failed scan is removed silently and the procedural park
 *     props stay in place (no console error, no blocked first frame).
 */

export type PhotoScanId = 'moonRock' | 'brassPot' | 'streetSeating';

export interface PhotoScanSpec {
  id: PhotoScanId;
  file: string;
  label: string;
  maxTriangles: number;
  maxBytes: number;
  licence: string;
  source: string;
}

export const PHOTO_SCAN_SPECS: Record<PhotoScanId, PhotoScanSpec> = {
  moonRock: {
    id: 'moonRock', file: 'models/scans/moon_rock_01.glb', label: 'Moon Rock 01',
    maxTriangles: 20000, maxBytes: 450_000, licence: 'CC0 1.0', source: 'https://polyhaven.com/a/moon_rock_01',
  },
  brassPot: {
    id: 'brassPot', file: 'models/scans/brass_pot_01.glb', label: 'Brass Pot 01',
    maxTriangles: 20000, maxBytes: 200_000, licence: 'CC0 1.0', source: 'https://polyhaven.com/a/brass_pot_01',
  },
  streetSeating: {
    id: 'streetSeating', file: 'models/scans/modular_street_seating.glb', label: 'Modular Street Seating',
    maxTriangles: 20000, maxBytes: 600_000, licence: 'CC0 1.0', source: 'https://polyhaven.com/a/modular_street_seating',
  },
};

export interface ScanPlacement {
  x: number;
  y?: number;
  z: number;
  yaw?: number;
  scale?: number;
}

const templates = new Map<PhotoScanId, THREE.Group>();
const pending = new Map<PhotoScanId, Promise<THREE.Group>>();

export function scanTemplate(id: PhotoScanId): THREE.Group | null {
  return templates.get(id) ?? null;
}

/** Decodes one scan GLB once; subsequent calls share the same promise/result. */
export function loadPhotoScan(id: PhotoScanId): Promise<THREE.Group> {
  const cached = templates.get(id);
  if (cached) return Promise.resolve(cached);
  let p = pending.get(id);
  if (!p) {
    p = (async () => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL(PHOTO_SCAN_SPECS[id].file, APP_ROOT).href);
      ensureVertexNormals(gltf.scene);
      gltf.scene.updateMatrixWorld(true);
      templates.set(id, gltf.scene as THREE.Group);
      return gltf.scene as THREE.Group;
    })().finally(() => { pending.delete(id); });
    pending.set(id, p);
  }
  return p;
}

export function loadPhotoScans(ids: PhotoScanId[] = Object.keys(PHOTO_SCAN_SPECS) as PhotoScanId[]): Promise<void> {
  return Promise.all(ids.map((id) => loadPhotoScan(id))).then(() => undefined);
}

/**
 * Adds a holder group to `parent` and fills it with one InstancedMesh per
 * mesh/material of the scan as soon as the GLB resolves. Returns the holder
 * immediately (empty until then).
 */
export function addPhotoScanInstances(
  parent: THREE.Object3D,
  id: PhotoScanId,
  placements: readonly ScanPlacement[],
): THREE.Group {
  const holder = new THREE.Group();
  holder.name = `detail-photo-scan-${id}`;
  if (!placements.length) return holder;
  parent.add(holder);
  const spec = PHOTO_SCAN_SPECS[id];
  void loadPhotoScan(id).then((template) => {
    if (!holder.parent) return;
    const meshes: THREE.Mesh[] = [];
    template.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const position = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const placement = new THREE.Matrix4();
    const composed = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    meshes.forEach((mesh, index) => {
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
      inst.name = `detail-photo-scan-${id}-${index}`;
      placements.forEach((p, i) => {
        const s = p.scale ?? 1;
        position.set(p.x, p.y ?? 0, p.z);
        quat.setFromAxisAngle(up, p.yaw ?? 0);
        scale.set(s, s, s);
        placement.compose(position, quat, scale);
        composed.multiplyMatrices(placement, mesh.matrixWorld);
        inst.setMatrixAt(i, composed);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      holder.add(inst);
    });
    holder.userData.scan = spec;
  }).catch(() => {
    parent.remove(holder);
  });
  return holder;
}
