import { describe, expect, it } from 'vitest';
import { labelAllowed, labelPolicy } from '../src/scene/labelVisibility';

describe('nearby place labels', () => {
  it('uses a small local range and label budget while walking', () => {
    expect(labelPolicy('walk')).toEqual({ poiRadius: 90, roadRadius: 120, maxLabels: 6 });
    expect(labelAllowed('poi', 90, 'walk')).toBe(true);
    expect(labelAllowed('poi', 90.01, 'walk')).toBe(false);
    expect(labelAllowed('road', 120, 'walk')).toBe(true);
    expect(labelAllowed('road', 120.01, 'walk')).toBe(false);
    expect(labelAllowed('poi', 500, 'walk')).toBe(false);
  });

  it('keeps road rides local while allowing additional flight context', () => {
    for (const mode of ['tuktuk', 'bike', 'race']) {
      expect(labelPolicy(mode)).toEqual({ poiRadius: 150, roadRadius: 180, maxLabels: 8 });
      expect(labelAllowed('poi', 151, mode)).toBe(false);
      expect(labelAllowed('road', 180, mode)).toBe(true);
    }
    for (const mode of ['helicopter', 'fly', 'jet']) {
      expect(labelPolicy(mode)).toEqual({ poiRadius: 300, roadRadius: 350, maxLabels: 10 });
      expect(labelAllowed('poi', 301, mode)).toBe(false);
      expect(labelAllowed('road', 351, mode)).toBe(false);
    }
  });

  it('retains broader overview context and explicitly pinned destinations', () => {
    expect(labelPolicy('map')).toEqual({ poiRadius: 900, roadRadius: 500, maxLabels: 24 });
    expect(labelAllowed('poi', 900, 'map')).toBe(true);
    expect(labelAllowed('poi', 901, 'map')).toBe(false);
    for (const mode of ['walk', 'tuktuk', 'bike', 'helicopter', 'map']) {
      expect(labelAllowed('destination', 20_000, mode)).toBe(true);
    }
  });

  it('rejects malformed distances rather than displaying invalid labels', () => {
    for (const kind of ['poi', 'road', 'destination'] as const) {
      for (const distance of [NaN, Infinity, -Infinity, -1]) {
        expect(labelAllowed(kind, distance, 'walk')).toBe(false);
      }
      expect(labelAllowed(kind, 0, 'walk')).toBe(true);
    }
  });
});
