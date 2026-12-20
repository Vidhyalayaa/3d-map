import * as THREE from 'three';
import type { Rail, Road, RoadClass, Waterway } from '../data/types';
import { hashString } from '../data/rand';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { BAZAAR_RADIUS } from './bazaar';
import { BUS_PARK_RADIUS } from './busPark';
import { CAMPUS_RADIUS } from './campus';
import { HOSPITAL_RADIUS } from './hospital';
import type { MarketLanesZone } from './marketLanes';
import type { BusStationZone } from './busStation';
import { CITY_HALL_RADIUS, MULTIPURPOSE_RADIUS, type MunicipalZone } from './municipal';
import type { DistrictAdminZone } from './districtAdmin';
import { TEMPLE_RADIUS } from './temple';
import { MeshBuilder, ribbon, sampleAlong, type XZ } from './geometry';
import { lin3 } from './visualPatches';
import { visualUniforms } from './colorMode';
import { patchTextureDetail } from './texturePipeline';
import { createGroundAOUniforms, GROUND_AO_DECLS, groundAOSampleGLSL } from './groundAO';

export interface RoadPath {
  road: Road;
  pts: XZ[];
  heights: number[];
  /** Cumulative distance at each vertex. */
  dist: number[];
  length: number;
}

export interface RailPath {
  rail: Rail;
  pts: XZ[];
  heights: number[];
  dist: number[];
  length: number;
}

export interface RoadsResult {
  group: THREE.Group;
  paths: RoadPath[];
  railPaths: RailPath[];
  /** Points suitable for street lamps: [x, y, z, dirX, dirZ]. */
  lampSpots: number[][];
}

const ORDER: RoadClass[] = ['path', 'service', 'residential', 'tertiary', 'secondary', 'primary', 'motorway'];
/** Paved surfaces: light grey asphalt (satellite imagery of Mahendranagar). */
export const ROAD_COLORS: Record<RoadClass, string> = {
  motorway: '#4a4640',
  primary: '#504b44',
  secondary: '#575149',
  tertiary: '#60584e',
  residential: '#7d7264',
  service: '#8a7d6a',
  path: '#cbbf9f', // merge: branch path tan (shader mask separation from dirt/surface colours)
};
/** Unpaved lanes: tan dust / dirt. */
const DIRT = '#c3ab84';
/** Deterministic per-road tint jitter (±6%) so no two stretches of asphalt match exactly. */
function tinted(hex: string, seedKey: string): THREE.Color {
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return new THREE.Color(hex).multiplyScalar(0.94 + (((h >>> 0) % 1000) / 1000) * 0.12);
}
/** Open drainage channels along the kerb. */
const DRAIN = '#4a4a48';

/**
 * DETAIL ROUND 2 — surface kinds. The OSM `surface` tag (when the data carries one)
 * selects a material kind; each kind has its own colour so concrete lanes, stone
 * paving, gravel tracks and sand read differently from asphalt and dirt instead of
 * collapsing into two buckets. Colours are chosen to stay on the correct side of the
 * wear shader's dirt-luminance branch (paved kinds dark, unpaved kinds pale) and clear
 * of the path/sidewalk/drain colour masks — pinned by tests/detailRound2.test.ts.
 */
export type RoadSurfaceKind = 'asphalt' | 'concrete' | 'paving' | 'dirt' | 'gravel' | 'sand' | 'grass';
const SURFACE_KINDS: Record<string, RoadSurfaceKind> = {
  asphalt: 'asphalt', paved: 'asphalt', metal: 'asphalt', wood: 'asphalt',
  concrete: 'concrete', 'concrete:plates': 'concrete', 'concrete:lanes': 'concrete',
  paving_stones: 'paving', sett: 'paving', cobblestone: 'paving',
  unpaved: 'dirt', dirt: 'dirt', earth: 'dirt', ground: 'dirt', mud: 'dirt', rock: 'dirt',
  gravel: 'gravel', fine_gravel: 'gravel', pebblestone: 'gravel', compacted: 'gravel',
  sand: 'sand',
  grass: 'grass',
};
/** Fixed colours per surface kind ('asphalt' keeps the per-class greys above). */
export const SURFACE_COLORS: Record<Exclude<RoadSurfaceKind, 'asphalt'>, string> = {
  concrete: '#7d828c',
  paving: '#6f6a61',
  dirt: DIRT,
  gravel: '#b7a586',
  sand: '#dec38a',
  grass: '#a3a874',
};
/** Paler dust shoulder colour per unpaved kind (Round 2 dirt shoulders). */
export const SHOULDER_COLORS: Partial<Record<RoadSurfaceKind, string>> = {
  dirt: '#dcb87f', gravel: '#d2b183', sand: '#e8d3a4', grass: '#b5b98c',
};
export const UNPAVED_KINDS: ReadonlySet<RoadSurfaceKind> = new Set(['dirt', 'gravel', 'sand', 'grass']);

/**
 * Surface kind for a road. Uses the OSM `surface` tag when the data carries one
 * (compound values like `asphalt;concrete` take the first); older snapshots have
 * none, so fall back to the conservative class inference used since the first
 * rounds: service lanes and narrow residential lanes in Mahendranagar are usually
 * unpaved dirt, everything else paved. The inference is unchanged from the
 * pre-Round-2 `roadColor`, so untagged roads render exactly as before. A road
 * whose surface is unverified in imagery (e.g. Gobralya-18) is never forced:
 * the data tag (or this inference) governs, and the derivation is recorded in
 * docs/DETAIL-PLAN.md.
 */
export function roadSurfaceKind(road: Road): RoadSurfaceKind {
  const s = road.surface?.toLowerCase().split(';')[0].trim();
  if (s && SURFACE_KINDS[s]) return SURFACE_KINDS[s];
  if (road.cls === 'service') return 'dirt';
  if (road.cls === 'residential' && (road.lanes <= 1 || road.width < 5.5)) return 'dirt';
  return 'asphalt';
}

/** Surface colour for a road (see roadSurfaceKind). */
export function roadColor(road: Road): string {
  const kind = roadSurfaceKind(road);
  return kind === 'asphalt' ? ROAD_COLORS[road.cls] : SURFACE_COLORS[kind];
}
const SIDEWALK = '#d9cfb8'; // merge: branch sidewalk (slab mask separation)
const KERB = '#eeeae0';
const KERB_H = 0.15;
/** aSeed values at/above this mark kerb vertices; the remainder is distance along the road. */
export const KERB_SEED_MARK = 100000;

/**
 * Paints alternating black/white kerb stones (ubiquitous in Mahendranagar's bazaar and
 * on Hospital Link / NH01 junctions) from the per-vertex road distance in aSeed.
 * Zero extra triangles; non-kerb vertices (seed below the mark) are untouched.
 */
/** ROUND 113 street-wear gates (JS mirror of the shader cell
 *  hashes): ghost lane markings, kerb litter and cement spills
 *  each appear on a seeded subset of stretches only — parametric
 *  dressing, never surveyed wear. Hostile-safe. */
export function streetWearProfile(h: number): {
  ghostMarking: boolean; litter: boolean; cementSpill: boolean;
} {
  const t = Number.isFinite(h) ? Math.min(1, Math.max(0, h)) : 0;
  return {
    ghostMarking: t >= 0.72, litter: t >= 0.5, cementSpill: t >= 0.84,
  };
}

export function patchKerbStripes(mat: THREE.Material) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeed;\nvarying float vKerbSeed;\nvarying vec3 vKerbWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvKerbSeed = aSeed;\nvKerbWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKerbSeed;\nvarying vec3 vKerbWPos;\nfloat kerbHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vKerbSeed > ${KERB_SEED_MARK - 1}.0) {
          float band = step(0.5, fract((vKerbSeed - ${KERB_SEED_MARK}.0) / 1.0));
          vec3 kerb = mix(vec3(0.03, 0.03, 0.035), vec3(0.88, 0.87, 0.83), band);
          // At distance the 1 m bands would shimmer; fade them towards their average
          // grey as a pixel starts covering a whole stone.
          float fade = clamp(fwidth(vKerbSeed) * 1.4, 0.0, 1.0);
          diffuseColor.rgb = mix(kerb, vec3(0.44, 0.44, 0.43), fade * 0.75);
          // ROUND 87: stone joints every metre, per-stone grime and
          // paint chips, dust film on top — kerbs stop reading as
          // flat barcode paint at close range.
          float kDist = vKerbSeed - ${KERB_SEED_MARK}.0;
          float kJoint = 1.0 - smoothstep(0.0, 0.025, min(fract(kDist), 1.0 - fract(kDist)));
          float kStone = kerbHash(vec2(floor(kDist), 7.7));
          diffuseColor.rgb *= mix(1.0, (0.86 + 0.22 * kStone) * (1.0 - 0.35 * kJoint), 1.0 - fade);
          float kChip = step(0.90, kerbHash(floor(vKerbWPos.xz * 9.0) + floor(kDist)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.40, 0.37), kChip * (1.0 - fade) * 0.55);
          float kGrime = 1.0 - smoothstep(0.0, 0.16, vKerbWPos.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.68, 0.58), kGrime * 0.5 * (1.0 - fade));
          // ROUND 94: tyre scuffs low on the kerb face, chamfer
          // highlight along the top edge, moss in the joints.
          float kScuff = step(0.86, kerbHash(vec2(floor(kDist * 2.0), 19.1)))
            * (1.0 - smoothstep(0.02, 0.09, vKerbWPos.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.08, 0.09), kScuff * (1.0 - fade) * 0.65);
          float kChamfer = smoothstep(0.11, 0.145, vKerbWPos.y) * (1.0 - smoothstep(0.145, 0.16, vKerbWPos.y));
          diffuseColor.rgb *= 1.0 + 0.14 * kChamfer * (1.0 - fade);
          float kMoss = kJoint * (1.0 - smoothstep(0.0, 0.1, vKerbWPos.y))
            * step(0.45, kerbHash(vec2(floor(kDist), 23.7)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.36, 0.18), kMoss * (1.0 - fade) * 0.6);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'kerbStripes';
}

/**
 * Realism Round 11: worn road paint for the markings mesh (zebra
 * stripes, edge lines, centre dashes — all off-white #faf8f1). The
 * established Detail Round 2 tint jitter varies whole roads only, so
 * every stripe still reads equally fresh along its length; this fades
 * paint patchily per ~2.5 m world cell instead, the way real paint
 * wears under tyres and feet. World-space hash, no textures, no extra
 * triangles; AA-faded to the mean where cells go sub-pixel, so distant
 * markings stay clean. Re-applied after the worker boundary via the
 * markingWear userData flag (serialize.ts), like kerbStripes.
 */
export function patchMarkingWear(mat: THREE.Material) {
  if (mat.userData.markingWearPatched) return;
  mat.userData.markingWearPatched = true;
  mat.userData.markingWear = 1;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMkWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMkWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMkWPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 wearCell = vMkWPos.xz * 0.4;
          float wearAA = clamp(1.0 - max(fwidth(wearCell.x), fwidth(wearCell.y)) * 1.4, 0.0, 1.0);
          float wearH = fract(sin(dot(floor(wearCell), vec2(12.9898, 78.233))) * 43758.5453);
          float wear = 0.62 + 0.38 * wearH;
          diffuseColor.rgb *= mix(1.0, wear, wearAA);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'markingWear';
}

/**
 * Road surface wear for the stylised view: patched repairs, tonal variation and
 * dusty light patches on dirt lanes, all from world position (no textures, no
 * extra triangles). The per-vertex aLat (-1..1 across the carriageway) adds
 * Terai dust bleeding in from the edges and faint polished wheel tracks.
 * The realistic view has its own asphalt shader.
 */
export function patchRoadWear(mat: THREE.Material, bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null) {
  // MAH-002 lanes branch needs the bazaar uniforms for its disc
  // exclusion; the zone is only ever derived when a bazaar centre exists.
  const lanes = marketLanesZone && bazaarCentre ? marketLanesZone : null;
  if (bazaarCentre) {
    mat.userData.bazaarRoad = 1;
    mat.userData.bazaarX = bazaarCentre[0];
    mat.userData.bazaarZ = bazaarCentre[1];
    mat.userData.bazaarR = BAZAAR_RADIUS;
  }
  if (busParkCentre) {
    mat.userData.busParkRoad = 1;
    mat.userData.busParkX = busParkCentre[0];
    mat.userData.busParkZ = busParkCentre[1];
    mat.userData.busParkR = BUS_PARK_RADIUS;
  }
  if (hospitalCentre) {
    mat.userData.hospitalRoad = 1;
    mat.userData.hospitalX = hospitalCentre[0];
    mat.userData.hospitalZ = hospitalCentre[1];
    mat.userData.hospitalR = HOSPITAL_RADIUS;
  }
  if (templeCentre) {
    mat.userData.templeRoad = 1;
    mat.userData.templeX = templeCentre[0];
    mat.userData.templeZ = templeCentre[1];
    mat.userData.templeR = TEMPLE_RADIUS;
  }
  if (campusCentre) {
    mat.userData.campusRoad = 1;
    mat.userData.campusX = campusCentre[0];
    mat.userData.campusZ = campusCentre[1];
    mat.userData.campusR = CAMPUS_RADIUS;
  }
  if (lanes) {
    mat.userData.lanesRoad = 1;
    mat.userData.lanesMinX = lanes.minX;
    mat.userData.lanesMaxX = lanes.maxX;
    mat.userData.lanesMinZ = lanes.minZ;
    mat.userData.lanesMaxZ = lanes.maxZ;
  }
  if (busStationZone) {
    mat.userData.busStationRoad = 1;
    mat.userData.bsMinX = busStationZone.minX;
    mat.userData.bsMaxX = busStationZone.maxX;
    mat.userData.bsMinZ = busStationZone.minZ;
    mat.userData.bsMaxZ = busStationZone.maxZ;
  }
  if (municipalZone) {
    mat.userData.municipalRoad = 1;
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
    mat.userData.districtAdminRoad = 1;
    mat.userData.daMinX = districtAdminZone.minX;
    mat.userData.daMaxX = districtAdminZone.maxX;
    mat.userData.daMinZ = districtAdminZone.minZ;
    mat.userData.daMaxZ = districtAdminZone.maxZ;
  }
  // REALISM ROUND 3: per-material contact-AO uniforms (groundAO.ts) —
  // carriageways darken where they run along a building wall.
  const aoUniforms = createGroundAOUniforms();
  mat.userData.groundAOUniforms = aoUniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, aoUniforms);
    // AAA Stage 6 (A4): shared wetness for puddle growth.
    shader.uniforms.uWet = visualUniforms.uWet;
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
      .replace('#include <common>', `#include <common>\nvarying vec3 vRoadWPos;\nattribute float aLat;\nvarying float vRoadLat;${bazaarCentre ? '\nvarying vec2 vBzLocal;' : ''}${busParkCentre ? '\nvarying vec2 vBpLocal;' : ''}${hospitalCentre ? '\nvarying vec2 vHsLocal;' : ''}${templeCentre ? '\nvarying vec2 vTmLocal;' : ''}${campusCentre ? '\nvarying vec2 vCmLocal;' : ''}${lanes ? '\nvarying vec2 vMlLocal;' : ''}${busStationZone ? '\nvarying vec2 vBsLocal;' : ''}${municipalZone ? '\nvarying vec2 vMuLocal;' : ''}${districtAdminZone ? '\nvarying vec2 vDaLocal;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvRoadWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadLat = aLat;${bazaarCentre ? '\nvBzLocal = transformed.xz;' : ''}${busParkCentre ? '\nvBpLocal = transformed.xz;' : ''}${hospitalCentre ? '\nvHsLocal = transformed.xz;' : ''}${templeCentre ? '\nvTmLocal = transformed.xz;' : ''}${campusCentre ? '\nvCmLocal = transformed.xz;' : ''}${lanes ? '\nvMlLocal = transformed.xz;' : ''}${busStationZone ? '\nvBsLocal = transformed.xz;' : ''}${municipalZone ? '\nvMuLocal = transformed.xz;' : ''}${districtAdminZone ? '\nvDaLocal = transformed.xz;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWPos;
        varying float vRoadLat;
        uniform float uWet;
        ${GROUND_AO_DECLS}${bazaarCentre ? '\nvarying vec2 vBzLocal;\nuniform vec2 uBazaarCentre;\nuniform float uBazaarRadius;' : ''}${busParkCentre ? '\nvarying vec2 vBpLocal;\nuniform vec2 uBusParkCentre;\nuniform float uBusParkRadius;' : ''}${hospitalCentre ? '\nvarying vec2 vHsLocal;\nuniform vec2 uHospitalCentre;\nuniform float uHospitalRadius;' : ''}${templeCentre ? '\nvarying vec2 vTmLocal;\nuniform vec2 uTempleCentre;\nuniform float uTempleRadius;' : ''}${campusCentre ? '\nvarying vec2 vCmLocal;\nuniform vec2 uCampusCentre;\nuniform float uCampusRadius;' : ''}${lanes ? '\nvarying vec2 vMlLocal;\nuniform vec2 uLanesMin;\nuniform vec2 uLanesMax;' : ''}${busStationZone ? '\nvarying vec2 vBsLocal;\nuniform vec2 uBsMin;\nuniform vec2 uBsMax;' : ''}${municipalZone ? '\nvarying vec2 vMuLocal;\nuniform vec2 uMuMin;\nuniform vec2 uMuMax;\nuniform vec3 uMuCity;\nuniform vec3 uMuMulti;' : ''}${districtAdminZone ? '\nvarying vec2 vDaLocal;\nuniform vec2 uDaMin;\nuniform vec2 uDaMax;' : ''}
        float roadHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float roadNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(roadHash(i), roadHash(i + vec2(1, 0)), u.x), mix(roadHash(i + vec2(0, 1)), roadHash(i + vec2(1, 1)), u.x), u.y); }
        float roadFbm(vec2 p) { return 0.65 * roadNoise(p) + 0.35 * roadNoise(p * 2.3 + 5.0); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 rp = vRoadWPos.xz;
          vec3 baseCol = diffuseColor.rgb;
          // Large tonal drift so no two stretches of road match.
          diffuseColor.rgb *= 0.90 + 0.16 * roadFbm(rp * 0.06);
          // Darker repaired patches.
          float repair = smoothstep(0.62, 0.67, roadFbm(rp * 0.045 + 7.0));
          diffuseColor.rgb *= 1.0 - 0.13 * repair;
          // Fine surface grain.
          diffuseColor.rgb *= 0.96 + 0.08 * roadNoise(rp * 3.0);
          // Dirt lanes (light surfaces): pale dust patches drifting across them.
          float dirt = smoothstep(0.28, 0.42, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.0, 0.87), dirt * roadFbm(rp * 0.35 + 2.0) * 0.55);
          // Dust bleeding in from both edges (Terai roads are never swept clean):
          // strongest right at the kerb line, patchy along the road.
          float edge = smoothstep(0.55, 1.0, abs(vRoadLat));
          float dustPatch = 0.55 + 0.45 * roadFbm(rp * 0.22 + 9.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.47, 0.35), edge * dustPatch * 0.38);
          // Faint polished wheel tracks where tyres run, either side of centre.
          float track = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
          diffuseColor.rgb *= 1.0 - 0.06 * track;
          // DETAIL ROUND 2 — dirt lanes: twin wheel ruts worn darker than the
          // lane, with a pale, sometimes grassy centre ridge between them
          // (the classic unpaved Terai track profile). Keyed on the dirt
          // luminance mask above, so paved carriageways are untouched.
          float rut = smoothstep(0.25, 0.42, abs(vRoadLat)) * (1.0 - smoothstep(0.55, 0.72, abs(vRoadLat)));
          diffuseColor.rgb *= 1.0 - 0.10 * rut * dirt;
          float ridge = 1.0 - smoothstep(0.05, 0.22, abs(vRoadLat));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 1.02, 0.82), ridge * dirt * 0.35 * roadFbm(rp * 0.5 + 13.0));
          // DETAIL ROUND 2 — open drains read wet everywhere, not only in
          // the MAH bands (which add their own stronger darkening below):
          // the channel colour darkens as if holding standing water.
          float drainWet = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
          diffuseColor.rgb *= 1.0 - 0.18 * drainWet;
          // Footpaths (path class colour, ±6% per-road tint included in the
          // band): stone pavers with joints, per-paver tone and a
          // foot-polished worn centre line.
          float pathMask = 1.0 - smoothstep(0.055, 0.10, distance(baseCol, ${lin3(ROAD_COLORS.path)}));
          if (pathMask > 0.001) {
            vec2 pc = rp / 0.42;
            vec2 pf = fract(pc);
            float joint = smoothstep(0.0, 0.07, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)));
            float paverTone = 0.9 + 0.18 * roadHash(floor(pc));
            diffuseColor.rgb *= mix(1.0, mix(0.76, paverTone, joint), pathMask);
            float wornCentre = 1.0 - smoothstep(0.15, 0.5, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 - 0.09 * wornCentre * pathMask;
          }
          // Sidewalks (concrete slab colour): laid-slab joints and per-slab
          // tone, so footpaths read as concrete slabs (the bazaar standard,
          // and the surface that meets Central Park's gates) instead of
          // one flat ribbon.
          float walkMask = 1.0 - smoothstep(0.04, 0.08, distance(baseCol, ${lin3(SIDEWALK)}));
          if (walkMask > 0.001) {
            vec2 sc = rp / 1.1;
            vec2 sf = fract(sc);
            float sJoint = smoothstep(0.0, 0.05, min(min(sf.x, 1.0 - sf.x), min(sf.y, 1.0 - sf.y)));
            float slabTone = 0.93 + 0.11 * roadHash(floor(sc));
            diffuseColor.rgb *= mix(1.0, mix(0.80, slabTone, sJoint), walkMask);
          }
          // DETAIL ROUND 6 — concrete-surface lanes (surface=concrete,
          // tight colour band so tinted asphalt service roads stay
          // clear): laid panel joints + per-panel tone.
          float concMask = 1.0 - smoothstep(0.015, 0.03, distance(baseCol, ${lin3(SURFACE_COLORS.concrete)}));
          if (concMask > 0.001) {
            vec2 cc = rp / 2.5;
            vec2 cf = fract(cc);
            float cJoint = smoothstep(0.0, 0.04, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
            float panelTone = 0.92 + 0.14 * roadHash(floor(cc));
            diffuseColor.rgb *= mix(1.0, mix(0.78, panelTone, cJoint), concMask);
          }
          // DETAIL ROUND 6 — stone-sett / cobble lanes (surface=paving,
          // warm-toned colour): small setts with joints and per-sett tone.
          float pavingMask = (1.0 - smoothstep(0.035, 0.065, distance(baseCol, ${lin3(SURFACE_COLORS.paving)}))) * smoothstep(0.0, 0.03, baseCol.r - baseCol.b);
          if (pavingMask > 0.001) {
            vec2 sc2 = rp / vec2(0.25, 0.18);
            sc2.x += mod(floor(sc2.y), 2.0) * 0.5;
            vec2 sf2 = fract(sc2);
            float settJoint = smoothstep(0.0, 0.10, min(min(sf2.x, 1.0 - sf2.x), min(sf2.y, 1.0 - sf2.y)));
            float settTone = 0.88 + 0.22 * roadHash(floor(sc2));
            float settAA = clamp(1.0 - fwidth(sc2.x) * 1.5, 0.0, 1.0);
            diffuseColor.rgb *= mix(1.0, mix(1.0, mix(0.72, settTone, settJoint), settAA), pavingMask);
          }
          // DETAIL ROUND 6 — city-wide asphalt crack network (the bazaar
          // band below adds its own stronger version): thin dark lines
          // in worn stretches, distance-faded, paved surfaces only.
          float crackFade = clamp(1.0 - length(vViewPosition) / 350.0, 0.0, 1.0);
          float pavedDark = (1.0 - dirt) * (1.0 - pathMask) * (1.0 - walkMask) * (1.0 - concMask) * (1.0 - pavingMask);
          float crackN = abs(roadFbm(rp * 0.9 + 61.0) - 0.5);
          float crack = (1.0 - smoothstep(0.0, 0.045, crackN)) * smoothstep(0.4, 0.7, roadFbm(rp * 0.05 + 67.0));
          diffuseColor.rgb *= 1.0 - 0.26 * crack * pavedDark * crackFade;
          // REALISM ROUND 7: city-wide pothole patches — a weaker
          // version of the bazaar band's pothole spots, on paved
          // surfaces only (pavedDark excludes dirt/paths/walks/
          // concrete/setts), distance-faded like the crack network
          // and fwidth-guarded so the spots never shimmer at range.
          float potAA = clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 0.55 * 1.4, 0.0, 1.0);
          float potCity = smoothstep(0.70, 0.76, roadFbm(rp * 0.55 + 311.0)) * smoothstep(0.42, 0.7, roadFbm(rp * 0.04 + 313.0));
          diffuseColor.rgb *= 1.0 - 0.16 * potCity * pavedDark * crackFade * potAA;
          // DETAIL ROUND 6 — stones showing through dirt/gravel/sand
          // lanes, and crumbling carriageway edges.
          float stone = step(0.85, roadHash(floor(rp * 11.0) + 5.0));
          diffuseColor.rgb *= 1.0 + (stone - 0.5) * 0.14 * dirt * crackFade;
          float crumble = smoothstep(0.85, 1.0, abs(vRoadLat)) * step(0.8, roadHash(floor(rp * 9.0) + 3.0));
          diffuseColor.rgb *= 1.0 - 0.12 * crumble * crackFade;
          // OVERHAUL PHASE 1 (§16 roads / §21 materials) — city-wide
          // micro-surface, parametric dressing (never surveyed wear):
          // exposed aggregate stones in the asphalt at close range,
          // glossy tar-sealed cracks, centre oil staining, standing-
          // water puddle sheen spots that catch the sky at grazing
          // angles, and sparse kerb-line weeds everywhere (the MAH
          // bands keep their stronger versions). All AA/distance
          // faded so distant carriageways stay clean and sharp.
          float aggAA = clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 14.0 * 1.4, 0.0, 1.0);
          float agg = mix(0.5, roadHash(floor(rp * 14.0) + 401.0), aggAA);
          diffuseColor.rgb *= 1.0 + (agg - 0.5) * 0.20 * pavedDark * crackFade;
          float aggBig = mix(0.5, step(0.88, roadHash(floor(rp * 6.0) + 409.0)), clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 6.0 * 1.4, 0.0, 1.0));
          diffuseColor.rgb *= 1.0 + (aggBig - 0.12) * 0.16 * (pavedDark + dirt * 0.7) * crackFade;
          float tarN = abs(roadFbm(rp * 0.55 + 419.0) - 0.5);
          float tarSeam = (1.0 - smoothstep(0.0, 0.028, tarN)) * smoothstep(0.45, 0.75, roadFbm(rp * 0.04 + 421.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.032), tarSeam * pavedDark * crackFade * 0.75);
          // ROUND 87: straight-edged rectangular repair patches
          // (sawn-out-and-refilled asphalt) with tar borders, on a
          // seeded subset of ~7 m cells — distinct from the organic
          // repair blotches above.
          vec2 patchCell = floor(rp / 7.0);
          float patchOn = step(0.82, roadHash(patchCell + 461.0)) * pavedDark * crackFade;
          if (patchOn > 0.001) {
            vec2 pf2 = fract(rp / 7.0);
            vec2 pOrg = vec2(0.15 + 0.3 * roadHash(patchCell + 463.0), 0.15 + 0.3 * roadHash(patchCell + 467.0));
            vec2 pSize = vec2(0.35 + 0.3 * roadHash(patchCell + 479.0), 0.3 + 0.3 * roadHash(patchCell + 487.0));
            vec2 pIn = smoothstep(pOrg - 0.012, pOrg + 0.012, pf2) * (1.0 - smoothstep(pOrg + pSize - 0.012, pOrg + pSize + 0.012, pf2));
            float patchRect = pIn.x * pIn.y * patchOn;
            vec2 pEdge = smoothstep(pOrg - 0.035, pOrg - 0.012, pf2) * (1.0 - smoothstep(pOrg + pSize + 0.012, pOrg + pSize + 0.035, pf2));
            float patchBorder = max(pEdge.x * pEdge.y - patchRect, 0.0) * patchOn;
            diffuseColor.rgb *= 1.0 - 0.16 * patchRect;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.032), patchBorder * 0.8);
          }
          // ROUND 94: utility trench reinstatement — a long sawn
          // strip with twin tar seams running with the carriageway on
          // a seeded subset of stretches (parametric dressing, never
          // surveyed works), plus sparse manhole rings and kerb-side
          // drain grates. All AA/distance faded, paved only.
          {
            float trenchOn = step(0.78, roadHash(vec2(floor(rp.x / 23.0), floor(rp.y / 23.0)) + 503.0));
            float trenchLat = 0.32 + 0.3 * roadHash(floor(rp / 23.0) + 509.0);
            float trenchIn = (1.0 - smoothstep(0.10, 0.13, abs(abs(vRoadLat) - trenchLat))) * trenchOn;
            float trenchSeam = (1.0 - smoothstep(0.0, 0.018, abs(abs(abs(vRoadLat) - trenchLat) - 0.115))) * trenchOn;
            diffuseColor.rgb *= 1.0 - 0.10 * trenchIn * pavedDark * crackFade;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.032), trenchSeam * pavedDark * crackFade * 0.8);
            vec2 mhCell = floor(rp / 11.0);
            float mhOn = step(0.86, roadHash(mhCell + 521.0)) * pavedDark * crackFade;
            if (mhOn > 0.001) {
              vec2 mhC = (mhCell + vec2(0.3 + 0.4 * roadHash(mhCell + 523.0), 0.3 + 0.4 * roadHash(mhCell + 527.0))) * 11.0;
              float mhD = length(rp - mhC);
              float mhAA = clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 3.0, 0.0, 1.0);
              float mhDisc = (1.0 - smoothstep(0.34, 0.38, mhD)) * mhOn * mhAA;
              float mhRing = (1.0 - smoothstep(0.0, 0.035, abs(mhD - 0.30))) * mhOn * mhAA;
              float mhSlots = step(0.6, fract(atan(rp.y - mhC.y, rp.x - mhC.x) * 1.91)) * (1.0 - smoothstep(0.16, 0.2, mhD));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.16, 0.17), mhDisc * 0.75);
              diffuseColor.rgb *= 1.0 - 0.3 * mhRing - 0.25 * mhSlots * mhOn * mhAA;
            }
            float grateBand = smoothstep(0.86, 0.92, abs(vRoadLat)) * (1.0 - smoothstep(0.97, 1.0, abs(vRoadLat)));
            vec2 grCell = floor(rp / 3.7);
            float grateOn = step(0.72, roadHash(grCell + 541.0)) * grateBand * pavedDark * crackFade;
            float grateSlots = step(0.45, fract((rp.x + rp.y) * 6.0));
            float grateAA = clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 6.0 * 1.4, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.13, 0.14),
              grateOn * mix(0.45, 0.25 + 0.55 * grateSlots, grateAA) * 0.8);
          }
          float oilCity = smoothstep(0.62, 0.85, roadFbm(rp * 0.16 + 431.0)) * (1.0 - smoothstep(0.35, 0.75, abs(vRoadLat)));
          diffuseColor.rgb *= 1.0 - 0.17 * oilCity * pavedDark;
          // AAA Stage 6 (A4): puddles grow as the ground soaks
          // (threshold drops with uWet, mirroring real mode) and
          // shrink back as it dries; dry baseline unchanged.
          float puddle = smoothstep(0.70 - uWet * 0.12, 0.80 - uWet * 0.12, roadFbm(rp * 0.10 + 439.0)) * smoothstep(0.45, 0.72, roadFbm(rp * 0.03 + 443.0)) * (1.0 - smoothstep(0.75, 0.98, abs(vRoadLat)));
          float pudGraze = pow(1.0 - abs(normalize(vViewPosition).y), 2.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.16, 0.20, 0.26) * pudGraze, puddle * pavedDark * (0.45 + uWet * 0.5));
          // Wet carriageway/dirt darkening (soaked asphalt and
          // mud read darker; markings keep their contrast).
          diffuseColor.rgb *= 1.0 - uWet * (0.20 * pavedDark + 0.26 * dirt);
          float kerbWeed = mix(0.06, step(0.94, roadHash(floor(rp * 8.0) + 449.0)), clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 8.0 * 1.4, 0.0, 1.0)) * smoothstep(0.86, 0.99, abs(vRoadLat));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.40, 0.19), kerbWeed * (1.0 - pathMask) * crackFade * 0.55);
          float walkSpeck = mix(0.5, roadHash(floor(rp * 12.0) + 457.0), clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 12.0 * 1.4, 0.0, 1.0));
          diffuseColor.rgb *= 1.0 + (walkSpeck - 0.5) * 0.14 * max(walkMask, concMask) * crackFade;
          // ROUND 113 street micro-wear (city-wide, parametric):
          // ghost of an old lane line offset from the current one
          // on a subset of stretches, pale litter flecks and leaf
          // litter gathered at the kerb line, cement spill patches,
          // and dark gum spots on the footpath slabs. AA/distance
          // faded; no markings/text invented beyond worn paint.
          float ghostOn = step(0.72, roadHash(floor(rp / 17.0) + 557.0));
          float ghost = (1.0 - smoothstep(0.0, 0.045, abs(abs(vRoadLat) - 0.20)))
            * ghostOn * pavedDark * crackFade
            * (0.4 + 0.6 * roadNoise(rp * 1.7 + 563.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.58), ghost * 0.35);
          float kerbBand = smoothstep(0.80, 0.97, abs(vRoadLat));
          float litterAA = clamp(1.0 - max(fwidth(rp.x), fwidth(rp.y)) * 9.0 * 1.4, 0.0, 1.0);
          float litter = step(0.94, roadHash(floor(rp * 9.0) + 569.0)) * kerbBand * litterAA;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.70, 0.64),
            litter * crackFade * (1.0 - pathMask) * 0.7);
          float leafLit = step(0.90, roadHash(floor(rp * 7.0) + 571.0)) * kerbBand * litterAA;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.26, 0.14),
            leafLit * crackFade * (1.0 - pathMask) * 0.55);
          float cement = smoothstep(0.74, 0.86, roadFbm(rp * 0.20 + 577.0))
            * step(0.84, roadHash(floor(rp / 13.0) + 587.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.57, 0.54),
            cement * pavedDark * crackFade * 0.5);
          float gum = step(0.96, roadHash(floor(rp * 16.0) + 593.0)) * max(walkMask, concMask);
          diffuseColor.rgb *= 1.0 - 0.35 * gum * crackFade * litterAA;
          ${bazaarCentre ? `
          // Bazaar core streets: cracked and potholed carriageways, crumbling
          // edges, weeds in the kerb line, wet open drains, dusty tyre tracks
          // on the dirt lanes — the lived-in galli surface. Band distance uses
          // object-space position (build-time coords); noise uses world pos.
          float bzDist = distance(vBzLocal, uBazaarCentre);
          float bzMask = 1.0 - smoothstep(uBazaarRadius - 35.0, uBazaarRadius, bzDist);
          if (bzMask > 0.001) {
            float bzFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            // Crack network: thin dark lines where a ridged noise field
            // crosses its midline, only in worn stretches.
            float crackN = abs(roadFbm(rp * 0.9 + 61.0) - 0.5);
            float crack = (1.0 - smoothstep(0.0, 0.045, crackN)) * smoothstep(0.35, 0.65, roadFbm(rp * 0.05 + 67.0));
            diffuseColor.rgb *= 1.0 - 0.28 * crack * bzMask * paved * bzFade;
            // Pothole wear spots: dark, rough-edged patches.
            float pot = smoothstep(0.68, 0.74, roadFbm(rp * 0.55 + 71.0)) * smoothstep(0.4, 0.7, roadFbm(rp * 0.04 + 73.0));
            diffuseColor.rgb *= 1.0 - 0.22 * pot * bzMask * paved;
            // Stronger repair patches than the city-wide wear.
            float repair2 = smoothstep(0.58, 0.66, roadFbm(rp * 0.09 + 79.0));
            diffuseColor.rgb *= 1.0 - 0.10 * repair2 * bzMask * paved;
            // Edge crumble: broken, darker, gravelly near the kerb line.
            float crumble = smoothstep(0.8, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0));
            diffuseColor.rgb *= 1.0 - 0.18 * crumble * bzMask;
            // Weeds along the kerb/drain line: sparse green flecks at edges.
            float weed = step(0.9, roadHash(floor(rp * 9.0) + 83.0)) * smoothstep(0.82, 0.98, abs(vRoadLat));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.40, 0.19), weed * bzMask * bzFade * 0.55);
            // Wet open drains (drain colour): darker, damper channels.
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * bzMask;
            // Dirt lanes: pale dusty tyre tracks where wheels run.
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.92), dustTrack * dirt * bzMask * 0.5);
          }` : ''}
          ${busParkCentre ? `
          // Bus park streets: the terminus apron meets the road — heavy
          // dusty tyre tracks, gravel dragged onto the carriageway, oil
          // stains where buses queue, wet drains along the frontage.
          float bpDist = distance(vBpLocal, uBusParkCentre);
          float bpMask = 1.0 - smoothstep(uBusParkRadius - 30.0, uBusParkRadius, bpDist);
          if (bpMask > 0.001) {
            float bpFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.92), dustTrack * dirt * bpMask * 0.6);
            diffuseColor.rgb *= 1.0 - 0.08 * dustTrack * paved * bpMask;
            float oil = smoothstep(0.6, 0.78, roadFbm(rp * 0.12 + 97.0)) * smoothstep(0.4, 0.7, roadFbm(rp * 0.03 + 101.0));
            diffuseColor.rgb *= 1.0 - 0.20 * oil * bpMask * paved;
            float gravel = step(0.84, roadHash(floor(rp * 13.0) + 103.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.14 * bpMask * bpFade;
            float crumble = smoothstep(0.8, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 107.0));
            diffuseColor.rgb *= 1.0 - 0.16 * crumble * bpMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * bpMask;
          }` : ''}
          ${hospitalCentre ? `
          // Hospital Link streets: a kept dual carriageway — swept centre,
          // pale dust at the kerbs, gravel dragged in from the courtyard
          // mouth, wet open drains along the frontage.
          float hsDist = distance(vHsLocal, uHospitalCentre);
          float hsMask = 1.0 - smoothstep(uHospitalRadius - 30.0, uHospitalRadius, hsDist);
          if (hsMask > 0.001) {
            float hsFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.93), dustTrack * dirt * hsMask * 0.5);
            diffuseColor.rgb *= 1.0 - 0.06 * dustTrack * paved * hsMask;
            float gravel = step(0.86, roadHash(floor(rp * 12.0) + 137.0)) * smoothstep(0.6, 1.0, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * hsMask * hsFade;
            float crumble = smoothstep(0.82, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 139.0));
            diffuseColor.rgb *= 1.0 - 0.12 * crumble * hsMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * hsMask;
          }` : ''}
          ${templeCentre ? `
          // Temple approach streets: dusty approach tracks where devotees
          // walk, kerb gravel dragged in from the courtyard mouth, wet
          // open drains along the frontage.
          float tmDist = distance(vTmLocal, uTempleCentre);
          float tmMask = 1.0 - smoothstep(uTempleRadius - 25.0, uTempleRadius, tmDist);
          if (tmMask > 0.001) {
            float tmFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.93), dustTrack * dirt * tmMask * 0.5);
            diffuseColor.rgb *= 1.0 - 0.06 * dustTrack * paved * tmMask;
            float gravel = step(0.86, roadHash(floor(rp * 12.0) + 149.0)) * smoothstep(0.6, 1.0, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * tmMask * tmFade;
            float crumble = smoothstep(0.82, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 151.0));
            diffuseColor.rgb *= 1.0 - 0.12 * crumble * tmMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * tmMask;
          }` : ''}
          ${campusCentre ? `
          // Campus Rd streets: dusty student tracks where cycles and
          // motorbikes run, kerb gravel dragged in from the maidan mouth,
          // wet open drains along the frontage.
          float cmDist = distance(vCmLocal, uCampusCentre);
          float cmMask = 1.0 - smoothstep(uCampusRadius - 30.0, uCampusRadius, cmDist);
          if (cmMask > 0.001) {
            float cmFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.93), dustTrack * dirt * cmMask * 0.5);
            diffuseColor.rgb *= 1.0 - 0.06 * dustTrack * paved * cmMask;
            float gravel = step(0.86, roadHash(floor(rp * 12.0) + 223.0)) * smoothstep(0.6, 1.0, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * cmMask * cmFade;
            float crumble = smoothstep(0.82, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 227.0));
            diffuseColor.rgb *= 1.0 - 0.12 * crumble * cmMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * cmMask;
          }` : ''}
          ${lanes ? `
          // MAH-002 market-lanes streets: the bazaar wear recipe (cracks,
          // potholes, repairs, edge crumble, kerb weeds, wet drains, dusty
          // tracks) over the planned-grid rectangle, fading at the
          // rectangle edge and excluded from the MAH-001 disc.
          float mlEdge = min(min(vMlLocal.x - uLanesMin.x, uLanesMax.x - vMlLocal.x), min(vMlLocal.y - uLanesMin.y, uLanesMax.y - vMlLocal.y));
          float mlMask = smoothstep(-8.0, 22.0, mlEdge) * smoothstep(uBazaarRadius - 5.0, uBazaarRadius + 20.0, distance(vMlLocal, uBazaarCentre));
          if (mlMask > 0.001) {
            float mlFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float crackN = abs(roadFbm(rp * 0.9 + 257.0) - 0.5);
            float crack = (1.0 - smoothstep(0.0, 0.045, crackN)) * smoothstep(0.35, 0.65, roadFbm(rp * 0.05 + 263.0));
            diffuseColor.rgb *= 1.0 - 0.28 * crack * mlMask * paved * mlFade;
            float pot = smoothstep(0.68, 0.74, roadFbm(rp * 0.55 + 269.0)) * smoothstep(0.4, 0.7, roadFbm(rp * 0.04 + 271.0));
            diffuseColor.rgb *= 1.0 - 0.22 * pot * mlMask * paved;
            float repair2 = smoothstep(0.58, 0.66, roadFbm(rp * 0.09 + 277.0));
            diffuseColor.rgb *= 1.0 - 0.10 * repair2 * mlMask * paved;
            float crumble = smoothstep(0.8, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 281.0));
            diffuseColor.rgb *= 1.0 - 0.18 * crumble * mlMask;
            float weed = step(0.9, roadHash(floor(rp * 9.0) + 283.0)) * smoothstep(0.82, 0.98, abs(vRoadLat));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.40, 0.19), weed * mlMask * mlFade * 0.55);
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * mlMask;
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.92), dustTrack * dirt * mlMask * 0.5);
          }` : ''}
          ${busStationZone ? `
          // MAH-003 station roads (NH01 frontage, Campus Rd, Adarsh
          // road, west dirt track): gravel dragged onto the asphalt
          // by turning buses, mud bleeding in from the edges, dark
          // oil patches and dust — the terminus traffic signature.
          float bsEdge = min(min(vBsLocal.x - uBsMin.x, uBsMax.x - vBsLocal.x), min(vBsLocal.y - uBsMin.y, uBsMax.y - vBsLocal.y));
          float bsMask = smoothstep(-8.0, 22.0, bsEdge);
          if (bsMask > 0.001) {
            float bsFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float mudEdge = smoothstep(0.7, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 3.0 + 353.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.66, 0.56), mudEdge * bsMask * 0.5);
            float oil = smoothstep(0.6, 0.8, roadFbm(rp * 0.12 + 359.0)) * (1.0 - smoothstep(0.5, 0.8, abs(vRoadLat)));
            diffuseColor.rgb *= 1.0 - 0.22 * oil * bsMask;
            float gravel = step(0.8, roadHash(floor(rp * 14.0) + 367.0));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.16 * bsMask * bsFade;
            float dust = smoothstep(0.5, 0.85, roadFbm(rp * 0.06 + 373.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.92), dust * bsMask * 0.4);
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * bsMask;
          }` : ''}
          ${municipalZone ? `
          // MAH-004 municipal frontages (Airport Rd, Street-1,
          // Hospital Link, City Hall Road): kept institutional
          // streets — pale dust at the kerbs, gravel dragged in from
          // the compound mouths, wet open drains along the frontage.
          // Suppressed where the MAH-002 lanes / AREA-004 hospital
          // masks apply (shared boundary strips).
          float muEdge = min(min(vMuLocal.x - uMuMin.x, uMuMax.x - vMuLocal.x), min(vMuLocal.y - uMuMin.y, uMuMax.y - vMuLocal.y));
          float muMask = smoothstep(-8.0, 22.0, muEdge);
          float muCityMask = uMuCity.z > 0.5 ? 1.0 - smoothstep(uMuCity.z - 30.0, uMuCity.z, distance(vMuLocal, uMuCity.xy)) : 0.0;
          float muMultiMask = uMuMulti.z > 0.5 ? 1.0 - smoothstep(uMuMulti.z - 25.0, uMuMulti.z, distance(vMuLocal, uMuMulti.xy)) : 0.0;
          muMask = max(muMask, max(muCityMask, muMultiMask));
          ${lanes ? 'muMask *= 1.0 - mlMask;' : ''}
          ${hospitalCentre ? 'muMask *= 1.0 - hsMask;' : ''}
          if (muMask > 0.001) {
            float muFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.93), dustTrack * dirt * muMask * 0.5);
            diffuseColor.rgb *= 1.0 - 0.06 * dustTrack * paved * muMask;
            float gravel = step(0.86, roadHash(floor(rp * 12.0) + 433.0)) * smoothstep(0.6, 1.0, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * muMask * muFade;
            float crumble = smoothstep(0.82, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 439.0));
            diffuseColor.rgb *= 1.0 - 0.12 * crumble * muMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * muMask;
          }` : ''}
          ${districtAdminZone ? `
          // MAH-005 government-cluster frontages (NH01, Hospital
          // Link, City Hall Road, the junction road): kept
          // institutional streets — pale dust at the kerbs, gravel
          // dragged in from compound mouths, wet open drains.
          // Suppressed where the MAH-002 lanes / AREA-004 hospital /
          // MAH-003 station / MAH-004 municipal masks apply (shared
          // boundary strips; MAH-005 yields to earlier areas).
          float daEdge = min(min(vDaLocal.x - uDaMin.x, uDaMax.x - vDaLocal.x), min(vDaLocal.y - uDaMin.y, uDaMax.y - vDaLocal.y));
          float daMask = smoothstep(-8.0, 22.0, daEdge);
          ${lanes ? 'daMask *= 1.0 - mlMask;' : ''}
          ${hospitalCentre ? 'daMask *= 1.0 - hsMask;' : ''}
          ${busStationZone ? 'daMask *= 1.0 - bsMask;' : ''}
          ${municipalZone ? 'daMask *= 1.0 - muMask;' : ''}
          if (daMask > 0.001) {
            float daFade = clamp(1.0 - length(vViewPosition) / 400.0, 0.0, 1.0);
            float paved = (1.0 - pathMask) * (1.0 - walkMask);
            float dustTrack = smoothstep(0.22, 0.38, abs(vRoadLat)) * (1.0 - smoothstep(0.52, 0.68, abs(vRoadLat)));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.10, 1.05, 0.93), dustTrack * dirt * daMask * 0.5);
            diffuseColor.rgb *= 1.0 - 0.06 * dustTrack * paved * daMask;
            float gravel = step(0.86, roadHash(floor(rp * 12.0) + 521.0)) * smoothstep(0.6, 1.0, abs(vRoadLat));
            diffuseColor.rgb *= 1.0 + (gravel - 0.5) * 0.12 * daMask * daFade;
            float crumble = smoothstep(0.82, 1.0, abs(vRoadLat)) * (0.5 + 0.5 * roadNoise(rp * 6.0 + 523.0));
            diffuseColor.rgb *= 1.0 - 0.12 * crumble * daMask;
            float drainMask = 1.0 - smoothstep(0.04, 0.09, distance(baseCol, ${lin3(DRAIN)}));
            diffuseColor.rgb *= 1.0 - 0.25 * drainMask * daMask;
          }` : ''}
          ${groundAOSampleGLSL('rp')}
        }`,
      );
  };
  mat.customProgramCacheKey = () => `roadWearR113${bazaarCentre ? 'Bz' : ''}${busParkCentre ? 'Bp' : ''}${hospitalCentre ? 'Hs' : ''}${templeCentre ? 'Tm' : ''}${campusCentre ? 'Cm' : ''}${lanes ? 'Ml' : ''}${busStationZone ? 'Bs' : ''}${municipalZone ? 'Mu' : ''}${districtAdminZone ? 'Da' : ''}`;
}
/** DETAIL ROUND 2 — grass verge tones (Street View verified as a class: concrete
 *  curb/drain + grass verge on residential lanes; placement parametric, flagged). */
export const VERGE_COLORS = ['#7fae56', '#74a34e', '#8ab864'] as const;

/**
 * GRASS BREAKUP: lawns, parks and verges were flat, saturated lime. Terai
 * grass is dusty and patchy: olive clumps, dry straw patches and bare
 * earth where people walk. Applied in the fragment shader only where the
 * vertex colour is grass-green (paving, soil and brown fields untouched),
 * from world-space value noise (no UVs needed). Each noise octave fades
 * to its mean once a pixel covers it, so it never shimmers from the air.
 * Used on the sidewalks mesh (verges) and the landscape `greens` mesh,
 * chained after their road-wear / ground-tone patches.
 */
export function patchGrassBreakup(mat: THREE.Material) {
  if (mat.userData.grassBreakupPatched) return;
  mat.userData.grassBreakupPatched = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrassW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGrassW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGrassW;
        float vgHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vgNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(vgHash(i), vgHash(i + vec2(1, 0)), f.x), mix(vgHash(i + vec2(0, 1)), vgHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 vc = diffuseColor.rgb;
          float grassy = smoothstep(0.03, 0.09, vc.g - max(vc.r, vc.b) * 0.93);
          if (grassy > 0.0) {
            vec2 gp = vGrassW.xz;
            float fw = length(fwidth(gp));
            float big = mix(vgNoise(gp * 0.45), 0.5, clamp(fw * 0.45 * 1.2, 0.0, 1.0));
            float clump = mix(vgNoise(gp * 2.1 + 17.0), 0.5, clamp(fw * 2.1 * 1.2, 0.0, 1.0));
            float blade = mix(vgHash(floor(gp * 14.0)), 0.5, clamp(fw * 14.0 * 0.8, 0.0, 1.0));
            float lum = dot(vc, vec3(0.3, 0.59, 0.11));
            vec3 olive = mix(vc, vec3(lum), 0.2) * vec3(0.95, 0.9, 0.72) * (0.8 + 0.32 * clump) * (0.9 + 0.2 * blade);
            vec3 straw = vec3(0.55, 0.51, 0.35) * (0.86 + 0.28 * clump);
            vec3 earth = vec3(0.46, 0.38, 0.28) * (0.9 + 0.2 * blade);
            vec3 g = mix(olive, straw, smoothstep(0.58, 0.86, big) * 0.6);
            g = mix(g, earth, smoothstep(0.66, 0.92, clump * 0.55 + big * 0.5) * 0.75);
            diffuseColor.rgb = mix(vc, g, grassy);
          }
        }`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|grass2`;
}
/** DETAIL ROUND 2 — concrete drain-cover slab tone (parametric, flagged). */
export const COVER_COLOR = '#b9b4a8';
/** DETAIL ROUND 2 — culvert slab tone (data-gated on waterway crossings). */
export const CULVERT_COLOR = '#a8a49a';
/** DETAIL ROUND 2 caps: bounded streamed-world cost, deterministic order. */
export const MAX_JUNCTION_APRONS = 500;
export const MAX_CULVERTS = 300;
export const MAX_DRAIN_COVERS = 1500;
export const MAX_VERGE_SEGS = 4000;
/** Waterways at/above this width are rivers/canals (bridges), not culverts —
 *  the same threshold landscape.ts uses for sand banks. */
export const CULVERT_MAX_WATER_WIDTH = 8;

/** Proper segment intersection point, or null (parallel/collinear/no touch). */
export function segmentCrossing(a: XZ, b: XZ, c: XZ, d: XZ): XZ | null {
  const r: XZ = [b[0] - a[0], b[1] - a[1]];
  const s: XZ = [d[0] - c[0], d[1] - c[1]];
  const denom = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(denom) < 1e-12) return null;
  const q: XZ = [c[0] - a[0], c[1] - a[1]];
  const t = (q[0] * s[1] - q[1] * s[0]) / denom;
  const u = (q[0] * r[1] - q[1] * r[0]) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  const tc = Math.min(1, Math.max(0, t));
  return [a[0] + r[0] * tc, a[1] + r[1] * tc];
}

export interface JunctionApron { x: number; z: number; r: number; cls: RoadClass }

/**
 * DETAIL ROUND 2 — junction points for paved aprons: shared graph vertices
 * (degree ≥ 3, the same nodes the kerb cut-backs use) plus geometric crossings
 * between different ground-level roads (the demo grid and some streamed ways
 * cross without a shared vertex). Radius follows the widest arm. Deterministic
 * insertion order; deduped on a 2 m grid keeping the larger radius.
 */
export function collectJunctions(paths: RoadPath[]): JunctionApron[] {
  const byKey = new Map<string, JunctionApron>();
  const jkey = (x: number, z: number) => `${Math.round(x / 2)},${Math.round(z / 2)}`;
  const add = (x: number, z: number, r: number, cls: RoadClass) => {
    const k = jkey(x, z);
    const e = byKey.get(k);
    if (!e || r > e.r) byKey.set(k, { x, z, r, cls: e && ORDER.indexOf(e.cls) > ORDER.indexOf(cls) ? e.cls : cls });
  };
  const ground = paths.filter((p) => !p.road.tunnel && !p.heights.some((y) => y > 0.8) && p.road.cls !== 'path');
  // Shared vertices.
  const deg = new Map<string, { n: number; r: number; x: number; z: number; cls: RoadClass }>();
  for (const { road, pts } of ground) {
    pts.forEach((p, i) => {
      const k = `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      const e = deg.get(k) ?? { n: 0, r: 0, x: p[0], z: p[1], cls: road.cls };
      e.n += i === 0 || i === pts.length - 1 ? 1 : 2;
      e.r = Math.max(e.r, road.width / 2 + 2.5);
      if (ORDER.indexOf(road.cls) > ORDER.indexOf(e.cls)) e.cls = road.cls;
      deg.set(k, e);
    });
  }
  for (const e of deg.values()) if (e.n >= 3) add(e.x, e.z, e.r, e.cls);
  // Geometric crossings via a 40 m grid bucket over segments.
  const CELL = 40;
  const buckets = new Map<string, number[]>();
  const segs: { a: XZ; b: XZ; path: number; w: number; cls: RoadClass }[] = [];
  ground.forEach((p, pi) => {
    for (let i = 0; i + 1 < p.pts.length; i++) segs.push({ a: p.pts[i], b: p.pts[i + 1], path: pi, w: p.road.width, cls: p.road.cls });
  });
  segs.forEach((s, si) => {
    const minX = Math.min(s.a[0], s.b[0]), maxX = Math.max(s.a[0], s.b[0]);
    const minZ = Math.min(s.a[1], s.b[1]), maxZ = Math.max(s.a[1], s.b[1]);
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = `${cx},${cz}`;
        const arr = buckets.get(k) ?? [];
        arr.push(si);
        buckets.set(k, arr);
      }
  });
  const tested = new Set<string>();
  segs.forEach((s, si) => {
    // Query every cell the segment's bbox overlaps (long grid roads cross
    // far from their midpoint).
    const cand = new Set<number>();
    const minX = Math.min(s.a[0], s.b[0]), maxX = Math.max(s.a[0], s.b[0]);
    const minZ = Math.min(s.a[1], s.b[1]), maxZ = Math.max(s.a[1], s.b[1]);
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++)
        for (const sj of buckets.get(`${cx},${cz}`) ?? []) cand.add(sj);
    for (const sj of cand) {
      if (sj <= si) continue;
      const o = segs[sj];
      if (o.path === s.path) continue;
      const pk = `${si}:${sj}`;
      if (tested.has(pk)) continue;
      tested.add(pk);
      const hit = segmentCrossing(s.a, s.b, o.a, o.b);
      if (!hit) continue;
      // A crossing exactly at a shared vertex is already counted above.
      const r = Math.max(s.w, o.w) / 2 + 1.0;
      add(hit[0], hit[1], r, ORDER.indexOf(s.cls) > ORDER.indexOf(o.cls) ? s.cls : o.cls);
    }
  });
  return [...byKey.values()];
}

export interface CulvertCrossing { x: number; z: number; dx: number; dz: number; roadWidth: number; waterWidth: number }

/**
 * DETAIL ROUND 2 — culvert crossings: ground-level, non-bridge roads crossing
 * narrow data waterways (ditches/streams/drains, width < CULVERT_MAX_WATER_WIDTH;
 * rivers/canals keep their bridge treatment). Pure geometry over projected
 * points — data-gated, no invented drainage network.
 */
export function culvertCrossings(paths: RoadPath[], waterways: Waterway[], proj: LocalProjection): CulvertCrossing[] {
  const out: CulvertCrossing[] = [];
  const waters = waterways
    .filter((w) => w.width < CULVERT_MAX_WATER_WIDTH && w.line.length >= 2)
    .map((w) => ({ pts: w.line.map((p) => proj.project(p)), width: w.width }));
  if (!waters.length) return out;
  const CELL = 40;
  const buckets = new Map<string, { a: XZ; b: XZ; w: number }[]>();
  for (const w of waters) {
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const a = w.pts[i], b = w.pts[i + 1];
      const seg = { a, b, w: w.width };
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          const k = `${cx},${cz}`;
          const arr = buckets.get(k) ?? [];
          arr.push(seg);
          buckets.set(k, arr);
        }
    }
  }
  for (const p of paths) {
    if (out.length >= MAX_CULVERTS) break;
    if (p.road.tunnel || p.road.bridge || p.road.cls === 'path' || p.heights.some((y) => y > 0.8)) continue;
    for (let i = 0; i + 1 < p.pts.length && out.length < MAX_CULVERTS; i++) {
      const a = p.pts[i], b = p.pts[i + 1];
      const seen = new Set<object>();
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++)
          for (const ws of buckets.get(`${cx},${cz}`) ?? []) {
            if (seen.has(ws) || out.length >= MAX_CULVERTS) continue;
            seen.add(ws);
            const hit = segmentCrossing(a, b, ws.a, ws.b);
            if (!hit) continue;
            const wl = Math.hypot(ws.b[0] - ws.a[0], ws.b[1] - ws.a[1]) || 1;
            out.push({ x: hit[0], z: hit[1], dx: (ws.b[0] - ws.a[0]) / wl, dz: (ws.b[1] - ws.a[1]) / wl, roadWidth: p.road.width, waterWidth: ws.w });
          }
    }
  }
  return out;
}

export interface BridgeCrossing { x: number; z: number; dx: number; dz: number; roadWidth: number; span: number }

/** Completeness Round cap: bounded streamed-world cost, deterministic order. */
export const MAX_BRIDGE_CROSSINGS = 250;

/**
 * COMPLETENESS ROUND — untagged bridge crossings: ground-level, non-bridge
 * roads that cross wide data water (rivers/canals ≥ CULVERT_MAX_WATER_WIDTH,
 * or water polygons). In the data such a road must cross somehow; Overture
 * flags most of them `is_bridge`, but the demo river and some OSM ways are
 * unflagged and rendered as a flat ribbon over the water. Narrow water
 * keeps the culvert treatment above. Pure geometry over projected points —
 * data-gated, no invented bridges (a crossing exists only where a data
 * road actually crosses data water).
 */
export function bridgeCrossings(paths: RoadPath[], waterways: Waterway[], waterRings: XZ[][], proj: LocalProjection): BridgeCrossing[] {
  const out: BridgeCrossing[] = [];
  const seen = new Set<string>();
  const add = (c: BridgeCrossing) => {
    if (out.length >= MAX_BRIDGE_CROSSINGS) return;
    const k = `${Math.round(c.x / 10)},${Math.round(c.z / 10)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(c);
  };
  const waters = waterways
    .filter((w) => w.width >= CULVERT_MAX_WATER_WIDTH && w.line.length >= 2)
    .map((w) => ({ pts: w.line.map((p) => proj.project(p)), width: w.width }));
  const CELL = 40;
  const buckets = new Map<string, { a: XZ; b: XZ; w: number }[]>();
  const bucket = (a: XZ, b: XZ, seg: { a: XZ; b: XZ; w: number }) => {
    const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
    const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = `${cx},${cz}`;
        const arr = buckets.get(k) ?? [];
        arr.push(seg);
        buckets.set(k, arr);
      }
  };
  for (const w of waters) for (let i = 0; i + 1 < w.pts.length; i++) bucket(w.pts[i], w.pts[i + 1], { a: w.pts[i], b: w.pts[i + 1], w: w.width });
  const ringBuckets = new Map<string, { ring: XZ[] }[]>();
  for (const ring of waterRings) {
    if (ring.length < 3) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of ring) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = `${cx},${cz}`;
        const arr = ringBuckets.get(k) ?? [];
        arr.push({ ring });
        ringBuckets.set(k, arr);
      }
  }
  if (!buckets.size && !ringBuckets.size) return out;
  for (const p of paths) {
    if (out.length >= MAX_BRIDGE_CROSSINGS) break;
    if (p.road.tunnel || p.road.bridge || p.heights.some((y) => y > 0.8)) continue;
    for (let i = 0; i + 1 < p.pts.length && out.length < MAX_BRIDGE_CROSSINGS; i++) {
      const a = p.pts[i], b = p.pts[i + 1];
      const rl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!rl) continue;
      const dx = (b[0] - a[0]) / rl, dz = (b[1] - a[1]) / rl;
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      const seenSeg = new Set<object>();
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          for (const ws of buckets.get(`${cx},${cz}`) ?? []) {
            if (seenSeg.has(ws)) continue;
            seenSeg.add(ws);
            const hit = segmentCrossing(a, b, ws.a, ws.b);
            if (!hit) continue;
            const wl = Math.hypot(ws.b[0] - ws.a[0], ws.b[1] - ws.a[1]) || 1;
            const sin = Math.abs(dx * ((ws.b[1] - ws.a[1]) / wl) - dz * ((ws.b[0] - ws.a[0]) / wl)) || 0.25;
            add({ x: hit[0], z: hit[1], dx, dz, roadWidth: p.road.width, span: Math.min(ws.w / sin, 160) });
          }
          for (const { ring } of ringBuckets.get(`${cx},${cz}`) ?? []) {
            if (seenSeg.has(ring)) continue;
            seenSeg.add(ring);
            // Entry = the ring-edge crossing nearest the segment start
            // along the road direction; span = march from the entry until
            // outside the ring (2 m steps).
            let entry: XZ | null = null;
            let entryT = Infinity;
            for (let j = 0; j < ring.length; j++) {
              const hit = segmentCrossing(a, b, ring[j], ring[(j + 1) % ring.length]);
              if (!hit) continue;
              const t = (hit[0] - a[0]) * dx + (hit[1] - a[1]) * dz;
              if (t < entryT) { entryT = t; entry = hit; }
            }
            if (!entry) continue;
            let span = 0;
            while (span < 320 && pointInRing(entry[0] + dx * span, entry[1] + dz * span, ring)) span += 2;
            if (span < 4) continue;
            add({ x: entry[0] + dx * (span / 2), z: entry[1] + dz * (span / 2), dx, dz, roadWidth: p.road.width, span });
          }
        }
    }
  }
  return out;
}

const PARAPET = '#cfc9be';
/** Depth of covered tunnels below the street (m). */
export const TUNNEL_DEPTH = 6.5;
/** Shallower than this, a tunnel ramp is an open cut; deeper, it is covered. */
export const TUNNEL_COVERED = -4.8;
const DECK = '#8f8a82';

const key = (p: XZ) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

function cumulative(pts: XZ[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return d;
}

/** Height profile that ramps from the ground to `h` unless an end joins another elevated way. */
function profile(dist: number[], h: number, joinedStart: boolean, joinedEnd: boolean): number[] {
  const L = dist[dist.length - 1];
  const ramp = Math.min(L * 0.45, 25 + h * 9);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return dist.map((d) => {
    const a = joinedStart ? 1 : smooth(Math.min(1, d / ramp));
    const b = joinedEnd ? 1 : smooth(Math.min(1, (L - d) / ramp));
    return h * Math.min(a, b);
  });
}

export function elevationOf(r: { bridge: boolean; layer: number }, length: number, base = 6.5): number {
  if (!r.bridge) return 0;
  const h = base * Math.max(1, r.layer);
  // Short bridges (over canals, rivers) only hump a little.
  return length < 90 ? Math.min(h, 1 + length * 0.04) : h;
}

export function buildRoads(roads: Road[], rails: Rail[], proj: LocalProjection, bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null, busStationZone: BusStationZone | null = null, municipalZone: MunicipalZone | null = null, districtAdminZone: DistrictAdminZone | null = null, waterways: Waterway[] = [], waterRings: XZ[][] = []): RoadsResult {
  const group = new THREE.Group();
  group.name = 'roads';
  const paths: RoadPath[] = [];

  const sorted = roads
    .filter((r) => r.line.length >= 2)
    .sort((a, b) => ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls));

  // Endpoint index of elevated ways, so connected flyover segments stay up.
  const elevatedEnds = new Map<string, number>();
  const tunnelEnds = new Map<string, number>();
  const pre = sorted.map((road) => {
    let pts = road.line.map((p) => proj.project(p));
    // Tunnels change depth along their ramps, so they need vertices every few metres (#25).
    if (road.tunnel) pts = densify(pts, 4);
    // COMPLETENESS ROUND: bridge height profiles (ramp/hump) are evaluated
    // per vertex — a 2-point bridge way (the common Overture shape, e.g.
    // the NH01 canal bridge at Madan Chowk) stayed flat with floating
    // railings. Densify so the deck actually rises.
    if (road.bridge) pts = densify(pts, 6);
    const dist = cumulative(pts);
    const h = elevationOf(road, dist[dist.length - 1]);
    const ends = road.tunnel ? tunnelEnds : h > 3 ? elevatedEnds : null;
    if (ends) for (const p of [pts[0], pts[pts.length - 1]]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
    return { road, pts, dist, h };
  });

  // Street junctions (graph degree ≥ 3): kerbs stop short of them so crossings stay open.
  const degree = new Map<string, { n: number; r: number; x: number; z: number; cls: RoadClass }>();
  for (const { road, pts, h } of pre) {
    if (road.tunnel || h > 3 || road.cls === 'path') continue;
    pts.forEach((p, i) => {
      const e = degree.get(key(p)) ?? { n: 0, r: 0, x: p[0], z: p[1], cls: road.cls };
      e.n += i === 0 || i === pts.length - 1 ? 1 : 2;
      e.r = Math.max(e.r, road.width / 2 + 2.5);
      if (ORDER.indexOf(road.cls) > ORDER.indexOf(e.cls)) e.cls = road.cls;
      degree.set(key(p), e);
    });
  }
  const junctionR = (p: XZ) => {
    const e = degree.get(key(p));
    return e && e.n >= 3 ? e.r : 0;
  };
  const sidewalks = new MeshBuilder().setColor(SIDEWALK);
  const ground = new MeshBuilder();
  const elevated = new MeshBuilder();
  const marks = new MeshBuilder().setColor('#faf8f1');
  const elevMarks = new MeshBuilder().setColor('#faf8f1');
  const pillars: [number, number, number, number][] = [];
  /** Cross beams on top of flyover pillars: x, z, top y, length, heading. */
  const caps: [number, number, number, number, number][] = [];
  const tunnelCover = new MeshBuilder().setColor('#1d2027');
  const lampSpots: number[][] = [];
  // DETAIL ROUND 2 counters/caps (deterministic path order; see docs/DETAIL-PLAN.md).
  let vergeSegs = 0;
  let drainCovers = 0;

  for (const { road, pts, dist, h } of pre) {
    if (road.tunnel) {
      const joined = (p: XZ) => (tunnelEnds.get(key(p)) ?? 0) > 1;
      const heights = profile(dist, TUNNEL_DEPTH, joined(pts[0]), joined(pts[pts.length - 1])).map((y) => -y);
      paths.push({ road, pts, heights, dist, length: dist[dist.length - 1] });
      buildTunnel(road, pts, heights, ground, elevated, tunnelCover);
      continue;
    }
    const elevatedWay = h > 3;
    const heights = elevatedWay
      ? profile(dist, h, (elevatedEnds.get(key(pts[0])) ?? 0) > 1, (elevatedEnds.get(key(pts[pts.length - 1])) ?? 0) > 1)
      : dist.map(() => 0);
    if (h > 0 && !elevatedWay) {
      // Small hump bridge.
      const L = dist[dist.length - 1];
      for (let i = 0; i < heights.length; i++) heights[i] = h * Math.sin((Math.PI * dist[i]) / L);
    }
    const length = dist[dist.length - 1];
    paths.push({ road, pts, heights, dist, length });

    const isElevated = heights.some((y) => y > 0.8);
    const lift = isElevated ? heights.map((y) => y + 0.02) : heights.map(() => 0);

    if (!isElevated && road.cls !== 'path' && road.cls !== 'service') {
      ribbon(sidewalks, pts, lift, road.width + 4);
      // Raised kerb stones on both edges (v0.0.5), cut back at junctions.
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const t0 = junctionR(a) / L, t1 = 1 - junctionR(b) / L;
        if (L < 0.5 || t1 - t0 < 0.5 / L) continue;
        const seg: XZ[] = [
          [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
          [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
        ];
        // aSeed carries distance along the road (offset by a marker) so the kerb
        // shader can paint alternating black/white stones with no extra triangles.
        const seeds = [KERB_SEED_MARK + dist[i] + t0 * L, KERB_SEED_MARK + dist[i] + t1 * L];
        for (const side of [-1, 1]) ribbon(elevated.setColor(KERB), seg, [KERB_H, KERB_H], 0.25, { offset: side * (road.width / 2 + 0.12), skirt: KERB_H, seeds });
      }
      // Open drainage channels just outside the kerb, on the sidewalk ribbon (0 extra draw
      // calls: they ride in the merged ground mesh, drawn after the sidewalks).
      for (const side of [-1, 1]) ribbon(ground.setColor(DRAIN), pts, lift.map((y) => y + 0.005), 0.45, { offset: side * (road.width / 2 + 0.62) });
      // DETAIL ROUND 2 — grass verges on paved residential/tertiary lanes
      // (Street View verified as a class: concrete curb/drain + grass verge;
      // which lanes carry them is parametric, hash-gated per road, flagged
      // in docs/DETAIL-PLAN.md). Rides in the sidewalks mesh outside the drain.
      const kind = roadSurfaceKind(road);
      if (!UNPAVED_KINDS.has(kind) && (road.cls === 'residential' || road.cls === 'tertiary') && hashString(road.id) % 100 < 55 && vergeSegs < MAX_VERGE_SEGS) {
        const vc = VERGE_COLORS[hashString(road.id) % VERGE_COLORS.length];
        for (const side of [-1, 1]) ribbon(sidewalks.setColor(tinted(vc, road.id)), pts, lift.map((y) => y + 0.004), 0.8, { offset: side * (road.width / 2 + 1.3) });
        sidewalks.setColor(SIDEWALK);
        vergeSegs += (pts.length - 1) * 2;
      }
      // DETAIL ROUND 2 — concrete drain-cover slabs over the open drain at
      // intervals on paved lanes (parametric, flagged; the drainage network
      // itself stays unverified — no topology is invented). Flat quads in
      // the ground mesh, hash-gated per sample, capped.
      if (!UNPAVED_KINDS.has(kind) && (road.cls === 'residential' || road.cls === 'tertiary' || road.cls === 'secondary') && drainCovers < MAX_DRAIN_COVERS) {
        sampleAlong(pts, 15, (x, z, dx, dz, _i, d) => {
          if (drainCovers >= MAX_DRAIN_COVERS) return;
          const hsh = hashString(`${road.id}#${Math.round(d)}`);
          if (hsh % 100 >= 40) return;
          const side = (hsh >> 8) % 2 ? 1 : -1;
          const off = side * (road.width / 2 + 0.62);
          const cx = x - dz * off, cz = z + dx * off;
          const hx = dx * 0.45, hz = dz * 0.45, nx = -dz * 0.275, nz = dx * 0.275;
          ground.setColor(tinted(COVER_COLOR, road.id));
          ground.quad(
            { x: cx - hx - nx, y: 0.012, z: cz - hz - nz },
            { x: cx - hx + nx, y: 0.012, z: cz - hz + nz },
            { x: cx + hx + nx, y: 0.012, z: cz + hz + nz },
            { x: cx + hx - nx, y: 0.012, z: cz + hz - nz },
          );
          drainCovers++;
        });
      }
    }
    if (isElevated) {
      ribbon(elevated.setColor(DECK), pts, lift.map((y) => y - 0.01), road.width + 1.2, { skirt: 1.3 });
      ribbon(elevated.setColor(ROAD_COLORS[road.cls]), pts, lift, road.width);
      // Concrete parapets along both edges make the deck read clearly against the street below (#25).
      for (const side of [-1, 1]) {
        ribbon(elevated.setColor(PARAPET), pts, lift.map((y) => y + 1.05), 0.4, { offset: side * (road.width / 2 + 0.4), skirt: 1.1 });
      }
      sampleAlong(pts, 28, (x, z, dx, dz, i, d) => {
        const y = interp(dist, heights, i, d);
        if (y > 3) {
          pillars.push([x, z, y - 2.3, Math.max(1.4, road.width * 0.18)]);
          caps.push([x, z, y - 1.3, road.width + 1.2, Math.atan2(dx, dz)]);
        }
      });
      if (!elevatedWay) {
        // COMPLETENESS ROUND — small hump bridges (tagged, h ≤ 3) got a
        // deck and parapets but floated: no supports under the span.
        // Abutment walls where the deck leaves the ground, plus a mid
        // pier on longer spans. Rides in the elevated mesh + the existing
        // pillars instancing (0 new draw calls).
        const tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
        const path = { pts, heights, dist };
        pointAt(path, length / 2, 0, tmpP, tmpD);
        const mid = { x: tmpP.x, y: 0, z: tmpP.z };
        const hw = road.width / 2 + 0.6;
        elevated.setColor(DECK);
        for (const f of [0.15, 0.85]) {
          pointAt(path, f * length, 0, tmpP, tmpD);
          const nx = -tmpD.z, nz = tmpD.x;
          const top = tmpP.y + 0.1;
          elevated.triOut(
            { x: tmpP.x - nx * hw, y: -0.2, z: tmpP.z - nz * hw },
            { x: tmpP.x + nx * hw, y: -0.2, z: tmpP.z + nz * hw },
            { x: tmpP.x + nx * hw, y: top, z: tmpP.z + nz * hw }, mid);
          elevated.triOut(
            { x: tmpP.x - nx * hw, y: -0.2, z: tmpP.z - nz * hw },
            { x: tmpP.x + nx * hw, y: top, z: tmpP.z + nz * hw },
            { x: tmpP.x - nx * hw, y: top, z: tmpP.z - nz * hw }, mid);
        }
        if (length > 28) {
          pointAt(path, length / 2, 0, tmpP, tmpD);
          pillars.push([tmpP.x, tmpP.z, Math.max(0.3, tmpP.y - 1.2), Math.max(1.2, road.width * 0.16)]);
        }
      }
    } else {
      // DETAIL ROUND 2 — dirt shoulders: unpaved lanes sit in a wider pale
      // dust apron (the worn track edge where wheels and feet spill off the
      // carriageway). Emitted first so the carriageway draws over it.
      const kind = roadSurfaceKind(road);
      if (UNPAVED_KINDS.has(kind) && !road.bridge) {
        ribbon(ground.setColor(tinted(SHOULDER_COLORS[kind]!, road.id)), pts, lift.map((y) => y - 0.01), road.width + 2.2);
      }
      // aLat across the carriageway lets the wear shader bleed dust in from the edges.
      ribbon(ground.setColor(tinted(roadColor(road), road.id)), pts, lift, road.width, { lat: true });
      if (road.bridge && h > 0) {
        // Small bridges over canals: low railings.
        for (const side of [-1, 1]) {
          ribbon(elevated.setColor(PARAPET), pts, heights.map((y) => y + 0.9), 0.3, { offset: side * (road.width / 2 + 0.3), skirt: 0.9 });
        }
      }
    }

    if (road.lanes >= 2 && road.cls !== 'path' && road.cls !== 'service') {
      const mm = isElevated ? elevMarks : marks;
      // DETAIL ROUND 2 — worn markings: per-road paint tint jitter so no two
      // stretches of line are equally fresh (zero extra triangles).
      mm.setColor(tinted('#faf8f1', road.id));
      // Solid edge lines on through roads, just inside the kerb.
      if (road.cls !== 'residential') {
        const edgeY = lift.map((y) => y + 0.04);
        for (const side of [-1, 1]) ribbon(mm, pts, edgeY, 0.12, { offset: side * (road.width / 2 - 0.35) });
      }
      const dash = road.cls === 'residential' ? 2 : 3;
      // Realism Round 4: roads the data says carry 4+ lanes get dashed lane
      // dividers at ±¼ width as well as the centre line (lanes come from the
      // OSM `lanes` tag where mapped, else the class default — the divider
      // read matches the real multi-lane carriageways, e.g. NH01).
      const dividerOffsets = road.lanes >= 4 ? [0, -road.width / 4, road.width / 4] : [0];
      sampleAlong(pts, dash * 2.5, (x, z, dx, dz, i, d) => {
        const y = (isElevated ? interp(dist, heights, i, d) : 0) + 0.04;
        const hx = dx * dash * 0.5;
        const hz = dz * dash * 0.5;
        const nx = -dz * 0.09;
        const nz = dx * 0.09;
        for (const off of dividerOffsets) {
          const ox = -dz * off;
          const oz = dx * off;
          mm.quad(
            { x: x + ox - hx - nx, y, z: z + oz - hz - nz },
            { x: x + ox - hx + nx, y, z: z + oz - hz + nz },
            { x: x + ox + hx + nx, y, z: z + oz + hz + nz },
            { x: x + ox + hx - nx, y, z: z + oz + hz - nz },
          );
        }
      });
    }

    if (road.cls === 'residential' && !isElevated) {
      // Alleys and small streets: one lamp every ~30 m, alternating sides (#25).
      let k = 0;
      sampleAlong(pts, 30, (x, z, dx, dz) => {
        const side = k++ % 2 ? 1 : -1;
        const off = side * (road.width / 2 + 0.4);
        lampSpots.push([x - dz * off, 0, z + dx * off, dx * side, dz * side]);
      });
    }
    if (['motorway', 'primary', 'secondary', 'tertiary'].includes(road.cls)) {
      sampleAlong(pts, 32, (x, z, dx, dz, i, d) => {
        const y = isElevated ? interp(dist, heights, i, d) : 0;
        for (const side of [-1, 1]) {
          const off = side * (road.width / 2 + (isElevated ? 0.3 : 1.2));
          lampSpots.push([x - dz * off, y, z + dx * off, dx * side, dz * side]);
        }
      });
    }
  }

  // DETAIL ROUND 2 — paved junction aprons: a flat disc of the higher-class
  // road's asphalt at every data-derived junction (shared vertices + geometric
  // crossings), filling the corner gaps where ribbons meet. Rides in the
  // ground mesh after the carriageways (buffer order = on top), capped.
  for (const ap of collectJunctions(paths).slice(0, MAX_JUNCTION_APRONS)) {
    ground.setColor(ROAD_COLORS[ap.cls]);
    const SEG = 10;
    const c = { x: ap.x, y: 0.002, z: ap.z };
    for (let s = 0; s < SEG; s++) {
      const a0 = (s / SEG) * Math.PI * 2, a1 = ((s + 1) / SEG) * Math.PI * 2;
      ground.triUp(c, { x: ap.x + Math.cos(a0) * ap.r, y: 0.002, z: ap.z + Math.sin(a0) * ap.r }, { x: ap.x + Math.cos(a1) * ap.r, y: 0.002, z: ap.z + Math.sin(a1) * ap.r });
    }
  }

  // DETAIL ROUND 2 — culvert slabs where ground roads cross narrow data
  // waterways (ditches/streams/drains): a concrete slab across the
  // carriageway along the waterway line, flanked by low headwall beams.
  // Data-gated (see culvertCrossings); rides in the elevated mesh, capped.
  for (const cv of culvertCrossings(paths, waterways, proj)) {
    const half = cv.roadWidth / 2 + 0.7;
    const hw = cv.waterWidth / 2 + 0.25;
    const nx = -cv.dz, nz = cv.dx;
    const corner = (along: number, across: number) => ({ x: cv.x + cv.dx * along + nx * across, y: 0.015, z: cv.z + cv.dz * along + nz * across });
    elevated.setColor(CULVERT_COLOR);
    elevated.triUp(corner(-half, -hw), corner(-half, hw), corner(half, hw));
    elevated.triUp(corner(-half, -hw), corner(half, hw), corner(half, -hw));
    const segPts: XZ[] = [[cv.x - cv.dx * half, cv.z - cv.dz * half], [cv.x + cv.dx * half, cv.z + cv.dz * half]];
    for (const side of [-1, 1]) ribbon(elevated.setColor(PARAPET), segPts, [0.32, 0.32], 0.35, { offset: side * (hw + 0.18), skirt: 0.32 });
  }

  // COMPLETENESS ROUND — flat decks at untagged wide-water crossings
  // (see bridgeCrossings): a deck slab just under the carriageway ribbon,
  // parapets on both edges and abutment faces at the banks, so a road
  // crossing a river/canal in the data reads as a bridge instead of a
  // ribbon painted over water. Rides in the elevated mesh, capped.
  for (const bc of bridgeCrossings(paths, waterways, waterRings, proj)) {
    const half = bc.span / 2 + 1.5;
    const segPts: XZ[] = [[bc.x - bc.dx * half, bc.z - bc.dz * half], [bc.x + bc.dx * half, bc.z + bc.dz * half]];
    ribbon(elevated.setColor(DECK), segPts, [-0.02, -0.02], bc.roadWidth + 1.2, { skirt: 0.5 });
    for (const side of [-1, 1]) ribbon(elevated.setColor(PARAPET), segPts, [0.95, 0.95], 0.35, { offset: side * (bc.roadWidth / 2 + 0.35), skirt: 0.95 });
    const nx = -bc.dz, nz = bc.dx, hw = bc.roadWidth / 2 + 0.6;
    const mid = { x: bc.x, y: 0, z: bc.z };
    elevated.setColor(DECK);
    for (const s of [-1, 1]) {
      const cx = bc.x + bc.dx * half * s, cz = bc.z + bc.dz * half * s;
      elevated.triOut(
        { x: cx - nx * hw, y: -0.3, z: cz - nz * hw },
        { x: cx + nx * hw, y: -0.3, z: cz + nz * hw },
        { x: cx + nx * hw, y: 0.02, z: cz + nz * hw }, mid);
      elevated.triOut(
        { x: cx - nx * hw, y: -0.3, z: cz - nz * hw },
        { x: cx + nx * hw, y: 0.02, z: cz + nz * hw },
        { x: cx - nx * hw, y: 0.02, z: cz - nz * hw }, mid);
    }
  }

  // Zebra crossings on each arm of a junction (degree ≥ 3), set back just outside the
  // junction box so they sit where pedestrians cross, clear of the kerb cut-backs.
  for (const { road, pts, heights } of paths) {
    if (road.tunnel || road.cls === 'path' || road.cls === 'service' || road.cls === 'motorway') continue;
    if (road.width < 5 || heights.some((y) => y > 0.8)) continue;
    const arms: { at: XZ; next: XZ }[] = [
      { at: pts[0], next: pts[1] },
      { at: pts[pts.length - 1], next: pts[pts.length - 2] },
    ];
    for (const { at, next } of arms) {
      const jr = junctionR(at);
      if (!jr) continue;
      const dx = next[0] - at[0], dz = next[1] - at[1];
      const len = Math.hypot(dx, dz);
      if (len < jr + 3.4) continue;
      const ux = dx / len, uz = dz / len;
      const nx = -uz, nz = ux;
      const cx = at[0] + ux * (jr + 1.6), cz = at[1] + uz * (jr + 1.6);
      const halfLen = 1.3; // stripe length along the road
      const halfW = road.width / 2 - 0.4;
      for (let s = -halfW + 0.3; s + 0.3 <= halfW; s += 1.1) {
        const px = cx + nx * s, pz = cz + nz * s;
        marks.quad(
          { x: px - ux * halfLen - nx * 0.3, y: 0.045, z: pz - uz * halfLen - nz * 0.3 },
          { x: px - ux * halfLen + nx * 0.3, y: 0.045, z: pz - uz * halfLen + nz * 0.3 },
          { x: px + ux * halfLen + nx * 0.3, y: 0.045, z: pz + uz * halfLen + nz * 0.3 },
          { x: px + ux * halfLen - nx * 0.3, y: 0.045, z: pz + uz * halfLen - nz * 0.3 },
        );
      }
    }
  }

  const flat = (mb: MeshBuilder, order: number, name: string, glow = 0) => {
    if (mb.empty) return;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
    mat.userData.streetGlow = glow;
    // Road wear shader (re-applied after the worker boundary via this flag).
    // Sidewalks share it: the shader's slab branch keys on their colour.
    if (name === 'roads' || name === 'sidewalks') { mat.userData.roadWear = 1; patchRoadWear(mat, bazaarCentre, busParkCentre, hospitalCentre, templeCentre, campusCentre, marketLanesZone, busStationZone, municipalZone, districtAdminZone); if (name === 'sidewalks') { mat.userData.grassBreakup = 1; patchGrassBreakup(mat); } patchTextureDetail(mat, name === 'roads' ? 'asphalt' : 'plaster'); } // ROUND 89
    // Realism Round 11: worn paint on the markings mesh (see patchMarkingWear).
    if (name === 'markings') patchMarkingWear(mat);
    const m = new THREE.Mesh(mb.build(false, false, name === 'roads' || name === 'sidewalks'), mat);
    m.renderOrder = order;
    m.receiveShadow = true;
    m.name = name;
    group.add(m);
  };
  flat(sidewalks, -7, 'sidewalks', 0.3);
  flat(ground, -6, 'roads', 0.45);
  flat(marks, -5, 'markings');

  const rail = buildRails(rails, proj, elevated, pillars);
  if (rail.ballast) group.add(rail.ballast);

  if (!elevated.empty) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.userData.streetGlow = 0.35;
    mat.userData.kerbStripes = 1;
    patchKerbStripes(mat);
    const m = new THREE.Mesh(elevated.build(true), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = 'elevated';
    group.add(m);
  }
  if (!elevMarks.empty) {
    // Realism Round 11: elevated markings wear like the ground ones.
    const elevMarksMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    patchMarkingWear(elevMarksMat);
    const m = new THREE.Mesh(
      elevMarks.build(),
      elevMarksMat,
    );
    group.add(m);
  }
  if (!tunnelCover.empty) {
    // Covered tunnel sections: a dark band on the surface marks where the road runs underground.
    const m = new THREE.Mesh(tunnelCover.build(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }));
    m.renderOrder = -4;
    m.name = 'tunnelCover';
    group.add(m);
  }
  if (caps.length || pillars.length) {
    // Stage 8 bench reclaim: pillars + caps were two InstancedMeshes
    // (2 draw calls) of plain boxes. One unit-box InstancedMesh with
    // per-instance matrix + colour renders the identical boxes (same
    // triangles, same two tones) in a single draw call. Instance
    // colour survives the worker serialize boundary (serialize.ts)
    // and the real-mode concrete replacement (name stays 'pillars').
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), pillars.length + caps.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pillarTone = new THREE.Color('#a39d93');
    const capTone = new THREE.Color('#9b958b');
    pillars.forEach(([x, z, h, w], i) => {
      inst.setMatrixAt(i, m.makeScale(w, h, w).setPosition(x, h / 2, z));
      inst.setColorAt(i, pillarTone);
    });
    caps.forEach(([x, z, y, len, a], j) => {
      const i = pillars.length + j;
      inst.setMatrixAt(i, m.compose(new THREE.Vector3(x, y - 0.5, z), q.setFromAxisAngle(up, a + Math.PI / 2), new THREE.Vector3(len, 1, 1.6)));
      inst.setColorAt(i, capTone);
    });
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'pillars';
    group.add(inst);
  }

  return { group, paths, railPaths: rail.paths, lampSpots };
}

function buildRails(
  rails: Rail[],
  proj: LocalProjection,
  elevated: MeshBuilder,
  pillars: [number, number, number, number][],
): { paths: RailPath[]; ballast?: THREE.Mesh } {
  const out: RailPath[] = [];
  const ballast = new MeshBuilder();
  for (const rail of rails) {
    if (rail.tunnel || rail.line.length < 2) continue;
    const pts = rail.line.map((p) => proj.project(p));
    const dist = cumulative(pts);
    const L = dist[dist.length - 1];
    const up = rail.bridge || rail.layer > 0;
    const h = up ? 9 * Math.max(1, rail.layer > 0 ? Math.min(rail.layer, 2) * 0.75 : 1) : 0;
    const heights = up && L > 120 ? dist.map(() => h) : dist.map(() => (up ? Math.min(h, 2) : 0));
    out.push({ rail, pts, heights, dist, length: L });

    const tram = rail.kind === 'tram';
    if (heights[0] > 3) {
      ribbon(elevated.setColor('#b7b1a6'), pts, heights, 9, { skirt: 1.6 });
      // Parapets.
      for (const side of [-1, 1]) {
        ribbon(elevated.setColor('#c9c3b8'), pts, heights.map((y) => y + 0.9), 0.35, { offset: side * 4.3, skirt: 0.9 });
      }
      sampleAlong(pts, 30, (x, z) => pillars.push([x, z, h - 1.6, 2.2]));
    } else if (!tram) {
      ribbon(ballast.setColor('#9c948a'), pts, heights.map((y) => y + 0.03), 4.2);
    }
    const target = heights[0] > 3 ? elevated : ballast;
    for (const side of [-1, 1]) {
      for (const gauge of heights[0] > 3 ? [-1.9, 1.9] : [0]) {
        ribbon(target.setColor('#5d5a57'), pts, heights.map((y) => y + 0.12), 0.18, { offset: gauge + side * 0.72 });
      }
    }
  }
  if (ballast.empty) return { paths: out };
  // Ground-level tracks are drawn as a flat layer like roads.
  const m = new THREE.Mesh(ballast.build(), new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }));
  m.renderOrder = -6;
  m.receiveShadow = true;
  m.name = 'rails';
  return { paths: out, ballast: m };
}

/** Inserts vertices so that no segment is longer than `step` metres. */
export function densify(pts: XZ[], step: number): XZ[] {
  const out: XZ[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/**
 * Underpass (hầm chui): open-cut ramps are drawn with their road surface going down between
 * retaining walls; where the tunnel is covered, only a dark band on the surface shows its course,
 * and a portal face closes each ramp.
 */
function buildTunnel(road: Road, pts: XZ[], heights: number[], ground: MeshBuilder, walls: MeshBuilder, cover: MeshBuilder) {
  const runs: { open: boolean; from: number; to: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const open = heights[i] > TUNNEL_COVERED;
    const last = runs[runs.length - 1];
    if (last && last.open === open) last.to = i;
    else runs.push({ open, from: Math.max(0, i - 1), to: i });
  }
  for (const run of runs) {
    const p = pts.slice(run.from, run.to + 1);
    const h = heights.slice(run.from, run.to + 1);
    if (p.length < 2) continue;
    if (run.open) {
      ribbon(ground.setColor(ROAD_COLORS[road.cls]), p, h, road.width);
      for (const side of [-1, 1]) {
        // Dark cut walls going down to the road, a light coping on top.
        ribbon(walls.setColor('#6f6c66'), p, p.map(() => 0.65), 0.45, { offset: side * (road.width / 2 + 0.25), skirt: TUNNEL_DEPTH + 0.65 });
        ribbon(walls.setColor(PARAPET), p, p.map(() => 0.72), 0.55, { offset: side * (road.width / 2 + 0.25) });
      }
    } else {
      ribbon(cover, p, p.map(() => 0.06), road.width + 0.8);
    }
  }
  // Portal faces where an open ramp meets the covered section.
  for (let k = 1; k < runs.length; k++) {
    const i = runs[k].from;
    const j = Math.min(i + 1, pts.length - 1);
    const [x, z] = pts[i];
    const dx = pts[j][0] - x, dz = pts[j][1] - z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * (road.width / 2 + 0.5), nz = dx / len * (road.width / 2 + 0.5);
    const y0 = heights[i];
    const face = (yb: number, yt: number) => walls.quad({ x: x - nx, y: yb, z: z - nz }, { x: x + nx, y: yb, z: z + nz }, { x: x + nx, y: yt, z: z + nz }, { x: x - nx, y: yt, z: z - nz });
    walls.setColor('#16181d');
    face(y0, -0.6);
    walls.setColor(PARAPET);
    face(-0.6, 0.8);
  }
}

export function interp(dist: number[], values: number[], i: number, d: number): number {
  const a = dist[i];
  const b = dist[i + 1] ?? a;
  const t = b > a ? (d - a) / (b - a) : 0;
  return values[i] + ((values[i + 1] ?? values[i]) - values[i]) * Math.min(1, Math.max(0, t));
}

/** Position on a path at distance d (with optional lateral offset to the right). */
export function pointAt(path: { pts: XZ[]; heights: number[]; dist: number[] }, d: number, offset: number, out: THREE.Vector3, dir: THREE.Vector3) {
  const { pts, dist, heights } = path;
  let lo = 0;
  let hi = dist.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const seg = dist[hi] - dist[lo] || 1;
  const t = Math.min(1, Math.max(0, (d - dist[lo]) / seg));
  const dx = (b[0] - a[0]) / seg;
  const dz = (b[1] - a[1]) / seg;
  const y = heights[lo] + (heights[hi] - heights[lo]) * t;
  out.set(a[0] + (b[0] - a[0]) * t - dz * offset, y, a[1] + (b[1] - a[1]) * t + dx * offset);
  dir.set(dx, (heights[hi] - heights[lo]) / seg, dz).normalize();
}
