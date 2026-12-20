import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { teraiSeasonForMonth, phantaStrawAmount, wetlandFloodAmount, grasslandVegAmount, riverineDampAmount } from '../src/scene/envSystems';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');

describe('R151 — Shuklaphanta terrain/vegetation character', () => {
  it('Terai seasons + phenology amounts hostile-safe', () => {
    expect([1, 4, 7, 11].map(teraiSeasonForMonth)).toEqual(['cool-dry', 'hot-dry', 'monsoon', 'cool-dry']);
    expect(teraiSeasonForMonth(NaN)).toBe('cool-dry');
    expect(phantaStrawAmount(4)).toBeGreaterThan(phantaStrawAmount(7));
    expect(phantaStrawAmount(4, 1)).toBeLessThan(phantaStrawAmount(4, 0));
    expect(wetlandFloodAmount(8)).toBeGreaterThan(wetlandFloodAmount(4));
    expect(wetlandFloodAmount(4, 1)).toBeGreaterThan(wetlandFloodAmount(4, 0));
    for (const v of [phantaStrawAmount(NaN, NaN), wetlandFloodAmount(99, -5), grasslandVegAmount(9, 9), riverineDampAmount(NaN)])
      expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1);
    expect(grasslandVegAmount(1, 0)).toBe(1);
    expect(riverineDampAmount(0)).toBeCloseTo(0.35);
  });

  it('shader: grassland/wetland/riverine masks, cache R151, no new uniforms', () => {
    expect(vp).toContain('grasslandMask');
    expect(vp).toContain('wetlandMask');
    expect(vp).toContain('riverineMask');
    expect(vp).toContain('groundToneR151');
    expect(vp).not.toContain('groundToneR149');
    expect(vp).toContain("lin3('#b5cf7d')");
    expect(vp).toContain("lin3('#5f8a63')");
    expect(vp).toContain("lin3('#4f7d46')");
  });
});
