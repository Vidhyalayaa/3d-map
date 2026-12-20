import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Scene } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { touchActionButtons } from '../src/scene/touchActions';
import { Explore } from '../src/scene/explore';
import { frondProfile, patchFoliageTone, patchWaterGlint } from '../src/scene/visualPatches';
import { applyTint, applyVehicleDetail } from '../src/scene/traffic';
import { hairPartingX, patchHairStrands } from '../src/scene/humanModel';
import { cueConcurrencyGain } from '../src/scene/worldAudio';
import { adaptPixelRatio } from '../src/scene/CityScene';

const compile = (mat: THREE.Material) => {
  const shader = {
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <opaque_fragment>',
    uniforms: {} as Record<string, { value: unknown }>,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return shader;
};
const codes = (mode: string, ctx = {}) =>
  touchActionButtons(mode, ctx).map((b) => b.code);

describe('R111 — remaining touch actions', () => {
  it('walk: Crouch always; J/M/P/Z/Store only when relevant', () => {
    expect(codes('walk')).toContain('KeyX');
    expect(codes('walk')).not.toContain('KeyJ');
    expect(codes('walk')).not.toContain('KeyM');
    expect(codes('walk')).not.toContain('KeyP');
    expect(codes('walk', { tradeNear: true })).toContain('KeyJ');
    expect(codes('walk', { catalogueOpen: true }))
      .toEqual(expect.arrayContaining(['KeyJ', 'KeyJ+shift', 'Enter']));
    expect(codes('walk', { npcNear: true })).toContain('KeyM');
    expect(codes('walk', { carrying: true }))
      .toEqual(expect.arrayContaining(['KeyP', 'KeyZ']));
    expect(codes('walk', { pickupNear: true })).toContain('KeyP');
    expect(codes('walk', { pickupNear: true })).not.toContain('KeyZ');
    expect(codes('walk', { trunkReady: true })).toContain('KeyP+shift');
    const crouch = touchActionButtons('walk').find((b) => b.code === 'KeyX');
    const stand = touchActionButtons('walk', { crouched: true })
      .find((b) => b.code === 'KeyX');
    expect(crouch?.label).toBe('Crouch');
    expect(stand?.label).toBe('Stand');
  });

  it('spend guards in aria: Give item-only, Glovebox take-only', () => {
    const give = touchActionButtons('walk', { npcNear: true })
      .find((b) => b.code === 'KeyM');
    expect(give?.aria).toContain('money stays Shift+M keyboard');
    const glove = touchActionButtons('drive').find((b) => b.code === 'KeyJ');
    expect(glove?.aria).toContain('Shift+J stores, keyboard');
    expect(codes('drive')).toContain('KeyV');
  });

  it('tapAction routes J/M/P/Z/X/V and pseudo-shift codes', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document',
      Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const ex = new Explore(new PerspectiveCamera(),
      { target: new THREE.Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls,
      new Scene(),
      Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
    const anyEx = ex as unknown as Record<string, unknown>;
    anyEx.mode = 'walk';
    const spy = (name: string) => {
      const fn = vi.fn(() => true); anyEx[name] = fn; return fn;
    };
    const cycle = spy('cycleCatalogue');
    expect(ex.tapAction('KeyJ')).toBe(true);
    expect(cycle).toHaveBeenLastCalledWith(false);
    expect(ex.tapAction('KeyJ+shift')).toBe(true);
    expect(cycle).toHaveBeenLastCalledWith(true);
    const give = spy('giveToNpc');
    ex.tapAction('KeyM'); expect(give).toHaveBeenLastCalledWith(false);
    const thr = spy('throwCarried'); ex.tapAction('KeyZ');
    expect(thr).toHaveBeenCalled();
    const pick = spy('pickupDropped'); const store = spy('storeToTrunk');
    ex.tapAction('KeyP'); expect(pick).toHaveBeenCalled();
    ex.tapAction('KeyP+shift'); expect(store).toHaveBeenCalled();
    expect(ex.isCrouched).toBe(false);
    ex.tapAction('KeyX'); expect(ex.isCrouched).toBe(true);
    anyEx.mode = 'drive';
    const glove = spy('gloveboxTransfer');
    ex.tapAction('KeyJ'); expect(glove).toHaveBeenLastCalledWith(false);
    anyEx.entry = { switchSeat: vi.fn() };
    expect(ex.tapAction('KeyV')).toBe(true);
    expect((anyEx.entry as { switchSeat: ReturnType<typeof vi.fn> })
      .switchSeat).toHaveBeenCalled();
    anyEx.mode = 'map';
    expect(ex.tapAction('KeyX')).toBe(false);
    ex.dispose();
    vi.unstubAllGlobals();
  });
});

describe('R111 — shader increments', () => {
  it('hair parting: seeded offset bounded, shader carries it', () => {
    for (let s = -50; s < 200; s += 7) {
      expect(Math.abs(hairPartingX(s))).toBeLessThanOrEqual(0.045);
    }
    expect(hairPartingX(Number.NaN)).toBeCloseTo(-0.045, 6);
    expect(hairPartingX(3)).not.toBeCloseTo(hairPartingX(11), 4);
    const mat = new THREE.MeshStandardMaterial();
    patchHairStrands(mat, 5);
    expect(compile(mat).fragmentShader).toContain('partLine');
    expect(mat.customProgramCacheKey()).toContain('r112'); // R112 grey flecks bumped the key
  });

  it('frond subset: ~20% gate, shader streaks, key bumped', () => {
    let fronds = 0;
    for (let i = 0; i < 400; i++) {
      if (frondProfile(i * 13.7, i * -7.3).frond) fronds++;
    }
    expect(fronds / 400).toBeGreaterThan(0.08);
    expect(fronds / 400).toBeLessThan(0.35);
    expect(frondProfile(Number.NaN, Number.POSITIVE_INFINITY).h)
      .toBeGreaterThanOrEqual(0);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchFoliageTone(mat);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('folFrond');
    expect(s.fragmentShader).toContain('folBloom'); // R109 kept
    expect(mat.customProgramCacheKey()).toContain('frond111');
  });

  it('vehicle brake dust + bead line, R110 detail kept', () => {
    const mat = applyVehicleDetail(
      applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', true);
    const s = compile(mat);
    expect(s.fragmentShader).toContain('brakeDust');
    expect(s.fragmentShader).toContain('beadLine');
    expect(s.fragmentShader).toContain('float caliper');
    expect(mat.customProgramCacheKey()).toContain('r113');
  });

  it('water reflected-bank band + buildings splash zone', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchWaterGlint(mat);
    expect(compile(mat).fragmentShader).toContain('bankRefl');
    expect(mat.customProgramCacheKey()).toContain('R147') // R147 fish-rise cache bump;
    const buildings = readFileSync('src/scene/buildings.ts', 'utf8');
    expect(buildings).toContain('splash111');
  });
});

describe('R111 — audio + performance', () => {
  it('cueConcurrencyGain: single cue untouched, stack conservative', () => {
    expect(cueConcurrencyGain(0)).toBe(1);
    expect(cueConcurrencyGain(1)).toBeCloseTo(0.7071, 4);
    expect(cueConcurrencyGain(3)).toBeCloseTo(0.5, 6);
    expect(cueConcurrencyGain(Number.NaN)).toBe(1);
    expect(cueConcurrencyGain(-4)).toBe(1);
    const audio = readFileSync('src/scene/worldAudio.ts', 'utf8');
    expect(audio).toContain('cueConcurrencyGain(this.oneShots)');
  });

  it('adaptPixelRatio: quantised steps, deadband, hostile-safe', () => {
    expect(adaptPixelRatio(2, 20, 'high', 2)).toBeCloseTo(1.65, 6);
    expect(adaptPixelRatio(1.63, 20, 'auto', 2)).toBeCloseTo(1.3, 6); // quantised
    expect(adaptPixelRatio(1.5, 45, 'high', 2)).toBe(1.5); // deadband
    expect(adaptPixelRatio(1.5, 52, 'high', 2)).toBe(1.5); // R111 wider
    expect(adaptPixelRatio(1.5, 60, 'high', 2)).toBeCloseTo(1.6, 6);
    expect(adaptPixelRatio(1.5, Number.NaN, 'high', 2)).toBe(1.5);
    expect(adaptPixelRatio(2, 10, 'ultra', 2)).toBe(2);
  });
});
