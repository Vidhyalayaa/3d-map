// PERF PLAN P1 (docs/PERFORMANCE-PLAN.md): small-feature + fog culling,
// shadow-caster signature, static transform freeze, per-tile realism release.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cullByView, fogCullDistance, freezeStaticTransforms, MIN_FEATURE_PX, prepareSpatialGraphics } from '../src/scene/spatialGraphics';
import { Realism } from '../src/scene/realistic';

function props(name: string, xs: number[], radius = 0.5) {
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(radius, 4, 2), new THREE.MeshLambertMaterial(), xs.length);
  xs.forEach((x, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)));
  mesh.name = name;
  return mesh;
}

describe('perf plan P1 — view culling', () => {
  const box = new THREE.Box3(new THREE.Vector3(1000, 0, -1), new THREE.Vector3(1001, 1, 1));
  const cam = new THREE.Vector3(0, 0, 0);

  it('hides features smaller than the pixel threshold and keeps larger ones', () => {
    // 1000 px per unit at distance 1 → a 0.5 m prop at 1000 m is 0.5 px.
    expect(cullByView(box, 0.5, true, cam, { pxPerUnit: 1000 })).toBe(true);
    // A 5 m feature at the same distance is 5 px.
    expect(cullByView(box, 5, true, cam, { pxPerUnit: 1000 })).toBe(false);
    expect((5 * 1000) / 1000).toBeGreaterThan(MIN_FEATURE_PX);
  });

  it('never size-culls merged geometry of unknown feature size, and is a no-op without a view', () => {
    expect(cullByView(box, Infinity, true, cam, { pxPerUnit: 1000 })).toBe(false);
    expect(cullByView(box, 0.01, true, cam)).toBe(false);
  });

  it('fog-culls only fully fogged materials beyond the widened fog distance', () => {
    expect(cullByView(box, Infinity, true, cam, { fogCullDistance: 900 })).toBe(true);
    expect(cullByView(box, Infinity, false, cam, { fogCullDistance: 900 })).toBe(false);
    expect(cullByView(box, Infinity, true, cam, { fogCullDistance: 1200 })).toBe(false);
  });

  it('widens fog-far by the half-diagonal field of view', () => {
    const d = fogCullDistance(1000, 50, 16 / 9);
    expect(d).toBeGreaterThan(1000);
    // A point at that straight-line distance in the screen corner still has view depth ≥ fog far.
    const tv = Math.tan(THREE.MathUtils.degToRad(25));
    const corner = new THREE.Vector3(tv * 16 / 9, tv, -1).normalize().multiplyScalar(d);
    expect(-corner.z).toBeGreaterThanOrEqual(1000 - 1e-6);
  });

  it('map mode skips sub-pixel far twins and keeps them when close', async () => {
    const root = new THREE.Group();
    root.add(props('street-benches', [10, 600])); // spans two cells → far twin + 2 slices
    const manager = await prepareSpatialGraphics(root);
    const camera = new THREE.PerspectiveCamera(50, 1);
    camera.position.set(300, 3000, 0);
    // Without view inputs the far twin renders (previous behaviour).
    expect(manager.update(camera, false).visible).toBe(1);
    // 0.5 m props ~3 km away at 1000 px/unit are well under a pixel.
    expect(manager.update(camera, false, 220, { pxPerUnit: 1000 }).visible).toBe(0);
    camera.position.set(300, 50, 0);
    expect(manager.update(camera, false, 220, { pxPerUnit: 1000 }).visible).toBe(1);
  });

  it('shadow signature changes only for casters inside the shadow box', async () => {
    const root = new THREE.Group();
    const near = props('street-poles', [10, 20], 2); near.castShadow = true;
    const far = props('street-signs', [2000, 2010], 2); far.castShadow = true;
    root.add(near, far);
    const manager = await prepareSpatialGraphics(root);
    const camera = new THREE.PerspectiveCamera();
    const shadowBox = new THREE.Box3(new THREE.Vector3(-100, -Infinity, -100), new THREE.Vector3(100, Infinity, 100));
    camera.position.set(0, 2, 0);
    manager.update(camera, true, 220, { shadowBox });
    const base = manager.shadowSignature;
    expect(base).not.toBe(0);
    // Walking to the far props toggles their visibility, but they are outside the shadow box.
    camera.position.set(150, 2, 0);
    manager.update(camera, true, 220, { shadowBox });
    expect(manager.shadowSignature).toBe(base);
    // Leaving the near props' radius does change what casts into the box.
    camera.position.set(1900, 2, 0);
    manager.update(camera, true, 220, { shadowBox });
    expect(manager.shadowSignature).not.toBe(base);
  });
});

describe('perf plan P1 — static tiles', () => {
  it('freezes local matrices except live subtrees, keeping world placement', () => {
    const tile = new THREE.Group(); tile.position.set(800, 0, 0); tile.scale.set(1.01, 1, 0.99);
    const roads = new THREE.Group(); roads.position.set(5, 0, 5);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); mesh.position.set(1, 0, 0);
    const park = new THREE.Group(); const gate = new THREE.Object3D(); park.add(gate);
    roads.add(mesh); tile.add(roads, park);
    const frozen = freezeStaticTransforms(tile, new Set([park]));
    expect(frozen).toBe(3);
    expect(mesh.matrixAutoUpdate).toBe(false);
    expect(gate.matrixAutoUpdate).toBe(true);
    expect(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).x).toBeCloseTo((5 + 1) * 1.01 + 800);
    // Gates still swing: their updates apply.
    gate.rotation.y = 1; tile.updateMatrixWorld();
    expect(new THREE.Quaternion().setFromRotationMatrix(gate.matrixWorld).y).not.toBe(0);
  });

  it('realism release frees only the evicted tile and keeps other tiles real', () => {
    const tileA = new THREE.Group(), tileB = new THREE.Group();
    const roadA = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial()); roadA.name = 'roads';
    const roadB = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial()); roadB.name = 'roads';
    tileA.add(roadA); tileB.add(roadB);
    const originalA = roadA.material, originalB = roadB.material;
    const realism = new Realism({} as THREE.WebGLRenderer);
    realism.apply(tileA, tileB);
    const realB = roadB.material as THREE.Material;
    expect(realB).not.toBe(originalB);
    let disposedA = false;
    (roadA.material as THREE.Material).addEventListener('dispose', () => { disposedA = true; });
    let disposedB = false;
    realB.addEventListener('dispose', () => { disposedB = true; });
    realism.release(tileA);
    expect(roadA.material).toBe(originalA);
    expect(roadA.userData.real).toBeUndefined();
    expect(disposedA).toBe(true);
    // Tile B untouched: same real material, not disposed, still tracked for restore().
    expect(roadB.material).toBe(realB);
    expect(disposedB).toBe(false);
    realism.restore();
    expect(roadB.material).toBe(originalB);
  });
});
