import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  skyGradient, moonDiscLit, cloudLobes, cloudTint,
  RAIN_VERTEX, RAIN_FRAGMENT, MOON_DISC_GLSL,
} from '../src/scene/natureRealism';
import { patchWaterGlint, patchFoliageTone, patchBarkTone, patchRootFlare } from '../src/scene/visualPatches';
import { waterMaterial, surfaceMaterial } from '../src/scene/realistic';
import { lighting, sunState } from '../src/scene/sun';

const src = (f: string) => readFileSync(new URL(`../src/scene/${f}`, import.meta.url), 'utf8');

function compiled(mat: THREE.Material): { vertex: string; fragment: string } {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>',
  };
  (mat.onBeforeCompile as (s: typeof shader, r: unknown) => void)(shader, null);
  return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
}

describe('R95 — fog/horizon/zenith agree at all hours', () => {
  const day = { r: 0.66, g: 0.79, b: 0.89 };
  const duskSky = { r: 0.89, g: 0.63, b: 0.43 };
  it('horizon === fog exactly; midday fog warms toward haze', () => {
    const g = skyGradient(day, 0.85, 0, 0.08, 0);
    expect(g.horizon).toEqual(g.fog);
    expect(g.fog.r).toBeGreaterThan(day.r); // dusty warm pull
    expect(g.dusk).toBeLessThan(0.05);
  });
  it('dawn/dusk fog takes the warm sky (no pale wash) and zenith stays blue-grey', () => {
    const g = skyGradient(duskSky, 0.01, 0.35, 0.08, 0);
    expect(g.dusk).toBeGreaterThan(0.6);
    expect(Math.abs(g.fog.r - duskSky.r)).toBeLessThan(0.06);
    expect(g.zenith.b).toBeGreaterThan(g.zenith.r); // blue overhead, warm horizon
    expect(g.fog.r).toBeGreaterThan(g.fog.b);
  });
  it('overcast flattens the gradient; night/mono/hostile inputs stay finite', () => {
    const clear = skyGradient(day, 0.85, 0, 0, 0);
    const over = skyGradient(day, 0.85, 0, 1, 0);
    const gap = (g: typeof clear) => Math.abs(g.zenith.r - g.horizon.r);
    expect(gap(over)).toBeLessThan(gap(clear));
    for (const g of [
      skyGradient(day, -0.5, 1, 0, 0),
      skyGradient(day, 0.01, 0.3, 0, 1),
      skyGradient({ r: NaN, g: NaN, b: NaN }, NaN, NaN, NaN, NaN),
      skyGradient(day, 99, 5, -2, 7),
    ]) {
      for (const c of [g.fog, g.horizon, g.zenith]) {
        expect(Number.isFinite(c.r + c.g + c.b)).toBe(true);
      }
      expect(g.horizon).toEqual(g.fog);
    }
  });
  it('24h sweep: fog always equals horizon, zenith never orange-dark at twilight', () => {
    for (let h = 0; h < 24; h++) {
      const s = sunState(new Date(Date.UTC(2026, 11, 13, h)), 28.961, 80.1807);
      const L = lighting(s, 0.2);
      const g = skyGradient(L.sky, s.direction.y, s.night, 0.2, 0);
      expect(g.horizon).toEqual(g.fog);
      if (g.dusk > 0.5) expect(g.zenith.b).toBeGreaterThanOrEqual(g.zenith.r - 0.05);
    }
  });
});

describe('R95 — moon terminator (was dimmed full disc)', () => {
  it('full lights all, new lights none, quarter lights sunward half', () => {
    expect(moonDiscLit(-0.8, 0, 1)).toBe(true);
    expect(moonDiscLit(0.8, 0, 0)).toBe(false);
    expect(moonDiscLit(0.5, 0, 0.5)).toBe(true);
    expect(moonDiscLit(-0.5, 0, 0.5)).toBe(false);
    expect(moonDiscLit(0.01, 0.9, 0.5)).toBe(true); // terminator through centre
  });
  it('crescent is a sliver at the sunward limb; gibbous bows the other way', () => {
    expect(moonDiscLit(0.9, 0, 0.15)).toBe(true);
    expect(moonDiscLit(0.2, 0, 0.15)).toBe(false);
    expect(moonDiscLit(-0.2, 0, 0.85)).toBe(true);
    expect(moonDiscLit(-0.9, 0, 0.85)).toBe(false);
    expect(moonDiscLit(2, 0, 1)).toBe(false); // outside disc
    expect(moonDiscLit(NaN, 0, NaN)).toBe(false);
  });
  it('shared GLSL carries terminator + earthshine; both skies use it', () => {
    expect(MOON_DISC_GLSL).toContain('term');
    expect(MOON_DISC_GLSL).toContain('0.045'); // earthshine
    expect(src('CityScene.ts')).toContain('moonDisc(d, uMoonDir, uSunDir, uMoonIllum)');
    expect(src('realistic.ts')).toContain('moonDisc(direction, uMoonDir, uMoonSunDir, uMoonIllum)');
  });
});

describe('R95 — clouds and rain', () => {
  it('cloud lobes are seeded, multi-lobe, bounded; tints vary per puff', () => {
    const a = cloudLobes(95);
    expect(a).toEqual(cloudLobes(95));
    expect(a.length).toBeGreaterThanOrEqual(7);
    for (const l of a) {
      expect(l.x).toBeGreaterThan(0); expect(l.x).toBeLessThan(1);
      expect(l.r).toBeGreaterThan(0.1); expect(l.a).toBeGreaterThan(0);
    }
    const tints = new Set(Array.from({ length: 48 }, (_, i) => cloudTint(i * 7 + 300).toFixed(3)));
    expect(tints.size).toBeGreaterThan(30);
    expect(cloudTint(NaN)).toBeGreaterThanOrEqual(0.82);
  });
  it('rain is a slanted tapered streak sprite, not round points', () => {
    expect(RAIN_FRAGMENT).toContain('uSlant');
    expect(RAIN_FRAGMENT).toContain('discard');
    expect(RAIN_VERTEX).toContain('gl_PointSize');
    const city = src('CityScene.ts');
    expect(city).toContain('RAIN_FRAGMENT');
    expect(city).not.toContain("new THREE.PointsMaterial({ color: '#cfe3ff'");
    expect(city).toContain('cloudLobes(95)');
    expect(city).toContain('setColorAt');
  });
  it('sun disc is limb-darkened with a horizon aureole', () => {
    const city = src('CityScene.ts');
    expect(city).toContain('sunLimb');
    expect(city).toContain('aureole');
    expect(city).toContain('skyGradient(');
  });
});

describe('R95 — water: algae, sediment, streaks, edge foam, live sky', () => {
  it('stylised flow water gains sediment/streak/edge-foam + still-only algae', () => {
    const mat = new THREE.MeshStandardMaterial();
    patchWaterGlint(mat, true);
    const { fragment } = compiled(mat);
    for (const tok of ['stillK', 'algae', 'duck', 'sediment', 'streak', 'edgeFoam']) {
      expect(fragment).toContain(tok);
    }
    expect(mat.customProgramCacheKey()).toContain('waterGlintR139F');
  });
  it('stylised still water (park) gets algae without flow attributes', () => {
    const mat = new THREE.MeshStandardMaterial();
    patchWaterGlint(mat, false);
    const { fragment } = compiled(mat);
    expect(fragment).toContain('float stillK = 1.0;');
    expect(fragment).not.toContain('vLat');
  });
  it('real water reflects the LIVE sky (hardcoded day-blue gone) + mirrors + rain dimples', () => {
    const orig = new THREE.MeshStandardMaterial();
    orig.userData.waterFlow = 1;
    const mat = waterMaterial(orig);
    const { fragment } = compiled(mat);
    expect(fragment).toContain('mix(uSkyHorizon, uSkyTop');
    expect(fragment).not.toContain('vec3(0.55, 0.63, 0.72)');
    for (const tok of ['algae', 'sediment', 'edgeFoam', 'dimple']) {
      expect(fragment).toContain(tok);
    }
    expect(mat.customProgramCacheKey()).toContain('real-waterR139F');
  });
});

describe('R95 — vegetation: interior, branches, roots, wet consistency', () => {
  it('crown foliage gains interior pockets, branch hints and wet deepening', () => {
    const mat = new THREE.MeshLambertMaterial();
    patchFoliageTone(mat, 2.2, 3.5, 1, 0.35, 1);
    const { fragment } = compiled(mat);
    for (const tok of ['folPocket', 'folLimb', 'uWet']) expect(fragment).toContain(tok);
  });
  it('grass tufts (small span) get pockets/wet but no branch hints', () => {
    const mat = new THREE.MeshLambertMaterial();
    patchFoliageTone(mat, -0.05, 0.55, 1, 0.6);
    const { fragment } = compiled(mat);
    expect(fragment).toContain('folPocket');
    expect(fragment).not.toContain('folLimb');
  });
  it('bark gains buttress root flare (vertex) + wet darkening; idempotent', () => {
    const mat = new THREE.MeshLambertMaterial();
    patchBarkTone(mat);
    patchBarkTone(mat);
    patchRootFlare(mat);
    const { vertex, fragment } = compiled(mat);
    expect(vertex).toContain('buttress');
    expect(vertex.match(/buttress/g)?.length).toBe(2); // one flare block
    expect(fragment).toContain('uWet');
    expect(mat.userData.rootFlare).toBe(1);
  });
  it('real-mode bark roots the same flare; real foliage/grass wet mirrors exist', () => {
    const orig = new THREE.MeshLambertMaterial();
    orig.userData.barkTone = 1;
    orig.userData.rootFlarePatched = true; // copied flag must not block re-apply
    const bark = surfaceMaterial(orig, 'bark');
    expect(compiled(bark).vertex).toContain('buttress');
    const real = src('realistic.ts');
    expect(real).toContain('folUnder');
    expect(real).toContain('splashRing');
    expect(src('visualPatches.ts')).toContain('splashRing');
  });
  it('no snow, no invented species claims in the new module', () => {
    const nature = src('natureRealism.ts').toLowerCase();
    expect(nature).toContain('no snow');
    expect(nature).not.toContain('snowfall');
  });
});
