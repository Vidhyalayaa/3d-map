import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { crownMorphAmp, crownMorphProfile, patchCrownSway } from '../src/scene/visualPatches';
import { applyTint, applyVehicleDetail, caliperProfile } from '../src/scene/traffic';
import { crownGeometry } from '../src/scene/landscape';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R110 — crown silhouette de-clone', () => {
  it('crownMorphProfile: neighbours differ, bounded, deterministic, hostile-safe', () => {
    const a = crownMorphProfile(10, 20), b = crownMorphProfile(14, 20), c = crownMorphProfile(10, 24);
    expect(a.phaseA).not.toBeCloseTo(b.phaseA, 4);
    expect(a.ampScale).not.toBeCloseTo(c.ampScale, 4);
    expect(crownMorphProfile(10, 20)).toEqual(a);
    for (let i = 0; i < 80; i++) {
      const p = crownMorphProfile(i * 7.3 - 200, i * -3.1 + 90);
      expect(p.phaseA).toBeGreaterThanOrEqual(0);
      expect(p.phaseA).toBeLessThan(Math.PI * 2);
      expect(p.phaseB).toBeGreaterThanOrEqual(0);
      expect(p.phaseB).toBeLessThan(Math.PI * 2);
      expect(p.ampScale).toBeGreaterThanOrEqual(0.55);
      expect(p.ampScale).toBeLessThanOrEqual(1.0);
      expect(p.squash).toBeGreaterThanOrEqual(0.95);
      expect(p.squash).toBeLessThanOrEqual(1.05);
    }
    const hostile = crownMorphProfile(Number.NaN, Number.POSITIVE_INFINITY);
    for (const v of Object.values(hostile)) expect(Number.isFinite(v)).toBe(true);
  });

  it('crownMorphAmp: span-scaled, capped, hostile-safe', () => {
    expect(crownMorphAmp(3.5)).toBeCloseTo(0.1575, 6); // broadleaf crown
    expect(crownMorphAmp(1.1)).toBeCloseTo(0.0495, 6); // bush
    expect(crownMorphAmp(0.5)).toBeCloseTo(0.0225, 6); // grass tuft
    expect(crownMorphAmp(100)).toBe(0.16); // cap
    expect(crownMorphAmp(Number.NaN)).toBe(0);
    expect(crownMorphAmp(-3.5)).toBeCloseTo(0.1575, 6);
  });

  it('sway patch carries the morph (instancing-guarded, sway kept, key bumped)', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchCrownSway(mat);
    const s = compile(mat);
    expect(s.vertexShader).toContain('morphLobe');
    expect(s.vertexShader).toContain('morphSeed = instanceMatrix[3].xz');
    expect(s.vertexShader).toContain('#ifdef USE_INSTANCING');
    expect(s.vertexShader).toContain('swayPhase'); // existing sway untouched
    expect(s.vertexShader).toContain('uWind');
    expect(mat.userData.crownMorph).toBe(1);
    expect(mat.customProgramCacheKey()).toContain('morph110');
    // Idempotent: second application does not duplicate the chunk.
    patchCrownSway(mat);
    const s2 = compile(mat);
    expect(s2.vertexShader.split('morphLobe').length).toBe(3); // decl + use, once
  });

  it('zero new tris: shared crown geometry unchanged by the morph', () => {
    const g = crownGeometry();
    const tris = g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
    expect(tris).toBeGreaterThan(0);
    expect(tris).toBeLessThanOrEqual(36); // documented 36-tri crown, cull only removes
  });

  it('real mode: micro-tufts + park shrubs/roses get foliage, not concrete/plain', () => {
    const real = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(real).toContain("case 'detail-micro-tufts'");
    expect(real).toContain("case 'park-shrubs'");
    expect(real).toContain("case 'park-roses'");
    expect(real).toContain("patchCrownSway(fol, -0.1, 1.0, 0.03)");
  });
});

describe('R110 — brake caliper + disc detail', () => {
  it('caliperProfile: red subset, fixed rear-upper direction, hostile-safe', () => {
    expect(caliperProfile(0.1).red).toBe(false);
    expect(caliperProfile(0.71).red).toBe(false);
    expect(caliperProfile(0.72).red).toBe(true);
    expect(caliperProfile(1).red).toBe(true);
    const p = caliperProfile(0.5);
    expect(Math.hypot(p.dirUp, p.dirFwd)).toBeCloseTo(1, 6);
    expect(p.dirUp).toBeGreaterThan(0); // upper
    expect(p.dirFwd).toBeLessThan(0); // rear
    expect(caliperProfile(Number.NaN).red).toBe(false);
    expect(caliperProfile(Number.POSITIVE_INFINITY).red).toBe(false);
    expect(caliperProfile(-5).red).toBe(false);
  });

  it('wheel shader gains caliper/disc detail, existing detail kept, key bumped', () => {
    const mat = applyVehicleDetail(
      applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('caliper');
    expect(s.fragmentShader).toContain('discVent');
    expect(s.fragmentShader).toContain('discRust');
    expect(s.fragmentShader).toContain('step(0.72, vVehVar2)');
    // R85/R96 wheel + lamp detail preserved.
    expect(s.fragmentShader).toContain('sideTicks');
    expect(s.fragmentShader).toContain('mainGroove');
    expect(s.fragmentShader).toContain('vehGlow');
    expect(mat.customProgramCacheKey()).toContain('vehdetail-r96-r110');
    // Caliper paints before the rim mask so spokes pass in front.
    expect(s.fragmentShader.indexOf('float caliper'))
      .toBeLessThan(s.fragmentShader.indexOf('float rimMask'));
  });

  it('parked (non-limb) vehicles get the same wheel detail', () => {
    const mat = applyVehicleDetail(
      applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'bus', false);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('float caliper');
    expect(s.fragmentShader).toContain('discRust');
  });
});
