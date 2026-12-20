import * as THREE from 'three';

/**
 * Loaded glTF meshes must carry vertex normals when drawn with a lit material.
 *
 * Without a `normal` attribute three.js feeds the shader a zero normal;
 * `normalize(vec3(0))` is NaN, the lit pixel is NaN, and UnrealBloom's blur
 * spreads that NaN across the whole HalfFloat target: the entire frame turns
 * black. That is what blanked tuk-tuk mode: `taxi.glb` (a user-supplied STL
 * through gltfpack) ships positions + colours only.
 *
 * Call this on every loaded glTF scene. It computes normals where they are
 * missing (flat for non-indexed geometry, smooth for indexed) and returns how
 * many meshes it fixed, so loaders can warn about the asset.
 */
export function ensureVertexNormals(root: THREE.Object3D): number {
  let fixed = 0;
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || seen.has(mesh.geometry)) return;
    seen.add(mesh.geometry);
    if (mesh.geometry.getAttribute('normal') || !mesh.geometry.getAttribute('position')) return;
    const lit = (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      .some((m) => !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial);
    if (!lit) return;
    mesh.geometry.computeVertexNormals();
    fixed++;
  });
  if (fixed && typeof console !== 'undefined') console.warn(`glTF asset had ${fixed} mesh(es) without normals; computed them at load.`);
  return fixed;
}
