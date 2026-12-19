import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { clothSwayFor } from '../src/scene/visualPatches';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const details = readFileSync(new URL('../src/scene/details.ts', import.meta.url), 'utf8');
const serialize = readFileSync(new URL('../src/scene/serialize.ts', import.meta.url), 'utf8');
const realistic = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R120 — laundry cloth flutter (buildings/streets)', () => {
  it('clear-day default wind: subtle hem swing, slow rate', () => {
    const s = clothSwayFor(0.15, 0);
    expect(s.amp).toBeGreaterThan(0.01);
    expect(s.amp).toBeLessThan(0.025);
    expect(s.freq).toBeGreaterThan(1.7);
    expect(s.freq).toBeLessThan(2.6);
    expect(s.lift).toBeCloseTo(s.amp * 0.35, 10);
  });

  it('storm wind swings hems harder and faster, capped', () => {
    const calm = clothSwayFor(0.15, 0);
    const storm = clothSwayFor(1.15, 0);
    expect(storm.amp).toBeGreaterThan(calm.amp * 4);
    expect(storm.amp).toBeLessThan(0.11);
    expect(storm.freq).toBeGreaterThan(calm.freq * 2);
    expect(clothSwayFor(99, 0).amp).toBe(storm.amp);
  });

  it('still air barely stirs; swing grows with wind', () => {
    expect(clothSwayFor(0, 0).amp).toBeLessThanOrEqual(0.012);
    expect(clothSwayFor(0.5, 0).amp).toBeGreaterThan(clothSwayFor(0.15, 0).amp);
    expect(clothSwayFor(0.5, 0).freq).toBeGreaterThan(clothSwayFor(0.15, 0).freq);
  });

  it('wet cloth hangs heavy: soaked swing is under half of dry', () => {
    expect(clothSwayFor(1.15, 1).amp).toBeLessThan(clothSwayFor(1.15, 0).amp * 0.5);
    expect(clothSwayFor(0.5, 0.5).amp).toBeLessThan(clothSwayFor(0.5, 0).amp);
    expect(clothSwayFor(0.5, 1).freq).toBe(clothSwayFor(0.5, 0).freq);
  });

  it('hostile input never NaNs and stays in caps', () => {
    for (const v of [99, -99, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const s = clothSwayFor(v, v);
      for (const n of [s.amp, s.freq, s.lift]) expect(Number.isFinite(n)).toBe(true);
      expect(s.amp).toBeGreaterThanOrEqual(0);
      expect(s.amp).toBeLessThanOrEqual(0.11);
      expect(s.freq).toBeGreaterThanOrEqual(1.7);
      expect(s.freq).toBeLessThanOrEqual(5.7);
    }
    expect(clothSwayFor(Number.NaN, Number.NaN)).toEqual(clothSwayFor(0.15, 0));
  });

  it('GLSL mirrors the pure constants, pins line/top edge, no placeholders', () => {
    const block = vp.slice(vp.indexOf('export function patchClothFlutter'), vp.indexOf('mat.customProgramCacheKey =', vp.indexOf('export function patchClothFlutter')));
    expect(block).toContain('0.012 + 0.075 * pow(clothWind, 1.5)');
    expect(block).toContain('1.0 - 0.55 * clamp(uWet, 0.0, 1.0)');
    expect(block).toContain('1.7 + 3.4 * clothWind');
    expect(block).toContain('clamp((-position.y - 0.02) / 0.36, 0.0, 1.0)');
    expect(block).not.toContain('${');
  });

  it('wiring: clothesline material patched, worker flag re-applied', () => {
    expect(details).toContain('patchClothFlutter(clothMat);');
    expect(vp).toContain('mat.userData.clothFlutter = 1;');
    expect(serialize).toContain('if (d.userData.clothFlutter) patchClothFlutter(m);');
  });

  it('real mode: clotheslines are fabric with flutter, not concrete', () => {
    expect(realistic).toContain("case 'detail-clotheslines':");
    expect(realistic).toContain("patchTextureDetail(c, 'fabric');");
    expect(realistic).toContain('patchClothFlutter(c);');
    expect(realistic).toContain('delete mat.userData.clothFlutterPatched;');
  });
});
