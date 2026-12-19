import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BREAKER_LINE_M, BREAKER_ZONE_M, breakerApproachCap, breakerLiftFor,
} from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');

describe('R124 — speed-breaker / chowk approach (vehicles/streets)', () => {
  it('no cap outside the approach zone or on through roads', () => {
    expect(breakerApproachCap('car', 'residential', BREAKER_ZONE_M)).toBe(Infinity);
    expect(breakerApproachCap('car', 'residential', 60)).toBe(Infinity);
    expect(breakerApproachCap('car', 'primary', 6)).toBe(Infinity);
    expect(breakerApproachCap('bus', 'secondary', 6)).toBe(Infinity);
    expect(breakerApproachCap('car', 'service', 6)).toBe(Infinity);
  });

  it('eases down to a crawl at the breaker line, never a stop', () => {
    const far = breakerApproachCap('car', 'residential', 14);
    const near = breakerApproachCap('car', 'residential', 9);
    const line = breakerApproachCap('car', 'residential', BREAKER_LINE_M);
    expect(far).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(line);
    expect(line).toBeGreaterThan(1.5);
    expect(line).toBeLessThan(3.5);
    // Inside the line (crossing the junction) the crawl holds.
    expect(breakerApproachCap('car', 'residential', 2)).toBe(line);
    expect(breakerApproachCap('car', 'residential', 0)).toBe(line);
  });

  it('heavier vehicles crawl slower; bicycles keep their pace', () => {
    const at = (k: Parameters<typeof breakerApproachCap>[0]) =>
      breakerApproachCap(k, 'tertiary', BREAKER_LINE_M);
    expect(at('bus')).toBeLessThan(at('car'));
    expect(at('truck')).toBeLessThan(at('tempu'));
    expect(at('moto')).toBeGreaterThan(at('car'));
    expect(at('bicycle')).toBe(Infinity);
  });

  it('cap at zone edge is above residential cruise (no step)', () => {
    // Residential free speed 6.5 m/s; cap just inside the zone must
    // not bite harder than cruise, so braking eases in smoothly.
    expect(breakerApproachCap('car', 'residential', BREAKER_ZONE_M - 0.01))
      .toBeGreaterThan(6.5);
  });

  it('body lifts crossing the breaker line, settles away from it', () => {
    const peak = breakerLiftFor('car', 'residential', BREAKER_LINE_M, 2.4);
    expect(peak).toBeGreaterThan(0.015);
    expect(peak).toBeLessThan(0.06);
    expect(breakerLiftFor('car', 'residential', BREAKER_LINE_M + 4, 2.4))
      .toBeLessThan(peak * 0.05);
    expect(breakerLiftFor('car', 'residential', BREAKER_LINE_M - 4, 2.4))
      .toBeLessThan(peak * 0.05);
    expect(breakerLiftFor('car', 'primary', BREAKER_LINE_M, 9)).toBe(0);
  });

  it('lift scales with speed and is gone at a standstill', () => {
    const slow = breakerLiftFor('tempu', 'tertiary', BREAKER_LINE_M, 1);
    const crawl = breakerLiftFor('tempu', 'tertiary', BREAKER_LINE_M, 3);
    expect(slow).toBeGreaterThan(0);
    expect(slow).toBeLessThan(crawl);
    expect(breakerLiftFor('tempu', 'tertiary', BREAKER_LINE_M, 0)).toBe(0);
  });

  it('hostile input never NaNs and never caps through traffic', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, -99, 99]) {
      const cap = breakerApproachCap('car', 'residential', v);
      expect(cap === Infinity || Number.isFinite(cap)).toBe(true);
      expect(Number.isFinite(breakerLiftFor('car', 'residential', v, v))).toBe(true);
    }
    expect(breakerApproachCap('car', 'residential', Number.NaN)).toBe(Infinity);
  });

  it('wiring: junction ends only, parked excluded, lift on bounce', () => {
    expect(traffic).toContain(
      'if (v.parkState === 0 && this.junctionOther[v.path][v.dir > 0 ? 1 : 0])',
    );
    expect(traffic).toContain(
      'target = Math.min(target, breakerApproachCap(v.kind, p.road.cls, toEnd));',
    );
    expect(traffic).toContain('breakerLiftFor(v.kind, p.road.cls,');
    expect(BREAKER_LINE_M).toBe(6);
    expect(BREAKER_ZONE_M).toBeGreaterThan(BREAKER_LINE_M);
  });
});
