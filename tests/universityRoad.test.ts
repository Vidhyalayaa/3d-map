import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { campusCentre } from '../src/scene/campus';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import {
  UNIVERSITY_ROAD_HALF_WIDTH,
  classifyCorridorRoad,
  classifyInstitution,
  corridorDistance,
  inUniversityRoad,
  universityRoadAnchors,
  universityRoadDistance,
  universityRoadLayout,
  universityRoadZone,
} from '../src/scene/universityRoad';

// MAH-012 — University Road and Educational Institutions
// (see docs/areas/MAH-012-GEOGRAPHIC-REFERENCE.md). Synthetic scene: TWO
// parallel N–S corridors meeting at (0, 200) — the Pusplal
// meeting — विश्वविद्यालय रोड west at x=-150 (middle piece
// bridge-flagged: the stream crossing) and Science Campus
// Road east at x=150, a large grass maidan between them,
// named education POIs along the frontages, plus decoys
// that must never classify (सडक १ the bazaar lane, Hospital
// Road, a far-away school).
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

/** The MAH-012 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // West corridor in three pieces; the middle one is the
      // bridge/stream segment (OSM bridge=yes).
      road('r/uni-s', [[-150, -400], [-150, 0]], 'residential', 'विश्वविद्यालय रोड', 6.6),
      road('r/uni-b', [[-150, 0], [-150, 120]], 'residential', 'विश्वविद्यालय रोड', 6.6, true),
      road('r/uni-n', [[-150, 120], [0, 200]], 'residential', 'विश्वविद्यालय रोड', 6.6),
      // East corridor, meeting the west one at (0, 200).
      road('r/sci', [[150, -400], [150, 120], [0, 200]], 'residential', 'Science Campus Road', 6.6),
      // Geometric crossings (no shared vertices).
      road('r/eye', [[-300, -100], [300, -100]], 'residential', 'Eye Marg'),
      // Decoys: the bazaar lane सडक १ and Hospital Road must
      // never anchor either MAH-012 corridor.
      road('r/lane1', [[250, -400], [250, 300]], 'residential', 'सडक १'),
      road('r/hosp', [[-300, 300], [300, 300]], 'residential', 'Hospital Road'),
    ],
    areas: [
      // The maidan between the corridors (200 × 200 m grass).
      {
        id: 'a/maidan',
        polygon: [[ll(-100, -50), ll(100, -50), ll(100, 150), ll(-100, 150)]],
        kind: 'grass',
      },
      // A small grass patch (below the pitch area gate).
      {
        id: 'a/small',
        polygon: [[ll(-60, -300), ll(-20, -300), ll(-20, -260), ll(-60, -260)]],
        kind: 'grass',
      },
    ],
    pois: [
      poi('p/science', 170, 50, 'Siddhanath Science Campus', 'college'),
      poi('p/multiple', -120, 60, 'Siddhanath Multiple Campus', 'college'),
      poi('p/fwu', -180, -50, 'Far-Western University', 'university'),
      poi('p/sunrise', 180, -20, 'Sunrise Public Secondary School', 'school'),
      poi('p/global', 120, -150, 'Global Academy Secondary School', 'school'),
      poi('p/sadharna', -120, -180, 'Sadharna Model School', 'school'),
      poi('p/college', -120, 150, 'Some College', 'college'),
      poi('p/hostel', 170, 120, 'Girls Hostel', 'hostel'),
      poi('p/far', 0, 600, 'Far Away School', 'school'),
    ],
    buildings: [
      house('b/0', -200, -25), house('b/1', -60, -20), house('b/2', 40, -28),
      house('b/3', 220, -30), house('b/4', -200, 35), house('b/5', 20, 140),
      house('b/6', 200, 145), house('b/7', -100, 195),
    ],
  });
}

describe('MAH-012 road classification (two corridors, kept separate)', () => {
  it('classifies University/Campus names to the west corridor only', () => {
    expect(classifyCorridorRoad('विश्वविद्यालय रोड')).toBe('university');
    expect(classifyCorridorRoad('University Road')).toBe('university');
    expect(classifyCorridorRoad('Campus Road')).toBe('university');
    expect(classifyCorridorRoad('क्याम्पस रोड')).toBe('university');
  });

  it('classifies Science Campus names to the east corridor only', () => {
    expect(classifyCorridorRoad('Science Campus Road')).toBe('science');
    expect(classifyCorridorRoad('विज्ञान क्याम्पस रोड')).toBe('science');
    // Even "Science Campus" alone is the EAST corridor, never west.
    expect(classifyCorridorRoad('Science Campus')).toBe('science');
  });

  it('never classifies the bazaar lane or other roads', () => {
    expect(classifyCorridorRoad('सडक १')).toBeNull(); // bazaar lane (MAH-002)
    expect(classifyCorridorRoad('Hospital Road')).toBeNull();
    expect(classifyCorridorRoad('अस्पताल रोड')).toBeNull();
    expect(classifyCorridorRoad('Mahendra Rajmarg')).toBeNull();
    expect(classifyCorridorRoad(undefined)).toBeNull();
  });

  it('anchors the two corridors separately from data', () => {
    const a = universityRoadAnchors(scene(), proj);
    expect(a.university.lines).toHaveLength(3);
    expect(a.university.names).toEqual(['विश्वविद्यालय रोड', 'विश्वविद्यालय रोड', 'विश्वविद्यालय रोड']);
    expect(a.university.bridges).toEqual([false, true, false]);
    expect(a.science.lines).toHaveLength(1);
    expect(a.science.names).toEqual(['Science Campus Road']);
    // The decoys are in NEITHER corridor.
    const allNames = [...a.university.names, ...a.science.names];
    expect(allNames).not.toContain('सडक १');
    expect(allNames).not.toContain('Hospital Road');
  });

  it('rejects named stubs shorter than the corridor minimum', () => {
    const stub = city({ roads: [road('r/uni', [[-40, 0], [40, 0]], 'residential', 'University Road', 6.6)] });
    expect(universityRoadZone(stub, proj, universityRoadAnchors(stub, proj))).toBeNull();
    const none = city({ roads: [] });
    expect(universityRoadZone(none, proj, universityRoadAnchors(none, proj))).toBeNull();
  });
});

describe('MAH-012 institution classification', () => {
  it('classifies institutions by name and kind', () => {
    expect(classifyInstitution('Siddhanath Science Campus', 'college')).toBe('science-campus');
    expect(classifyInstitution('Siddhanath Multiple Campus', 'college')).toBe('multiple-campus');
    expect(classifyInstitution('Far-Western University', 'university')).toBe('university');
    expect(classifyInstitution('Sunrise Public Secondary School', 'school')).toBe('sunrise');
    expect(classifyInstitution('Global Academy', 'school')).toBe('school');
    expect(classifyInstitution('Some College', 'college')).toBe('college');
    expect(classifyInstitution('', 'school')).toBe('school'); // kind-only signal
    expect(classifyInstitution('Tea Shop', 'cafe')).toBeNull();
    // A non-education "Sunrise" never becomes the school compound.
    expect(classifyInstitution('Sunrise Hotel', 'hotel')).toBeNull();
  });

  it('keeps Science Campus and Multiple Campus distinct', () => {
    const a = universityRoadAnchors(scene(), proj);
    const byName = new Map(a.institutions.map((i) => [i.name, i.cls]));
    expect(byName.get('Siddhanath Science Campus')).toBe('science-campus');
    expect(byName.get('Siddhanath Multiple Campus')).toBe('multiple-campus');
    expect(byName.get('Far-Western University')).toBe('university');
    expect(byName.get('Sunrise Public Secondary School')).toBe('sunrise');
    expect(byName.get('Global Academy Secondary School')).toBe('school');
    expect(byName.get('Sadharna Model School')).toBe('school');
    expect(byName.get('Some College')).toBe('college');
    expect(a.institutions).toHaveLength(7);
  });

  it('keeps hostels separate from schools and excludes far POIs', () => {
    const a = universityRoadAnchors(scene(), proj);
    expect(a.hostels.map((h) => h.name)).toEqual(['Girls Hostel']);
    expect(a.institutions.map((i) => i.name)).not.toContain('Girls Hostel');
    expect(a.institutions.map((i) => i.name)).not.toContain('Far Away School'); // beyond the 150 m gate
  });
});

describe('MAH-012 zone derivation', () => {
  it('derives both corridors, junctions and the maidan candidate', () => {
    const data = scene();
    const zone = universityRoadZone(data, proj, universityRoadAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.university).not.toBeNull();
    expect(zone!.science).not.toBeNull();
    expect(zone!.university!.halfWidth).toBe(UNIVERSITY_ROAD_HALF_WIDTH);
    expect(zone!.university!.lengthM).toBeGreaterThan(600);
    expect(zone!.science!.lengthM).toBeGreaterThan(600);
    expect(zone!.university!.bridgeSegs).toHaveLength(1);
    expect(zone!.science!.bridgeSegs).toHaveLength(0);
    // Eye Marg is a junction name on both corridors.
    const westNames = zone!.university!.junctions.flatMap((j) => j.names);
    expect(westNames).toContain('Eye Marg');
    expect(westNames).not.toContain('विश्वविद्यालय रोड');
    const eastNames = zone!.science!.junctions.flatMap((j) => j.names);
    expect(eastNames).toContain('Eye Marg');
    expect(eastNames).not.toContain('Science Campus Road');
    // The maidan (200 × 200 m) qualifies; the small patch does not.
    expect(zone!.pitch).not.toBeNull();
    expect(zone!.pitch!.areaM2).toBeCloseTo(40000, -2);
    expect(Math.abs(zone!.pitch!.cx)).toBeLessThan(2);
    expect(Math.abs(zone!.pitch!.cz - 50)).toBeLessThan(2);
    // Predicates: both bands live; the point midway between
    // the roads at z=50 (150 m from each line at x=0... the
    // west line is at x=-150, east at x=150) is in NEITHER band.
    expect(inUniversityRoad(-150, 0, zone)).toBe(true);
    expect(inUniversityRoad(-110, 0, zone)).toBe(true);
    expect(inUniversityRoad(150, 0, zone)).toBe(true);
    expect(inUniversityRoad(0, 0, zone)).toBe(false);
    expect(inUniversityRoad(-150, 0, null)).toBe(false);
    expect(universityRoadDistance(-125, 0, zone)).toBeCloseTo(25, 0);
    expect(corridorDistance(130, 0, zone!.science)).toBeCloseTo(20, 0);
    expect(universityRoadDistance(0, 900, zone)).toBe(Infinity);
  });

  it('finds no pitch candidate without a qualifying area', () => {
    const data = city({
      roads: [road('r/uni', [[-150, -400], [-150, 400]], 'residential', 'University Road', 6.6)],
      areas: [{ id: 'a/small', polygon: [[ll(-60, -300), ll(-20, -300), ll(-20, -260), ll(-60, -260)]], kind: 'grass' }],
    });
    const zone = universityRoadZone(data, proj, universityRoadAnchors(data, proj))!;
    expect(zone.pitch).toBeNull(); // 1,600 m² < 4,000 m² gate
  });
});

describe('MAH-012 layout', () => {
  it('places the Pusplal apron, pitch, Sunrise compound, parapets and frontages', () => {
    const data = scene();
    const zone = universityRoadZone(data, proj, universityRoadAnchors(data, proj))!;
    const lay = universityRoadLayout(zone);
    // Pusplal apron at the corridors' meeting point (0, 200).
    expect(lay.pusplalApron).not.toBeNull();
    expect(Math.abs(lay.pusplalApron!.x)).toBeLessThan(15);
    expect(Math.abs(lay.pusplalApron!.z - 200)).toBeLessThan(15);
    // Football markings on the maidan, clamped to ~100×60 m.
    expect(lay.footballPitch).not.toBeNull();
    expect(lay.footballPitch!.w).toBeLessThanOrEqual(100);
    expect(lay.footballPitch!.d).toBeLessThanOrEqual(60);
    expect(Math.abs(lay.footballPitch!.x)).toBeLessThan(2);
    // Sunrise exterior: 5 wall runs (front split by the gate).
    expect(lay.sunrise).not.toBeNull();
    expect(lay.sunrise!.walls).toHaveLength(5);
    expect(lay.sunrise!.gate.x).toBeLessThan(180); // gate on the road (west) side
    // Stream parapets: one bridge segment × two edges.
    expect(lay.streamParapets).toHaveLength(2);
    expect(lay.streamParapets[0].len).toBeCloseTo(120, 0);
    // School frontages at the 3 school/college anchors
    // (Global, Sadharna, Some College — not the campuses).
    expect(lay.schoolFrontages).toHaveLength(3);
    // Idlers: Pusplal corner + maidan edge + Sunrise gate.
    expect(lay.idlerSpots).toHaveLength(3);
    // Deterministic.
    const again = universityRoadLayout(zone);
    expect(again.pusplalApron).toEqual(lay.pusplalApron);
    expect(again.footballPitch).toEqual(lay.footballPitch);
    expect(again.sunrise).toEqual(lay.sunrise);
    expect(again.streamParapets).toEqual(lay.streamParapets);
    expect(again.schoolFrontages).toEqual(lay.schoolFrontages);
    expect(again.idlerSpots).toEqual(lay.idlerSpots);
  });

  it('omits data-gated items when the data does not carry them', () => {
    const data = city({
      roads: [
        road('r/uni', [[-150, -400], [-150, 400]], 'residential', 'University Road', 6.6),
        road('r/sci', [[150, -400], [150, 400]], 'residential', 'Science Campus Road', 6.6),
      ],
    });
    const zone = universityRoadZone(data, proj, universityRoadAnchors(data, proj))!;
    const lay = universityRoadLayout(zone);
    expect(lay.pusplalApron).toBeNull(); // parallel lines never meet
    expect(lay.footballPitch).toBeNull(); // no qualifying area
    expect(lay.sunrise).toBeNull(); // no Sunrise anchor
    expect(lay.streamParapets).toHaveLength(0); // no bridge-flagged segment
    expect(lay.schoolFrontages).toHaveLength(0); // no school anchors
    expect(lay.idlerSpots.length).toBeGreaterThan(0); // corridor fallbacks only
  });

  it('builds the corridors in the demo city (MAH-001…011 intact)', () => {
    const demo = generateDemoCity(bbox);
    const { group } = buildCity(demo);
    expect(group.getObjectByName('detail-university-road')).toBeDefined();
    // Earlier rounds' meshes untouched.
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
    // The demo education POIs (kind 'education') never move
    // AREA-006's campus anchor.
    const withoutEdu = { ...demo, pois: demo.pois.filter((p) => !p.id.startsWith('demo/edu/')) };
    expect(campusCentre(demo, proj)).toEqual(campusCentre(withoutEdu, proj));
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

describe('MAH-012 people & vehicles', () => {
  it('boosts walkers on the education corridors only', () => {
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
    // One path along the west corridor (x=-145, middle vertex
    // on the corridor — Traffic samples the middle vertex),
    // one far away.
    const paths = () => [mkPath('p/uni', [[-145, -300], [-145, 0], [-145, 300]]), mkPath('p/far', [[600, -300], [600, 0], [600, 300]])];
    const data = scene();
    const zone = universityRoadZone(data, proj, universityRoadAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, zone);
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
    expect(walkersInX(withZone, -180, -110)).toBeGreaterThan(walkersInX(plain, -180, -110));
    expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
