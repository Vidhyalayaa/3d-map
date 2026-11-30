import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection } from '../src/geo/projection';
import type { Road, RoadClass, Waterway } from '../src/data/types';
import type { XZ } from '../src/scene/geometry';
import {
  buildRoads,
  collectJunctions,
  culvertCrossings,
  roadColor,
  roadSurfaceKind,
  segmentCrossing,
  COVER_COLOR,
  CULVERT_COLOR,
  MAX_CULVERTS,
  MAX_DRAIN_COVERS,
  MAX_JUNCTION_APRONS,
  ROAD_COLORS,
  SHOULDER_COLORS,
  SURFACE_COLORS,
  VERGE_COLORS,
  type RoadPath,
} from '../src/scene/roads';
import { hashString } from '../src/data/rand';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

let seq = 0;
const mkRoad = (pts: XZ[], cls: RoadClass, extra: Partial<Road> = {}): Road => ({
  id: `test/road/${seq++}`,
  line: pts.map(([x, z]) => proj.unproject(x, z)),
  cls,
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
  line: pts.map(([x, z]) => proj.unproject(x, z)),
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
/** True when some vertex colour equals `hex` up to the ±6% per-road tint jitter. */
const hasTintedColor = (mesh: THREE.Mesh | undefined, hex: string): boolean => {
  if (!mesh) return false;
  const col = (mesh.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute;
  const base = new THREE.Color(hex);
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    const ratios = [r / base.r, g / base.g, b / base.b].filter((v) => Number.isFinite(v));
    if (ratios.every((v) => v > 0.93 && v < 1.07) && Math.max(...ratios) - Math.min(...ratios) < 0.02) return true;
  }
  return false;
};
const lum = (hex: string) => {
  const c = new THREE.Color(hex);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
};
const dist3 = (a: string, b: string) => {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
};

describe('DETAIL ROUND 2 — surface kinds from data tags', () => {
  it('maps OSM surface tags to kinds', () => {
    const base = mkRoad([[0, 0], [10, 0]], 'residential');
    const kind = (surface?: string) => roadSurfaceKind({ ...base, surface });
    expect(kind('asphalt')).toBe('asphalt');
    expect(kind('paved')).toBe('asphalt');
    expect(kind('concrete')).toBe('concrete');
    expect(kind('concrete:plates')).toBe('concrete');
    expect(kind('paving_stones')).toBe('paving');
    expect(kind('sett')).toBe('paving');
    expect(kind('cobblestone')).toBe('paving');
    expect(kind('unpaved')).toBe('dirt');
    expect(kind('dirt')).toBe('dirt');
    expect(kind('earth')).toBe('dirt');
    expect(kind('gravel')).toBe('gravel');
    expect(kind('fine_gravel')).toBe('gravel');
    expect(kind('compacted')).toBe('gravel');
    expect(kind('sand')).toBe('sand');
    expect(kind('grass')).toBe('grass');
    expect(kind('asphalt;concrete')).toBe('asphalt'); // compound: first wins
    expect(kind('ASPHALT')).toBe('asphalt'); // case-insensitive
  });

  it('keeps the legacy class inference when no tag is present', () => {
    const r = (cls: RoadClass, lanes: number, width: number) => roadSurfaceKind(mkRoad([[0, 0], [10, 0]], cls, { lanes, width }));
    expect(r('service', 1, 3.8)).toBe('dirt');
    expect(r('residential', 1, 6.6)).toBe('dirt');
    expect(r('residential', 2, 5.0)).toBe('dirt');
    expect(r('residential', 2, 6.6)).toBe('asphalt');
    expect(r('tertiary', 2, 7.4)).toBe('asphalt');
    expect(r('primary', 4, 14.6)).toBe('asphalt');
    expect(r('path', 1, 2)).toBe('asphalt'); // colour still the path tan via ROAD_COLORS
  });

  it('never forces an unverified surface: data tag governs (Gobralya-18 rule)', () => {
    // Gobralya-18's surface is UNVERIFIED in imagery; OSM tags the north
    // segment unpaved. The tag must win over any name-based assumption.
    const gobralya = mkRoad([[0, 0], [10, 0]], 'residential', { name: 'Gobralya-18', surface: 'unpaved' });
    expect(roadSurfaceKind(gobralya)).toBe('dirt');
    const untagged = mkRoad([[0, 0], [10, 0]], 'residential', { name: 'Gobralya-18' });
    expect(roadSurfaceKind(untagged)).toBe('asphalt'); // plain inference, not name-forced
  });

  it('untagged roads keep exactly the legacy colours', () => {
    for (const cls of ['motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'path'] as RoadClass[]) {
      const road = mkRoad([[0, 0], [10, 0]], cls, { lanes: 2, width: 7 });
      const legacy = cls === 'service' ? '#c3ab84' : ROAD_COLORS[cls];
      expect(roadColor(road), cls).toBe(legacy);
    }
    // Asphalt-tagged roads also keep the class greys.
    expect(roadColor(mkRoad([[0, 0], [10, 0]], 'primary', { surface: 'asphalt' }))).toBe(ROAD_COLORS.primary);
    // Dirt-family tags keep the legacy dirt colour.
    expect(roadColor(mkRoad([[0, 0], [10, 0]], 'residential', { surface: 'dirt' }))).toBe('#c3ab84');
  });

  it('tagged concrete/paving/gravel/sand/grass get their own colours', () => {
    const c = (surface: string) => roadColor(mkRoad([[0, 0], [10, 0]], 'residential', { surface }));
    expect(c('concrete')).toBe(SURFACE_COLORS.concrete);
    expect(c('paving_stones')).toBe(SURFACE_COLORS.paving);
    expect(c('gravel')).toBe(SURFACE_COLORS.gravel);
    expect(c('sand')).toBe(SURFACE_COLORS.sand);
    expect(c('grass')).toBe(SURFACE_COLORS.grass);
    expect(new Set([c('concrete'), c('paving_stones'), c('gravel'), c('sand'), c('grass'), c('asphalt'), c('dirt')]).size).toBe(7);
  });

  it('surface colours stay on the correct side of the shader masks', () => {
    // Wear-shader dirt branch: smoothstep(0.28, 0.42, luminance). Carriageway
    // classes stay below it; the path tan is pale by design (footpaths are
    // dirt-like and the paver branch overrides them in the shader).
    for (const [cls, hex] of Object.entries(ROAD_COLORS)) {
      if (cls === 'path') continue;
      expect(lum(hex), cls).toBeLessThan(0.28);
    }
    expect(lum(ROAD_COLORS.path)).toBeGreaterThan(0.42);
    expect(lum(SURFACE_COLORS.concrete)).toBeLessThan(0.28);
    expect(lum(SURFACE_COLORS.paving)).toBeLessThan(0.28);
    expect(lum(SURFACE_COLORS.dirt)).toBeGreaterThan(0.42);
    expect(lum(SURFACE_COLORS.sand)).toBeGreaterThan(0.42);
    // Path paver mask: 1 - smoothstep(0.055, 0.10, distance to path colour).
    // Sidewalk slab mask: 1 - smoothstep(0.04, 0.08, distance to sidewalk colour).
    // Drain mask: 1 - smoothstep(0.04, 0.09, distance to drain colour).
    const PATH = ROAD_COLORS.path, WALK = '#d9cfb8', DRAINC = '#4a4a48';
    for (const hex of Object.values(SURFACE_COLORS)) {
      expect(dist3(hex, PATH), `${hex} vs path`).toBeGreaterThan(0.10);
      expect(dist3(hex, WALK), `${hex} vs walk`).toBeGreaterThan(0.08);
      expect(dist3(hex, DRAINC), `${hex} vs drain`).toBeGreaterThan(0.09);
    }
    for (const hex of Object.values(SHOULDER_COLORS)) {
      expect(dist3(hex!, PATH), `${hex} shoulder vs path`).toBeGreaterThan(0.10);
      expect(dist3(hex!, WALK), `${hex} shoulder vs walk`).toBeGreaterThan(0.08);
    }
    expect(dist3(COVER_COLOR, WALK)).toBeGreaterThan(0.08);
    expect(dist3(CULVERT_COLOR, DRAINC)).toBeGreaterThan(0.09);
    for (const hex of VERGE_COLORS) expect(dist3(hex, WALK), `${hex} verge vs walk`).toBeGreaterThan(0.08);
  });
});

describe('DETAIL ROUND 2 — segment crossing + junction collection', () => {
  it('segmentCrossing finds proper crossings only', () => {
    expect(segmentCrossing([0, 0], [10, 0], [5, -5], [5, 5])).toEqual([5, 0]);
    expect(segmentCrossing([0, 0], [10, 0], [0, 5], [10, 5])).toBeNull(); // parallel
    expect(segmentCrossing([0, 0], [10, 0], [20, -5], [20, 5])).toBeNull(); // beyond end
    expect(segmentCrossing([0, 0], [10, 0], [10, 0], [10, 10])).toEqual([10, 0]); // endpoint touch
    expect(segmentCrossing([0, 0], [10, 0], [2, 0], [8, 0])).toBeNull(); // collinear
  });

  it('collectJunctions finds shared-vertex and geometric crossings, deduped', () => {
    // T-junction via shared vertex (through road + side road endpoint).
    const through = mkPath(mkRoad([[-50, 0], [0, 0], [50, 0]], 'tertiary'), [[-50, 0], [0, 0], [50, 0]]);
    const side = mkPath(mkRoad([[0, 0], [0, 50]], 'residential'), [[0, 0], [0, 50]]);
    // Geometric crossing without a shared vertex (demo-grid style).
    const ew = mkPath(mkRoad([[100, -50], [100, 50]], 'residential'), [[100, -50], [100, 50]]);
    const ns = mkPath(mkRoad([[50, 0], [150, 0]], 'residential'), [[50, 0], [150, 0]]);
    const js = collectJunctions([through, side, ew, ns]);
    expect(js.some((j) => Math.abs(j.x) < 1 && Math.abs(j.z) < 1)).toBe(true);
    expect(js.some((j) => Math.abs(j.x - 100) < 1 && Math.abs(j.z) < 1)).toBe(true);
    // A lone bend is not a junction.
    const bend = mkPath(mkRoad([[0, 100], [30, 100], [30, 130]], 'residential'), [[0, 100], [30, 100], [30, 130]]);
    expect(collectJunctions([bend])).toHaveLength(0);
    // Radius follows the widest arm (tertiary 6.6 wide → 3.3 + 2.5).
    const t = js.find((j) => Math.abs(j.x) < 1 && Math.abs(j.z) < 1)!;
    expect(t.r).toBeCloseTo(5.8, 5);
    expect(t.cls).toBe('tertiary');
  });

  it('collectJunctions counts a dense grid and the apron cap is real', () => {
    const paths: RoadPath[] = [];
    for (let i = 0; i < 24; i++) {
      const x = i * 40;
      paths.push(mkPath(mkRoad([[x, 0], [x, 920]], 'residential'), [[x, 0], [x, 920]]));
      paths.push(mkPath(mkRoad([[0, x], [920, x]], 'residential'), [[0, x], [920, x]]));
    }
    const js = collectJunctions(paths);
    expect(js.length).toBe(576);
    expect(MAX_JUNCTION_APRONS).toBe(500);
  });
});

describe('DETAIL ROUND 2 — culvert crossings (data-gated)', () => {
  const road = mkPath(mkRoad([[-60, 0], [60, 0]], 'residential'), [[-60, 0], [60, 0]]);

  it('finds a ditch crossing and reports geometry', () => {
    const ditch = mkWater([[10, -40], [10, 40]], 3);
    const xs = culvertCrossings([road], [ditch], proj);
    expect(xs).toHaveLength(1);
    expect(xs[0].x).toBeCloseTo(10, 4);
    expect(xs[0].z).toBeCloseTo(0, 4);
    expect(xs[0].waterWidth).toBe(3);
    expect(xs[0].roadWidth).toBe(6.6);
  });

  it('excludes rivers (width ≥ 8), bridges and tunnels', () => {
    const river = mkWater([[10, -40], [10, 40]], 25);
    expect(culvertCrossings([road], [river], proj)).toHaveLength(0);
    const bridge = mkPath(mkRoad([[-60, 0], [60, 0]], 'residential', { bridge: true, layer: 1 }), [[-60, 0], [60, 0]]);
    const ditch = mkWater([[10, -40], [10, 40]], 3);
    expect(culvertCrossings([bridge], [ditch], proj)).toHaveLength(0);
    const tunnel = mkPath(mkRoad([[-60, 0], [60, 0]], 'residential', { tunnel: true }), [[-60, 0], [60, 0]]);
    expect(culvertCrossings([tunnel], [ditch], proj)).toHaveLength(0);
    expect(MAX_CULVERTS).toBe(300);
  });

  it('buildRoads emits culvert geometry only when waterways are passed', () => {
    const r = mkRoad([[-60, 0], [60, 0]], 'residential');
    const ditch = mkWater([[10, -40], [10, 40]], 3);
    const without = buildRoads([r], [], proj);
    const withDitch = buildRoads([r], [], proj, null, null, null, null, null, null, null, null, null, [ditch]);
    const river = mkWater([[10, -40], [10, 40]], 25);
    const withRiver = buildRoads([r], [], proj, null, null, null, null, null, null, null, null, null, [river]);
    expect(triCount(meshByName(withDitch.group, 'elevated'))).toBeGreaterThan(triCount(meshByName(without.group, 'elevated')));
    // Completeness Round: a river crossing is not a culvert, but it now
    // gets a bridge deck (deck slab + parapets + abutments) instead of a
    // flat ribbon over water — so the river case also adds geometry.
    expect(triCount(meshByName(withRiver.group, 'elevated'))).toBeGreaterThan(triCount(meshByName(without.group, 'elevated')));
    expect(hasTintedColor(meshByName(withDitch.group, 'elevated'), CULVERT_COLOR)).toBe(true);
  });
});

describe('DETAIL ROUND 2 — shoulders, verges, covers, aprons, width fidelity', () => {
  it('unpaved roads get a dirt shoulder; paved roads do not', () => {
    const dirt = buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential', { surface: 'dirt' })], [], proj);
    expect(hasTintedColor(meshByName(dirt.group, 'roads'), SHOULDER_COLORS.dirt!)).toBe(true);
    const paved = buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential', { surface: 'asphalt' })], [], proj);
    expect(hasTintedColor(meshByName(paved.group, 'roads'), SHOULDER_COLORS.dirt!)).toBe(false);
    const gravel = buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential', { surface: 'gravel' })], [], proj);
    expect(hasTintedColor(meshByName(gravel.group, 'roads'), SHOULDER_COLORS.gravel!)).toBe(true);
  });

  it('grass verges appear on hash-gated paved residential lanes, deterministically', () => {
    // Find an id that passes the verge gate (hash % 100 < 55).
    let gated = '';
    for (let i = 0; i < 200 && !gated; i++) if (hashString(`test/verge/${i}`) % 100 < 55) gated = `test/verge/${i}`;
    expect(gated).not.toBe('');
    const mk = () => buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential', { id: gated, surface: 'asphalt' })], [], proj);
    const a = mk(), b = mk();
    const sw = meshByName(a.group, 'sidewalks');
    expect(VERGE_COLORS.some((c) => hasTintedColor(sw, c))).toBe(true);
    expect(triCount(sw)).toBe(triCount(meshByName(b.group, 'sidewalks')));
    // A dirt lane never gets grass verges (it gets a shoulder instead).
    const dirt = buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential', { id: gated, surface: 'dirt' })], [], proj);
    expect(VERGE_COLORS.some((c) => hasTintedColor(meshByName(dirt.group, 'sidewalks'), c))).toBe(false);
  });

  it('drain covers are placed on paved lanes, capped and deterministic', () => {
    const mk = () => buildRoads([mkRoad([[-400, 0], [400, 0]], 'residential', { id: 'test/covers', surface: 'asphalt' })], [], proj);
    const a = mk(), b = mk();
    expect(hasTintedColor(meshByName(a.group, 'roads'), COVER_COLOR)).toBe(true);
    expect(triCount(meshByName(a.group, 'roads'))).toBe(triCount(meshByName(b.group, 'roads')));
    expect(MAX_DRAIN_COVERS).toBe(1500);
  });

  it('junction aprons add triangles at crossings and respect the cap', () => {
    const single = buildRoads([mkRoad([[-60, 0], [60, 0]], 'residential')], [], proj);
    const cross = buildRoads([
      mkRoad([[-60, 0], [60, 0]], 'residential'),
      mkRoad([[0, -60], [0, 60]], 'residential'),
    ], [], proj);
    const delta = triCount(meshByName(cross.group, 'roads')) - triCount(meshByName(single.group, 'roads'));
    // Second road carriageway+drain+shoulder-free ≈ 6 tris, apron disc = 10 tris.
    expect(delta).toBeGreaterThanOrEqual(16);
    // Apron colour present (untinted class grey at the junction).
    const col = (meshByName(cross.group, 'roads')!.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute;
    const base = new THREE.Color(ROAD_COLORS.residential);
    let exact = false;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - base.r) < 1e-6 && Math.abs(col.getY(i) - base.g) < 1e-6 && Math.abs(col.getZ(i) - base.b) < 1e-6) { exact = true; break; }
    }
    expect(exact).toBe(true);
  });

  it('rendered carriageway width equals the data width exactly', () => {
    const built = buildRoads([mkRoad([[0, -60], [0, 60]], 'residential', { width: 6.6, surface: 'asphalt' })], [], proj);
    const geo = meshByName(built.group, 'roads')!.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const base = new THREE.Color(ROAD_COLORS.residential);
    let maxX = 0;
    for (let i = 0; i < pos.count; i++) {
      // Carriageway vertices: tinted class colour (within ±6%), on the ground plane.
      const ratios = [col.getX(i) / base.r, col.getY(i) / base.g, col.getZ(i) / base.b];
      if (ratios.every((v) => v > 0.93 && v < 1.07) && Math.abs(pos.getY(i)) < 0.001) {
        maxX = Math.max(maxX, Math.abs(pos.getX(i)));
      }
    }
    expect(maxX).toBeCloseTo(3.3, 3);
  });

  it('buildRoads is deterministic with all Round 2 systems on', () => {
    const roads = [
      mkRoad([[-100, 0], [100, 0]], 'residential', { surface: 'asphalt' }),
      mkRoad([[0, -100], [0, 100]], 'tertiary', { surface: 'concrete' }),
      mkRoad([[-100, 60], [100, 60]], 'service'),
    ];
    const ditch = mkWater([[30, -80], [30, 80]], 3);
    const build = () => buildRoads(roads, [], proj, null, null, null, null, null, null, null, null, null, [ditch]);
    const a = build(), b = build();
    for (const name of ['roads', 'sidewalks', 'elevated', 'markings']) {
      expect(triCount(meshByName(a.group, name)), name).toBe(triCount(meshByName(b.group, name)));
    }
    expect(a.paths.length).toBe(b.paths.length);
    expect(a.lampSpots.length).toBe(b.lampSpots.length);
  });
});
