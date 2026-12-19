import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { walkLean, leanStep, WALK } from '../src/scene/motion';

const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');

describe('R117 — body lean: acceleration, turn bank, uphill pitch-in', () => {
  it('standing still on flat ground: perfectly upright', () => {
    expect(walkLean(0, 0, 0, 0)).toEqual({ pitch: 0, roll: 0 });
  });

  it('accelerating forward leans forward, braking leans back', () => {
    expect(walkLean(3, 0, WALK.speed, 0).pitch).toBeLessThan(-0.05);
    expect(walkLean(-3, 0, WALK.speed, 0).pitch).toBeGreaterThan(0.05);
  });

  it('steady run carries a small forward lean, walking pace does not', () => {
    expect(walkLean(0, 0, WALK.speed, 0).pitch).toBe(0);
    const run = walkLean(0, 0, WALK.runSpeed, 0).pitch;
    expect(run).toBeLessThan(-0.015);
    expect(run).toBeGreaterThan(-0.05);
  });

  it('uphill pitches in, downhill eases back, only while moving', () => {
    expect(walkLean(0, 0, WALK.speed, 0.25).pitch).toBeLessThan(-0.02);
    expect(walkLean(0, 0, WALK.speed, -0.25).pitch).toBeGreaterThan(0.02);
    expect(walkLean(0, 0, 0, 0.25).pitch).toBe(0);
  });

  it('lateral push banks the body toward the push side', () => {
    expect(walkLean(0, 3, WALK.speed, 0).roll).toBeLessThan(-0.05); // push right, lean right
    expect(walkLean(0, -3, WALK.speed, 0).roll).toBeGreaterThan(0.05);
  });

  it('caps hold under hostile input, never NaN', () => {
    for (const v of [99, -99, Number.NaN, Number.POSITIVE_INFINITY]) {
      const l = walkLean(v, v, v, v);
      expect(Number.isFinite(l.pitch)).toBe(true);
      expect(Number.isFinite(l.roll)).toBe(true);
      expect(l.pitch).toBeGreaterThanOrEqual(-0.11);
      expect(l.pitch).toBeLessThanOrEqual(0.08);
      expect(Math.abs(l.roll)).toBeLessThanOrEqual(0.09);
    }
  });

  it('leanStep eases without overshoot and settles to exact zero', () => {
    const target = walkLean(3, 2, WALK.speed, 0.1);
    let s = { pitch: 0, roll: 0 };
    const first = leanStep(s, target, 1 / 60);
    expect(Math.abs(first.pitch)).toBeLessThan(Math.abs(target.pitch));
    for (let i = 0; i < 300; i++) s = leanStep(s, target, 1 / 60);
    expect(s.pitch).toBeCloseTo(target.pitch, 3);
    for (let i = 0; i < 300; i++) s = leanStep(s, { pitch: 0, roll: 0 }, 1 / 60);
    expect(s).toEqual({ pitch: 0, roll: 0 });
    expect(leanStep({ pitch: Number.NaN, roll: Number.NaN }, target, Number.NaN).pitch).toBe(0);
  });

  it('wiring: explore derives lean from real velocity, reduced-motion off', () => {
    expect(explore).toContain('walkLean(ax*fx+az*fz,ax*rx+az*rz,speedNow,grade)');
    expect(explore).toContain('this.reducedMotion||this.seatedAt||this.jumpY>0?{pitch:0,roll:0}');
    expect(explore).toContain('this.walker.rotation.x=this.leanState.pitch');
    expect(explore).toContain('this.camera.rotateZ(this.leanState.roll*0.35)');
  });
});
