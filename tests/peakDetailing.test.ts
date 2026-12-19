import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { BIRD_COUNT, BirdFlock, buildBirdGeometry, birdMaterial, parkBirdCentre, ParkBirds } from '../src/scene/birds';
import { applyLimbMotion, applyTint, walkerGeometry, WALKER_LIMBS } from '../src/scene/traffic';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import type { CityData } from '../src/data/types';

/** Run a material's onBeforeCompile against a fake shader (R3 pattern). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> } {
  const shader = {
    vertexShader: '#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> };
}

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('PEAK DETAILING — park birds (user-approved experience feature)', () => {
  it('bird geometry is tiny and carries wing tags −1/0/+1', () => {
    const g = buildBirdGeometry();
    expect(tris(g)).toBeLessThanOrEqual(30);
    const wing = g.getAttribute('wing');
    const tags = new Set<number>();
    for (let i = 0; i < wing.count; i++) tags.add(wing.getX(i));
    expect(tags).toEqual(new Set([-1, 0, 1]));
    // Whole flock stays inside the ≤2k tri target.
    expect(tris(g) * BIRD_COUNT).toBeLessThanOrEqual(2000);
  });

  it('flap shader rotates only wing verts from the shared time uniform', () => {
    const { material, time } = birdMaterial();
    const s = compile(material);
    expect(s.vertexShader).toContain('attribute float wing;');
    expect(s.vertexShader).toContain('attribute float aFlap;');
    expect(s.vertexShader).toContain('abs(wing) > 0.5');
    expect(s.uniforms.uBirdTime).toBe(time);
    expect(material.customProgramCacheKey()).toBe('ambient-birds');
  });

  it('flock circles the centre inside its radius band at park heights', () => {
    const flock = new BirdFlock([100, -50], 60);
    expect(flock.count).toBe(BIRD_COUNT);
    for (let step = 0; step < 120; step++) flock.update(0.25);
    for (const b of flock.birds) {
      const r = Math.hypot(b.pos.x - 100, b.pos.z + 50);
      expect(r).toBeGreaterThanOrEqual(60 * 0.55 - 0.01);
      expect(r).toBeLessThanOrEqual(60 + 0.01);
      expect(b.pos.y).toBeGreaterThanOrEqual(16 - 1.2);
      expect(b.pos.y).toBeLessThanOrEqual(16 + 4 * 2.2 + 1.2);
    }
  });

  it('flock is deterministic and birds actually move', () => {
    const a = new BirdFlock([0, 0], 40);
    const b = new BirdFlock([0, 0], 40);
    const start = a.birds[0].pos.clone();
    for (let i = 0; i < 40; i++) { a.update(0.1); b.update(0.1); }
    expect(a.birds[0].pos.distanceTo(start)).toBeGreaterThan(1);
    expect(a.birds[3].pos.x).toBeCloseTo(b.birds[3].pos.x, 9);
    expect(a.birds[3].pos.z).toBeCloseTo(b.birds[3].pos.z, 9);
  });

  it('centre derives from demo park data; empty data yields no birds', () => {
    const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
    const proj = new LocalProjection(data.bbox);
    const found = parkBirdCentre(data, proj);
    expect(found).not.toBeNull();
    expect(found!.radius).toBeGreaterThanOrEqual(20);
    expect(found!.radius).toBeLessThanOrEqual(90);
    const empty = { ...data, areas: [], pois: [] } as CityData;
    expect(parkBirdCentre(empty, proj)).toBeNull();
  });

  it('scene object is one instanced draw and roosts at night', () => {
    const birds = new ParkBirds([0, 0], 50);
    expect(birds.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(birds.mesh.count).toBe(BIRD_COUNT);
    expect(birds.mesh.castShadow).toBe(false);
    birds.update(0.1, 0);
    expect(birds.mesh.visible).toBe(true);
    birds.update(0.1, 0.9);
    expect(birds.mesh.visible).toBe(false);
    birds.dispose();
  });

  it('CityScene wires birds beside the helicopter (create/update/dispose)', () => {
    const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
    expect(city).toContain("import { ParkBirds, parkBirdCentre } from './birds';");
    expect(city).toContain('parkBirdCentre(data, proj)');
    expect(city).toContain('this.birds?.update(dt, this.night, this.weather.wind * this.weather.gust, this.weather.windDirection, this.weather.rain);');
    expect(city).toContain('this.birds.dispose();');
  });
});

describe('PEAK DETAILING — walker foot roll + backpack sway', () => {
  it('walker shader carries ankle pitch and bag sway, gated by config', () => {
    const mat = applyLimbMotion(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true), WALKER_LIMBS);
    const s = compile(mat);
    expect(s.vertexShader).toContain('ankleAng');
    expect(s.vertexShader).toContain('legV.x < 0.10');
    expect(s.vertexShader).toContain('bagAng');
    expect(s.vertexShader).toContain('limb > 12.5 && limb < 13.5');
    // Vehicle configs do not gain the walker-only systems.
    const veh = applyLimbMotion(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp12: 0, amp3: 0, wheels: true });
    const vs = compile(veh);
    expect(vs.vertexShader).not.toContain('ankleAng');
    expect(vs.vertexShader).not.toContain('bagAng');
  });

  it('backpack carries tag 13 with a shoulder pivot; tri counts unchanged', () => {
    const bagged = walkerGeometry('#b07a52', true);
    const limb = bagged.getAttribute('limb');
    const pivot = bagged.getAttribute('pivot');
    let bagVerts = 0;
    for (let i = 0; i < limb.count; i++) {
      if (limb.getX(i) === 13) {
        bagVerts++;
        expect(pivot.getX(i)).toBeCloseTo(1.30, 5);
        expect(pivot.getY(i)).toBeCloseTo(-0.22, 5);
      }
    }
    expect(bagVerts).toBeGreaterThan(0);
    // Tag-only change: the People-round tri pins still hold.
    // OVERHAUL PHASE 2 re-pin: +48 cast accessory-fin tris (114/118).
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126); // R130 umbrella +12
    expect(tris(bagged)).toBe(130); // R130 umbrella +12
    // Unbagged walkers have no tag-13 verts.
    const plain = walkerGeometry('#b07a52', false).getAttribute('limb');
    for (let i = 0; i < plain.count; i++) expect(plain.getX(i)).not.toBe(13);
  });

  it('stride phase advances inversely with body height at both call sites', () => {
    const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
    expect(traffic).toContain('walkPhaseFor(Math.abs(move) / w.hScale)');
    expect(traffic).toContain('walkPhaseFor(step / w.hScale)');
  });
});
