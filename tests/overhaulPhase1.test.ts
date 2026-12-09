import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { buildCity } from '../src/scene/buildCity';
import { generateDemoCity } from '../src/data/demo';
import { MAX_MICRO_LITTER, MAX_MICRO_STONES, MAX_MICRO_TUFTS } from '../src/scene/groundDetails';
import { lighting, sunState } from '../src/scene/sun';

// OVERHAUL PHASE 1 (2026-12-08): rendering / geometry / materials /
// lighting / roads / environmental detail (§15/§16/§21/§24 of the
// Kanchanpur World overhaul spec). Guards: city-wide micro-scatter
// exists, is capped, deterministic and in the small-detail LOD tier;
// the Phase 1 shader systems are present in roads/ground/buildings/
// real-mode; daylight sun contrast raised without lifting night;
// existing content (hand pumps, signboards, trees) untouched.

const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };

const inst = (root: THREE.Object3D, name: string) =>
  root.getObjectByName(name) as THREE.InstancedMesh | undefined;

describe('Overhaul Phase 1 — micro-scatter geometry', () => {
  it('micro stones/litter/tufts exist, capped, instanced, deterministic', () => {
    const a = buildCity(generateDemoCity(bbox)).group;
    const b = buildCity(generateDemoCity(bbox)).group;
    const caps: [string, number][] = [
      ['detail-micro-stones', MAX_MICRO_STONES],
      ['detail-micro-litter', MAX_MICRO_LITTER],
      ['detail-micro-tufts', MAX_MICRO_TUFTS],
    ];
    for (const [name, cap] of caps) {
      const ia = inst(a, name);
      const ib = inst(b, name);
      expect(ia, name).toBeTruthy();
      expect(ia!.isInstancedMesh, name).toBe(true);
      expect(ia!.count, name).toBeGreaterThan(0);
      expect(ia!.count, name).toBeLessThanOrEqual(cap);
      expect(Array.from(ia!.instanceMatrix.array), name).toEqual(Array.from(ib!.instanceMatrix.array));
    }
    // Caps are the documented Phase 1 allowances.
    expect([MAX_MICRO_STONES, MAX_MICRO_LITTER, MAX_MICRO_TUFTS]).toEqual([1800, 1000, 1200]);
  });

  it('micro-scatter joins the small-detail LOD tier (bench pays nothing)', () => {
    const src = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
    for (const name of ['detail-micro-stones', 'detail-micro-litter', 'detail-micro-tufts']) {
      expect(src).toContain(`'${name}'`);
    }
    const smallBlock = src.slice(src.indexOf('SMALL_DETAILS'), src.indexOf('interface WorldSceneChunk'));
    for (const name of ['detail-micro-stones', 'detail-micro-litter', 'detail-micro-tufts']) {
      expect(smallBlock).toContain(name);
    }
  });

  it('existing content kept: hand pumps, rocks, litter, bushes still built', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    for (const name of ['detail-hand-pumps', 'detail-rocks', 'detail-leaf-litter', 'detail-bushes', 'crowns', 'trunks']) {
      const m = inst(group, name);
      expect(m, name).toBeTruthy();
      expect(m!.count, name).toBeGreaterThan(0);
    }
  });
});

describe('Overhaul Phase 1 — shader systems present', () => {
  const read = (f: string) => readFileSync(new URL(`../src/scene/${f}`, import.meta.url), 'utf8');

  it('roads: aggregate, tar seams, puddle sheen, kerb weeds (city-wide)', () => {
    const src = read('roads.ts');
    for (const token of ['OVERHAUL PHASE 1', 'aggAA', 'tarSeam', 'puddle', 'pudGraze', 'kerbWeed', 'oilCity']) {
      expect(src).toContain(token);
    }
  });

  it('ground: earth stones/clods, dry flecks, seed speckle, plaza aggregate', () => {
    const src = read('visualPatches.ts');
    for (const token of ['OVERHAUL PHASE 1', 'p1Stone', 'p1Clod', 'p1DryFleck', 'p1Seed', 'p1PlazaAgg']) {
      expect(src).toContain(token);
    }
  });

  it('buildings: plaster grain, hairline cracks, roof gravel + ponding', () => {
    const src = read('buildings.ts');
    for (const token of ['OVERHAUL PHASE 1', 'p1Grain', 'p1Crack', 'p1Gravel', 'p1Pond']) {
      expect(src).toContain(token);
    }
  });

  it('real mode: puddle roughness spots + tar seams on asphalt', () => {
    const src = read('realistic.ts');
    for (const token of ['OVERHAUL PHASE 1', 'puddleP1', 'tarSeam']) {
      expect(src).toContain(token);
    }
  });
});

describe('Overhaul Phase 1 — lighting', () => {
  it('daylight sun stronger than the pre-Phase-1 2.7 factor; night stays dark', () => {
    // Midday in Mahendranagar.
    const noon = lighting(sunState(new Date('2026-12-08T06:30:00Z'), 28.963, 80.181), 0);
    expect(noon.sunIntensity).toBeGreaterThan(2.7);
    expect(noon.sunIntensity).toBeLessThanOrEqual(2.95);
    // Deep night: no sun at all.
    const night = lighting(sunState(new Date('2026-12-08T20:00:00Z'), 28.963, 80.181), 0);
    expect(night.sunIntensity).toBe(0);
    // Cloud still dims the sun.
    const cloudy = lighting(sunState(new Date('2026-12-08T06:30:00Z'), 28.963, 80.181), 1);
    expect(cloudy.sunIntensity).toBeLessThan(noon.sunIntensity);
  });
});
