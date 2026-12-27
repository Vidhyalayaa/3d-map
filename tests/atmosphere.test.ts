import { describe, expect, it } from 'vitest';
import { Color } from 'three';
import { mistDensityFor, mistTint } from '../src/scene/atmosphere';

describe('mistDensityFor (item 8 morning fog)', () => {
  it('peaks at dawn/dusk (sun on the horizon) and burns off by midday', () => {
    const dawn = mistDensityFor(0.05, 0);
    const noon = mistDensityFor(0.9, 0);
    expect(dawn).toBeGreaterThan(0.5);
    expect(noon).toBeLessThan(0.2);
    expect(dawn).toBeGreaterThan(noon);
  });

  it('keeps a modest valley mist deep at night', () => {
    const night = mistDensityFor(-0.3, 1);
    expect(night).toBeGreaterThan(0.1);
    expect(night).toBeLessThan(mistDensityFor(0.05, 0)); // never thicker than the dawn bloom
  });

  it('weather fog lifts density and sets a floor even at midday', () => {
    const clearNoon = mistDensityFor(0.9, 0, 0);
    const foggyNoon = mistDensityFor(0.9, 0, 0.8);
    expect(foggyNoon).toBeGreaterThan(clearNoon);
    expect(foggyNoon).toBeGreaterThan(0.6);
  });

  it('stays within 0..1 across the full sun arc', () => {
    for (let y = -1; y <= 1.0001; y += 0.1) {
      for (const w of [0, 0.5, 1]) {
        const d = mistDensityFor(y, 0.5, w);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('mistTint', () => {
  it('warms toward the sun colour when the sun is low', () => {
    const sun = new Color('#ff9a4d');
    const low = mistTint(new Color(), sun, 0.02, 0);
    const high = mistTint(new Color(), sun, 0.9, 0);
    // low sun pulls the tint redder than a high sun
    expect(low.r).toBeGreaterThan(high.r);
  });

  it('darkens at night', () => {
    const sun = new Color('#ffffff');
    const day = mistTint(new Color(), sun, 0.3, 0);
    const night = mistTint(new Color(), sun, 0.3, 1);
    expect(night.r + night.g + night.b).toBeLessThan(day.r + day.g + day.b);
  });
});
