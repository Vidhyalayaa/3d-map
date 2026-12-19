import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { adaptExposure, shadowRadiusFor, exposureFor } from '../src/scene/lightingGrade';
import { landingDip, landingStrength } from '../src/scene/motion';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');

describe('R116 — deeper realistic feel: eye adaptation, landing dip, cloud-soft shadows', () => {
  it('adaptExposure: eases toward target, never snaps or overshoots', () => {
    const step = adaptExposure(0.94, 1.12, 1 / 60);
    expect(step).toBeGreaterThan(0.94);
    expect(step).toBeLessThan(1.12);
    let v = 0.94;
    for (let i = 0; i < 600; i++) v = adaptExposure(v, 1.12, 1 / 60);
    expect(v).toBe(1.12); // settles exactly
  });

  it('adaptExposure: darkening is slower than brightening (real eye)', () => {
    const brighten = adaptExposure(1.0, 1.1, 0.1) - 1.0;
    const darken = 1.0 - adaptExposure(1.0, 0.9, 0.1);
    expect(brighten).toBeGreaterThan(darken);
  });

  it('adaptExposure: hostile-safe, dt clamped, target clamped', () => {
    expect(adaptExposure(Number.NaN, Number.NaN, Number.NaN)).toBeCloseTo(1.05, 6);
    expect(adaptExposure(1.05, 99, 10)).toBeLessThanOrEqual(1.3);
    expect(adaptExposure(1.05, 1.12, 0)).toBe(1.05);
    expect(adaptExposure(1.05, 1.05, 1)).toBe(1.05);
  });

  it('exposure targets from exposureFor stay inside adaptation clamp', () => {
    for (const night of [0, 0.5, 1]) for (const cloud of [0, 1]) {
      const t = exposureFor(night, cloud, 2);
      expect(adaptExposure(1.05, t, 5)).toBeGreaterThanOrEqual(0.7);
      expect(adaptExposure(1.05, t, 5)).toBeLessThanOrEqual(1.3);
    }
  });

  it('shadowRadiusFor: clear noon hard, overcast/low sun soft, real wider', () => {
    expect(shadowRadiusFor(0, 60, false)).toBe(1);
    expect(shadowRadiusFor(0, 60, true)).toBe(3);
    expect(shadowRadiusFor(1, 60, false)).toBeGreaterThan(shadowRadiusFor(0, 60, false) + 4);
    expect(shadowRadiusFor(0, 5, false)).toBeGreaterThan(shadowRadiusFor(0, 60, false));
    expect(shadowRadiusFor(1, 0, true)).toBeLessThanOrEqual(10.5);
    expect(Number.isFinite(shadowRadiusFor(Number.NaN, Number.NaN, false))).toBe(true);
  });

  it('landingStrength: hop barely counts, hard landing saturates', () => {
    expect(landingStrength(-0.5)).toBe(0);
    expect(landingStrength(-1.2)).toBe(0);
    expect(landingStrength(-3.4)).toBeGreaterThan(0.4); // normal jump landing
    expect(landingStrength(-9)).toBe(1);
    expect(landingStrength(Number.NaN)).toBe(0);
  });

  it('landingDip: quick down, smooth recover, capped, never negative', () => {
    expect(landingDip(1, 0)).toBe(0);
    const peak = Math.max(...[0.02, 0.05, 0.08, 0.12, 0.2].map((t) => landingDip(1, t)));
    expect(peak).toBeGreaterThan(0.03);
    expect(peak).toBeLessThanOrEqual(0.09);
    expect(landingDip(1, 0.6)).toBeLessThan(peak * 0.2);
    expect(landingDip(1, 2)).toBe(0);
    expect(landingDip(0.5, 0.08)).toBeLessThan(landingDip(1, 0.08));
    for (const t of [0, 0.05, 0.3, 1]) expect(landingDip(1, t)).toBeGreaterThanOrEqual(0);
    expect(landingDip(Number.NaN, Number.NaN)).toBe(0);
  });

  it('wiring: CityScene adapts exposure in loop, target set in setTime', () => {
    expect(city).toContain('adaptExposure(this.renderer.toneMappingExposure, this.exposureTarget * glare.exposureMul, dt)'); // R119 glare dip
    expect(city).toContain('this.exposureTarget = exposureFor(s.night, this.cloud, s.altitudeDeg)');
    expect(city).toContain('shadowRadiusFor(this.cloud, s.altitudeDeg');
    expect(city).not.toContain('this.sun.shadow.radius = on ? 3 : 1');
  });

  it('wiring: explore triggers landing dip, reduced-motion honoured', () => {
    expect(explore).toContain('landingStrength(prevJumpVy)');
    expect(explore).toContain('this.reducedMotion?0:landingDip(this.landDipStrength,this.landDipT)');
  });
});
