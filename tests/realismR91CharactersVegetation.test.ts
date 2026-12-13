import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { grassBladeGeometry, shrubGeometry, vegProfile, VEG_PROFILE_SCALE, treeCharacter } from '../src/scene/envRealism';
import { crownGeometry } from '../src/scene/landscape';
import { crownGeometry as realCrownGeometry } from '../src/scene/realistic';
import { patchBarkTone, patchFoliageTone } from '../src/scene/visualPatches';
import { buildArchetypeAccessories, patchCastFabric, patchHairStrands, patchSkinSoft } from '../src/scene/humanModel';
import { closeUpPose } from '../src/scene/closeUpCharacter';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import { CAST_PROFILES } from '../src/scene/castRealism';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3);
const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>',
    uniforms: {} as Record<string, unknown>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};

describe('R91 — vegetation profiles (banana/bamboo/canopy)', () => {
  it('profile is deterministic, neighbours differ, all three kinds occur', () => {
    expect(vegProfile(120, -40)).toBe(vegProfile(120, -40));
    expect(vegProfile(Number.NaN, 0)).toBe('canopy');
    const kinds = new Set<string>();
    let banana = 0, bamboo = 0, n = 0;
    for (let x = -400; x < 400; x += 7) for (let z = -400; z < 400; z += 7) {
      const p = vegProfile(x, z); kinds.add(p); n++;
      if (p === 'banana') banana++; if (p === 'bamboo') bamboo++;
    }
    expect(kinds).toEqual(new Set(['canopy', 'banana', 'bamboo']));
    // Garden plants are a minority accent, never the whole street.
    expect(banana / n).toBeGreaterThan(0.02); expect(banana / n).toBeLessThan(0.16);
    expect(bamboo / n).toBeGreaterThan(0.02); expect(bamboo / n).toBeLessThan(0.16);
  });

  it('profile scales read as the plant: banana short/wide/drooping, bamboo tall/thin, green stems', () => {
    const b = VEG_PROFILE_SCALE.banana, bb = VEG_PROFILE_SCALE.bamboo;
    expect(b.trunkH).toBeLessThan(0.7); expect(b.crownW).toBeGreaterThan(1.3);
    expect(b.crownH).toBeLessThan(0.6); expect(b.crownDrop).toBeGreaterThan(0);
    expect(bb.trunkW).toBeLessThan(0.6); expect(bb.trunkH).toBeGreaterThan(1.3);
    expect(bb.crownW).toBeLessThan(0.7); expect(bb.crownH).toBeGreaterThan(1.3);
    for (const p of [b, bb]) expect(p.trunkTint[1]).toBeGreaterThan(p.trunkTint[0]); // green stem
  });

  it('species character crown proportions are wired ranges (neighbours differ)', () => {
    const a = treeCharacter(10, 10), c = treeCharacter(13, 10);
    for (const t of [a, c]) {
      expect(t.crownW).toBeGreaterThan(0.5); expect(t.crownW).toBeLessThan(1.6);
      expect(t.crownH).toBeGreaterThan(0.6); expect(t.crownH).toBeLessThan(1.6);
    }
  });
});

describe('R91 — vegetation geometry reclaim + form', () => {
  it('crowns reclaimed: stylised 19 tris (was 23), real 111 (was 180), drooping skirt', () => {
    const g = crownGeometry();
    expect(tris(g)).toBe(19);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeLessThan(2.3); // skirt droops below the old 2.58
    expect(g.boundingBox!.max.y).toBeLessThan(5.82); // flattened top
    expect(tris(realCrownGeometry())).toBe(111);
  });

  it('grass blades: 5 tris, base at soil, pale tips; shrub asymmetric 8 tris', () => {
    const blade = grassBladeGeometry();
    expect(tris(blade)).toBe(5);
    blade.computeBoundingBox();
    expect(blade.boundingBox!.min.y).toBe(0);
    expect(blade.boundingBox!.max.y).toBeGreaterThan(0.4);
    const col = blade.getAttribute('color');
    expect(col.getX(2)).toBeGreaterThan(col.getX(0)); // tip paler than base
    const shrub = shrubGeometry();
    expect(tris(shrub)).toBe(8);
    shrub.computeBoundingBox();
    const b = shrub.boundingBox!;
    expect(Math.abs(b.max.x + b.min.x)).toBeGreaterThan(0.02); // asymmetric flanks
    expect(b.max.y).toBeLessThan(0.55); // flattened top
  });

  it('foliage edge discard only when requested; bark draws culm rings on green stems', () => {
    const crown = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(crown, 2.2, 3.5, 1, 0.35, 1);
    const s = compile(crown);
    expect(s.fragmentShader).toContain('folEat');
    expect(s.fragmentShader).toContain('discard');
    const plain = new THREE.MeshLambertMaterial();
    patchFoliageTone(plain, 2.2, 3.5, 1, 0.35);
    expect(compile(plain).fragmentShader).not.toContain('folEat');
    const bark = new THREE.MeshLambertMaterial();
    patchBarkTone(bark);
    const bs = compile(bark);
    expect(bs.fragmentShader).toContain('barkStem');
    expect(bs.fragmentShader).toContain('culm');
  });
});

describe('R91 — characters: form, materials, gait', () => {
  it('every archetype keeps bounded detail with segmented fingers (hand tris bounded)', () => {
    for (const a of NEPALI_CAST) {
      const parts = buildArchetypeAccessories(a, a.tops[0], a.bottoms[0], a.height, 3);
      const total = parts.reduce((n, p) => n + tris(p.mesh.geometry), 0);
      expect(total, a.id).toBeGreaterThan(600);
      expect(total, a.id).toBeLessThan(2600);
      for (const anchor of ['wristL', 'wristR'] as const) {
        const hand = parts.find((p) => p.anchor === anchor)!;
        hand.mesh.geometry.computeBoundingBox();
        const b = hand.mesh.geometry.boundingBox!;
        expect(b.min.y, `${a.id} ${anchor}`).toBeLessThan(-0.16); // fingertips
        expect(b.min.y, `${a.id} ${anchor}`).toBeGreaterThan(-0.42); // bag/phone may hang below the hand
        expect(b.max.y, `${a.id} ${anchor}`).toBeGreaterThan(0.03); // cuff/sleeve
      }
      // Accessory material carries the gentle R89 fabric grain.
      expect((parts[0].mesh.material as THREE.Material).userData.castFabric).toBe(0.18);
    }
  });

  it('skin pore, hair strand and fabric patches compile with object-space varyings', () => {
    const skin = new THREE.MeshStandardMaterial();
    patchSkinSoft(skin);
    const ss = compile(skin);
    expect(ss.fragmentShader).toContain('vSkinObj');
    expect(ss.fragmentShader).toContain('pore');
    expect(skin.roughness).toBeGreaterThanOrEqual(0.62);
    const hair = new THREE.MeshStandardMaterial();
    patchHairStrands(hair);
    expect(compile(hair).fragmentShader).toContain('strand');
    expect(hair.roughness).toBeGreaterThanOrEqual(0.78);
    const cloth = new THREE.MeshStandardMaterial();
    patchCastFabric(cloth, 0.5);
    const cs = compile(cloth);
    expect(cs.fragmentShader).toContain('uCastFabric');
    expect(cs.uniforms.uCastFabric).toBeDefined();
    // Idempotent: second patch is a no-op (no duplicate varyings).
    patchCastFabric(cloth, 0.5);
    expect(compile(cloth).fragmentShader.match(/varying vec3 vFabObj;/g)).toHaveLength(1);
  });

  it('gait: chest counter-yaws, carry angle + idle elbow bend, bounded everywhere', () => {
    const walk = closeUpPose({ time: 0, speed: 1.3, phase: 0.25, greeting: null });
    const walk2 = closeUpPose({ time: 0, speed: 1.3, phase: 0.75, greeting: null });
    expect(Math.sign(walk.chestYaw)).toBe(-Math.sign(walk2.chestYaw));
    expect(Math.abs(walk.chestYaw)).toBeGreaterThan(0.02);
    expect(Math.abs(walk.chestYaw)).toBeLessThan(0.09);
    const idle = closeUpPose({ time: 0, speed: 0, phase: 0, greeting: null });
    expect(idle.chestYaw).toBe(0);
    expect(idle.armRollL).toBeGreaterThan(0.03); // carry angle
    expect(idle.armRollR).toBeLessThan(-0.03);
    expect(idle.elbowL).toBeLessThan(-0.04); // natural idle bend
    for (const a of NEPALI_CAST) {
      for (let ph = 0; ph < 1; ph += 0.1) {
        const p = closeUpPose({ time: ph * 3, speed: 2.5, phase: ph, greeting: null }, CAST_PROFILES[a.id]);
        for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(p.chestYaw), a.id).toBeLessThan(0.1);
        expect(Math.abs(p.headPitch), a.id).toBeLessThan(0.2);
      }
    }
  });
});
