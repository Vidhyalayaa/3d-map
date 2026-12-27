import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ensureVertexNormals } from './gltfSafety';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { APP_ROOT } from '../config';
import type { BBox } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { FWU_CENTER, FWU_OFFSET, fwuInBBox } from './fwu';

/**
 * Pradip hero cameo (10 Dec 2026): a hand-authored static character
 * (Tripo source, 4.98M tris) standing inside the FWU main gate,
 * greeting arrivals. Optimised offline with gltfpack to 74.7k tris
 * + WebP textures + meshopt (34 MB -> 836 KB); no skeleton or clips
 * in the source, so the body is posed by a subtle breathing scale
 * rather than a rigged Idle clip.
 *
 * Placement uses the FWU layout frame (local metres: x east, z south)
 * exactly like fwu.ts: world = centre + local + FWU_OFFSET. The spot
 * (30, -155) is 8 m inside the gate opening, inside the cleared drive
 * corridor, so no hero or original building can overlap it.
 */

const MODEL_URL = 'models/pradip.glb';
const HEIGHT_M = 1.85;
const SPOT_LOCAL = { x: 30, z: -155 } as const;
/** The GLB faces +Z natively (Tripo convention); PI turns it to face
 *  north (the gate and the road outside it). */
const FACING_YAW = Math.PI;

export interface Cameo {
  root: THREE.Group;
  /** Advance the breathing idle. */
  update: (dt: number, camPos?: THREE.Vector3) => void;
}

function disposeScene(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}

/**
 * Spawn the cameo inside `container` (the freshly built city group),
 * so CityScene.clear() owns its lifetime like the rest of the build.
 * The GLB downloads asynchronously; if the build is cleared or
 * superseded first, the late arrival is dropped.
 */
export function spawnCameo(container: THREE.Object3D, proj: LocalProjection, bbox: BBox): Cameo | null {
  if (!fwuInBBox(bbox)) return null;
  const [cx, cz] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
  const root = new THREE.Group();
  root.name = 'cameo-pradip';
  root.position.set(cx + SPOT_LOCAL.x + FWU_OFFSET.x, 0, cz + SPOT_LOCAL.z + FWU_OFFSET.z);
  root.rotation.y = FACING_YAW;
  container.add(root);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  void loader.loadAsync(new URL(MODEL_URL, APP_ROOT).href).then((gltf) => {
    if (!root.parent) {
      // Build cleared while the GLB was downloading.
      disposeScene(gltf.scene);
      return;
    }
    const model = gltf.scene;
    ensureVertexNormals(model);
    const box = new THREE.Box3().setFromObject(model);
    const height = Math.max(1e-6, box.max.y - box.min.y);
    const s = HEIGHT_M / height;
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s; // feet on the ground plane
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
      }
    });
    root.add(model);
  }).catch((e: unknown) => console.warn('cameo model failed to load', e));

  let t = 0;
  return {
    root,
    update(dt: number, camPos?: THREE.Vector3) {
      // Merge LOD: 74.7k-tri hero is invisible beyond ~280 m (same
      // radius as ambient people); hiding it there keeps the bench
      // triangle gate without touching the model.
      if (camPos) root.visible = camPos.distanceToSquared(root.position) < 280 * 280;
      t += dt;
      // Feet stay planted; a ~0.5% vertical breathing keeps a statue still.
      root.scale.y = 1 + Math.sin(t * 1.8) * 0.0045;
    },
  };
}
