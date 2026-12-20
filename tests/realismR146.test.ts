import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bazaarProximityFor, gainsForEnvironment, murmurGainFor } from '../src/scene/ambientAudio';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const audio = readFileSync(new URL('../src/scene/ambientAudio.ts', import.meta.url), 'utf8');

describe('R146 — bazaar murmur (shops & market)', () => {
  it('proximity is full inside the bazaar, none far away', () => {
    expect(bazaarProximityFor(0)).toBe(1);
    expect(bazaarProximityFor(25)).toBe(1);
    expect(bazaarProximityFor(220)).toBe(0);
    expect(bazaarProximityFor(500)).toBe(0);
    expect(bazaarProximityFor(120)).toBeGreaterThan(0.2);
    expect(bazaarProximityFor(120)).toBeLessThan(0.8);
  });

  it('far from shops the murmur is exactly silent at every hour', () => {
    for (const h of [0, 6, 9, 12, 18, 21, 23.5]) expect(murmurGainFor(0, h)).toBe(0);
  });

  it('bazaar hours: silent deep night, evening peak, midday dip', () => {
    expect(murmurGainFor(1, 3)).toBe(0);
    expect(murmurGainFor(1, 23.5)).toBe(0);
    expect(murmurGainFor(1, 18)).toBeCloseTo(0.055);
    expect(murmurGainFor(1, 10)).toBeCloseTo(0.055);
    expect(murmurGainFor(1, 13)).toBeLessThan(murmurGainFor(1, 10));
    expect(murmurGainFor(1, 13)).toBeGreaterThan(murmurGainFor(1, 10) * 0.7);
    expect(murmurGainFor(1, 7)).toBeGreaterThan(0);
    expect(murmurGainFor(1, 7)).toBeLessThan(murmurGainFor(1, 10));
    expect(murmurGainFor(1, 22)).toBeLessThan(murmurGainFor(1, 18));
    expect(murmurGainFor(1, 22)).toBeGreaterThan(0);
  });

  it('rain dampens and altitude fades, never boosts', () => {
    const dry = murmurGainFor(1, 18, 0, 0);
    expect(murmurGainFor(1, 18, 1, 0)).toBeCloseTo(dry * 0.55);
    expect(murmurGainFor(1, 18, 0, 1)).toBeCloseTo(dry * 0.15);
    expect(murmurGainFor(1, 18, 1, 1)).toBeLessThan(murmurGainFor(1, 18, 1, 0));
  });

  it('peak stays well under the 0.15 layer cap, smooth in proximity', () => {
    let prev = 0;
    for (let p = 0; p <= 1.0001; p += 0.1) {
      const g = murmurGainFor(p, 18);
      expect(g).toBeGreaterThanOrEqual(prev);
      expect(g - prev).toBeLessThan(0.02);
      expect(g).toBeLessThanOrEqual(0.055);
      prev = g;
    }
  });

  it('existing layer gains are exactly unchanged', () => {
    expect(gainsForEnvironment(0, 1)).toEqual({ wind: 0.06, water: 0.02, town: 0.12, nature: 0.05 });
    expect(gainsForEnvironment(1, 0)).toEqual({ wind: 0.06, water: 0.13, town: 0.03, nature: 0.05 });
  });

  it('hostile inputs clamp, never throw or exceed range', () => {
    for (const v of [NaN, Infinity, -Infinity, -5, 99]) {
      const g = murmurGainFor(v, v, v, v);
      expect(Number.isFinite(g)).toBe(true);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(0.055);
      expect(bazaarProximityFor(v)).toBeGreaterThanOrEqual(0);
    }
    expect(murmurGainFor(NaN, 18)).toBe(0);
    expect(bazaarProximityFor(NaN)).toBe(0);
  });

  it('wired from real places + clock, synth layer only, no ${} leak', () => {
    expect(city).toContain("p.kind !== 'market' && p.kind !== 'shop' && p.kind !== 'restaurant'");
    expect(city).toContain('bazaarProximity: bazaarProximityFor(bazaarDist), localHour: this.localHour');
    expect(audio).toContain("layer('bandpass', 520, 0.6)");
    expect(audio).toContain('murmurGainFor(this.env.bazaarProximity');
    expect(audio).not.toContain('${');
  });
});
