import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  cdoQuarterLayout, districtAdminAnchors, districtAdminLayout, districtAdminZone,
  inDistrictAdmin, inDistrictAdminCompound, trafficOfficeLayout,
  type DistrictAdminZone,
} from '../src/scene/districtAdmin';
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

function house(id: string, cx: number, cz: number, kind = 'house', name?: string): Building {
  const s = 5;
  return {
    id,
    polygon: [[ll(cx - s, cz - s), ll(cx + s, cz - s), ll(cx + s, cz + s), ll(cx - s, cz + s), ll(cx - s, cz - s)]],
    height: 6,
    minHeight: 0,
    kind,
    roof: 'flat',
    heightSource: 'heuristic',
    footprintSource: 'osm',
    name,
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
 * Synthetic cluster ground mirroring the real arrangement: District
 * Admin POI at the origin, N–S road 60 m east (Hospital Link), N–S
 * road 110 m west (City Hall Road), E–W road 150 m north (NH01),
 * E–W road 120 m south (the junction road), CDO Quarter south,
 * Traffic Office north, Court + Inland Revenue east of Hospital
 * Link, City Police label north-west.
 */
function clusterCity(drop: 'north' | 'south' | 'west' | 'east' | 'link' | null = null): CityData {
  const roads: Road[] = [];
  if (drop !== 'north') roads.push(road('nh01', 'primary', [[-300, -150], [300, -150]]));
  if (drop !== 'south') roads.push(road('junction', 'secondary', [[-300, 120], [300, 120]]));
  if (drop !== 'west') roads.push(road('city-hall-road', 'residential', [[-110, -250], [-110, 250]]));
  if (drop !== 'link') roads.push(road('hospital-link', 'secondary', [[60, -250], [60, 250]]));
  if (drop !== 'east') roads.push(road('east-lane', 'residential', [[260, -250], [260, 250]]));
  return city({
    roads,
    pois: [
      { id: 'da1', pos: ll(0, 0), name: 'District Administration Office', kind: 'government' },
      { id: 'da2', pos: ll(0, 90), name: 'CDO Quarter', kind: 'government' },
      { id: 'da3', pos: ll(0, -120), name: 'District Traffic Office', kind: 'government' },
      { id: 'da4', pos: ll(160, -20), name: 'Kanchanpur District Court', kind: 'government' },
      { id: 'da5', pos: ll(180, 80), name: 'Inland Revenue Office', kind: 'government' },
      { id: 'da6', pos: ll(-40, -60), name: 'City Police', kind: 'government' },
    ],
  });
}

describe('MAH-005 District Admin anchors (districtAdmin.ts)', () => {
  it('returns all-null anchors without government data', () => {
    const a = districtAdminAnchors(city({}), proj);
    expect(a.districtAdmin).toBeNull();
    expect(a.cdoQuarter).toBeNull();
    expect(a.trafficOffice).toBeNull();
    expect(a.court).toBeNull();
    expect(a.inlandRevenue).toBeNull();
    expect(a.survey).toBeNull();
    expect(a.ayurved).toBeNull();
    expect(a.cityPolice).toBeNull();
  });

  it('classifies the cluster institutions from POI names (City Police recorded, not built)', () => {
    const a = districtAdminAnchors(clusterCity(), proj);
    expect(a.districtAdmin).not.toBeNull();
    expect(a.districtAdmin![0]).toBeCloseTo(0, 0);
    expect(a.cdoQuarter![1]).toBeCloseTo(90, 0);
    expect(a.trafficOffice![1]).toBeCloseTo(-120, 0);
    expect(a.court![0]).toBeCloseTo(160, 0);
    expect(a.inlandRevenue![0]).toBeCloseTo(180, 0);
    expect(a.cityPolice).not.toBeNull();
  });

  it('picks the District Admin candidate with the most buildings around it', () => {
    const buildings: Building[] = [];
    for (let i = 0; i < 12; i++) buildings.push(house(`h${i}`, (i % 4) * 20 - 30, Math.floor(i / 4) * 20 - 20));
    const a = districtAdminAnchors(city({
      buildings,
      pois: [
        { id: 'd1', pos: ll(0, 0), name: 'District Administration Office', kind: 'government' },
        { id: 'd2', pos: ll(-900, 600), name: 'District Administration Office', kind: 'government' },
        { id: 'd3', pos: ll(-900, 650), name: 'District Traffic Office', kind: 'government' },
      ],
    }), proj);
    expect(a.districtAdmin![0]).toBeCloseTo(0, 0);
    expect(a.districtAdmin![1]).toBeCloseTo(0, 0);
    // The far traffic office is >700 m from the pick → not a satellite.
    expect(a.trafficOffice).toBeNull();
  });

  it('classifies named government-kind buildings when no POI exists', () => {
    const a = districtAdminAnchors(city({
      buildings: [house('gov1', 10, 5, 'government', 'जिल्ला प्रशासन कार्यालय, कञ्चनपुर'), house('h1', 30, 30)],
    }), proj);
    expect(a.districtAdmin).not.toBeNull();
    expect(a.districtAdmin![0]).toBeCloseTo(10, -1);
    expect(a.districtAdmin![1]).toBeCloseTo(5, -1);
  });

  it('does not classify unnamed government buildings or other institutions as the District Admin', () => {
    const a = districtAdminAnchors(city({
      buildings: [house('gov1', 0, 0, 'government'), house('gov2', 40, 0, 'courthouse', 'Some Court')],
      pois: [{ id: 'p1', pos: ll(80, 0), name: 'District Court', kind: 'government' }],
    }), proj);
    expect(a.districtAdmin).toBeNull();
    expect(a.court).toBeNull(); // no District Admin anchor → nothing classifies
  });
});

describe('MAH-005 District Admin zone (districtAdmin.ts)', () => {
  it('derives the cluster rectangle from the anchor extent + bounding roads (+10 m margin)', () => {
    const data = clusterCity();
    const zone = districtAdminZone(data, proj, districtAdminAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.minZ).toBeCloseTo(-160, 0); // NH01 at -150
    expect(zone!.maxZ).toBeCloseTo(130, 0); // junction road at 120
    expect(zone!.minX).toBeCloseTo(-120, 0); // City Hall Road at -110
    expect(zone!.maxX).toBeCloseTo(270, 0); // east lane at 260
    expect(inDistrictAdmin(0, 0, zone)).toBe(true);
    // Compound: Hospital Link at +60 (+10 margin), depth 120 west,
    // north wall 80 m and south wall 60 m from the anchor.
    expect(zone!.compound).not.toBeNull();
    expect(zone!.compound!.maxX).toBeCloseTo(70, 0);
    expect(zone!.compound!.minX).toBeCloseTo(-50, 0);
    expect(zone!.compound!.minZ).toBeCloseTo(-80, 0);
    expect(zone!.compound!.maxZ).toBeCloseTo(60, 0);
    expect(inDistrictAdminCompound(0, 0, zone)).toBe(true);
    expect(inDistrictAdminCompound(160, -20, zone)).toBe(false); // Court is outside the compound
  });

  it('requires north, west and south roads — a missing side means no zone (nothing invented)', () => {
    for (const drop of ['north', 'south', 'west'] as const) {
      const data = clusterCity(drop);
      expect(districtAdminZone(data, proj, districtAdminAnchors(data, proj))).toBeNull();
    }
  });

  it('falls back to the anchor extent + 80 m when no eastern road is mapped', () => {
    const data = clusterCity('east');
    const zone = districtAdminZone(data, proj, districtAdminAnchors(data, proj));
    expect(zone).not.toBeNull();
    // Easternmost anchor is Inland Revenue at x=180 → 180 + 80 + 10 margin.
    expect(zone!.maxX).toBeCloseTo(270, 0);
  });

  it('compound is null without Hospital Link, but the cluster zone can still exist', () => {
    const data = clusterCity('link');
    const zone = districtAdminZone(data, proj, districtAdminAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.compound).toBeNull();
    expect(districtAdminLayout(zone!, 1)).toBeNull();
  });

  it('returns null without a District Admin anchor', () => {
    const data = city({ roads: clusterCity().roads });
    expect(districtAdminZone(data, proj, districtAdminAnchors(data, proj))).toBeNull();
  });

  it('predicates handle null zones', () => {
    expect(inDistrictAdmin(0, 0, null)).toBe(false);
    expect(inDistrictAdminCompound(0, 0, null)).toBe(false);
    const zone: DistrictAdminZone = { minX: -100, maxX: 100, minZ: -100, maxZ: 100, compound: null, anchor: [0, 0] };
    expect(inDistrictAdminCompound(0, 0, zone)).toBe(false);
  });

  it('compound layout matches the imagery record and is deterministic', () => {
    const data = clusterCity();
    const zone = districtAdminZone(data, proj, districtAdminAnchors(data, proj))!;
    const lay = districtAdminLayout(zone, 1234)!;
    // Main building ~37 × 27 m overall (four wings around the atrium).
    expect(lay.wings.length).toBe(4);
    expect(lay.wings[0].len).toBeCloseTo(37, 0);
    expect(lay.atrium.len).toBeGreaterThan(15);
    // Walls on N/E/S with the trapezoidal forecourt; NO west wall.
    expect(lay.wall.length).toBeGreaterThanOrEqual(4);
    const c = zone.compound!;
    for (const w of lay.wall) expect(w.x).toBeGreaterThan(c.minX + 20); // nothing on the west edge
    // Gate on the east edge, zebras on Hospital Link (centreline).
    expect(lay.gate.x).toBeCloseTo(c.maxX - 2, 0);
    expect(lay.zebras.length).toBe(2);
    expect(lay.zebras[0].x).toBeCloseTo(60, 0);
    expect(lay.parkingBays.length).toBeGreaterThanOrEqual(3);
    expect(lay.cars.length).toBeGreaterThanOrEqual(2);
    for (const v of [...lay.cars, ...lay.motos]) expect(inDistrictAdminCompound(v.x, v.z, zone)).toBe(true);
    expect(lay.idlerSpots.length).toBe(3);
    const again = districtAdminLayout(zone, 1234)!;
    expect(again.cars.length).toBe(lay.cars.length);
    expect(again.cars[0]).toEqual(lay.cars[0]);
  });

  it('satellite layouts keep the imagery sizes', () => {
    const cdo = cdoQuarterLayout([100, 200], 0.4);
    expect(cdo.main.len).toBe(20);
    expect(cdo.main.dep).toBe(10);
    expect(cdo.wall.length).toBe(5);
    expect(cdo.idlerSpots.length).toBe(1);
    const tr = trafficOfficeLayout([0, -300], 0);
    expect(tr.blocks.length).toBe(2);
    expect(tr.blocks[0].len).toBe(24);
    expect(tr.blocks[0].dep).toBe(8);
    expect(tr.idlerSpots.length).toBe(1);
  });

  it('builds the compound, CDO Quarter and Traffic Office in the demo city (no City Police building)', () => {
    const { group } = buildCity(generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 }));
    const exists = (name: string) => group.getObjectByName(name) !== undefined;
    const count = (name: string) => {
      const o = group.getObjectByName(name) as THREE.InstancedMesh | undefined;
      return o ? o.count : 0;
    };
    expect(exists('detail-district-admin-compound')).toBe(true);
    expect(exists('detail-district-admin-blocks')).toBe(true);
    expect(exists('detail-district-admin-atrium')).toBe(true);
    expect(exists('detail-cdo-quarter')).toBe(true);
    expect(exists('detail-traffic-office')).toBe(true);
    expect(count('detail-district-admin-cars')).toBeGreaterThanOrEqual(2);
    expect(count('detail-district-admin-motorcycles')).toBeGreaterThanOrEqual(3);
    // City Police is a label only — no building is modelled for it.
    expect(exists('detail-city-police')).toBe(false);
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

describe('MAH-005 people & vehicles', () => {
  // Path A runs through the bazaar disc (origin), path B is 1 km east
  // (outside everything), path C sits in the cluster rectangle
  // (x 250…350). Order matters: A and B spawn before C.
  const paths = () => [
    path('a', [[-200, 0], [0, 0], [200, 0]]),
    path('b', [[800, 0], [1000, 0], [1200, 0]]),
    path('c', [[260, 0], [300, 0], [340, 0]]),
  ];
  const zone: DistrictAdminZone = { minX: 250, maxX: 350, minZ: -50, maxZ: 50, compound: null, anchor: [300, 0] };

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

  it('cluster frontages gain pedestrians; the bazaar disc stays market-dense', () => {
    const noBand = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null);
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, zone);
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
    const t1 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, zone);
    const t2 = new Traffic(paths(), [], [], 2400, 700, 'right', [0, 0], null, null, null, zone);
    try {
      expect(walkerTotal(t1)).toBe(walkerTotal(t2));
    } finally {
      dispose(t1);
      dispose(t2);
    }
  });
});
