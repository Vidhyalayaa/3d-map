import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import {
  CAR_PAINT_FLAKE_GLSL, FLAKE_DENSITY, FLAKE_FADE_M, flakeCell, flakeFadeFor, patchCarPaintFlakes,
} from '../src/scene/carPaint';
import { createHeroCarMaterials } from '../src/scene/heroCar';
import { createDriveVehicle } from '../src/scene/driveVehicles';

describe('flakeFadeFor (item 2 clearcoat flakes)', () => {
  it('is full up close and gone by the fade distance', () => {
    expect(flakeFadeFor(0)).toBe(1);
    expect(flakeFadeFor(FLAKE_FADE_M)).toBe(0);
    expect(flakeFadeFor(FLAKE_FADE_M + 25)).toBe(0);
    expect(flakeFadeFor(-5)).toBe(1);
  });

  it('falls off monotonically with distance', () => {
    for (let d = 0; d < FLAKE_FADE_M; d += 5) {
      expect(flakeFadeFor(d + 5)).toBeLessThanOrEqual(flakeFadeFor(d));
    }
    expect(flakeFadeFor(Number.NaN)).toBe(0);
  });
});

describe('flakeCell', () => {
  it('is deterministic and bounded', () => {
    for (let i = 0; i < 50; i++) {
      const u = i * 0.0137, v = i * 0.0291;
      const a = flakeCell(u, v);
      const b = flakeCell(u, v);
      expect(a).toEqual(b);
      expect(a.cover).toBeGreaterThanOrEqual(0);
      expect(a.cover).toBeLessThanOrEqual(1);
      expect(a.brightness).toBeGreaterThanOrEqual(0.55);
      expect(a.brightness).toBeLessThanOrEqual(1);
      expect(Math.abs(a.tiltX)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.tiltY)).toBeLessThanOrEqual(1);
    }
  });

  it('is sparse and covers some cells (not all, not none)', () => {
    let covered = 0, total = 0;
    const step = 1 / (FLAKE_DENSITY * 3);
    for (let i = 0; i < 60; i++) {
      for (let j = 0; j < 60; j++) {
        const c = flakeCell(i * step, j * step);
        if (c.cover > 0.2) covered++;
        total++;
      }
    }
    expect(covered).toBeGreaterThan(0);
    expect(covered).toBeLessThan(total * 0.5);
  });
});

describe('patchCarPaintFlakes', () => {
  it('is idempotent and extends the program cache key', () => {
    const mat = new MeshPhysicalMaterial({ clearcoat: 1 });
    patchCarPaintFlakes(mat, 11);
    expect(mat.userData.carPaintFlakesPatched).toBe(true);
    const key = mat.customProgramCacheKey();
    expect(key).toContain('carPaintFlakes');
    const fn = mat.onBeforeCompile;
    patchCarPaintFlakes(mat, 11);
    expect(mat.onBeforeCompile).toBe(fn);
    expect(mat.customProgramCacheKey()).toBe(key);
  });

  it('injects flake normal, roughness and half-vector glint into the shader', () => {
    const mat = new MeshPhysicalMaterial({ clearcoat: 1 });
    patchCarPaintFlakes(mat, 11);
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_fragment_begin>\n}',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).toContain('vCarPaintPos = position;');
    expect(shader.fragmentShader).toContain('cpHash3');
    expect(shader.fragmentShader).toContain('normal = normalize(cpN ');
    expect(shader.fragmentShader).toContain('roughnessFactor = clamp(roughnessFactor +');
    expect(shader.fragmentShader).toContain('reflectedLight.directSpecular +=');
    expect(CAR_PAINT_FLAKE_GLSL).toContain('cpHash3');
  });

  it('is applied to the hero car and the detailed drive vehicle paint', () => {
    const hero = createHeroCarMaterials();
    expect(hero.paint.userData.carPaintFlakesPatched).toBe(true);
    expect(hero.paint.customProgramCacheKey()).toContain('carPaintFlakes');
    expect(hero.paint.customProgramCacheKey()).toContain('vehfinish-r106/paint/11');
    const car = createDriveVehicle('suv');
    let patched = 0;
    car.traverse((o) => {
      const m = (o as { material?: { userData?: { carPaintFlakesPatched?: boolean } } }).material;
      if (m?.userData?.carPaintFlakesPatched) patched++;
    });
    expect(patched).toBeGreaterThan(0);
  });
});
