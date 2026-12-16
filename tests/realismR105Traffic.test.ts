import { describe, expect, it } from 'vitest';
import { overtakeOffset, desiredGapFor, followCapSpeed } from '../src/scene/traffic';

describe('R105 Nepali traffic behaviour', () => {
  it('car/tempu overtake much slower leader on wide roads only', () => {
    expect(overtakeOffset('car', 9, 0.4, 1, 1.9, true)).toBeLessThan(-0.5); // R107 oncoming clear required
    expect(overtakeOffset('car', 9, 0.4, 1, 1.9, false)).toBe(0);
    expect(overtakeOffset('tempu', 8, 0.5, 1.2, 1.9, true)).toBeLessThan(0);
    expect(overtakeOffset('car', 5.5, 0.4, 1)).toBe(0); // narrow street: follow
    expect(overtakeOffset('car', 9, 0.9, 1)).toBe(0); // leader near cruise
    expect(overtakeOffset('car', 9, 0.4, 3)).toBe(0); // too far back
  });
  it('bus/truck/moto/bicycle never car-overtake; hostile-safe', () => {
    for (const k of ['bus', 'truck', 'moto', 'bicycle'] as const) {
      expect(overtakeOffset(k, 12, 0.2, 0.5)).toBe(0);
    }
    expect(overtakeOffset('car', NaN, NaN, NaN)).toBe(0);
    expect(overtakeOffset('car', Infinity, 0.4, 1)).toBe(0);
  });
  it('following gap/headway shapes stay sane', () => {
    expect(desiredGapFor(0)).toBeGreaterThan(1.5);
    expect(desiredGapFor(10)).toBeGreaterThan(desiredGapFor(5));
    expect(followCapSpeed(5, 20, 10)).toBe(Infinity);
    expect(followCapSpeed(5, 5, 10)).toBeCloseTo(2.5);
  });
});
