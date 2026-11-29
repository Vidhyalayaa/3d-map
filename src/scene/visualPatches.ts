import * as THREE from 'three';
import { visualUniforms } from './colorMode';

/**
 * Small shader patches for the stylised view's materials: ground tonal variation,
 * water glint and tree-crown wind sway. Each patch sets numeric `userData` flags so
 * serialize.ts can re-apply it after the worker boundary (functions cannot cross).
 * All patches chain any existing onBeforeCompile (e.g. the mono blend in colorMode.ts
 * is applied later and chains these in turn), and extend the program cache key.
 */

const NOISE = /* glsl */ `
float vpHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vpNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(vpHash(i), vpHash(i + vec2(1, 0)), u.x), mix(vpHash(i + vec2(0, 1)), vpHash(i + vec2(1, 1)), u.x), u.y); }
float vpFbm(vec2 p) { return 0.55 * vpNoise(p) + 0.3 * vpNoise(p * 2.2 + 7.0) + 0.15 * vpNoise(p * 4.6 + 3.0); }
`;

const WORLD_POS = /* glsl */ `
varying vec3 vVpWPos;
`;

/** Linear-space vec3 literal for a hex colour, matching how geometry vertex colours are stored. */
export function lin3(hex: string): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}
// Area colours from landscape.ts AREA_COLORS (kept in sync by hand; the shader
// branches below key on the exact vertex colour, so they only fire on those areas).
const PARK_GREEN = lin3('#82bf5f'); // AREA_COLORS.park
const PLAZA_CREAM = lin3('#e2d8c2'); // AREA_COLORS.plaza

/**
 * World-space tonal variation for flat ground layers (greens, earth slab): two
 * scales of noise so lawns, fields and bare earth never read as one flat colour,
 * plus a warm dry tint drifting across fields. Shader-only, no textures.
 */
export function patchGroundTone(mat: THREE.Material) {
  if (mat.userData.groundTonePatched) return;
  mat.userData.groundTonePatched = true;
  mat.userData.groundTone = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvVpWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 gp = vVpWPos.xz;
          vec3 baseCol = diffuseColor.rgb;
          // Broad drift (whole fields/plots differ) + medium mottling + fine grain.
          diffuseColor.rgb *= 0.90 + 0.18 * vpFbm(gp * 0.02);
          diffuseColor.rgb *= 0.93 + 0.12 * vpFbm(gp * 0.16 + 4.0);
          diffuseColor.rgb *= 0.97 + 0.06 * vpNoise(gp * 2.6);
          // Dry-season warmth: greener ground drifts yellow-green in patches.
          float dry = smoothstep(0.55, 0.85, vpFbm(gp * 0.045 + 11.0));
          float greenish = smoothstep(0.02, 0.12, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.02, 0.78), dry * greenish * 0.5);
          // Park lawns (exact park area colour): mow stripes, deeper lush
          // patches and worn yellow-brown drift, so a municipal lawn reads
          // maintained but lived-in rather than one flat green.
          float parkMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${PARK_GREEN}));
          if (parkMask > 0.001) {
            float stripe = 0.5 + 0.5 * sin(gp.x * 2.62);
            diffuseColor.rgb *= mix(1.0, 0.94 + 0.11 * stripe, parkMask);
            float lush = smoothstep(0.35, 0.75, vpFbm(gp * 0.05 + 3.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.98, 0.80), lush * parkMask * 0.6);
            float worn = smoothstep(0.62, 0.9, vpFbm(gp * 0.09 + 17.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 1.04, 0.68), worn * parkMask * 0.45);
          }
          // Plaza paving (exact plaza area colour): paver joints, per-paver
          // tone variation and foot-polished patches.
          float plazaMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${PLAZA_CREAM}));
          if (plazaMask > 0.001) {
            vec2 pc = gp / 0.45;
            vec2 pf = fract(pc);
            float joint = smoothstep(0.0, 0.07, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)));
            float paverTone = 0.9 + 0.18 * vpHash(floor(pc));
            diffuseColor.rgb *= mix(1.0, mix(0.74, paverTone, joint), plazaMask);
            float polish = smoothstep(0.55, 0.85, vpFbm(gp * 0.06 + 23.0));
            diffuseColor.rgb *= 1.0 - 0.07 * polish * plazaMask;
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|groundTone`;
  mat.needsUpdate = true;
}

/**
 * Stylised water: deepens the colour at grazing angles (fresnel) and adds a cheap
 * animated normal ripple so the sun glints off the surface instead of a flat fill.
 * The realistic view has its own full water shader.
 */
export function patchWaterGlint(mat: THREE.Material) {
  if (mat.userData.waterGlintPatched) return;
  mat.userData.waterGlintPatched = true;
  mat.userData.waterGlint = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvVpWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${WORLD_POS}\nuniform float uTime;\n${NOISE}
        float vpWave(vec2 p) {
          float t = uTime;
          return vpNoise(p * 0.35 + vec2(t * 0.05, t * 0.03)) * 0.7
            + vpNoise(p * 1.4 + vec2(-t * 0.18, t * 0.11)) * 0.3;
        }
        vec3 vpBump(vec3 pos, vec3 n, float h) {
          vec3 dx = dFdx(pos), dy = dFdy(pos);
          vec3 r1 = cross(dy, n), r2 = cross(n, dx);
          float det = dot(dx, r1);
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          vec3 r = abs(det) * n - g;
          return dot(r, r) > 1e-24 && abs(det) > 1e-12 ? normalize(r) : n;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // Slightly deeper blue-green than the flat area colour, siltier in patches.
          float silt = vpFbm(vVpWPos.xz * 0.015 + 5.0);
          diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.55, 0.85, 1.05), diffuseColor.rgb * vec3(0.7, 0.95, 0.9), silt);
          // Grazing angles mirror the sky: lighten towards a pale blue.
          vec3 vDir = normalize(vVpWPos - cameraPosition);
          float fres = pow(1.0 - abs(vDir.y), 3.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.58, 0.68), fres * 0.45);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float fade = clamp(1.0 - length(vViewPosition) / 1500.0, 0.15, 1.0);
          normal = vpBump(-vViewPosition, normal, vpWave(vVpWPos.xz) * 0.22 * fade);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|waterGlint`;
  mat.needsUpdate = true;
}

/**
 * Gentle wind sway for instanced foliage (tree crowns, bushes): the top of each
 * crown leans a few centimetres on a slow sine, phased per instance from its
 * position so a street of trees never moves in lockstep. `base`/`span` map local
 * height to the sway weight; `amp` is the peak lean in metres. Amplitude is small
 * enough that the (unpatched, on-demand) shadow map never visibly disagrees.
 */
export function patchCrownSway(mat: THREE.Material, base = 2.2, span = 3.5, amp = 0.07) {
  if (mat.userData.crownSwayPatched) return;
  mat.userData.crownSwayPatched = true;
  mat.userData.crownSway = 1;
  mat.userData.crownSwayBase = base;
  mat.userData.crownSwaySpan = span;
  mat.userData.crownSwayAmp = amp;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float swayW = clamp((transformed.y - ${base.toFixed(2)}) / ${span.toFixed(2)}, 0.0, 1.0);
          swayW *= swayW;
          float swayPhase = 0.0;
          #ifdef USE_INSTANCING
            swayPhase = dot(instanceMatrix[3].xz, vec2(0.37, 0.53));
          #endif
          float sway = sin(uTime * 1.25 + swayPhase) + 0.5 * sin(uTime * 2.3 + swayPhase * 1.7);
          transformed.x += sway * ${amp.toFixed(3)} * swayW;
          transformed.z += sway * ${(amp * 0.6).toFixed(3)} * swayW;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|sway${base}/${span}/${amp}`;
  mat.needsUpdate = true;
}

/**
 * Weathered stone/plaster feel for the hand-built Central Park static mesh
 * (wall, obelisk, memorial, pool rim, painted pillars): fine grain, brown
 * ground grime near the soil line and faint rain streaks down tall stonework.
 * World-space, so it needs no UVs and no textures.
 */
export function patchParkStone(mat: THREE.Material) {
  if (mat.userData.parkStonePatched) return;
  mat.userData.parkStonePatched = true;
  mat.userData.parkStone = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvVpWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 sp = vVpWPos;
          // Stone/plaster grain at two scales.
          diffuseColor.rgb *= 0.95 + 0.09 * vpNoise(sp.xz * 3.1 + sp.y * 1.7);
          diffuseColor.rgb *= 0.96 + 0.07 * vpFbm(sp.xz * 0.4 + sp.y * 0.3);
          // Ground grime: darker and browner near the soil line, patchy.
          float grime = (1.0 - smoothstep(0.0, 0.75, sp.y)) * (0.45 + 0.55 * vpNoise(sp.xz * 1.9));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.66, 0.55), grime * 0.55);
          // Rain streaks running down tall stonework (obelisk, pillars).
          float streak = smoothstep(0.55, 0.9, vpNoise(vec2(dot(sp.xz, vec2(0.83, 0.55)) * 2.6, sp.y * 0.12)));
          diffuseColor.rgb *= 1.0 - 0.10 * streak * smoothstep(0.8, 2.0, sp.y);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|parkStone`;
  mat.needsUpdate = true;
}
