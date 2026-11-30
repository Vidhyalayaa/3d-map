import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { AreaFeature, CityData, LngLat, Road } from '../src/data/types';
import { LocalProjection, pointInRing } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  inMahendraParksBand, inStatuePark, inTriangularPark, mahendraParkAnchors,
  mahendraParksZone, mahParksDistance, statueParkLayout, triangularParkLayout,
  type MahendraParksZone,
} from '../src/scene/mahendraParks';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, cls: Road['cls'], pts: [number, number][]): Road {
  return {
    id,
    line: pts.map(([x, z]) => ll(x, z)),
    cls,
    width: 7,
    lanes: 2,
    oneway: false,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

function parkArea(id: string, pts: [number, number][]): AreaFeature {
  return { id, polygon: [pts.map(([x, z]) => ll(x, z))], kind: 'park' };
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

/** Small statue-park rectangle 35 × 25 m at the origin. */
const statueRect: [number, number][] = [[-17.5, -12.5], [17.5, -12.5], [17.5, 12.5], [-17.5, 12.5]];
/** Large triangle ~14,000 m² centred near (0, 300). */
const triRing: [number, number][] = [[-120, 230], [120, 240], [0, 370]];

describe('MAH-006 park anchors (mahendraParks.ts)', () => {
  it('returns all-null anchors without park data', () => {
    const a = mahendraParkAnchors(city({}), proj);
    expect(a.statuePark).toBeNull();
    expect(a.statueRing).toBeNull();
    expect(a.triangularRing).toBeNull();
    expect(a.triangularCentre).toBeNull();
    expect(a.manualPark).toBe(false);
  });

  it('classifies the statue park from its name and adopts its mapped ring', () => {
    const a = mahendraParkAnchors(city({
      areas: [parkArea('p1', statueRect)],
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
    }), proj);
    expect(a.statuePark).not.toBeNull();
    expect(a.statuePark![0]).toBeCloseTo(0, 0);
    expect(a.statuePark![1]).toBeCloseTo(0, 0);
    expect(a.statueRing).not.toBeNull();
    expect(a.statueRing!.length).toBe(4);
  });

  it('does NOT classify the wrong "Mahendranagar Park" pin as the statue park', () => {
    const a = mahendraParkAnchors(city({
      areas: [parkArea('p1', statueRect)],
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendranagar Park', kind: 'park' }],
    }), proj);
    expect(a.statuePark).toBeNull();
  });

  it('keeps the statue anchor without a ring when the mapped area is too small', () => {
    const a = mahendraParkAnchors(city({
      areas: [parkArea('p1', [[-5, -5], [5, -5], [5, 5], [-5, 5]])], // 100 m² < 300 gate
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
    }), proj);
    expect(a.statuePark).not.toBeNull();
    expect(a.statueRing).toBeNull();
  });

  it('classifies the triangular park by size gate and most-trees rule', () => {
    const small: [number, number][] = [[300, 230], [420, 240], [360, 330]]; // ~6,000 m² — below gate
    const a = mahendraParkAnchors(city({
      areas: [parkArea('small', small), parkArea('tri', triRing)],
      trees: [ll(0, 280), ll(-40, 260), ll(40, 260)],
    }), proj);
    expect(a.triangularRing).not.toBeNull();
    expect(a.triangularCentre![1]).toBeCloseTo(280, -1);
  });

  it('prefers the large park area with the most data trees inside', () => {
    const other: [number, number][] = [[-500, 230], [-260, 240], [-380, 370]]; // similar size, no trees
    const a = mahendraParkAnchors(city({
      areas: [parkArea('other', other), parkArea('tri', triRing)],
      trees: [ll(0, 280), ll(-40, 260)],
    }), proj);
    expect(a.triangularCentre![0]).toBeCloseTo(0, -1);
  });

  it('detects park.ts manual features (the snapshot guard)', () => {
    const a = mahendraParkAnchors(city({
      areas: [
        { id: 'manual/star-plaza', polygon: [[ll(0, 0), ll(10, 0), ll(10, 10), ll(0, 10)]], kind: 'plaza' },
        parkArea('tri', triRing),
      ],
    }), proj);
    expect(a.manualPark).toBe(true);
    const zone = mahendraParksZone(city({
      areas: [
        { id: 'manual/star-plaza', polygon: [[ll(0, 0), ll(10, 0), ll(10, 10), ll(0, 10)]], kind: 'plaza' },
        parkArea('tri', triRing),
      ],
    }), proj, a);
    expect(zone).not.toBeNull();
    expect(zone!.triangularLayout).toBe(false); // park.ts builds this park — MAH-006 must not
  });
});

describe('MAH-006 park zones (mahendraParks.ts)', () => {
  it('derives the statue rectangle from the mapped ring bbox', () => {
    const data = city({
      areas: [parkArea('p1', statueRect)],
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
      roads: [road('south', 'residential', [[-100, 20], [100, 20]])],
    });
    const zone = mahendraParksZone(data, proj, mahendraParkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.statue).not.toBeNull();
    expect(zone!.statue!.minX).toBeCloseTo(-17.5, 0);
    expect(zone!.statue!.maxX).toBeCloseTo(17.5, 0);
    expect(zone!.statue!.minZ).toBeCloseTo(-12.5, 0);
    expect(zone!.statue!.maxZ).toBeCloseTo(12.5, 0);
    // Frontage = toward the nearest road (south here).
    expect(zone!.statueFront![1]).toBeGreaterThan(0.9);
    expect(inStatuePark(0, 0, zone)).toBe(true);
    expect(inStatuePark(100, 0, zone)).toBe(false);
  });

  it('falls back to bounding roads when no ring is mapped (S/N/W required, E fallback +20 m)', () => {
    const data = city({
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
      roads: [
        road('south', 'residential', [[-100, 15], [100, 15]]),
        road('north', 'residential', [[-100, -15], [100, -15]]),
        road('west', 'residential', [[-20, -100], [-20, 100]]),
        // no eastern road → anchor + 20 m dirt strip
      ],
    });
    const zone = mahendraParksZone(data, proj, mahendraParkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.statue).not.toBeNull();
    expect(zone!.statue!.minX).toBeCloseTo(-17, 0); // west road -20 + 3 inset
    expect(zone!.statue!.maxX).toBeCloseTo(17, 0); // fallback 20 - 3 inset
    expect(zone!.statue!.minZ).toBeCloseTo(-12, 0);
    expect(zone!.statue!.maxZ).toBeCloseTo(12, 0);
    expect(zone!.statueRing).not.toBeNull(); // rectangle corners stand in as the ring
  });

  it('a missing bounding side means no rectangle (nothing invented)', () => {
    const data = city({
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
      roads: [
        road('south', 'residential', [[-100, 15], [100, 15]]),
        road('west', 'residential', [[-20, -100], [-20, 100]]),
        // no north road
      ],
    });
    const zone = mahendraParksZone(data, proj, mahendraParkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.statue).toBeNull();
    expect(statueParkLayout(zone!, 1)).toBeNull();
  });

  it('sanity gates reject a non-park-sized rectangle', () => {
    const data = city({
      pois: [{ id: 's1', pos: ll(0, 0), name: 'Mahendra Statue Park', kind: 'park' }],
      roads: [
        road('south', 'residential', [[-100, 100], [100, 100]]),
        road('north', 'residential', [[-100, -100], [100, -100]]),
        road('west', 'residential', [[-20, -150], [-20, 150]]),
      ],
    });
    const zone = mahendraParksZone(data, proj, mahendraParkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.statue).toBeNull(); // depth ~194 m > 60 gate
  });

  it('returns null without either park anchor', () => {
    const data = city({});
    expect(mahendraParksZone(data, proj, mahendraParkAnchors(data, proj))).toBeNull();
  });

  it('predicates handle null zones and the surroundings band', () => {
    expect(inStatuePark(0, 0, null)).toBe(false);
    expect(inTriangularPark(0, 0, null)).toBe(false);
    expect(mahParksDistance(0, 0, null)).toBe(Infinity);
    expect(inMahendraParksBand(0, 0, null)).toBe(false);
    const zone: MahendraParksZone = {
      statue: { minX: -17.5, maxX: 17.5, minZ: -12.5, maxZ: 12.5 },
      statueRing: statueRect.map(([x, z]) => [x, z] as [number, number]),
      statueFront: [0, 1],
      triangularRing: triRing.map(([x, z]) => [x, z] as [number, number]),
      triangularCentre: [0, 280],
      triangularLayout: true,
    };
    expect(inTriangularPark(0, 280, zone)).toBe(true);
    expect(mahParksDistance(0, 0, zone)).toBe(0);
    expect(mahParksDistance(-137.5, 0, zone)).toBeCloseTo(120, 0); // 120 m west of the statue rect
    expect(inMahendraParksBand(-137.5, 0, zone)).toBe(true);
    expect(inMahendraParksBand(-200, 0, zone)).toBe(false);
  });
});

describe('MAH-006 park layouts (mahendraParks.ts)', () => {
  const zone: MahendraParksZone = {
    statue: { minX: -17.5, maxX: 17.5, minZ: -12.5, maxZ: 12.5 },
    statueRing: statueRect.map(([x, z]) => [x, z] as [number, number]),
    statueFront: [0, 1],
    triangularRing: triRing.map(([x, z]) => [x, z] as [number, number]),
    triangularCentre: [0, 280],
    triangularLayout: true,
  };

  it('statue layout matches the imagery record and stays inside the rectangle', () => {
    const lay = statueParkLayout(zone, 4242)!;
    expect(lay).not.toBeNull();
    // Imagery inner platform 22.49 m E–W, capped by the frontage.
    expect(lay.platform.len).toBeCloseTo(22.5, 0);
    // Pillar stands at the platform centre.
    expect(lay.pillar.x).toBeCloseTo(lay.platform.x, 5);
    expect(lay.pillar.z).toBeCloseTo(lay.platform.z, 5);
    // Gate on the south frontage (z = maxZ), wall split around it.
    expect(lay.gate.z).toBeCloseTo(12.5, 0);
    expect(lay.wall.length).toBe(5); // 3 full sides + front split in 2
    // Axial path from gate toward the platform (northward).
    expect(lay.path.z).toBeLessThan(lay.gate.z);
    expect(lay.path.z).toBeGreaterThan(lay.platform.z);
    expect(lay.palms.length).toBe(2);
    expect(lay.shrubs.length).toBeGreaterThanOrEqual(10);
    expect(lay.idlerSpots.length).toBe(3);
    const s = zone.statue!;
    const inside = (x: number, z: number, pad = 0.6) =>
      x >= s.minX - pad && x <= s.maxX + pad && z >= s.minZ - pad && z <= s.maxZ + pad;
    for (const w of lay.wall) expect(inside(w.x, w.z)).toBe(true);
    for (const p of lay.palms) expect(inside(p.x, p.z)).toBe(true);
    for (const sh of lay.shrubs) expect(inside(sh.x, sh.z)).toBe(true);
    for (const spot of lay.idlerSpots) expect(inside(spot.at[0], spot.at[1])).toBe(true);
    // Deterministic for the same seed.
    const again = statueParkLayout(zone, 4242)!;
    expect(again.shrubs.length).toBe(lay.shrubs.length);
    expect(again.shrubs[0]).toEqual(lay.shrubs[0]);
  });

  it('triangular layout keeps every feature inside the ring; obelisk south of basin', () => {
    const ring = zone.triangularRing!;
    const lay = triangularParkLayout(ring, 777);
    expect(lay.fence.length).toBe(3); // one segment per triangle edge, no gate gaps
    expect(lay.radialPaths.length).toBe(3);
    expect(lay.benches.length).toBe(4);
    expect(lay.idlerSpots.length).toBe(6);
    // Imagery: obelisk immediately south of the basin (+z).
    expect(lay.obelisk.z).toBeGreaterThan(lay.basin.z);
    expect(lay.obelisk.z - lay.basin.z).toBeCloseTo(7.5, 0);
    const features: [number, number][] = [
      [lay.pavilion.x, lay.pavilion.z], [lay.obelisk.x, lay.obelisk.z],
      [lay.basin.x, lay.basin.z], [lay.memorial.x, lay.memorial.z],
      [lay.carousel.x, lay.carousel.z], [lay.swings.x, lay.swings.z],
      [lay.slide.x, lay.slide.z], [lay.goalpost.x, lay.goalpost.z],
      ...lay.benches.map((b) => [b.x, b.z] as [number, number]),
      ...lay.idlerSpots.map((s) => s.at),
    ];
    for (const [x, z] of features) expect(pointInRing(x, z, ring)).toBe(true);
    const again = triangularParkLayout(ring, 777);
    expect(again.carousel.yaw).toBe(lay.carousel.yaw);
  });

  it('builds both parks in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const exists = (name: string) => group.getObjectByName(name) !== undefined;
    expect(exists('detail-statue-park')).toBe(true);
    expect(exists('detail-statue-bust')).toBe(true);
    expect(exists('detail-triangular-park')).toBe(true);
  });

  it('does NOT build the triangular layout where park.ts manual features exist', () => {
    const data = city({
      areas: [
        { id: 'manual/star-plaza', polygon: [[ll(0, 0), ll(10, 0), ll(10, 10), ll(0, 10)]], kind: 'plaza' },
        parkArea('tri', triRing),
      ],
      pois: [{ id: 'tp', pos: ll(0, 280), name: 'Central Park', kind: 'park' }],
    });
    const { group } = buildCity(data);
    expect(group.getObjectByName('detail-triangular-park')).toBeUndefined();
    expect(group.getObjectByName('detail-statue-park')).toBeUndefined();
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

describe('MAH-006 people & vehicles', () => {
  // Path A runs through the bazaar disc (origin), path B is 1 km east
  // (outside everything), path C sits in the statue park's band
  // (x 250…350). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: MahendraParksZone = {
    statue: { minX: 280, maxX: 320, minZ: -12.5, maxZ: 12.5 },
    statueRing: [[280, -12.5], [320, -12.5], [320, 12.5], [280, 12.5]],
    statueFront: [0, 1],
    triangularRing: null,
    triangularCentre: null,
    triangularLayout: false,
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

  it('park-band frontages gain pedestrians; the bazaar disc stays market-dense', () => {
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, zone);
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
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null, zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
