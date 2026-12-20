import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gazeOffsetFor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');

describe('R131 — crowd eyes alive: sclera/iris/pupil/gaze (people)', () => {
  it('gaze offset stays inside the eye almond', () => {
    for (let t = 0; t < 60; t += 0.37) for (const h of [0, 0.31, 0.77, 0.99]) {
      const g = gazeOffsetFor(t, h);
      expect(Math.abs(g.x)).toBeLessThanOrEqual(0.006);
      expect(Math.abs(g.y)).toBeLessThanOrEqual(0.003);
    }
  });
  it('gaze holds a target, then saccades to a new one', () => {
    const a = gazeOffsetFor(5.0, 0.31), b = gazeOffsetFor(5.8, 0.31);
    expect(a.x).toBeCloseTo(b.x, 6); // held still between saccades
    const seen = new Set<string>();
    for (let t = 0; t < 40; t += 1.35) seen.add(gazeOffsetFor(t, 0.31).x.toFixed(4));
    expect(seen.size).toBeGreaterThan(3); // targets actually change
  });
  it('different people look different ways', () => {
    const xs = [0.1, 0.3, 0.5, 0.7, 0.9].map((h) => gazeOffsetFor(10, h).x.toFixed(4));
    expect(new Set(xs).size).toBeGreaterThan(3);
  });
  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const g = gazeOffsetFor(bad, bad);
      expect(Number.isFinite(g.x)).toBe(true);
      expect(Math.abs(g.x)).toBeLessThanOrEqual(0.006);
    }
    expect(Math.abs(gazeOffsetFor(-5, 2.5).x)).toBeLessThanOrEqual(0.006);
  });
  it('shader paints sclera, iris and pupil with the gaze mirror', () => {
    expect(traffic).toContain('// ROUND 131 eyes alive: sclera almond, brown iris');
    expect(traffic).toContain('vec2 gaze = mix(gazeA, gazeB, gk) * vec2(0.006, 0.003);');
    expect(traffic).toContain('vec3 irisCol = mix(vec3(0.10, 0.06, 0.035), vec3(0.23, 0.14, 0.08), fract(vClothHash * 17.77));');
    expect(traffic).toContain("'-cloth-r86-r109-r125-r131-r135'");
  });
  it('blink still closes the eye over iris and pupil', () => {
    expect(traffic).toContain('float iris = (1.0 - smoothstep(0.0055, 0.0085, irisD)) * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint));'); // R135 lid mask
    expect(traffic).toContain('float pupil = (1.0 - smoothstep(0.0022, 0.0042, irisD)) * (1.0 - blink) * mix(1.0, lid135, step(0.001, uHeatSquint));'); // R135 lid mask
  });
  it('catchlight rides on top of the pupil', () => {
    const pupilAt = traffic.indexOf('faceFade * pupil * 0.97');
    const catchAt = traffic.indexOf('faceFade * catch99 * 0.85', pupilAt);
    expect(pupilAt).toBeGreaterThan(0);
    expect(catchAt).toBeGreaterThan(pupilAt);
  });
  it('no uninterpolated placeholders in the new shader code', () => {
    const start = traffic.indexOf('// ROUND 131 eyes alive');
    const block = traffic.slice(start, traffic.indexOf('float lip =', start));
    expect(block).not.toContain('${');
  });
});
