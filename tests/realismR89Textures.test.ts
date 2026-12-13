/**
 * Round 89 — textures/materials pipeline + capability sweep.
 * Higgsfield / Claude / Anthropic: no connector exists, never claimed.
 * Krea/FLUX/MeltFlex/WebCAD: not connected. Runway: connected (free
 * plan), one asphalt candidate generated and rejected (2×2 repeat).
 * Integrated: built-in-media asphalt/brick/rooftile/leaf + procedural
 * plaster/soil/dirt/fabric/bark, seam-fixed, height in alpha.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync, statSync } from 'node:fs';
import {
  TEX_KIND, TEX_SPECS, patchTextureByCode, patchTextureDetail,
  setTextureQuality, texQuality, type TexKindName,
} from '../src/scene/texturePipeline';
import { QUALITY_PRESETS } from '../src/scene/qualityPresets';
import { serializeObject, deserializeObjects } from '../src/scene/serialize';

const manifest = JSON.parse(readFileSync('public/textures/manifest.json', 'utf8'));

const shaderText = (m: THREE.Material) => {
  const sh = {
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>',
    uniforms: {} as Record<string, unknown>,
  };
  m.onBeforeCompile(sh as never, null as never);
  return sh;
};

describe('R89 texture assets', () => {
  it('manifest matches TEX_SPECS and files on disk, budget modest', () => {
    const kinds = Object.keys(TEX_SPECS) as TexKindName[];
    expect(kinds.sort()).toEqual(
      ['asphalt', 'bark', 'brick', 'dirt', 'fabric', 'leaf', 'plaster', 'rooftile', 'soil']);
    let total = 0;
    for (const k of kinds) {
      const spec = TEX_SPECS[k];
      const entry = manifest.textures[k];
      expect(entry, k).toBeTruthy();
      expect(entry.size).toBe(spec.size);
      expect(entry.tileMetres).toEqual(spec.tile);
      expect(entry.strength).toBe(spec.strength);
      entry.mean.forEach((v: number, i: number) =>
        expect(Math.abs(v - spec.mean[i])).toBeLessThan(0.001));
      const bytes = statSync(`public/${spec.file}`).size;
      expect(bytes).toBe(entry.bytes);
      expect(bytes).toBeGreaterThan(10_000);
      total += bytes;
      // Seam ratio ~1 = edge discontinuity no worse than interior grain.
      expect(entry.seamAfter, k).toBeLessThan(1.45);
      expect(entry.normalGradMean).toBeGreaterThan(0);
      expect(spec.size).toBeGreaterThanOrEqual(512);
      expect(spec.size).toBeLessThanOrEqual(768); // honest: not 4K assets
    }
    expect(total).toBe(manifest.totalBytes);
    expect(total).toBeLessThan(1_400_000);
  });

  it('provenance recorded per kind, no Higgsfield/Claude claim', () => {
    for (const k of ['asphalt', 'brick', 'rooftile', 'leaf'])
      expect(manifest.textures[k].source).toContain('built-in media generation');
    for (const k of ['plaster', 'soil', 'dirt', 'fabric', 'bark'])
      expect(manifest.textures[k].source).toContain('procedural');
    expect(manifest.note).toContain('Runway asphalt candidate rejected');
    expect(manifest.note).toContain('none claimed');
  });
});

describe('R89 texture patch', () => {
  it('chains triplanar sampler + bump + roughness + mono-safe chroma', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchTextureDetail(m, 'asphalt');
    expect(m.userData.texKind).toBe(TEX_KIND.asphalt);
    const sh = shaderText(m);
    expect(sh.fragmentShader).toContain('uniform sampler2D uTex89');
    expect(sh.fragmentShader).toContain('tW.x');
    expect(sh.fragmentShader).toContain('texBump89');
    expect(sh.fragmentShader).toContain('roughnessFactor = clamp(roughnessFactor');
    expect(sh.fragmentShader).toContain('(1.0 - uMono89)');
    expect(sh.uniforms.uTex89).toBeTruthy();
    expect(m.customProgramCacheKey()).toContain('tex89-asphalt');
  });

  it('building extras blend rooftile/brick by mask only', () => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchTextureDetail(m, 'plaster', { roof: 'rooftile', wall: 'brick' });
    const sh = shaderText(m);
    expect(sh.fragmentShader).toContain('uTexRoof89');
    expect(sh.fragmentShader).toContain('uTexWall89');
    expect(sh.fragmentShader).toContain('tRoofM');
    expect(sh.fragmentShader).toContain('tWallM');
    expect(m.userData.texExtra).toBe(TEX_KIND.rooftile * 16 + TEX_KIND.brick);
  });

  it('first patch wins, unknown kind/code and basic material no-op', () => {
    const m = new THREE.MeshLambertMaterial();
    patchTextureDetail(m, 'soil');
    const key = m.customProgramCacheKey();
    patchTextureDetail(m, 'asphalt');
    expect(m.customProgramCacheKey()).toBe(key);
    expect(m.userData.texKind).toBe(TEX_KIND.soil);
    const bad = new THREE.MeshLambertMaterial();
    patchTextureByCode(bad, 999);
    patchTextureByCode(bad, NaN);
    expect(bad.userData.texKind).toBeUndefined();
    const basic = new THREE.MeshBasicMaterial();
    patchTextureDetail(basic, 'asphalt');
    expect(basic.userData.texKind).toBeUndefined();
  });

  it('serialize round-trip re-applies texture kind + extras', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchTextureDetail(mat, 'plaster', { roof: 'rooftile', wall: 'brick' });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'buildings';
    const { objects } = serializeObject(mesh);
    const group = deserializeObjects(objects);
    const out = (group.children[0] as THREE.Mesh).material as THREE.Material;
    expect(out.userData.texKind).toBe(TEX_KIND.plaster);
    expect(out.userData.texExtra).toBe(TEX_KIND.rooftile * 16 + TEX_KIND.brick);
    expect(shaderText(out).fragmentShader).toContain('uTexRoof89');
  });
});

describe('R89 quality / 4K output path', () => {
  it('anisotropy + texDetail monotonic across presets, ultra max', () => {
    const order = ['low', 'medium', 'high', 'ultra'] as const;
    for (let i = 1; i < order.length; i++) {
      expect(QUALITY_PRESETS[order[i]].anisotropy)
        .toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].anisotropy);
      expect(QUALITY_PRESETS[order[i]].texDetail)
        .toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].texDetail);
    }
    expect(QUALITY_PRESETS.ultra.anisotropy).toBe(16);
    expect(QUALITY_PRESETS.ultra.pixelCap).toBe(2);
    expect(QUALITY_PRESETS.ultra.pixelFloor).toBe(2);
  });

  it('setTextureQuality clamps hostile values', () => {
    setTextureQuality(999, 99);
    expect(texQuality.anisotropy).toBe(16);
    expect(texQuality.detail).toBe(1.25);
    setTextureQuality(NaN, NaN);
    expect(texQuality.anisotropy).toBe(8);
    expect(texQuality.detail).toBe(1);
    setTextureQuality(0, -1);
    expect(texQuality.anisotropy).toBe(1);
    expect(texQuality.detail).toBe(0);
    setTextureQuality(8, 1);
  });
});
