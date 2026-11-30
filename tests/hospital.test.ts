import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { HOSPITAL_RADIUS, hospitalCentre, hospitalYaw, inHospital } from '../src/scene/hospital';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

function house(id: string, cx: number, cz: number, kind = 'house'): Building {
  const w = 6, d = 10;
  return {
    id,
    polygon: [[ll(cx - w / 2, cz - d / 2), ll(cx + w / 2, cz - d / 2), ll(cx + w / 2, cz + d / 2), ll(cx - w / 2, cz + d / 2)]],
    height: 7,
    minHeight: 0,
    kind,
    roof: 'flat',
    archetype: 'tube',
    heightSource: 'heuristic',
    footprintSource: 'demo',
  };
}

function road(id: string, pts: [number, number][]): Road {
  return {
    id,
    line: pts.map(([x, z]) => ll(x, z)),
    cls: 'primary',
    width: 12,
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

describe('hospital band (AREA-004)', () => {
  it('returns null when the dataset has no hospital anchor', () => {
    expect(hospitalCentre(city({}), proj)).toBeNull();
    expect(hospitalCentre(city({ pois: [{ id: 'p1', pos: ll(0, 0), name: 'Shop', kind: 'fuel' }] }), proj)).toBeNull();
    expect(hospitalCentre(city({ buildings: [house('h/0', 0, 0)] }), proj)).toBeNull();
  });

  it('anchors on the hospital POI position', () => {
    const data = city({ pois: [{ id: 'hosp1', pos: ll(40, -30), name: 'Mahakali Provincial Hospital', kind: 'hospital' }] });
    const centre = hospitalCentre(data, proj);
    expect(centre).not.toBeNull();
    expect(centre![0]).toBeCloseTo(40, 6);
    expect(centre![1]).toBeCloseTo(-30, 6);
  });

  it('falls back to a hospital building when no POI is mapped', () => {
    const data = city({ buildings: [house('hosp-b/0', 120, 60, 'hospital')] });
    const centre = hospitalCentre(data, proj);
    expect(centre).not.toBeNull();
    expect(centre![0]).toBeCloseTo(120, 6);
    expect(centre![1]).toBeCloseTo(60, 6);
  });

  it('picks the candidate with the most buildings inside the band', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`near/${i}`, 200 + (i % 4) * 12, 200 + Math.floor(i / 4) * 14));
    buildings.push(house('far/0', -300, -300));
    const data = city({
      buildings,
      pois: [
        { id: 'clinic', pos: ll(-300, -300), name: 'Small Clinic', kind: 'hospital' },
        { id: 'provincial', pos: ll(200, 200), name: 'Mahakali Provincial Hospital', kind: 'hospital' },
      ],
    });
    const centre = hospitalCentre(data, proj);
    expect(centre![0]).toBeCloseTo(200, 6);
    expect(centre![1]).toBeCloseTo(200, 6);
  });

  it('inHospital respects the band radius and null centres', () => {
    expect(inHospital(0, 0, [0, 0])).toBe(true);
    expect(inHospital(HOSPITAL_RADIUS - 1, 0, [0, 0])).toBe(true);
    expect(inHospital(HOSPITAL_RADIUS + 1, 0, [0, 0])).toBe(false);
    expect(inHospital(0, 0, null)).toBe(false);
  });

  it('aligns local +x with the nearest road direction', () => {
    // East–west road (along +x) 20 m south of the centre.
    const ew = city({ roads: [road('r1', [[-100, 20], [100, 20]])] });
    const yawEw = hospitalYaw(ew, proj, [0, 0]);
    expect(Math.cos(yawEw)).toBeCloseTo(1, 6); // fx = (cos, -sin) = (+1, 0)
    expect(-Math.sin(yawEw)).toBeCloseTo(0, 6);
    // North–south road (along +z) 20 m east of the centre.
    const ns = city({ roads: [road('r2', [[20, -100], [20, 100]])] });
    const yawNs = hospitalYaw(ns, proj, [0, 0]);
    expect(Math.cos(yawNs)).toBeCloseTo(0, 6); // fx = (0, +1)
    expect(-Math.sin(yawNs)).toBeCloseTo(1, 6);
    // No road within 80 m: falls back to 0.
    expect(hospitalYaw(city({}), proj, [0, 0])).toBe(0);
    expect(hospitalYaw(city({ roads: [road('r3', [[-100, 200], [100, 200]])] }), proj, [0, 0])).toBe(0);
  });

  it('builds the torana gate and circular garden in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates).toBeDefined();
    expect(gates!.count).toBe(1);
    const gardens = group.getObjectByName('detail-hospital-gardens') as THREE.InstancedMesh | undefined;
    expect(gardens).toBeDefined();
    expect(gardens!.count).toBe(1);
  });
});
