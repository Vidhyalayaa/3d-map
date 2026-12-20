import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { waterTurbidityFor, WATER_TURBIDITY_GLSL } from '../src/scene/envSystems';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const real = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R139 — monsoon turbidity (water & river)', () => {
  it('dry ground is exactly clear, whatever the flow', () => {
    expect(waterTurbidityFor(0, 1)).toBe(0);
    expect(waterTurbidityFor(0.1, 1)).toBe(0);
    expect(waterTurbidityFor(0, 0)).toBe(0);
  });

  it('soaked flowing water runs fully muddy', () => {
    expect(waterTurbidityFor(1, 1)).toBe(1);
    expect(waterTurbidityFor(0.85, 1)).toBe(1);
  });

  it('still ponds only murk slightly from bank runoff', () => {
    expect(waterTurbidityFor(1, 0)).toBeCloseTo(0.25);
    expect(waterTurbidityFor(1, 0)).toBeLessThan(waterTurbidityFor(1, 0.5));
    expect(waterTurbidityFor(1, 0.5)).toBeLessThan(waterTurbidityFor(1, 1));
  });

  it('rises monotonically with wetness (lags the shower, settles after)', () => {
    let prev = -1;
    for (let wet = 0; wet <= 1.001; wet += 0.1) {
      const t = waterTurbidityFor(wet, 0.8);
      expect(t).toBeGreaterThanOrEqual(prev);
      prev = t;
    }
  });

  it('hostile inputs stay in 0..1', () => {
    for (const [w, f] of [[NaN, 1], [1, NaN], [-5, 9], [Infinity, Infinity], [undefined, null]] as any[]) {
      const t = waterTurbidityFor(w, f);
      expect(Number.isFinite(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1);
    }
  });

  it('GLSL mirror carries the same smoothstep band and flow floor', () => {
    expect(WATER_TURBIDITY_GLSL).toContain('r139Turbidity');
    expect(WATER_TURBIDITY_GLSL).toContain('smoothstep(0.15, 0.85');
    expect(WATER_TURBIDITY_GLSL).toContain('0.25 + 0.75');
    expect(WATER_TURBIDITY_GLSL).not.toContain('${');
  });

  it('both water shaders apply turbidity from uWet and real flow', () => {
    for (const src of [vp, real]) {
      expect(src).toContain('WATER_TURBIDITY_GLSL');
      expect(src).toContain('r139Turbidity(uWet,');
      expect(src).toContain('clamp(length(vFlow) / 1.4, 0.0, 1.0)');
      expect(src).toContain('turb139');
      expect(src).toContain('silt-stained foam');
    }
    expect(vp).toContain('waterGlintR139');
    expect(real).toContain('real-waterR139');
  });

  it('no uninterpolated template fragments in the R139 shader code', () => {
    for (const src of [vp, real]) {
      const i = src.indexOf('ROUND 139 monsoon turbidity');
      expect(i).toBeGreaterThan(0);
      const block = src.slice(i, src.indexOf('${flow ? `', i));
      // The only interpolation allowed is the flow ternary that
      // bakes the flow expression in at patch time.
      const stripped = block.replace(/\$\{flow \? '[^']*' : '[^']*'\}/g, '');
      expect(stripped).not.toContain('${');
    }
  });
});
