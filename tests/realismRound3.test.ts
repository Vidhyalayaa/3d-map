import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection } from '../src/geo/projection';
import type { Building, CityData, Road, RoadClass } from '../src/data/types';
import { buildGroundAOField, createGroundAOUniforms, groundAOTexture, type GroundAOUniforms } from '../src/scene/groundAO';
import { patchFoliageTone, patchGroundTone, patchWaterGlint } from '../src/scene/visualPatches';
import { patchRoadWear, type RoadPath } from '../src/scene/roads';
import { buildingMaterial, surfaceMaterial, waterMaterial } from '../src/scene/realistic';
import { createBuildingMaterial } from '../src/scene/buildings';
import { applyTint, applyVehicleDetail } from '../src/scene/traffic';
import { buildStreetDetails } from '../src/scene/streetDetails';
import { buildLandscape } from '../src/scene/landscape';
import { SpatialGrid } from '../src/scene/spatial';
import type { XZ } from '../src/scene/geometry';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';
import { patchClothWeave } from '../src/scene/humanModel';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

const mkBuilding = (id: string, cx: number, cz: number, w: number, d: number): Building => ({
  id,
  polygon: [[
    proj.unproject(cx - w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz + d / 2),
    proj.unproject(cx - w / 2, cz + d / 2),
  ]],
  height: 6,
  minHeight: 0,
  kind: 'house',
  roof: 'flat',
  heightSource: 'heuristic',
  footprintSource: 'demo',
});

const mkRoad = (pts: XZ[], cls: RoadClass): Road => ({
  id: `test/road/${pts.length}/${cls}`,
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
// Shared vertices at crossings so junction-anchored props (speed
// breakers) derive: degree counts segment-ends per rounded node.
const CROSS_X = [-300, -200, -100, 0, 100, 200, 300];
const PATHS = [
  // Primary runs 3.2 km so kilometre milestones derive (3 of them).
  mkPath(mkRoad([[-1600, 0], ...CROSS_X.map((x) => [x, 0] as XZ), [1600, 0]], 'primary'), [[-1600, 0], ...CROSS_X.map((x) => [x, 0] as XZ), [1600, 0]]),
  mkPath(mkRoad([[-400, 90], ...CROSS_X.map((x) => [x, 90] as XZ), [400, 90]], 'residential'), [[-400, 90], ...CROSS_X.map((x) => [x, 90] as XZ), [400, 90]]),
  ...CROSS_X.map((x) => mkPath(mkRoad([[x, -300], [x, 0], [x, 90], [x, 300]], 'secondary'), [[x, -300], [x, 0], [x, 90], [x, 300]])),
];

const instByName = (group: THREE.Group, name: string): THREE.InstancedMesh | undefined => {
  let found: THREE.InstancedMesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh;
  });
  return found;
};

/** Run a material's onBeforeCompile against a fake shader carrying every include the patches touch. */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

describe('REALISM ROUND 3 — ground contact AO field', () => {
  it('is 0 inside a footprint, 255 far away, and rises monotonically from the wall', () => {
    const field = buildGroundAOField([mkBuilding('ao/1', 0, 0, 20, 20)], proj, 200, 200, 256)!;
    expect(field).not.toBeNull();
    const at = (x: number, z: number) => {
      const c = Math.min(255, Math.max(0, Math.floor(((x + 100) / 200) * 256)));
      const r = Math.min(255, Math.max(0, Math.floor(((z + 100) / 200) * 256)));
      return field.data[r * 256 + c];
    };
    expect(at(0, 0)).toBe(0); // inside the footprint
    expect(at(-99, -99)).toBe(255); // far corner
    // Monotonic non-decreasing along +x from the wall (x=10) outward.
    let prev = -1;
    for (let x = 10; x <= 30; x += 1) {
      const v = at(x, 0);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(at(30, 0)).toBe(255); // beyond the 3.5 m falloff (texel ~0.78 m)
    expect(at(11, 0)).toBeLessThan(128); // just outside the wall: still dark
  });

  it('returns null with no buildings and is deterministic', () => {
    expect(buildGroundAOField([], proj, 200, 200, 64)).toBeNull();
    const bs = [mkBuilding('ao/2', -30, 20, 12, 9), mkBuilding('ao/3', 40, -25, 15, 15)];
    const a = buildGroundAOField(bs, proj, 200, 200, 128)!;
    const b = buildGroundAOField(bs, proj, 200, 200, 128)!;
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  it('builds a mipmapped red-channel texture at field size', () => {
    const field = buildGroundAOField([mkBuilding('ao/4', 0, 0, 10, 10)], proj, 100, 100, 64)!;
    const tex = groundAOTexture(field);
    expect(tex.image.width).toBe(64);
    expect(tex.image.height).toBe(64);
    expect(tex.format).toBe(THREE.RedFormat);
    tex.dispose();
  });
});

describe('REALISM ROUND 3 — ground contact AO shader hooks', () => {
  it('stylised ground tone and road wear sample the field with strength 0 by default', () => {
    const ground = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(ground);
    const sg = compile(ground);
    expect(sg.fragmentShader).toContain('uGroundAO');
    expect(sg.fragmentShader).toContain('uGroundAOStrength');
    expect(sg.uniforms.uGroundAO).toBeDefined();
    expect((ground.userData.groundAOUniforms as GroundAOUniforms).uGroundAOStrength.value).toBe(0);
    const road = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchRoadWear(road);
    const sr = compile(road);
    expect(sr.fragmentShader).toContain('uGroundAO');
    expect(sr.uniforms.uGroundAO).toBeDefined();
    ground.dispose();
    road.dispose();
  });

  it('real soil/asphalt sample the field only when the source carries the uniforms', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    orig.userData.groundAOUniforms = createGroundAOUniforms();
    const soil = surfaceMaterial(orig, 'soil');
    expect(compile(soil).fragmentShader).toContain('uGroundAO');
    expect(soil.customProgramCacheKey()).toContain('AO');
    const bare = new THREE.MeshLambertMaterial({ vertexColors: true });
    const asphalt = surfaceMaterial(bare, 'asphalt');
    expect(compile(asphalt).fragmentShader).not.toContain('uGroundAO');
    soil.dispose();
    asphalt.dispose();
    orig.dispose();
    bare.dispose();
  });

  it('survives the worker boundary: serialize/deserialize re-creates the uniforms at strength 0', () => {
    const group = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 10), mat);
    mesh.name = 'ground';
    group.add(mesh);
    const { objects } = serializeObject(group);
    const back = deserializeObjects(objects);
    let found: THREE.Material | undefined;
    back.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) found = m.material as THREE.Material;
    });
    expect(found).toBeDefined();
    const aoU = found!.userData.groundAOUniforms as GroundAOUniforms | undefined;
    expect(aoU).toBeDefined();
    expect(aoU!.uGroundAOStrength.value).toBe(0);
    mat.dispose();
  });
});

describe('REALISM ROUND 3 — open windows (both building shaders)', () => {
  it('stylised facades carry open windows that never light at night', () => {
    const mat = createBuildingMaterial();
    const s = compile(mat);
    expect(s.fragmentShader).toContain('openWin');
    expect(s.fragmentShader).toContain('(1.0 - openWin)');
    mat.dispose();
  });

  it('real facades carry open windows with rough, unlit panes', () => {
    const orig = createBuildingMaterial();
    const mat = buildingMaterial(orig);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('openWin');
    expect(s.fragmentShader).toContain('mix(0.12, 0.9, openWin)');
    mat.dispose();
    orig.dispose();
  });
});

describe('REALISM ROUND 3 — vegetation dry condition + water sparkle', () => {
  it('stylised foliage carries per-instance dry patches', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(mat);
    expect(compile(mat).fragmentShader).toContain('folDry');
    mat.dispose();
  });

  it('real foliage carries the same dry condition', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mat = surfaceMaterial(orig, 'foliage');
    expect(compile(mat).fragmentShader).toContain('dryH');
    mat.dispose();
    orig.dispose();
  });

  it('stylised and real water carry sun sparkle', () => {
    const stylised = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchWaterGlint(stylised, true);
    expect(compile(stylised).fragmentShader).toContain('sparkle');
    const real = waterMaterial(new THREE.MeshLambertMaterial());
    expect(compile(real).fragmentShader).toContain('sparkle');
    stylised.dispose();
    real.dispose();
  });
});

describe('REALISM ROUND 3 — people and vehicles', () => {
  it('trousers (tint=2) gain a woven check in the cloth shader', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('vClothTint > 1.5');
    expect(s.fragmentShader).toContain('weave');
    // Shirt pattern (QR2) untouched.
    expect(s.fragmentShader).toContain('patOn');
    mat.dispose();
  });

  it('vehicles gain a windscreen sun strip on a hash subset', () => {
    const mat = applyVehicleDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 'car', true);
    expect(compile(mat).fragmentShader).toContain('sunStrip');
    mat.dispose();
  });

  it('cast clothing weave applies only to mapped materials', () => {
    const mapped = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    patchClothWeave(mapped);
    const s = compile(mapped);
    expect(s.fragmentShader).toContain('vMapUv');
    expect(mapped.customProgramCacheKey()).toBe('cast-cloth-weave');
    const unmapped = new THREE.MeshStandardMaterial();
    patchClothWeave(unmapped);
    expect(unmapped.userData.clothWeave).toBeUndefined();
    mapped.dispose();
    unmapped.dispose();
  });
});

describe('REALISM ROUND 3 — prop weathering completion', () => {
  it('speed breakers, milestones and direction signs gain varied colours, deterministic', () => {
    const a = buildStreetDetails(PATHS);
    const b = buildStreetDetails(PATHS);
    for (const name of ['detail-speed-breakers', 'detail-milestones', 'detail-direction-signs']) {
      const ma = instByName(a, name)!;
      const mb = instByName(b, name)!;
      expect(ma, name).toBeDefined();
      expect(ma.count).toBeGreaterThan(0);
      expect(Array.from(ma.instanceMatrix.array)).toEqual(Array.from(mb.instanceMatrix.array));
      expect(ma.instanceColor).not.toBeNull();
      const seen = new Set<string>();
      const c = new THREE.Color();
      for (let i = 0; i < ma.count; i++) {
        ma.getColorAt(i, c);
        seen.add(c.getHexString());
        for (const v of [c.r, c.g, c.b]) {
          expect(v).toBeGreaterThan(0.7);
          expect(v).toBeLessThan(1.35);
        }
      }
      expect(seen.size, name).toBeGreaterThanOrEqual(3);
      expect(Array.from(ma.instanceColor!.array)).toEqual(Array.from(mb.instanceColor!.array));
    }
  });

  it('lamp posts and solar panels gain per-instance colours, placements unchanged', () => {
    const data: CityData = {
      bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
    };
    const lampSpots: number[][] = [];
    for (let i = 0; i < 24; i++) lampSpots.push([-300 + i * 25, 0, 40, 0, 1]);
    const build = () => buildLandscape(data, proj, PATHS, new SpatialGrid<XZ[]>(25), lampSpots);
    const a = build();
    const b = build();
    for (const name of ['lamps', 'lamps-double', 'detail-solar-lamps']) {
      const ma = instByName(a.group, name);
      const mb = instByName(b.group, name);
      expect(ma, name).toBeDefined();
      expect(ma!.count).toBeGreaterThan(0);
      expect(Array.from(ma!.instanceMatrix.array)).toEqual(Array.from(mb!.instanceMatrix.array));
      expect(ma!.instanceColor, name).not.toBeNull();
      const seen = new Set<string>();
      const c = new THREE.Color();
      for (let i = 0; i < ma!.count; i++) {
        ma!.getColorAt(i, c);
        seen.add(c.getHexString());
      }
      expect(seen.size, name).toBeGreaterThanOrEqual(3);
      expect(Array.from(ma!.instanceColor!.array)).toEqual(Array.from(mb!.instanceColor!.array));
    }
    // Bulbs stay uncoloured (emissive orbs).
    const bulbs = instByName(a.group, 'lampBulbs');
    expect(bulbs).toBeDefined();
    expect(bulbs!.instanceColor).toBeNull();
  });
});
