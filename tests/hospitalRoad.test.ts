import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  HOSPITAL_ROAD_HALF_WIDTH,
  classifyCorridorRoad,
  corridorDistance,
  hospitalRoadAnchors,
  hospitalRoadDistance,
  hospitalRoadLayout,
  hospitalRoadZone,
  inHospitalRoad,
} from '../src/scene/hospitalRoad';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

// MAH-011 — Hospital Road and Medical Facilities
// (see docs/areas/MAH-011-GEOGRAPHIC-REFERENCE.md). Synthetic scene: TWO
// parallel E–W corridors (अस्पताल रोड upper at z=0 with a
// bridge-flagged middle segment, आँखा अस्पताल मार्ग lower at
// z=170), Hospital Link joining the upper road from the
// north at x=200 (shared vertex), named medical POIs along
// the frontages, the Provincial Hospital between the roads
// and the Eye Hospital south of the lower road (both
// record-only), plus decoys that must never classify
// (far-away pharmacy, "Medical Hall").
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 6.6, bridge = false): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 2, name, oneway: false, bridge, tunnel: false, layer: 0 };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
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

/** The MAH-011 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // Hospital Road in three pieces; the middle one is the
      // bridge/culvert segment (OSM bridge=yes).
      road('r/hr-w', [[-400, 0], [-100, 0]], 'residential', 'अस्पताल रोड', 6.6),
      road('r/hr-b', [[-100, 0], [200, 0]], 'residential', 'अस्पताल रोड', 6.6, true),
      road('r/hr-e', [[200, 0], [400, 0]], 'residential', 'अस्पताल रोड', 6.6),
      // Eye Hospital Marg (lower corridor).
      road('r/em', [[-400, 170], [400, 170]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
      // Hospital Link joins Hospital Rd from the north,
      // sharing the (200, 0) vertex (degree ≥ 3 path).
      road('r/link', [[200, -120], [200, 0], [200, 120]], 'residential', 'Hospital Link'),
      // Geometric crossings (no shared vertices).
      road('r/campus', [[-300, -120], [-300, 250]], 'residential', 'Campus Road'),
      road('r/unnamed', [[-150, -120], [-150, 250]], 'residential'),
    ],
    pois: [
      poi('p/medico', 215, 12, 'Shaubhagya Medico', 'pharmacy'),
      poi('p/wellcare', 185, -12, 'Wellcare Pharmacy', 'pharmacy'),
      poi('p/dental', 175, -14, 'Himal Dental Hospital', 'clinic'),
      poi('p/optical', 212, -30, 'Mahakali Optical And Care Center', 'optician'),
      poi('p/vet', 280, 20, 'Government Veterinary Hospital', 'veterinary'),
      poi('p/prov', 240, 85, 'Mahakali Provincial Hospital', 'hospital'),
      poi('p/eye', 100, 185, 'Mahendranagar Eye Hospital', 'hospital'),
      poi('p/nrcs', 150, 90, 'Nepal Red Cross Warehouse', 'warehouse'),
      poi('p/far', 0, 600, 'Far Away Pharmacy', 'pharmacy'),
      poi('p/hall', 50, 10, 'Prashant Medical Hall', 'pharmacy'),
    ],
    buildings: [
      house('b/0', -250, -25), house('b/1', -60, -20), house('b/2', 40, -28),
      house('b/3', 320, -30), house('b/4', -200, 35), house('b/5', 20, 140),
      house('b/6', 200, 145), house('b/7', -100, 195),
    ],
  });
}

describe('MAH-011 road classification (two corridors, kept separate)', () => {
  it('classifies Hospital Road names to the upper corridor only', () => {
    expect(classifyCorridorRoad('अस्पताल रोड')).toBe('hospital');
    expect(classifyCorridorRoad('Hospital Road')).toBe('hospital');
    expect(classifyCorridorRoad('Hospital Rd')).toBe('hospital');
  });

  it('classifies Eye Marg names to the lower corridor only', () => {
    expect(classifyCorridorRoad('आँखा अस्पताल मार्ग')).toBe('eye');
    expect(classifyCorridorRoad('Eye Hospital Marg')).toBe('eye');
    // Even "Eye Hospital Road" is the EYE corridor, never Hospital Rd.
    expect(classifyCorridorRoad('Eye Hospital Road')).toBe('eye');
  });

  it('never classifies Hospital Link or ambiguous names', () => {
    expect(classifyCorridorRoad('Hospital Link')).toBeNull();
    expect(classifyCorridorRoad('अस्पताल मार्ग')).toBeNull();
    expect(classifyCorridorRoad('Mahendra Rajmarg')).toBeNull();
    expect(classifyCorridorRoad(undefined)).toBeNull();
  });

  it('anchors the two corridors separately from data', () => {
    const a = hospitalRoadAnchors(scene(), proj);
    expect(a.hospital.lines).toHaveLength(3);
    expect(a.hospital.names).toEqual(['अस्पताल रोड', 'अस्पताल रोड', 'अस्पताल रोड']);
    expect(a.hospital.bridges).toEqual([false, true, false]);
    expect(a.eye.lines).toHaveLength(1);
    expect(a.eye.names).toEqual(['आँखा अस्पताल मार्ग']);
    // Hospital Link is in NEITHER corridor.
    const allNames = [...a.hospital.names, ...a.eye.names];
    expect(allNames).not.toContain('Hospital Link');
  });

  it('rejects named stubs shorter than the corridor minimum', () => {
    const stub = city({ roads: [road('r/hr', [[-40, 0], [40, 0]], 'residential', 'Hospital Road', 6.6)] });
    expect(hospitalRoadZone(stub, proj, hospitalRoadAnchors(stub, proj))).toBeNull();
    const none = city({ roads: [] });
    expect(hospitalRoadZone(none, proj, hospitalRoadAnchors(none, proj))).toBeNull();
  });
});

describe('MAH-011 medical anchor classification', () => {
  it('classifies human medical POIs near a corridor', () => {
    const a = hospitalRoadAnchors(scene(), proj);
    expect(a.medical.map((m) => m.name)).toEqual([
      'Shaubhagya Medico', 'Wellcare Pharmacy', 'Himal Dental Hospital', 'Mahakali Optical And Care Center',
    ]);
  });

  it('keeps veterinary separate from human medical', () => {
    const a = hospitalRoadAnchors(scene(), proj);
    expect(a.veterinary.map((m) => m.name)).toEqual(['Government Veterinary Hospital']);
    expect(a.medical.map((m) => m.name)).not.toContain('Government Veterinary Hospital');
  });

  it('keeps Provincial + Eye Hospital + Red Cross record-only', () => {
    const a = hospitalRoadAnchors(scene(), proj);
    expect(a.provincial).not.toBeNull();
    expect(Math.abs(a.provincial![0] - 240)).toBeLessThan(2);
    expect(a.eyeHospital).not.toBeNull();
    expect(Math.abs(a.eyeHospital![0] - 100)).toBeLessThan(2);
    expect(a.redCross.map((m) => m.name)).toEqual(['Nepal Red Cross Warehouse']);
    // None of them leak into the buildable medical list.
    const names = a.medical.map((m) => m.name);
    expect(names).not.toContain('Mahakali Provincial Hospital');
    expect(names).not.toContain('Mahendranagar Eye Hospital');
    expect(names).not.toContain('Nepal Red Cross Warehouse');
  });

  it('excludes far-away POIs and unverified name forms', () => {
    const a = hospitalRoadAnchors(scene(), proj);
    const names = [...a.medical, ...a.veterinary, ...a.redCross].map((m) => m.name);
    expect(names).not.toContain('Far Away Pharmacy'); // beyond the 150 m gate
    expect(names).not.toContain('Prashant Medical Hall'); // "Medical Hall" never matches
  });
});

describe('MAH-011 zone derivation', () => {
  it('derives both corridors and their junctions with data names', () => {
    const data = scene();
    const zone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.hospital).not.toBeNull();
    expect(zone!.eye).not.toBeNull();
    expect(zone!.hospital!.halfWidth).toBe(HOSPITAL_ROAD_HALF_WIDTH);
    expect(zone!.hospital!.lengthM).toBeGreaterThan(700);
    expect(zone!.eye!.lengthM).toBeGreaterThan(700);
    expect(zone!.hospital!.bridgeSegs).toHaveLength(1);
    // Hospital Link is a junction name on the upper corridor.
    const hospNames = zone!.hospital!.junctions.flatMap((j) => j.names);
    expect(hospNames).toContain('Hospital Link');
    expect(hospNames).toContain('Campus Road');
    expect(hospNames).not.toContain('अस्पताल रोड');
    const eyeNames = zone!.eye!.junctions.flatMap((j) => j.names);
    expect(eyeNames).toContain('Campus Road');
    expect(eyeNames).not.toContain('आँखा अस्पताल मार्ग');
    // Predicates: both bands live; the inter-road block between
    // them (85 m from each) is in NEITHER band.
    expect(inHospitalRoad(0, 0, zone)).toBe(true);
    expect(inHospitalRoad(0, 44, zone)).toBe(true);
    expect(inHospitalRoad(0, 170, zone)).toBe(true);
    expect(inHospitalRoad(0, 85, zone)).toBe(false);
    expect(inHospitalRoad(0, 0, null)).toBe(false);
    expect(hospitalRoadDistance(0, 25, zone)).toBeCloseTo(25, 0);
    expect(corridorDistance(0, 150, zone!.eye)).toBeCloseTo(20, 0);
    expect(hospitalRoadDistance(0, 900, zone)).toBe(Infinity);
  });
});

describe('MAH-011 layout', () => {
  it('places the chowk island, shelter, parapets, veterinary exterior and frontages', () => {
    const data = scene();
    const zone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj))!;
    const lay = hospitalRoadLayout(zone);
    // Splitter island at the Hospital Link junction (x=200), NW corner.
    expect(lay.splitterIsland).not.toBeNull();
    expect(lay.splitterIsland!.x).toBeLessThan(200);
    expect(lay.splitterIsland!.x).toBeGreaterThan(185);
    expect(lay.splitterIsland!.z).toBeLessThan(0);
    expect(lay.splitterIsland!.r).toBeGreaterThan(0);
    // Bus shelter north of the junction, east side of the link.
    expect(lay.busShelter).not.toBeNull();
    expect(lay.busShelter!.x).toBeGreaterThan(200);
    expect(lay.busShelter!.z).toBeLessThan(-10);
    // Culvert parapets: one bridge segment × two edges.
    expect(lay.culvertParapets).toHaveLength(2);
    expect(lay.culvertParapets[0].len).toBeCloseTo(300, 0);
    // Veterinary exterior: 5 wall runs (front split by the gate).
    expect(lay.veterinary).not.toBeNull();
    expect(lay.veterinary!.walls).toHaveLength(5);
    expect(lay.veterinary!.gate.z).toBeLessThan(20); // gate on the road (north) side
    expect(lay.veterinary!.shed.len).toBeGreaterThan(0);
    // Pharmacy frontages at the 4 medical anchors.
    expect(lay.pharmacyFrontages).toHaveLength(4);
    // Idlers: chowk corner + forecourt mouth + pharmacy frontage.
    expect(lay.idlerSpots).toHaveLength(3);
    // Deterministic.
    const again = hospitalRoadLayout(zone);
    expect(again.splitterIsland).toEqual(lay.splitterIsland);
    expect(again.busShelter).toEqual(lay.busShelter);
    expect(again.culvertParapets).toEqual(lay.culvertParapets);
    expect(again.veterinary).toEqual(lay.veterinary);
    expect(again.pharmacyFrontages).toEqual(lay.pharmacyFrontages);
    expect(again.idlerSpots).toEqual(lay.idlerSpots);
  });

  it('omits name-gated items when the data does not carry them', () => {
    const data = city({
      roads: [
        road('r/hr', [[-400, 0], [400, 0]], 'residential', 'Hospital Road', 6.6),
        road('r/link', [[200, -120], [200, 120]], 'residential', 'Link Road'),
      ],
    });
    const zone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj))!;
    const lay = hospitalRoadLayout(zone);
    expect(lay.splitterIsland).toBeNull(); // no Hospital-Link-named junction
    expect(lay.busShelter).toBeNull();
    expect(lay.culvertParapets).toHaveLength(0); // no bridge-flagged segment
    expect(lay.veterinary).toBeNull(); // no veterinary anchor
    expect(lay.pharmacyFrontages).toHaveLength(0); // no medical anchors
    expect(lay.idlerSpots.length).toBeGreaterThan(0); // shopfront fallbacks only
  });

  it('builds the corridors in the demo city (MAH-001…010 intact)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    expect(group.getObjectByName('detail-hospital-road')).toBeDefined();
    // Earlier rounds' meshes untouched.
    expect(group.getObjectByName('detail-madann-chowk')).toBeDefined();
    expect(group.getObjectByName('detail-mahendra-highway')).toBeDefined();
    expect(group.getObjectByName('detail-airport-road')).toBeDefined();
    expect(group.getObjectByName('detail-eye-hospital')).toBeDefined();
    const buses = group.getObjectByName('detail-parked-buses') as THREE.InstancedMesh | undefined;
    expect(buses).toBeDefined();
    expect(buses!.count).toBeGreaterThan(0);
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates!.count).toBe(1); // AREA-004 torana never duplicated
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

describe('MAH-011 people & vehicles', () => {
  it('boosts walkers on the medical corridors only', () => {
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
    // One path along Hospital Road (z=5), one far away.
    const paths = () => [mkPath('p/hr', [[-300, 5], [300, 5]]), mkPath('p/far', [[-300, 600], [300, 600]])];
    const data = scene();
    const zone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, zone);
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
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
