import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  exposureFor, gradeFor, GRADE_FRAGMENT, bloomFor, shadowBiasFor,
  fogRangeFor, sunDiscAmount, starAmount, backingCapFor, backingSizeFor,
} from '../src/scene/lightingGrade';
import { lighting, sunState } from '../src/scene/sun';
import { createLampPools, litShare } from '../src/scene/nightLights';
import { patchWaterGlint } from '../src/scene/visualPatches';
import { QUALITY_PRESETS } from '../src/scene/qualityPresets';

const LAT = 28.961, LON = 80.1807;

describe('R92 — exposure / grade / bloom (were fixed constants)', () => {
  it('exposure: day ~1.05, overcast compensates, night deepens, all finite', () => {
    expect(exposureFor(0, 0, 50)).toBeCloseTo(1.05, 2);
    expect(exposureFor(0, 1, 50)).toBeGreaterThan(exposureFor(0, 0, 50));
    expect(exposureFor(1, 0, -20)).toBeCloseTo(0.94, 2);
    expect(exposureFor(0, 0, 2)).toBeGreaterThan(exposureFor(0, 0, 50)); // dusk lift
    for (const v of [exposureFor(NaN, NaN, NaN), exposureFor(2, -1, 999)]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0.9);
      expect(v).toBeLessThanOrEqual(1.2);
    }
  });
  it('grade desaturates colour, relaxes vignette at night, spares mono tint', () => {
    expect(gradeFor(0, 0).saturation).toBeCloseTo(0.92, 5);
    expect(gradeFor(1, 0).saturation).toBeLessThan(gradeFor(0, 0).saturation);
    expect(gradeFor(1, 0).vignette).toBeLessThan(gradeFor(0, 0).vignette);
    expect(gradeFor(0, 1).saturation).toBe(1);
    expect(GRADE_FRAGMENT).toContain('uSaturation');
    expect(GRADE_FRAGMENT).toContain('uVignette');
  });
  it('bloom threshold is continuous (no step at night=0.5)', () => {
    const a = bloomFor(0.49).threshold, b = bloomFor(0.51).threshold;
    expect(Math.abs(a - b)).toBeLessThan(0.01);
    expect(bloomFor(1).strength).toBeGreaterThan(bloomFor(0).strength);
  });
});

describe('R92 — shadow bias scaled to texel (contact shadows stay attached)', () => {
  it('near box normalBias << old constant 0.6; map box larger; low preset larger', () => {
    expect(shadowBiasFor(280, 4096).normalBias).toBeLessThan(0.25);
    expect(shadowBiasFor(2000, 4096).normalBias).toBeGreaterThan(shadowBiasFor(280, 4096).normalBias);
    expect(shadowBiasFor(280, 1024).normalBias).toBeGreaterThan(shadowBiasFor(280, 4096).normalBias);
    expect(shadowBiasFor(NaN, NaN).normalBias).toBeGreaterThan(0);
    expect(shadowBiasFor(100000, 256).normalBias).toBeLessThanOrEqual(0.9);
  });
});

describe('R92 — fog haze depth', () => {
  it('clear street: 420->1600 (not 750 wall); map has aerial depth; weather/night pull in', () => {
    const street = fogRangeFor(3000, true, false, 2, 1, 0);
    expect(street.near).toBe(420);
    expect(street.far).toBe(1600);
    const map = fogRangeFor(3000, false, false, 800, 1, 0);
    expect(map.far).toBeLessThan(3000 * 8);
    expect(map.far).toBeGreaterThan(map.near);
    expect(fogRangeFor(3000, true, false, 2, 0.2, 0).far).toBeLessThan(street.far);
    expect(fogRangeFor(3000, true, false, 2, 1, 1).far).toBeLessThan(street.far);
    const bad = fogRangeFor(NaN, true, false, NaN, NaN, NaN);
    expect(bad.far).toBeGreaterThan(bad.near);
  });
});

describe('R92 — sky: cloud hides sun disc and stars', () => {
  it('overcast kills disc/stars, clear keeps them', () => {
    expect(sunDiscAmount(0.5, 0, 0)).toBeGreaterThan(0.9);
    expect(sunDiscAmount(0.5, 0, 1)).toBeLessThan(0.15);
    expect(starAmount(1, 0)).toBe(1);
    expect(starAmount(1, 1)).toBeLessThan(0.1);
    expect(sunDiscAmount(NaN, NaN, NaN)).toBeGreaterThanOrEqual(0);
  });
  it('night hemisphere no longer washes out lamps; day unchanged', () => {
    const noon = lighting(sunState(new Date('2026-12-12T12:00:00+05:45'), LAT, LON));
    const night = lighting(sunState(new Date('2026-12-12T23:00:00+05:45'), LAT, LON));
    expect(noon.hemiIntensity).toBeGreaterThan(1.4);
    expect(night.hemiIntensity).toBeLessThan(0.85);
    // desaturated sky: blue channel no longer dominates cartoon-style
    expect(noon.sky.b - noon.sky.r).toBeLessThan(0.4); // linear space; old #9fd3f2 was ~0.46
  });
});

describe('R92 — water reflects live sky, rain dimples', () => {
  it('shader uses uSkyHorizon/uSkyZenith/uWet, no hardcoded sky blue', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0 });
    patchWaterGlint(mat, true);
    const shader = {
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>',
      uniforms: {} as Record<string, unknown>,
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('uSkyHorizon');
    expect(shader.fragmentShader).toContain('uSkyZenith');
    expect(shader.fragmentShader).toContain('rainDimple');
    expect(shader.fragmentShader).not.toContain('vec3(0.25, 0.42, 0.62)');
    expect(shader.uniforms.uSkyHorizon).toBeDefined();
  });
});

describe('R92 — lamp pools muted, tighter', () => {
  it('pool colours are not full-saturation orange; radius <= 10.7 m', () => {
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2), new THREE.MeshBasicMaterial(), 20);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 20; i++) bulbs.setMatrixAt(i, m.makeTranslation(i * 30, 6, 0));
    const group = createLampPools(bulbs);
    const pools = group.children[0] as THREE.InstancedMesh;
    const c = new THREE.Color();
    for (let i = 0; i < 20; i++) {
      pools.getColorAt(i, c);
      expect(c.r).toBeLessThanOrEqual(0.921); // float32 instance colour
      if (c.r > c.b) expect(c.b).toBeGreaterThanOrEqual(0.3); // sodium keeps some blue = muted
      pools.getMatrixAt(i, m);
      const sx = new THREE.Vector3().setFromMatrixScale(m).x;
      expect(sx / 2).toBeLessThanOrEqual(10.7);
    }
    expect(litShare(20)).toBeGreaterThan(litShare(12));
    expect(litShare(NaN)).toBeGreaterThanOrEqual(0);
  });
});

describe('R92 — quality presets honest 4K path', () => {
  it('ultra backing reaches ~3840 wide from 1280 CSS at renderScale 1.5; others capped', () => {
    expect(backingCapFor('ultra')).toBe(3);
    expect(backingCapFor('high')).toBe(2.5);
    const ultra = backingSizeFor('ultra', 1280, 800, 2, 1.5);
    expect(ultra.width).toBe(3840);
    const low = backingSizeFor('low', 1280, 800, 2, 1);
    expect(low.width).toBe(1280);
    for (const q of Object.keys(QUALITY_PRESETS) as (keyof typeof QUALITY_PRESETS)[]) {
      const b = backingSizeFor(q, 1920, 1080, 1, 1);
      expect(b.width).toBeGreaterThan(0);
      expect(b.ratio).toBeLessThanOrEqual(backingCapFor(q));
    }
  });
});

describe('R92 — full-experience probe: 24 h x cloud sweep stays sane', () => {
  it('every hour/cloud: finite light, exposure, fog, grade; sun never negative', () => {
    for (let h = 0; h < 24; h++) {
      for (const cloud of [0, 0.5, 1]) {
        const s = sunState(new Date(`2026-12-12T${String(h).padStart(2, '0')}:00:00+05:45`), LAT, LON);
        const L = lighting(s, cloud);
        expect(Number.isFinite(L.sunIntensity)).toBe(true);
        expect(L.sunIntensity).toBeGreaterThanOrEqual(0);
        expect(L.hemiIntensity).toBeGreaterThan(0.5);
        expect(L.hemiIntensity).toBeLessThan(1.7);
        for (const col of [L.sky, L.sunColor, L.hemiSky, L.hemiGround]) {
          expect([col.r, col.g, col.b].every(Number.isFinite)).toBe(true);
        }
        const e = exposureFor(s.night, cloud, s.altitudeDeg);
        expect(e).toBeGreaterThanOrEqual(0.9);
        expect(e).toBeLessThanOrEqual(1.2);
        const f = fogRangeFor(3000, true, false, 2, 1 - cloud * 0.5, s.night);
        expect(f.far).toBeGreaterThan(f.near);
        const g = gradeFor(s.night, 0);
        expect(g.saturation).toBeLessThanOrEqual(0.92);
        expect(sunDiscAmount(s.direction.y, s.night, cloud)).toBeLessThanOrEqual(1);
      }
    }
  });
});
