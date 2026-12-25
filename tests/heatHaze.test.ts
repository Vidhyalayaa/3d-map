import { describe, expect, it } from 'vitest';
import { heatHazeIntensityFor } from '../src/scene/heatHaze';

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
