import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  AIRPORT_ROAD_HALF_WIDTH,
  airportRoadAnchors,
  airportRoadDistance,
  airportRoadLayout,
  airportRoadZone,
  inAirportRoad,
} from '../src/scene/airportRoad';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

// MAH-010 — Airport Road and Adjoining Built-Up Area
// (see docs/areas/MAH-010-GEOGRAPHIC-REFERENCE.md). Synthetic scene: an
// E–W Airport-named residential road with four named
// crossing roads (Campus Road sharing a vertex, the rest
// geometric crossings), shop-houses around, and a
// Mahendra-named primary elsewhere (must never anchor
// MAH-010 — that is MAH-009's road).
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

/** The MAH-010 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // Airport Road (mid-vertex at the Campus junction).
      road('r/ar', [[-400, 0], [-150, 0], [400, 0]], 'residential', 'एअरपोर्ट सडक', 6.6),
      // Campus Road shares the (-150, 0) vertex (degree ≥ 3 path).
      road('r/campus', [[-150, -120], [-150, 0], [-150, 120]], 'residential', 'Campus Road'),
      // The rest cross geometrically (no shared vertices).
      road('r/street1', [[80, -120], [80, 120]], 'residential', 'सडक १'),
      road('r/hospital', [[250, -120], [250, 120]], 'residential', 'Hospital Link'),
      road('r/unnamed', [[-300, -120], [-300, 120]], 'residential'),
      // A Mahendra-named primary elsewhere (MAH-009's anchor — never MAH-010's).
      road('r/hw', [[-400, 400], [400, 400]], 'primary', 'Mahendra Rajmarg', 8),
    ],
    buildings: [
      house('b/0', -250, -25), house('b/1', -60, -20), house('b/2', 40, -28),
      house('b/3', 170, -22), house('b/4', 320, -30), house('b/5', -200, 35),
      house('b/6', 20, 40), house('b/7', 200, 45),
    ],
  });
}

describe('MAH-010 airport road anchors', () => {
  it('classifies the Airport-named road only', () => {
    const a = airportRoadAnchors(scene(), proj);
    expect(a.lines).toHaveLength(1);
    expect(a.names).toEqual(['एअरपोर्ट सडक']);
    expect(a.classes).toEqual(['residential']);
  });

  it('matches Latin names and non-residential classes', () => {
    const latin = city({ roads: [road('r/ar', [[-400, 0], [400, 0]], 'tertiary', 'Airport Road', 10)] });
    expect(airportRoadAnchors(latin, proj).lines).toHaveLength(1);
    const secondary = city({ roads: [road('r/ar', [[-400, 0], [400, 0]], 'secondary', 'Airport Rd', 12)] });
    expect(airportRoadAnchors(secondary, proj).lines).toHaveLength(1);
  });

  it('never classifies the Mahendra highway, unnamed roads, or paths', () => {
    const hw = city({ roads: [road('r/hw', [[-400, 0], [400, 0]], 'primary', 'Mahendra Rajmarg', 8)] });
    expect(airportRoadAnchors(hw, proj).lines).toHaveLength(0);
    const unnamed = city({ roads: [road('r/x', [[-400, 0], [400, 0]], 'residential', undefined, 6.6)] });
    expect(airportRoadAnchors(unnamed, proj).lines).toHaveLength(0);
    const path = city({ roads: [road('r/p', [[-400, 0], [400, 0]], 'path', 'Airport Road', 2)] });
    expect(airportRoadAnchors(path, proj).lines).toHaveLength(0);
    const none = city({ roads: [] });
    expect(airportRoadZone(none, proj, airportRoadAnchors(none, proj))).toBeNull();
  });

  it('rejects a named stub shorter than the corridor minimum', () => {
    const stub = city({ roads: [road('r/ar', [[-40, 0], [40, 0]], 'residential', 'Airport Road', 6.6)] });
    expect(airportRoadZone(stub, proj, airportRoadAnchors(stub, proj))).toBeNull();
  });
});

describe('MAH-010 zone derivation', () => {
  it('derives the corridor and the junctions with data names', () => {
    const data = scene();
    const zone = airportRoadZone(data, proj, airportRoadAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.halfWidth).toBe(AIRPORT_ROAD_HALF_WIDTH);
    expect(zone!.lengthM).toBeGreaterThan(700);
    expect(zone!.roadWidth).toBe(6.6);
    // All three named crossings derived (shared-vertex + geometric).
    const names = zone!.junctions.flatMap((j) => j.names);
    expect(names).toContain('Campus Road');
    expect(names).toContain('सडक १');
    expect(names).toContain('Hospital Link');
    // Junctions sorted W→E; the road's own name never appears.
    expect(zone!.junctions[0].at[0]).toBeLessThan(zone!.junctions[zone!.junctions.length - 1].at[0]);
    expect(names).not.toContain('एअरपोर्ट सडक');
    // Predicates.
    expect(inAirportRoad(0, 0, zone)).toBe(true);
    expect(inAirportRoad(0, 30, zone)).toBe(true);
    expect(inAirportRoad(0, 100, zone)).toBe(false);
    expect(inAirportRoad(0, 0, null)).toBe(false);
    expect(airportRoadDistance(0, 25, zone)).toBeCloseTo(25, 0);
    expect(airportRoadDistance(0, 500, zone)).toBe(Infinity);
  });
});

describe('MAH-010 corridor layout', () => {
  it('places the forecourt and centre marker from the derived zone', () => {
    const data = scene();
    const zone = airportRoadZone(data, proj, airportRoadAnchors(data, proj))!;
    const lay = airportRoadLayout(zone);
    // Forecourt at the Street-1 junction (x=80), north side (z<0).
    expect(lay.forecourt).not.toBeNull();
    expect(Math.abs(lay.forecourt!.x - 80)).toBeLessThan(5);
    expect(lay.forecourt!.z).toBeLessThan(0);
    expect(lay.forecourt!.w).toBeGreaterThan(0);
    expect(lay.forecourt!.d).toBeGreaterThan(0);
    // Centre marker at the Hospital Link junction (x=250), on the centreline.
    expect(lay.centreMarker).not.toBeNull();
    expect(Math.abs(lay.centreMarker!.x - 250)).toBeLessThan(5);
    expect(Math.abs(lay.centreMarker!.z)).toBeLessThan(5);
    // Idlers: forecourt + hospital corner + south shopfront.
    expect(lay.idlerSpots.length).toBe(3);
    const south = lay.idlerSpots[lay.idlerSpots.length - 1];
    expect(south.at[1]).toBeGreaterThan(0); // south side (bazaar shopfronts)
    // Deterministic.
    const again = airportRoadLayout(zone);
    expect(again.forecourt).toEqual(lay.forecourt);
    expect(again.centreMarker).toEqual(lay.centreMarker);
    expect(again.idlerSpots).toEqual(lay.idlerSpots);
  });

  it('omits name-gated items when the junctions are unnamed', () => {
    const data = city({
      roads: [
        road('r/ar', [[-400, 0], [400, 0]], 'residential', 'Airport Road', 6.6),
        road('r/x', [[0, -120], [0, 120]], 'residential'),
      ],
    });
    const zone = airportRoadZone(data, proj, airportRoadAnchors(data, proj))!;
    const lay = airportRoadLayout(zone);
    expect(lay.forecourt).toBeNull(); // no Street-1-named junction
    expect(lay.centreMarker).toBeNull(); // no Hospital-named junction
    expect(lay.idlerSpots).toHaveLength(1); // shopfront idler only
  });

  it('builds the corridor in the demo city (MAH-007/009 intact)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const ar = group.getObjectByName('detail-airport-road') as THREE.Mesh | undefined;
    expect(ar).toBeDefined();
    // MAH-007 chowk + MAH-009 highway meshes untouched.
    expect(group.getObjectByName('detail-madann-chowk')).toBeDefined();
    expect(group.getObjectByName('detail-mahendra-highway')).toBeDefined();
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

describe('MAH-010 people & vehicles', () => {
  it('boosts walkers on the airport road corridor only', () => {
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'residential', width: 6.6, lanes: 2, oneway: false, bridge: false, tunnel: false },
        pts,
        heights: pts.map(() => 0),
        dist,
        length: dist[dist.length - 1],
      } as RoadPath;
    };
    // One path along Airport Road (z=5), one far away.
    const paths = () => [mkPath('p/ar', [[-300, 5], [300, 5]]), mkPath('p/far', [[-300, 600], [300, 600]])];
    const data = scene();
    const zone = airportRoadZone(data, proj, airportRoadAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, zone);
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
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
