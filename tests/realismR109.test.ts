import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { faceVariation, lifeVariation } from '../src/scene/castRealism';
import {
  buildArchetypeAccessories, patchHairStrands, patchSkinSoft,
} from '../src/scene/humanModel';
import { applyTint, bicyclePedalState, gradeAtPath } from '../src/scene/traffic';
import { palmVariation } from '../src/scene/landscape';
import { patchFoliageTone } from '../src/scene/visualPatches';
import { dustSpraySmoke } from '../src/scene/rideFeel';
import { EnvParticlePool } from '../src/scene/envInteractions';
import { NEPALI_CAST } from '../src/scene/nepaliCast';

const arch = (id: string) => NEPALI_CAST.find((a) => a.id === id)!;
const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R109 — seeded face/hand proportions', () => {
  it('neighbours differ; ranges bounded; children narrower; hostile-safe', () => {
    for (const a of NEPALI_CAST) {
      const x = faceVariation(a, 5), y = faceVariation(a, 6);
      expect(x.noseW).not.toBeCloseTo(y.noseW, 4);
      expect(x.skinSeed).not.toBeCloseTo(y.skinSeed, 4);
      for (let seed = 0; seed < 40; seed++) {
        const f = faceVariation(a, seed);
        expect(f.noseW).toBeGreaterThanOrEqual(0.84);
        expect(f.noseW).toBeLessThanOrEqual(1.16);
        expect(f.lipFull).toBeGreaterThanOrEqual(0.78);
        expect(f.lipFull).toBeLessThanOrEqual(1.22);
        expect(Math.abs(f.eyeGap)).toBeLessThanOrEqual(0.0022);
        for (const j of [...f.fingerJitterL, ...f.fingerJitterR]) {
          expect(j).toBeGreaterThanOrEqual(0.93);
          expect(j).toBeLessThanOrEqual(1.07);
        }
        if (a.age === 'child') expect(Math.abs(f.noseW - 1)).toBeLessThanOrEqual(0.09);
      }
    }
    const hostile = faceVariation(arch('hoodieYouth'), Number.NaN);
    expect(Number.isFinite(hostile.noseW)).toBe(true);
    expect(Number.isFinite(hostile.skinSeed)).toBe(true);
    // Earlier life fields untouched by the new salts.
    expect(lifeVariation(arch('worker'), 5).blinkPeriod)
      .toBe(lifeVariation(arch('worker'), 5).blinkPeriod);
  });

  it('built head/hand geometry differs between neighbour seeds, tris unchanged', () => {
    const a = arch('worker');
    const build = (seed: number) => buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, seed);
    const g5 = build(5), g6 = build(6);
    const tris = (accs: typeof g5) => accs.reduce((s, x) => {
      const g = x.mesh.geometry;
      return s + (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3);
    }, 0);
    // Proportion scales only (R109); ROUND 112 seeded stubble may
    // add its jaw band (84 tris) on one seed but not the other.
    expect(Math.abs(tris(g5) - tris(g6))).toBeLessThanOrEqual(84);
    const headSum = (accs: typeof g5) => {
      const p = accs.find((x) => x.anchor === 'head')!.mesh.geometry.getAttribute('position');
      let v = 0;
      for (let i = 0; i < p.count; i++) v += Math.abs(p.getX(i)) + p.getY(i) * 0.5;
      return v;
    };
    expect(headSum(g5)).not.toBeCloseTo(headSum(g6), 3);
  });

  it('skin/hair shader noise is per-person seeded (de-cloned)', () => {
    const skinA = new THREE.MeshStandardMaterial();
    const skinB = new THREE.MeshStandardMaterial();
    patchSkinSoft(skinA, 3.25);
    patchSkinSoft(skinB, 17.5);
    const sa = compile(skinA), sb = compile(skinB);
    expect(sa.fragmentShader).toContain('uSkinSeed');
    expect(sa.uniforms.uSkinSeed.value).toBe(3.25);
    expect(sb.uniforms.uSkinSeed.value).toBe(17.5);
    expect(skinA.customProgramCacheKey()).toBe(skinB.customProgramCacheKey()); // one program
    const hair = new THREE.MeshStandardMaterial();
    patchHairStrands(hair, 9.75);
    const hs = compile(hair);
    expect(hs.fragmentShader).toContain('uHairSeed');
    expect(hs.uniforms.uHairSeed.value).toBe(9.75);
    // Hostile seed falls back to 0, never NaN uniform.
    const bad = new THREE.MeshStandardMaterial();
    patchSkinSoft(bad, Number.NaN);
    expect(compile(bad).uniforms.uSkinSeed.value).toBe(0);
  });

  it('walker face layout + hand grooves in cloth shader', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyTint(mat, true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('eyeX109');
    expect(s.fragmentShader).toContain('mouthW109');
    expect(s.fragmentShader).toContain('groove');
    expect(s.fragmentShader).toContain('catch99'); // R99 kept
    expect(s.fragmentShader).toContain('blinkPeriod'); // R93 kept
    expect(mat.customProgramCacheKey()).toContain('cloth-r86-r109');
  });
});

describe('R109 — vegetation variation', () => {
  it('palmVariation: neighbours differ, bounded, deterministic, hostile-safe', () => {
    const a = palmVariation(10, 20), b = palmVariation(14, 20);
    expect(a.heightScale).not.toBeCloseTo(b.heightScale, 4);
    expect(palmVariation(10, 20)).toEqual(a);
    for (let i = 0; i < 60; i++) {
      const p = palmVariation(i * 7.3, i * -3.1);
      expect(p.lean).toBeGreaterThanOrEqual(0);
      expect(p.lean).toBeLessThanOrEqual(0.055);
      expect(p.heightScale).toBeGreaterThanOrEqual(0.88);
      expect(p.heightScale).toBeLessThanOrEqual(1.18);
      expect(p.widthScale).toBeGreaterThanOrEqual(0.9);
      expect(p.widthScale).toBeLessThanOrEqual(1.14);
      for (const t of [...p.frondTint, ...p.barkTint]) {
        expect(t).toBeGreaterThan(0.6);
        expect(t).toBeLessThan(1.35);
      }
    }
    expect(Number.isFinite(palmVariation(Number.NaN, Number.POSITIVE_INFINITY).lean)).toBe(true);
  });

  it('foliage shader gains flowering subset, dry patches kept', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(mat, 2.2, 3.5, 1, 0.35, 1);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('folBloom');
    expect(s.fragmentShader).toContain('folDry'); // R3 kept
    expect(mat.customProgramCacheKey()).toContain('bloom109');
  });

  it('palms wired: sway/foliage/bark/tints in landscape, real-mode cases', () => {
    const land = readFileSync('src/scene/landscape.ts', 'utf8');
    expect(land).toContain('palmVariation(x, z)');
    expect(land).toContain('patchCrownSway(palmCrownMat');
    expect(land).toContain('patchFoliageTone(palmCrownMat');
    expect(land).toContain('patchBarkTone(palmTrunkMat)');
    expect(land).toContain('palmCrowns.setColorAt');
    const real = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(real).toContain("case 'palm-crowns'");
    expect(real).toContain("case 'palm-trunks'");
    expect(real).toContain('bloomH'); // real-mode blossom mirror
  });
});

describe('R109 — dustSpraySmoke wiring', () => {
  it('helper behaviour the emission relies on', () => {
    const spin = dustSpraySmoke({ throttle: 1, speedMs: 6, surface: 'dirt', spin: 1 });
    const cruise = dustSpraySmoke({ throttle: 0.3, speedMs: 6, surface: 'dirt' });
    expect(spin.dust).toBeGreaterThan(cruise.dust);
    const driftDry = dustSpraySmoke({ throttle: 0.8, speedMs: 12, surface: 'asphalt', drift: 1 });
    const driftWet = dustSpraySmoke({ throttle: 0.8, speedMs: 12, surface: 'asphalt', drift: 1, wet: 1 });
    expect(driftDry.smoke).toBeGreaterThan(0.5);
    expect(driftWet.smoke).toBeLessThan(driftDry.smoke);
    expect(driftWet.spray).toBeGreaterThan(driftDry.spray);
  });

  it('smoke particle kind spawns and ages in the pooled system', () => {
    const pool = new EnvParticlePool();
    pool.spawn('smoke', 0, 0.2, 0, 0, 0, 0, 1);
    pool.update(0.016);
    expect(pool.alive).toBe(1);
    for (let i = 0; i < 40; i++) pool.update(0.1); // dt clamps per step
    expect(pool.alive).toBe(0);
  });

  it('explore emission calls dustSpraySmoke with spin/drift/slip', () => {
    const ex = readFileSync('src/scene/explore.ts', 'utf8');
    expect(ex).toContain('dustSpraySmoke({');
    expect(ex).toContain('spin: car.wheelspin01');
    expect(ex).toContain('drift: car.drift01');
    expect(ex).toContain("emit('smoke'");
    expect(ex).toContain('ride.rearSlide01');
  });
});

describe('R109 — bicyclePedal wiring', () => {
  it('pedals under power, coasts braking/downhill, effort grows with grade', () => {
    const cruise = bicyclePedalState(4, 0, 0);
    expect(cruise.pedalling).toBe(true);
    expect(cruise.cadenceRpm).toBeGreaterThan(60);
    expect(cruise.amp).toBeGreaterThan(0.3);
    const braking = bicyclePedalState(4, -1.2, 0);
    expect(braking.pedalling).toBe(false);
    expect(braking.cadenceRpm).toBe(0);
    expect(braking.amp).toBeLessThan(cruise.amp);
    const downhill = bicyclePedalState(5, 0, -0.06);
    expect(downhill.pedalling).toBe(false);
    const climb = bicyclePedalState(3, 0.2, 0.08);
    expect(climb.pedalling).toBe(true);
    expect(climb.effort).toBeGreaterThan(bicyclePedalState(3, 0.2, 0).effort);
    expect(bicyclePedalState(0, 0, 0).pedalling).toBe(false);
    const hostile = bicyclePedalState(Number.NaN, Number.NaN, Number.NaN);
    expect(Number.isFinite(hostile.amp)).toBe(true);
    expect(hostile.pedalling).toBe(false);
  });

  it('gradeAtPath is dir-aware, clamped, hostile-safe', () => {
    const path = { heights: [0, 1, 1], dist: [0, 10, 20] };
    expect(gradeAtPath(path, 5, 1)).toBeCloseTo(0.1, 6);
    expect(gradeAtPath(path, 5, -1)).toBeCloseTo(-0.1, 6);
    expect(gradeAtPath(path, 15, 1)).toBe(0);
    expect(gradeAtPath(path, Number.NaN, 1)).toBe(0);
    expect(gradeAtPath({ heights: [0, 100], dist: [0, 10] }, 5, 1)).toBe(0.35);
    expect(gradeAtPath({ heights: [], dist: [] }, 5, 1)).toBe(0);
  });

  it('traffic integrate uses cadence/coast, pack uses pedalAmp', () => {
    const tr = readFileSync('src/scene/traffic.ts', 'utf8');
    expect(tr).toContain('bicyclePedalState(v.speed, v.accel, gradeAtPath(p, v.d, v.dir))');
    expect(tr).toContain('arr[k * 3] = v.pedalAmp');
    expect(tr).not.toContain('v.pedal += pedalPhaseFor(dist)');
  });
});
