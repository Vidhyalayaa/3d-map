import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { overtakeOffset, lanesOverlap } from '../src/scene/traffic';
import { applyVehicleFinish } from '../src/scene/vehicleFinish';
import { applyDamageVisual } from '../src/scene/damageFx';
import { clampRange, feelFor, surfaceRoughness, motoLean, shakeAmplitude, soundFeel, bicyclePedal, dustSpraySmoke } from '../src/scene/rideFeel';
import { assessCrash, shakeOffset, crashFireAt } from '../src/scene/crashBlast';
import { wiperAngle, easeToward } from '../src/scene/vehicleRealism';
import { freshDamage } from '../src/scene/damage';

describe('R107 fix-all', () => {
  it('overtake offset actually clears the leader, only when oncoming clear', () => {
    const off = overtakeOffset('car', 9, 0.4, 1, 2.52, true); // past a bus
    expect(off).toBeLessThan(0);
    expect(lanesOverlap(9 / 4 + off, 1.9, 9 / 4, 2.52)).toBe(false);
    expect(overtakeOffset('car', 9, 0.4, 1, 1.9, false)).toBe(0);
    expect(overtakeOffset('car', 9, -5, -5, 1.9, true)).toBe(0);
  });
  it('vehicle finish is idempotent, kind-guarded, survives damage clone', () => {
    const m = new THREE.MeshPhysicalMaterial({ clearcoat: 0.7 });
    applyVehicleFinish(m, 'paint', 7);
    const key1 = m.customProgramCacheKey();
    applyVehicleFinish(m, 'paint', 7);
    expect(m.customProgramCacheKey()).toBe(key1);
    const shader: any = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>' };
    m.onBeforeCompile(shader, null as any);
    expect(shader.fragmentShader.match(/varying vec3 vFinPos/g)).toHaveLength(1);
    expect(() => applyVehicleFinish(new THREE.MeshBasicMaterial(), 'constructor' as never)).not.toThrow();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m); mesh.name = 'body';
    const g = new THREE.Group(); g.add(mesh);
    applyDamageVisual(g, freshDamage());
    expect((mesh.material as THREE.Material).customProgramCacheKey()).toContain('vehfinish');
  });
  it('hostile inputs stay neutral/finite (no full-lock, no prototype NaN)', () => {
    expect(clampRange(NaN, -1, 1)).toBe(0);
    expect(motoLean(10, NaN, 0).lean).toBe(0);
    expect(feelFor('constructor' as never).driveLag).toBeGreaterThan(0);
    expect(typeof surfaceRoughness('toString' as never)).toBe('number');
    const plan = assessCrash({ kind: 'constructor', surface: 'toString', speedMs: 40, verticalMs: -5 } as never);
    for (const v of Object.values(plan)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    expect(assessCrash(null as never).severity).toBeGreaterThanOrEqual(0);
    expect(shakeOffset({ shake: NaN, shakeSeconds: NaN } as never, 0.1)).toEqual({ x: 0, y: 0 });
    expect(crashFireAt(null as never, 1).intensity).toBe(0);
    expect(shakeAmplitude(null as never)).toBe(0);
    expect(soundFeel({ speedMs: 1e308 }).windRush).toBeGreaterThan(0);
    expect(bicyclePedal(1e308, 0, true).effort).toBeGreaterThan(0);
    expect(dustSpraySmoke(null as never).dust).toBe(0);
    expect(wiperAngle(1, -0.25)).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(easeToward(-1e308, 1e308, 7, 0))).toBe(true);
  });
});
