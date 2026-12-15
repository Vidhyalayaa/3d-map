import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  PAINT_PARAMS, GLASS_PARAMS, bodyMotionFromSuspension, tyreSquash,
  easeToward, idleShake, wiperAngle, contactShadowTexture,
} from '../src/scene/vehicleRealism';
import { createDriveVehicle, updateDriveVehicle } from '../src/scene/driveVehicles';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { createAircraftModel } from '../src/scene/aircraftModel';
import { helicopterMaterial, buildHelicopterGeometry } from '../src/scene/helicopter';

const names = (root: THREE.Object3D) => {
  const out: string[] = [];
  root.traverse((o) => out.push(o.name));
  return out;
};

describe('R104 vehicle realism helpers', () => {
  it('paint/glass are dielectric with strong env response', () => {
    expect(PAINT_PARAMS.metalness).toBeLessThan(0.1);
    expect(PAINT_PARAMS.clearcoat).toBe(1);
    expect(PAINT_PARAMS.envMapIntensity).toBeGreaterThan(1.2);
    expect(GLASS_PARAMS.metalness).toBe(0);
    expect(GLASS_PARAMS.roughness).toBeLessThan(0.1);
  });
  it('body motion: braking dive, corner roll, hostile-safe', () => {
    const dive = bodyMotionFromSuspension([0.08, 0.08, -0.03, -0.03]);
    expect(dive.pitch).toBeLessThan(0); // nose down under braking load
    expect(dive.heave).toBeLessThan(0);
    const roll = bodyMotionFromSuspension([0.09, -0.02, 0.09, -0.02]);
    expect(Math.abs(roll.roll)).toBeGreaterThan(0.01);
    for (const bad of [undefined, [NaN, Infinity, -Infinity, 99], []]) {
      const m = bodyMotionFromSuspension(bad as never);
      expect(Number.isFinite(m.heave + m.roll + m.pitch)).toBe(true);
      expect(Math.abs(m.roll)).toBeLessThanOrEqual(0.09);
    }
  });
  it('tyre squash, easing, idle shake, wipers bounded', () => {
    expect(tyreSquash(0.15).scaleY).toBeLessThan(1);
    expect(tyreSquash(0.15).bulge).toBeGreaterThan(1);
    expect(tyreSquash(NaN).scaleY).toBe(1);
    expect(easeToward(0, 1, 7, 1 / 60)).toBeGreaterThan(0);
    expect(easeToward(0, 1, 7, 1 / 60)).toBeLessThan(0.3); // no snap
    expect(idleShake(false, 1, 0)).toBe(0);
    expect(idleShake(true, 0.2, 0)).toBeGreaterThan(0);
    expect(wiperAngle(0, 5)).toBe(0);
    expect(wiperAngle(1, 0.3)).toBeGreaterThan(0);
    expect(wiperAngle(NaN, NaN)).toBe(0);
    expect(contactShadowTexture().image.width).toBe(64);
  });
});

describe('R104 detailed models', () => {
  it('every drive kind grounded + close-up geometry + clearcoat paint', () => {
    for (const kind of ['car', 'suv', 'pickup', 'emergency', 'bus', 'truck'] as const) {
      const v = createDriveVehicle(kind);
      const n = names(v);
      for (const need of ['r104-contact-shadow', 'r104-body', 'r104-headlamp-lens',
        'r104-reflector-bowl', 'r104-spoke', 'r104-lug-nut', 'r104-brake-caliper',
        'r104-arch-trim', 'r104-splitter', 'r104-diffuser']) {
        expect(n, `${kind} ${need}`).toContain(need);
      }
      let clearcoat = 0;
      v.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        if (m && m.clearcoat === 1 && m.envMapIntensity > 1.2) clearcoat++;
      });
      expect(clearcoat, kind).toBeGreaterThan(0);
    }
  });
  it('ride tempu/moto grounded; bike close-up details', () => {
    expect(names(createRideVehicle('tuktuk'))).toContain('r104-contact-shadow');
    const bike = names(createRideVehicle('bike'));
    for (const need of ['r104-contact-shadow', 'r104-knee-pad', 'r104-fork-gaiter',
      'r104-shock-spring', 'r104-chain-guard', 'r104-heat-shield']) {
      expect(bike, need).toContain(need);
    }
  });
  it('motion: doors ease, body transfers weight, tyres squash, wipers sweep', () => {
    const v = createDriveVehicle('car');
    const st = {
      steering: 0.2, speed: 8, brake: true, reverse: false, indicator: 0 as const,
      engineOn: true, doorOpen: 1, time: 0.4, rain: 1, rpm01: 0.5,
      suspension: [0.1, 0.1, -0.02, -0.02] as [number, number, number, number],
    };
    updateDriveVehicle(v, { ...st, doorOpen: 0 }, 1 / 60); // settle closed first
    updateDriveVehicle(v, st, 1 / 60);
    const door = v.getObjectByName('door-driver')!;
    expect(door.rotation.y).toBeGreaterThan(0);
    expect(door.rotation.y).toBeLessThan(0.6); // eased, not snapped open
    const body = v.getObjectByName('r104-body')!;
    expect(body.rotation.x).toBeLessThan(0); // brake dive
    const wheel = v.getObjectByName('wheel-left-front')!;
    expect(wheel.scale.y).toBeLessThan(1); // tyre squash
    expect(Math.abs(v.getObjectByName('wiper')!.rotation.z)).toBeGreaterThan(0);
    for (let i = 0; i < 240; i++) updateDriveVehicle(v, st, 1 / 60);
    expect(door.rotation.y).toBeGreaterThan(0.95); // fully open eventually
  });
  it('helicopter/aircraft satin airframe, smoother shell', () => {
    const { material } = helicopterMaterial();
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.envMapIntensity).toBeGreaterThan(1);
    const shader = { uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <color_fragment>\n#include <roughnessmap_fragment>' };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('uRotor');
    expect(shader.fragmentShader).toContain('uDisc');
    expect(shader.fragmentShader).toContain('uFinishWet');
    expect(buildHelicopterGeometry().getAttribute('position').count).toBeGreaterThan(2500);
    for (const kind of ['prop', 'jet'] as const) {
      let env = 0;
      createAircraftModel(kind).traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        if (m && m.envMapIntensity >= 1.25) env++;
      });
      expect(env, kind).toBeGreaterThan(0);
    }
  });
});
