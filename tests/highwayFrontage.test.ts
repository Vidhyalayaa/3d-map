import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  HIGHWAY_HALF_WIDTH,
  MAX_HIGHWAY_TEMPUS,
  highwayAnchors,
  highwayDistance,
  highwayLayout,
  highwayZone,
  inHighwayFrontage,
} from '../src/scene/highwayFrontage';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

// MAH-009 — Mahendra Highway Commercial Frontage
// (see docs/areas/MAH-009-GEOGRAPHIC-REFERENCE.md). Synthetic scene: an
// E–W Mahendra-named primary highway with four named
// crossing roads (Campus Road sharing a vertex, the rest
// geometric crossings), a bus park south of it, fuel + EV
// POIs on the frontage, and shop-houses around.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 6.6): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 2, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}

function house(id: string, cx: number, cz: number): CityData['buildings'][number] {
  const r: [number, number][] = [[cx - 6, cz - 5], [cx + 6, cz - 5], [cx + 6, cz + 5], [cx - 6, cz + 5]];
  return { id, polygon: [r.map(([x, z]) => ll(x, z))], height: 9, levels: 3, kind: 'residential', roof: 'flat', color: '#c9b8a3', roofColor: '#8a8f96', minHeight: 0, heightSource: 'heuristic', footprintSource: 'demo' };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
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

/** The MAH-009 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // The highway (mid-vertex at the Campus junction).
      road('r/hw', [[-800, 0], [-200, 0], [800, 0]], 'primary', 'Mahendra Rajmarg', 8),
      // Campus Road shares the (-200, 0) vertex (degree ≥ 3 path).
      road('r/campus', [[-200, -150], [-200, 0], [-200, 150]], 'residential', 'Campus Road'),
      // The rest cross geometrically (no shared vertices).
      road('r/cityhall', [[-50, -150], [-50, 150]], 'residential', 'City Hall Road'),
      road('r/hospital', [[100, -150], [100, 150]], 'residential', 'Hospital Link'),
      road('r/baramdev', [[300, -150], [300, 150]], 'residential', 'Baramdev Road'),
      // An unnamed primary elsewhere (must never anchor).
      road('r/other', [[-800, 400], [800, 400]], 'primary'),
    ],
    buildings: [
      house('b/0', -300, -30), house('b/1', -120, -25), house('b/2', 0, -35),
      house('b/3', 180, -30), house('b/4', 400, -40), house('b/5', -260, 45),
      house('b/6', 60, 50), house('b/7', 250, 60),
    ],
    pois: [
      poi('p/bus', -150, 40, 'Mahendranagar Bus Park', 'bus_station'),
      poi('p/fuel', 50, -20, 'Seti Mahakali Oil Store', 'fuel'),
      poi('p/ev', -100, 15, 'Demo EV Charging', 'charging_station'),
    ],
  });
}

describe('MAH-009 highway anchors', () => {
  it('classifies the Mahendra-named highway road only', () => {
    const a = highwayAnchors(scene(), proj);
    expect(a.lines).toHaveLength(1);
    expect(a.names).toEqual(['Mahendra Rajmarg']);
    expect(a.classes).toEqual(['primary']);
  });

  it('matches Devanagari and trunk-mapped (motorway) names', () => {
    const dev = city({ roads: [road('r/hw', [[-800, 0], [800, 0]], 'primary', 'महेन्द्र राजमार्ग', 8)] });
    expect(highwayAnchors(dev, proj).lines).toHaveLength(1);
    // OSM trunk maps to 'motorway' in this engine (osm.ts).
    const trunk = city({ roads: [road('r/hw', [[-800, 0], [800, 0]], 'motorway', 'Mahendra Highway', 8)] });
    expect(highwayAnchors(trunk, proj).lines).toHaveLength(1);
  });

  it('never classifies the city name, unnamed arterials, or small roads', () => {
    const cityName = city({ roads: [road('r/x', [[-800, 0], [800, 0]], 'primary', 'Mahendranagar Ring Road', 8)] });
    expect(highwayAnchors(cityName, proj).lines).toHaveLength(0);
    const unnamed = city({ roads: [road('r/x', [[-800, 0], [800, 0]], 'primary', undefined, 8)] });
    expect(highwayAnchors(unnamed, proj).lines).toHaveLength(0);
    const small = city({ roads: [road('r/x', [[-800, 0], [800, 0]], 'residential', 'Mahendra Rajmarg', 8)] });
    expect(highwayAnchors(small, proj).lines).toHaveLength(0);
    const none = city({ roads: [] });
    expect(highwayZone(none, proj, highwayAnchors(none, proj))).toBeNull();
  });

  it('rejects a named stub shorter than the corridor minimum', () => {
    const stub = city({ roads: [road('r/hw', [[-50, 0], [50, 0]], 'primary', 'Mahendra Rajmarg', 8)] });
    expect(highwayZone(stub, proj, highwayAnchors(stub, proj))).toBeNull();
  });
});

describe('MAH-009 zone derivation', () => {
  it('derives the corridor and the junctions with data names', () => {
    const data = scene();
    const zone = highwayZone(data, proj, highwayAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.halfWidth).toBe(HIGHWAY_HALF_WIDTH);
    expect(zone!.lengthM).toBeGreaterThan(1500);
    expect(zone!.roadWidth).toBe(8);
    // All four named crossings derived (shared-vertex + geometric).
    const names = zone!.junctions.flatMap((j) => j.names);
    expect(names).toContain('Campus Road');
    expect(names).toContain('City Hall Road');
    expect(names).toContain('Hospital Link');
    expect(names).toContain('Baramdev Road');
    // Junctions sorted W→E; the highway's own name never appears.
    expect(zone!.junctions[0].at[0]).toBeLessThan(zone!.junctions[zone!.junctions.length - 1].at[0]);
    expect(names).not.toContain('Mahendra Rajmarg');
    // Predicates.
    expect(inHighwayFrontage(0, 0, zone)).toBe(true);
    expect(inHighwayFrontage(0, 30, zone)).toBe(true);
    expect(inHighwayFrontage(0, 100, zone)).toBe(false);
    expect(inHighwayFrontage(0, 0, null)).toBe(false);
    expect(highwayDistance(0, 25, zone)).toBeCloseTo(25, 0);
    expect(highwayDistance(0, 500, zone)).toBe(Infinity);
  });
});

describe('MAH-009 corridor layout', () => {
  it('places the shelter, sign, apron and tempu stand from the derived zone', () => {
    const data = scene();
    const zone = highwayZone(data, proj, highwayAnchors(data, proj))!;
    const lay = highwayLayout(zone, [-150, 40], 0x9009);
    // Shelter east of the easternmost junction (Baramdev x=300), north side (z<0).
    expect(lay.busShelter).not.toBeNull();
    expect(lay.busShelter!.x).toBeGreaterThan(300);
    expect(lay.busShelter!.z).toBeLessThan(0);
    // Speed sign at the Hospital Link junction (x=100), north side.
    expect(lay.speedSign).not.toBeNull();
    expect(Math.abs(lay.speedSign!.x - 100)).toBeLessThan(15);
    expect(lay.speedSign!.z).toBeLessThan(0);
    // Apron opposite the bus park (bus park z=+40 south → apron z<0 north).
    expect(lay.apron).not.toBeNull();
    expect(lay.apron!.z).toBeLessThan(0);
    expect(Math.abs(lay.apron!.x + 150)).toBeLessThan(20);
    // Tempu stand between Campus (x=-200) and City Hall (x=-50), north side.
    expect(lay.tempus.length).toBeGreaterThan(0);
    expect(lay.tempus.length).toBeLessThanOrEqual(MAX_HIGHWAY_TEMPUS);
    for (const t of lay.tempus) {
      expect(t.x).toBeGreaterThan(-200);
      expect(t.x).toBeLessThan(-50);
      expect(t.z).toBeLessThan(0);
    }
    expect(lay.idlerSpots.length).toBeGreaterThanOrEqual(2);
    // Deterministic per seed; no buses in the layout (MAH-003
    // owns the spillover buses — never duplicated).
    const again = highwayLayout(zone, [-150, 40], 0x9009);
    expect(again.tempus).toEqual(lay.tempus);
    expect(again.busShelter).toEqual(lay.busShelter);
    expect('buses' in lay).toBe(false);
  });

  it('omits name-gated items when the junctions are unnamed', () => {
    const data = city({
      roads: [
        road('r/hw', [[-800, 0], [800, 0]], 'primary', 'Mahendra Rajmarg', 8),
        road('r/x', [[0, -150], [0, 150]], 'residential'),
      ],
    });
    const zone = highwayZone(data, proj, highwayAnchors(data, proj))!;
    const lay = highwayLayout(zone, null, 0x9009);
    expect(lay.speedSign).toBeNull(); // no Hospital-named junction
    expect(lay.apron).toBeNull(); // no bus park centre
    expect(lay.tempus).toHaveLength(0); // no Campus/City Hall junctions
    expect(lay.busShelter).not.toBeNull(); // junction exists (unnamed is fine)
  });

  it('builds the corridor in the demo city (dark/rusty fuel, conservative EV, MAH-003/008 intact)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const hw = group.getObjectByName('detail-mahendra-highway') as THREE.Mesh | undefined;
    expect(hw).toBeDefined();
    // Both demo fuel POIs sit inside the corridor → verified
    // dark/rusty variants, no generic green canopy.
    const dark = group.getObjectByName('detail-fuel-stations-dark') as THREE.InstancedMesh | undefined;
    const rusty = group.getObjectByName('detail-fuel-stations-rusty') as THREE.InstancedMesh | undefined;
    const green = group.getObjectByName('detail-fuel-stations') as THREE.InstancedMesh | undefined;
    expect((dark?.count ?? 0) + (rusty?.count ?? 0)).toBe(2);
    expect(green?.count ?? 0).toBe(0);
    // Both demo EV POIs inside the corridor → one charger each.
    const ev = group.getObjectByName('detail-ev-chargers') as THREE.InstancedMesh | undefined;
    expect(ev).toBeDefined();
    expect(ev!.count).toBe(2);
    // Demo junctions are unnamed grid roads → no tempu stand.
    expect(group.getObjectByName('detail-highway-tempus')).toBeUndefined();
    // MAH-003 station buses + MAH-008 compound untouched.
    const buses = group.getObjectByName('detail-parked-buses') as THREE.InstancedMesh | undefined;
    expect(buses).toBeDefined();
    expect(buses!.count).toBeGreaterThan(0);
    expect(group.getObjectByName('detail-eye-hospital')).toBeDefined();
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates!.count).toBe(1);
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

describe('MAH-009 people & vehicles', () => {
  it('boosts walkers on the highway corridor only', () => {
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'primary', width: 8, lanes: 2, oneway: false, bridge: false, tunnel: false },
        pts,
        heights: pts.map(() => 0),
        dist,
        length: dist[dist.length - 1],
      } as RoadPath;
    };
    // One path along the highway (z=5), one far away.
    const paths = () => [mkPath('p/hw', [[-400, 5], [400, 5]]), mkPath('p/far', [[-400, 600], [400, 600]])];
    const data = scene();
    const zone = highwayZone(data, proj, highwayAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, zone);
    const walkersInZ = (t: Traffic, lo: number, hi: number): number => {
      t.update(0);
      const m4 = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      let n = 0;
      for (const mesh of t.walkers) {
        if (!mesh) continue;
        for (let k = 0; k < mesh.count; k++) {
          mesh.getMatrixAt(k, m4);
          pos.setFromMatrixPosition(m4);
          if (pos.z >= lo && pos.z <= hi) n++;
        }
      }
      return n;
    };
    expect(walkersInZ(withZone, -20, 40)).toBeGreaterThan(walkersInZ(plain, -20, 40));
    expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
