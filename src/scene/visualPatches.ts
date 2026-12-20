import * as THREE from 'three';
import { BAZAAR_RADIUS } from './bazaar';
import { BUS_PARK_RADIUS } from './busPark';
import { CAMPUS_RADIUS } from './campus';
import { HOSPITAL_RADIUS } from './hospital';
import type { MarketLanesZone } from './marketLanes';
import type { BusStationZone } from './busStation';
import { CITY_HALL_RADIUS, MULTIPURPOSE_RADIUS, type MunicipalZone } from './municipal';
import type { DistrictAdminZone } from './districtAdmin';
import { TEMPLE_RADIUS } from './temple';
import { visualUniforms } from './colorMode';
import { WATER_TURBIDITY_GLSL, FISH_RISE_GLSL } from './envSystems'; // ROUND 139/147
import { createGroundAOUniforms, GROUND_AO_DECLS, groundAOSampleGLSL, createWaterDampUniforms, WATER_DAMP_DECLS, waterDampSampleGLSL } from './groundAO';
import type { XZ } from './geometry';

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
// QUALITY ROUND 2: band-limited FBM — higher octaves fade to their mean
// (0.5) as their screen period approaches a pixel, so ground/road detail
// stays clean from the air instead of aliasing into mud.
float vpFbm(vec2 p) {
  float fw = max(fwidth(p.x), fwidth(p.y));
  float w2 = clamp(1.0 - fw * 2.2 * 1.6, 0.0, 1.0);
  float w3 = clamp(1.0 - fw * 4.6 * 1.6, 0.0, 1.0);
  return 0.55 * vpNoise(p) + 0.3 * mix(0.5, vpNoise(p * 2.2 + 7.0), w2) + 0.15 * mix(0.5, vpNoise(p * 4.6 + 3.0), w3);
}
// Fade factor for per-cell hash speckle (gravel, litter, weeds): 1 while
// cells are resolved on screen, 0 once they go sub-pixel (fade to mean).
float vpCellAA(vec2 cellCoord) { return clamp(1.0 - max(fwidth(cellCoord.x), fwidth(cellCoord.y)) * 1.4, 0.0, 1.0); }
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
const FOREST_GREEN = lin3('#639f4b'); // AREA_COLORS.forest
const ORCHARD_GREEN = lin3('#7da653'); // SUB_COLORS.orchard (Realism Round 4)
const VINEYARD_GREEN = lin3('#8aa84b'); // SUB_COLORS.vineyard (Realism Round 4)
const MEADOW_GREEN = lin3('#a9d17f'); // SUB_COLORS.meadow (ROUND 148 phanta)
const SAL_GREEN = lin3('#527f3c'); // SUB_COLORS['sal-forest'] (ROUND 149)
const GRASSLAND_GREEN = lin3('#b5cf7d'); // SUB_COLORS.grassland (ROUND 150/151)
const WETLAND_GREEN = lin3('#5f8a63'); // SUB_COLORS.wetland* (ROUND 151)
const RIVERINE_GREEN = lin3('#4f7d46'); // SUB_COLORS['riverine-forest'] (ROUND 150/151)

/**
 * World-space tonal variation for flat ground layers (greens, earth slab): two
 * scales of noise so lawns, fields and bare earth never read as one flat colour,
 * plus a warm dry tint drifting across fields. Shader-only, no textures.
 *
 * With `bazaarCentre` (build-time local coords, see bazaar.ts) the patch adds
 * the bazaar core's ground micro-detail inside the band: multi-scale soil
 * patchiness (damp dark soil, dry dust drift), gravel/stone speckle so dirt
 * never reads flat, and sparse weed flecks — all fading out at the band edge
 * for a seamless transition. Band distance uses object-space position
 * (`vBzLocal`), which equals build-time coords even after chunk transforms.
 *
 * With `busParkCentre` (see busPark.ts) the patch adds the bus park's dirt/
 * gravel apron inside its band: dark oil-stained patches where buses idle,
 * swept tyre-polish streaks, coarse gravel speckle and dust drift, with
 * weeds creeping back at the band edge — the catalogue's bare-earth
 * terminus surface. Same object-space band distance (`vBpLocal`).
 *
 * With `hospitalCentre` (see hospital.ts) the patch adds the provincial
 * hospital's swept dirt courtyard inside its band: pale dust drift, fine
 * gravel speckle, damp patches by the drains and weed flecks at the edges
 * — a kept, swept institutional yard rather than the bus park's oil-
 * stained apron. Same object-space band distance (`vHsLocal`).
 *
 * With `templeCentre` (see temple.ts) the patch adds the Siddhanath
 * temple's packed-earth courtyard surround inside its band: dust drift,
 * fine gravel speckle, damp patches and weed flecks at the edges — the
 * swept ground around the checkered courtyard. Same object-space band
 * distance (`vTmLocal`).
 *
 * With `campusCentre` (see campus.ts) the patch adds the Science
 * Campus maidan inside its band: worn bare-earth patches where play
 * wears the grass thin, dry-season drift, fine gravel speckle on the
 * dirt surround and weed flecks at the edges — a played-on institutional
 * ground rather than a kept lawn. Same object-space band distance
 * (`vCmLocal`).
 *
 * With `marketLanesZone` (see marketLanes.ts, MAH-002) the patch adds
 * the bazaar ground recipe over the planned-grid rectangle, fading at
 * the rectangle edge and excluded from the MAH-001 disc (which the
 * bazaar branch owns). Rectangle distance uses object-space position
 * (`vMlLocal`); requires the bazaar centre for the disc exclusion.
 *
 * With `busStationZone` (see busStation.ts, MAH-003) the patch adds
 * the bus station's two ground reads over its rectangle: pale
 * concrete along the northern developed strip (shelters / ticket
 * building) and mud with standing-puddle darkening over the dirt
 * centre/south/west (imagery: poor drainage, monsoon puddles), plus
 * gravel speckle and tyre polish. Rectangle distance uses
 * object-space position (`vBsLocal`); the AREA-003 disc branch above
 * still applies inside its own band.
 *
 * With `municipalZone` (see municipal.ts, MAH-004) the patch adds
 * the municipal compound's swept institutional ground over its
 * rectangle (dirt forecourt: pale dust drift, fine gravel, damp
 * patches, worn vehicle polish) and the satellite discs (City
 * Hall's open grass plot reads worn; the Multipurpose forecourt
 * stays swept). The mask is suppressed where the MAH-002 lanes or
 * AREA-004 hospital masks apply, so earlier areas keep their own
 * ground reads on the shared strips. Object-space position
 * (`vMuLocal`).
 */
/**
 * ROUND 115 JS mirror: canopy dapple strength on the ground —
 * sun flecks through leaves need direct sun (glitter amount),
 * fade as wetness closes the sky, never at night (glitter 0).
 * Hostile-safe, capped well under a lighting change.
 */
export function dappleAmount(glitter: number, wet: number): number {
  const g = Number.isFinite(glitter) ? Math.min(1, Math.max(0, glitter)) : 0;
  const w = Number.isFinite(wet) ? Math.min(1, Math.max(0, wet)) : 0;
  return Math.min(0.35, g * (1 - 0.8 * w) * 0.35);
}

/**
 * ROUND 115 JS mirror: dew glint on foliage — wet leaves plus
 * backlight; dry or front-lit crowns stay matte. Hostile-safe.
 */
export function dewAmount(wet: number, backlight: number): number {
  const w = Number.isFinite(wet) ? Math.min(1, Math.max(0, wet)) : 0;
  const b = Number.isFinite(backlight) ? Math.min(1, Math.max(0, backlight)) : 0;
  return Math.min(0.5, w * b * 0.5);
}

/**
 * ROUND 133 JS mirror: field crop-stage character (MASTER
 * REALISM PROMPT 2 VEGETATION). Fields carried only a season
 * tint drift — every field read as the same green carpet.
 * A field-scale cell hash picks a stage: planted rows,
 * harvested stubble, fallow earth, or plain green. Parametric
 * stage character of real mapped fields, never a surveyed
 * crop state. Wet ground soaks stubble/fallow back toward
 * green; rows stay but soften. Hostile-safe.
 */
export type CropStage = 'rows' | 'stubble' | 'fallow' | 'green';
export function cropStageFor(hashIn: number, wetIn: number): {
  stage: CropStage; rows: number; stubble: number; fallow: number; rowAngle: number;
} {
  const h = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 0.9;
  const w = Number.isFinite(wetIn) ? Math.min(1, Math.max(0, wetIn)) : 0;
  const stage: CropStage = h < 0.34 ? 'rows' : h < 0.52 ? 'stubble' : h < 0.64 ? 'fallow' : 'green';
  return {
    stage,
    rows: stage === 'rows' ? 1 - 0.35 * w : 0,
    stubble: stage === 'stubble' ? 1 - 0.75 * w : 0,
    fallow: stage === 'fallow' ? 1 - 0.7 * w : 0,
    rowAngle: Math.floor((h * 7.31 % 1) * 4) * Math.PI / 4,
  };
}

export function patchGroundTone(mat: THREE.Material, bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null) {
  // MAH-002 lanes branch needs the bazaar uniforms for its disc
  // exclusion; the zone is only ever derived when a bazaar centre
  // exists, so gate on both.
  const lanes = marketLanesZone && bazaarCentre ? marketLanesZone : null;
  if (mat.userData.groundTonePatched) return;
  mat.userData.groundTonePatched = true;
  mat.userData.groundTone = 1;
  if (bazaarCentre) {
    mat.userData.bazaarGround = 1;
    mat.userData.bazaarX = bazaarCentre[0];
    mat.userData.bazaarZ = bazaarCentre[1];
    mat.userData.bazaarR = BAZAAR_RADIUS;
  }
  if (busParkCentre) {
    mat.userData.busParkGround = 1;
    mat.userData.busParkX = busParkCentre[0];
    mat.userData.busParkZ = busParkCentre[1];
    mat.userData.busParkR = BUS_PARK_RADIUS;
  }
  if (hospitalCentre) {
    mat.userData.hospitalGround = 1;
    mat.userData.hospitalX = hospitalCentre[0];
    mat.userData.hospitalZ = hospitalCentre[1];
    mat.userData.hospitalR = HOSPITAL_RADIUS;
  }
  if (templeCentre) {
    mat.userData.templeGround = 1;
    mat.userData.templeX = templeCentre[0];
    mat.userData.templeZ = templeCentre[1];
    mat.userData.templeR = TEMPLE_RADIUS;
  }
  if (campusCentre) {
    mat.userData.campusGround = 1;
    mat.userData.campusX = campusCentre[0];
    mat.userData.campusZ = campusCentre[1];
    mat.userData.campusR = CAMPUS_RADIUS;
  }
  if (lanes) {
    mat.userData.lanesGround = 1;
    mat.userData.lanesMinX = lanes.minX;
    mat.userData.lanesMaxX = lanes.maxX;
    mat.userData.lanesMinZ = lanes.minZ;
    mat.userData.lanesMaxZ = lanes.maxZ;
  }
  if (busStationZone) {
    mat.userData.busStationGround = 1;
    mat.userData.bsMinX = busStationZone.minX;
    mat.userData.bsMaxX = busStationZone.maxX;
    mat.userData.bsMinZ = busStationZone.minZ;
    mat.userData.bsMaxZ = busStationZone.maxZ;
  }
  if (municipalZone) {
    mat.userData.municipalGround = 1;
    mat.userData.muMinX = municipalZone.minX;
    mat.userData.muMaxX = municipalZone.maxX;
    mat.userData.muMinZ = municipalZone.minZ;
    mat.userData.muMaxZ = municipalZone.maxZ;
    // Satellite discs ride along as centre + radius (radius 0 = absent).
    mat.userData.muCityX = municipalZone.cityHall?.[0] ?? 0;
    mat.userData.muCityZ = municipalZone.cityHall?.[1] ?? 0;
    mat.userData.muCityR = municipalZone.cityHall ? CITY_HALL_RADIUS : 0;
    mat.userData.muMultiX = municipalZone.multipurpose?.[0] ?? 0;
    mat.userData.muMultiZ = municipalZone.multipurpose?.[1] ?? 0;
    mat.userData.muMultiR = municipalZone.multipurpose ? MULTIPURPOSE_RADIUS : 0;
  }
  if (districtAdminZone) {
    mat.userData.districtAdminGround = 1;
    mat.userData.daMinX = districtAdminZone.minX;
    mat.userData.daMaxX = districtAdminZone.maxX;
    mat.userData.daMinZ = districtAdminZone.minZ;
    mat.userData.daMaxZ = districtAdminZone.maxZ;
  }
  // REALISM ROUND 3: per-material contact-AO uniforms (groundAO.ts).
  // Strength starts at 0; CityScene supplies the footprint distance
  // field after each build. The object is recreated on deserialize
  // (serialize carries only the numeric groundTone flag).
  const aoUniforms = createGroundAOUniforms();
  mat.userData.groundAOUniforms = aoUniforms;
  // REALISM ROUND 7: per-material water-damp uniforms (groundAO.ts) —
  // the wet-soil margin toward real water, ground only (never roads,
  // so bridges stay dry). Same lifecycle as the AO uniforms above:
  // strength 0 until CityScene supplies the field; recreated on
  // deserialize by the serialize re-run of this patch.
  const dampUniforms = createWaterDampUniforms();
  mat.userData.waterDampUniforms = dampUniforms;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, aoUniforms, dampUniforms);
    // ROUND 95: wetness + clock for moisture-consistent grass and
    // rain splash rings (shared uniforms, serialize-safe).
    shader.uniforms.uWet = visualUniforms.uWet;
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uMist = visualUniforms.uMist; // ROUND 114
    shader.uniforms.uFirefly = visualUniforms.uFirefly; // ROUND 114
    shader.uniforms.uGlitterAmt = visualUniforms.uGlitterAmt; // ROUND 115 dapple
    shader.uniforms.uWind = visualUniforms.uWind; // ROUND 148 phanta sway
    if (bazaarCentre) {
      shader.uniforms.uBazaarCentre = { value: new THREE.Vector2(bazaarCentre[0], bazaarCentre[1]) };
      shader.uniforms.uBazaarRadius = { value: BAZAAR_RADIUS };
    }
    if (busParkCentre) {
      shader.uniforms.uBusParkCentre = { value: new THREE.Vector2(busParkCentre[0], busParkCentre[1]) };
      shader.uniforms.uBusParkRadius = { value: BUS_PARK_RADIUS };
    }
    if (hospitalCentre) {
      shader.uniforms.uHospitalCentre = { value: new THREE.Vector2(hospitalCentre[0], hospitalCentre[1]) };
      shader.uniforms.uHospitalRadius = { value: HOSPITAL_RADIUS };
    }
    if (templeCentre) {
      shader.uniforms.uTempleCentre = { value: new THREE.Vector2(templeCentre[0], templeCentre[1]) };
      shader.uniforms.uTempleRadius = { value: TEMPLE_RADIUS };
    }
    if (campusCentre) {
      shader.uniforms.uCampusCentre = { value: new THREE.Vector2(campusCentre[0], campusCentre[1]) };
      shader.uniforms.uCampusRadius = { value: CAMPUS_RADIUS };
    }
    if (lanes) {
      shader.uniforms.uLanesMin = { value: new THREE.Vector2(lanes.minX, lanes.minZ) };
      shader.uniforms.uLanesMax = { value: new THREE.Vector2(lanes.maxX, lanes.maxZ) };
    }
    if (busStationZone) {
      shader.uniforms.uBsMin = { value: new THREE.Vector2(busStationZone.minX, busStationZone.minZ) };
      shader.uniforms.uBsMax = { value: new THREE.Vector2(busStationZone.maxX, busStationZone.maxZ) };
    }
    if (municipalZone) {
      shader.uniforms.uMuMin = { value: new THREE.Vector2(municipalZone.minX, municipalZone.minZ) };
      shader.uniforms.uMuMax = { value: new THREE.Vector2(municipalZone.maxX, municipalZone.maxZ) };
      shader.uniforms.uMuCity = { value: new THREE.Vector3(municipalZone.cityHall?.[0] ?? 0, municipalZone.cityHall?.[1] ?? 0, municipalZone.cityHall ? CITY_HALL_RADIUS : 0) };
      shader.uniforms.uMuMulti = { value: new THREE.Vector3(municipalZone.multipurpose?.[0] ?? 0, municipalZone.multipurpose?.[1] ?? 0, municipalZone.multipurpose ? MULTIPURPOSE_RADIUS : 0) };
    }
    if (districtAdminZone) {
      shader.uniforms.uDaMin = { value: new THREE.Vector2(districtAdminZone.minX, districtAdminZone.minZ) };
      shader.uniforms.uDaMax = { value: new THREE.Vector2(districtAdminZone.maxX, districtAdminZone.maxZ) };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}${bazaarCentre ? '\nvarying vec2 vBzLocal;' : ''}${busParkCentre ? '\nvarying vec2 vBpLocal;' : ''}${hospitalCentre ? '\nvarying vec2 vHsLocal;' : ''}${templeCentre ? '\nvarying vec2 vTmLocal;' : ''}${campusCentre ? '\nvarying vec2 vCmLocal;' : ''}${lanes ? '\nvarying vec2 vMlLocal;' : ''}${busStationZone ? '\nvarying vec2 vBsLocal;' : ''}${municipalZone ? '\nvarying vec2 vMuLocal;' : ''}${districtAdminZone ? '\nvarying vec2 vDaLocal;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvVpWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;${bazaarCentre ? '\nvBzLocal = transformed.xz;' : ''}${busParkCentre ? '\nvBpLocal = transformed.xz;' : ''}${hospitalCentre ? '\nvHsLocal = transformed.xz;' : ''}${templeCentre ? '\nvTmLocal = transformed.xz;' : ''}${campusCentre ? '\nvCmLocal = transformed.xz;' : ''}${lanes ? '\nvMlLocal = transformed.xz;' : ''}${busStationZone ? '\nvBsLocal = transformed.xz;' : ''}${municipalZone ? '\nvMuLocal = transformed.xz;' : ''}${districtAdminZone ? '\nvDaLocal = transformed.xz;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}\nuniform float uWet;\nuniform float uTime;\nuniform float uMist;\nuniform float uFirefly;\nuniform float uGlitterAmt;\nuniform float uWind;\n${NOISE}\n${GROUND_AO_DECLS}\n${WATER_DAMP_DECLS}${bazaarCentre ? '\nvarying vec2 vBzLocal;\nuniform vec2 uBazaarCentre;\nuniform float uBazaarRadius;' : ''}${busParkCentre ? '\nvarying vec2 vBpLocal;\nuniform vec2 uBusParkCentre;\nuniform float uBusParkRadius;' : ''}${hospitalCentre ? '\nvarying vec2 vHsLocal;\nuniform vec2 uHospitalCentre;\nuniform float uHospitalRadius;' : ''}${templeCentre ? '\nvarying vec2 vTmLocal;\nuniform vec2 uTempleCentre;\nuniform float uTempleRadius;' : ''}${campusCentre ? '\nvarying vec2 vCmLocal;\nuniform vec2 uCampusCentre;\nuniform float uCampusRadius;' : ''}${lanes ? '\nvarying vec2 vMlLocal;\nuniform vec2 uLanesMin;\nuniform vec2 uLanesMax;' : ''}${busStationZone ? '\nvarying vec2 vBsLocal;\nuniform vec2 uBsMin;\nuniform vec2 uBsMax;' : ''}${municipalZone ? '\nvarying vec2 vMuLocal;\nuniform vec2 uMuMin;\nuniform vec2 uMuMax;\nuniform vec3 uMuCity;\nuniform vec3 uMuMulti;' : ''}${districtAdminZone ? '\nvarying vec2 vDaLocal;\nuniform vec2 uDaMin;\nuniform vec2 uDaMax;' : ''}`)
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
          // ROUND 95: soaked ground re-greens — the dry-season drift
          // fades as wetness rises instead of staying straw in rain.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.02, 0.78), dry * greenish * 0.5 * (1.0 - uWet * 0.85));
          // Ground moisture mottle (Round 3): broad damp drifts darken
          // green ground at a different noise scale than the dry drift,
          // so lawns/fields/plots read moisture-varied rather than flat.
          // Purely tonal (the shader cannot see real drainage); no new
          // uniforms, so serialize re-application is unchanged.
          float dampM = smoothstep(0.58, 0.88, vpFbm(gp * 0.055 + 41.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.84, 0.76), dampM * greenish * 0.45);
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
            float paverTone = 0.9 + 0.18 * mix(0.5, vpHash(floor(pc)), vpCellAA(pc));
            diffuseColor.rgb *= mix(1.0, mix(0.74, paverTone, joint), plazaMask);
            float polish = smoothstep(0.55, 0.85, vpFbm(gp * 0.06 + 23.0));
            diffuseColor.rgb *= 1.0 - 0.07 * polish * plazaMask;
          }
          // Vegetation Round 1 close-range grass detail on greenish
          // ground: cluster mottling + blade-scale speckle (faded with
          // distance so it never shimmers), worn straw patches where
          // foot traffic thins the grass, and scrub/forest floor
          // (exact forest area colour) reading darker and denser than
          // lawn with leaf-litter speckle. Tonal only, no new uniforms
          // (serialize-safe); park/plaza branches above unchanged.
          // Field season tints stay clear of the scrub mask (pinned by
          // test), so fields never enter the forest-floor branch.
          float vegFade = clamp(1.0 - length(vViewPosition) / 220.0, 0.0, 1.0);
          float vegClump = vpNoise(gp * 1.4 + 71.0);
          float vegBlade = mix(0.5, vpNoise(gp * 9.0), vpCellAA(gp * 9.0));
          diffuseColor.rgb *= 1.0 + (vegClump - 0.5) * 0.16 * greenish;
          diffuseColor.rgb *= 1.0 + (vegBlade - 0.5) * 0.14 * greenish * vegFade;
          float vegWorn = smoothstep(0.60, 0.88, vpFbm(gp * 0.11 + 97.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.06, 0.66), vegWorn * greenish * 0.38);
          float scrubMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${FOREST_GREEN}));
          if (scrubMask > 0.001) {
            diffuseColor.rgb *= mix(1.0, 0.82 + 0.3 * vpFbm(gp * 0.3 + 13.0), scrubMask);
            float vegLitter = mix(0.14, step(0.86, vpHash(floor(gp * 6.0) + 37.0)), vpCellAA(gp * 6.0));
            diffuseColor.rgb *= 1.0 - vegLitter * 0.12 * scrubMask * vegFade;
          }
          // REALISM ROUND 4: mapped orchards/vineyards (exact sub colours)
          // read as plantations — planted rows at ~4 m spacing with a
          // canopy clump octave, faded when sub-pixel. Row direction is a
          // world axis (parametric; the data carries no row bearing).
          float plantMask = 1.0 - smoothstep(0.015, 0.05, min(distance(baseCol, ${ORCHARD_GREEN}), distance(baseCol, ${VINEYARD_GREEN})));
          if (plantMask > 0.001) {
            float rowCoord = gp.x * 0.25;
            float rowAA = clamp(1.0 - fwidth(rowCoord) * 1.6, 0.0, 1.0);
            float rows = mix(0.5, 0.5 + 0.5 * sin(rowCoord * 6.2831), rowAA);
            diffuseColor.rgb *= mix(1.0, 0.90 + 0.16 * rows, plantMask);
            diffuseColor.rgb *= 1.0 + (vpNoise(gp * 0.8 + 131.0) - 0.5) * 0.18 * plantMask;
          }

          // ROUND 133 crop-stage fields (cropStageFor mirror):
          // field-scale cells read as planted rows / harvested
          // stubble / fallow earth / plain green instead of one
          // green carpet. Park lawns, scrub and plantation rows
          // keep their own reads; AA/distance faded, wet soaks
          // stubble and fallow back toward green.
          // ROUND 148 tall phanta grass (exact meadow colour):
          // wind-combed streaks travelling with gusts, straw-green
          // mix; rain soaks it darker and flatter (phantaGrassAmount
          // mirror). Shuklaphanta's Imperata/Saccharum phanta, not lawn.
          float meadowMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${MEADOW_GREEN}));
          if (meadowMask > 0.001) {
            float phantaAmt = (0.35 + 0.65 * clamp(uWind, 0.0, 1.0)) * (1.0 - 0.55 * uWet);
            vec2 combP = vec2(gp.x * 0.22 - uTime * (0.25 + 0.9 * uWind), gp.y * 1.9);
            float comb = vpNoise(combP) * 0.65 + vpNoise(combP * 2.7 + 149.0) * 0.35;
            float gust148 = 0.5 + 0.5 * sin(dot(gp, vec2(0.055, 0.038)) - uTime * (0.55 + 1.5 * uWind));
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * mix(vec3(0.82, 0.95, 0.62), vec3(1.22, 1.12, 0.72), comb),
              meadowMask * phantaAmt * (0.45 + 0.55 * gust148));
            diffuseColor.rgb *= 1.0 + (comb - 0.5) * 0.22 * meadowMask * vegFade;
            // ROUND 149 managed phanta mosaic (phantaPlotStage mirror):
            // ~180 m management plots in cut/burn/regrowth/tall rotation
            // with dark cleared fire lines on plot borders. Parametric
            // character on the meadow class — no surveyed plot boundary,
            // no pinned deer/herd. Wet ground erases burn/cut contrast.
            float mosaicAmt = (1.0 - 0.6 * uWet) * meadowMask;
            vec2 plotCell = floor(gp / 180.0);
            float plotH = vpHash(plotCell + 149.0);
            float plotCut = step(plotH, 0.22);
            float plotBurn = step(0.22, plotH) * step(plotH, 0.34);
            float plotRegrow = step(0.34, plotH) * step(plotH, 0.52);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.48, 0.26),
              mosaicAmt * plotCut * 0.55);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.10),
              mosaicAmt * plotBurn * 0.7);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 1.08, 0.62),
              mosaicAmt * plotRegrow * 0.6);
            vec2 plotF = fract(gp / 180.0);
            float plotEdge = min(min(plotF.x, 1.0 - plotF.x), min(plotF.y, 1.0 - plotF.y)) * 180.0;
            float fireLine = 1.0 - smoothstep(1.2, 3.0, plotEdge);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.24, 0.16),
              mosaicAmt * fireLine * 0.65);
          }
          // ROUND 149 sal-forest floor (exact sal sub colour, tag-keyed
          // in osm.ts): deep closed-canopy shade, heavy leaf litter.
          float salMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${SAL_GREEN}));
          if (salMask > 0.001) {
            diffuseColor.rgb *= mix(1.0, 0.72 + 0.34 * vpFbm(gp * 0.22 + 149.0), salMask);
            float salLitter = mix(0.18, step(0.82, vpHash(floor(gp * 5.0) + 151.0)), vpCellAA(gp * 5.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.27, 0.16),
              salMask * salLitter * 0.35 * vegFade);
          }
          // ROUND 151 grassland phanta (natural=grassland): denser
          // seed-head speckle + wind comb than meadow, straw mix;
          // PROCEDURAL character on mapped polygon only.
          float grasslandMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${GRASSLAND_GREEN}));
          if (grasslandMask > 0.001) {
            float gAmt = (0.45 + 0.55 * clamp(uWind, 0.0, 1.0)) * (1.0 - 0.45 * uWet);
            float seed151 = step(0.86, vpHash(floor(gp * 6.0) + 151.0));
            float comb151 = vpNoise(vec2(gp.x * 0.3 - uTime * (0.3 + uWind), gp.y * 2.2));
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * mix(vec3(0.85, 0.97, 0.6), vec3(1.25, 1.15, 0.7), comb151),
              grasslandMask * gAmt * 0.55);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.62, 0.34),
              grasslandMask * seed151 * 0.35 * vegFade * (1.0 - 0.6 * uWet));
          }
          // ROUND 151 wetland reed fringe: vertical reed streaks +
          // dark wet mud between, flood sheen when wet (Phragmites/
          // Saccharum marsh character, PROCEDURAL).
          float wetlandMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${WETLAND_GREEN}));
          if (wetlandMask > 0.001) {
            float reed151 = vpNoise(vec2(gp.x * 3.5, gp.y * 0.35));
            diffuseColor.rgb *= mix(1.0, 0.68 + 0.5 * reed151, wetlandMask);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.2, 0.14),
              wetlandMask * (1.0 - reed151) * (0.25 + 0.45 * uWet) * vegFade);
            diffuseColor.rgb *= 1.0 + wetlandMask * uWet * 0.18;
          }
          // ROUND 151 riverine khair/sissoo floor: damper alluvial
          // shade + pale sand-silt patches (tag-keyed sub only).
          float riverineMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol, ${RIVERINE_GREEN}));
          if (riverineMask > 0.001) {
            float damp151 = 0.35 + 0.65 * uWet;
            diffuseColor.rgb *= mix(1.0, 0.66 + 0.3 * vpFbm(gp * 0.18 + 151.0), riverineMask * damp151);
            float silt151 = smoothstep(0.62, 0.8, vpFbm(gp * 0.06 + 153.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.58, 0.42),
              riverineMask * silt151 * 0.3 * (1.0 - 0.7 * uWet));
          }
          float cropFieldM = greenish * (1.0 - meadowMask) * (1.0 - parkMask) * (1.0 - scrubMask) * (1.0 - plantMask);
          if (cropFieldM > 0.001) {
            vec2 cropCell = floor(gp / 48.0);
            float cropH = vpHash(cropCell + 311.0);
            float cropRows = step(cropH, 0.34) * (1.0 - 0.35 * uWet);
            float cropStubble = step(0.34, cropH) * step(cropH, 0.52) * (1.0 - 0.75 * uWet);
            float cropFallow = step(0.52, cropH) * step(cropH, 0.64) * (1.0 - 0.7 * uWet);
            float cropAng = floor(fract(cropH * 7.31) * 4.0) * 0.7854;
            vec2 cropDir = vec2(cos(cropAng), sin(cropAng));
            float cropCoord = dot(gp, cropDir) * 1.4;
            float cropRowAA = clamp(1.0 - fwidth(cropCoord) * 1.6, 0.0, 1.0);
            float cropRow = mix(0.5, 0.5 + 0.5 * sin(cropCoord * 6.2831), cropRowAA);
            diffuseColor.rgb *= mix(1.0, 0.88 + 0.20 * cropRow, cropFieldM * cropRows * vegFade);
            float stubSpeck = mix(0.14, step(0.80, vpHash(floor(gp * 7.0) + 313.0)), vpCellAA(gp * 7.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.52, 0.30),
              cropFieldM * cropStubble * (0.35 + 0.45 * stubSpeck) * vegFade);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.36, 0.24),
              cropFieldM * cropFallow * 0.55 * (0.7 + 0.3 * vpFbm(gp * 0.2 + 317.0)));
          }
          // DETAIL ROUND 6: worn desire-path streaks across green ground
          // (pale foot-worn lines on two diagonal axes), leaf litter
          // clustered where the ground stays damp (not only in scrub),
          // and a mid-scale clump octave so green reads patchy at
          // mid-distance too. Tonal only, no new uniforms.
          diffuseColor.rgb *= 1.0 + (vpNoise(gp * 0.35 + 113.0) - 0.5) * 0.10 * greenish;
          float litterG = mix(0.12, step(0.88, vpHash(floor(gp * 6.0) + 109.0)), vpCellAA(gp * 6.0)) * dampM;
          diffuseColor.rgb *= 1.0 - litterG * 0.10 * greenish * vegFade;
          vec2 pd1 = vec2(dot(gp, vec2(0.83, 0.55)), dot(gp, vec2(-0.55, 0.83)));
          vec2 pd2 = vec2(dot(gp, vec2(0.55, -0.83)), dot(gp, vec2(0.83, 0.55)));
          float pathStreak = max(smoothstep(0.62, 0.86, vpNoise(vec2(pd1.x * 0.05, pd1.y * 0.9) + 103.0)), smoothstep(0.62, 0.86, vpNoise(vec2(pd2.x * 0.05, pd2.y * 0.9) + 107.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.05, 0.80), pathStreak * greenish * 0.30);
          // ROUND 87: bare-earth close-up — dry mud polygon cracks in
          // sun-baked patches, leaf-litter clusters and stone clusters
          // (seeded cells, AA/distance faded). Non-green ground only,
          // so lawns/fields keep their established reads.
          float bareM = 1.0 - greenish;
          if (bareM > 0.001) {
            float mudDry = smoothstep(0.5, 0.8, vpFbm(gp * 0.04 + 211.0));
            float mudCrackN = abs(vpFbm(gp * 1.5 + 223.0) - 0.5);
            float mudCrack = (1.0 - smoothstep(0.0, 0.03, mudCrackN)) * mudDry;
            diffuseColor.rgb *= 1.0 - 0.20 * mudCrack * bareM * vegFade * vpCellAA(gp * 1.5);
            float litterC = mix(0.06, step(0.90, vpHash(floor(gp * 5.0) + 227.0)), vpCellAA(gp * 5.0))
              * smoothstep(0.45, 0.75, vpFbm(gp * 0.07 + 229.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.26, 0.15), litterC * bareM * vegFade * 0.5);
            float stoneC = mix(0.05, step(0.92, vpHash(floor(gp * 8.0) + 233.0)), vpCellAA(gp * 8.0))
              * smoothstep(0.5, 0.8, vpFbm(gp * 0.09 + 239.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.50, 0.46), stoneC * bareM * vegFade * 0.55);
          }
          ${bazaarCentre ? `
          // Bazaar core ground micro-detail: damp soil patches, dry dust
          // drift, gravel speckle and weed flecks, fading at the band edge.
          float bzDist = distance(vBzLocal, uBazaarCentre);
          float bzMask = 1.0 - smoothstep(uBazaarRadius - 35.0, uBazaarRadius, bzDist);
          if (bzMask > 0.001) {
            float bzFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float damp = smoothstep(0.5, 0.8, vpFbm(gp * 0.035 + 31.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.70), damp * bzMask * 0.55);
            float dust = smoothstep(0.55, 0.85, vpFbm(gp * 0.06 + 47.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.94), dust * bzMask * 0.4);
            float gravel = mix(0.18, step(0.82, vpHash(floor(gp * 14.0))), vpCellAA(gp * 14.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * bzMask * bzFade;
            float gravel2 = mix(0.10, step(0.9, vpHash(floor(gp * 5.0) + 13.0)), vpCellAA(gp * 5.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.10 * bzMask * bzFade;
            float weed = mix(0.07, step(0.93, vpHash(floor(gp * 7.0) + 29.0)), vpCellAA(gp * 7.0)) * smoothstep(0.4, 0.7, vpFbm(gp * 0.08 + 53.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), weed * bzMask * bzFade * 0.5);
          }` : ''}
          ${busParkCentre ? `
          // Bus park apron: oil-stained idling patches, swept tyre polish,
          // coarse gravel and dust over bare earth, fading at the band edge.
          float bpDist = distance(vBpLocal, uBusParkCentre);
          float bpMask = 1.0 - smoothstep(uBusParkRadius - 30.0, uBusParkRadius, bpDist);
          if (bpMask > 0.001) {
            float bpFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float oil = smoothstep(0.52, 0.82, vpFbm(gp * 0.03 + 61.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.70, 0.68, 0.66), oil * bpMask * 0.6);
            float dust = smoothstep(0.55, 0.85, vpFbm(gp * 0.07 + 67.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.11, 1.06, 0.94), dust * bpMask * 0.45);
            // Swept tyre polish: elongated streak fields along both axes,
            // darkening where wheels run day after day.
            float polishX = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 0.05, gp.y * 1.1) + 71.0));
            float polishY = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 1.1, gp.y * 0.05) + 73.0));
            diffuseColor.rgb *= 1.0 - 0.10 * max(polishX, polishY) * bpMask;
            float gravel = mix(0.22, step(0.78, vpHash(floor(gp * 16.0) + 79.0)), vpCellAA(gp * 16.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.20 * bpMask * bpFade;
            float gravel2 = mix(0.12, step(0.88, vpHash(floor(gp * 6.0) + 83.0)), vpCellAA(gp * 6.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.12 * bpMask * bpFade;
            // Weeds creep back where the apron meets the band edge.
            float edgeWeed = mix(0.08, step(0.92, vpHash(floor(gp * 7.0) + 89.0)), vpCellAA(gp * 7.0)) * smoothstep(0.55, 0.95, bpDist / uBusParkRadius);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * bpMask * bpFade * 0.5);
          }` : ''}
          ${hospitalCentre ? `
          // Hospital courtyard: swept pale dirt — dust drift, fine gravel,
          // damp patches by the drains, weeds only at the band edge.
          float hsDist = distance(vHsLocal, uHospitalCentre);
          float hsMask = 1.0 - smoothstep(uHospitalRadius - 30.0, uHospitalRadius, hsDist);
          if (hsMask > 0.001) {
            float hsFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float dust = smoothstep(0.5, 0.85, vpFbm(gp * 0.05 + 107.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * hsMask * 0.45);
            float damp = smoothstep(0.55, 0.85, vpFbm(gp * 0.04 + 109.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * hsMask * 0.5);
            float gravel = mix(0.20, step(0.8, vpHash(floor(gp * 15.0) + 113.0)), vpCellAA(gp * 15.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * hsMask * hsFade;
            float gravel2 = mix(0.10, step(0.9, vpHash(floor(gp * 5.0) + 127.0)), vpCellAA(gp * 5.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.09 * hsMask * hsFade;
            float edgeWeed = step(0.93, vpHash(floor(gp * 7.0) + 131.0)) * smoothstep(0.6, 0.95, hsDist / uHospitalRadius);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * hsMask * hsFade * 0.5);
          }` : ''}
          ${templeCentre ? `
          // Temple courtyard surround: packed swept earth — dust drift,
          // fine gravel speckle, damp patches, weeds only at the band edge.
          float tmDist = distance(vTmLocal, uTempleCentre);
          float tmMask = 1.0 - smoothstep(uTempleRadius - 25.0, uTempleRadius, tmDist);
          if (tmMask > 0.001) {
            float tmFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float dust = smoothstep(0.5, 0.85, vpFbm(gp * 0.05 + 157.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * tmMask * 0.45);
            float damp = smoothstep(0.55, 0.85, vpFbm(gp * 0.04 + 163.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * tmMask * 0.5);
            float gravel = step(0.8, vpHash(floor(gp * 15.0) + 167.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * tmMask * tmFade;
            float gravel2 = step(0.9, vpHash(floor(gp * 5.0) + 173.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.09 * tmMask * tmFade;
            float edgeWeed = step(0.93, vpHash(floor(gp * 7.0) + 179.0)) * smoothstep(0.6, 0.95, tmDist / uTempleRadius);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * tmMask * tmFade * 0.5);
          }` : ''}
          ${campusCentre ? `
          // Campus maidan: played-on grass — worn bare patches, dry drift,
          // fine gravel on the dirt surround, weeds at the band edge.
          float cmDist = distance(vCmLocal, uCampusCentre);
          float cmMask = 1.0 - smoothstep(uCampusRadius - 30.0, uCampusRadius, cmDist);
          if (cmMask > 0.001) {
            float cmFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float worn = smoothstep(0.55, 0.85, vpFbm(gp * 0.045 + 181.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.04, 0.76), worn * cmMask * 0.5);
            float bare = smoothstep(0.62, 0.88, vpFbm(gp * 0.08 + 191.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.54, 0.40), bare * cmMask * 0.35);
            float dust = smoothstep(0.5, 0.85, vpFbm(gp * 0.05 + 193.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 1.04, 0.94), dust * cmMask * 0.4);
            float gravel = step(0.8, vpHash(floor(gp * 15.0) + 197.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.14 * cmMask * cmFade;
            float gravel2 = step(0.9, vpHash(floor(gp * 5.0) + 199.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.08 * cmMask * cmFade;
            float edgeWeed = step(0.93, vpHash(floor(gp * 7.0) + 211.0)) * smoothstep(0.6, 0.95, cmDist / uCampusRadius);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * cmMask * cmFade * 0.5);
          }` : ''}
          ${lanes ? `
          // MAH-002 market lanes ground micro-detail: the bazaar recipe
          // (damp soil, dust drift, gravel speckle, weed flecks) over the
          // planned-grid rectangle, fading at the rectangle edge and
          // excluded from the MAH-001 disc (the bazaar branch above owns
          // the disc; this fades in just outside it).
          float mlEdge = min(min(vMlLocal.x - uLanesMin.x, uLanesMax.x - vMlLocal.x), min(vMlLocal.y - uLanesMin.y, uLanesMax.y - vMlLocal.y));
          float mlMask = smoothstep(-8.0, 22.0, mlEdge) * smoothstep(uBazaarRadius - 5.0, uBazaarRadius + 20.0, distance(vMlLocal, uBazaarCentre));
          if (mlMask > 0.001) {
            float mlFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float damp = smoothstep(0.5, 0.8, vpFbm(gp * 0.035 + 223.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.70), damp * mlMask * 0.55);
            float dust = smoothstep(0.55, 0.85, vpFbm(gp * 0.06 + 229.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.94), dust * mlMask * 0.4);
            float gravel = step(0.82, vpHash(floor(gp * 14.0) + 233.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * mlMask * mlFade;
            float gravel2 = step(0.9, vpHash(floor(gp * 5.0) + 239.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.10 * mlMask * mlFade;
            float weed = mix(0.07, step(0.93, vpHash(floor(gp * 7.0) + 241.0)), vpCellAA(gp * 7.0)) * smoothstep(0.4, 0.7, vpFbm(gp * 0.08 + 251.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), weed * mlMask * mlFade * 0.5);
          }` : ''}
          ${busStationZone ? `
          // MAH-003 bus station ground: pale concrete along the northern
          // developed strip (shelters / ticket building), mud and
          // standing-puddle darkening over the dirt centre/south/west,
          // gravel speckle and swept tyre polish throughout (imagery:
          // concrete north, compacted dirt/gravel elsewhere, poor
          // drainage with monsoon puddles).
          float bsEdge = min(min(vBsLocal.x - uBsMin.x, uBsMax.x - vBsLocal.x), min(vBsLocal.y - uBsMin.y, uBsMax.y - vBsLocal.y));
          float bsMask = smoothstep(-8.0, 22.0, bsEdge);
          if (bsMask > 0.001) {
            float bsFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            // Northern concrete strip (within ~38 m of the north edge).
            float conc = (1.0 - smoothstep(26.0, 44.0, vBsLocal.y - uBsMin.y)) * bsMask;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.60, 0.55), conc * 0.55);
            float concJoint = smoothstep(0.0, 0.03, min(fract(gp.x / 3.0), fract(gp.y / 3.0)));
            diffuseColor.rgb *= 1.0 - 0.10 * (1.0 - concJoint) * conc;
            // Mud: broad wet darkening, strongest away from the concrete.
            float mud = smoothstep(0.48, 0.8, vpFbm(gp * 0.028 + 307.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.62, 0.58), mud * bsMask * (1.0 - conc) * 0.6);
            // Standing puddles: small very dark patches in the mud lows.
            float puddle = smoothstep(0.68, 0.78, vpFbm(gp * 0.045 + 311.0)) * smoothstep(0.45, 0.7, vpFbm(gp * 0.02 + 313.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.18), puddle * bsMask * (1.0 - conc) * 0.7);
            float polishX = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 0.05, gp.y * 1.1) + 317.0));
            float polishY = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 1.1, gp.y * 0.05) + 331.0));
            diffuseColor.rgb *= 1.0 - 0.09 * max(polishX, polishY) * bsMask;
            float gravel = step(0.78, vpHash(floor(gp * 16.0) + 337.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.18 * bsMask * bsFade;
            float dust = smoothstep(0.55, 0.85, vpFbm(gp * 0.07 + 347.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.94), dust * bsMask * (1.0 - conc) * 0.35);
          }` : ''}
          ${municipalZone ? `
          // MAH-004 municipal ground: the executive compound's swept
          // dirt forecourt (pale dust drift, fine gravel, damp
          // patches, worn vehicle polish) and the satellite grounds
          // (City Hall's open grass plot reads worn and dry; the
          // Multipurpose forecourt stays swept). Suppressed where
          // the MAH-002 lanes / AREA-004 hospital masks apply so the
          // shared boundary strips keep their earlier ground reads.
          float muEdge = min(min(vMuLocal.x - uMuMin.x, uMuMax.x - vMuLocal.x), min(vMuLocal.y - uMuMin.y, uMuMax.y - vMuLocal.y));
          float muMask = smoothstep(-8.0, 22.0, muEdge);
          float muCityMask = uMuCity.z > 0.5 ? 1.0 - smoothstep(uMuCity.z - 30.0, uMuCity.z, distance(vMuLocal, uMuCity.xy)) : 0.0;
          float muMultiMask = uMuMulti.z > 0.5 ? 1.0 - smoothstep(uMuMulti.z - 25.0, uMuMulti.z, distance(vMuLocal, uMuMulti.xy)) : 0.0;
          muMask = max(muMask, max(muCityMask, muMultiMask));
          ${lanes ? 'muMask *= 1.0 - mlMask;' : ''}
          ${hospitalCentre ? 'muMask *= 1.0 - hsMask;' : ''}
          if (muMask > 0.001) {
            float muFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float dust = smoothstep(0.5, 0.85, vpFbm(gp * 0.05 + 379.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * muMask * 0.45);
            float damp = smoothstep(0.55, 0.85, vpFbm(gp * 0.04 + 383.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * muMask * 0.5);
            float gravel = step(0.8, vpHash(floor(gp * 15.0) + 389.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * muMask * muFade;
            float gravel2 = step(0.9, vpHash(floor(gp * 5.0) + 397.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.09 * muMask * muFade;
            // Worn vehicle polish on the forecourt (not on the City
            // Hall grass plot, which instead reads dry and worn).
            float polishX = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 0.05, gp.y * 1.1) + 401.0));
            float polishY = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 1.1, gp.y * 0.05) + 409.0));
            diffuseColor.rgb *= 1.0 - 0.08 * max(polishX, polishY) * muMask * (1.0 - muCityMask);
            float worn = smoothstep(0.55, 0.85, vpFbm(gp * 0.045 + 419.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.04, 0.76), worn * muCityMask * 0.5);
            float edgeWeed = mix(0.07, step(0.93, vpHash(floor(gp * 7.0) + 421.0)), vpCellAA(gp * 7.0)) * smoothstep(0.6, 0.95, vpFbm(gp * 0.08 + 431.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * muMask * muFade * 0.5);
          }` : ''}
          ${districtAdminZone ? `
          // MAH-005 government-cluster ground: swept institutional
          // ground over the cluster (pale dust drift, fine gravel,
          // damp patches, worn vehicle polish on the forecourts,
          // edge weeds). Suppressed where the MAH-002 lanes /
          // AREA-004 hospital / MAH-003 station / MAH-004 municipal
          // masks apply (MAH-005 yields to earlier areas).
          float daEdge = min(min(vDaLocal.x - uDaMin.x, uDaMax.x - vDaLocal.x), min(vDaLocal.y - uDaMin.y, uDaMax.y - vDaLocal.y));
          float daMask = smoothstep(-8.0, 22.0, daEdge);
          ${lanes ? 'daMask *= 1.0 - mlMask;' : ''}
          ${hospitalCentre ? 'daMask *= 1.0 - hsMask;' : ''}
          ${busStationZone ? 'daMask *= 1.0 - bsMask;' : ''}
          ${municipalZone ? 'daMask *= 1.0 - muMask;' : ''}
          if (daMask > 0.001) {
            float daFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float dust = smoothstep(0.5, 0.85, vpFbm(gp * 0.05 + 541.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.09, 1.05, 0.94), dust * daMask * 0.45);
            float damp = smoothstep(0.55, 0.85, vpFbm(gp * 0.04 + 547.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.77, 0.73), damp * daMask * 0.5);
            float gravel = step(0.8, vpHash(floor(gp * 15.0) + 557.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * daMask * daFade;
            float gravel2 = step(0.9, vpHash(floor(gp * 5.0) + 563.0));
            diffuseColor.rgb *= 1.0 - gravel2 * 0.09 * daMask * daFade;
            float polishX = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 0.05, gp.y * 1.1) + 569.0));
            float polishY = smoothstep(0.55, 0.8, vpNoise(vec2(gp.x * 1.1, gp.y * 0.05) + 571.0));
            diffuseColor.rgb *= 1.0 - 0.08 * max(polishX, polishY) * daMask;
            float edgeWeed = step(0.93, vpHash(floor(gp * 7.0) + 577.0)) * smoothstep(0.6, 0.95, vpFbm(gp * 0.08 + 587.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.42, 0.20), edgeWeed * daMask * daFade * 0.5);
          }` : ''}
          // OVERHAUL PHASE 1 (§15/§16 environment, §21 materials) —
          // city-wide ground micro-detail outside the MAH bands
          // (parametric dressing, never surveyed scatter): small
          // stones and soil clods showing through bare earth, dry
          // straw flecks and seed-head speckle in grass, and worn
          // aggregate speckle on plaza paving. AA/distance faded.
          float p1Fade = clamp(1.0 - length(vViewPosition) / 260.0, 0.0, 1.0);
          float earthMask = (1.0 - greenish) * (1.0 - plazaMask) * (1.0 - parkMask);
          float p1Stone = mix(0.14, step(0.86, vpHash(floor(gp * 9.0) + 601.0)), vpCellAA(gp * 9.0));
          diffuseColor.rgb *= 1.0 + (p1Stone - 0.14) * 0.22 * earthMask * p1Fade;
          float p1Clod = vpNoise(gp * 3.2 + 607.0);
          diffuseColor.rgb *= 1.0 + (p1Clod - 0.5) * 0.16 * earthMask * p1Fade;
          float p1DryFleck = mix(0.10, step(0.90, vpHash(floor(gp * 11.0) + 613.0)), vpCellAA(gp * 11.0)) * smoothstep(0.4, 0.75, vpFbm(gp * 0.09 + 617.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.08, 0.62), p1DryFleck * greenish * p1Fade * 0.6);
          float p1Seed = mix(0.05, step(0.95, vpHash(floor(gp * 16.0) + 619.0)), vpCellAA(gp * 16.0));
          diffuseColor.rgb *= 1.0 + p1Seed * 0.20 * greenish * p1Fade;
          float p1PlazaAgg = mix(0.5, vpHash(floor(gp * 13.0) + 631.0), vpCellAA(gp * 13.0));
          diffuseColor.rgb *= 1.0 + (p1PlazaAgg - 0.5) * 0.15 * plazaMask * p1Fade;
          // ROUND 95: wet grass/earth deepens and saturates with
          // ground wetness (foliage/bark take the same uWet dose, so
          // the whole scene wets consistently, not just roads).
          if (uWet > 0.001) {
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.84, 0.66), uWet * greenish * 0.55);
            diffuseColor.rgb *= 1.0 - uWet * (1.0 - greenish) * 0.22;
            // Rain splash rings on bare earth/plaza at inspection
            // range: expanding hash-cell rings while it is wet.
            float splashFade = clamp(1.0 - length(vViewPosition) / 90.0, 0.0, 1.0) * vpCellAA(gp * 3.0);
            vec2 splashCell = floor(gp * 3.0);
            float splashH = vpHash(splashCell + 733.0);
            vec2 splashLocal = fract(gp * 3.0) - 0.5;
            float splashPhase = fract(uTime * 1.4 + splashH * 7.0);
            float splashRing = (1.0 - smoothstep(0.0, 0.05, abs(length(splashLocal) - splashPhase * 0.42)))
              * (1.0 - splashPhase) * step(0.55, splashH);
            diffuseColor.rgb += vec3(0.10, 0.11, 0.11) * splashRing * splashFade * uWet * (1.0 - greenish * 0.75);
          }
          // ROUND 114: patchy ground mist drifting over low/wet
          // ground (dawn/dusk + fog state; uMist from envSystems.
          // mistAmount) — two slow noise layers so banks pool and
          // tear instead of a uniform fog wash. Distance-faded so
          // aerial views keep their read.
          if (uMist > 0.001) {
            vec2 mistP = gp * 0.012 + vec2(uTime * 0.008, uTime * 0.003);
            float mistN = vpFbm(mistP) * 0.65 + vpFbm(mistP * 2.7 + 41.0) * 0.35;
            float mistM = smoothstep(0.52, 0.82, mistN) * uMist;
            mistM *= clamp(1.15 - length(vViewPosition) / 900.0, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.85, 0.86), mistM * 0.42);
          }
          // ROUND 114: dusk fireflies over greens — sparse seeded
          // cells, each a soft point with its own slow blink phase
          // (uFirefly from envSystems.fireflyAmount). Inspection
          // range only; AA-faded so they never alias into noise.
          if (uFirefly > 0.001 && greenish > 0.05) {
            float ffFade = clamp(1.0 - length(vViewPosition) / 140.0, 0.0, 1.0) * vpCellAA(gp * 1.4);
            vec2 ffCell = floor(gp * 1.4);
            float ffH = vpHash(ffCell + 911.0);
            vec2 ffLocal = fract(gp * 1.4) - 0.5;
            float ffBlink = pow(max(sin(uTime * (0.7 + ffH) + ffH * 43.0), 0.0), 6.0);
            float ffDot = (1.0 - smoothstep(0.02, 0.16, length(ffLocal))) * step(0.965, ffH);
            diffuseColor.rgb += vec3(0.55, 0.75, 0.25) * ffDot * ffBlink * ffFade * uFirefly * greenish;
          }
          // ROUND 115 canopy dapple: sun flecks through leaves
          // drift slowly over green ground in direct sun
          // (dappleAmount mirror; uGlitterAmt is the shared
          // sun/moon amount, wet sky closes it down). Two
          // noise scales so flecks cluster like real canopy
          // gaps; AA/distance faded, greens only.
          float dappleAmt = min(0.35, uGlitterAmt * (1.0 - 0.8 * uWet) * 0.35);
          if (dappleAmt > 0.001 && greenish > 0.05) {
            vec2 dapP = gp * 0.55 + vec2(uTime * 0.015, uTime * 0.006);
            float dapN = vpFbm(dapP) * 0.6 + vpNoise(dapP * 3.1 + 71.0) * 0.4;
            float dapFleck = smoothstep(0.62, 0.92, dapN);
            float dapFade = clamp(1.0 - length(vViewPosition) / 220.0, 0.0, 1.0)
              * vpCellAA(gp * 0.55);
            diffuseColor.rgb *= 1.0 + dapFleck * dappleAmt * greenish * dapFade;
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * vec3(1.08, 1.06, 0.88),
              dapFleck * dappleAmt * greenish * dapFade);
          }
          ${groundAOSampleGLSL('gp')}
          ${waterDampSampleGLSL('gp')}
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|groundToneR151${bazaarCentre ? 'Bz' : ''}${busParkCentre ? 'Bp' : ''}${hospitalCentre ? 'Hs' : ''}${templeCentre ? 'Tm' : ''}${campusCentre ? 'Cm' : ''}${lanes ? 'Ml' : ''}${busStationZone ? 'Bs' : ''}${municipalZone ? 'Mu' : ''}${districtAdminZone ? 'Da' : ''}`;
  mat.needsUpdate = true;
}

/**
 * Stylised water: deepens the colour at grazing angles (fresnel) and adds a cheap
 * animated normal ripple so the sun glints off the surface instead of a flat fill.
 * The realistic view has its own full water shader.
 *
 * Animation Round 2 (`flow`): where the geometry carries an `aFlow` vector
 * (direction × speed from the waterway data), the ripple pattern is sampled
 * in the flow frame and scrolled downstream — rivers and canals visibly
 * flow along their data direction; still water (zero flow) keeps the
 * original counter-scrolling shimmer.
 *
 * Animation Round 3: the flow variant also reads `aLat` (lateral position
 * across the channel) and `aFoam` (baked bridge-pier churn). The current
 * runs faster mid-channel than at the banks (parabolic profile, the same
 * formula as geometry.ts `flowProfileFor`), slow eddies break up the
 * scroll so it never reads as a uniform conveyor, foam streaks form along
 * the banks and around piers, and slow depth-tint bands drift downstream
 * for a gentle level-variation feel. All shader-side: no new geometry.
 */
export function patchWaterGlint(mat: THREE.Material, flow = false) {
  if (mat.userData.waterGlintPatched) return;
  mat.userData.waterGlintPatched = true;
  mat.userData.waterGlint = 1;
  mat.userData.waterFlow = flow ? 1 : 0;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    // REALISM ROUND 6: sun/moon glitter uniforms (shared, CityScene-driven).
    shader.uniforms.uGlitterDir = visualUniforms.uGlitterDir;
    shader.uniforms.uGlitterAmt = visualUniforms.uGlitterAmt;
    // ROUND 92: live sky colours + wetness (rain dimples).
    shader.uniforms.uSkyHorizon = visualUniforms.uSkyHorizon;
    shader.uniforms.uSkyZenith = visualUniforms.uSkyZenith;
    shader.uniforms.uWet = visualUniforms.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_POS}${flow ? '\nattribute vec2 aFlow;\nvarying vec2 vFlow;\nattribute float aLat;\nvarying float vLat;\nattribute float aFoam;\nvarying float vFoam;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvVpWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;${flow ? '\nvFlow = aFlow;\nvLat = aLat;\nvFoam = aFoam;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${WORLD_POS}\nuniform float uTime;\nuniform vec3 uGlitterDir;\nuniform float uGlitterAmt;\nuniform vec3 uSkyHorizon;\nuniform vec3 uSkyZenith;\nuniform float uWet;\nfloat vpGlitter = 0.0;${flow ? '\nvarying vec2 vFlow;\nvarying float vLat;\nvarying float vFoam;' : ''}\n${NOISE}\n${WATER_TURBIDITY_GLSL}\n${FISH_RISE_GLSL}
        float vpWave(vec2 p) {
          float t = uTime;
          ${flow ? `
          float fAmt = length(vFlow);
          if (fAmt > 0.01) {
            vec2 fd = vFlow / fAmt;
            vec2 fp = vec2(dot(p, fd), dot(p, vec2(-fd.y, fd.x)));
            // Cross-channel profile (geometry.ts flowProfileFor): the
            // current runs fastest mid-channel, slowest at the banks.
            float prof = 1.0 - 0.55 * vLat * vLat;
            // Slow eddies: patchy current strength so the scroll never
            // reads as a uniform conveyor belt.
            float eddy = 0.7 + 0.6 * vpNoise(vec2(fp.x * 0.06 - t * 0.25 * fAmt, fp.y * 0.35));
            float flowH = vpNoise(vec2(fp.x * 0.55 - t * 1.1 * fAmt * prof, fp.y * 2.4)) * 0.7
              + vpNoise(vec2(fp.x * 1.6 - t * 2.2 * fAmt * prof, fp.y * 4.5)) * 0.3;
            flowH *= eddy;
            // Churn where the water is disturbed: banks and bridge piers.
            float churn = smoothstep(0.68, 0.97, abs(vLat)) + vFoam;
            flowH += churn * vpNoise(vec2(fp.x * 2.2 - t * 3.4 * fAmt * prof, fp.y * 9.0)) * 0.35;
            float stillH = vpNoise(p * 0.35 + vec2(t * 0.05, t * 0.03)) * 0.7
              + vpNoise(p * 1.4 + vec2(-t * 0.18, t * 0.11)) * 0.3;
            return mix(stillH, flowH, clamp(fAmt, 0.0, 1.0));
          }` : ''}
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
          diffuseColor.rgb = mix(diffuseColor.rgb, uSkyHorizon * 0.85, fres * 0.45);
          // REALISM COMPLETION: reflected sky — the mirror ray's
          // elevation picks a horizon→zenith gradient (pale at the
          // horizon, deeper overhead), dimmed at night via the
          // glitter amount (sun ~1 by day, moon ≤0.4 after dark),
          // plus a broad sun/moon sheen path around the glitter
          // direction. Flat-normal reflection; the sharp glitter
          // streak from the perturbed normal is added after lighting.
          vec3 reflDir = reflect(vDir, vec3(0.0, 1.0, 0.0));
          // ROUND 92: reflect the LIVE sky (dusk/overcast/mono/night
          // correct) instead of hardcoded day blue.
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.6, 0.0, 1.0));
          skyRefl *= 0.25 + 0.75 * clamp(uGlitterAmt, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, skyRefl, fres * 0.55);
          float sheen = pow(max(dot(reflDir, uGlitterDir), 0.0), 6.0) * uGlitterAmt;
          diffuseColor.rgb += vec3(0.30, 0.34, 0.38) * sheen * fres;
          // ROUND 111 reflected-bank band: at grazing angles the
          // far bank/vegetation mirrors as a dark green-brown band
          // under the sky reflection (still water read too much
          // like sky alone). Fresnel-gated, glitter-scaled so
          // night/mono stay honest.
          float bankRefl = pow(fres, 2.0) * clamp(uGlitterAmt, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(0.55, 0.68, 0.50), bankRefl * 0.35);
          // REALISM ROUND 3: sun sparkle — small bright glints where the
          // ripple facets catch the light, strongest at grazing angles,
          // band-limited so distant water stays calm.
          float sparkleN = vpNoise(vVpWPos.xz * 6.0 + vec2(uTime * 0.7, -uTime * 0.5));
          float sparkleFade = clamp(1.0 - length(vViewPosition) / 500.0, 0.0, 1.0) * clamp(1.0 - max(fwidth(vVpWPos.x), fwidth(vVpWPos.z)) * 6.0 * 1.4, 0.0, 1.0);
          float sparkle = smoothstep(0.78, 0.95, sparkleN) * (0.25 + 0.75 * fres) * sparkleFade;
          diffuseColor.rgb += vec3(0.55, 0.62, 0.68) * sparkle * 0.35;
          // ROUND 87: sparse floating leaf litter drifting on the
          // surface (slow scroll, distance-faded) — still ponds and
          // river margins stop reading as clean glass.
          vec2 leafP = vVpWPos.xz * 1.7 + vec2(uTime * 0.03, uTime * 0.017);
          float leafFleck = mix(0.02, step(0.965, vpHash(floor(leafP) + 241.0)), vpCellAA(leafP));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.34, 0.16), leafFleck * sparkleFade * 0.6);
          // ROUND 95: algae / duckweed mat on STILL water only
          // (ponds, park water, zero-flow polygons): patchy green
          // film with a finer duckweed speckle, broken by slow
          // drift so it never reads as a flat green fill. Flowing
          // channels stay clear of it (current sweeps the mat away).
          ${flow ? 'float stillK = 1.0 - clamp(length(vFlow) * 4.0, 0.0, 1.0);' : 'float stillK = 1.0;'}
          if (stillK > 0.001) {
            float algae = smoothstep(0.52, 0.78, vpFbm(vVpWPos.xz * 0.045 + vec2(uTime * 0.004, 0.0) + 811.0)) * stillK;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.30, 0.12), algae * 0.55);
            float duck = mix(0.05, step(0.90, vpHash(floor(vVpWPos.xz * 9.0) + 823.0)), vpCellAA(vVpWPos.xz * 9.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.44, 0.16), duck * algae * sparkleFade * 0.7);
          }
          // ROUND 139 monsoon turbidity (Prompt 6): rain-swollen
          // flowing water runs muddy tan-brown with runoff silt,
          // still ponds only murk slightly; dry = exactly the old
          // clear look. Patchy drift so the silt load never reads
          // as a flat fill; the mix also mutes the sky reflection
          // and sparkle above, as turbid water reflects less.
          float turb139 = r139Turbidity(uWet, ${flow ? 'clamp(length(vFlow) / 1.4, 0.0, 1.0)' : '0.0'});
          if (turb139 > 0.001) {
            float siltPatch = 0.65 + 0.55 * vpFbm(vVpWPos.xz * 0.02 + vec2(uTime * 0.01, -uTime * 0.006) + 139.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.22),
              clamp(turb139 * 0.65 * siltPatch, 0.0, 0.85));
          }
          // ROUND 147 fish rises on calm still water / slack
          // margins: expanding rings, rain/current erase them.
          float rise147 = r147FishRise(vVpWPos.xz, uTime,
            stillK * stillK * (1.0 - smoothstep(0.08, 0.55, uWet)));
          diffuseColor.rgb += vec3(0.35, 0.42, 0.45) * rise147 * sparkleFade * 0.5;
          ${flow ? `
          // REALISM ROUND 6: shallow wet margin — the water darkens
          // toward the banks where it runs thin over wet earth (the foam
          // below still mixes over it, so churned banks stay bright).
          diffuseColor.rgb *= 1.0 - 0.38 * smoothstep(0.78, 1.0, abs(vLat));
          // Animation Round 3: foam streaks along the banks and around
          // bridge piers, plus slow depth-tint bands drifting downstream
          // (a gentle level-variation feel, no geometry change). Foam is
          // distance-faded so distant rivers stay calm.
          float fAmtC = length(vFlow);
          if (fAmtC > 0.01) {
            vec2 fdC = vFlow / fAmtC;
            vec2 fpC = vec2(dot(vVpWPos.xz, fdC), dot(vVpWPos.xz, vec2(-fdC.y, fdC.x)));
            float profC = 1.0 - 0.55 * vLat * vLat;
            float lvl = vpNoise(vec2(fpC.x * 0.045 - uTime * 0.18 * fAmtC, fpC.y * 0.16));
            diffuseColor.rgb *= 0.9 + 0.2 * lvl;
            float foamFade = clamp(1.0 - length(vViewPosition) / 600.0, 0.0, 1.0);
            float foamN = vpNoise(vec2(fpC.x * 1.4 - uTime * 2.6 * fAmtC * profC, fpC.y * 7.0)) * 0.6
              + vpNoise(vec2(fpC.x * 3.5 - uTime * 4.5 * fAmtC * profC, fpC.y * 14.0)) * 0.4;
            float bankF = smoothstep(0.68, 0.97, abs(vLat));
            float foam = clamp(bankF * smoothstep(0.42, 0.72, foamN) * 0.8 + vFoam * smoothstep(0.3, 0.65, foamN), 0.0, 1.0) * foamFade;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.92, 0.97, 0.98), vec3(0.78, 0.72, 0.58), turb139 * 0.7), foam * 0.85); // R139 silt-stained foam
            // ROUND 95: Mahakali sediment — turbid tan-green water
            // hugging the banks (silt settles where the current
            // slackens) under clearer mid-channel flow, plus long
            // downstream current streaks (elongated in the flow
            // frame) so the surface reads as moving water, and a
            // broken bright foam line right at the water's edge.
            float sediment = smoothstep(0.45, 0.95, abs(vLat)) * (0.45 + 0.55 * vpNoise(vec2(fpC.x * 0.05 - uTime * 0.10 * fAmtC, fpC.y * 0.22)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.40, 0.26), sediment * (0.38 + 0.4 * turb139) * foamFade); // R139
            float streak = smoothstep(0.58, 0.85, vpNoise(vec2(fpC.x * 0.10 - uTime * 0.55 * fAmtC * profC, fpC.y * 2.6)));
            diffuseColor.rgb *= 1.0 + (streak - 0.5) * 0.16 * foamFade * profC;
            float edgeFoam = smoothstep(0.93, 0.995, abs(vLat)) * smoothstep(0.35, 0.7, foamN);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.95, 0.95), edgeFoam * foamFade * 0.55);
          }` : ''}
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float fade = clamp(1.0 - length(vViewPosition) / 1500.0, 0.15, 1.0);
          float rainDimple = uWet * vpNoise(vVpWPos.xz * 9.0 + vec2(uTime * 2.6, -uTime * 2.1)) * 0.10;
          normal = vpBump(-vViewPosition, normal, (vpWave(vVpWPos.xz) * 0.22 + rainDimple) * fade);
          // REALISM ROUND 6: true sun/moon glitter — a view-dependent
          // specular streak from the perturbed normal (the R3 sparkle is
          // noise-only and ignores where the light actually is). Added
          // to outgoingLight after the lighting pass below.
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          vec3 vDirW = normalize(cameraPosition - vVpWPos);
          vec3 hv = normalize(vDirW + uGlitterDir);
          vpGlitter = pow(max(dot(nW, hv), 0.0), 180.0) * uGlitterAmt * clamp(1.0 - length(vViewPosition) / 900.0, 0.0, 1.0);
        }`,
      )
      // outgoingLight is declared after lights_fragment_end in this
      // three version, so the glitter lands just before opaque_fragment.
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight += vec3(0.85, 0.92, 1.0) * vpGlitter * 1.5;
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|waterGlintR147${flow ? 'F' : ''}`;
  mat.needsUpdate = true;
}

/**
 * ROUND 110 crown silhouette de-clone (JS mirror of the morph family
 * in patchCrownSway's vertex shader, same convention as
 * vehicleVariationR85): every broadleaf crown shares ONE geometry, so
 * colour/lean/scale variation still left 721 identical silhouettes.
 * The shader displaces each instance's vertices radially with a
 * position-seeded 3+5-lobe pattern plus a small vertical squash, so
 * no two crowns/bushes/tufts/palm crowns share an outline. Render-
 * side only: instance matrices and snapshot data untouched, zero new
 * triangles/draw calls. Hostile coordinates sanitised.
 */
export function crownMorphProfile(x: number, z: number): {
  phaseA: number; phaseB: number; ampScale: number; squash: number;
  /** ROUND 112 crown lean direction/amount (unit-ish, |v| ≤ 1). */
  leanX: number; leanZ: number;
} {
  const fin = (v: number) => (Number.isFinite(v) ? v : 0);
  const h = (salt: number) => {
    let t = (Math.imul(Math.round(fin(x) * 2) + salt * 7919, 2654435761)
      ^ Math.imul(Math.round(fin(z) * 2) - salt * 104729, 40503)) >>> 0;
    t ^= t >>> 13; t = Math.imul(t, 0x5bd1e995) >>> 0; t ^= t >>> 15;
    return (t >>> 0) / 4294967296;
  };
  const leanAng = h(5) * Math.PI * 2;
  const leanAmt = h(6); // ROUND 112: most crowns near-plumb, some lean
  return {
    phaseA: h(1) * Math.PI * 2,
    phaseB: h(2) * Math.PI * 2,
    ampScale: 0.55 + h(3) * 0.45,
    squash: 0.95 + h(4) * 0.1,
    leanX: Math.cos(leanAng) * leanAmt,
    leanZ: Math.sin(leanAng) * leanAmt,
  };
}

/** Peak morph displacement (m) for a foliage span; crowns ~0.16 m. */
export function crownMorphAmp(span: number): number {
  const s = Number.isFinite(span) ? Math.abs(span) : 0;
  return Math.min(s * 0.045, 0.16);
}

/**
 * Gentle wind sway for instanced foliage (tree crowns, bushes): the top of each
 * crown leans a few centimetres on a slow sine, phased per instance from its
 * position so a street of trees never moves in lockstep. `base`/`span` map local
 * height to the sway weight; `amp` is the peak lean in metres. Amplitude is small
 * enough that the (unpatched, on-demand) shadow map never visibly disagrees.
 * ROUND 110: the same vertex block first applies the per-instance
 * silhouette morph (crownMorphProfile) — riding this patch means
 * stylised, real (realistic.ts re-applies sway) and serialised
 * foliage all de-clone with no new flags crossing the worker.
 */
export function patchCrownSway(mat: THREE.Material, base = 2.2, span = 3.5, amp = 0.07) {
  if (mat.userData.crownSwayPatched) return;
  mat.userData.crownSwayPatched = true;
  mat.userData.crownSway = 1;
  mat.userData.crownMorph = 1; // ROUND 110 silhouette de-clone
  mat.userData.crownSwayBase = base;
  mat.userData.crownSwaySpan = span;
  mat.userData.crownSwayAmp = amp;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uWind = visualUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // ROUND 110 silhouette morph: radial 3+5-lobe displacement
          // seeded by instance origin + slight vertical squash about
          // the foliage centre (base + 0.57*span). Centre vertices
          // stay put (weight by radius); non-instanced foliage is
          // untouched. Static, so no shimmer at any zoom; the
          // unpatched shadow pass keeps the base silhouette (same
          // precedent as the sway below, offset <= 0.16 m).
          #ifdef USE_INSTANCING
          {
            vec2 morphSeed = instanceMatrix[3].xz;
            float morphH1 = fract(sin(dot(morphSeed, vec2(12.9898, 78.233))) * 43758.5453);
            float morphH2 = fract(sin(dot(morphSeed, vec2(26.651, 41.317))) * 24634.6345);
            float morphCentreY = ${(base + span * 0.57).toFixed(3)};
            vec3 morphD = transformed - vec3(0.0, morphCentreY, 0.0);
            float morphR = length(morphD);
            float morphAng = atan(morphD.z, morphD.x);
            float morphLobe = sin(morphAng * 3.0 + morphH1 * 6.28318) * 0.62
              + sin(morphAng * 5.0 - morphH2 * 6.28318 + morphD.y * 0.9) * 0.38;
            float morphW = clamp(morphR / ${Math.max(span * 0.5, 0.05).toFixed(3)}, 0.0, 1.0);
            transformed += (morphD / max(morphR, 0.001)) * morphLobe
              * ${crownMorphAmp(span).toFixed(3)} * (0.55 + 0.45 * morphH2) * morphW;
            transformed.y = morphCentreY + morphD.y * (0.95 + morphH1 * 0.1);
            // ROUND 112 crown lean: the canopy mass drifts a
            // seeded direction with height (crownMorphProfile
            // leanX/leanZ mirror) — old Terai crowns rarely sit
            // plumb over the trunk. Base stays registered.
            float morphLeanW = clamp(morphD.y / ${Math.max(span * 0.5, 0.05).toFixed(3)} + 0.35, 0.0, 1.0);
            float morphLeanAng = morphH1 * 6.28318;
            transformed.xz += vec2(cos(morphLeanAng), sin(morphLeanAng))
              * morphH2 * ${crownMorphAmp(span).toFixed(3)} * 0.8 * morphLeanW * morphLeanW;
          }
          #endif
          float swayW = clamp((transformed.y - ${base.toFixed(2)}) / ${span.toFixed(2)}, 0.0, 1.0);
          swayW *= swayW;
          float swayPhase = 0.0;
          vec2 swayPos = transformed.xz;
          #ifdef USE_INSTANCING
            swayPhase = dot(instanceMatrix[3].xz, vec2(0.37, 0.53));
            swayPos = instanceMatrix[3].xz;
          #endif
          // Animation Round 1: a slow gust envelope (wind rises and falls
          // over ~30-60 s, phased per instance so gusts travel) plus a small
          // high-frequency flutter near the crown top. Peak lean unchanged.
          float gust = 0.72 + 0.28 * sin(uTime * 0.11 + swayPhase * 0.35) * sin(uTime * 0.047 + swayPhase);
          // Round 83: a travelling gust wave sweeps across canopies,
          // shrubs and grass tufts (phase from world position, speed
          // grows with wind); storm wind adds a steady downwind lean
          // and harder flutter. Clear-day uWind keeps this subtle.
          float wavePhase = dot(swayPos, vec2(0.055, 0.038)) - uTime * (0.55 + 1.5 * uWind);
          float wave = 0.62 + 0.38 * sin(wavePhase) * sin(wavePhase * 0.37 + 1.3);
          gust *= mix(1.0, wave, clamp(uWind * 1.6, 0.0, 1.0));
          float flutter = 0.16 * sin(uTime * 5.1 + swayPhase * 3.1 + transformed.y * 1.7) * swayW * (0.6 + 1.3 * uWind);
          float sway = (sin(uTime * 1.25 + swayPhase) + 0.5 * sin(uTime * 2.3 + swayPhase * 1.7) + flutter) * gust * (0.7 + 2.0 * uWind);
          float lean = uWind * uWind * 2.4;
          transformed.x += (sway + lean) * ${amp.toFixed(3)} * swayW;
          transformed.z += (sway + lean * 0.7) * ${(amp * 0.6).toFixed(3)} * swayW;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|sway${base}/${span}/${amp}|morph110-lean112`;
  mat.needsUpdate = true;
}

/**
 * ROUND 120 cloth flutter (pure): balcony/roof laundry was rigid
 * flat planes while crowns/grass already swayed with the same wind
 * — the one flexible thing on a facade never moved. Hem swing
 * amplitude (m) and rate from the shared wind uniform (clear-day
 * default 0.15, storm cap 1.15 in CityScene); wet cloth hangs
 * heavy and barely stirs. Hostile input falls back to clear/dry.
 * The GLSL in patchClothFlutter mirrors these exact constants.
 */
export function clothSwayFor(wind: number, wet: number): { amp: number; freq: number; lift: number } {
  const w = Number.isFinite(wind) ? Math.min(1.15, Math.max(0, wind)) : 0.15;
  const wet01 = Number.isFinite(wet) ? Math.min(1, Math.max(0, wet)) : 0;
  const amp = (0.012 + 0.075 * Math.pow(w, 1.5)) * (1 - 0.55 * wet01);
  return { amp, freq: 1.7 + 3.4 * w, lift: amp * 0.35 };
}

/** ROUND 120: laundry flutter on the instanced clothesline mesh
 *  (details.ts). Cloth hangs below the line (local y -0.02 top edge
 *  to -0.38 hem; the line box itself sits at y +/-0.01), so the
 *  hang weight pins the top edge and the line, and only hems swing
 *  — out of plane, with a small rise as the cloth lifts, phased per
 *  instance and per cloth so a balcony row never moves in lockstep,
 *  under the same travelling gust envelope as the crowns. Vertex
 *  only, zero new tris/calls; shadow pass unpatched (offset <= ~0.1 m
 *  in a storm, same precedent as crown sway). */
export function patchClothFlutter(mat: THREE.Material) {
  if (mat.userData.clothFlutterPatched) return;
  mat.userData.clothFlutterPatched = true;
  mat.userData.clothFlutter = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uWind = visualUniforms.uWind;
    shader.uniforms.uWet = visualUniforms.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nuniform float uWet;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float clothHang = clamp((-position.y - 0.02) / 0.36, 0.0, 1.0);
          clothHang *= clothHang;
          float clothPhase = position.x * 7.0;
          vec2 clothPos = vec2(0.0);
          #ifdef USE_INSTANCING
            clothPhase += dot(instanceMatrix[3].xz, vec2(0.37, 0.53));
            clothPos = instanceMatrix[3].xz;
          #endif
          float clothWind = clamp(uWind, 0.0, 1.15);
          float clothAmp = (0.012 + 0.075 * pow(clothWind, 1.5)) * (1.0 - 0.55 * clamp(uWet, 0.0, 1.0));
          float clothFreq = 1.7 + 3.4 * clothWind;
          float clothGust = 0.75 + 0.25 * sin(dot(clothPos, vec2(0.055, 0.038)) - uTime * (0.55 + 1.5 * clothWind));
          float clothSwing = sin(uTime * clothFreq + clothPhase);
          transformed.z += (clothSwing + 0.35 * sin(uTime * clothFreq * 2.7 + clothPhase * 1.7 + position.x * 9.0))
            * clothAmp * clothHang * clothGust;
          transformed.y += (0.5 + 0.5 * sin(uTime * clothFreq + clothPhase - 0.9))
            * clothAmp * 0.35 * clothHang * clothGust;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|cloth120`;
  mat.needsUpdate = true;
}

/**
 * ROUND 126 overhead-wire sway (pure): the sagging power/telecom
 * spans and service drops (powerDetails.ts) were rigid ribbons in
 * every wind while crowns, grass and laundry already rode the
 * shared gust model — the most visible lines against the sky
 * never moved. Lateral amplitude (m) and rate from the shared
 * wind uniform (clear-day default 0.15, storm cap 1.15): a long
 * span barely stirs on a clear day, bows downwind and gallops
 * slowly in a storm, with a smaller vertical bounce. Hostile
 * input falls back to the clear-day default. The GLSL in
 * patchWireSway mirrors these exact constants.
 */
/** ROUND 126 wire-sway seed baked per vertex into aSeed: integer
 *  part is the per-span phase bucket, fraction is the span weight
 *  0.99*4t(1-t) — 0 at both attach ends (pinned to pole/house),
 *  ~0.88 at the third-points, 0.99 mid-span (never wraps fract). patchWireSway decodes fract/floor. */
export function wireSpanSeed(t: number, phaseBucket: number): number {
  const tt = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const bucket = Number.isFinite(phaseBucket)
    ? Math.min(63, Math.max(0, Math.floor(phaseBucket))) : 0;
  return bucket + 0.99 * 4 * tt * (1 - tt);
}

export function wireSwayFor(wind: number): { amp: number; freq: number; bounce: number; bow: number } {
  const w = Number.isFinite(wind) ? Math.min(1.15, Math.max(0, wind)) : 0.15;
  const amp = 0.004 + 0.085 * Math.pow(w, 1.6);
  return { amp, freq: 0.9 + 1.1 * w, bounce: amp * 0.35, bow: amp * 0.6 * w * w };
}

/** ROUND 126: wind sway on the merged overhead-wire mesh. Each
 *  vertex carries its span weight in aSeed (powerDetails bakes
 *  seed = spanPhase + 4t(1-t)): fract() is the weight, so both
 *  attach ends stay pinned to their pole/house and only mid-span
 *  moves; floor() is the per-span phase so neighbouring spans
 *  never swing in lockstep. Same travelling gust envelope as the
 *  crowns. Vertex only, zero new tris/calls; shadow pass
 *  unpatched (offset <= ~0.17 m in a storm, crown-sway precedent). */
export function patchWireSway(mat: THREE.Material) {
  if (mat.userData.wireSwayPatched) return;
  mat.userData.wireSwayPatched = true;
  mat.userData.wireSway = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uWind = visualUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nattribute float aSeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float wireW = fract(aSeed);
          float wirePhase = floor(aSeed) * 2.399963;
          float wireWind = clamp(uWind, 0.0, 1.15);
          float wireAmp = 0.004 + 0.085 * pow(wireWind, 1.6);
          float wireFreq = 0.9 + 1.1 * wireWind;
          float wireGust = 0.75 + 0.25 * sin(dot(position.xz, vec2(0.055, 0.038)) - uTime * (0.55 + 1.5 * wireWind));
          float wireSwing = sin(uTime * wireFreq + wirePhase)
            + 0.4 * sin(uTime * wireFreq * 2.3 + wirePhase * 1.7);
          float wireBow = wireAmp * 0.6 * wireWind * wireWind;
          vec2 wireDir = vec2(0.83, 0.55);
          transformed.xz += wireDir * (wireSwing * wireAmp * wireGust + wireBow) * wireW;
          transformed.y += sin(uTime * wireFreq * 1.9 + wirePhase - 0.8)
            * wireAmp * 0.35 * wireGust * wireW;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|wire126`;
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

const FOL_NOISE = /* glsl */ `
float folHash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float folNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(folHash2(i), folHash2(i + vec2(1, 0)), u.x), mix(folHash2(i + vec2(0, 1)), folHash2(i + vec2(1, 1)), u.x), u.y); }
`;

/**
 * Vegetation Round 1 foliage tone for instanced greenery (tree crowns,
 * bushes/shrubs, grass tufts) in the stylised view: per-instance hue
 * drift from a hash of the instance origin (deterministic, no rng
 * draws — some crowns lean dry yellow-green, some deep shade green),
 * leaf-cluster noise breakup at two world scales so canopies never
 * read as smooth blobs, sun-warmed up-facing facets with cool shaded
 * undersides, and a base-to-top light gradient (`base`/`span` map
 * local height, `grad` scales it — crowns already carry a baked
 * vertex gradient so they take a gentle dose; bushes/tufts have no
 * vertex colours and take the full gradient). `strength` scales the
 * hue drift and noise breakup. Tonal only, zero triangles, zero new
 * draw calls; variation is parametric character, never a per-tree
 * species claim. Chains after patchCrownSway (sway untouched).
 */
/** R111 JS mirror of the frond-streak hash gate in
 *  patchFoliageTone: ~20% of crowns read banana/bamboo-like. */
export function frondProfile(instX: number, instZ: number): { frond: boolean; h: number } {
  const x = Number.isFinite(instX) ? instX : 0;
  const z = Number.isFinite(instZ) ? instZ : 0;
  // Same hash family as folHash2 in GLSL (approximate mirror:
  // gate share is what tests pin, not per-tree identity).
  let h = Math.sin(x * 0.271 * 127.1 + z * 0.271 * 311.7 + 43.9) * 43758.5453;
  h = h - Math.floor(h);
  return { frond: h > 0.8, h };
}

/** R112 JS mirror of the fruiting-crown hash gate in
 *  patchFoliageTone: ~12% of crowns carry warm fruit dots
 *  (generic Terai fruiting character, like the R109 blossom). */
export function fruitProfile(instX: number, instZ: number): { fruiting: boolean; h: number } {
  const x = Number.isFinite(instX) ? instX : 0;
  const z = Number.isFinite(instZ) ? instZ : 0;
  let h = Math.sin(x * 0.523 * 127.1 + z * 0.523 * 311.7 + 17.3) * 43758.5453;
  h = h - Math.floor(h);
  return { fruiting: h > 0.88, h };
}

export function patchFoliageTone(mat: THREE.Material, base = 2.2, span = 3.5, strength = 1, grad = 0.35, edge = 0) {
  if (mat.userData.foliageTonePatched) return;
  mat.userData.foliageTonePatched = true;
  mat.userData.foliageTone = 1;
  mat.userData.foliageBase = base;
  mat.userData.foliageSpan = span;
  mat.userData.foliageStrength = strength;
  mat.userData.foliageGrad = grad;
  mat.userData.foliageEdge = edge;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  const f = (n: number) => n.toFixed(3);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    // REALISM ROUND 9: sun/moon backlight through the canopy reuses the
    // shared glitter direction/amount (sun while up, moon after dark).
    shader.uniforms.uGlitterDir = visualUniforms.uGlitterDir;
    shader.uniforms.uGlitterAmt = visualUniforms.uGlitterAmt;
    shader.uniforms.uWet = visualUniforms.uWet; // ROUND 95 wet foliage
    shader.uniforms.uTime = visualUniforms.uTime; // ROUND 112 leaf shimmer
    shader.uniforms.uWind = visualUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFolWorld;\nvarying vec3 vFolLocal;\nvarying vec2 vFolInst;\nvarying float vFolUp;\nvarying vec3 vFolView;\nvarying vec3 vFolNView;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 folWP = vec4(transformed, 1.0);
          vFolInst = vec2(0.0);
          #ifdef USE_INSTANCING
            folWP = instanceMatrix * folWP;
            vFolInst = instanceMatrix[3].xz;
          #endif
          vFolWorld = (modelMatrix * folWP).xyz;
          vFolLocal = position;
          vFolUp = objectNormal.y;
          vFolView = normalize(vFolWorld - cameraPosition);
          vFolNView = normalize(transformedNormal);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFolWorld;\nvarying vec3 vFolLocal;\nvarying vec2 vFolInst;\nvarying float vFolUp;\nvarying vec3 vFolView;\nvarying vec3 vFolNView;\nuniform vec3 uGlitterDir;\nuniform float uGlitterAmt;\nuniform float uWet;\nuniform float uTime;\nuniform float uWind;\n${FOL_NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          ${edge > 0 ? `
          // ROUND 91 leafy silhouette: near the crown rim (grazing
          // view angle) a noise field eats fragments, so the outline
          // breaks into leaf clusters instead of a smooth blob edge.
          // Distance-faded past ~70 m and AA-faded so distant crowns
          // stay solid and nothing shimmers; the shadow pass keeps
          // the solid crown (canopy shade reads solid anyway).
          {
            float folRim = 1.0 - abs(dot(normalize(vFolNView), normalize(vViewPosition)));
            float folEdgeFade = clamp(1.0 - length(vViewPosition) / 70.0, 0.0, 1.0);
            float folEdgeN = folNoise(vFolWorld.xz * 3.4 + vFolWorld.y * 2.9 + folHash2(vFolInst * 0.173 + 7.31) * 37.0);
            float folEat = smoothstep(0.72, 0.97, folRim) * folEdgeFade * ${f(edge)};
            if (folEdgeN < folEat * 0.55) discard;
          }` : ''}
          float folH = folHash2(vFolInst * 0.173 + 7.31);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.13, 1.04, 0.72), smoothstep(0.62, 0.95, folH) * 0.42 * ${f(strength)});
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.93, 0.77), (1.0 - smoothstep(0.05, 0.38, folH)) * 0.42 * ${f(strength)});
          float folFade = clamp(1.0 - length(vViewPosition) / 350.0, 0.0, 1.0);
          float folClump = folNoise(vFolWorld.xz * 1.35 + vFolWorld.y * 0.9 + folH * 23.0);
          // QUALITY ROUND 2: leaf-cluster noise fades to its mean when its
          // period goes sub-pixel (no sparkle from the air).
          // ROUND 112 leaf-size variation: cluster scale varies
          // per tree (small-leaf neem-like vs broad mango-like).
          float folLeafScale = 0.72 + folH * 0.62;
          float folLeaf = mix(0.5, folNoise(vFolWorld.xz * 4.2 * folLeafScale + vFolWorld.y * 2.6 * folLeafScale + folH * 41.0), clamp(1.0 - max(fwidth(vFolWorld.x), fwidth(vFolWorld.z)) * 4.2 * folLeafScale * 1.4, 0.0, 1.0));
          diffuseColor.rgb *= 1.0 + (folClump - 0.5) * 0.36 * ${f(strength)};
          diffuseColor.rgb *= 1.0 + (folLeaf - 0.5) * 0.24 * folFade * ${f(strength)};
          // REALISM ROUND 3: dry condition — a per-instance hash subset
          // of trees carries straw-brown dry patches (Terai dry season),
          // patchy at clump scale, never a whole-tree colour swap.
          float folDryH = folHash2(vFolInst * 0.317 + 19.73);
          float folDry = smoothstep(0.80, 0.93, folDryH) * smoothstep(0.45, 0.8, folNoise(vFolWorld.xz * 1.1 + vFolWorld.y * 0.8 + folDryH * 31.0)) * (1.0 - uWet * 0.75); // ROUND 95: rain re-greens dry patches
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.02, 0.55), folDry * 0.55 * ${f(strength)});
          float folUpW = smoothstep(-0.7, 0.9, vFolUp);
          diffuseColor.rgb *= mix(vec3(0.87, 0.93, 1.02), vec3(1.09, 1.05, 0.90), folUpW);
          // REALISM ROUND 9: backlight — looking toward the sun/moon
          // through a crown, leaves transmit light and glow warm
          // (the up-facing term above has no view dependence).
          float folBack = pow(max(dot(vFolView, uGlitterDir), 0.0), 3.0) * uGlitterAmt;
          diffuseColor.rgb *= 1.0 + folBack * 0.38;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.10, 0.82), folBack * 0.5);
          // ROUND 87: individual dry/yellow leaves speckled through
          // the crown + deeper cool underside, so close crowns read
          // as leaf mass, not one green surface.
          float folSpeck = mix(0.04, step(0.94, folHash2(floor(vFolWorld.xz * 7.0) + floor(vFolWorld.y * 7.0))), clamp(1.0 - max(fwidth(vFolWorld.x), fwidth(vFolWorld.z)) * 7.0 * 1.4, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.15, 0.55), folSpeck * folFade * 0.55 * ${f(strength)});
          // ROUND 109 flowering subset: a hash minority of crowns
          // carries pale blossom speckle clusters (generic Terai
          // flowering-tree character, parametric like the R3 dry
          // patches — never a per-tree species claim). Clustered
          // at clump scale, AA/distance faded, rain knocks the
          // blossom read down like the dry patches.
          float folBloomH = folHash2(vFolInst * 0.419 + 31.7);
          float folBloom = smoothstep(0.86, 0.94, folBloomH)
            * smoothstep(0.55, 0.85, folNoise(vFolWorld.xz * 1.6 + vFolWorld.y * 1.1 + folBloomH * 47.0))
            * step(0.90, folHash2(floor(vFolWorld.xz * 6.0) + floor(vFolWorld.y * 6.0)))
            * (1.0 - uWet * 0.7);
          vec3 folBloomCol = mix(vec3(0.92, 0.82, 0.62), vec3(0.88, 0.58, 0.55), step(0.93, folBloomH));
          diffuseColor.rgb = mix(diffuseColor.rgb, folBloomCol, folBloom * folFade * 0.5 * ${f(strength)});
          diffuseColor.rgb *= mix(0.88, 1.0, smoothstep(-0.9, 0.1, vFolUp));
          // ROUND 111 frond character: a hash subset of crowns
          // (banana/bamboo-like, frondProfile mirror) carries long
          // radial leaf streaks drooping from the crown top, so
          // species silhouettes differ in shading as well as form.
          float folFrondH = folHash2(vFolInst * 0.271 + 43.9);
          float folFrond = smoothstep(0.80, 0.90, folFrondH);
          if (folFrond > 0.001) {
            float folAngF = atan(vFolLocal.z, vFolLocal.x);
            float folStreak = 0.5 + 0.5 * sin(folAngF * 14.0 + folFrondH * 61.0
              + length(vFolLocal.xz) * 2.2);
            float folDroop = smoothstep(-0.2, 0.7, vFolUp);
            diffuseColor.rgb *= 1.0 + folFrond * folDroop * folFade
              * (folStreak - 0.5) * 0.30 * ${f(strength)};
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * vec3(1.10, 1.12, 0.80),
              folFrond * folDroop * folFade * 0.35);
          }
          // ROUND 95 crown interior depth (stylised mirror of the
          // R91 real-mode cluster pockets): deep cool pockets
          // between leaf clusters so the crown reads as leaf mass
          // with depth, not a lit green surface.
          float folPocket = folNoise(vFolWorld.xz * 1.9 + vFolWorld.y * 1.4 + folH * 53.0);
          diffuseColor.rgb *= mix(0.76, 1.05, smoothstep(0.22, 0.85, folPocket)) ;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.96, 0.90), (1.0 - smoothstep(0.22, 0.85, folPocket)) * 0.45);
          ${span > 2 ? `
          // ROUND 95 branch hints: dark radial limb streaks on the
          // crown underside, seeded per tree, fading into the leaf
          // mass — the trunk no longer meets a featureless ball.
          float folUnder = smoothstep(0.05, -0.45, vFolUp);
          if (folUnder > 0.001) {
            float folAng = atan(vFolLocal.z, vFolLocal.x);
            float folLimb = smoothstep(0.72, 0.96, 0.5 + 0.5 * sin(folAng * 5.0 + folH * 39.0 + folNoise(vFolLocal.xz * 1.3 + folH * 17.0) * 2.4));
            float folRadial = smoothstep(2.3, 0.5, length(vFolLocal.xz));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.38, 0.30), folLimb * folUnder * folRadial * folFade * 0.65);
          }` : ''}
          // ROUND 95 wet foliage: rain deepens and saturates leaves
          // (same uWet dose as ground/bark — consistent wetting).
          if (uWet > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.70, 0.84, 0.64), uWet * 0.6);
          float folHgt = clamp((vFolLocal.y - ${f(base)}) / ${f(span)}, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0 - 0.24 * ${f(grad)}, 1.0 + 0.13 * ${f(grad)}, folHgt);
          ${span > 1 ? `
          // ROUND 112 new-growth tips: pale yellow-green flush
          // on the crown top where fresh leaves open (patchy at
          // clump scale, rain-deepened like the rest).
          float folFlush = smoothstep(0.72, 0.97, folHgt)
            * smoothstep(0.5, 0.82, folNoise(vFolWorld.xz * 1.8 + vFolWorld.y * 1.2 + folH * 67.0));
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(1.24, 1.18, 0.72),
            folFlush * folFade * 0.45 * ${f(strength)} * (1.0 - uWet * 0.5));
          // ROUND 112 fruiting subset (fruitProfile mirror):
          // warm amber fruit dots clustered in the lower-mid
          // crown of a hash minority — generic fruiting
          // character, AA/distance faded, rain dims.
          float folFruitH = folHash2(vFolInst * 0.523 + 17.3);
          float folFruit = smoothstep(0.88, 0.95, folFruitH)
            * smoothstep(0.45, 0.8, folNoise(vFolWorld.xz * 1.4 + vFolWorld.y * 1.0 + folFruitH * 53.0))
            * step(0.92, folHash2(floor(vFolWorld.xz * 6.5) + floor(vFolWorld.y * 6.5)))
            * smoothstep(0.08, 0.3, folHgt) * (1.0 - smoothstep(0.55, 0.8, folHgt))
            * (1.0 - uWet * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.55, 0.18),
            folFruit * folFade * 0.65 * ${f(strength)});` : ''}
          ${span < 0.6 ? `
          // ROUND 112 grass character: a hash subset of tufts
          // runs dry/straw and pale seed heads tip the blades
          // (tufts were uniformly fresh green).
          float folStrawH = folHash2(vFolInst * 0.611 + 23.9);
          float folStraw = smoothstep(0.72, 0.9, folStrawH) * (1.0 - uWet * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(1.3, 1.12, 0.58), folStraw * 0.55);
          float folSeed = smoothstep(0.78, 0.98, folHgt)
            * step(0.55, folHash2(vFolInst * 0.733 + 5.1));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.70, 0.45),
            folSeed * folFade * 0.5 * (1.0 - uWet * 0.6));` : ''}
          ${base > 6 ? `
          // ROUND 112 palm dead-frond skirt: the lowest fronds
          // dry brown under the green crown (base 6.4 = palms).
          float folSkirt = (1.0 - smoothstep(0.05, 0.42, folHgt))
            * (0.55 + 0.45 * folNoise(vFolWorld.xz * 2.2 + vFolWorld.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.34, 0.18),
            folSkirt * 0.7 * ${f(strength)});` : ''}
          // ROUND 115 leaf veins: fine directional vein streaks
          // at inspection range (crowns were cluster-noise only,
          // no leaf structure close up). AA-faded with the leaf
          // scale so distant crowns never sparkle.
          float folVeinAA = clamp(1.0 - max(fwidth(vFolWorld.x), fwidth(vFolWorld.z)) * 26.0, 0.0, 1.0);
          if (folVeinAA > 0.001) {
            float folVein = 0.5 + 0.5 * sin((vFolWorld.x * 0.8 + vFolWorld.z * 0.6
              + vFolWorld.y * 0.45) * 34.0 + folNoise(vFolWorld.xz * 2.4 + folH * 83.0) * 9.0);
            diffuseColor.rgb *= 1.0 + (folVein - 0.5) * 0.13 * folVeinAA * folFade * ${f(strength)};
          }
          // ROUND 115 dew glint: wet crowns backlit by sun/moon
          // sparkle at leaf scale (dewAmount mirror) — rain
          // deepened leaves (R95) but never glinted.
          float folDew = min(0.5, uWet * folBack * 0.5);
          if (folDew > 0.001) {
            float folDewCell = step(0.93, folHash2(floor(vFolWorld.xz * 9.0) + floor(vFolWorld.y * 9.0)));
            diffuseColor.rgb += vec3(0.35, 0.38, 0.40) * folDewCell * folDew * folFade * folVeinAA;
          }
          // ROUND 112 wind leaf shimmer: close crowns flicker a
          // hint as leaves turn in gusts (brightness only, leaf
          // scale, wind-scaled, distance-faded — no sparkle).
          float folShimmer = folNoise(vFolWorld.xz * 5.0 + vFolWorld.y * 3.0
            + uTime * (1.6 + uWind * 3.0) + folH * 29.0);
          diffuseColor.rgb *= 1.0 + (folShimmer - 0.5) * 0.10
            * clamp(uWind * 2.2, 0.15, 1.0) * folFade * ${f(strength)};
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|foliage${base}/${span}/${strength}/${grad}/${edge}|folback95|bloom109|frond111|veg112|vein115`;
  mat.needsUpdate = true;
}

const BARK_NOISE = /* glsl */ `
float barkHash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float barkNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(barkHash2(i), barkHash2(i + vec2(1, 0)), u.x), mix(barkHash2(i + vec2(0, 1)), barkHash2(i + vec2(1, 1)), u.x), u.y); }
`;

/**
 * ROUND 95 root flare: trunks widen into buttress roots at the soil
 * line instead of meeting the ground as a plain tapered cylinder.
 * Vertex-shader only (same 3-segment trunk, zero new triangles):
 * the base ring pushes out with an angular buttress modulation
 * seeded per instance, easing to nothing by 0.55 m up the trunk.
 * Shared by the stylised bark patch and the real-mode bark surface
 * so both modes root the same trees.
 */
export function patchRootFlare(mat: THREE.Material) {
  if (mat.userData.rootFlarePatched) return;
  mat.userData.rootFlarePatched = true;
  mat.userData.rootFlare = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float flareSeed = 0.0;
        #ifdef USE_INSTANCING
          flareSeed = dot(instanceMatrix[3].xz, vec2(0.37, 0.53));
        #endif
        float flareK = 1.0 - smoothstep(0.0, 0.55, position.y);
        flareK *= flareK;
        float buttress = 0.55 + 0.45 * pow(abs(sin(atan(position.z, position.x) * 2.0 + flareSeed)), 1.5);
        transformed.xz *= 1.0 + flareK * buttress * 0.85;
      }`,
    );
  };
  mat.customProgramCacheKey = () => `${prevKey}|rootFlare95`;
  mat.needsUpdate = true;
}

/**
 * Vegetation Round 1 bark tone for tree trunks in the stylised view
 * (real mode has its own bark surface): per-trunk tint from an
 * instance-origin hash (every trunk varies, not only the special
 * bands' instance colours), vertical fissure streaks + fine grain in
 * object space, and ground grime near the soil line. Tonal only.
 */
/** R112 JS mirror of the bark-character hash gates in
 *  patchBarkTone: mossy-base, lichen-patch and vine-creeper
 *  subsets (shares the shader gates produce, approx). */
export function barkCharacter(instX: number, instZ: number): {
  moss: boolean; lichen: boolean; vine: boolean;
} {
  const x = Number.isFinite(instX) ? instX : 0;
  const z = Number.isFinite(instZ) ? instZ : 0;
  const h = (salt: number, off: number) => {
    let v = Math.sin(x * salt * 127.1 + z * salt * 311.7 + off) * 43758.5453;
    v = v - Math.floor(v);
    return v;
  };
  return {
    moss: h(0.417, 11.9) > 0.55,
    lichen: h(0.531, 27.4) > 0.62,
    vine: h(0.649, 39.2) > 0.82,
  };
}

export function patchBarkTone(mat: THREE.Material) {
  if (mat.userData.barkTonePatched) return;
  patchRootFlare(mat); // ROUND 95 buttress root flare at the soil line
  mat.userData.barkTonePatched = true;
  mat.userData.barkTone = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uWet = visualUniforms.uWet; // ROUND 95 wet bark
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkLocal;\nvarying vec2 vBarkInst;')
      // ROUND 112 bamboo node bulge: green-stem instances swell
      // a hint at each culm node (rings were paint-only before).
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING_COLOR
            float nodeStem = smoothstep(0.02, 0.1, instanceColor.g - instanceColor.r);
            if (nodeStem > 0.001) {
              float nodeCulm = fract(position.y * 2.6);
              float nodeBulge = smoothstep(0.0, 0.07, nodeCulm)
                * (1.0 - smoothstep(0.07, 0.16, nodeCulm));
              transformed.xz *= 1.0 + nodeStem * nodeBulge * 0.07;
            }
          #endif
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vBarkInst = vec2(0.0);
          #ifdef USE_INSTANCING
            vBarkInst = instanceMatrix[3].xz;
          #endif
          vBarkLocal = position;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBarkLocal;\nvarying vec2 vBarkInst;\nuniform float uWet;\n${BARK_NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float barkH = barkHash2(vBarkInst * 0.291 + 3.17);
          diffuseColor.rgb *= 0.86 + 0.26 * barkH;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.98, 0.88), barkH * 0.35);
          // QUALITY ROUND 2: fissure/grain noise fades to its mean when
          // sub-pixel (trunks stay clean from the air, detailed up close).
          float barkFw = max(fwidth(vBarkLocal.x), fwidth(vBarkLocal.z));
          float barkFiss = mix(0.5, barkNoise(vec2(dot(vBarkLocal.xz, vec2(0.8, 0.6)) * 9.0, vBarkLocal.y * 0.55) + barkH * 17.0), clamp(1.0 - barkFw * 9.0 * 1.4, 0.0, 1.0));
          float barkGrain = mix(0.5, barkNoise(vec2(dot(vBarkLocal.xz, vec2(-0.6, 0.8)) * 16.0, vBarkLocal.y * 2.2) + barkH * 29.0), clamp(1.0 - barkFw * 16.0 * 1.4, 0.0, 1.0));
          diffuseColor.rgb *= 0.78 + 0.34 * barkFiss + 0.14 * barkGrain;
          diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 0.65, vBarkLocal.y));
          // ROUND 95: rain-soaked bark darkens (wettest low, where
          // splash-back and stemflow keep it damp longest).
          diffuseColor.rgb *= 1.0 - uWet * mix(0.34, 0.18, smoothstep(0.0, 2.2, vBarkLocal.y));
          // ROUND 91: banana/bamboo stems carry a green instance
          // tint (VEG_PROFILE_SCALE) — where green dominates, draw
          // smooth culm segment rings + a waxy sheen band instead
          // of fissured bark, so the stem reads as bamboo/banana
          // pseudostem, not a painted tree trunk.
          float barkStem = smoothstep(0.02, 0.1, diffuseColor.g - diffuseColor.r);
          if (barkStem > 0.001) {
            float culm = fract(vBarkLocal.y * 2.6 + barkH * 0.7);
            float ring = smoothstep(0.0, 0.06, culm) * (1.0 - smoothstep(0.06, 0.14, culm));
            float sheath = smoothstep(0.5, 1.0, barkNoise(vec2(dot(vBarkLocal.xz, vec2(0.8, 0.6)) * 3.0, vBarkLocal.y * 1.4) + barkH * 11.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.92 + 0.16 * sheath), barkStem * 0.7);
            diffuseColor.rgb *= 1.0 - barkStem * ring * 0.38;
          }
          // ROUND 112 bark character (barkCharacter mirror):
          // moss/algae low on one flank, pale lichen patches,
          // dark knot holes, and a vine-creeper subset — trunks
          // were fissure noise + grime only. Green stems exempt.
          float barkChar = 1.0 - barkStem;
          if (barkChar > 0.001) {
            float barkAng = atan(vBarkLocal.z, vBarkLocal.x);
            float mossH = barkHash2(vBarkInst * 0.417 + 11.9);
            float mossSide = 0.5 + 0.5 * sin(barkAng + mossH * 6.28318);
            float moss = smoothstep(0.55, 0.75, mossH)
              * (1.0 - smoothstep(0.15, 1.35, vBarkLocal.y))
              * smoothstep(0.35, 0.85, mossSide)
              * smoothstep(0.4, 0.75, barkNoise(vec2(barkAng * 2.2, vBarkLocal.y * 2.6) + barkH * 23.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.30, 0.12),
              moss * barkChar * (0.45 + uWet * 0.35));
            float lichH = barkHash2(vBarkInst * 0.531 + 27.4);
            float lichen = smoothstep(0.62, 0.8, lichH)
              * smoothstep(0.62, 0.85, barkNoise(vec2(dot(vBarkLocal.xz, vec2(0.8, 0.6)) * 7.0, vBarkLocal.y * 3.2) + lichH * 31.0))
              * smoothstep(0.25, 0.9, vBarkLocal.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.55),
              lichen * barkChar * 0.55);
            // Knot holes: sparse dark elongated spots.
            vec2 knotCell = vec2(floor(barkAng * 2.4 + barkH * 9.0), floor(vBarkLocal.y * 1.6));
            float knotH = barkHash2(knotCell + barkH * 47.0);
            vec2 knotF = vec2(fract(barkAng * 2.4 + barkH * 9.0), fract(vBarkLocal.y * 1.6));
            float knot = step(0.93, knotH)
              * (1.0 - smoothstep(0.10, 0.24, length((knotF - 0.5) * vec2(1.0, 1.7))))
              * smoothstep(0.5, 1.1, vBarkLocal.y);
            diffuseColor.rgb *= 1.0 - knot * barkChar * 0.55;
            // Vine creeper subset: wavy vertical green streak
            // climbing one flank, leafy speckle along it.
            float vineH = barkHash2(vBarkInst * 0.649 + 39.2);
            float vineAng = sin(vBarkLocal.y * 1.9 + vineH * 40.0) * 0.55 + vineH * 6.28318;
            float vineD = abs(sin((barkAng - vineAng) * 0.5));
            float vine = smoothstep(0.82, 0.92, vineH)
              * (1.0 - smoothstep(0.06, 0.20, vineD))
              * smoothstep(0.1, 0.7, vBarkLocal.y)
              * (0.55 + 0.45 * barkNoise(vec2(barkAng * 6.0, vBarkLocal.y * 5.0) + vineH * 19.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.34, 0.12),
              vine * barkChar * 0.8);
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|barkTone95-char112`;
  mat.needsUpdate = true;
}

/**
 * AAA Stage 6 (A1 close-up materials + A3/A4): procedural
 * surface variation for the merged detail meshes (plot
 * walls/gates, shopfronts, courtyard props, planting) —
 * the one material family that was still flat vertex
 * colour at inspection distance. Classification is by
 * vertex colour only (no invented signs/text, no new
 * data): plaster/concrete get grain, blotch, hairline
 * cracks, rain streaks and base grime; red-brick tones
 * get mortar courses + per-brick tone; wood browns get
 * anisotropic grain streaks; grey concrete gets aggregate
 * speckle + formwork lines. Saturated paint/metal and
 * vegetation greens are left alone tonally. Everything is
 * AA-faded (fwidth) and distance-faded past ~70 m, so
 * aerial views and the bench framing are unchanged and
 * nothing shimmers (no-blur bar).
 *
 * Two riders on the same patch: (1) wet darkening +
 * grazing sheen on up-facing surfaces driven by the
 * shared uWet uniform (colour-mode counterpart of the
 * real-mode wet pass; puddle growth lives in roads.ts);
 * (2) gentle wind sway for green vertices in merged
 * planting (shrubs/grass/mango crowns that live in merged
 * meshes and never had the instanced crown sway), scaled
 * by uWind like patchCrownSway, phased by position so
 * nothing moves in lockstep. Tonal/vertex only: zero
 * triangles, zero new draw calls.
 */
export function patchCloseUpSurface(mat: THREE.Material) {
  if (mat.userData.closeUpSurfacePatched) return;
  mat.userData.closeUpSurfacePatched = true;
  mat.userData.closeUpSurface = 1;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uTime = visualUniforms.uTime;
    shader.uniforms.uWind = visualUniforms.uWind;
    shader.uniforms.uWet = visualUniforms.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vCuWPos;\nvarying vec3 vCuWNormal;\nvarying vec3 vCuBase;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // Merged-planting sway: green vertices only, weight
          // grows with height (grass tips flutter, crowns lean).
          #ifdef USE_COLOR
            vec3 cuCol = color;
          #else
            vec3 cuCol = vec3(0.0);
          #endif
          float cuGreen = smoothstep(0.02, 0.10, cuCol.g - max(cuCol.r, cuCol.b));
          float cuH = clamp(transformed.y / 5.0, 0.0, 1.0);
          float cuW = cuGreen * (0.25 + 0.75 * cuH * cuH) * smoothstep(0.05, 0.4, transformed.y);
          float cuPhase = dot(transformed.xz, vec2(0.37, 0.53));
          float cuGust = 0.72 + 0.28 * sin(uTime * 0.11 + cuPhase * 0.35) * sin(uTime * 0.047 + cuPhase);
          // Round 83: travelling gust wave over merged planting;
          // low green vertices (crops/grass in the fields) get an
          // extra crop-wave term so gust fronts visibly roll
          // across a field, stronger as wind rises.
          float cuWavePhase = dot(transformed.xz, vec2(0.055, 0.038)) - uTime * (0.55 + 1.5 * uWind);
          float cuWave = 0.62 + 0.38 * sin(cuWavePhase) * sin(cuWavePhase * 0.37 + 1.3);
          cuGust *= mix(1.0, cuWave, clamp(uWind * 1.6, 0.0, 1.0));
          float cuSway = (sin(uTime * 1.25 + cuPhase) + 0.5 * sin(uTime * 2.3 + cuPhase * 1.7)) * cuGust * (0.7 + 2.0 * uWind);
          float cuCropBand = cuGreen * smoothstep(0.05, 0.35, transformed.y) * (1.0 - smoothstep(1.1, 2.2, transformed.y));
          float cuCrop = sin(cuWavePhase * 2.1) * cuCropBand * (0.015 + 0.075 * uWind);
          float cuLean = uWind * uWind * 0.05 * cuW;
          transformed.x += cuSway * 0.035 * cuW + cuCrop + cuLean;
          transformed.z += cuSway * 0.021 * cuW + cuCrop * 0.6 + cuLean * 0.7;
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCuWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCuWNormal = normalize(mat3(modelMatrix) * objectNormal);
        #ifdef USE_COLOR
          vCuBase = color;
        #else
          vCuBase = vec3(1.0);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCuWPos;\nvarying vec3 vCuWNormal;\nvarying vec3 vCuBase;\nuniform float uWet;\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 cuP = vCuWPos;
          vec3 cuBase = vCuBase;
          float cuDist = length(vViewPosition);
          float cuClose = clamp(1.0 - cuDist / 70.0, 0.0, 1.0);
          cuClose *= cuClose;
          float cuVert = 1.0 - smoothstep(0.3, 0.7, abs(vCuWNormal.y));
          float cuUp = smoothstep(0.6, 0.95, vCuWNormal.y);
          // Colour-family masks (vertex colour is linear).
          float cuGreenM = smoothstep(0.02, 0.10, cuBase.g - max(cuBase.r, cuBase.b));
          float cuBrickM = smoothstep(0.05, 0.14, cuBase.r - cuBase.g) * smoothstep(0.02, 0.08, cuBase.g - cuBase.b);
          float cuWoodM = smoothstep(0.03, 0.09, cuBase.r - cuBase.g) * (1.0 - smoothstep(0.05, 0.14, cuBase.r - cuBase.g)) * step(0.02, cuBase.b);
          float cuSat = max(cuBase.r, max(cuBase.g, cuBase.b)) - min(cuBase.r, min(cuBase.g, cuBase.b));
          float cuPlainM = (1.0 - cuGreenM) * (1.0 - smoothstep(0.16, 0.30, cuSat));
          vec2 cuWall = vec2(dot(cuP.xz, vec2(-vCuWNormal.z, vCuWNormal.x)), cuP.y);
          if (cuClose > 0.001 && cuPlainM > 0.001) {
            // Plaster/concrete: two-scale grain + blotch.
            float cuGrainAA = clamp(1.0 - max(fwidth(cuP.x), fwidth(cuP.z)) * 22.0 * 1.4, 0.0, 1.0);
            float cuGrain = mix(0.5, vpHash(floor(cuP.xz * 22.0) + floor(cuP.y * 22.0)), cuGrainAA);
            diffuseColor.rgb *= 1.0 + (cuGrain - 0.5) * 0.09 * cuClose * cuPlainM;
            diffuseColor.rgb *= 1.0 + (vpFbm(cuP.xz * 0.55 + cuP.y * 0.4) - 0.5) * 0.14 * cuClose * cuPlainM;
            // Hairline cracks + rain streaks on vertical faces.
            float cuCrackN = abs(vpFbm(vec2(cuWall.x * 0.9, cuWall.y * 0.4) + 701.0) - 0.5);
            float cuCrack = (1.0 - smoothstep(0.0, 0.02, cuCrackN)) * smoothstep(0.45, 0.75, vpFbm(cuWall * 0.14 + 709.0));
            diffuseColor.rgb *= 1.0 - 0.18 * cuCrack * cuVert * cuClose * cuPlainM * (1.0 - cuBrickM);
            float cuStreak = smoothstep(0.55, 0.92, vpNoise(vec2(cuWall.x * 2.4, cuP.y * 0.10)));
            diffuseColor.rgb *= 1.0 - 0.10 * cuStreak * cuVert * cuClose * cuPlainM * smoothstep(0.4, 1.4, cuP.y);
            // Base grime near the soil line.
            float cuGrime = (1.0 - smoothstep(0.0, 0.7, cuP.y)) * (0.45 + 0.55 * vpNoise(cuP.xz * 1.9));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.74, 0.68, 0.56), cuGrime * 0.5 * cuClose * cuPlainM);
            // Brick: mortar courses + per-brick tone (AA-faded).
            if (cuBrickM > 0.001 && cuVert > 0.001) {
              vec2 cuBp = vec2(cuWall.x / 0.25, cuP.y / 0.075);
              cuBp.x += mod(floor(cuBp.y), 2.0) * 0.5;
              vec2 cuBf = fract(cuBp);
              float cuBFw = max(fwidth(cuBp.x), fwidth(cuBp.y));
              float cuBFade = clamp(1.0 - cuBFw * 1.8, 0.0, 1.0);
              float cuMortar = smoothstep(0.0, 0.10 + cuBFw, min(min(cuBf.x, 1.0 - cuBf.x), min(cuBf.y, 1.0 - cuBf.y) * 3.0));
              float cuBrickTone = 0.86 + 0.28 * vpHash(floor(cuBp));
              diffuseColor.rgb *= mix(1.0, mix(1.18, cuBrickTone, cuMortar), cuBrickM * cuVert * cuClose * cuBFade);
            }
            // Wood: anisotropic grain streaks along the long axis.
            if (cuWoodM > 0.001) {
              float cuWoodAA = clamp(1.0 - max(fwidth(cuP.x), fwidth(cuP.z)) * 16.0 * 1.4, 0.0, 1.0);
              float cuWoodGrain = mix(0.5, vpNoise(vec2(dot(cuP.xz, vec2(0.8, 0.6)) * 16.0, cuP.y * 1.6)), cuWoodAA);
              diffuseColor.rgb *= 1.0 + (cuWoodGrain - 0.5) * 0.22 * cuWoodM * cuClose;
              diffuseColor.rgb *= 1.0 + (vpNoise(cuP.xz * 2.2 + cuP.y * 0.8) - 0.5) * 0.12 * cuWoodM * cuClose;
            }
            // ROUND 87: boundary walls / gates — block course lines
            // + vertical joints on low vertical plain faces and a
            // pale coping read on their tops, so compound walls stop
            // reading as flat slabs at close range.
            float cuLowWall = cuVert * (1.0 - smoothstep(2.6, 3.4, cuP.y)) * step(0.05, cuP.y);
            float cuCourse = 1.0 - smoothstep(0.0, 0.018, min(fract(cuP.y / 0.24), 1.0 - fract(cuP.y / 0.24)) * 0.24);
            float cuJointW = 1.0 - smoothstep(0.0, 0.018, min(fract(cuWall.x / 0.48 + mod(floor(cuP.y / 0.24), 2.0) * 0.5), 1.0 - fract(cuWall.x / 0.48 + mod(floor(cuP.y / 0.24), 2.0) * 0.5)) * 0.48);
            diffuseColor.rgb *= 1.0 - 0.13 * max(cuCourse, cuJointW * 0.7) * cuLowWall * cuClose * cuPlainM * vpCellAA(vec2(cuWall.x / 0.48, cuP.y / 0.24));
            diffuseColor.rgb *= 1.0 + 0.10 * cuUp * (1.0 - smoothstep(2.6, 3.4, cuP.y)) * cuClose * cuPlainM;
            // Concrete aggregate speckle on up-facing grey.
            float cuGreyM = cuPlainM * (1.0 - cuBrickM) * (1.0 - cuWoodM);
            float cuAggAA = clamp(1.0 - max(fwidth(cuP.x), fwidth(cuP.z)) * 14.0 * 1.4, 0.0, 1.0);
            float cuAgg = mix(0.5, vpHash(floor(cuP.xz * 14.0) + 401.0), cuAggAA);
            diffuseColor.rgb *= 1.0 + (cuAgg - 0.5) * 0.14 * cuUp * cuGreyM * cuClose;
          }
          // Wet surfaces (A4): rain darkens everything a
          // little, up-facing plain surfaces darken more and
          // catch a grazing sky sheen; vegetation deepens.
          if (uWet > 0.001) {
            diffuseColor.rgb *= 1.0 - 0.16 * uWet * (0.4 + 0.6 * cuUp) * (1.0 - cuGreenM * 0.5);
            float cuGraze = pow(1.0 - abs(normalize(vViewPosition).y), 2.0);
            float cuPuddle = smoothstep(0.70 - uWet * 0.12, 0.80 - uWet * 0.12, vpFbm(cuP.xz * 0.10 + 439.0))
              * smoothstep(0.45, 0.72, vpFbm(cuP.xz * 0.03 + 443.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.14, 0.18, 0.24) * cuGraze,
              cuPuddle * cuUp * cuPlainM * uWet * 0.75);
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|closeUpSurface`;
  mat.needsUpdate = true;
}
