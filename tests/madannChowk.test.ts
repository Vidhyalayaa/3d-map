import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { AreaFeature, CityData, LngLat, Road } from '../src/data/types';
import { LocalProjection, pointInRing } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  inMadannChowk, madannChowkAnchors, madannChowkDistance, madannChowkLayout,
  madannChowkZone, nearestJunction, type MadannChowkZone,
} from '../src/scene/madannChowk';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], name?: string): Road {
  return {
    id,
    line: pts.map(([x, z]) => ll(x, z)),
    cls: 'residential',
    width: 6.6,
    lanes: 2,
    oneway: false,
    layer: 0,
    bridge: false,
    tunnel: false,
    ...(name ? { name } : {}),
  };
}

function grassArea(id: string, pts: [number, number][]): AreaFeature {
  return { id, polygon: [pts.map(([x, z]) => ll(x, z))], kind: 'grass' };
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

/** E–W Airport Rd through the origin + S/N arms sharing the (0,0) vertex. */
const crossRoads: Road[] = [
  road('airport', [[-200, 0], [0, 0], [200, 0]], 'एअरपोर्ट सडक'),
  road('street5', [[0, 0], [0, 150]], 'सडक ५'),
  road('campus', [[0, 0], [0, -120]]),
];

/** Khula Manch candidate: 150×130 m grass NW of the junction. */
const field: [number, number][] = [[-180, -160], [-30, -160], [-30, -30], [-180, -30]];

function chowkCity(pois: CityData['pois'], areas: AreaFeature[] = [grassArea('field', field)]): CityData {
  return city({ roads: crossRoads, areas, pois });
}

const chowkPoi = { id: 'c1', pos: ll(-10, -8), name: 'Madann Chowk', kind: 'attraction' };

describe('MAH-007 anchors (madannChowk.ts)', () => {
  it('returns null anchors without a Madann Chowk POI', () => {
    const a = madannChowkAnchors(chowkCity([]), proj);
    expect(a.chowk).toBeNull();
    expect(a.khulaRing).toBeNull();
  });

  it('classifies the double-n Madann Chowk and the NW grass field', () => {
    const a = madannChowkAnchors(chowkCity([chowkPoi]), proj);
    expect(a.chowk).not.toBeNull();
    expect(a.chowk![0]).toBeCloseTo(-10, 0);
    expect(a.chowk![1]).toBeCloseTo(-8, 0);
    expect(a.khulaRing).not.toBeNull();
    expect(a.khulaRing!.length).toBe(4);
  });

  it('does NOT classify the single-n "Madan Chowk" (the NH01 junction)', () => {
    const a = madannChowkAnchors(chowkCity([{ id: 'n1', pos: ll(-10, -8), name: 'Madan Chowk', kind: 'attraction' }]), proj);
    expect(a.chowk).toBeNull();
    expect(a.khulaRing).toBeNull();
  });

  it('does NOT classify a Madann Chowk pin with no junction nearby', () => {
    const a = madannChowkAnchors(chowkCity([{ id: 'c2', pos: ll(-300, -300), name: 'Madann Chowk', kind: 'attraction' }]), proj);
    expect(a.chowk).toBeNull();
  });

  it('ignores a small grass area as the Khula Manch candidate', () => {
    const small: [number, number][] = [[-60, -50], [-30, -50], [-30, -25], [-60, -25]];
    const a = madannChowkAnchors(chowkCity([chowkPoi], [grassArea('small', small)]), proj);
    expect(a.chowk).not.toBeNull();
    expect(a.khulaRing).toBeNull();
  });
});

describe('MAH-007 zone derivation', () => {
  it('derives the junction node, arms and island from the road graph', () => {
    const a = madannChowkAnchors(chowkCity([chowkPoi]), proj);
    const z = madannChowkZone(chowkCity([chowkPoi]), proj, a);
    expect(z).not.toBeNull();
    expect(z!.junction[0]).toBeCloseTo(0, 0);
    expect(z!.junction[1]).toBeCloseTo(0, 0);
    expect(z!.island[0]).toBeCloseTo(-10, 0);
    expect(z!.islandRadius).toBe(5);
    expect(z!.arms.length).toBe(4);
    const names = z!.arms.map((arm) => arm.name);
    expect(names).toContain('एअरपोर्ट सडक');
    expect(names).toContain('सडक ५');
    expect(z!.khulaRing).not.toBeNull();
  });

  it('finds a geometric crossing when the data has no shared vertex', () => {
    const roads: Road[] = [
      road('ew', [[-200, 0], [200, 0]]),
      road('ns', [[0, -150], [0, 150]]),
    ];
    const j = nearestJunction(city({ roads }), proj, -10, -8);
    expect(j).not.toBeNull();
    expect(j![0]).toBeCloseTo(0, 0);
    expect(j![1]).toBeCloseTo(0, 0);
  });

  it('rejects a zone whose island sits >40 m from the junction', () => {
    const far = { id: 'c3', pos: ll(-45, -30), name: 'Madann Chowk', kind: 'attraction' };
    const a = madannChowkAnchors(chowkCity([far]), proj);
    expect(a.chowk).not.toBeNull(); // within the 60 m anchor gate
    expect(madannChowkZone(chowkCity([far]), proj, a)).toBeNull(); // outside the 40 m island gate
  });

  it('predicates respect the disc and the null zone', () => {
    const a = madannChowkAnchors(chowkCity([chowkPoi]), proj);
    const z = madannChowkZone(chowkCity([chowkPoi]), proj, a);
    expect(inMadannChowk(0, 0, z)).toBe(true);
    expect(inMadannChowk(89, 0, z)).toBe(true);
    expect(inMadannChowk(91, 0, z)).toBe(false);
    expect(inMadannChowk(0, 0, null)).toBe(false);
    expect(madannChowkDistance(30, 40, z)).toBeCloseTo(50, 5);
    expect(madannChowkDistance(0, 0, null)).toBe(Infinity);
  });
});

describe('MAH-007 layout', () => {
  const zone: MadannChowkZone = {
    junction: [0, 0],
    island: [-10, -8],
    islandRadius: 5,
    radius: 90,
    arms: [
      { dir: [1, 0], name: 'एअरपोर्ट सडक', cls: 'residential', width: 6.6 },
      { dir: [-1, 0], name: 'एअरपोर्ट सडक', cls: 'residential', width: 6.6 },
      { dir: [0, 1], name: 'सडक ५', cls: 'residential', width: 6.6 },
      { dir: [0, -1], name: null, cls: 'residential', width: 6.6 },
    ],
    khulaRing: field,
  };

  it('places the island, field wall, goalposts and idlers from the zone', () => {
    const lay = madannChowkLayout(zone, 7);
    expect(lay.island).toEqual({ x: -10, z: -8, r: 5 });
    expect(lay.pole).toEqual({ x: -10, z: -8 });
    expect(lay.fieldWall.length).toBeGreaterThan(0);
    for (const w of lay.fieldWall) {
      expect(Math.hypot(w.x - 0, w.z - 0)).toBeLessThanOrEqual(120);
      expect(w.len).toBeGreaterThan(0);
    }
    expect(lay.goalposts.length).toBe(2);
    for (const g of lay.goalposts) expect(pointInRing(g.x, g.z, field)).toBe(true);
    expect(lay.idlerSpots.length).toBe(3);
  });

  it('is deterministic for the same seed', () => {
    expect(madannChowkLayout(zone, 7)).toEqual(madannChowkLayout(zone, 7));
  });

  it('builds no field features without a classified field', () => {
    const lay = madannChowkLayout({ ...zone, khulaRing: null }, 7);
    expect(lay.fieldWall).toEqual([]);
    expect(lay.goalposts).toEqual([]);
    expect(lay.idlerSpots.length).toBe(3);
  });
});

describe('MAH-007 demo build', () => {
  it('builds the Madann Chowk mesh in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const names: string[] = [];
    group.traverse((o) => names.push(o.name));
    expect(names).toContain('detail-madann-chowk');
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
    });
  });
});

function path(id: string, pts: [number, number][]): RoadPath {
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

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

describe('MAH-007 people & vehicles', () => {
  // Path A runs through the bazaar disc (origin), path B is 1 km
  // east (outside everything), path C crosses the chowk disc
  // (junction at x 300). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: MadannChowkZone = {
    junction: [300, 0],
    island: [292, -8],
    islandRadius: 5,
    radius: 90,
    arms: [],
    khulaRing: null,
  };

  function walkersInX(t: Traffic, lo: number, hi: number): number {
    t.update(0);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    let n = 0;
    for (const mesh of t.walkers) {
      if (!mesh) continue;
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, m4);
        pos.setFromMatrixPosition(m4);
        if (pos.x >= lo && pos.x <= hi) n++;
      }
    }
    return n;
  }

  it('junction frontages gain pedestrians; the bazaar disc stays market-dense', () => {
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, null, zone);
    try {
      expect(walkersInX(withZone, 250, 350)).toBeGreaterThan(walkersInX(plain, 250, 350));
      expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(walkersInX(noBand, -200, 200));
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(0);
    } finally {
      dispose(noBand);
      dispose(plain);
      dispose(withZone);
    }
  });

  it('spawn is deterministic for identical inputs', () => {
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, null, zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, null, zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
