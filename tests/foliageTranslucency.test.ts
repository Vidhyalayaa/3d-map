import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { LEAF_TRANSMISSION_TINT, leafTransmission, leafViewPhase, patchFoliageTranslucency } from '../src/scene/foliageTranslucency';

describe('leafTransmission (item 5 leaf translucency)', () => {
  it('is zero when the light is in front of the leaf and rises when back-lit', () => {
    expect(leafTransmission(0)).toBe(0);
    expect(leafTransmission(-0.5)).toBe(0);
    const grazing = leafTransmission(0.3);
    const direct = leafTransmission(1);
    expect(grazing).toBeGreaterThan(0);
    expect(direct).toBeGreaterThan(grazing);
    expect(direct).toBeGreaterThan(0.1);
    expect(direct).toBeLessThan(0.2); // leaves transmit a fraction of light
  });

  it('scales with leaf thickness and is sanitised', () => {
    expect(leafTransmission(1, 0)).toBe(0);
    expect(leafTransmission(1, 0.5)).toBeCloseTo(leafTransmission(1, 1) * 0.5, 6);
    expect(leafTransmission(Number.NaN, Number.NaN)).toBe(0);
    expect(leafTransmission(2, 2)).toBeLessThan(1);
  });
});

describe('leafViewPhase', () => {
  it('peaks when looking toward the light through the leaf', () => {
    expect(leafViewPhase(1)).toBeCloseTo(1, 6);
    expect(leafViewPhase(0)).toBeCloseTo(0.35, 6);
    expect(leafViewPhase(1)).toBeGreaterThan(leafViewPhase(0.5));
    expect(leafViewPhase(Number.NaN)).toBeCloseTo(0.35, 6);
  });
});

describe('patchFoliageTranslucency', () => {
  it('is idempotent and marks the material', () => {
    const mat = new MeshStandardMaterial();
    patchFoliageTranslucency(mat);
    expect(mat.userData.foliageTranslucencyPatched).toBe(true);
    const key1 = mat.customProgramCacheKey();
    expect(key1).toContain('leafTranslucency');
    const before = mat.onBeforeCompile;
    patchFoliageTranslucency(mat);
    expect(mat.onBeforeCompile).toBe(before);
    expect(mat.customProgramCacheKey()).toBe(key1);
  });

  it('injects the transmission term into the lighting stage', () => {
    const mat = new MeshStandardMaterial();
    patchFoliageTranslucency(mat);
    const shader = {
      uniforms: {},
      vertexShader: '',
      fragmentShader: '#include <common>\nvoid main() {\n#include <lights_fragment_begin>\n}',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('foliageTransmissionLobe');
    expect(shader.fragmentShader).toContain('reflectedLight.directDiffuse +=');
    expect(shader.fragmentShader).toContain('directionalLights[i].color');
    expect(shader.fragmentShader.indexOf('foliageTransmissionLobe')).toBeLessThan(shader.fragmentShader.indexOf('#include <lights_fragment_begin>'));
  });

  it('uses a warm transmission tint (leaves pass red/yellow, absorb blue)', () => {
    expect(LEAF_TRANSMISSION_TINT[0]).toBeGreaterThan(LEAF_TRANSMISSION_TINT[2]);
    expect(LEAF_TRANSMISSION_TINT[1]).toBeGreaterThan(LEAF_TRANSMISSION_TINT[2]);
  });
});
