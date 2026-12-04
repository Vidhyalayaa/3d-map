import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  cityHallLayout, executiveLayout, inMunicipal, inMunicipalRect,
  MAX_MUNICIPAL_CARS, MAX_MUNICIPAL_MOTOS,
  municipalAnchors, municipalZone, multipurposeLayout,
  type MunicipalZone,
} from '../src/scene/municipal';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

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

function house(id: string, cx: number, cz: number, kind = 'house', name?: string): Building {
  const s = 5;
  return {
    id,
    polygon: [[ll(cx - s, cz - s), ll(cx + s, cz - s), ll(cx + s, cz + s), ll(cx - s, cz + s), ll(cx - s, cz - s)]],
    height: 6,
    minHeight: 0,
    kind,
    roof: 'flat',
    heightSource: 'heuristic',
    footprintSource: 'osm',
    name,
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

/**
 * Synthetic compound ground mirroring the real arrangement: executive
 * POI at the origin, E–W road 60 m north (Airport Rd), E–W lane 70 m
 * south, N–S road 90 m west (Street-1), N–S lane 100 m east.
 */
function compoundCity(drop: 'north' | 'south' | 'west' | 'east' | null = null): CityData {
  const roads: Road[] = [];
  if (drop !== 'north') roads.push(road('airport', 'secondary', [[-220, -60], [220, -60]]));
  if (drop !== 'south') roads.push(road('south-lane', 'residential', [[-220, 70], [220, 70]]));
  if (drop !== 'west') roads.push(road('street-1', 'residential', [[-90, -160], [-90, 160]]));
  if (drop !== 'east') roads.push(road('east-lane', 'service', [[100, -160], [100, 160]]));
  return city({
    roads,
    pois: [{ id: 'mun1', pos: ll(0, 0), name: 'Bheemdatta Municipality', kind: 'townhall' }],
  });
}

describe('MAH-004 municipal anchors (municipal.ts)', () => {
  it('returns all-null anchors without municipal data', () => {
    const a = municipalAnchors(city({}), proj);
    expect(a.executive).toBeNull();
    expect(a.cityHall).toBeNull();
    expect(a.multipurpose).toBeNull();
  });

  it('classifies the three named buildings from POI names', () => {
    const data = city({
      pois: [
        { id: 'm1', pos: ll(0, 0), name: 'Bheemdatta Municipality, Office of Municipal Executive', kind: 'townhall' },
        { id: 'm2', pos: ll(60, -550), name: 'City Hall', kind: 'town_hall' },
        { id: 'm3', pos: ll(280, -180), name: 'Multipurpose Building, Bheemdatt Municipality', kind: 'townhall' },
      ],
    });
    const a = municipalAnchors(data, proj);
    expect(a.executive).not.toBeNull();
    expect(a.executive![0]).toBeCloseTo(0, 0);
    expect(a.cityHall![1]).toBeCloseTo(-550, 0);
    expect(a.multipurpose![0]).toBeCloseTo(280, 0);
  });

  it('picks the executive as the unnamed candidate with the most buildings around it', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`h${i}`, (i % 4) * 20 - 30, Math.floor(i / 4) * 20 - 20));
    const data = city({
      buildings,
      pois: [
        { id: 'm1', pos: ll(0, 0), name: 'Municipality Office', kind: 'townhall' },
        { id: 'm2', pos: ll(-800, 500), name: 'Municipality Office', kind: 'townhall' },
      ],
    });
    const a = municipalAnchors(data, proj);
    expect(a.executive![0]).toBeCloseTo(0, 0);
    expect(a.executive![1]).toBeCloseTo(0, 0);
    // The far unnamed candidate is >900 m away → no satellite.
    expect(a.cityHall).toBeNull();
    expect(a.multipurpose).toBeNull();
  });

  it('classifies unnamed satellites by distance (far = City Hall, near = Multipurpose)', () => {
    const far = municipalAnchors(city({
      pois: [
        { id: 'm1', pos: ll(0, 0), name: 'Municipality', kind: 'townhall' },
        { id: 'm2', pos: ll(40, -560), name: 'Municipality', kind: 'townhall' },
      ],
    }), proj);
    expect(far.cityHall).not.toBeNull();
    expect(far.multipurpose).toBeNull();

    const near = municipalAnchors(city({
      pois: [
        { id: 'm1', pos: ll(0, 0), name: 'Municipality', kind: 'townhall' },
        { id: 'm2', pos: ll(200, -260), name: 'Municipality', kind: 'townhall' },
      ],
    }), proj);
    expect(near.multipurpose).not.toBeNull();
    expect(near.cityHall).toBeNull();

    const both = municipalAnchors(city({
      pois: [
        { id: 'm1', pos: ll(0, 0), name: 'Municipality', kind: 'townhall' },
        { id: 'm2', pos: ll(40, -560), name: 'Municipality', kind: 'townhall' },
        { id: 'm3', pos: ll(200, -260), name: 'Municipality', kind: 'townhall' },
      ],
    }), proj);
    expect(both.cityHall![1]).toBeCloseTo(-560, 0);
    expect(both.multipurpose![0]).toBeCloseTo(200, 0);
  });

  it('falls back to government-kind buildings when no POI exists', () => {
    const data = city({
      buildings: [house('gov1', 10, 5, 'government', 'Municipality Office'), house('h1', 30, 30)],
    });
    const a = municipalAnchors(data, proj);
    expect(a.executive).not.toBeNull();
    // Vertex-average centroid of the closed ring (matches the
    // production centroid convention) — within a metre of (10, 5).
    expect(a.executive![0]).toBeCloseTo(10, -1);
    expect(a.executive![1]).toBeCloseTo(5, -1);
  });

  it('does not treat Central-Park-style monument buildings as municipal', () => {
    // The snapshot's only civic-archetype buildings are the park
    // monument/memorial (kind monument/memorial) — the fallback keys
    // on building KIND, so they must not become anchors.
    const data = city({
      buildings: [house('mon1', 0, 0, 'monument'), house('mem1', 20, 0, 'memorial')],
    });
    const a = municipalAnchors(data, proj);
    expect(a.executive).toBeNull();
  });
});

describe('MAH-004 municipal zone (municipal.ts)', () => {
  it('derives the compound rectangle from the bounding-road centrelines (+10 m margin)', () => {
    const data = compoundCity();
    const zone = municipalZone(data, proj, municipalAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.minZ).toBeCloseTo(-70, 0); // Airport Rd at -60, margin 10
    expect(zone!.maxZ).toBeCloseTo(80, 0); // south lane at 70
    expect(zone!.minX).toBeCloseTo(-100, 0); // Street-1 at -90
    expect(zone!.maxX).toBeCloseTo(110, 0); // east lane at 100
    expect(inMunicipal(0, 0, zone)).toBe(true);
  });

  it('requires all four boundaries — a missing side means no zone (nothing invented)', () => {
    for (const drop of ['north', 'south', 'west', 'east'] as const) {
      const data = compoundCity(drop);
      expect(municipalZone(data, proj, municipalAnchors(data, proj))).toBeNull();
    }
  });

  it('returns null without an executive anchor', () => {
    const data = city({ roads: compoundCity().roads });
    expect(municipalZone(data, proj, municipalAnchors(data, proj))).toBeNull();
  });

  it('inMunicipal covers the rectangle plus the satellite discs, with margin and null handling', () => {
    const zone: MunicipalZone = { minX: -100, maxX: 110, minZ: -70, maxZ: 80, cityHall: [40, -560], multipurpose: [200, -260] };
    expect(inMunicipalRect(0, 0, zone)).toBe(true);
    expect(inMunicipalRect(40, -560, zone)).toBe(false);
    expect(inMunicipal(40, -560, zone)).toBe(true); // City Hall disc
    expect(inMunicipal(200, -260, zone)).toBe(true); // Multipurpose disc
    expect(inMunicipal(40, -560 - 115, zone)).toBe(false); // outside disc radius
    expect(inMunicipal(111, 0, zone)).toBe(false);
    expect(inMunicipal(111, 0, zone, 2)).toBe(true);
    expect(inMunicipal(0, 0, null)).toBe(false);
  });

  it('executive layout on the full-size compound matches the imagery record', () => {
    // ~200 m × ~135 m verified compound (centrelines + margin).
    const zone: MunicipalZone = { minX: -100, maxX: 100, minZ: -67.5, maxZ: 67.5, cityHall: null, multipurpose: null };
    const lay = executiveLayout(zone, 1234);
    // Perimeter wall with a gateway gap on the north side.
    expect(lay.wall.length).toBeGreaterThanOrEqual(5);
    expect(lay.hedge.length).toBeGreaterThanOrEqual(1);
    expect(lay.gateway.z).toBeCloseTo(zone.minZ + 2, 1);
    // Imagery sizes: west block ~28 × 12, south wing ~55 m.
    expect(lay.westBlock.len).toBeCloseTo(28, 0);
    expect(lay.westBlock.dep).toBeCloseTo(12, 0);
    expect(lay.southWing.len).toBeGreaterThanOrEqual(50);
    expect(lay.sheds.length).toBe(2);
    expect(lay.circle.r).toBeGreaterThan(0);
    expect(lay.cars.length).toBeGreaterThanOrEqual(6);
    expect(lay.cars.length).toBeLessThanOrEqual(MAX_MUNICIPAL_CARS);
    expect(lay.motos.length).toBeGreaterThanOrEqual(4);
    expect(lay.motos.length).toBeLessThanOrEqual(MAX_MUNICIPAL_MOTOS);
    for (const v of [...lay.cars, ...lay.motos]) expect(inMunicipalRect(v.x, v.z, zone)).toBe(true);
    expect(lay.idlerSpots.length).toBe(3);
    // Deterministic for identical inputs.
    const again = executiveLayout(zone, 1234);
    expect(again.cars.length).toBe(lay.cars.length);
    expect(again.cars[0]).toEqual(lay.cars[0]);
  });

  it('satellite layouts keep the imagery sizes', () => {
    const ch = cityHallLayout([100, -200], 0.3);
    expect(ch.hall.len).toBe(50);
    expect(ch.hall.wid).toBe(24);
    expect(ch.foyer.len).toBe(18);
    expect(ch.wall.length).toBe(1);
    expect(ch.idlerSpots.length).toBe(2);
    const mp = multipurposeLayout([50, 50], 0);
    expect(mp.hall.len).toBe(22);
    expect(mp.hall.dep).toBe(12);
    expect(mp.idlerSpots.length).toBe(1);
  });

  it('builds the compound and both satellites in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const exists = (name: string) => group.getObjectByName(name) !== undefined;
    const count = (name: string) => {
      const o = group.getObjectByName(name) as THREE.InstancedMesh | undefined;
      return o ? o.count : 0;
    };
    expect(exists('detail-municipal-compound')).toBe(true);
    expect(exists('detail-municipal-blocks')).toBe(true);
    expect(exists('detail-city-hall')).toBe(true);
    expect(count('detail-multipurpose-hall')).toBe(1);
    expect(count('detail-municipal-cars')).toBeGreaterThanOrEqual(3);
    expect(count('detail-municipal-cars')).toBeLessThanOrEqual(MAX_MUNICIPAL_CARS);
    expect(count('detail-municipal-motorcycles')).toBeGreaterThanOrEqual(3);
    expect(count('detail-municipal-motorcycles')).toBeLessThanOrEqual(MAX_MUNICIPAL_MOTOS);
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

describe('MAH-004 people & vehicles', () => {
  // Path A runs through the bazaar disc (origin), path B is 1 km east
  // (outside everything), path C sits in the municipal rectangle
  // (x 250…350). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: MunicipalZone = { minX: 250, maxX: 350, minZ: -50, maxZ: 50, cityHall: null, multipurpose: null };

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

  it('municipal frontages gain pedestrians; the bazaar disc stays market-dense', () => {
    // Traffic spawns from one shared rng stream, so adding municipal
    // load shifts exact counts city-wide (same as loading a streamed
    // tile). What must hold: the municipal streets gain people, and
    // the MAH-001 disc keeps its market-level density.
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, zone);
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
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
