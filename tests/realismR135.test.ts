import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { heatResponseFor, squintForPerson, sweatSheenFor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const human = readFileSync(new URL('../src/scene/humanModel.ts', import.meta.url), 'utf8');

describe('R135 — heat squint/sweat (people)', () => {
  it('genuine midday heat: strong squint and sweat', () => {
    const h = heatResponseFor(0.9, 0, 0.05, 0, 0); // high dry clear sun
    expect(h.squint).toBeGreaterThan(0.9);
    expect(h.sweat).toBeGreaterThan(0.9);
  });
  it('sweat needs high sun; squint starts with bright lower sun', () => {
    const morning = heatResponseFor(0.35, 0, 0, 0, 0);
    expect(morning.squint).toBeGreaterThan(0.3);
    expect(morning.sweat).toBe(0);
  });
  it('eases to zero at night, in cloud shade, wet ground and rain', () => {
    expect(heatResponseFor(0.9, 0, 0, 1, 0)).toEqual({ squint: 0, sweat: 0 });
    expect(heatResponseFor(0.9, 0, 1, 0, 0).squint).toBe(0);
    expect(heatResponseFor(0.9, 1, 0, 0, 0).sweat).toBe(0);
    expect(heatResponseFor(0.9, 0, 0, 0, 1)).toEqual({ squint: 0, sweat: 0 });
    expect(heatResponseFor(-0.2, 0, 0, 0, 0)).toEqual({ squint: 0, sweat: 0 });
  });
  it('squint strongest facing the sun, mild with sun behind, never shut', () => {
    expect(squintForPerson(1, 1, 0.5)).toBeGreaterThan(squintForPerson(1, -1, 0.5) * 2);
    expect(squintForPerson(1, -1, 0.5)).toBeGreaterThan(0);
    for (const h of [0, 0.3, 0.7, 0.99]) expect(squintForPerson(1, 1, h)).toBeLessThanOrEqual(0.85);
    expect(squintForPerson(0, 1, 0.5)).toBe(0);
  });
  it('people vary; sweat sheen is forehead-led and capped, no droplets', () => {
    const vals = [0.1, 0.4, 0.7, 0.95].map((h) => squintForPerson(0.8, 0.8, h).toFixed(3));
    expect(new Set(vals).size).toBeGreaterThan(2);
    expect(sweatSheenFor(1, 0.5, 1)).toBeGreaterThan(sweatSheenFor(1, 0.5, 0));
    expect(sweatSheenFor(1, 0.99, 1)).toBeLessThanOrEqual(0.3);
    expect(sweatSheenFor(0, 0.5, 1)).toBe(0);
  });
  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const h = heatResponseFor(bad, bad, bad, bad, bad);
      expect(Number.isFinite(h.squint)).toBe(true);
      expect(Number.isFinite(h.sweat)).toBe(true);
      expect(squintForPerson(bad, bad, bad)).toBe(0);
      expect(sweatSheenFor(bad, bad, bad)).toBe(0);
    }
  });
  it('shader narrows lids, lowers brows, sheens forehead; cast shares uniform', () => {
    expect(traffic).toContain('// ROUND 135 heat squint (squintForPerson mirror):');
    expect(traffic).toContain('float lidHalf135 = mix(0.011, 0.0045, squint135);');
    expect(traffic).toContain('// ROUND 135 sweat sheen (sweatSheenFor mirror): a');
    expect(traffic).toContain("'-cloth-r86-r109-r125-r131-r135'");
    expect(city).toContain('visualUniforms.uHeatSquint.value = heat135.squint;');
    expect(human).toContain('Math.max(blinkAmount(t, life), squint135 * 0.45)');
  });
  it('no uninterpolated placeholders in the new shader code', () => {
    const start = traffic.indexOf('// ROUND 135 heat squint');
    const block = traffic.slice(start, traffic.indexOf('// ROUND 125 rain soak', start));
    expect(block).not.toContain('${');
  });
});
