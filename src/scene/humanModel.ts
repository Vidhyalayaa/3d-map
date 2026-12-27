import * as THREE from 'three';
import { applyHandPose, buildHandRigs, type HandRig } from './handPose';
import { rotateBoneWorld, solveTwoBone, type RidePose } from './ridePose';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ensureVertexNormals } from './gltfSafety';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { APP_ROOT } from '../config';
import { CHARACTER_MODELS, type CharacterModel } from './characterModels';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GestureKind, NepaliArchetype } from './nepaliCast';
import { blinkAmount, closeUpPose, greetingEnvelope, listenerNod, mouthAmount, seatBlendStep, strideTimeScale } from './closeUpCharacter';
import { CAST_PROFILES, castVariation, greyBlendHex, lifeVariation } from './castRealism';
import { textureFor } from './texturePipeline';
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
export function patchSkinSoft(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.skinSoft) return;
  mat.userData.skinSoft = true;
  const DOTNL = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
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
      .replace('#include <common>', `#include <common>\nvarying vec3 vSkinObj;
        float skinHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float skinNoise(vec3 p) { vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(skinHash(i), skinHash(i + vec3(1,0,0)), u.x), mix(skinHash(i + vec3(0,1,0)), skinHash(i + vec3(1,1,0)), u.x), u.y),
                     mix(mix(skinHash(i + vec3(0,0,1)), skinHash(i + vec3(1,0,1)), u.x), mix(skinHash(i + vec3(0,1,1)), skinHash(i + vec3(1,1,1)), u.x), u.y), u.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float poreFw = max(fwidth(vSkinObj.x), fwidth(vSkinObj.y));
          float poreAA = clamp(1.0 - poreFw * 260.0, 0.0, 1.0);
          float pore = skinNoise(vSkinObj * 260.0);
          float tone = skinNoise(vSkinObj * 34.0);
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
        roughnessFactor = clamp(roughnessFactor + (skinNoise(vSkinObj * 34.0) - 0.5) * 0.14, 0.5, 0.92);`)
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
/**
 * Player detail: paint real eyes onto the rig's plain eye mesh (black
 * spheres on the women's rig, grey blocks on the men's) — off-white
 * sclera, a two-tone iris with a darker limbal ring, pupil and a fixed
 * catchlight — from the object-space position on each eye's front face.
 * No textures or extra geometry; works on either rig because the eye
 * centres and half-sizes are measured from the eye geometry itself.
 */
export interface EyeLayout { left: THREE.Vector3; right: THREE.Vector3; half: THREE.Vector2; up: THREE.Vector3 }
/** `up` = which geometry axis points up in the world (the cast GLBs are
 *  stored Z-up under a rotated node, so it is usually +z). */
export function eyeCentres(geo: THREE.BufferGeometry, up = new THREE.Vector3(0, 1, 0)): EyeLayout | null {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 6) return null;
  geo.computeBoundingBox();
  const midX = (geo.boundingBox!.min.x + geo.boundingBox!.max.x) / 2;
  const box = [new THREE.Box3(), new THREE.Box3()];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); box[v.x < midX ? 0 : 1]!.expandByPoint(v); }
  if (box[0]!.isEmpty() || box[1]!.isEmpty()) return null;
  const sL = box[0]!.getSize(new THREE.Vector3()), sR = box[1]!.getSize(new THREE.Vector3());
  const upAbs = new THREE.Vector3(Math.abs(up.x), Math.abs(up.y), Math.abs(up.z));
  const vSize = (sz: THREE.Vector3) => sz.dot(upAbs);
  return {
    left: box[0]!.getCenter(new THREE.Vector3()), right: box[1]!.getCenter(new THREE.Vector3()),
    half: new THREE.Vector2(Math.max(sL.x, sR.x) / 2, Math.max(vSize(sL), vSize(sR)) / 2),
    up: up.clone(),
  };
}
export function patchEyeIris(mat: THREE.MeshStandardMaterial, eyes: EyeLayout, iris = '#4a2c17', skin: { value: THREE.Color } = { value: new THREE.Color('#b07a52') }, life: { blink: { value: number }; look: { value: THREE.Vector2 } } = { blink: { value: 0 }, look: { value: new THREE.Vector2() } }): void {
  if (mat.userData.eyeIris) return;
  mat.userData.eyeIris = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.color.set('#ffffff');
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uEyeL = { value: eyes.left };
    shader.uniforms.uEyeR = { value: eyes.right };
    shader.uniforms.uEyeHalf = { value: eyes.half };
    shader.uniforms.uIris = { value: new THREE.Color(iris) };
    shader.uniforms.uEyeUp = { value: eyes.up };
    shader.uniforms.uEyeSkin = skin;
    shader.uniforms.uBlink = life.blink;
    shader.uniforms.uLook = life.look;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEyeObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeObj;\nuniform vec3 uEyeL; uniform vec3 uEyeR; uniform vec2 uEyeHalf; uniform vec3 uIris; uniform vec3 uEyeUp; uniform vec3 uEyeSkin; uniform float uBlink; uniform vec2 uLook;\nfloat eyeLid = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 c = vEyeObj.x < (uEyeL.x + uEyeR.x) * 0.5 ? uEyeL : uEyeR;
          vec2 d = vec2(vEyeObj.x - c.x, dot(vEyeObj - c, uEyeUp)) / max(uEyeHalf, vec2(1e-5));
          // Iris looks a touch to the side of centre, partly under the lids.
          vec2 di = d - vec2(0.0, -0.04) - uLook; // saccades / gaze
          float rr = length(di);
          float aa = fwidth(rr) * 1.2 + 0.01;
          // Almond opening: the lids (in skin tone) cut the square/round rig
          // eye into an eye shape, slightly lifted at the outer corner.
          float side = c.x < (uEyeL.x + uEyeR.x) * 0.5 ? -1.0 : 1.0;
          float lift = d.x * side * 0.10;
          float openH = 0.56 * (1.0 - 0.45 * d.x * d.x) * (1.0 - 0.97 * uBlink); // blink closes the lids
          float almond = length(vec2(d.x / 0.88, (d.y - lift) / max(openH, 0.05)));
          float aaA = fwidth(almond) * 1.5 + 0.01;
          vec3 sclera = vec3(0.80, 0.77, 0.72) * (1.0 - smoothstep(0.35, 1.0, almond) * 0.35);
          sclera *= 1.0 - smoothstep(0.1, 0.65, d.y - lift) * 0.28; // upper-lid shadow
          float ang = atan(di.y, di.x);
          vec3 irisCol = mix(uIris * 0.5, uIris * 1.45, smoothstep(0.55, 0.15, rr)) * (0.88 + 0.12 * sin(ang * 23.0) * sin(ang * 7.0 + 1.3));
          irisCol = mix(irisCol, uIris * 0.28, smoothstep(0.44, 0.55, rr)); // limbal ring
          vec3 col = mix(irisCol, sclera, smoothstep(0.55 - aa, 0.55 + aa, rr));
          col = mix(vec3(0.015), col, smoothstep(0.2 - aa, 0.2 + aa, rr)); // pupil
          float hl = 1.0 - smoothstep(0.09 - aa, 0.09 + aa, length(di - vec2(-0.2, 0.22)));
          col = mix(col, vec3(1.0), hl * 0.95); // catchlight
          float hl2 = 1.0 - smoothstep(0.045 - aa, 0.045 + aa, length(di - vec2(0.17, -0.2)));
          col = mix(col, vec3(0.85), hl2 * 0.6); // small fill reflection
          // Upper lash line hugging the lid edge, thicker toward the outside.
          float upper = step(0.0, d.y - lift + 0.05);
          float lashW = 0.16 + 0.12 * max(0.0, d.x * side);
          float lash = upper * smoothstep(1.0 - aaA, 1.0 + aaA, almond) * (1.0 - smoothstep(1.0 + lashW - aaA, 1.0 + lashW + aaA, almond));
          float lower = (1.0 - upper) * smoothstep(1.0 - aaA, 1.0, almond) * (1.0 - smoothstep(1.0, 1.06 + aaA, almond)) * 0.45;
          vec3 lidSkin = uEyeSkin * (0.92 - smoothstep(1.0, 1.5, almond) * -0.06);
          col = mix(col, lidSkin, smoothstep(1.0 - aaA, 1.0 + aaA, almond));
          col = mix(col, vec3(0.05, 0.035, 0.03), max(lash, lower));
          diffuseColor.rgb = col;
          eyeLid = smoothstep(1.0 - aaA, 1.0 + aaA, almond);
        }`)
      // Lids are skin: matte, and without the wet-eye highlight.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix(roughnessFactor, 0.7, eyeLid);')
      .replace('outgoingLight += vec3(0.10, 0.11, 0.12) * eyeFres + vec3(0.30) * catch99;', 'outgoingLight += (vec3(0.10, 0.11, 0.12) * eyeFres + vec3(0.30) * catch99) * (1.0 - eyeLid);');
  };
  mat.customProgramCacheKey = () => `${prevKey()}-iris`;
}
/**
 * Player hair: the generic strand patch below assumes metres and Y-up, but
 * the cast GLB geometry is stored Z-up at 1/100 scale, so its strands came
 * out ~100x too coarse and sideways. This variant takes the mesh's real
 * scale (metres per geometry unit) and up axis: fine strands running down
 * the hair, clumps, darker roots, lighter tips and a soft sheen band.
 */
export function patchHairStrandsScaled(mat: THREE.MeshStandardMaterial, metresPerUnit: number, up: THREE.Vector3, brows = false): void {
  if (mat.userData.hairScaled) return;
  mat.userData.hairScaled = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uHairScale = { value: metresPerUnit };
    shader.uniforms.uHairUp = { value: up.clone() };
    shader.uniforms.uHairBrow = { value: brows ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHairM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHairM = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHairM; uniform float uHairScale; uniform vec3 uHairUp; uniform float uHairBrow;
        float hsHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float hsNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hsHash(i), hsHash(i + vec2(1, 0)), u.x), mix(hsHash(i + vec2(0, 1)), hsHash(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 pm = vHairM * uHairScale;               // metres
          float vy = dot(pm, uHairUp);                  // along the hair (down)
          float hz = pm.x + pm.y + pm.z - vy;           // across the hair
          float fw = fwidth(hz * 900.0);
          float aaS = clamp(1.0 - fw * 0.6, 0.0, 1.0);
          float strand = hsNoise(vec2(hz * 900.0, vy * 40.0));
          float fine = hsNoise(vec2(hz * 2200.0, vy * 90.0));
          float clump = hsNoise(vec2(hz * 120.0, vy * 14.0));
          float shade = 1.0 + ((strand - 0.5) * 0.45 + (fine - 0.5) * 0.25) * aaS + (clump - 0.5) * 0.3;
          if (uHairBrow < 0.5) {
            // Roots (top of the head) a little darker, tips catching light.
            float tip = clamp(fract(vy * 6.0 + clump * 0.5), 0.0, 1.0);
            shade *= 0.88 + 0.22 * tip;
          }
          diffuseColor.rgb *= shade;
        }`)
      .replace('#include <opaque_fragment>', `
        {
          // Soft sheen band across the strands (anisotropic look).
          vec3 vn = normalize(vViewPosition);
          float band = pow(1.0 - abs(dot(normal, vn)), 3.0);
          float stripe = 0.5 + 0.5 * sin(dot(vHairM * uHairScale, uHairUp) * 70.0 + hsNoise(vec2((vHairM.x + vHairM.y) * uHairScale * 300.0, 0.0)) * 3.0);
          outgoingLight += vec3(0.09, 0.075, 0.06) * band * stripe * (1.0 - uHairBrow);
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-hairScaled${brows ? 'b' : ''}`;
}
export function patchHairStrands(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.hairStrands) return;
  mat.userData.hairStrands = true;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHairObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHairObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHairObj;
        float hairHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float hairNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hairHash(i), hairHash(i + vec2(1, 0)), u.x), mix(hairHash(i + vec2(0, 1)), hairHash(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float strandFw = max(fwidth(vHairObj.x), fwidth(vHairObj.z));
          float strandAA = clamp(1.0 - strandFw * 420.0, 0.0, 1.0);
          float strand = hairNoise(vec2((vHairObj.x + vHairObj.z) * 420.0, vHairObj.y * 36.0));
          float clump = hairNoise(vec2((vHairObj.x - vHairObj.z) * 60.0, vHairObj.y * 18.0));
          diffuseColor.rgb *= 1.0 + (strand - 0.5) * 0.34 * strandAA + (clump - 0.5) * 0.22;
        }`)
      // ROUND 99 hair sheen: roughness breaks up with the clump
      // noise and a capped fresnel rim gives the anisotropic
      // halo real hair shows against light (was flat matte cap
      // shading, roughness floored at 0.78 everywhere).
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - hairNoise(vec2(vHairObj.x * 60.0, vHairObj.y * 18.0)) * 0.22, 0.45, 0.95);`)
      .replace('#include <opaque_fragment>', `
        {
          float hairFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          outgoingLight += diffuseColor.rgb * vec3(0.35, 0.30, 0.24) * hairFres;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'cast-hair-strands';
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
export function patchCastFabric(mat: THREE.MeshStandardMaterial, strength = 0.5, foldPhase = 0, fadeAmt = 0): void {
  if (mat.userData.castFabric) return;
  mat.userData.castFabric = strength;
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uCastFabric = { value: textureFor('fabric') };
    shader.uniforms.uFabPhase = { value: foldPhase };
    shader.uniforms.uFabFade = { value: Number.isFinite(fadeAmt) ? Math.min(0.3, Math.max(0, fadeAmt)) : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFabObj;\nvarying vec3 vFabNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFabObj = position;\nvFabNorm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFabObj;\nvarying vec3 vFabNorm;\nuniform sampler2D uCastFabric;\nuniform float uFabPhase;\nuniform float uFabFade;')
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
        }`);
  };
  const weave = mat.userData.clothWeave ? '-weave' : '';
  mat.customProgramCacheKey = () => `cast-fabric-${strength}${weave}`;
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
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        {
          vec3 rp = vFaceObj / max(uFaceK, 0.001);
          float lipM = (1.0 - smoothstep(0.028, 0.038, abs(rp.x)))
            * smoothstep(0.022, 0.030, rp.y) * (1.0 - smoothstep(0.050, 0.058, rp.y))
            * smoothstep(-0.075, -0.068, rp.z) * (1.0 - smoothstep(-0.040, -0.032, rp.z));
          roughnessFactor = mix(roughnessFactor, 0.36, lipM);
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-face93-lip99`;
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
        outgoingLight += vec3(0.10, 0.11, 0.12) * eyeFres + vec3(0.30) * catch99;
      }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-eye99`;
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
export function patchClothSway(mat: THREE.MeshStandardMaterial, k: number, phase: number): { value: number } {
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
          float swayDepth = smoothstep(0.02, -0.42, position.y / max(uSwayK, 0.001))
            * (1.0 - smoothstep(0.10, 0.16, position.z / max(uSwayK, 0.001)));
          transformed.x += sin(uSwayTime * 2.1 + uSwayPhase + position.y * 3.0) * 0.011 * uSwayK * swayDepth;
          transformed.z += cos(uSwayTime * 1.7 + uSwayPhase * 1.3) * 0.007 * uSwayK * swayDepth;
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-sway99`;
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

/**
 * The cast GLBs are flat-shaded: every triangle carries its own three
 * vertices (~4x the unique points), which reads as faceted/boxy and costs
 * memory. Weld identical vertices (same position, skin joints and weights)
 * and recompute smooth normals: ~4x fewer vertices per template, rounder
 * faces and clothes. Material boundaries stay separate primitives, so
 * sleeve/collar/shoe edges keep their crisp colour seams.
 */
export function smoothTemplate(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    if (!g.getAttribute('position')) return;
    const work = g.clone();
    work.deleteAttribute('normal');
    const welded = mergeVertices(work, 1e-4);
    work.dispose();
    welded.computeVertexNormals();
    g.dispose();
    mesh.geometry = welded;
  });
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
        smoothTemplate(gltf.scene);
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
  /** Lobby preview: the body walks/runs in place, so the cloth and hair
   *  physics take `speed` as forward motion instead of measuring it. */
  setTreadmill: (on: boolean) => void;
  /** Sit on a vehicle: IK to its controls (see ridePose.ts); null stands up. */
  setRidePose: (pose: RidePose | null) => void;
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
/**
 * A box with "pillow" normals: each corner normal leans toward the corner
 * direction, so clothing/hair/face pieces shade rounded instead of as hard
 * cubes. Same 12 triangles as a plain box (no memory cost).
 */
function softBox(w: number, h: number, d: number, round = 0.75): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const n = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    r.set(pos.getX(i) / (w / 2 || 1), pos.getY(i) / (h / 2 || 1), pos.getZ(i) / (d / 2 || 1)).normalize();
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i)).addScaledVector(r, round).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
const aBox = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rx = 0, rz = 0, ry = 0) =>
  coloured(softBox(w, h, d).rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z), hex);
const aCyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, hex: string, seg = 10) =>
  coloured(new THREE.CylinderGeometry(rt, rb, h, seg, 1, true).translate(x, y, z), hex);
// ROUND 91: icosahedron (20 tris, smooth normals) instead of the
// 6x4 sphere (36 tris, pole pinch) for every ball/ellipsoid detail
// part — rounder at close range and 16 tris cheaper per part,
// reclaiming headroom across the whole cast.
/** Icosahedron subdivision for ball/ellipsoid parts: 0 (faceted, 20 tris)
 *  for the crowd, 1 (smooth, 80 tris) for the player's own body. Set at the
 *  start of every buildArchetypeAccessories call. */
let ballDetail = 0;
const aBall = (r: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.IcosahedronGeometry(r, ballDetail).translate(x, y, z), hex);
const aEllipsoid = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: string) =>
  coloured(new THREE.IcosahedronGeometry(r, ballDetail).scale(sx, sy, sz).translate(x, y, z), hex);
const aRing = (r: number, h: number, zScale: number, x: number, y: number, z: number, hex: string, seg = 12) =>
  coloured(new THREE.CylinderGeometry(r, r, h, seg, 1, true).scale(1, 1, zScale).translate(x, y, z), hex);
/** A curved garment shell (open elliptical cylinder arc) that wraps the
 *  torso instead of flat boards. Theta 0 faces +z (back); the front is PI. */
const aShell = (rTop: number, rBot: number, h: number, zScale: number, y: number, thetaStart: number, thetaLen: number, hex: string, seg = 18) =>
  coloured(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, true, thetaStart, thetaLen).scale(1, 1, zScale).translate(0, y, 0), hex);
/** A flat round patch facing forward (-z): badges, buttons, embroidery dots. */
const aDisc = (r: number, depth: number, x: number, y: number, z: number, hex: string, seg = 16) =>
  coloured(new THREE.CylinderGeometry(r, r, depth, seg).rotateX(Math.PI / 2).translate(x, y, z), hex);
const darken = (hex: string, f: number) => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;
const lighten = (hex: string, f: number) => `#${new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), f).getHexString()}`;

export function buildArchetypeAccessories(
  a: NepaliArchetype,
  top: string,
  bottom: string,
  height: number,
  seed = 0,
  /** Player body / lobby preview: extra close-up detail (embroidery,
   *  ribbing, bangles, smoother flare). Crowd copies stay on the budget. */
  hero = false,
  /** The player's women's rig wears a kurta built on the rig itself
   *  (buildRigKurta): skip the hips-anchored accessory version. */
  rigKurta = false,
): ArchetypeAccessory[] {
  const k = height / 1.7;
  ballDetail = hero ? 1 : 0;
  const byAnchor = new Map<AccessoryAnchor, THREE.BufferGeometry[]>();
  const add = (anchor: AccessoryAnchor, geo: THREE.BufferGeometry) => {
    const list = byAnchor.get(anchor) ?? [];
    list.push(geo);
    byAnchor.set(anchor, list);
  };
  // PLAYER PHYSICS: hanging parts (hoodie drawstrings) become their own
  // mesh per anchor so the cloth spring can swing them (see
  // patchClothPhysics); `group` picks the spring.
  const swingParts = new Map<string, { anchor: AccessoryAnchor; group: string; parts: THREE.BufferGeometry[] }>();
  const swing = (anchor: AccessoryAnchor, group: string, geo: THREE.BufferGeometry) => {
    const key = `${anchor}|${group}`;
    const e = swingParts.get(key) ?? { anchor, group, parts: [] };
    e.parts.push(geo);
    swingParts.set(key, e);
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
  if (hero) {
    // PLAYER DETAIL: the nose lives in the player rig's own head geometry
    // (sculptNose), so it sits exactly on the face and follows it.
  } else {
    add('head', aBox(0.018 * k * fs, 0.055 * k, 0.02 * k, 0, 0.105 * k, -0.066 * k, skin, 0.3)); // nose bridge
    add('head', aBall(0.016 * k * fs, 0, 0.082 * k, -0.072 * k, skin)); // nose tip
    add('head', aBox(0.034 * k * fs, 0.012 * k, 0.016 * k, 0, 0.072 * k, -0.066 * k, skin)); // nose base
  }
  // Player rigs carry their own nose/mouth (sculptNose + face detail
  // mesh); this accessory set sat buried inside both player heads.
  if (!hero) {
    add('head', aBox(0.026 * k * fs, 0.006 * k, 0.01 * k, 0, 0.066 * k, -0.064 * k, skinDark)); // nostril shadow
    // ROUND 93 nose form: nostril wings (alae) so the nose is not
    // a bridge+tip peg in profile close-up.
    for (const sx of [-1, 1]) add('head', aEllipsoid(0.011 * k, 0.8, 0.65, 0.7, sx * 0.017 * k * fs, 0.070 * k, -0.066 * k, skin));
    add('head', aBox(0.042 * k * fs, 0.011 * k, 0.012 * k, 0, 0.045 * k, -0.064 * k, p.lip)); // upper lip
    add('head', aBox(0.032 * k * fs, 0.009 * k, 0.01 * k, 0, 0.035 * k, -0.062 * k, p.lip)); // lower lip
    add('head', aBox(0.036 * k * fs, 0.004 * k, 0.008 * k, 0, 0.040 * k, -0.066 * k, darken(p.lip, 0.62))); // mouth line
    // ROUND 99 mouth interior: talk dropped the lower lip over
    // bare head skin (no teeth/cavity/tongue — R93 stated limit).
    // Cavity + upper/lower teeth + tongue sit behind the lips
    // (z > -0.052k, outside the face-life mask) and are revealed
    // only as the lower lip drops; closed mouth hides them.
    add('head', aBox(0.034 * k * fs, 0.018 * k, 0.006 * k, 0, 0.040 * k, -0.046 * k, '#4a1f1c')); // cavity
    add('head', aBox(0.030 * k * fs, 0.009 * k, 0.005 * k, 0, 0.0435 * k, -0.050 * k, '#e8e0d0')); // upper teeth
    add('head', aBox(0.026 * k * fs, 0.007 * k, 0.005 * k, 0, 0.0335 * k, -0.049 * k, '#ddd2bc')); // lower teeth
    add('head', aEllipsoid(0.013 * k, 1, 0.45, 0.6, 0, 0.030 * k, -0.047 * k, '#8a4a44')); // tongue
    add('head', aEllipsoid(0.026 * k, 0.9, 0.55, 0.5, 0, 0.012 * k, -0.052 * k, skinSoft)); // chin shading
  }
  for (const sx of [-1, 1]) {
    // Player bodies keep the rig's own ear/side-head shape: the added ear
    // set was authored for another head and floated off both player rigs.
    if (!hero) {
      add('head', aEllipsoid(0.02 * k, 0.45, 1, 0.7, sx * 0.092 * k, 0.11 * k, -0.005 * k, skin)); // ear
      add('head', aEllipsoid(0.012 * k, 0.3, 0.7, 0.45, sx * 0.098 * k, 0.11 * k, -0.008 * k, skinDark)); // inner ear
      // ROUND 99 ear form: helix rim segments, tragus and lobe
      // (ear was two smooth ellipsoids — a featureless nub).
      add('head', aBox(0.008 * k, 0.034 * k, 0.014 * k, sx * 0.100 * k, 0.128 * k, 0.002 * k, skin, 0.25));
      add('head', aBox(0.008 * k, 0.028 * k, 0.012 * k, sx * 0.100 * k, 0.098 * k, 0.008 * k, skin, -0.3));
      add('head', aBox(0.008 * k, 0.016 * k, 0.010 * k, sx * 0.099 * k, 0.108 * k, -0.020 * k, skinSoft)); // tragus
      add('head', aEllipsoid(0.011 * k, 0.55, 0.85, 0.65, sx * 0.094 * k, 0.078 * k, -0.004 * k, skin)); // lobe
    }
    if (!hero) {
      add('head', aBox(0.038 * k * fs, 0.008 * k * p.browThick, 0.01 * k, sx * 0.032 * k, 0.15 * k, -0.06 * k, hair, 0, -sx * 0.12)); // brow ridge
      add('head', aBox(0.034 * k * fs, 0.006 * k, 0.008 * k, sx * 0.032 * k, 0.133 * k, -0.063 * k, skin)); // eyelid crease
      add('head', aBox(0.03 * k * fs, 0.004 * k, 0.006 * k, sx * 0.032 * k, 0.118 * k, -0.061 * k, skinSoft)); // under-eye shading
    }
    if (!hero) add('head', aEllipsoid(0.03 * k, 0.8, 0.6, 0.35, sx * 0.056 * k, 0.072 * k, -0.052 * k, skinSoft)); // cheek shading (floated by the player's ear)
    // ROUND 91 face form: eyelash line over the rig eye, temple
    // hollow and jaw-angle shading so the head reads sculpted,
    // not a smooth egg, at inspection range.
    if (!hero) add('head', aBox(0.032 * k * fs, 0.004 * k, 0.006 * k, sx * 0.032 * k, 0.127 * k, -0.064 * k, '#241a12')); // lash line (player: painted on the eye)
    // ROUND 93 eyelid shell: tucked above the eye at rest, the
    // face-life vertex shader sweeps it down over the rig eye
    // on blink (patchFaceLife). Skin tone, matte.
    add('head', aBox(0.034 * k * fs, 0.019 * k, 0.007 * k, sx * 0.032 * k, 0.137 * k, -0.0635 * k, skin));
    if (!hero) add('head', aEllipsoid(0.024 * k, 0.5, 0.85, 0.55, sx * 0.08 * k, 0.145 * k, -0.038 * k, skinSoft)); // temple
    if (!hero) add('head', aEllipsoid(0.022 * k, 0.55, 0.7, 0.6, sx * 0.068 * k, 0.028 * k, -0.03 * k, skinSoft)); // jaw angle
    if (a.female && !hero) add('head', aBall(0.008 * k, sx * 0.094 * k, 0.082 * k, -0.006 * k, gold)); // earring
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
  if (a.hair === 'short' && hero) {
    // The rig's own sculpted hair (with its sideburn locks) carries the
    // style; the flat side/nape/fringe slabs stuck out behind it close up.
  } else if (a.hair === 'ponytail' && hero) {
    // The women's rig already wears a long layered bob, so no ponytail is
    // stacked on it; a small marigold tucked above the ear instead.
    const fx = 0.097 * k, fy = 0.165 * k, fz = 0.004 * k;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      add('head', aEllipsoid(0.011 * k, 0.6, 1, 1, fx, fy + Math.sin(ang) * 0.012 * k, fz + Math.cos(ang) * 0.012 * k, i % 2 ? '#f59e0b' : '#f97316'));
    }
    add('head', aBall(0.008 * k, fx + 0.004 * k, fy, fz, '#b45309')); // centre
  } else if (a.hair === 'short') {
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
  if (a.hair !== 'covered' && !hero) {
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
    // Players pose the rig's own fingers (handPose.ts); rigid stand-in
    // palms, thumbs and fingers would float off the moving hand.
    if (hero) continue;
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
    const fingerLen = [0.92, 1.0, 0.96, 0.78];
    fingerDz.forEach((dz, fi) => {
      const fl = fingerLen[fi];
      const seg = (rt: number, rb: number, h: number, y: number, curl: number) =>
        coloured(new THREE.CylinderGeometry(rt * k, rb * k, h * k, 5, 1, true)
          .rotateX(curl).translate(sx * 0.02 * k, y * k, dz * k), skin);
      // ROUND 93 resting curl is seeded per hand (relaxed hands
      // never hang identically straight or identically curled).
      add(anchor, seg(0.0105, 0.0125, 0.042 * fl, -0.152, 0.03 + handCurl * 0.10)); // proximal segment
      add(anchor, seg(0.0085, 0.0105, 0.036 * fl, -0.152 - 0.037 * fl, 0.08 + handCurl * 0.30)); // distal, curled
      add(anchor, aBall(0.0095 * k, sx * 0.02 * k, (-0.152 - 0.056 * fl) * k, (dz + 0.004) * k, skin)); // fingertip
      add(anchor, aBox(0.004 * k, 0.005 * k, 0.016 * k, sx * 0.031 * k, -0.136 * k, dz * k, skinDark)); // knuckle crease
      add(anchor, aBox(0.005 * k, 0.018 * k, 0.013 * k, sx * 0.028 * k, (-0.152 - 0.05 * fl) * k, (dz + 0.004) * k, '#d9bda6')); // fingernail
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
      const rMid = ((rTop + rBot) / 2 + 0.001) * k;
      add(anchor, aBox(0.009 * k, (yTop - yBot) * k * 0.92, 0.005 * k,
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
      // Hood down: a rounded cowl resting behind the neck (was a flat block).
      add('head', coloured(new THREE.SphereGeometry(0.12 * k, 14, 7, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.5)
        .scale(1.05, 0.9, 0.8).rotateX(0.35).translate(0, -0.02 * k, 0.075 * k), darkTop));
      // Kangaroo pocket follows the belly curve (was a flat plate).
      add('chest', aShell(0.205 * k, 0.21 * k, 0.15 * k, 0.74, -0.34 * k, Math.PI - 0.55, 1.1, darken(top, 0.92), 12));
      // PLAYER DETAIL: ribbed cuffs, ribbed hem, small original chest badge.
      if (hero) {
        for (const wrist of ['wristL', 'wristR'] as const) {
          for (let i = 0; i < 4; i++) add(wrist, aRing(0.0525 * k, 0.004 * k, 0.9, 0, (0.004 + i * 0.016) * k, 0, darken(top, 0.6), 14));
        }
        for (let i = 0; i < 4; i++) add('chest', aRing(0.215 * k, 0.004 * k, 0.69, 0, (-0.455 + i * 0.016) * k, 0, darken(top, 0.6), 20)); // ribs sit just outside the hem band (no flicker)
        add('chest', aDisc(0.024 * k, 0.004 * k, -0.088 * k, -0.02 * k, -0.147 * k, '#c9a227', 18)); // badge rim
        add('chest', aDisc(0.019 * k, 0.005 * k, -0.088 * k, -0.02 * k, -0.149 * k, '#dc143c', 18)); // badge
        add('chest', aDisc(0.007 * k, 0.006 * k, -0.088 * k, -0.02 * k, -0.151 * k, '#f4f1ea', 10)); // badge dot
      }
      collar(darkTop);
      add('chest', aBox(0.024 * k, 0.32 * k, 0.012 * k, 0, -0.1 * k, -0.136 * k, darkTop)); // zip tape
      add('chest', aBox(0.009 * k, 0.32 * k, 0.014 * k, 0, -0.1 * k, -0.14 * k, metal)); // zip teeth
      add('chest', aBox(0.016 * k, 0.038 * k, 0.008 * k, 0, 0.03 * k, -0.148 * k, metal, 0.2)); // pull
      for (const sx of [-1, 1]) {
        if (hero) {
          // Round, segmented cords that bend and swing (player physics).
          const len = 0.17 * k;
          add('chest', aBall(0.009 * k, sx * 0.04 * k, 0.07 * k, -0.146 * k, darkTop)); // eyelet
          swing('chest', 'cord', coloured(new THREE.CylinderGeometry(0.0055 * k, 0.0055 * k, len, 8, 10).translate(sx * 0.042 * k, 0.07 * k - len / 2, -0.149 * k), stitch));
          swing('chest', 'cord', coloured(new THREE.CylinderGeometry(0.0085 * k, 0.0075 * k, 0.026 * k, 8, 1).translate(sx * 0.042 * k, 0.07 * k - len - 0.012 * k, -0.149 * k), metal)); // aglet
        } else {
          add('chest', aBox(0.012 * k, 0.17 * k, 0.012 * k, sx * 0.042 * k, -0.015 * k, -0.146 * k, stitch, 0, -sx * 0.08)); // drawstring
          add('chest', aBall(0.011 * k, sx * 0.049 * k, -0.105 * k, -0.146 * k, metal)); // aglet
        }
        add('chest', aBox(0.006 * k, 0.15 * k, 0.004 * k, sx * 0.096 * k, -0.34 * k, -0.158 * k, lightTop)); // pocket seam (tone-on-tone)
      }
      shoulderSeams(darkTop);
      add('chest', aRing(0.205 * k, 0.065 * k, 0.66, 0, -0.43 * k, 0, darkTop)); // hem band
      add('chest', aBox(0.2 * k, 0.006 * k, 0.004 * k, 0, -0.268 * k, -0.158 * k, lightTop));
      trouserFront(null);
      break;
    }
    case 'kurta': {
      if (rigKurta) {
        // Only the wrist bangles stay as accessories; everything else is on the rig.
        for (const wrist of ['wristL', 'wristR'] as const) {
          for (let i = 0; i < 4; i++) add(wrist, aRing(0.046 * k, 0.007 * k, 0.92, 0, (-0.03 - i * 0.012) * k, 0, i % 2 ? gold : '#b91c2e', 14));
        }
        break;
      }
      const flareSeg = hero ? 28 : 12;
      add('hips', aCyl(0.185 * k, 0.27 * k, 0.52 * k, 0, -0.20 * k, 0, top, flareSeg)); // kurta flare
      add('hips', aCyl(0.262 * k, 0.275 * k, 0.06 * k, 0, -0.43 * k, 0, accent, flareSeg)); // hem border
      // PLAYER DETAIL: embroidered hem (gold diamonds round the border).
      if (hero) for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2, r = 0.279 * k;
        add('hips', aBox(0.014 * k, 0.014 * k, 0.004 * k, Math.sin(ang) * r, -0.43 * k, -Math.cos(ang) * r, i % 2 ? '#e8c476' : gold, 0, Math.PI / 4, -ang));
      }
      foldStrips('hips', 0.19, 0.27, 0.02, -0.4, darkTop);
      for (const sx of [-1, 1]) add('hips', aBox(0.012 * k, 0.2 * k, 0.012 * k, sx * 0.24 * k, -0.36 * k, -0.06 * k, darkTop)); // side slits
      collar(accent);
      add('chest', aBox(0.05 * k, 0.34 * k, 0.02 * k, 0, -0.10 * k, -0.16 * k, '#e8c476')); // embroidered placket
      for (let i = 0; i < 5; i++) add('chest', aBox(0.016 * k, 0.016 * k, 0.008 * k, 0, (0.04 - i * 0.07) * k, -0.172 * k, accent, 0, Math.PI / 4));
      // Dupatta: draped round the neck, its two ends hanging down the
      // front, each a narrow curved panel that follows the chest (sized to
      // the women's rig) with a bordered, tasselled end.
      const duColour = lighten(top, 0.3);
      for (const [start, len] of [[Math.PI + 0.34, 0.42], [Math.PI - 0.76, 0.42]] as const) {
        add('chest', aShell(0.168 * k, 0.178 * k, 0.44 * k, 0.78, -0.13 * k, start, len, duColour, 6));
        add('chest', aShell(0.172 * k, 0.18 * k, 0.03 * k, 0.78, -0.335 * k, start, len, accent, 6)); // border
        if (hero) for (let i = 0; i < 4; i++) {
          const ang = start + (i + 0.5) * (len / 4), r = 0.18 * k;
          add('chest', aBox(0.006 * k, 0.04 * k, 0.006 * k, Math.sin(ang) * r, -0.37 * k, Math.cos(ang) * r * 0.78, accent)); // tassel
        }
      }
      add('chest', aRing(0.1 * k, 0.03 * k, 0.8, 0, 0.1 * k, 0.01 * k, duColour, 16)); // round the neck
      // Neckline embroidery: gold dots along the collar front.
      if (hero) for (let i = 0; i < 9; i++) {
        const ang = (i / 8 - 0.5) * 1.8;
        add('chest', aDisc(0.0055 * k, 0.004 * k, Math.sin(ang) * 0.09 * k, (0.1 - Math.cos(ang) * 0.03) * k, -Math.cos(ang) * 0.13 * k, i % 2 ? gold : '#e8c476', 8));
      }
      // Glass bangles on both wrists (red/gold).
      if (hero) for (const wrist of ['wristL', 'wristR'] as const) {
        for (let i = 0; i < 4; i++) add(wrist, aRing(0.046 * k, 0.007 * k, 0.92, 0, (-0.03 - i * 0.012) * k, 0, i % 2 ? gold : '#b91c2e', 14));
      }
      if (v.necklace) {
        for (let i = 0; i < 7; i++) {
          const ang = (i / 6 - 0.5) * 1.9;
          add('chest', aBall(0.009 * k, Math.sin(ang) * 0.075 * k, (0.06 - Math.cos(ang) * 0.055) * k, -0.145 * k, gold));
        }
      }
      // (Salwar fold strips below the hem were removed: hips-anchored, they
      // could not follow the legs and hung like sticks to the ground.)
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
      // Daura: curved cross-over front with a diagonal seam + ties (the
      // front used to be a flat board).
      add('chest', aShell(0.178 * k, 0.186 * k, 0.4 * k, 0.8, -0.14 * k, Math.PI - 0.75, 1.5, lighten(top, 0.1), 14));
      add('chest', aBox(0.01 * k, 0.4 * k, 0.006 * k, 0.03 * k, -0.14 * k, -0.15 * k, darkTop, 0, 0.42));
      for (let i = 0; i < 3; i++) add('chest', aBox(0.045 * k, 0.008 * k, 0.006 * k, (0.075 - i * 0.045) * k, (-0.02 - i * 0.11) * k, -0.152 * k, stitch, 0, 0.5));
      // Vest: one curved shell around the torso, open at the front.
      const vest = '#4a4038';
      add('chest', aShell(0.19 * k, 0.2 * k, 0.46 * k, 0.8, -0.10 * k, Math.PI + 0.3, Math.PI * 2 - 0.6, vest));
      add('chest', aShell(0.193 * k, 0.203 * k, 0.03 * k, 0.8, -0.325 * k, Math.PI + 0.3, Math.PI * 2 - 0.6, darken(vest, 0.75))); // hem band
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) add('chest', aBall(0.009 * k, sx * 0.058 * k, (0.02 - i * 0.13) * k, -0.158 * k, gold)); // buttons
      }
      // Vest pocket sits on the curve (x -0.115 -> z ~ -0.124).
      add('chest', aBox(0.07 * k, 0.07 * k, 0.008 * k, -0.115 * k, -0.24 * k, -0.13 * k, darken(vest, 0.82), 0, 0, 0.55));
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
    if (anchor === 'head') patchFaceLife(accMat, k); // ROUND 93 blink/mouth/brow
    const mesh = new THREE.Mesh(geo, accMat);
    mesh.name = `cast-${a.id}-${anchor}`;
    // R86 perf: the rigged body casts the contact shadow; only the
    // bulky chest/hips detail joins the shadow pass.
    mesh.castShadow = anchor === 'chest' || anchor === 'hips';
    out.push({ mesh, anchor, offset: new THREE.Vector3(), followBone: true });
  }
  for (const { anchor, group, parts } of swingParts.values()) {
    const geo = mergeGeometries(parts)!;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `cast-${a.id}-${anchor}-${group}`;
    mesh.userData.sway = {
      group, up: new THREE.Vector3(0, 1, 0), top: bb.max.y, bottom: bb.min.y, power: 1.35, amp: 1,
      axis: new THREE.Vector3(0, 0, 0),
    };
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

/**
 * PLAYER DETAIL, built in a player rig's own skin geometry space (so it sits
 * exactly on the face and follows the head bone):
 *  - rebuildNose (men's rig): its nose is a 4-sided pyramid of ~6 vertices,
 *    too few to reshape. On this body's own copy (template untouched) it is
 *    pressed into the face and a smooth sculpted nose is merged in.
 *  - faceDetail (both rigs): lips with a cupid's bow, a mouth line, corners
 *    and (with a rebuilt nose) nostrils, as a separate skinned geometry whose
 *    vertex colours multiply the skin tone.
 * headFrac limits the measurements to the top of a whole-body skin mesh.
 */
export function sculptFace(src: THREE.BufferGeometry, up: THREE.Vector3, opts: { rebuildNose?: boolean; headFrac?: number; mouthDrop?: number; mouthWidth?: number; lipFull?: number; rosy?: boolean } = {}): { geometry: THREE.BufferGeometry | null; faceDetail: THREE.BufferGeometry | null } {
  const none = { geometry: null, faceDetail: null };
  if (!src.index) return none;
  // Work in plain float positions/normals (the cast GLBs are quantized).
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute;
    if (name === 'position' || name === 'normal') {
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j);
      geo.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    } else if (name === 'skinIndex' || name === 'skinWeight') geo.setAttribute(name, a.clone());
  }
  geo.setIndex(src.index.clone());
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const hIdx = up.x !== 0 ? 0 : up.y !== 0 ? 1 : 2;
  const dIdx = hIdx === 2 ? 1 : 2;
  const v = new THREE.Vector3();
  let maxH = -Infinity, minHAll = Infinity;
  for (let i = 0; i < pos.count; i++) { const h = pos.getComponent(i, hIdx); maxH = Math.max(maxH, h); minHAll = Math.min(minHAll, h); }
  const cropMin = opts.headFrac ? maxH - (maxH - minHAll) * opts.headFrac : -Infinity;
  const bb = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) if (pos.getComponent(i, hIdx) >= cropMin) bb.expandByPoint(v.fromBufferAttribute(pos, i));
  let W = bb.max.x - bb.min.x;
  const front = bb.min.getComponent(dIdx), depth = bb.max.getComponent(dIdx) - front;
  let tipH = 0, tipD = Infinity, tipI = -1;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.getComponent(hIdx) >= cropMin && Math.abs(v.x) < W * 0.04 && v.getComponent(dIdx) < tipD) { tipD = v.getComponent(dIdx); tipH = v.getComponent(hIdx); tipI = i; }
  }
  if (tipI < 0) return none;
  // Whole-body mesh: too few vertices to measure the face width at nose
  // height, so scale from nose-tip-to-forehead height (W is ~1.1x that on
  // the men's head-only mesh).
  if (opts.headFrac) W = (maxH - tipH) * 1.12;
  const P = front + depth * 0.075; // the face plane just behind the nose
  const pr = P - tipD;             // how far the nose stands out
  const base = tipH - W * 0.045;   // underside of the nose
  const skinTo = (g: THREE.BufferGeometry) => {
    // Skin every added vertex to the same bones as the nose tip.
    for (const name of ['skinIndex', 'skinWeight'] as const) {
      const sa = geo.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!sa) continue;
      const Ctor = sa.array.constructor as new (n: number) => THREE.TypedArray;
      const n = g.getAttribute('position').count;
      const arr = new Ctor(n * sa.itemSize);
      for (let i = 0; i < n; i++) for (let j = 0; j < sa.itemSize; j++) arr[i * sa.itemSize + j] = sa.array[tipI * sa.itemSize + j];
      g.setAttribute(name, new THREE.BufferAttribute(arr, sa.itemSize, sa.normalized));
    }
  };

  let geometry: THREE.BufferGeometry | null = null;
  if (opts.rebuildNose) {
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const h = v.getComponent(hIdx) - tipH;
      if (Math.abs(v.x) < W * 0.07 && h > -W * 0.04 && h < W * 0.4 && v.getComponent(dIdx) < P) { v.setComponent(dIdx, P); pos.setXYZ(i, v.x, v.y, v.z); }
    }
    // One continuous nose: a sphere remapped by height t (0 base .. 1 top
    // between the eyes): a straight, slowly rising bridge, a rounded tip
    // near the bottom, and alae flaring the base sideways.
    const nose = new THREE.SphereGeometry(1, 22, 18);
    nose.deleteAttribute('uv');
    const np = nose.getAttribute('position') as THREE.BufferAttribute;
    const L = W * 0.37;
    const tipT = (tipH - base) / L;
    const ridge = (t: number) => t >= tipT
      ? pr * (0.28 + 0.72 * Math.pow(1 - (t - tipT) / (1 - tipT), 1.15))
      : pr * (1 - Math.pow((tipT - t) / tipT, 2) * 0.55);
    const halfW = (t: number) => W * (0.04 + 0.016 * (1 - t) + 0.042 * Math.exp(-Math.pow((t - 0.06) / 0.09, 2)));
    for (let i = 0; i < np.count; i++) {
      const ux = np.getX(i), uh = np.getY(i), uf = np.getZ(i); // sphere: y = height, z = forward
      const t = (uh + 1) / 2;
      const fwd = Math.max(uf, 0), back = Math.max(-uf, 0);
      v.set(ux * halfW(t) * (1 - 0.3 * fwd), 0, 0);
      v.setComponent(hIdx, base + t * L);
      v.setComponent(dIdx, P + pr * 0.12 * back - ridge(t) * Math.pow(fwd, 0.85));
      np.setXYZ(i, v.x, v.y, v.z);
    }
    nose.computeVertexNormals();
    skinTo(nose);
    geo.computeVertexNormals();
    geometry = mergeGeometries([geo, nose]) ?? geo;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  // Lips / mouth (and nostrils with the rebuilt nose).
  const mouthH = tipH - W * (opts.mouthDrop ?? 0.17);
  const mw = opts.mouthWidth ?? 1; // matches a rig's own mouth corners
  const lf = opts.lipFull ?? 1;
  let mouthD = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.getComponent(hIdx) >= cropMin && Math.abs(v.x) < W * 0.14 && Math.abs(v.getComponent(hIdx) - mouthH) < W * 0.12) mouthD = Math.min(mouthD, v.getComponent(dIdx));
  }
  if (!isFinite(mouthD)) return { geometry, faceDetail: null };
  const pieces: THREE.BufferGeometry[] = [];
  const piece = (cx: number, cd: number, ch: number, rx: number, rd: number, rh: number, tint: [number, number, number], bow = 0) => {
    const g = new THREE.SphereGeometry(1, 20, 10);
    g.deleteAttribute('uv');
    const gp = g.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(gp.count * 3);
    for (let i = 0; i < gp.count; i++) {
      const ux = gp.getX(i), uh = gp.getY(i), uf = gp.getZ(i);
      const hh = ch + uh * rh + bow * rh * (Math.abs(ux) < 0.25 ? -0.5 * (1 - Math.abs(ux) / 0.25) : 0) * Math.max(uh, 0);
      v.set(cx + ux * rx, 0, 0); v.setComponent(hIdx, hh); v.setComponent(dIdx, cd - uf * rd);
      gp.setXYZ(i, v.x, v.y, v.z);
      col.set(tint, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    pieces.push(g);
  };
  piece(0, mouthD + W * 0.01, mouthH + W * 0.016 * lf, W * 0.1 * mw, W * 0.018 * lf, W * 0.017 * lf, opts.rosy ? [0.95, 0.5, 0.5] : [0.86, 0.56, 0.52], 1); // upper lip (cupid's bow)
  piece(0, mouthD + W * 0.012, mouthH - W * 0.02 * lf, W * 0.085 * mw, W * 0.022 * lf, W * 0.021 * lf, opts.rosy ? [1.0, 0.56, 0.55] : [0.92, 0.62, 0.57]);  // fuller lower lip
  piece(0, mouthD + W * 0.002, mouthH, W * 0.096 * mw, W * 0.016, W * 0.004, [0.2, 0.11, 0.1]);               // mouth line
  for (const sx of [-1, 1]) {
    piece(sx * W * 0.098 * mw, mouthD + W * 0.012, mouthH + W * 0.002, W * 0.01, W * 0.012, W * 0.01, [0.5, 0.32, 0.28]); // mouth corners
    if (opts.rebuildNose) piece(sx * W * 0.036, P - pr * 0.32, base + W * 0.02, W * 0.016, W * 0.02, W * 0.007, [0.25, 0.15, 0.13]); // nostrils
  }
  const faceDetail = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  if (faceDetail) { skinTo(faceDetail); faceDetail.computeBoundingSphere(); }
  if (!geometry) geo.dispose();
  return { geometry, faceDetail };
}

/**
 * PLAYER CLOTH/HAIR PHYSICS (v2). Each cloth group (hair, hem, drape,
 * cord) has its own damped spring driven by its own anchor bone (head,
 * hips, chest), so the walk/run cycle's bounce and hip sway, starts, stops
 * and turns all move it (see stepPhysics in createCharacterBody). This
 * patch applies the result in the vertex shader, before skinning:
 *  - uPSway: a trailing offset (geometry space);
 *  - uPTwist: a lag angle about the vertical axis through uPAxis (cloth
 *    twirls behind the body when it turns);
 *  - uPFlare: outward flare while spinning;
 * all weighted by how far a vertex hangs below the attachment line
 * (uPTop .. uPBot), plus a light flutter.
 */
export interface ClothPhysicsShared {
  sway: { value: THREE.Vector3 };
  twist: { value: number };
  flare: { value: number };
  time: { value: number };
}
export interface ClothPhysicsShape { up: THREE.Vector3; top: number; bottom: number; power: number; amp: number; axis?: THREE.Vector3 }
export function patchClothPhysics(mat: THREE.MeshStandardMaterial, shared: ClothPhysicsShared, o: ClothPhysicsShape): void {
  if (mat.userData.clothPhysics) return;
  mat.userData.clothPhysics = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uPSway = shared.sway;
    shader.uniforms.uPTwist = shared.twist;
    shader.uniforms.uPFlare = shared.flare;
    shader.uniforms.uPTime = shared.time;
    shader.uniforms.uPUp = { value: o.up };
    shader.uniforms.uPAxis = { value: o.axis ?? new THREE.Vector3() };
    shader.uniforms.uPTop = { value: o.top };
    shader.uniforms.uPBot = { value: o.bottom };
    shader.uniforms.uPPow = { value: o.power };
    shader.uniforms.uPAmp = { value: o.amp };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPSway; uniform float uPTwist; uniform float uPFlare; uniform float uPTime; uniform vec3 uPUp; uniform vec3 uPAxis; uniform float uPTop; uniform float uPBot; uniform float uPPow; uniform float uPAmp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float hh = dot(position, uPUp);
          float span = max(uPTop - uPBot, 1e-6);
          float w = pow(clamp((uPTop - hh) / span, 0.0, 1.0), uPPow) * uPAmp;
          // Twist + flare about the vertical axis.
          vec3 rel = transformed - uPAxis;
          vec3 along = dot(rel, uPUp) * uPUp;
          vec3 hor = rel - along;
          float ang = uPTwist * w;
          hor = (hor * cos(ang) + cross(uPUp, hor) * sin(ang)) * (1.0 + uPFlare * w);
          transformed = uPAxis + along + hor;
          // Trailing sway + flutter.
          float s = length(uPSway);
          vec3 side = normalize(cross(uPUp, uPSway + vec3(1e-7)));
          float ph = uPTime * 2.4 + hh / span * 5.0 + position.x / span * 7.0;
          vec3 flutter = side * sin(ph) * s * 0.16 + uPSway * sin(ph * 1.7) * 0.07;
          transformed += (uPSway + flutter) * w;
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-phys2`;
}

/**
 * PLAYER EYES (men's rig): its eyes are flat square plates. Replace this
 * body's copy with two eyeballs sized to the plates, set back so their
 * fronts sit where the plates were, skinned like the plates. The painted
 * iris/lid shader works unchanged (it projects onto the face plane).
 */
export function buildEyeballs(src: THREE.BufferGeometry, up: THREE.Vector3): { geometry: THREE.BufferGeometry; layout: EyeLayout } | null {
  const hIdx = up.x !== 0 ? 0 : up.y !== 0 ? 1 : 2;
  const dIdx = hIdx === 2 ? 1 : 2;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const si = src.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const sw = src.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 6) return null;
  let midX = 0;
  for (let i = 0; i < pos.count; i++) midX += pos.getX(i);
  midX /= pos.count;
  const box = [new THREE.Box3(), new THREE.Box3()];
  const anyI = [-1, -1];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const s = v.x < midX ? 0 : 1; box[s]!.expandByPoint(v); anyI[s] = i; }
  if (box[0]!.isEmpty() || box[1]!.isEmpty()) return null;
  const parts: THREE.BufferGeometry[] = [];
  const centres: THREE.Vector3[] = [];
  let half = 0;
  for (const s of [0, 1]) {
    const b = box[s]!;
    const sz = b.getSize(new THREE.Vector3());
    const r = Math.max(sz.x, sz.getComponent(hIdx)) * 0.5 * 1.02;
    half = Math.max(half, r);
    const c = b.getCenter(new THREE.Vector3());
    c.setComponent(dIdx, b.min.getComponent(dIdx) + r * 0.92); // front of the ball = front of the plate
    centres.push(c);
    const g = new THREE.SphereGeometry(r, 20, 14);
    g.deleteAttribute('uv');
    g.translate(c.x, c.y, c.z);
    const n = g.getAttribute('position').count;
    const ii = anyI[s]!;
    const idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) for (let j = 0; j < 4; j++) {
      idx[k * 4 + j] = si ? si.getComponent(ii, j) : 0;
      wt[k * 4 + j] = sw ? sw.getComponent(ii, j) : j === 0 ? 1 : 0;
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4));
    parts.push(g);
  }
  const geometry = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!geometry) return null;
  geometry.computeBoundingSphere();
  return { geometry, layout: { left: centres[0]!, right: centres[1]!, half: new THREE.Vector2(half, half), up: up.clone() } };
}

/**
 * PLAYER HEAD SMOOTHING: one Loop subdivision step of a skinned, indexed
 * geometry (this body's copy). Triangles split in four; vertices inside the
 * region (above `fromH` on the up axis) move to the Loop limit-ish positions,
 * so cheeks, jaw and nose round off instead of showing flat facets. Open
 * edges (eye sockets, neck) stay put so the separate eye/hair meshes still fit.
 */
export function loopSmooth(src: THREE.BufferGeometry, up: THREE.Vector3, fromH = -Infinity, phong = true): THREE.BufferGeometry | null {
  const index = src.index;
  if (!index) return null;
  const hIdx = up.x !== 0 ? 0 : up.y !== 0 ? 1 : 2;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const si = src.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const sw = src.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  let nrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!nrm) { const tmp = src.clone(); tmp.computeVertexNormals(); nrm = tmp.getAttribute('normal') as THREE.BufferAttribute; }
  const nV = pos.count;
  const P = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) { P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i); }
  const tris = Array.from(index.array as ArrayLike<number>);
  const nT = tris.length / 3;
  // Edges: key -> { opposite vertices, new index }.
  const edges = new Map<number, { a: number; b: number; opp: number[]; id: number }>();
  const key = (a: number, b: number) => (a < b ? a * nV + b : b * nV + a);
  const nbrs: Set<number>[] = Array.from({ length: nV }, () => new Set<number>());
  for (let t = 0; t < nT; t++) {
    const tri = [tris[t * 3]!, tris[t * 3 + 1]!, tris[t * 3 + 2]!];
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!, b = tri[(e + 1) % 3]!, c = tri[(e + 2) % 3]!;
      nbrs[a]!.add(b); nbrs[b]!.add(a);
      const k = key(a, b);
      const ed = edges.get(k);
      if (ed) ed.opp.push(c);
      else edges.set(k, { a, b, opp: [c], id: -1 });
    }
  }
  const boundary = new Uint8Array(nV);
  for (const ed of edges.values()) if (ed.opp.length !== 2) { boundary[ed.a] = 1; boundary[ed.b] = 1; }
  const inRegion = (i: number) => P[i * 3 + hIdx]! >= fromH;
  const outP: number[] = [];
  const outI: number[] = [], outW: number[] = [];
  const pushSkin = (pairs: [number, number][]) => {
    // Merge bone weights, keep the strongest four, renormalise.
    const acc = new Map<number, number>();
    for (const [vi, f] of pairs) for (let j = 0; j < 4; j++) {
      const w = (sw ? sw.getComponent(vi, j) : j === 0 ? 1 : 0) * f;
      if (w <= 0) continue;
      const b = si ? si.getComponent(vi, j) : 0;
      acc.set(b, (acc.get(b) ?? 0) + w);
    }
    const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let j = 0; j < 4; j++) { outI.push(top[j]?.[0] ?? 0); outW.push((top[j]?.[1] ?? 0) / sum); }
  };
  // Old vertices.
  for (let i = 0; i < nV; i++) {
    let x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!;
    const nb = nbrs[i]!;
    if (!boundary[i] && inRegion(i) && nb.size >= 3) {
      const n = nb.size, beta = n > 3 ? 3 / (8 * n) : 3 / 16;
      let sx = 0, sy = 0, sz = 0;
      for (const j of nb) { sx += P[j * 3]!; sy += P[j * 3 + 1]!; sz += P[j * 3 + 2]!; }
      x = x * (1 - n * beta) + sx * beta; y = y * (1 - n * beta) + sy * beta; z = z * (1 - n * beta) + sz * beta;
    }
    outP.push(x, y, z);
    pushSkin([[i, 1]]);
  }
  // Edge vertices.
  let next = nV;
  for (const ed of edges.values()) {
    const { a, b, opp } = ed;
    let wA = 0.5, wB = 0.5, wC = 0, wD = 0;
    if (opp.length === 2 && inRegion(a) && inRegion(b)) { wA = wB = 3 / 8; wC = wD = 1 / 8; }
    const c = opp[0]!, d = opp[1] ?? opp[0]!;
    if (wC === 0 && opp.length === 2 && phong) {
      // Outside the Loop region: Phong tessellation. The new point is the
      // edge midpoint pulled toward both end vertices' tangent planes, so
      // silhouettes round off while the original vertices (and therefore
      // the fit of clothes over the body) stay exactly where they were.
      const m = [0, 1, 2].map((k) => (P[a * 3 + k]! + P[b * 3 + k]!) / 2);
      const proj = (vi: number) => {
        const n = [nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)];
        const dd = (m[0]! - P[vi * 3]!) * n[0]! + (m[1]! - P[vi * 3 + 1]!) * n[1]! + (m[2]! - P[vi * 3 + 2]!) * n[2]!;
        return [m[0]! - dd * n[0]!, m[1]! - dd * n[1]!, m[2]! - dd * n[2]!];
      };
      const pa = proj(a), pb = proj(b), al = 0.7;
      for (let k = 0; k < 3; k++) outP.push(m[k]! * (1 - al) + (pa[k]! + pb[k]!) * 0.5 * al);
    } else {
      for (let k = 0; k < 3; k++) outP.push(P[a * 3 + k]! * wA + P[b * 3 + k]! * wB + P[c * 3 + k]! * wC + P[d * 3 + k]! * wD);
    }
    pushSkin([[a, 0.5], [b, 0.5]]);
    ed.id = next++;
  }
  const outIdx: number[] = [];
  for (let t = 0; t < nT; t++) {
    const a = tris[t * 3]!, b = tris[t * 3 + 1]!, c = tris[t * 3 + 2]!;
    const ab = edges.get(key(a, b))!.id, bc = edges.get(key(b, c))!.id, ca = edges.get(key(c, a))!.id;
    outIdx.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(outI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outW, 4));
  g.setIndex(outIdx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * PLAYER KURTA (women's rig). The rig wears a fitted tee that stops at the
 * hips; accessory skirts hung from the hips bone read as "tee + bucket
 * skirt". Instead the kurta is grown in the rig's own geometry space and
 * skinned to its own bones, so it sits on the body and moves with it:
 *  - tunic: continues the shirt from the hips to just below the knee,
 *    flaring, with soft folds and side slits; the hem half-follows the legs;
 *  - elbow sleeves extending the tee sleeves;
 *  - dupatta draped across the chest, over both shoulders, ends down the back;
 *  - churidar gathers at the ankles.
 * Embroidery (hem border, slit piping, butti, neckline yoke, placket) is
 * painted by shaders, not geometry. Colours share the tinted top/bottom
 * Color objects, so the wardrobe recolours it live.
 */
type Xdh = [number, number, number];
class SkinBuilder {
  pos: number[] = []; uv: number[] = []; si: number[] = []; sw: number[] = []; idx: number[] = [];
  vert(p: THREE.Vector3, u: number, v: number, bones: number[], weights: number[]): number {
    this.pos.push(p.x, p.y, p.z); this.uv.push(u, v);
    for (let j = 0; j < 4; j++) { this.si.push(bones[j] ?? 0); this.sw.push(weights[j] ?? 0); }
    return this.pos.length / 3 - 1;
  }
  grid(rows: number, cols: number, first: number) {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = first + r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      this.idx.push(a, d, b, b, d, e);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Embroidered cloth: butti dots, a bordered hem and gold slit piping (uv space). */
function patchKurtaCloth(mat: THREE.MeshStandardMaterial, o: { border: number; slitT: number; gap: number; density: [number, number]; accent: THREE.Color }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKGold = { value: new THREE.Color('#d6a83a') };
    shader.uniforms.uKAccent = { value: o.accent };
    shader.uniforms.uKBorder = { value: o.border };
    shader.uniforms.uKSlit = { value: o.slitT };
    shader.uniforms.uKGap = { value: o.gap };
    shader.uniforms.uKDensity = { value: new THREE.Vector2(...o.density) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vKUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vKUv; uniform vec3 uKGold; uniform vec3 uKAccent; uniform float uKBorder; uniform float uKSlit; uniform float uKGap; uniform vec2 uKDensity;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 uv = vKUv;
          vec3 col = diffuseColor.rgb;
          // Woven texture: fine warp/weft modulation.
          col *= 0.96 + 0.04 * sin(uv.x * 900.0) * sin(uv.y * 520.0);
          // Butti: small staggered gold motifs, faded out at a distance.
          vec2 g = uv * uKDensity; g.x += 0.5 * mod(floor(g.y), 2.0);
          vec2 c = fract(g) - 0.5;
          float fw = fwidth(g.x) + fwidth(g.y);
          float motif = 1.0 - smoothstep(0.08, 0.13, abs(c.x) * 1.2 + abs(c.y));
          motif *= (1.0 - smoothstep(0.25, 0.6, fw)) * (1.0 - step(uKBorder - 0.02, uv.y));
          col = mix(col, uKGold, motif * 0.7);
          // Hem border: gold line, contrast band with a gold diamond chain, gold edge.
          float t = (uv.y - uKBorder) / (1.0 - uKBorder);
          if (t > 0.0) {
            float aa = fwidth(t) * 1.5;
            float band = smoothstep(0.16 - aa, 0.16 + aa, t);
            col = mix(col, uKAccent, band);
            float line1 = 1.0 - smoothstep(0.04, 0.04 + aa, abs(t - 0.08));
            float line2 = smoothstep(0.93 - aa, 0.93 + aa, t);
            vec2 m = vec2((fract(uv.x * uKDensity.x * 1.5) - 0.5) * 2.0, (t - 0.55) / 0.3);
            float diamond = 1.0 - smoothstep(0.62, 0.7, abs(m.x) + abs(m.y));
            float inner = 1.0 - smoothstep(0.18, 0.26, abs(m.x) + abs(m.y));
            col = mix(col, uKGold, max(max(line1, line2), diamond * band));
            col = mix(col, uKAccent * 1.3, inner * band);
          }
          // Gold piping along the side slits.
          if (uv.y > uKSlit) {
            float du = min(abs(fract(uv.x) - 0.25), abs(fract(uv.x) - 0.75));
            float gap = uKGap * pow((uv.y - uKSlit) / (1.0 - uKSlit), 0.7);
            col = mix(col, uKGold, 1.0 - smoothstep(0.006, 0.009, du - gap));
          }
          diffuseColor.rgb = col;
        }`);
  };
  mat.customProgramCacheKey = () => `kurta-cloth-${o.border}-${o.slitT}`;
}

/** Bodice embroidery on the rig's own shirt (geometry space): neckline yoke, placket, butti. */
function patchKurtaBodice(mat: THREE.MeshStandardMaterial, o: { hAxis: THREE.Vector3; dAxis: THREE.Vector3; neck: THREE.Vector3; centre: number; cell: number; accent: THREE.Color }): void {
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uBGold = { value: new THREE.Color('#d6a83a') };
    shader.uniforms.uBAccent = { value: o.accent };
    shader.uniforms.uBH = { value: o.hAxis };
    shader.uniforms.uBD = { value: o.dAxis };
    shader.uniforms.uBNeck = { value: o.neck }; // (half width, top h, front-low h)
    shader.uniforms.uBCell = { value: o.cell };
    shader.uniforms.uBC = { value: o.centre };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBPos; uniform vec3 uBGold; uniform vec3 uBAccent; uniform vec3 uBH; uniform vec3 uBD; uniform vec3 uBNeck; uniform float uBCell; uniform float uBC;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float x = vBPos.x, h = dot(vBPos, uBH), d = dot(vBPos, uBD) - uBC;
          vec3 col = diffuseColor.rgb;
          col *= 0.96 + 0.04 * sin(x / uBCell * 40.0) * sin(h / uBCell * 24.0);
          vec2 g = vec2(x, h) / uBCell; g.x += 0.5 * mod(floor(g.y), 2.0);
          vec2 c = fract(g) - 0.5;
          float fw = fwidth(g.x) + fwidth(g.y);
          float motif = (1.0 - smoothstep(0.08, 0.13, abs(c.x) * 1.2 + abs(c.y))) * (1.0 - smoothstep(0.25, 0.6, fw));
          col = mix(col, uBGold, motif * 0.7);
          if (d < 0.0) {
            // Neckline yoke: bands following the neck opening, front only.
            float nd = max(uBNeck.y - uBNeck.z, 1e-6);
            float e = length(vec2(x / uBNeck.x, (h - uBNeck.y) / nd));
            float aa = fwidth(e) * 1.5;
            float yoke = smoothstep(1.0, 1.0 + aa, e) * (1.0 - smoothstep(1.5, 1.5 + aa, e));
            col = mix(col, uBAccent, yoke);
            float ang = atan(x, uBNeck.y - h);
            vec2 m = vec2((fract(ang * 4.5) - 0.5) * 2.0, (e - 1.25) / 0.14);
            float diamond = 1.0 - smoothstep(0.55, 0.7, abs(m.x) + abs(m.y));
            float lines = (1.0 - smoothstep(0.03, 0.03 + aa, abs(e - 1.04))) + (1.0 - smoothstep(0.03, 0.03 + aa, abs(e - 1.46)));
            col = mix(col, uBGold, clamp(lines + diamond * yoke, 0.0, 1.0));
            // Placket down the front from the yoke, with tiny gold buttons.
            float ph = uBNeck.z - h;
            if (ph > 0.0 && ph < nd * 1.9) {
              float px = abs(x) / uBNeck.x;
              float aaP = fwidth(px) * 1.5;
              col = mix(col, uBAccent, 1.0 - smoothstep(0.08, 0.08 + aaP, px));
              col = mix(col, uBGold, 1.0 - smoothstep(0.012, 0.012 + aaP, abs(px - 0.08)));
              float by = fract(ph / (nd * 0.45));
              col = mix(col, uBGold, 1.0 - smoothstep(0.03, 0.045, length(vec2(px, (by - 0.5) * nd * 0.45 / uBNeck.x))));
            }
          }
          diffuseColor.rgb = col;
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}-kurta-bodice`;
}

export function buildRigKurta(
  shirt: THREE.SkinnedMesh,
  pants: THREE.SkinnedMesh | null,
  up: THREE.Vector3,
  colours: { top: THREE.Color; bottom: THREE.Color; dupatta: string },
): THREE.SkinnedMesh[] {
  const hIdx = up.x !== 0 ? 0 : up.y !== 0 ? 1 : 2;
  const dIdx = hIdx === 2 ? 1 : 2;
  const toV = (x: number, d: number, h: number) => { const v = new THREE.Vector3(x, 0, 0); v.setComponent(dIdx, d); v.setComponent(hIdx, h); return v; };
  const read = (g: THREE.BufferGeometry): Xdh[] => {
    const p = g.getAttribute('position') as THREE.BufferAttribute, out: Xdh[] = [];
    for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getComponent(i, dIdx), p.getComponent(i, hIdx)]);
    return out;
  };
  const S = read(shirt.geometry);
  const Pn = pants ? read(pants.geometry) : [];
  if (S.length === 0) return [];
  const bones = shirt.skeleton.bones;
  const norm = (n: string) => n.replace(/[^a-z]/gi, '').toLowerCase();
  const bone = (n: string) => bones.findIndex((b) => norm(b.name) === n);
  const bonePos = (i: number) => {
    const m = new THREE.Matrix4().copy(shirt.skeleton.boneInverses[i]).invert();
    const v = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(shirt.bindMatrixInverse);
    return { x: v.x, d: v.getComponent(dIdx), h: v.getComponent(hIdx) };
  };
  const hips = bone('hips');
  const legL = bone('upperlegl'), legR = bone('upperlegr');
  const shinL = bone('lowerlegl'), shinR = bone('lowerlegr');
  const armL = bone('upperarml'), armR = bone('upperarmr');
  const foreL = bone('lowerarml'), foreR = bone('lowerarmr');
  if (hips < 0 || legL < 0 || legR < 0) return [];
  const legLx = bonePos(legL).x;
  const legFor = (x: number) => (Math.sign(x) === Math.sign(legLx) ? legL : legR);

  const range = (pts: Xdh[], f: (p: Xdh) => boolean) => {
    let x0 = Infinity, x1 = -Infinity, d0 = Infinity, d1 = -Infinity, n = 0;
    for (const p of pts) if (f(p)) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); d0 = Math.min(d0, p[1]); d1 = Math.max(d1, p[1]); n++; }
    return { x0, x1, d0, d1, n };
  };
  let hMin = Infinity, hMax = -Infinity, xAbs = 0;
  for (const p of S) { hMin = Math.min(hMin, p[2]); hMax = Math.max(hMax, p[2]); xAbs = Math.max(xAbs, Math.abs(p[0])); }
  const span = hMax - hMin;
  const tol = span * 0.04;

  // ---- Tunic profile.
  const topH = hMin + span * 0.09;
  // The low-poly shirt has few vertices per height: measure the hip over
  // the bottom band of the bodice instead of one slice.
  const sTop = range(S, (p) => p[2] < hMin + span * 0.16 && Math.abs(p[0]) < xAbs * 0.75);
  // The tunic opening encloses both the bodice hem and the churidar hips.
  const pHip = Pn.length ? range(Pn, (p) => p[2] > hMin - span * 0.12) : sTop;
  const ux0 = Math.min(sTop.x0, pHip.x0), ux1 = Math.max(sTop.x1, pHip.x1);
  const ud0 = Math.min(sTop.d0, pHip.d0), ud1 = Math.max(sTop.d1, pHip.d1);
  const rx0 = ((ux1 - ux0) / 2) * 1.03, rd0 = ((ud1 - ud0) / 2) * 1.05, cd0 = (ud0 + ud1) / 2;
  // ...but where it starts, inside the bodice, it is the bodice's own size,
  // widening just below the shirt hem (no step at the waist).
  const rxS = ((sTop.x1 - sTop.x0) / 2) * 0.95, rdS = ((sTop.d1 - sTop.d0) / 2) * 0.95, cdS = (sTop.d0 + sTop.d1) / 2;
  let legBottom = hMin - span * 1.5;
  if (Pn.length) legBottom = Math.min(...Pn.map((p) => p[2]));
  const hemH = hMin - (hMin - legBottom) * 0.56;
  const kneeH = hMin - (hMin - legBottom) * 0.5;
  const legs = Pn.length ? range(Pn, (p) => Math.abs(p[2] - kneeH) < tol * 1.5) : { x0: -rx0, x1: rx0, d0: cd0 - rd0, d1: cd0 + rd0, n: 0 };
  const rxH = Math.max(rx0 * 1.34, ((legs.x1 - legs.x0) / 2) * 1.2);
  const rdH = Math.max(rd0 * 1.3, ((legs.d1 - legs.d0) / 2) * 1.35);
  const cdH = (cd0 + (legs.d0 + legs.d1) / 2) / 2;
  const slitT = 0.4, gapMax = 0.028;
  const tunicAt = (t: number, u: number) => {
    const e = Math.pow(t, 1.15);
    const th = u * Math.PI * 2;
    const fold = 1 + t * (0.045 * Math.sin(th * 7 + 0.6) + 0.022 * Math.sin(th * 13 + 1.7));
    const tHem = (topH - hMin) / (topH - hemH);
    const w = THREE.MathUtils.smoothstep(t, 0, tHem * 1.7);
    const bx = rxS + (rx0 - rxS) * w, bd = rdS + (rd0 - rdS) * w, bc = cdS + (cd0 - cdS) * w;
    const rx = (bx + (rxH - rx0) * e) * fold, rd = (bd + (rdH - rd0) * e) * fold;
    const cd = bc + (cdH - cd0) * e;
    return { x: Math.sin(th) * rx, d: cd - Math.cos(th) * rd, h: topH + (hemH - topH) * t, rx };
  };
  const tb = new SkinBuilder();
  const tunicVert = (t: number, u: number) => {
    const p = tunicAt(t, u);
    const wl = Math.pow(Math.min(1, Math.abs(p.x) / Math.max(p.rx, 1e-6)), 0.8) * 0.55 * THREE.MathUtils.smoothstep(t, 0.1, 1);
    return tb.vert(toV(p.x, p.d, p.h), u, t, [hips, legFor(p.x)], [1 - wl, wl]);
  };
  const N = 48, rowsTop = 12, rowsLow = 14;
  // Upper tube (seam at the back centre).
  let first = tb.pos.length / 3;
  for (let r = 0; r <= rowsTop; r++) for (let c = 0; c <= N; c++) tunicVert((r / rowsTop) * slitT, 0.5 + c / N);
  tb.grid(rowsTop, N, first);
  // Lower front and back panels, parted by the side slits.
  for (const [u0, u1] of [[-0.25, 0.25], [0.25, 0.75]] as const) {
    first = tb.pos.length / 3;
    const cols = N / 2;
    for (let r = 0; r <= rowsLow; r++) {
      const t = slitT + (1 - slitT) * (r / rowsLow);
      const gap = gapMax * Math.pow((t - slitT) / (1 - slitT), 0.7);
      for (let c = 0; c <= cols; c++) tunicVert(t, u0 + gap + (u1 - u0 - 2 * gap) * (c / cols));
    }
    tb.grid(rowsLow, cols, first);
  }

  // ---- Elbow sleeves extending the tee sleeves (bind pose is a T-pose).
  const sb = new SkinBuilder();
  for (const [arm, fore] of [[armL, foreL], [armR, foreR]] as const) {
    if (arm < 0 || fore < 0) continue;
    const sx = Math.sign(bonePos(fore).x) || 1;
    const endPts = S.filter((p) => p[0] * sx > xAbs - span * 0.035);
    if (endPts.length < 3) continue;
    let cd = 0, ch = 0;
    for (const p of endPts) { cd += p[1]; ch += p[2]; }
    cd /= endPts.length; ch /= endPts.length;
    let mean = 0, max = 0;
    for (const p of endPts) { const r = Math.hypot(p[1] - cd, p[2] - ch); mean += r; max = Math.max(max, r); }
    const rad = ((mean / endPts.length + max) / 2) * 1.04; // the tee cuff is not round
    const elbow = bonePos(fore);
    const x0 = sx * (xAbs - span * 0.03), x1 = x0 + (elbow.x - x0) * 0.92;
    const cols = 18, rows = 7;
    first = sb.pos.length / 3;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const cx = x0 + (x1 - x0) * t;
      const ccd = cd + (elbow.d - cd) * t * 0.85, cch = ch + (elbow.h - ch) * t * 0.85;
      const rr = rad * (1.0 - 0.1 * t); // tapers toward the elbow
      for (let c = 0; c <= cols; c++) {
        const a = (c / cols) * Math.PI * 2;
        sb.vert(toV(cx, ccd + Math.cos(a) * rr, cch + Math.sin(a) * rr), c / cols, t, [arm], [1]);
      }
    }
    sb.grid(rows, cols, first);
  }

  // ---- Dupatta: one cloth band, back-left end, over the left shoulder,
  // draped low across the chest, over the right shoulder, down the back.
  const frontD = (x: number, h: number) => {
    for (const k of [1, 2, 3]) {
      const r = range(S, (p) => Math.abs(p[0] - x) < span * 0.05 * k && Math.abs(p[2] - h) < span * 0.05 * k && p[1] < cd0);
      if (r.n) return r.d0;
    }
    return cd0 - rd0;
  };
  const backD = (x: number, h: number) => {
    if (h < hMin) { // below the bodice: the back of the tunic
      const t = (h - topH) / (hemH - topH);
      const p = tunicAt(Math.min(1, Math.max(0, t)), 0.5 - Math.asin(Math.min(1, Math.abs(x) / tunicAt(t, 0.25).rx)) / (Math.PI * 2));
      return p.d;
    }
    for (const k of [1, 2, 3]) {
      const r = range(S, (p) => Math.abs(p[0] - x) < span * 0.05 * k && Math.abs(p[2] - h) < span * 0.05 * k && p[1] > cd0);
      if (r.n) return r.d1;
    }
    return cd0 + rd0;
  };
  const topAt = (x: number) => {
    let best = -Infinity;
    for (const p of S) if (Math.abs(p[0] - x) < span * 0.04) best = Math.max(best, p[2]);
    return isFinite(best) ? best : hMax;
  };
  // Neck opening: the shirt's highest front-centre point sits at the
  // neckline; its half width is where the shoulder line starts.
  let neckLowH = -Infinity;
  for (const p of S) if (Math.abs(p[0]) < span * 0.02 && p[1] < cd0) neckLowH = Math.max(neckLowH, p[2]);
  let neckW = Infinity;
  for (const p of S) if (p[2] > hMax - span * 0.04) neckW = Math.min(neckW, Math.abs(p[0]));
  if (!isFinite(neckW) || neckW < span * 0.03) neckW = span * 0.11;
  const off = span * 0.016;
  const xs = neckW * 1.45;
  const highH = hMax - span * 0.14, chestH = hMax - span * 0.4;
  const endH = hemH + (hMin - hemH) * 0.12;
  const side = (s: number): Xdh[] => [
    [s * xs * 0.92, backD(s * xs * 0.92, endH) + off * 2.2, endH],
    [s * xs, backD(s * xs, hMin + span * 0.05) + off * 1.6, hMin + span * 0.05],
    [s * xs, backD(s * xs, highH) + off, highH],
    [s * xs, cd0 + rd0 * 0.15, topAt(s * xs) + off],
    [s * xs * 0.98, frontD(s * xs, highH) - off, highH],
    [s * xs * 0.62, frontD(s * xs * 0.62, (highH + chestH) / 2) - off, (highH + chestH) / 2],
  ];
  const ctrl = [...side(1), [0, frontD(0, chestH) - off, chestH] as Xdh, ...side(-1).reverse()];
  const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, d, h]) => new THREE.Vector3(x, d, h)), false, 'centripetal');
  const db = new SkinBuilder();
  const K = 150, halfW = span * 0.07;
  const sp = shirt.geometry.getAttribute('position') as THREE.BufferAttribute;
  const ssi = shirt.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
  const ssw = shirt.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
  const nearestSkin = (v: THREE.Vector3) => {
    let best = 0, bd = Infinity;
    const q = new THREE.Vector3();
    for (let i = 0; i < sp.count; i++) { const dd = q.fromBufferAttribute(sp, i).distanceToSquared(v); if (dd < bd) { bd = dd; best = i; } }
    return {
      b: [ssi.getX(best), ssi.getY(best), ssi.getZ(best), ssi.getW(best)],
      w: [ssw.getX(best), ssw.getY(best), ssw.getZ(best), ssw.getW(best)],
    };
  };
  first = 0;
  for (let i = 0; i <= K; i++) {
    const u = i / K;
    const c = curve.getPointAt(u); // (x, d, h)
    const tan = curve.getTangentAt(u);
    const cdh = c.z < hMin ? cdH : cd0;
    const n = new THREE.Vector3(0, c.y - cdh, Math.max(0, c.z - (hMax - span * 0.12)) * 1.6).normalize();
    const w = new THREE.Vector3().crossVectors(tan, n).normalize();
    // Narrower and gathered where it crosses the shoulders.
    const atShoulder = Math.max(0, 1 - Math.abs(c.z - (hMax - span * 0.02)) / (span * 0.12));
    const atFront = c.y < cd0 && c.z > hMin ? 1 : 0; // gathered narrow across the chest
    const hw = halfW * (1 - 0.35 * atShoulder) * (1 - 0.3 * atFront);
    for (let j = 0; j <= 2; j++) {
      const s = j - 1;
      const p = c.clone().addScaledVector(w, s * hw).addScaledVector(n, (1 - Math.abs(s)) * span * 0.006);
      const v = toV(p.x, p.y, p.z);
      const sk = nearestSkin(v);
      db.vert(v, u, j / 2, sk.b, sk.w);
    }
  }
  db.grid(K, 2, first);

  // ---- Churidar gathers: soft rolls of cloth round each ankle.
  const cb = new SkinBuilder();
  if (Pn.length) for (const shin of [shinL, shinR]) {
    if (shin < 0) continue;
    const sx = Math.sign(bonePos(shin).x) || 1;
    for (let ring = 0; ring < 4; ring++) {
      const h = legBottom + span * (0.04 + ring * 0.045);
      const r = range(Pn, (p) => p[0] * sx > 0 && Math.abs(p[2] - h) < span * 0.03);
      if (r.n < 3) continue;
      const cx = (r.x0 + r.x1) / 2, cd = (r.d0 + r.d1) / 2;
      const rx = ((r.x1 - r.x0) / 2) * 1.04, rd = ((r.d1 - r.d0) / 2) * 1.04, tube = span * 0.012;
      first = cb.pos.length / 3;
      const cols = 18, rows = 5;
      for (let a = 0; a <= rows; a++) for (let c = 0; c <= cols; c++) {
        const ph = (c / cols) * Math.PI * 2, ps = (a / rows) * Math.PI * 2;
        const wob = 1 + 0.06 * Math.sin(ph * 5 + ring * 1.3);
        cb.vert(toV(cx + Math.sin(ph) * (rx * wob + tube * Math.cos(ps)), cd - Math.cos(ph) * (rd * wob + tube * Math.cos(ps)), h + tube * Math.sin(ps)), c / cols, a / rows, [shin], [1]);
      }
      cb.grid(rows, cols, first);
    }
  }

  // ---- Materials and meshes.
  const hsl = { h: 0, s: 0, l: 0 };
  colours.top.getHSL(hsl);
  const accent = new THREE.Color(hsl.h > 0.25 && hsl.h < 0.62 ? '#7a1f2b' : '#0f5b4f');
  const cloth = (border: number, slit: number, gap: number, density: [number, number]) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, side: THREE.DoubleSide });
    m.color = colours.top; // shared: the wardrobe tint recolours it live
    patchKurtaCloth(m, { border, slitT: slit, gap, density, accent });
    return m;
  };
  const dupattaMat = new THREE.MeshStandardMaterial({ color: colours.dupatta, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
  dupattaMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDBorder = { value: colours.top };
    shader.uniforms.uDGold = { value: new THREE.Color('#d6a83a') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDUv; uniform vec3 uDBorder; uniform vec3 uDGold;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 uv = vDUv;
          vec3 col = diffuseColor.rgb * (0.95 + 0.05 * sin(uv.x * 1400.0 + uv.y * 30.0));
          float e = min(uv.y, 1.0 - uv.y);
          float aa = fwidth(e) * 1.5;
          col = mix(col, uDBorder, 1.0 - smoothstep(0.1, 0.1 + aa, e));            // coloured border
          col = mix(col, uDGold, 1.0 - smoothstep(0.012, 0.012 + aa, abs(e - 0.12))); // gold line
          float ends = min(uv.x, 1.0 - uv.x);
          float fringe = 1.0 - smoothstep(0.018, 0.022, ends);
          col = mix(col, mix(uDBorder, uDGold, step(0.5, fract(uv.y * 18.0))), fringe); // tasselled ends
          vec2 g = vec2(uv.x * 90.0, uv.y * 5.0); g.x += 0.5 * mod(floor(g.y), 2.0);
          float dotm = 1.0 - smoothstep(0.07, 0.11, length(fract(g) - 0.5));
          col = mix(col, uDGold, dotm * 0.6 * step(0.14, e));
          diffuseColor.rgb = col;
        }`);
  };
  dupattaMat.customProgramCacheKey = () => 'kurta-dupatta';
  const gatherMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 });
  gatherMat.color = colours.bottom;

  const out: THREE.SkinnedMesh[] = [];
  const mk = (b: SkinBuilder, mat: THREE.Material, name: string, sway?: { group: PhysGroup; top: number; bottom: number; power: number; amp: number; axis: THREE.Vector3 }) => {
    if (b.idx.length === 0) { mat.dispose(); return; }
    const m = new THREE.SkinnedMesh(b.geometry(), mat);
    m.name = name;
    if (sway) m.userData.sway = { ...sway, up: toV(0, 0, 1) };
    m.position.copy(shirt.position); m.quaternion.copy(shirt.quaternion); m.scale.copy(shirt.scale);
    m.bind(shirt.skeleton, shirt.bindMatrix);
    m.frustumCulled = false;
    m.castShadow = shirt.castShadow; m.receiveShadow = shirt.receiveShadow;
    out.push(m);
  };
  mk(tb, cloth(0.86, slitT, gapMax, [40, 15]), 'playerKurtaTunic', { group: 'hem', top: hMin, bottom: hemH, power: 1.5, amp: 1, axis: toV(0, cdH, 0) });
  mk(sb, cloth(0.78, 2, 0, [16, 4]), 'playerKurtaSleeves');
  mk(db, dupattaMat, 'playerDupatta', { group: 'drape', top: hMax - span * 0.1, bottom: endH, power: 1.2, amp: 1.25, axis: toV(0, cd0, 0) });
  mk(cb, gatherMat, 'playerChuridar');

  // Bodice embroidery on the rig's own shirt.
  const sm = shirt.material as THREE.MeshStandardMaterial;
  const hAxis = toV(0, 0, 1), dAxis = toV(0, 1, 0);
  patchKurtaBodice(sm, {
    hAxis, dAxis,
    neck: new THREE.Vector3(neckW, hMax, isFinite(neckLowH) ? neckLowH : hMax - span * 0.12),
    centre: cd0,
    cell: span * 0.075,
    accent,
  });
  return out;
}

/** Player hands scaled from the cast rigs' cartoon size toward real proportions. */
export const HAND_SCALE = 0.84;
/** Player upper-arm and forearm scale (the cast rigs' arms are short). */
export const ARM_SCALE: [number, number] = [1.13, 1.1];

/** Player cloth groups, each with its own spring (see stepPhysics). */
export type PhysGroup = 'hair' | 'hem' | 'drape' | 'cord';
interface PhysSpring {
  group: PhysGroup; bone: THREE.Bone | null; ready: boolean;
  lastBone: THREE.Vector3; lastBV: THREE.Vector3;
  off: THREE.Vector3; vel: THREE.Vector3;
  twistU: { value: number }; twistVel: number; flareU: { value: number };
}
function newSpring(group: PhysGroup, bone: THREE.Bone | null): PhysSpring {
  return { group, bone, ready: false, lastBone: new THREE.Vector3(), lastBV: new THREE.Vector3(), off: new THREE.Vector3(), vel: new THREE.Vector3(), twistU: { value: 0 }, twistVel: 0, flareU: { value: 0 } };
}
/** Spring tuning per group: k stiffness, damp, drag (per m/s), inertia
 *  (per m/s²), turn fling, vertical share, max offset (m), twist lag (s),
 *  flare (per rad/s), breeze (m). Heavier cloth = softer and slower. */
export const PHYS_CFG: Record<PhysGroup, { k: number; damp: number; drag: number; inertia: number; fling: number; vertical: number; clamp: number; twistLag: number; flare: number; breeze: number }> = {
  hem: { k: 55, damp: 6, drag: 0.026, inertia: 0.0055, fling: 0.02, vertical: 0.5, clamp: 0.15, twistLag: 0.11, flare: 0.045, breeze: 0.005 },
  drape: { k: 38, damp: 4.6, drag: 0.03, inertia: 0.0065, fling: 0.024, vertical: 0.6, clamp: 0.17, twistLag: 0.07, flare: 0.02, breeze: 0.007 },
  hair: { k: 85, damp: 7.5, drag: 0.016, inertia: 0.0042, fling: 0.012, vertical: 0.8, clamp: 0.08, twistLag: 0.05, flare: 0.012, breeze: 0.003 },
  cord: { k: 120, damp: 6.5, drag: 0.012, inertia: 0.0055, fling: 0.008, vertical: 0.3, clamp: 0.045, twistLag: 0, flare: 0, breeze: 0.002 },
};

export function createCharacterBody(model: CharacterModel, targetHeight: number, tint: ClothingTint = {}, archetype?: NepaliArchetype, seed = 0, hero = false): CharacterBody {
  const tpl = templates.get(model);
  if (!tpl) throw new Error(`character template not loaded: ${model}`);
  const rigKurta = hero && archetype?.accessory === 'kurta' && model === 'woman-casual';
  const root = new THREE.Group();
  const inner = skeletonClone(tpl.scene) as THREE.Group;
  inner.rotation.y = Math.PI;
  inner.scale.setScalar(targetHeight / tpl.height);
  // The farmer rig wears a brimmed hat (Head: Beige crown + Red band).
  // Topi/cap archetypes put their own headwear on top, so hide it there
  // instead of stacking a topi on a cowboy-style hat.
  if (archetype?.hair === 'covered') {
    inner.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
      if (/head/i.test(`${mesh.name} ${mesh.parent?.name ?? ''}`) && /^(beige|red)$/i.test(mat.name)) mesh.visible = false;
    });
  }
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
  const upperLegL = boneNamed(/upperleg\.?l$/i), upperLegR = boneNamed(/upperleg\.?r$/i);
  const abdomenBone = boneNamed(/^(abdomen|spine)$/i);
  const footL = boneNamed(/foot\.?l$/i), footR = boneNamed(/foot\.?r$/i);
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
    ? buildArchetypeAccessories(archetype, tint.top ?? archetype.tops[0], tint.trousers ?? archetype.bottoms[0], targetHeight, seed, hero, rigKurta)
    : [];
  let gesturePhase = 0;
  const life = archetype ? lifeVariation(archetype, seed) : null; // ROUND 93
  let seated = false;
  let seatBlend = 0; // ROUND 99 eased sit/stand transition
  let treadmill = false; // lobby: animates in place, physics uses `speed`
  let ride: RidePose | null = null; // seated on a vehicle (IK to its controls)
  let greetClock: number | null = null;
  // Stage 4: bind-pose world quaternions of the followBone
  // anchors, captured before the mixer first poses the body.
  const bindQuats = new Map<AccessoryAnchor, THREE.Quaternion>();
  // Clone materials per body so clothing tints never leak
  // into the template or the other bodies sharing it.
  const partMaterials: Record<ClothingPart, { material: THREE.MeshStandardMaterial; original: THREE.Color }[]> = { top: [], trousers: [] };
  // Player detail helpers: the eye lids follow this body's skin tone, and
  // geometry-space shaders need each mesh's scale and up axis.
  const eyeSkin = { value: new THREE.Color('#b07a52') };
  const faceDetail: THREE.SkinnedMesh[] = [];
  const ownedGeometry: THREE.BufferGeometry[] = []; // per-body sculpted copies
  const pendingFace: [THREE.Object3D, THREE.SkinnedMesh][] = [];
  let kurtaShirt: THREE.SkinnedMesh | null = null;
  // Player cloth/hair physics: materials to patch after the traverse, and
  // the per-mesh offset uniforms the spring in update() drives.
  const physMats: { mesh: THREE.Object3D; mat: THREE.MeshStandardMaterial; group: PhysGroup; o: ClothPhysicsShape }[] = [];
  const physTime = { value: 0 };
  // Eye life (blink + small gaze shifts) for the player's painted eyes.
  const eyeLife = { blink: { value: 0 }, look: { value: new THREE.Vector2() } };
  let kurtaPants: THREE.SkinnedMesh | null = null;
  if (hero) inner.updateWorldMatrix(true, true);
  const upAxisOf = (mesh: THREE.Object3D) => {
    const q = mesh.getWorldQuaternion(new THREE.Quaternion()).invert();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const ax = [Math.abs(up.x), Math.abs(up.y), Math.abs(up.z)];
    const i = ax.indexOf(Math.max(...ax));
    return new THREE.Vector3(i === 0 ? Math.sign(up.x) : 0, i === 1 ? Math.sign(up.y) : 0, i === 2 ? Math.sign(up.z) : 0);
  };
  const metresPerUnit = (mesh: THREE.Object3D) => {
    const ws = mesh.getWorldScale(new THREE.Vector3());
    const rs = root.getWorldScale(new THREE.Vector3());
    return ws.x / Math.max(rs.x, 1e-6);
  };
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
      if (part) { patchClothWeave(cloned); patchCastFabric(cloned, 0.5, life?.foldPhase ?? 0, life?.fadeAmt ?? 0); }
      if (part) partMaterials[part].push({ material: cloned, original: cloned.color.clone() });
      // PEOPLE REALISM ROUND: wrap-lit skin on the cast's skin clones.
      if (tpl.skinMaterials.has(mat.name)) { patchSkinSoft(cloned); skinEntries.push({ material: cloned, original: cloned.color.clone() }); }
      if (tpl.hairMaterials.has(mat.name)) {
        if (hero) {
          // Round the low-poly hair locks (Phong tessellation: original
          // vertices stay put, so the hair never sinks into the scalp).
          if ((mesh as THREE.SkinnedMesh).isSkinnedMesh && !mesh.geometry.userData.hairSmoothed) {
            const sm = loopSmooth(mesh.geometry, upAxisOf(mesh), Infinity, true);
            if (sm) { sm.userData.hairSmoothed = true; mesh.geometry = sm; ownedGeometry.push(sm); }
          }
          patchHairStrandsScaled(cloned, metresPerUnit(mesh), upAxisOf(mesh));
          // Hair swings from the crown: long bobs a lot, short crops a little.
          const upA = upAxisOf(mesh), hp = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
          const hi2 = upA.x !== 0 ? 0 : upA.y !== 0 ? 1 : 2;
          let top = -Infinity, bot = Infinity;
          for (let i = 0; i < hp.count; i++) { const h = hp.getComponent(i, hi2) * (upA.getComponent(hi2) < 0 ? -1 : 1); top = Math.max(top, h); bot = Math.min(bot, h); }
          physMats.push({ mesh, mat: cloned, group: 'hair', o: { up: upA, top, bottom: bot, power: 1.5, amp: model === 'woman-casual' ? 0.9 : 0.35 } });
        } else patchHairStrands(cloned);
        hairEntries.push({ material: cloned, original: cloned.color.clone() });
      } else if (hero && /brow/i.test(mat.name)) patchHairStrandsScaled(cloned, metresPerUnit(mesh), upAxisOf(mesh), true);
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
        else if (/eye/i.test(mat.name) && !/brow/i.test(mat.name)) {
          patchEyeWetness(cloned); // ROUND 99 wet eyes
          let eyes: EyeLayout | null = null;
          if (hero) {
            const balls = model === 'hoodie' ? buildEyeballs(mesh.geometry, upAxisOf(mesh)) : null;
            if (balls) { mesh.geometry = balls.geometry; ownedGeometry.push(balls.geometry); eyes = balls.layout; }
            else eyes = eyeCentres(mesh.geometry, upAxisOf(mesh)); // Z-up GLB nodes
          }
          if (eyes) patchEyeIris(cloned, eyes, archetype?.female ? '#5a3a1e' : '#3e2414', eyeSkin, eyeLife); // player: painted iris/pupil/sclera/lids + blink
        }
        else if (tpl.hairMaterials.has(mat.name) || /brow/i.test(mat.name)) cloned.roughness = Math.max(cloned.roughness, 0.7);
      }
      return cloned;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
    // PLAYER DETAIL (men's rig): the nose is a 4-sided prism in the head
    // mesh. Reshape this body's own copy: narrower bridge, rounder tip,
    // slightly flared base.
    const matName = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name ?? '';
    if (rigKurta && (mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      if (/^shirt$/i.test(matName)) kurtaShirt = mesh as THREE.SkinnedMesh;
      else if (/^pants$/i.test(matName)) kurtaPants = mesh as THREE.SkinnedMesh;
    }
    const isHoodHead = model === 'hoodie' && /head/i.test(`${mesh.name} ${mesh.parent?.name ?? ''}`);
    const isWomanBody = model === 'woman-casual';
    if (hero && /skin/i.test(matName) && (isHoodHead || isWomanBody) && (mesh as THREE.SkinnedMesh).isSkinnedMesh && mesh.parent) {
      const skinned = mesh as THREE.SkinnedMesh;
      const r = sculptFace(mesh.geometry, upAxisOf(mesh), isHoodHead ? { rebuildNose: true } : { headFrac: 0.45, mouthDrop: 0.235, mouthWidth: 1.4, lipFull: 1.55, rosy: true });
      if (r.geometry) { mesh.geometry = r.geometry; ownedGeometry.push(r.geometry); }
      // Round off the low-poly facets of the face (and, on the women's
      // whole-body skin mesh, only the head and neck).
      {
        const upA = upAxisOf(mesh), hi2 = upA.x !== 0 ? 0 : upA.y !== 0 ? 1 : 2;
        const sp2 = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        let top = -Infinity, bot = Infinity;
        for (let i = 0; i < sp2.count; i++) { const h = sp2.getComponent(i, hi2); top = Math.max(top, h); bot = Math.min(bot, h); }
        const smooth = loopSmooth(mesh.geometry, upA, isHoodHead ? -Infinity : top - (top - bot) * 0.68);
        if (smooth) {
          if (r.geometry) { r.geometry.dispose(); ownedGeometry.splice(ownedGeometry.indexOf(r.geometry), 1); }
          mesh.geometry = smooth; ownedGeometry.push(smooth);
        }
      }
      if (r.faceDetail) {
        const skinMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        const faceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
        faceMat.color = skinMat.color; // same Color object: lips follow setSkinTone
        const face = new THREE.SkinnedMesh(r.faceDetail, faceMat);
        face.name = 'playerFaceDetail';
        face.position.copy(mesh.position); face.quaternion.copy(mesh.quaternion); face.scale.copy(mesh.scale);
        face.bind(skinned.skeleton, skinned.bindMatrix);
        face.frustumCulled = false;
        faceDetail.push(face);
        pendingFace.push([mesh.parent, face]);
      }
    }
  });
  if (skinEntries[0]) eyeSkin.value = skinEntries[0].material.color; // same object: follows setSkinTone
  for (const [parent, face] of pendingFace) parent.add(face); // added after the traverse
  const shirtMesh = kurtaShirt as THREE.SkinnedMesh | null;
  if (rigKurta && shirtMesh?.parent) {
    const pantsMesh = kurtaPants as THREE.SkinnedMesh | null;
    const topCol = (shirtMesh.material as THREE.MeshStandardMaterial).color;
    const bottomCol = pantsMesh ? (pantsMesh.material as THREE.MeshStandardMaterial).color : new THREE.Color('#efe6d2');
    for (const m of buildRigKurta(shirtMesh, pantsMesh, upAxisOf(shirtMesh), { top: topCol, bottom: bottomCol, dupatta: '#f1e2b8' })) {
      shirtMesh.parent.add(m);
      faceDetail.push(m); // disposed with the body
      const sw = m.userData.sway as (ClothPhysicsShape & { group: PhysGroup }) | undefined;
      if (sw) physMats.push({ mesh: m, mat: m.material as THREE.MeshStandardMaterial, group: sw.group, o: sw });
    }
  }
  for (const acc of accessories) {
    const sw = acc.mesh.userData.sway as (ClothPhysicsShape & { group: PhysGroup }) | undefined;
    if (sw) physMats.push({ mesh: acc.mesh, mat: acc.mesh.material as THREE.MeshStandardMaterial, group: sw.group, o: sw });
  }
  // One spring per cloth group, driven by its own anchor bone.
  const physGroups = new Map<PhysGroup, PhysSpring>();
  const physTargets: { mesh: THREE.Object3D; spring: PhysSpring; sway: { value: THREE.Vector3 } }[] = [];
  for (const pm of physMats) {
    let spring = physGroups.get(pm.group);
    if (!spring) {
      const bone = pm.group === 'hair' ? headBone : pm.group === 'hem' ? hipsBone : chestBone;
      spring = newSpring(pm.group, bone);
      physGroups.set(pm.group, spring);
    }
    const sway = { value: new THREE.Vector3() };
    patchClothPhysics(pm.mat, { sway, twist: spring.twistU, flare: spring.flareU, time: physTime }, pm.o);
    physTargets.push({ mesh: pm.mesh, spring, sway });
  }
  // Body motion, measured from the root each frame: velocity, acceleration
  // and turn rate drive the cloth springs and the player's lean.
  const motion = {
    lastPos: new THREE.Vector3(), lastV: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(),
    lastYaw: 0, yawRate: 0, ready: false, lean: new THREE.Vector2(), leanQ: new THREE.Quaternion(),
  };
  const physTmp = { p: new THREE.Vector3(), f: new THREE.Vector3(), q: new THREE.Quaternion(), bp: new THREE.Vector3(), bv: new THREE.Vector3(), target: new THREE.Vector3(), m4: new THREE.Matrix4(), m3: new THREE.Matrix3(), e: new THREE.Euler(), flip: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI) };
  /** Measure root motion. `treadmill` (m/s) stands in for forward speed
   *  when the body animates in place (lobby walk/run preview). */
  const measureMotion = (dt: number, treadmill: number) => {
    root.updateWorldMatrix(true, false);
    const p = root.getWorldPosition(physTmp.p);
    const fwd = physTmp.f.set(0, 0, -1).applyQuaternion(root.getWorldQuaternion(physTmp.q));
    const yaw = Math.atan2(fwd.x, fwd.z);
    if (!motion.ready) { motion.lastPos.copy(p); motion.lastYaw = yaw; motion.ready = true; }
    const v = motion.v.copy(p).sub(motion.lastPos).divideScalar(dt);
    v.y = 0;
    if (v.lengthSq() > 400) v.set(0, 0, 0); // teleports
    if (treadmill > 0 && v.length() < treadmill * 0.5) v.addScaledVector(fwd, treadmill);
    motion.a.copy(v).sub(motion.lastV).divideScalar(dt).clampLength(0, 25);
    let dYaw = yaw - motion.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    motion.yawRate = THREE.MathUtils.damp(motion.yawRate, THREE.MathUtils.clamp(dYaw / dt, -8, 8), 12, dt);
    motion.lastPos.copy(p); motion.lastV.copy(v); motion.lastYaw = yaw;
  };
  const stepPhysics = (dt: number) => {
    if (physTargets.length === 0) return;
    physTime.value += dt;
    const fwd = physTmp.f.set(0, 0, -1).applyQuaternion(root.getWorldQuaternion(physTmp.q));
    const breezeT = physTime.value;
    for (const s of physGroups.values()) {
      const cfg = PHYS_CFG[s.group];
      // The anchor bone's own motion (walk bob, hip sway, turntable)
      // on top of the root's; the first frame only records it.
      let bvx = 0, bvy = 0, bvz = 0;
      if (s.bone) {
        s.bone.getWorldPosition(physTmp.bp);
        if (s.ready) {
          physTmp.bv.copy(physTmp.bp).sub(s.lastBone).divideScalar(dt).sub(motion.v);
          if (physTmp.bv.lengthSq() < 100) { bvx = physTmp.bv.x; bvy = physTmp.bv.y; bvz = physTmp.bv.z; }
        }
        s.lastBone.copy(physTmp.bp);
      }
      s.ready = true;
      const ba = physTmp.target.set(bvx - s.lastBV.x, bvy - s.lastBV.y, bvz - s.lastBV.z).divideScalar(dt).clampLength(0, 40);
      s.lastBV.set(bvx, bvy, bvz);
      // Trailing target: drag from speed, inertia from acceleration (root
      // + bone, vertical damped), a sideways fling in turns, and a breeze.
      const tx = -motion.v.x * cfg.drag - (motion.a.x + ba.x) * cfg.inertia - fwd.z * motion.yawRate * cfg.fling + Math.sin(breezeT * 1.3 + cfg.drag * 40) * cfg.breeze;
      const tz = -motion.v.z * cfg.drag - (motion.a.z + ba.z) * cfg.inertia + fwd.x * motion.yawRate * cfg.fling + Math.cos(breezeT * 0.9 + cfg.drag * 40) * cfg.breeze * 0.7;
      const ty = THREE.MathUtils.clamp(-ba.y * cfg.inertia * cfg.vertical, -0.03, 0.03);
      const target = physTmp.target.set(tx, ty, tz).clampLength(0, cfg.clamp);
      s.vel.addScaledVector(target.sub(s.off), cfg.k * dt).multiplyScalar(Math.exp(-cfg.damp * dt));
      s.off.addScaledVector(s.vel, dt);
      // Twist lags the body's turn; flare opens with spin and speed.
      const twistT = THREE.MathUtils.clamp(-motion.yawRate * cfg.twistLag, -0.6, 0.6);
      s.twistVel = (s.twistVel + (twistT - s.twistU.value) * cfg.k * 0.8 * dt) * Math.exp(-cfg.damp * 0.8 * dt);
      s.twistU.value += s.twistVel * dt;
      const flareT = Math.min(0.22, Math.abs(motion.yawRate) * cfg.flare + motion.v.length() * cfg.flare * 0.25);
      s.flareU.value = THREE.MathUtils.damp(s.flareU.value, flareT, 6, dt);
    }
    for (const t of physTargets) {
      t.mesh.updateWorldMatrix(true, false);
      physTmp.m3.setFromMatrix4(physTmp.m4.copy(t.mesh.matrixWorld).invert());
      t.sway.value.copy(t.spring.off).applyMatrix3(physTmp.m3);
    }
  };
  /** Player lean: forward with speed and acceleration, banked into turns,
   *  pivoting at the feet like a real runner (players only). */
  const stepLean = (dt: number) => {
    if (!hero) return;
    if (ride) { inner.quaternion.copy(physTmp.flip); motion.lean.set(0, 0); return; }
    const fwd = physTmp.f.set(0, 0, -1).applyQuaternion(root.getWorldQuaternion(physTmp.q));
    const right = physTmp.bp.set(-fwd.z, 0, fwd.x); // body's right (+Y up, facing fwd)
    const speed = Math.hypot(motion.v.x, motion.v.z);
    const along = motion.a.dot(fwd);
    // Centripetal pull toward the inside of the turn.
    const lateral = motion.a.dot(right) - speed * motion.yawRate * 0.6;
    const still = 1 - seatBlend;
    const pitch = THREE.MathUtils.clamp(speed * 0.011 + along * 0.006, -0.06, 0.1) * still;
    const bank = THREE.MathUtils.clamp(lateral * 0.007, -0.1, 0.1) * still;
    motion.lean.x = THREE.MathUtils.damp(motion.lean.x, pitch, 6, dt);
    motion.lean.y = THREE.MathUtils.damp(motion.lean.y, bank, 6, dt);
    // Root frame (body faces -Z, right is +X): -X rotation tips the head
    // forward; rolling about +Z by -bank tips it toward the right.
    motion.leanQ.setFromEuler(physTmp.e.set(-motion.lean.x, 0, -motion.lean.y));
    inner.quaternion.copy(motion.leanQ).multiply(physTmp.flip);
  };
  // Eye life: blinks every few seconds (sometimes double), small saccades.
  const eyeClock = { t: 0, nextBlink: 1.5 + Math.random() * 2, blinkT: -1, double: false, nextLook: 1, look: new THREE.Vector2() };
  const stepEyes = (dt: number) => {
    if (!hero) return;
    const t = (eyeClock.t += dt);
    if (eyeClock.blinkT < 0 && t >= eyeClock.nextBlink) { eyeClock.blinkT = 0; eyeClock.double = Math.random() < 0.18; }
    if (eyeClock.blinkT >= 0) {
      eyeClock.blinkT += dt;
      const dur = 0.16, x = eyeClock.blinkT / dur;
      eyeLife.blink.value = x < 0.4 ? x / 0.4 : Math.max(0, 1 - (x - 0.4) / 0.6);
      if (x >= 1) {
        eyeLife.blink.value = 0;
        eyeClock.blinkT = -1;
        eyeClock.nextBlink = t + (eyeClock.double ? 0.18 : 2.2 + Math.random() * 3.6);
        eyeClock.double = false;
      }
    }
    if (t >= eyeClock.nextLook) {
      eyeClock.look.set((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.07);
      if (Math.random() < 0.4) eyeClock.look.set(0, 0);
      eyeClock.nextLook = t + 0.7 + Math.random() * 2.2;
    }
    eyeLife.look.value.x = THREE.MathUtils.damp(eyeLife.look.value.x, eyeClock.look.x, 30, dt);
    eyeLife.look.value.y = THREE.MathUtils.damp(eyeLife.look.value.y, eyeClock.look.y, 30, dt);
  };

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
  // A cast body's "default" is its archetype's own first colour, so the
  // shirt under a kurta/vest matches the accessory pieces built above
  // (they always use tops[0]/bottoms[0] when no colour is chosen).
  const archDefault: Record<ClothingPart, string | null> = {
    top: archetype?.tops[0] ?? null, trousers: archetype?.bottoms[0] ?? null,
  };
  const setTint = (part: ClothingPart, chosen: string | null) => {
    const colour = chosen ?? archDefault[part];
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
  setTint('top', tint.top ?? null);
  setTint('trousers', tint.trousers ?? null);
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
    abdomenBone, upperLegL, upperLegR, // ride IK rotates these too
  ].filter((b): b is THREE.Bone => !!b))];
  const poseRest = poseBones.map((b) => b.quaternion.clone());
  // Ride IK also moves the cast rigs' foot IK-controller bones.
  const poseRestPos = poseBones.map((b) => b.position.clone());
  const resetPoseBones = () => {
    for (let i = 0; i < poseBones.length; i++) { poseBones[i].quaternion.copy(poseRest[i]); poseBones[i].position.copy(poseRestPos[i]); }
  };
  // Player hands: measured at the rest pose, posed every frame (relaxed
  // cascade at rest and walking, loose fist when running).
  let hands: HandRig[] = [];
  if (hero) { inner.updateWorldMatrix(true, true); hands = buildHandRigs(inner); }
  let fistBlend = 0;

  // Seated on a vehicle: pelvis onto the seat, torso lean, then IK wrists
  // to the controls and ankles to the pegs/pedals (elbows down and out,
  // knees forward and out).
  const rideTmp = { v: new THREE.Vector3(), t: new THREE.Vector3(), q: new THREE.Quaternion(), right: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3(), pole: new THREE.Vector3(), flip: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI) };
  const applyRide = (rp: RidePose) => {
    const T = rideTmp;
    inner.quaternion.copy(T.flip);
    inner.position.set(0, 0, 0);
    root.updateWorldMatrix(true, true);
    if (hipsBone) {
      const hp = root.worldToLocal(hipsBone.getWorldPosition(T.v));
      inner.position.set(-hp.x, rp.hipLift - hp.y, -hp.z);
      inner.updateWorldMatrix(false, true);
    }
    const rq = root.getWorldQuaternion(T.q);
    T.right.set(1, 0, 0).applyQuaternion(rq);
    T.up.set(0, 1, 0).applyQuaternion(rq);
    T.fwd.set(0, 0, -1).applyQuaternion(rq);
    const leanQ = new THREE.Quaternion();
    if (abdomenBone && chestBone && abdomenBone !== chestBone) {
      rotateBoneWorld(abdomenBone, leanQ.setFromAxisAngle(T.right, -rp.lean * 0.45));
      rotateBoneWorld(chestBone, leanQ.setFromAxisAngle(T.right, -rp.lean * 0.55));
    } else if (chestBone) rotateBoneWorld(chestBone, leanQ.setFromAxisAngle(T.right, -rp.lean));
    if (headBone) rotateBoneWorld(headBone, leanQ.setFromAxisAngle(T.right, rp.lean * 0.7)); // eyes on the road
    const limb = (a: THREE.Bone | null, b: THREE.Bone | null, c: THREE.Bone | null, target: THREE.Object3D, pole: THREE.Vector3) => {
      if (a && b && c) solveTwoBone(a, b, c, target.getWorldPosition(T.t), pole);
    };
    const kneePole = (side: number) => T.pole.copy(T.fwd).addScaledVector(T.up, 0.25).addScaledVector(T.right, side * 0.35);
    limb(upperLegL, lowerLegL, footL, rp.footL, kneePole(-1).clone());
    limb(upperLegR, lowerLegR, footR, rp.footR, kneePole(1).clone());
    const elbowPole = (side: number) => T.pole.copy(T.up).multiplyScalar(-1).addScaledVector(T.right, side * 0.7).addScaledVector(T.fwd, -0.35);
    limb(upperArmL, lowerArmL, wristL, rp.handL, elbowPole(-1).clone());
    limb(upperArmR, lowerArmR, wristR, rp.handR, elbowPole(1).clone());
  };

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
      if (hero && dt > 0) {
        // Player: measure root motion, lean into it, swing cloth and hair,
        // and keep the eyes alive.
        const pdt = Math.min(dt, 1 / 20);
        measureMotion(pdt, treadmill ? speed : 0);
        stepLean(pdt);
        stepPhysics(pdt);
        stepEyes(pdt);
        if (hands.length) {
          const runK = run?.getEffectiveWeight() ?? 0, walkK = walk?.getEffectiveWeight() ?? 0;
          const fistT = ride ? ride.grip : gesture === 'greet' ? 0 : runK * 0.85 + walkK * 0.1;
          fistBlend = THREE.MathUtils.damp(fistBlend, fistT, 6, pdt);
          applyHandPose(hands, fistBlend, eyeClock.t);
        }
        // The cast rigs are cartoon-proportioned: short arms (~0.42 m to the
        // wrist at 1.75 m, real ~0.58) and big hands. Lengthen the arm bones
        // and shrink the hands toward real proportions (scales compound).
        upperArmL?.scale.setScalar(ARM_SCALE[0]); upperArmR?.scale.setScalar(ARM_SCALE[0]);
        lowerArmL?.scale.setScalar(ARM_SCALE[1]); lowerArmR?.scale.setScalar(ARM_SCALE[1]);
        const handLocal = HAND_SCALE / (ARM_SCALE[0] * ARM_SCALE[1]);
        wristL?.scale.setScalar(handLocal);
        wristR?.scale.setScalar(handLocal);
      }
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
        const pose = closeUpPose({
          time: t, speed,
          phase: dominant && clip && clip.duration > 0 ? dominant.time / clip.duration : 0,
          greeting: greetClock, slope,
        }, CAST_PROFILES[archetype.id], life ?? undefined);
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
            faceU.value.set(
              blinkAmount(t, life),
              mouthAmount(t, life, talking),
              Math.min(1, greetEnv * 0.85 + (gesture === 'talk' ? 0.3 + mouthAmount(t, life, 1) * 0.3 : 0)),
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
      if (ride) applyRide(ride);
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
    setTreadmill(on: boolean) {
      treadmill = on;
    },
    setRidePose(pose: RidePose | null) {
      ride = pose;
      if (!pose) { inner.position.set(0, 0, 0); inner.quaternion.copy(rideTmp.flip); }
    },
    dispose() {
      mixer.stopAllAction();
      for (const f of faceDetail) { f.geometry.dispose(); (f.material as THREE.Material).dispose(); }
      for (const g of ownedGeometry) g.dispose();
      for (const acc of accessories) {
        acc.mesh.geometry.dispose();
        (acc.mesh.material as THREE.Material).dispose();
      }
      root.removeFromParent();
    },
  };
}
