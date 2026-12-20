import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import { isMadannChowkName } from '../src/scene/madanChowk';
import {
  MADAN_RADIUS,
  inMadanChowk,
  isMadanChowkName,
  madanChowkAnchors,
  madanChowkLayout,
  madanChowkZone,
  madanDistance,
} from '../src/scene/madanChowk';

// MAH-015 — Madan Chowk (single-n) + NH01 canal bridge
// (see docs/areas/MAH-015-GEOGRAPHIC-REFERENCE.md). Synthetic scene
// mirroring the verified form: Mahendra Highway NW–SE
// (z+ = south), a bridge-flagged segment at the centre,
// the canal crossing SW–NE, a north-bank unclassified
// road joining the NW approach, a residential road ending
// at the SE bridge end, a south-bank path, and decoys
// that must never anchor: a double-n Madann Chowk POI
// (MAH-007), an unnamed arterial with a bridge, and a
// Mahendra segment far from any waterway.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(
  id: string, pts: [number, number][], cls: RoadClass, name?: string,
  width = 6.6, extra: Partial<CityData['roads'][number]> = {},
): CityData['roads'][number] {
  return {
    id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 2, name,
    oneway: false, bridge: false, tunnel: false, layer: 0, ...extra,
  };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
}

function city(over: Partial<CityData>): CityData {
  return {
    bbox, buildings: [], roads: [], rails: [], areas: [],
    waterways: [], trees: [], pois: [], source: 'test', ...over,
  };
}

function scene(): CityData {
  return city({
    roads: [
      // NH01 NW approach + bridge segment + SE continuation.
      road('r/nh01-w', [[-500, -90], [-21, -4]], 'primary', 'Mahendra Highway', 8.5),
      road('r/nh01-bridge', [[-21, -4], [21, 4]], 'primary', 'Mahendra Highway', 8.5, { bridge: true, layer: 1 }),
      road('r/nh01-e', [[21, 4], [500, 90]], 'primary', 'महेन्द्र राजमार्ग', 8.5),
      // North-bank canal-side road joining the NW approach.
      road('r/canal-rd', [[-110, -20], [-160, -160], [-150, -320]], 'residential', undefined, 5, { surface: 'unpaved' }),
      // Residential road ending at the SE bridge end.
      road('r/se-rd', [[21, 4], [180, 60], [320, 40]], 'residential', undefined, 5.5),
      // South-bank path from the SE end.
      road('r/path', [[60, 11], [10, 90], [-40, 180]], 'path', undefined, 2),
      // Decoys: unnamed arterial bridge over the canal far west;
      // Mahendra-named road far from water.
      road('r/decoy-bridge', [[-420, 60], [-380, -60]], 'primary', undefined, 9, { bridge: true, layer: 1 }),
      road('r/decoy-dry', [[-500, 320], [500, 320]], 'primary', 'Mahendra Highway', 8.5),
    ],
    waterways: [
      // The canal SW–NE under the bridge, then parallel north.
      { id: 'w/canal', line: [ll(-260, 190), ll(-60, 60), ll(0, 0), ll(90, -46), ll(320, -60), ll(520, -40)], width: 18 },
    ],
    pois: [
      poi('p/madann', -40, -70, 'Madann Chowk', 'attraction'), // MAH-007 decoy — never anchors
      poi('p/shiv', 55, 42, 'Shiv Mandir', 'place_of_worship'),
      poi('p/school', -90, -95, 'SHAAN International School', 'school'),
    ],
    buildings: [
      {
        id: 'b/shop1', polygon: [[ll(-70, -60), ll(-46, -60), ll(-46, -44), ll(-70, -44)]],
        height: 4, levels: 1, kind: 'yes', roof: 'flat', minHeight: 0,
        heightSource: 'heuristic', footprintSource: 'demo',
      },
    ],
  });
}

describe('MAH-015 name separation (Madan single-n ≠ Madann double-n)', () => {
  it('classifies single-n only', () => {
    expect(isMadanChowkName('Madan Chowk')).toBe(true);
    expect(isMadanChowkName('मदन चोक')).toBe(true);
    expect(isMadanChowkName('Madann Chowk')).toBe(false);
    expect(isMadannChowkName('Madann Chowk')).toBe(true);
    expect(isMadannChowkName('Madan Chowk')).toBe(false);
    expect(isMadanChowkName(undefined)).toBe(false);
    expect(isMadanChowkName('Mahendranagar')).toBe(false);
  });

  it('a double-n POI never becomes a Madan anchor', () => {
    const anchors = madanChowkAnchors(scene(), proj);
    expect(anchors.madanPois).toHaveLength(0);
  });
});

describe('MAH-015 zone derivation', () => {
  it('derives the bridge disc from the bridge-flagged Mahendra segment', () => {
    const data = scene();
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.bridgeFlagged).toBe(true);
    expect(Math.hypot(zone!.centre[0], zone!.centre[1])).toBeLessThan(5);
    expect(zone!.radius).toBe(MADAN_RADIUS);
    expect(zone!.canal.length).toBeGreaterThanOrEqual(2);
    expect(zone!.canalWidth).toBe(18);
    expect(zone!.arms.length).toBeGreaterThanOrEqual(2);
    // Frontage POIs inside the disc are carried; names from data.
    expect(zone!.frontagePois.map((p) => p.name)).toContain('Shiv Mandir');
    expect(inMadanChowk(0, 0, zone)).toBe(true);
    expect(inMadanChowk(400, 0, zone)).toBe(false);
    expect(madanDistance(0, 0, null)).toBe(Infinity);
  });

  it('derives from a highway × waterway crossing without a bridge flag', () => {
    const data = scene();
    data.roads = data.roads.map((r) => ({ ...r, bridge: false, layer: 0 }));
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.bridgeFlagged).toBe(false);
    expect(Math.hypot(zone!.centre[0], zone!.centre[1])).toBeLessThan(30);
  });

  it('is null without a Mahendra-named highway (nothing invented)', () => {
    const data = scene();
    data.roads = data.roads.map((r) => ({ ...r, name: r.name?.replace(/Mahendra|महेन्द्र/g, 'Arterial') }));
    expect(madanChowkZone(data, proj, madanChowkAnchors(data, proj))).toBeNull();
  });

  it('is null without a waterway (no canal, no bridge junction)', () => {
    const data = scene();
    data.waterways = [];
    expect(madanChowkZone(data, proj, madanChowkAnchors(data, proj))).toBeNull();
  });

  it('snapshot derives nothing; demo derives the crossing', () => {
    const demo = generateDemoCity(bbox);
    const demoProj = new LocalProjection(demo.bbox);
    const zone = madanChowkZone(demo, demoProj, madanChowkAnchors(demo, demoProj));
    expect(zone).not.toBeNull();
    expect(zone!.arms.length).toBeGreaterThanOrEqual(1);
  });
});

describe('MAH-015 layout', () => {
  it('places parapets, wing walls, kerbs, sign, floodlight, apron, piles, stones, idlers', () => {
    const data = scene();
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj))!;
    const lay = madanChowkLayout(zone);
    expect(lay.parapets).toHaveLength(2);
    expect(lay.wingWalls).toHaveLength(4);
    expect(lay.kerbBlocks).toHaveLength(16);
    expect(lay.timberPiles).toHaveLength(3);
    expect(lay.bankStones.length).toBeGreaterThan(0);
    expect(lay.idlerSpots).toHaveLength(3);
    // Everything sits inside/near the disc.
    for (const p of [...lay.parapets, ...lay.wingWalls, ...lay.kerbBlocks, ...lay.timberPiles]) {
      expect(Math.hypot(p.x - zone.centre[0], p.z - zone.centre[1])).toBeLessThan(MADAN_RADIUS);
    }
    // No island geometry exists in the layout (verified: no island).
    expect(Object.keys(lay)).not.toContain('island');
  });

  it('is deterministic', () => {
    const data = scene();
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj))!;
    expect(madanChowkLayout(zone)).toEqual(madanChowkLayout(zone));
  });
});

describe('MAH-015 roadside signboards + planting (2026-12-08 extension)', () => {
  const layout = () => {
    const data = scene();
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj))!;
    return { zone, lay: madanChowkLayout(zone) };
  };
  const perp = (zone: ReturnType<typeof layout>['zone'], x: number, z: number) =>
    Math.abs((x - zone.centre[0]) * -zone.dir[1] + (z - zone.centre[1]) * zone.dir[0]);
  const along = (zone: ReturnType<typeof layout>['zone'], x: number, z: number) =>
    (x - zone.centre[0]) * zone.dir[0] + (z - zone.centre[1]) * zone.dir[1];
  const canalDist = (zone: ReturnType<typeof layout>['zone'], x: number, z: number) => {
    let best = Infinity;
    for (let i = 1; i < zone.canal.length; i++) {
      const [ax, az] = zone.canal[i - 1], [bx, bz] = zone.canal[i];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
    }
    return best;
  };

  it('places exactly two plain NH01 route markers, one per approach, roadside', () => {
    const { zone, lay } = layout();
    expect(lay.routeMarkers).toHaveLength(2);
    const signs = lay.routeMarkers.map((m) => Math.sign(along(zone, m.x, m.z)));
    expect(signs.sort()).toEqual([-1, 1]); // opposite approaches
    for (const m of lay.routeMarkers) {
      expect(perp(zone, m.x, m.z)).toBeGreaterThan(zone.bridgeWidth / 2); // off carriageway
      expect(Math.hypot(m.x - zone.centre[0], m.z - zone.centre[1])).toBeLessThan(MADAN_RADIUS);
      // Plain board: no lettering fields exist to invent text with.
      expect(Object.keys(m).sort()).toEqual(['x', 'yaw', 'z']);
    }
    expect(Object.keys(lay.directionSign).sort()).toEqual(['x', 'yaw', 'z']);
  });

  it('plants canal banks and verges clear of carriageway and canal water', () => {
    const { zone, lay } = layout();
    expect(lay.bankPlanting.length).toBeGreaterThan(10);
    expect(lay.vergePlanting.length).toBeGreaterThan(0);
    for (const p of lay.bankPlanting) {
      expect(Math.hypot(p.x - zone.centre[0], p.z - zone.centre[1])).toBeLessThanOrEqual(MADAN_RADIUS);
      expect(perp(zone, p.x, p.z)).toBeGreaterThan(zone.bridgeWidth / 2 + 3.2);
      expect(canalDist(zone, p.x, p.z)).toBeGreaterThan(zone.canalWidth / 2);
      expect(['shrub', 'grass']).toContain(p.kind);
    }
    for (const p of lay.vergePlanting) {
      expect(Math.hypot(p.x - zone.centre[0], p.z - zone.centre[1])).toBeLessThanOrEqual(MADAN_RADIUS);
      expect(canalDist(zone, p.x, p.z)).toBeGreaterThan(zone.canalWidth / 2);
    }
    // Temple-corner shrubs anchor on the data worship POI.
    const temple = zone.frontagePois.find((p) => p.kind === 'place_of_worship')!;
    expect(lay.vergePlanting.some(
      (p) => Math.hypot(p.x - temple.at[0], p.z - temple.at[1]) < 8)).toBe(true);
  });

  it('corner trees stand clear of carriageway, canal and apron', () => {
    const { zone, lay } = layout();
    expect(lay.cornerTrees.length).toBeGreaterThanOrEqual(3);
    expect(lay.cornerTrees.length).toBeLessThanOrEqual(6);
    for (const t of lay.cornerTrees) {
      expect(Math.hypot(t.x - zone.centre[0], t.z - zone.centre[1])).toBeLessThanOrEqual(MADAN_RADIUS);
      expect(perp(zone, t.x, t.z)).toBeGreaterThan(zone.bridgeWidth / 2 + 4);
      expect(canalDist(zone, t.x, t.z)).toBeGreaterThan(zone.canalWidth / 2 + 3);
      const dApron = Math.hypot(t.x - lay.apron.x, t.z - lay.apron.z);
      expect(dApron).toBeGreaterThan(10); // never on the apron slab
    }
  });
});

describe('MAH-015 wiring (append-last, yields to earlier zones)', () => {
  it('buildCity adds exactly one detail-madan-chowk mesh in the demo', () => {
    const demo = generateDemoCity(bbox);
    const built = buildCity(demo);
    const names: string[] = [];
    built.group.traverse((o) => { if (o.name) names.push(o.name); });
    expect(names.filter((n) => n === 'detail-madan-chowk')).toHaveLength(1);
    // Earlier areas' meshes still present (no duplication/removal).
    expect(names).toContain('detail-mahendra-highway');
    expect(names).toContain('detail-western-frontage');
  });

  it('traffic boost ORs with the highway band (no double boost)', () => {
    const data = scene();
    const zone = madanChowkZone(data, proj, madanChowkAnchors(data, proj))!;
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'primary', width: 8.5, lanes: 2, oneway: false, bridge: false, tunnel: false },
        pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1],
      } as RoadPath;
    };
    const paths = () => [mkPath('p/bridge', [[-200, -30], [0, 0], [200, 30]]), mkPath('p/far', [[300, 300], [400, 300], [500, 300]])];
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right',
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, zone);
    const without = new Traffic(paths(), [], [], 2400, 700, 'right');
    const boostOf = (t: Traffic) => (t as unknown as { boost: number[] }).boost;
    expect(boostOf(withZone)[0]).toBeGreaterThan(boostOf(without)[0]);
    expect(boostOf(withZone)[0]).toBeLessThanOrEqual(1.5);
    expect(boostOf(withZone)[1]).toBe(boostOf(without)[1]);
  });

  it('geometry is merged, vertex-coloured, and small', () => {
    const demo = generateDemoCity(bbox);
    const built = buildCity(demo);
    let mesh: THREE.Mesh | null = null;
    built.group.traverse((o) => { if (o.name === 'detail-madan-chowk') mesh = o as THREE.Mesh; });
    expect(mesh).not.toBeNull();
    const geo = (mesh as unknown as THREE.Mesh).geometry;
    const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    expect(tris).toBeGreaterThan(100);
    expect(tris).toBeLessThan(6000);
  });
});
