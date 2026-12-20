import { describe, expect, it } from 'vitest';
import { quadsGeometry, runwayDesignator, runwayMarkingLayout } from '../src/scene/runwayMarkings';

describe('runway markings', () => {
  it('designators follow the heading, 01..36, reciprocal 180° apart', () => {
    expect(runwayDesignator(348)).toBe('35');
    expect(runwayDesignator(168)).toBe('17');
    expect(runwayDesignator(4)).toBe('36');
    expect(runwayDesignator(92)).toBe('09');
    expect(runwayDesignator(NaN)).toBe('36');
    expect(runwayMarkingLayout(889, 30, 347.9).designators).toEqual(['35', '17']);
  });

  it('Mahendranagar strip: everything stays on the runway, paint is one mesh, rubber sits in the touchdown zones', () => {
    const L = 889, W = 30, { paint, rubber } = runwayMarkingLayout(L, W, 347.9);
    expect(paint.length).toBeGreaterThan(40);
    for (const q of [...paint, ...rubber]) {
      expect(Math.abs(q.x) + q.w / 2).toBeLessThanOrEqual(W / 2);
      expect(Math.abs(q.z) + q.l / 2).toBeLessThanOrEqual(L / 2);
      expect(q.w).toBeGreaterThan(0); expect(q.l).toBeGreaterThan(0);
    }
    expect(rubber.length).toBe(52);
    for (const q of rubber) {
      const fromEnd = L / 2 - Math.abs(q.z);
      expect(fromEnd).toBeGreaterThan(40);
      expect(fromEnd).toBeLessThan(380);
    }
    const g = quadsGeometry(paint, 0.02);
    expect(g.getIndex()!.count).toBe(paint.length * 6);
    // Faces point up.
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBe(1);
  });

  it('is symmetric end to end, deterministic, and degrades for short or bad strips', () => {
    const a = runwayMarkingLayout(889, 30, 348), b = runwayMarkingLayout(889, 30, 348);
    expect(a).toEqual(b);
    const plusEnd = a.paint.filter((q) => q.z > 0).length, minusEnd = a.paint.filter((q) => q.z < 0).length;
    expect(Math.abs(plusEnd - minusEnd)).toBeLessThanOrEqual(6); // digits differ (35 vs 17)
    const short = runwayMarkingLayout(250, 18, 0);
    expect(short.rubber).toHaveLength(0);
    expect(short.paint.length).toBeGreaterThan(2);
    expect(runwayMarkingLayout(NaN, NaN, NaN).paint).toHaveLength(0);
  });
});
