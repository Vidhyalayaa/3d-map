import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { createGroundAOUniforms, GROUND_AO_SUN, GROUND_AO_DECLS, groundAOSampleGLSL, sunShadeOffset } from '../src/scene/groundAO';
import { gainsForEnvironment } from '../src/scene/ambientAudio';
import { surfaceMaterial } from '../src/scene/realistic';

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

describe('REALISM ROUND 10 — sun-stretched ground shade', () => {
  it('offset is zero at night, below horizon, and straight overhead', () => {
    expect(sunShadeOffset(0.5, 0, 0.5)).toEqual([0, 0]);
    expect(sunShadeOffset(0.5, -0.3, 0.5)).toEqual([0, 0]);
    expect(sunShadeOffset(0, 1, 0)).toEqual([0, 0]);
  });

  it('offset points toward the sun azimuth and grows as the sun drops', () => {
    const [hx, hz] = sunShadeOffset(1, 0.9, 0); // high sun east
    const [lx, lz] = sunShadeOffset(1, 0.1, 0); // low sun east
    expect(hx).toBeGreaterThan(0);
    expect(hz).toBe(0);
    expect(lx).toBeGreaterThan(hx);
    expect(lz).toBe(0);
    expect(lx).toBeLessThanOrEqual(3);
    const [dx, dz] = sunShadeOffset(0.6, 0.05, 0.8); // diagonal, near horizon
    expect(Math.hypot(dx, dz)).toBeCloseTo(3 * 0.95 * 0.95, 5);
    expect(dx / dz).toBeCloseTo(0.6 / 0.8, 5);
  });

  it('uniforms share the single GROUND_AO_SUN object and the shader samples offset', () => {
    const a = createGroundAOUniforms();
    const b = createGroundAOUniforms();
    expect(a.uGroundAOSun).toBe(GROUND_AO_SUN);
    expect(b.uGroundAOSun).toBe(GROUND_AO_SUN);
    expect(GROUND_AO_DECLS).toContain('uniform vec2 uGroundAOSun;');
    expect(groundAOSampleGLSL('gp')).toContain('(gp + uGroundAOSun)');
  });
});

describe('REALISM ROUND 10 — camera-speed wind', () => {
  it('speed 0 keeps R7–R9 gains exact at every altitude', () => {
    for (const alt of [0, 0.5, 1]) {
      expect(gainsForEnvironment(0.4, 0.6, alt, 0)).toEqual(gainsForEnvironment(0.4, 0.6, alt));
    }
    expect(gainsForEnvironment(0, 1).wind).toBe(0.06);
  });

  it('wind rises with speed and never exceeds the 0.15 peak cap', () => {
    expect(gainsForEnvironment(0, 1, 0, 1).wind).toBeCloseTo(0.11, 10);
    expect(gainsForEnvironment(0, 1, 1, 1).wind).toBeCloseTo(0.15, 10);
    for (const alt of [0, 0.25, 0.5, 0.75, 1]) {
      for (const spd of [0, 0.25, 0.5, 0.75, 1]) {
        const g = gainsForEnvironment(1, 1, alt, spd);
        expect(g.wind).toBeLessThanOrEqual(0.150001);
        expect(g.water).toBeLessThanOrEqual(0.150001);
        expect(g.town).toBeLessThanOrEqual(0.150001);
        expect(g.nature).toBeLessThanOrEqual(0.150001);
      }
    }
    // Other layers are untouched by speed.
    const still = gainsForEnvironment(0.7, 0.3, 0.2, 0);
    const fast = gainsForEnvironment(0.7, 0.3, 0.2, 1);
    expect(fast.water).toBe(still.water);
    expect(fast.town).toBe(still.town);
    expect(fast.nature).toBe(still.nature);
  });
});

describe('REALISM ROUND 10 — dew sparkle on real greens', () => {
  it('greens shader carries the dew glint, gated by the glitter amount', () => {
    const mat = new THREE.MeshStandardMaterial();
    const out = surfaceMaterial(mat, 'greens');
    const s = compile(out);
    expect(s.fragmentShader).toContain('dewSpec');
    expect(s.fragmentShader).toContain('uGlitterAmt');
    expect(s.fragmentShader).toContain('cameraPosition - vWPos');
  });

  it('non-greens surfaces do not gain the dew glint', () => {
    const mat = new THREE.MeshStandardMaterial();
    const out = surfaceMaterial(mat, 'soil');
    const s = compile(out);
    expect(s.fragmentShader).not.toContain('dewSpec');
  });
});

describe('REALISM ROUND 10 — star twinkle in both skies', () => {
  it('stylised dome and real sky both twinkle from the shared clock', () => {
    const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
    const real = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');
    expect(city).toContain('star *= 0.8 + 0.2 * sin(uTime * 2.5 + sh * 43.0)');
    expect(real).toContain('star *= 0.8 + 0.2 * sin(uTime * 2.5 + sh * 43.0)');
    expect(real).toContain('u.uTime = realUniforms.uTime');
  });
});
