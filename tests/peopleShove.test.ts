import { describe, expect, it } from 'vitest';
import { pushAside } from '../src/scene/people';

describe('player shove', () => {
  it('pushes a person away from the player', () => {
    const p = pushAside(0, 0, 0.3, 0, 0.75, 0.1);
    expect(p.hit).toBe(true);
    expect(p.x).toBeGreaterThan(0);
    expect(p.z).toBeCloseTo(0, 6);
  });

  it('ignores people outside the radius', () => {
    expect(pushAside(0, 0, 2, 0, 0.75, 0.1)).toEqual({ x: 0, z: 0, hit: false });
  });

  it('is bounded per frame', () => {
    const p = pushAside(0, 0, 0, 0, 0.75, 0.016);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(2.4 * 0.016 + 1e-9);
  });

  it('is finite for hostile input', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(pushAside(bad, 0, 0, 0, 0.75, 0.016)).toEqual({ x: 0, z: 0, hit: false });
      expect(pushAside(0, 0, 0, 0, 0.75, bad)).toEqual({ x: 0, z: 0, hit: false });
    }
  });

  it('falls back to +x when exactly on the player', () => {
    const p = pushAside(0, 0, 0, 0, 0.75, 0.016);
    expect(p.hit).toBe(true);
    expect(p.x).toBeGreaterThan(0);
    expect(p.z).toBe(0);
  });
});
