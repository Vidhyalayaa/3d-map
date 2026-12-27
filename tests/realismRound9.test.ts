import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { buildGroundAOField, groundAOTexture } from '../src/scene/groundAO';
import { LocalProjection } from '../src/geo/projection';
import { patchFoliageTone } from '../src/scene/visualPatches';
import { surfaceMaterial } from '../src/scene/realistic';
import { gainsForEnvironment } from '../src/scene/ambientAudio';

/** Run a material's onBeforeCompile against a fake shader (R3 pattern). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_fragment_begin>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

const bbox = { south: 28.96, west: 80.17, north: 28.98, east: 80.19 };
const proj = new LocalProjection(bbox);

describe('REALISM ROUND 9 — tree canopy shade in the ground AO field', () => {
  it('trees alone build a field: dark under the canopy, far texels untouched', () => {
    const size = 128, W = 200, D = 200;
    const field = buildGroundAOField([], proj, W, D, size, 3.5, [proj.unproject(0, 0)]);
    expect(field).not.toBeNull();
    const texel = W / size;
    const at = (x: number, z: number) => {
      const c = Math.floor((x + W / 2) / texel), r = Math.floor((z + D / 2) / texel);
      return field!.data[r * size + c];
    };
    expect(at(0, 0)).toBe(0); // under the canopy disc
    expect(at(60, 60)).toBe(255); // far away: no darkening
    // Shade margin: a texel just outside the 2.2 m disc is mid-falloff.
    const edge = at(3.5, 0);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
  });

  it('no buildings and no trees still returns null (R3 behaviour preserved)', () => {
    expect(buildGroundAOField([], proj, 200, 200, 64)).toBeNull();
    expect(buildGroundAOField([], proj, 200, 200, 64, 3.5, [])).toBeNull();
  });

  it('CityScene feeds the real data trees into the field', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(src).toContain('buildGroundAOField(data.buildings, proj, size.width, size.depth, 1024, 3.5, data.trees)');
  });
});

describe('REALISM ROUND 9 — field textures stay sharp at grazing angles', () => {
  it('ground AO / damp field textures carry anisotropy 8', () => {
    const field = buildGroundAOField([], proj, 200, 200, 128, 3.5, [proj.unproject(0, 0)])!;
    const tex = groundAOTexture(field);
    expect(tex.anisotropy).toBe(8);
    tex.dispose();
  });
});

describe('REALISM ROUND 9 — foliage sun backlight (both modes)', () => {
  it('stylised foliage tone gains a view-dependent backlight term', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(mat);
    const s = compile(mat);
    // REALISM item 5 replaced the old colour-only uGlitterDir backlight with a
    // physical back-lit transmission lobe added in the lighting stage.
    expect(s.fragmentShader).toContain('foliageTransmissionLobe');
    expect(s.fragmentShader).toContain('reflectedLight.directDiffuse += directionalLights[i].color');
    expect(s.vertexShader).toContain('vFolView = normalize(vFolWorld - cameraPosition);');
    expect(mat.userData.foliageTranslucencyPatched).toBe(true);
    expect(mat.customProgramCacheKey()).toContain('folback');
    expect(mat.customProgramCacheKey()).toContain('leafTranslucency');
    mat.dispose();
  });

  it('real-mode foliage surface carries the same backlight; bark does not', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    const fol = surfaceMaterial(orig, 'foliage');
    const folShader = compile(fol).fragmentShader;
    expect(folShader).toContain('foliageTransmissionLobe');
    expect(folShader).toContain('reflectedLight.directDiffuse += directionalLights[i].color');
    expect(fol.customProgramCacheKey()).toContain('leafTranslucency');
    const bark = surfaceMaterial(orig, 'bark');
    expect(compile(bark).fragmentShader).not.toContain('foliageTransmissionLobe');
    fol.dispose(); bark.dispose(); orig.dispose();
  });
});

describe('REALISM ROUND 9 — ambient sound altitude (street levels unchanged)', () => {
  it('altitude 0 keeps R7/R8 wind/nature values exactly', () => {
    expect(gainsForEnvironment(0, 0).wind).toBe(0.06);
    expect(gainsForEnvironment(1, 1).nature).toBe(0.05);
    expect(gainsForEnvironment(0, 0, 0).wind).toBe(0.06);
    expect(gainsForEnvironment(0, 0, 0).nature).toBe(0.05);
  });

  it('wind rises and nature settles with altitude, capped at 0.15', () => {
    expect(gainsForEnvironment(0, 1, 1).wind).toBeCloseTo(0.10, 12);
    expect(gainsForEnvironment(0, 1, 1).nature).toBeCloseTo(0.03, 12);
    expect(gainsForEnvironment(0, 1, 0.5).wind).toBeCloseTo(0.08, 12);
    expect(gainsForEnvironment(0, 1, 0.5).nature).toBeCloseTo(0.04, 12);
    let prevW = -1, prevN = 1;
    for (const a of [0, 0.25, 0.5, 0.75, 1]) {
      const g = gainsForEnvironment(0, 1, a);
      expect(g.wind).toBeGreaterThan(prevW);
      expect(g.wind).toBeLessThanOrEqual(0.15);
      expect(g.nature).toBeLessThan(prevN);
      prevW = g.wind; prevN = g.nature;
    }
    // Water/town curves untouched by altitude.
    expect(gainsForEnvironment(1, 1, 1).water).toBeCloseTo(0.13, 12);
    expect(gainsForEnvironment(0, 1, 1).town).toBeCloseTo(0.12, 12);
    // Non-finite altitude reads as street level.
    expect(gainsForEnvironment(0, 0, Number.NaN).wind).toBe(0.06);
  });
});
