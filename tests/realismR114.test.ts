import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  rainbowAmount, heatHazeAmount, mistAmount, fireflyAmount,
  RAINBOW_GLSL, HEAT_HAZE_GLSL,
} from '../src/scene/envSystems';
import { grainFor, GRADE_FRAGMENT } from '../src/scene/lightingGrade';
import { adaptDecision, ADAPT_INITIAL, type AdaptState } from '../src/scene/qualityPresets';
import { wildlifePlan } from '../src/scene/ambientAudio';
import { patchGroundTone } from '../src/scene/visualPatches';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R114 — environment + systems deep detail', () => {
  it('rainbowAmount: only wet + low sun + broken cloud, never night/mono/hostile', () => {
    expect(rainbowAmount(0.12, 1, 0.45, 0, 0)).toBeGreaterThan(0.5);
    expect(rainbowAmount(0.12, 0, 0.45, 0, 0)).toBe(0); // dry
    expect(rainbowAmount(0.9, 1, 0.45, 0, 0)).toBe(0); // sun too high
    expect(rainbowAmount(-0.1, 1, 0.45, 0, 0)).toBe(0); // sun down
    expect(rainbowAmount(0.12, 1, 1, 0, 0)).toBe(0); // full overcast
    expect(rainbowAmount(0.12, 1, 0, 0, 0)).toBe(0); // bone clear
    expect(rainbowAmount(0.12, 1, 0.45, 1, 0)).toBe(0); // night
    expect(rainbowAmount(0.12, 1, 0.45, 0, 1)).toBe(0); // mono
    expect(rainbowAmount(Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN)).toBe(0);
    expect(rainbowAmount(0.12, 1, 0.45, 0, 0)).toBeLessThanOrEqual(1);
  });

  it('heatHazeAmount: high dry clear sun only', () => {
    expect(heatHazeAmount(0.9, 0, 0.05, 0)).toBeGreaterThan(0.7);
    expect(heatHazeAmount(0.9, 1, 0.05, 0)).toBe(0); // wet ground
    expect(heatHazeAmount(0.9, 0, 1, 0)).toBe(0); // overcast
    expect(heatHazeAmount(0.1, 0, 0.05, 0)).toBe(0); // low sun
    expect(heatHazeAmount(0.9, 0, 0.05, 1)).toBe(0); // night
    expect(heatHazeAmount(Number.POSITIVE_INFINITY, 0, 0, 0)).toBe(0);
  });

  it('mistAmount: dawn/dusk wet + fog state, not dry midday', () => {
    expect(mistAmount(0.03, 0.9, 0, 0.2)).toBeGreaterThan(0.5);
    expect(mistAmount(0.8, 0, 0, 0)).toBe(0); // dry midday
    expect(mistAmount(0.5, 0.6, 1, 0)).toBeGreaterThan(0.5); // fog state
    expect(mistAmount(0.03, 0, 0, 0.2)).toBe(0); // dry dawn, no fog
    expect(mistAmount(Number.NaN, Number.NaN, Number.NaN, Number.NaN)).toBeLessThanOrEqual(1);
    expect(mistAmount(0.03, 0.9, 0, 1)).toBeLessThan(mistAmount(0.03, 0.9, 0, 0.2));
  });

  it('fireflyAmount: dusk shoulder, humid boost, rain/day suppression', () => {
    expect(fireflyAmount(0.6, 0.8, 0)).toBeGreaterThan(0.6);
    expect(fireflyAmount(0, 0.8, 0)).toBe(0); // day
    expect(fireflyAmount(0.6, 0.8, 1)).toBe(0); // downpour
    expect(fireflyAmount(0.6, 0, 0)).toBeLessThan(fireflyAmount(0.6, 1, 0));
    expect(fireflyAmount(1, 0.8, 0)).toBeGreaterThan(0); // deep night trace
    expect(fireflyAmount(Number.NaN, Number.NaN, Number.NaN)).toBe(0);
  });

  it('rainbow/heat GLSL: clean, antisolar geometry, no template fragments', () => {
    for (const glsl of [RAINBOW_GLSL, HEAT_HAZE_GLSL, GRADE_FRAGMENT]) {
      expect(glsl).not.toContain('${');
    }
    expect(RAINBOW_GLSL).toContain('r114Rainbow');
    expect(RAINBOW_GLSL).toContain('-sunDir'); // antisolar point
    expect(RAINBOW_GLSL).toContain('40.6'); // primary bow inner edge
    expect(RAINBOW_GLSL).toContain('50.4'); // secondary bow
    expect(HEAT_HAZE_GLSL).toContain('r114HeatHaze');
  });

  it('grainFor: zero by day, capped at night, mono quieter, hostile-safe', () => {
    expect(grainFor(0, 0)).toBe(0);
    expect(grainFor(1, 0)).toBeCloseTo(0.02, 6);
    expect(grainFor(1, 1)).toBeLessThan(grainFor(1, 0));
    expect(grainFor(0.5, 0)).toBeLessThan(grainFor(1, 0));
    expect(grainFor(Number.NaN, Number.NaN)).toBe(0);
    expect(GRADE_FRAGMENT).toContain('uGrain');
  });

  it('adaptDecision: sustained evidence + cooldown, no yo-yo', () => {
    let s: AdaptState = { ...ADAPT_INITIAL };
    // One bad probe holds, second steps down.
    let r = adaptDecision(s, 35); s = r.state;
    expect(r.action).toBe('hold');
    r = adaptDecision(s, 35); s = r.state;
    expect(r.action).toBe('down');
    // Immediate good probes cannot bounce it back up (cooldown +
    // 6-probe requirement).
    for (let i = 0; i < 5; i++) { r = adaptDecision(s, 60); s = r.state; expect(r.action).toBe('hold'); }
    r = adaptDecision(s, 60); s = r.state;
    expect(r.action).toBe('hold'); // 6th good but still in cooldown window
    // After cooldown, sustained good steps up once.
    let ups = 0;
    for (let i = 0; i < 6; i++) { r = adaptDecision(s, 60); s = r.state; if (r.action === 'up') ups++; }
    expect(ups).toBe(1);
    // Genuinely struggling acts at once; hostile fps holds.
    expect(adaptDecision({ ...ADAPT_INITIAL }, 12).action).toBe('down');
    expect(adaptDecision({ ...ADAPT_INITIAL }, Number.NaN).action).toBe('hold');
    expect(adaptDecision({ ...ADAPT_INITIAL }, 0).action).toBe('hold');
    // Deadband probes reset streaks.
    s = { ...ADAPT_INITIAL };
    r = adaptDecision(s, 35); s = r.state;
    r = adaptDecision(s, 48); s = r.state;
    r = adaptDecision(s, 35); s = r.state;
    expect(r.action).toBe('hold');
  });

  it('wildlifePlan frog chorus: water + dusk/night, rain-tolerant, else unchanged', () => {
    expect(wildlifePlan(0.1, 0, 0, 0.9).kind).toBe('frog');
    expect(wildlifePlan(0.1, 0.5, 0, 0.9).kind).toBe('frog'); // light rain encourages
    expect(wildlifePlan(0.1, 1, 0, 0.9).kind).not.toBe('frog'); // downpour
    expect(wildlifePlan(0.9, 0, 0, 0.9).kind).toBe('bird'); // day unchanged
    expect(wildlifePlan(0.1, 0, 0, 0).kind).toBe('cricket'); // away from water unchanged
    expect(wildlifePlan(0.1, 0, 0).kind).toBe('cricket'); // default arg unchanged
    expect(wildlifePlan(0.1, 0, 0.9, 0.9).kind).not.toBe('frog'); // altitude
    const frog = wildlifePlan(0, 0, 0, 1);
    expect(frog.peak).toBeGreaterThan(0);
    expect(frog.peak).toBeLessThanOrEqual(0.032);
    expect(wildlifePlan(Number.NaN, Number.NaN, Number.NaN, Number.NaN).peak).toBeLessThanOrEqual(0.032);
  });

  it('ground tone shader: R114 mist + fireflies, clean GLSL, cache key bumped', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    const { fragmentShader, uniforms } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('ROUND 114');
    expect(fragmentShader).toContain('uMist');
    expect(fragmentShader).toContain('uFirefly');
    expect(uniforms.uMist).toBeDefined();
    expect(uniforms.uFirefly).toBeDefined();
    expect(mat.customProgramCacheKey()).toContain('groundToneR149');
  });
});
