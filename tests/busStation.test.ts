import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { busParkCentre } from '../src/scene/busPark';
import { busStationLayout, busStationZone, inBusStation, MAX_STATION_BUSES, type BusStationZone } from '../src/scene/busStation';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

function road(id: string, cls: Road['cls'], pts: [number, number][]): Road {
  return {
    id,
    line: pts.map(([x, z]) => ll(x, z)),
    cls,
    width: 7,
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

/**
 * Synthetic station ground: POI at the origin, highway (primary, E–W)
 * 60 m north, E–W road 70 m south, N–S road 80 m east, N–S dirt track
 * (path class) 90 m west — the real station's bounding arrangement.
 */
function stationCity(withWest = true): CityData {
  const roads: Road[] = [
    road('highway', 'primary', [[-200, -60], [200, -60]]),
    road('south', 'residential', [[-200, 70], [200, 70]]),
    road('east', 'secondary', [[80, -150], [80, 150]]),
  ];
  if (withWest) roads.push(road('west-track', 'path', [[-90, -120], [-90, 120]]));
  return city({
    roads,
    pois: [{ id: 'bus1', pos: ll(0, 0), name: 'Mahendranagar Bus Park', kind: 'bus_station' }],
  });
}

describe('MAH-003 bus station zone (busStation.ts)', () => {
  it('returns null without a bus-station POI centre', () => {
    expect(busStationZone(city({}), proj, null)).toBeNull();
    expect(busStationZone(stationCity(), proj, null)).toBeNull();
  });

  it('derives the rectangle from the bounding-road centrelines (+10 m margin)', () => {
    const data = stationCity();
    const centre = busParkCentre(data, proj);
    expect(centre).not.toBeNull();
    const zone = busStationZone(data, proj, centre);
    expect(zone).not.toBeNull();
    expect(zone!.minZ).toBeCloseTo(-70, 0); // highway at -60, margin 10
    expect(zone!.maxZ).toBeCloseTo(80, 0); // south road at 70
    expect(zone!.maxX).toBeCloseTo(90, 0); // east road at 80
    expect(zone!.minX).toBeCloseTo(-100, 0); // west track at -90
    expect(inBusStation(0, 0, zone)).toBe(true);
  });

  it('falls back to open ground on the west when no N–S road/track exists', () => {
    const data = stationCity(false);
    const zone = busStationZone(data, proj, busParkCentre(data, proj));
    expect(zone).not.toBeNull();
    // eastX = 80 → fallback westX = 0 - min(100, 80 + 30) = -100, margin 10.
    expect(zone!.minX).toBeCloseTo(-110, 0);
  });

  it('returns null when a required boundary road is missing', () => {
    const noNorth = city({
      roads: [road('south', 'residential', [[-200, 70], [200, 70]]), road('east', 'secondary', [[80, -150], [80, 150]])],
      pois: [{ id: 'bus1', pos: ll(0, 0), name: 'Bus Park', kind: 'bus_station' }],
    });
    expect(busStationZone(noNorth, proj, busParkCentre(noNorth, proj))).toBeNull();
    const noSouth = city({
      roads: [road('highway', 'primary', [[-200, -60], [200, -60]]), road('east', 'secondary', [[80, -150], [80, 150]])],
      pois: [{ id: 'bus1', pos: ll(0, 0), name: 'Bus Park', kind: 'bus_station' }],
    });
    expect(busStationZone(noSouth, proj, busParkCentre(noSouth, proj))).toBeNull();
    const noEast = city({
      roads: [road('highway', 'primary', [[-200, -60], [200, -60]]), road('south', 'residential', [[-200, 70], [200, 70]])],
      pois: [{ id: 'bus1', pos: ll(0, 0), name: 'Bus Park', kind: 'bus_station' }],
    });
    expect(busStationZone(noEast, proj, busParkCentre(noEast, proj))).toBeNull();
  });

  it('inBusStation respects the rectangle, margin and null zones', () => {
    const zone: BusStationZone = { minX: -100, maxX: 90, minZ: -70, maxZ: 80 };
    expect(inBusStation(0, 0, zone)).toBe(true);
    expect(inBusStation(-100, -70, zone)).toBe(true);
    expect(inBusStation(91, 0, zone)).toBe(false);
    expect(inBusStation(91, 0, zone, 2)).toBe(true);
    expect(inBusStation(0, 0, null)).toBe(false);
  });

  it('layout on a full-size station ground matches the imagery counts', () => {
    // ~185 m × ~155 m verified ground (centrelines + margin).
    const zone: BusStationZone = { minX: -102.5, maxX: 102.5, minZ: -77.5, maxZ: 77.5 };
    const lay = busStationLayout([0, -60], 0, zone, 4242);
    // Imagery (Jan 2025): ~45–55 buses/vans inside + shoulder spillover.
    expect(lay.buses.length).toBeGreaterThanOrEqual(40);
    expect(lay.buses.length).toBeLessThanOrEqual(MAX_STATION_BUSES);
    const kinds = new Set(lay.buses.map((b) => b.kind));
    expect(kinds.has('coach')).toBe(true);
    expect(kinds.has('minibus')).toBe(true);
    expect(kinds.has('van')).toBe(true);
    // Every parked vehicle sits on the station ground (small margin
    // for the shoulder row at the highway edge).
    for (const b of lay.buses) expect(inBusStation(b.x, b.z, zone, 16)).toBe(true);
    // Structures: 2 northern shelters + ticket building + dark shelter.
    expect(lay.shelterLight.len).toBeGreaterThanOrEqual(55);
    expect(lay.shelterLight.len).toBeLessThanOrEqual(72);
    expect(lay.ticket.len).toBeGreaterThanOrEqual(50);
    expect(lay.shelterDark.len).toBeGreaterThanOrEqual(45);
    expect(lay.kiosks.length).toBe(5);
    expect(lay.wall.length).toBeGreaterThanOrEqual(1);
    expect(lay.motos.length).toBeGreaterThanOrEqual(5);
    expect(lay.idlerSpots.length).toBe(3);
    for (const s of lay.idlerSpots) expect(inBusStation(s.at[0], s.at[1], zone, 16)).toBe(true);
    // Deterministic for identical inputs.
    const again = busStationLayout([0, -60], 0, zone, 4242);
    expect(again.buses.length).toBe(lay.buses.length);
    expect(again.buses[0]).toEqual(lay.buses[0]);
  });

  it('builds the deep station layout in the demo city', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const count = (name: string) => {
      const o = group.getObjectByName(name) as THREE.InstancedMesh | undefined;
      return o ? o.count : 0;
    };
    // The anchor station replaces the generic AREA-003 layout.
    expect(group.getObjectByName('detail-bus-shelters')).toBeUndefined();
    expect(count('detail-bus-shelters-station')).toBe(1);
    expect(count('detail-bus-shelters-dark')).toBe(1);
    expect(count('detail-bus-ticket')).toBe(1);
    expect(count('detail-bus-waiting-benches')).toBe(1);
    expect(count('detail-bus-waiting-roof')).toBe(1);
    expect(count('detail-bus-apron')).toBe(1);
    expect(count('detail-bus-kiosks')).toBe(5);
    // Demo ground is smaller than the real station (~78 × 73 m), so
    // fewer parked buses than the real ~45–55, but still a full park.
    const buses = count('detail-parked-buses');
    expect(buses).toBeGreaterThanOrEqual(18);
    expect(buses).toBeLessThanOrEqual(40);
    expect(count('detail-station-motorcycles')).toBeGreaterThanOrEqual(5);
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

describe('MAH-003 people & vehicles', () => {
  // Path A runs through the bazaar disc (origin), path B is 1 km east
  // (outside everything), path C sits in the station rectangle
  // (x 250…350). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: BusStationZone = { minX: 250, maxX: 350, minZ: -50, maxZ: 50 };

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

  it('station streets gain pedestrians; the bazaar disc stays market-dense', () => {
    // Traffic spawns from one shared rng stream, so adding station
    // load shifts exact counts city-wide (same as loading a streamed
    // tile). What must hold: the station gains people, and the
    // MAH-001 disc keeps its market-level density.
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, zone);
    try {
      expect(walkersInX(withZone, 250, 350)).toBeGreaterThan(walkersInX(plain, 250, 350));
      expect(walkerTotal(withZone)).toBeGreaterThan(walkerTotal(plain));
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(walkersInX(noBand, -200, 200));
      expect(walkersInX(withZone, -200, 200)).toBeGreaterThan(0);
    } finally {
      dispose(noBand);
      dispose(plain);
      dispose(withZone);
    }
  });

  it('spawn is deterministic for identical inputs', () => {
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
