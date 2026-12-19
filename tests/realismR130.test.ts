import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { umbrellaShareFor, umbrellaUpFor, walkerGeometry, walkerGeometryFar } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const tris = (g: ReturnType<typeof walkerGeometry>) => g.getAttribute('position').count / 3;

describe('R130 — walker umbrellas in rain (people/weather)', () => {
  it('dry and drizzle streets carry no umbrellas', () => {
    expect(umbrellaShareFor(0)).toBe(0);
    expect(umbrellaShareFor(0.3)).toBe(0); // weather.umbrellas threshold
    expect(umbrellaUpFor(0.2, 0)).toBe(false);
  });
  it('steady rain puts a share up, downpour most of the crowd', () => {
    expect(umbrellaShareFor(0.55)).toBeGreaterThan(0.25);
    expect(umbrellaShareFor(0.55)).toBeLessThan(0.75);
    expect(umbrellaShareFor(0.8)).toBeCloseTo(0.75, 5);
    expect(umbrellaShareFor(1)).toBeCloseTo(0.75, 5); // some still hurry bare
  });
  it('hash subset is stable and bounded', () => {
    expect(umbrellaUpFor(1, 0.1)).toBe(true);
    expect(umbrellaUpFor(1, 0.9)).toBe(false);
    expect(umbrellaUpFor(1, 1.1)).toBe(true); // hash wraps
  });
  it('hostile input is safe', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(umbrellaShareFor(bad)).toBe(0);
      expect(umbrellaUpFor(bad, bad)).toBe(false);
    }
    expect(umbrellaShareFor(5)).toBeCloseTo(0.75, 5);
    expect(umbrellaShareFor(-1)).toBe(0);
  });
  it('canopy + shaft merged into near and far walkers (+12 tris)', () => {
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126);
    expect(tris(walkerGeometryFar('#8a5a3b', false))).toBe(78);
    const limb = walkerGeometry('#b07a52', false).getAttribute('limb');
    let tag32 = 0;
    for (let i = 0; i < limb.count; i++) if (limb.getX(i) === 32) tag32++;
    expect(tag32).toBe(36); // 12 tris
  });
  it('shader collapses dry, holds the shaft, sways with the step', () => {
    expect(traffic).toContain('shader.uniforms.uRain = visualUniforms.uRain; // ROUND 130 umbrellas');
    expect(traffic).toContain('float r130Share = uRain <= 0.3 ? 0.0 : 0.25 + 0.5 * smoothstep(0.3, 0.8, uRain);');
    expect(traffic).toContain('else show = r130Umb; // ROUND 130 umbrella canopy + shaft');
    expect(traffic).toContain('if (limb > 1.5 && r130Umb > 0.5) limbAng = -0.12;');
    expect(traffic).toContain('if (limb > 10.5 && r130Umb > 0.5) flex = -0.62;');
    expect(traffic).toContain("/r86-r130");
  });
  it('canopy sits above the head and covers it', () => {
    const g = walkerGeometry('#b07a52', false);
    const pos = g.getAttribute('position'); const limb = g.getAttribute('limb');
    let maxY = 0, maxR = 0;
    for (let i = 0; i < pos.count; i++) if (limb.getX(i) === 32) {
      maxY = Math.max(maxY, pos.getY(i));
      maxR = Math.max(maxR, Math.hypot(pos.getX(i) - 0.22, pos.getZ(i)));
    }
    expect(maxY).toBeGreaterThan(1.9); // above the 1.73 hair cap
    expect(maxR).toBeGreaterThan(0.45); // real canopy, not a hat
  });
  it('no uninterpolated placeholders in the new shader code', () => {
    const start = traffic.indexOf('ROUND 130: umbrella up');
    const block = traffic.slice(start, traffic.indexOf('float r130Umb', start));
    expect(block).not.toContain('${');
  });
});
