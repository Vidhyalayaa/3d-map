import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection } from '../src/geo/projection';
import { hashString, rng } from '../src/data/rand';
import type { AreaFeature, Building, CityData, Road, RoadClass, Waterway } from '../src/data/types';
import type { XZ } from '../src/scene/geometry';
import {
  buildLandscape,
  bundTint,
  CROWN_ARCHETYPE_SCALE,
  crownArchetype,
  crownGeometry,
  fieldTint,
} from '../src/scene/landscape';
import { MAX_PLOT_POTS, MAX_PLOT_SHRUBS, MAX_PLOT_SOIL } from '../src/scene/groundDetails';
import { patchGroundTone } from '../src/scene/visualPatches';
import type { RoadPath } from '../src/scene/roads';
import { SpatialGrid } from '../src/scene/spatial';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

let seq = 0;
const mkCity = (partial: Partial<CityData> = {}): CityData => ({
  bbox,
  buildings: [],
  roads: [],
  rails: [],
  areas: [],
  waterways: [],
  trees: [],
  pois: [],
  source: 'test',
  ...partial,
});
const mkArea = (ring: XZ[], kind: AreaFeature['kind'], id = `test/area/${seq++}`): AreaFeature => ({
  id,
  polygon: [ring.map(([x, z]) => proj.unproject(x, z))],
  kind,
});
const mkWater = (pts: XZ[], width: number): Waterway => ({
  id: `test/water/${seq++}`,
  line: pts.map(([x, z]) => proj.unproject(x, z)),
  width,
});
const mkRoad = (pts: XZ[], cls: RoadClass): Road => ({
  id: `test/road/${seq++}`,
  line: pts.map(([x, z]) => proj.unproject(x, z)),
  cls,
  width: 6.6,
  lanes: 2,
  oneway: false,
  layer: 0,
  bridge: false,
  tunnel: false,
});
const mkPath = (road: Road, pts: XZ[]): RoadPath => {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] };
};
const mkBuilding = (id: string, cx: number, cz: number, w: number, d: number, height: number): Building => ({
  id,
  polygon: [[
    proj.unproject(cx - w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz + d / 2),
    proj.unproject(cx - w / 2, cz + d / 2),
  ]],
  height,
  minHeight: 0,
  kind: 'house',
  roof: 'flat',
  heightSource: 'heuristic',
  footprintSource: 'demo',
});
const build = (data: CityData, paths: RoadPath[] = []) =>
  buildLandscape(data, proj, paths, new SpatialGrid<XZ[]>(25), []);
const instByName = (group: THREE.Group, name: string): THREE.InstancedMesh | undefined => {
  let found: THREE.InstancedMesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh;
  });
  return found;
};
const meshByName = (group: THREE.Group, name: string): THREE.Mesh | undefined => {
  let found: THREE.Mesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name) found = o as THREE.Mesh;
  });
  return found;
};
const hasVertexColor = (mesh: THREE.Mesh | undefined, hex: string): boolean => {
  if (!mesh) return false;
  const col = (mesh.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) return false;
  const base = new THREE.Color(hex);
  for (let i = 0; i < col.count; i++) {
    if (Math.abs(col.getX(i) - base.r) < 1e-4 && Math.abs(col.getY(i) - base.g) < 1e-4 && Math.abs(col.getZ(i) - base.b) < 1e-4) return true;
  }
  return false;
};
/** Building ids that pass the walls pass's walled-plot hash gate. */
const walledIds = (n: number): string[] => {
  const out: string[] = [];
  for (let i = 0; out.length < n && i < 10000; i++) {
    const id = `test/b/${i}`;
    if (rng(hashString(id) ^ 0x77c3d9)() <= 0.35) out.push(id);
  }
  return out;
};

describe('DETAIL ROUND 3 — crown archetypes', () => {
  it('crown geometry stays at the 19-triangle budget (R91 re-cull, was 23)', () => {
    const g = crownGeometry();
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    // Realism Round 7 re-pin (Part A): interior-face cull drops 13 of the
    // original 36 tris whose centroids lie deep inside another lobe —
    // buried in opaque geometry, never visible (see realismRound7.test.ts).
    expect(tris).toBe(19); // ROUND 91: droop/lump form + 0.88 interior cull reclaims 4 tris/tree
    expect(g.getAttribute('color')).toBeDefined();
    expect(g.getAttribute('normal')).toBeDefined();
  });

  it('archetype is deterministic per position and all three occur', () => {
    expect(crownArchetype(12.3, -45.6)).toBe(crownArchetype(12.3, -45.6));
    const counts = { spreading: 0, round: 0, slender: 0 };
    for (let x = -200; x < 200; x += 7) {
      for (let z = -200; z < 200; z += 7) counts[crownArchetype(x, z)]++;
    }
    const total = counts.spreading + counts.round + counts.slender;
    expect(counts.spreading / total).toBeGreaterThan(0.25);
    expect(counts.spreading / total).toBeLessThan(0.55);
    expect(counts.round / total).toBeGreaterThan(0.2);
    expect(counts.slender / total).toBeGreaterThan(0.1);
  });

  it('scale profiles order as spreading > round > slender in width, inverse in height', () => {
    expect(CROWN_ARCHETYPE_SCALE.spreading.w).toBeGreaterThan(CROWN_ARCHETYPE_SCALE.round.w);
    expect(CROWN_ARCHETYPE_SCALE.round.w).toBeGreaterThan(CROWN_ARCHETYPE_SCALE.slender.w);
    expect(CROWN_ARCHETYPE_SCALE.slender.h).toBeGreaterThan(CROWN_ARCHETYPE_SCALE.round.h);
    expect(CROWN_ARCHETYPE_SCALE.round.h).toBeGreaterThan(CROWN_ARCHETYPE_SCALE.spreading.h);
  });

  it('existing OSM tree spots keep their exact positions (appended passes add nothing without their data)', () => {
    const trees: [number, number][] = [[-100, -50], [0, 0], [120, 80], [300, -200]];
    const data = mkCity({ trees: trees.map(([x, z]) => proj.unproject(x, z)) });
    const { group, treeCount } = build(data);
    expect(treeCount).toBe(trees.length);
    const crowns = instByName(group, 'crowns')!;
    expect(crowns.count).toBe(trees.length);
    // Merge integration: main's Terai palm subset hides its broadleaf
    // crown (scale 0) and draws a palm crown at the same spot instead,
    // so exact positions are checked across both crown meshes.
    const palmCrowns = instByName(group, 'palm-crowns');
    const m = new THREE.Matrix4();
    const placed: [number, number][] = [];
    for (let i = 0; i < crowns.count; i++) {
      crowns.getMatrixAt(i, m);
      if (Math.abs(m.elements[0]) > 1e-6) placed.push([m.elements[12], m.elements[14]]);
    }
    if (palmCrowns) for (let i = 0; i < palmCrowns.count; i++) {
      palmCrowns.getMatrixAt(i, m);
      placed.push([m.elements[12], m.elements[14]]);
    }
    expect(placed.length).toBe(trees.length);
    for (const [x, z] of trees) {
      expect(placed.some(([px, pz]) => Math.abs(px - x) < 1e-4 && Math.abs(pz - z) < 1e-4)).toBe(true);
    }
  });

  it('is deterministic: two builds give identical crown matrices', () => {
    const data = mkCity({ trees: [proj.unproject(-40, 20), proj.unproject(60, -90), proj.unproject(150, 150)] });
    const a = instByName(build(data).group, 'crowns')!;
    const b = instByName(build(data).group, 'crowns')!;
    expect(Array.from(a.instanceMatrix.array)).toEqual(Array.from(b.instanceMatrix.array));
  });
});

describe('DETAIL ROUND 3 — forest infill and stream tree-lines', () => {
  const ring: XZ[] = [[-150, -150], [150, -150], [150, 150], [-150, 150]];

  it('forest landuse gets denser canopy than the same ring as park, within caps', () => {
    const forest = build(mkCity({ areas: [mkArea(ring, 'forest')] }));
    const park = build(mkCity({ areas: [mkArea(ring, 'park')] }));
    expect(forest.treeCount).toBeGreaterThan(park.treeCount);
    // Base park scatter cap 400 + forest infill cap 500 for one ring,
    // + Gap Fill R1 forest top-up cap 600 (combined ~1 tree / 25 m²).
    expect(forest.treeCount).toBeLessThanOrEqual(1500);
  });

  it('narrow waterways gain a tree-line; wide ones do not', () => {
    const line: XZ[] = [[-250, 0], [250, 0]];
    const narrow = build(mkCity({ waterways: [mkWater(line, 3)] }));
    const wide = build(mkCity({ waterways: [mkWater(line, 20)] }));
    expect(narrow.treeCount).toBeGreaterThan(10);
    expect(narrow.treeCount).toBeLessThanOrEqual(500);
    expect(wide.treeCount).toBe(0);
  });

  it('narrow waterways get a damp bank ribbon in the greens mesh; wide ones do not', () => {
    const line: XZ[] = [[-250, 0], [250, 0]];
    const narrow = build(mkCity({ waterways: [mkWater(line, 3)] }));
    const wide = build(mkCity({ waterways: [mkWater(line, 20)] }));
    expect(hasVertexColor(meshByName(narrow.group, 'greens'), '#8a7a5c')).toBe(true);
    expect(hasVertexColor(meshByName(wide.group, 'greens'), '#8a7a5c')).toBe(false);
  });
});

describe('DETAIL ROUND 3 — field season tint', () => {
  const parkGreen = new THREE.Color('#82bf5f');
  const plazaCream = new THREE.Color('#e2d8c2');
  const dist = (a: THREE.Color, b: THREE.Color) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

  it('is deterministic per area id and varies across ids', () => {
    expect(fieldTint('way/123').getHex()).toBe(fieldTint('way/123').getHex());
    const hexes = new Set(Array.from({ length: 50 }, (_, i) => fieldTint(`way/${i}`).getHex()));
    expect(hexes.size).toBeGreaterThan(20);
  });

  it('stays clear of the ground-tone shader park/plaza colour masks', () => {
    for (let i = 0; i < 500; i++) {
      const c = fieldTint(`way/${i}`);
      expect(dist(c, parkGreen)).toBeGreaterThan(0.095);
      expect(dist(c, plazaCream)).toBeGreaterThan(0.095);
    }
  });

  it('bund tint stays between its base and dark tones', () => {
    const base = new THREE.Color('#c9b088');
    const dark = new THREE.Color('#a8895e');
    for (let i = 0; i < 50; i++) {
      const c = bundTint(`way/${i}`);
      expect(c.r).toBeLessThanOrEqual(base.r + 1e-6);
      expect(c.r).toBeGreaterThanOrEqual(dark.r - 1e-6);
      expect(c.g).toBeLessThanOrEqual(base.g + 1e-6);
      expect(c.g).toBeGreaterThanOrEqual(dark.g - 1e-6);
    }
  });

  it('field polygons render with their tint; other kinds keep exact base colours', () => {
    const field = mkArea([[-60, -60], [60, -60], [60, 60], [-60, 60]], 'field', 'test/field/1');
    const grass = mkArea([[120, -60], [240, -60], [240, 60], [120, 60]], 'grass', 'test/grass/1');
    const { group } = build(mkCity({ areas: [field, grass] }));
    const greens = meshByName(group, 'greens');
    const tint = fieldTint('test/field/1');
    const col = (greens!.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute;
    let sawTint = false;
    let sawGrassBase = false;
    const grassBase = new THREE.Color('#96c96e');
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - tint.r) < 1e-4 && Math.abs(col.getY(i) - tint.g) < 1e-4) sawTint = true;
      if (Math.abs(col.getX(i) - grassBase.r) < 1e-4 && Math.abs(col.getY(i) - grassBase.g) < 1e-4) sawGrassBase = true;
    }
    expect(sawTint).toBe(true);
    expect(sawGrassBase).toBe(true);
  });
});

describe('DETAIL ROUND 3 — lane-edge tufts', () => {
  it('residential lanes gain tufts within cap; paths gain none', () => {
    const pts: XZ[] = [[-300, 0], [300, 0]];
    const res = build(mkCity(), [mkPath(mkRoad(pts, 'residential'), pts)]);
    const tufts = instByName(res.group, 'detail-lane-tufts');
    expect(tufts).toBeDefined();
    expect(tufts!.count).toBeGreaterThan(0);
    expect(tufts!.count).toBeLessThanOrEqual(1200);
    const path = build(mkCity(), [mkPath(mkRoad(pts, 'path'), pts)]);
    expect(instByName(path.group, 'detail-lane-tufts')).toBeUndefined();
  });

  it('tufts are deterministic', () => {
    const pts: XZ[] = [[-300, 0], [300, 0]];
    const a = instByName(build(mkCity(), [mkPath(mkRoad(pts, 'tertiary'), pts)]).group, 'detail-lane-tufts')!;
    const b = instByName(build(mkCity(), [mkPath(mkRoad(pts, 'tertiary'), pts)]).group, 'detail-lane-tufts')!;
    expect(a.count).toBe(b.count);
    expect(Array.from(a.instanceMatrix.array)).toEqual(Array.from(b.instanceMatrix.array));
  });
});

describe('DETAIL ROUND 3 — in-plot greenery', () => {
  const houses = (ids: string[], height = 6) =>
    ids.map((id, i) => mkBuilding(id, -300 + i * 60, -200 + (i % 3) * 80, 10, 12, height));

  it('walled plots gain soil, shrubs and pots within caps; hand pumps still build', () => {
    const { group } = build(mkCity({ buildings: houses(walledIds(12)) }));
    const soil = instByName(group, 'detail-plot-soil');
    const shrubs = instByName(group, 'detail-plot-shrubs');
    const pots = instByName(group, 'detail-plot-pots');
    expect(soil).toBeDefined();
    expect(shrubs).toBeDefined();
    expect(pots).toBeDefined();
    expect(soil!.count).toBeGreaterThan(0);
    expect(soil!.count).toBeLessThanOrEqual(MAX_PLOT_SOIL);
    expect(shrubs!.count).toBeGreaterThan(0);
    expect(shrubs!.count).toBeLessThanOrEqual(MAX_PLOT_SHRUBS);
    expect(pots!.count).toBeGreaterThan(0);
    expect(pots!.count).toBeLessThanOrEqual(MAX_PLOT_POTS);
    // User rule: hand pumps stay.
    const pumps = instByName(group, 'detail-hand-pumps');
    expect(pumps).toBeDefined();
    expect(pumps!.count).toBeGreaterThan(0);
    // Existing wall/gate systems still build for the same plots.
    expect(instByName(group, 'detail-walls')!.count).toBeGreaterThan(0);
  });

  it('tall buildings are not plot-greenery eligible', () => {
    const { group } = build(mkCity({ buildings: houses(walledIds(6), 20) }));
    expect(instByName(group, 'detail-plot-soil')).toBeUndefined();
    expect(instByName(group, 'detail-plot-shrubs')).toBeUndefined();
    expect(instByName(group, 'detail-plot-pots')).toBeUndefined();
  });

  it('plot greenery is deterministic', () => {
    const data = mkCity({ buildings: houses(walledIds(8)) });
    const a = instByName(build(data).group, 'detail-plot-shrubs')!;
    const b = instByName(build(data).group, 'detail-plot-shrubs')!;
    expect(a.count).toBe(b.count);
    expect(Array.from(a.instanceMatrix.array)).toEqual(Array.from(b.instanceMatrix.array));
  });

  it('plot placements stay inside their wall ring and clear of the house', () => {
    const ids = walledIds(6);
    const buildings = houses(ids);
    const { group } = build(mkCity({ buildings }));
    const shrubs = instByName(group, 'detail-plot-shrubs')!;
    const m = new THREE.Matrix4();
    // Every shrub must lie within some building's wall ring (footprint
    // scaled by the walls pass's 1.5 m offset rule, generous bound)
    // and outside every house footprint.
    const rings = buildings.map((b) => b.polygon[0].map((p) => proj.project(p)));
    for (let i = 0; i < shrubs.count; i++) {
      shrubs.getMatrixAt(i, m);
      const x = m.elements[12], z = m.elements[14];
      let insideOuter = false;
      for (const ring of rings) {
        let cx = 0, cz = 0;
        for (const [px, pz] of ring) { cx += px; cz += pz; }
        cx /= ring.length; cz /= ring.length;
        let avgR = 0;
        for (const [px, pz] of ring) avgR += Math.hypot(px - cx, pz - cz);
        avgR /= ring.length;
        if (Math.hypot(x - cx, z - cz) <= avgR + 1.6) insideOuter = true;
        // Outside the house footprint itself (rectangular fixture).
        const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
        const inHouse = x > Math.min(...xs) + 0.2 && x < Math.max(...xs) - 0.2 && z > Math.min(...zs) + 0.2 && z < Math.max(...zs) - 0.2;
        expect(inHouse).toBe(false);
      }
      expect(insideOuter).toBe(true);
    }
  });
});

describe('DETAIL ROUND 3 — ground moisture shader', () => {
  it('patchGroundTone appends the moisture mottle with no new uniforms', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    expect(mat.userData.groundTonePatched).toBe(true);
    const shader = {
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
      uniforms: {} as Record<string, unknown>,
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('dampM');
    // REALISM ROUND 3 re-pin: the ground patch now also carries the
    // three contact-AO uniforms (groundAO.ts). They stay serialize-safe
    // — recreated by patchGroundTone on deserialize, values supplied by
    // CityScene afterwards (round-trip pinned in realismRound3.test.ts).
    // REALISM ROUND 7 re-pin: the three water-damp uniforms join them
    // (same groundAO.ts pattern, same serialize lifecycle; round-trip
    // pinned in realismRound7.test.ts). REALISM ROUND 10 re-pin: the
    // shared uGroundAOSun sun-stretch uniform (groundAO.ts, one object
    // for all ground materials) joins them. No OTHER uniforms may appear.
    expect(Object.keys(shader.uniforms).sort()).toEqual(['uFirefly', 'uGlitterAmt', 'uGroundAO', 'uGroundAOBounds', 'uGroundAOStrength', 'uGroundAOSun', 'uMist', 'uTime', 'uWaterDamp', 'uWaterDampBounds', 'uWaterDampStrength', 'uWet', 'uWind'] /* ROUND 148 re-pin: shared uWind joins (phanta grass sway, serialize-safe) */);
  });
});
