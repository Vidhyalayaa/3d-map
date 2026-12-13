import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DETAIL_KIND, ENV_PATCH, patchEnvDetail, streetfrontProfile } from '../src/scene/envRealism';
import {
  CAR_NEAR_R, LOD_SPLIT_KINDS, carFarScale, carVariantGeometry,
  vehicleGeometryFar, vehicleLodFar,
} from '../src/scene/traffic';

// ROUND 94 — buildings/streets close-up + bench headroom reclaim.
// Audit: detail kinds utility/downpipe/threshold/light/antenna had
// no shader branch (flat boxes); display/sign/awning/shutter/
// parapet/hut/slab/steps lacked hardware/depth; facade door had no
// hardware, glass mirrored identically per pane, interior had no
// side walls; roads had no trench/manhole/grate, kerbs no scuff.
// Reclaim: cars drew 518-578-tri models at every range (midday
// bench audit ~34k tris); pooled car far LOD + far wheel-cap trims.

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const tris = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('R94 streetfront profile', () => {
  it('deterministic, bounded, neighbours differ, hostile seeds safe', () => {
    expect(streetfrontProfile(42)).toEqual(streetfrontProfile(42));
    const combos = new Set<string>();
    for (let s = 0; s < 120; s++) {
      const p = streetfrontProfile(s);
      combos.add(JSON.stringify(p));
      expect(p.shelfRows).toBeGreaterThanOrEqual(2);
      expect(p.shelfRows).toBeLessThanOrEqual(4);
      expect(p.shelfDepth).toBeGreaterThan(0.3);
      expect(p.shelfDepth).toBeLessThan(0.85);
      expect(p.signStraps).toBeGreaterThanOrEqual(2);
      expect(p.signStraps).toBeLessThanOrEqual(3);
      expect(p.awningSag).toBeGreaterThan(0.25);
      expect(p.awningSag).toBeLessThanOrEqual(1);
      expect([-1, 1]).toContain(p.haspSide);
      expect(p.pipeJoints).toBeGreaterThanOrEqual(2);
    }
    expect(combos.size).toBeGreaterThan(60);
    for (const bad of [NaN, Infinity, -Infinity, -7]) {
      const p = streetfrontProfile(bad);
      expect(Number.isFinite(p.shelfDepth)).toBe(true);
      expect(Number.isFinite(p.awningSag)).toBe(true);
    }
  });
});

describe('R94 detail-kind shader coverage', () => {
  it('every detail kind has a close-up branch; plain signs only', () => {
    const env = src('../src/scene/envRealism.ts');
    // Previously-missing kinds now branch in the shader.
    for (const token of [
      'ROUND 94 utility box', 'ROUND 94 downpipe', 'ROUND 94 threshold',
      'ROUND 94 wall light', 'ROUND 94 antenna', 'contact grounding',
      'shelving silhouettes', 'mounting straps', 'canvas sag',
      'centre hasp', 'coping segment joints', 'hut door handle',
      'fascia band', 'worn nosing',
    ]) expect(env, token).toContain(token);
    // Kind codes the branches key on still exist.
    for (const k of ['utility', 'downpipe', 'threshold', 'light', 'antenna', 'display', 'sign', 'awning', 'shutter'] as const) {
      expect(DETAIL_KIND[k]).toBeGreaterThan(0);
    }
    // No invented lettering/goods anywhere in the new work.
    expect(env).toContain('never goods or lettering');
    expect(env).toContain('board stays PLAIN, no lettering');
  });

  it('patch compiles to a program string and is idempotent', () => {
    const mat = new THREE.MeshLambertMaterial();
    patchEnvDetail(mat, ENV_PATCH.boxes);
    const key1 = mat.customProgramCacheKey();
    patchEnvDetail(mat, ENV_PATCH.boxes);
    expect(mat.customProgramCacheKey()).toBe(key1);
    const shader = {
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
      uniforms: {},
    } as never;
    mat.onBeforeCompile(shader, undefined as never);
    const s = shader as unknown as { vertexShader: string; fragmentShader: string };
    expect(s.fragmentShader).toContain('ROUND 94 utility box');
    expect(s.vertexShader).toContain('aDetailKind');
    expect(s.vertexShader).toContain('vEnvKind');
  });
});

describe('R94 facade + streets shader', () => {
  it('stylised facade: door hardware, glass streak, interior depth, jali, roof', () => {
    const b = src('../src/scene/buildings.ts');
    for (const token of [
      'door hardware + depth', 'per-pane reflection variation',
      'interior side-wall shading', 'vent jali', 'sill drip groove',
      'roof drain outlet', 'tin sheet screw rows',
    ]) expect(b, token).toContain(token);
  });

  it('real facade mirrors door hardware / glass streak / interior', () => {
    const r = src('../src/scene/realistic.ts');
    for (const token of [
      'door hardware + reveal + kick + transom',
      'per-pane diagonal sky streak',
      'interior side-wall shading + second block',
    ]) expect(r, token).toContain(token);
  });

  it('roads: trench, manhole, grate; kerb scuff/chamfer/moss', () => {
    const roads = src('../src/scene/roads.ts');
    for (const token of [
      'utility trench reinstatement', 'manhole rings', 'drain grates',
      'tyre scuffs low on the kerb face', 'chamfer',
    ]) expect(roads, token).toContain(token);
  });
});

describe('R94 headroom reclaim — car far LOD', () => {
  it('car LOD radius and kind set; bus/truck/bicycle stay detailed', () => {
    expect(CAR_NEAR_R).toBe(60);
    // R100 re-pin: all six kinds split in the final reclaim.
    expect([...LOD_SPLIT_KINDS].sort()).toEqual(['bicycle', 'bus', 'car', 'moto', 'tempu', 'truck']);
    expect(vehicleLodFar('car', CAR_NEAR_R)).toBe(false);
    expect(vehicleLodFar('car', CAR_NEAR_R + 1)).toBe(true);
    expect(vehicleLodFar('truck', 500)).toBe(true);
    expect(vehicleLodFar('car', NaN)).toBe(false);
  });

  it('far car geometry: lean, grounded, envelope matches variants', () => {
    const far = vehicleGeometryFar('car');
    expect(tris(far)).toBe(210);
    far.computeBoundingBox();
    const bb = far.boundingBox!;
    expect(Math.abs(bb.min.y)).toBeLessThan(0.002);
    expect(bb.max.y).toBeGreaterThan(1.55);
    expect(bb.max.y).toBeLessThan(1.72);
    const len = bb.max.z - bb.min.z;
    expect(len).toBeGreaterThan(4.3);
    expect(len).toBeLessThan(4.75);
    // Every variant near model is at least 2.4x the far cost.
    for (let v = 0; v < 4; v++) {
      expect(tris(carVariantGeometry(v))).toBeGreaterThan(tris(far) * 2.4);
    }
    // Merged attribute set matches the near models (shader contract).
    for (const attr of ['position', 'normal', 'color', 'tint', 'limb', 'pivot', 'pivotX']) {
      expect(far.getAttribute(attr), attr).toBeTruthy();
    }
  });

  it('carFarScale keeps each variant envelope, bounded ellipse', () => {
    const roofs = [1.49, 1.60, 1.72, 1.70];
    const lens = [4.3, 4.6, 4.56, 4.4];
    for (let v = 0; v < 4; v++) {
      const [sx, sy, sz] = carFarScale(v);
      expect(sy * 1.60).toBeCloseTo(roofs[v], 5);
      expect(sz * 4.45).toBeCloseTo(lens[v], 5);
      for (const s of [sx, sy, sz]) {
        expect(s).toBeGreaterThan(0.9);
        expect(s).toBeLessThan(1.1);
      }
    }
    expect(carFarScale(99)).toEqual(carFarScale(0));
    expect(carFarScale(-1)).toEqual(carFarScale(0));
  });

  it('moto/tempu far trims grounded and leaner than R90', () => {
    expect(tris(vehicleGeometryFar('moto'))).toBe(100);
    expect(tris(vehicleGeometryFar('tempu'))).toBe(202);
    for (const k of ['moto', 'tempu'] as const) {
      const g = vehicleGeometryFar(k);
      g.computeBoundingBox();
      expect(Math.abs(g.boundingBox!.min.y)).toBeLessThan(0.002);
    }
  });

  it('pooled routing: one car far mesh, envelope scale in pack', () => {
    const t = src('../src/scene/traffic.ts');
    expect(t).toContain("'car:0:far'");
    expect(t).toContain('carFarScale(v.variant)');
    expect(t).toContain("kind !== 'car' || variant === 0");
  });
});
