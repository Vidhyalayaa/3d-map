import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { BAZAAR_RADIUS, bazaarCentre, inBazaar } from '../src/scene/bazaar';
import { DetailCollector } from '../src/scene/details';
import type { RoadPath } from '../src/scene/roads';
import { Traffic } from '../src/scene/traffic';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

function house(id: string, cx: number, cz: number): Building {
  const w = 6, d = 10;
  return {
    id,
    polygon: [[ll(cx - w / 2, cz - d / 2), ll(cx + w / 2, cz - d / 2), ll(cx + w / 2, cz + d / 2), ll(cx - w / 2, cz + d / 2)]],
    height: 7,
    minHeight: 0,
    kind: 'yes',
    roof: 'flat',
    archetype: 'tube',
    heightSource: 'heuristic',
    footprintSource: 'demo',
  };
}

function road(id: string, name: string | undefined, pts: [number, number][]): Road {
  return {
    id,
    name,
    line: pts.map(([x, z]) => ll(x, z)),
    cls: 'residential',
    width: 6.6,
    lanes: 2,
    oneway: false,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

function city(over: Partial<CityData>): CityData {
  return {
    bbox,
    buildings: [],
    roads: [],
    rails: [],
    areas: [],
    waterways: [],
    trees: [],
    pois: [],
    source: 'test',
    ...over,
  };
}

/** 130 tube houses on a 12 m grid around the origin (all inside one 150 m disc). */
function denseHouses(): Building[] {
  const out: Building[] = [];
  for (let i = 0; i < 130; i++) out.push(house(`h/${i}`, (i % 13) * 12 - 72, Math.floor(i / 13) * 12 - 54));
  return out;
}

describe('bazaar band (MAH-001)', () => {
  it('anchors on galli-named roads in a dense cluster', () => {
    const data = city({ buildings: denseHouses(), roads: [road('r1', 'सडक ४', [[-80, 0], [0, 0], [80, 0]])] });
    const c = bazaarCentre(data, proj);
    expect(c).not.toBeNull();
    expect(Math.hypot(c![0], c![1])).toBeLessThan(80);
  });

  it('returns null without a galli name or marketplace POI', () => {
    const data = city({ buildings: denseHouses(), roads: [road('r1', 'Main Road', [[-80, 0], [80, 0]])] });
    expect(bazaarCentre(data, proj)).toBeNull();
  });

  it('returns null when the cluster is too sparse', () => {
    const data = city({ buildings: denseHouses().slice(0, 50), roads: [road('r1', 'सडक ४', [[-80, 0], [80, 0]])] });
    expect(bazaarCentre(data, proj)).toBeNull();
  });

  it('anchors on a marketplace POI when present', () => {
    const data = city({
      buildings: denseHouses(),
      pois: [{ id: 'mkt', pos: ll(0, 0), name: 'Vegetable Market', kind: 'marketplace' }],
    });
    const c = bazaarCentre(data, proj);
    expect(c).not.toBeNull();
    expect(Math.hypot(c![0], c![1])).toBeLessThan(80);
  });

  it('inBazaar respects the radius and a null centre', () => {
    expect(inBazaar(0, 0, [0, 0])).toBe(true);
    expect(inBazaar(BAZAAR_RADIUS, 0, [0, 0])).toBe(true);
    expect(inBazaar(BAZAAR_RADIUS + 1, 0, [0, 0])).toBe(false);
    expect(inBazaar(0, 0, null)).toBe(false);
  });
});

describe('MAH-001 deep shopfront detail', () => {
  const a: [number, number] = [0, 0];
  const b: [number, number] = [6, 0];

  it('deep shopFront adds threshold + light fixtures, non-deep does not', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const plain = new DetailCollector();
      plain.shopFront(a, b, seed * 7919, true, false);
      const deep = new DetailCollector();
      deep.shopFront(a, b, seed * 7919, true, true);
      // Deep adds 1 threshold + 2 fixtures; it may skip the awning (-1).
      expect(deep.count).toBeGreaterThanOrEqual(plain.count + 2);
      expect(deep.count).toBeLessThanOrEqual(plain.count + 3);
    }
  });

  it('rollerShutter reports placement and is deterministic', () => {
    let placed = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const c1 = new DetailCollector();
      const c2 = new DetailCollector();
      const r1 = c1.rollerShutter(a, b, seed * 104729, true);
      const r2 = c2.rollerShutter(a, b, seed * 104729, true);
      expect(r1).toBe(r2);
      expect(c1.count).toBe(c2.count);
      if (r1) placed++;
    }
    // About half the shops get a shutter; both outcomes must occur.
    expect(placed).toBeGreaterThan(5);
    expect(placed).toBeLessThan(45);
  });

  it('displayWindow adds a frame + glass pair', () => {
    const c = new DetailCollector();
    const before = c.count;
    c.displayWindow(a, b, 12345);
    expect(c.count).toBe(before + 2);
  });

  it('deep rooftop never removes detail (clothesline is additive)', () => {
    const facade = new THREE.Color('#f0e6d2');
    let plainTotal = 0, deepTotal = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const plain = new DetailCollector();
      plain.rooftop([0, 0], [0, 5], 0, 7, facade, seed * 31337, false);
      const deep = new DetailCollector();
      deep.rooftop([0, 0], [0, 5], 0, 7, facade, seed * 31337, true);
      expect(deep.count).toBeGreaterThanOrEqual(plain.count);
      plainTotal += plain.count;
      deepTotal += deep.count;
    }
    expect(deepTotal).toBeGreaterThan(plainTotal);
  });

  it('non-deep output is unchanged by the deep parameters existing', () => {
    const c1 = new DetailCollector();
    const c2 = new DetailCollector();
    for (let seed = 1; seed <= 30; seed++) {
      c1.shopFront(a, b, seed * 5557, true);
      c1.rollerShutter(a, b, seed * 5557);
      c2.shopFront(a, b, seed * 5557, true, false);
      c2.rollerShutter(a, b, seed * 5557, false);
    }
    expect(c1.count).toBe(c2.count);
  });
});

function path(id: string, pts: [number, number][]): RoadPath {
  // Traffic samples the path "midpoint" as pts[floor(n/2)] (existing
  // convention), so test paths carry a real middle vertex.
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return {
    road: { id, cls: 'residential', width: 6.6, lanes: 2, oneway: false, bridge: false, tunnel: false },
    pts,
    heights: pts.map(() => 0),
    dist,
    length: dist[dist.length - 1],
  } as RoadPath;
}

function walkerTotal(t: Traffic): number {
  return t.walkers.reduce((s, m) => s + (m ? m.count : 0), 0);
}

function vehicleTotal(t: Traffic): number {
  return [...t.bodies.values()].reduce((s, m) => s + m.count, 0);
}

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

describe('MAH-001 bazaar people & vehicles', () => {
  // Path A runs through the origin (band centre), path B is 1 km east.
  const paths = () => [path('a', [[-200, 0], [0, 0], [200, 0]]), path('b', [[800, 0], [1000, 0], [1200, 0]])];

  it('band streets carry more pedestrians and vehicles than without a band', () => {
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null);
    const band = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0]);
    try {
      expect(walkerTotal(band)).toBeGreaterThan(walkerTotal(plain));
      expect(vehicleTotal(band)).toBeGreaterThan(vehicleTotal(plain));
    } finally {
      dispose(plain);
      dispose(band);
    }
  });

  it('band pedestrians keep to the tight galli footpath line', () => {
    const band = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0]);
    try {
      band.update(0);
      const m4 = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      let checked = 0;
      for (const mesh of band.walkers) {
        if (!mesh) continue;
        for (let k = 0; k < mesh.count; k++) {
          mesh.getMatrixAt(k, m4);
          pos.setFromMatrixPosition(m4);
          if (Math.abs(pos.x) > 200) continue; // path B walkers
          // Band lateral = width/2 + 0.3…0.9 = 3.6…4.2 m from the centreline.
          expect(Math.abs(pos.z)).toBeGreaterThanOrEqual(3.6 - 1e-6);
          expect(Math.abs(pos.z)).toBeLessThanOrEqual(4.2 + 1e-6);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    } finally {
      dispose(band);
    }
  });

  it('spawn is deterministic for identical inputs', () => {
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0]);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0]);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
      expect(vehicleTotal(t1)).toBe(vehicleTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
