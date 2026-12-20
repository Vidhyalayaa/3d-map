import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { buildOverpassQuery, parseOverpass } from '../src/data/osm';
import { roadsFromSegment, sampleTreeRow } from '../src/data/overtureBase';
import { archetypeOf, makeBuilding } from '../src/data/buildings';
import { generateDemoCity } from '../src/data/demo';
import type { Building, CityData, Road, Waterway } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  bridgeCrossings,
  buildRoads,
  culvertCrossings,
  MAX_BRIDGE_CROSSINGS,
  type RoadPath,
} from '../src/scene/roads';
import type { XZ } from '../src/scene/geometry';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

let seq = 0;
const mkRoad = (pts: XZ[], extra: Partial<Road> = {}): Road => ({
  id: `test/road/${seq++}`,
  line: pts.map(([x, z]) => ll(x, z)),
  cls: 'residential',
  width: 6.6,
  lanes: 2,
  oneway: false,
  layer: 0,
  bridge: false,
  tunnel: false,
  ...extra,
});
const mkWater = (pts: XZ[], width: number): Waterway => ({
  id: `test/water/${seq++}`,
  line: pts.map(([x, z]) => ll(x, z)),
  width,
});
const mkPath = (road: Road, pts: XZ[]): RoadPath => {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] };
};
const meshByName = (group: THREE.Group, name: string): THREE.Mesh | undefined => {
  let found: THREE.Mesh | undefined;
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name === name) found = o as THREE.Mesh; });
  return found;
};
const triCount = (mesh: THREE.Mesh | undefined): number => {
  if (!mesh) return 0;
  const g = mesh.geometry as THREE.BufferGeometry;
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
};
const instByName = (group: THREE.Group, name: string): THREE.InstancedMesh | undefined => {
  let found: THREE.InstancedMesh | undefined;
  group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh; });
  return found;
};

const sq = (x: number, y: number, s = 0.0004) => [
  { lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x },
];
const obbox = { south: 28.96, west: 80.17, north: 28.97, east: 80.18 };

describe('COMPLETENESS ROUND — OSM parser coverage (jungles, river, roads)', () => {
  const data = parseOverpass(obbox, {
    elements: [
      { type: 'way', id: 1, tags: { natural: 'wood' }, geometry: sq(80.171, 28.961) },
      {
        type: 'relation', id: 2, tags: { landuse: 'forest' },
        members: [
          { type: 'way', role: 'outer', geometry: sq(80.173, 28.963, 0.001).slice(0, 3) },
          { type: 'way', role: 'outer', geometry: sq(80.173, 28.963, 0.001).slice(2) },
        ],
      },
      { type: 'way', id: 3, tags: { natural: 'scrub' }, geometry: sq(80.175, 28.965) },
      { type: 'way', id: 4, tags: { natural: 'sand' }, geometry: sq(80.177, 28.961) },
      { type: 'way', id: 5, tags: { natural: 'wetland' }, geometry: sq(80.179, 28.963) },
      { type: 'way', id: 6, tags: { waterway: 'ditch' }, geometry: [{ lat: 28.961, lon: 80.171 }, { lat: 28.969, lon: 80.171 }] },
      { type: 'way', id: 7, tags: { highway: 'ford' }, geometry: [{ lat: 28.965, lon: 80.171 }, { lat: 28.965, lon: 80.179 }] },
      { type: 'way', id: 8, tags: { highway: 'construction' }, geometry: [{ lat: 28.967, lon: 80.171 }, { lat: 28.967, lon: 80.179 }] },
      { type: 'way', id: 9, tags: { highway: 'busway' }, geometry: [{ lat: 28.963, lon: 80.171 }, { lat: 28.963, lon: 80.179 }] },
      { type: 'way', id: 10, tags: { highway: 'pedestrian', area: 'yes' }, geometry: sq(80.172, 28.968) },
      { type: 'way', id: 11, tags: { highway: 'corridor' }, geometry: [{ lat: 28.962, lon: 80.171 }, { lat: 28.962, lon: 80.179 }] },
    ],
  });

  it('maps wood/forest/scrub/sand/wetland areas (incl. relations)', () => {
    const kinds = data.areas.map((a) => a.kind).sort();
    expect(kinds).toEqual(['forest', 'forest', 'grass', 'grass', 'plaza', 'sand']);
  });

  it('keeps ditches as waterways at ditch width', () => {
    expect(data.waterways).toHaveLength(1);
    expect(data.waterways[0].width).toBe(3);
  });

  it('keeps ford/construction as paths and busway as service; drops corridor', () => {
    expect(data.roads.map((r) => r.cls).sort()).toEqual(['path', 'path', 'service']);
  });

  it('query fetches the new clauses', () => {
    const q = buildOverpassQuery(obbox);
    expect(q).toContain('ditch');
    expect(q).toContain('relation["landuse"="forest"]');
    expect(q).toContain('natural"~"^(wood|scrub|sand|beach|wetland|grassland)$');
    expect(q).toContain('relation["natural"="wood"]');
  });
});

describe('COMPLETENESS ROUND — Overture coverage', () => {
  it('keeps construction segments as paths', () => {
    const roads = roadsFromSegment({ class: 'construction' }, [[80.17, 28.96], [80.18, 28.96]], 'ov/1');
    expect(roads).toHaveLength(1);
    expect(roads[0].cls).toBe('path');
  });

  it('samples tree rows along the mapped line', () => {
    const pts = sampleTreeRow([[80.17, 28.96], [80.171, 28.96]], obbox);
    // ~97 m line at 8 m spacing → 12 points, all inside the bbox.
    expect(pts.length).toBeGreaterThanOrEqual(10);
    expect(pts.length).toBeLessThanOrEqual(14);
    expect(sampleTreeRow([[80.17, 28.96]], obbox)).toHaveLength(0);
  });
});

describe('COMPLETENESS ROUND — temple archetypes', () => {
  const m = { area: 120, elongation: 1.2 };
  it('classifies mosque/chapel/synagogue as worship archetypes', () => {
    expect(archetypeOf('mosque', {}, m)).toBe('temple');
    expect(archetypeOf('chapel', {}, m)).toBe('church');
    expect(archetypeOf('synagogue', {}, m)).toBe('temple');
    expect(archetypeOf('temple', {}, m)).toBe('temple');
  });

  it('gives mosques a dome roof, temples keep pagoda', () => {
    const poly: Building['polygon'] = [[ll(-5, -5), ll(5, -5), ll(5, 5), ll(-5, 5)]];
    const mosque = makeBuilding({ id: 'm/1', polygon: poly, kind: 'mosque', tags: {}, heightSource: 'heuristic', footprintSource: 'osm' });
    expect(mosque.roof).toBe('dome');
    const temple = makeBuilding({ id: 't/1', polygon: poly, kind: 'temple', tags: {}, heightSource: 'heuristic', footprintSource: 'osm' });
    expect(temple.roof).toBe('pagoda');
  });
});

describe('COMPLETENESS ROUND — bridge crossings (untagged wide water)', () => {
  const road = mkPath(mkRoad([[-60, 0], [60, 0]]), [[-60, 0], [60, 0]]);

  it('finds a river crossing with a data-derived span', () => {
    const river = mkWater([[10, -40], [10, 40]], 25);
    const xs = bridgeCrossings([road], [river], [], proj);
    expect(xs).toHaveLength(1);
    expect(xs[0].x).toBeCloseTo(10, 4);
    expect(xs[0].span).toBeCloseTo(25, 3);
    expect(MAX_BRIDGE_CROSSINGS).toBe(250);
  });

  it('excludes narrow water (culvert territory), bridge roads and tunnels', () => {
    const ditch = mkWater([[10, -40], [10, 40]], 3);
    expect(bridgeCrossings([road], [ditch], [], proj)).toHaveLength(0);
    expect(culvertCrossings([road], [ditch], proj)).toHaveLength(1);
    const river = mkWater([[10, -40], [10, 40]], 25);
    const bridge = mkPath(mkRoad([[-60, 0], [60, 0]], { bridge: true, layer: 1 }), [[-60, 0], [60, 0]]);
    expect(bridgeCrossings([bridge], [river], [], proj)).toHaveLength(0);
    const tunnel = mkPath(mkRoad([[-60, 0], [60, 0]], { tunnel: true }), [[-60, 0], [60, 0]]);
    expect(bridgeCrossings([tunnel], [river], [], proj)).toHaveLength(0);
  });

  it('finds a water-polygon crossing and marches the span', () => {
    const ring: XZ[] = [[0, -20], [20, -20], [20, 20], [0, 20]];
    const xs = bridgeCrossings([road], [], [ring], proj);
    expect(xs).toHaveLength(1);
    expect(xs[0].span).toBeGreaterThanOrEqual(18);
    expect(xs[0].span).toBeLessThanOrEqual(22);
    expect(xs[0].x).toBeCloseTo(10, 0);
  });

  it('builds nothing when there is no water (no invented bridges)', () => {
    expect(bridgeCrossings([road], [], [], proj)).toHaveLength(0);
  });

  it('buildRoads emits a deck at a tagged river crossing', () => {
    const r = mkRoad([[-60, 0], [60, 0]]);
    const river = mkWater([[10, -40], [10, 40]], 25);
    const without = buildRoads([r], [], proj);
    const withRiver = buildRoads([r], [], proj, null, null, null, null, null, null, null, null, null, [river]);
    expect(triCount(meshByName(withRiver.group, 'elevated'))).toBeGreaterThan(triCount(meshByName(without.group, 'elevated')));
  });
});

describe('COMPLETENESS ROUND — tagged hump bridges get supports', () => {
  it('a 50 m tagged hump bridge (2-point way) rises and gets a mid pier', () => {
    // 2-point way like the Overture segments at Madan Chowk: densified so
    // the sin hump has interior vertices; h = 3.0 → hump path + mid pier.
    const r = mkRoad([[-25, 0], [25, 0]], { bridge: true, layer: 1 });
    const built = buildRoads([r], [], proj);
    expect(Math.max(...built.paths[0].heights)).toBeGreaterThan(2.5);
    const pillars = instByName(built.group, 'pillars');
    expect(pillars).toBeDefined();
    expect(pillars!.count).toBeGreaterThanOrEqual(1);
    expect(triCount(meshByName(built.group, 'elevated'))).toBeGreaterThan(0);
  });

  it('a long elevated bridge keeps its sampled pillars', () => {
    const r = mkRoad([[-100, 0], [100, 0]], { bridge: true, layer: 1 });
    const built = buildRoads([r], [], proj);
    expect(Math.max(...built.paths[0].heights)).toBeGreaterThan(6);
    expect(instByName(built.group, 'pillars')!.count).toBeGreaterThanOrEqual(2);
  });

  it('a plain road gets no pillars', () => {
    const built = buildRoads([mkRoad([[-30, 0], [30, 0]])], [], proj);
    expect(instByName(built.group, 'pillars')).toBeUndefined();
  });
});

function house(id: string, cx: number, cz: number, kind = 'house', archetype: Building['archetype'] = 'tube'): Building {
  const w = 6, d = 10;
  return {
    id,
    polygon: [[ll(cx - w / 2, cz - d / 2), ll(cx + w / 2, cz - d / 2), ll(cx + w / 2, cz + d / 2), ll(cx - w / 2, cz + d / 2)]],
    height: 7, minHeight: 0, kind, roof: 'flat', archetype,
    heightSource: 'heuristic', footprintSource: 'demo',
  };
}
function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}

describe('COMPLETENESS ROUND — temples render everywhere', () => {
  it('an OFM hindu POI without a building gets a generic shrine', () => {
    const { group } = buildCity(city({
      buildings: [house('h/0', -100, -100), house('h/1', 120, 90)],
      pois: [{ id: 'ofm/1', pos: ll(0, 0), name: 'Shiv Mandir', kind: 'hindu' }],
    }));
    const shrines = instByName(group, 'detail-shrine');
    expect(shrines).toBeDefined();
    expect(shrines!.count).toBe(1);
    expect(instByName(group, 'detail-temple-sanctum')).toBeUndefined();
  });

  it('a worship POI with a temple building gets no shrine on top', () => {
    const { group } = buildCity(city({
      buildings: [house('t/0', 0, 0, 'temple', 'temple')],
      pois: [{ id: 'ofm/2', pos: ll(2, 2), name: 'Shiv Mandir', kind: 'hindu' }],
    }));
    expect(instByName(group, 'detail-shrine')).toBeUndefined();
  });

  it('no worship POIs → no shrines (nothing invented)', () => {
    const { group } = buildCity(city({ buildings: [house('h/0', 0, 0)] }));
    expect(instByName(group, 'detail-shrine')).toBeUndefined();
  });

  it('the demo Siddhanath anchor is unchanged: one sanctum, no shrines', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    expect(instByName(group, 'detail-temple-sanctum')!.count).toBe(1);
    expect(instByName(group, 'detail-shrine')).toBeUndefined();
  });
});

describe('COMPLETENESS ROUND — snapshot data→rendered pins', () => {
  const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;

  it('snapshot carries 2 bridge roads, 3 forest areas, 1 temple building', () => {
    expect(snap.roads.filter((r) => r.bridge)).toHaveLength(2);
    expect(snap.areas.filter((a) => a.kind === 'forest')).toHaveLength(3);
    expect(snap.buildings.filter((b) => b.archetype === 'temple')).toHaveLength(1);
  });

  it('snapshot build renders bridge decks and no shrines (no worship POIs frozen)', () => {
    const { group } = buildCity(snap);
    expect(triCount(meshByName(group, 'elevated'))).toBeGreaterThan(0);
    expect(instByName(group, 'detail-shrine')).toBeUndefined();
  });
});
