import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { TEMPLE_RADIUS, inTemple, templeCentre, templeYaw } from '../src/scene/temple';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

function house(id: string, cx: number, cz: number, kind = 'house', archetype: Building['archetype'] = 'tube'): Building {
  const w = 6, d = 10;
  return {
    id,
    polygon: [[ll(cx - w / 2, cz - d / 2), ll(cx + w / 2, cz - d / 2), ll(cx + w / 2, cz + d / 2), ll(cx - w / 2, cz + d / 2)]],
    height: 7,
    minHeight: 0,
    kind,
    roof: 'flat',
    archetype,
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

describe('temple band (AREA-005)', () => {
  it('returns null when the dataset has no temple anchor', () => {
    expect(templeCentre(city({}), proj)).toBeNull();
    expect(templeCentre(city({ pois: [{ id: 'p1', pos: ll(0, 0), name: 'Shop', kind: 'fuel' }] }), proj)).toBeNull();
    expect(templeCentre(city({ buildings: [house('h/0', 0, 0)] }), proj)).toBeNull();
  });

  it('anchors on the Siddhanath-named place_of_worship POI, preferring it over a generic temple POI', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`near/${i}`, (i % 4) * 12, Math.floor(i / 4) * 14));
    const data = city({
      buildings,
      pois: [
        { id: 'generic', pos: ll(0, 0), name: 'Small Shrine', kind: 'place_of_worship' },
        { id: 'siddhanath', pos: ll(300, 300), name: 'Siddhanath Temple', kind: 'place_of_worship' },
      ],
    });
    const centre = templeCentre(data, proj);
    expect(centre).not.toBeNull();
    expect(centre![0]).toBeCloseTo(300, 6);
    expect(centre![1]).toBeCloseTo(300, 6);
  });

  it('falls back to any place_of_worship POI when no Siddhanath POI is mapped', () => {
    const data = city({ pois: [{ id: 'temple1', pos: ll(40, -30), name: 'Ram Janaki Temple', kind: 'place_of_worship' }] });
    const centre = templeCentre(data, proj);
    expect(centre).not.toBeNull();
    expect(centre![0]).toBeCloseTo(40, 6);
    expect(centre![1]).toBeCloseTo(-30, 6);
  });

  it('falls back to a temple building when no POI is mapped', () => {
    const byKind = city({ buildings: [house('temple-b/0', 120, 60, 'temple')] });
    const centreKind = templeCentre(byKind, proj);
    expect(centreKind).not.toBeNull();
    expect(centreKind![0]).toBeCloseTo(120, 6);
    expect(centreKind![1]).toBeCloseTo(60, 6);
    const byArchetype = city({ buildings: [house('temple-b/1', -80, 90, 'house', 'temple')] });
    const centreArch = templeCentre(byArchetype, proj);
    expect(centreArch).not.toBeNull();
    expect(centreArch![0]).toBeCloseTo(-80, 6);
    expect(centreArch![1]).toBeCloseTo(90, 6);
  });

  it('picks the candidate with the most buildings inside the band', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`near/${i}`, 200 + (i % 4) * 12, 200 + Math.floor(i / 4) * 14));
    buildings.push(house('far/0', -300, -300));
    const data = city({
      buildings,
      pois: [
        { id: 'shrine', pos: ll(-300, -300), name: 'Roadside Shrine', kind: 'place_of_worship' },
        { id: 'temple', pos: ll(200, 200), name: 'Main Temple', kind: 'place_of_worship' },
      ],
    });
    const centre = templeCentre(data, proj);
    expect(centre![0]).toBeCloseTo(200, 6);
    expect(centre![1]).toBeCloseTo(200, 6);
  });

  it('inTemple respects the band radius and null centres', () => {
    expect(inTemple(0, 0, [0, 0])).toBe(true);
    expect(inTemple(TEMPLE_RADIUS - 1, 0, [0, 0])).toBe(true);
    expect(inTemple(TEMPLE_RADIUS + 1, 0, [0, 0])).toBe(false);
    expect(inTemple(0, 0, null)).toBe(false);
  });

  it('aligns local +x with the nearest road direction', () => {
    // East–west road (along +x) 20 m south of the centre.
    const ew = city({ roads: [road('r1', [[-100, 20], [100, 20]])] });
    const yawEw = templeYaw(ew, proj, [0, 0]);
    expect(Math.cos(yawEw)).toBeCloseTo(1, 6); // fx = (cos, -sin) = (+1, 0)
    expect(-Math.sin(yawEw)).toBeCloseTo(0, 6);
    // North–south road (along +z) 20 m east of the centre.
    const ns = city({ roads: [road('r2', [[20, -100], [20, 100]])] });
    const yawNs = templeYaw(ns, proj, [0, 0]);
    expect(Math.cos(yawNs)).toBeCloseTo(0, 6); // fx = (0, +1)
    expect(-Math.sin(yawNs)).toBeCloseTo(1, 6);
    // No road within 80 m: falls back to 0.
    expect(templeYaw(city({}), proj, [0, 0])).toBe(0);
    expect(templeYaw(city({ roads: [road('r3', [[-100, 200], [100, 200]])] }), proj, [0, 0])).toBe(0);
  });

  it('builds the sanctum and checkered courtyard in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const sanctums = group.getObjectByName('detail-temple-sanctum') as THREE.InstancedMesh | undefined;
    expect(sanctums).toBeDefined();
    expect(sanctums!.count).toBe(1);
    const courtyards = group.getObjectByName('detail-temple-courtyards') as THREE.InstancedMesh | undefined;
    expect(courtyards).toBeDefined();
    expect(courtyards!.count).toBe(1);
  });
});
