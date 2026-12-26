import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { clearSharedTileMaterials, deserializeObjectsSliced, releaseTileMaterial, serializeObject, sharedTileMaterialStats } from '../src/scene/serialize';

const tile = (colors: string[]) => {
  const g = new THREE.Group();
  for (const c of colors) g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: c })));
  return serializeObject(g).objects;
};
const mats = (root: THREE.Object3D) => {
  const out: THREE.Material[] = [];
  root.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) out.push(...(Array.isArray(m) ? m : [m])); });
  return out;
};
const noYield = async () => {};

describe('shared tile material cache (PERF PLAN P2)', () => {
  afterEach(() => clearSharedTileMaterials());

  it('identical descriptions share one material across tiles, refcounted per tile', async () => {
    const a = await deserializeObjectsSliced(tile(['#aa0000', '#aa0000', '#00aa00']), noYield, 12, true);
    const b = await deserializeObjectsSliced(tile(['#aa0000', '#0000aa']), noYield, 12, true);
    const [a0, a1, a2] = mats(a.group), [b0, b1] = mats(b.group);
    expect(a0).toBe(a1);          // same tile, same description
    expect(a0).toBe(b0);          // across tiles
    expect(a2).not.toBe(a0);
    expect(b1).not.toBe(a2);
    expect(sharedTileMaterialStats()).toEqual({ entries: 3, refs: 4 }); // red ×2 tiles, green, blue
    // Evict tile A: red survives (tile B still uses it), green goes.
    const disposeA = [...new Set(mats(a.group))].map((m) => releaseTileMaterial(m));
    expect(disposeA).toEqual([false, true]);
    expect(releaseTileMaterial(b0)).toBe(true);
  });

  it('without cross-tile sharing, identical materials still dedup within the tile', async () => {
    // Merged 2026-12-26: Pradip's per-tile matCache + our cross-tile cache.
    const a = await deserializeObjectsSliced(tile(['#aa0000', '#aa0000']), noYield);
    const [m0, m1] = mats(a.group);
    expect(m0).toBe(m1);
    expect(releaseTileMaterial(m0)).toBe(true);
    expect(sharedTileMaterialStats().entries).toBe(0);
  });

  it('materials with per-tile state are never shared', async () => {
    const objs = tile(['#777777']);
    // Road wear binds per-tile ground-AO uniforms after attach.
    objs[0].materials[0].userData = { ...objs[0].materials[0].userData, roadWear: 1 };
    const a = await deserializeObjectsSliced(objs, noYield, 12, true);
    const b = await deserializeObjectsSliced(objs, noYield, 12, true);
    expect(mats(a.group)[0]).not.toBe(mats(b.group)[0]);
    expect(mats(a.group)[0].userData.groundAOUniforms).toBeTruthy();
    expect(sharedTileMaterialStats().entries).toBe(0);
  });
});
