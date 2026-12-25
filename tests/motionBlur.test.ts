import { describe, expect, it } from 'vitest';
import { motionBlurParams } from '../src/scene/motionBlur';

describe('motionBlurParams (item 11 camera-velocity blur)', () => {
  it('is off when the camera is still', () => {
    const p = motionBlurParams(0, 0, 0);
    expect(p.amount).toBe(0);
    expect(p.x).toBe(0);
    expect(p.y).toBe(0);
    expect(p.zoom).toBe(0);
  });

  it('blurs horizontally (opposite the turn) when yawing', () => {
    const p = motionBlurParams(0.05, 0, 0); // look-rotation to the right
    expect(p.amount).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(0); // world smears left
    expect(Math.abs(p.y)).toBeLessThan(1e-9);
  });

  it('zoom-blurs when flying forward', () => {
    const p = motionBlurParams(0, 0, 40); // 40 m this frame forward
    expect(p.zoom).toBeGreaterThan(0);
    expect(p.amount).toBeGreaterThan(0);
  });

  it('clamps the blur vector so it never smears to mush', () => {
    const p = motionBlurParams(10, 10, 0, { maxBlur: 0.018 });
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(0.018 + 1e-6);
  });

  it('is always off under prefers-reduced-motion', () => {
    const p = motionBlurParams(0.2, 0.2, 100, { reducedMotion: true });
    expect(p.amount).toBe(0);
    expect(p.x).toBe(0);
    expect(p.zoom).toBe(0);
  });

  it('amount stays within 0..1', () => {
    for (const r of [0, 0.001, 0.01, 0.1, 1]) {
      for (const f of [0, 5, 50, 500]) {
        const p = motionBlurParams(r, r, f);
        expect(p.amount).toBeGreaterThanOrEqual(0);
        expect(p.amount).toBeLessThanOrEqual(1);
      }
    }
  });
});
