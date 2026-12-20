import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { milkyWayAmount, MILKY_WAY_GLSL } from '../src/scene/envSystems';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const real = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R140 — faint Milky Way (sky, light & weather)', () => {
  it('day and twilight never show it', () => {
    expect(milkyWayAmount(0, 0, 0, 0)).toBe(0);
    expect(milkyWayAmount(0.4, 0, 0, 0)).toBe(0);
    expect(milkyWayAmount(0.55, 0, 0, 0)).toBe(0);
  });

  it('clear deep moonless night is full strength', () => {
    expect(milkyWayAmount(1, 0, 0, 0)).toBe(1);
    expect(milkyWayAmount(0.95, 0, 0, 1)).toBe(1);
  });

  it('overcast erases it, thin cloud only dims it', () => {
    expect(milkyWayAmount(1, 0.6, 0, 0)).toBe(0);
    expect(milkyWayAmount(1, 1, 0, 0)).toBe(0);
    const thin = milkyWayAmount(1, 0.2, 0, 0);
    expect(thin).toBeGreaterThan(0);
    expect(thin).toBeLessThan(1);
  });

  it('an up full moon washes it out; a set moon does not', () => {
    expect(milkyWayAmount(1, 0, 1, 1)).toBeCloseTo(0.08);
    expect(milkyWayAmount(1, 0, 1, 0)).toBe(1);
    expect(milkyWayAmount(1, 0, 0.5, 1)).toBeGreaterThan(milkyWayAmount(1, 0, 1, 1));
    expect(milkyWayAmount(1, 0, 0.5, 1)).toBeLessThan(1);
  });

  it('rises monotonically as night deepens', () => {
    let prev = -1;
    for (let night = 0; night <= 1.001; night += 0.1) {
      const a = milkyWayAmount(night, 0.1, 0.2, 1);
      expect(a).toBeGreaterThanOrEqual(prev);
      prev = a;
    }
  });

  it('hostile inputs stay in 0..1', () => {
    for (const [n, c, m, u] of [[NaN, 0, 0, 0], [1, NaN, NaN, NaN], [-5, 9, 9, 9], [Infinity, -Infinity, 2, 2], [undefined, null, null, undefined]] as any[]) {
      const a = milkyWayAmount(n, c, m, u);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('GLSL band has core, glow, dust lane, micro-stars, horizon fade', () => {
    expect(MILKY_WAY_GLSL).toContain('r140MilkyWay');
    expect(MILKY_WAY_GLSL).toContain('exp(-pow(dist / 0.15, 2.0))');
    expect(MILKY_WAY_GLSL).toContain('lane');
    expect(MILKY_WAY_GLSL).toContain('micro');
    expect(MILKY_WAY_GLSL).toContain('smoothstep(0.02, 0.32, d.y)');
    expect(MILKY_WAY_GLSL).not.toContain('${');
  });

  it('both skies apply it from the shared amount', () => {
    for (const src of [city, real]) {
      expect(src).toContain('MILKY_WAY_GLSL');
      expect(src).toContain('uMilky');
    }
    expect(city).toContain('r140MilkyWay(d, uMilky)');
    expect(city).toContain('milkyWayAmount(this.night, this.cloud, this.moonIllum');
    expect(real).toContain('r140MilkyWay(direction, uMilky)');
    expect(real).toContain('realUniforms.uMilky.value > 0.001');
  });
});
