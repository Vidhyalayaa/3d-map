import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { shutterOpenFor, shutterSchedule } from '../src/scene/envRealism';

const env = readFileSync(new URL('../src/scene/envRealism.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const colorMode = readFileSync(new URL('../src/scene/colorMode.ts', import.meta.url), 'utf8');

const seeds = Array.from({ length: 400 }, (_, i) => (i + 0.5) / 400);

describe('R137 — roller shutters by time of day (buildings/streets)', () => {
  it('night: every shutter is shut', () => {
    for (const s of seeds) {
      expect(shutterOpenFor(2, s)).toBe(0);
      expect(shutterOpenFor(23.5, s)).toBe(0);
      expect(shutterOpenFor(5.5, s)).toBe(0);
    }
  });
  it('midday: most shops open, a few stay shut, some half-open', () => {
    const opens = seeds.map((s) => shutterOpenFor(11, s));
    const full = opens.filter((o) => o > 0.8).length;
    const half = opens.filter((o) => o > 0.3 && o <= 0.7).length;
    const shut = opens.filter((o) => o === 0).length;
    expect(full).toBeGreaterThan(seeds.length * 0.6);
    expect(half).toBeGreaterThan(seeds.length * 0.05);
    expect(shut).toBeGreaterThan(0);
    expect(shut).toBeLessThan(seeds.length * 0.2);
    expect(Math.max(...opens)).toBeLessThanOrEqual(0.96);
  });
  it('schedules vary per shop: staggered mornings and evenings', () => {
    const sched = seeds.map(shutterSchedule);
    expect(Math.min(...sched.map((x) => x.openHour))).toBeGreaterThanOrEqual(6.5);
    expect(Math.max(...sched.map((x) => x.openHour))).toBeLessThanOrEqual(9.5);
    expect(Math.min(...sched.map((x) => x.closeHour))).toBeGreaterThanOrEqual(19);
    expect(Math.max(...sched.map((x) => x.closeHour))).toBeLessThanOrEqual(22.5);
    // Not all shops move together at 08:00 or 20:30.
    const at8 = seeds.map((s) => shutterOpenFor(8, s));
    expect(at8.some((o) => o > 0.8)).toBe(true);
    expect(at8.some((o) => o === 0)).toBe(true);
    const at2030 = seeds.map((s) => shutterOpenFor(20.5, s));
    expect(at2030.some((o) => o > 0.8)).toBe(true);
    expect(at2030.some((o) => o === 0)).toBe(true);
  });
  it('partial states while travelling: half-hour ramps, monotonic', () => {
    // A full-open shop passes through partial heights both ways.
    const s = seeds.find((x) => shutterSchedule(x).maxOpen > 0.88
      && !shutterSchedule(x).afternoonDip)!;
    const sc = shutterSchedule(s);
    const midUp = shutterOpenFor(sc.openHour + 0.25, s);
    expect(midUp).toBeGreaterThan(0.2);
    expect(midUp).toBeLessThan(sc.maxOpen - 0.2);
    const midDown = shutterOpenFor(sc.closeHour - 0.25, s);
    expect(midDown).toBeGreaterThan(0.2);
    expect(midDown).toBeLessThan(sc.maxOpen - 0.2);
    let prev = -1;
    for (let h = 6; h <= 11; h += 0.25) {
      const o = shutterOpenFor(h, s);
      expect(o).toBeGreaterThanOrEqual(prev);
      prev = o;
    }
  });
  it('afternoon-dip subset half-closes over the lull, then reopens', () => {
    const s = seeds.find((x) => shutterSchedule(x).afternoonDip
      && shutterSchedule(x).maxOpen > 0.88)!;
    expect(s).toBeDefined();
    expect(shutterOpenFor(14.5, s)).toBeLessThan(shutterOpenFor(12, s) * 0.6);
    expect(shutterOpenFor(17, s)).toBeGreaterThan(0.8);
  });
  it('hostile hour/seed never NaN, always in 0..0.96', () => {
    for (const h of [NaN, Infinity, -Infinity, -3, 25, 48]) {
      for (const s of [NaN, Infinity, -1, 2, 0.5]) {
        const o = shutterOpenFor(h, s);
        expect(Number.isFinite(o)).toBe(true);
        expect(o).toBeGreaterThanOrEqual(0);
        expect(o).toBeLessThanOrEqual(0.96);
      }
    }
    expect(shutterOpenFor(25, 0.5)).toBe(shutterOpenFor(1, 0.5));
  });
  it('deterministic: same seed, same schedule (no flicker between frames)', () => {
    for (const s of seeds.slice(0, 50)) {
      expect(shutterSchedule(s)).toEqual(shutterSchedule(s));
      expect(shutterOpenFor(13.25, s)).toBe(shutterOpenFor(13.25, s));
    }
  });
  it('shader mirrors the schedule; clock uniform wired; cache key bumped', () => {
    expect(env).toContain('float envShutterOpen(float hour, float seed)');
    expect(env).toContain('// ROUND 137 roller shutters by time of day');
    expect(env).toContain('float open137 = envShutterOpen(uShopHour, vEnvSeed);');
    expect(env).toContain('envDetailR137-');
    expect(colorMode).toContain('uShopHour: { value: 12 }');
    expect(city).toContain('visualUniforms.uShopHour.value');
    const start = env.indexOf('// ROUND 137 roller shutters');
    const block = env.slice(start, env.indexOf('envCellAA(vec2(sUv.y * 54.0', start));
    expect(block).not.toContain('${');
    const glsl = env.slice(env.indexOf('float envShutterOpen'), env.indexOf('export function patchEnvDetail'));
    expect(glsl).not.toContain('${');
  });
});
