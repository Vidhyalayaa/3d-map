import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ensureVertexNormals } from './gltfSafety';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import { CHARACTER_MODELS, type CharacterModel } from './characterModels';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GestureKind, NepaliArchetype } from './nepaliCast';
import { blinkAmount, closeUpPose, greetingEnvelope, listenerNod, mouthAmount, seatBlendStep, strideTimeScale } from './closeUpCharacter';
import { CAST_PROFILES, castVariation, faceVariation, greyBlendHex, lifeVariation } from './castRealism';
import { textureFor } from './texturePipeline';
import { visualUniforms } from './colorMode'; // ROUND 135 heat squint
export { CHARACTER_MODELS, type CharacterModel } from './characterModels';

/**
 * Real rigged humans (Path B, 2026-11-29): Quaternius
 * Ultimate Animated Character Pack (CC0 — see
 * docs/humans/ASSET-LICENCE.md). Six everyday characters
 * (casual, businessman, hoodie, farmer, worker, adventurer)
 * sharing one 62-bone skeleton and one 24-clip set; each
 * GLB embeds its own copy of the clips (Idle / Walk / Run
 * used here). Second wave (same day): woman-casual and
 * woman-dress from the older 31-bone Quaternius family
 * (Female_-prefixed clips, normalised at load) and Anne
 * (58 bones, triple-prefixed clip names ending in plain
 * Idle/Walk/Run). Native heights differ wildly per family
 * (the women export oversized); createCharacterBody scales
 * every body from its measured bind-pose height, so no
 * per-model scale constant exists. Bodies are SkeletonUtils clones of a loaded
 * template, driven by an AnimationMixer whose clip weights
 * cross-fade by ACTUAL speed: idle below a stroll, walk
 * through the middle, run at the top.
 *
 * Models face +Z natively; the wrapper turns them PI so a
 * body's forward is -Z, the rig convention the rest of the
 * scene (Explore, PeopleManager) already uses.
 */

export type ClothingPart = 'top' | 'trousers';
export interface ClothingTint {
  top?: string | null;
  trousers?: string | null;
}

/**
 * REALISM ROUND 3: fine woven-cloth breakup for the rigged cast's
 * clothing materials (the instanced pedestrians got stripes/checks in
 * Quality Round 2; the GLTF cast kept flat texture colour). A subtle
 * UV-space weave multiplies the diffuse after the map, faded out when
 * sub-pixel so distant figures never sparkle. Only applied to cloned
 * clothing materials that carry a map (vMapUv exists); skin/hair are
 * never touched. UV scale varies per model, so the effect is kept
 * very subtle (±7%) — cloth feel at close range, invisible from afar.
 */
export function patchClothWeave(mat: THREE.MeshStandardMaterial): void {
  if (!mat.map || mat.userData.clothWeave) return;
  mat.userData.clothWeave = true;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      #ifdef USE_MAP
      {
        vec2 wv = vMapUv * 140.0;
        float weave = mod(floor(wv.x) + floor(wv.y), 2.0);
        float wFw = max(fwidth(wv.x), fwidth(wv.y));
        diffuseColor.rgb *= 1.0 - clamp(1.0 - wFw * 1.2, 0.0, 1.0) * 0.07 * weave;
      }
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'cast-cloth-weave';
}

/**
 * PEOPLE REALISM ROUND: soft skin response for the rigged cast. Wrap
 * lighting (direct light wraps 0.35 around the terminator) plus a
 * matte roughness floor, so skin reads as skin instead of hard
 * plastic under the sun. Applied to per-body skin material clones
 * only; guarded — a no-op if the three lighting chunk differs.
 */
export function patchSkinSoft(mat: THREE.MeshStandardMaterial, seed = 0): void {
  if (mat.userData.skinSoft) return;
  mat.userData.skinSoft = true;
  const DOTNL = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    // ROUND 109: per-person noise seed — bind-space pore/tone
    // noise was identical on every clone of a rig.
    shader.uniforms.uSkinSeed = { value: Number.isFinite(seed) ? seed : 0 };
    if (shader.fragmentShader.includes(DOTNL)) {
      shader.fragmentShader = shader.fragmentShader.replace(DOTNL, 'float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );');
    }
    // ROUND 91 skin micro-texture: fine pore/tone noise in BIND
    // object space (position attribute), so it is glued to the
    // body through skinning and never swims; AA-faded so it only
    // exists at inspection range. Subtle warm variation, matte.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkinObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSkinObj;\nuniform float uSkinSeed;
        float skinHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float skinNoise(vec3 p) { vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(skinHash(i), skinHash(i + vec3(1,0,0)), u.x), mix(skinHash(i + vec3(0,1,0)), skinHash(i + vec3(1,1,0)), u.x), u.y),
                     mix(mix(skinHash(i + vec3(0,0,1)), skinHash(i + vec3(1,0,1)), u.x), mix(skinHash(i + vec3(0,1,1)), skinHash(i + vec3(1,1,1)), u.x), u.y), u.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float poreFw = max(fwidth(vSkinObj.x), fwidth(vSkinObj.y));
          float poreAA = clamp(1.0 - poreFw * 260.0, 0.0, 1.0);
          float pore = skinNoise(vSkinObj * 260.0 + uSkinSeed);
          float tone = skinNoise(vSkinObj * 34.0 + uSkinSeed * 0.37);
          diffuseColor.rgb *= 1.0 + (pore - 0.5) * 0.07 * poreAA + (tone - 0.5) * 0.06;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 0.94, 0.88), smoothstep(0.6, 0.9, tone) * 0.35);
        }`)
      // ROUND 93 skin life: roughness varies with the tone noise
      // (matte cheeks, a hint more sheen where skin is oilier --
      // never glossy), and a warm fresnel translucency rim makes
      // ears/nose/finger edges glow a little against the light
      // instead of ending in a hard plastic silhouette. Capped
      // low; subsurface-ish wrap, not a glow effect.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (skinNoise(vSkinObj * 34.0 + uSkinSeed * 0.37) - 0.5) * 0.14, 0.5, 0.92);`)
      .replace('#include <opaque_fragment>', `
        {
          float skinFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          outgoingLight += diffuseColor.rgb * vec3(0.30, 0.10, 0.05) * skinFres;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'cast-skin-wrap-pore';
  mat.roughness = Math.max(mat.roughness, 0.62);
}

/**
 * ROUND 91 hair strands: anisotropic-looking strand streaks in
 * bind object space (vertical flow + fine breakup), matte, so
 * hair stops reading as a smooth plastic cap. Per-body clones only.
 */
/** R111 JS mirror of the hair-parting shader offset. */
export function hairPartingX(seed: number): number {
  const s = Number.isFinite(seed) ? seed : 0;
  const frac = ((s * 0.61803) % 1 + 1) % 1;
  return (frac - 0.5) * 0.09;
}

/** ROUND 112 JS mirror: share of strands reading grey at a given
 * greyMix (salt-and-pepper flecks; uniform blend alone read as
 * dyed-flat grey). 0 at greyMix 0, ~0.55 fully grey. */
export function greyFleckShare(greyMix: number): number {
  const g = Number.isFinite(greyMix) ? Math.min(1, Math.max(0, greyMix)) : 0;
  return g * 0.55;
}

export function patchHairStrands(mat: THREE.MeshStandardMaterial, seed = 0, greyMix = 0): void {
  if (mat.userData.hairStrands) return;
  mat.userData.hairStrands = true;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uHairSeed = { value: Number.isFinite(seed) ? seed : 0 }; // ROUND 109 de-clone
    shader.uniforms.uHairGrey = { value: greyFleckShare(greyMix) }; // ROUND 112 flecks
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHairObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHairObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHairObj;\nuniform float uHairSeed;\nuniform float uHairGrey;
        float hairHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float hairNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hairHash(i), hairHash(i + vec2(1, 0)), u.x), mix(hairHash(i + vec2(0, 1)), hairHash(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float strandFw = max(fwidth(vHairObj.x), fwidth(vHairObj.z));
          float strandAA = clamp(1.0 - strandFw * 420.0, 0.0, 1.0);
          float strand = hairNoise(vec2((vHairObj.x + vHairObj.z) * 420.0 + uHairSeed, vHairObj.y * 36.0 + uHairSeed * 0.61));
          float clump = hairNoise(vec2((vHairObj.x - vHairObj.z) * 60.0 + uHairSeed * 0.43, vHairObj.y * 18.0));
          diffuseColor.rgb *= 1.0 + (strand - 0.5) * 0.34 * strandAA + (clump - 0.5) * 0.22;
          // ROUND 112 salt-and-pepper: individual strands read
          // grey in proportion to age (greyFleckShare mirror) —
          // the R99 uniform blend alone read as flat dyed grey.
          float greyFleck = step(1.0 - uHairGrey,
            hairHash(vec2(floor((vHairObj.x + vHairObj.z) * 420.0 + uHairSeed), 7.31)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.60, 0.56),
            greyFleck * strandAA * 0.75);
          // ROUND 111 hair parting: a seeded scalp line on the
          // crown (side varies per person, hairPartingX mirror),
          // darkened with a pale scalp hint at its centre so the
          // cap reads as combed hair, not a helmet. Top only.
          float partX = (fract(uHairSeed * 0.61803) - 0.5) * 0.09;
          float partTop = smoothstep(0.10, 0.20, vHairObj.y);
          float partLine = (1.0 - smoothstep(0.002, 0.010, abs(vHairObj.x - partX))) * partTop;
          diffuseColor.rgb *= 1.0 - 0.38 * partLine;
          diffuseColor.rgb += vec3(0.05, 0.04, 0.03) * partLine
            * (1.0 - smoothstep(0.0, 0.003, abs(vHairObj.x - partX)));
        }`)
      // ROUND 99 hair sheen: roughness breaks up with the clump
      // noise and a capped fresnel rim gives the anisotropic
      // halo real hair shows against light (was flat matte cap
      // shading, roughness floored at 0.78 everywhere).
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - hairNoise(vec2(vHairObj.x * 60.0 + uHairSeed * 0.43, vHairObj.y * 18.0)) * 0.22, 0.45, 0.95);`)
      .replace('#include <opaque_fragment>', `
        {
          float hairFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          outgoingLight += diffuseColor.rgb * vec3(0.35, 0.30, 0.24) * hairFres;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'cast-hair-strands-r112';
  mat.roughness = Math.max(mat.roughness, 0.78);
}

/**
 * ROUND 91 R89 fabric on the cast: the seamless fabric texture
 * sampled triplanar in BIND object space (not world space — the
 * R89 city pipeline is world-triplanar and would swim on a moving
 * body). Modulates diffuse by ratio to the texture mean like R89,
 * plus soft fold shading bands. Clothing clones + accessory
 * material (low strength there: face/hands share that mesh).
 */
/** ROUND 112 JS mirror: hem-dust weight at bind height y (metres,
 * rig clothing only) — Terai dust cakes trouser hems/shoe tops,
 * fading out by knee height. 1 at the soil line, 0 above 0.34 m. */
export function hemDustAt(y: number): number {
  if (!Number.isFinite(y)) return 0;
  const t = Math.min(1, Math.max(0, 1 - y / 0.34));
  return t * t;
}

export function patchCastFabric(mat: THREE.MeshStandardMaterial, strength = 0.5, foldPhase = 0, fadeAmt = 0, dust = 0): void {
  if (mat.userData.castFabric) return;
  mat.userData.castFabric = strength;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uCastFabric = { value: textureFor('fabric') };
    shader.uniforms.uFabPhase = { value: foldPhase };
    shader.uniforms.uFabFade = { value: Number.isFinite(fadeAmt) ? Math.min(0.3, Math.max(0, fadeAmt)) : 0 };
    shader.uniforms.uFabDust = { value: Number.isFinite(dust) ? Math.min(1, Math.max(0, dust)) : 0 }; // ROUND 112
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFabObj;\nvarying vec3 vFabNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFabObj = position;\nvFabNorm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFabObj;\nvarying vec3 vFabNorm;\nuniform sampler2D uCastFabric;\nuniform float uFabPhase;\nuniform float uFabFade;\nuniform float uFabDust;\n        float fabHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 fabW = pow(abs(normalize(vFabNorm)), vec3(4.0));
          fabW /= max(fabW.x + fabW.y + fabW.z, 0.001);
          vec3 fabP = vFabObj * 7.0;
          vec3 fab = texture2D(uCastFabric, fabP.zy).rgb * fabW.x
            + texture2D(uCastFabric, fabP.xz).rgb * fabW.y
            + texture2D(uCastFabric, fabP.xy).rgb * fabW.z;
          float fabFw = max(fwidth(vFabObj.x), fwidth(vFabObj.y));
          float fabAA = clamp(1.0 - fabFw * 90.0, 0.0, 1.0);
          diffuseColor.rgb *= mix(vec3(1.0), fab / vec3(0.7275, 0.6979, 0.6385), ${strength.toFixed(3)} * (0.35 + 0.65 * fabAA));
          // Soft drape folds: slow vertical bands, stronger low on
          // the garment where cloth hangs. ROUND 93: per-person
          // fold phase (neighbours' folds differ), a second finer
          // wrinkle frequency, and gravity drape -- folds fade on
          // upward-facing cloth (shoulders) and deepen on hanging
          // vertical cloth.
          float drape = 1.0 - abs(normalize(vFabNorm).y) * 0.65;
          float fold = sin((vFabObj.x * 1.7 + vFabObj.z * 2.3) * 22.0 + sin(vFabObj.y * 9.0) * 1.4 + uFabPhase);
          float wrinkle = sin((vFabObj.x * 3.1 - vFabObj.z * 1.3) * 47.0 + vFabObj.y * 26.0 + uFabPhase * 2.7);
          diffuseColor.rgb *= 1.0 + (fold * 0.035 + wrinkle * 0.014) * fabAA * drape;
          // ROUND 99 sun-fade: seeded per-person worn patches
          // (cloth was uniformly new for every neighbour).
          float fadePatch = 0.5 + 0.5 * sin(vFabObj.y * 5.0 + uFabPhase * 3.1 + sin(vFabObj.x * 7.0) * 1.7);
          float fabLum = dot(diffuseColor.rgb, vec3(0.333));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(fabLum) * 1.05, uFabFade * fadePatch);
          // ROUND 112 hem dust (rig clothing only, uFabDust):
          // patchy Terai dust browning the lowest cloth, gone by
          // knee height (hemDustAt mirror). Accessory cloth passes
          // dust 0 — its local coords are anchor-relative.
          if (uFabDust > 0.001) {
            float dustT = clamp(1.0 - vFabObj.y / 0.34, 0.0, 1.0);
            float dustPatch = 0.45 + 0.55 * fabHash(floor(vFabObj.xz * 24.0) + floor(vFabObj.y * 24.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.34, 0.24),
              dustT * dustT * dustPatch * 0.5 * uFabDust);
          }
        }`);
  };
  const weave = mat.userData.clothWeave ? '-weave' : '';
  mat.customProgramCacheKey = () => `cast-fabric-${strength}${weave}-r112`;
}

/**
 * ROUND 93 face life on the head accessory mesh: eyelid shells
 * close over the rig eyes (blink), the lower lip/mouth line
 * drop with talk, brows lift with greeting/talk. Vertex-shader
 * masks in head-anchor bind space (units of k = height/1.7,
 * the space buildArchetypeAccessories authors in), driven by
 * one vec3 uniform per body -- zero triangles, zero draw calls,
 * merged accessory registration untouched. Masks are tight
 * boxes around the authored face detail; glasses frames
 * (z < -0.068k) and hair/topi geometry sit outside them.
 */
/**
 * ROUND 112 JS mirror of the teeth-detail shader mask (head-anchor
 * coords in units of k): tooth-separation stripe weight and gum-line
 * weight at (x, y). Teeth were single flat boxes — one white slab
 * when talk opened the mouth. Hostile-safe.
 */
export function teethDetailAt(x: number, y: number): { stripe: number; gum: number } {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { stripe: 0, gum: 0 };
  const c01 = (v: number) => Math.min(1, Math.max(0, v));
  const xBand = c01((0.016 - Math.abs(x)) / 0.002);
  const yBand = c01((y - 0.028) / 0.002) * c01((0.050 - y) / 0.002);
  const frac = ((x / 0.0052) % 1 + 1) % 1;
  const stripe = xBand * yBand * Math.max(0, 1 - Math.min(frac, 1 - frac) / 0.16);
  const gum = c01((0.015 - Math.abs(x)) / 0.002)
    * c01((y - 0.0455) / 0.0015) * c01((0.050 - y) / 0.0015);
  return { stripe, gum };
}

/**
 * ROUND 115 JS mirror of the face micro-detail shader masks
 * (head-anchor coords in units of k): nostril openings, philtrum
 * shadow, chin crease and the soft nasolabial fold every face
 * carries (wrinkle lines were elder-only geometry; the fold
 * itself was missing on young faces). Hostile-safe.
 */
export function faceDetailAt(x: number, y: number): {
  nostril: number; philtrum: number; chinCrease: number; fold: number;
} {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { nostril: 0, philtrum: 0, chinCrease: 0, fold: 0 };
  }
  const c01 = (v: number) => Math.min(1, Math.max(0, v));
  const ax = Math.abs(x);
  const nostril = c01(1 - Math.abs(ax - 0.0095) / 0.0045)
    * c01(1 - Math.abs(y - 0.0635) / 0.0035);
  const philtrum = c01(1 - Math.abs(ax - 0.0042) / 0.0022)
    * c01((y - 0.050) / 0.002) * c01((0.062 - y) / 0.002);
  const chinCrease = c01((0.020 - ax) / 0.004)
    * c01(1 - Math.abs(y - 0.021) / 0.0025);
  // Fold runs from nose wing (0.020, 0.066) down-out to mouth
  // corner (0.030, 0.040): distance to that segment, soft band.
  const t = c01((0.066 - y) / 0.026);
  const foldX = 0.020 + 0.010 * t;
  const fold = c01(1 - Math.abs(ax - foldX) / 0.004)
    * c01((y - 0.038) / 0.003) * c01((0.068 - y) / 0.003);
  return { nostril, philtrum, chinCrease, fold };
}

export function patchFaceLife(mat: THREE.MeshStandardMaterial, k: number): { value: THREE.Vector3 } {
  const uniform = { value: new THREE.Vector3(0, 0, 0) }; // blink, mouth, brow
  if (mat.userData.faceLife) return mat.userData.faceLife as { value: THREE.Vector3 };
  mat.userData.faceLife = uniform;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uFaceLife = uniform;
    shader.uniforms.uFaceK = { value: k };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uFaceLife;\nuniform float uFaceK;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 fp = position / max(uFaceK, 0.001);
          float fz = smoothstep(-0.0685, -0.066, fp.z) * (1.0 - smoothstep(-0.052, -0.046, fp.z));
          float eyeM = smoothstep(0.006, 0.013, abs(fp.x)) * (1.0 - smoothstep(0.048, 0.056, abs(fp.x)))
            * smoothstep(0.110, 0.120, fp.y) * (1.0 - smoothstep(0.142, 0.150, fp.y)) * fz;
          transformed.y -= uFaceLife.x * 0.0135 * uFaceK * eyeM;
          transformed.z -= uFaceLife.x * 0.0016 * uFaceK * eyeM;
          float mouthM = (1.0 - smoothstep(0.026, 0.034, abs(fp.x)))
            * smoothstep(0.024, 0.030, fp.y) * (1.0 - smoothstep(0.048, 0.054, fp.y)) * fz;
          transformed.y -= uFaceLife.y * 0.0075 * uFaceK * mouthM * (1.0 - smoothstep(0.030, 0.048, fp.y));
          float browM = smoothstep(0.008, 0.014, abs(fp.x)) * (1.0 - smoothstep(0.050, 0.058, abs(fp.x)))
            * smoothstep(0.143, 0.148, fp.y) * (1.0 - smoothstep(0.156, 0.162, fp.y)) * fz;
          transformed.y += uFaceLife.z * 0.0045 * uFaceK * browM;
        }`);
  };
  // ROUND 99 lip wetness: lips/teeth sit in the mouth mask band;
  // drop their roughness so they catch a moist sheen instead of
  // the accessory mesh's flat 0.9 (dry painted lips before).
  const prevFrag = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prevFrag(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFaceObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFaceObj;\nuniform float uFaceK;')
      // ROUND 112 teeth detail: separation stripes + gum line on
      // the teeth boxes (teethDetailAt mirror), z-masked to the
      // teeth front faces so lips/cavity/tongue are untouched.
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 tp = vFaceObj / max(uFaceK, 0.001);
          float teethZ = smoothstep(-0.056, -0.0545, tp.z)
            * (1.0 - smoothstep(-0.0512, -0.0498, tp.z));
          if (teethZ > 0.001) {
            float txBand = clamp((0.016 - abs(tp.x)) / 0.002, 0.0, 1.0);
            float tyBand = clamp((tp.y - 0.028) / 0.002, 0.0, 1.0)
              * clamp((0.050 - tp.y) / 0.002, 0.0, 1.0);
            float tFrac = fract(tp.x / 0.0052);
            float tStripe = txBand * tyBand
              * max(0.0, 1.0 - min(tFrac, 1.0 - tFrac) / 0.16);
            diffuseColor.rgb *= 1.0 - 0.38 * tStripe * teethZ;
            float tGum = clamp((0.015 - abs(tp.x)) / 0.002, 0.0, 1.0)
              * clamp((tp.y - 0.0455) / 0.0015, 0.0, 1.0)
              * clamp((0.050 - tp.y) / 0.0015, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.28, 0.26),
              tGum * teethZ * 0.8);
          }
          // ROUND 115 face micro-detail (faceDetailAt mirror):
          // nostril openings, philtrum shadow, chin crease and
          // the soft nasolabial fold, front-face z-masked so
          // hair/glasses/cavity geometry is untouched. Tonal
          // only — the face was smooth-shaded between features.
          float faceZ = smoothstep(-0.078, -0.072, tp.z)
            * (1.0 - smoothstep(-0.052, -0.046, tp.z));
          if (faceZ > 0.001) {
            float ax115 = abs(tp.x);
            float nostril115 = clamp(1.0 - abs(ax115 - 0.0095) / 0.0045, 0.0, 1.0)
              * clamp(1.0 - abs(tp.y - 0.0635) / 0.0035, 0.0, 1.0);
            float philtrum115 = clamp(1.0 - abs(ax115 - 0.0042) / 0.0022, 0.0, 1.0)
              * clamp((tp.y - 0.050) / 0.002, 0.0, 1.0)
              * clamp((0.062 - tp.y) / 0.002, 0.0, 1.0);
            float chin115 = clamp((0.020 - ax115) / 0.004, 0.0, 1.0)
              * clamp(1.0 - abs(tp.y - 0.021) / 0.0025, 0.0, 1.0);
            float foldT = clamp((0.066 - tp.y) / 0.026, 0.0, 1.0);
            float fold115 = clamp(1.0 - abs(ax115 - (0.020 + 0.010 * foldT)) / 0.004, 0.0, 1.0)
              * clamp((tp.y - 0.038) / 0.003, 0.0, 1.0)
              * clamp((0.068 - tp.y) / 0.003, 0.0, 1.0);
            float shade115 = nostril115 * 0.55 + philtrum115 * 0.16
              + chin115 * 0.20 + fold115 * 0.14;
            diffuseColor.rgb *= 1.0 - shade115 * faceZ;
          }
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        {
          vec3 rp = vFaceObj / max(uFaceK, 0.001);
          float lipM = (1.0 - smoothstep(0.028, 0.038, abs(rp.x)))
            * smoothstep(0.022, 0.030, rp.y) * (1.0 - smoothstep(0.050, 0.058, rp.y))
            * smoothstep(-0.075, -0.068, rp.z) * (1.0 - smoothstep(-0.040, -0.032, rp.z));
          roughnessFactor = mix(roughnessFactor, 0.36, lipM);
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-face93-lip99-teeth112-face115`;
  return uniform;
}

/**
 * ROUND 99 eye wetness: rig eyes were floored at roughness 0.7
 * with brows (matte painted balls, no catchlight). Eyes get a
 * wet low roughness so the sun specular reads as a catchlight,
 * plus a capped view-space glint. Brows keep the matte floor.
 */
export function patchEyeWetness(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.eyeWet) return;
  mat.userData.eyeWet = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      {
        float eyeFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);
        float catch99 = pow(saturate(dot(normal, normalize(vec3(-0.35, 0.55, 0.75)))), 24.0);
        // ROUND 115 lower waterline: the tear meniscus along the
        // lower lid catches a thin bright rim (dry matte eye
        // bottom read as painted plastic in close-up).
        float waterline115 = pow(saturate(dot(normal, normalize(vec3(0.0, -0.85, 0.55)))), 18.0);
        outgoingLight += vec3(0.10, 0.11, 0.12) * eyeFres + vec3(0.30) * catch99
          + vec3(0.16, 0.18, 0.20) * waterline115;
      }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-eye99-water115`;
  mat.roughness = 0.14;
  mat.metalness = 0;
}

/**
 * ROUND 99 cloth sway: hanging garment detail (kurta/sari/skirt
 * flare, dupatta/shawl drape, apron) was rigid merged geometry.
 * Lower vertices sway a centimetre with a seeded phase in the
 * vertex shader — zero triangles, zero draw calls. Backpack
 * (z > 0.12k) and upper chest stay put.
 */
export function patchClothSway(mat: THREE.MeshStandardMaterial, k: number, phase: number, mode: 'drape' | 'hair' = 'drape'): { value: number } {
  const uniform = { value: 0 };
  if (mat.userData.clothSway) return mat.userData.clothSway as { value: number };
  mat.userData.clothSway = uniform;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uSwayTime = uniform;
    shader.uniforms.uSwayK = { value: k };
    shader.uniforms.uSwayPhase = { value: phase };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayTime;\nuniform float uSwayK;\nuniform float uSwayPhase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          ${mode === 'hair' ? `
          // ROUND 112 ponytail/bun sway: hair behind the head
          // (z > 0.07k) lags and swings below the tie; face,
          // fringe and covered-head geometry stay registered.
          float swayDepth = smoothstep(0.20, 0.02, position.y / max(uSwayK, 0.001))
            * smoothstep(0.07, 0.11, position.z / max(uSwayK, 0.001));
          transformed.x += sin(uSwayTime * 1.9 + uSwayPhase + position.y * 4.0) * 0.014 * uSwayK * swayDepth;
          transformed.z += cos(uSwayTime * 1.55 + uSwayPhase * 1.3) * 0.006 * uSwayK * swayDepth;` : `
          float swayDepth = smoothstep(0.02, -0.42, position.y / max(uSwayK, 0.001))
            * (1.0 - smoothstep(0.10, 0.16, position.z / max(uSwayK, 0.001)));
          transformed.x += sin(uSwayTime * 2.1 + uSwayPhase + position.y * 3.0) * 0.011 * uSwayK * swayDepth;
          transformed.z += cos(uSwayTime * 1.7 + uSwayPhase * 1.3) * 0.007 * uSwayK * swayDepth;`}
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-sway99-${mode}112`;
  return uniform;
}

interface Template {
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  height: number; // native units, measured in bind pose
  /** Clothing classification by material name, from each
   * material's median vertex height in bind pose: leg band
   * -> trousers, torso band -> top. Skin, hair, eyes and
   * footwear are never classified, so tints only ever dye
   * clothing. One-piece outfits (overalls) land in a single
   * band and dye as one piece. */
  partByMaterial: Map<string, ClothingPart>;
  /** Detail Round 4: material names that are skin / hair, so
   * a body can take a per-person skin tone and hair colour.
   * Empty for texture-atlas models (Anne) whose skin and
   * hair are painted into one atlas material. */
  skinMaterials: Set<string>;
  hairMaterials: Set<string>;
}

const NON_CLOTHING = /skin|hair|eye|brow|moustache|beard|teeth|tongue/i;
const SKIN_MATERIAL = /skin/i;
const HAIR_MATERIAL = /hair|moustache/i;

export function classifyParts(scene: THREE.Group, height: number): { parts: Map<string, ClothingPart>; skin: Set<string>; hair: Set<string> } {
  scene.updateMatrixWorld(true);
  const parts = new Map<string, ClothingPart>();
  const skin = new Set<string>();
  const hair = new Set<string>();
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const ys: number[] = [];
    for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); ys.push(v.y); }
    ys.sort((a, b) => a - b);
    const band = ys[Math.floor(ys.length / 2)] / height;
    for (const mat of materials) {
      if (!mat) continue;
      // Detail Round 4: record skin/hair material names for the
      // per-body tone/colour setters; they stay unclassified as
      // clothing exactly as before.
      if (SKIN_MATERIAL.test(mat.name)) skin.add(mat.name);
      else if (HAIR_MATERIAL.test(mat.name)) hair.add(mat.name);
      if (parts.has(mat.name) || NON_CLOTHING.test(mat.name)) continue;
      if (band >= 0.16 && band < 0.54) parts.set(mat.name, 'trousers');
      else if (band >= 0.54) parts.set(mat.name, 'top');
    }
  });
  return { parts, skin, hair };
}

const templates = new Map<CharacterModel, Template>();
let loadPromise: Promise<void> | null = null;

export function loadCharacters(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      const loader = new GLTFLoader();
      // The shipped GLBs are Meshopt-compressed (EXT_meshopt_compression).
      loader.setMeshoptDecoder(MeshoptDecoder);
      await Promise.all(CHARACTER_MODELS.map(async (name) => {
        const gltf = await loader.loadAsync(new URL(`models/${name}.glb`, APP_ROOT).href);
        ensureVertexNormals(gltf.scene);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const clips = new Map<string, THREE.AnimationClip>();
        // Clip keys are the segment after the last '|' (the
        // armature prefix). The second-wave women (older
        // 31-bone family) name theirs Female_Idle/Walk/Run —
        // strip the Female_ prefix so every model answers to
        // the same Idle/Walk/Run keys. Anne's names are
        // triple-prefixed but end in plain Idle/Walk/Run.
        for (const clip of gltf.animations) clips.set(clip.name.split('|').pop()!.replace(/^Female_/, ''), clip);
        const height = box.max.y - box.min.y;
        const classified = classifyParts(gltf.scene as THREE.Group, height);
        templates.set(name, { scene: gltf.scene as THREE.Group, clips, height, partByMaterial: classified.parts, skinMaterials: classified.skin, hairMaterials: classified.hair });
      }));
    })().catch((error: unknown) => {
      loadPromise = null;
      throw error;
    });
  }
  return loadPromise;
}

/** GAIT 2: rig-axis signs, verified by side/front captures in game. */
const LEAN_SIGN = -1;
const FINGER_CURL_RAD = 0.55;

export function charactersReady(): boolean {
  return templates.size === CHARACTER_MODELS.length;
}

export interface CharacterBody {
  root: THREE.Group;
  /** Advance the animation: dt seconds, current ground speed in m/s.
   *  Animation Round 2: optional head-lead yaw (radians) applied to the
   *  head bone after the mixer, so walkers look into their turns. */
  update: (dt: number, speed: number, headYaw?: number, gesture?: GestureKind, slope?: number) => void;
  /** Dye one clothing part, or pass null to restore its
   * original colour. Only this body's own cloned materials
   * change; the template and other bodies are untouched. */
  setTint: (part: ClothingPart, colour: string | null) => void;
  /** Detail Round 4: multiply this body's skin materials by
   * a warm tone (e.g. '#dcb184' darkens/warms the model's
   * own skin colour). No-op on atlas models (Anne). */
  setSkinTone: (mul: string) => void;
  /** Detail Round 4: set this body's hair colour (black /
   * brown / grey for older reads). No-op on atlas models. */
  setHairColour: (colour: string) => void;
  /** Detail Round 4: advance the animation clock once by
   * `seconds` so a crowd does not walk in lock-step. */
  setPhase: (seconds: number) => void;
  /** Realism Completion: seated pose (bench sitting). Additive
   * thigh/shin rotations after the mixer + a hip drop to seat
   * height; the Idle clip keeps breathing/sway. ROUND 99: the
   * transition eases over ~0.7 s instead of snapping. */
  setSeated: (on: boolean) => void;
  dispose: () => void;
}


/**
 * OVERHAUL PHASE 2: archetype clothing cues for the rigged cast,
 * merged into at most one mesh per body anchor (head / chest /
 * hips / wrist) with vertex colours — Dhaka topi + vest, kurta
 * flare, school uniform skirt + tie, shawl drape, police cap +
 * badge (no insignia/text invented), backpack, apron, hood,
 * bun/ponytail, shopping bag and phone. Parametric dressing
 * from FUry's Nepali character sheet; the meshes ride the real
 * bones (positions re-anchored every update), so they walk,
 * sit and turn with the body instead of floating.
 */
export type AccessoryAnchor = 'head' | 'chest' | 'hips' | 'wristR' | 'wristL';
export interface ArchetypeAccessory {
  mesh: THREE.Mesh; anchor: AccessoryAnchor; offset: THREE.Vector3;
  /** Stage 4 close-up pass: orient by the anchor bone's rotation
   * delta from bind pose, so detail authored in bind space stays
   * registered with the skinned body (face/hands/cuffs). */
  followBone?: boolean;
}

function coloured(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const aBox = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rx = 0, rz = 0, ry = 0) =>
  coloured(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z), hex);
const aCyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, hex: string, seg = 10) =>
  coloured(new THREE.CylinderGeometry(rt, rb, h, seg, 1, true).translate(x, y, z), hex);
// ROUND 91: icosahedron (20 tris, smooth normals) instead of the
// 6x4 sphere (36 tris, pole pinch) for every ball/ellipsoid detail
// part — rounder at close range and 16 tris cheaper per part,
// reclaiming headroom across the whole cast.
const aBall = (r: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.IcosahedronGeometry(r, 0).translate(x, y, z), hex);
const aEllipsoid = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.IcosahedronGeometry(r, 0).scale(sx, sy, sz).translate(x, y, z), hex);
const aRing = (r: number, h: number, zScale: number, x: number, y: number, z: number, hex: string, seg = 12) =>
  coloured(new THREE.CylinderGeometry(r, r, h, seg, 1, true).scale(1, 1, zScale).translate(x, y, z), hex);
const darken = (hex: string, f: number) => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;
const lighten = (hex: string, f: number) => `#${new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), f).getHexString()}`;

export function buildArchetypeAccessories(
  a: NepaliArchetype,
  top: string,
  bottom: string,
  height: number,
  seed = 0,
): ArchetypeAccessory[] {
  const k = height / 1.7;
  const byAnchor = new Map<AccessoryAnchor, THREE.BufferGeometry[]>();
  const add = (anchor: AccessoryAnchor, geo: THREE.BufferGeometry) => {
    const list = byAnchor.get(anchor) ?? [];
    list.push(geo);
    byAnchor.set(anchor, list);
  };
  // REALISM ROUND 86: every archetype gets the close-up treatment
  // round 66 gave hoodieYouth alone — face, hands, hair and
  // clothing detail authored in bind-pose root space (the 62-bone
  // rigs share one skeleton, the two women share another; head
  // anchor offsets measured on the hoodie rig transfer), merged
  // into the same per-anchor meshes, followBone-registered.
  // Seeded variation (castRealism) makes neighbours differ.
  const v = castVariation(a, seed);
  const life = lifeVariation(a, seed); // ROUND 93 seeded micro-variation
  const fv = faceVariation(a, seed); // ROUND 109 seeded face/hand proportions
  const p = CAST_PROFILES[a.id];
  const skin = v.skinHex, skinDark = darken(skin, 0.86), skinSoft = darken(skin, 0.94);
  const hair = greyBlendHex(v.hairHex, life.greyMix), accent = v.accent; // ROUND 99 age-grey
  const darkTop = darken(top, 0.72), lightTop = lighten(top, 0.22);
  const darkBottom = darken(bottom, 0.7);
  const stitch = '#e8e2d4', metal = '#9aa3ad', gold = '#c9a227', white = '#f4f1ea';
  const fs = p.faceScale;

  // ---- Face (all archetypes): nose, lips, ears, brow ridge,
  // eyelid crease over the rig's own eyes/brows, cheek/jaw
  // shading; elders gain wrinkles, women seeded bindi/earrings.
  add('head', aBox(0.018 * k * fs * fv.noseW, 0.055 * k, 0.02 * k, 0, 0.105 * k, -0.066 * k, skin, 0.3)); // nose bridge (R109 width)
  add('head', aBall(0.016 * k * fs * (0.7 + fv.noseW * 0.3), 0, 0.082 * k, -0.072 * k, skin)); // nose tip
  add('head', aBox(0.034 * k * fs * fv.noseW, 0.012 * k, 0.016 * k, 0, 0.072 * k, -0.066 * k, skin)); // nose base
  add('head', aBox(0.026 * k * fs * fv.noseW, 0.006 * k, 0.01 * k, 0, 0.066 * k, -0.064 * k, skinDark)); // nostril shadow
  // ROUND 93 nose form: nostril wings (alae) so the nose is not
  // a bridge+tip peg in profile close-up.
  for (const sx of [-1, 1]) add('head', aEllipsoid(0.011 * k * fv.noseW, 0.8, 0.65, 0.7, sx * 0.017 * k * fs * fv.noseW, 0.070 * k, -0.066 * k, skin));
  add('head', aBox(0.042 * k * fs * fv.lipW, 0.011 * k * fv.lipFull, 0.012 * k, 0, 0.045 * k, -0.064 * k, p.lip)); // upper lip (R109)
  add('head', aBox(0.032 * k * fs * fv.lipW, 0.009 * k * fv.lipFull, 0.01 * k, 0, 0.035 * k, -0.062 * k, p.lip)); // lower lip
  add('head', aBox(0.036 * k * fs * fv.lipW, 0.004 * k, 0.008 * k, 0, 0.040 * k, -0.066 * k, darken(p.lip, 0.62))); // mouth line
  // ROUND 99 mouth interior: talk dropped the lower lip over
  // bare head skin (no teeth/cavity/tongue — R93 stated limit).
  // Cavity + upper/lower teeth + tongue sit behind the lips
  // (z > -0.052k, outside the face-life mask) and are revealed
  // only as the lower lip drops; closed mouth hides them.
  add('head', aBox(0.034 * k * fs, 0.018 * k, 0.006 * k, 0, 0.040 * k, -0.046 * k, '#4a1f1c')); // cavity
  add('head', aBox(0.030 * k * fs, 0.009 * k, 0.005 * k, 0, 0.0435 * k, -0.050 * k, '#e8e0d0')); // upper teeth
  add('head', aBox(0.026 * k * fs, 0.007 * k, 0.005 * k, 0, 0.0335 * k, -0.049 * k, '#ddd2bc')); // lower teeth
  add('head', aEllipsoid(0.013 * k, 1, 0.45, 0.6, 0, 0.030 * k, -0.047 * k, '#8a4a44')); // tongue
  add('head', aEllipsoid(0.026 * k, 0.9, 0.55, 0.5 * fv.chin, 0, 0.012 * k, -0.052 * k, skinSoft)); // chin shading (R109 projection)
  for (const sx of [-1, 1]) {
    add('head', aEllipsoid(0.02 * k * fv.earScale, 0.45, 1, 0.7, sx * 0.092 * k, 0.11 * k, -0.005 * k, skin)); // ear (R109 size)
    add('head', aEllipsoid(0.012 * k, 0.3, 0.7, 0.45, sx * 0.098 * k, 0.11 * k, -0.008 * k, skinDark)); // inner ear
    // ROUND 99 ear form: helix rim segments, tragus and lobe
    // (ear was two smooth ellipsoids — a featureless nub).
    add('head', aBox(0.008 * k, 0.034 * k, 0.014 * k, sx * 0.100 * k, 0.128 * k, 0.002 * k, skin, 0.25));
    add('head', aBox(0.008 * k, 0.028 * k, 0.012 * k, sx * 0.100 * k, 0.098 * k, 0.008 * k, skin, -0.3));
    add('head', aBox(0.008 * k, 0.016 * k, 0.010 * k, sx * 0.099 * k, 0.108 * k, -0.020 * k, skinSoft)); // tragus
    add('head', aEllipsoid(0.011 * k * fv.earScale, 0.55, 0.85, 0.65, sx * 0.094 * k, 0.078 * k, -0.004 * k, skin)); // lobe
    add('head', aBox(0.038 * k * fs * (0.8 + fv.browScale * 0.2), 0.008 * k * p.browThick * fv.browScale, 0.01 * k, sx * (0.032 + fv.eyeGap) * k, 0.15 * k, -0.06 * k, hair, 0, -sx * 0.12)); // brow ridge (R109 weight/spacing)
    add('head', aBox(0.034 * k * fs, 0.006 * k, 0.008 * k, sx * (0.032 + fv.eyeGap) * k, 0.133 * k, -0.063 * k, skin)); // eyelid crease
    add('head', aBox(0.03 * k * fs, 0.004 * k, 0.006 * k, sx * (0.032 + fv.eyeGap) * k, 0.118 * k, -0.061 * k, skinSoft)); // under-eye shading
    add('head', aEllipsoid(0.03 * k, 0.8 * fv.cheek, 0.6, 0.35 * fv.cheek, sx * 0.056 * k, 0.072 * k, -0.052 * k, skinSoft)); // cheek shading (R109 fullness)
    // ROUND 91 face form: eyelash line over the rig eye, temple
    // hollow and jaw-angle shading so the head reads sculpted,
    // not a smooth egg, at inspection range.
    add('head', aBox(0.032 * k * fs, 0.004 * k, 0.006 * k, sx * (0.032 + fv.eyeGap) * k, 0.127 * k, -0.064 * k, '#241a12'));
    // ROUND 93 eyelid shell: tucked above the eye at rest, the
    // face-life vertex shader sweeps it down over the rig eye
    // on blink (patchFaceLife). Skin tone, matte.
    add('head', aBox(0.034 * k * fs, 0.019 * k, 0.007 * k, sx * (0.032 + fv.eyeGap) * k, 0.137 * k, -0.0635 * k, skin));
    add('head', aEllipsoid(0.024 * k, 0.5, 0.85, 0.55, sx * 0.08 * k, 0.145 * k, -0.038 * k, skinSoft)); // temple
    add('head', aEllipsoid(0.022 * k, 0.55, 0.7, 0.6, sx * 0.068 * k, 0.028 * k, -0.03 * k, skinSoft)); // jaw angle
    if (a.female) add('head', aBall(0.008 * k, sx * 0.094 * k, 0.082 * k, -0.006 * k, gold)); // earring
  }
  if (p.wrinkles) {
    add('head', aBox(0.09 * k, 0.004 * k, 0.006 * k, 0, 0.172 * k, -0.058 * k, skinDark)); // forehead line
    add('head', aBox(0.08 * k, 0.004 * k, 0.006 * k, 0, 0.186 * k, -0.054 * k, skinDark));
    for (const sx of [-1, 1]) {
      add('head', aBox(0.02 * k, 0.004 * k, 0.006 * k, sx * 0.058 * k, 0.128 * k, -0.054 * k, skinDark, 0, sx * 0.5)); // crow's foot
      add('head', aBox(0.006 * k, 0.04 * k, 0.006 * k, sx * 0.026 * k, 0.055 * k, -0.06 * k, skinDark, 0, sx * 0.35)); // nasolabial line
    }
  }
  if (v.bindi) add('head', aBall(0.006 * k, 0, 0.162 * k, -0.062 * k, '#7f1d2c'));
  if (v.moustache) {
    for (const sx of [-1, 1]) {
      add('head', aBox(0.026 * k, 0.01 * k, 0.01 * k, sx * 0.016 * k, 0.056 * k, -0.066 * k, hair, 0, sx * 0.28));
    }
  }
  // ROUND 112 jaw stubble (seeded adult/older men): a short-beard
  // shadow band over chin + jaw angles, skin/hair mix so it reads
  // as growth, not a solid beard block. Lips/mouth stay clear.
  if (v.stubble) {
    const stub = `#${new THREE.Color(skin).lerp(new THREE.Color(hair), 0.55).getHexString()}`;
    add('head', aEllipsoid(0.030 * k, 1.05, 0.62, 0.55, 0, 0.008 * k, -0.048 * k, stub)); // chin band
    for (const sx of [-1, 1]) {
      add('head', aEllipsoid(0.024 * k, 0.6, 0.85, 0.65, sx * 0.066 * k, 0.022 * k, -0.030 * k, stub)); // jaw angle
      add('head', aBox(0.010 * k, 0.045 * k, 0.012 * k, sx * 0.082 * k, 0.055 * k, -0.018 * k, stub)); // sideburn-to-jaw link
    }
  }
  if (v.glasses) {
    const frame = seed % 2 ? '#2b2118' : metal;
    for (const sx of [-1, 1]) {
      add('head', aBox(0.044 * k, 0.005 * k, 0.005 * k, sx * 0.033 * k, 0.142 * k, -0.07 * k, frame)); // frame top
      add('head', aBox(0.044 * k, 0.005 * k, 0.005 * k, sx * 0.033 * k, 0.112 * k, -0.07 * k, frame)); // frame bottom
      add('head', aBox(0.005 * k, 0.034 * k, 0.005 * k, sx * 0.055 * k, 0.127 * k, -0.07 * k, frame)); // frame outer
      add('head', aBox(0.005 * k, 0.005 * k, 0.085 * k, sx * 0.078 * k, 0.14 * k, -0.028 * k, frame)); // temple arm
    }
    add('head', aBox(0.02 * k, 0.005 * k, 0.005 * k, 0, 0.14 * k, -0.07 * k, frame)); // bridge
  }

  // ---- Hair styles (seeded): short fringe/side-part/crop,
  // ponytail length + tie, bun, covered side hair.
  if (a.hair === 'short') {
    for (const sx of [-1, 1]) {
      add('head', aBox(0.03 * k, 0.15 * k, 0.1 * k, sx * 0.09 * k, 0.165 * k, 0.012 * k, hair)); // side panel
      add('head', aBox(0.014 * k, 0.05 * k, 0.02 * k, sx * 0.09 * k, 0.105 * k, -0.035 * k, hair)); // sideburn
    }
    if (v.hairStyle === 0) add('head', aBox(0.15 * k, 0.045 * k * life.hairVolume, 0.03 * k * life.hairVolume, 0, 0.2 * k, -0.058 * k, hair, -0.35)); // fringe (R93 seeded volume)
    else if (v.hairStyle === 1) {
      const partSide = seed % 2 ? 1 : -1; // R93 parting side varies
      add('head', aBox(0.16 * k, 0.04 * k * life.hairVolume, 0.1 * k, -partSide * 0.012 * k, 0.215 * k, -0.02 * k, hair, -0.15, partSide * 0.1)); // side-part sweep
      add('head', aBox(0.006 * k, 0.03 * k, 0.09 * k, partSide * 0.045 * k, 0.21 * k, -0.02 * k, skinSoft)); // parting line
    } else add('head', aBox(0.15 * k, 0.03 * k * life.hairVolume, 0.09 * k, 0, 0.222 * k, -0.015 * k, hair)); // crop (R93 seeded volume)
    add('head', aBox(0.14 * k, 0.07 * k, 0.03 * k, 0, 0.14 * k, 0.085 * k, hair, 0.2)); // nape
  } else if (a.hair === 'ponytail') {
    for (const sx of [-1, 1]) add('head', aBox(0.026 * k, 0.13 * k, 0.09 * k, sx * 0.088 * k, 0.175 * k, 0.015 * k, hair));
    add('head', aBox(0.15 * k, 0.04 * k, 0.06 * k, 0, 0.215 * k, -0.035 * k, hair, -0.25)); // hairline sweep
    add('head', aBall(0.022 * k, 0, 0.185 * k, 0.095 * k, accent)); // hair tie
    const tailLen = [0.24, 0.32, 0.4][v.hairStyle];
    for (let i = 0; i < 3; i++) {
      const wdt = (0.07 - i * 0.014) * k;
      add('head', aBox(wdt, (tailLen / 3) * k, 0.05 * k, 0, (0.14 - (i + 0.5) * (tailLen / 3)) * k, (0.115 + i * 0.012) * k, hair, 0.16 + i * 0.05));
    }
    if (a.id === 'schoolgirl' || a.id === 'floralGirl') {
      for (const sx of [-1, 1]) add('head', aBox(0.045 * k, 0.03 * k, 0.012 * k, sx * 0.035 * k, 0.2 * k, 0.085 * k, accent, 0, sx * 0.5)); // ribbon bow
    }
  } else if (a.hair === 'bun' || a.hair === 'greyBun') {
    for (const sx of [-1, 1]) add('head', aBox(0.026 * k, 0.12 * k, 0.09 * k, sx * 0.088 * k, 0.175 * k, 0.015 * k, hair));
    add('head', aBox(0.15 * k, 0.04 * k, 0.06 * k, 0, 0.215 * k, -0.035 * k, hair, -0.25));
    add('head', aBall(0.055 * k, 0, 0.16 * k, 0.105 * k, hair)); // bun
    add('head', aRing(0.052 * k, 0.018 * k, 1, 0, 0.135 * k, 0.105 * k, accent)); // bun wrap
    add('head', aBox(0.09 * k, 0.006 * k, 0.006 * k, 0, 0.185 * k, 0.11 * k, gold, 0, 0.4)); // hairpin
  } else { // covered (Dhaka topi / police cap): side hair + sideburns
    for (const sx of [-1, 1]) {
      add('head', aBox(0.024 * k, 0.08 * k, 0.09 * k, sx * 0.09 * k, 0.135 * k, 0.01 * k, hair));
      add('head', aBox(0.014 * k, 0.045 * k, 0.02 * k, sx * 0.09 * k, 0.105 * k, -0.035 * k, hair));
    }
  }

  // ROUND 99 hair flyaways: a few seeded loose strands at the
  // hairline/nape break the solid-cap silhouette (covered
  // topi/cap heads keep theirs under the hat).
  if (a.hair !== 'covered') {
    for (let i = 0; i < 4; i++) {
      const fx = ((seed * 7 + i * 13) % 11 - 5) * 0.014;
      add('head', aBox(0.004 * k, 0.045 * k, 0.004 * k, fx * k, 0.205 * k, -0.062 * k, hair, -0.5 - (i % 3) * 0.18, fx * 2.2));
    }
  }

  // ---- Hands (both wrists, all archetypes): cuff/sleeve end,
  // palm + thumb mounds, knuckles, nails, finger shading;
  // seeded watch / bangles / prayer beads.
  const shortSleeve = a.id === 'jerseyBoy' || a.id === 'floralGirl';
  const cuffHex = a.id === 'schoolgirl' || a.id === 'studentBoy' ? white
    : a.id === 'kurtaWoman' || a.id === 'elderShawl' ? accent
    : a.id === 'police' ? darkTop : top;
  const fingerDz = [-0.023, 0.002, 0.027, 0.047];
  for (const [anchor, sx] of [['wristL', -1], ['wristR', 1]] as const) {
    if (shortSleeve) {
      add(anchor, aRing(0.052 * k, 0.05 * k, 0.9, 0, 0.1 * k, 0, top)); // sleeve band
      add(anchor, aRing(0.042 * k, 0.12 * k, 0.9, 0, 0.01 * k, 0, skin)); // bare forearm
    } else {
      add(anchor, aRing(0.05 * k, 0.075 * k, 0.9, 0, 0.025 * k, 0, cuffHex)); // cuff
      add(anchor, aRing(0.052 * k, 0.02 * k, 0.9, 0, 0.055 * k, 0, darkTop)); // cuff band
      add(anchor, aRing(0.051 * k, 0.008 * k, 0.9, 0, -0.008 * k, 0, stitch)); // cuff stitch
    }
    add(anchor, aRing(0.04 * k, 0.006 * k, 0.9, 0, -0.028 * k, 0, skinDark)); // wrist crease
    add(anchor, aEllipsoid(0.028 * k, 0.7, 1.35, 0.95, sx * 0.012 * k, -0.075 * k, -0.028 * k, skin)); // palm mound
    add(anchor, aEllipsoid(0.02 * k, 0.6, 1.1, 0.8, sx * 0.02 * k, -0.09 * k, -0.052 * k, skin)); // thumb mound
    // ROUND 99 palm creases (palm was a smooth mound).
    add(anchor, aBox(0.004 * k, 0.05 * k, 0.03 * k, sx * 0.032 * k, -0.085 * k, -0.038 * k, skinDark, 0.3));
    add(anchor, aBox(0.004 * k, 0.04 * k, 0.026 * k, sx * 0.032 * k, -0.105 * k, -0.012 * k, skinDark, -0.25));
    // ROUND 93 segmented thumb: the thumb was mound+nail only
    // (a mitten nub beside segmented fingers). Two tapered
    // segments angled across the palm front + nail, curl seeded
    // per hand like the fingers.
    const handCurl = anchor === 'wristL' ? life.handCurlL : life.handCurlR;
    const thumbSeg = (rt: number, rb: number, h: number, y: number, z: number, curl: number) =>
      coloured(new THREE.CylinderGeometry(rt * k, rb * k, h * k, 5, 1, true)
        .rotateX(curl).translate(sx * 0.026 * k, y * k, z * k), skin);
    add(anchor, thumbSeg(0.010, 0.012, 0.038, -0.108, -0.054, 0.25 + handCurl * 0.2));
    add(anchor, thumbSeg(0.008, 0.010, 0.030, -0.108 - 0.030, -0.058 - handCurl * 0.006, 0.45 + handCurl * 0.35));
    add(anchor, aBox(0.005 * k, 0.018 * k, 0.014 * k, sx * 0.034 * k, (-0.140 - handCurl * 0.004) * k, (-0.060 - handCurl * 0.006) * k, '#d9bda6')); // thumb nail
    // ROUND 91 segmented fingers: two tapered segments per finger
    // with a slight natural curl and per-finger length (middle
    // longest, little finger shortest), knuckle crease shading and
    // nail — replaces knuckle balls + separation strips, fewer
    // tris and a real finger silhouette at close range.
    const fingerLen = [0.92, 1.0, 0.96, 0.78]; // ROUND 109: seeded per-finger jitter below
    fingerDz.forEach((dz, fi) => {
      const fl = fingerLen[fi] * (anchor === 'wristL' ? fv.fingerJitterL[fi] : fv.fingerJitterR[fi]);
      const seg = (rt: number, rb: number, h: number, y: number, curl: number) =>
        coloured(new THREE.CylinderGeometry(rt * k, rb * k, h * k, 5, 1, true)
          .rotateX(curl).translate(sx * 0.02 * k, y * k, dz * k), skin);
      // ROUND 93 resting curl is seeded per hand (relaxed hands
      // never hang identically straight or identically curled).
      add(anchor, seg(0.0105, 0.0125, 0.042 * fl, -0.152, 0.03 + handCurl * 0.10)); // proximal segment
      add(anchor, seg(0.0085, 0.0105, 0.036 * fl, -0.152 - 0.037 * fl, 0.08 + handCurl * 0.30)); // distal, curled
      add(anchor, aBall(0.0095 * k, sx * 0.02 * k, (-0.152 - 0.056 * fl) * k, (dz + 0.004) * k, skin)); // fingertip
      add(anchor, aBox(0.004 * k, 0.005 * k, 0.016 * k, sx * 0.031 * k, -0.136 * k, dz * k, skinDark)); // knuckle crease
      // ROUND 112 second-joint crease + nail cuticle strip (one
      // crease + flat nail read as a mitten at inspection range).
      add(anchor, aBox(0.004 * k, 0.004 * k, 0.014 * k, sx * 0.029 * k, (-0.152 - 0.034 * fl) * k, (dz + 0.003) * k, skinDark));
      add(anchor, aBox(0.005 * k, 0.018 * k, 0.013 * k, sx * 0.028 * k, (-0.152 - 0.05 * fl) * k, (dz + 0.004) * k, '#d9bda6')); // fingernail
      add(anchor, aBox(0.005 * k, 0.004 * k, 0.014 * k, sx * 0.028 * k, (-0.152 - 0.040 * fl) * k, (dz + 0.004) * k, skinSoft)); // cuticle
    });
  }
  if (v.watch) {
    add('wristL', aRing(0.046 * k, 0.028 * k, 0.9, 0, -0.012 * k, 0, '#2b2118')); // strap
    add('wristL', aBox(0.012 * k, 0.04 * k, 0.04 * k, -0.048 * k, -0.012 * k, 0, metal)); // case
    add('wristL', aBox(0.006 * k, 0.032 * k, 0.032 * k, -0.055 * k, -0.012 * k, 0, white)); // plain face
  }
  if (v.bangles) {
    for (let i = 0; i < 3; i++) {
      add('wristL', aRing(0.045 * k, 0.008 * k, 0.92, 0, (-0.02 - i * 0.016) * k, 0, i === 1 ? gold : accent));
    }
  }
  if (v.beads) add('wristR', aRing(0.044 * k, 0.016 * k, 0.92, 0, -0.018 * k, 0, '#5b3a29'));
  if (a.id === 'jerseyBoy') add('wristR', aRing(0.045 * k, 0.03 * k, 0.92, 0, -0.015 * k, 0, accent)); // wristband

  // Shared clothing helpers: collar ring, button placket, chest
  // pocket, fold strips around a flare, trouser front detail.
  const collar = (hex: string) => add('chest', aRing(0.088 * k, 0.045 * k, 0.82, 0, 0.115 * k, -0.01 * k, hex));
  const placket = (hex: string, btnHex: string, n = 4) => {
    add('chest', aBox(0.03 * k, 0.34 * k, 0.012 * k, 0, -0.1 * k, -0.152 * k, hex));
    for (let i = 0; i < n; i++) add('chest', aBox(0.014 * k, 0.014 * k, 0.008 * k, 0, (0.02 - i * 0.085) * k, -0.16 * k, btnHex));
  };
  const chestPocket = (hex: string, sx = -1) => {
    add('chest', aBox(0.09 * k, 0.11 * k, 0.014 * k, sx * 0.095 * k, -0.04 * k, -0.15 * k, hex));
    add('chest', aBox(0.09 * k, 0.03 * k, 0.016 * k, sx * 0.095 * k, 0.025 * k, -0.152 * k, darken(hex, 0.85))); // flap
  };
  const shoulderSeams = (hex: string) => {
    for (const sx of [-1, 1]) {
      add('chest', aBox(0.014 * k, 0.02 * k, 0.22 * k, sx * 0.155 * k, 0.075 * k, -0.01 * k, hex, 0, sx * 0.45));
      add('chest', aBox(0.01 * k, 0.36 * k, 0.01 * k, sx * 0.185 * k, -0.18 * k, -0.02 * k, hex)); // side seam
    }
  };
  const foldStrips = (anchor: AccessoryAnchor, rTop: number, rBot: number, yTop: number, yBot: number, hex: string, count = 9) => {
    for (let i = 0; i < count; i++) {
      const ang = (i / (count - 1) - 0.5) * Math.PI * 1.5; // front + sides
      const rMid = ((rTop + rBot) / 2 + 0.004) * k;
      add(anchor, aBox(0.012 * k, (yTop - yBot) * k, 0.01 * k,
        Math.sin(ang) * rMid, ((yTop + yBot) / 2) * k, -Math.cos(ang) * rMid * 0.92, hex, 0, 0, -ang));
    }
  };
  const trouserFront = (beltHex: string | null) => {
    if (beltHex) {
      add('hips', aRing(0.185 * k, 0.05 * k, 0.72, 0, 0.06 * k, 0, beltHex));
      add('hips', aBox(0.05 * k, 0.04 * k, 0.014 * k, 0, 0.06 * k, -0.14 * k, metal)); // plain buckle
    }
    add('hips', aBox(0.012 * k, 0.16 * k, 0.01 * k, 0, -0.06 * k, -0.135 * k, darkBottom)); // fly seam
    for (const sx of [-1, 1]) {
      add('hips', aBox(0.07 * k, 0.012 * k, 0.01 * k, sx * 0.11 * k, -0.01 * k, -0.125 * k, stitch, 0, sx * 0.5)); // pocket stitch
      // CHARACTER FIX: no rigid trouser crease. A hips-anchored box
      // cannot follow the swinging thigh, so it floated in front of
      // the leg mid-stride (and over bare skin on shorts models).
    }
  };
  const bagDetail = (anchor: AccessoryAnchor, x: number, y: number, hex: string) => {
    add(anchor, aBox(0.2 * k, 0.26 * k, 0.09 * k, x * k, y * k, 0, hex)); // body
    add(anchor, aBox(0.2 * k, 0.09 * k, 0.095 * k, x * k, (y + 0.1) * k, 0, darken(hex, 0.8))); // flap
    add(anchor, aBox(0.04 * k, 0.03 * k, 0.012 * k, x * k, (y + 0.04) * k, -0.052 * k, metal)); // clasp
    for (const sx of [-1, 1]) add(anchor, aBox(0.014 * k, 0.14 * k, 0.014 * k, (x + sx * 0.06) * k, (y + 0.19) * k, 0, darken(hex, 0.7))); // handles
  };

  switch (a.accessory) {
    case 'hood': {
      add('head', aBox(0.24 * k, 0.20 * k, 0.07 * k, 0, -0.03 * k, 0.13 * k, top, 0.25));
      add('chest', aBox(0.20 * k, 0.16 * k, 0.03 * k, 0, -0.34 * k, -0.155 * k, top)); // kangaroo pocket
      collar(darkTop);
      add('chest', aBox(0.024 * k, 0.32 * k, 0.012 * k, 0, -0.1 * k, -0.136 * k, darkTop)); // zip tape
      add('chest', aBox(0.009 * k, 0.32 * k, 0.014 * k, 0, -0.1 * k, -0.14 * k, metal)); // zip teeth
      add('chest', aBox(0.016 * k, 0.038 * k, 0.008 * k, 0, 0.03 * k, -0.148 * k, metal, 0.2)); // pull
      for (const sx of [-1, 1]) {
        add('chest', aBox(0.012 * k, 0.17 * k, 0.012 * k, sx * 0.042 * k, -0.015 * k, -0.146 * k, stitch, 0, -sx * 0.08)); // drawstring
        add('chest', aBall(0.011 * k, sx * 0.049 * k, -0.105 * k, -0.146 * k, metal)); // aglet
        add('chest', aBox(0.008 * k, 0.15 * k, 0.006 * k, sx * 0.096 * k, -0.34 * k, -0.172 * k, stitch)); // pocket stitch
      }
      shoulderSeams(darkTop);
      add('chest', aRing(0.205 * k, 0.065 * k, 0.66, 0, -0.43 * k, 0, darkTop)); // hem band
      add('chest', aBox(0.2 * k, 0.008 * k, 0.006 * k, 0, -0.268 * k, -0.172 * k, stitch));
      add('chest', aBox(0.2 * k, 0.008 * k, 0.006 * k, 0, -0.412 * k, -0.172 * k, stitch));
      trouserFront(null);
      break;
    }
    case 'kurta': {
      add('hips', aCyl(0.185 * k, 0.27 * k, 0.52 * k, 0, -0.20 * k, 0, top, 12)); // kurta flare
      add('hips', aCyl(0.262 * k, 0.275 * k, 0.06 * k, 0, -0.43 * k, 0, accent, 12)); // hem border
      foldStrips('hips', 0.19, 0.27, 0.02, -0.4, darkTop);
      for (const sx of [-1, 1]) add('hips', aBox(0.012 * k, 0.2 * k, 0.012 * k, sx * 0.24 * k, -0.36 * k, -0.06 * k, darkTop)); // side slits
      collar(accent);
      add('chest', aBox(0.05 * k, 0.34 * k, 0.02 * k, 0, -0.10 * k, -0.16 * k, '#e8c476')); // embroidered placket
      for (let i = 0; i < 5; i++) add('chest', aBox(0.016 * k, 0.016 * k, 0.008 * k, 0, (0.04 - i * 0.07) * k, -0.172 * k, accent, 0, Math.PI / 4));
      // Dupatta: diagonal drape with border + fringe over one shoulder.
      add('chest', aBox(0.16 * k, 0.52 * k, 0.02 * k, 0.07 * k, -0.16 * k, -0.158 * k, lighten(top, 0.3), 0, 0.32));
      add('chest', aBox(0.03 * k, 0.52 * k, 0.022 * k, 0.145 * k, -0.16 * k, -0.158 * k, accent, 0, 0.32));
      for (let i = 0; i < 4; i++) add('chest', aBox(0.008 * k, 0.05 * k, 0.008 * k, (0.16 + i * 0.035) * k, -0.44 * k, -0.15 * k, accent));
      if (v.necklace) {
        for (let i = 0; i < 7; i++) {
          const ang = (i / 6 - 0.5) * 1.9;
          add('chest', aBall(0.009 * k, Math.sin(ang) * 0.075 * k, (0.06 - Math.cos(ang) * 0.055) * k, -0.145 * k, gold));
        }
      }
      foldStrips('hips', 0.16, 0.17, -0.48, -0.78, darkBottom, 5); // salwar folds below hem
      bagDetail('wristR', 0.03, -0.24, '#7c4a2d');
      break;
    }
    case 'backpack': {
      collar(lightTop);
      placket(lightTop, darkTop);
      chestPocket(lightTop);
      shoulderSeams(darkTop);
      add('chest', aBox(0.30 * k, 0.42 * k, 0.16 * k, 0, -0.06 * k, 0.21 * k, '#334155')); // pack body
      add('chest', aBox(0.24 * k, 0.18 * k, 0.05 * k, 0, -0.16 * k, 0.30 * k, accent)); // front pocket
      add('chest', aBox(0.26 * k, 0.014 * k, 0.012 * k, 0, 0.08 * k, 0.295 * k, metal)); // zip line
      add('chest', aBox(0.014 * k, 0.3 * k, 0.012 * k, 0, -0.08 * k, 0.295 * k, darken('#334155', 0.7))); // centre seam
      for (const sx of [-1, 1]) {
        add('chest', aBox(0.055 * k, 0.34 * k, 0.02 * k, sx * 0.11 * k, -0.08 * k, -0.155 * k, '#334155', 0, -sx * 0.12)); // shoulder strap
        add('chest', aBox(0.05 * k, 0.16 * k, 0.1 * k, sx * 0.175 * k, -0.18 * k, 0.21 * k, darken('#334155', 0.8))); // side pocket
      }
      add('chest', aCyl(0.032 * k, 0.032 * k, 0.16 * k, 0.175 * k, -0.08 * k, 0.21 * k, '#7fb3d5', 8)); // water bottle
      add('chest', aCyl(0.016 * k, 0.016 * k, 0.04 * k, 0.175 * k, 0.02 * k, 0.21 * k, accent, 8)); // bottle cap
      trouserFront('#2b2118');
      break;
    }
    case 'uniform': {
      collar(white);
      placket(white, '#1d4e89', 3);
      add('chest', aBox(0.05 * k, 0.045 * k, 0.024 * k, 0, 0.075 * k, -0.162 * k, '#1d4e89')); // tie knot
      add('chest', aBox(0.055 * k, 0.30 * k, 0.02 * k, 0, -0.13 * k, -0.16 * k, '#1d4e89', 0.06)); // tie blade
      add('chest', aBox(0.055 * k, 0.035 * k, 0.022 * k, 0, -0.26 * k, -0.168 * k, accent, 0.06)); // tie tip stripe
      add('hips', aCyl(0.175 * k, 0.26 * k, 0.36 * k, 0, -0.14 * k, 0, bottom, 12)); // skirt
      add('hips', aCyl(0.252 * k, 0.265 * k, 0.045 * k, 0, -0.30 * k, 0, darkBottom, 12)); // hem band
      foldStrips('hips', 0.18, 0.26, 0.02, -0.28, darkBottom, 11); // pleats
      add('chest', aBox(0.28 * k, 0.40 * k, 0.15 * k, 0, -0.06 * k, 0.20 * k, '#7c2d3e')); // school bag
      add('chest', aBox(0.24 * k, 0.014 * k, 0.012 * k, 0, 0.06 * k, 0.28 * k, metal)); // bag zip
      add('chest', aBox(0.2 * k, 0.14 * k, 0.04 * k, 0, -0.18 * k, 0.285 * k, darken('#7c2d3e', 0.78))); // bag flap pocket
      for (const sx of [-1, 1]) add('chest', aBox(0.05 * k, 0.32 * k, 0.02 * k, sx * 0.105 * k, -0.08 * k, -0.155 * k, '#7c2d3e', 0, -sx * 0.12)); // straps
      break;
    }
    case 'topiVest': {
      // Dhaka topi: patterned bands (colours/dots only, no text).
      add('head', aCyl(0.105 * k, 0.115 * k, 0.075 * k, 0, 0.175 * k, 0, '#9a3b4f', 12));
      add('head', aCyl(0.085 * k, 0.105 * k, 0.06 * k, 0, 0.235 * k, 0, '#c46a7d', 12));
      add('head', aCyl(0.116 * k, 0.117 * k, 0.016 * k, 0, 0.142 * k, 0, '#e8c476', 12)); // band trim
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        add('head', aBox(0.016 * k, 0.016 * k, 0.008 * k, Math.sin(ang) * 0.112 * k, 0.185 * k, -Math.cos(ang) * 0.112 * k, i % 2 ? '#e8c476' : '#176b5d', 0, Math.PI / 4, -ang));
      }
      collar(darken(top, 0.85));
      // Daura: cross-over front panel with diagonal seam + ties.
      add('chest', aBox(0.3 * k, 0.4 * k, 0.016 * k, -0.02 * k, -0.14 * k, -0.148 * k, lighten(top, 0.1), 0, 0.42));
      add('chest', aBox(0.014 * k, 0.42 * k, 0.01 * k, 0.045 * k, -0.14 * k, -0.158 * k, darkTop, 0, 0.42));
      for (let i = 0; i < 3; i++) add('chest', aBox(0.05 * k, 0.01 * k, 0.008 * k, (0.09 - i * 0.05) * k, (-0.02 - i * 0.11) * k, -0.16 * k, stitch, 0, 0.5));
      // Vest panels, buttons, pocket, seams.
      add('chest', aBox(0.13 * k, 0.46 * k, 0.03 * k, -0.115 * k, -0.10 * k, -0.145 * k, '#4a4038'));
      add('chest', aBox(0.13 * k, 0.46 * k, 0.03 * k, 0.115 * k, -0.10 * k, -0.145 * k, '#4a4038'));
      add('chest', aBox(0.36 * k, 0.46 * k, 0.03 * k, 0, -0.10 * k, 0.145 * k, '#4a4038'));
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) add('chest', aBox(0.016 * k, 0.016 * k, 0.01 * k, sx * 0.055 * k, (0.02 - i * 0.13) * k, -0.165 * k, gold));
        add('chest', aBox(0.01 * k, 0.44 * k, 0.01 * k, sx * 0.175 * k, -0.10 * k, -0.13 * k, darken('#4a4038', 0.7))); // vest side seam
      }
      add('chest', aBox(0.08 * k, 0.09 * k, 0.014 * k, -0.115 * k, -0.24 * k, -0.162 * k, darken('#4a4038', 0.82))); // vest pocket
      // Suruwal: drawstring waist + fold strips.
      add('hips', aRing(0.185 * k, 0.045 * k, 0.72, 0, 0.05 * k, 0, bottom));
      add('hips', aBox(0.012 * k, 0.12 * k, 0.01 * k, -0.02 * k, -0.04 * k, -0.14 * k, stitch, 0, 0.25)); // drawstring ends
      add('hips', aBox(0.012 * k, 0.12 * k, 0.01 * k, 0.02 * k, -0.04 * k, -0.14 * k, stitch, 0, -0.25));
      foldStrips('hips', 0.17, 0.19, 0.0, -0.42, darkBottom, 7);
      break;
    }
    case 'shawl': {
      collar(darkTop);
      const drape = aBox(0.42 * k, 0.52 * k, 0.035 * k, 0.03 * k, -0.14 * k, -0.15 * k, top, 0, 0.22);
      add('chest', drape); // shawl/sari drape
      add('chest', aBox(0.4 * k, 0.05 * k, 0.04 * k, 0.085 * k, -0.38 * k, -0.15 * k, gold, 0, 0.22)); // drape border
      for (let i = 0; i < 5; i++) add('chest', aBox(0.008 * k, 0.055 * k, 0.008 * k, (-0.08 + i * 0.07) * k, -0.44 * k, -0.15 * k, gold)); // fringe
      add('chest', aBox(0.40 * k, 0.10 * k, 0.30 * k, 0, 0.10 * k, 0, lighten(top, 0.12))); // over the shoulders
      add('chest', aBox(0.4 * k, 0.03 * k, 0.31 * k, 0, 0.045 * k, 0, gold)); // shoulder border
      add('hips', aCyl(0.19 * k, 0.27 * k, 0.46 * k, 0, -0.20 * k, 0, bottom, 12)); // sari skirt
      add('hips', aCyl(0.262 * k, 0.275 * k, 0.055 * k, 0, -0.405 * k, 0, gold, 12)); // border hem
      foldStrips('hips', 0.195, 0.27, 0.0, -0.38, darkBottom, 9); // pleats
      bagDetail('wristR', 0.03, -0.23, '#8a6d3b');
      break;
    }
    case 'none': { // worker jacket + jeans
      collar(darkTop);
      add('chest', aBox(0.02 * k, 0.36 * k, 0.012 * k, 0, -0.12 * k, -0.15 * k, darkTop)); // zip tape
      add('chest', aBox(0.008 * k, 0.36 * k, 0.014 * k, 0, -0.12 * k, -0.154 * k, metal)); // zip teeth
      chestPocket(darkTop, -1);
      chestPocket(darkTop, 1);
      shoulderSeams(darkTop);
      add('chest', aRing(0.2 * k, 0.05 * k, 0.68, 0, -0.4 * k, 0, darkTop)); // jacket hem
      if (v.towel) add('chest', aBox(0.11 * k, 0.34 * k, 0.025 * k, -0.16 * k, -0.12 * k, -0.13 * k, accent, 0, 0.08)); // towel over shoulder
      trouserFront('#2b2118');
      bagDetail('wristR', 0.03, -0.24, '#5b4a36');
      break;
    }
    case 'jersey': {
      add('chest', aBox(0.09 * k, 0.07 * k, 0.02 * k, -0.035 * k, 0.09 * k, -0.15 * k, white, 0, 0.6)); // V collar L
      add('chest', aBox(0.09 * k, 0.07 * k, 0.02 * k, 0.035 * k, 0.09 * k, -0.15 * k, white, 0, -0.6)); // V collar R
      add('chest', aBox(0.38 * k, 0.09 * k, 0.30 * k, 0, -0.02 * k, 0, white)); // chest band
      add('chest', aBox(0.38 * k, 0.05 * k, 0.30 * k, 0, -0.30 * k, 0, white)); // hem band
      for (const sx of [-1, 1]) {
        add('chest', aBox(0.03 * k, 0.34 * k, 0.26 * k, sx * 0.185 * k, -0.16 * k, 0, darkTop)); // side panel
        add('hips', aRing(0.105 * k, 0.05 * k, 0.85, sx * 0.09 * k, -0.3 * k, 0, white)); // shorts hem band
      }
      add('hips', aRing(0.18 * k, 0.045 * k, 0.72, 0, 0.04 * k, 0, bottom)); // shorts waistband
      add('hips', aBox(0.012 * k, 0.1 * k, 0.01 * k, 0, -0.04 * k, -0.135 * k, stitch)); // drawstring
      break;
    }
    case 'dress': {
      collar(white);
      add('chest', aBox(0.012 * k, 0.3 * k, 0.01 * k, 0, -0.14 * k, -0.15 * k, darkTop)); // bodice seam
      for (const sx of [-1, 1]) add('chest', aBox(0.01 * k, 0.3 * k, 0.01 * k, sx * 0.1 * k, -0.14 * k, -0.145 * k, darkTop, 0, sx * 0.15)); // princess seams
      add('hips', aCyl(0.17 * k, 0.28 * k, 0.42 * k, 0, -0.17 * k, 0, top, 12)); // skirt
      add('hips', aCyl(0.272 * k, 0.285 * k, 0.04 * k, 0, -0.36 * k, 0, white, 12)); // hem lace band
      foldStrips('hips', 0.175, 0.28, 0.02, -0.34, darkTop, 9);
      // Floral pattern: seeded diamond dots over the skirt cone.
      for (let i = 0; i < 20; i++) {
        const ang = ((i * 0.618 + (seed % 7) * 0.11) % 1 - 0.5) * Math.PI * 1.6;
        const t = ((i * 0.37 + 0.13) % 1);
        const r = (0.185 + t * 0.09) * k;
        add('hips', aBox(0.024 * k, 0.024 * k, 0.008 * k, Math.sin(ang) * r, (0.0 - t * 0.32) * k, -Math.cos(ang) * r * 0.92,
          i % 3 === 0 ? white : accent, 0, Math.PI / 4, -ang));
      }
      add('chest', aBox(0.30 * k, 0.06 * k, 0.26 * k, 0, -0.28 * k, 0, '#fff7ed')); // sash
      for (const sx of [-1, 1]) add('chest', aBox(0.09 * k, 0.06 * k, 0.02 * k, sx * 0.06 * k, -0.28 * k, 0.145 * k, '#fff7ed', 0, sx * 0.55)); // sash bow
      break;
    }
    case 'police': {
      const tilt = (seed % 3 - 1) * 0.03;
      add('head', aCyl(0.115 * k, 0.12 * k, 0.07 * k, 0, 0.17 * k, 0, '#142f57', 12)); // cap crown
      add('head', aCyl(0.121 * k, 0.122 * k, 0.022 * k, 0, 0.14 * k, 0, '#0f2444', 12)); // cap band
      add('head', aBox(0.20 * k, 0.02 * k, 0.11 * k, 0, (0.135 + tilt) * k, -0.14 * k, '#0f2444')); // brim
      add('head', aCyl(0.02 * k, 0.02 * k, 0.01 * k, 0, 0.165 * k, -0.118 * k, gold, 10)); // plain cap disc
      collar(darkTop);
      placket(darkTop, metal);
      chestPocket(darkTop, -1);
      chestPocket(darkTop, 1);
      add('chest', aCyl(0.026 * k, 0.026 * k, 0.012 * k, -0.11 * k, 0.06 * k, -0.16 * k, gold, 10)); // plain badge disc, no insignia
      for (const sx of [-1, 1]) {
        add('chest', aBox(0.11 * k, 0.018 * k, 0.09 * k, sx * 0.15 * k, 0.095 * k, -0.01 * k, darkTop, 0, sx * 0.35)); // plain epaulette
        add('chest', aBall(0.011 * k, sx * 0.185 * k, 0.082 * k, -0.01 * k, gold)); // epaulette button
      }
      add('chest', aBox(0.012 * k, 0.3 * k, 0.008 * k, 0.06 * k, -0.08 * k, -0.158 * k, white, 0, 0.45)); // whistle cord (plain)
      add('hips', aBox(0.36 * k, 0.07 * k, 0.28 * k, 0, 0.02 * k, 0, '#1c1917')); // belt
      add('hips', aBox(0.06 * k, 0.05 * k, 0.016 * k, 0, 0.02 * k, -0.148 * k, metal)); // plain buckle
      add('hips', aBox(0.09 * k, 0.13 * k, 0.05 * k, 0.17 * k, -0.04 * k, -0.05 * k, '#1c1917')); // belt pouch (plain)
      for (const sx of [-1, 1]) add('hips', aBox(0.008 * k, 0.34 * k, 0.008 * k, sx * 0.085 * k, -0.26 * k, -0.115 * k, lighten(bottom, 0.15))); // trouser crease
      break;
    }
    case 'apron': { // vendor
      collar(lightTop);
      placket(lightTop, darkTop, 3);
      if (v.towel) add('chest', aBox(0.11 * k, 0.32 * k, 0.025 * k, 0.16 * k, -0.1 * k, -0.13 * k, accent, 0, -0.08)); // towel over shoulder
      add('chest', aBox(0.05 * k, 0.2 * k, 0.016 * k, -0.07 * k, 0.06 * k, -0.145 * k, '#b8ab8f', 0, 0.35)); // apron neck strap L
      add('chest', aBox(0.05 * k, 0.2 * k, 0.016 * k, 0.07 * k, 0.06 * k, -0.145 * k, '#b8ab8f', 0, -0.35)); // neck strap R
      add('chest', aBox(0.34 * k, 0.58 * k, 0.03 * k, 0, -0.28 * k, -0.16 * k, '#d6cdb8')); // apron body
      add('chest', aBox(0.34 * k, 0.03 * k, 0.032 * k, 0, -0.02 * k, -0.16 * k, '#b8ab8f')); // apron top band
      add('chest', aBox(0.2 * k, 0.14 * k, 0.035 * k, 0, -0.42 * k, -0.165 * k, '#b8ab8f')); // apron pocket
      add('chest', aBox(0.01 * k, 0.14 * k, 0.01 * k, 0, -0.42 * k, -0.185 * k, darken('#b8ab8f', 0.75))); // pocket division
      add('chest', aBox(0.2 * k, 0.008 * k, 0.008 * k, 0, -0.355 * k, -0.185 * k, stitch)); // pocket stitch
      for (const sx of [-1, 1]) {
        add('chest', aBox(0.11 * k, 0.025 * k, 0.02 * k, sx * 0.19 * k, -0.18 * k, -0.08 * k, '#b8ab8f', 0, 0, sx * 0.7)); // waist ties
        add('chest', aBox(0.008 * k, 0.5 * k, 0.008 * k, sx * 0.155 * k, -0.28 * k, -0.178 * k, stitch)); // apron side stitch
      }
      add('hips', aBox(0.12 * k, 0.1 * k, 0.05 * k, -0.16 * k, -0.02 * k, -0.1 * k, '#5b3a29')); // waist pouch (plain)
      trouserFront(null);
      break;
    }
    case 'phone': { // shopkeeper
      collar(lightTop);
      placket(lightTop, darkTop);
      chestPocket(lightTop);
      add('chest', aBox(0.014 * k, 0.07 * k, 0.014 * k, -0.075 * k, 0.03 * k, -0.16 * k, accent)); // plain pen in pocket
      shoulderSeams(darkTop);
      trouserFront('#2b2118');
      add('wristR', aBox(0.075 * k, 0.15 * k, 0.018 * k, 0, -0.06 * k, -0.03 * k, '#111827', -0.5)); // phone body
      add('wristR', aBox(0.062 * k, 0.132 * k, 0.006 * k, 0, -0.055 * k, -0.042 * k, '#33566b', -0.5)); // plain screen
      add('wristR', aBall(0.008 * k, 0.02 * k, -0.005 * k, -0.018 * k, metal)); // camera dot
      break;
    }
  }
  const out: ArchetypeAccessory[] = [];
  for (const [anchor, parts] of byAnchor) {
    const geo = mergeGeometries(parts)!;
    const accMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    patchCastFabric(accMat, 0.18, life.foldPhase, life.fadeAmt); // R91 grain; R93 fold phase; R99 fade
    if (anchor === 'chest' || anchor === 'hips') patchClothSway(accMat, k, life.foldPhase); // ROUND 99 drape sway
    if (anchor === 'head') patchClothSway(accMat, k, life.foldPhase, 'hair'); // ROUND 112 ponytail sway
    if (anchor === 'head') patchFaceLife(accMat, k); // ROUND 93 blink/mouth/brow
    const mesh = new THREE.Mesh(geo, accMat);
    mesh.name = `cast-${a.id}-${anchor}`;
    // R86 perf: the rigged body casts the contact shadow; only the
    // bulky chest/hips detail joins the shadow pass.
    mesh.castShadow = anchor === 'chest' || anchor === 'hips';
    out.push({ mesh, anchor, offset: new THREE.Vector3(), followBone: true });
  }
  return out;
}

/** Hip drop (m, root space) from standing to a ~0.46 m bench seat. */
export const SEAT_DROP = 0.45;

/**
 * Realism Completion: locate thigh/shin bones across the three rig
 * families by name (Mixamo "LeftUpLeg"/"LeftLeg", Quaternius
 * "UpperLeg"/"LowerLeg", Anne triple-prefixed). Pure — testable
 * with a fake bone tree.
 */
export function findLegBones(root: THREE.Object3D): { thighs: THREE.Bone[]; shins: THREE.Bone[] } {
  const thighs: THREE.Bone[] = [];
  const shins: THREE.Bone[] = [];
  root.traverse((o) => {
    const b = o as THREE.Bone;
    if (!b.isBone || /end/i.test(b.name)) return;
    if (/upleg|upperleg|thigh/i.test(b.name)) thighs.push(b);
    else if (/lowerleg|shin|calf/i.test(b.name) || (/leg/i.test(b.name) && !/foot|toe/i.test(b.name))) shins.push(b);
  });
  return { thighs, shins };
}

// Nominal ground speeds the clips were authored at, in world
// metres after scaling. Measured from the clips themselves
// (foot-bone swing range over a cycle, casual at 1.75 m):
// Walk swings 0.845 m in 1.33 s -> ~1.27 m/s; Run swings
// 0.968 m in 0.79 s -> ~3.1 m/s allowing for the flight phase.
const WALK_NOMINAL = 1.27;
const RUN_NOMINAL = 3.1;

export function createCharacterBody(model: CharacterModel, targetHeight: number, tint: ClothingTint = {}, archetype?: NepaliArchetype, seed = 0): CharacterBody {
  const tpl = templates.get(model);
  if (!tpl) throw new Error(`character template not loaded: ${model}`);
  const root = new THREE.Group();
  const inner = skeletonClone(tpl.scene) as THREE.Group;
  inner.rotation.y = Math.PI;
  inner.scale.setScalar(targetHeight / tpl.height);
  // Animation Round 2: the head bone (for look-into-the-turn yaw). Bone
  // names differ per rig family (Mixamo "mixamorig:Head", Quaternius
  // "Head", Anne triple-prefixed) — match any bone whose name contains
  // "head" but is not an end-effector. Null-safe: no bone, no head turn.
  let headBone: THREE.Bone | null = null;
  inner.traverse((o) => {
    if (!headBone && (o as THREE.Bone).isBone && /head/i.test(o.name) && !/end/i.test(o.name)) headBone = o as THREE.Bone;
  });
  // Realism Completion: leg bones for the seated pose (additive
  // rotations after the mixer, same pattern as the head yaw).
  const legBones = findLegBones(inner);
  // OVERHAUL PHASE 2: anchor + gesture bones (names are consistent
  // across the three rig families: Head/Chest/Torso/Hips/UpperArm/
  // LowerArm/Wrist/Palm with .L/.R suffixes).
  const boneNamed = (re: RegExp): THREE.Bone | null => {
    let found: THREE.Bone | null = null;
    inner.traverse((o) => {
      if (!found && (o as THREE.Bone).isBone && re.test(o.name) && !/end/i.test(o.name)) found = o as THREE.Bone;
    });
    return found;
  };
  const chestBone = boneNamed(/^(chest|torso)$/i) ?? boneNamed(/chest|torso/i);
  const hipsBone = boneNamed(/^hips$/i) ?? boneNamed(/hips|pelvis/i);
  // Round 66 shared-infra fix: GLTFLoader strips the dot from
  // bone names (UpperArm.L loads as UpperArmL), so the original
  // /upperarm\.l$/ patterns never matched and arm gestures plus
  // wrist-anchored accessories silently never fired. The dot is
  // optional now; this restores the intended Phase 2 behaviour
  // for every archetype (recorded in AAA-STAGE4-CHARACTER-QC).
  const upperArmL = boneNamed(/upperarm\.?l$/i), upperArmR = boneNamed(/upperarm\.?r$/i);
  const lowerArmL = boneNamed(/lowerarm\.?l$/i), lowerArmR = boneNamed(/lowerarm\.?r$/i);
  const wristL = boneNamed(/(wrist|palm)\.?l$/i);
  const wristR = boneNamed(/(wrist|palm)\.?r$/i);
  const lowerLegL = boneNamed(/lowerleg\.?l$/i), lowerLegR = boneNamed(/lowerleg\.?r$/i);
  const footL = boneNamed(/foot\.?l$/i), footR = boneNamed(/foot\.?r$/i);
  // GAIT 2: finger chains (Index1-3 / Thumb1-2 per hand) curl into a
  // loose fist at a run instead of the clip's flat open hands.
  const fingerBones: THREE.Bone[] = [];
  inner.traverse((o) => { if ((o as THREE.Bone).isBone && /^index[123]\.?[lr]$/i.test(o.name)) fingerBones.push(o as THREE.Bone); });
  const anchorBones: Record<AccessoryAnchor, THREE.Bone | null> = {
    // CHARACTER FIX: clothing detail is authored from the upper-chest
    // bone (hem band 0.43 m below it). /^(chest|torso)$/ matched the
    // lower Torso bone first in traversal, so the hoodie hem, kangaroo
    // pocket and zip hung over the shorts. Prefer Chest, fall back.
    head: headBone, chest: boneNamed(/^chest$/i) ?? chestBone, hips: hipsBone, wristR, wristL,
  };
  // R86: every archetype body is a close-up body now (round 66
  // was hoodieYouth only) — detail geometry, matte materials,
  // pose layer and stride matching apply cast-wide, parameterised
  // by the archetype profile + seeded variation.
  const closeUp = archetype !== undefined;
  const accessories = archetype
    ? buildArchetypeAccessories(archetype, tint.top ?? archetype.tops[0], tint.trousers ?? archetype.bottoms[0], targetHeight, seed)
    : [];
  let gesturePhase = 0;
  const life = archetype ? lifeVariation(archetype, seed) : null; // ROUND 93
  const fvBody = archetype ? faceVariation(archetype, seed) : null; // ROUND 109 shader seeds
  let seated = false;
  let seatBlend = 0; // ROUND 99 eased sit/stand transition
  let greetClock: number | null = null;
  // Stage 4: bind-pose world quaternions of the followBone
  // anchors, captured before the mixer first poses the body.
  const bindQuats = new Map<AccessoryAnchor, THREE.Quaternion>();
  // Clone materials per body so clothing tints never leak
  // into the template or the other bodies sharing it.
  const partMaterials: Record<ClothingPart, { material: THREE.MeshStandardMaterial; original: THREE.Color }[]> = { top: [], trousers: [] };
  // Detail Round 4: this body's own skin/hair material clones,
  // for the per-person tone/colour setters below.
  const skinEntries: { material: THREE.MeshStandardMaterial; original: THREE.Color }[] = [];
  const hairEntries: { material: THREE.MeshStandardMaterial; original: THREE.Color }[] = [];
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const cloneMaterial = (mat: THREE.Material) => {
      const cloned = mat.clone() as THREE.MeshStandardMaterial;
      const part = tpl.partByMaterial.get(mat.name);
      // REALISM ROUND 3: woven-cloth breakup on clothing clones only.
      if (part) { patchClothWeave(cloned); patchCastFabric(cloned, 0.5, life?.foldPhase ?? 0, life?.fadeAmt ?? 0, 1); } // R112 hem dust
      if (part) partMaterials[part].push({ material: cloned, original: cloned.color.clone() });
      // PEOPLE REALISM ROUND: wrap-lit skin on the cast's skin clones.
      if (tpl.skinMaterials.has(mat.name)) { patchSkinSoft(cloned, fvBody?.skinSeed ?? 0); skinEntries.push({ material: cloned, original: cloned.color.clone() }); }
      if (tpl.hairMaterials.has(mat.name)) { patchHairStrands(cloned, fvBody?.hairSeed ?? 0, life?.greyMix ?? 0); hairEntries.push({ material: cloned, original: cloned.color.clone() }); } // R112 grey flecks
      // Stage 4 material pass (R86: every archetype body): the
      // template ships metallic 0.4 / roughness 0.42 on every
      // material, which reads as plastic at inspection range.
      // Cloth, skin, hair and eyes go matte non-metal; the
      // two-tone footwear keeps a slight sheen on the sole.
      if (closeUp) {
        cloned.metalness = 0;
        if (/feet/i.test(mesh.name)) cloned.roughness = /white/i.test(mat.name) ? 0.55 : 0.78;
        else if (part) cloned.roughness = Math.max(cloned.roughness, 0.85);
        else if (tpl.skinMaterials.has(mat.name)) cloned.roughness = Math.max(cloned.roughness, 0.62);
        else if (/eye/i.test(mat.name) && !/brow/i.test(mat.name)) patchEyeWetness(cloned); // ROUND 99 wet eyes
        else if (tpl.hairMaterials.has(mat.name) || /brow/i.test(mat.name)) cloned.roughness = Math.max(cloned.roughness, 0.7);
      }
      return cloned;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
  });
  root.add(inner);
  for (const acc of accessories) root.add(acc.mesh);
  if (closeUp) {
    inner.updateWorldMatrix(true, true);
    for (const acc of accessories) {
      const bone = anchorBones[acc.anchor];
      if (acc.followBone && bone && !bindQuats.has(acc.anchor)) {
        // CHARACTER FIX: bind orientation in root-local space (the root
        // may already be parented and yawed when the body is built).
        const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
        bindQuats.set(acc.anchor, rootQ.invert().multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
      }
    }
  }
  const setTint = (part: ClothingPart, colour: string | null) => {
    for (const entry of partMaterials[part]) {
      if (colour) entry.material.color.set(colour);
      else entry.material.color.copy(entry.original);
    }
  };
  const setSkinTone = (mul: string) => {
    const m = new THREE.Color(mul);
    for (const entry of skinEntries) entry.material.color.copy(entry.original).multiply(m);
  };
  const setHairColour = (colour: string) => {
    for (const entry of hairEntries) entry.material.color.set(colour);
  };
  if (tint.top) setTint('top', tint.top);
  if (tint.trousers) setTint('trousers', tint.trousers);
  // R86: seeded skin tone + hair colour, paired with the authored
  // face/hand detail from the same variation (people.ts dress()
  // re-applies the identical values from the same seed).
  if (archetype) {
    const variation = castVariation(archetype, seed);
    setSkinTone(variation.skinMul);
    setHairColour(greyBlendHex(variation.hairHex, life?.greyMix ?? 0)); // ROUND 99 age-grey
  }

  // CHARACTER FIX: every bone the pose layers below rotate additively
  // ("after the mixer, rewritten every frame") is reset to its rest
  // pose before the mixer runs. The mixer only rewrites bones its clips
  // carry tracks for; the Quaternius rigs have no Idle/Walk track on
  // Torso, Hips or the wrists, so those additive rotations accumulated
  // every frame and folded the body sideways within seconds (measured
  // in game: Hips 17° → 170°, Torso 70° → 134° while standing still).
  // With the reset, additive layers are truly per-frame on any rig.
  const poseBones = [...new Set([
    headBone, chestBone, hipsBone, upperArmL, upperArmR, lowerArmL, lowerArmR,
    wristL, wristR, lowerLegL, lowerLegR, footL, footR, ...legBones.thighs, ...legBones.shins,
    ...fingerBones,
  ].filter((b): b is THREE.Bone => !!b))];
  const poseRest = poseBones.map((b) => b.quaternion.clone());
  const resetPoseBones = () => { for (let i = 0; i < poseBones.length; i++) poseBones[i].quaternion.copy(poseRest[i]); };

  const mixer = new THREE.AnimationMixer(inner);
  const action = (name: string) => {
    const clip = tpl.clips.get(name);
    if (!clip) return null;
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(0);
    return a;
  };
  const idle = action('Idle');
  const walk = action('Walk');
  const run = action('Run');
  idle?.setEffectiveWeight(1);
  // GAIT 2: motion state measured from the body itself (works for the
  // player and every cast member without changing callers).
  let lastSpeed = 0, accelS = 0, turnS = 0, lastHeading: number | null = null;
  const headingDir = new THREE.Vector3();

  return {
    root,
    setTint,
    setSkinTone,
    setHairColour,
    setPhase(seconds: number) {
      // Advance every playing clip's clock once; weights are
      // untouched, so the body simply starts mid-stride.
      gesturePhase += seconds;
      resetPoseBones();
      mixer.update(seconds);
    },
    update(dt: number, speed: number, headYaw = 0, gesture: GestureKind = 'none', slope = 0) {
      const moving = speed > 0.12;
      const runW = THREE.MathUtils.clamp((speed - 3.0) / 1.2, 0, 1);
      const targets: [THREE.AnimationAction | null, number][] = [
        [idle, moving ? 0 : 1],
        [walk, moving ? 1 - runW : 0],
        [run, moving ? runW : 0],
      ];
      for (const [a, w] of targets) {
        if (a) a.setEffectiveWeight(THREE.MathUtils.damp(a.getEffectiveWeight(), w, 8, dt));
      }
      // Animation Round 1: lower clamp 0.5 → 0.35 so the clip still matches
      // the ground during slow turn-creep (feet plant instead of skating).
      if (walk && walk.getEffectiveWeight() > 0.01) {
        walk.timeScale = closeUp ? strideTimeScale(speed, WALK_NOMINAL, false)
          : THREE.MathUtils.clamp(speed / WALK_NOMINAL, 0.35, 2.2);
      }
      if (run && run.getEffectiveWeight() > 0.01) {
        run.timeScale = closeUp ? strideTimeScale(speed, RUN_NOMINAL, true)
          : THREE.MathUtils.clamp(speed / RUN_NOMINAL, 0.6, 2.0);
      }
      resetPoseBones();
      mixer.update(dt);
      // Animation Round 2: additive head yaw after the mixer (the mixer
      // rewrites the bone every frame, so this never accumulates).
      if (headBone && headYaw !== 0) headBone.rotateY(headYaw);
      // Realism Completion: seated pose — thighs forward to
      // horizontal, shins back down to vertical, hips dropped to
      // seat height. Additive after the mixer (rewritten every
      // frame, never accumulates); the Idle clip still breathes.
      // ROUND 99 eased sit/stand (was a one-frame snap).
      seatBlend = seatBlendStep(seatBlend, seated ? 1 : 0, dt);
      inner.position.y = -SEAT_DROP * seatBlend * seatBlend * (3 - 2 * seatBlend);
      if (seatBlend > 0.001) {
        for (const b of legBones.thighs) b.rotateX(-1.45 * seatBlend);
        for (const b of legBones.shins) b.rotateX(1.45 * seatBlend);
      }
      // OVERHAUL PHASE 2: elder stoop + everyday gestures, additive
      // after the mixer (rewritten every frame, never accumulates).
      // Arm forward is rotateX negative in the native +Z-facing rig.
      const t = performance.now() / 1000 + gesturePhase * 7;
      // Elder stoop: 0.08 here + profile stoop in the pose layer
      // below keeps the pre-R86 total (~0.13 rad).
      if (archetype?.age === 'older' && chestBone) chestBone.rotateX(0.08);
      // Stage 4 close-up pose layer (breathing / idle shift /
      // gait polish / enveloped greeting), additive after the
      // mixer like every other gesture here. R86: profile-driven
      // for every archetype (namaste/nod/beckon/wave greetings).
      if (closeUp && archetype) {
        greetClock = gesture === 'greet' ? (greetClock ?? 0) + dt : null;
        const dominant = (run?.getEffectiveWeight() ?? 0) > (walk?.getEffectiveWeight() ?? 0) ? run : walk;
        const clip = dominant?.getClip();
        // GAIT 2: smoothed acceleration + heading rate from frame deltas.
        if (dt > 0) {
          root.getWorldDirection(headingDir);
          const heading = Math.atan2(headingDir.x, headingDir.z);
          const rawTurn = lastHeading === null ? 0
            : Math.atan2(Math.sin(heading - lastHeading), Math.cos(heading - lastHeading)) / dt;
          lastHeading = heading;
          const rawAccel = (speed - lastSpeed) / dt;
          lastSpeed = speed;
          const k = 1 - Math.exp(-6 * Math.min(dt, 0.1));
          accelS += (THREE.MathUtils.clamp(rawAccel, -12, 12) - accelS) * k;
          turnS += (THREE.MathUtils.clamp(rawTurn, -6, 6) - turnS) * k;
        }
        const pose = closeUpPose({
          time: t, speed,
          phase: dominant && clip && clip.duration > 0 ? dominant.time / clip.duration : 0,
          greeting: greetClock, slope, accel: accelS, turnRate: turnS,
        }, CAST_PROFILES[archetype.id], life ?? undefined);
        hipsBone?.rotateZ(pose.leanRoll * LEAN_SIGN);
        for (const b of fingerBones) b.rotateZ(pose.fingerCurl * FINGER_CURL_RAD * (/l$/i.test(b.name) ? 1 : -1));
        chestBone?.rotateX(pose.chestPitch);
        chestBone?.rotateZ(pose.chestRoll);
        chestBone?.rotateY(pose.chestYaw);
        if (headBone) { headBone.rotateX(pose.headPitch); headBone.rotateY(pose.headYaw); headBone.rotateZ(pose.headRoll); } // R99 tilt
        upperArmL?.rotateX(pose.shoulderL);
        upperArmR?.rotateX(pose.shoulderR);
        if (pose.armRollL) upperArmL?.rotateZ(pose.armRollL);
        if (pose.armRollR) upperArmR?.rotateZ(pose.armRollR);
        lowerArmL?.rotateX(pose.elbowL);
        lowerArmR?.rotateX(pose.elbowR);
        lowerLegL?.rotateX(pose.kneeL);
        lowerLegR?.rotateX(pose.kneeR);
        footL?.rotateX(pose.ankleL);
        footR?.rotateX(pose.ankleR);
        // ROUND 93 pelvis + wrists (rigid before).
        hipsBone?.rotateY(pose.hipsYaw);
        hipsBone?.rotateZ(pose.hipsRoll);
        wristL?.rotateX(pose.wristL);
        wristR?.rotateX(pose.wristR);
        wristL?.rotateZ(pose.wristRollL);
        wristR?.rotateZ(pose.wristRollR);
        // ROUND 93 face life uniform: blink always; mouth from
        // talk/vendor/greeting; brow lifts with greeting/talk.
        if (life) {
          const headAcc = accessories.find((acc) => acc.anchor === 'head');
          const faceU = headAcc?.mesh.material instanceof THREE.MeshStandardMaterial
            ? headAcc.mesh.material.userData.faceLife as { value: THREE.Vector3 } | undefined : undefined;
          if (faceU) {
            const greetEnv = greetClock !== null ? greetingEnvelope(greetClock) : 0;
            const talking = gesture === 'talk' ? 1 : gesture === 'vendor' ? 0.65 : greetEnv * 0.55;
            // ROUND 135: heat squint partly lowers the eyelid
            // shells and brows (negative brow = lowered) in
            // bright heat; blink still wins when it fires.
            const squint135 = Math.min(0.85, visualUniforms.uHeatSquint.value * 0.85);
            faceU.value.set(
              Math.max(blinkAmount(t, life), squint135 * 0.45),
              mouthAmount(t, life, talking),
              Math.min(1, greetEnv * 0.85 + (gesture === 'talk' ? 0.3 + mouthAmount(t, life, 1) * 0.3 : 0)) - squint135 * 0.55,
            );
          }
        }
      }
      // ROUND 99 cloth sway clock (chest/hips accessory uniforms).
      for (const acc of accessories) {
        const swayU = (acc.mesh.material as THREE.MeshStandardMaterial).userData.clothSway as { value: number } | undefined;
        if (swayU) swayU.value = t;
      }
      if (gesture === 'listen') {
        // ROUND 99 conversation listener: still arms, agreement
        // nods, head toward the speaker (people.ts aims gaze).
        if (headBone && life) headBone.rotateX(listenerNod(t, life) * 0.09);
        upperArmL?.rotateX(-0.05); upperArmR?.rotateX(-0.05);
        lowerArmL?.rotateX(-0.22); lowerArmR?.rotateX(-0.22);
      } else if (gesture === 'talk') {
        // ROUND 93 talk gestures run at the person's own rate
        // and ease during mouth pauses (phrase gating).
        const tr = life?.talkRate ?? 1;
        const emphasis = life ? 0.6 + mouthAmount(t, life, 1) * 0.6 : 1;
        upperArmR?.rotateX(-0.30 + Math.sin(t * 2.7 * tr) * 0.16 * emphasis);
        lowerArmR?.rotateX(-0.55 + Math.sin(t * 3.4 * tr + 1) * 0.28 * emphasis);
        upperArmL?.rotateX(-0.12 + Math.sin(t * 2.1 * tr + 2) * 0.08);
        // ROUND 112 talk head bob synced to the mouth envelope
        // (head was still while the mouth/arms performed).
        if (headBone && life) headBone.rotateX(mouthAmount(t, life, 1) * 0.035);
      } else if (gesture === 'phone') {
        upperArmR?.rotateX(-0.52);
        lowerArmR?.rotateX(-1.12 + Math.sin(t * 0.9) * 0.05);
        // ROUND 99 thumb scroll flicks + slight head sway.
        wristR?.rotateX(Math.pow(Math.max(0, Math.sin(t * 1.7)), 3) * 0.28);
        if (headBone) { headBone.rotateX(0.20 + Math.sin(t * 0.6) * 0.02); headBone.rotateZ(Math.sin(t * 0.45) * 0.03); }
      } else if (gesture === 'vendor') {
        upperArmR?.rotateX(-0.48 + Math.sin(t * 2.2) * 0.18);
        lowerArmR?.rotateX(-0.38 + Math.cos(t * 2.2) * 0.20);
        upperArmL?.rotateX(-0.34 + Math.cos(t * 1.9) * 0.12);
        lowerArmL?.rotateX(-0.42);
      } else if (gesture === 'greet' && !archetype) {
        upperArmR?.rotateX(-2.55);
        lowerArmR?.rotateX(Math.sin(t * 7) * 0.45); // wave
      } else if (gesture === 'carry') {
        // ROUND 99 load sway: carried arm counter-bounces with
        // pace and the bag hand steadies instead of swinging free.
        const loadSway = Math.sin(t * 2.2) * 0.05 * Math.min(1, speed);
        upperArmL?.rotateX(-0.16 + loadSway);
        lowerArmL?.rotateX(-0.72 - loadSway * 1.4);
        wristL?.rotateZ(0.12);
        upperArmR?.rotateX(-0.06);
        lowerArmR?.rotateX(-0.16);
      }
      // Re-anchor archetype accessories on their bones. Positions
      // convert world -> root-local so root yaw/scale jitter and the
      // seated hip drop are all honoured; orientation stays in the
      // body frame (facing -Z), head pieces take the head yaw.
      if (accessories.length) {
        inner.updateWorldMatrix(true, true);
        root.updateWorldMatrix(true, false);
        const tmp = new THREE.Vector3();
        for (const acc of accessories) {
          const bone = anchorBones[acc.anchor];
          if (!bone) { acc.mesh.visible = false; continue; }
          bone.getWorldPosition(tmp);
          root.worldToLocal(tmp);
          acc.mesh.position.copy(tmp).add(acc.offset);
          const bind = acc.followBone ? bindQuats.get(acc.anchor) : undefined;
          if (bind) {
            // Orient by the bone's rotation delta from bind
            // pose, conjugated into root space — detail stays
            // registered with the skinned body through idle,
            // walk, run and the greeting wave.
            // CHARACTER FIX: delta = local(now) · local(bind)⁻¹, all in
            // root space. The old world-space conjugation added the
            // body's heading a second time, so at any yaw but 0 the
            // hood, zip, cords and pocket bars swung off the body.
            const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
            const localNow = rootQ.invert().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
            acc.mesh.quaternion.copy(localNow.multiply(bind.clone().invert()));
          } else {
            acc.mesh.rotation.set(0, acc.anchor === 'head' ? headYaw : 0, 0);
          }
          acc.mesh.visible = true;
        }
      }
    },
    setSeated(on: boolean) {
      seated = on; // ROUND 99: update() eases seatBlend to match
    },
    dispose() {
      mixer.stopAllAction();
      for (const acc of accessories) {
        acc.mesh.geometry.dispose();
        (acc.mesh.material as THREE.Material).dispose();
      }
      root.removeFromParent();
    },
  };
}
