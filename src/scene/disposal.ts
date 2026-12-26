import * as THREE from 'three';

/**
 * Fully release a subtree's GPU resources, in one place so every caller
 * agrees on the contract (fixes the drift between CityScene.disposeChunkObjects
 * and Explore.disposeObject, plus the inline copies).
 *
 * For every node in `root` (root included):
 * - calls `userData.dispose()` if present — the convention cockpits/HUDs use to
 *   free their per-instance CanvasTextures, which `material.dispose()` never does;
 * - disposes an InstancedMesh's instance buffers (`mesh.dispose()`), which is not
 *   covered by disposing its geometry/material;
 * - collects geometries and materials into Sets so a shared one is disposed once.
 *
 * It does NOT dispose textures held by materials: those are mostly the shared,
 * cache-owned textures from texturePipeline (`textureFor`) that other live
 * subtrees still reference, so freeing them here would corrupt the rest of the
 * scene. Per-instance textures are freed through their owner's `userData.dispose`.
 *
 * It does NOT detach `root` from its parent, and does NOT clear its children —
 * callers do that (`scene.remove(root)` / `root.clear()`) because the right
 * parent and whether to keep the node differ per call site.
 */
/** `disposeMaterial` lets a caller with refcounted/shared materials (streamed
 * tiles) veto disposing a material another subtree still uses. */
export function disposeSubtree(root: THREE.Object3D, disposeMaterial: (m: THREE.Material) => void = (m) => m.dispose()): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((o) => {
    (o.userData as { dispose?: () => void }).dispose?.();
    const inst = o as THREE.InstancedMesh;
    if (inst.isInstancedMesh) inst.dispose();
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => materials.add(m));
      else materials.add(mesh.material);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach(disposeMaterial);
}
