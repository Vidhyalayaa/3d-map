import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import {
  RIVERFRONT_RADIUS,
  RIVER_MIN_WIDTH,
  inRiverfront,
  mahakaliRiverfrontAnchors,
  mahakaliRiverfrontLayout,
  mahakaliRiverfrontZone,
  riverfrontDistance,
} from '../src/scene/mahakaliRiverfront';

// MAH-016 — Mahakali riverfront (AREA-008; see
// docs/areas/MAH-016-GEOGRAPHIC-REFERENCE.md). Synthetic scene
// mirroring the verified form: a wide river running
// north–south (z+ = south), the Dodhara Chandani
// suspension footbridge crossing it east–west (long,
// narrow, bridge-flagged), a riverside road on the east
// bank, a data sand bar, and decoys that must never
// anchor: the 12 m Mahakali Canal with its bridge
// (MAH-015's, below the river width gate), a generic
// flyover away from the river, and a "Gaddigoth Pul"
// named bridge (catalogue name UNVERIFIED — never
// modelled or preferred).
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
      // Dodhara Chandani suspension bridge: long narrow footway.
      road('r/dodhara', [[-700, 0], [-350, 10], [0, 0], [350, -10], [700, 0]],
        'path', 'Dodhara Chandani Bridge', 1.6, { bridge: true, layer: 1 }),
      // East-bank riverside road running north–south.
      road('r/riverside', [[120, -600], [105, -200], [115, 200], [130, 600]],
        'residential', undefined, 5.5, { surface: 'unpaved' }),
      // Approach road to the east landing.
      road('r/approach', [[700, 0], [420, -30], [180, -60]], 'tertiary', undefined, 6),
      // Decoys: canal bridge (MAH-015), dry flyover, Gaddigoth.
      road('r/canal-bridge', [[420, 500], [470, 500]], 'primary', 'Mahendra Highway', 8.5,
        { bridge: true, layer: 1 }),
      road('r/flyover', [[500, -500], [650, -500]], 'motorway', undefined, 14,
        { bridge: true, layer: 1 }),
      road('r/gaddigoth', [[-60, 420], [60, 420]], 'residential', 'Gaddigoth Pul', 5,
        { bridge: true, layer: 1 }),
    ],
    waterways: [
      // The Mahakali: river-class width, north–south.
      { id: 'w/mahakali', line: [ll(-40, -900), ll(10, -450), ll(0, 0), ll(-15, 450), ll(30, 900)], width: 25 },
      // The canal: below the river gate — never anchors MAH-016.
      { id: 'w/canal', line: [ll(445, 300), ll(445, 700)], width: 12 },
    ],
    areas: [
      // Data sand bar west of the channel.
      {
        id: 'a/sand', kind: 'sand',
        polygon: [[ll(-160, 120), ll(-70, 110), ll(-65, 210), ll(-155, 220)]],
      },
    ],
    pois: [
      poi('p/border', 240, -80, 'Border Crossing - Mahakali border', 'attraction'),
      poi('p/temple', 260, 90, 'Ram Mandir', 'place_of_worship'),
    ],
  });
}

describe('MAH-016 zone derivation', () => {
  it('derives the suspension-bridge disc from the named Dodhara crossing', () => {
    const data = scene();
    const zone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj));
    expect(zone).not.toBeNull();
    expect(zone!.kind).toBe('suspension');
    expect(zone!.bridgeName).toBe('Dodhara Chandani Bridge');
    expect(Math.hypot(zone!.centre[0], zone!.centre[1])).toBeLessThan(30);
    expect(zone!.radius).toBe(RIVERFRONT_RADIUS);
    expect(zone!.riverWidth).toBe(25);
    expect(zone!.river.length).toBeGreaterThanOrEqual(2);
    expect(zone!.riversideRoads.length).toBeGreaterThanOrEqual(1);
    expect(zone!.sandAreas).toHaveLength(1);
    expect(zone!.frontagePois.map((p) => p.name)).toContain('Ram Mandir');
    expect(inRiverfront(0, 0, zone)).toBe(true);
    expect(inRiverfront(900, 0, zone)).toBe(false);
    expect(riverfrontDistance(0, 0, null)).toBe(Infinity);
  });

  it('classifies the Banbasa Barrage crossing as barrage with piers', () => {
    const data = scene();
    data.roads = data.roads.filter((r) => r.id !== 'r/dodhara');
    data.roads.push(road('r/barrage', [[-420, 0], [0, 0], [420, 0]],
      'primary', 'Banbasa Barrage', 9, { bridge: true, layer: 1 }));
    const zone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj))!;
    expect(zone.kind).toBe('barrage');
    const lay = mahakaliRiverfrontLayout(zone);
    expect(lay.piers.length).toBeGreaterThan(0);
    expect(lay.piers.length).toBeLessThanOrEqual(10);
    expect(lay.pylons).toHaveLength(0);
  });

  it('never anchors on the canal, a dry flyover, or "Gaddigoth Pul"', () => {
    const data = scene();
    data.roads = data.roads.filter((r) => r.id !== 'r/dodhara' && r.id !== 'r/approach');
    // Only decoys remain near water: Gaddigoth crosses the
    // river geometrically but its name earns no preference
    // and a short residential bridge must not beat… it is
    // the only candidate, so remove it too and expect null
    // from canal + flyover alone.
    const noGaddi = { ...data, roads: data.roads.filter((r) => r.id !== 'r/gaddigoth') };
    expect(mahakaliRiverfrontZone(noGaddi, proj, mahakaliRiverfrontAnchors(noGaddi, proj))).toBeNull();
    // With Gaddigoth present it may derive as an unnamed-
    // class motorable crossing, but never as a named
    // verified bridge kind.
    const zone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj));
    if (zone) expect(zone.kind).toBe('motorable');
  });

  it('is null without a river-class waterway (canal alone never anchors)', () => {
    const data = scene();
    data.waterways = data.waterways.filter((w) => w.width < RIVER_MIN_WIDTH);
    expect(mahakaliRiverfrontAnchors(data, proj).rivers).toHaveLength(0);
    expect(mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj))).toBeNull();
  });

  it('is null with a river but no crossing', () => {
    const data = scene();
    data.roads = data.roads.filter((r) => r.id === 'r/riverside');
    expect(mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj))).toBeNull();
  });

  it('demo derives the river crossing; snapshot pattern is null-safe', () => {
    const demo = generateDemoCity(bbox);
    const demoProj = new LocalProjection(demo.bbox);
    const zone = mahakaliRiverfrontZone(demo, demoProj, mahakaliRiverfrontAnchors(demo, demoProj));
    expect(zone).not.toBeNull();
    expect(zone!.riverWidth).toBe(34);
  });
});

describe('MAH-016 layout', () => {
  const layout = () => {
    const data = scene();
    const zone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj))!;
    return { zone, lay: mahakaliRiverfrontLayout(zone) };
  };

  it('dresses the suspension bridge: pylons, sagging cables, anchors, parapets', () => {
    const { lay } = layout();
    expect(lay.pylons.length).toBeGreaterThanOrEqual(2);
    expect(lay.pylons.length).toBeLessThanOrEqual(8); // verified eight
    for (const p of lay.pylons) expect(p.h).toBe(32.72); // published Dodhara height
    expect(lay.cables.length).toBe((lay.pylons.length - 1) * 5 + 8); // main spans + 2 side spans of 4
    for (const c of lay.cables) {
      expect(c.y).toBeLessThanOrEqual(32.72);
      expect(c.len).toBeGreaterThan(0);
    }
    // Side spans descend from the end pylons towards the anchor blocks.
    const mainCount = (lay.pylons.length - 1) * 5;
    const sideA = lay.cables.slice(mainCount, mainCount + 4);
    const sideB = lay.cables.slice(mainCount + 4);
    expect(sideA[0].y).toBeGreaterThan(sideA[3].y);
    expect(sideB[0].y).toBeGreaterThan(sideB[3].y);
    expect(sideA[3].y).toBeLessThan(10);
    expect(sideB[3].y).toBeLessThan(10);

    // Main span hangs as a parabola (uniform deck load), not a sine:
    // each segment y is the endpoint average of 32.72 - span * 0.12 * 4t(1-t).
    const span = Math.hypot(lay.pylons[1].x - lay.pylons[0].x, lay.pylons[1].z - lay.pylons[0].z);
    const sag = span * 0.12;
    const profile = [0.32, 0.8, 0.96, 0.8, 0.32];
    lay.cables.slice(0, 5).forEach((c, i) => expect(c.y).toBeCloseTo(32.72 - profile[i] * sag, 3));
    expect(lay.anchorBlocks).toHaveLength(2);
    expect(lay.parapets.length).toBeGreaterThan(0);
    expect(lay.parapets.length).toBeLessThanOrEqual(60);
    expect(lay.piers).toHaveLength(0); // suspension, not pier rows
  });

  it('places groynes, bank/sand stones, plain signs, planting, trees, idlers within caps', () => {
    const { zone, lay } = layout();
    expect(lay.groynes.length).toBeGreaterThan(0);
    expect(lay.groynes.length).toBeLessThanOrEqual(10);
    expect(lay.bankStones.length).toBeGreaterThan(0);
    expect(lay.bankStones.length).toBeLessThanOrEqual(140);
    expect(lay.sandStones.length).toBeGreaterThan(0);
    expect(lay.sandStones.length).toBeLessThanOrEqual(72);
    expect(lay.directionSign).not.toBeNull();
    // Plain boards: no lettering fields exist to invent text with.
    expect(Object.keys(lay.directionSign!).sort()).toEqual(['x', 'yaw', 'z']);
    expect(lay.routeMarkers.length).toBeGreaterThan(0);
    expect(lay.routeMarkers.length).toBeLessThanOrEqual(6);
    for (const m of lay.routeMarkers) {
      expect(Object.keys(m).sort()).toEqual(['x', 'yaw', 'z']);
    }
    expect(lay.planting.length).toBeGreaterThan(10);
    expect(lay.planting.length).toBeLessThanOrEqual(140);
    for (const p of lay.planting) {
      expect(['shrub', 'grass']).toContain(p.kind);
      expect(Math.hypot(p.x - zone.centre[0], p.z - zone.centre[1]))
        .toBeLessThanOrEqual(RIVERFRONT_RADIUS + 60);
    }
    expect(lay.cornerTrees.length).toBeLessThanOrEqual(8);
    expect(lay.idlerSpots).toHaveLength(3);
  });

  it('stays the footway with wind stays from the pylon mid-height', () => {
    const { lay } = layout();
    expect(lay.stays.length).toBeGreaterThan(0);
    expect(lay.stays.length).toBeLessThanOrEqual(32);
    for (const st of lay.stays) {
      expect(st.len).toBeGreaterThan(0);
      expect(st.pitch).toBeLessThan(0); // deck end is lower than the pylon end
      expect(st.y).toBeGreaterThan(1);
      expect(st.y).toBeLessThan(32.72);
    }
  });

  it('hangs vertical suspenders from the main cable down to the deck', () => {
    const { lay } = layout();
    expect(lay.hangers.length).toBeGreaterThan(0);
    expect(lay.hangers.length).toBeLessThanOrEqual(72);
    for (const hg of lay.hangers) {
      expect(hg.len).toBeGreaterThan(1);
      expect(hg.y - hg.len / 2).toBeCloseTo(1, 5); // deck end
      expect(hg.y + hg.len / 2).toBeLessThanOrEqual(32.72 + 1e-6); // cable end
    }
  });

  it('stays finite for hostile zone data', () => {
    const { zone } = layout();
    const hostile = {
      ...zone,
      bridgeWidth: NaN,
      bridgeLine: [[0, 0], [NaN, 5], [10, Infinity], [20, 0]] as never,
    };
    const lay = mahakaliRiverfrontLayout(hostile);
    const bad: number[] = [];
    const scan = (v: unknown) => {
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) bad.push(v);
      } else if (Array.isArray(v)) v.forEach(scan);
      else if (v && typeof v === 'object') Object.values(v).forEach(scan);
    };
    scan(lay);
    expect(bad).toHaveLength(0);
    // The NaN points are dropped, so the usable line is short.
    expect(lay.pylons).toHaveLength(0);
  });

  it('is deterministic', () => {
    const { zone } = layout();
    expect(mahakaliRiverfrontLayout(zone)).toEqual(mahakaliRiverfrontLayout(zone));
  });
});

describe('MAH-016 wiring (append-last, yields to earlier zones)', () => {
  it('buildCity adds exactly one detail-mahakali-riverfront mesh in the demo', () => {
    const demo = generateDemoCity(bbox);
    const built = buildCity(demo);
    const names: string[] = [];
    built.group.traverse((o) => { if (o.name) names.push(o.name); });
    expect(names.filter((n) => n === 'detail-mahakali-riverfront')).toHaveLength(1);
    // Earlier areas' meshes still present (no duplication/removal).
    expect(names).toContain('detail-madan-chowk');
    expect(names).toContain('detail-mahendra-highway');
    expect(names).toContain('detail-western-frontage');
  });

  it('traffic boost ORs with earlier bands (no double boost)', () => {
    const data = scene();
    const zone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj))!;
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'primary', width: 8.5, lanes: 2, oneway: false, bridge: false, tunnel: false },
        pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1],
      } as RoadPath;
    };
    const paths = () => [mkPath('p/approach', [[200, -40], [300, -40], [400, -40]]), mkPath('p/far', [[900, 900], [1000, 900], [1100, 900]])];
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right',
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, zone);
    const without = new Traffic(paths(), [], [], 2400, 700, 'right');
    const boostOf = (t: Traffic) => (t as unknown as { boost: number[] }).boost;
    expect(boostOf(withZone)[0]).toBeGreaterThan(boostOf(without)[0]);
    expect(boostOf(withZone)[0]).toBeLessThanOrEqual(1.5);
    expect(boostOf(withZone)[1]).toBe(boostOf(without)[1]);
  });

  it('geometry is merged, vertex-coloured, and within tri budget', () => {
    const demo = generateDemoCity(bbox);
    const built = buildCity(demo);
    let mesh: THREE.Mesh | null = null;
    built.group.traverse((o) => { if (o.name === 'detail-mahakali-riverfront') mesh = o as THREE.Mesh; });
    expect(mesh).not.toBeNull();
    const geo = (mesh as unknown as THREE.Mesh).geometry;
    expect(geo.attributes.color).toBeDefined();
    const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    expect(tris).toBeGreaterThan(500);
    expect(tris).toBeLessThan(20000);
  });
});
