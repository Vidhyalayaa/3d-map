import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ensureVertexNormals } from './gltfSafety';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import type { CharacterBody } from './humanModel';

/**
 * Pradip AOT player body (11 Dec 2026). The 35 MB Tripo scan of an
 * Attack on Titan scout had no skeleton, so it was broken into an
 * 11-bone rig (hips/spine/chest/neck/head + legs) offline in Blender
 * with zone-painted skin weights, and given Idle/Walk/Run clips.
 * The export is compressed with gltfpack + meshopt
 * (public/models/pradip-aot-rigged.glb, ~2 MB) and plays through an
 * AnimationMixer blended by ground speed, like the other characters.
 */

const MODEL_URL = 'models/pradip-aot-rigged.glb';

// Cycle lengths measured from the authored clips: walk is a 1 s
// cycle (~1.4 m), run is 0.67 s (~2.5 m). Used to sync footfall
// with ground speed instead of sliding.
const WALK_NOMINAL = 1.35;
const RUN_NOMINAL = 3.6;

interface PradipTemplate {
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  height: number;
  box: THREE.Box3;
}

let template: PradipTemplate | null = null;
let loadPromise: Promise<void> | null = null;
let loadFailed = false;

export function loadPradipCharacter(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL(MODEL_URL, APP_ROOT).href);
      ensureVertexNormals(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const clips = new Map<string, THREE.AnimationClip>();
      for (const clip of gltf.animations) clips.set(clip.name, clip);
      template = {
        scene: gltf.scene as THREE.Group,
        clips,
        height: Math.max(1e-6, box.max.y - box.min.y),
        box,
      };
    })().catch((error: unknown) => {
      loadFailed = true;
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

export function pradipReady(): boolean {
  return template !== null;
}

export function pradipFailed(): boolean {
  return loadFailed;
}

export function createPradipBody(targetHeight = 1.75): CharacterBody {
  if (!template) throw new Error('pradip template not loaded');
  const root = new THREE.Group();
  root.name = 'player-pradip';
  const inner = skeletonClone(template.scene) as THREE.Group;
  const scale = targetHeight / template.height;
  inner.scale.setScalar(scale);
  inner.position.y = -template.box.min.y * scale;
  // The rig faces +X in Blender/glTF; the explorer walks towards -Z.
  inner.rotation.y = Math.PI / 2;

  inner.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh && !(object as THREE.SkinnedMesh).isSkinnedMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
  });

  root.add(inner);

  const mixer = new THREE.AnimationMixer(inner);
  const begin = (name: string) => {
    const clip = template?.clips.get(name);
    if (!clip) return null;
    const action = mixer.clipAction(clip);
    action.play();
    action.setEffectiveWeight(0);
    return action;
  };
  const idle = begin('Idle');
  const walk = begin('Walk');
  const run = begin('Run');
  idle?.setEffectiveWeight(1);

  return {
    root,
    setTint: () => undefined,
    // Merge: branch CharacterBody gained these; the Pradip scan is
    // a fixed likeness, so they are deliberate no-ops.
    setSkinTone: () => undefined,
    setHairColour: () => undefined,
    setPhase: () => undefined,
    setSeated: () => undefined,
    setTreadmill: () => undefined,
    setRidePose: () => undefined,
    update(dt: number, speed: number) {
      const moving = speed > 0.12;
      const runW = THREE.MathUtils.clamp((speed - 2.8) / 1.4, 0, 1);
      const targets: [THREE.AnimationAction | null, number][] = [
        [idle, moving ? 0 : 1],
        [walk, moving ? 1 - runW : 0],
        [run, moving ? runW : 0],
      ];
      for (const [action, weight] of targets) {
        if (action) action.setEffectiveWeight(THREE.MathUtils.damp(action.getEffectiveWeight(), weight, 8, dt));
      }
      if (walk && walk.getEffectiveWeight() > 0.01) walk.timeScale = THREE.MathUtils.clamp(speed / WALK_NOMINAL, 0.55, 1.9);
      if (run && run.getEffectiveWeight() > 0.01) run.timeScale = THREE.MathUtils.clamp(speed / RUN_NOMINAL, 0.6, 1.8);
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      root.removeFromParent();
    },
  };
}
