import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildingFromOsm } from '../src/data/buildings';
import { LocalProjection } from '../src/geo/projection';
import { ARCHETYPE_CODE, HEIGHT_SOURCE_CODE, buildBuildings, seedParts } from '../src/scene/buildings';
import { DetailCollector } from '../src/scene/details';
import { MeshBuilder, type XZ } from '../src/scene/geometry';
import { buildRoof } from '../src/scene/roofs';

const rotated = (w: number, l: number, deg: number): XZ[] => {
  const a = (deg * Math.PI) / 180;
  return [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]].map(([x, z]) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]);
};

const internals = (c: DetailCollector) => c as unknown as {
  pillars: unknown[]; stairs: unknown[]; pots: unknown[]; houseFronts: number; slabs: unknown[];
};

describe('DETAIL ROUND 1 — archetype-aware aSeed packing', () => {
  it('round-trips source + material + archetype + fraction', () => {
    const frac = 0.4242;
    for (const [arch, archCode] of Object.entries(ARCHETYPE_CODE)) {
      for (const [src, srcCode] of Object.entries(HEIGHT_SOURCE_CODE)) {
        for (const matCode of [0, 1, 2, 3]) {
          const seed = srcCode + 4 * matCode + 16 * archCode + frac;
          const p = seedParts(seed);
          expect(p.source, `${arch}/${src}`).toBe(srcCode);
          expect(p.material, `${arch}/${src}`).toBe(matCode);
          expect(p.archetype, `${arch}/${src}`).toBe(archCode);
          expect(p.frac).toBeCloseTo(frac, 6);
        }
      }
    }
  });

  it('buildBuildings writes the archetype into the geometry aSeed', () => {
    const bbox = { south: 21, west: 105.8, north: 21.001, east: 105.801 };
    const proj = new LocalProjection(bbox);
    const ring = rotated(9, 11, 0).map(([x, z]) => proj.unproject(x, z));
    const b = buildingFromOsm('way/7', [ring], { building: 'detached', 'building:levels': '3', 'building:material': 'brick' });
    expect(b.archetype).toBe('villa');
    const res = buildBuildings([b], proj, { roadDistance: () => 5, exactOnly: true });
    const seeds = res.mesh.geometry.getAttribute('aSeed') as THREE.BufferAttribute;
    const p = seedParts(seeds.getX(0));
    expect(p.source).toBe(HEIGHT_SOURCE_CODE.osm);
    expect(p.material).toBe(2); // brick
    expect(p.archetype).toBe(ARCHETYPE_CODE.villa);
  });
});

describe('DETAIL ROUND 1 — detached-house frontage', () => {
  const a: XZ = [0, 0];
  const b: XZ = [8, 0];

  it('houseFront is deterministic and adds porch + steps + pillars', () => {
    const c1 = new DetailCollector();
    const c2 = new DetailCollector();
    c1.houseFront(a, b, 3, 3.3, 424242);
    c2.houseFront(a, b, 3, 3.3, 424242);
    expect(c1.count).toBe(c2.count);
    expect(c1.count).toBeGreaterThanOrEqual(5); // canopy + 2 pillars + 2 steps
    expect(internals(c1).pillars.length).toBe(2);
  });

  it('houseFront respects the front-length gate and the hard cap', () => {
    const c = new DetailCollector();
    c.houseFront([0, 0], [2, 0], 3, 3.3, 1); // too narrow
    expect(c.count).toBe(0);
    for (let i = 0; i < 700; i++) c.houseFront(a, b, 2, 3.3, i * 7919 + 13);
    expect(internals(c).houseFronts).toBe(600);
    const atCap = c.count;
    for (let i = 0; i < 50; i++) c.houseFront(a, b, 2, 3.3, 999999 + i);
    expect(c.count).toBe(atCap); // capped: no further growth
  });

  it('single-storey houses get no balcony slabs', () => {
    const c = new DetailCollector();
    for (let i = 0; i < 40; i++) c.houseFront(a, b, 1, 3.3, i * 104729 + 7);
    expect(internals(c).slabs.length).toBe(0);
  });

  it('villa buildings gain frontage detail through buildBuildings', () => {
    const bbox = { south: 21, west: 105.8, north: 21.001, east: 105.801 };
    const proj = new LocalProjection(bbox);
    const ring = rotated(9, 11, 0).map(([x, z]) => proj.unproject(x, z));
    const villa = buildingFromOsm('way/8', [ring], { building: 'detached', 'building:levels': '2' });
    expect(villa.archetype).toBe('villa');
    const res = buildBuildings([villa], proj, { roadDistance: () => 5 });
    const boxes = res.details.getObjectByName('detail-boxes') as THREE.InstancedMesh;
    expect(boxes).toBeTruthy();
    expect(boxes.count).toBeGreaterThanOrEqual(5);
  });
});

describe('DETAIL ROUND 1 — external staircases', () => {
  const a: XZ = [0, 0];
  const b: XZ = [6, 0];

  it('places on a hash subset, deterministically, within the cap', () => {
    const c1 = new DetailCollector();
    const c2 = new DetailCollector();
    for (let i = 0; i < 200; i++) {
      c1.externalStair(a, b, 3.3, i * 31337 + 5);
      c2.externalStair(a, b, 3.3, i * 31337 + 5);
    }
    expect(c1.count).toBe(c2.count);
    const placed = internals(c1).stairs.length / 2;
    expect(placed).toBeGreaterThan(20); // ~28% of 200
    expect(placed).toBeLessThan(90);
    for (let i = 0; i < 2000; i++) c1.externalStair(a, b, 3.3, i * 6151 + 3);
    expect(internals(c1).stairs.length).toBeLessThanOrEqual(600); // MAX_STAIRS × 2 boxes
  });
});

describe('DETAIL ROUND 1 — balcony pots + rooftop density trims', () => {
  it('pots are capped and deterministic', () => {
    const c = new DetailCollector();
    for (let i = 0; i < 400; i++) c.balconies([0, 0], [6, 0], 6, 3.3, i * 7919 + 1);
    expect(internals(c).pots.length).toBeLessThanOrEqual(250);
    expect(internals(c).pots.length).toBeGreaterThan(0);
  });

  it('tank/dish geometries carry the trimmed triangle counts', () => {
    const c = new DetailCollector();
    const facade = new THREE.Color('#f0e6d2');
    for (let i = 0; i < 60; i++) c.rooftop([0, 0], [0, 6], 0, 7, facade, i * 104729 + 11, true);
    const g = c.build();
    const tris = (name: string) => {
      const m = g.getObjectByName(name) as THREE.InstancedMesh;
      expect(m, name).toBeTruthy();
      const geo = m.geometry;
      return (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
    };
    expect(tris('detail-black-tanks')).toBe(20); // 5-segment cylinder (QR2 trim, was 24)
    expect(tris('detail-tanks')).toBe(20); // 5-segment cylinder (QR2 trim, was 24)
    expect(tris('detail-dishes')).toBe(15); // 5×2 sphere cap (QR2 trim, was 30)
  });
});

describe('DETAIL ROUND 1 — ridge caps', () => {
  it('gabled roofs gain ridge-cap triangles with upward normals', () => {
    const mb = new MeshBuilder();
    buildRoof(mb, { shape: 'gabled', rings: [rotated(6, 12, 20)], y: 10, roof: new THREE.Color('#c44536'), facade: new THREE.Color('#f4b6c2') });
    // 4 slope + 2 gable + 2 underside + 4 ridge-cap triangles.
    expect(mb.positions.length / 9).toBe(12);
    const ny = mb.normals.filter((_, i) => i % 3 === 1);
    expect(ny.filter((v) => v < -0.99).length).toBe(6); // underside unchanged
  });
});
