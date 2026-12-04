import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection } from '../src/geo/projection';
import type { Road, RoadClass } from '../src/data/types';
import { createBuildingMaterial } from '../src/scene/buildings';
import { patchRoadWear, type RoadPath } from '../src/scene/roads';
import { patchGroundTone } from '../src/scene/visualPatches';
import { buildingMaterial, surfaceMaterial } from '../src/scene/realistic';
import { applyTint } from '../src/scene/traffic';
import { buildStreetDetails } from '../src/scene/streetDetails';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const road = { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false, line: pts.map(([x, z]) => proj.unproject(x, z)), layer: 0 } as unknown as Road;
  return { road, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const PATHS = [
  path('r6/a', [[-400, 0], [400, 0]], 'primary', 12),
  path('r6/b', [[-400, 90], [400, 90]], 'residential', 6.6),
  path('r6/c', [[0, -300], [0, 300]], 'secondary', 10),
];

const instByName = (group: THREE.Group, name: string): THREE.InstancedMesh | undefined => {
  let found: THREE.InstancedMesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh;
  });
  return found;
};

/** Run a material's onBeforeCompile against a fake shader carrying every include the patches touch. */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string } {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string };
}

describe('DETAIL ROUND 6 — building facades (stylised)', () => {
  it('carries plinth, mullions, side reveals, glass gradient, algae/efflorescence, roof joints', () => {
    const mat = createBuildingMaterial();
    const s = compile(mat);
    expect(s.fragmentShader).toContain('plinthLip');
    expect(s.fragmentShader).toContain('mullV');
    expect(s.fragmentShader).toContain('sideRev');
    expect(s.fragmentShader).toContain('0.82 + 0.36 * clamp((f.y - wy0)');
    expect(s.fragmentShader).toContain('algae');
    expect(s.fragmentShader).toContain('effl');
    expect(s.fragmentShader).toContain('rJoint');
    expect(s.fragmentShader).toContain('roofTint');
    expect(s.fragmentShader).toContain('moss');
    mat.dispose();
  });
});

describe('DETAIL ROUND 6 — building facades (real mode)', () => {
  it('carries the same R6 facade detail in the standard-material shader', () => {
    const orig = createBuildingMaterial();
    const mat = buildingMaterial(orig);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('plinthLip');
    expect(s.fragmentShader).toContain('mullV');
    expect(s.fragmentShader).toContain('sideRev');
    expect(s.fragmentShader).toContain('0.82 + 0.36 * gy');
    expect(s.fragmentShader).toContain('algae');
    expect(s.fragmentShader).toContain('effl');
    expect(s.fragmentShader).toContain('rJoint');
    expect(s.fragmentShader).toContain('roofTint');
    expect(s.fragmentShader).toContain('moss');
    mat.dispose();
    orig.dispose();
  });

  it('real asphalt carries tar seams, cracks, oil spots and concrete panel joints', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mat = surfaceMaterial(orig, 'asphalt');
    const s = compile(mat);
    expect(s.fragmentShader).toContain('patchF');
    expect(s.fragmentShader).toContain('crackN');
    expect(s.fragmentShader).toContain('concM');
    expect(s.fragmentShader).toContain('oil');
    mat.dispose();
    orig.dispose();
  });

  it('real greens carry desire-path streaks and damp-clustered litter; soil carries stones', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const greens = surfaceMaterial(orig, 'greens');
    const sg = compile(greens);
    expect(sg.fragmentShader).toContain('pathStreak');
    expect(sg.fragmentShader).toContain('litterG');
    const soil = surfaceMaterial(orig, 'soil');
    const ss = compile(soil);
    expect(ss.fragmentShader).toContain('stone');
    expect(ss.fragmentShader).toContain('dustDrift');
    greens.dispose();
    soil.dispose();
    orig.dispose();
  });
});

describe('DETAIL ROUND 6 — roads and ground (stylised)', () => {
  it('road wear carries concrete joints, sett paving, city-wide cracks, stones, crumble', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchRoadWear(mat);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('concMask');
    expect(s.fragmentShader).toContain('pavingMask');
    expect(s.fragmentShader).toContain('crackFade');
    expect(s.fragmentShader).toContain('pavedDark');
    expect(s.fragmentShader).toContain('crumble');
    mat.dispose();
  });

  it('ground tone carries desire paths, damp litter and the mid clump octave', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('pathStreak');
    expect(s.fragmentShader).toContain('litterG');
    expect(s.fragmentShader).toContain('gp * 0.35 + 113.0');
    mat.dispose();
  });
});

describe('DETAIL ROUND 6 — vehicles and people micro-detail', () => {
  it('applyTint adds per-instance condition fade and glass variety, keeping tint 0/1/2 semantics', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const s = compile(mat);
    expect(s.vertexShader).toContain('attribute float tint;');
    expect(s.vertexShader).toContain('clamp(tint, 0.0, 1.0)');
    expect(s.vertexShader).toContain('tint > 1.5');
    expect(s.vertexShader).toContain('instHash');
    expect(s.vertexShader).toContain('gl_InstanceID');
    expect(s.vertexShader).toContain('gHash');
    // Glass gate: dark + blue-dominant only (tyres/trim stay neutral).
    expect(s.vertexShader).toContain('color.b > color.r * 1.6');
    mat.dispose();
  });
});

describe('DETAIL ROUND 6 — prop micro-variation', () => {
  it('benches, bus stops and manholes gain varied weathering colours, deterministic', () => {
    const a = buildStreetDetails(PATHS);
    const b = buildStreetDetails(PATHS);
    for (const name of ['detail-benches', 'detail-bus-stops', 'detail-manholes']) {
      const ma = instByName(a, name)!;
      const mb = instByName(b, name)!;
      expect(ma, name).toBeDefined();
      expect(ma.count).toBeGreaterThan(0);
      // Placements byte-identical across builds (no RNG draws consumed).
      expect(Array.from(ma.instanceMatrix.array)).toEqual(Array.from(mb.instanceMatrix.array));
      expect(ma.instanceColor).not.toBeNull();
      const seen = new Set<string>();
      const c = new THREE.Color();
      for (let i = 0; i < ma.count; i++) {
        ma.getColorAt(i, c);
        seen.add(c.getHexString());
      }
      expect(seen.size, name).toBeGreaterThanOrEqual(3);
      // Colours deterministic too.
      expect(Array.from(ma.instanceColor!.array)).toEqual(Array.from(mb.instanceColor!.array));
    }
  });

  it('weathering colours stay in a sane multiply range around 1.0', () => {
    const a = buildStreetDetails(PATHS);
    const c = new THREE.Color();
    for (const name of ['detail-benches', 'detail-bus-stops', 'detail-manholes']) {
      const m = instByName(a, name)!;
      for (let i = 0; i < m.count; i++) {
        m.getColorAt(i, c);
        for (const v of [c.r, c.g, c.b]) {
          expect(v).toBeGreaterThan(0.7);
          expect(v).toBeLessThan(1.35);
        }
      }
    }
  });
});
