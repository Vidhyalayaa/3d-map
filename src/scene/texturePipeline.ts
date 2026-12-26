import * as THREE from 'three';
import { APP_ROOT } from '../config';
import { colorModeUniforms } from './colorMode';
import { POM_GLSL } from './parallax';

/**
 * ROUND 89 — textures/materials pipeline.
 *
 * Audit: the city was 100% procedural GLSL (visualPatches / realistic /
 * envRealism hash-noise, vertex colours, world-space patterns, no UVs, no
 * image textures anywhere). That stays the base; this round adds real
 * seamless tileable textures (public/textures/*.webp, manifest.json with
 * provenance/sizes/seam metrics) sampled triplanar in world space, so
 * merged/instanced geometry needs no UVs and no geometry/draw calls are
 * added. RGB = albedo, alpha = derived height (bump + roughness variation
 * in-shader). The texture only modulates the existing diffuse by its
 * ratio to its own mean colour, so vertex colours, mono mode and the
 * real-mode surface shaders keep their authored look — texture adds
 * close-up grain/structure, it does not repaint the city. Mipmapped +
 * anisotropic (quality preset drives anisotropy) so close zoom stays
 * sharp and distance fades to the neutral mean (no shimmer, no blur bar).
 *
 * Provenance: asphalt/brick/rooftile/leaf from built-in media generation
 * (1600², seam-fixed/resized/height-packed by tools/make-textures.py);
 * a Runway free-plan asphalt candidate was generated and rejected
 * (visible 2×2 internal repeat). plaster/soil/dirt/fabric/bark are
 * procedural periodic-fbm in the same script. Higgsfield / Claude /
 * Anthropic / Krea / FLUX / MeltFlex / WebCAD: no usable connector
 * (checked 2026-12-12) — none claimed. Textures are 512–768², NOT 4K
 * assets; 4K is an output-resolution capability (render scale × pixel
 * ratio), recorded honestly in the R89 QC.
 */

export const TEX_KIND = {
  asphalt: 1, plaster: 2, brick: 3, soil: 4, rooftile: 5,
  dirt: 6, fabric: 7, bark: 8, leaf: 9,
} as const;
export type TexKindName = keyof typeof TEX_KIND;

export interface TexSpec {
  file: string;
  size: number;
  /** World metres covered by one tile [u, v]. */
  tile: [number, number];
  strength: number;
  /** Mean albedo (linear-ish 0..1 as stored sRGB/255), ratio normaliser. */
  mean: [number, number, number];
}

/** Mirrors public/textures/manifest.json (test-pinned against it). */
export const TEX_SPECS: Record<TexKindName, TexSpec> = {
  asphalt:  { file: 'textures/asphalt.webp',  size: 768, tile: [7.0, 7.0], strength: 0.85, mean: [0.3787, 0.3520, 0.3252] },
  plaster:  { file: 'textures/plaster.webp',  size: 512,  tile: [4.0, 4.0], strength: 0.55, mean: [0.8131, 0.7675, 0.6915] },
  brick:    { file: 'textures/brick.webp',    size: 768, tile: [1.3, 1.1], strength: 0.80, mean: [0.5737, 0.4021, 0.2919] },
  soil:     { file: 'textures/soil.webp',     size: 512,  tile: [6.0, 6.0], strength: 0.70, mean: [0.4746, 0.3735, 0.2568] },
  rooftile: { file: 'textures/rooftile.webp', size: 768, tile: [1.5, 1.9], strength: 0.75, mean: [0.6393, 0.4109, 0.2601] },
  dirt:     { file: 'textures/dirt.webp',     size: 512,  tile: [5.0, 5.0], strength: 0.70, mean: [0.6450, 0.5440, 0.4041] },
  fabric:   { file: 'textures/fabric.webp',   size: 512,  tile: [1.2, 1.2], strength: 0.50, mean: [0.7275, 0.6979, 0.6385] },
  bark:     { file: 'textures/bark.webp',     size: 512,  tile: [1.6, 3.2], strength: 0.80, mean: [0.3064, 0.2372, 0.1661] },
  leaf:     { file: 'textures/leaf.webp',     size: 768, tile: [5.0, 5.0], strength: 0.65, mean: [0.2158, 0.3304, 0.1407] },
};

const KIND_BY_CODE: Record<number, TexKindName> = Object.fromEntries(
  Object.entries(TEX_KIND).map(([k, v]) => [v, k as TexKindName]),
) as Record<number, TexKindName>;

/** Shared quality knobs (qualityPresets via CityScene.setQuality). */
export const texQuality = { anisotropy: 8, detail: 1, pom: 0, pomDepth: 0.17 };
const liveTextures = new Set<THREE.Texture>();

/**
 * REALISM ROADMAP item 4: shared parallax-occlusion uniforms. One object set is
 * assigned into every triplanar material's shader (like `colorModeUniforms`), so
 * `setTextureQuality` and the render loop update POM strength / depth / sun
 * direction live for the whole city at once. `uPomStrength89 = 0` makes the
 * march an early-out, rendering identically to the bump-only pipeline.
 */
export const pomUniforms = {
  uPomStrength89: { value: 0 },
  uPomDepth89: { value: 0.17 },
  uPomSunDir89: { value: new THREE.Vector3(0.3, 1, 0.2).normalize() },
};

export function setTextureQuality(anisotropy: number, detail: number, pom = texQuality.pom): void {
  texQuality.anisotropy = Number.isFinite(anisotropy)
    ? Math.min(16, Math.max(1, Math.round(anisotropy))) : 8;
  texQuality.detail = Number.isFinite(detail)
    ? Math.min(1.25, Math.max(0, detail)) : 1;
  texQuality.pom = Number.isFinite(pom) ? Math.min(1, Math.max(0, pom)) : 0;
  pomUniforms.uPomStrength89.value = texQuality.pom;
  pomUniforms.uPomDepth89.value = texQuality.pomDepth;
  for (const t of liveTextures) {
    t.anisotropy = texQuality.anisotropy;
    t.needsUpdate = true;
  }
}

const cache = new Map<TexKindName, THREE.Texture>();

function placeholder(spec: TexSpec): THREE.Texture {
  const data = new Uint8Array([
    Math.round(spec.mean[0] * 255), Math.round(spec.mean[1] * 255),
    Math.round(spec.mean[2] * 255), 128,
  ]);
  const t = new THREE.DataTexture(data, 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Lazily loaded shared texture per kind. In the build worker (no DOM)
 *  a neutral mean-colour placeholder is returned — the real texture is
 *  applied on the main thread when serialize.ts re-applies the patch. */
export function textureFor(kind: TexKindName): THREE.Texture {
  const hit = cache.get(kind);
  if (hit) return hit;
  const spec = TEX_SPECS[kind];
  let tex: THREE.Texture;
  if (typeof document === 'undefined') {
    tex = placeholder(spec);
  } else {
    tex = new THREE.TextureLoader().load(new URL(spec.file, APP_ROOT).href);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = texQuality.anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    liveTextures.add(tex);
  }
  cache.set(kind, tex);
  return tex;
}

const FRAG_DECL = /* glsl */ `
uniform sampler2D uTex89;
uniform vec3 uTexMean89;
uniform vec2 uTexTile89;
uniform float uTexStrength89;
uniform float uMono89;
varying vec3 vTexWPos89;
varying vec3 vTexWNormal89;
float texH89;
vec4 texSample89(vec2 uv) { return texture2D(uTex89, uv); }
vec3 texBump89(vec3 pos, vec3 n, float h) {
  vec3 dx = dFdx(pos), dy = dFdy(pos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  vec3 r = abs(det) * n - g;
  return dot(r, r) > 1e-24 && abs(det) > 1e-12 ? normalize(r) : n;
}
`;

/**
 * Chain a world-space triplanar texture modulation onto a Lambert or
 * Standard material. First patch wins; unknown kind = no patch (corrupt
 * worker userData cannot bake invalid GLSL — R88 lesson). Sets numeric
 * userData.texKind so serialize.ts re-applies after the worker boundary.
 * Applied BEFORE mono (patchObject) and before window/detail paint in
 * chain order, so those still paint over the textured base.
 */
export interface TexExtra { roof?: TexKindName; wall?: TexKindName }

export function patchTextureDetail(mat: THREE.Material, kind: TexKindName, extra: TexExtra = {}): void {
  const code = TEX_KIND[kind];
  if (!code) return;
  const roofKind = extra.roof && TEX_KIND[extra.roof] ? extra.roof : undefined;
  const wallKind = extra.wall && TEX_KIND[extra.wall] ? extra.wall : undefined;
  if (mat.userData.texPatched !== undefined) return;
  if (!(mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshStandardMaterial)) return;
  // Boolean (not numeric) so serialize.ts does not copy it across the
  // worker boundary and block re-apply on the main thread.
  mat.userData.texPatched = true;
  mat.userData.texKind = code;
  // Extra kinds ride as one numeric code for serialize re-apply.
  mat.userData.texExtra = (roofKind ? TEX_KIND[roofKind] * 16 : 0) + (wallKind ? TEX_KIND[wallKind] : 0);
  const spec = TEX_SPECS[kind];
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTex89 = { value: textureFor(kind) };
    shader.uniforms.uTexMean89 = { value: new THREE.Vector3(...spec.mean) };
    shader.uniforms.uTexTile89 = { value: new THREE.Vector2(spec.tile[0], spec.tile[1]) };
    // Detail scale is read at compile time; setTextureQuality also
    // updates anisotropy live. Strength itself is per-kind authored.
    shader.uniforms.uTexStrength89 = { value: spec.strength * texQuality.detail };
    shader.uniforms.uMono89 = colorModeUniforms.uMono;
    // item 4: shared POM uniforms (strength/depth/sun) — live for the whole city.
    shader.uniforms.uPomStrength89 = pomUniforms.uPomStrength89;
    shader.uniforms.uPomDepth89 = pomUniforms.uPomDepth89;
    shader.uniforms.uPomSunDir89 = pomUniforms.uPomSunDir89;
    if (roofKind) shader.uniforms.uTexRoof89 = { value: textureFor(roofKind) };
    if (wallKind) shader.uniforms.uTexWall89 = { value: textureFor(wallKind) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTexWPos89; varying vec3 vTexWNormal89;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 tp = vec4(transformed, 1.0);
          vec3 tn = objectNormal;
          #ifdef USE_INSTANCING
            tp = instanceMatrix * tp;
            tn = mat3(instanceMatrix) * tn;
          #endif
          vTexWPos89 = (modelMatrix * tp).xyz;
          vTexWNormal89 = normalize(mat3(modelMatrix) * tn);
        }`);
    const extraDecl = `${roofKind ? 'uniform sampler2D uTexRoof89;' : ''}${wallKind ? 'uniform sampler2D uTexWall89;' : ''}`;
    const tri = (sampler: string, tile: [number, number]) =>
      `(texture2D(${sampler}, vec2(vTexWPos89.z, vTexWPos89.y) / vec2(${tile[0]}, ${tile[1]})) * tW.x`
      + ` + texture2D(${sampler}, vec2(vTexWPos89.x, vTexWPos89.z) / vec2(${tile[0]}, ${tile[1]})) * tW.y`
      + ` + texture2D(${sampler}, vec2(vTexWPos89.x, vTexWPos89.y) / vec2(${tile[0]}, ${tile[1]})) * tW.z)`;
    const mean3 = (m: [number, number, number]) => `vec3(${m[0]}, ${m[1]}, ${m[2]})`;
    // Building blend: clay-tile texture only on pitched reddish roofs,
    // brick only on vertical reddish walls (same masks the building
    // shaders use for their procedural tile/brick branches); plaster
    // everywhere else. Flat concrete roofs never get tile rows.
    const extraBlend = `
          vec3 tMean = uTexMean89;
          float tRed = smoothstep(0.08, 0.18, diffuseColor.r - diffuseColor.b)
            * smoothstep(0.10, 0.22, diffuseColor.r);
          ${roofKind ? `{
            float tRoofM = smoothstep(0.35, 0.65, tN.y) * (1.0 - smoothstep(0.85, 0.97, tN.y)) * tRed;
            tS = mix(tS, ${tri('uTexRoof89', TEX_SPECS[roofKind].tile)}, tRoofM);
            tMean = mix(tMean, ${mean3(TEX_SPECS[roofKind].mean)}, tRoofM);
          }` : ''}
          ${wallKind ? `{
            float tWallM = (1.0 - smoothstep(0.3, 0.7, abs(tN.y))) * tRed;
            tS = mix(tS, ${tri('uTexWall89', TEX_SPECS[wallKind].tile)}, tWallM);
            tMean = mix(tMean, ${mean3(TEX_SPECS[wallKind].mean)}, tWallM);
          }` : ''}`;
    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}${POM_GLSL}${extraDecl}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 tN = normalize(vTexWNormal89);
          vec3 tW = pow(abs(tN), vec3(4.0));
          tW /= max(tW.x + tW.y + tW.z, 1e-5);
          vec2 tUvX = vec2(vTexWPos89.z, vTexWPos89.y) / uTexTile89;
          vec2 tUvY = vec2(vTexWPos89.x, vTexWPos89.z) / uTexTile89;
          vec2 tUvZ = vec2(vTexWPos89.x, vTexWPos89.y) / uTexTile89;
          // item 4: parallax-occlusion on the dominant triplanar plane. The
          // UV derivatives are taken here, in uniform control flow, so the
          // march below can use textureGrad for correct mips. A zero strength
          // or far distance leaves the UVs untouched (bump-only, as before).
          float tPomShade = 1.0;
          vec2 tDdxX = dFdx(tUvX), tDdyX = dFdy(tUvX);
          vec2 tDdxY = dFdx(tUvY), tDdyY = dFdy(tUvY);
          vec2 tDdxZ = dFdx(tUvZ), tDdyZ = dFdy(tUvZ);
          {
            float pomFade = clamp(1.0 - length(vViewPosition) / 45.0, 0.0, 1.0) * uPomStrength89;
            if (pomFade > 0.001) {
              vec3 Vw = normalize(cameraPosition - vTexWPos89);
              vec3 Lw = normalize(uPomSunDir89);
              vec2 depthUV = vec2(uPomDepth89) / uTexTile89;
              if (tW.y >= tW.x && tW.y >= tW.z) {
                vec2 pdir = clamp((Vw.xz / max(abs(Vw.y), 0.35)) * depthUV * pomFade, vec2(-0.6), vec2(0.6));
                tUvY = pomOffset89(tUvY, tDdxY, tDdyY, pdir);
                vec2 lp = clamp((Lw.xz / max(abs(Lw.y), 0.35)) * depthUV, vec2(-0.6), vec2(0.6));
                tPomShade = mix(1.0, pomShadow89(tUvY, tDdxY, tDdyY, lp), pomFade);
              } else if (tW.x >= tW.z) {
                vec2 pdir = clamp((Vw.zy / max(abs(Vw.x), 0.35)) * depthUV * pomFade, vec2(-0.6), vec2(0.6));
                tUvX = pomOffset89(tUvX, tDdxX, tDdyX, pdir);
                vec2 lp = clamp((Lw.zy / max(abs(Lw.x), 0.35)) * depthUV, vec2(-0.6), vec2(0.6));
                tPomShade = mix(1.0, pomShadow89(tUvX, tDdxX, tDdyX, lp), pomFade);
              } else {
                vec2 pdir = clamp((Vw.xy / max(abs(Vw.z), 0.35)) * depthUV * pomFade, vec2(-0.6), vec2(0.6));
                tUvZ = pomOffset89(tUvZ, tDdxZ, tDdyZ, pdir);
                vec2 lp = clamp((Lw.xy / max(abs(Lw.z), 0.35)) * depthUV, vec2(-0.6), vec2(0.6));
                tPomShade = mix(1.0, pomShadow89(tUvZ, tDdxZ, tDdyZ, lp), pomFade);
              }
            }
          }
          vec4 tS = texSample89(tUvX) * tW.x + texSample89(tUvY) * tW.y + texSample89(tUvZ) * tW.z;
          ${extraBlend}
          texH89 = tS.a;
          vec3 tRatio = clamp(tS.rgb / max(tMean, vec3(0.02)), vec3(0.25), vec3(2.6));
          float tLum = dot(tRatio, vec3(0.299, 0.587, 0.114));
          // Mostly luminance (mono-safe), a little chroma for colour mode.
          vec3 tMod = mix(vec3(tLum), tRatio, 0.35 * (1.0 - uMono89));
          float tDist = length(vViewPosition);
          float tFade = clamp(1.0 - tDist / 700.0, 0.35, 1.0);
          diffuseColor.rgb *= mix(vec3(1.0), tMod, uTexStrength89 * tFade);
          // item 4: parallax self-shadow (contact occlusion between raised
          // surface features), already faded with distance via tPomShade.
          diffuseColor.rgb *= tPomShade;
        }`);
    if (frag.includes('#include <roughnessmap_fragment>')) {
      frag = frag.replace('#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (0.5 - texH89) * 0.18 * uTexStrength89, 0.04, 1.0);`);
    }
    const normalAnchor = frag.includes('#include <normal_fragment_maps>')
      ? '#include <normal_fragment_maps>' : '#include <normal_fragment_begin>';
    if (frag.includes(normalAnchor)) {
      frag = frag.replace(normalAnchor, `${normalAnchor}
        {
          float tBumpFade = clamp(1.0 - length(vViewPosition) / 140.0, 0.0, 1.0);
          normal = texBump89(-vViewPosition, normal, texH89 * 0.035 * uTexStrength89 * tBumpFade);
        }`);
    }
    shader.fragmentShader = frag;
  };
  mat.customProgramCacheKey = () => `${prevKey}|tex89-${kind}-${roofKind ?? ''}-${wallKind ?? ''}`;
  mat.needsUpdate = true;
}

/** Serialize re-apply entry: numeric code from worker userData. */
export function patchTextureByCode(mat: THREE.Material, code: number, extraCode = 0): void {
  const kind = KIND_BY_CODE[code];
  if (!kind) return;
  const roof = KIND_BY_CODE[Math.floor(extraCode / 16)];
  const wall = KIND_BY_CODE[extraCode % 16];
  patchTextureDetail(mat, kind, { roof, wall });
}
