import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FISH_RISE_GLSL, fishRiseAmount } from '../src/scene/envSystems';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const real = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R147 — fish rises (river, bridge & barrage)', () => {
  it('calm dry still water gets full rises', () => {
    expect(fishRiseAmount(0, 0)).toBe(1);
  });

  it('flowing water gets none (current erases rings)', () => {
    expect(fishRiseAmount(0, 1)).toBe(0);
    expect(fishRiseAmount(0, 0.5)).toBeCloseTo(0.25);
    expect(fishRiseAmount(0, 0.2)).toBeGreaterThan(fishRiseAmount(0, 0.6));
  });

  it('rain-soaked state suppresses, dry unchanged', () => {
    expect(fishRiseAmount(0.55, 0)).toBe(0);
    expect(fishRiseAmount(1, 0)).toBe(0);
    expect(fishRiseAmount(0.08, 0)).toBe(1);
    expect(fishRiseAmount(0.3, 0)).toBeGreaterThan(0);
    expect(fishRiseAmount(0.3, 0)).toBeLessThan(1);
  });

  it('amount falls smoothly with wetness, never snaps', () => {
    let prev = fishRiseAmount(0, 0);
    for (let w = 0; w <= 1.0001; w += 0.05) {
      const a = fishRiseAmount(w, 0);
      expect(a).toBeLessThanOrEqual(prev);
      expect(prev - a).toBeLessThan(0.25);
      prev = a;
    }
  });

  it('hostile inputs clamp, never throw or exceed range', () => {
    for (const v of [NaN, Infinity, -Infinity, -5, 99]) {
      const a = fishRiseAmount(v, v);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
    expect(fishRiseAmount(NaN, NaN)).toBe(1); // reads as dry still
  });

  it('GLSL ring is sparse, cyclic and self-fading', () => {
    expect(FISH_RISE_GLSL).toContain('r147FishRise');
    expect(FISH_RISE_GLSL).toContain('if (h > 0.2) return 0.0;'); // ~1 in 5 cells
    expect(FISH_RISE_GLSL).toContain('float radius = 0.1 + age * 1.05;');
    expect(FISH_RISE_GLSL).toContain('(1.0 - age) * (1.0 - age)');
    expect(FISH_RISE_GLSL).not.toContain('${');
  });

  it('both water shaders apply rises with the same gate', () => {
    for (const src of [vp, real]) {
      expect(src).toContain('FISH_RISE_GLSL');
      expect(src).toContain('r147FishRise(');
      expect(src).toContain('stillK * stillK * (1.0 - smoothstep(0.08, 0.55, uWet))');
    }
    expect(vp).toContain('waterGlintR147');
    expect(real).toContain('real-waterR147');
  });

  it('zero new geometry: fragment term only', () => {
    expect(FISH_RISE_GLSL).not.toMatch(/Mesh|BufferGeometry|InstancedMesh/);
    expect(vp + real).not.toMatch(/rise147[\s\S]{0,120}new THREE\.Mesh/);
  });
});
