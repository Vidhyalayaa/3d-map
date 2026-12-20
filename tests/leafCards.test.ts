import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CARD_MAX_TREES, CARD_NAME, CARD_RADIUS, CARDS_PER_TREE, LeafCardLod, leafCardGeometry, patchLeafCard } from '../src/scene/leafCards';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';
import { prepareSpatialGraphics } from '../src/scene/spatialGraphics';
import { buildCity } from '../src/scene/buildCity';
import { generateDemoCity } from '../src/data/demo';
import { bboxAround } from '../src/geo/projection';
import { DEFAULT_LOCATION } from '../src/config';

function cardMesh(positions: [number, number][], hidden: number[] = []) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  patchLeafCard(mat);
  const mesh = new THREE.InstancedMesh(leafCardGeometry(), mat, positions.length);
  const m = new THREE.Matrix4();
  positions.forEach(([x, z], i) => mesh.setMatrixAt(i, hidden.includes(i) ? m.makeScale(0, 0, 0) : m.makeTranslation(x, 0, z)));
  mesh.name = CARD_NAME;
  return mesh;
}

describe('leaf card geometry', () => {
  const g = leafCardGeometry();
  it('two one-sided quads per card, every attribute filled', () => {
    expect(g.getAttribute('position').count).toBe(CARDS_PER_TREE * 12);
    for (const n of ['normal', 'color', 'aCardUv', 'aCardC', 'aCardN']) expect(g.getAttribute(n).count).toBe(CARDS_PER_TREE * 12);
  });
  it('front and back faces share the outward mass normal (no inverted lighting)', () => {
    const nor = g.getAttribute('normal'), ctr = g.getAttribute('aCardC');
    for (let i = 0; i < nor.count; i++) {
      const n = new THREE.Vector3().fromBufferAttribute(nor, i);
      expect(n.length()).toBeCloseTo(1, 5);
      const out = new THREE.Vector3().fromBufferAttribute(ctr, i).sub(new THREE.Vector3(0, 3.6, 0)).normalize();
      expect(n.dot(out)).toBeGreaterThan(0.999);
    }
  });
  it('cards hug the crown: inside its envelope, mostly above the skirt', () => {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.min.y).toBeGreaterThan(1.5);
    expect(b.max.y).toBeLessThan(7);
    expect(Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)).toBeLessThan(3.6);
  });
  it('is deterministic', () => {
    expect(Array.from(leafCardGeometry().getAttribute('position').array)).toEqual(Array.from(g.getAttribute('position').array));
  });
});

describe('LeafCardLod', () => {
  const scene = () => new THREE.Scene();
  it('draws only the near, visible trees, nearest first', () => {
    const s = scene();
    const mesh = cardMesh([[200, 0], [5, 0], [0, 0], [CARD_RADIUS + 10, 0]], [2]);
    s.add(mesh);
    const lod = new LeafCardLod();
    lod.register(s);
    expect(mesh.count).toBe(0); // nothing drawn before the first update
    lod.update(new THREE.Vector3(0, 1.7, 0));
    expect(mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBe(5);
  });
  it('a high map camera draws no cards', () => {
    const s = scene();
    const mesh = cardMesh([[0, 0], [3, 3]]);
    s.add(mesh);
    const lod = new LeafCardLod();
    lod.register(s);
    lod.update(new THREE.Vector3(0, 250, 0));
    expect(mesh.count).toBe(0);
  });
  it('caps each mesh at CARD_MAX_TREES, keeping the nearest', () => {
    const s = scene();
    const pts: [number, number][] = [];
    for (let i = 0; i < CARD_MAX_TREES + 80; i++) pts.push([Math.cos(i) * (i * 0.15), Math.sin(i) * (i * 0.15)]);
    const mesh = cardMesh(pts);
    s.add(mesh);
    const lod = new LeafCardLod();
    lod.register(s);
    lod.update(new THREE.Vector3(0, 1.7, 0));
    expect(mesh.count).toBe(CARD_MAX_TREES);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    let maxD = 0;
    for (let k = 0; k < mesh.count; k++) { mesh.getMatrixAt(k, m); maxD = Math.max(maxD, p.setFromMatrixPosition(m).length()); }
    expect(maxD).toBeLessThanOrEqual((CARD_MAX_TREES - 1) * 0.15 + 1e-6);
  });
  it('repacks only after the camera moves, and forgets unregistered tiles', () => {
    const s = scene();
    const tile = new THREE.Group();
    const mesh = cardMesh([[0, 0], [20, 0]]);
    tile.add(mesh); s.add(tile);
    const lod = new LeafCardLod();
    lod.register(tile);
    lod.update(new THREE.Vector3(0, 1.7, 0));
    expect(lod.drawn).toBe(2);
    mesh.count = 0;
    lod.update(new THREE.Vector3(1, 1.7, 0)); // < repack distance: untouched
    expect(mesh.count).toBe(0);
    lod.unregister(tile);
    lod.update(new THREE.Vector3(50, 1.7, 0));
    expect(lod.drawn).toBe(0);
  });
});

describe('leaf cards in the pipeline', () => {
  it('the leaf-card patch survives worker serialisation', () => {
    const g = new THREE.Group();
    g.add(cardMesh([[0, 0]]));
    const back = deserializeObjects(serializeObject(g).objects).getObjectByName(CARD_NAME) as THREE.InstancedMesh;
    const mat = back.material as THREE.Material;
    expect(mat.userData.leafCard).toBe(1);
    expect(mat.userData.leafCardPatched).toBe(true);
    expect(mat.customProgramCacheKey()).toContain('leafCard');
  });
  it('a built (count 0) card mesh still draws its near trees after registering', () => {
    const s = new THREE.Scene();
    const mesh = cardMesh([[3, 0], [400, 0]]);
    mesh.count = 0;
    s.add(mesh);
    const lod = new LeafCardLod();
    lod.register(s);
    lod.update(new THREE.Vector3(0, 1.7, 0));
    expect(mesh.count).toBe(1);
    expect(mesh.frustumCulled).toBe(false);
  });
  it('spatial batching never splits the card mesh into cells', async () => {
    const root = new THREE.Group();
    const pts: [number, number][] = [];
    for (let i = 0; i < 60; i++) pts.push([(i % 10) * 220 - 1000, Math.floor(i / 10) * 300 - 900]);
    root.add(cardMesh(pts));
    await prepareSpatialGraphics(root);
    const found: THREE.Object3D[] = [];
    root.traverse((o) => { if (o.name === CARD_NAME) found.push(o); });
    expect(found).toHaveLength(1);
  });
  it('the demo city ships one card instance per crown', () => {
    const built = buildCity(generateDemoCity(bboxAround(DEFAULT_LOCATION.lon, DEFAULT_LOCATION.lat, 400)));
    const crowns = built.group.getObjectByName('crowns') as THREE.InstancedMesh;
    const cards = built.group.getObjectByName(CARD_NAME) as THREE.InstancedMesh;
    expect(cards).toBeTruthy();
    expect(cards.count).toBe(0); // nothing drawn until LeafCardLod picks near trees
    expect(cards.instanceMatrix.count).toBe(crowns.count);
    expect(cards.castShadow).toBe(false);
    expect(Array.from(cards.instanceMatrix.array)).toEqual(Array.from(crowns.instanceMatrix.array));
  }, 60000);
});
