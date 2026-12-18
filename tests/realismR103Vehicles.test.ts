import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyVehicleFinish, finishProfile, mudAmount, wetRoughness,
  type FinishKind,
} from '../src/scene/vehicleFinish';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { createAircraftModel } from '../src/scene/aircraftModel';
import { helicopterMaterial } from '../src/scene/helicopter';

const KINDS: FinishKind[] = ['paint', 'glass', 'rubber', 'metal', 'plastic', 'fabric'];

describe('R103 vehicle finish profiles', () => {
  it('seeded profiles are bounded and neighbours differ', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const p = finishProfile(seed);
      for (const v of [p.dirt, p.scratch, p.flake]) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      seen.add(`${p.dirt.toFixed(3)}/${p.scratch.toFixed(3)}`);
    }
    expect(seen.size).toBeGreaterThan(30);
  });

  it('hostile seeds stay finite and bounded', () => {
    for (const seed of [NaN, Infinity, -Infinity, -5, 1e12, 0]) {
      const p = finishProfile(seed);
      expect(Number.isFinite(p.dirt)).toBe(true);
      expect(p.dirt).toBeGreaterThan(0);
      expect(p.dirt).toBeLessThanOrEqual(1);
    }
  });

  it('wet roughness falls toward kind floors, never below', () => {
    for (const kind of KINDS) {
      const dry = wetRoughness(0.8, 0, kind);
      const wet = wetRoughness(0.8, 1, kind);
      expect(wet).toBeLessThan(dry);
      expect(wet).toBeGreaterThanOrEqual(kind === 'glass' ? 0.03 : kind === 'rubber' ? 0.45 : kind === 'fabric' ? 0.75 : 0.12);
      expect(wetRoughness(NaN, NaN, kind)).toBeGreaterThan(0);
      expect(wetRoughness(5, 5, kind)).toBeLessThanOrEqual(1);
    }
  });

  it('mud concentrates low and vanishes above the splash band', () => {
    expect(mudAmount(0.05, 0.8)).toBeGreaterThan(0.5);
    expect(mudAmount(0.4, 0.8)).toBeLessThan(mudAmount(0.05, 0.8));
    expect(mudAmount(1.2, 0.8)).toBe(0);
    expect(mudAmount(NaN, NaN)).toBe(0);
    expect(mudAmount(0.05, 0)).toBe(0);
  });
});

describe('R103 finish wiring', () => {
  it('patch chains, sets cache key, injects wet uniform + finish GLSL', () => {
    for (const kind of KINDS) {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
      applyVehicleFinish(mat, kind, 7);
      expect(mat.customProgramCacheKey()).toContain(`vehfinish-r115/${kind}/7`);
      const shader = {
        uniforms: {} as Record<string, unknown>,
        vertexShader: '#include <common>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>',
      };
      mat.onBeforeCompile(shader as never, null as never);
      expect(shader.uniforms.uFinishWet).toBeDefined();
      expect(shader.fragmentShader).toContain('uFinishWet');
      expect(shader.vertexShader).toContain('vFinPos');
    }
  });

  it('every drive kind builds with finished materials', () => {
    for (const kind of ['car', 'suv', 'pickup', 'emergency', 'bus', 'truck', 'tempu', 'moto'] as const) {
      const v = createDriveVehicle(kind);
      let finished = 0;
      v.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && m.customProgramCacheKey().includes('vehfinish-r115')) finished++;
      });
      expect(finished, kind).toBeGreaterThan(0);
    }
  });

  it('ride tempu/moto, aircraft and helicopter carry the finish', () => {
    for (const root of [createRideVehicle('tuktuk'), createRideVehicle('bike'),
      createAircraftModel('prop'), createAircraftModel('jet')]) {
      let finished = 0;
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && m.customProgramCacheKey().includes('vehfinish-r115')) finished++;
      });
      expect(finished).toBeGreaterThan(0);
    }
    const { material } = helicopterMaterial();
    expect(material.customProgramCacheKey()).toContain('vehfinish-r115/paint/131');
    expect(material.customProgramCacheKey()).toContain('ambient-helicopter-r104');
  });
});
