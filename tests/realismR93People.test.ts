import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { lifeVariation } from '../src/scene/castRealism';
import { blinkAmount, closeUpPose, gazeAt, mouthAmount } from '../src/scene/closeUpCharacter';
import { buildArchetypeAccessories, patchCastFabric, patchFaceLife, patchSkinSoft } from '../src/scene/humanModel';
import { applyTint } from '../src/scene/traffic';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import { CAST_PROFILES } from '../src/scene/castRealism';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3);
const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, unknown>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};
const arch = (id: string) => NEPALI_CAST.find((a) => a.id === id)!;

describe('R93 — seeded life variation', () => {
  it('deterministic per (archetype, seed); neighbours differ; ranges sane', () => {
    for (const a of NEPALI_CAST) {
      expect(lifeVariation(a, 5)).toEqual(lifeVariation(a, 5));
      const x = lifeVariation(a, 5), y = lifeVariation(a, 6);
      expect(x.blinkPeriod).not.toBeCloseTo(y.blinkPeriod, 3);
      for (let seed = 0; seed < 40; seed++) {
        const l = lifeVariation(a, seed);
        expect(l.blinkPeriod).toBeGreaterThanOrEqual(2.2);
        expect(l.blinkPeriod).toBeLessThanOrEqual(5.2);
        expect(Math.abs(l.asym)).toBeLessThanOrEqual(0.85);
        expect(l.handCurlL).toBeGreaterThanOrEqual(0.25);
        expect(l.handCurlR).toBeLessThanOrEqual(0.8);
        expect(l.hairVolume).toBeGreaterThanOrEqual(0.85);
        expect(l.hairVolume).toBeLessThanOrEqual(1.2);
      }
    }
    expect(Number.isFinite(lifeVariation(arch('hoodieYouth'), Number.NaN).blinkPeriod)).toBe(true);
  });

  it('blink: mostly open, fully closes briefly each period, double-blink subset exists', () => {
    let doubles = 0;
    for (let seed = 0; seed < 60; seed++) {
      const l = lifeVariation(arch('kurtaWoman'), seed);
      if (l.doubleBlink) doubles++;
      let closed = 0, open = 0, max = 0;
      for (let t = 0; t < l.blinkPeriod; t += 0.01) {
        const b = blinkAmount(t, l);
        expect(b).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(1);
        if (b > 0.9) closed++; if (b === 0) open++;
        max = Math.max(max, b);
      }
      expect(max).toBe(1); // actually closes
      expect(closed).toBeLessThan(40); // briefly (<0.4 s incl. double)
      expect(open).toBeGreaterThan(l.blinkPeriod * 50); // mostly open
    }
    expect(doubles).toBeGreaterThan(5); expect(doubles).toBeLessThan(45);
    expect(blinkAmount(Number.NaN, lifeVariation(arch('police'), 1))).toBe(0);
  });

  it('gaze steps between held targets (still during hold, bounded)', () => {
    const l = lifeVariation(arch('vendor'), 3);
    const a = gazeAt(3.0, l), b = gazeAt(4.5, l); // same 2.6 s hold window (2.6-5.2)
    expect(a.yaw).toBeCloseTo(b.yaw, 6); // held, not drifting
    const yaws = new Set<string>();
    for (let t = 0; t < 40; t += 1.3) {
      const g = gazeAt(t, l);
      expect(Math.abs(g.yaw)).toBeLessThanOrEqual(0.2);
      expect(g.pitch).toBeGreaterThanOrEqual(-0.06);
      expect(g.pitch).toBeLessThanOrEqual(0.1);
      yaws.add(g.yaw.toFixed(3));
    }
    expect(yaws.size).toBeGreaterThan(5); // actually looks around
    // Neighbours look at different things.
    expect(gazeAt(10, lifeVariation(arch('vendor'), 4)).yaw)
      .not.toBeCloseTo(gazeAt(10, l).yaw, 3);
  });

  it('mouth: silent when not talking, irregular syllables with pauses when talking', () => {
    const l = lifeVariation(arch('shopkeeper'), 2);
    expect(mouthAmount(5, l, 0)).toBe(0);
    let max = 0, quiet = 0, n = 0;
    for (let t = 0; t < 30; t += 0.02) {
      const m = mouthAmount(t, l, 1);
      expect(m).toBeGreaterThanOrEqual(0); expect(m).toBeLessThanOrEqual(1);
      max = Math.max(max, m); if (m < 0.1) quiet++; n++;
    }
    expect(max).toBeGreaterThan(0.6); // mouth really opens
    expect(quiet / n).toBeGreaterThan(0.05); // phrase pauses exist
    expect(mouthAmount(5, l, 0.5)).toBeCloseTo(mouthAmount(5, l, 1) * 0.5, 6);
  });
});

describe('R93 — pose: asymmetry, pelvis, wrists', () => {
  it('gait asymmetry is seeded and bounded; symmetric without life', () => {
    const sym = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null });
    const sym2 = closeUpPose({ time: 0, speed: 1.3, phase: 0.75, greeting: null });
    expect(Math.abs(sym.shoulderL)).toBeCloseTo(Math.abs(sym2.shoulderR), 6);
    let asymmetric = 0;
    for (let seed = 0; seed < 30; seed++) {
      const l = lifeVariation(arch('worker'), seed);
      const p = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null }, CAST_PROFILES.worker, l);
      const q = closeUpPose({ time: 0, speed: 1.3, phase: 0.75, greeting: null }, CAST_PROFILES.worker, l);
      if (Math.abs(Math.abs(p.shoulderL) - Math.abs(q.shoulderR)) > 0.002) asymmetric++;
      // Asymmetry stays a hint, never a limp.
      expect(Math.abs(p.shoulderL)).toBeLessThan(Math.abs(sym.shoulderL) * 1.12);
    }
    expect(asymmetric).toBeGreaterThan(20);
  });

  it('pelvis counter-yaws/rolls, wrists lag, toe-off lobe present, all bounded', () => {
    const l = lifeVariation(arch('hoodieYouth'), 7);
    const p = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null }, CAST_PROFILES.hoodieYouth, l);
    const q = closeUpPose({ time: 0, speed: 1.3, phase: 0.75, greeting: null }, CAST_PROFILES.hoodieYouth, l);
    expect(Math.sign(p.hipsYaw)).toBe(-Math.sign(q.hipsYaw));
    expect(Math.sign(p.hipsYaw)).toBe(-Math.sign(p.chestYaw)); // counter to chest
    expect(Math.abs(p.wristL)).toBeGreaterThan(0.01);
    const idle = closeUpPose({ time: 1, speed: 0, phase: 0, greeting: null }, CAST_PROFILES.hoodieYouth, l);
    expect(Math.abs(idle.hipsYaw)).toBe(0);
    expect(idle.wristL).toBeLessThan(0); // relaxed droop at rest
    for (const a of NEPALI_CAST) {
      for (let ph = 0; ph < 1; ph += 0.1) {
        const pose = closeUpPose({ time: ph * 3, speed: 2.5, phase: ph, greeting: null }, CAST_PROFILES[a.id], lifeVariation(a, 3));
        for (const v of Object.values(pose)) expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(pose.hipsYaw), a.id).toBeLessThan(0.08);
        expect(Math.abs(pose.wristL), a.id).toBeLessThan(0.3);
        expect(Math.abs(pose.headYaw), a.id).toBeLessThan(0.25);
      }
    }
  });

  it('greeting hands: namaste wrists press, wave wrist flicks', () => {
    const namaste = closeUpPose({ time: 1.2, speed: 0, phase: 0, greeting: 1.2 }, CAST_PROFILES.elderTopi, lifeVariation(arch('elderTopi'), 1));
    expect(namaste.wristL).toBeGreaterThan(0.4);
    expect(namaste.wristR).toBeGreaterThan(0.4);
    const flicks = [1.0, 1.22, 1.45].map((t) =>
      closeUpPose({ time: t, speed: 0, phase: 0, greeting: t }, CAST_PROFILES.hoodieYouth).wristR);
    expect(Math.max(...flicks) - Math.min(...flicks)).toBeGreaterThan(0.4);
  });
});

describe('R93 — face/hand/hair geometry + shaders', () => {
  it('every archetype: eyelids/nostril wings/thumb segments bounded tris, neighbours differ', () => {
    for (const a of NEPALI_CAST) {
      const parts = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 4);
      const total = parts.reduce((n, p) => n + tris(p.mesh.geometry), 0);
      expect(total, a.id).toBeGreaterThan(600);
      expect(total, a.id).toBeLessThan(2700); // R93 additions stay small (+~72/body)
      const head = parts.find((p) => p.anchor === 'head')!;
      // Face-life uniform wired on the head material only.
      expect((head.mesh.material as THREE.MeshStandardMaterial).userData.faceLife, a.id).toBeDefined();
      expect((head.mesh.material as THREE.MeshStandardMaterial).customProgramCacheKey()).toContain('face93');
    }
    // Seeded hand curl / hair volume: same archetype, different seed,
    // different accessory vertex positions.
    const pos = (seed: number) => {
      const parts = buildArchetypeAccessories(arch('hoodieYouth'), '#334155', '#1f2937', 1.72, seed);
      const wrist = parts.find((p) => p.anchor === 'wristR')!;
      const arr = wrist.mesh.geometry.getAttribute('position').array;
      return Array.from(arr.slice(arr.length - 600)); // thumb/finger verts (cuff rings are seed-invariant)
    };
    expect(pos(1)).not.toEqual(pos(2));
  });

  it('face-life + skin + fabric patches compile with masks/uniforms, idempotent', () => {
    const head = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchCastFabric(head, 0.18, 1.23);
    const u = patchFaceLife(head, 1.01);
    expect(patchFaceLife(head, 1.01)).toBe(u); // idempotent
    const hs = compile(head);
    expect(hs.vertexShader).toContain('uFaceLife');
    expect(hs.vertexShader).toContain('eyeM');
    expect(hs.vertexShader).toContain('mouthM');
    expect(hs.uniforms.uFaceLife).toBe(u);
    expect(hs.fragmentShader).toContain('uFabPhase');
    expect(hs.fragmentShader).toContain('drape');

    const skin = new THREE.MeshStandardMaterial();
    patchSkinSoft(skin);
    const ss = compile(skin);
    expect(ss.fragmentShader).toContain('skinFres'); // translucency rim
    expect(ss.fragmentShader).toContain('roughnessFactor = clamp'); // sheen variation
    expect(skin.roughness).toBeGreaterThanOrEqual(0.62); // still matte floor
  });

  it('instanced walkers blink in the cloth shader; wiring present in humanModel', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('blinkPeriod');
    expect(s.fragmentShader).toContain('uTime');
    expect(s.uniforms.uTime).toBeDefined();
    const human = readFileSync(new URL('../src/scene/humanModel.ts', import.meta.url), 'utf8');
    expect(human).toContain('blinkAmount(t, life)');
    expect(human).toContain('hipsBone?.rotateY(pose.hipsYaw)');
    expect(human).toContain('wristL?.rotateX(pose.wristL)');
    expect(human).toContain('patchFaceLife(accMat, k)');
  });
});
