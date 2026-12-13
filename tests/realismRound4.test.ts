import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { LocalProjection } from '../src/geo/projection';
import type { AreaFeature, CityData, Road, RoadClass, Waterway } from '../src/data/types';
import { parseOverpass } from '../src/data/osm';
import { areaFromLand, areaFromLandUse, coverFromLandCover, roadsFromSegment } from '../src/data/overtureBase';
import { buildRoads, roadSurfaceKind } from '../src/scene/roads';
import { areaColorOf, buildLandscape, getsBunds, isCoverSub, SUB_COLORS } from '../src/scene/landscape';
import { patchGroundTone } from '../src/scene/visualPatches';
import { surfaceMaterial } from '../src/scene/realistic';
import { sunState } from '../src/scene/sun';
import { ACTIVE_REGION } from '../src/config';
import { SpatialGrid } from '../src/scene/spatial';
import type { XZ } from '../src/scene/geometry';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

let seq = 0;
const mkRoad = (pts: XZ[], cls: RoadClass, extra: Partial<Road> = {}): Road => ({
  id: `test/r4/road/${seq++}`,
  line: pts.map(([x, z]) => ll(x, z)),
  cls,
  width: 13.6,
  lanes: 4,
  oneway: false,
  layer: 0,
  bridge: false,
  tunnel: false,
  ...extra,
});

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
const hasVertexColor = (mesh: THREE.Mesh | undefined, hex: string): boolean => {
  if (!mesh) return false;
  const col = (mesh.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) return false;
  const base = new THREE.Color(hex);
  for (let i = 0; i < col.count; i++) {
    if (Math.abs(col.getX(i) - base.r) < 0.02 && Math.abs(col.getY(i) - base.g) < 0.02 && Math.abs(col.getZ(i) - base.b) < 0.02) return true;
  }
  return false;
};

/** Run a material's onBeforeCompile against a fake shader (same helper as realismRound3). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

describe('REALISM ROUND 4 — Overture road_surface reaches the renderer', () => {
  const line: [number, number][] = [[80.17, 28.96], [80.18, 28.96]];

  it('paved segments carry surface=paved and read as asphalt', () => {
    const roads = roadsFromSegment(
      { class: 'residential', subtype: 'road', road_surface: JSON.stringify([{ value: 'paved' }]) },
      line, 'ov/r4/1',
    );
    expect(roads).toHaveLength(1);
    expect(roads[0].surface).toBe('paved');
    expect(roadSurfaceKind(roads[0])).toBe('asphalt');
  });

  it('unpaved segments carry surface=unpaved and read as dirt even when wide', () => {
    const roads = roadsFromSegment(
      { class: 'primary', subtype: 'road', road_surface: JSON.stringify([{ value: 'unpaved' }]) },
      line, 'ov/r4/2',
    );
    expect(roads[0].surface).toBe('unpaved');
    // A wide primary would infer asphalt; the real surface tag must win.
    expect(roadSurfaceKind(roads[0])).toBe('dirt');
  });

  it('ranged surfaces are evaluated at each piece middle (level-cut pieces)', () => {
    const roads = roadsFromSegment(
      {
        class: 'residential', subtype: 'road',
        level_rules: JSON.stringify([{ value: 1, between: [0.5, 1] }]),
        road_surface: JSON.stringify([
          { value: 'unpaved', between: [0, 0.5] },
          { value: 'paved', between: [0.5, 1] },
        ]),
      },
      line, 'ov/r4/3',
    );
    expect(roads).toHaveLength(2);
    expect(roads[0].surface).toBe('unpaved');
    expect(roads[1].surface).toBe('paved');
  });

  it('segments without road_surface keep surface undefined (class inference unchanged)', () => {
    const roads = roadsFromSegment({ class: 'residential', subtype: 'road' }, line, 'ov/r4/4');
    expect(roads[0].surface).toBeUndefined();
    const empty = roadsFromSegment(
      { class: 'residential', subtype: 'road', road_surface: '[]' },
      line, 'ov/r4/5',
    );
    expect(empty[0].surface).toBeUndefined();
  });
});

describe('REALISM ROUND 4 — lane dividers from real lane counts', () => {
  const markings = (lanes: number) => {
    const r = buildRoads([mkRoad([[-150, 0], [150, 0]], 'primary', { lanes })], [], proj);
    return triCount(meshByName(r.group, 'markings'));
  };

  it('4+ lane roads get divider dashes at ±¼ width (more marking tris than 2-lane)', () => {
    const two = markings(2);
    const four = markings(4);
    const six = markings(6);
    expect(two).toBeGreaterThan(0);
    // Two extra dash rows → roughly triple the dash quads (edge lines shared).
    expect(four).toBeGreaterThan(two * 1.5);
    expect(six).toBe(four);
  });

  it('3-lane roads keep the centre line only (no dividers)', () => {
    expect(markings(3)).toBe(markings(2));
  });
});

describe('REALISM ROUND 4 — finer landcover classes from OSM tags', () => {
  const sq = (x: number, y: number, s = 0.0004) => [
    { lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x },
  ];
  const way = (id: number, tags: Record<string, string>, x = 80.17, y = 28.96) => ({
    type: 'way' as const, id, tags, geometry: sq(x, y),
  });

  it('orchard/vineyard keep field kind with plantation subs; farmland has none', () => {
    const data = parseOverpass(bbox, {
      elements: [
        way(1, { landuse: 'orchard' }),
        way(2, { landuse: 'vineyard' }, 80.171),
        way(3, { landuse: 'farmland' }, 80.172),
        way(4, { landuse: 'plant_nursery' }, 80.173),
      ],
    });
    const byId = new Map(data.areas.map((a) => [a.id, a]));
    expect(byId.get('way/1')).toMatchObject({ kind: 'field', sub: 'orchard' });
    expect(byId.get('way/2')).toMatchObject({ kind: 'field', sub: 'vineyard' });
    expect(byId.get('way/3')).toMatchObject({ kind: 'field' });
    expect(byId.get('way/3')?.sub).toBeUndefined();
    expect(byId.get('way/4')).toMatchObject({ kind: 'field', sub: 'orchard' });
  });

  it('meadow/cemetery/scrub/wetland keep grass kind with their own subs; pitch unchanged', () => {
    const data = parseOverpass(bbox, {
      elements: [
        way(11, { landuse: 'meadow' }),
        way(12, { landuse: 'cemetery' }, 80.171),
        way(13, { natural: 'scrub' }, 80.172),
        way(14, { natural: 'wetland' }, 80.173),
        way(15, { leisure: 'pitch' }, 80.174),
        way(16, { landuse: 'grass' }, 80.175),
      ],
    });
    const byId = new Map(data.areas.map((a) => [a.id, a]));
    expect(byId.get('way/11')).toMatchObject({ kind: 'grass', sub: 'meadow' });
    expect(byId.get('way/12')).toMatchObject({ kind: 'grass', sub: 'cemetery' });
    expect(byId.get('way/13')).toMatchObject({ kind: 'grass', sub: 'scrub' });
    expect(byId.get('way/14')).toMatchObject({ kind: 'grass', sub: 'wetland' });
    expect(byId.get('way/15')).toMatchObject({ kind: 'grass', sub: 'pitch' });
    expect(byId.get('way/16')?.sub).toBeUndefined();
  });

  it('intermittent waterways carry the flag; perennial ones do not', () => {
    const lineGeom = [{ lat: 28.96, lon: 80.17 }, { lat: 28.961, lon: 80.171 }];
    const data = parseOverpass(bbox, {
      elements: [
        { type: 'way', id: 21, tags: { waterway: 'stream', intermittent: 'yes' }, geometry: lineGeom },
        { type: 'way', id: 22, tags: { waterway: 'stream' }, geometry: lineGeom },
      ],
    });
    expect(data.waterways).toHaveLength(2);
    expect(data.waterways[0].intermittent).toBe(true);
    expect(data.waterways[1].intermittent).toBeUndefined();
  });
});

describe('REALISM ROUND 4 — Overture land class mapping', () => {
  it('land_use: meadow is grass (not paddy field), plantations and quarry keep subs', () => {
    expect(areaFromLandUse('agriculture', 'meadow')).toEqual({ kind: 'grass', sub: 'meadow' });
    expect(areaFromLandUse('agriculture', 'farmland')).toEqual({ kind: 'field', sub: undefined });
    expect(areaFromLandUse('agriculture', 'orchard')).toEqual({ kind: 'field', sub: 'orchard' });
    expect(areaFromLandUse('agriculture', 'vineyard')).toEqual({ kind: 'field', sub: 'vineyard' });
    expect(areaFromLandUse('cemetery', 'cemetery')).toEqual({ kind: 'grass', sub: 'cemetery' });
    expect(areaFromLandUse('resource_extraction', 'quarry')).toEqual({ kind: 'sand', sub: 'quarry' });
    expect(areaFromLandUse('recreation', 'pitch')).toEqual({ kind: 'grass', sub: 'pitch' });
    expect(areaFromLandUse('residential', 'residential')).toBeNull();
  });

  it('land: shrub/wetland keep finer subs', () => {
    expect(areaFromLand('shrub')).toEqual({ kind: 'grass', sub: 'scrub' });
    expect(areaFromLand('wetland')).toEqual({ kind: 'grass', sub: 'wetland' });
    expect(areaFromLand('forest')).toEqual({ kind: 'forest', sub: undefined });
    expect(areaFromLand('grass')).toEqual({ kind: 'grass', sub: undefined });
    expect(areaFromLand('sand')).toEqual({ kind: 'sand', sub: undefined });
    expect(areaFromLand('rock')).toBeNull();
  });

  it('land_cover: satellite classes map to palette-only cover subs', () => {
    expect(coverFromLandCover('forest')).toEqual({ kind: 'forest', sub: 'cover-forest' });
    expect(coverFromLandCover('crop')).toEqual({ kind: 'field', sub: 'cover-crop' });
    expect(coverFromLandCover('barren')).toEqual({ kind: 'sand', sub: 'cover-barren' });
    expect(coverFromLandCover('shrub')).toEqual({ kind: 'grass', sub: 'cover-shrub' });
    expect(coverFromLandCover('grass')).toEqual({ kind: 'grass', sub: 'cover-grass' });
    expect(coverFromLandCover('urban')).toEqual({ kind: 'grass', sub: 'cover-urban' });
    expect(coverFromLandCover('water')).toBeNull();
    expect(coverFromLandCover('snow')).toBeNull();
  });
});

describe('REALISM ROUND 4 — landscape sub treatments', () => {
  const mkArea = (kind: AreaFeature['kind'], sub?: string): AreaFeature => ({
    id: `test/r4/area/${kind}/${sub ?? 'none'}`,
    polygon: [[ll(-40, -40), ll(40, -40), ll(40, 40), ll(-40, 40)]],
    kind,
    sub,
  });

  it('areaColorOf: sub colours win, fields keep the season tint, kinds keep base colours', () => {
    expect(areaColorOf(mkArea('field', 'orchard'))).toBe(SUB_COLORS.orchard);
    expect(areaColorOf(mkArea('grass', 'wetland'))).toBe(SUB_COLORS.wetland);
    expect(areaColorOf(mkArea('forest', 'cover-forest'))).toBe('#639f4b');
    const tinted = areaColorOf(mkArea('field'));
    expect(tinted).toBeInstanceOf(THREE.Color); // fieldTint
    expect(areaColorOf(mkArea('park'))).toBe('#82bf5f');
    expect(areaColorOf(mkArea('grass'))).toBe('#96c96e');
  });

  it('bunds outline farmland only — never plantations or satellite crop cover', () => {
    expect(getsBunds(mkArea('field'))).toBe(true);
    expect(getsBunds(mkArea('field', 'orchard'))).toBe(false);
    expect(getsBunds(mkArea('field', 'vineyard'))).toBe(false);
    expect(getsBunds(mkArea('field', 'cover-crop'))).toBe(false);
    expect(getsBunds(mkArea('grass'))).toBe(false);
  });

  it('isCoverSub recognises exactly the cover-* subs', () => {
    expect(isCoverSub('cover-forest')).toBe(true);
    expect(isCoverSub('cover-urban')).toBe(true);
    expect(isCoverSub('orchard')).toBe(false);
    expect(isCoverSub('pitch')).toBe(false);
    expect(isCoverSub(undefined)).toBe(false);
  });

  it('sub colours stay clear of the ground-shader colour masks (except intentional shares)', () => {
    const lin = (hex: string) => new THREE.Color(hex);
    const dist = (a: string, b: string) => {
      const ca = lin(a), cb = lin(b);
      return Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
    };
    const PARK = '#82bf5f', PLAZA = '#e2d8c2', FOREST = '#639f4b';
    for (const [sub, hex] of Object.entries(SUB_COLORS)) {
      if (sub === 'cover-forest') {
        expect(hex).toBe(FOREST); // intentional: satellite tree cover gets the forest-floor treatment
        continue;
      }
      // parkMask/plazaMask smoothstep(0.04, 0.09); scrubMask smoothstep(0.015, 0.05).
      expect(dist(hex, PARK), `${sub} vs park`).toBeGreaterThan(0.09);
      expect(dist(hex, PLAZA), `${sub} vs plaza`).toBeGreaterThan(0.09);
      expect(dist(hex, FOREST), `${sub} vs forest`).toBeGreaterThan(0.05);
    }
    // cover-crop shares the field base colour exactly (crop cover is fields).
    expect(SUB_COLORS['cover-crop']).toBe('#a2ba6c');
  });

  it('intermittent waterways render as dry beds in the greens mesh, not as water', () => {
    const mkWater = (pts: XZ[], width: number, intermittent?: boolean): Waterway => ({
      id: `test/r4/water/${seq++}`,
      line: pts.map(([x, z]) => ll(x, z)),
      width,
      intermittent,
    });
    const base: CityData = {
      bbox, buildings: [], roads: [], rails: [], areas: [], trees: [], pois: [],
      waterways: [mkWater([[-100, -60], [100, -60]], 4), mkWater([[-100, 60], [100, 60]], 4)],
      source: 'test',
    };
    const dry: CityData = {
      ...base,
      waterways: [mkWater([[-100, -60], [100, -60]], 4), mkWater([[-100, 60], [100, 60]], 4, true)],
    };
    const wet = buildLandscape(base, proj, [], new SpatialGrid<XZ[]>(25), []);
    const seasonal = buildLandscape(dry, proj, [], new SpatialGrid<XZ[]>(25), []);
    // One water ribbon fewer in the water mesh…
    expect(triCount(meshByName(seasonal.group, 'water'))).toBeLessThan(triCount(meshByName(wet.group, 'water')));
    // …and the dry bed's gravel colour appears in the greens mesh.
    expect(hasVertexColor(meshByName(seasonal.group, 'greens'), '#d9c9a3')).toBe(true);
  });

  it('cover areas never join the tree-scatter rings (no trees planted on cover polygons)', () => {
    const data: CityData = {
      bbox, buildings: [], roads: [], rails: [], waterways: [], trees: [], pois: [],
      areas: [mkArea('forest', 'cover-forest'), mkArea('grass', 'cover-urban')],
      source: 'test',
    };
    const built = buildLandscape(data, proj, [], new SpatialGrid<XZ[]>(25), []);
    // No tree crowns/trunks should be planted for cover-only ground
    // (detail-rocks and other ground scatter are unrelated systems).
    const treeMeshes: string[] = [];
    built.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh && (o.name === 'crowns' || o.name === 'trunks')) treeMeshes.push(o.name);
    });
    expect(treeMeshes).toEqual([]);
    // Sanity: the same polygons WITHOUT cover subs do plant trees.
    const plain: CityData = {
      ...data,
      areas: [mkArea('forest'), mkArea('grass')],
    };
    const planted = buildLandscape(plain, proj, [], new SpatialGrid<XZ[]>(25), []);
    let crowns = 0;
    planted.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === 'crowns') crowns = (o as THREE.InstancedMesh).count; });
    expect(crowns).toBeGreaterThan(0);
  });
});

describe('REALISM ROUND 4 — plantation rows in both ground shaders', () => {
  it('stylised ground tone carries the plantation mask keyed on the sub colours', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat, null, null, null, null, null, null, null, null, null);
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).toContain('plantMask');
    const orchard = new THREE.Color('#7da653');
    const vineyard = new THREE.Color('#8aa84b');
    expect(fragmentShader).toContain(`vec3(${orchard.r.toFixed(4)}, ${orchard.g.toFixed(4)}, ${orchard.b.toFixed(4)})`);
    expect(fragmentShader).toContain(`vec3(${vineyard.r.toFixed(4)}, ${vineyard.g.toFixed(4)}, ${vineyard.b.toFixed(4)})`);
  });

  it('realistic greens surface carries the plantation mask too', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mat = surfaceMaterial(orig, 'greens');
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).toContain('plantMask');
  });
});

describe('REALISM ROUND 4 — sun for the real place', () => {
  it('the active region default location is Mahendranagar, not the legacy Vietnam site', () => {
    // Merge integration: main moved the default to the Far Western
    // University campus (Pradip's FWU monument), still Mahendranagar.
    expect(ACTIVE_REGION.defaultLocation.lat).toBeCloseTo(28.9548, 3);
    expect(ACTIVE_REGION.defaultLocation.lon).toBeCloseTo(80.1777, 3);
  });

  it('winter-solstice noon sun altitude at Mahendranagar is ~37.6° (90 − |28.964 − (−23.44)|)', () => {
    // 2026-12-21 06:15 UTC = 12:00 NPT (UTC+5:45), near solar noon at lon 80.178.
    const s = sunState(new Date('2026-12-21T06:15:00Z'), ACTIVE_REGION.defaultLocation.lat, ACTIVE_REGION.defaultLocation.lon);
    expect(s.altitudeDeg).toBeGreaterThan(34);
    expect(s.altitudeDeg).toBeLessThan(40);
    expect(s.night).toBe(0);
  });

  it('CityScene no longer hard-codes the Vietnam sun coordinates', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(src).not.toContain('10.8, 106.7');
    expect(src).toContain('ACTIVE_REGION.defaultLocation');
  });
});
