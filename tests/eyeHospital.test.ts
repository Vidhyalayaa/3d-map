import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  EYE_HOSPITAL_RADIUS,
  MAX_EYE_MOTOS,
  eyeHospitalAnchors,
  eyeHospitalLayout,
  eyeHospitalYaw,
  eyeHospitalZone,
  inEyeHospital,
  inEyeHospitalCompound,
} from '../src/scene/eyeHospital';
import { hospitalCentre } from '../src/scene/hospital';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

// MAH-008 — Eye Hospital and Surrounding Urban Blocks
// (see docs/areas/MAH-008-GEOGRAPHIC-REFERENCE.md). Synthetic scene: an
// E–W road with the Eye Hospital POI on it (compound to the
// south), a Provincial Hospital POI ~150 m NE, N–S roads
// bounding the compound, and shop-houses around.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], name?: string): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls: 'residential', width: 6.6, lanes: 2, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}

function house(id: string, cx: number, cz: number): CityData['buildings'][number] {
  const r: [number, number][] = [[cx - 6, cz - 5], [cx + 6, cz - 5], [cx + 6, cz + 5], [cx - 6, cz + 5]];
  return { id, polygon: [r.map(([x, z]) => ll(x, z))], height: 9, levels: 3, kind: 'residential', roof: 'flat', color: '#c9b8a3', roofColor: '#8a8f96', minHeight: 0, heightSource: 'heuristic', footprintSource: 'demo' };
}

function poi(id: string, x: number, z: number, name: string, kind = 'hospital'): CityData['pois'][number] {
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

/** The MAH-008 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // Fronting E–W road (the compound is south of it).
      road('r/front', [[-300, 0], [300, 0]], 'आँखा अस्पताल मार्ग'),
      // N–S bounding roads (Shalghadi west, Sunil east).
      road('r/west', [[-80, -120], [-80, 160]]),
      road('r/east', [[120, -120], [120, 160]]),
      // A second E–W road north (the Provincial frontage).
      road('r/north', [[-300, -150], [300, -150]]),
    ],
    buildings: [
      house('b/0', -40, 30), house('b/1', 40, 30), house('b/2', 0, 80),
      house('b/3', -120, -30), house('b/4', 160, 40), house('b/5', 90, -120),
      house('b/6', 150, -130), house('b/7', 30, -170),
    ],
    pois: [
      poi('p/eye', 0, 0, 'Mahendranagar Eye Hospital'),
      poi('p/prov', 110, -110, 'Mahakali Provincial Hospital'),
    ],
  });
}

describe('MAH-008 eye hospital anchors', () => {
  it('classifies the eye hospital by name and keeps the Provincial anchor separate', () => {
    const a = eyeHospitalAnchors(scene(), proj);
    expect(a.eyeHospital).not.toBeNull();
    expect(Math.hypot(a.eyeHospital![0], a.eyeHospital![1])).toBeLessThan(2);
    // The Provincial anchor is classified record-only — a
    // different point, ~150 m NE, never the eye anchor.
    expect(a.provincial).not.toBeNull();
    const d = Math.hypot(a.provincial![0] - a.eyeHospital![0], a.provincial![1] - a.eyeHospital![1]);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(250);
  });

  it('never classifies the Provincial/Zonal or Veterinary hospital as the eye hospital', () => {
    const onlyProv = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/prov', 0, 0, 'Mahakali Provincial Hospital')],
    });
    expect(eyeHospitalAnchors(onlyProv, proj).eyeHospital).toBeNull();
    const onlyZonal = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/zonal', 0, 0, 'Mahakali Zonal Hospital')],
    });
    expect(eyeHospitalAnchors(onlyZonal, proj).eyeHospital).toBeNull();
    const onlyVet = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/vet', 0, 0, 'Government Veterinary Hospital')],
    });
    expect(eyeHospitalAnchors(onlyVet, proj).eyeHospital).toBeNull();
    // Private eye places do not match either (reference §5).
    const onlyClinic = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/clinic', 0, 0, 'Bhatt Eye Clinic')],
    });
    expect(eyeHospitalAnchors(onlyClinic, proj).eyeHospital).toBeNull();
    const onlyCare = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/care', 0, 0, 'Mahakali Eye Care')],
    });
    expect(eyeHospitalAnchors(onlyCare, proj).eyeHospital).toBeNull();
  });

  it('classifies the Devanagari and romanised duplicate names', () => {
    for (const name of ['महेन्द्रनगर आँखा अस्पताल', 'आँखा अस्पताल', 'Aakha Aspatal', 'Geta Eye Hospital, Mahendranagar']) {
      const data = city({
        roads: [road('r/front', [[-300, 0], [300, 0]])],
        pois: [poi('p/eye', 0, 0, name)],
      });
      expect(eyeHospitalAnchors(data, proj).eyeHospital, name).not.toBeNull();
    }
  });

  it('does not influence AREA-004 anchor choice (hospitalCentre unchanged)', () => {
    // hospital.ts picks by building density among ALL hospital
    // POIs; MAH-008's classification must not change that.
    const data = scene();
    const before = hospitalCentre(data, proj);
    eyeHospitalAnchors(data, proj);
    eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj));
    const after = hospitalCentre(data, proj);
    expect(after).toEqual(before);
  });

  it('returns no anchors without an eye-named hospital POI', () => {
    const data = city({
      roads: [road('r/front', [[-300, 0], [300, 0]])],
      pois: [poi('p/shop', 0, 0, 'Pharmacy', 'pharmacy')],
    });
    const a = eyeHospitalAnchors(data, proj);
    expect(a.eyeHospital).toBeNull();
    expect(a.provincial).toBeNull();
    expect(eyeHospitalZone(data, proj, a)).toBeNull();
  });
});

describe('MAH-008 zone derivation', () => {
  it('derives the fronting road, compound side and compound rectangle from data', () => {
    const data = scene();
    const zone = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.radius).toBe(EYE_HOSPITAL_RADIUS);
    // Fronting road = the E–W road through the anchor.
    expect(Math.abs(zone!.roadPoint[1])).toBeLessThan(2);
    expect(zone!.roadName).toBe('आँखा अस्पताल मार्ग');
    expect(zone!.roadDir[0]).toBeGreaterThan(0.99); // east-normalised
    // Compound is south (+z) of the road.
    expect(zone!.compoundDir[1]).toBeGreaterThan(0.99);
    // Rectangle: W/E from the N–S roads, depth the imagery estimate.
    expect(zone!.compound.minX).toBeCloseTo(-80, 0);
    expect(zone!.compound.maxX).toBeCloseTo(120, 0);
    expect(zone!.compound.minZ).toBeCloseTo(3.3, 0);
    expect(zone!.compound.maxZ - zone!.compound.minZ).toBeCloseTo(95, 0);
    // Predicates.
    expect(inEyeHospital(0, 0, zone)).toBe(true);
    expect(inEyeHospital(200, 0, zone)).toBe(false);
    expect(inEyeHospitalCompound(0, 50, zone)).toBe(true);
    expect(inEyeHospitalCompound(0, -20, zone)).toBe(false);
    expect(inEyeHospitalCompound(200, 50, zone)).toBe(false);
    expect(inEyeHospital(0, 0, null)).toBe(false);
    expect(inEyeHospitalCompound(0, 50, null)).toBe(false);
  });

  it('rejects a N–S fronting road (different arrangement, not built)', () => {
    const data = city({
      roads: [road('r/ns', [[0, -300], [0, 300]])],
      pois: [poi('p/eye', 0, 0, 'Mahendranagar Eye Hospital')],
    });
    expect(eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj))).toBeNull();
  });

  it('returns null without a fronting road', () => {
    const data = city({ pois: [poi('p/eye', 0, 0, 'Mahendranagar Eye Hospital')] });
    expect(eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj))).toBeNull();
  });

  it('eyeHospitalYaw follows the nearest road, east-normalised', () => {
    const data = scene();
    const yaw = eyeHospitalYaw(data, proj, [0, 0]);
    expect(Math.cos(yaw)).toBeCloseTo(1, 6); // fx = (1, 0)
    expect(-Math.sin(yaw)).toBeCloseTo(0, 6);
    // No road within 80 m: falls back to 0.
    expect(eyeHospitalYaw(city({}), proj, [0, 0])).toBe(0);
  });
});

describe('MAH-008 compound layout', () => {
  it('places the verified front block, massing rear block and secondary structures', () => {
    const data = scene();
    const zone = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj))!;
    const lay = eyeHospitalLayout(zone, 0x8008);
    // Building B (VERIFIED dims) east of the entrance, south of the road.
    expect(lay.frontBlock.len).toBe(46);
    expect(lay.frontBlock.dep).toBe(13);
    expect(lay.frontBlock.x).toBeGreaterThan(0);
    expect(lay.frontBlock.z).toBeGreaterThan(zone.roadHalf);
    expect(inEyeHospitalCompound(lay.frontBlock.x, lay.frontBlock.z, zone)).toBe(true);
    // Building A massing behind B.
    expect(lay.mainBlock.z).toBeGreaterThan(lay.frontBlock.z + 30);
    expect(inEyeHospitalCompound(lay.mainBlock.x, lay.mainBlock.z, zone)).toBe(true);
    // Secondary structures exist and sit inside the compound.
    for (const b of [lay.gatehouse, lay.wardShed, lay.greyShed, ...lay.shelters]) {
      expect(inEyeHospitalCompound(b.x, b.z, zone)).toBe(true);
    }
    expect(lay.shelters).toHaveLength(2);
    expect(lay.wall).toHaveLength(1);
    expect(lay.motos.length).toBeLessThanOrEqual(MAX_EYE_MOTOS);
    expect(lay.motos.length).toBeGreaterThan(0);
    expect(lay.idlerSpots).toHaveLength(3);
    // Deterministic per seed.
    const again = eyeHospitalLayout(zone, 0x8008);
    expect(again.motos.length).toBe(lay.motos.length);
    expect(again.frontBlock).toEqual(lay.frontBlock);
  });

  it('builds the compound in the demo city (and keeps the Provincial torana + garden)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const eye = group.getObjectByName('detail-eye-hospital') as THREE.Mesh | undefined;
    expect(eye).toBeDefined();
    const motos = group.getObjectByName('detail-eye-hospital-motorcycles') as THREE.InstancedMesh | undefined;
    expect(motos).toBeDefined();
    expect(motos!.count).toBeGreaterThan(0);
    expect(motos!.count).toBeLessThanOrEqual(MAX_EYE_MOTOS);
    // AREA-004's demo Provincial Hospital keeps its torana gate
    // + circular garden, exactly one each (the eye spot builds
    // its own compound instead).
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates).toBeDefined();
    expect(gates!.count).toBe(1);
    const gardens = group.getObjectByName('detail-hospital-gardens') as THREE.InstancedMesh | undefined;
    expect(gardens).toBeDefined();
    expect(gardens!.count).toBe(1);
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

describe('MAH-008 people & vehicles', () => {
  it('boosts walkers on the Eye Hospital frontages only', () => {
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
    // One path through the eye disc (x −100..100 at z=10), one far away.
    const paths = () => [mkPath('p/eye', [[-100, 10], [100, 10]]), mkPath('p/far', [[-100, 600], [100, 600]])];
    const data = scene();
    const zone = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, zone);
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
    expect(walkersInZ(withZone, 0, 50)).toBeGreaterThan(walkersInZ(plain, 0, 50));
    expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
    // Deterministic: same inputs, same counts (after the same
    // update(0) the position checks above applied).
    const again = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, zone);
    again.update(0);
    expect(walkerTotal(again)).toBe(walkerTotal(withZone));
    dispose(plain);
    dispose(withZone);
    dispose(again);
  });
});
