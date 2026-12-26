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

  it('caps the default blur to a subtle few percent of the screen', () => {
    const fastTurn = motionBlurParams(5, 5, 0);
    expect(Math.hypot(fastTurn.x, fastTurn.y)).toBeLessThanOrEqual(0.006 + 1e-6);
    const fastFlight = motionBlurParams(0, 0, 500);
    expect(Math.abs(fastFlight.zoom)).toBeLessThanOrEqual(0.006 + 1e-6);
  });

  it('stays off for slow, steady movement (dead-zone)', () => {
    const slow = motionBlurParams(0.00005, 0, 0);
    expect(slow.amount).toBe(0);
    expect(slow.x).toBe(0);
    expect(slow.y).toBe(0);
  });

  it('is frame-rate independent for the same angular / forward velocity', () => {
    // 1 rad/s look-turn and 10 m/s forward travel, sampled at 60 Hz and 144 Hz.
    const at60 = motionBlurParams(1 / 60, 0, 10 / 60, { dt: 1 / 60 });
    const at144 = motionBlurParams(1 / 144, 0, 10 / 144, { dt: 1 / 144 });
    expect(at60.x).toBeCloseTo(at144.x, 6);
    expect(at60.y).toBeCloseTo(at144.y, 6);
    expect(at60.zoom).toBeCloseTo(at144.zoom, 6);
    expect(at60.amount).toBeCloseTo(at144.amount, 6);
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
