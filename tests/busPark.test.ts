import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { BUS_PARK_RADIUS, busParkCentre, busParkYaw, inBusPark } from '../src/scene/busPark';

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
    kind: 'house',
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

describe('bus park band (AREA-003)', () => {
  it('returns null when the dataset has no bus-station POI', () => {
    expect(busParkCentre(city({}), proj)).toBeNull();
    expect(busParkCentre(city({ pois: [{ id: 'p1', pos: ll(0, 0), name: 'Shop', kind: 'fuel' }] }), proj)).toBeNull();
  });

  it('anchors on the bus-station POI position', () => {
    const data = city({ pois: [{ id: 'bus1', pos: ll(40, -30), name: 'Mahendranagar Bus Park', kind: 'bus_station' }] });
    const centre = busParkCentre(data, proj);
    expect(centre).not.toBeNull();
    expect(centre![0]).toBeCloseTo(40, 6);
    expect(centre![1]).toBeCloseTo(-30, 6);
  });

  it('picks the candidate with the most buildings inside the band', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`near/${i}`, 200 + (i % 4) * 12, 200 + Math.floor(i / 4) * 14));
    buildings.push(house('far/0', -300, -300));
    const data = city({
      buildings,
      pois: [
        { id: 'minor', pos: ll(-300, -300), name: 'Minor Stop', kind: 'station' },
        { id: 'terminus', pos: ll(200, 200), name: 'Bus Park', kind: 'bus_station' },
      ],
    });
    const centre = busParkCentre(data, proj);
    expect(centre![0]).toBeCloseTo(200, 6);
    expect(centre![1]).toBeCloseTo(200, 6);
  });

  it('inBusPark respects the band radius and null centres', () => {
    expect(inBusPark(0, 0, [0, 0])).toBe(true);
    expect(inBusPark(BUS_PARK_RADIUS - 1, 0, [0, 0])).toBe(true);
    expect(inBusPark(BUS_PARK_RADIUS + 1, 0, [0, 0])).toBe(false);
    expect(inBusPark(0, 0, null)).toBe(false);
  });

  it('aligns local +x with the nearest road direction', () => {
    // East–west road (along +x) 20 m south of the centre.
    const ew = city({ roads: [road('r1', [[-100, 20], [100, 20]])] });
    const yawEw = busParkYaw(ew, proj, [0, 0]);
    expect(Math.cos(yawEw)).toBeCloseTo(1, 6); // fx = (cos, -sin) = (+1, 0)
    expect(-Math.sin(yawEw)).toBeCloseTo(0, 6);
    // North–south road (along +z) 20 m east of the centre.
    const ns = city({ roads: [road('r2', [[20, -100], [20, 100]])] });
    const yawNs = busParkYaw(ns, proj, [0, 0]);
    expect(Math.cos(yawNs)).toBeCloseTo(0, 6); // fx = (0, +1)
    expect(-Math.sin(yawNs)).toBeCloseTo(1, 6);
    // No road within 80 m: falls back to 0.
    expect(busParkYaw(city({}), proj, [0, 0])).toBe(0);
    expect(busParkYaw(city({ roads: [road('r3', [[-100, 200], [100, 200]])] }), proj, [0, 0])).toBe(0);
  });

  it('builds the terminus layout in the demo city (kiosks + bus rows)', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    // MAH-003: the demo terminus is the anchor station, so it now
    // builds the deep imagery layout (see busStation.ts and
    // tests/busStation.test.ts): five southern-edge kiosks, the
    // station shelters instead of the generic pair, and a parked
    // fleet scaled to the demo ground (smaller than the real
    // station's ~45–55).
    const kiosks = group.getObjectByName('detail-bus-kiosks') as THREE.InstancedMesh | undefined;
    expect(kiosks).toBeDefined();
    expect(kiosks!.count).toBe(5);
    const buses = group.getObjectByName('detail-parked-buses') as THREE.InstancedMesh | undefined;
    expect(buses).toBeDefined();
    expect(buses!.count).toBeGreaterThanOrEqual(18);
    expect(buses!.count).toBeLessThanOrEqual(40);
    expect(group.getObjectByName('detail-bus-shelters')).toBeUndefined();
    const shelters = group.getObjectByName('detail-bus-shelters-station') as THREE.InstancedMesh | undefined;
    expect(shelters!.count).toBe(1);
  });
});
