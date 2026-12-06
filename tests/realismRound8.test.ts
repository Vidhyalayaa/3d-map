import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { waterDampRoughGLSL, waterDampSampleGLSL } from '../src/scene/groundAO';
import { surfaceMaterial } from '../src/scene/realistic';
import { applyTint } from '../src/scene/traffic';
import { applyVehicleDetail } from '../src/scene/traffic';
import { gainsForEnvironment, smooth01 } from '../src/scene/ambientAudio';

/** Run a material's onBeforeCompile against a fake shader (R3 pattern). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

describe('REALISM ROUND 8 — sky anti-banding dither', () => {
  it('stylised sky dome carries the interleaved-gradient dither', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(src).toContain('52.9829189');
    expect(src).toContain('(ign - 0.5) / 255.0');
    expect(src).toContain('REALISM ROUND 8');
  });

  it('real-mode Sky patch carries the same dither', () => {
    const src = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(src).toContain('52.9829189');
    expect(src).toContain('skyCol += (ign - 0.5) / 255.0');
  });
});

describe('REALISM ROUND 8 — wet sheen from the damp field (real mode)', () => {
  it('rough snippet samples the damp field and eases rRough toward 0.55', () => {
    const s = waterDampRoughGLSL('vWPos.xz');
    expect(s).toContain('uWaterDamp');
    expect(s).toContain('rRough = mix(rRough, 0.55, wrWet * 0.5)');
    // Colour snippet unchanged in shape (still darkens diffuse only).
    expect(waterDampSampleGLSL('vWPos.xz')).not.toContain('rRough');
  });

  it('real soil/greens with damp uniforms gain the sheen; asphalt/pavers never do', () => {
    const orig = new THREE.MeshLambertMaterial({ vertexColors: true });
    orig.userData.waterDampUniforms = {
      uWaterDamp: { value: null },
      uWaterDampBounds: { value: new THREE.Vector4() },
      uWaterDampStrength: { value: 0.35 },
    };
    const soil = surfaceMaterial(orig, 'soil');
    const ss = compile(soil).fragmentShader;
    expect(ss).toContain('uWaterDamp');
    expect(ss).toContain('wrWet');
    expect(soil.customProgramCacheKey()).toContain('WDWR');
    const greens = surfaceMaterial(orig, 'greens');
    expect(compile(greens).fragmentShader).toContain('wrWet');
    const asphalt = surfaceMaterial(orig, 'asphalt');
    expect(compile(asphalt).fragmentShader).not.toContain('wrWet');
    expect(compile(asphalt).fragmentShader).not.toContain('uWaterDamp');
    const pavers = surfaceMaterial(orig, 'pavers');
    expect(compile(pavers).fragmentShader).not.toContain('wrWet');
    // Without the uniforms on the source, soil stays unpatched.
    const bare = new THREE.MeshLambertMaterial({ vertexColors: true });
    const bareSoil = surfaceMaterial(bare, 'soil');
    expect(compile(bareSoil).fragmentShader).not.toContain('wrWet');
    soil.dispose(); greens.dispose(); asphalt.dispose(); pavers.dispose(); bareSoil.dispose(); orig.dispose(); bare.dispose();
  });
});

describe('REALISM ROUND 8 — vehicle contact shadows soften at night', () => {
  it('detail shader eases centre darkening 0.4 → 0.68 with uVehNight', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }));
    applyVehicleDetail(mat, 'car', true, 0);
    const s = compile(mat).fragmentShader;
    expect(s).toContain('float cDark = mix(0.4, 0.68, uVehNight);');
    expect(s).toContain('diffuseColor.rgb *= mix(1.8, cDark, cedge);');
    // Ellipse clip itself unchanged (R6 behaviour preserved by day).
    expect(s).toContain('if (ce > 1.0 + caa) discard;');
    mat.dispose();
  });
});

describe('REALISM ROUND 8 — ambient sound easing (levels unchanged)', () => {
  it('smooth01 pins endpoints/midpoint and eases the quarters', () => {
    expect(smooth01(0)).toBe(0);
    expect(smooth01(0.5)).toBe(0.5);
    expect(smooth01(1)).toBe(1);
    expect(smooth01(0.25)).toBeCloseTo(0.15625, 10); // below linear 0.25
    expect(smooth01(0.75)).toBeCloseTo(0.84375, 10); // above linear 0.75
    expect(smooth01(-3)).toBe(0);
    expect(smooth01(4)).toBe(1);
    expect(smooth01(Number.NaN)).toBe(0);
  });

  it('layer gains keep R7 endpoint/midpoint values exactly, eased between', () => {
    // Endpoints + midpoint identical to the R7 linear ramps.
    expect(gainsForEnvironment(0, 1).water).toBeCloseTo(0.02, 12);
    expect(gainsForEnvironment(0.5, 1).water).toBeCloseTo(0.075, 12);
    expect(gainsForEnvironment(1, 1).water).toBeCloseTo(0.13, 12);
    expect(gainsForEnvironment(0, 0).town).toBeCloseTo(0.03, 12);
    expect(gainsForEnvironment(0, 0.5).town).toBeCloseTo(0.075, 12);
    expect(gainsForEnvironment(0, 1).town).toBeCloseTo(0.12, 12);
    // Quarters ease below/above the old linear values.
    expect(gainsForEnvironment(0.25, 1).water).toBeLessThan(0.02 + 0.11 * 0.25);
    expect(gainsForEnvironment(0.75, 1).water).toBeGreaterThan(0.02 + 0.11 * 0.75);
    // Still monotonic and still capped at 0.15.
    let prev = -1;
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const w = gainsForEnvironment(p, 1).water;
      expect(w).toBeGreaterThan(prev);
      expect(w).toBeLessThanOrEqual(0.15);
      prev = w;
    }
    // Wind/nature constants untouched.
    expect(gainsForEnvironment(0, 0).wind).toBe(0.06);
    expect(gainsForEnvironment(1, 1).nature).toBe(0.05);
  });
});
