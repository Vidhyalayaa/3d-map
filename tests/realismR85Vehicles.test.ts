import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyVehicleDetail, carVariantGeometry, parkedVariantGeometry,
  vehicleGeometry, vehicleVariationR85, VEHICLE_AUDIT_R85,
} from '../src/scene/traffic';
import { VEHICLE_KINDS } from '../src/scene/trafficModel';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { DRIVE_PROFILES, type DriveKind } from '../src/scene/vehicleDrive';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { STATION_VEHICLE_SCALE } from '../src/scene/busStation';

function shaderOf(kind: (typeof VEHICLE_KINDS)[number], variant = 0): string {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // applyVehicleDetail must follow applyTint in production; here a
  // stub prev hook + tint declaration is enough to capture the patch.
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>', '#include <common>\nattribute float tint;\nattribute vec3 aAnim;');
    prev(shader, r);
  };
  applyVehicleDetail(mat, kind, true, variant);
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
    uniforms: {} as Record<string, unknown>,
  };
  mat.onBeforeCompile(shader as never, null as never);
  return shader.vertexShader + shader.fragmentShader;
}

const tris = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('REALISM R85 vehicles', () => {
  it('audit inventory covers every kind in code, no tractor invented', () => {
    for (const k of ['moto', 'car-sedan', 'pickup', 'suv', 'microvan', 'emergency',
      'bus', 'coach', 'minibus', 'van', 'truck', 'tempu', 'bicycle',
      'helicopter', 'aircraft-prop', 'aircraft-jet']) {
      expect(VEHICLE_AUDIT_R85).toContain(k);
    }
    expect(VEHICLE_AUDIT_R85).not.toContain('tractor' as never);
    expect(Object.keys(STATION_VEHICLE_SCALE).sort()).toEqual(['coach', 'minibus', 'van']);
    expect(Object.keys(DRIVE_PROFILES).sort()).toEqual(
      ['bus', 'car', 'emergency', 'moto', 'pickup', 'suv', 'tempu', 'truck']);
  });

  it('seeded variation is deterministic, bounded and varied', () => {
    expect(vehicleVariationR85(42)).toEqual(vehicleVariationR85(42));
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const v = vehicleVariationR85(i);
      expect(v.dirt).toBeGreaterThanOrEqual(0.25);
      expect(v.dirt).toBeLessThanOrEqual(1);
      expect(Math.abs(v.paintShift)).toBeLessThanOrEqual(0.07);
      expect(Math.abs(v.glassShift)).toBeLessThanOrEqual(0.1);
      expect(v.tyreWear).toBeGreaterThanOrEqual(0);
      expect(v.tyreWear).toBeLessThan(1);
      expect([0, 1, 2]).toContain(v.rimStyle);
      seen.add(JSON.stringify(v));
    }
    expect(seen.size).toBeGreaterThan(190);
  });

  it('every traffic kind + car variant gets the R85 shader detail', () => {
    for (const kind of VEHICLE_KINDS) {
      const src = shaderOf(kind);
      expect(src, kind).toContain('vVehVar2');
      expect(src, kind).toContain('R85');
      expect(src, kind).toContain('sideTicks');
      expect(src, kind).not.toMatch(/NaN|undefined/);
    }
    for (let v = 0; v < 4; v++) {
      const src = shaderOf('car', v);
      for (const token of ['drl', 'proj', 'fog', 'plateRecess', 'reflR', 'bpillar', 'defrost', 'streak']) {
        expect(src, `car v${v} ${token}`).toContain(token);
      }
    }
    expect(shaderOf('bus')).toContain('lug');
    expect(shaderOf('truck')).toContain('guard');
    expect(shaderOf('tempu')).toContain('tSeam');
    expect(shaderOf('moto')).toContain('knee');
    expect(shaderOf('bicycle')).toContain('ringB');
  });

  it('traffic geometry unchanged in count (shader-only, bench-safe)', () => {
    for (const kind of VEHICLE_KINDS) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      expect(Math.abs(g.boundingBox!.min.y), kind).toBeLessThan(0.02);
      expect(tris(g), kind).toBeGreaterThan(20);
    }
    for (let v = 0; v < 4; v++) {
      expect(tris(carVariantGeometry(v))).toBeGreaterThan(100);
      expect(tris(parkedVariantGeometry(v))).toBeGreaterThan(20);
    }
  });

  it('every drive kind carries R85 close-up geometry, grounded', () => {
    for (const kind of Object.keys(DRIVE_PROFILES) as DriveKind[]) {
      const root = createDriveVehicle(kind);
      const names: string[] = [];
      root.traverse((o) => { if (o.name.startsWith('r85-')) names.push(o.name); });
      expect(names.length, kind).toBeGreaterThanOrEqual(10);
      expect(names, kind).toContain('r85-tread-block');
      const b = new THREE.Box3().setFromObject(root);
      expect(b.min.y, kind).toBeGreaterThanOrEqual(-0.01);
      if (kind !== 'moto' && kind !== 'tempu') {
        expect(names, kind).toContain('r85-drl');
        expect(names, kind).toContain('r85-plate-recess-front');
        expect(names, kind).toContain('r85-character-crease');
        expect(names, kind).toContain('r85-mudflap');
      }
    }
  });

  it('ride tempu/moto carry R85 detail, plain plates only', () => {
    for (const kind of ['tuktuk', 'bike'] as const) {
      const root = createRideVehicle(kind);
      const names: string[] = [];
      root.traverse((o) => { if (o.name.startsWith('r85-')) names.push(o.name); });
      expect(names.length, kind).toBeGreaterThanOrEqual(15);
      expect(names).toContain('r85-plate-front-plain');
      expect(names).toContain('r85-brake-disc');
      const b = new THREE.Box3().setFromObject(root);
      expect(b.min.y, kind).toBeGreaterThanOrEqual(-0.01);
    }
  });
});
