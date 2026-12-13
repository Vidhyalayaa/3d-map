import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import type { Building } from '../src/data/types';
import type { XZ } from '../src/scene/geometry';
import {
  InteriorStore, createInteriorGroup, deriveEnterable, layoutInterior,
  type EnterableBuilding,
} from '../src/scene/interiors';
import {
  INTERIOR_KIND_ID, applyInteriorDetail, classifyInteriorKind, clockHands,
  createTvScreen, interiorHash, interiorProfile, interiorRoughness, tvPicture,
  type InteriorKindName,
} from '../src/scene/interiorRealism';

const src = (f: string) => readFileSync(new URL(`../src/scene/${f}`, import.meta.url), 'utf8');

function compiled(mat: THREE.Material): { vertex: string; fragment: string; uniforms: Record<string, unknown> } {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <clipping_planes_fragment>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>',
  };
  (mat.onBeforeCompile as (s: typeof shader, r: unknown) => void)(shader, null);
  return { vertex: shader.vertexShader, fragment: shader.fragmentShader, uniforms: shader.uniforms };
}

function enterable(over: Partial<Building> = {}, w = 11, d = 9): EnterableBuilding {
  const b: Building = {
    id: 'way/123', polygon: [], height: 6.6, minHeight: 0, kind: 'house',
    roof: 'flat', archetype: 'villa', heightSource: 'osm', footprintSource: 'osm',
    ...over,
  };
  const ring: XZ[] = [
    [-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2],
  ];
  const eb = deriveEnterable(b, ring, (_x, z) => Math.abs(z - 30));
  expect(eb).not.toBeNull();
  return eb!;
}

describe('R97 interior profile + hash (seeded, bounded, hostile-safe)', () => {
  it('profile stays in bounds and neighbours differ', () => {
    const seen = new Set<string>();
    for (const seed of [0, 1, 7, 12345, 999999, -42, NaN, Infinity, -Infinity]) {
      const p = interiorProfile(seed);
      expect(p.tileM).toBeGreaterThanOrEqual(0.34);
      expect(p.tileM).toBeLessThanOrEqual(0.5);
      expect(p.grainFreq).toBeGreaterThanOrEqual(46);
      expect(p.grainFreq).toBeLessThanOrEqual(72);
      expect(p.foldFreq).toBeGreaterThanOrEqual(34);
      expect(p.foldFreq).toBeLessThanOrEqual(52);
      expect(p.strength).toBeGreaterThanOrEqual(0.85);
      expect(p.strength).toBeLessThanOrEqual(1.1);
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
      seen.add(`${p.tileM.toFixed(3)}/${p.grainFreq.toFixed(1)}`);
    }
    expect(seen.size).toBeGreaterThan(4); // seeded variation is real
    expect(interiorProfile(7)).toEqual(interiorProfile(7)); // deterministic
  });

  it('hash is 0..1, deterministic and hostile-safe', () => {
    for (const [seed, salt] of [[0, 0], [5, 3], [NaN, NaN], [Infinity, -1], [-9, 2.7]] as const) {
      const h = interiorHash(seed, salt);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(interiorHash(seed, salt)).toBe(h);
    }
    expect(interiorHash(5, 1)).not.toBe(interiorHash(5, 2));
  });
});

describe('R97 interior kind classification (palette wins, no plastic uniformity)', () => {
  const pal = {
    wall: '#f3e9d2', accent: '#b91c2e', floor: '#c9b18c',
    curtain: '#176b5d', sofa: '#7c4a2d', wood: '#6b4a2f',
  };
  it('palette identity beats colour heuristics', () => {
    expect(classifyInteriorKind(pal.wall, pal)).toBe('plaster');
    expect(classifyInteriorKind(pal.floor, pal)).toBe('floor');
    expect(classifyInteriorKind(pal.curtain, pal)).toBe('curtain');
    expect(classifyInteriorKind(pal.sofa, pal)).toBe('fabric'); // brown sofa is fabric, not wood
    expect(classifyInteriorKind(pal.accent, pal)).toBe('fabric');
    expect(classifyInteriorKind(pal.wood, pal)).toBe('wood');
  });
  it('heuristics + explicit hint + hostile input', () => {
    expect(classifyInteriorKind('#8a6a4a')).toBe('wood');
    expect(classifyInteriorKind('#3f6b35')).toBe('leaf');
    expect(classifyInteriorKind('#f3efe4')).toBe('plaster');
    expect(classifyInteriorKind('#8d99a3')).toBe('metal');
    expect(classifyInteriorKind('#b91c2e')).toBe('fabric');
    expect(classifyInteriorKind('#b91c2e', pal, 'goods')).toBe('goods');
    expect(classifyInteriorKind('not-a-colour')).toBe('generic');
    expect(classifyInteriorKind(undefined as never)).toBe('generic');
    expect(classifyInteriorKind('#12345')).toBe('generic');
  });
  it('roughness differs per kind (was one flat 0.92 for everything)', () => {
    const kinds = Object.keys(INTERIOR_KIND_ID) as InteriorKindName[];
    const values = new Set(kinds.map((k) => interiorRoughness(k)));
    expect(values.size).toBeGreaterThanOrEqual(9);
    expect(interiorRoughness('glass')).toBeLessThan(interiorRoughness('metal'));
    expect(interiorRoughness('metal')).toBeLessThan(interiorRoughness('wood'));
    expect(interiorRoughness('wood')).toBeLessThan(interiorRoughness('fabric'));
    for (const k of kinds) {
      expect(interiorRoughness(k)).toBeGreaterThan(0);
      expect(interiorRoughness(k)).toBeLessThanOrEqual(1);
    }
  });
});

describe('R97 clock + TV pure logic', () => {
  it('clock hands point correctly and wrap hostile hours', () => {
    expect(clockHands(12).hourAngle).toBeCloseTo(0, 9);
    expect(clockHands(3).hourAngle).toBeCloseTo(Math.PI / 2, 9);
    expect(clockHands(6.5).minuteAngle).toBeCloseTo(Math.PI, 9);
    expect(clockHands(24).hourAngle).toBeCloseTo(0, 9);
    expect(clockHands(-3).hourAngle).toBeCloseTo(clockHands(9).hourAngle, 9);
    for (const h of [NaN, Infinity, -Infinity]) {
      const hands = clockHands(h);
      expect(Number.isFinite(hands.hourAngle)).toBe(true);
      expect(Number.isFinite(hands.minuteAngle)).toBe(true);
    }
  });
  it('tv picture is dark when off and bounded when on', () => {
    expect(tvPicture(false, 10)).toEqual({ scanline: 0, roll: 0, staticAmt: 0 });
    for (const t of [0, 1.5, 100, NaN, Infinity, -5]) {
      const p = tvPicture(true, t);
      expect(p.scanline).toBeGreaterThan(0);
      expect(p.roll).toBeGreaterThanOrEqual(0);
      expect(p.roll).toBeLessThan(1);
      expect(p.staticAmt).toBeGreaterThanOrEqual(0);
      expect(p.staticAmt).toBeLessThanOrEqual(0.1);
    }
  });
});

describe('R97 interior detail shader', () => {
  it('injects attributes, per-kind branches and roughness/metalness', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    applyInteriorDetail(mat, 4242);
    expect(mat.customProgramCacheKey()).toBe('interior-r97');
    const { vertex, fragment, uniforms } = compiled(mat);
    for (const token of ['aIntLocal', 'aIntHalf', 'aIntKind', 'aIntSeed', 'vIntNormal']) {
      expect(vertex).toContain(token);
    }
    for (const token of [
      'uIntTile', 'uIntGrain', 'uIntFold', // seeded profile uniforms
      'grout', // floor tiles
      'grain', // wood
      'weave', // fabric/curtain
      'label band', // goods, plain
      'roughnessFactor =',
      'metalnessFactor = 0.35',
    ]) {
      expect(fragment).toContain(token);
    }
    // Every kind id has a branch (0 generic = mottle/AO only).
    for (const id of Object.values(INTERIOR_KIND_ID)) {
      if (id === 0) continue;
      expect(fragment).toContain(`kind > ${id - 0.5}`);
    }
    const tile = (uniforms.uIntTile as { value: number }).value;
    expect(tile).toBeGreaterThanOrEqual(0.34);
    expect(tile).toBeLessThanOrEqual(0.5);
  });

  it('hostile seed still produces finite uniforms', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyInteriorDetail(mat, NaN);
    const { uniforms } = compiled(mat);
    for (const u of Object.values(uniforms)) {
      expect(Number.isFinite((u as { value: number }).value)).toBe(true);
    }
  });

  it('tv screen shader has scanlines/static/vignette and off-glass streak', () => {
    const tv = createTvScreen();
    expect(tv.material.customProgramCacheKey()).toBe('tv-screen-r97');
    const { vertex, fragment } = compiled(tv.material);
    expect(vertex).toContain('vTvUv = uv');
    for (const token of ['uTvOn', 'scan', 'roll', 'stat', 'vig', 'streak']) {
      expect(fragment).toContain(token);
    }
    tv.setPicture(true, NaN); // hostile clock must not poison uniforms
    tv.setPicture(false, 3);
  });
});

describe('R97 built interior integration', () => {
  it('static mesh carries detail attributes with real kind variety', () => {
    const eb = enterable({ archetype: 'shophouse', height: 3.3 });
    const view = createInteriorGroup(eb, new InteriorStore());
    const mesh = view.group.getObjectByName('interior-static') as THREE.Mesh;
    expect(mesh).toBeTruthy();
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    for (const name of ['aIntLocal', 'aIntHalf', 'aIntKind', 'aIntSeed']) {
      const attr = g.getAttribute(name);
      expect(attr).toBeTruthy();
      expect(attr.count).toBe(pos.count);
    }
    const kinds = new Set<number>();
    const kindAttr = g.getAttribute('aIntKind');
    for (let i = 0; i < kindAttr.count; i++) kinds.add(kindAttr.getX(i));
    // Plaster walls, floor, wood, curtain, goods... not one flat kind.
    expect(kinds.size).toBeGreaterThanOrEqual(6);
    expect(kinds.has(INTERIOR_KIND_ID.plaster)).toBe(true);
    expect(kinds.has(INTERIOR_KIND_ID.floor)).toBe(true);
    expect(kinds.has(INTERIOR_KIND_ID.wood)).toBe(true);
    expect(kinds.has(INTERIOR_KIND_ID.goods)).toBe(true);
    // All attribute values finite.
    for (const name of ['aIntLocal', 'aIntHalf', 'aIntSeed']) {
      const attr = g.getAttribute(name);
      for (let i = 0; i < attr.count; i++) {
        expect(Number.isFinite(attr.getX(i))).toBe(true);
      }
    }
    view.dispose();
  });

  it('occupants have faces (head geometry grew) and clocks/TV exist + update safely', () => {
    const eb = enterable();
    const view = createInteriorGroup(eb, new InteriorStore());
    let headTris = 0;
    view.group.traverse((o) => {
      if (o.name === 'occupant-head') {
        headTris = Math.max(headTris, (o as THREE.Mesh).geometry.getAttribute('position').count / 3);
      }
    });
    // Head box + hair alone would be 24 tris; eyes/brows/nose/lips/ears add more.
    expect(headTris).toBeGreaterThan(60);
    expect(view.group.getObjectByName('wall-clock-0')).toBeTruthy();
    expect(view.group.getObjectByName('clock-hour')).toBeTruthy();
    expect(view.group.getObjectByName('clock-second')).toBeTruthy();
    // Hostile update inputs must not throw or NaN the clock hands.
    view.update(0.1, NaN, { x: 0, z: 0 }, true, NaN);
    view.update(0.1, 5, { x: 0, z: 0 }, false, 15.5);
    const hourHand = view.group.getObjectByName('clock-hour')!;
    expect(Number.isFinite(hourHand.rotation.z)).toBe(true);
    expect(hourHand.rotation.z).toBeCloseTo(-clockHands(15.5).hourAngle, 6);
    view.dispose();
  });

  it('layout/palette unchanged by the round (ground truth intact)', () => {
    const eb = enterable();
    const layout = layoutInterior(eb);
    expect(layout.occupants.length).toBeGreaterThanOrEqual(3);
    expect(layout.palette.wall).toMatch(/^#[0-9a-f]{6}$/);
    const interiors = src('interiors.ts');
    expect(interiors).toContain('plain signboard, no lettering');
    expect(interiors).not.toContain('snow');
  });
});
