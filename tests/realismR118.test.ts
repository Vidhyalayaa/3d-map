import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { exertionStep, breathFor, breathOffset, sprintFov, WALK } from '../src/scene/motion';

const explore = readFileSync(new URL('../src/scene/explore.ts', import.meta.url), 'utf8');
const run = (from: number, speed: number, seconds: number) => {
  let e = from;
  for (let t = 0; t < seconds; t += 1 / 60) e = exertionStep(e, speed, 1 / 60);
  return e;
};

describe('R118 — exertion feel: sprint breath, recovery, sprint lens', () => {
  it('walking pace never loads exertion', () => {
    expect(run(0, WALK.speed, 60)).toBe(0);
    expect(run(0, 2.2, 60)).toBe(0);
  });

  it('sprinting builds exertion gradually, not instantly', () => {
    expect(run(0, 5, 1)).toBeLessThan(0.15);
    expect(run(0, 5, 15)).toBeGreaterThan(0.6);
    expect(run(0, 5, 60)).toBeGreaterThan(0.95);
  });

  it('recovery after a sprint is gradual and settles to exact zero', () => {
    const tired = run(0, 5, 30);
    expect(run(tired, 0, 2)).toBeGreaterThan(tired * 0.8); // still breathing hard
    expect(run(tired, 0, 120)).toBe(0);
    expect(run(tired, WALK.speed, 30)).toBeLessThan(tired); // walking recovers too
  });

  it('breathing quickens and deepens with exertion', () => {
    expect(breathFor(0)).toEqual({ rate: 1.55, depth: 0.006 });
    expect(breathFor(1).rate).toBeGreaterThan(3.4);
    expect(breathFor(1).depth).toBeCloseTo(0.02, 6);
    expect(breathFor(0.5).rate).toBeGreaterThan(breathFor(0).rate);
    expect(breathFor(0.5).depth).toBeLessThan(breathFor(1).depth);
  });

  it('breath offset is zero at rest, centimetre-scale when tired', () => {
    expect(breathOffset(Math.PI / 2, 0, 0)).toBe(0);
    expect(breathOffset(Math.PI / 2, 1, 0)).toBeCloseTo(0.014, 6);
    expect(breathOffset(Math.PI / 2, 1, 1)).toBeLessThan(breathOffset(Math.PI / 2, 1, 0));
    expect(breathOffset(-Math.PI / 2, 1, 0)).toBeLessThan(0);
  });

  it('sprint lens: unchanged walking, widens smoothly to +4.5 at run', () => {
    expect(sprintFov(62, 0)).toBe(62);
    expect(sprintFov(62, WALK.speed)).toBe(62);
    expect(sprintFov(62, 5)).toBeCloseTo(66.5, 6);
    const mid = sprintFov(62, 3.7);
    expect(mid).toBeGreaterThan(62);
    expect(mid).toBeLessThan(66.5);
  });

  it('hostile input never NaNs or escapes caps', () => {
    for (const v of [99, -99, Number.NaN, Number.POSITIVE_INFINITY]) {
      const e = exertionStep(v, v, v);
      expect(Number.isFinite(e)).toBe(true);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
      expect(Number.isFinite(breathFor(v).rate)).toBe(true);
      expect(Number.isFinite(breathOffset(v, v, v))).toBe(true);
      expect(sprintFov(62, v)).toBeLessThanOrEqual(66.5);
    }
    expect(sprintFov(Number.NaN, 5)).toBeCloseTo(66.5, 6);
  });

  it('wiring: explore feeds real pace, reduced-motion and zoom honoured', () => {
    expect(explore).toContain('this.exertion=exertionStep(this.exertion');
    expect(explore).toContain('this.breathPhase+=breathFor(this.exertion).rate*seconds');
    expect(explore).toContain('const breathRise=this.reducedMotion||this.seatedAt?0:breathOffset(');
    expect(explore).toContain('const sprintWiden=this.reducedMotion?0:sprintFov(this.baseFov,speedNow)-this.baseFov');
    expect(explore).toContain('this.fovTarget>=this.baseFov-.01?this.fovTarget+sprintWiden:this.fovTarget');
  });
});
