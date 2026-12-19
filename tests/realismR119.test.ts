import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { sunGlareFor, GRADE_FRAGMENT } from '../src/scene/lightingGrade';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R119 — sun-glare eye response (environment/light)', () => {
  it('looking away or sideways: no glare, exposure untouched', () => {
    for (const dot of [-1, -0.2, 0, 0.4, 0.55]) {
      const g = sunGlareFor(dot, 10, 0, 0);
      expect(g.amount).toBe(0);
      expect(g.exposureMul).toBe(1);
      expect(g.veil).toBe(0);
    }
  });

  it('looking into a low clear sun: strong glare, scene darkens', () => {
    const g = sunGlareFor(1, 5, 0, 0);
    expect(g.amount).toBeGreaterThan(0.85);
    expect(g.exposureMul).toBeLessThan(0.85);
    expect(g.exposureMul).toBeGreaterThanOrEqual(0.82);
    expect(g.veil).toBeGreaterThan(0.13);
    expect(g.veil).toBeLessThanOrEqual(0.16);
  });

  it('glare grows smoothly as the view turns toward the sun', () => {
    const a = sunGlareFor(0.65, 10, 0, 0).amount;
    const b = sunGlareFor(0.8, 10, 0, 0).amount;
    const c = sunGlareFor(0.95, 10, 0, 0).amount;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('low sun glares more than noon; set sun does not glare', () => {
    expect(sunGlareFor(1, 5, 0, 0).amount).toBeGreaterThan(sunGlareFor(1, 60, 0, 0).amount);
    expect(sunGlareFor(1, 60, 0, 0).amount).toBeGreaterThan(0.4); // noon still glares looking up
    expect(sunGlareFor(1, -5, 0, 0).amount).toBe(0);
    expect(sunGlareFor(1, 1, 0, 0).amount).toBeGreaterThan(0.45); // just risen
  });

  it('cloud cover and night kill the glare', () => {
    expect(sunGlareFor(1, 5, 1, 0).amount).toBeLessThan(0.1);
    expect(sunGlareFor(1, 5, 0.5, 0).amount).toBeLessThan(sunGlareFor(1, 5, 0, 0).amount * 0.7);
    expect(sunGlareFor(1, 5, 0, 1).amount).toBe(0);
  });

  it('caps hold and hostile input never NaNs', () => {
    for (const v of [99, -99, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const g = sunGlareFor(v, v, v, v);
      expect(Number.isFinite(g.amount)).toBe(true);
      expect(g.amount).toBeGreaterThanOrEqual(0);
      expect(g.amount).toBeLessThanOrEqual(1);
      expect(g.exposureMul).toBeGreaterThanOrEqual(0.82);
      expect(g.exposureMul).toBeLessThanOrEqual(1);
      expect(g.veil).toBeGreaterThanOrEqual(0);
      expect(g.veil).toBeLessThanOrEqual(0.16);
    }
  });

  it('grade shader: veil uniforms present, no uninterpolated placeholders', () => {
    expect(GRADE_FRAGMENT).toContain('uniform float uGlare;');
    expect(GRADE_FRAGMENT).toContain('uniform vec2 uGlarePos;');
    expect(GRADE_FRAGMENT).toContain('uGlareWarm');
    expect(GRADE_FRAGMENT).not.toContain('${');
  });

  it('wiring: loop feeds real view/sun, mono veil neutral, eased exposure', () => {
    expect(city).toContain('const glare = sunGlareFor(this.glareFwd.dot(this.sunDir), this.sunAltDeg, this.cloud, this.night);');
    expect(city).toContain('this.exposureTarget * glare.exposureMul');
    expect(city).toContain('gu119.uGlare.value = glare.veil;');
    expect(city).toContain('gu119.uGlareWarm.value = 1 - colorModeUniforms.uMono.value;');
    expect(city).toContain('addScaledVector(this.sunDir, 1000).project(this.camera)');
  });
});
