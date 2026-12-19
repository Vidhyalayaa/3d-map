import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { wireSwayFor, wireSpanSeed } from '../src/scene/visualPatches';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const power = readFileSync(new URL('../src/scene/powerDetails.ts', import.meta.url), 'utf8');
const infra = readFileSync(new URL('../src/scene/infrastructure.ts', import.meta.url), 'utf8');
const serialize = readFileSync(new URL('../src/scene/serialize.ts', import.meta.url), 'utf8');
const realistic = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R126 — overhead wire sway (environment/infrastructure)', () => {
  it('clear-day wind barely stirs a span', () => {
    const clear = wireSwayFor(0.15);
    expect(clear.amp).toBeGreaterThan(0);
    expect(clear.amp).toBeLessThan(0.02);
    expect(clear.bow).toBeLessThan(0.001);
  });

  it('storm wind bows and gallops the span, still bounded', () => {
    const breeze = wireSwayFor(0.5);
    const storm = wireSwayFor(1.15);
    expect(storm.amp).toBeGreaterThan(breeze.amp * 2);
    expect(storm.amp).toBeLessThan(0.12);
    expect(storm.bow).toBeGreaterThan(0.03);
    expect(storm.freq).toBeGreaterThan(breeze.freq);
    expect(storm.bounce).toBeLessThan(storm.amp);
  });

  it('hostile wind input falls back to the clear-day default', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(wireSwayFor(bad)).toEqual(wireSwayFor(0.15));
    }
    expect(wireSwayFor(-5).amp).toBe(wireSwayFor(0).amp);
    expect(wireSwayFor(99).amp).toBe(wireSwayFor(1.15).amp);
  });

  it('span seed pins both attach ends and frees mid-span', () => {
    expect(wireSpanSeed(0, 7) % 1).toBe(0);
    expect(wireSpanSeed(1, 7) % 1).toBe(0);
    expect(wireSpanSeed(0.5, 7) % 1).toBeCloseTo(0.99, 10);
    expect(wireSpanSeed(1 / 3, 7) % 1).toBeCloseTo(0.99 * 8 / 9, 10);
    expect(Math.floor(wireSpanSeed(1 / 3, 7))).toBe(7);
  });

  it('span seed is hostile-safe and bucket-clamped', () => {
    for (const bad of [NaN, Infinity, -Infinity, -3, 99]) {
      const s = wireSpanSeed(bad, bad);
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(65);
    }
  });

  it('GLSL mirrors the pure constants and decodes the seed', () => {
    expect(vp).toContain('patchWireSway');
    expect(vp).toContain('0.004 + 0.085 * pow(wireWind, 1.6)');
    expect(vp).toContain('float wireW = fract(aSeed);');
    expect(vp).toContain('attribute float aSeed;');
    expect(vp).not.toContain('${wire');
  });

  it('both wire meshes bake seeds and take the patch', () => {
    expect(power).toContain('patchWireSway(wireMat)');
    expect(power).toContain('wires.build(true)');
    expect(power).toContain('wireSpanSeed(i / 3, phaseBucket)');
    expect(infra).toContain('patchWireSway(infraMat)');
    expect(infra).toContain('mb.build(true)');
    expect(infra).toContain('wireSpanSeed(prevT, phaseBucket)');
  });

  it('serialised and real-mode wires re-apply the sway', () => {
    expect(serialize).toContain('if (d.userData.wireSway) patchWireSway(m);');
    expect(realistic).toContain("case 'detail-power-wires':");
    expect(realistic).toContain("case 'infrastructure':");
    expect(realistic).toContain('delete mat.userData.wireSwayPatched;');
  });
});
