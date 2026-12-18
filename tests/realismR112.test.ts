import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { castVariation } from '../src/scene/castRealism';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import {
  buildArchetypeAccessories, greyFleckShare, hemDustAt,
  patchCastFabric, patchClothSway, patchFaceLife, patchHairStrands, teethDetailAt,
} from '../src/scene/humanModel';
import { glanceDownAt } from '../src/scene/closeUpCharacter';
import { lifeVariation } from '../src/scene/castRealism';
import {
  barkCharacter, crownMorphProfile, fruitProfile, patchBarkTone,
  patchCrownSway, patchFoliageTone,
} from '../src/scene/visualPatches';
import { createHuman, HUMAN_PRESETS } from '../src/scene/walker';
import { applyTint, applyVehicleDetail } from '../src/scene/traffic';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R112 — people deep detail', () => {
  it('stubble: adult/older men only, seeded subset, neighbours differ', () => {
    let stubbled = 0, eligible = 0;
    for (const a of NEPALI_CAST) {
      for (let seed = 0; seed < 40; seed++) {
        const v = castVariation(a, seed);
        if (a.female || a.age === 'child' || a.age === 'youth') {
          expect(v.stubble).toBe(false);
        } else {
          eligible++;
          if (v.stubble) stubbled++;
        }
      }
    }
    expect(eligible).toBeGreaterThan(0);
    expect(stubbled / eligible).toBeGreaterThan(0.25);
    expect(stubbled / eligible).toBeLessThan(0.65);
  });

  it('greyFleckShare / hemDustAt: bounded, monotone, hostile-safe', () => {
    expect(greyFleckShare(0)).toBe(0);
    expect(greyFleckShare(1)).toBeCloseTo(0.55, 6);
    expect(greyFleckShare(Number.NaN)).toBe(0);
    expect(greyFleckShare(5)).toBeCloseTo(0.55, 6);
    expect(hemDustAt(0)).toBe(1);
    expect(hemDustAt(0.34)).toBe(0);
    expect(hemDustAt(1)).toBe(0);
    expect(hemDustAt(Number.NaN)).toBe(0);
    expect(hemDustAt(0.1)).toBeGreaterThan(hemDustAt(0.25));
  });

  it('teethDetailAt: stripes inside teeth band only, gum at top', () => {
    // Stripe centres at x = n * 0.0052.
    expect(teethDetailAt(0, 0.04).stripe).toBeGreaterThan(0.9);
    expect(teethDetailAt(0.0026, 0.04).stripe).toBeLessThan(0.1); // tooth middle
    expect(teethDetailAt(0.03, 0.04).stripe).toBe(0); // outside mouth
    expect(teethDetailAt(0, 0.02).stripe).toBe(0); // below teeth
    expect(teethDetailAt(0, 0.048).gum).toBeGreaterThan(0.5);
    expect(teethDetailAt(0, 0.035).gum).toBe(0);
    expect(teethDetailAt(Number.NaN, 0.04)).toEqual({ stripe: 0, gum: 0 });
  });

  it('glanceDownAt: bounded envelope, sometimes active, hostile-safe', () => {
    const life = lifeVariation(NEPALI_CAST[0], 7);
    let active = 0;
    for (let t = 0; t < 400; t += 0.1) {
      const g = glanceDownAt(t, life);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      if (g > 0.3) active++;
    }
    expect(active).toBeGreaterThan(0);
    expect(active).toBeLessThan(4000 * 0.3);
    expect(glanceDownAt(Number.NaN, life)).toBe(0);
  });

  it('people shaders carry R112 detail, no literal template text', () => {
    const hair = new THREE.MeshStandardMaterial();
    patchHairStrands(hair, 3, 0.6);
    const hs = compile(hair);
    expect(hs.fragmentShader).toContain('greyFleck');
    expect(hs.fragmentShader).not.toContain('${');

    const cloth = new THREE.MeshStandardMaterial();
    patchCastFabric(cloth, 0.5, 1, 0.1, 1);
    const cs = compile(cloth);
    expect(cs.fragmentShader).toContain('uFabDust');
    expect(cs.fragmentShader).not.toContain('${');

    const face = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchFaceLife(face, 1);
    const fs = compile(face);
    expect(fs.fragmentShader).toContain('tStripe');
    expect(fs.fragmentShader).toContain('tGum');
    expect(fs.fragmentShader).not.toContain('${');

    const sway = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchClothSway(sway, 1, 0.5, 'hair');
    const ss = compile(sway);
    expect(ss.vertexShader).toContain('ponytail/bun sway');
    expect(ss.vertexShader).not.toContain('${');
  });

  it('accessories: head sway uniform wired, geometry bounded', () => {
    const a = NEPALI_CAST.find((c) => c.id === 'kurtaWoman')!;
    const accs = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 5);
    const head = accs.find((x) => x.anchor === 'head')!;
    const mat = head.mesh.material as THREE.MeshStandardMaterial;
    expect(mat.userData.clothSway).toBeDefined();
    expect(mat.userData.faceLife).toBeDefined();
    for (const acc of accs) {
      const tris = acc.mesh.geometry.getAttribute('position').count / 3;
      expect(tris).toBeGreaterThan(0);
      expect(tris).toBeLessThan(6000);
    }
  });

  it('walker: face/hands/shoes completed (mouth, grooves, laces)', () => {
    const count = (g: THREE.Object3D) => {
      let n = 0;
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
      return n;
    };
    // Baseline pre-R112 was ~46 parts for the boy preset shape;
    // R112 adds mouth/lip/lashes/cheeks/grooves/laces/toe caps.
    expect(count(createHuman(HUMAN_PRESETS.boy))).toBeGreaterThan(58);
    expect(count(createHuman(HUMAN_PRESETS.shortWoman))).toBeGreaterThan(52);
  });
});

describe('R112 — vegetation deep detail', () => {
  it('fruitProfile / barkCharacter: subset shares, hostile-safe', () => {
    let fruit = 0, moss = 0, lichen = 0, vine = 0;
    const N = 600;
    for (let i = 0; i < N; i++) {
      const x = i * 13.7 - 3000, z = i * -7.3 + 1500;
      if (fruitProfile(x, z).fruiting) fruit++;
      const b = barkCharacter(x, z);
      if (b.moss) moss++;
      if (b.lichen) lichen++;
      if (b.vine) vine++;
    }
    expect(fruit / N).toBeGreaterThan(0.04);
    expect(fruit / N).toBeLessThan(0.22);
    expect(moss / N).toBeGreaterThan(0.3);
    expect(lichen / N).toBeGreaterThan(0.2);
    expect(vine / N).toBeGreaterThan(0.06);
    expect(vine / N).toBeLessThan(0.32);
    expect(fruitProfile(Number.NaN, Number.POSITIVE_INFINITY).h).toBeGreaterThanOrEqual(0);
    expect(() => barkCharacter(Number.NaN, Number.NaN)).not.toThrow();
  });

  it('crownMorphProfile lean: bounded, neighbours differ, hostile-safe', () => {
    const a = crownMorphProfile(10, 20), b = crownMorphProfile(14, 20);
    expect(a.leanX !== b.leanX || a.leanZ !== b.leanZ).toBe(true);
    for (let i = 0; i < 80; i++) {
      const p = crownMorphProfile(i * 7.3 - 200, i * -3.1 + 90);
      expect(Math.hypot(p.leanX, p.leanZ)).toBeLessThanOrEqual(1.0001);
    }
    const hostile = crownMorphProfile(Number.NaN, Number.POSITIVE_INFINITY);
    for (const v of Object.values(hostile)) expect(Number.isFinite(v)).toBe(true);
  });

  it('foliage shader: R112 detail present, frond template bug fixed', () => {
    const crown = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(crown, 2.2, 3.5, 1, 0.35, 1);
    const s = compile(crown);
    // Regression: R111 shipped a literal ${f(strength)} in GLSL.
    expect(s.fragmentShader).not.toContain('${');
    expect(s.fragmentShader).toContain('folFlush');
    expect(s.fragmentShader).toContain('folFruit');
    expect(s.fragmentShader).toContain('folShimmer');
    expect(s.fragmentShader).toContain('folLeafScale');
    expect(s.fragmentShader).toContain('folFrond');
    expect(crown.customProgramCacheKey()).toContain('veg112');

    const tuft = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(tuft, -0.05, 0.55, 1, 0.6);
    const ts = compile(tuft);
    expect(ts.fragmentShader).toContain('folStraw');
    expect(ts.fragmentShader).toContain('folSeed');
    expect(ts.fragmentShader).not.toContain('folFruit');

    const palm = new THREE.MeshLambertMaterial();
    patchFoliageTone(palm, 6.4, 1.6, 0.85, 0.5, 0);
    const ps = compile(palm);
    expect(ps.fragmentShader).toContain('folSkirt');
    expect(ps.fragmentShader).not.toContain('${');
  });

  it('bark + sway shaders: character detail, node bulge, crown lean', () => {
    const trunk = new THREE.MeshLambertMaterial();
    patchBarkTone(trunk);
    const s = compile(trunk);
    expect(s.fragmentShader).toContain('moss');
    expect(s.fragmentShader).toContain('lichen');
    expect(s.fragmentShader).toContain('knot');
    expect(s.fragmentShader).toContain('vine');
    expect(s.vertexShader).toContain('nodeBulge');
    expect(s.fragmentShader).not.toContain('${');
    expect(s.vertexShader).not.toContain('${');

    const crown = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchCrownSway(crown);
    const cs = compile(crown);
    expect(cs.vertexShader).toContain('morphLeanAng');
    expect(cs.vertexShader).not.toContain('${');
    expect(crown.customProgramCacheKey()).toContain('lean112');
  });

  it('vehicle detail shader: R111 bead-line literal template fixed', () => {
    const mat = applyVehicleDetail(
      applyTint(new THREE.MeshStandardMaterial(), false), 'car', true, 0);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('beadLine');
    expect(s.fragmentShader).not.toContain('${');
    expect(s.vertexShader).not.toContain('${');
  });
});
