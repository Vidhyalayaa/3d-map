import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  crossingPaceFor, crossingGlanceFor,
  CROSSING_BASE_PACE, CROSSING_HURRY_FAR_M, CROSSING_HURRY_NEAR_M,
} from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');

describe('R142 — crossing hurry (traffic & behaviour)', () => {
  it('clear road crosses at exactly the old pace', () => {
    expect(CROSSING_BASE_PACE).toBe(1.25);
    expect(crossingPaceFor(Infinity, 0.5)).toBe(1.25);
    expect(crossingPaceFor(CROSSING_HURRY_FAR_M, 0.5)).toBe(1.25);
    expect(crossingPaceFor(60, 0)).toBe(1.25);
    expect(crossingPaceFor(60, 1)).toBe(1.25);
  });

  it('traffic bearing down quickens the pace, brisk never a run', () => {
    const mid = crossingPaceFor(15, 0.5);
    expect(mid).toBeGreaterThan(1.25);
    expect(mid).toBeLessThan(1.72 + 0.33 * 0.5);
    expect(crossingPaceFor(CROSSING_HURRY_NEAR_M, 0.5)).toBeCloseTo(1.72 + 0.33 * 0.5);
    expect(crossingPaceFor(0, 1)).toBeCloseTo(2.05);
    expect(crossingPaceFor(0, 1)).toBeLessThan(2.2);
  });

  it('pace rises monotonically as the vehicle closes', () => {
    let prev = 0;
    for (const d of [24, 20, 16, 12, 9, 6, 3, 0]) {
      const pace = crossingPaceFor(d, 0.5);
      expect(pace).toBeGreaterThanOrEqual(prev);
      prev = pace;
    }
  });

  it('per-person cap spreads by seed, bounded', () => {
    expect(crossingPaceFor(0, 0)).toBeCloseTo(1.72);
    expect(crossingPaceFor(0, 1)).toBeCloseTo(2.05);
    expect(crossingPaceFor(0, 0)).toBeLessThan(crossingPaceFor(0, 1));
  });

  it('glance only while hurrying, capped at a natural turn', () => {
    expect(crossingGlanceFor(1.25)).toBe(0);
    expect(crossingGlanceFor(1.4)).toBe(0);
    expect(crossingGlanceFor(1.72)).toBeGreaterThan(0);
    expect(crossingGlanceFor(2.05)).toBeCloseTo(0.55);
    expect(crossingGlanceFor(9)).toBe(0.55);
  });

  it('hostile inputs stay finite and calm', () => {
    for (const [d, seed] of [[NaN, NaN], [Infinity, 9], [-5, -5]] as any[]) {
      const pace = crossingPaceFor(d, seed);
      expect(Number.isFinite(pace)).toBe(true);
      expect(pace).toBeGreaterThanOrEqual(1.25);
      expect(pace).toBeLessThanOrEqual(2.05);
    }
    expect(crossingPaceFor(NaN as any, NaN as any)).toBe(1.25);
    expect(crossingGlanceFor(NaN as any)).toBe(0);
  });

  it('wiring: crossing branch eases pace, packing glances', () => {
    expect(traffic).toContain('crossingPaceFor(\n          this.nearestApproachingDist(w.path, w.dir), w.threshold)');
    expect(traffic).toContain('w.crossPace * dt');
    expect(traffic).toContain('target = w.crossPace;');
    expect(traffic).toContain('crossingGlanceFor(w.crossPace ?? CROSSING_BASE_PACE)');
    expect(traffic).toContain('private nearestApproachingDist');
  });

  it('kerb-wait look-both-ways and vehicle yield stay untouched', () => {
    expect(traffic).toContain('w.cross === 1 ? (w.crossT > 0.35 ? 0.55 : -0.55)');
    expect(traffic).toContain('this.trafficApproaching(w.path, w.dir, 16)');
    expect(traffic).not.toContain('1.25 * dt');
  });
});
