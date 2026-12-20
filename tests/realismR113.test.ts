import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyTint, applyVehicleDetail, vehicleAgeProfile } from '../src/scene/traffic';
import { applyVehicleFinish, beadingAmount, bleachShare } from '../src/scene/vehicleFinish';
import { facadeAgeProfile } from '../src/scene/buildings';
import { streetWearProfile } from '../src/scene/roads';
import { patchEnvDetail, ENV_PATCH } from '../src/scene/envRealism';
import type { VehicleKind } from '../src/scene/trafficModel';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <color_vertex>\n#include <defaultnormal_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R113 — vehicles + buildings/streets deep detail', () => {
  it('vehicleAgeProfile: seeded subsets only, hostile-safe fresh majority', () => {
    expect(vehicleAgeProfile(0, 0)).toEqual({
      bleached: false, lampYellow: false, lampFog: false,
      kerbRash: false, shoulderWear: false,
    });
    expect(vehicleAgeProfile(1, 1)).toEqual({
      bleached: true, lampYellow: true, lampFog: true,
      kerbRash: true, shoulderWear: true,
    });
    expect(vehicleAgeProfile(Number.NaN, Number.POSITIVE_INFINITY).bleached).toBe(false);
    let bleached = 0;
    for (let i = 0; i < 100; i++) if (vehicleAgeProfile(i / 100, i / 100).bleached) bleached++;
    expect(bleached).toBeGreaterThan(15);
    expect(bleached).toBeLessThan(50);
  });

  it('beadingAmount / bleachShare: bounded, monotone, hostile-safe', () => {
    expect(beadingAmount(0, 1)).toBe(0);
    expect(beadingAmount(1, 1)).toBe(1);
    expect(beadingAmount(1, 0)).toBe(0);
    expect(beadingAmount(1, -1)).toBe(0);
    expect(beadingAmount(Number.NaN, 1)).toBe(0);
    expect(beadingAmount(0.5, 1)).toBeGreaterThan(beadingAmount(0.2, 1));
    expect(bleachShare(0.5)).toBe(0);
    expect(bleachShare(1)).toBe(1);
    expect(bleachShare(Number.NaN)).toBe(0);
    expect(bleachShare(0.8)).toBeGreaterThan(0);
    expect(bleachShare(0.8)).toBeLessThan(1);
  });

  it('facadeAgeProfile: subsets differ across buildings, hostile-safe', () => {
    const seen = new Set<string>();
    let mesh = 0;
    for (let i = 0; i < 64; i++) {
      const p = facadeAgeProfile(i / 64);
      seen.add(JSON.stringify(p));
      if (p.meshWindows) mesh++;
    }
    expect(seen.size).toBeGreaterThan(4);
    expect(mesh).toBeGreaterThan(5);
    expect(mesh).toBeLessThan(59);
    expect(facadeAgeProfile(Number.NaN)).toEqual(facadeAgeProfile(0));
  });

  it('streetWearProfile: thresholds, hostile-safe', () => {
    expect(streetWearProfile(0)).toEqual({
      ghostMarking: false, litter: false, cementSpill: false,
    });
    expect(streetWearProfile(1)).toEqual({
      ghostMarking: true, litter: true, cementSpill: true,
    });
    expect(streetWearProfile(Number.NaN).ghostMarking).toBe(false);
  });

  it('traffic shader: R113 detail present for every kind, no literal template fragments', () => {
    const kinds: VehicleKind[] = ['moto', 'car', 'bus', 'truck', 'bicycle', 'tempu'];
    for (const kind of kinds) {
      for (const variant of kind === 'car' ? [0, 1, 2, 3] : [0]) {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
        applyTint(mat);
        applyVehicleDetail(mat, kind, true, variant);
        const { fragmentShader } = compile(mat);
        expect(fragmentShader).not.toContain('${');
        expect(fragmentShader).toContain('ROUND 113');
        expect(mat.customProgramCacheKey()).toContain('vehdetail-r96-r113');
      }
    }
    const car = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTint(car); applyVehicleDetail(car, 'car', true, 0);
    const carFrag = compile(car).fragmentShader;
    for (const tag of ['seatbelt', 'visors folded', 'parcel-shelf', 'mudflap',
      'lamp ageing', 'reverse-light', 'wear-indicator', 'kerb-rash']) {
      expect(carFrag).toContain(tag);
    }
    const bus = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTint(bus); applyVehicleDetail(bus, 'bus', true, 0);
    expect(compile(bus).fragmentShader).toContain('route board');
    expect(compile(bus).fragmentShader).toContain('reflective tape');
    const truck = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTint(truck); applyVehicleDetail(truck, 'truck', true, 0);
    expect(compile(truck).fragmentShader).toContain('tarpaulin');
    const tempu = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTint(tempu); applyVehicleDetail(tempu, 'tempu', true, 0);
    expect(compile(tempu).fragmentShader).toContain('canopy canvas');
  });

  it('detailed finish: R113 age detail in every finish kind, clean GLSL', () => {
    for (const kind of ['paint', 'glass', 'rubber', 'metal', 'plastic', 'fabric'] as const) {
      const mat = new THREE.MeshStandardMaterial();
      applyVehicleFinish(mat, kind, 7);
      const { fragmentShader } = compile(mat);
      expect(fragmentShader).not.toContain('${');
      expect(mat.customProgramCacheKey()).toContain('vehfinish-r115');
    }
    const paint = new THREE.MeshStandardMaterial();
    applyVehicleFinish(paint, 'paint', 7);
    expect(compile(paint).fragmentShader).toContain('wax beading');
    const fabric = new THREE.MeshStandardMaterial();
    applyVehicleFinish(fabric, 'fabric', 7);
    expect(compile(fabric).fragmentShader).toContain('stitch seams');
  });

  it('env detail: R113 AC/tank/solar detail, clean GLSL, cache key bumped', () => {
    for (const variant of [ENV_PATCH.ac, ENV_PATCH.blackTank, ENV_PATCH.solarPanel]) {
      const mat = new THREE.MeshStandardMaterial();
      patchEnvDetail(mat, variant);
      const { fragmentShader } = compile(mat);
      expect(fragmentShader).not.toContain('${');
      expect(fragmentShader).toContain('ROUND 113');
      expect(mat.customProgramCacheKey()).toContain('envDetailR137-');
    }
  });
});
