import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { DETAIL_KIND, ENV_PATCH, facadeFinish, kerbWear, patchEnvDetail, shopfrontProfile, skyWarmth, treeCharacter } from '../src/scene/envRealism';
import { DetailCollector } from '../src/scene/details';
import { serializeObject, deserializeObjects } from '../src/scene/serialize';
import { lighting, sunState } from '../src/scene/sun';

// ROUND 87 — buildings/environment/materials close-up uplift.
// Higgsfield unavailable: in-engine procedural detail only.
// Guards: seeded variation (neighbours differ), detail-kind
// attribute + shader wiring through the worker boundary,
// plain signboards (no invented text), mirrored stylised/real
// shader branches, lighting polish bounds.

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('R87 — seeded profiles', () => {
  it('facade finish / shopfront profiles are deterministic and varied', () => {
    expect(facadeFinish(42)).toEqual(facadeFinish(42));
    const finishes = new Set<string>();
    let louvres = 0; let tiles = 0;
    for (let s = 0; s < 200; s++) {
      const f = facadeFinish(s);
      finishes.add(f.finish);
      if (f.louvreShutters) louvres++;
      if (f.tileRoof) tiles++;
      expect(f.bandHue).toBeGreaterThanOrEqual(0);
      expect(f.bandHue).toBeLessThan(1);
    }
    expect(finishes.size).toBe(4);
    expect(louvres).toBeGreaterThan(20);
    expect(louvres).toBeLessThan(110);
    expect(tiles).toBeGreaterThan(15);
    expect(tiles).toBeLessThan(110);
    const stripes = new Set<number>();
    for (let s = 0; s < 60; s++) {
      const p = shopfrontProfile(s);
      stripes.add(p.awningStripes);
      expect(p.awningStripes).toBeGreaterThanOrEqual(6);
      expect(p.awningStripes).toBeLessThanOrEqual(12);
      expect(p.shutterWear).toBeGreaterThanOrEqual(0);
      expect(p.signFade).toBeLessThan(0.75);
    }
    expect(stripes.size).toBeGreaterThan(4);
  });

  it('tree character: neighbours differ, profiles bounded, all kinds appear', () => {
    expect(treeCharacter(10, 20)).toEqual(treeCharacter(10, 20));
    const kinds = new Set<string>();
    const combos = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const t = treeCharacter(i * 7.3, (i % 13) * 11.1);
      kinds.add(t.kind);
      combos.add(`${t.kind}|${t.tint.map((v) => v.toFixed(2)).join(',')}|${t.crownW.toFixed(2)}`);
      for (const v of [...t.tint, ...t.bark]) { expect(v).toBeGreaterThan(0.4); expect(v).toBeLessThan(1.45); }
      expect(t.crownW).toBeGreaterThan(0.5);
      expect(t.crownH).toBeGreaterThan(0.7);
    }
    expect(kinds.size).toBe(5);
    expect(combos.size).toBeGreaterThan(90); // no two in view identical
  });

  it('kerb wear + sky warmth bounds', () => {
    for (let d = 0; d < 100; d++) {
      const w = kerbWear(d + 0.4);
      expect(w.grime).toBeGreaterThanOrEqual(0);
      expect(w.grime).toBeLessThan(1);
      expect(w.chip).toBeGreaterThanOrEqual(0);
    }
    const noon = skyWarmth(60, 0);
    const dusk = skyWarmth(1, 0);
    const duskCloud = skyWarmth(1, 1);
    expect(dusk.horizonWarm).toBeGreaterThan(noon.horizonWarm);
    expect(duskCloud.horizonWarm).toBeLessThan(dusk.horizonWarm);
    expect(noon.zenithDeep).toBeGreaterThan(dusk.zenithDeep);
    const L = lighting(sunState(new Date('2026-12-12T17:30:00+05:45'), 28.961, 80.1807), 0);
    expect(L.sunIntensity).toBeGreaterThanOrEqual(0);
    expect(L.hemiIntensity).toBeGreaterThan(0);
  });
});

describe('R87 — detail meshes', () => {
  it('detail-boxes carry aDetailKind with shutter/sign/awning/parapet kinds', () => {
    const d = new DetailCollector();
    d.shopFront([0, 0], [6, 0], 1234, true, true);
    d.rollerShutter([0, 0], [6, 0], 99, true);
    d.parapet([[0, 0], [8, 0], [8, 6], [0, 6]], 7, new THREE.Color('#e8dcc0'));
    d.balconies([0, 0], [6, 0], 3, 3.3, 7);
    d.acUnits([0, 0], [6, 0], 3, 3.3, 7);
    d.rooftop([4, 3], [4, 0], 0, 7, new THREE.Color('#e8dcc0'), 5, true);
    const g = d.build();
    const boxes = g.getObjectByName('detail-boxes') as THREE.InstancedMesh;
    expect(boxes).toBeTruthy();
    const kinds = boxes.geometry.getAttribute('aDetailKind');
    expect(kinds).toBeTruthy();
    expect(kinds.count).toBe(boxes.count);
    const present = new Set(Array.from(kinds.array as Float32Array));
    expect(present.has(DETAIL_KIND.awning)).toBe(true);
    expect(present.has(DETAIL_KIND.sign)).toBe(true);
    expect(present.has(DETAIL_KIND.parapet)).toBe(true);
    expect(present.has(DETAIL_KIND.slab)).toBe(true);
    expect((boxes.material as THREE.Material).userData.envDetail).toBe(ENV_PATCH.boxes);
    const ac = g.getObjectByName('detail-ac-units') as THREE.InstancedMesh | undefined;
    if (ac) expect((ac.material as THREE.Material).userData.envDetail).toBe(ENV_PATCH.ac);
  });

  it('env detail shader compiles into the material program text and is idempotent', () => {
    const m = new THREE.MeshLambertMaterial();
    patchEnvDetail(m, ENV_PATCH.boxes);
    patchEnvDetail(m, ENV_PATCH.boxes);
    expect(m.userData.envDetail).toBe(ENV_PATCH.boxes);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n}',
    };
    m.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).toContain('aDetailKind');
    expect(shader.fragmentShader).toContain('Roller shutter');
    expect(shader.fragmentShader).toContain('PLAIN signboard');
    expect(m.customProgramCacheKey()).toContain('envDetailR137-1');
  });

  it('kind attribute + patch survive the worker serialize boundary', () => {
    const d = new DetailCollector();
    d.shopFront([0, 0], [6, 0], 4321, true, true);
    d.rollerShutter([0, 0], [6, 0], 55, true);
    const { objects } = serializeObject(d.build());
    const back = deserializeObjects(objects);
    const boxes = back.getObjectByName('detail-boxes') as THREE.InstancedMesh;
    expect(boxes).toBeTruthy();
    expect(boxes.geometry.getAttribute('aDetailKind')).toBeTruthy();
    expect((boxes.material as THREE.Material).userData.envDetail).toBe(ENV_PATCH.boxes);
  });
});

describe('R87 — mirrored shader branches + ground truth', () => {
  it('stylised and real shaders both carry the R87 branches', () => {
    const buildings = src('../src/scene/buildings.ts');
    const realistic = src('../src/scene/realistic.ts');
    const roads = src('../src/scene/roads.ts');
    const patches = src('../src/scene/visualPatches.ts');
    for (const s of [buildings, realistic]) {
      expect(s).toContain('ROUND 87: open louvre shutters');
      expect(s).toContain('ROUND 87: painted floor band');
    }
    expect(buildings).toContain('clay-tile rows');
    expect(roads).toContain('ROUND 87: stone joints');
    expect(roads).toContain('rectangular repair patches');
    expect(realistic).toContain('rectangular repair patches');
    expect(patches).toContain('dry mud polygon cracks');
    expect(realistic).toContain('dry mud polygon cracks');
    expect(patches).toContain('floating leaf litter');
    expect(realistic).toContain('floating leaf litter');
    expect(patches).toContain('boundary walls / gates');
    expect(realistic).toContain("case 'detail-boxes'");
    expect(src('../src/scene/landscape.ts')).toContain('seeded bark character city-wide');
  });

  it('no invented text/brands: signboard shader is plain border/fade only', () => {
    const env = src('../src/scene/envRealism.ts');
    expect(env).toContain('never lettering');
    expect(env).not.toMatch(/texture|TextGeometry|canvas.*text/i);
    // Higgsfield honesty recorded in the module header.
    expect(env).toContain('Higgsfield is NOT available');
  });
});
