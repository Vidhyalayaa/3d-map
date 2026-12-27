import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { applyTint, applyVehicleDetail, carFarScale } from '../src/scene/traffic';
import { buildHelicopterGeometry, helicopterMaterial } from '../src/scene/helicopter';
import { createAircraftModel } from '../src/scene/aircraftModel';
import { lifeVariation } from '../src/scene/castRealism';
import {
  blinkAmount, gazeAt, mouthAmount, closeUpPose, greetingEnvelope, strideTimeScale,
} from '../src/scene/closeUpCharacter';
import { streetfrontProfile, shopfrontProfile } from '../src/scene/envRealism';
import { skyGradient, moonDiscLit, cloudLobes, cloudTint } from '../src/scene/natureRealism';
import {
  spatialGain, worldGains, dynamicGains, SILENT_STATE,
  engineFilterHz, tyreFilterHz, rotorChopHz, rotorChopDepth,
  rainFilterHz, windFilterHz, stepVariation,
} from '../src/scene/worldAudio';
import { gainsForEnvironment } from '../src/scene/ambientAudio';

const src = (f: string) => readFileSync(new URL(`../src/scene/${f}`, import.meta.url), 'utf8');

function compiled(mat: THREE.Material): { vertex: string; fragment: string; uniforms: Record<string, unknown> } {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <color_fragment>\n#include <emissivemap_fragment>',
  };
  (mat.onBeforeCompile as (s: typeof shader, r: unknown) => void)(shader, null);
  return { vertex: shader.vertexShader, fragment: shader.fragmentShader, uniforms: shader.uniforms };
}

describe('R96 defects fixed (final QA probes over R93-R95 + audio)', () => {
  it('closeUpPose never returns NaN bone rotations for hostile inputs', () => {
    for (const input of [
      { time: NaN, speed: 1, phase: 0.5, greeting: null },
      { time: 1, speed: NaN, phase: 0.5, greeting: null },
      { time: 1, speed: 1, phase: NaN, greeting: null },
      { time: Infinity, speed: Infinity, phase: Infinity, greeting: NaN },
      { time: -5, speed: -3, phase: -0.5, greeting: -1 },
    ]) {
      const pose = closeUpPose(input as never);
      for (const v of Object.values(pose)) expect(Number.isFinite(v)).toBe(true);
    }
    // Finite behaviour preserved: greeting still raises the wave arm.
    const greet = closeUpPose({ time: 1, speed: 0, phase: 0, greeting: 1 });
    const idle = closeUpPose({ time: 1, speed: 0, phase: 0, greeting: null });
    expect(greet.shoulderR).toBeLessThan(idle.shoulderR - 1);
  });

  it('mouth/greeting/stride NaN inputs read as silence/rest, not NaN', () => {
    const life = lifeVariation('elder' as never, 7);
    expect(mouthAmount(1, life, NaN)).toBe(0);
    expect(greetingEnvelope(1, NaN)).toBe(0);
    expect(greetingEnvelope(1, 0)).toBe(0);
    expect(Number.isFinite(strideTimeScale(2, NaN, false))).toBe(true);
    expect(strideTimeScale(1.4, 1.4, false)).toBeCloseTo(1, 6);
  });

  it('spatialGain hostile ref/max and NaN rpm no longer poison/idle audio', () => {
    expect(Number.isFinite(spatialGain(10, NaN, NaN))).toBe(true);
    expect(spatialGain(10, NaN, NaN)).toBeCloseTo(spatialGain(10), 9);
    expect(spatialGain(0)).toBe(1);
    expect(spatialGain(120)).toBe(0);
    expect(worldGains({ ...SILENT_STATE, engineRpm: NaN }).engine).toBe(0);
    expect(worldGains(SILENT_STATE).engine).toBe(0);
    const hostile = worldGains({
      ...SILENT_STATE, engineRpm: NaN, engineLoad: Infinity, speed: NaN,
      wet: NaN, rain: Infinity, wind: NaN, rotor: NaN, gust: NaN, storm: NaN,
    });
    for (const v of Object.values(hostile)) expect(Number.isFinite(v)).toBe(true);
    const dyn = dynamicGains({ ...SILENT_STATE, speed: NaN, wet: NaN, slip: NaN, rain: NaN, cabin: true, aircraft: NaN });
    for (const v of Object.values(dyn)) expect(Number.isFinite(v)).toBe(true);
  });

  it('rotor chop depth scales with the layer (was fixed 0.5: audible with no helicopter)', () => {
    expect(rotorChopDepth(0)).toBe(0);
    expect(rotorChopDepth(NaN)).toBe(0);
    expect(rotorChopDepth(0.13)).toBeLessThan(0.13 * 0.5);
    expect(rotorChopDepth(0.13)).toBeGreaterThan(0);
    const audio = src('worldAudio.ts');
    expect(audio).not.toContain('lfoDepth.gain.value = 0.5');
    expect(audio).toContain('rotorLfoDepth.gain.value = 0');
  });
});

describe('R96 sound realism (bounded, levels unchanged, ambient untouched)', () => {
  it('filter/rate tracking helpers are monotonic and bounded at extremes', () => {
    expect(engineFilterHz(0, 0)).toBe(420);
    expect(engineFilterHz(1, 1)).toBeLessThanOrEqual(2400);
    expect(engineFilterHz(1, 1)).toBeGreaterThan(engineFilterHz(0, 0));
    expect(engineFilterHz(NaN, Infinity)).toBe(420); // clamp01: non-finite reads 0
    expect(tyreFilterHz(0, 0)).toBe(520);
    expect(tyreFilterHz(28, 1)).toBeGreaterThan(tyreFilterHz(28, 0));
    expect(tyreFilterHz(28, 0)).toBeGreaterThan(tyreFilterHz(0, 0));
    expect(tyreFilterHz(NaN, NaN)).toBe(520);
    expect(rotorChopHz(0)).toBe(3.5);
    expect(rotorChopHz(1)).toBeCloseTo(13, 6);
    expect(rainFilterHz(1, 1)).toBeLessThanOrEqual(2600);
    expect(windFilterHz(1, 1.6)).toBeLessThanOrEqual(900);
    expect(windFilterHz(NaN, NaN)).toBe(300);
    for (const r of [0, 0.5, 1, NaN, 99]) {
      const sv = stepVariation(r);
      expect(sv.freqMul).toBeGreaterThanOrEqual(0.86);
      expect(sv.freqMul).toBeLessThanOrEqual(1.16);
      expect(sv.durMul).toBeGreaterThanOrEqual(0.85);
      expect(sv.durMul).toBeLessThanOrEqual(1.2);
    }
  });

  it('engine sub-octave, dual-tone horn and footstep jitter are wired', () => {
    const audio = src('worldAudio.ts');
    expect(audio).toContain('engineSubOsc');
    expect(audio).toContain("osc2.frequency.setValueAtTime(440, t)");
    expect(audio).toContain('stepVariation(Math.random())');
    // Ambient defaults untouched by this round.
    expect(gainsForEnvironment(0, 1)).toEqual({ wind: 0.06, water: 0.02, town: 0.12, nature: 0.05 });
    expect(gainsForEnvironment(0, 0).town).toBeCloseTo(0.03, 9);
  });
});

describe('R96 vehicle close-up (live sky, wet, lens/tyre/dust depth)', () => {
  it('glass/paint mirror the live sky and wetness, not hardcoded day-blue', () => {
    for (const kind of ['car', 'bus', 'truck', 'tempu'] as const) {
      const mat = applyVehicleDetail(
        applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), kind, true);
      const { fragment, uniforms } = compiled(mat);
      expect(fragment).toContain('uniform vec3 uVehSkyZenith;');
      expect(fragment).toContain('uniform float uVehWet;');
      expect(fragment).toContain('uVehSkyHorizon * 0.42');
      expect(fragment).not.toContain('vec3(0.30, 0.38, 0.48)');
      expect(uniforms.uVehSkyZenith).toBeDefined();
      expect(uniforms.uVehWet).toBeDefined();
      expect(mat.customProgramCacheKey()).toContain('vehdetail-r96');
    }
  });

  it('lens fluting, tread grooves, tan dust and panel-gap highlight present; plates stay plain', () => {
    const mat = applyVehicleDetail(
      applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', true);
    const { fragment } = compiled(mat);
    for (const token of ['flute', 'lampEdge', 'tailRib', 'mainGroove', 'shoulder',
      'treadDust', 'ringShade', 'seamHi', 'exHeat', 'runnel', 'plateRecess']) {
      expect(fragment).toContain(token);
    }
    expect(fragment).toContain('vec3(0.42, 0.36, 0.27)'); // pale Terai dust
  });
});

describe('R96 helicopter/aircraft close-up', () => {
  it('heli glazing fresnel, door seams and radial blur density in shader', () => {
    const { material } = helicopterMaterial();
    const { fragment } = compiled(material);
    for (const token of ['uHeliSky', 'heliFres', 'doorSeam', 'discDensity', 'smoothstep(1.0, 0.90, rr)']) {
      expect(fragment).toContain(token);
    }
    expect(material.customProgramCacheKey()).toContain('r104');
    const geo = buildHelicopterGeometry();
    expect(geo.getAttribute('position').count / 3).toBeGreaterThan(500);
  });

  it('aircraft matte paint, dielectric glass, feathered prop blur, additive exhaust', () => {
    const prop = createAircraftModel('prop');
    const mats = new Map<string, THREE.MeshPhysicalMaterial>();
    prop.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
      if (o.name.startsWith('aircraft-static-') && m) mats.set(o.name, m);
    });
    const paint = mats.get('aircraft-static-paint')!;
    expect(paint.roughness).toBeLessThanOrEqual(0.4); // R104 satin airframe
    expect(paint.clearcoat).toBeGreaterThanOrEqual(0.7); // R104
    expect(mats.get('aircraft-static-glass')!.metalness).toBe(0);
    const blur = prop.getObjectByName('prop-blur') as THREE.Mesh;
    const { fragment } = compiled(blur.material as THREE.Material);
    expect(fragment).toContain('blurR');
    const jet = createAircraftModel('jet');
    let additive = 0;
    jet.traverse((o) => {
      if (o.name === 'exhaust'
        && ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).blending === THREE.AdditiveBlending) additive++;
    });
    // Single-engine fighter: one additive nozzle glow, plus an additive
    // afterburner plume (core, sheath, shock diamonds).
    expect(additive).toBe(1);
    const ab = jet.getObjectByName('afterburner')!;
    expect(ab).toBeTruthy();
    ab.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) expect(((o as THREE.Mesh).material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);
    });
  });
});

describe('R96 final QA sweeps over R93-R95 systems', () => {
  it('people life functions finite and bounded across time/seed extremes', () => {
    for (const seed of [0, -1, 1e9, 2.5]) {
      const life = lifeVariation('elder' as never, seed);
      for (const t of [0, 0.37, 10, 3600, 1e6]) {
        const b = blinkAmount(t, life);
        expect(b).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(1);
        const g = gazeAt(t, life);
        expect(Math.abs(g.yaw)).toBeLessThanOrEqual(0.2 + 1e-9);
        expect(g.pitch).toBeGreaterThanOrEqual(-0.06 - 1e-9);
        expect(g.pitch).toBeLessThanOrEqual(0.1 + 1e-9);
        const m = mouthAmount(t, life, 1);
        expect(m).toBeGreaterThanOrEqual(0); expect(m).toBeLessThanOrEqual(1);
      }
    }
  });

  it('streetfront/shopfront profiles deterministic and hostile-safe', () => {
    for (const seed of [0, -1, NaN, Infinity, 1e15]) {
      const a = streetfrontProfile(seed);
      for (const v of Object.values(a)) expect(Number.isFinite(v as number)).toBe(true);
      const b = shopfrontProfile(seed);
      for (const v of Object.values(b)) expect(Number.isFinite(v as number)).toBe(true);
    }
    expect(streetfrontProfile(42)).toEqual(streetfrontProfile(42));
  });

  it('nature sky/moon/cloud functions hostile-safe; fog still equals horizon', () => {
    for (const args of [[NaN, 0, 0], [0, NaN, 0], [Infinity, 1, 1], [-999, 5, -3]] as const) {
      const g = skyGradient({ r: 0.5, g: 0.6, b: 0.7 }, args[0], args[1], args[2], 0);
      expect(g.horizon).toEqual(g.fog);
      for (const c of [g.fog, g.zenith]) expect(Number.isFinite(c.r + c.g + c.b)).toBe(true);
    }
    expect(moonDiscLit(NaN, NaN, NaN)).toBe(false);
    for (const seed of [0, NaN, Infinity]) {
      for (const lobe of cloudLobes(seed)) {
        expect(Number.isFinite(lobe.x + lobe.y + lobe.r + lobe.a)).toBe(true);
      }
      expect(Number.isFinite(cloudTint(seed))).toBe(true);
    }
  });

  it('car far LOD envelope scales bounded for every variant incl hostile', () => {
    for (const v of [0, 1, 2, 3, 4, -1, NaN, 99]) {
      const s = carFarScale(v);
      for (const x of s) {
        expect(Number.isFinite(x)).toBe(true);
        expect(x).toBeGreaterThan(0.85);
        expect(x).toBeLessThan(1.15);
      }
    }
  });
});
