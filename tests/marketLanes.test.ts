import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { BAZAAR_RADIUS, bazaarCentre, inBazaar } from '../src/scene/bazaar';
import {
  inMarketLanes,
  inMarketLanesRect,
  laneNumber,
  marketLanesZone,
  type MarketLanesZone,
} from '../src/scene/marketLanes';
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

/**
 * Synthetic planned grid: five N–S lanes (सडक ५ west → सडक १ east,
 * 50 m apart, z −250…250), Airport Rd across the north (z −250) and
 * Eye Hospital Marg across the south (z 250).
 */
function gridRoads(omitLane?: number): Road[] {
  const out: Road[] = [];
  const laneX: Record<number, number> = { 5: -100, 4: -50, 3: 0, 2: 50, 1: 100 };
  const deva: Record<number, string> = { 1: 'सडक १', 2: 'सडक २', 3: 'सडक ३', 4: 'सडक ४', 5: 'सडक ५' };
  for (const n of [1, 2, 3, 4, 5]) {
    if (n === omitLane) continue;
    const x = laneX[n];
    out.push(road(`lane${n}`, deva[n], [[x, -250], [x, -125], [x, 0], [x, 125], [x, 250]]));
  }
  out.push(road('airport', 'एअरपोर्ट सडक', [[-150, -250], [0, -250], [150, -250]]));
  out.push(road('eye', 'आँखा अस्पताल मार्ग', [[-150, 250], [0, 250], [150, 250]]));
  return out;
}

describe('MAH-002 zone derivation', () => {
  it('derives a rectangle from the bounding lanes and roads', () => {
    const data = city({ buildings: denseHouses(), roads: gridRoads() });
    const bz = bazaarCentre(data, proj);
    expect(bz).not.toBeNull();
    const zone = marketLanesZone(data, proj, bz);
    expect(zone).not.toBeNull();
    // Lane centrelines at x −100…100 and bounding roads at z −250…250,
    // plus the 15 m margin on every side.
    expect(zone!.minX).toBeCloseTo(-115, 0);
    expect(zone!.maxX).toBeCloseTo(115, 0);
    expect(zone!.minZ).toBeCloseTo(-265, 0);
    expect(zone!.maxZ).toBeCloseTo(265, 0);
    // The bazaar disc centre lies inside the rectangle.
    expect(inMarketLanesRect(bz![0], bz![1], zone)).toBe(true);
  });

  it('returns null without a bazaar centre', () => {
    const data = city({ buildings: denseHouses(), roads: gridRoads() });
    expect(marketLanesZone(data, proj, null)).toBeNull();
  });

  it('returns null when a boundary lane is missing', () => {
    const data = city({ buildings: denseHouses(), roads: gridRoads(1) });
    const bz = bazaarCentre(data, proj);
    expect(bz).not.toBeNull();
    expect(marketLanesZone(data, proj, bz)).toBeNull();
  });

  it('returns null with fewer than three numbered lanes', () => {
    const roads = gridRoads().filter((r) => r.id === 'lane1' || r.id === 'lane5' || r.id === 'airport' || r.id === 'eye');
    // Lane 4 is the bazaar anchor in the other tests; add a galli road
    // so the bazaar centre exists while only lanes 1+5 are numbered.
    roads.push(road('galli', 'सडक ४', [[-80, 0], [0, 0], [80, 0]]));
    const data = city({ buildings: denseHouses(), roads });
    const bz = bazaarCentre(data, proj);
    expect(bz).not.toBeNull();
    // Lanes 1, 4, 5 present = 3 lanes → zone derives; drop lane 4's
    // number by renaming and it must fail.
    expect(marketLanesZone(data, proj, bz)).not.toBeNull();
    const renamed = roads.map((r) => (r.id === 'galli' ? { ...r, name: 'गली' } : r));
    const data2 = city({ buildings: denseHouses(), roads: renamed });
    expect(marketLanesZone(data2, proj, bz)).toBeNull();
  });
});

describe('laneNumber', () => {
  it('parses Devanagari and ASCII lane numbers', () => {
    expect(laneNumber('सडक १')).toBe(1);
    expect(laneNumber('सडक ५')).toBe(5);
    expect(laneNumber('Street-2')).toBe(2);
    expect(laneNumber('Galli No.3')).toBe(3);
  });

  it('returns null for unnumbered roads', () => {
    expect(laneNumber('सडक')).toBeNull();
    expect(laneNumber('एअरपोर्ट सडक')).toBeNull();
    expect(laneNumber('अस्पताल रोड')).toBeNull();
    expect(laneNumber(undefined)).toBeNull();
  });
});

describe('MAH-002 predicate + boundary ownership', () => {
  const zone: MarketLanesZone = { minX: -115, maxX: 115, minZ: -265, maxZ: 265 };
  const bz: [number, number] = [0, 0];

  it('inMarketLanes is rect-minus-disc', () => {
    expect(inMarketLanes(0, -200, zone, bz)).toBe(true); // in rect, outside disc
    expect(inMarketLanes(0, 0, zone, bz)).toBe(false); // inside disc → MAH-001
    expect(inMarketLanes(0, BAZAAR_RADIUS, zone, bz)).toBe(false); // disc edge → MAH-001
    expect(inMarketLanes(0, BAZAAR_RADIUS + 1, zone, bz)).toBe(true);
    expect(inMarketLanes(500, 0, zone, bz)).toBe(false); // outside rect
    expect(inMarketLanes(0, -200, null, bz)).toBe(false); // no zone
    expect(inMarketLanes(0, -200, zone, null)).toBe(true); // no disc → whole rect
  });

  it('every point is owned by at most one of MAH-001 / MAH-002', () => {
    for (let x = -300; x <= 300; x += 10) {
      for (let z = -300; z <= 300; z += 10) {
        const both = inBazaar(x, z, bz) && inMarketLanes(x, z, zone, bz);
        expect(both).toBe(false);
      }
    }
  });

  it('a lane crossing the disc splits ownership at the disc boundary', () => {
    // Sample a N–S lane at x=0 from z −250 to 250: MAH-002, then
    // MAH-001 inside the disc, then MAH-002 again.
    const owners: string[] = [];
    for (let z = -250; z <= 250; z += 10) {
      owners.push(inBazaar(0, z, bz) ? 'MAH-001' : inMarketLanes(0, z, zone, bz) ? 'MAH-002' : 'outside');
    }
    expect(owners[0]).toBe('MAH-002');
    expect(owners[Math.floor(owners.length / 2)]).toBe('MAH-001');
    expect(owners[owners.length - 1]).toBe('MAH-002');
    expect(owners).not.toContain('outside');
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

describe('MAH-002 people & vehicles', () => {
  // Path A runs through the origin (MAH-001 disc), path B is 1 km east
  // (outside everything), path C sits in the lanes zone (rect x 250…350,
  // outside the disc). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: MarketLanesZone = { minX: 250, maxX: 350, minZ: -50, maxZ: 50 };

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

  it('lanes streets gain pedestrians; the disc stays market-dense', () => {
    // Note: Traffic spawns from one shared rng stream, so adding lanes
    // load shifts exact counts city-wide (same as loading a new streamed
    // tile). What must hold: the lanes gain people, and the MAH-001 disc
    // keeps its market-level density (its boost/want/clothes unchanged).
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], zone);
    try {
      // Lanes path gains pedestrians with the zone.
      expect(walkersInX(withZone, 250, 350)).toBeGreaterThan(walkersInX(plain, 250, 350));
      expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
      // Disc path stays far denser than the no-band baseline.
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(walkersInX(noBand, -200, 200));
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(0);
    } finally {
      dispose(noBand);
      dispose(plain);
      dispose(withZone);
    }
  });

  it('spawn is deterministic for identical inputs', () => {
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
