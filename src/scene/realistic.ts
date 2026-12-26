import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BAZAAR_RADIUS } from './bazaar';
import { applyLimbMotion, applyTint, applyVehicleDetail, BICYCLE_LIMBS, WALKER_LIMBS } from './traffic';
import type { VehicleKind } from './trafficModel';
import { lin3, patchClothFlutter, patchCrownSway, patchRootFlare, patchWireSway } from './visualPatches';
import { CARD_NAME, patchLeafCard } from './leafCards';
import { ENV_PATCH, patchEnvDetail } from './envRealism';
import { MOON_DISC_GLSL } from './natureRealism';
import { RAINBOW_GLSL, WATER_TURBIDITY_GLSL, MILKY_WAY_GLSL, FISH_RISE_GLSL } from './envSystems'; // ROUND 114/139/140/147
import { patchTextureDetail, type TexKindName } from './texturePipeline';
import { BUILDING_WET_GLSL } from './lightingGrade'; // ROUND 144
import { GROUND_AO_DECLS, groundAOSampleGLSL, type GroundAOUniforms, WATER_DAMP_DECLS, waterDampSampleGLSL, waterDampRoughGLSL, type WaterDampUniforms } from './groundAO';

/**
 * "Siêu thực" view (#19): swaps every material of the built city for a physically based one
 * with procedural detail (facades, glass, roofs, asphalt, pavers, grass, water, foliage),
 * adds an atmospheric sky that also lights the scene (image-based lighting), and restores
 * the original materials when the mode is left. Everything is generated in shaders from
 * world position, so no textures are downloaded and it works offline.
 */

/** Uniforms shared by all realistic materials. */
export const realUniforms = {
  uTime: { value: 0 },
  /** 0 dry … 1 soaked (rain): roads get darker and glossy. */
  uWet: { value: 0 },
  /** REALISM ROUND 6: water-glitter light (sun by day, moon by night). */
  uGlitterDir: { value: new THREE.Vector3(0, 1, 0) },
  uGlitterAmt: { value: 0 },
  /** Sky colours mirrored by window glass (cheap planar reflection). */
  uSkyTop: { value: new THREE.Color('#5b8fd0') },
  uSkyHorizon: { value: new THREE.Color('#cfe0f0') },
  /** ROUND 114: rainbow amount (envSystems.rainbowAmount,
   * driven per frame by CityScene; real-sky arc). */
  uRainbow: { value: 0 },
  /** ROUND 140: faint Milky Way amount (envSystems.milkyWayAmount,
   * driven per frame by CityScene; real-sky band). */
  uMilky: { value: 0 },
};

const NOISE = /* glsl */ `
uniform float uTime;
uniform float uWet;
uniform vec3 uGlitterDir;
uniform float uGlitterAmt;
float rGlitter = 0.0;
varying vec3 vWPos;
varying vec3 vWNormal;
float rHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), u.x), mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// QUALITY ROUND 2: band-limited FBM — octaves fade to their mean (0.5) as
// their screen period approaches a pixel, so distant surfaces stay clean
// instead of aliasing into speckle/mud. Close up every octave is full.
float rFbm(vec2 p) {
  float fw = max(fwidth(p.x), fwidth(p.y));
  float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < 4; i++) {
    float w = clamp(1.0 - fw * f * 1.6, 0.0, 1.0);
    s += a * mix(0.5, rNoise(p), w);
    p = p * 2.03 + 17.1; a *= 0.5; f *= 2.03;
  }
  return s;
}
// Bump mapping from a procedural height (screen-space derivatives, no tangents needed).
vec3 rBump(vec3 pos, vec3 n, float h) {
  vec3 dx = dFdx(pos), dy = dFdy(pos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  vec3 r = abs(det) * n - g;
  // Edge-on or degenerate pixels: keep the geometric normal (a NaN here would spread through bloom).
  return dot(r, r) > 1e-24 && abs(det) > 1e-12 ? normalize(r) : n;
}
// 1 while a pattern of period 1 in x is resolved on screen, fading to 0 before it aliases (moiré).
float rAA(float x) { return 1.0 - smoothstep(0.1, 0.3, fwidth(x)); }
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
// What a vertical glass pane mirrors: sky above the horizon, darker street below; Fresnel-weighted.
vec3 rGlass(vec3 interior) {
  vec3 v = normalize(vWPos - cameraPosition);
  vec3 r = reflect(v, normalize(vWNormal));
  vec3 sky = r.y > 0.0 ? mix(uSkyHorizon, uSkyTop, pow(r.y, 0.5)) : uSkyHorizon * 0.35;
  float fres = 0.12 + 0.78 * pow(1.0 - abs(dot(v, normalize(vWNormal))), 4.0);
  return mix(interior, sky, fres);
}
float rRough; float rMetal; float rH;
`;

const VERT_DECL = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNormal;
varying vec2 vLocal;
`;
const VERT_BODY = /* glsl */ `
{
  vec4 rwp = vec4(transformed, 1.0);
  vec3 rwn = objectNormal;
  #ifdef USE_INSTANCING
    rwp = instanceMatrix * rwp;
    rwn = mat3(instanceMatrix) * rwn;
  #endif
  vWPos = (modelMatrix * rwp).xyz;
  vWNormal = normalize(mat3(modelMatrix) * rwn);
  vLocal = transformed.xz;
}
`;

/**
 * Bazaar-core branches for the realistic surfaces (appended when the source
 * material carries the bazaar userData from the stylised patches — see
 * visualPatches.ts / roads.ts). Band distance uses object-space position
 * (build-time coords), noise uses world position.
 */
const BAZAAR_ASPHALT = /* glsl */ `
  {
    float bzD = distance(vLocal, uBazaarCentre);
    float bzM = 1.0 - smoothstep(uBazaarRadius - 35.0, uBazaarRadius, bzD);
    if (bzM > 0.001) {
      float crackN = abs(rFbm(p * 0.9 + 61.0) - 0.5);
      float crack = (1.0 - smoothstep(0.0, 0.045, crackN)) * smoothstep(0.35, 0.65, rFbm(p * 0.05 + 67.0));
      diffuseColor.rgb *= 1.0 - 0.3 * crack * bzM;
      rH -= crack * 0.02 * bzM;
      float pot = smoothstep(0.68, 0.74, rFbm(p * 0.55 + 71.0)) * smoothstep(0.4, 0.7, rFbm(p * 0.04 + 73.0));
      diffuseColor.rgb *= 1.0 - 0.24 * pot * bzM;
      rH -= pot * 0.03 * bzM;
    }
  }
`;
const BAZAAR_SOIL = /* glsl */ `
  {
    float bzD = distance(vLocal, uBazaarCentre);
    float bzM = 1.0 - smoothstep(uBazaarRadius - 35.0, uBazaarRadius, bzD);
    if (bzM > 0.001) {
      float damp = smoothstep(0.5, 0.8, rFbm(p * 0.035 + 31.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.70), damp * bzM * 0.55);
      float gravel = step(0.82, rHash(floor(p * 14.0)));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * bzM * rFade();
      rH += gravel * 0.02 * bzM;
      float weed = step(0.93, rHash(floor(p * 7.0) + 29.0)) * smoothstep(0.4, 0.7, rFbm(p * 0.08 + 53.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.26, 0.09), weed * bzM * rFade() * 0.5);
    }
  }
`;

/**
 * MAH-002 market-lanes branches: the bazaar recipe over the planned-grid
 * rectangle, fading at the rectangle edge and excluded from the MAH-001
 * disc (the bazaar branches above own the disc). Appended when the
 * source material carries the lanes userData (lanesRoad / lanesGround).
 */
const LANES_MASK = /* glsl */ `
    float mlEdge = min(min(vLocal.x - uLanesMin.x, uLanesMax.x - vLocal.x), min(vLocal.y - uLanesMin.y, uLanesMax.y - vLocal.y));
    float mlM = smoothstep(-8.0, 22.0, mlEdge) * smoothstep(uBazaarRadius - 5.0, uBazaarRadius + 20.0, distance(vLocal, uBazaarCentre));`;
const LANES_ASPHALT = /* glsl */ `
  {${LANES_MASK}
    if (mlM > 0.001) {
      float crackN = abs(rFbm(p * 0.9 + 257.0) - 0.5);
      float crack = (1.0 - smoothstep(0.0, 0.045, crackN)) * smoothstep(0.35, 0.65, rFbm(p * 0.05 + 263.0));
      diffuseColor.rgb *= 1.0 - 0.3 * crack * mlM;
      rH -= crack * 0.02 * mlM;
      float pot = smoothstep(0.68, 0.74, rFbm(p * 0.55 + 269.0)) * smoothstep(0.4, 0.7, rFbm(p * 0.04 + 271.0));
      diffuseColor.rgb *= 1.0 - 0.24 * pot * mlM;
      rH -= pot * 0.03 * mlM;
    }
  }
`;
const LANES_SOIL = /* glsl */ `
  {${LANES_MASK}
    if (mlM > 0.001) {
      float damp = smoothstep(0.5, 0.8, rFbm(p * 0.035 + 223.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.70), damp * mlM * 0.55);
      float gravel = step(0.82, rHash(floor(p * 14.0) + 233.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * mlM * rFade();
      rH += gravel * 0.02 * mlM;
      float weed = step(0.93, rHash(floor(p * 7.0) + 241.0)) * smoothstep(0.4, 0.7, rFbm(p * 0.08 + 251.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.26, 0.09), weed * mlM * rFade() * 0.5);
    }
  }
`;

/**
 * MAH-003 bus-station branches: the station's two surface reads over
 * its rectangle — concrete north strip + mud/puddle dirt on soil,
 * gravel drag + oil on asphalt. Appended when the source material
 * carries the station userData (busStationRoad / busStationGround).
 */
const BS_MASK = /* glsl */ `
    float bsEdge = min(min(vLocal.x - uBsMin.x, uBsMax.x - vLocal.x), min(vLocal.y - uBsMin.y, uBsMax.y - vLocal.y));
    float bsM = smoothstep(-8.0, 22.0, bsEdge);`;
const BS_ASPHALT = /* glsl */ `
  {${BS_MASK}
    if (bsM > 0.001) {
      float gravel = step(0.8, rHash(floor(p * 14.0) + 367.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * bsM * rFade();
      rH += gravel * 0.015 * bsM;
      float oil = smoothstep(0.6, 0.8, rFbm(p * 0.12 + 359.0));
      diffuseColor.rgb *= 1.0 - 0.22 * oil * bsM;
      rRough = mix(rRough, 0.45, oil * bsM * 0.5);
      float mud = smoothstep(0.55, 0.85, rFbm(p * 0.04 + 353.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.72, 0.62), mud * bsM * 0.35);
    }
  }
`;
const BS_SOIL = /* glsl */ `
  {${BS_MASK}
    if (bsM > 0.001) {
      float conc = (1.0 - smoothstep(26.0, 44.0, vLocal.y - uBsMin.y)) * bsM;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.40, 0.36), conc * 0.55);
      float mud = smoothstep(0.48, 0.8, rFbm(p * 0.028 + 307.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.62, 0.58), mud * bsM * (1.0 - conc) * 0.6);
      float puddle = smoothstep(0.68, 0.78, rFbm(p * 0.045 + 311.0)) * smoothstep(0.45, 0.7, rFbm(p * 0.02 + 313.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.055, 0.06), puddle * bsM * (1.0 - conc) * 0.7);
      rRough = mix(rRough, 0.08, puddle * bsM * (1.0 - conc) * 0.8);
      float gravel = step(0.78, rHash(floor(p * 16.0) + 337.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.18 * bsM * rFade();
      rH += gravel * 0.02 * bsM;
    }
  }
`;

/**
 * MAH-004 municipal branches: the compound's swept institutional
 * ground (dust, fine gravel, damp patches) on soil and kept-frontage
 * wear on asphalt, over the compound rectangle + satellite discs.
 * Appended when the source material carries the municipal userData
 * (municipalRoad / municipalGround).
 */
const MU_MASK = /* glsl */ `
    float muEdge = min(min(vLocal.x - uMuMin.x, uMuMax.x - vLocal.x), min(vLocal.y - uMuMin.y, uMuMax.y - vLocal.y));
    float muM = smoothstep(-8.0, 22.0, muEdge);
    float muCityM = uMuCity.z > 0.5 ? 1.0 - smoothstep(uMuCity.z - 30.0, uMuCity.z, distance(vLocal, uMuCity.xy)) : 0.0;
    float muMultiM = uMuMulti.z > 0.5 ? 1.0 - smoothstep(uMuMulti.z - 25.0, uMuMulti.z, distance(vLocal, uMuMulti.xy)) : 0.0;
    muM = max(muM, max(muCityM, muMultiM));`;
const MU_ASPHALT = /* glsl */ `
  {${MU_MASK}
    if (muM > 0.001) {
      float gravel = step(0.86, rHash(floor(p * 12.0) + 433.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * muM * rFade();
      rH += gravel * 0.012 * muM;
      float dust = smoothstep(0.5, 0.85, rFbm(p * 0.06 + 439.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.94), dust * muM * 0.35);
    }
  }
`;
const MU_SOIL = /* glsl */ `
  {${MU_MASK}
    if (muM > 0.001) {
      float dust = smoothstep(0.5, 0.85, rFbm(p * 0.05 + 379.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * muM * 0.45);
      float damp = smoothstep(0.55, 0.85, rFbm(p * 0.04 + 383.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * muM * 0.5);
      rRough = mix(rRough, 0.55, damp * muM * 0.4);
      float gravel = step(0.8, rHash(floor(p * 15.0) + 389.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * muM * rFade();
      rH += gravel * 0.02 * muM;
      float worn = smoothstep(0.55, 0.85, rFbm(p * 0.045 + 419.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.04, 0.76), worn * muCityM * 0.5);
    }
  }
`;

/**
 * MAH-005 District Admin branches: swept institutional ground
 * (dust, fine gravel, damp patches) on soil and kept-frontage wear
 * on asphalt, over the government-cluster rectangle. Appended when
 * the source material carries the district-admin userData
 * (districtAdminRoad / districtAdminGround). Like the earlier
 * realistic branches, later code paints over earlier in overlaps
 * (the stylised shaders carry the strict yield semantics).
 */
const DA_MASK = /* glsl */ `
    float daEdge = min(min(vLocal.x - uDaMin.x, uDaMax.x - vLocal.x), min(vLocal.y - uDaMin.y, uDaMax.y - vLocal.y));
    float daM = smoothstep(-8.0, 22.0, daEdge);`;
const DA_ASPHALT = /* glsl */ `
  {${DA_MASK}
    if (daM > 0.001) {
      float gravel = step(0.86, rHash(floor(p * 12.0) + 521.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * daM * rFade();
      rH += gravel * 0.012 * daM;
      float dust = smoothstep(0.5, 0.85, rFbm(p * 0.06 + 523.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.94), dust * daM * 0.35);
    }
  }
`;
const DA_SOIL = /* glsl */ `
  {${DA_MASK}
    if (daM > 0.001) {
      float dust = smoothstep(0.5, 0.85, rFbm(p * 0.05 + 541.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * daM * 0.45);
      float damp = smoothstep(0.55, 0.85, rFbm(p * 0.04 + 547.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * daM * 0.5);
      rRough = mix(rRough, 0.55, damp * daM * 0.4);
      float gravel = step(0.8, rHash(floor(p * 15.0) + 557.0));
      diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * daM * rFade();
      rH += gravel * 0.02 * daM;
    }
  }
`;

/** Fragment code run right after the base colour is known. Sets rRough, rMetal and rH. */
const SURFACES = {
  asphalt: /* glsl */ `
    vec2 p = vWPos.xz;
    vec3 surfBase = diffuseColor.rgb;
    float n = rFbm(p * 0.25);
    float grain = mix(0.5, rNoise(p * 7.0), rAA(p.x * 7.0));
    diffuseColor.rgb *= 0.74 + 0.32 * n + 0.1 * grain;
    // Patched repairs and oil stains along the lanes.
    float patchF = rFbm(p * 0.045 + 3.0);
    float patchM = smoothstep(0.6, 0.64, patchF);
    diffuseColor.rgb *= 1.0 - 0.14 * patchM;
    diffuseColor.rgb *= 1.0 - 0.35 * uWet;
    rRough = mix(0.93, 0.22 + 0.2 * n, uWet);
    rH = grain * 0.025;
    // DETAIL ROUND 6: tar seam around each repair patch, a fine
    // aggregate speckle, oil drip spots (darker + glossier), and a
    // crack network in worn stretches. All screen-faded via rAA.
    float seam = smoothstep(0.585, 0.6, patchF) * (1.0 - smoothstep(0.6, 0.615, patchF));
    diffuseColor.rgb *= 1.0 - 0.25 * seam;
    rH -= seam * 0.01;
    diffuseColor.rgb *= 1.0 + (rNoise(p * 22.0) - 0.5) * 0.10 * rAA(p.x * 22.0);
    float oil = smoothstep(0.72, 0.85, rFbm(p * 0.3 + 41.0));
    diffuseColor.rgb *= 1.0 - 0.2 * oil;
    rRough = mix(rRough, 0.35, oil * 0.6);
    float crackN = abs(rFbm(p * 0.9 + 61.0) - 0.5);
    float crack = (1.0 - smoothstep(0.0, 0.04, crackN)) * smoothstep(0.4, 0.7, rFbm(p * 0.05 + 67.0));
    diffuseColor.rgb *= 1.0 - 0.3 * crack * rAA(p.x * 0.9);
    rH -= crack * 0.015;
    // DETAIL ROUND 6: concrete-surface lanes (surface=concrete colour,
    // tight band so tinted asphalt service roads stay clear) get laid
    // panel joints + per-panel tone, as in the stylised view.
    float concM = 1.0 - smoothstep(0.015, 0.03, distance(surfBase, ${lin3('#7d828c')}));
    if (concM > 0.001) {
      vec2 cc = p / 2.5;
      vec2 cf = fract(cc);
      float cJoint = smoothstep(0.0, 0.04, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
      float panelTone = 0.92 + 0.14 * rHash(floor(cc));
      diffuseColor.rgb *= mix(1.0, mix(0.78, panelTone, cJoint), concM);
      rH -= (1.0 - cJoint) * concM * 0.012;
    }
    // DETAIL ROUND 2 — dirt/gravel lanes share the roads mesh (their vertex
    // colour is pale tan, not asphalt grey): pale dust drift across the lane
    // and darker damp patches with a wet sheen. Luminance-gated, so asphalt
    // vertices keep exactly the treatment above.
    float baseLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    float dirtM = smoothstep(0.20, 0.30, baseLum);
    if (dirtM > 0.001) {
      float dust = rFbm(p * 0.35 + 2.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.01, 0.88), dirtM * dust * 0.5);
      float damp = smoothstep(0.55, 0.75, rFbm(p * 0.09 + 17.0));
      diffuseColor.rgb *= 1.0 - 0.16 * damp * dirtM;
      rRough = mix(rRough, 0.55, damp * dirtM * 0.6);
    }
    // REALISM ROUND 7: city-wide pothole patches — matte dark wear
    // spots on paved asphalt only (dirt lanes and concrete panels
    // excluded), screen-faded like the crack network above and
    // distinct from the glossy oil spots (roughness stays high; the
    // bazaar/lanes branches keep their stronger band versions).
    float potCity = smoothstep(0.70, 0.76, rFbm(p * 0.55 + 311.0)) * smoothstep(0.42, 0.7, rFbm(p * 0.04 + 313.0)) * (1.0 - dirtM) * (1.0 - concM);
    diffuseColor.rgb *= 1.0 - 0.16 * potCity * rAA(p.x * 0.55);
    rH -= potCity * 0.02 * rAA(p.x * 0.55);
    // OVERHAUL PHASE 1 (§16/§21): standing-water puddle spots on
    // paved asphalt — dark, near-mirror roughness so they catch
    // sky/lamp reflections like the wet-road reference; stronger
    // and larger as uWet rises. Parametric dressing, screen-faded.
    float puddleP1 = smoothstep(0.72 - uWet * 0.10, 0.82 - uWet * 0.10, rFbm(p * 0.10 + 439.0)) * smoothstep(0.45, 0.72, rFbm(p * 0.03 + 443.0)) * (1.0 - dirtM) * (1.0 - concM);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.5, puddleP1 * (0.45 + uWet * 0.4));
    rRough = mix(rRough, 0.06, puddleP1 * (0.55 + uWet * 0.4));
    rH -= puddleP1 * 0.008;
    // Tar-sealed cracks (glossy black seams) distinct from the
    // matte crack network above.
    float tarN = abs(rFbm(p * 0.55 + 419.0) - 0.5);
    float tarSeam = (1.0 - smoothstep(0.0, 0.028, tarN)) * smoothstep(0.45, 0.75, rFbm(p * 0.04 + 421.0)) * (1.0 - dirtM);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.03, 0.03), tarSeam * 0.7 * rAA(p.x * 0.55));
    rRough = mix(rRough, 0.3, tarSeam * 0.6);
    // ROUND 87: straight-edged rectangular repair patches (mirrors
    // stylised roads) with tar borders + fresher, glossier fill.
    vec2 patchCell = floor(p / 7.0);
    float patchOn = step(0.82, rHash(patchCell + 461.0)) * (1.0 - dirtM) * (1.0 - concM);
    if (patchOn > 0.001) {
      vec2 pf2 = fract(p / 7.0);
      vec2 pOrg = vec2(0.15 + 0.3 * rHash(patchCell + 463.0), 0.15 + 0.3 * rHash(patchCell + 467.0));
      vec2 pSize = vec2(0.35 + 0.3 * rHash(patchCell + 479.0), 0.3 + 0.3 * rHash(patchCell + 487.0));
      vec2 pIn = smoothstep(pOrg - 0.012, pOrg + 0.012, pf2) * (1.0 - smoothstep(pOrg + pSize - 0.012, pOrg + pSize + 0.012, pf2));
      float patchRect = pIn.x * pIn.y * patchOn;
      vec2 pEdge = smoothstep(pOrg - 0.035, pOrg - 0.012, pf2) * (1.0 - smoothstep(pOrg + pSize + 0.012, pOrg + pSize + 0.035, pf2));
      float patchBorder = max(pEdge.x * pEdge.y - patchRect, 0.0) * patchOn;
      diffuseColor.rgb *= 1.0 - 0.16 * patchRect;
      rRough = mix(rRough, 0.55, patchRect * 0.6);
      rH -= patchRect * 0.008;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.03, 0.03), patchBorder * 0.8);
      rRough = mix(rRough, 0.3, patchBorder * 0.6);
    }
  `,
  pavers: /* glsl */ `
    vec2 p = vWPos.xz / 0.42;
    vec2 cell = floor(p);
    p.x += mod(cell.y, 2.0) * 0.5;
    vec2 f = fract(p);
    float grout = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float g = mix(1.0, smoothstep(0.02, 0.07, grout), rAA(p.x));
    diffuseColor.rgb *= mix(0.62, 1.0, g) * (0.88 + 0.22 * rHash(floor(p))) * (0.9 + 0.15 * rFbm(vWPos.xz * 0.3));
    diffuseColor.rgb *= 1.0 - 0.3 * uWet;
    rRough = mix(0.85, 0.35, uWet);
    rH = g * 0.02;
  `,
  greens: /* glsl */ `
    vec2 p = vWPos.xz;
    float greenness = diffuseColor.g - max(diffuseColor.r, diffuseColor.b);
    // Park lawns (exact park area colour) get mow stripes, as in the stylised view.
    float parkMask = 1.0 - smoothstep(0.04, 0.09, distance(diffuseColor.rgb, ${lin3('#82bf5f')}));
    // Vegetation Round 1: scrub/forest floor (exact forest area
    // colour) separates from lawn and field — deeper shade, coarser
    // mottle, leaf-litter speckle. Field season tints stay clear of
    // this mask (pinned by test), as in the stylised ground shader.
    float scrubMask = 1.0 - smoothstep(0.015, 0.05, distance(diffuseColor.rgb, ${lin3('#639f4b')}));
    // REALISM ROUND 4: mapped orchards/vineyards (exact sub colours) get
    // planted rows, as in the stylised ground shader.
    float plantMask = 1.0 - smoothstep(0.015, 0.05, min(distance(diffuseColor.rgb, ${lin3('#7da653')}), distance(diffuseColor.rgb, ${lin3('#8aa84b')})));
    if (greenness > 0.05) {
      // Lawn: two scales of colour variation, dry patches, blade grain.
      float n = rFbm(p * 0.12);
      vec3 lush = vec3(0.13, 0.25, 0.05), dry = vec3(0.32, 0.33, 0.13);
      // ROUND 95: soaked grass re-greens (dry drift fades with uWet).
      vec3 grass = mix(lush, dry, smoothstep(0.45, 0.8, rFbm(p * 0.035 + 7.0)) * 0.7 * (1.0 - uWet * 0.85));
      grass *= 0.75 + 0.5 * n;
      // Fields (non-park, non-scrub green): a touch drier in patches
      // than kept lawn (parametric season character, not crop state).
      float fieldM = (1.0 - parkMask) * (1.0 - scrubMask);
      grass = mix(grass, grass * vec3(1.10, 1.0, 0.78), fieldM * smoothstep(0.5, 0.85, rFbm(p * 0.05 + 43.0)) * 0.5);
      // Scrub/forest floor: deep shade green, coarse mottle.
      vec3 scrub = vec3(0.07, 0.15, 0.04) * (0.7 + 0.6 * rFbm(p * 0.22 + 31.0));
      grass = mix(grass, scrub, scrubMask * 0.85);
      float blade = mix(0.5, rNoise(p * 16.0), rAA(p.x * 16.0));
      grass *= 1.0 + (rNoise(p * 42.0) - 0.5) * 0.12 * rAA(p.x * 42.0);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.45, grass, 0.75) * (0.85 + 0.3 * blade);
      float litter = step(0.86, rHash(floor(p * 6.0) + 37.0));
      diffuseColor.rgb *= 1.0 - litter * 0.14 * scrubMask * rAA(p.x * 6.0);
      // DETAIL ROUND 6: worn desire-path streaks across green ground
      // (pale, foot-worn lines) and leaf litter clustered where the
      // ground stays damp — not only in scrub.
      float dampG = smoothstep(0.58, 0.88, rFbm(p * 0.055 + 41.0));
      float litterG = step(0.88, rHash(floor(p * 6.0) + 109.0)) * dampG;
      diffuseColor.rgb *= 1.0 - litterG * 0.10 * rAA(p.x * 6.0);
      vec2 pd1 = vec2(dot(p, vec2(0.83, 0.55)), dot(p, vec2(-0.55, 0.83)));
      vec2 pd2 = vec2(dot(p, vec2(0.55, -0.83)), dot(p, vec2(0.83, 0.55)));
      float pathStreak = max(smoothstep(0.62, 0.86, rNoise(vec2(pd1.x * 0.05, pd1.y * 0.9) + 103.0)), smoothstep(0.62, 0.86, rNoise(vec2(pd2.x * 0.05, pd2.y * 0.9) + 107.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.05, 0.80), pathStreak * 0.30);
      diffuseColor.rgb *= mix(1.0, 0.93 + 0.12 * (0.5 + 0.5 * sin(p.x * 2.62)), parkMask);
      // REALISM ROUND 4: plantation rows (~4 m spacing, AA-faded).
      float rowCoord = p.x * 0.25;
      float rows = mix(0.5, 0.5 + 0.5 * sin(rowCoord * 6.2831), rAA(rowCoord));
      diffuseColor.rgb *= mix(1.0, 0.90 + 0.16 * rows, plantMask);

      // ROUND 133 crop-stage fields (mirrors stylised ground,
      // cropStageFor): planted rows / stubble / fallow cells.
      float cropFieldM = fieldM * (1.0 - plantMask);
      if (cropFieldM > 0.001) {
        vec2 cropCell = floor(p / 48.0);
        float cropH = rHash(cropCell + 311.0);
        float cropRows = step(cropH, 0.34) * (1.0 - 0.35 * uWet);
        float cropStubble = step(0.34, cropH) * step(cropH, 0.52) * (1.0 - 0.75 * uWet);
        float cropFallow = step(0.52, cropH) * step(cropH, 0.64) * (1.0 - 0.7 * uWet);
        float cropAng = floor(fract(cropH * 7.31) * 4.0) * 0.7854;
        float cropCoord = dot(p, vec2(cos(cropAng), sin(cropAng))) * 1.4;
        float cropRow = mix(0.5, 0.5 + 0.5 * sin(cropCoord * 6.2831), rAA(cropCoord));
        float cropFade = clamp(1.0 - length(vViewPosition) / 220.0, 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, 0.88 + 0.20 * cropRow, cropFieldM * cropRows * cropFade);
        float stubSpeck = mix(0.14, step(0.80, rHash(floor(p * 7.0) + 313.0)), rAA(p.x * 7.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.23, 0.11),
          cropFieldM * cropStubble * (0.35 + 0.45 * stubSpeck) * cropFade);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.14, 0.08),
          cropFieldM * cropFallow * 0.55 * (0.7 + 0.3 * rFbm(p * 0.2 + 317.0)));
      }
      // REALISM ROUND 10: dew sparkle — sparse hash glints on grass
      // catch the sun/moon glitter light at grazing view angles
      // (view-dependent, AA-faded; strength rides uGlitterAmt so
      // overcast/night behaviour matches the water glitter).
      vec3 dewView = normalize(cameraPosition - vWPos);
      float dewSpec = pow(max(dot(dewView, reflect(-uGlitterDir, vec3(0.0, 1.0, 0.0))), 0.0), 8.0);
      float dew = step(0.965, rHash(floor(p * 24.0) + 211.0)) * dewSpec * uGlitterAmt;
      diffuseColor.rgb += vec3(0.9, 0.95, 1.0) * dew * 0.35 * rAA(p.x * 24.0);
      // ROUND 95 wet grass deepens/saturates + glossier when soaked
      // (same uWet dose as stylised ground/foliage/bark).
      if (uWet > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.84, 0.66), uWet * 0.55);
      rRough = mix(0.97, 0.55, uWet);
      rH = blade * 0.04;
    } else {
      // Plazas and car parks: concrete slabs.
      vec2 f = fract(p / 3.0);
      float joint = smoothstep(0.0, 0.015, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
      diffuseColor.rgb *= (0.8 + 0.3 * rFbm(p * 0.4)) * mix(0.75, 1.0, joint);
      // ROUND 95 rain splash rings on wet plaza paving.
      if (uWet > 0.001) {
        vec2 splashCell = floor(p * 3.0);
        float splashH = rHash(splashCell + 733.0);
        float splashPhase = fract(uTime * 1.4 + splashH * 7.0);
        float splashRing = (1.0 - smoothstep(0.0, 0.05, abs(length(fract(p * 3.0) - 0.5) - splashPhase * 0.42)))
          * (1.0 - splashPhase) * step(0.55, splashH);
        diffuseColor.rgb += vec3(0.10, 0.11, 0.11) * splashRing * uWet * rAA(p.x * 3.0)
          * clamp(1.0 - length(vViewPosition) / 90.0, 0.0, 1.0);
      }
      rRough = mix(0.9, 0.4, uWet);
      rH = joint * 0.02;
    }
  `,
  soil: /* glsl */ `
    vec2 p = vWPos.xz;
    float n = rFbm(p * 0.08);
    diffuseColor.rgb *= 0.7 + 0.45 * n;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.33, 0.27), 0.35 * rFbm(p * 0.5 + 9.0));
    // DETAIL ROUND 6: stones showing through bare earth + dry dust
    // drift, so the earth slab never reads as one flat tone.
    float stone = step(0.85, rHash(floor(p * 11.0) + 5.0));
    diffuseColor.rgb *= 1.0 + (stone - 0.5) * 0.14 * rAA(p.x * 11.0);
    rH += stone * 0.015;
    float dustDrift = smoothstep(0.55, 0.85, rFbm(p * 0.06 + 47.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.94), dustDrift * 0.35);
    rRough = 0.97;
    // ROUND 87: dry mud polygon cracks + litter/stone clusters
    // (mirrors stylised ground).
    float mudDry = smoothstep(0.5, 0.8, rFbm(p * 0.04 + 211.0));
    float mudCrackN = abs(rFbm(p * 1.5 + 223.0) - 0.5);
    float mudCrack = (1.0 - smoothstep(0.0, 0.03, mudCrackN)) * mudDry * rAA(p.x * 1.5);
    diffuseColor.rgb *= 1.0 - 0.20 * mudCrack;
    rH -= mudCrack * 0.012;
    float litterC = step(0.90, rHash(floor(p * 5.0) + 227.0)) * smoothstep(0.45, 0.75, rFbm(p * 0.07 + 229.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.15, 0.08), litterC * 0.5 * rAA(p.x * 5.0));
    float stoneC = step(0.92, rHash(floor(p * 8.0) + 233.0)) * smoothstep(0.5, 0.8, rFbm(p * 0.09 + 239.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.29, 0.26), stoneC * 0.55 * rAA(p.x * 8.0));
    rH += stoneC * 0.01;
    // ROUND 95 wet earth darkens + splash rings while soaked.
    if (uWet > 0.001) {
      diffuseColor.rgb *= 1.0 - uWet * 0.24;
      vec2 splashCell = floor(p * 3.0);
      float splashH = rHash(splashCell + 733.0);
      float splashPhase = fract(uTime * 1.4 + splashH * 7.0);
      float splashRing = (1.0 - smoothstep(0.0, 0.05, abs(length(fract(p * 3.0) - 0.5) - splashPhase * 0.42)))
        * (1.0 - splashPhase) * step(0.55, splashH);
      diffuseColor.rgb += vec3(0.10, 0.11, 0.11) * splashRing * uWet * rAA(p.x * 3.0)
        * clamp(1.0 - length(vViewPosition) / 90.0, 0.0, 1.0);
      rRough = mix(rRough, 0.5, uWet);
    }
    rH = rNoise(p * 5.0) * 0.03;
  `,
  concrete: /* glsl */ `
    vec2 p = vWPos.xz + vWPos.y * 0.7;
    float n = rFbm(p * 0.3);
    diffuseColor.rgb *= 0.78 + 0.3 * n;
    // Dark rain streaks running down vertical concrete.
    if (abs(vWNormal.y) < 0.5) diffuseColor.rgb *= 1.0 - 0.18 * smoothstep(0.55, 0.9, rNoise(vec2(dot(vWPos.xz, vec2(0.7, 0.7)) * 2.0, vWPos.y * 0.08)));
    rRough = 0.9;
    rH = rNoise(p * 6.0) * 0.02;
  `,
  foliage: /* glsl */ `
    vec2 p = vWPos.xz * 2.6 + vWPos.y * 1.9;
    // Vegetation Round 1: three leaf-cluster octaves + a fine sparkle
    // octave (screen-faded), per-tree hue drift from the instance
    // hash, and sun-warmed up-facing leaves over cool shaded
    // undersides (fake translucency feel). Parametric variation,
    // never a per-tree species claim.
    // ROUND 112 leaf-size variation per tree (mirrors stylised).
    p *= 0.72 + vFolHash * 0.62;
    float leaf = rNoise(p) * 0.45 + rNoise(p * 2.7) * 0.35 + rNoise(p * 6.1) * 0.2;
    float sparkle = rNoise(p * 13.0);
    diffuseColor.rgb *= 0.66 + 0.6 * leaf;
    diffuseColor.rgb *= 1.0 + (sparkle - 0.5) * 0.18 * rAA(p.x * 13.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.03, 0.74), smoothstep(0.62, 0.95, vFolHash) * 0.4);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.95, 0.80), (1.0 - smoothstep(0.05, 0.38, vFolHash)) * 0.4);
    // REALISM ROUND 3: dry condition — a per-instance hash subset of
    // trees carries straw-brown dry patches (mirrors the stylised
    // foliage patch; parametric, never a per-tree species claim).
    float dryH = fract(vFolHash * 7.31 + 0.173);
    float dry = smoothstep(0.80, 0.93, dryH) * smoothstep(0.45, 0.8, rNoise(p * 0.42 + dryH * 31.0)) * (1.0 - uWet * 0.75); // ROUND 95 rain re-greens
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.02, 0.55), dry * 0.55);
    float upW = smoothstep(-0.7, 0.9, vWNormal.y);
    diffuseColor.rgb *= mix(vec3(0.88, 0.94, 1.0), vec3(1.08, 1.04, 0.90), upW);
    // REALISM ROUND 9: backlight — looking toward the sun/moon through
    // a crown, leaves transmit light and glow warm (mirrors the
    // stylised foliage patch; uGlitterDir/Amt are the shared sun/moon
    // uniforms already assigned to surface materials).
    float rBack = pow(max(dot(normalize(vWPos - cameraPosition), uGlitterDir), 0.0), 3.0) * uGlitterAmt;
    diffuseColor.rgb *= 1.0 + rBack * 0.38;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.10, 0.82), rBack * 0.5);
    // ROUND 87: dry-leaf speckle + deep underside (mirrors stylised).
    float folSpeck = step(0.94, rHash(floor(vWPos.xz * 7.0) + floor(vWPos.y * 7.0))) * rAA(vWPos.x * 7.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.15, 0.55), folSpeck * 0.55);
    // ROUND 109 flowering subset (mirrors stylised foliage patch).
    float bloomH = fract(vFolHash * 11.17 + 0.419);
    float bloom = smoothstep(0.86, 0.94, bloomH)
      * smoothstep(0.55, 0.85, rNoise(p * 0.62 + bloomH * 47.0))
      * step(0.90, rHash(floor(vWPos.xz * 6.0) + floor(vWPos.y * 6.0)))
      * rAA(vWPos.x * 6.0) * (1.0 - uWet * 0.7);
    diffuseColor.rgb = mix(diffuseColor.rgb,
      mix(vec3(0.92, 0.82, 0.62), vec3(0.88, 0.58, 0.55), step(0.93, bloomH)), bloom * 0.5);
    diffuseColor.rgb *= mix(0.88, 1.0, smoothstep(-0.9, 0.1, vWNormal.y));
    // ROUND 91: leaf-cluster self-shadow — deep cool pockets
    // between clusters and a shaded grazing rim, so real crowns
    // read as leaf mass with depth, not a lit green surface.
    float cluster = rNoise(p * 1.35 + 17.0);
    diffuseColor.rgb *= mix(0.72, 1.06, smoothstep(0.25, 0.85, cluster));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.95, 0.9), (1.0 - smoothstep(0.25, 0.85, cluster)) * 0.5);
    float folRim = 1.0 - abs(dot(normalize(vWNormal), normalize(cameraPosition - vWPos)));
    diffuseColor.rgb *= 1.0 - smoothstep(0.65, 1.0, folRim) * 0.22;
    // ROUND 95 branch hints on the crown underside (dark limb
    // streaks seeded per tree) + wet foliage deepening.
    float folUnder = smoothstep(0.05, -0.45, vWNormal.y);
    if (folUnder > 0.001) {
      float limb = smoothstep(0.62, 0.9, rNoise(vec2(dot(vWPos.xz, vec2(0.83, 0.55)) * 1.6 + vFolHash * 41.0, vWPos.y * 0.35)));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.38, 0.30), limb * folUnder * 0.55);
    }
    // ROUND 112 new-growth flush on up-facing crown tops +
    // fruiting subset + wind leaf shimmer (mirror stylised).
    float flush = smoothstep(0.45, 0.9, vWNormal.y)
      * smoothstep(0.5, 0.82, rNoise(p * 0.7 + vFolHash * 67.0));
    diffuseColor.rgb = mix(diffuseColor.rgb,
      diffuseColor.rgb * vec3(1.24, 1.18, 0.72), flush * 0.4 * (1.0 - uWet * 0.5));
    float fruitH = fract(vFolHash * 13.73 + 0.523);
    float fruit = smoothstep(0.88, 0.95, fruitH)
      * smoothstep(0.45, 0.8, rNoise(p * 0.55 + fruitH * 53.0))
      * step(0.92, rHash(floor(vWPos.xz * 6.5) + floor(vWPos.y * 6.5)))
      * rAA(vWPos.x * 6.5) * (1.0 - smoothstep(0.3, 0.75, vWNormal.y))
      * (1.0 - uWet * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.55, 0.18), fruit * 0.65);
    float shimmer = rNoise(p * 2.0 + uTime * 2.2 + vFolHash * 29.0);
    diffuseColor.rgb *= 1.0 + (shimmer - 0.5) * 0.08
      * clamp(1.0 - length(vViewPosition) / 350.0, 0.0, 1.0);
    if (uWet > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.70, 0.84, 0.64), uWet * 0.6);
    rRough = mix(0.85, 0.5, uWet);
    rH = leaf * 0.35 + sparkle * 0.12;
  `,
  bark: /* glsl */ `
    // Vegetation Round 1: elongated vertical fissures + fine grain,
    // ground grime near the soil line.
    float fiss = rNoise(vec2((vWPos.x + vWPos.z) * 9.0, vWPos.y * 1.1));
    float grain = mix(0.5, rNoise(vec2((vWPos.x - vWPos.z) * 14.0, vWPos.y * 7.0)), rAA((vWPos.x - vWPos.z) * 14.0));
    diffuseColor.rgb *= 0.62 + 0.45 * fiss + 0.18 * grain;
    diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.7, vWPos.y));
    // ROUND 112 bark character (mirrors stylised): moss low on
    // the shaded flank, pale lichen patches, dark knot holes.
    float moss = (1.0 - smoothstep(0.15, 1.35, vWPos.y))
      * smoothstep(0.4, 0.75, rNoise(vec2((vWPos.x - vWPos.z) * 2.6, vWPos.y * 2.6)))
      * smoothstep(0.1, 0.6, -vWNormal.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.30, 0.12),
      moss * (0.4 + uWet * 0.35));
    float lichen = smoothstep(0.62, 0.85, rNoise(vec2((vWPos.x + vWPos.z) * 7.0, vWPos.y * 3.2) + 31.0))
      * smoothstep(0.25, 0.9, vWPos.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.55), lichen * 0.45);
    vec2 knotCell = vec2(floor((vWPos.x + vWPos.z) * 3.4), floor(vWPos.y * 1.6));
    float knot = step(0.93, rHash(knotCell + 47.0))
      * (1.0 - smoothstep(0.10, 0.24,
        length((vec2(fract((vWPos.x + vWPos.z) * 3.4), fract(vWPos.y * 1.6)) - 0.5) * vec2(1.0, 1.7))))
      * smoothstep(0.5, 1.1, vWPos.y);
    diffuseColor.rgb *= 1.0 - knot * 0.5;
    // ROUND 95 rain-soaked bark darkens, wettest at the root flare.
    diffuseColor.rgb *= 1.0 - uWet * mix(0.34, 0.18, smoothstep(0.0, 2.2, vWPos.y));
    rRough = mix(0.95, 0.6, uWet);
    rH = fiss * 0.08;
  `,
  paint: /* glsl */ `
    rRough = 0.32; rMetal = 0.12; // R104 dielectric paint, clearcoat-like env
  `,
  plain: '',
};
type Surface = keyof typeof SURFACES;

interface SurfaceOptions {
  roughness?: number;
  metalness?: number;
  envMapIntensity?: number;
}

/** A MeshStandardMaterial that mirrors `orig`'s parameters and adds the given procedural surface. */
export function surfaceMaterial(orig: THREE.Material, surface: Surface, o: SurfaceOptions = {}): THREE.MeshStandardMaterial {
  const src = orig as THREE.MeshLambertMaterial;
  const mat = new THREE.MeshStandardMaterial({
    color: src.color?.clone() ?? new THREE.Color(1, 1, 1),
    vertexColors: src.vertexColors,
    depthWrite: src.depthWrite,
    transparent: src.transparent,
    opacity: src.opacity,
    side: src.side,
    polygonOffset: src.polygonOffset,
    polygonOffsetFactor: src.polygonOffsetFactor,
    polygonOffsetUnits: src.polygonOffsetUnits,
    roughness: o.roughness ?? 0.85,
    metalness: o.metalness ?? 0,
    envMapIntensity: o.envMapIntensity ?? 1,
  });
  Object.assign(mat.userData, orig.userData);
  // The copied boolean would make patchCrownSway no-op on this fresh
  // material (the numeric sway params ride along for re-application).
  delete mat.userData.crownSwayPatched;
  // ROUND 87: same for the detail-mesh close-up patch (re-applied by
  // replacementFor over this fresh material).
  delete mat.userData.envDetailPatched;
  delete mat.userData.texPatched; // ROUND 89: re-applied below
  delete mat.userData.rootFlarePatched; // ROUND 95: re-applied below for bark
  delete mat.userData.clothFlutterPatched; // ROUND 120: re-applied for clotheslines
  delete mat.userData.wireSwayPatched; // ROUND 126: re-applied for overhead wires
  // Bazaar-core band (centre rides in the source material's userData from
  // the stylised patches): asphalt gets cracks/potholes, soil gets the
  // micro-detail treatment, inside the band only.
  const bzRoad = surface === 'asphalt' && !!orig.userData.bazaarRoad;
  const bzSoil = surface === 'soil' && !!orig.userData.bazaarGround;
  const bz = bzRoad || bzSoil;
  const mlRoad = surface === 'asphalt' && !!orig.userData.lanesRoad;
  const mlSoil = surface === 'soil' && !!orig.userData.lanesGround;
  const ml = mlRoad || mlSoil;
  const bsRoad = surface === 'asphalt' && !!orig.userData.busStationRoad;
  const bsSoil = surface === 'soil' && !!orig.userData.busStationGround;
  const bs = bsRoad || bsSoil;
  const muRoad = surface === 'asphalt' && !!orig.userData.municipalRoad;
  const muSoil = surface === 'soil' && !!orig.userData.municipalGround;
  const mu = muRoad || muSoil;
  const daRoad = surface === 'asphalt' && !!orig.userData.districtAdminRoad;
  const daSoil = surface === 'soil' && !!orig.userData.districtAdminGround;
  const da = daRoad || daSoil;
  // REALISM ROUND 3: contact AO (groundAO.ts) — ground/road surfaces
  // whose stylised source carries the AO uniforms sample the same
  // footprint distance field (the uniform objects are shared through
  // the copied userData, so CityScene sets them once for both modes).
  const aoU = (surface === 'soil' || surface === 'greens' || surface === 'asphalt' || surface === 'pavers')
    ? (orig.userData.groundAOUniforms as GroundAOUniforms | undefined)
    : undefined;
  // REALISM ROUND 7: water-damp field (groundAO.ts) — soil/greens
  // only, never asphalt/pavers (roads and bridges stay dry). The
  // uniform objects are shared through the copied userData exactly
  // like the AO ones, so CityScene sets them once for both modes.
  const dampU = (surface === 'soil' || surface === 'greens')
    ? (orig.userData.waterDampUniforms as WaterDampUniforms | undefined)
    : undefined;
  const code = SURFACES[surface] + (bzRoad ? BAZAAR_ASPHALT : bzSoil ? BAZAAR_SOIL : '') + (mlRoad ? LANES_ASPHALT : mlSoil ? LANES_SOIL : '') + (bsRoad ? BS_ASPHALT : bsSoil ? BS_SOIL : '') + (muRoad ? MU_ASPHALT : muSoil ? MU_SOIL : '') + (daRoad ? DA_ASPHALT : daSoil ? DA_SOIL : '') + (aoU ? groundAOSampleGLSL('vWPos.xz') : '') + (dampU ? waterDampSampleGLSL('vWPos.xz') + waterDampRoughGLSL('vWPos.xz') : '');
  if (code) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, realUniforms);
      if (aoU) Object.assign(shader.uniforms, aoU);
      if (dampU) Object.assign(shader.uniforms, dampU);
      if (bz || ml) {
        shader.uniforms.uBazaarCentre = { value: new THREE.Vector2(orig.userData.bazaarX as number, orig.userData.bazaarZ as number) };
        shader.uniforms.uBazaarRadius = { value: BAZAAR_RADIUS };
      }
      if (ml) {
        shader.uniforms.uLanesMin = { value: new THREE.Vector2(orig.userData.lanesMinX as number, orig.userData.lanesMinZ as number) };
        shader.uniforms.uLanesMax = { value: new THREE.Vector2(orig.userData.lanesMaxX as number, orig.userData.lanesMaxZ as number) };
      }
      if (bs) {
        shader.uniforms.uBsMin = { value: new THREE.Vector2(orig.userData.bsMinX as number, orig.userData.bsMinZ as number) };
        shader.uniforms.uBsMax = { value: new THREE.Vector2(orig.userData.bsMaxX as number, orig.userData.bsMaxZ as number) };
      }
      if (mu) {
        shader.uniforms.uMuMin = { value: new THREE.Vector2(orig.userData.muMinX as number, orig.userData.muMinZ as number) };
        shader.uniforms.uMuMax = { value: new THREE.Vector2(orig.userData.muMaxX as number, orig.userData.muMaxZ as number) };
        shader.uniforms.uMuCity = { value: new THREE.Vector3(orig.userData.muCityX as number, orig.userData.muCityZ as number, orig.userData.muCityR as number) };
        shader.uniforms.uMuMulti = { value: new THREE.Vector3(orig.userData.muMultiX as number, orig.userData.muMultiZ as number, orig.userData.muMultiR as number) };
      }
      if (da) {
        shader.uniforms.uDaMin = { value: new THREE.Vector2(orig.userData.daMinX as number, orig.userData.daMinZ as number) };
        shader.uniforms.uDaMax = { value: new THREE.Vector2(orig.userData.daMaxX as number, orig.userData.daMaxZ as number) };
      }
      injectVertex(shader);
      // Vegetation Round 1: foliage gets a per-instance hash varying
      // (instance-origin hash, deterministic) for per-tree hue drift.
      if (surface === 'foliage') {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vFolHash;')
          .replace('#include <project_vertex>', `#include <project_vertex>
      {
        float folHash = 0.5;
        #ifdef USE_INSTANCING
          vec2 folHp = fract(instanceMatrix[3].xz * vec2(0.1234, 0.0456) + 0.731);
          folHp += dot(folHp, folHp + 45.32);
          folHash = fract(folHp.x * folHp.y);
        #endif
        vFolHash = folHash;
      }`);
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}${aoU ? `\n${GROUND_AO_DECLS}` : ''}${dampU ? `\n${WATER_DAMP_DECLS}` : ''}${surface === 'foliage' ? '\nvarying float vFolHash;' : ''}${bz || ml || bs || mu || da ? '\nvarying vec2 vLocal;' : ''}${bz || ml ? '\nuniform vec2 uBazaarCentre;\nuniform float uBazaarRadius;' : ''}${ml ? '\nuniform vec2 uLanesMin;\nuniform vec2 uLanesMax;' : ''}${bs ? '\nuniform vec2 uBsMin;\nuniform vec2 uBsMax;' : ''}${mu ? '\nuniform vec2 uMuMin;\nuniform vec2 uMuMax;\nuniform vec3 uMuCity;\nuniform vec3 uMuMulti;' : ''}${da ? '\nuniform vec2 uDaMin;\nuniform vec2 uDaMax;' : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\nrRough = roughness; rMetal = metalness; rH = 0.0;\n{${code}}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rRough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rMetal;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nnormal = rBump(-vViewPosition, normal, rH * rFade());`);
      addFade(shader);
    };
    mat.customProgramCacheKey = () => `real133-${surface}${bz ? 'Bz' : ''}${ml ? 'Ml' : ''}${bs ? 'Bs' : ''}${mu ? 'Mu' : ''}${da ? 'Da' : ''}${aoU ? 'AOS' : ''}${dampU ? 'WDWR' : ''}${surface === 'greens' ? 'DW' : ''}`;
  // ROUND 89: real textures under the procedural real-mode surface.
  const texKind: Partial<Record<Surface, TexKindName>> = {
    asphalt: 'asphalt', pavers: 'plaster', greens: 'dirt', soil: 'soil',
    concrete: 'plaster', foliage: 'leaf', bark: 'bark',
  };
  if (texKind[surface]) patchTextureDetail(mat, texKind[surface]);
  }
  // ROUND 95: real-mode trunks root with the same buttress flare
  // as the stylised bark patch (vertex shader, zero new tris).
  if (surface === 'bark') patchRootFlare(mat);
  return mat;
}

function injectVertex(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
}

// Bump strength fades out with distance so far surfaces do not shimmer.
const FADE = /* glsl */ `float rFade() { return clamp(1.0 - length(vViewPosition) / 900.0, 0.0, 1.0); }`;

/**
 * River/lake water: deep blue-green with a little silt, small animated waves built from two
 * scrolling noise layers, sky reflections tinted blue (a grey sky alone made it look like
 * concrete), sun glints.
 */
export function waterMaterial(orig: THREE.Material): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: false,
    roughness: 0.04,
    metalness: 0,
    // Sky reflections carry the look of water; the scene-wide environment level is low.
    envMapIntensity: 2.4,
    depthWrite: (orig as THREE.MeshStandardMaterial).depthWrite,
  });
  // Animation Round 2: flowing water (aFlow attribute from the waterway
  // data) scrolls its wave pattern downstream; still water keeps the
  // original shimmer. Only the landscape water carries the flag/geometry.
  // Animation Round 3: cross-channel speed profile (aLat), eddy breakup,
  // bank/pier foam (aFoam baked at data bridge crossings) and drifting
  // depth-tint bands — the same treatment as the stylised water.
  const flow = orig.userData.waterFlow === 1;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, realUniforms);
    injectVertex(shader);
    if (flow) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aFlow;\nvarying vec2 vFlow;\nattribute float aLat;\nvarying float vLat;\nattribute float aFoam;\nvarying float vFoam;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFlow = aFlow;\nvLat = aLat;\nvFoam = aFoam;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}\n${WATER_TURBIDITY_GLSL}\n${FISH_RISE_GLSL}${flow ? '\nvarying vec2 vFlow;\nvarying float vLat;\nvarying float vFoam;' : ''}
        float waveH(vec2 p) {
          float t = uTime;
          ${flow ? `
          float fAmt = length(vFlow);
          if (fAmt > 0.01) {
            vec2 fd = vFlow / fAmt;
            vec2 fp = vec2(dot(p, fd), dot(p, vec2(-fd.y, fd.x)));
            // Cross-channel profile (geometry.ts flowProfileFor): fastest
            // mid-channel, slowest at the banks.
            float prof = 1.0 - 0.55 * vLat * vLat;
            // Slow eddies break up the scroll into patchy current.
            float eddy = 0.7 + 0.6 * rNoise(vec2(fp.x * 0.05 - t * 0.2 * fAmt, fp.y * 0.3));
            float flowH = rFbm(vec2(fp.x * 0.09 - t * 0.35 * fAmt * prof, fp.y * 0.3)) * 0.9
              + rNoise(vec2(fp.x * 0.55 - t * 1.1 * fAmt * prof, fp.y * 1.8)) * 0.25
              + rNoise(vec2(fp.x * 2.1 - t * 2.4 * fAmt * prof, fp.y * 6.0)) * 0.07;
            flowH *= eddy;
            // Churn at banks and bridge piers.
            float churn = smoothstep(0.68, 0.97, abs(vLat)) + vFoam;
            flowH += churn * rNoise(vec2(fp.x * 1.8 - t * 2.8 * fAmt * prof, fp.y * 7.0)) * 0.3;
            float stillH = rFbm(p * 0.09 + vec2(t * 0.03, t * 0.018)) * 0.9
              + rNoise(p * 0.55 + vec2(-t * 0.22, t * 0.15)) * 0.25
              + rNoise(p * 2.1 + vec2(t * 0.5, -t * 0.35)) * 0.07;
            return mix(stillH, flowH, clamp(fAmt, 0.0, 1.0));
          }` : ''}
          return rFbm(p * 0.09 + vec2(t * 0.03, t * 0.018)) * 0.9
            + rNoise(p * 0.55 + vec2(-t * 0.22, t * 0.15)) * 0.25
            + rNoise(p * 2.1 + vec2(t * 0.5, -t * 0.35)) * 0.07;
        }`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 p = vWPos.xz;
          float silt = rFbm(p * 0.01 + 5.0);
          diffuseColor.rgb = mix(vec3(0.03, 0.16, 0.26), vec3(0.07, 0.2, 0.2), silt);
          // REALISM ROUND 3: sun sparkle — small bright glints on the
          // ripple facets, distance-faded (mirrors the stylised water).
          float sparkle = smoothstep(0.8, 0.96, rNoise(p * 5.0 + vec2(uTime * 0.6, -uTime * 0.45))) * clamp(1.0 - length(vViewPosition) / 600.0, 0.0, 1.0);
          diffuseColor.rgb += vec3(0.4, 0.5, 0.55) * sparkle * 0.18;
          // ROUND 87: floating leaf litter flecks (mirrors stylised).
          vec2 leafP = p * 1.7 + vec2(uTime * 0.03, uTime * 0.017);
          float leafFleck = step(0.965, rHash(floor(leafP) + 241.0)) * rAA(leafP.x);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.13, 0.05), leafFleck * clamp(1.0 - length(vViewPosition) / 500.0, 0.0, 1.0) * 0.6);
          // ROUND 95 algae/duckweed on still water only (mirrors
          // stylised; flowing channels stay clear).
          ${flow ? 'float stillK = 1.0 - clamp(length(vFlow) * 4.0, 0.0, 1.0);' : 'float stillK = 1.0;'}
          if (stillK > 0.001) {
            float algae = smoothstep(0.52, 0.78, rFbm(p * 0.045 + vec2(uTime * 0.004, 0.0) + 811.0)) * stillK;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.11, 0.04), algae * 0.55);
            float duck = step(0.90, rHash(floor(p * 9.0) + 823.0)) * rAA(p.x * 9.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.17, 0.05), duck * algae * clamp(1.0 - length(vViewPosition) / 500.0, 0.0, 1.0) * 0.7);
          }
          // REALISM COMPLETION: reflected sky gradient + broad
          // sun/moon sheen path (mirrors the stylised water). The
          // env-map reflection stays; this adds the view-dependent
          // sky tone the env map alone washed out. Night dims via
          // the glitter amount (sun ~1, moon ≤0.4).
          vec3 vDirR = normalize(vWPos - cameraPosition);
          float fresR = pow(1.0 - abs(vDirR.y), 3.0);
          vec3 reflR = reflect(vDirR, vec3(0.0, 1.0, 0.0));
          // ROUND 95: reflect the LIVE sky (R92 fixed the stylised
          // water; real mode still mirrored hardcoded day-blue at
          // dusk/overcast/night). uSkyTop/Horizon ride realUniforms.
          vec3 skyR = mix(uSkyHorizon, uSkyTop, clamp(reflR.y * 1.6, 0.0, 1.0));
          skyR *= 0.2 + 0.8 * clamp(uGlitterAmt, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, skyR, fresR * 0.5);
          diffuseColor.rgb += vec3(0.28, 0.32, 0.36) * pow(max(dot(reflR, uGlitterDir), 0.0), 6.0) * uGlitterAmt * fresR;
          // ROUND 139 monsoon turbidity (mirrors stylised water):
          // rain-swollen flow runs muddy, still ponds murk
          // slightly, dry is exactly the old clear look; the mix
          // mutes reflection/sparkle as turbid water reflects less.
          float turb139 = r139Turbidity(uWet, ${flow ? 'clamp(length(vFlow) / 1.4, 0.0, 1.0)' : '0.0'});
          if (turb139 > 0.001) {
            float siltPatch = 0.65 + 0.55 * rFbm(p * 0.02 + vec2(uTime * 0.01, -uTime * 0.006) + 139.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.12, 0.06),
              clamp(turb139 * 0.7 * siltPatch, 0.0, 0.85));
          }
          // ROUND 147 fish rises (mirrors stylised water).
          float rise147 = r147FishRise(p, uTime,
            stillK * stillK * (1.0 - smoothstep(0.08, 0.55, uWet)));
          diffuseColor.rgb += vec3(0.20, 0.26, 0.28) * rise147
            * clamp(1.0 - length(vViewPosition) / 500.0, 0.0, 1.0) * 0.5;
          ${flow ? `
          // REALISM ROUND 6: shallow wet margin — darkens toward the
          // banks where the water runs thin over wet earth (foam below
          // still mixes over it). Mirrors the stylised water.
          diffuseColor.rgb *= 1.0 - 0.38 * smoothstep(0.78, 1.0, abs(vLat));
          // Animation Round 3: drifting depth-tint bands + foam streaks
          // along banks and around bridge piers (distance-faded).
          float fAmtC = length(vFlow);
          if (fAmtC > 0.01) {
            vec2 fdC = vFlow / fAmtC;
            vec2 fpC = vec2(dot(p, fdC), dot(p, vec2(-fdC.y, fdC.x)));
            float profC = 1.0 - 0.55 * vLat * vLat;
            float lvl = rNoise(vec2(fpC.x * 0.04 - uTime * 0.15 * fAmtC, fpC.y * 0.14));
            diffuseColor.rgb *= 0.88 + 0.24 * lvl;
            float foamFade = clamp(1.0 - length(vViewPosition) / 700.0, 0.0, 1.0);
            float foamN = rNoise(vec2(fpC.x * 1.2 - uTime * 2.2 * fAmtC * profC, fpC.y * 6.0)) * 0.6
              + rNoise(vec2(fpC.x * 3.0 - uTime * 3.8 * fAmtC * profC, fpC.y * 12.0)) * 0.4;
            float bankF = smoothstep(0.68, 0.97, abs(vLat));
            float foam = clamp(bankF * smoothstep(0.42, 0.72, foamN) * 0.8 + vFoam * smoothstep(0.3, 0.65, foamN), 0.0, 1.0) * foamFade;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.85, 0.9, 0.9), vec3(0.55, 0.48, 0.34), turb139 * 0.7), foam * 0.8); // R139 silt-stained foam
            // ROUND 95 sediment banks + current streaks + edge foam
            // line (mirrors stylised water).
            float sediment = smoothstep(0.45, 0.95, abs(vLat)) * (0.45 + 0.55 * rNoise(vec2(fpC.x * 0.05 - uTime * 0.10 * fAmtC, fpC.y * 0.22)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.15, 0.09), sediment * (0.38 + 0.4 * turb139) * foamFade); // R139
            float streak = smoothstep(0.58, 0.85, rNoise(vec2(fpC.x * 0.10 - uTime * 0.55 * fAmtC * profC, fpC.y * 2.6)));
            diffuseColor.rgb *= 1.0 + (streak - 0.5) * 0.16 * foamFade * profC;
            float edgeFoam = smoothstep(0.93, 0.995, abs(vLat)) * smoothstep(0.35, 0.7, foamN);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.87, 0.87), edgeFoam * foamFade * 0.55);
          }` : ''}
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 p = vWPos.xz;
          float e = 0.35;
          float hx = waveH(p + vec2(e, 0.0)) - waveH(p - vec2(e, 0.0));
          float hz = waveH(p + vec2(0.0, e)) - waveH(p - vec2(0.0, e));
          float k = 1.4 * clamp(1.0 - length(vViewPosition) / 2500.0, 0.25, 1.0);
          // ROUND 95 rain dimples on real water (stylised had them
          // since R92; real mode ignored uWet on the surface).
          float dimple = uWet * rNoise(p * 9.0 + vec2(uTime * 2.6, -uTime * 2.1));
          vec3 nW = normalize(vec3(-hx * k + (dimple - 0.5) * 0.08 * uWet, 1.0, -hz * k + (0.5 - dimple) * 0.06 * uWet));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          // REALISM ROUND 6: sun/moon glitter from the perturbed normal
          // (added to outgoingLight after the lighting pass).
          vec3 vDirW = normalize(cameraPosition - vWPos);
          vec3 hv = normalize(vDirW + uGlitterDir);
          rGlitter = pow(max(dot(nW, hv), 0.0), 180.0) * uGlitterAmt * clamp(1.0 - length(vViewPosition) / 900.0, 0.0, 1.0);
        }`,
      )
      // outgoingLight is declared after lights_fragment_end in this
      // three version, so the glitter lands just before opaque_fragment.
      .replace('#include <opaque_fragment>', 'outgoingLight += vec3(0.85, 0.92, 1.0) * rGlitter * 1.5;\noutgoingLight *= vec3(0.72, 0.92, 1.12);\n#include <opaque_fragment>');
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    addFade(shader);
  };
  mat.customProgramCacheKey = () => (flow ? 'real-waterR147F' : 'real-waterR147');
  return mat;
}

/**
 * Building facades and roofs: plaster with blotches and rain streaks, floor slabs, recessed
 * framed windows with reflective glass, shop fronts / rolling shutters on the ground floor,
 * AC units, curtain walls, brick, metal panels; flat concrete roofs with stains, corrugated
 * tôn (with rust) or clay tile on pitched roofs. Shares uNight/uSourceView/uSelected with the
 * stylised material so the rest of the app drives both the same way.
 */
export function buildingMaterial(orig: THREE.Material): THREE.MeshStandardMaterial {
  const uniforms = orig.userData.uniforms as { uNight: { value: number }; uSourceView: { value: number }; uSelected: { value: number }; uLit: { value: number } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: (orig as THREE.MeshLambertMaterial).flatShading });
  mat.userData.uniforms = uniforms;
  mat.userData.isBuildingMaterial = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uSourceView = uniforms.uSourceView;
    shader.uniforms.uSelected = uniforms.uSelected;
    shader.uniforms.uLit = uniforms.uLit;
    Object.assign(shader.uniforms, realUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${VERT_DECL}
        attribute float aSeed;
        attribute float aBid;
        uniform float uSelected;
        varying float vSelected;
        varying float vSeed;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        ${VERT_BODY}
        vSeed = aSeed;
        vSelected = abs(aBid - uSelected) < 0.5 ? 1.0 : 0.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${NOISE}
        uniform float uNight;
        uniform float uSourceView;
        uniform float uLit;
        varying float vSelected;
        varying float vSeed;
        float winMask; float winLit; vec3 winColor; float winBright; float spillLit;
        ${BUILDING_WET_GLSL}
        float box(vec2 f, vec2 a, vec2 b, float aa) {
          vec2 s = smoothstep(a - aa, a + aa, f) * (1.0 - smoothstep(b - aa, b + aa, f));
          return s.x * s.y;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Geometric normal from derivatives (prototype instances are scaled non-uniformly, #22).
        vec3 bN = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        // QUALITY ROUND 2: stable interpolated normal for tangents (see
        // buildings.ts — derivative normals jitter at world scale and
        // speckle every world-space pattern). bN remains for branch tests.
        vec3 sN = normalize(vWNormal);
        float code = floor(vSeed + 0.001);
        float src = mod(code, 4.0);
        float matCode = mod(floor(code / 4.0 + 0.001), 4.0);
        // DETAIL ROUND 1: archetype code (0 generic, 1 tube, 2 shophouse, 3 villa,
        // 4 apartment, 5 office, 6 civic, 7 industrial, 8 temple, 9 church).
        float archCode = floor(code / 16.0 + 0.001);
        // QUALITY ROUND 2: snap the seed fraction to a 1/32 grid before
        // hashing (see buildings.ts — interpolated vSeed error otherwise
        // decorrelates every rHash per pixel).
        float rnd = fract(floor(fract(vSeed) * 32.0 + 0.5) / 32.0);
        rRough = 0.9; rMetal = 0.0; rH = 0.0;
        winMask = 0.0; winLit = 0.0; winColor = vec3(0.0); winBright = 0.3 + 0.7 * rHash(vWPos.xz * 0.37 + floor(vWPos.y / 3.3)); spillLit = 0.0;
        vec3 base = diffuseColor.rgb;
        if (uSourceView > 0.5) {
          base = src < 0.5 ? vec3(0.016, 0.61, 0.21) : src < 1.5 ? vec3(0.046, 0.25, 0.92) : src < 2.5 ? vec3(0.91, 0.37, 0.004) : vec3(0.33, 0.35, 0.40);
        }
        if (abs(bN.y) < 0.3) {
          // ---- Walls ----
          vec2 t = normalize(vec2(-sN.z, sN.x));
          float u = dot(vWPos.xz, t);
          float y = vWPos.y;
          // DETAIL ROUND 1: per-building window grid (same variation as the
          // stylised shader) so facades do not repeat one rhythm city-wide.
          float cellW = 2.7 + 1.3 * rHash(vec2(rnd * 7.0, 2.3)), cellH = 3.3;
          vec2 cell = vec2(floor(u / cellW), floor(y / cellH));
          vec2 f = vec2(fract(u / cellW), fract(y / cellH));
          float aa = clamp(fwidth(u / cellW) * 1.2, 0.002, 0.2);
          float r = rHash(cell + rnd * 97.0);
          // REALISM ROUND 11: living windows — same slow lit-threshold
          // wobble as the stylised shader, so windows near the lit share
          // switch on/off through the evening. Only the winLit steps
          // below use rLit; the shutter split keeps plain r.
          float rLit = r + 0.05 * sin(uTime * 0.021 + r * 47.0);
          bool glassWall = matCode > 0.5 && matCode < 1.5;
          bool ground = cell.y < 0.5 && !glassWall;
          // Archetype-aware ground floor: shophouses (and a hash share of tube
          // houses — the bazaar frontages) keep shopfronts; houses get a door
          // and windows; industrial sheds get a wide shutter door.
          bool shopFront = archCode > 1.5 && archCode < 2.5
            || (archCode > 0.5 && archCode < 1.5 && rHash(vec2(rnd * 31.0, 4.7)) < 0.4);
          bool shedDoor = archCode > 6.5 && archCode < 7.5;
          float doorCell = (ground && !shopFront) ? step(0.3, rHash(vec2(cell.x * 5.0, rnd * 19.0))) : 0.0;
          // Plaster: large blotches, fine grain, rain streaks under every slab, splash zone.
          float blot = rFbm(vec2(u, y) * 0.3 + rnd * 50.0);
          float grain = mix(0.5, rNoise(vec2(u, y) * 11.0), rAA(u * 11.0));
          base *= 0.84 + 0.24 * blot;
          float streak = smoothstep(0.55, 0.92, rNoise(vec2(u * 1.3, cell.y + rnd * 7.0))) * (1.0 - f.y);
          base *= 1.0 - 0.2 * streak;
          base *= mix(0.72, 1.0, smoothstep(0.0, 1.4, y));
          rH += grain * 0.012;
          // DETAIL ROUND 6: plinth — darker base band with a raised lip
          // (windows/doors drawn below paint over it where they sit).
          float plinth = 1.0 - smoothstep(0.42, 0.5, y);
          base *= 1.0 - 0.24 * plinth;
          float plinthLip = smoothstep(0.48, 0.52, y) * (1.0 - smoothstep(0.52, 0.58, y));
          base *= 1.0 + 0.06 * plinthLip;
          rH += plinthLip * 0.02;
          if (matCode > 1.5 && matCode < 2.5) {
            // Exposed brick with mortar joints. QUALITY ROUND 2: fade the
            // per-brick hash to its mean with the same AA factor as the
            // mortar, so courses don't alias into dots at mid-distance.
            vec2 bp = vec2(u / 0.25, y / 0.075);
            bp.x += mod(floor(bp.y), 2.0) * 0.5;
            vec2 bf = fract(bp);
            float bAA2 = rAA(bp.y) * rAA(bp.x);
            float mortar = mix(0.85, smoothstep(0.0, 0.08, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y) * 3.0)), bAA2);
            base = mix(vec3(0.55, 0.53, 0.5), mix(vec3(0.42, 0.14, 0.07), vec3(0.55, 0.22, 0.12), mix(0.5, rHash(floor(bp)), bAA2)), mortar);
            rH += mortar * 0.03;
          } else if (matCode > 2.5) {
            // Metal cladding panels with vertical seams.
            float seam = smoothstep(0.0, 0.04, abs(fract(u / 0.6) - 0.5) * 2.0);
            base = mix(base, vec3(0.42, 0.45, 0.49), 0.65) * mix(0.7, 1.0, seam);
            rMetal = 0.7; rRough = 0.35;
            rH += seam * 0.01;
          }
          if (glassWall) {
            // Curtain wall: spandrel band at each slab, aluminium mullions, mirror-like glass.
            float mull = 1.0 - box(vec2(fract(u / 1.6), f.y), vec2(0.03, 0.0), vec2(0.97, 1.0), aa * 2.0);
            float spandrel = 1.0 - smoothstep(0.1, 0.12, f.y);
            vec3 glass = mix(vec3(0.10, 0.17, 0.21), vec3(0.16, 0.22, 0.25), rHash(vec2(cell.y, rnd)));
            glass = mix(rGlass(glass) * vec3(0.75, 0.9, 1.0), glass, uNight);
            base = mix(glass, vec3(0.3, 0.32, 0.34), max(mull, spandrel * 0.8));
            float isGlass = (1.0 - mull) * (1.0 - spandrel);
            rMetal = mix(0.6, 0.0, isGlass); rRough = mix(0.35, 0.1, isGlass);
            rH += mull * 0.04;
            winMask = isGlass;
            winLit = step(rLit, uLit * 1.25) * (1.0 - step(0.82, rHash(vec2(cell.y, rnd * 31.0))));
            winColor = mix(vec3(1.0, 0.85, 0.6), vec3(0.9, 0.95, 1.0), step(0.5, rHash(cell.yx)));
          } else if (ground && shopFront) {
            // Ground floor: open shop fronts and rolling shutters (cửa cuốn).
            float m = box(f, vec2(0.05, 0.0), vec2(0.95, 0.82), aa);
            if (r < 0.45) {
              float ribs = 0.5 + 0.5 * sin(y * 6.2831 / 0.09) * rAA(y / 0.09);
              vec3 shutter = mix(vec3(0.62, 0.63, 0.64), vec3(0.25, 0.4, 0.55), step(0.3, r));
              base = mix(base, shutter * (0.85 + 0.15 * ribs), m);
              rMetal = mix(rMetal, 0.6, m); rRough = mix(rRough, 0.45, m);
              rH += m * ribs * 0.008 - m * 0.05;
            } else {
              vec3 inside = mix(vec3(0.22, 0.18, 0.14), vec3(0.45, 0.38, 0.3), rNoise(vec2(u * 2.0, y * 3.0)));
              base = mix(base, inside, m);
              rRough = mix(rRough, 0.1, m);
              base = mix(base, mix(rGlass(inside), inside, uNight), m * 0.6);
              // Shops stay lit in the evening, most close late at night.
              winMask = m; winLit = step(rLit, 0.2 + uLit * 1.6); winColor = vec3(1.0, 0.8, 0.55);
            }
            // Sign board above the opening.
            float sign = box(f, vec2(0.05, 0.84), vec2(0.95, 0.97), aa) * step(0.35, rHash(cell + 3.1));
            vec3 signCol = vec3(rHash(cell + 1.0), rHash(cell + 2.0), rHash(cell + 4.0));
            base = mix(base, signCol * 0.8 + 0.1, sign);
            rH += sign * 0.06;
          } else {
            // Upper floors (and house ground floors): slab ledge, recessed framed
            // windows with reflective glass, AC units.
            float ledge = 1.0 - smoothstep(0.05, 0.075, f.y);
            base *= 1.0 + 0.08 * ledge;
            rH += ledge * 0.05;
            float hw = mix(0.2, 0.32, rHash(vec2(rnd, 1.7)));
            float winTop = archCode > 5.5 && archCode < 6.5 ? 0.9 : 0.78 + 0.1 * rHash(vec2(rnd * 13.0, 6.7));
            vec2 a0 = vec2(0.5 - hw, 0.3), a1 = vec2(0.5 + hw, winTop);
            float frame = box(f, a0 - vec2(0.035, 0.03), a1 + vec2(0.035, 0.03), aa);
            float win = box(f, a0, a1, aa);
            // DETAIL ROUND 1: blank wall cells (stairwells, party walls); sheds
            // are mostly blank. House ground-floor door cells draw a door below.
            float blankP = shedDoor ? 0.55 : 0.10;
            float hasWin = step(blankP, rHash(cell * 1.3 + rnd * 23.0));
            win *= hasWin * (1.0 - doorCell);
            frame *= hasWin * (1.0 - doorCell);
            float sill = box(f, vec2(a0.x - 0.05, a0.y - 0.06), vec2(a1.x + 0.05, a0.y - 0.03), aa);
            vec3 frameCol = mix(vec3(0.85, 0.85, 0.82), vec3(0.2, 0.2, 0.22), step(0.6, rHash(vec2(rnd, 9.0))));
            base = mix(base, frameCol, (frame - win) * 0.9);
            base = mix(base, base * 1.12, sill);
            // Glass: dark with a hint of curtains, glossy, slightly metallic so it mirrors the sky.
            vec3 curtain = mix(vec3(0.55, 0.5, 0.42), vec3(0.3, 0.38, 0.45), rHash(cell + 7.0));
            vec3 glass = mix(vec3(0.05, 0.06, 0.07), curtain * 0.35, step(0.55, rHash(cell + 5.0)) * smoothstep(0.6, 0.9, f.y));
            glass = mix(rGlass(glass), glass, uNight);
            // DETAIL ROUND 6: glass gradient (sky at the top of the pane,
            // interior shadow at the bottom) and shaded side reveals.
            float gy = clamp((f.y - a0.y) / max(a1.y - a0.y, 0.01), 0.0, 1.0);
            glass *= 0.82 + 0.36 * gy;
            // REALISM COMPLETION: interior depth (mirrors the
            // stylised shader) — parallax back wall + hash furniture
            // blocks + floor band behind the pane, distance-faded.
            {
              vec2 wuv = vec2((f.x - a0.x) / max(a1.x - a0.x, 0.01), gy);
              vec3 vDirI = normalize(vWPos - cameraPosition);
              float parDen = max(dot(-vDirI, sN), 0.2);
              vec2 par = vec2(dot(vDirI.xz, t), vDirI.y) / parDen;
              vec2 buv = wuv + par * 0.32;
              vec3 room = mix(vec3(0.13, 0.10, 0.08), vec3(0.28, 0.23, 0.17), rHash(cell * 3.1 + rnd * 7.0));
              room *= 0.7 + 0.55 * clamp(buv.y, 0.0, 1.0);
              vec2 fp1 = vec2(0.15 + 0.5 * rHash(cell * 5.3 + rnd), 0.0);
              vec2 fs1 = vec2(0.25 + 0.3 * rHash(cell * 7.7 + rnd * 3.0), 0.35 + 0.3 * rHash(cell * 9.1 + rnd * 5.0));
              float furn = step(fp1.x, buv.x) * step(buv.x, fp1.x + fs1.x) * step(buv.y, fs1.y);
              room *= 1.0 - 0.45 * furn;
              // ROUND 94: interior side-wall shading + second block
              // (mirrors stylised; plain depth cues only).
              float sideWall = smoothstep(0.28, 0.0, min(buv.x, 1.0 - buv.x));
              room *= 1.0 - 0.38 * sideWall;
              vec2 fp2 = vec2(0.55 + 0.35 * rHash(cell * 11.3 + rnd * 5.0), 0.0);
              float furn2 = step(fp2.x, buv.x) * step(buv.x, fp2.x + 0.16) * step(buv.y, 0.3 + 0.25 * rHash(cell * 12.7 + rnd));
              room *= 1.0 - 0.35 * furn2;
              room = mix(room, vec3(0.08, 0.06, 0.04), smoothstep(0.22, 0.0, buv.y));
              float intFade = clamp(1.0 - length(vWPos - cameraPosition) / 160.0, 0.0, 1.0);
              float curtAmt = step(0.55, rHash(cell + 5.0)) * smoothstep(0.6, 0.9, f.y);
              glass = mix(glass, room, 0.5 * intFade * (1.0 - curtAmt));
            }
            // REALISM ROUND 3: open windows — a hash subset of panes read
            // as swung open: dark flat interior, no sky mirror, rough
            // (no gloss), never lit at night.
            float openWin = step(0.92, rHash(cell * 2.9 + rnd * 61.0));
            glass = mix(glass, vec3(0.03, 0.03, 0.04), openWin * 0.85);
            // ROUND 94: per-pane diagonal sky streak + dust foot
            // (mirrors stylised; neighbours never mirror identically).
            {
              vec2 guv = vec2((f.x - a0.x) / max(a1.x - a0.x, 0.01), gy);
              float gAng = 0.45 + 0.5 * rHash(cell * 4.7 + rnd * 83.0);
              float gOff = 0.25 + 0.6 * rHash(cell * 6.1 + rnd * 89.0);
              float gStreak = smoothstep(0.82, 1.0, 1.0 - abs(guv.x * gAng + guv.y * (1.0 - gAng) - gOff));
              float gFade = clamp(1.0 - length(vWPos - cameraPosition) / 180.0, 0.0, 1.0);
              glass += vec3(0.10, 0.12, 0.15) * gStreak * gFade * (1.0 - uNight) * (1.0 - openWin);
              float gDust = (1.0 - smoothstep(0.0, 0.22, guv.y)) * (0.3 + 0.7 * rHash(cell * 8.3 + rnd * 97.0));
              glass = mix(glass, glass * vec3(1.04, 0.98, 0.88) + vec3(0.025, 0.02, 0.012), gDust * 0.5 * gFade * (1.0 - uNight));
            }
            base = mix(base, glass, win);
            float sideRev = (1.0 - smoothstep(0.0, 0.05, min(f.x - a0.x, a1.x - f.x))) * win;
            base *= 1.0 - 0.2 * sideRev;
            rH -= sideRev * 0.01;
            rRough = mix(rRough, mix(0.12, 0.9, openWin), win);
            rH += (frame - win) * 0.015 + sill * 0.02;
            winMask = win;
            winLit = step(rLit, uLit) * (1.0 - step(0.82, rHash(vec2(cell.y, rnd * 31.0)))) * (1.0 - openWin);
            // REALISM ROUND 11: warm spill below lit windows (upper
            // floors only — shops spill onto the pavement, not the
            // facade, and glass walls have no sill to spill from).
            spillLit = winLit * (1.0 - doorCell) * (1.0 - smoothstep(0.0, 0.25, a0.y - f.y)) * step(f.y, a0.y)
              * smoothstep(a0.x - 0.02, a0.x + 0.02, f.x) * (1.0 - smoothstep(a1.x - 0.02, a1.x + 0.02, f.x));
            winColor = mix(vec3(1.0, 0.72, 0.42), vec3(0.9, 0.93, 1.0), step(0.8, rHash(cell.yx + rnd)));
            // DETAIL ROUND 1: iron window grills on a hash subset of buildings.
            float grillOn = step(0.45, rHash(vec2(rnd * 17.0, 8.9)));
            float lx = (f.x - a0.x) / max(a1.x - a0.x, 0.01);
            float ly = (f.y - a0.y) / max(a1.y - a0.y, 0.01);
            float bars = max(smoothstep(0.78, 0.92, fract(lx * 5.0)), (1.0 - smoothstep(0.03, 0.09, abs(ly - 0.5))) * 0.9);
            base = mix(base, vec3(0.10, 0.10, 0.11), bars * win * grillOn * 0.9);
            rH += bars * win * grillOn * 0.02;
            winBright *= 1.0 - 0.35 * bars * grillOn;
            // DETAIL ROUND 6: window joinery — centre mullion + transom
            // bar in the frame colour (thirds on a per-building hash).
            float mullV = (1.0 - smoothstep(0.015, 0.045, abs(lx - 0.5)))
              + step(0.6, rHash(vec2(rnd * 43.0, 5.1))) * (1.0 - smoothstep(0.015, 0.045, min(abs(lx - 0.33), abs(lx - 0.67))));
            float mullH = 1.0 - smoothstep(0.02, 0.05, abs(ly - 0.58));
            float mull = clamp(max(mullV, mullH), 0.0, 1.0) * win;
            base = mix(base, frameCol * 0.92, mull * 0.9);
            rH += mull * 0.012;
            winBright *= 1.0 - 0.25 * mull;
            // ROUND 87: open louvre shutters (mirrors stylised).
            float louvreOn = step(0.70, rHash(vec2(rnd * 53.0, 4.7))) * hasWin * (1.0 - doorCell);
            float louv = max(box(f, vec2(a0.x - 0.20, a0.y), vec2(a0.x - 0.06, a1.y), aa),
                             box(f, vec2(a1.x + 0.06, a0.y), vec2(a1.x + 0.20, a1.y), aa)) * louvreOn;
            float louvSlat = mix(0.5, fract(f.y * 16.0), rAA(f.y * 16.0));
            vec3 louvCol = mix(vec3(0.16, 0.32, 0.24), vec3(0.14, 0.26, 0.42), step(0.5, rHash(vec2(rnd * 59.0, 2.1))));
            louvCol = mix(louvCol, vec3(0.30, 0.20, 0.12), step(0.8, rHash(vec2(rnd * 59.0, 2.1))));
            base = mix(base, louvCol * (0.72 + 0.45 * louvSlat), louv * 0.92);
            rH += louv * 0.02;
            // Air-conditioner boxes beside some windows.
            float ac = box(f, vec2(0.84, 0.32), vec2(0.97, 0.5), aa) * step(0.7, rHash(cell + 11.0));
            base = mix(base, vec3(0.82, 0.82, 0.8), ac);
            rH += ac * 0.08;
            // DETAIL ROUND 1: house ground-floor door (framed, panelled; colour
            // per building) and the industrial wide shutter door.
            if (ground && doorCell > 0.5 && !shedDoor) {
              float dFrame = box(f, vec2(0.33, 0.0), vec2(0.67, 0.78), aa);
              float dLeaf = box(f, vec2(0.38, 0.0), vec2(0.62, 0.74), aa);
              float dPick = rHash(vec2(rnd * 29.0, 1.9));
              vec3 doorCol = dPick < 0.45 ? vec3(0.20, 0.13, 0.08) : dPick < 0.65 ? vec3(0.10, 0.22, 0.45) : dPick < 0.85 ? vec3(0.10, 0.30, 0.18) : vec3(0.35, 0.10, 0.12);
              base = mix(base, vec3(0.78, 0.75, 0.68), dFrame * 0.9);
              base = mix(base, doorCol, dLeaf * 0.95);
              float seam = (1.0 - smoothstep(0.0, 0.02, abs(f.x - 0.5))) * dLeaf;
              base *= 1.0 - 0.25 * seam;
              // ROUND 94: door hardware + reveal + kick + transom
              // (mirrors stylised).
              float dReveal = (1.0 - smoothstep(0.0, 0.035, min(f.x - 0.38, 0.62 - f.x))) * dLeaf;
              base *= 1.0 - 0.28 * dReveal;
              float dHandle = (1.0 - smoothstep(0.0, 0.018, abs(abs(f.x - 0.5) - 0.045)))
                * (1.0 - smoothstep(0.0, 0.035, abs(f.y - 0.34))) * dLeaf;
              base = mix(base, vec3(0.55, 0.52, 0.46), dHandle * 0.9);
              float dHinge = (1.0 - smoothstep(0.0, 0.016, min(f.x - 0.38, 0.62 - f.x)))
                * min(1.0, (1.0 - smoothstep(0.0, 0.03, abs(f.y - 0.14)))
                  + (1.0 - smoothstep(0.0, 0.03, abs(f.y - 0.58)))) * dLeaf;
              base = mix(base, vec3(0.2, 0.19, 0.18), dHinge * 0.85);
              float kick = step(f.y, 0.09) * dLeaf;
              base = mix(base, base * 0.72 + vec3(0.04), kick * 0.8);
              float transom = box(f, vec2(0.38, 0.755), vec2(0.62, 0.83), aa);
              float transomSlat = mix(0.5, fract(f.y * 90.0), rAA(f.y * 90.0));
              base = mix(base, vec3(0.14, 0.13, 0.12) * (0.7 + 0.6 * transomSlat), transom * 0.9);
              rH += dFrame * 0.03 - dLeaf * 0.02 + dHandle * 0.01;
              rRough = mix(rRough, 0.6, dLeaf);
            }
            if (ground && shedDoor) {
              float m = box(f, vec2(0.08, 0.0), vec2(0.92, 0.8), aa);
              float ribs = 0.5 + 0.5 * sin(y * 6.2831 / 0.09) * rAA(y / 0.09);
              base = mix(base, vec3(0.45, 0.47, 0.5) * (0.85 + 0.15 * ribs), m);
              rMetal = mix(rMetal, 0.6, m); rRough = mix(rRough, 0.5, m);
              rH += m * ribs * 0.008 - m * 0.04;
            }
          }
          // DETAIL ROUND 1: peeling paint — coat failed to bare plaster in
          // patches (never over glass, never on brick/glass walls).
          if (matCode < 1.5 || matCode > 2.5) {
            if (!glassWall) {
              float peelAmt = 0.55 * rHash(vec2(rnd * 23.0, 9.4));
              float peel = smoothstep(0.66, 0.82, rFbm(vec2(u, y) * 0.45 + rnd * 41.0)) * peelAmt;
              base = mix(base, vec3(0.60, 0.57, 0.50), peel * (1.0 - winMask));
              rH -= peel * 0.01;
              // DETAIL ROUND 6: algae/moss low on damp walls and pale
              // efflorescence (salt bloom) patches — never over glass.
              float algae = (1.0 - smoothstep(0.0, 1.1, y)) * smoothstep(0.55, 0.8, rFbm(vec2(u, y) * 0.5 + rnd * 77.0));
              base = mix(base, base * vec3(0.72, 0.86, 0.66), algae * 0.5 * (1.0 - winMask));
              rRough = mix(rRough, 0.98, algae * 0.5);
              float effl = smoothstep(0.68, 0.85, rFbm(vec2(u, y) * 0.28 + rnd * 91.0));
              base = mix(base, vec3(0.55, 0.54, 0.50), effl * 0.3 * (1.0 - winMask));
              // ROUND 87: painted floor band (mirrors stylised).
              float bandOn = step(0.74, rHash(vec2(rnd * 67.0, 6.3)));
              float band = smoothstep(0.80, 0.83, f.y) * (1.0 - smoothstep(0.90, 0.93, f.y)) * bandOn;
              vec3 bandCol = mix(vec3(0.08, 0.38, 0.40), vec3(0.42, 0.12, 0.14), step(0.45, rHash(vec2(rnd * 71.0, 3.9))));
              bandCol = mix(bandCol, vec3(0.62, 0.42, 0.14), step(0.8, rHash(vec2(rnd * 71.0, 3.9))));
              base = mix(base, bandCol * (0.85 + 0.3 * rFbm(vec2(u, y) * 0.4 + rnd * 50.0)), band * 0.75 * (1.0 - winMask));
              // ROUND 113 facade furniture/wear (mirrors stylised):
              // mosquito-mesh panes, plain meter box + conduit,
              // repaint patch. Parametric only, never lettering.
              float meshOn = step(0.55, rHash(vec2(rnd * 113.0, 4.7)));
              float meshGrid = step(0.5, fract(u * 55.0)) * step(0.5, fract(y * 55.0));
              base *= 1.0 - 0.22 * winMask * meshOn * meshGrid * rAA(u * 55.0);
              float meterOn = step(0.45, rHash(vec2(rnd * 127.0, 8.3)));
              float meterU = fract(u / 7.0 + rnd * 3.1) * 7.0;
              float meterBox = step(0.25, meterU) * step(meterU, 0.62)
                * step(1.15, y) * step(y, 1.72) * meterOn;
              base = mix(base, vec3(0.05, 0.055, 0.06), meterBox * (1.0 - winMask) * 0.9);
              rRough = mix(rRough, 0.55, meterBox);
              float conduit = (1.0 - smoothstep(0.0, 0.025, abs(meterU - 0.44)))
                * step(1.72, y) * meterOn;
              base *= 1.0 - 0.35 * conduit * (1.0 - winMask);
              float repaintOn = step(0.6, rHash(vec2(rnd * 131.0, 2.1)));
              vec2 rp = vec2(fract(u / 9.0 + rnd * 5.7), fract(y / 6.6 + rnd * 2.3));
              float repaint = step(0.15, rp.x) * step(rp.x, 0.55)
                * step(0.2, rp.y) * step(rp.y, 0.62) * repaintOn;
              base = mix(base, base * 1.16 + vec3(0.012), repaint * (1.0 - winMask) * 0.8);
            }
          }
        } else if (bN.y > 0.97) {
          // ---- Flat roofs: weathered concrete, damp stains, waterproofing patches ----
          vec2 p = vWPos.xz;
          float n = rFbm(p * 0.25 + rnd * 40.0);
          base = mix(base, vec3(0.5, 0.49, 0.46), 0.55) * (0.72 + 0.4 * n);
          float stain = smoothstep(0.55, 0.75, rFbm(p * 0.08 + rnd * 13.0));
          base = mix(base, base * vec3(0.55, 0.58, 0.5), stain * 0.7);
          float membrane = smoothstep(0.7, 0.72, rFbm(p * 0.05 + 21.0)) * step(0.5, rnd);
          base = mix(base, vec3(0.35, 0.36, 0.38), membrane);
          // DETAIL ROUND 1: weathered black-grey flat roofs (very common in the
          // catalogue) — per-building dark variant.
          float darkRoof = step(0.55, rHash(vec2(floor(vSeed * 3.0), 5.9)));
          base = mix(base, base * 0.55 + vec3(0.05), darkRoof * 0.6);
          // DETAIL ROUND 6: expansion joints + per-building roof tint
          // variety (warm grey / cool grey / faint red-oxide wash).
          vec2 rj = fract(p / 3.0);
          float rJoint = smoothstep(0.0, 0.03, min(min(rj.x, 1.0 - rj.x), min(rj.y, 1.0 - rj.y)));
          base *= mix(0.78, 1.0, rJoint);
          rH -= (1.0 - rJoint) * 0.015;
          float roofTint = rHash(vec2(floor(vSeed * 5.0), 7.7));
          base = mix(base, base * vec3(1.07, 0.98, 0.86), step(0.62, roofTint) * 0.5);
          base = mix(base, base * vec3(0.91, 0.97, 1.06), (1.0 - step(0.30, roofTint)) * 0.5);
          // ROUND 113 red-oxide terrace tiles on a subset of flat
          // roofs (mirrors stylised), AA-faded.
          float terraceOn = step(0.62, rHash(vec2(rnd * 137.0, 6.9)));
          vec2 tt = p / 0.32;
          float ttCheck = mod(floor(tt.x) + floor(tt.y), 2.0);
          vec3 ttCol = mix(vec3(0.16, 0.055, 0.03), vec3(0.24, 0.085, 0.045), ttCheck)
            * (0.85 + 0.3 * rFbm(p * 0.5 + rnd * 60.0));
          base = mix(base, ttCol, terraceOn * rAA(tt.x) * 0.75);
          rRough = mix(0.95, 0.3, uWet);
          rH = rNoise(p * 6.0) * 0.03;
        } else {
          // ---- Pitched roofs ----
          vec2 d = normalize(sN.xz);
          vec2 across = vec2(-d.y, d.x);
          float a = dot(vWPos.xz, across);
          float s = dot(vWPos.xz, d);
          float redness = base.r - base.b;
          if (redness > 0.18 && base.r > 0.35) {
            // Clay tiles: overlapping rows, each tile slightly different.
            vec2 tp = vec2(a / 0.22, s / 0.3);
            tp.x += mod(floor(tp.y), 2.0) * 0.5;
            vec2 tf = fract(tp);
            base *= 0.8 + 0.35 * rHash(floor(tp)) ;
            float tileAA = rAA(tp.y);
            base *= mix(0.83, mix(0.65, 1.0, tf.y) * mix(0.85, 1.0, smoothstep(0.0, 0.15, min(tf.x, 1.0 - tf.x))), tileAA);
            base *= 0.8 + 0.3 * rFbm(vWPos.xz * 0.2);
            // DETAIL ROUND 6: moss patches on clay tiles (monsoon
            // character, hash subset of buildings).
            float moss = smoothstep(0.62, 0.85, rFbm(vWPos.xz * 0.35 + rnd * 53.0)) * step(0.5, rHash(vec2(rnd * 37.0, 2.9)));
            base = mix(base, vec3(0.14, 0.19, 0.08), moss * 0.4);
            rRough = 0.8;
            rH = tf.y * 0.05 * tileAA;
          } else {
            // Corrugated metal sheet (tôn) with rust.
            float wave = 0.5 + 0.5 * sin(a * 6.2831 / 0.19) * rAA(a / 0.19);
            float rust = smoothstep(0.55, 0.85, rFbm(vWPos.xz * 0.4 + rnd * 30.0));
            // Rust streaks run down the slope from screws and seams; each ~0.9 m sheet
            // weathers at its own rate, with a darker seam where sheets overlap.
            float streak = smoothstep(0.6, 0.95, rNoise(vec2(a * 2.5, s * 0.12 + rnd * 17.0)));
            rust = max(rust, streak * 0.55);
            float sheet = rHash(vec2(floor(a / 0.9), rnd * 31.0));
            float seam = smoothstep(0.0, 0.05, abs(fract(a / 0.9) - 0.5) * 2.0);
            base = mix(base, vec3(0.42, 0.22, 0.12), rust * 0.6) * (0.88 + 0.12 * wave) * (0.92 + 0.14 * sheet) * mix(0.82, 1.0, seam);
            // Painted sheet is a dielectric; bare zinc where the paint is gone.
            rMetal = mix(0.15, 0.05, rust); rRough = mix(0.42, 0.85, rust);
            // ROUND 113 horizontal sheet-overlap seams + faded
            // repaint patch on the tin (mirrors stylised).
            float overlap = 1.0 - smoothstep(0.0, 0.03, abs(fract(s / 1.8) - 0.5) * 1.8);
            base *= 1.0 - 0.16 * overlap * rAA(s / 1.8);
            float tinPatch = smoothstep(0.68, 0.85, rFbm(vWPos.xz * 0.14 + rnd * 751.0))
              * step(0.5, rHash(vec2(rnd * 139.0, 3.3)));
            base = mix(base, base * 1.18 + vec3(0.01), tinPatch * 0.6);
            rH = wave * 0.03;
          }
        }
        // ROUND 144: wet walls/pitched roofs darken + shine with
        // the shared uWet (flat roofs already dropped roughness;
        // glass excluded, source view exact, dry unchanged).
        if (uSourceView < 0.5) {
          float wet144 = r144BuildingWet(uWet, sN.y, vWPos.y, winMask);
          base *= 1.0 - 0.30 * wet144;
          rRough = mix(rRough, max(rRough * 0.4, 0.12), wet144);
        }
        diffuseColor.rgb = mix(base, vec3(1.0, 0.32, 0.08), vSelected * 0.85);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = rBump(-vViewPosition, normal, rH * rFade());')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += winColor * winMask * winLit * winBright * uNight * 0.9;
        // REALISM ROUND 11: warm spill from lit windows onto the wall below.
        totalEmissiveRadiance += vec3(1.0, 0.62, 0.30) * spillLit * uNight * 0.9;
        totalEmissiveRadiance += vec3(0.55, 0.14, 0.0) * vSelected;`,
      );
    addFade(shader);
  };
  mat.customProgramCacheKey = () => 'real-buildingsR144';
  patchTextureDetail(mat, 'plaster', { roof: 'rooftile', wall: 'brick' }); // ROUND 89
  return mat;
}

/** rFade() needs vViewPosition, which the standard shader declares after <common>. */
function addFade(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${FADE}\nvoid main() {`)
    // One NaN pixel would be smeared over the whole frame by the bloom blur.
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (any(isnan(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);');
}

/** Leafy crown made of a few lumpy blobs, darker at the bottom (self-shadowing), soft normals.
 *  Detail Round 5 trim: the main blob keeps detail 1; the five satellite
 *  blobs (mostly occluded by it) drop to detail 0 — 480 → 180 tris per
 *  crown. Same blob layout, lumps, colours and blended normals; this was
 *  the whole of the real-mode triangle excess (measured: real mode
 *  1,164,737 rendered tris vs 229,807 in colour mode on the demo, the
 *  delta matching 2,107 crowns × 444 extra tris). */
export function crownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs: [number, number, number, number][] = [
    [0, 4.6, 0, 1.45], [0.9, 4.0, 0.3, 1.1], [-0.8, 4.1, 0.5, 1.05], [0.2, 3.9, -0.95, 1.1], [-0.3, 5.3, -0.2, 0.95], [0.5, 4.9, 0.8, 0.85],
  ];
  const centre = new THREE.Vector3(0, 4.4, 0);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  blobs.forEach(([x, y, z, r], bi) => {
    const g = new THREE.IcosahedronGeometry(r, bi === 0 ? 1 : 0);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Lumpy surface: a few sine lobes per blob. ROUND 91: drooping
      // skirt + flattened top, matching the stylised crown form.
      const k = 1 + 0.19 * Math.sin(v.x * 3.1 + bi) * Math.sin(v.y * 2.7 + bi * 2) * Math.sin(v.z * 3.3 - bi)
        + 0.06 * Math.sin(v.x * 5.7 - bi * 1.3) * Math.cos(v.z * 4.9 + bi);
      v.multiplyScalar(k);
      const droop = Math.min(1, Math.max(0, -v.y) / r);
      v.y -= droop * droop * 0.3 * r;
      v.x *= 1 + droop * 0.15; v.z *= 1 + droop * 0.15;
      const topY = r * 0.62;
      if (v.y > topY) v.y = topY + (v.y - topY) * 0.72;
      v.add(new THREE.Vector3(x, y, z));
      pos.setXYZ(i, v.x, v.y, v.z);
      const shade = THREE.MathUtils.clamp(0.45 + (v.y - 3.0) / 3.2, 0.4, 1.15);
      colors.set([shade, shade, shade], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    // Blend towards normals of the whole crown so it lights like foliage, not facets.
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < nor.count; i++) {
      v.fromBufferAttribute(pos, i).sub(centre).normalize();
      n.fromBufferAttribute(nor, i).lerp(v, 0.65).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    parts.push(g);
  });
  // ROUND 91 interior-face cull (same rule as the stylised crown,
  // R7): a triangle whose centroid lies deep inside another blob
  // (shrunk 0.78, inside every lump variant) can never be seen —
  // drop it and reclaim the tris. Kept faces are byte-identical.
  const culled = parts.map((g, i) => {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const idx = g.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const kept: number[] = [], keptN: number[] = [], keptC: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const ids = idx ? [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)] : [t * 3, t * 3 + 1, t * 3 + 2];
      let cx = 0, cy = 0, cz = 0;
      for (const id of ids) { cx += pos.getX(id) / 3; cy += pos.getY(id) / 3; cz += pos.getZ(id) / 3; }
      const buried = blobs.some(([bx, by, bz, br], j) => {
        if (j === i) return false;
        const d = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
        return d < (br * 0.78) ** 2;
      });
      if (buried) continue;
      for (const id of ids) {
        kept.push(pos.getX(id), pos.getY(id), pos.getZ(id));
        keptN.push(nor.getX(id), nor.getY(id), nor.getZ(id));
        keptC.push(col.getX(id), col.getY(id), col.getZ(id));
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(kept), 3));
    out.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(keptN), 3));
    out.setAttribute('color', new THREE.BufferAttribute(new Float32Array(keptC), 3));
    return out;
  });
  return mergeGeometries(culled)!;
}

/** Original state of an object while the realistic look is applied. */
interface Saved {
  mesh: THREE.Mesh;
  material: THREE.Material | THREE.Material[];
  geometry?: THREE.BufferGeometry;
}

/**
 * REALISM ROUND 5: night treatment for the scattering Sky — the same hash
 * star field as the stylised dome (R3 left real mode starless) plus a moon
 * disc at the computed moon position. Stars/moon ride on top of the faded
 * background colour (uBg), so the mesh stays visible at night instead of
 * hiding to a flat background. Exported for tests.
 */
export function applyNightSkyPatch(sky: Sky) {
  const u = sky.material.uniforms;
  u.uStars = { value: 0 };
  u.uMoonDir = { value: new THREE.Vector3(0, -1, 0) };
  u.uMoonAmt = { value: 0 };
  u.uMoonIllum = { value: 0 }; // ROUND 95 terminator phase
  u.uMoonSunDir = { value: new THREE.Vector3(0, -1, 0) };
  u.uTime = realUniforms.uTime;
  u.uRainbow = realUniforms.uRainbow; // ROUND 114
  u.uMilky = realUniforms.uMilky; // ROUND 140
  sky.material.fragmentShader = 'uniform float uStars;\nuniform vec3 uMoonDir;\nuniform float uMoonAmt;\nuniform float uMoonIllum;\nuniform vec3 uMoonSunDir;\nuniform float uTime;\nuniform float uRainbow;\nuniform float uMilky;\nfloat starHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }\n' + MOON_DISC_GLSL + '\n' + RAINBOW_GLSL + '\n' + MILKY_WAY_GLSL + '\n' + sky.material.fragmentShader;
  sky.material.fragmentShader = sky.material.fragmentShader.replace('#include <tonemapping_fragment>', `vec3 skyCol = mix(uBg, min(gl_FragColor.rgb * 0.2, vec3(1.1)), uFade);
        vec3 sp = direction * 160.0;
        float sh = starHash(floor(sp));
        float star = smoothstep(0.45, 0.0, length(fract(sp) - 0.5)) * step(0.992, sh) * (0.5 + 0.5 * fract(sh * 57.0));
        // REALISM ROUND 10: gentle per-star twinkle, mirroring the dome.
        star *= 0.8 + 0.2 * sin(uTime * 2.5 + sh * 43.0);
        skyCol += vec3(0.9, 0.95, 1.0) * star * uStars * smoothstep(0.02, 0.25, direction.y) * 0.8;
        float md = max(dot(direction, uMoonDir), 0.0);
        skyCol += vec3(0.92, 0.95, 1.0) * (moonDisc(direction, uMoonDir, uMoonSunDir, uMoonIllum) * 0.85 + pow(md, 350.0) * 0.25 * uMoonIllum) * uMoonAmt; // ROUND 95 crescent terminator
        // ROUND 114: antisolar rainbow arc (wet + low sun + broken
        // cloud; amount gated CPU-side, 0 outside its window).
        skyCol += r114Rainbow(direction, normalize(uMoonSunDir), uRainbow); // uMoonSunDir carries the sun dir (set in update)
        skyCol += r140MilkyWay(direction, uMilky); // ROUND 140 clear moonless deep night only
        // REALISM ROUND 8: interleaved-gradient dither (±1/255) breaks
        // 8-bit banding in the Preetham gradient at dawn/dusk (mirrors
        // the stylised dome in CityScene).
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        skyCol += (ign - 0.5) / 255.0;
        gl_FragColor = vec4(skyCol, 1.0);
#include <tonemapping_fragment>`);
}

/**
 * ROUND 100 real-mode crown distance LOD (performance reclaim):
 * the real crown is 111 tris vs the stylised 19, x ~1,982 demo
 * trees = ~182k of real mode's ~227k bench excess, paid for every
 * tree however far the camera is. Beyond CROWN_NEAR_R the same
 * instances draw the 19-tri crown geometry under the same real
 * foliage material (silhouette/shader identical at that range);
 * near trees keep the full real crown. Hysteresis band prevents
 * boundary flicker. Pure helper for tests.
 */
export const CROWN_NEAR_R = 150;
export function crownLodFar(dist: number, wasFar: boolean, radius = CROWN_NEAR_R): boolean {
  if (!Number.isFinite(dist)) return wasFar;
  return wasFar ? dist > radius * 0.85 : dist > radius;
}

export class Realism {
  readonly sky = new Sky();
  private envScene = new THREE.Scene();
  private envDome: THREE.ShaderMaterial;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnv = { dir: new THREE.Vector3(), cloud: -1, night: -1 };
  private saved: Saved[] = [];
  private crown: THREE.BufferGeometry | null = null;
  /** ROUND 100 crown LOD state (null until a crowns mesh is swapped). */
  private crownLod: {
    near: THREE.InstancedMesh;
    far: THREE.InstancedMesh;
    matrices: Float32Array;
    colors: Float32Array | null;
    count: number;
    wasFar: Uint8Array;
    lastCam: THREE.Vector3;
    partitioned: boolean;
  } | null = null;
  active = false;

  constructor(renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    {
      const s = this.sky;
      const u = s.material.uniforms;
      u.turbidity.value = 4;
      u.rayleigh.value = 2;
      u.mieCoefficient.value = 0.006;
      u.mieDirectionalG.value = 0.82;
      u.cloudCoverage.value = 0.35;
      u.cloudDensity.value = 0.5;
      // The sky model is HDR and calibrated for a darker exposure; scale it down and keep it under
      // the bloom threshold, otherwise the whole sky bleeds over the city as a milky haze.
      // Fades out at night instead of popping off (#22).
      // Kept opaque (ground layers do not write depth, so it must stay in the opaque pass).
      u.uFade = { value: 1 };
      u.uBg = { value: new THREE.Color() };
      s.material.fragmentShader = 'uniform float uFade;\nuniform vec3 uBg;\n' + s.material.fragmentShader;
      // REALISM ROUND 5: stars + moon for the real-mode night sky.
      applyNightSkyPatch(s);
    }
    this.sky.scale.setScalar(9000);
    this.sky.name = 'sky';
    // Ground layers do not write depth, so the sky must be drawn before them.
    this.sky.renderOrder = -100;
    this.sky.visible = false;
    // Image-based lighting comes from a controlled sky gradient rather than the Preetham sky:
    // its HDR radiance floods every surface with haze. The sun itself is the directional light.
    this.envDome = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() },
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uZenith, uHorizon, uGround, uSunCol; uniform vec3 uSunDir; varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = d.y > 0.0 ? mix(uHorizon, uZenith, pow(d.y, 0.6)) : mix(uHorizon, uGround, pow(-d.y, 0.4));
          c += uSunCol * pow(max(dot(d, uSunDir), 0.0), 6.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.envDome));
  }

  /** Swaps materials of everything under the given roots. Idempotent. */
  apply(...roots: THREE.Object3D[]) {
    for (const root of roots) {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.real || o === this.sky || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
        const replaced = this.replacementFor(mesh);
        if (!replaced) return;
        this.saved.push({ mesh, material: mesh.material, geometry: replaced.geometry ? mesh.geometry : undefined });
        mesh.userData.real = true;
        mesh.material = replaced.material;
        if (replaced.geometry) mesh.geometry = replaced.geometry;
      });
    }
    this.active = true;
    this.setupCrownLod();
  }

  /** ROUND 100: build the far-crown sibling mesh (19-tri stylised
   *  geometry, same real foliage material) for the swapped crowns
   *  mesh, if one was found and LOD is not already set up. */
  private setupCrownLod() {
    if (this.crownLod) return;
    const entry = this.saved.find((s) => s.mesh.name === 'crowns' && s.geometry
      && (s.mesh as THREE.InstancedMesh).isInstancedMesh);
    if (!entry?.geometry) return;
    const near = entry.mesh as THREE.InstancedMesh;
    const count = near.count;
    if (!count || !near.parent) return;
    const far = new THREE.InstancedMesh(entry.geometry, near.material, count);
    far.name = 'crowns-far';
    far.castShadow = near.castShadow;
    far.receiveShadow = near.receiveShadow;
    far.frustumCulled = near.frustumCulled;
    far.count = 0;
    far.userData.real = true; // never re-processed by apply()
    near.parent.add(far);
    this.crownLod = {
      near, far,
      matrices: new Float32Array(near.instanceMatrix.array as Float32Array),
      colors: near.instanceColor ? new Float32Array(near.instanceColor.array as Float32Array) : null,
      count,
      wasFar: new Uint8Array(count),
      lastCam: new THREE.Vector3(Infinity, Infinity, Infinity),
      partitioned: false,
    };
  }

  /** ROUND 100: partition crown instances near/far by camera
   *  distance. Repacks only when the camera moved >10 m since the
   *  last partition (instances are static). No-op when inactive. */
  updateCrownLod(camPos: THREE.Vector3) {
    const lod = this.crownLod;
    if (!this.active || !lod || !camPos) return;
    if (lod.partitioned && lod.lastCam.distanceToSquared(camPos) < 100) return;
    lod.lastCam.copy(camPos);
    lod.partitioned = true;
    const { near, far, matrices, colors, count, wasFar } = lod;
    near.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let nNear = 0, nFar = 0;
    const nearMat = near.instanceMatrix.array as Float32Array;
    const farMat = far.instanceMatrix.array as Float32Array;
    // Ensure instanceColor exists on both before writing colours.
    if (colors && !far.instanceColor) far.setColorAt(0, new THREE.Color(1, 1, 1));
    const nearCol = near.instanceColor?.array as Float32Array | undefined;
    const farCol = far.instanceColor?.array as Float32Array | undefined;
    for (let i = 0; i < count; i++) {
      m.fromArray(matrices, i * 16);
      p.setFromMatrixPosition(m).applyMatrix4(near.matrixWorld);
      const isFar = crownLodFar(p.distanceTo(camPos), wasFar[i] === 1);
      wasFar[i] = isFar ? 1 : 0;
      const dst = isFar ? farMat : nearMat;
      const k = isFar ? nFar++ : nNear++;
      dst.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
      if (colors) {
        const cdst = isFar ? farCol : nearCol;
        if (cdst) cdst.set(colors.subarray(i * 3, i * 3 + 3), k * 3);
      }
    }
    near.count = nNear;
    far.count = nFar;
    near.instanceMatrix.needsUpdate = true;
    far.instanceMatrix.needsUpdate = true;
    if (near.instanceColor) near.instanceColor.needsUpdate = true;
    if (far.instanceColor) far.instanceColor.needsUpdate = true;
  }

  /** ROUND 100: remove the far sibling and restore the full
   *  instance set on the near mesh (restore/reset paths). */
  private teardownCrownLod(disposeMeshes: boolean) {
    const lod = this.crownLod;
    if (!lod) return;
    this.crownLod = null;
    if (!disposeMeshes) return; // city disposed with the meshes
    lod.far.removeFromParent();
    lod.far.dispose();
    const { near, matrices, colors, count } = lod;
    (near.instanceMatrix.array as Float32Array).set(matrices);
    near.instanceMatrix.needsUpdate = true;
    if (colors && near.instanceColor) {
      (near.instanceColor.array as Float32Array).set(colors);
      near.instanceColor.needsUpdate = true;
    }
    near.count = count;
  }

  /** Restores the stylised materials. */
  restore() {
    this.teardownCrownLod(true);
    for (const s of this.saved) {
      const now = s.mesh.material;
      (Array.isArray(now) ? now : [now]).forEach((m) => m.dispose());
      s.mesh.material = s.material;
      if (s.geometry) s.mesh.geometry = s.geometry;
      delete s.mesh.userData.real;
    }
    this.saved = [];
    this.active = false;
  }

  /**
   * PERF PLAN P1: drop realism state for one subtree that is about to be
   * disposed (an evicted world tile). Only that subtree's swapped materials
   * are freed and its originals put back for the caller to dispose; every
   * other mesh keeps its real material and compiled program. Replaces the
   * old restore()+apply() round trip, which rebuilt every material in the
   * city (and recompiled shaders) on each tile eviction.
   */
  release(root: THREE.Object3D) {
    const inRoot = (o: THREE.Object3D) => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
      return false;
    };
    const lodInRoot = !!this.crownLod && inRoot(this.crownLod.near);
    if (lodInRoot) this.teardownCrownLod(true);
    const keep: Saved[] = [];
    for (const s of this.saved) {
      if (!inRoot(s.mesh)) { keep.push(s); continue; }
      const now = s.mesh.material;
      (Array.isArray(now) ? now : [now]).forEach((m) => m.dispose());
      s.mesh.material = s.material;
      if (s.geometry) s.mesh.geometry = s.geometry;
      delete s.mesh.userData.real;
    }
    this.saved = keep;
    // The crown LOD served the evicted tile: hand it to the next crowns mesh.
    if (lodInRoot && this.active) this.setupCrownLod();
  }

  /** Forget saved state of meshes that were disposed with the city (new build). */
  reset() {
    this.teardownCrownLod(false);
    for (const s of this.saved) {
      const now = s.mesh.material;
      (Array.isArray(now) ? now : [now]).forEach((m) => m.dispose());
      (Array.isArray(s.material) ? s.material : [s.material]).forEach((m) => m.dispose());
    }
    this.saved = [];
  }

  private replacementFor(mesh: THREE.Mesh): { material: THREE.Material | THREE.Material[]; geometry?: THREE.BufferGeometry } | null {
    const map = (m: THREE.Material): THREE.Material => {
      if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial) return m.clone();
      switch (mesh.name) {
        case 'buildings':
        case 'buildings-walls':
        case 'buildings-roof-flat':
        case 'buildings-roof-gabled':
        case 'buildings-roof-hipped':
          return buildingMaterial(m);
        case 'roads':
          return surfaceMaterial(m, 'asphalt');
        case 'sidewalks':
          return surfaceMaterial(m, 'pavers');
        case 'markings':
          return surfaceMaterial(m, 'plain', { roughness: 0.6 });
        case 'greens':
          return surfaceMaterial(m, 'greens');
        case 'ground':
          return surfaceMaterial(m, 'soil');
        case 'water':
          return waterMaterial(m);
        case 'elevated':
        case 'pillars':
        case 'rails':
          return surfaceMaterial(m, 'concrete');
        case 'crowns': {
          // Same gentle wind sway as the stylised crowns (visualPatches.ts).
          const fol = surfaceMaterial(m, 'foliage', { envMapIntensity: 0.6 });
          patchCrownSway(fol);
          return fol;
        }
        case CARD_NAME: {
          // Tree leaf cards keep their cluster mask and sway in real mode.
          const fol = surfaceMaterial(m, 'foliage', { envMapIntensity: 0.6 });
          patchCrownSway(fol);
          delete fol.userData.leafCardPatched;
          patchLeafCard(fol);
          return fol;
        }
        case 'trunks':
        case 'palm-trunks': // ROUND 109: palms fell to plain before
          return surfaceMaterial(m, 'bark');
        case 'palm-crowns': { // ROUND 109 fronds: foliage + sway
          const fol = surfaceMaterial(m, 'foliage', { envMapIntensity: 0.6 });
          patchCrownSway(fol, (m.userData.crownSwayBase as number) ?? 6.4, (m.userData.crownSwaySpan as number) ?? 1.6, (m.userData.crownSwayAmp as number) ?? 0.11);
          return fol;
        }
        case 'vehicles':
        case 'pedestrians': {
          // Keep painted / fixed parts apart (tint attribute, #28).
          // Animation Round 1: keep the limb swing in real mode too (only
          // bicycle legs / pedestrian limbs are tagged; other kinds no-op).
          // Vehicle Round 1: vehicles also get the fragment detail shader
          // (glass/interiors/seams/lamps/rims); the kind rides in userData
          // (set by the Traffic constructor) since every body mesh shares
          // the name 'vehicles'.
          const base = applyLimbMotion(applyTint(surfaceMaterial(m, mesh.name === 'vehicles' ? 'paint' : 'plain', mesh.name === 'vehicles' ? { envMapIntensity: 1.35 } : {}), mesh.name !== 'vehicles'), mesh.name === 'vehicles' ? BICYCLE_LIMBS : WALKER_LIMBS);
          return mesh.name === 'vehicles' ? applyVehicleDetail(base, (mesh.userData.vehicleKind as VehicleKind) ?? 'car', true, (mesh.userData.carVariant as number) ?? 0) : base;
        }
        case 'trains':
          return surfaceMaterial(m, 'paint');
        case 'lamps':
          return surfaceMaterial(m, 'plain', { roughness: 0.4, metalness: 0.7 });
        case 'detail-bushes':
        case 'detail-plot-shrubs':
        case 'detail-lane-tufts':
        case 'detail-micro-tufts': { // ROUND 110: was concrete in real mode
          // Vegetation Round 1: shrubs/tufts are foliage, not concrete
          // (they fell into the detail-* default before); keep their
          // stylised-view wind sway (params ride in the source userData).
          const fol = surfaceMaterial(m, 'foliage', { envMapIntensity: 0.6 });
          patchCrownSway(fol, (m.userData.crownSwayBase as number) ?? 2.2, (m.userData.crownSwaySpan as number) ?? 3.5, (m.userData.crownSwayAmp as number) ?? 0.07);
          return fol;
        }
        case 'park-shrubs':
        case 'park-roses': {
          // ROUND 110: Central Park hedge/rose instanced meshes had
          // no foliage treatment in real mode (plain default, cloned
          // silhouettes). Foliage surface + sway/morph de-clones
          // them like every other shrub; geometry/counts untouched.
          const fol = surfaceMaterial(m, 'foliage', { envMapIntensity: 0.6 });
          if (mesh.name === 'park-shrubs') patchCrownSway(fol, -0.1, 1.0, 0.03);
          else patchCrownSway(fol, -0.05, 0.8, 0.02);
          return fol;
        }
        case 'detail-grass-patches':
          return surfaceMaterial(m, 'greens');
        case 'detail-plot-soil':
          return surfaceMaterial(m, 'soil');
        case 'detail-tanks': {
          const t = surfaceMaterial(m, 'plain', { roughness: 0.18, metalness: 0.9 });
          patchEnvDetail(t, ENV_PATCH.steelTank);
          return t;
        }
        // ROUND 87: detail meshes keep their close-up kind shader
        // (shutter slats / plain signs / awning stripes / AC grille /
        // tank ribs) over the real-mode surface material.
        case 'detail-boxes': {
          const b = surfaceMaterial(m, 'concrete');
          patchEnvDetail(b, ENV_PATCH.boxes);
          return b;
        }
        case 'detail-ac-units': {
          const a = surfaceMaterial(m, 'plain', { roughness: 0.55, metalness: 0.25 });
          patchEnvDetail(a, ENV_PATCH.ac);
          return a;
        }
        case 'detail-black-tanks': {
          const bt = surfaceMaterial(m, 'plain', { roughness: 0.42, metalness: 0.05 });
          patchEnvDetail(bt, ENV_PATCH.blackTank);
          return bt;
        }
        case 'detail-solar-panels': {
          const sp = surfaceMaterial(m, 'plain', { roughness: 0.22, metalness: 0.5 });
          patchEnvDetail(sp, ENV_PATCH.solarPanel);
          return sp;
        }
        case 'detail-dishes': {
          const d = surfaceMaterial(m, 'plain', { roughness: 0.5, metalness: 0.3 });
          patchEnvDetail(d, ENV_PATCH.dish);
          return d;
        }
        case 'detail-solar-heaters': {
          const sh = surfaceMaterial(m, 'plain', { roughness: 0.35, metalness: 0.4 });
          patchEnvDetail(sh, ENV_PATCH.solarHeater);
          return sh;
        }
        case 'detail-clotheslines': { // ROUND 120: was concrete default; fabric + flutter
          const c = surfaceMaterial(m, 'plain', { roughness: 0.92 });
          patchTextureDetail(c, 'fabric');
          patchClothFlutter(c);
          return c;
        }
        case 'infrastructure': { // ROUND 126: conductors sway, towers pinned
          const w = surfaceMaterial(m, 'plain', { roughness: 0.7, metalness: 0.15 });
          patchWireSway(w);
          return w;
        }
        case 'detail-power-wires': { // ROUND 126: keep the wind sway in real mode
          const w = surfaceMaterial(m, 'plain', { roughness: 0.6, metalness: 0.2 });
          patchWireSway(w);
          return w;
        }
        case 'detail-railings':
          return surfaceMaterial(m, 'plain', { roughness: 0.4, metalness: 0.6 });
        default:
          return surfaceMaterial(m, mesh.name.startsWith('detail-') ? 'concrete' : 'plain');
      }
    };
    const material = Array.isArray(mesh.material) ? mesh.material.map(map) : map(mesh.material);
    let geometry: THREE.BufferGeometry | undefined;
    if (mesh.name === 'crowns') geometry = this.crown ??= crownGeometry();
    return { material, geometry };
  }

  /** Updates the sky and, when the light changed noticeably, the environment map. */
  update(scene: THREE.Scene, sunDir: THREE.Vector3, night: number, cloud: number, light: { sky: THREE.Color; hemiSky: THREE.Color; hemiGround: THREE.Color; sunColor: THREE.Color }, moonDir?: THREE.Vector3, moonIllum = 0) {
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(sunDir);
    u.cloudCoverage.value = 0.25 + cloud * 0.6;
    u.turbidity.value = 4 + cloud * 8;
    realUniforms.uSkyTop.value.copy(light.hemiSky).multiplyScalar(0.7);
    realUniforms.uSkyHorizon.value.copy(light.sky);
    // REALISM ROUND 6: water glitter follows the sun, then the moon.
    if (sunDir.y > -0.02) {
      realUniforms.uGlitterDir.value.copy(sunDir);
      realUniforms.uGlitterAmt.value = THREE.MathUtils.smoothstep(sunDir.y, -0.02, 0.08) * (1 - cloud * 0.8);
    } else if (moonDir) {
      realUniforms.uGlitterDir.value.copy(moonDir);
      realUniforms.uGlitterAmt.value = moonIllum * 0.4 * THREE.MathUtils.smoothstep(moonDir.y, -0.02, 0.08) * (1 - cloud * 0.8);
    } else {
      realUniforms.uGlitterAmt.value = 0;
    }
    const d = this.envDome.uniforms;
    d.uZenith.value.copy(light.hemiSky).multiplyScalar(0.9);
    d.uHorizon.value.copy(light.sky).lerp(light.hemiSky, 0.3);
    d.uGround.value.copy(light.hemiGround).multiplyScalar(0.45);
    d.uSunDir.value.copy(sunDir);
    d.uSunCol.value.copy(light.sunColor).multiplyScalar(sunDir.y > 0 ? 0.6 * (1 - cloud * 0.7) : 0);
    const e = this.lastEnv;
    const moved = e.dir.angleTo(sunDir) > THREE.MathUtils.degToRad(0.5) || Math.abs(e.cloud - cloud) > 0.05 || Math.abs(e.night - night) > 0.05;
    if (moved || !this.envRT) {
      e.dir.copy(sunDir);
      e.cloud = cloud;
      e.night = night;
      this.envRT?.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    }
    scene.environment = this.envRT.texture;
    // IBL irradiance is π × radiance; keep it below the sun so shadows stay readable.
    scene.environmentIntensity = THREE.MathUtils.lerp(0.38, 0.2, night);
    // The scattering sky is only convincing with the sun well above the horizon; blend into the
    // app's own sky colour before it turns dark at sunset.
    u.uFade.value = THREE.MathUtils.smoothstep(sunDir.y, 0.02, 0.2);
    u.uBg.value.copy(light.sky);
    // REALISM ROUND 5: stars + moon keep the mesh alive at night (it used
    // to hide entirely, leaving a flat background colour). Both fade with
    // cloud cover; the moon also scales with its illuminated fraction.
    u.uStars.value = night * (1 - cloud * 0.8);
    if (moonDir) (u.uMoonDir.value as THREE.Vector3).copy(moonDir);
    // ROUND 95: amount no longer scales by illumination — the
    // terminator shapes the disc, a crescent stays bright.
    u.uMoonIllum.value = moonIllum;
    (u.uMoonSunDir.value as THREE.Vector3).copy(sunDir);
    u.uMoonAmt.value = moonDir ? night * THREE.MathUtils.smoothstep(moonDir.y, -0.02, 0.08) * (1 - cloud * 0.85) : 0;
    this.sky.visible = u.uFade.value > 0.001 || u.uStars.value > 0.001 || u.uMoonAmt.value > 0.001 || realUniforms.uRainbow.value > 0.001 || realUniforms.uMilky.value > 0.001; // ROUND 114/140 rainbow/Milky Way keep sky alive
  }

  /**
   * The static sky IBL this manager assigns to `scene.environment`. Exposed so
   * the dynamic-reflection manager (item 3) can put it back when it turns off.
   */
  get environmentTexture(): THREE.Texture | null {
    return this.envRT?.texture ?? null;
  }

  dispose() {
    this.reset();
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.envDome.dispose();
    this.crown?.dispose();
  }
}
