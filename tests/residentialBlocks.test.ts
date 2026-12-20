import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { hashString, rng } from '../src/data/rand';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import {
  RESIDENTIAL_BLOCK_HALF_WIDTH,
  blockDistance,
  classifyBoundaryRoad,
  inResidentialBlocks,
  inSouthBlock,
  inWestBlock,
  isExcludedLaneName,
  isShopPoi,
  residentialBlockAnchors,
  residentialBlockDistance,
  residentialBlockLayout,
  residentialBlockZone,
} from '../src/scene/residentialBlocks';

// MAH-013 — Central Residential Blocks
// (see docs/areas/MAH-013-GEOGRAPHIC-REFERENCE.md). Synthetic scene:
// the L-shaped Ward 18 housing around a bazaar notch —
// Sadak ५ (west boundary) at x=0, Airport Road at z=-300
// (north boundary; z+ = south), Hospital Road at z=0,
// Eye Marg at z=100 (south block's north boundary),
// Shalghadi Road at x=500 (east boundary) — with west
// lanes (incl. the Google-named "Janaki toll hospital
// road"), south lanes, and decoys that must never
// classify: a transitional-strip lane (z=50), a
// north-of-Airport lane (z=-400), an east-of-Shalghadi
// lane (x=600), the bazaar lane सडक १, Science Campus
// Road, and the highway.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 5): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 1, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
}

function house(id: string, cx: number, cz: number, roof: 'flat' | 'gabled' = 'flat', kind = 'house'): CityData['buildings'][number] {
  const r: [number, number][] = [[cx - 6, cz - 5], [cx + 6, cz - 5], [cx + 6, cz + 5], [cx - 6, cz + 5]];
  return { id, polygon: [r.map(([x, z]) => ll(x, z))], height: 9, levels: 3, kind, roof, color: '#c9b8a3', roofColor: '#8a8f96', minHeight: 0, heightSource: 'heuristic', footprintSource: 'demo' };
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

/** The MAH-013 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // Boundaries.
      road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
      road('r/airport', [[-400, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
      road('r/eye', [[-100, 100], [500, 100]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
      road('r/shalghadi', [[500, -100], [500, 400]], 'residential', 'Shalghadi Road', 6.6),
      // MAH-011 upper corridor (transitional strip's north edge).
      road('r/hosp', [[0, 0], [500, 0]], 'residential', 'अस्पताल रोड', 6.6),
      // West-block lanes (unnamed + the Google-named local lane).
      road('r/w-ns1', [[-100, -280], [-100, 380]], 'residential'),
      road('r/w-ns2', [[-200, -280], [-200, 380]], 'residential'),
      road('r/w-janaki', [[-150, -280], [-150, 380]], 'residential', 'Janaki toll hospital road'),
      road('r/w-ew1', [[-300, -100], [0, -100]], 'residential'),
      road('r/w-ew2', [[-300, 200], [0, 200]], 'residential'),
      // South-block lanes (unnamed E–W + N–S connector).
      road('r/s-ew1', [[0, 200], [400, 200]], 'residential'),
      road('r/s-ew2', [[0, 300], [400, 300]], 'residential'),
      road('r/s-ns1', [[200, 100], [200, 400]], 'residential'),
      // Decoys that must never classify.
      road('r/trans', [[0, 50], [400, 50]], 'residential'), // transitional strip
      road('r/north', [[-300, -400], [0, -400]], 'residential'), // north of Airport Rd
      road('r/northbelt', [[0, -400], [400, -400]], 'residential'), // north belt, east side
      road('r/east', [[600, 100], [600, 400]], 'residential'), // east of Shalghadi (Bhagatpur side)
      road('r/lane1', [[100, -300], [100, 100]], 'residential', 'सडक १'), // bazaar lane
      road('r/science', [[300, 100], [300, 400]], 'residential', 'Science Campus Road'), // MAH-012
      road('r/hwy', [[-400, -500], [600, -500]], 'primary', 'Mahendra Highway', 9), // MAH-009
    ],
    areas: [
      // Vacant grass plot in the west block (70 × 70 m).
      {
        id: 'a/vacant',
        polygon: [[ll(-250, 150), ll(-180, 150), ll(-180, 220), ll(-250, 220)]],
        kind: 'grass',
      },
    ],
    pois: [
      poi('p/shop-w', -15, -50, 'Mahika Kirana', 'convenience'), // west, on Campus Rd edge
      poi('p/shop-s', 315, 250, 'Lekhakh Kirana', 'convenience'), // south, on Science Campus Rd edge
      poi('p/shop-deep', 200, 250, 'Lane Kirana', 'convenience'), // deep in south lanes — excluded
      poi('p/shop-trans', 15, 50, 'Strip Kirana', 'convenience'), // transitional strip — excluded
      poi('p/cafe', -15, -80, 'Tea Shop', 'cafe'), // not a shop kind/name
    ],
    buildings: [
      // Detached west-block houses (spaced for the detached signal).
      house('b/w0', -160, -160), house('b/w1', -240, -160), house('b/w2', -160, -40),
      house('b/w3', -240, -40), house('b/w4', -160, 140), house('b/w5', -240, 140),
      house('b/w6', -160, 300, 'gabled'), house('b/w7', -240, 300),
      // Detached south-block houses.
      house('b/s0', 140, 250), house('b/s1', 260, 250), house('b/s2', 140, 350),
      house('b/s3', 260, 350, 'gabled'), house('b/s4', 60, 250), house('b/s5', 60, 350),
      // Attached pair in the south block (2 m apart — no plot walls).
      house('b/a0', 340, 250), house('b/a1', 354, 250),
      // Transitional-strip house (never a plot).
      house('b/t0', 150, 50),
      // Unfinished frame candidate (west block).
      house('b/frame', -120, 180, 'flat', 'construction'),
    ],
  });
}

describe('MAH-013 boundary classification', () => {
  it('classifies the four boundary roads from data names', () => {
    expect(classifyBoundaryRoad('सडक ५')).toBe('west');
    expect(classifyBoundaryRoad('Street-5')).toBe('west');
    expect(classifyBoundaryRoad('विश्वविद्यालय रोड')).toBe('west');
    expect(classifyBoundaryRoad('Campus Road')).toBe('west');
    expect(classifyBoundaryRoad('एअरपोर्ट सडक')).toBe('north');
    expect(classifyBoundaryRoad('Airport Road')).toBe('north');
    expect(classifyBoundaryRoad('आँखा अस्पताल मार्ग')).toBe('south');
    expect(classifyBoundaryRoad('Eye Hospital Marg')).toBe('south');
    expect(classifyBoundaryRoad('Shalghadi Road')).toBe('east');
    expect(classifyBoundaryRoad('सालघाडी')).toBe('east');
  });

  it('never takes the Science corridor or bazaar lanes as boundaries', () => {
    expect(classifyBoundaryRoad('Science Campus Road')).toBeNull(); // MAH-012 east, not the west boundary
    expect(classifyBoundaryRoad('सडक १')).toBeNull();
    expect(classifyBoundaryRoad('अस्पताल रोड')).toBeNull();
    expect(classifyBoundaryRoad('Hospital Link')).toBeNull();
    expect(classifyBoundaryRoad(undefined)).toBeNull();
  });

  it('excludes earlier areas\' roads from block lanes (Janaki Tol exception)', () => {
    expect(isExcludedLaneName('सडक १', false)).toBe(true);
    expect(isExcludedLaneName('Galli No. 3', false)).toBe(true);
    expect(isExcludedLaneName('एअरपोर्ट सडक', true)).toBe(true);
    expect(isExcludedLaneName('आँखा अस्पताल मार्ग', false)).toBe(true);
    expect(isExcludedLaneName('Science Campus Road', false)).toBe(true);
    expect(isExcludedLaneName('Mahendra Highway', false)).toBe(true);
    expect(isExcludedLaneName('Hospital Link', false)).toBe(true);
    // The real Hospital Road (east of the boundary) is MAH-011's.
    expect(isExcludedLaneName('अस्पताल रोड', false)).toBe(true);
    expect(isExcludedLaneName('Hospital Road', false)).toBe(true);
    // West of the boundary, a "…hospital road" name is the
    // Janaki Tol local lane — a west-block lane.
    expect(isExcludedLaneName('Janaki toll hospital road', true)).toBe(false);
    expect(isExcludedLaneName('Baagbani(janaki tol)', true)).toBe(false);
    expect(isExcludedLaneName(undefined, true)).toBe(false);
  });

  it('recognises shop POIs by kind or name only', () => {
    expect(isShopPoi('Mahika Kirana', 'convenience')).toBe(true);
    expect(isShopPoi('Some Store', 'shop')).toBe(true);
    expect(isShopPoi('Sangita Cosmetics', 'beauty')).toBe(true);
    expect(isShopPoi('Tea Shop', 'cafe')).toBe(false);
    expect(isShopPoi('Some School', 'school')).toBe(false);
  });
});

describe('MAH-013 lane classification (two blocks, kept separate)', () => {
  it('anchors west and south lanes separately from data', () => {
    const a = residentialBlockAnchors(scene(), proj);
    const westNames = a.west.map((l) => l.name);
    const southNames = a.south.map((l) => l.name);
    expect(a.west).toHaveLength(5);
    expect(westNames).toContain('Janaki toll hospital road');
    expect(a.south).toHaveLength(3);
    expect(southNames).toEqual(['', '', '']); // south lanes are unnamed in the data
    // No lane is in both blocks.
    const westLines = new Set(a.west.map((l) => l.line));
    for (const l of a.south) expect(westLines.has(l.line)).toBe(false);
  });

  it('never classifies the transitional strip, north belt, east side or earlier corridors', () => {
    const a = residentialBlockAnchors(scene(), proj);
    const all = [...a.west, ...a.south];
    const names = all.map((l) => l.name);
    expect(names).not.toContain('सडक १');
    expect(names).not.toContain('Science Campus Road');
    expect(names).not.toContain('Mahendra Highway');
    expect(names).not.toContain('अस्पताल रोड');
    // The decoy lanes' centroids are in neither block.
    const inAny = (x: number, z: number) => all.some((l) => l.line.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < 1));
    expect(inAny(200, 50)).toBe(false); // transitional strip lane vertex
    expect(inAny(-150, -400)).toBe(false); // north-of-Airport lane
    expect(inAny(200, -400)).toBe(false); // north belt lane
    expect(inAny(600, 250)).toBe(false); // east-of-Shalghadi lane
  });

  it('rejects lane stubs shorter than the block minimum and boundary-less data', () => {
    const stub = city({
      roads: [
        road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
        road('r/airport', [[-400, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
        road('r/w', [[-50, -40], [-50, 40]], 'residential'),
      ],
    });
    expect(residentialBlockZone(stub, proj, residentialBlockAnchors(stub, proj))).toBeNull(); // 80 m < 200 m
    const none = city({ roads: [road('r/w', [[-50, -400], [-50, 400]], 'residential')] });
    expect(residentialBlockZone(none, proj, residentialBlockAnchors(none, proj))).toBeNull(); // no boundaries
  });

  it('classifies corner shops on main-road edges only', () => {
    const a = residentialBlockAnchors(scene(), proj);
    expect(a.shops.map((s) => `${s.name}:${s.block}`).sort()).toEqual(['Lekhakh Kirana:south', 'Mahika Kirana:west']);
    expect(a.shops.map((s) => s.name)).not.toContain('Lane Kirana'); // deep in the south lanes
    expect(a.shops.map((s) => s.name)).not.toContain('Strip Kirana'); // transitional strip
    expect(a.shops.map((s) => s.name)).not.toContain('Tea Shop'); // not a shop
  });
});

describe('MAH-013 zone derivation', () => {
  it('derives both blocks, junctions, plots, vacant area and the frame spot', () => {
    const data = scene();
    const zone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.west).not.toBeNull();
    expect(zone!.south).not.toBeNull();
    expect(zone!.west!.halfWidth).toBe(RESIDENTIAL_BLOCK_HALF_WIDTH);
    expect(zone!.west!.lengthM).toBeGreaterThan(2000);
    expect(zone!.south!.lengthM).toBeGreaterThan(1000);
    // Junctions carry data names (Sadak 5 crossings).
    const westJNames = zone!.west!.junctions.flatMap((j) => j.names);
    expect(westJNames).toContain('सडक ५');
    expect(westJNames).not.toContain('Janaki toll hospital road');
    // Plots: detached houses only, complementing groundDetails'
    // wall gate (never a house it already walls), never the
    // attached pair or the transitional house.
    const plotSeeds = new Set([...zone!.west!.plots, ...zone!.south!.plots].map((p) => p.seed));
    expect(plotSeeds.size).toBeGreaterThan(0);
    for (const seed of plotSeeds) {
      expect(rng(seed ^ 0x77c3d9)()).toBeGreaterThan(0.35);
    }
    expect(plotSeeds.has(hashString('b/a0'))).toBe(false);
    expect(plotSeeds.has(hashString('b/a1'))).toBe(false);
    expect(plotSeeds.has(hashString('b/t0'))).toBe(false);
    expect(plotSeeds.has(hashString('b/frame'))).toBe(false); // construction kind, not a house plot
    // Vacant west area + construction spot from the tagged building.
    expect(zone!.vacantWest).toHaveLength(1);
    expect(zone!.vacantWest[0].areaM2).toBeCloseTo(4900, -2);
    expect(zone!.construction).not.toBeNull();
    expect(Math.abs(zone!.construction!.x + 120)).toBeLessThan(2);
    expect(Math.abs(zone!.construction!.z - 180)).toBeLessThan(2);
    // Predicates: west / south / transitional / north / bazaar points.
    expect(inWestBlock(-100, 0, zone)).toBe(true);
    expect(inSouthBlock(200, 250, zone)).toBe(true);
    expect(inResidentialBlocks(200, 50, zone)).toBe(false); // transitional strip
    expect(inResidentialBlocks(-150, -400, zone)).toBe(false); // north of Airport Rd
    expect(inResidentialBlocks(100, -100, zone)).toBe(false); // bazaar grid (east, north of Eye)
    expect(inResidentialBlocks(600, 250, zone)).toBe(false); // east of Shalghadi
    expect(inWestBlock(200, 250, zone)).toBe(false);
    expect(inSouthBlock(-100, 0, zone)).toBe(false);
    expect(inResidentialBlocks(-100, 0, null)).toBe(false);
    expect(residentialBlockDistance(-130, 0, zone)).toBeCloseTo(20, 0); // 20 m from the x=-150 lane
    expect(blockDistance(200, 250, zone!.south)).toBeCloseTo(0, 0);
    expect(residentialBlockDistance(0, 900, zone)).toBe(Infinity);
  });

  it('derives one block without the other', () => {
    const westOnly = city({
      roads: [
        road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
        road('r/airport', [[-400, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
        road('r/w', [[-100, -280], [-100, 380]], 'residential'),
      ],
    });
    const zone = residentialBlockZone(westOnly, proj, residentialBlockAnchors(westOnly, proj));
    expect(zone).not.toBeNull();
    expect(zone!.west).not.toBeNull();
    expect(zone!.south).toBeNull(); // no Eye Marg in the data
    expect(inResidentialBlocks(-100, 0, zone)).toBe(true);
  });
});

describe('MAH-013 layout', () => {
  it('places plot walls/gates, tanks, corner shops, frame, vacant patch and idlers', () => {
    const data = scene();
    const zone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj))!;
    const lay = residentialBlockLayout(zone);
    const plots = zone.west!.plots.length + zone.south!.plots.length;
    expect(plots).toBeGreaterThan(0);
    expect(lay.plotWalls.length).toBeGreaterThanOrEqual(plots * 4);
    expect(lay.plotGates).toHaveLength(plots); // one gate per plot
    // Tanks only on flat-roof plots (the two gabled houses get none).
    const flatPlots = [...zone.west!.plots, ...zone.south!.plots].filter((p) => p.roof === 'flat');
    expect(lay.waterTanks.length).toBeLessThanOrEqual(flatPlots.length);
    expect(lay.waterTanks.length).toBeGreaterThan(0);
    for (const t of lay.waterTanks) expect(t.y).toBe(9); // data building height
    expect(lay.cornerShops).toHaveLength(2);
    expect(lay.unfinishedFrame).not.toBeNull();
    expect(lay.vacantPlots).toHaveLength(1);
    expect(lay.idlerSpots).toHaveLength(3);
    // Deterministic.
    const again = residentialBlockLayout(zone);
    expect(again.plotWalls).toEqual(lay.plotWalls);
    expect(again.plotGates).toEqual(lay.plotGates);
    expect(again.waterTanks).toEqual(lay.waterTanks);
    expect(again.cornerShops).toEqual(lay.cornerShops);
    expect(again.unfinishedFrame).toEqual(lay.unfinishedFrame);
    expect(again.vacantPlots).toEqual(lay.vacantPlots);
    expect(again.idlerSpots).toEqual(lay.idlerSpots);
  });

  it('omits data-gated items when the data does not carry them', () => {
    const data = city({
      roads: [
        road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
        road('r/airport', [[-400, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
        road('r/eye', [[-100, 100], [500, 100]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
        road('r/w', [[-100, -280], [-100, 380]], 'residential'),
        road('r/s', [[0, 200], [400, 200]], 'residential'),
      ],
    });
    const zone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj))!;
    const lay = residentialBlockLayout(zone);
    expect(lay.plotWalls).toHaveLength(0); // no buildings
    expect(lay.waterTanks).toHaveLength(0);
    expect(lay.cornerShops).toHaveLength(0); // no shop POIs
    expect(lay.unfinishedFrame).toBeNull(); // no construction building, no vacant area
    expect(lay.vacantPlots).toHaveLength(0);
    expect(lay.idlerSpots.length).toBeGreaterThan(0); // lane-corner fallbacks only
  });

  it('builds the blocks in the demo city (MAH-001…012 intact)', () => {
    const demo = generateDemoCity(bbox);
    const { group } = buildCity(demo);
    expect(group.getObjectByName('detail-residential-blocks')).toBeDefined();
    // Earlier rounds' meshes untouched.
    expect(group.getObjectByName('detail-university-road')).toBeDefined();
    expect(group.getObjectByName('detail-hospital-road')).toBeDefined();
    expect(group.getObjectByName('detail-madann-chowk')).toBeDefined();
    expect(group.getObjectByName('detail-mahendra-highway')).toBeDefined();
    expect(group.getObjectByName('detail-airport-road')).toBeDefined();
    expect(group.getObjectByName('detail-eye-hospital')).toBeDefined();
    const buses = group.getObjectByName('detail-parked-buses') as THREE.InstancedMesh | undefined;
    expect(buses).toBeDefined();
    expect(buses!.count).toBeGreaterThan(0);
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates!.count).toBe(1); // AREA-004 torana never duplicated
    // The demo shop POIs (kind 'convenience') never become
    // POI-detail spots or traffic attractors: the demo zones
    // derive identically with and without them.
    const withoutShops = { ...demo, pois: demo.pois.filter((p) => !p.id.startsWith('demo/shop/')) };
    const z1 = residentialBlockZone(demo, proj, residentialBlockAnchors(demo, proj))!;
    const z2 = residentialBlockZone(withoutShops, proj, residentialBlockAnchors(withoutShops, proj))!;
    expect(z1.west!.lengthM).toBe(z2.west!.lengthM);
    expect(z1.south!.lengthM).toBe(z2.south!.lengthM);
    expect(z1.shops.map((s) => s.name).sort()).toEqual(['Demo Corner Store', 'Demo Kirana Store']);
    expect(z2.shops).toHaveLength(0);
  });
});

function walkerTotal(t: Traffic): number {
  return t.walkers.reduce((s, m) => s + (m ? m.count : 0), 0);
}

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const mesh = o as THREE.InstancedMesh;
    if (mesh.isInstancedMesh) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });
}

describe('MAH-013 people & vehicles', () => {
  it('boosts walkers on the residential lanes only', () => {
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'residential', width: 5, lanes: 1, oneway: false, bridge: false, tunnel: false },
        pts,
        heights: pts.map(() => 0),
        dist,
        length: dist[dist.length - 1],
      } as RoadPath;
    };
    // One path along the west-block lane at x=-100 (middle
    // vertex on the lane — Traffic samples the middle
    // vertex), one far away in the bazaar notch.
    const paths = () => [mkPath('p/west', [[-100, -200], [-100, 0], [-100, 200]]), mkPath('p/far', [[150, -200], [150, -100], [150, 0]])];
    const data = scene();
    const zone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, null, zone);
    const walkersInX = (t: Traffic, lo: number, hi: number): number => {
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
    };
    expect(walkersInX(withZone, -140, -60)).toBeGreaterThan(walkersInX(plain, -140, -60));
    expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
