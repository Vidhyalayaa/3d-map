import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildingWetFor, BUILDING_WET_GLSL } from '../src/scene/lightingGrade';

const buildings = readFileSync(new URL('../src/scene/buildings.ts', import.meta.url), 'utf8');
const realistic = readFileSync(new URL('../src/scene/realistic.ts', import.meta.url), 'utf8');

describe('R144 — wet buildings (materials & lighting)', () => {
  it('dry is exactly unchanged on every surface', () => {
    for (const up of [0, 0.7, 1]) {
      expect(buildingWetFor(0, up, 0)).toEqual({ amount: 0, darken: 1, roughnessScale: 1 });
    }
  });

  it('flat roofs take the full soaked dose', () => {
    const r = buildingWetFor(1, 1, 9);
    expect(r.amount).toBe(1);
    expect(r.darken).toBeCloseTo(0.7);
    expect(r.roughnessScale).toBeCloseTo(0.4);
  });

  it('pitched roofs wet more than walls, walls more than nothing', () => {
    const pitched = buildingWetFor(1, 0.7, 9).amount;
    const wall = buildingWetFor(1, 0, 9).amount;
    expect(pitched).toBeGreaterThan(wall);
    expect(wall).toBeCloseTo(0.35);
    expect(pitched).toBeCloseTo(0.805);
  });

  it('splash-back wets the wall base extra, fading by 1.6 m', () => {
    expect(buildingWetFor(1, 0, 0).amount).toBeCloseTo(0.7);
    expect(buildingWetFor(1, 0, 0.8).amount).toBeGreaterThan(buildingWetFor(1, 0, 9).amount);
    expect(buildingWetFor(1, 0, 1.6).amount).toBeCloseTo(0.35);
    // Roofs get no splash term.
    expect(buildingWetFor(1, 1, 0).amount).toBe(1);
  });

  it('window glass is excluded (beads/reflects, never darkens)', () => {
    expect(buildingWetFor(1, 0, 3, 1).amount).toBe(0);
    expect(buildingWetFor(1, 0, 3, 0.5).amount).toBeCloseTo(buildingWetFor(1, 0, 3).amount / 2);
  });

  it('amount rises smoothly with wetness, never snaps', () => {
    let prev = buildingWetFor(0, 0.7, 9).amount;
    for (let w = 0; w <= 1.0001; w += 0.1) {
      const a = buildingWetFor(w, 0.7, 9).amount;
      expect(a).toBeGreaterThanOrEqual(prev);
      expect(a - prev).toBeLessThan(0.2);
      prev = a;
    }
  });

  it('hostile inputs clamp, never throw or exceed range', () => {
    for (const args of [[NaN, 1, 0], [Infinity, 1, 0], [2, 5, -3], [-1, -2, NaN], [1, NaN, Infinity]] as const) {
      const r = buildingWetFor(args[0], args[1], args[2]);
      expect(r.amount).toBeGreaterThanOrEqual(0);
      expect(r.amount).toBeLessThanOrEqual(1);
      expect(Number.isFinite(r.darken)).toBe(true);
    }
    expect(buildingWetFor(NaN, 1, 0).amount).toBe(0);
  });

  it('both building shaders apply the shared wet dose, zero new geometry', () => {
    expect(BUILDING_WET_GLSL).toContain('r144BuildingWet');
    expect(BUILDING_WET_GLSL).not.toContain('${');
    // Stylised: shared uWet uniform + darken, source view exact.
    expect(buildings).toContain('shader.uniforms.uWet = visualUniforms.uWet');
    expect(buildings).toContain('r144BuildingWet(uWet, sN.y, vWPos.y, winMask)');
    expect(buildings).toContain('diffuseColor.rgb *= 1.0 - 0.30 * wet144');
    // Real: darken + roughness shine, cache key bumped.
    expect(realistic).toContain('r144BuildingWet(uWet, sN.y, vWPos.y, winMask)');
    expect(realistic).toContain('rRough = mix(rRough, max(rRough * 0.4, 0.12), wet144)');
    expect(realistic).toContain("'real-buildingsR144'");
    expect(buildings + realistic).not.toMatch(/wet144[\s\S]{0,80}new THREE\.Mesh/);
  });
});
