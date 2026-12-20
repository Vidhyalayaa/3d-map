import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { faceDetailAt, patchEyeWetness, patchFaceLife } from '../src/scene/humanModel';
import { dappleAmount, dewAmount, patchFoliageTone, patchGroundTone } from '../src/scene/visualPatches';
import { applyVehicleFinish, sidewallRingAmount } from '../src/scene/vehicleFinish';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R115 — faces/hands, vegetation, ground dapple, tyres', () => {
  it('faceDetailAt: nostril/philtrum/chin/fold land on the authored face, hostile-safe', () => {
    expect(faceDetailAt(0.0095, 0.0635).nostril).toBeGreaterThan(0.9);
    expect(faceDetailAt(-0.0095, 0.0635).nostril).toBeGreaterThan(0.9);
    expect(faceDetailAt(0, 0.0635).nostril).toBe(0); // septum stays lit
    expect(faceDetailAt(0.0042, 0.056).philtrum).toBeGreaterThan(0.5);
    expect(faceDetailAt(0, 0.056).philtrum).toBeLessThan(0.2);
    expect(faceDetailAt(0, 0.021).chinCrease).toBeGreaterThan(0.9);
    expect(faceDetailAt(0.025, 0.053).fold).toBeGreaterThan(0.5); // mid-fold
    expect(faceDetailAt(0.06, 0.053).fold).toBe(0); // cheek clear
    expect(faceDetailAt(0.0095, 0.12).nostril).toBe(0); // eye band clear
    const bad = faceDetailAt(Number.NaN, Number.POSITIVE_INFINITY);
    expect(bad).toEqual({ nostril: 0, philtrum: 0, chinCrease: 0, fold: 0 });
  });

  it('face shader: R115 micro-detail present, clean GLSL, key bumped', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchFaceLife(mat, 1);
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('ROUND 115 face micro-detail');
    expect(fragmentShader).toContain('nostril115');
    expect(fragmentShader).toContain('fold115');
    expect(mat.customProgramCacheKey()).toContain('face115');
  });

  it('eye shader: R115 lower waterline glint, clean GLSL', () => {
    const mat = new THREE.MeshStandardMaterial();
    patchEyeWetness(mat);
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('waterline115');
    expect(mat.customProgramCacheKey()).toContain('water115');
    expect(mat.roughness).toBeLessThan(0.2);
  });

  it('dappleAmount: direct sun only, wet closes it, capped, hostile-safe', () => {
    expect(dappleAmount(1, 0)).toBeCloseTo(0.35, 6);
    expect(dappleAmount(0, 0)).toBe(0); // night/overcast glitter 0
    expect(dappleAmount(1, 1)).toBeLessThan(dappleAmount(1, 0) * 0.3);
    expect(dappleAmount(0.5, 0)).toBeLessThan(dappleAmount(1, 0));
    expect(dappleAmount(Number.NaN, Number.NaN)).toBe(0);
    expect(dappleAmount(5, -1)).toBeLessThanOrEqual(0.35);
  });

  it('dewAmount: wet + backlight only, capped, hostile-safe', () => {
    expect(dewAmount(1, 1)).toBeCloseTo(0.5, 6);
    expect(dewAmount(0, 1)).toBe(0); // dry crown matte
    expect(dewAmount(1, 0)).toBe(0); // front-lit matte
    expect(dewAmount(0.5, 0.5)).toBeLessThan(dewAmount(1, 1));
    expect(dewAmount(Number.NaN, Number.NaN)).toBe(0);
  });

  it('ground shader: R115 canopy dapple + glitter uniform, clean GLSL', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(mat);
    const { fragmentShader, uniforms } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('ROUND 115 canopy dapple');
    expect(fragmentShader).toContain('dappleAmt');
    expect(uniforms.uGlitterAmt).toBeDefined();
    expect(mat.customProgramCacheKey()).toContain('groundToneR151');
  });

  it('foliage shader: R115 leaf veins + dew glint, clean GLSL, key bumped', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(mat, 2.2, 3.5, 1, 0.35, 1);
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('ROUND 115 leaf veins');
    expect(fragmentShader).toContain('folDew');
    expect(mat.customProgramCacheKey()).toContain('vein115');
  });

  it('sidewallRingAmount: mid-shoulder peak, tread/rim fade, hostile-safe', () => {
    expect(sidewallRingAmount(0.5)).toBeCloseTo(1, 6);
    expect(sidewallRingAmount(0)).toBe(0);
    expect(sidewallRingAmount(1)).toBeCloseTo(0, 6);
    expect(sidewallRingAmount(0.25)).toBeLessThan(sidewallRingAmount(0.5));
    expect(sidewallRingAmount(Number.NaN)).toBe(0);
    expect(sidewallRingAmount(3)).toBeLessThanOrEqual(1);
  });

  it('rubber finish shader: R115 moulding rings + contact dust, no lettering', () => {
    const mat = new THREE.MeshStandardMaterial();
    applyVehicleFinish(mat, 'rubber', 7);
    const { fragmentShader } = compile(mat);
    expect(fragmentShader).not.toContain('${');
    expect(fragmentShader).toContain('ROUND 115 sidewall moulding rings');
    expect(fragmentShader).toContain('contactDust');
    expect(mat.customProgramCacheKey()).toContain('vehfinish-r115/rubber/7');
  });
});
