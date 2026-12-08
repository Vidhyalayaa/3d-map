import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Traffic, markPackedUpdate, tierForDistance } from '../src/scene/traffic';
import { createLampPools } from '../src/scene/nightLights';
import { deserializeObjects, deserializeObjectsSliced, serializeObject } from '../src/scene/serialize';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

// SMOOTHNESS ROUND (2026-12-08): "everything should be made more smooth".
// Guards: distance tiers, packed-front buffer uploads, one lamp-pool draw
// call, time-sliced deserialize, and tiered traffic still moving/being
// drawn (no content removed to gain speed).

function path(id: string, pts: [number, number][], cls: RoadClass = 'primary', width = 12): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

describe('Smoothness Round — tiers and packed uploads', () => {
  it('tierForDistance: full / half / quarter by radius', () => {
    expect(tierForDistance(0, 160, 340)).toBe(1);
    expect(tierForDistance(160, 160, 340)).toBe(1);
    expect(tierForDistance(161, 160, 340)).toBe(2);
    expect(tierForDistance(340, 160, 340)).toBe(2);
    expect(tierForDistance(341, 160, 340)).toBe(4);
    expect(tierForDistance(5000, 160, 340)).toBe(4);
  });

  it('markPackedUpdate uploads only the packed front', () => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(16 * 100), 16);
    markPackedUpdate(attr, 16 * 7);
    expect(attr.updateRanges).toEqual([{ start: 0, count: 16 * 7 }]);
    expect(attr.version).toBeGreaterThan(0);
    // A later, smaller pack replaces (never accumulates) the range.
    markPackedUpdate(attr, 16 * 3);
    expect(attr.updateRanges).toEqual([{ start: 0, count: 16 * 3 }]);
    // Nothing packed: no upload queued at all.
    const v = attr.version;
    markPackedUpdate(attr, 0);
    expect(attr.updateRanges).toEqual([]);
    expect(attr.version).toBe(v);
  });

  it('lamp pools are ONE instanced mesh with every lamp kept', () => {
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2), new THREE.MeshBasicMaterial(), 500);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 500; i++) {
      m.makeTranslation((i % 25) * 40 - 500, 6, Math.floor(i / 25) * 40 - 400);
      bulbs.setMatrixAt(i, m);
    }
    const group = createLampPools(bulbs);
    expect(group.children.length).toBe(1);
    const pools = group.children[0] as THREE.InstancedMesh;
    expect(pools.name).toBe('lampPools');
    expect(pools.count).toBe(500);
    expect(group.userData.material).toBe(pools.material);
  });

  it('sliced deserialize yields and matches the synchronous result', async () => {
    const root = new THREE.Group();
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#aabbcc' }));
      mesh.name = `box-${i}`;
      mesh.position.set(i * 2, 0, 0);
      root.add(mesh);
    }
    const { objects } = serializeObject(root);
    let yields = 0;
    const { group, maxSliceMs } = await deserializeObjectsSliced(objects, async () => { yields++; }, 0);
    expect(yields).toBeGreaterThan(0);
    expect(maxSliceMs).toBeGreaterThanOrEqual(0);
    const sync = deserializeObjects(objects);
    expect(group.children.map((c) => c.name)).toEqual(sync.children.map((c) => c.name));
    expect(group.children.length).toBe(40);
  });
});

describe('Smoothness Round — tiered traffic still lives', () => {
  const PATHS = [
    path('s/a', [[-600, 0], [600, 0]]),
    path('s/b', [[0, -600], [0, 600]], 'residential', 6.6),
  ];

  it('map-mode tiering: far vehicles still move and stay drawn', () => {
    const t = new Traffic(PATHS, [], [], 400, 200);
    t.setHour(12);
    const before = t.debugVehicles().map((v) => v.d);
    expect(before.length).toBeGreaterThan(0);
    // View centre at origin, tight radii: most of the 1.2 km roads tier down.
    for (let f = 0; f < 240; f++) t.update(1 / 60, undefined, undefined, new THREE.Vector3(0, 0, 0), 80, 160);
    const after = t.debugVehicles();
    const moved = after.filter((v, i) => Math.abs(v.d - before[i]) > 0.5 || v.path !== 0).length;
    expect(moved).toBeGreaterThan(before.length * 0.5);
    // Drawing is untouched by tiering: shown vehicles are still packed.
    let packed = 0;
    for (const mesh of t.bodies.values()) packed += mesh.count;
    expect(packed).toBeGreaterThan(0);
    // Walkers still packed every frame (no tier flicker).
    const walkerPacked = t.walkers.reduce((a, w) => a + (w?.count ?? 0), 0);
    expect(walkerPacked).toBeGreaterThan(0);
  });

  it('no-focus update is full-rate (behaviour tests unchanged)', () => {
    const t = new Traffic(PATHS, [], [], 400, 200);
    t.setHour(12);
    for (let f = 0; f < 60; f++) t.update(1 / 60);
    let packed = 0;
    for (const mesh of t.bodies.values()) packed += mesh.count;
    expect(packed).toBeGreaterThan(0);
    expect(t.stats.vehicles).toBeGreaterThan(0);
  });

  it('player-focus quarter tier beyond the draw radius keeps traffic flowing', () => {
    const t = new Traffic(PATHS, [], [], 400, 200);
    t.setHour(12);
    const focus = new THREE.Vector3(0, 0, 0);
    for (let f = 0; f < 240; f++) t.update(1 / 60, focus);
    let packed = 0;
    for (const mesh of t.bodies.values()) packed += mesh.count;
    expect(packed).toBeGreaterThan(0);
    const speeds = t.debugVehicles().map((v) => v.speed);
    expect(speeds.some((s) => s > 1)).toBe(true);
  });
});
