import * as THREE from 'three';
import { rng } from '../data/rand';
import type { AreaFeature, CityData } from '../data/types';
import { bboxSizeMeters, pointInRing, type LocalProjection } from '../geo/projection';
import { flatPolygon, merge, MeshBuilder, ribbon, sampleAlong, type XZ } from './geometry';
import type { RoadPath } from './roads';
import type { SpatialGrid } from './spatial';

const AREA_COLORS: Record<AreaFeature['kind'], string> = {
  water: '#4d7d96',
  park: '#5d8a48',
  grass: '#74985a',
  forest: '#40683a',
  plaza: '#cbbfa4',
  parking: '#a49d90',
};
/** Dusty Terai ground: dry earth / packed dirt, not cream diorama. */
export const GROUND_COLOR = '#c9b995';

export interface LandscapeResult {
  group: THREE.Group;
  water: THREE.Mesh | null;
  treeCount: number;
  lamps: THREE.InstancedMesh | null;
  lampBulbs: THREE.InstancedMesh | null;
}

export function buildLandscape(
  data: CityData,
  proj: LocalProjection,
  roads: RoadPath[],
  footprints: SpatialGrid<XZ[]>,
  lampSpots: number[][],
): LandscapeResult {
  const group = new THREE.Group();
  group.name = 'landscape';
  const { width, depth } = bboxSizeMeters(data.bbox);

  // Ground slab with a little thickness so the model reads as a "tiny" diorama.
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(width, 6, depth).translate(0, -3.01, 0),
    [
      ...Array(2).fill(new THREE.MeshLambertMaterial({ color: '#b9a98a' })),
      new THREE.MeshLambertMaterial({ color: GROUND_COLOR, depthWrite: false }),
      ...Array(3).fill(new THREE.MeshLambertMaterial({ color: '#b9a98a' })),
    ],
  );
  slab.renderOrder = -10;
  slab.receiveShadow = true;
  slab.name = 'ground';
  group.add(slab);

  // Areas: green first, water on top.
  const greens: THREE.BufferGeometry[] = [];
  const waters: THREE.BufferGeometry[] = [];
  const parkRings: XZ[][] = [];
  for (const a of data.areas) {
    const rings = a.polygon.map((r) => r.map((p) => proj.project(p)));
    const g = flatPolygon(rings, 0, AREA_COLORS[a.kind]);
    if (!g) continue;
    (a.kind === 'water' ? waters : greens).push(g);
    if (a.kind === 'park' || a.kind === 'forest') parkRings.push(rings[0]);
  }
  const wb = new MeshBuilder().setColor(AREA_COLORS.water);
  for (const w of data.waterways) {
    const pts = w.line.map((p) => proj.project(p));
    ribbon(wb, pts, pts.map(() => 0), w.width);
  }
  if (!wb.empty) waters.push(wb.build());

  const greenGeo = merge(greens);
  if (greenGeo) {
    const m = new THREE.Mesh(greenGeo, new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }));
    m.renderOrder = -9;
    m.receiveShadow = true;
    m.name = 'greens';
    group.add(m);
  }
  let water: THREE.Mesh | null = null;
  const waterGeo = merge(waters);
  if (waterGeo) {
    water = new THREE.Mesh(
      waterGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.1, depthWrite: false }),
    );
    water.renderOrder = -8;
    water.receiveShadow = true;
    water.name = 'water';
    group.add(water);
  }

  // Trees: OSM trees + rows along roads + scatter in parks.
  const r = rng(1234);
  const spots: [number, number, number][] = [];
  const free = (x: number, z: number, margin = 1.5) =>
    Math.abs(x) < width / 2 - 2 && Math.abs(z) < depth / 2 - 2 && !footprints.contains(x, z, margin);
  const onRoad = roadMask(roads);
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    if (free(x, z, 0)) spots.push([x, z, 0.8 + r() * 0.6]);
  }
  for (const p of roads) {
    const c = p.road.cls;
    if (c === 'path' || c === 'service' || p.heights.some((h) => h > 0.5)) continue;
    const step = c === 'residential' ? 16 : 12;
    sampleAlong(p.pts, step, (x, z, dx, dz) => {
      for (const side of [-1, 1]) {
        // Irregular gaps: real Mahendranagar roadsides are not a planted avenue grid.
        if (r() < 0.38) continue;
        const off = side * (p.road.width / 2 + 1.4 + r() * 2.2);
        const tx = x - dz * off;
        const tz = z + dx * off;
        if (free(tx, tz) && !onRoad(tx, tz)) spots.push([tx, tz, 0.7 + r() * 0.5]);
      }
    });
  }
  for (const ring of parkRings) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const n = Math.min(400, ((maxX - minX) * (maxZ - minZ)) / 120);
    for (let i = 0; i < n; i++) {
      const x = minX + r() * (maxX - minX);
      const z = minZ + r() * (maxZ - minZ);
      if (pointInRing(x, z, ring) && free(x, z) && !onRoad(x, z)) spots.push([x, z, 0.8 + r() * 0.7]);
    }
  }
  const trees = buildTrees(spots, r);
  if (trees) group.add(trees);

  // Street lamps: thin posts plus emissive bulbs that only show at night.
  let lamps: THREE.InstancedMesh | null = null;
  let lampBulbs: THREE.InstancedMesh | null = null;
  const lampList = lampSpots.filter(([x, , z]) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2 && !footprints.contains(x, z, 0));
  if (lampList.length) {
    const post = new THREE.CylinderGeometry(0.08, 0.1, 6, 5).translate(0, 3, 0);
    const bulb = new THREE.SphereGeometry(0.35, 6, 4);
    lamps = new THREE.InstancedMesh(post, new THREE.MeshLambertMaterial({ color: '#55585f' }), lampList.length);
    lampBulbs = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.8, 1.4), toneMapped: false }), lampList.length);
    const m = new THREE.Matrix4();
    // Spots store travel direction × side; (oz, -ox) points back towards the carriageway.
    lampList.forEach(([x, y, z, ox, oz], i) => {
      lamps!.setMatrixAt(i, m.makeTranslation(x, y, z));
      lampBulbs!.setMatrixAt(i, m.makeTranslation(x + oz * 1.2, y + 6, z - ox * 1.2));
    });
    lamps.name = 'lamps';
    lampBulbs.name = 'lampBulbs';
    lampBulbs.visible = false;
    group.add(lamps, lampBulbs);
  }

  return { group, water, treeCount: spots.length, lamps, lampBulbs };
}

/** Coarse raster of road surfaces so trees are not planted on the carriageway. */
function roadMask(roads: RoadPath[]): (x: number, z: number) => boolean {
  const cell = 2;
  const set = new Set<string>();
  for (const p of roads) {
    if (p.heights.some((h) => h > 0.5)) continue;
    const half = p.road.width / 2;
    sampleAlong(p.pts, cell, (x, z, dx, dz) => {
      for (let o = -half; o <= half; o += cell) {
        set.add(`${Math.round((x - dz * o) / cell)},${Math.round((z + dx * o) / cell)}`);
      }
    }, 0);
  }
  return (x, z) => set.has(`${Math.round(x / cell)},${Math.round(z / cell)}`);
}

/**
 * Crown geometry with a position-keyed radial jitter: a perfect icosahedron reads as a cut gem — identical
 * silhouette at every rotation. Displacing each vertex along its own
 * radius by a hash of its position (shared corners move together, so
 * no cracks) gives an organic blob; per-instance rotation and scale
 * then make every tree read differently. Same face count as before.
 */
function jitteredCrown(radius: number): THREE.IcosahedronGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 0);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = Math.round(v.x * 500) * 73856093 ^ Math.round(v.y * 500) * 19349663 ^ Math.round(v.z * 500) * 83492791;
    const h = ((key >>> 0) % 1000) / 1000;
    v.multiplyScalar(1 + (h - 0.5) * 0.36);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/**
 * Terai tree species mix (realism pass, 10 Dec 2026, Google Earth-style
 * tilted satellite reference): Mahendranagar is not one lollipop tree
 * repeated. Yards and roadsides mix broad mango/peepal shade crowns,
 * round neem-like crowns, slim eucalyptus/ashoka columns and small
 * banana/papaya-scale trees, in deep dusty greens. Four instanced
 * crown geometries keep the draw-call count flat.
 */
function buildTrees(spots: [number, number, number][], r: () => number): THREE.Group | null {
  if (!spots.length) return null;
  const g = new THREE.Group();
  g.name = 'trees';
  // kind: 0 broad shade (mango/peepal), 1 round (neem), 2 slim column, 3 small yard tree
  const kinds = spots.map(() => {
    const v = r();
    return v < 0.34 ? 0 : v < 0.68 ? 1 : v < 0.84 ? 2 : 3;
  });
  const crownGeos = [
    jitteredCrown(2.6).scale(1.25, 0.62, 1.25).translate(0, 5.2, 0),
    jitteredCrown(2.0).scale(1, 0.88, 1).translate(0, 4.6, 0),
    jitteredCrown(1.35).scale(0.72, 1.5, 0.72).translate(0, 5.6, 0),
    jitteredCrown(1.25).scale(1.1, 0.8, 1.1).translate(0, 2.9, 0),
  ];
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, 3.4, 5).translate(0, 1.7, 0);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#5d4630' }), spots.length);
  const greens = ['#2e5d2a', '#386b31', '#447a38', '#527f3d', '#2a5228', '#5d8a45', '#6b8f4a', '#3d6b35'].map((c) => new THREE.Color(c));
  const crownMeshes = crownGeos.map((geo, kind) => {
    const n = kinds.filter((k) => k === kind).length;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ flatShading: true }), Math.max(n, 1));
    mesh.name = kind === 0 ? 'crowns' : `crowns-${kind}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = n;
    return mesh;
  });
  const counters = [0, 0, 0, 0];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  spots.forEach(([x, z, k], i) => {
    const kind = kinds[i];
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
    // Broad shade trees grow genuinely large; small yard trees stay small.
    const base = kind === 0 ? k * (1.05 + r() * 0.55) : kind === 3 ? k * 0.75 : k;
    const kx = base * (0.9 + r() * 0.25);
    s.set(kx, base * (0.9 + r() * 0.35), kx * (0.9 + r() * 0.25));
    p.set(x, 0, z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    const idx = counters[kind]++;
    crownMeshes[kind].setMatrixAt(idx, m);
    crownMeshes[kind].setColorAt(idx, greens[Math.floor(r() * greens.length)]);
  });
  trunks.name = 'trunks';
  trunks.castShadow = true;
  g.add(trunks, ...crownMeshes.filter((mesh) => mesh.count > 0));
  return g;
}
