import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { greyBlendHex, lifeVariation, CAST_PROFILES } from '../src/scene/castRealism';
import {
  closeUpPose, fidgetAt, listenerNod, seatBlendStep, slopePitchFor, talkTurn,
} from '../src/scene/closeUpCharacter';
import {
  buildArchetypeAccessories, patchClothSway, patchEyeWetness, patchFaceLife,
} from '../src/scene/humanModel';
import { browseMotion, occupantBlink } from '../src/scene/interiors';
import { applyTint } from '../src/scene/traffic';
import { NEPALI_CAST } from '../src/scene/nepaliCast';

const arch = (id: string) => NEPALI_CAST.find((a) => a.id === id)!;
const tris = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3);
const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, unknown>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R99 — posture / age / fade variation', () => {
  it('neighbours differ in posture; ranges bounded; age gates hold', () => {
    for (const a of NEPALI_CAST) {
      const x = lifeVariation(a, 5), y = lifeVariation(a, 6);
      expect(x.stoopJitter).not.toBeCloseTo(y.stoopJitter, 4);
      expect(x.headTilt).not.toBeCloseTo(y.headTilt, 4);
      for (let seed = 0; seed < 40; seed++) {
        const l = lifeVariation(a, seed);
        expect(Math.abs(l.stoopJitter)).toBeLessThanOrEqual(0.03);
        expect(Math.abs(l.headTilt)).toBeLessThanOrEqual(0.045);
        expect(Math.abs(l.shoulderDrop)).toBeLessThanOrEqual(0.05);
        expect(l.greyMix).toBeGreaterThanOrEqual(0);
        expect(l.greyMix).toBeLessThanOrEqual(1);
        expect(l.bounceScale).toBeGreaterThanOrEqual(0.78);
        expect(l.bounceScale).toBeLessThanOrEqual(1.15);
        expect(l.fadeAmt).toBeGreaterThanOrEqual(0);
        expect(l.fadeAmt).toBeLessThanOrEqual(0.22);
        if (a.age === 'child' || a.age === 'youth') expect(l.greyMix).toBe(0);
        if (a.age === 'older') expect(l.greyMix).toBeGreaterThanOrEqual(0.55);
        if (a.age === 'adult') expect(l.greyMix).toBeLessThanOrEqual(0.42);
      }
    }
    const hostile = lifeVariation(arch('hoodieYouth'), Number.NaN);
    expect(Number.isFinite(hostile.stoopJitter)).toBe(true);
    expect(Number.isFinite(hostile.greyMix)).toBe(true);
  });

  it('greyBlendHex: identity at 0, grey at 1, hostile-safe', () => {
    expect(greyBlendHex('#1e150f', 0)).toBe('#1e150f');
    expect(greyBlendHex('#1e150f', 1)).toBe('#b8b2a6');
    const mid = greyBlendHex('#000000', 0.5);
    expect(mid).toMatch(/^#[0-9a-f]{6}$/);
    expect(greyBlendHex('#1e150f', Number.NaN)).toBe('#1e150f');
    expect(greyBlendHex('nope', 0.5)).toBe('#1e150f');
    expect(greyBlendHex('#1e150f', 99)).toBe('#b8b2a6');
  });

  it('pose carries posture: neighbours differ at rest, headRoll bounded', () => {
    const a = arch('kurtaWoman');
    const p1 = closeUpPose({ time: 3, speed: 0, phase: 0, greeting: null },
      CAST_PROFILES[a.id], lifeVariation(a, 5));
    const p2 = closeUpPose({ time: 3, speed: 0, phase: 0, greeting: null },
      CAST_PROFILES[a.id], lifeVariation(a, 6));
    expect(p1.chestPitch).not.toBeCloseTo(p2.chestPitch, 4);
    expect(p1.headRoll).not.toBeCloseTo(p2.headRoll, 4);
    for (let t = 0; t < 30; t += 0.37) {
      const p = closeUpPose({ time: t, speed: 0, phase: 0, greeting: null },
        CAST_PROFILES[a.id], lifeVariation(a, 5));
      expect(Math.abs(p.headRoll)).toBeLessThan(0.16);
      expect(Number.isFinite(p.chestPitch)).toBe(true);
    }
    // No life = neutral head roll (R93 behaviour preserved).
    expect(closeUpPose({ time: 3, speed: 0, phase: 0, greeting: null }).headRoll).toBe(0);
  });
});

describe('R99 — conversation turn-taking / listener / fidget', () => {
  it('pair members are exact complements: one speaks at a time', () => {
    for (let t = 0; t < 27; t += 0.13) {
      const a = talkTurn(t, 0), b = talkTurn(t, 0.5);
      expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThanOrEqual(1);
      expect(a + b).toBeCloseTo(1, 6);
      expect(Math.min(a, b)).toBeLessThan(0.5);
    }
    // Each side gets real speaking and listening stretches.
    let speak = 0, listen = 0;
    for (let t = 0; t < 9; t += 0.05) {
      if (talkTurn(t, 0) > 0.9) speak++;
      if (talkTurn(t, 0) < 0.1) listen++;
    }
    expect(speak).toBeGreaterThan(40);
    expect(listen).toBeGreaterThan(40);
    expect(talkTurn(Number.NaN, 0)).toBe(0);
    expect(talkTurn(1, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('listener nods occasionally, bounded, hostile-safe', () => {
    const life = lifeVariation(arch('elderTopi'), 3);
    let nodding = 0, still = 0;
    for (let t = 0; t < 60; t += 0.05) {
      const n = listenerNod(t, life);
      expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(1);
      if (n > 0.3) nodding++; else still++;
    }
    expect(nodding).toBeGreaterThan(10);
    expect(still).toBeGreaterThan(nodding); // mostly still, not a metronome
    expect(listenerNod(Number.NaN, life)).toBe(0);
  });

  it('fidget: occasional, bounded, mostly still', () => {
    const life = lifeVariation(arch('worker'), 7);
    let active = 0, total = 0;
    for (let t = 0; t < 220; t += 0.1) {
      const f = fidgetAt(t, life);
      expect(Math.abs(f.headTilt)).toBeLessThanOrEqual(0.06);
      expect(f.armLift).toBeGreaterThanOrEqual(0);
      expect(f.armLift).toBeLessThanOrEqual(0.16);
      if (f.armLift > 0.01) active++;
      total++;
    }
    expect(active).toBeGreaterThan(0);
    expect(active / total).toBeLessThan(0.2);
    expect(fidgetAt(Number.NaN, life)).toEqual({ headTilt: 0, armLift: 0 });
  });
});

describe('R99 — slope + seated transition', () => {
  it('slopePitchFor bounded and hostile-safe', () => {
    expect(slopePitchFor(0, 0.8)).toBe(0);
    expect(slopePitchFor(0.08, 0.8)).toBeGreaterThan(0.09);
    expect(slopePitchFor(-0.08, 0.8)).toBeLessThan(-0.09);
    expect(slopePitchFor(10, 0.8)).toBe(0.4);
    expect(slopePitchFor(-10, 0.8)).toBe(-0.4);
    expect(slopePitchFor(Number.NaN, 0.8)).toBe(0);
    expect(slopePitchFor(0.1, 0)).toBe(0);
    expect(slopePitchFor(0.1, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('pose adapts ankles/chest/head to slope; flat = unchanged', () => {
    const flat = closeUpPose({ time: 1, speed: 1.3, phase: 0.25, greeting: null, slope: 0 });
    const up = closeUpPose({ time: 1, speed: 1.3, phase: 0.25, greeting: null, slope: 0.2 });
    const down = closeUpPose({ time: 1, speed: 1.3, phase: 0.25, greeting: null, slope: -0.2 });
    expect(up.ankleL).toBeGreaterThan(flat.ankleL);
    expect(down.ankleL).toBeLessThan(flat.ankleL);
    expect(up.chestPitch).toBeGreaterThan(flat.chestPitch);
    expect(up.headPitch).toBeLessThan(flat.headPitch);
    const hostile = closeUpPose({ time: 1, speed: 1.3, phase: 0.25, greeting: null, slope: Number.NaN });
    expect(hostile.ankleL).toBeCloseTo(flat.ankleL, 9);
    const idleSlope = closeUpPose({ time: 1, speed: 0, phase: 0, greeting: null, slope: 0.3 });
    expect(idleSlope.ankleL).toBeCloseTo(
      closeUpPose({ time: 1, speed: 0, phase: 0, greeting: null }).ankleL, 9);
  });

  it('seatBlendStep eases, reaches target, hostile-safe', () => {
    let b = 0;
    for (let i = 0; i < 60; i++) b = seatBlendStep(b, 1, 1 / 60);
    expect(b).toBe(1);
    let c = 1;
    for (let i = 0; i < 60; i++) c = seatBlendStep(c, 0, 1 / 60);
    expect(c).toBe(0);
    expect(seatBlendStep(0, 1, 1 / 60)).toBeLessThan(0.05); // no snap
    expect(seatBlendStep(Number.NaN, 1, 0.016)).toBeGreaterThanOrEqual(0);
    expect(seatBlendStep(0.5, Number.NaN, 0.016)).toBeLessThan(0.5);
    expect(seatBlendStep(0.5, 1, Number.NaN)).toBe(0.5);
    expect(seatBlendStep(0.5, 1, -1)).toBe(0.5);
  });
});

describe('R99 — close-up geometry + shaders', () => {
  it('every archetype: teeth/ear/palm/flyaway detail bounded tris', () => {
    for (const a of NEPALI_CAST) {
      const accs = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 5);
      const total = accs.reduce((s, x) => s + tris(x.mesh.geometry), 0);
      expect(total).toBeGreaterThan(900);
      expect(total).toBeLessThan(3200); // cast scene only, bench-excluded
      const head = accs.find((x) => x.anchor === 'head')!;
      const pos = head.mesh.geometry.getAttribute('position');
      const col = head.mesh.geometry.getAttribute('color');
      // Mouth interior present: dark cavity + pale teeth colours
      // behind the lips (z > -0.052k), finite everywhere.
      let cavity = 0, teeth = 0;
      const k = a.height / 1.7;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        const y = pos.getY(i) / k, z = pos.getZ(i) / k;
        if (y > 0.02 && y < 0.06 && z > -0.052 && z < -0.04) {
          if (col.getX(i) < 0.12) cavity++;
          if (col.getX(i) > 0.55 && col.getY(i) > 0.5) teeth++;
        }
      }
      expect(cavity).toBeGreaterThan(0);
      expect(teeth).toBeGreaterThan(0);
    }
  });

  it('neighbours differ in built geometry (posture-age seeds reach mesh)', () => {
    const a = arch('worker');
    const g5 = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 5);
    const g6 = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 6);
    const sum = (accs: typeof g5) => accs.reduce((s, x) => {
      const p = x.mesh.geometry.getAttribute('position');
      let v = 0;
      for (let i = 0; i < p.count; i += 17) v += p.getX(i) + p.getY(i);
      return s + v;
    }, 0);
    expect(sum(g5)).not.toBeCloseTo(sum(g6), 3);
  });

  it('eye wetness + lip sheen + cloth sway shaders compile with tokens', () => {
    const eye = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    patchEyeWetness(eye);
    expect(eye.roughness).toBe(0.14);
    expect(eye.metalness).toBe(0);
    const es = compile(eye);
    expect(es.fragmentShader).toContain('catch99');
    expect(es.fragmentShader).toContain('eyeFres');
    expect(eye.customProgramCacheKey()).toContain('eye99');
    patchEyeWetness(eye); // idempotent
    expect(compile(eye).fragmentShader.match(/catch99/g)!.length).toBe(2);

    const face = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    patchFaceLife(face, 1);
    const fs = compile(face);
    expect(fs.fragmentShader).toContain('lipM');
    expect(fs.vertexShader).toContain('eyeM'); // R93 blink kept
    expect(face.customProgramCacheKey()).toContain('lip99');

    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true });
    const u = patchClothSway(cloth, 1, 1.2);
    expect(u.value).toBe(0);
    const cs = compile(cloth);
    expect(cs.vertexShader).toContain('swayDepth');
    expect(cs.uniforms.uSwayTime).toBe(u);
    expect(cloth.customProgramCacheKey()).toContain('sway99');
    expect(patchClothSway(cloth, 1, 9)).toBe(u); // idempotent
  });

  it('walker face shader gains catchlight + lip tint, blink kept', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTint(mat, true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('catch99');
    expect(s.fragmentShader).toContain('lip');
    expect(s.fragmentShader).toContain('blinkPeriod'); // R93 kept
  });
});

describe('R99 — interior occupants', () => {
  it('browseMotion dwells and walks, bounded, hostile-safe', () => {
    let dwell = 0, moving = 0;
    for (let t = 0; t < 16; t += 0.1) {
      const b = browseMotion(t);
      expect(Math.abs(b.offset)).toBeLessThanOrEqual(1.1);
      expect(b.moving).toBeGreaterThanOrEqual(0);
      expect(b.moving).toBeLessThanOrEqual(1);
      if (b.moving === 0) dwell++; else moving++;
    }
    expect(dwell).toBeGreaterThan(moving); // mostly browsing, not sliding
    expect(browseMotion(0).offset).toBe(-1.1);
    expect(browseMotion(10).offset).toBe(1.1);
    expect(browseMotion(Number.NaN)).toEqual({ offset: 0, moving: 0 });
  });

  it('occupantBlink closes briefly per period, seeded, hostile-safe', () => {
    let closed = 0, open = 0;
    for (let t = 0; t < 30; t += 0.01) {
      const b = occupantBlink(t, 1234);
      expect(b).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(1);
      if (b > 0.9) closed++; if (b === 0) open++;
    }
    expect(closed).toBeGreaterThan(0);
    expect(open).toBeGreaterThan(2000);
    expect(occupantBlink(Number.NaN, 1)).toBe(0);
    expect(occupantBlink(1, Number.NaN)).toBe(0);
  });
});

describe('R99 — wiring (source tokens)', () => {
  it('people: turn-taking, head tracking, slope feed; human: listen/seat/sway', () => {
    const people = readFileSync('src/scene/people.ts', 'utf8');
    expect(people).toContain('talkTurn');
    expect(people).toContain("'listen'");
    expect(people).toContain('conversing');
    expect(people).toContain('slopePitchFor');
    const human = readFileSync('src/scene/humanModel.ts', 'utf8');
    expect(human).toContain('listenerNod');
    expect(human).toContain('seatBlendStep');
    expect(human).toContain('patchClothSway');
    expect(human).toContain('patchEyeWetness');
    expect(human).toContain('greyBlendHex');
    const interiors = readFileSync('src/scene/interiors.ts', 'utf8');
    expect(interiors).toContain('occupant-eyelids');
    expect(interiors).toContain('browseMotion');
    // Ground truth: police stays plain, no insignia text added.
    expect(human).toContain('plain badge disc, no insignia');
  });
});
