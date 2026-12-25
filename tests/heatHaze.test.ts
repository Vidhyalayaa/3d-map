import { describe, expect, it } from 'vitest';
import { heatHazeHorizonUv, heatHazeIntensityFor } from '../src/scene/heatHaze';

describe('heatHazeHorizonUv (item 9 boundary layer)', () => {
  it('puts the horizon at mid-screen when the camera looks level', () => {
    expect(heatHazeHorizonUv(0, Math.PI / 3)).toBeCloseTo(0.5, 6);
  });

  it('moves the horizon up when looking down and down when looking up', () => {
    const fov = (65 * Math.PI) / 180;
    expect(heatHazeHorizonUv(-0.06, fov)).toBeGreaterThan(0.5);
    expect(heatHazeHorizonUv(0.2, fov)).toBeLessThan(0.5);
  });

  it('stays finite and bounded for extreme pitches and tiny fovs', () => {
    for (const pitch of [-Math.PI / 2, -1, 0, 1, Math.PI / 2]) {
      for (const fov of [0.001, 0.5, Math.PI * 0.9]) {
        const v = heatHazeHorizonUv(pitch, fov);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(-0.25);
        expect(v).toBeLessThanOrEqual(1.25);
      }
    }
  });
});

describe('heatHazeIntensityFor (item 9)', () => {
  it('is zero with a low sun (no midday heat)', () => {
    expect(heatHazeIntensityFor(0.1, 0)).toBe(0);
    expect(heatHazeIntensityFor(0.35, 0)).toBe(0);
  });

  it('ramps up as the sun climbs, strongest near the zenith', () => {
    const mid = heatHazeIntensityFor(0.6, 0);
    const high = heatHazeIntensityFor(0.9, 0);
    expect(high).toBeGreaterThan(mid);
    expect(high).toBeGreaterThan(0.8);
    expect(mid).toBeGreaterThan(0);
  });

  it('is killed by night and by rain', () => {
    expect(heatHazeIntensityFor(0.9, 1)).toBe(0);
    expect(heatHazeIntensityFor(0.9, 0, 1)).toBe(0);
    expect(heatHazeIntensityFor(0.9, 0, 0.5)).toBeLessThan(heatHazeIntensityFor(0.9, 0, 0));
  });

  it('stays within 0..1', () => {
    for (let y = 0; y <= 1.0001; y += 0.1) {
      const v = heatHazeIntensityFor(y, 0.2, 0.1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
