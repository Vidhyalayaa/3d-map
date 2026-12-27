import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PHYS_CFG, loopSmooth, patchClothPhysics } from '../src/scene/humanModel';

/** Weld a non-indexed geometry so neighbouring triangles share edges. */
function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const map = new Map<string, number>();
  const verts: number[] = [], idx: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    let v = map.get(k);
    if (v === undefined) { v = verts.length / 3; map.set(k, v); verts.push(pos.getX(i), pos.getY(i), pos.getZ(i)); }
    idx.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}

/** Indexed, skinned icosphere: a closed surface like the player's hair and head. */
function skinnedSphere(): THREE.BufferGeometry {
  const g = weld(new THREE.IcosahedronGeometry(1, 1));
  const n = g.getAttribute('position').count;
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  return g;
}

describe('player physics and detail (v0.1.3)', () => {
  it('Phong smoothing keeps the original vertices and rounds edges outward (no shrink)', () => {
    const src = skinnedSphere();
    const sm = loopSmooth(src, new THREE.Vector3(0, 0, 1), Infinity, true)!;
    expect(sm).not.toBeNull();
    const a = src.getAttribute('position'), b = sm.getAttribute('position');
    expect(sm.getIndex()!.count).toBe(src.getIndex()!.count * 4);
    for (let i = 0; i < a.count; i++) {
      expect(b.getX(i)).toBeCloseTo(a.getX(i), 6);
      expect(b.getY(i)).toBeCloseTo(a.getY(i), 6);
      expect(b.getZ(i)).toBeCloseTo(a.getZ(i), 6);
    }
    // New edge points sit further out than flat midpoints would (|mid| < 1).
    let minR = Infinity;
    for (let i = a.count; i < b.count; i++) minR = Math.min(minR, Math.hypot(b.getX(i), b.getY(i), b.getZ(i)));
    const flatMid = Math.cos(Math.PI / 10); // rough flat-midpoint radius for this sphere
    expect(minR).toBeGreaterThan(flatMid * 0.97);
    // Skin weights stay normalised.
    const w = sm.getAttribute('skinWeight');
    for (let i = 0; i < w.count; i += 7) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 5);
  });

  it('cloth springs are stable and heavier cloth is softer than hair and cords', () => {
    for (const cfg of Object.values(PHYS_CFG)) {
      expect(cfg.k).toBeGreaterThan(0);
      expect(cfg.damp).toBeGreaterThan(0);
      // Under-damped but settling: damping ratio between 0.2 and 1.
      const zeta = cfg.damp / (2 * Math.sqrt(cfg.k));
      expect(zeta).toBeGreaterThan(0.2);
      expect(zeta).toBeLessThan(1);
      expect(cfg.clamp).toBeLessThanOrEqual(0.2);
    }
    expect(PHYS_CFG.drape.k).toBeLessThan(PHYS_CFG.hair.k);
    expect(PHYS_CFG.hem.k).toBeLessThan(PHYS_CFG.cord.k);
    expect(PHYS_CFG.cord.twistLag).toBe(0); // cords hang free, they never orbit the body
  });

  it('cloth physics patch adds sway, twist and flare and keys its own program', () => {
    const mat = new THREE.MeshStandardMaterial();
    const shared = { sway: { value: new THREE.Vector3() }, twist: { value: 0 }, flare: { value: 0 }, time: { value: 0 } };
    patchClothPhysics(mat, shared, { up: new THREE.Vector3(0, 0, 1), top: 1, bottom: 0, power: 1.5, amp: 1 });
    patchClothPhysics(mat, shared, { up: new THREE.Vector3(0, 0, 1), top: 1, bottom: 0, power: 1.5, amp: 1 }); // idempotent
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '' };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uPSway).toBe(shared.sway);
    expect(shader.uniforms.uPTwist).toBe(shared.twist);
    expect(shader.uniforms.uPFlare).toBe(shared.flare);
    expect(shader.vertexShader.match(/uPTwist/g)!.length).toBeGreaterThanOrEqual(2);
    expect(mat.customProgramCacheKey()).toMatch(/phys2$/);
  });
});
