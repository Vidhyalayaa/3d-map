import * as THREE from 'three';

/**
 * ROUND 97 — enterable-interior realism (buildings aspect).
 *
 * Audit gap: exteriors got R87/R94 shader detail, but interiors
 * (Phase 4) were never touched by the R85–R96 realism passes —
 * interiors.ts had zero onBeforeCompile, one flat vertex-colour
 * MeshStandardMaterial at roughness 0.92 for everything (plaster =
 * sofa fabric = fridge enamel = skin), door inset panels in the
 * exact door colour (invisible), a flat HSL-colour TV screen, a
 * wall clock with one static hand, and occupant figures whose
 * heads were featureless boxes (no eyes/brows/nose/lips at all).
 *
 * This module is the shader-first fix, zero new draw calls and
 * (apart from a few occupant face boxes) zero new triangles:
 * every interior box carries per-vertex local position / half
 * extents / material kind / seed attributes (BoxBatch in
 * interiors.ts), and one shared onBeforeCompile patch shades
 * plaster mottle + grime, floor tile grout with per-tile tint,
 * wood grain, fabric weave, curtain folds, ceramic/metal/skin/
 * hair/leaf/paper/glass response, plain goods label bands (no
 * lettering, ever), edge contact AO and per-kind roughness/
 * metalness. Seeded per building so neighbours differ.
 *
 * Ground truth: interiors stay parametric dressing derived from
 * real footprints — no invented businesses, names or sign text;
 * goods bands and calendar/photo frames stay plain.
 */

export type InteriorKindName =
  | 'generic' | 'plaster' | 'floor' | 'wood' | 'fabric' | 'curtain'
  | 'ceramic' | 'metal' | 'goods' | 'skin' | 'hair' | 'leaf' | 'paper' | 'glass';

/** Attribute value per kind (must match the GLSL branch order). */
export const INTERIOR_KIND_ID: Record<InteriorKindName, number> = {
  generic: 0, plaster: 1, floor: 2, wood: 3, fabric: 4, curtain: 5,
  ceramic: 6, metal: 7, goods: 8, skin: 9, hair: 10, leaf: 11, paper: 12, glass: 13,
};

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Deterministic 0..1 hash of an integer seed + salt (hostile-safe). */
export function interiorHash(seed: number, salt = 0): number {
  const s = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) : 0;
  const k = Number.isFinite(salt) ? Math.floor(Math.abs(salt)) : 0;
  let h = (s * 2654435761 + k * 40503 + 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface InteriorProfile {
  /** Floor tile size in metres. */
  tileM: number;
  /** Wood-grain stripe frequency (rad/m across the grain). */
  grainFreq: number;
  /** Curtain fold frequency (rad/m across the curtain). */
  foldFreq: number;
  /** Overall detail strength 0.85..1.1 (seeded, subtle). */
  strength: number;
}

/** Seeded per-building interior character; bounded for any input. */
export function interiorProfile(seed: number): InteriorProfile {
  return {
    tileM: 0.34 + interiorHash(seed, 1) * 0.16, // 0.34..0.50 m tiles
    grainFreq: 46 + interiorHash(seed, 2) * 26, // 46..72
    foldFreq: 34 + interiorHash(seed, 3) * 18, // 34..52
    strength: 0.85 + interiorHash(seed, 4) * 0.25, // 0.85..1.10
  };
}

export interface InteriorPaletteLike {
  wall: string; accent: string; floor: string; curtain: string; sofa: string; wood: string;
}

const WOOD_HEXES = new Set([
  '#6b4a2f', '#7a5a3a', '#5a3d28', '#4a3421', '#8a6a4a', '#9a7b52',
  '#5a4632', '#3d2b1a', '#c9b18c', '#7c4526', '#9a5a34',
]);
const LEAF_HEXES = new Set(['#3f6b35', '#4d7d40', '#466f3a', '#7fb069']);

/**
 * Classify one interior box colour into a material kind. Palette
 * identity wins (sofa browns are fabric, not wood); otherwise a
 * conservative colour heuristic. Hostile input reads 'generic'.
 * Explicit kinds at call sites always override this.
 */
export function classifyInteriorKind(
  color: string,
  palette?: InteriorPaletteLike | null,
  hint?: InteriorKindName,
): InteriorKindName {
  if (hint) return hint;
  if (typeof color !== 'string') return 'generic';
  const c = color.toLowerCase();
  if (palette) {
    if (c === palette.wall.toLowerCase()) return 'plaster';
    if (c === palette.floor.toLowerCase()) return 'floor';
    if (c === palette.curtain.toLowerCase()) return 'curtain';
    if (c === palette.sofa.toLowerCase() || c === palette.accent.toLowerCase()) return 'fabric';
    if (c === palette.wood.toLowerCase()) return 'wood';
  }
  if (WOOD_HEXES.has(c)) return 'wood';
  if (LEAF_HEXES.has(c)) return 'leaf';
  const m = /^#([0-9a-f]{6})$/.exec(c);
  if (!m) return 'generic';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (luma > 0.84 && sat < 0.22) return 'plaster'; // bedding, sink, ceiling whites
  if (sat < 0.09 && luma > 0.18 && luma < 0.85) return 'metal'; // greys: stove, till, tap
  if (r > g && g > b && r - b > 0.1 && luma > 0.06 && luma < 0.42) return 'wood';
  if (sat > 0.32) return 'fabric'; // saturated cloth/goods colours
  return 'generic';
}

/** Per-kind roughness the shader applies (CPU mirror for tests). */
export function interiorRoughness(kind: InteriorKindName): number {
  switch (kind) {
    case 'glass': return 0.16;
    case 'ceramic': return 0.3;
    case 'metal': return 0.38;
    case 'floor': return 0.46;
    case 'skin': return 0.55;
    case 'goods': return 0.6;
    case 'wood': return 0.68;
    case 'paper': return 0.82;
    case 'hair': return 0.8;
    case 'plaster': return 0.92;
    case 'fabric': case 'curtain': case 'leaf': return 0.95;
    default: return 0.9;
  }
}

/** Wall-clock hand angles (radians, clockwise from 12) for an hour. */
export function clockHands(hour: number): { hourAngle: number; minuteAngle: number } {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  return {
    hourAngle: ((h % 12) / 12) * Math.PI * 2,
    minuteAngle: ((h % 1)) * Math.PI * 2,
  };
}

/** TV picture state: bounded scanline/static params (pure). */
export function tvPicture(on: boolean, time: number): { scanline: number; roll: number; staticAmt: number } {
  const t = Number.isFinite(time) ? time : 0;
  if (!on) return { scanline: 0, roll: 0, staticAmt: 0 };
  return {
    scanline: 0.16,
    roll: ((t * 0.07) % 1 + 1) % 1,
    staticAmt: 0.05 + 0.03 * Math.sin(t * 2.3),
  };
}

const INTERIOR_GLSL = /* glsl */ `
  float intHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float intNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(intHash(i), intHash(i + vec2(1.0, 0.0)), u.x),
               mix(intHash(i + vec2(0.0, 1.0)), intHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

/**
 * Patch one interior BoxBatch material with the R97 detail shader.
 * Requires aIntLocal/aIntHalf/aIntKind/aIntSeed attributes on the
 * geometry (BoxBatch always writes them). Composes with the mono
 * patch (colorMode wraps onBeforeCompile after this).
 */
export function applyInteriorDetail(mat: THREE.MeshStandardMaterial, seed: number): void {
  const prof = interiorProfile(seed);
  const seedF = Number.isFinite(seed) ? (Math.abs(Math.floor(seed)) % 997) / 997 : 0;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uIntSeed = { value: seedF };
    shader.uniforms.uIntTile = { value: prof.tileM };
    shader.uniforms.uIntGrain = { value: prof.grainFreq };
    shader.uniforms.uIntFold = { value: prof.foldFreq };
    shader.uniforms.uIntStrength = { value: prof.strength };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aIntLocal;
        attribute vec3 aIntHalf;
        attribute float aIntKind;
        attribute float aIntSeed;
        varying vec3 vIntLocal;
        varying vec3 vIntHalf;
        varying float vIntKind;
        varying float vIntSeed;
        varying vec3 vIntNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vIntLocal = aIntLocal;
        vIntHalf = aIntHalf;
        vIntKind = aIntKind;
        vIntSeed = aIntSeed;
        vIntNormal = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uIntSeed;
        uniform float uIntTile;
        uniform float uIntGrain;
        uniform float uIntFold;
        uniform float uIntStrength;
        varying vec3 vIntLocal;
        varying vec3 vIntHalf;
        varying float vIntKind;
        varying float vIntSeed;
        varying vec3 vIntNormal;
        ${INTERIOR_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 lp = vIntLocal;
          vec3 hp = max(vIntHalf, vec3(0.001));
          vec3 np = lp / hp;
          vec3 an = abs(normalize(vIntNormal));
          float kind = vIntKind;
          float sd = vIntSeed * 17.0 + uIntSeed * 31.0;
          // Face-plane coordinates (metres) + tangential normalized coords.
          vec2 fuv = an.y > 0.5 ? lp.xz : (an.x > 0.5 ? lp.zy : lp.xy);
          vec2 tn = an.y > 0.5 ? np.xz : (an.x > 0.5 ? np.zy : np.xy);
          float edge = max(abs(tn.x), abs(tn.y));
          // Contact grounding: darken toward box edges (bevel/AO cue)
          // and toward the floor on tall vertical faces; faint top light.
          float shade = mix(0.84, 1.0, smoothstep(1.0, 0.8, edge));
          if (an.y < 0.5 && hp.y > 0.18) {
            float hgt = lp.y + hp.y;
            shade *= mix(0.76, 1.0, smoothstep(0.0, 0.18, hgt));
            shade *= 1.0 + 0.05 * smoothstep(0.85, 1.0, np.y);
          }
          float mottle = intNoise(fuv * 6.0 + sd) * 0.5 + intNoise(fuv * 23.0 + sd * 1.7) * 0.5;
          shade *= 0.96 + mottle * 0.07;
          if (kind > 0.5 && kind < 1.5) {
            // Plaster: trowel bands, vertical streaks, bottom grime.
            shade *= 1.0 + sin(lp.y * 21.0 + intNoise(fuv * 3.0 + sd) * 4.0) * 0.014;
            shade *= 0.97 + intNoise(vec2(fuv.x * 13.0 + sd, sd)) * 0.05 * smoothstep(0.2, 1.0, np.y);
            if (an.y < 0.5) shade *= mix(0.88, 1.0, smoothstep(-1.0, -0.55, np.y));
          } else if (kind > 1.5 && kind < 2.5) {
            // Floor: seeded tile grid, grout lines, per-tile tint, speckle.
            if (an.y > 0.5 && vIntNormal.y > 0.0) {
              vec2 tp = (lp.xz + sd) / uIntTile;
              vec2 cell = floor(tp);
              vec2 fr = abs(fract(tp) - 0.5);
              float grout = smoothstep(0.46, 0.5, max(fr.x, fr.y));
              float tint = 0.93 + intHash(cell + sd) * 0.1;
              shade *= tint * (1.0 - grout * 0.38);
              shade *= 0.97 + intHash(floor(lp.xz * 90.0) + sd) * 0.05;
            }
          } else if (kind > 2.5 && kind < 3.5) {
            // Wood: grain along the longest axis, plank seams on wide faces.
            float across = hp.y >= hp.x && hp.y >= hp.z ? lp.x
              : (hp.x >= hp.z ? lp.z : lp.x);
            float along = hp.y >= hp.x && hp.y >= hp.z ? lp.y
              : (hp.x >= hp.z ? lp.x : lp.z);
            float grain = sin(across * uIntGrain + intNoise(vec2(along * 1.6, sd)) * 5.0 + sd);
            shade *= 0.93 + grain * 0.055 + intNoise(vec2(across * 90.0, along * 2.0 + sd)) * 0.04;
            if (max(hp.x, hp.z) > 0.45 && an.y < 0.5) {
              float seam = smoothstep(0.47, 0.5, abs(fract(across / 0.17) - 0.5));
              shade *= 1.0 - seam * 0.22;
            }
          } else if (kind > 3.5 && kind < 4.5) {
            // Fabric: fine weave + soft large folds.
            float weave = sin(fuv.x * 290.0) * sin(fuv.y * 290.0);
            shade *= 1.0 + weave * 0.022;
            shade *= 0.95 + intNoise(vec2(fuv.x * 4.0 + sd, fuv.y * 1.2)) * 0.09;
          } else if (kind > 4.5 && kind < 5.5) {
            // Curtain: vertical fold shading, hem shadow, weave.
            shade *= 0.86 + (0.5 + 0.5 * sin(fuv.x * uIntFold + sd)) * 0.24;
            shade *= 1.0 + sin(fuv.x * 290.0) * sin(fuv.y * 290.0) * 0.018;
            shade *= mix(0.82, 1.0, smoothstep(-1.0, -0.8, np.y));
          } else if (kind > 5.5 && kind < 6.5) {
            shade *= 0.98 + mottle * 0.03; // ceramic: near-clean glaze
          } else if (kind > 6.5 && kind < 7.5) {
            // Metal: brushed streaks + handling smudge.
            shade *= 0.96 + intNoise(vec2(fuv.x * 170.0 + sd, fuv.y * 2.0)) * 0.07;
            shade *= 0.97 + intNoise(fuv * 9.0 + sd) * 0.05;
          } else if (kind > 7.5 && kind < 8.5) {
            // Goods: plain label band (no lettering), dark cap, seam.
            float band = smoothstep(0.42, 0.34, abs(np.y));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.3 + vec3(0.58), band * 0.55);
            shade *= 1.0 - smoothstep(0.78, 0.95, np.y) * 0.25;
            shade *= 1.0 - smoothstep(0.96, 1.0, abs(np.x)) * 0.18;
          } else if (kind > 8.5 && kind < 9.5) {
            shade *= 0.97 + mottle * 0.05; // skin: gentle tone variation
          } else if (kind > 9.5 && kind < 10.5) {
            shade *= 0.92 + (0.5 + 0.5 * sin(fuv.x * 210.0 + lp.y * 9.0 + sd)) * 0.14; // hair strands
          } else if (kind > 10.5 && kind < 11.5) {
            shade *= 0.82 + intNoise(fuv * 17.0 + sd) * 0.36; // leaf clusters
          } else if (kind > 11.5 && kind < 12.5) {
            // Paper/calendar/photo: plain inset border, no lettering.
            float border = smoothstep(0.86, 0.8, edge);
            shade *= mix(0.9, 1.02, border);
          } else if (kind > 12.5) {
            // Glass inset: diagonal daylight streak + bottom dust.
            float streak = smoothstep(0.32, 0.0, abs(fuv.x * 0.7 + fuv.y - sd * 0.01));
            shade *= 1.0 + streak * 0.16;
            shade *= mix(0.9, 1.0, smoothstep(-1.0, -0.4, np.y));
          }
          diffuseColor.rgb *= mix(1.0, shade, uIntStrength);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          float k = vIntKind;
          roughnessFactor = k > 12.5 ? 0.16 : k > 11.5 ? 0.82 : k > 10.5 ? 0.95
            : k > 9.5 ? 0.8 : k > 8.5 ? 0.55 : k > 7.5 ? 0.6 : k > 6.5 ? 0.38
            : k > 5.5 ? 0.3 : k > 4.5 ? 0.95 : k > 3.5 ? 0.95 : k > 2.5 ? 0.68
            : k > 1.5 ? 0.46 : k > 0.5 ? 0.92 : 0.9;
        }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        if (vIntKind > 6.5 && vIntKind < 7.5) metalnessFactor = 0.35;`,
      );
  };
  mat.customProgramCacheKey = () => 'interior-r97';
}

export interface TvScreen {
  material: THREE.MeshBasicMaterial;
  /** Feed on/off + clock; colour base stays with the caller. */
  setPicture(on: boolean, time: number): void;
}

/**
 * TV screen material: scanlines, a slow rolling brightness bar,
 * static shimmer and vignette over the caller's base colour —
 * replaces the flat HSL rectangle. Off = plain dark glass.
 */
export function createTvScreen(): TvScreen {
  const uniforms = {
    uTvTime: { value: 0 },
    uTvOn: { value: 0 },
  };
  const material = new THREE.MeshBasicMaterial({ color: '#0b0e13' });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTvTime = uniforms.uTvTime;
    shader.uniforms.uTvOn = uniforms.uTvOn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTvUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTvUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTvTime;
        uniform float uTvOn;
        varying vec2 vTvUv;
        float tvHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uTvOn > 0.5) {
          float scan = 1.0 - 0.16 * (0.5 + 0.5 * sin(vTvUv.y * 440.0));
          float roll = 1.0 + 0.1 * smoothstep(0.16, 0.0, abs(fract(vTvUv.y - uTvTime * 0.07) - 0.5) - 0.34);
          float stat = tvHash(floor(vTvUv * vec2(180.0, 110.0)) + floor(uTvTime * 24.0));
          vec2 vc = vTvUv - 0.5;
          float vig = 1.0 - dot(vc, vc) * 0.55;
          diffuseColor.rgb *= scan * roll * vig;
          diffuseColor.rgb += vec3(stat * 0.045);
        } else {
          // Dark glass: faint diagonal room reflection.
          float streak = smoothstep(0.3, 0.0, abs(vTvUv.x * 0.7 + vTvUv.y - 0.85));
          diffuseColor.rgb += vec3(streak * 0.035);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'tv-screen-r97';
  return {
    material,
    setPicture(on: boolean, time: number) {
      uniforms.uTvOn.value = on ? 1 : 0;
      uniforms.uTvTime.value = Number.isFinite(time) ? time : 0;
    },
  };
}

export { clamp01 as interiorClamp01 };
