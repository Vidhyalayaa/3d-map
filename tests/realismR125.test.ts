import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { rainHunchFor, wetClothFactor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const people = readFileSync(new URL('../src/scene/people.ts', import.meta.url), 'utf8');

describe('R125 — rain-soaked walkers: hunch + wet cloth (people/weather)', () => {
  it('dry weather and drizzle keep everybody upright', () => {
    expect(rainHunchFor(0, 1, 1)).toBe(0);
    expect(rainHunchFor(0.05, 2, 1)).toBe(0);
    expect(rainHunchFor(0.08, 3, 0)).toBe(0);
  });

  it('hunch grows with rain and saturates, never past a natural lean', () => {
    const light = rainHunchFor(0.25, 1, 1);
    const heavy = rainHunchFor(0.6, 1, 1);
    const storm = rainHunchFor(1, 1, 1);
    expect(light).toBeGreaterThan(0);
    expect(heavy).toBeGreaterThan(light);
    expect(storm).toBeGreaterThanOrEqual(heavy);
    expect(storm).toBeLessThan(0.14);
  });

  it('walking hunches more than standing in the same rain', () => {
    expect(rainHunchFor(0.8, 4, 1)).toBeGreaterThan(rainHunchFor(0.8, 4, 0));
    expect(rainHunchFor(0.8, 4, 0)).toBeGreaterThan(0);
  });

  it('per-person variation: not everybody hunches identically', () => {
    const vals = [0, 1, 2, 3, 4, 5].map((seed) => rainHunchFor(0.9, seed, 1));
    expect(Math.max(...vals)).toBeGreaterThan(Math.min(...vals) * 1.15);
    for (const v of vals) expect(v).toBeGreaterThan(0.03);
  });

  it('hostile inputs stay safe and finite', () => {
    for (const bad of [NaN, Infinity, -Infinity, -5, 99]) {
      expect(Number.isFinite(rainHunchFor(bad, NaN, NaN))).toBe(true);
      expect(Number.isFinite(wetClothFactor(bad, NaN))).toBe(true);
    }
    expect(rainHunchFor(NaN, 1, 1)).toBe(0);
    expect(wetClothFactor(NaN, 1.4)).toBe(1);
  });

  it('wet cloth darkens top-down: shoulders darkest, hems nearer dry', () => {
    expect(wetClothFactor(0, 1.45)).toBe(1);
    const shoulder = wetClothFactor(1, 1.45);
    const waist = wetClothFactor(1, 0.9);
    const hem = wetClothFactor(1, 0.1);
    expect(shoulder).toBeLessThan(waist);
    expect(waist).toBeLessThan(hem);
    expect(shoulder).toBeGreaterThan(0.55);
    expect(hem).toBeLessThan(0.9);
  });

  it('soak deepens with wetness at every height', () => {
    for (const y of [0.1, 0.9, 1.45]) {
      expect(wetClothFactor(0.5, y)).toBeLessThan(wetClothFactor(0.1, y));
      expect(wetClothFactor(1, y)).toBeLessThan(wetClothFactor(0.5, y));
    }
  });

  it('wiring: walker pitch, cast pitch and soak shader all present', () => {
    expect(traffic).toContain('rainHunchFor(this.dialogueWeather.rain, w.phase, gait)');
    expect(traffic).toContain('shader.uniforms.uWet = visualUniforms.uWet; // ROUND 125');
    expect(traffic).toContain('uniform float uWet;');
    expect(traffic).toContain('ROUND 125 rain soak');
    expect(traffic).not.toContain('${uWet}');
    expect(people).toContain('rainHunchFor(this.dialogueWeather.rain, person.seed, 0)');
    expect(people).toContain('rainHunchFor(this.dialogueWeather.rain, person.seed, 1)');
  });
});
