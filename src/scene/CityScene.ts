import { labelPolicy, labelAllowed } from './labelVisibility';
import { MOTION, smootherstep, stableDt } from './motion';
import { ParkCollisionRegistry } from './parkCollisionRegistry';
import { collectPropColliders } from './propColliders';
import { disposeSubtree } from './disposal';
import { softParticleTexture } from './particleTexture';
import * as THREE from 'three';
import { LocationPin } from './locationPin';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BBox, Building, CityData, ProgressFn } from '../data/types';
import { isLandmark, type BuildingUniforms } from './buildings';
import { bboxSizeMeters, LocalProjection, metersPerDegLat, metersPerDegLon } from '../geo/projection';
import { cityWorker } from '../worker/client';
import { buildCity } from './buildCity';
import { applyFwuTextures, FwuGateController, FWU_GATE_REAL } from './fwu';
import { buildCentralPark, centralParkColliders, centralParkGateBands, updateParkGates } from './park';
import { PeopleManager } from './people';
import { RoadGroundSampler } from './groundContact';
import { buildTerrainBackdrop } from './terrainBackdrop';
import type { TerrainGrid } from '../data/terrain';
import { AmbientHelicopter } from './helicopter';
import { ParkBirds, parkBirdCentre } from './birds';
import { ParkDogs } from './dogs'; // ROUND 145 stray dogs
import { DeerHerd, habitatAnchor } from './shuklaphantaWildlife'; // ROUND 152 SIMULATED deer/wetland birds
import { parkMistAmount } from './parkEcosystem'; // ROUND 153 park ecosystem
import { habitatAtPoint, habitatOfArea, insideProtected, type HabitatClass } from '../data/habitat'; // R153
import { habitatInfoText, parkInfoText } from '../data/wildlife'; // R153 interactive labels
import { loadCharacters } from './humanModel';
import { loadRideTukTuk } from './rideVehicles';
import { loadHeroCar } from './heroCar';
import { addParkPhotoScans } from './parkPhotoScans';
import { spawnCameo, type Cameo } from './cameoCharacter';
import { bakeMono, type ColorMode, colorModeUniforms, monoSky, patchObject, visualUniforms } from './colorMode';
import type { RailPath, RoadPath } from './roads';
import { Realism, realUniforms } from './realistic';
import { DynamicReflections } from './dynamicReflections';
import { clearSharedTileMaterials, deserializeObjectsSliced, releaseTileMaterial, type ObjectDesc } from './serialize';
import { CrowdCloseUpPool } from './crowdCloseUp';
import { createLampPools, litShare } from './nightLights';
import { buildGroundAOField, groundAOTexture, type GroundAOUniforms, buildWaterDampField, waterDampTexture, type WaterDampUniforms, GROUND_AO_SUN, sunShadeOffset } from './groundAO';
import type { AmbientAudio } from './ambientAudio';
import { bazaarProximityFor } from './ambientAudio'; // ROUND 146
import type { WorldAudio } from './worldAudio';
import { spatialPan } from './worldAudio'; // R98 pass-by pan
import { WeatherSystem, cloudDrift, lampFlickerFactor, type WeatherState } from './weather';
import { GroundMist, mistDensityFor } from './atmosphere';
import { makeGodRaysPass, sunScreenPosition, godRayIntensityFor } from './godRays';
import { makeHeatHazePass, heatHazeIntensityFor, heatHazeHorizonUv } from './heatHaze';
import { makeMotionBlurPass, motionBlurParams } from './motionBlur';
import { presetFor, adaptDecision, ADAPT_INITIAL, prewarmDecision, PREWARM_INITIAL, type AdaptState, type PrewarmState, type QualityPreset } from './qualityPresets'; // ROUND 114 hysteresis, R143 prewarm
import { exposureFor, adaptExposure, sunGlareFor, shadowRadiusFor, gradeFor, grainFor, GRADE_FRAGMENT, bloomFor, shadowBiasFor, fogRangeFor, sunDiscAmount, starAmount, backingCapFor } from './lightingGrade';
import { skyGradient, cloudLobes, cloudTint, RAIN_VERTEX, RAIN_FRAGMENT, MOON_DISC_GLSL } from './natureRealism';
import { rainbowAmount, heatHazeAmount, mistAmount, fireflyAmount, milkyWayAmount, RAINBOW_GLSL, HEAT_HAZE_GLSL, MILKY_WAY_GLSL } from './envSystems'; // ROUND 114/140
import { setTextureQuality, pomUniforms } from './texturePipeline';
import { lighting, sunState, type SunState } from './sun';
import { Traffic, heatResponseFor, warmTrafficGeometry } from './traffic'; // ROUND 135 + fighter-p2
import { trafficZones, type TrafficZones } from './trafficZones';
import { LeafCardLod } from './leafCards';
import { classifyLifePlace, type LifePlace } from './cityLife';
import { ACTIVE_REGION } from '../config';
import { Explore } from './explore';
import { prepareSpatialGraphics, fogCullDistance, freezeStaticTransforms, STREAMING_SLICE_MS, type SpatialGraphics, type CullView } from './spatialGraphics';

export interface BuildStats {
  buildings: number;
  trees: number;
  vehicles: number;
  seconds: number;
  areaKm2: number;
}

/** Phones and small tablets get lighter defaults (#23). */
export const MOBILE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** item 11: honour the OS "reduce motion" setting — motion blur stays off. */
export const REDUCED_MOTION = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Render-quality setting (Quality Round 2). Controls the pixel-ratio policy:
 * - auto:  dynamic scaling may drop to 1.0 (the old behaviour).
 * - high:  dynamic scaling stops at 1.5, recovers sooner (default).
 * - ultra: pinned at full device resolution (capped at 2×), never scales down.
 */
export type QualityMode = QualityPreset;

/** Lowest pixel ratio dynamic scaling may reach for a quality mode. */
export function qualityFloor(quality: QualityMode, maxPixelRatio: number): number {
  if (quality === 'ultra') return maxPixelRatio;
  return Math.min(presetFor(quality).pixelFloor, maxPixelRatio);
}

/**
 * One dynamic-resolution step (pure, unit-tested): given the current pixel
 * ratio and measured FPS, return the next ratio. Drops fast when struggling,
 * recovers gently; 'ultra' never drops.
 */
export function adaptPixelRatio(current: number, fps: number, quality: QualityMode, maxPixelRatio: number): number {
  const floor = qualityFloor(quality, maxPixelRatio);
  if (quality === 'ultra') return maxPixelRatio;
  // R111: hostile fps/current never resizes the canvas; steps
  // quantise to 0.05 so weak devices settle instead of
  // thrash-resizing every probe (resize = visible hitch).
  if (!Number.isFinite(current) || !Number.isFinite(fps)) return current;
  const q = (v: number) => Math.round(v / 0.05) * 0.05;
  if (fps < 25 && current > floor) return Math.max(floor, q(current - 0.35));
  if (fps < 40 && current > floor) return Math.max(floor, q(current - 0.15));
  if (fps > 55 && current < maxPixelRatio) return Math.min(maxPixelRatio, q(current + 0.1));
  return current;
}

// Race rAF against a timer: a hidden/background tab pauses rAF, which used
// to stall world loading forever at "Preparing nearby graphics".
const nextFrame = () => new Promise<void>((r) => {
  let done = false;
  const finish = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(finish);
  setTimeout(finish, 50);
});

/**
 * Realism Completion (item 1 — shadows closer to true cast shadows):
 * shadow-camera half-extent for the current view. Map mode keeps the
 * whole-city box (ext×0.65, as built); near modes (walk/ride/fly)
 * tighten to a 280 m box centred on the focus, so the same 4096²
 * shadow map resolves ~3× finer texels where the user actually is —
 * building shadows gain real edges instead of texel mush. Pure.
 */
export function shadowExtentFor(ext: number, nearMode: boolean): number {
  // Realism Completion + REALISM ROADMAP item 6: near modes use a tighter box
  // (was 280 m) so the same 4096² map resolves the street-level foreground far
  // more finely — crisper contact shadows where the player walks. Texel
  // snapping (snapShadowCentre) lets this box recentre continuously without
  // the edge-crawl/shimmer a moving shadow frustum would otherwise show.
  return nearMode ? Math.min(ext * 0.65, 200) : ext * 0.65;
}

/**
 * REALISM ROADMAP item 6 — texel snapping. A shadow frustum that follows the
 * camera crawls at its edges unless its centre is quantised to whole shadow-map
 * texels in the light's own plane. Given the focus `centre`, the light basis
 * (`right`, `up`, both unit and perpendicular to the light direction), the box
 * half-extent and the map size, this rounds the centre to the nearest texel and
 * returns the snapped point. Pure and unit-tested; `out` is written and
 * returned. When right/up are degenerate it returns `centre` unchanged.
 */
export function snapShadowCentre(
  centre: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3,
  extent: number, mapSize: number, out: THREE.Vector3,
): THREE.Vector3 {
  const texel = (2 * extent) / mapSize;
  if (!(texel > 0) || right.lengthSq() < 1e-9 || up.lengthSq() < 1e-9) {
    return out.copy(centre);
  }
  // Project the centre onto the light plane, round each axis to a texel, rebuild.
  const u = centre.dot(right);
  const v = centre.dot(up);
  const du = Math.round(u / texel) * texel - u;
  const dv = Math.round(v / texel) * texel - v;
  return out.copy(centre).addScaledVector(right, du).addScaledVector(up, dv);
}

/**
 * Realism Completion (item 7 — LOD pop-in smoothing): detail-tier
 * thresholds with hysteresis. The near tier shows below 820 m and
 * hides above 880 m; the small tier shows below 570 m and hides
 * above 630 m; between the pair the previous state holds, so
 * hovering at a boundary no longer flickers whole detail sets.
 * Non-map modes always show the near tier (camera at the player).
 * Pure.
 */
export function detailTierFor(focusDist: number, nearMode: boolean, prevNear: boolean, prevSmall: boolean): { near: boolean; small: boolean } {
  const near = nearMode ? true : focusDist < 820 ? true : focusDist > 880 ? false : prevNear;
  const small = focusDist < 570 ? true : focusDist > 630 ? false : prevSmall;
  return { near, small };
}

/** Smallest street dressing: hidden beyond ~200 m even when the rest of the detail shows. */
const SMALL_DETAILS = new Set([
  'detail-flowers',
  'detail-park-flowers',
  'detail-landmark-flowers',
  'detail-ac-units',
  'detail-dishes',
  'detail-rocks',
  'detail-grass-patches',
  'detail-clotheslines',
  'detail-temple-bells',
  'detail-hand-pumps',
  'detail-milestones',
  'detail-manholes',
  'detail-ev-chargers',
  'detail-dustbins',
  'detail-park-dustbins',
  'detail-speed-breakers',
  // MAH-004: forecourt cars/motorcycles hide past 200 m like the
  // other small street objects; the compound/blocks/city-hall
  // meshes are landmarks and stay visible.
  'detail-municipal-cars',
  'detail-municipal-motorcycles',
  // MAH-005: same for the District Admin forecourt vehicles; the
  // compound/blocks/atrium/CDO/traffic meshes are landmarks.
  'detail-district-admin-cars',
  'detail-district-admin-motorcycles',
  // Round 3 vegetation/ground smalls: plot soil slabs, plot shrubs,
  // gate pots and lane-edge tufts hide past ~200 m like the other
  // small street dressing.
  'detail-plot-soil',
  'detail-plot-shrubs',
  'detail-plot-pots',
  'detail-lane-tufts',
  // Round 5 furniture smalls: pole telecom boxes and house meter boxes
  // hide past ~200 m like the other small street dressing.
  'detail-telecom-boxes',
  'detail-meter-boxes',
  // Overhaul Phase 1 micro-scatter (small stones, leaf litter, grass
  // tufts): street-level dressing, hidden past ~200 m like the rest.
  'detail-micro-stones',
  'detail-micro-litter',
  'detail-micro-tufts',
]);

interface WorldSceneChunk {
  id: string;
  data: CityData;
  group: THREE.Group;
  graphics: SpatialGraphics;
  paths: RoadPath[];
  uniforms: BuildingUniforms[];
  details: THREE.Object3D[];
  buildingIds: string[];
  buildingById: Map<string, Building>;
  pickMeshes: THREE.Object3D[];
  /**
   * Progressive hydration (memory): the tile's heavy detail props, kept as
   * cheap CPU serialized descriptors (no GPU upload, no Three objects) until the
   * player comes near. null for the worker-less fallback build, where detail is
   * built eagerly and never dehydrated. See {@link CityScene.updateDetailHydration}.
   */
  detailDescs: ObjectDesc[] | null;
  /** Live detail subtree, populated while hydrated; empty while a skeleton. */
  detailGroup: THREE.Group;
  /** True while the detail is live (uploaded + in the scene). */
  detailHydrated: boolean;
  /** Guards against overlapping async (de)hydration on one chunk. */
  detailBusy?: boolean;
}

interface ScenePlaceLabel {
  el: HTMLElement;
  pos: THREE.Vector3;
  owner: string;
  kind: 'poi' | 'road' | 'destination';
  name: string;
  building?: Building;
  /** PERF PLAN P1: last display state written to the DOM (undefined = never written). */
  shown?: boolean;
  /** Last transform written to the DOM. */
  transform?: string;
}

export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: MapControls;
  readonly exploration: Explore;
  roadPaths: RoadPath[] = [];
  /** Stage 5 (round 67): NPC foot-height sampler over road data. */
  private roadGround: RoadGroundSampler | null = null;
  private parkGateWatch: { group: THREE.Group; sig: string }[] = [];
  private people: PeopleManager | null = null;
  private prevPlayerPos: { x: number; z: number } | null = null;
  private cameo: Cameo | null = null;
  private parkCollisions=new ParkCollisionRegistry<THREE.Object3D>();
  private spatialGraphics: SpatialGraphics | null = null;
  graphicsStats = { visible: 0, total: 0 };
  private buildingPickMeshes: THREE.Object3D[] = [];
  private worldChunks = new Map<string, WorldSceneChunk>();
  private worldJobs = new Map<string, symbol>();
  private worldGeneration = 0;
  private worldPickOwners = new WeakMap<THREE.Object3D, WorldSceneChunk>();
  private lastWorldFocus = new THREE.Vector3();
  /** item 6: scratch vectors for the texel-snapped shadow recentre (no per-frame alloc). */
  private shadowTmp = { centre: new THREE.Vector3(), L: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), snapped: new THREE.Vector3(), up0: new THREE.Vector3(0, 1, 0) };
  /** Realism Completion: applied shadow-camera half-extent + detail-tier hysteresis state. */
  private shadowExtentState = 0;
  private detailNearState = false;
  private detailSmallState = false;
  private localHour = 12;
  /** OVERHAUL PHASE 6: real named places for respawn/repair/
   *  errands/props, refreshed on each world build. */
  private lifePlaces: LifePlace[] = [];
  /** ROUND 82: throttled police-chase reaction poll counter. */
  private frameCount = 0;
  private repairPlaces: { name: string; x: number; z: number }[] = [];
  get hour(): number { return this.localHour; }
  /** Phase 6 save bridge: snapshot with hour + greeting memory. */
  snapshotSave() {
    const greetings = [
      ...(this.people?.greetingsSnapshot() ?? []),
      ...(this.traffic?.greetingsSnapshot() ?? []),
    ];
    const save = this.exploration.snapshotSave(this.localHour, greetings);
    save.game = this.gameSaveProvider?.() ?? null;
    return save;
  }
  applySave(save: Parameters<Explore['applySave']>[0]): void {
    this.exploration.applySave(save);
    const castCount = this.people?.greetingsSnapshot().length ?? 0;
    this.people?.restoreGreetings(save.greetings.slice(0, castCount));
    this.traffic?.restoreGreetings(save.greetings.slice(castCount));
  }
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  /** ROUND 92 final grade pass (desaturation/contrast/lift/vignette). */
  private gradePass: ShaderPass;
  /** REALISM item 10: god-ray (sun shaft) pass; disabled unless the sun is up. */
  private godRays: ShaderPass;
  /** REALISM item 9: heat-haze pass; disabled unless it is a clear hot midday. */
  private heatHaze: ShaderPass;
  /** REALISM item 11: camera-velocity motion-blur pass; off when near-still. */
  private motionBlur: ShaderPass;
  private prevCamDir = new THREE.Vector3(0, 0, -1);
  private prevCamPos = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private camUp = new THREE.Vector3();
  private camDirTmp = new THREE.Vector3();
  /** First motion-blur frame only records camera state (no spurious startup blur). */
  private motionPrimed = false;
  /** Ambient occlusion, only in the realistic view (#19). */
  private gtao: GTAOPass;
  private realism: Realism;
  /** REALISM ROADMAP item 3: live cube-map reflections (lazy; near real-mode only). */
  private reflections: DynamicReflections | null = null;
  /** Gradient sky dome for the stylised modes (the realistic view has its own scattering sky). */
  private skyDome: THREE.Mesh;
  private skyDomeMat: THREE.ShaderMaterial;
  private hemiBase = 1.2;
  private sunDir = new THREE.Vector3(0, 1, 0);
  /** Realism Round 5: computed moon direction + illuminated fraction (sun.ts). */
  private moonDir = new THREE.Vector3(0, -1, 0);
  private moonIllum = 0;
  private night = 0;
  private wet = 0;
  private lightDirty = false;
  private lastLightUpdate = 0;
  /** Visibility-driven shadow refreshes are coalesced (≤1 per 150 ms) so camera
   * movement through streamed cells doesn't re-render the shadow map every frame. */
  private shadowPending = false;
  /** PERF PLAN P1: combined spatial shadow-caster signature of the last frame. */
  private lastShadowSig = 0;
  /** PERF PLAN P1: reused per-frame cull inputs for SpatialGraphics.update. */
  private cullView: CullView = { shadowBox: new THREE.Box3() };
  private lastShadowFlush = 0;
  // Realism Round 4: the pre-build light state used the legacy Vietnam
  // coordinates — the first frame's sun was for Ho Chi Minh City, not
  // Mahendranagar. Use the active region's real location; setTime already
  // computes from the projection centre once data loads.
  private light = lighting(sunState(new Date(), ACTIVE_REGION.defaultLocation.lat, ACTIVE_REGION.defaultLocation.lon), 0);
  private sun = new THREE.DirectionalLight('#ffffff', 2.5);
  private hemi = new THREE.HemisphereLight('#bcd8ff', '#d8c9a8', 1.2);
  private city = new THREE.Group();
  private traffic: Traffic | null = null;
  /** CROWD CLOSE-UP: rigged bodies for the nearest crowd walkers. */
  private crowdCloseUp: CrowdCloseUpPool | null = null;
  /** TREE SILHOUETTES: leaf cards on the nearest trees of every tile. */
  private readonly leafCards = new LeafCardLod();
  /** Animation Round 1: the ambient helicopter circuit (user-requested experience feature). */
  private helicopter: AmbientHelicopter | null = null;
  /** Peak Detailing Round: ambient birds circling the park (user-requested experience feature). */
  private birds: ParkBirds | null = null;
  /** ROUND 145: stray dogs resting/wandering in the same real park. */
  private dogs: ParkDogs | null = null;
  /** ROUND 152: SIMULATED swamp-deer herd, only on mapped phanta inside OSM protected boundary. */
  private deer: DeerHerd | null = null;
  private wetlandBirds: ParkBirds | null = null;
  /** ROUND 153: camera park context (throttled 500 ms): inside OSM
   *  protected boundary + mapped habitat there; drives park
   *  ambience/town-duck/mist. Town data: park01 stays 0. */
  private park01 = 0;
  private parkHabitat: HabitatClass | null = null;
  private lastParkCtxAt = 0;
  private fwuGate: FwuGateController | null = null;
  private fwuEngGate: FwuGateController | null = null;
  /** Movable FWU gate API: vehicle/truck hit swings leaves on hinges. */
  hitFwuGate(strength = 1, fromNorth = true): void { this.fwuGate?.hit(strength, fromNorth); }
  hitFwuEngGate(strength = 1, fromNorth = false): void { this.fwuEngGate?.hit(strength, fromNorth); }
  private updateFwuGate(dt: number, extra: { x: number; z: number }[] = []): void {
    if (!this.fwuGate && this.proj) {
      const [x, z] = this.proj.project([FWU_GATE_REAL.lon, FWU_GATE_REAL.lat]);
      const c = new FwuGateController(this.city, { x, z });
      if (c.leafCount) { // FWU may arrive in a later chunk
        this.fwuGate = c;
        this.fwuEngGate = new FwuGateController(this.city, { x, z: z + 338 }, 'fwu-eng-gate-leaf', 4.1);
      }
    }
    if (!this.fwuGate) return;
    const vehicles = [...extra];
    this.traffic?.group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh || m.name !== 'vehicles') return;
      const a = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) vehicles.push({ x: a[i * 16 + 12], z: a[i * 16 + 14] });
    });
    const moving = this.fwuGate.update(dt, vehicles) || (this.fwuEngGate?.update(dt, vehicles) ?? false);
    if (moving) this.renderer.shadowMap.needsUpdate = true;
  }

  private lampBulbs: THREE.InstancedMesh | null = null;
  /** Small procedural detail, only drawn when the camera is close (LOD, #5). */
  private details: THREE.Object3D[] = [];
  private buildingUniforms: { uNight: { value: number }; uSourceView: { value: number }; uSelected: { value: number }; uLit: { value: number } } | null = null;
  private lampPools: THREE.Group | null = null;
  /** REALISM ROUND 3: contact-AO textures by build key ('base' or chunk id), disposed with their builds. */
  private groundAOTextures = new Map<string, THREE.Texture>();
  /** Real DEM ground around the city (terrainBackdrop.ts). */
  private terrainBackdrop: THREE.Mesh | null = null;
  /** REALISM ROUND 7: water-damp textures by build key, disposed alongside the AO ones. */
  private waterDampTextures = new Map<string, THREE.Texture>();
  /**
   * REALISM ROUND 7: relaxing ambient sound (user-requested experience
   * feature; synthesized WebAudio, no recordings). Set from main.ts;
   * the render loop feeds it the environment only while it runs, so
   * the cost when off is a single boolean check. Never started here.
   */
  ambientAudio: AmbientAudio | null = null;
  /** OVERHAUL PHASE 8 (§14): layered world audio, set from main.ts
   * alongside the ambient sound; same toggle/volume, off default. */
  worldAudio: WorldAudio | null = null;
  /** OVERHAUL PHASE 8 (§20): dynamic weather (parametric dressing). */
  readonly weather = new WeatherSystem();
  private weatherLightAt = 0;
  /** Round 81 pooled cloud layer + ground cloud-shadows + gust
   *  dust: created lazily, hidden on a clear day so the bench
   *  scene is untouched (one instanced draw each when shown). */
  private cloudLayer: THREE.InstancedMesh | null = null;
  private cloudShadow: THREE.InstancedMesh | null = null;
  private cloudPuffs: { x: number; y: number; z: number; scale: number; rot: number }[] = [];
  private dust: THREE.Points | null = null;
  /** REALISM item 8: morning river/Chure-hill mist, built lazily. */
  private groundMist: GroundMist | null = null;
  /** item 8: this frame's mist density (0..1); drives fog pull-in + billboards. */
  private mistAmount = 0;
  private lastWorldAudioAt = 0;
  private stepAcc = 0;
  private npcStepAcc = 0;
  private lastStepPos: { x: number; z: number } | null = null;
  private lastTimeDate: Date | null = null;
  private appliedCloud = -1;
  /** World-space waterway segments [x1,z1,x2,z2] for the audio water-proximity feed (capped). */
  private waterSegments: [number, number, number, number][] = [];
  private lastAudioEnvAt = 0;
  private lastCamPos = new THREE.Vector3();
  private lastCamAt = 0;
  /** Ground light pools for Central Park's own lamps (parkDetails), driven with the street pools. */
  private parkLampPools: THREE.Group[] = [];
  /** Share of peak traffic shown; stepped down/up with FPS like the pixel ratio. */
  private trafficScale = 1;
  /** Last applied detail-visibility state per detail list (two distance tiers). */
  private detailApplied = new WeakMap<object, string>();
  private buildingIds: string[] = [];
  private buildingById = new Map<string, Building>();
  private raycaster = new THREE.Raycaster();
  /** Called with the picked building (or null) when the user clicks the model (#10). */
  onPick?: (b: Building | null) => void;
  /** Called when a visible place or road label is selected. */
  onPlacePick?: (place: { name: string; kind: 'poi' | 'road' } | null) => void;
  private sourceView = false;
  private rain: THREE.Points | null = null;
  private timer = new THREE.Timer();
  private smoothedDt = 0; // stable frame dt (motion.ts)
  private exposureTarget = 1.05; // ROUND 116 eye adaptation target
  private sunAltDeg = 45; // ROUND 116 cloud-soft shadow input
  private glareFwd = new THREE.Vector3(0, 0, -1); // ROUND 119 scratch
  private glareSun = new THREE.Vector3(); // ROUND 119 scratch
  private size = { width: 1000, depth: 1000 };
  private proj: LocalProjection | null = null;
  private pin = new LocationPin();
  private pinAt: [number, number] | null = null;
  private destinationLabel: ScenePlaceLabel | null = null;

  /** Shows the animated location pin at a place (when it lies in or near the model), or hides it. */
  setPin(lonLat: [number, number] | null) {
    if (this.destinationLabel) return;
    this.pinAt = lonLat;
    this.placePin();
  }

  private placePin() {
    const p = this.pinAt, proj = this.proj;
    if (!p || !proj) return this.pin.hide();
    const [x, z] = proj.project(p);
    // Streamed worlds share a stable projection; destinations may lie beyond the initial tile.
    this.pin.set(x, z);
  }
  /** Select a named destination independently of sector residency. */
  setDestination(lon: number, lat: number, label: string): void {
    if (![lon, lat].every(Number.isFinite)) return;
    this.clearDestination();
    this.pinAt = [lon, lat];
    this.placePin();
    const p = this.worldCoordinate(lon, lat); p.y = 8;
    const el = document.createElement('div');
    el.className = 'poi-label destination-label'; el.textContent = label;
    this.labelLayer.appendChild(el);
    this.destinationLabel = { el, pos: p, owner: 'destination', kind: 'destination', name: label };
    this.labels.push(this.destinationLabel);
  }

  clearDestination(): void {
    this.removePlaceLabels('destination'); this.destinationLabel = null;
    this.pinAt = null; this.pin.hide();
  }

  /** Move the overview to a loaded location without changing the world's coordinate origin. */
  teleportTo(lon: number, lat: number): void {
    this.flight = null;
    const point = this.worldCoordinate(lon, lat);
    this.exploration.stop();
    this.controls.target.copy(point);
    this.camera.position.copy(point).add(new THREE.Vector3(90, 110, 90));
    this.controls.update();
  }

  private flight: { t0: number; dur: number; fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTg: THREE.Vector3; toTg: THREE.Vector3; arc: number } | null = null;

  /**
   * Animated teleportTo: ease in-out along an arc (rise above, travel,
   * descend) over ~1.5-6 s scaled by distance. Exits any
   * exploration mode first, like teleportTo. Any user input — drag,
   * wheel (the controls' 'start' event) or a key press — cancels the
   * flight immediately and leaves the camera where it is.
   */
  flyTo(lon: number, lat: number): number {
    const point = this.worldCoordinate(lon, lat);
    this.exploration.stop();
    const dist = this.controls.target.distanceTo(point);
    // Distance-scaled aerial flight: a cross-district trip (Mahendranagar
    // to Dodhara Chandani, ~15 km) rises high above the town and takes
    // ~6 s, instead of skimming the ground in 2.5 s. Nearby hops keep
    // the old quick, low arc. Returns the flight duration in ms so the
    // caller can load the destination during the flight and only start
    // walking once the camera has actually arrived.
    const dur = THREE.MathUtils.clamp(1500 + dist * 0.35, 1500, 6000);
    const framing = THREE.MathUtils.clamp(dist / 4000, 1, 2.2);
    this.flight = {
      t0: performance.now(),
      dur,
      fromPos: this.camera.position.clone(),
      toPos: point.clone().add(new THREE.Vector3(90, 110, 90).multiplyScalar(framing)),
      fromTg: this.controls.target.clone(),
      toTg: point.clone(),
      arc: THREE.MathUtils.clamp(dist * 0.3, 25, 2200),
    };
    return dur;
  }

  /** True while a search/travel flight is still running. */
  get flying(): boolean { return this.flight !== null; }

  /** Stop a running flight, leaving the camera where it is. */
  cancelFlight(): void { this.flight = null; }

  /** Smoothly focus a picked building at street scale while keeping the current view angle. */
  focusBuilding(building: Building, closeUp = false): void {
    if (!this.proj || this.exploration.mode !== 'map') return;
    const ring = building.polygon[0];
    if (!ring?.length) return;
    const points = ring.map(([lon, lat]) => this.proj!.project([lon, lat]));
    const xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
    const width = Math.max(...xs) - Math.min(...xs);
    const depth = Math.max(...zs) - Math.min(...zs);
    const center = new THREE.Vector3(
      xs.reduce((sum, x) => sum + x, 0) / xs.length,
      Math.max(1, building.height * 0.4),
      zs.reduce((sum, z) => sum + z, 0) / zs.length,
    );
    const overview = THREE.MathUtils.clamp(Math.max(width, depth, building.height * 1.5) * 2.5, 45, 220);
    this.focusPoint(center, closeUp ? Math.max(24, overview * 0.52) : overview);
  }

  private focusPoint(center: THREE.Vector3, distance = 95): void {
    if (this.exploration.mode !== 'map') return;
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    this.flight = {
      t0: performance.now(), dur: 1100,
      fromPos: this.camera.position.clone(), toPos: center.clone().addScaledVector(direction, distance),
      fromTg: this.controls.target.clone(), toTg: center,
      arc: 0,
    };
  }

  private stepFlight(now: number): void {
    const f = this.flight;
    if (!f) return;
    const t = Math.min(1, (now - f.t0) / f.dur);
    const e = smootherstep(t);
    this.controls.target.lerpVectors(f.fromTg, f.toTg, e);
    this.camera.position.lerpVectors(f.fromPos, f.toPos, e);
    this.camera.position.y += Math.sin(Math.PI * e) * f.arc;
    this.controls.update();
    if (t >= 1) this.flight = null;
  }

  private labels: ScenePlaceLabel[] = [];
  /** SMOOTHNESS ROUND: label-update scratch + static-camera skip. The
   *  old update allocated a Vector3, candidate objects, a Set and boxes
   *  every frame (~1 ms on the bench VM) even with a perfectly still
   *  camera; now scratch is reused and a still camera skips entirely. */
  private labelScratchV = new THREE.Vector3();
  private labelBoxes: {x:number;y:number;width:number;height:number}[] = [];
  private labelNames = new Set<string>();
  private labelCandidates: {label:ScenePlaceLabel;distance:number}[] = [];
  private labelCamKey = '';

  private removePlaceLabels(owner: string): void {
    for (const label of this.labels) if (label.owner === owner) label.el.remove();
    this.labels = this.labels.filter(label => label.owner !== owner);
    this.labelCamKey = '';
  }

  private addPlaceLabels(data: CityData, owner: string): void {
    if (!this.proj) return;
    this.removePlaceLabels(owner);
    const seen = new Set<string>();
    const add = (name: string, lon: number, lat: number, kind: 'poi'|'road', elevation = kind === 'road' ? 1.5 : 6, building?: Building, title?: string) => {
      const clean = name.trim();
      if (clean.length < 2 || lon < data.bbox.west || lon > data.bbox.east || lat < data.bbox.south || lat > data.bbox.north) return;
      // Dedupe by name AND coarse position (~100 m cell): two different places
      // that share a name (e.g. several "Shiva Mandir") each keep their label,
      // while the same place arriving from two sources still collapses to one.
      const key = `${kind}:${clean.toLocaleLowerCase('en')}:${lon.toFixed(3)},${lat.toFixed(3)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const [x,z] = this.proj!.project([lon,lat]);
      const el = document.createElement('div');
      el.className = kind === 'road' ? 'poi-label road-label' : 'poi-label';
      el.textContent = clean; if (title) el.title = title; this.labelLayer.appendChild(el); // R153 info tooltip
      this.labels.push({el,pos:new THREE.Vector3(x,elevation,z),owner,kind,name:clean,building});
    };
    let landmarks = 0;
    const namedBuildings = data.buildings.filter(b => b.name && !b.isPart).sort((a,b) => {
      const score = (building: Building) => ['monument','memorial','museum','temple','church','mosque','palace','castle','university','hospital','station'].includes(building.kind) ? 1 : 0;
      return score(b) - score(a);
    });
    for (const building of namedBuildings) {
      if (landmarks >= 40) break;
      const ring = building.polygon[0];
      if (!ring?.length) continue;
      const projected = ring.map(p => this.proj!.project(p));
      let area2 = 0;
      for (let i = 0; i < projected.length; i++) {
        const [x1,z1] = projected[i], [x2,z2] = projected[(i+1)%projected.length];
        area2 += x1*z2 - x2*z1;
      }
      if (!isLandmark(building, Math.abs(area2) / 2)) continue;
      const lon = ring.reduce((sum,p) => sum+p[0],0)/ring.length;
      const lat = ring.reduce((sum,p) => sum+p[1],0)/ring.length;
      const before = seen.size;
      add(building.name!, lon, lat, 'poi', Math.max(6, building.height * 0.6), building);
      if (seen.size > before) landmarks++;
    }
    for (const p of data.pois.slice(0,250)) add(p.name,p.pos[0],p.pos[1],'poi');
    // ROUND 153 interactive park/habitat labels (mapped data only):
    // protected-area label + largest mapped habitat polygons inside
    // it, tooltip = VERIFIED/APPROXIMATION/SIMULATED info text.
    // Town data has no protectedAreas -> zero labels, bench intact.
    if (data.protectedAreas?.length) {
      for (const pa of data.protectedAreas.slice(0, 4)) {
        const ring = pa.polygon[0]; if (!ring?.length) continue;
        const lon = ring.reduce((a, q) => a + q[0], 0) / ring.length;
        const lat = ring.reduce((a, q) => a + q[1], 0) / ring.length;
        add(pa.name || 'Protected area', lon, lat, 'poi', 24, undefined,
          parkInfoText('national_park', pa.name || '') ?? undefined);
      }
      const habAreas = data.areas
        .map((a) => ({ a, h: habitatOfArea(a) }))
        .filter(({ a, h }) => h !== 'other' && a.polygon[0]?.length >= 3)
        .sort((x, y) => y.a.polygon[0].length - x.a.polygon[0].length)
        .slice(0, 40);
      let habLabels = 0;
      for (const { a, h } of habAreas) {
        if (habLabels >= 12) break;
        const ring = a.polygon[0];
        const lon = ring.reduce((q, r) => q + r[0], 0) / ring.length;
        const lat = ring.reduce((q, r) => q + r[1], 0) / ring.length;
        if (!insideProtected([lon, lat], data.protectedAreas)) continue;
        const before = seen.size;
        add(`${h.replace(/-/g, ' ')} · VERIFIED`, lon, lat, 'poi', 14, undefined,
          habitatInfoText(h) ?? undefined);
        if (seen.size > before) habLabels++;
      }
    }
    let streets = 0;
    for (const road of data.roads) {
      if (!road.name || streets >= 30) continue;
      const inTile = road.line.filter(p => p[0] >= data.bbox.west && p[0] <= data.bbox.east && p[1] >= data.bbox.south && p[1] <= data.bbox.north);
      if (!inTile.length) continue;
      const middle = inTile[Math.floor(inTile.length/2)];
      const before = seen.size; add(road.name,middle[0],middle[1],'road');
      if (seen.size > before) streets++;
    }
  }
  private raf = 0;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private pixelMode = false;
  // QUALITY ROUND 2 (render quality): render at full device resolution up to
  // 2× on every device. The old mobile cap (1.5) plus a dynamic floor of 1.0
  // made HiDPI phones render at ~40% of native resolution — the "blurry"
  // complaint. The quality setting controls how far dynamic scaling may drop.
  private maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private pixelRatio = this.maxPixelRatio;
  private quality: QualityMode = 'high';
  private fpsWindow = { start: performance.now(), frames: 0 };
  private adaptState: AdaptState = { ...ADAPT_INITIAL }; // ROUND 114 hysteresis
  private prewarmState: PrewarmState = { ...PREWARM_INITIAL }; // ROUND 143 shader prewarm
  /** Skip rendering (used by the benchmark to measure pure build cost). */
  paused = false;
  /** Round 80: a menu screen is open — the world stays visible
   *  behind it but the simulation clock/NPCs/traffic/weather all
   *  freeze (dt fed as 0; the timer still consumes real time so
   *  resuming never jumps). Rendering continues. */
  gamePaused = false;
  /** Round 80: main.ts supplies the game-systems save snapshot. */
  gameSaveProvider?: () => unknown;
  private renderScale = 1;
  /** Durations (ms) of the synchronous main-thread steps of the last build (benchmark). */
  mainThreadSlices: Record<string, number> = {};
  /** Bench: wall-clock build phases, ms since build start. */
  buildPhases: Record<string, number> = {};
  /** Average FPS over the last 2 s window. */
  fps = 0;
  performanceStats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };
  private performanceMonitorEnabled = false;
  private cloud = 0;
  private colorMode: ColorMode = 'color';
  private modeFrom = 0;
  private modeChangedAt = 0;
  private lastSky = new THREE.Color('#a9c9e2');
  data: CityData | null = null;
  sunInfo: SunState | null = null;
  onFrame?: () => void;

  constructor(private readonly container: HTMLElement, private readonly labelLayer: HTMLElement) {
    // No canvas MSAA: the scene always renders through the EffectComposer's offscreen
    // target, so the default framebuffer only ever shows the final quad. The composer
    // target itself is multisampled (4× MSAA, Quality Round 2) — edges and fine
    // facade detail stay clean instead of dissolving into aliasing noise.
    // No preserveDrawingBuffer either: screenshot() renders synchronously before reading.
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(this.maxPixelRatio);
    this.renderer.shadowMap.enabled = true;
    // Shadows only change with the sun or the model, so render them on demand (#8).
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap /* R107: PCFSoft removed in three 0.186 */;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05; // ROUND 92: driven per-frame by exposureFor in setTime
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 20000);
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = MOTION.dampingFactor;
    this.controls.rotateSpeed = MOTION.rotateSpeed;
    this.controls.panSpeed = MOTION.panSpeed;
    this.controls.zoomSpeed = MOTION.zoomSpeed;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.screenSpacePanning = false;
    // Google Maps style: left-drag pans, right-drag rotates. A toolbar toggle
    // can switch left-drag into rotate mode for touchpads and single-button mice.
    this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    // A search flight ends the moment the user grabs the map.
    this.controls.addEventListener('start', () => { this.flight = null; });
    this.keyHandler = (e: KeyboardEvent) => {
      // OVERHAUL PHASE 5: H = horn while driving/riding.
      if (e.code === 'KeyH' && ['bike', 'tuktuk', 'race', 'drive'].includes(this.exploration.mode)) {
        const p = this.exploration.position;
        if (p) { this.traffic?.honk(p.x, p.z); this.people?.reactToHorn(p.x, p.z); this.worldAudio?.oneShot('horn', 2); }
        return;
      }
      if (!this.flight) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return;
      this.flight = null;
    };
    window.addEventListener('keydown', this.keyHandler);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.body.dataset.webglLost = '1'; });
    this.exploration = new Explore(this.camera, this.controls, this.scene, this.renderer.domElement);
    this.exploration.onCollisionSound = (strength) => this.worldAudio?.oneShot('collision', 2 + (1 - strength) * 6);
    // Round 101 crash boom: player is at the wreck, near-immediate;
    // severity scales distance falloff (limiter guards peaks).
    this.exploration.onCrashBlast = (severity, delayS = 0) =>
      this.worldAudio?.oneShot('explosion', 3 + (1 - severity) * 14, 0, { delayS });
    // Stage 7 (A5): errand cues — synthesized, conservative,
    // silent unless the user enabled sound (worldAudio gate).
    this.exploration.onErrandCue = (kind) => this.worldAudio?.oneShot(kind, 1.5);
    // Round 76: swim/wade splash cue (same sound gate as above).
    this.exploration.onSplash = () => this.worldAudio?.oneShot('splash', 1.2);
    // Round 78 vehicle cues (indicator click / shift / alarm /
    // lock chirp), same sound gate as above.
    this.exploration.onVehicleCue = (kind) => this.worldAudio?.oneShot(kind, 1.5);
    // Round 81 aircraft servo / stall-warning cues, same gate.
    this.exploration.onAircraftCue = (kind) => this.worldAudio?.oneShot(kind, 1.5);
    // OVERHAUL PHASE 2: vehicles always solid; NPC bodies solid on
    // foot only (a rider/driver must not be trapped by a pedestrian).
    this.exploration.setDynamicCollision((x,z,radius)=>{
      if (this.traffic?.blocksCircle(x,z,radius)) return true;
      if (this.exploration.mode !== 'walk') return false;
      return (this.people?.blocksCircle(x,z,radius) ?? false)
        || (this.traffic?.walkerBlocksCircle(x,z,radius) ?? false);
    }, (x, z, radius) => {
      // Main-side rich resolver (normal/depth) for small ground vehicles.
      const trafficHit = this.traffic?.resolveCircle(x, z, radius);
      const peopleHit = this.people?.resolveCircle(x, z, radius);
      return peopleHit?.hit && (!trafficHit?.hit || peopleHit.depth > trafficHit.depth)
        ? peopleHit
        : trafficHit ?? { hit: false, nx: 0, nz: 0, depth: 0 };
    });
    // E-key greeting: nearest NPC (rigged cast or instanced crowd)
    // answers; direction hints use real named places from the data.
    // OVERHAUL PHASE 3 (§4): walk up to a parked/stopped vehicle
    // and press F to get in (Shift+F passenger seat).
    this.exploration.findVehicle = (x, z) => this.traffic?.nearestEnterable(x, z) ?? null;
    this.exploration.claimVehicle = (id) => this.traffic?.claimVehicle(id) ?? false;
    this.exploration.onRotorWash = (x, z, radius, strength) => this.traffic?.setRotorWash(x, z, radius, strength);
    this.exploration.countWitnesses = (x, z, radius) => this.traffic?.witnessCount(x, z, radius) ?? 0;
    // OVERHAUL PHASE 6 (§12/§25/§27): real-place hooks only —
    // hospital respawn, workshop repair, errand endpoints from
    // named POIs; danger makes NPCs flee; collisions scuff the
    // nearest traffic vehicle. Nothing invented.
    this.exploration.findPlace = (kind, x, z) => {
      const pool = kind === 'hospital'
        ? this.lifePlaces.filter((p) => p.kind === 'hospital')
        : kind === 'police'
          // Real named police places first, then other offices.
          ? [...this.lifePlaces.filter((p) => /police/i.test(p.name)),
             ...this.lifePlaces.filter((p) => p.kind === 'office' && !/police/i.test(p.name))]
          : this.repairPlaces;
      let best: { name: string; x: number; z: number } | null = null;
      let bestD = Infinity;
      for (const place of pool) {
        const d = Math.hypot(place.x - x, place.z - z);
        if (d < bestD) { bestD = d; best = place; }
      }
      return best;
    };
    this.exploration.errandPlaces = () =>
      this.lifePlaces.filter((p) => p.kind !== 'home' && p.kind !== 'other');
    this.exploration.onDanger = (x, z, radius = 45) => {
      this.traffic?.fleeFrom(x, z, radius);
      this.people?.fleeFrom(x, z, radius);
    };
    this.exploration.scuffTraffic = (x, z, severity) =>
      this.traffic?.damageVehicleNear(x, z, severity) ?? false;
    this.exploration.onInteract = () => {
      const player = this.exploration.position;
      if (!player || this.exploration.mode !== 'walk') return null;
      const at = { x: player.x, z: player.z };
      const places = this.labels.map(l => ({ name: l.name, x: l.pos.x, z: l.pos.z }));
      const rigged = this.people?.nearestTalk(at);
      const crowd = this.traffic?.nearestWalkerTalk(at);
      const line = rigged && (!crowd || rigged.distance <= crowd.distance)
        ? this.people!.interact(at, places)
        : crowd ? this.traffic!.interactWalker(at, places) : null;
      // Stage 7: soft greeting blip in the same frame the NPC's
      // gesture window starts (distance-attenuated, off default).
      if (line) {
        const d = rigged && (!crowd || rigged.distance <= crowd.distance)
          ? rigged.distance : crowd?.distance ?? 2;
        this.worldAudio?.oneShot('greet', Math.max(1, d));
      }
      return line;
    };

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    // ROUND 92: bias scaled to shadow texel (shadowBiasFor); the
    // constant 0.6 m normalBias detached contact shadows in near mode.
    const sb0 = shadowBiasFor(280, 4096);
    this.sun.shadow.bias = sb0.bias;
    this.sun.shadow.normalBias = sb0.normalBias;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.city, this.pin.group);
    this.scene.fog = new THREE.Fog('#a9c9e2', 2000, 6000);

    // QUALITY ROUND 2: multisampled composer target (4× MSAA). Without it every
    // geometry edge and every fine shader pattern (window grills, mullions,
    // brick joints) aliased into dot noise — the user's "blurry/dithered"
    // screenshots. HalfFloat matches the composer's default target type.
    const drawSize = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const msaaTarget = new THREE.WebGLRenderTarget(drawSize.x, drawSize.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, msaaTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = new GTAOPass(this.scene, this.camera, 512, 512);
    this.gtao.updateGtaoMaterial({ radius: 6, distanceExponent: 1.5, thickness: 4, scale: 1.2, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6 });
    this.gtao.blendIntensity = 0.9;
    this.gtao.enabled = false;
    this.composer.addPass(this.gtao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    // REALISM item 10: god rays — screen-space sun shafts on the bloomed HDR
    // scene, before OutputPass so they tone-map instead of clipping. Disabled
    // (zero cost) unless the sun is up, in front, on screen and not night/rain.
    this.godRays = makeGodRaysPass();
    this.composer.addPass(this.godRays);
    // REALISM item 9: heat-haze shimmer, also in HDR before OutputPass. Disabled
    // (pixel-identical) unless it is a clear, hot midday on desktop high/ultra.
    this.heatHaze = makeHeatHazePass();
    this.composer.addPass(this.heatHaze);
    // REALISM item 11: camera-velocity motion blur, last in HDR before OutputPass
    // so it blurs the whole lit frame. Disabled when the camera is near-still,
    // under prefers-reduced-motion, or below high/ultra desktop.
    this.motionBlur = makeMotionBlurPass();
    this.composer.addPass(this.motionBlur);
    this.composer.addPass(new OutputPass());
    // ROUND 92 final grade (after OutputPass, sRGB): natural
    // desaturation + mild contrast + shadow lift + relaxed night
    // vignette + dither. Was a constant 0.30 vignette multiply.
    // Uniforms driven by gradeFor() in setTime/applySky.
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uSaturation: { value: 0.92 }, uContrast: { value: 1.04 },
        uLift: { value: 0.004 }, uVignette: { value: 0.2 },
        uGrain: { value: 0 }, uTime: { value: 0 }, // ROUND 114 night grain
        uGlare: { value: 0 }, uGlarePos: { value: new THREE.Vector2(0.5, 0.5) }, // ROUND 119 sun glare
        uGlareWarm: { value: 1 }, uAspect: { value: 1 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: GRADE_FRAGMENT,
    });
    this.composer.addPass(this.gradePass);
    this.realism = new Realism(this.renderer);
    this.scene.add(this.realism.sky);
    // Stylised gradient sky: deeper zenith, pale warm horizon (Terai haze), so the
    // flat background colour never reads as a solid wall of blue. Drawn first
    // (ground layers do not write depth), follows the camera like the real sky.
    this.skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#84aacd') },
        uHorizon: { value: new THREE.Color('#e8ddc2') },
        uGround: { value: new THREE.Color('#cbb99a') },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunTint: { value: new THREE.Color('#fff3d6') },
        uSunAmt: { value: 0 },
        uNight: { value: 0 },
        uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
        uMoonAmt: { value: 0 },
        uMoonIllum: { value: 0 }, // ROUND 95 terminator phase
        uTime: { value: 0 },
        // Round 81 lightning flash (capped, photosensitivity-safe).
        uFlash: { value: 0 },
        uRainbow: { value: 0 }, // ROUND 114
        uHeat: { value: 0 }, // ROUND 114
        uMilky: { value: 0 }, // ROUND 140 faint Milky Way
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunTint, uMoonDir; uniform float uSunAmt; uniform float uNight; uniform float uMoonAmt; uniform float uMoonIllum; uniform float uTime; uniform float uFlash; uniform float uRainbow; uniform float uHeat; uniform float uMilky; varying vec3 vDir;
        ${MOON_DISC_GLSL}
        ${RAINBOW_GLSL}
        ${HEAT_HAZE_GLSL}
        ${MILKY_WAY_GLSL}
        float starHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = d.y > 0.0 ? mix(uHorizon, uZenith, pow(d.y, 0.55)) : mix(uHorizon, uGround, pow(-d.y, 0.5));
          // Sun disc + halo + broad glow so the sky has a light source, not just a gradient.
          // ROUND 95: limb-darkened disc with a soft edge (was a
          // pow() blob) and a forward-scattering aureole that
          // widens/reddens as the sun nears the horizon (Terai haze).
          float s = max(dot(d, uSunDir), 0.0);
          float sunDisc = smoothstep(0.99955, 0.99985, s);
          float sunLimb = 0.78 + 0.22 * smoothstep(0.99955, 0.99997, s);
          float aureole = pow(s, mix(18.0, 90.0, clamp(uSunDir.y * 2.2, 0.0, 1.0)));
          c += uSunTint * (sunDisc * sunLimb * 1.7 + aureole * 0.42 + pow(s, 6.0) * 0.14) * uSunAmt;
          // REALISM ROUND 5: moon disc + halo at the computed moon position
          // (slightly oversized vs the true 0.5° for legibility at map scale).
          float md = max(dot(d, uMoonDir), 0.0);
          // ROUND 95: terminator-cut crescent/gibbous disc (was a
          // full disc dimmed by phase) + phase-scaled halo.
          c += vec3(0.92, 0.95, 1.0) * (moonDisc(d, uMoonDir, uSunDir, uMoonIllum) * 0.85 + pow(md, 350.0) * 0.25 * uMoonIllum) * uMoonAmt;
          // REALISM ROUND 3: stars fade in with night — generic sky
          // sparkle (no constellations or positions claimed).
          vec3 sp = d * 160.0;
          float sh = starHash(floor(sp));
          float star = smoothstep(0.45, 0.0, length(fract(sp) - 0.5)) * step(0.992, sh) * (0.5 + 0.5 * fract(sh * 57.0));
          // REALISM ROUND 10: gentle per-star twinkle (phase from the
          // star hash, ±20% at ~0.4 Hz) — still generic sparkle, no
          // constellations or positions claimed.
          star *= 0.8 + 0.2 * sin(uTime * 2.5 + sh * 43.0);
          c += vec3(0.9, 0.95, 1.0) * star * uNight * smoothstep(0.02, 0.25, d.y) * (1.0 - uSunAmt) * 0.8;
          // REALISM ROUND 8: interleaved-gradient dither (±1/255) breaks
          // 8-bit banding in the dawn/dusk gradient — invisible per-pixel,
          // removes the visible contour steps.
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          c += (ign - 0.5) / 255.0;
          // Round 81: lightning lifts the whole sky briefly; the
          // peak is capped in weather.ts, never a strobe.
          c += vec3(0.82, 0.88, 1.0) * uFlash * (0.35 + 0.65 * smoothstep(-0.05, 0.6, d.y));
          // ROUND 114: antisolar rainbow (wet + low sun + broken
          // cloud) and Terai midday heat-haze horizon shimmer;
          // both amounts gated CPU-side, 0 outside their windows.
          c += r140MilkyWay(d, uMilky); // ROUND 140 clear moonless deep night only
          c += r114Rainbow(d, uSunDir, uRainbow);
          c = r114HeatHaze(c, d, uHeat, uTime);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    // REALISM ROUND 6 (Part A): 16×10 segments (was 24×12, 528 tris) — the
    // sky shader normalizes the interpolated direction per fragment, so
    // the gradient, sun disc and stars are unchanged at 288 tris.
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(8000, 12, 8) /* ROUND 92: 288->168 tris, per-fragment direction unchanged */, this.skyDomeMat);
    this.skyDome.name = 'skyDome';
    this.skyDome.renderOrder = -100;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    new ResizeObserver(() => this.resize()).observe(container);
    // Click (not drag) on the model picks a building.
    let down: { x: number; y: number } | null = null;
    let pendingClick: { x: number; y: number; timer: number } | null = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (e.isPrimary && e.button === 0) down = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointerup', (e) => {
      if (this.exploration.mode === 'map' && e.isPrimary && e.button === 0 && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        if (pendingClick && Math.hypot(e.clientX - pendingClick.x, e.clientY - pendingClick.y) < 10) {
          window.clearTimeout(pendingClick.timer);
          pendingClick = null;
          this.pick(e.clientX, e.clientY, true);
        } else {
          if (pendingClick) {
            window.clearTimeout(pendingClick.timer);
            this.pick(pendingClick.x, pendingClick.y);
          }
          const x = e.clientX, y = e.clientY;
          // Leave enough time for the OS/browser's normal double-click interval.
          const timer = window.setTimeout(() => { this.pick(x, y); pendingClick = null; }, 500);
          pendingClick = { x, y, timer };
        }
      }
      down = null;
    });
    this.resize();
    this.loop();
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.pixelMode ? 0.3 : Math.min(backingCapFor(this.quality), Math.max(0.4, this.pixelRatio * this.renderScale)); // ROUND 92: ultra 3x = true 4K backing path
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
  }

  /** Ambient occlusion is the most expensive part of the realistic view; drop it on slow devices. */
  private adaptRealism() {
    if (this.colorMode !== 'real') return;
    if (this.fps < 30 && this.gtao.enabled && this.pixelRatio <= 1) this.gtao.enabled = false;
  }

  async build(data: CityData, onProgress: ProgressFn): Promise<BuildStats> {
    this.exploration.stop();
    const t0 = performance.now();
    this.clear();
    this.cameo = null;
    this.mainThreadSlices = {};
    // Bench: wall-clock phases of this build (ms since t0), so a slow
    // buildMs in CI can be traced to a step instead of guessed at.
    this.buildPhases = {};
    const phase = (name: string) => { this.buildPhases[name] = Math.round(performance.now() - t0); };
    this.data = data;
    const proj = (this.proj = new LocalProjection(data.bbox));
    this.size = bboxSizeMeters(data.bbox);
    // Start the character downloads now so they overlap the
    // geometry build below; the await further down only waits
    // for whatever is still in flight by then.
    const characters = loadCharacters().catch(() => undefined);
    void loadRideTukTuk().catch(() => undefined);
    void loadHeroCar().catch(() => undefined);

    // Geometry is generated off the main thread when module workers are available (#8).
    let built: { group: THREE.Group; paths: RoadPath[]; railPaths: RailPath[]; buildings: number; trees: number; buildingIds: string[] };
    let workerZones: TrafficZones | undefined;
    const report = (f: number, d: string) => onProgress('build', Math.min(0.9, f), d);
    if (cityWorker.available) {
      try {
        const pending = cityWorker.build(data, report, true);
        // The main thread idles while the worker builds: pre-build the
        // traffic geometry cache in short idle slices meanwhile.
        let workerDone = false;
        const markDone = () => { workerDone = true; };
        pending.then(markDone, markDone);
        const warm = () => {
          if (workerDone) return;
          const until = performance.now() + 8;
          if (!warmTrafficGeometry(() => !workerDone && performance.now() < until)) setTimeout(warm, 0);
        };
        setTimeout(warm, 0);
        const r = await pending;
        phase('worker');
        if (r.workerMs !== undefined) this.buildPhases.workerCompute = r.workerMs;
        workerZones = r.zones;
        // SMOOTHNESS ROUND: time-sliced deserialize (was one 90–226 ms
        // main-thread block); the slice record is the longest single
        // slice, which is what frame pacing actually feels.
        const deser = await deserializeObjectsSliced(r.objects, nextFrame);
        built = { ...r, group: deser.group };
        this.mainThreadSlices.deserialize = deser.maxSliceMs;
        phase('deserialize');
      } catch (e) {
        console.warn('Worker build failed, building inline', e);
        await nextFrame();
        const t = performance.now();
        built = buildCity(data, report);
        this.mainThreadSlices.inlineBuild = performance.now() - t;
      }
    } else {
      await nextFrame();
      const t = performance.now();
      built = buildCity(data, report);
      this.mainThreadSlices.inlineBuild = performance.now() - t;
    }
    applyFwuTextures(built.group); // canvas maps/signs stripped by worker serialisation
    // Photoscanned park props load asynchronously on the main thread (the
    // worker's mesh-only transfer format cannot carry them).
    addParkPhotoScans(built.group, data, proj);
    this.city.add(built.group);
    // Pradip hero cameo inside the FWU gate (only when the campus is in view).
    this.cameo = spawnCameo(built.group, proj, data.bbox);
    const buildingsMesh = built.group.getObjectByName('buildings') as THREE.Mesh | undefined;
    this.buildingUniforms = (buildingsMesh?.material as THREE.Material | undefined)?.userData.uniforms ?? null;
    this.buildingIds = built.buildingIds;
    this.buildingById = new Map(data.buildings.map((b) => [b.id, b]));
    if (this.buildingUniforms) this.buildingUniforms.uSourceView.value = this.sourceView ? 1 : 0;
    this.lampBulbs = (built.group.getObjectByName('lampBulbs') as THREE.InstancedMesh | undefined) ?? null;
    this.lampPools = this.lampBulbs ? createLampPools(this.lampBulbs) : null;
    if (this.lampPools) built.group.add(this.lampPools);
    onProgress('build', .9, 'Preparing nearby graphics');
    this.spatialGraphics = await prepareSpatialGraphics(built.group, nextFrame, (f) => onProgress('build', .9 + .07 * f, 'Preparing nearby graphics'));
    phase('spatial');
    this.leafCards.register(built.group);
    // REALISM ROUND 3: ground/road contact darkening from the real
    // building footprints (groundAO.ts). REALISM ROUND 7: the
    // water-damp field is supplied by the same call.
    this.applyGroundAO(built.group, data, proj, 'base');
    phase('groundAO');
    this.refreshWaterSegments();
    this.buildingPickMeshes = this.spatialGraphics.meshes.filter(o => o.name === 'buildings' || o.name.startsWith('buildings-'));
    this.details = [];
    built.group.traverse((o) => (o.name.startsWith('detail-') || o.name === 'fwu-gate-leaf' || o.name === 'fwu-eng-gate-leaf') && this.details.push(o)); // gate leaves join detail tier (invisible far)
    // Hand-built Central Park dressing (Bhimdatta snapshot only; no-op elsewhere).
    const parkGroup = buildCentralPark(data, proj);
    if (parkGroup) built.group.add(parkGroup);
    this.registerPark(data, parkGroup, true);
    // Ambient people live in the seed frame (the park and
    // its streets); spawn() returns null away from Bhimdatta.
    // Character models load once; a load failure leaves the
    // world people-less rather than breaking the build.
    // The build does NOT await the models: first frame comes
    // first, people arrive when the downloads finish. The
    // data-identity check drops the continuation if a newer
    // build has superseded this one in the meantime.
    void characters.then(() => {
      if (this.data !== data) return;
      // If walk mode started while the models were still
      // loading, the player is on the procedural walker: swap
      // in the rigged character now. This runs before the
      // ambient-people spawn so a people error can never
      // block the player.
      this.exploration.refreshWalkerModel();
      this.people?.dispose();
      try {
        // Map Completion Round (2026-12-02): spawn self-gates on the
        // MAH-006 triangular park anchor (it used to require park.ts's
        // manual Central Park group, now removed).
        this.people = PeopleManager.spawn(this.scene, data, proj);
        if (this.people && this.roadGround) {
          const sampler = this.roadGround;
          this.people.groundAt = (x, z) => sampler.sample(x, z).height;
        }
        if (this.people && this.traffic) {
          const traffic = this.traffic;
          this.people.trafficBlocks = (x, z, r) => traffic.blocksCircle(x, z, r);
        }
      } catch {
        this.people = null;
      }
    });

    phase('park');
    onProgress('build', 0.98, 'Traffic');
    await nextFrame();
    phase('preTraffic');
    const tTraffic = performance.now();
    const attractors = data.pois.filter((p) => /market|school|college|university|hospital|place_of_worship|stadium/.test(p.kind)).map((p) => proj.project(p.pos));
    // OVERHAUL PHASE 5 (§17): NPC destinations are real named places
    // from the data only — shops, schools, hospital, bus stops,
    // temples, parks. Nothing invented; unnamed POIs are dropped.
    const lifePlaces: LifePlace[] = data.pois
      .filter((p) => p.name && p.name.trim().length >= 2)
      .map((p) => {
        const [x, z] = proj.project(p.pos);
        return { name: p.name, kind: classifyLifePlace(p.kind, p.name), x, z };
      });
    this.lifePlaces = lifePlaces;
    // Phase 6: real workshop/garage/fuel places for repairs.
    this.repairPlaces = data.pois
      .filter((p) => p.name && /workshop|garage|fuel|petrol|service|repair|auto/i.test(`${p.kind} ${p.name}`))
      .map((p) => {
        const [x, z] = proj.project(p.pos);
        return { name: p.name, x, z };
      });
    // Phase 6: destructible crates/barriers beside real market
    // and shop places (parametric kerbside offsets, QC-flagged).
    this.exploration.setPropSpots(
      lifePlaces.filter((p) => p.kind === 'market' || p.kind === 'shop')
        .slice(0, 28).map((p) => ({ x: p.x, z: p.z })));
    this.roadPaths = built.paths;
    // Stage 5: NPC feet follow real road heights/kerbs.
    this.roadGround = new RoadGroundSampler(
      built.paths.filter((p) => p.road.cls !== 'path' && !p.road.tunnel)
        .flatMap((p) => p.pts.slice(1).map((b, i) => ({
          ax: p.pts[i][0], az: p.pts[i][1], bx: b[0], bz: b[1],
          ay: p.heights[i], by: p.heights[i + 1], width: p.road.width || 6, surface: 'asphalt',
        }))));
    if (this.people && this.roadGround) {
      const sampler = this.roadGround;
      this.people.groundAt = (x, z) => sampler.sample(x, z).height;
    }
    // Zones come from the worker when it built the city; the inline
    // fallback derives them here (same data + projection either way).
    const zones = workerZones ?? trafficZones(data, proj);
    const bzCentre = zones.bazaar;
    this.traffic = new Traffic(built.paths, built.railPaths, attractors, MOBILE ? 1100 : 2400, MOBILE ? 300 : 700, ACTIVE_REGION.drivingSide, bzCentre, zones.marketLanes, zones.busStation, zones.municipal, zones.districtAdmin, zones.mahendraParks, zones.madannChowk, zones.eyeHospital, zones.highway, zones.airportRoad, zones.hospitalRoad, zones.universityRoad, zones.residentialBlock, zones.westernFrontage, zones.madanChowk, zones.mahakaliRiverfront, lifePlaces);
    this.mainThreadSlices.traffic = performance.now() - tTraffic;
    phase('traffic');
    this.scene.add(this.traffic.group);
    // ROUND 121: queued NPC horn taps — pooled horn one-shot with
    // real distance/pan from the camera, inaudible beyond ~85 m,
    // silent unless the user enabled sound (worldAudio gate).
    this.traffic.onNpcHorn = (x, z) => {
      if (!this.worldAudio?.running) return;
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const dist = Math.hypot(dx, Math.max(0, this.camera.position.y - 2), dz);
      if (dist > 85) return;
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      const heading = Math.atan2(-fwd.x, -fwd.z);
      this.worldAudio.oneShot('horn', Math.max(2, dist), spatialPan(dx, dz, heading));
    };
    // ROUND 123: reversing beeper — pooled one-shot with real
    // distance/pan, inaudible beyond ~60 m, sound-toggle gated.
    this.traffic.onReverseBeep = (x, z) => {
      if (!this.worldAudio?.running) return;
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const dist = Math.hypot(dx, Math.max(0, this.camera.position.y - 2), dz);
      if (dist > 60) return;
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      const heading = Math.atan2(-fwd.x, -fwd.z);
      this.worldAudio.oneShot('reverse-beep', Math.max(2, dist), spatialPan(dx, dz, heading));
    };
    // ROUND 132: bus/truck air-brake hiss — pooled one-shot with
    // real distance/pan, inaudible beyond ~70 m, sound gated.
    this.traffic.onAirBrake = (x, z) => {
      if (!this.worldAudio?.running) return;
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const dist = Math.hypot(dx, Math.max(0, this.camera.position.y - 2), dz);
      if (dist > 70) return;
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      const heading = Math.atan2(-fwd.x, -fwd.z);
      this.worldAudio.oneShot('air-brake', Math.max(2, dist), spatialPan(dx, dz, heading));
    };
    // ROUND 141: bicycle bell — pooled one-shot with real
    // distance/pan, inaudible beyond ~45 m (a thumb bell carries
    // far less than a horn), sound-toggle gated.
    this.traffic.onBicycleBell = (x, z) => {
      if (!this.worldAudio?.running) return;
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      const dist = Math.hypot(dx, Math.max(0, this.camera.position.y - 2), dz);
      if (dist > 45) return;
      const fwd = this.camera.getWorldDirection(new THREE.Vector3());
      const heading = Math.atan2(-fwd.x, -fwd.z);
      this.worldAudio.oneShot('bicycle-bell', Math.max(2, dist), spatialPan(dx, dz, heading));
    };
    // ROUND 134: NPC diesel exhaust — forward to Explore's pooled
    // particle FX, only near the camera and only outside map mode
    // (the FX pool ticks in explore modes; stale puffs must not
    // wait frozen for the next walk).
    this.traffic.onDieselExhaust = (x, y, z, vx, vz, rate, darkness, opacity, dt) => {
      if (this.exploration.mode === 'map') return;
      const dx = x - this.camera.position.x, dz = z - this.camera.position.z;
      if (dx * dx + dz * dz > 90 * 90) return;
      this.exploration.emitNpcExhaust(x, y, z, vx, vz, rate, darkness, opacity, dt);
    };
    // CROWD CLOSE-UP: the nearest walkers become rigged cast bodies.
    this.crowdCloseUp = new CrowdCloseUpPool(this.traffic.group, { max: MOBILE ? 3 : 6 });
    this.traffic.closeUp = this.crowdCloseUp;
    // Animation Round 3: cast walkers wait instead of stepping into a
    // moving vehicle's space (world coords via the traffic index).
    if (this.people) {
      const traffic = this.traffic;
      this.people.trafficBlocks = (x, z, r) => traffic.blocksCircle(x, z, r);
    }

    // Animation Round 1: one ambient helicopter on a wide circuit over the
    // town (centred on the bazaar when known), sized from the world bounds
    // so it stays inside the snapshot/demo/streamed world alike.
    const heliRadius = THREE.MathUtils.clamp(Math.min(this.size.width, this.size.depth) * 0.3, 220, 800);
    this.helicopter = new AmbientHelicopter(bzCentre ?? [0, 0], heliRadius);
    this.scene.add(this.helicopter.mesh);

    // Peak Detailing Round: one small flock circling the real park
    // (centre/radius derived from park data; absent when the dataset
    // has no park — nothing invented). User-requested experience
    // feature, same class as the helicopter above.
    const birdPark = parkBirdCentre(data, proj);
    if (birdPark) {
      this.birds = new ParkBirds(birdPark.centre, birdPark.radius);
      this.scene.add(this.birds.mesh);
      this.dogs = new ParkDogs(birdPark.centre, birdPark.radius); // R145
      this.scene.add(this.dogs.mesh);
    }

    // ROUND 152 Shuklaphanta wildlife (SIMULATED, unpinned): herd
    // only on mapped phanta inside the OSM protected boundary,
    // wetland flock only over mapped tal/wetland inside it. Town
    // data has neither -> zero added calls on the bench.
    const phantaAnchor = habitatAnchor(data, proj, 'phanta');
    if (phantaAnchor) {
      this.deer = new DeerHerd(phantaAnchor.centre, phantaAnchor.radius);
      this.scene.add(this.deer.mesh);
    }
    const wetlandAnchor = habitatAnchor(data, proj, 'wetland');
    if (wetlandAnchor) {
      this.wetlandBirds = new ParkBirds(wetlandAnchor.centre, Math.min(wetlandAnchor.radius, 90));
      this.scene.add(this.wetlandBirds.mesh);
    }

    this.addPlaceLabels(data, 'base');

    this.placePin();
    const ext = Math.max(this.size.width, this.size.depth);
    const mapSize = MOBILE ? 1024 : ext > 1200 ? 2048 : 4096;
    if (this.sun.shadow.mapSize.x !== mapSize) {
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -ext * 0.65;
    cam.right = cam.top = ext * 0.65;
    cam.near = 1;
    cam.far = ext * 4;
    cam.updateProjectionMatrix();
    this.shadowExtentState = ext * 0.65;
    const sbB = shadowBiasFor(ext * 0.65, this.sun.shadow.mapSize.x);
    this.sun.shadow.bias = sbB.bias;
    this.sun.shadow.normalBias = sbB.normalBias;
    this.scene.fog = new THREE.Fog('#a9c9e2', ext * 1.1, ext * 3.2); // ROUND 92 fogRangeFor map range
    this.controls.maxDistance = ext * 3;
    this.controls.minDistance = 6; // close enough to inspect a building face in map mode
    this.resetView();

    patchObject(this.city);
    patchObject(this.traffic.group);
    if (this.colorMode === 'real') this.applyRealism(true);

    onProgress('build', 1, 'Xong');
    this.prewarmShaders(); // ROUND 143: compile programs on idle, not first frame
    this.scheduleSceneProps(built.group, data);
    return {
      buildings: built.buildings,
      trees: built.trees,
      vehicles: this.traffic.stats.vehicles,
      seconds: (performance.now() - t0) / 1000,
      areaKm2: (this.size.width * this.size.depth) / 1e6,
    };
  }

  /** Stable scene coordinates use the initial spawn snapshot projection, never a moving tile centre. */
  worldCoordinate(lon: number, lat: number): THREE.Vector3 {
    if (!this.proj) throw new Error('Build the spawn scene before adding world chunks');
    const [x, z] = this.proj.project([lon, lat]);
    return new THREE.Vector3(x, 0, z);
  }

  /** Inverse of worldCoordinate: city-local x/z back to lon/lat. */
  worldLngLat(x: number, z: number): [number, number] {
    return this.proj ? this.proj.unproject(x, z) : [0, 0];
  }

  get playerLocation(): { lon: number; lat: number } | null {
    if (!this.proj) return null;
    const p = this.exploration.position ?? this.controls.target;
    const [lon, lat] = this.proj.unproject(p.x, p.z);
    return { lon, lat };
  }

  /** Resident source features for collision/navigation; bbox deliberately retains the stable origin. */
  get worldData(): CityData | null {
    if (!this.data) return null;
    const inputs = [this.data, ...[...this.worldChunks.values()].map(c => c.data)];
    const unique = <T extends { id: string }>(items: T[]): T[] => [...new Map(items.map(x => [x.id, x])).values()];
    return {
      ...this.data,
      bbox: this.data.bbox,
      buildings: unique(inputs.flatMap(d => d.buildings)),
      roads: unique(inputs.flatMap(d => d.roads)),
      rails: unique(inputs.flatMap(d => d.rails)),
      areas: unique(inputs.flatMap(d => d.areas)),
      waterways: unique(inputs.flatMap(d => d.waterways)),
      pois: unique(inputs.flatMap(d => d.pois)),
      trees: inputs.flatMap(d => d.trees),
      source: 'Kanchanpur streamed world',
    };
  }

  get worldRoadPaths(): RoadPath[] {
    return [...this.roadPaths, ...[...this.worldChunks.values()].flatMap(c => c.paths)];
  }

  /** Builds one neighborhood without replacing the scene, player, or camera. */
  /**
   * REALISM ROUND 3: supply the footprint contact-AO field (groundAO.ts)
   * to every ground/road material in a built group. The field is built
   * in the group's local frame; `origin`/`scale` map its bounds into
   * world space for streamed chunks (identity for the base build).
   * Materials share the uniform objects with their real-mode swaps, so
   * both modes pick the field up from this one call.
   */
  private applyGroundAO(group: THREE.Group, data: CityData, proj: LocalProjection, key: string, originX = 0, originZ = 0, scaleX = 1, scaleZ = 1) {
    const size = bboxSizeMeters(data.bbox);
    const bounds = new THREE.Vector4(
      originX - (size.width / 2) * scaleX,
      originZ - (size.depth / 2) * scaleZ,
      1 / (size.width * scaleX),
      1 / (size.depth * scaleZ),
    );
    const field = buildGroundAOField(data.buildings, proj, size.width, size.depth, 1024, 3.5, data.trees);
    const tex = field ? groundAOTexture(field) : null;
    if (tex) {
      this.groundAOTextures.get(key)?.dispose();
      this.groundAOTextures.set(key, tex);
    }
    // REALISM ROUND 7: the water-damp field rides along with identical
    // bounds (built even when there are no buildings to AO against).
    const dampField = buildWaterDampField(data.waterways, data.areas, proj, size.width, size.depth);
    const dampTex = dampField ? waterDampTexture(dampField) : null;
    if (dampTex) {
      this.waterDampTextures.get(key)?.dispose();
      this.waterDampTextures.set(key, dampTex);
    }
    if (!tex && !dampTex) return;
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const aoU = m.userData.groundAOUniforms as GroundAOUniforms | undefined;
        if (aoU && tex) {
          aoU.uGroundAO.value = tex;
          aoU.uGroundAOBounds.value.copy(bounds);
          aoU.uGroundAOStrength.value = m.userData.groundTone ? 0.42 : 0.3;
        }
        const dampU = m.userData.waterDampUniforms as WaterDampUniforms | undefined;
        if (dampU && dampTex) {
          dampU.uWaterDamp.value = dampTex;
          dampU.uWaterDampBounds.value.copy(bounds);
          dampU.uWaterDampStrength.value = 0.35;
        }
      }
    });
  }

  /**
   * REALISM ROUND 7: precompute world-space waterway segments for the
   * ambient-audio proximity feed. Projected once per build/chunk
   * change through the stable spawn projection (chunk data is lnglat,
   * so this lands in world space directly); capped so the per-feed
   * distance scan stays trivial. Intermittent (dry-bed) channels are
   * excluded, matching the water surface and the damp field.
   */
  private refreshWaterSegments() {
    const MAX_WATER_SEGMENTS = 4000;
    this.waterSegments = [];
    if (!this.proj || !this.data) return;
    const inputs = [this.data, ...[...this.worldChunks.values()].map((c) => c.data)];
    for (const d of inputs) {
      for (const w of d.waterways) {
        if (w.intermittent || w.line.length < 2) continue;
        const pts = w.line.map((p) => this.proj!.project(p));
        for (let i = 0; i + 1 < pts.length && this.waterSegments.length < MAX_WATER_SEGMENTS; i++) {
          this.waterSegments.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
        }
        if (this.waterSegments.length >= MAX_WATER_SEGMENTS) return;
      }
    }
  }

  /** Distance from (x,z) to the nearest precomputed waterway segment (Infinity when none). */
  private nearestWaterDistance(x: number, z: number): number {
    let best = Infinity;
    for (const [ax, az, bx, bz] of this.waterSegments) {
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
      const px = ax + dx * t - x, pz = az + dz * t - z;
      const d2 = px * px + pz * pz;
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best);
  }

  async addWorldChunk(id: string, data: CityData): Promise<void> {
    if (!this.proj) throw new Error('Spawn scene is not ready');
    if (this.worldChunks.has(id) || this.worldJobs.has(id)) return;
    const generation = this.worldGeneration;
    const job = Symbol(id);
    this.worldJobs.set(id, job);
    let group: THREE.Group | null = null;
    let graphics: SpatialGraphics | null = null;
    const current = () => this.worldGeneration === generation && this.worldJobs.get(id) === job;
    try {
      let built: { group: THREE.Group; paths: RoadPath[]; buildingIds: string[] };
      // Progressive hydration: deserialize only the skeleton (base buildings,
      // roads, tree trunks — everything that is NOT a `detail-` prop) at attach,
      // and keep the detail props as cheap CPU descriptors. They are uploaded to
      // the GPU only when the player comes near (updateDetailHydration), so a
      // far tile never costs GPU memory for clutter the player cannot reach.
      let detailDescs: ObjectDesc[] | null = null;
      if (cityWorker.available) {
        try {
          const result = await cityWorker.build(data);
          const skeleton = result.objects.filter((o) => !o.name.startsWith('detail-'));
          detailDescs = result.objects.filter((o) => o.name.startsWith('detail-'));
          const deser = await deserializeObjectsSliced(skeleton, nextFrame, undefined, true);
          applyFwuTextures(deser.group); // canvas maps/signs stripped by worker serialisation
          built = { ...result, group: deser.group };
        } catch {
          if (!current()) return;
          await nextFrame();
          built = buildCity(data);
          detailDescs = null; // fallback build is eager; no lazy detail
        }
      } else {
        await nextFrame();
        if (!current()) return;
        built = buildCity(data);
      }
      group = built.group;
      // Hand-built Central Park dressing (Bhimdatta chunk only; no-op elsewhere).
      const parkProj = new LocalProjection(data.bbox);
      const parkGroup = buildCentralPark(data, parkProj);
      if (parkGroup) group.add(parkGroup);
      addParkPhotoScans(group, data, parkProj);

      if (!current()) return;
      const bbox: BBox = data.bbox;
      const lon = (bbox.west + bbox.east) / 2, lat = (bbox.south + bbox.north) / 2;
      const origin = this.worldCoordinate(lon, lat);
      // The chunk was built with its own centre-latitude scale factors; rescale
      // both axes into the stable spawn frame so seams line up exactly.
      const scaleX = this.proj.kx / metersPerDegLon(lat);
      const scaleZ = this.proj.ky / metersPerDegLat(lat);
      group.position.copy(origin);
      group.scale.x = scaleX;
      group.scale.z = scaleZ;
      group.name = `world-${id}`;
      // Progressive hydration: detail props live under this subgroup (named
      // without the `detail-` prefix so traversals/SpatialGraphics don't pick up
      // the container itself). Empty until the tile hydrates.
      const detailGroup = new THREE.Group();
      detailGroup.name = 'hydrated-props';
      group.add(detailGroup);
      const bulbs = group.getObjectByName('lampBulbs');
      if (bulbs) bulbs.visible = this.night > .35;
      this.registerSceneProps(group);
      graphics = await prepareSpatialGraphics(group, nextFrame, undefined, STREAMING_SLICE_MS);
      if (!current()) return;
      // PERF PLAN P1: the tile is placed and static from here on; only the
      // park (swinging gates) keeps per-frame matrix updates.
      freezeStaticTransforms(group, new Set(parkGroup ? [parkGroup] : []));
      this.leafCards.register(group);
      // REALISM ROUND 3: contact AO for this chunk (bounds mapped into
      // the spawn frame with the same origin/scale as the group).
      // REALISM ROUND 7: water-damp field rides along.
      this.applyGroundAO(group, data, parkProj, id, origin.x, origin.z, scaleX, scaleZ);
      const uniforms = new Set<BuildingUniforms>();
      graphics.meshes.forEach(mesh => {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach(m => { if (m.userData.uniforms) uniforms.add(m.userData.uniforms as BuildingUniforms); });
      });
      const details: THREE.Object3D[] = [];
      group.traverse(o => { if (o.name.startsWith('detail-')) details.push(o); });
      const chunk: WorldSceneChunk = {
        id, data, group, graphics,
        paths: built.paths.map(path => ({
          ...path,
          pts: path.pts.map(([x, z]) => [x * scaleX + origin.x, z * scaleZ + origin.z]),
          // Distances change imperceptibly with this small longitude correction; recompute exactly.
          dist: [], length: 0,
        })),
        uniforms: [...uniforms], details, buildingIds: built.buildingIds,
        buildingById: new Map(data.buildings.map(b => [b.id, b])),
        pickMeshes: graphics.meshes.filter(o => o.name === 'buildings' || o.name.startsWith('buildings-')),
        detailDescs, detailGroup, detailHydrated: detailDescs === null,
      };
      for (const path of chunk.paths) {
        path.dist = [0];
        for (let i = 1; i < path.pts.length; i++) path.dist.push(path.dist[i - 1] + Math.hypot(path.pts[i][0] - path.pts[i - 1][0], path.pts[i][1] - path.pts[i - 1][1]));
        path.length = path.dist.at(-1) ?? 0;
      }
      for (const u of chunk.uniforms) {
        u.uNight.value = starAmount(this.night, this.cloud); // ROUND 92: no stars through overcast u.uLit.value = litShare(this.localHour);
        u.uSourceView.value = this.sourceView ? 1 : 0; u.uSelected.value = -1;
      }
      for (const mesh of chunk.pickMeshes) this.worldPickOwners.set(mesh, chunk);
      patchObject(group);
      // PERF PLAN P1: finish the tile while it is still detached — pick the
      // visible cells, swap realistic materials, tint street glow on this tile
      // only (was a whole-city traverse per attach). No await from here to
      // city.add, so the colour mode cannot change in between.
      // (An up-front compileAsync was tried and reverted: it moved the tile's
      // program links into one task — 952–1194 ms attach hitches measured —
      // see docs/PERFORMANCE-PLAN.md P2 "staged shader compile".)
      graphics.update(this.camera, this.exploration.mode !== 'map');
      if (this.colorMode === 'real') { this.realism.apply(group); applyFwuTextures(group); }
      this.applyStreetGlow(group);
      this.city.add(group);
      this.registerPark(data, parkGroup, false);
      this.worldChunks.set(id, chunk);
      this.refreshWaterSegments();
      this.addPlaceLabels(data, id);
      this.renderer.shadowMap.needsUpdate = true;
      group = null; graphics = null; // ownership transferred to worldChunks
    } finally {
      if (this.worldJobs.get(id) === job) this.worldJobs.delete(id);
      graphics?.dispose();
      if (group) this.disposeChunkObjects(group);
    }
  }

  /** Evicts graphics/source arrays; it never teleports or resets the player. */
  removeWorldChunk(id: string): void {
    this.removePlaceLabels(id);
    this.worldJobs.delete(id); // pending jobs become stale and dispose their results
    const chunk = this.worldChunks.get(id);
    if (!chunk) return;
    this.leafCards.unregister(chunk.group);
    // Realism retains original materials; release this tile's entries before
    // disposing so it cannot retain evicted meshes. PERF PLAN P1: only this
    // tile — the old restore()+applyRealism(true) rebuilt every material in
    // the city and recompiled shaders on each eviction.
    this.realism.release(chunk.group);
    this.groundAOTextures.get(id)?.dispose();
    this.groundAOTextures.delete(id);
    this.waterDampTextures.get(id)?.dispose();
    this.waterDampTextures.delete(id);
    chunk.graphics.dispose();
    this.city.remove(chunk.group);
    this.parkCollisions.remove(chunk.group);
    this.parkCollisions.remove(chunk.detailGroup); // progressive-hydration detail owner
    for (let i = this.parkGateWatch.length - 1; i >= 0; i--) {
      const entry = this.parkGateWatch[i];
      if (!this.inScene(entry.group)) {
        this.parkGateWatch.splice(i, 1);
        this.parkCollisions.remove(entry.group);
      }
    }
    this.syncParkColliders();
    this.worldChunks.delete(id);
    this.refreshWaterSegments();
    this.disposeChunkObjects(chunk.group);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private boundary: THREE.Group | null = null;

  /**
   * Visible district boundary (Free Fire-style zone edge): a glowing line on
   * the ground plus a soft translucent wall, following the district polygon.
   */
  addWorldBoundary(feature: { geometry: { type: string; coordinates: unknown } }, elevationAt?: (x: number, z: number) => number | null): void {
    if (!this.proj) return;
    this.removeWorldBoundary();
    const proj = this.proj;
    const polygons = (feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates) as number[][][][];
    const group = new THREE.Group();
    group.name = 'world-boundary';
    const H = 500;
    // Sit on the real terrain when a sampler is given, so hills cannot bury it.
    const baseY = (x: number, z: number) => {
      const e = elevationAt?.(x, z);
      return e == null ? 1.2 : e + 2;
    };
    for (const rings of polygons) {
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;
      const pts = outer.map(([lon, lat]) => proj.project([lon, lat] as [number, number]));
      const ys = pts.map(([x, z]) => baseY(x, z));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts.map(([x, z], i) => new THREE.Vector3(x, ys[i], z)));
      group.add(new THREE.LineLoop(lineGeo, new THREE.LineBasicMaterial({ color: '#ff3b4d', transparent: true, opacity: 1 })));
      const pos: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[(i + 1) % pts.length];
        const y0 = ys[i], y1 = ys[(i + 1) % pts.length];
        pos.push(x0, y0, z0, x1, y1, z1, x1, y1 + H, z1, x0, y0, z0, x1, y1 + H, z1, x0, y0 + H, z0);
      }
      const wallGeo = new THREE.BufferGeometry();
      wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));

    }
    this.scene.add(group);
    this.boundary = group;
  }

  private playZone: THREE.Group | null = null;

  /**
   * The close, visible play perimeter around the drop point (Free Fire-style
   * zone): a terrain-following glass wall, a lit top edge and a soft dome.
   * Crossing it is handled by the app's border guard.
   */
  addPlayZone(cx: number, cz: number, radius: number, groundAt?: (x: number, z: number) => number | null): void {
    this.removePlayZone();
    const group = new THREE.Group();
    group.name = 'play-zone';
    const SEG = 128, H = 120;
    const baseY = (x: number, z: number) => {
      const g = groundAt?.(x, z);
      return g == null ? 0 : g;
    };
    const pts = Array.from({ length: SEG }, (_, i) => {
      const a = (i / SEG) * Math.PI * 2;
      const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
      return { x, z, y: baseY(x, z) + 1 };
    });
    const pos: number[] = [];
    for (let i = 0; i < SEG; i++) {
      const a = pts[i], b = pts[(i + 1) % SEG];
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, b.x, b.y + H, b.z, a.x, a.y, a.z, b.x, b.y + H, b.z, a.x, a.y + H, a.z);
    }
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    group.add(new THREE.Mesh(wallGeo, new THREE.MeshBasicMaterial({
      color: '#ff3b4d', transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, fog: false,
    })));
    const ring = (offset: number, opacity: number) => {
      const geo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y + offset, p.z)));
      group.add(new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: '#ff6b7a', transparent: true, opacity, fog: false })));
    };
    ring(0, 0.85);
    ring(H, 0.95);
    const base = baseY(cx, cz);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff3b4d', transparent: true, opacity: 0.07, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    dome.scale.set(radius, radius * 0.35, radius);
    dome.position.set(cx, base, cz);
    group.add(dome);
    this.scene.add(group);
    this.playZone = group;
  }

  removePlayZone(): void {
    if (!this.playZone) return;
    this.scene.remove(this.playZone);
    this.playZone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose();
    });
    this.playZone = null;
  }

  removeWorldBoundary(): void {
    if (!this.boundary) return;
    this.scene.remove(this.boundary);
    this.boundary.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose();
    });
    this.boundary = null;
  }

  /**
   * Real DEM ground around the city (terrainBackdrop.ts). The playable area
   * stays flat; only the distance shows the district's true relief.
   */
  addTerrainBackdrop(grid: TerrainGrid, spawn: [number, number], contains?: (lon: number, lat: number) => boolean): void {
    if (!this.proj) return;
    this.removeTerrainBackdrop();
    this.terrainBackdrop = buildTerrainBackdrop(grid, this.proj, spawn, { contains, stride: 6 }); // merge gate: 360 m backdrop spacing holds 300k tri budget
    this.scene.add(this.terrainBackdrop);
  }

  removeTerrainBackdrop(): void {
    if (!this.terrainBackdrop) return;
    this.scene.remove(this.terrainBackdrop);
    this.terrainBackdrop.geometry.dispose();
    (this.terrainBackdrop.material as THREE.Material).dispose();
    this.terrainBackdrop = null;
  }

  private disposeChunkObjects(root: THREE.Object3D) {
    // Unified disposal, but shared tile materials are disposed by their last tile only.
    disposeSubtree(root, (m) => { if (releaseTileMaterial(m)) m.dispose(); });
    root.clear();
  }

  clear() {
    this.parkGateWatch=[];this.parkCollisions.clear();this.exploration.setExtraColliders([]);
    for (const t of this.groundAOTextures.values()) t.dispose();
    this.groundAOTextures.clear();
    for (const t of this.waterDampTextures.values()) t.dispose();
    this.waterDampTextures.clear();
    this.waterSegments = [];
    this.worldGeneration++;
    this.worldJobs.clear();
    for (const c of this.worldChunks.values()) c.graphics.dispose();
    this.worldChunks.clear();
    this.worldPickOwners = new WeakMap();
    this.spatialGraphics?.dispose();
    this.spatialGraphics = null;
    this.buildingPickMeshes = [];
    const dispose = (o: THREE.Object3D) =>
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    this.realism.reset();
    this.leafCards.clear();
    clearSharedTileMaterials();
    dispose(this.city);
    this.city.clear();
    this.buildingIds = [];
    this.buildingById.clear();
    if (this.traffic) {
      // Bodies own cloned materials/skeletons: release them before the
      // generic group dispose walks what is left.
      this.crowdCloseUp?.dispose();
      this.crowdCloseUp = null;
      this.traffic.closeUp = null;
      dispose(this.traffic.group);
      this.scene.remove(this.traffic.group);
      this.traffic = null;
    }
    if (this.helicopter) {
      this.helicopter.dispose();
      this.helicopter = null;
    }
    if (this.birds) {
      this.birds.dispose();
      this.birds = null;
    }
    if (this.dogs) {
      this.dogs.dispose();
      this.dogs = null;
    }
    if (this.deer) { this.deer.dispose(); this.deer = null; } // R152
    if (this.wetlandBirds) { this.wetlandBirds.dispose(); this.wetlandBirds = null; }
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.labelCamKey = '';
    this.destinationLabel = null;
    this.pinAt = null; this.pin.hide();
    this.setRain(false);
  }

  /** Apply time of day. `localHour` is the clock hour at the area (drives traffic density). */
  setTime(date: Date, localHour: number) {
    this.localHour = localHour;
    // ROUND 137: roller shutters follow the clock (open morning,
    // close night, seeded per shop; envRealism.shutterOpenFor).
    visualUniforms.uShopHour.value = Number.isFinite(localHour)
      ? ((localHour % 24) + 24) % 24 : 12;
    this.lastTimeDate = date;
    this.appliedCloud = this.cloud;
    if (!this.proj) return;
    const s = (this.sunInfo = sunState(date, this.proj.lat0, this.proj.lon0));
    const L = (this.light = lighting(s, this.cloud));
    const ext = Math.max(this.size.width, this.size.depth);
    this.sun.position.copy(s.direction).multiplyScalar(ext * 1.5);
    this.sun.target.position.set(0, 0, 0);
    if (s.direction.y > 0) {
      this.sun.color.copy(L.sunColor);
      this.sun.intensity = L.sunIntensity;
    } else {
      // Moonlight: a dim, cool key light so night scenes keep their shape.
      // It fades in from zero as the sun sinks, so the switch of light direction is invisible (#22).
      // REALISM ROUND 5: when the moon is up, the light comes from the real
      // computed moon direction (matching the sky's moon disc) and scales
      // with the illuminated fraction; moonless nights keep the old fixed
      // fallback angle so the scene never goes shapeless.
      if (s.moonDirection.y > 0.02) this.sun.position.copy(s.moonDirection).multiplyScalar(ext * 1.5);
      else this.sun.position.set(-0.4, 0.8, -0.45).normalize().multiplyScalar(ext * 1.5);
      this.sun.color.set('#8fa2ff');
      const moonScale = s.moonDirection.y > 0.02 ? 0.35 + 0.65 * s.moonIllumination : 1;
      this.sun.intensity = (this.colorMode === 'real' ? 0.3 : 0.55) * moonScale * THREE.MathUtils.smoothstep(-s.direction.y, 0.01, 0.25);
    }
    this.moonDir.copy(s.moonDirection);
    this.moonIllum = s.moonIllumination;
    this.hemiBase = L.hemiIntensity;
    this.hemi.intensity = this.colorMode === 'real' ? L.hemiIntensity * 0.15 : L.hemiIntensity;
    this.sunDir.copy(s.direction);
    // item 4: feed the parallax self-shadow the current sun/moon direction.
    pomUniforms.uPomSunDir89.value.copy(this.sunDir);
    this.night = s.night;
    this.hemi.color.copy(L.hemiSky);
    this.hemi.groundColor.copy(L.hemiGround);
    // Shadows and image-based lighting are expensive; they are refreshed from the render loop at a
    // limited rate instead of on every slider event (#22).
    this.lightDirty = true;
    this.lastSky.copy(L.sky);
    this.applySky();
    // ROUND 92: exposure + smooth bloom + final grade follow the
    // sun/cloud/mono state (were fixed/stepped constants).
    // ROUND 116: exposure target only — the loop adapts the eye
    // toward it (adaptExposure), so slider jumps never flash-cut.
    this.exposureTarget = exposureFor(s.night, this.cloud, s.altitudeDeg);
    this.sunAltDeg = s.altitudeDeg;
    this.sun.shadow.radius = shadowRadiusFor(this.cloud, s.altitudeDeg, this.colorMode === 'real');
    const bl = bloomFor(s.night);
    this.bloom.strength = bl.strength;
    this.bloom.threshold = bl.threshold;
    const gr = gradeFor(s.night, colorModeUniforms.uMono.value);
    const gu = this.gradePass.uniforms;
    gu.uSaturation.value = gr.saturation;
    gu.uContrast.value = gr.contrast;
    gu.uLift.value = gr.lift;
    gu.uVignette.value = gr.vignette;
    gu.uGrain.value = grainFor(s.night, colorModeUniforms.uMono.value); // ROUND 114
    this.applyStreetGlow();
    if (this.buildingUniforms) this.buildingUniforms.uNight.value = s.night;
    // OVERHAUL PHASE 8 (§20): lamps come on earlier under dark weather.
    const lampNight = Math.min(1, s.night + this.weather.lampBoost() * (1 - s.night) * 0.55);
    if (this.lampBulbs) {
      this.lampBulbs.visible = lampNight > 0.35;
      // Detail Round 5: bulbs warm up with dusk instead of snapping to
      // full brightness (the ground pools already ramp the same way).
      const warm = THREE.MathUtils.smoothstep(lampNight, 0.35, 0.8);
      (this.lampBulbs.material as THREE.MeshBasicMaterial).color.setRGB(0.3 + 3.7 * warm, 0.22 + 2.58 * warm, 0.12 + 1.28 * warm);
    }
    if (this.lampPools) {
      this.lampPools.visible = lampNight > 0.3;
      // Wet streets throw lamp light back (rainy-street reference).
      (this.lampPools.userData.material as THREE.ShaderMaterial).uniforms.uIntensity.value = THREE.MathUtils.smoothstep(lampNight, 0.3, 0.8) * (this.colorMode === 'real' ? 0.75 : 0.45) * (1 + this.weather.wet * 0.7);
    }
    this.parkLampPools = this.parkLampPools.filter((p) => this.inScene(p));
    for (const p of this.parkLampPools) {
      p.visible = s.night > 0.3;
      (p.userData.material as THREE.ShaderMaterial).uniforms.uIntensity.value = THREE.MathUtils.smoothstep(s.night, 0.3, 0.8) * (this.colorMode === 'real' ? 0.75 : 0.45) * (1 + this.weather.wet * 0.7);
    }
    if (this.buildingUniforms) this.buildingUniforms.uLit.value = litShare(localHour);
    this.traffic?.setHour(localHour);
    this.people?.setHour(localHour);
    this.traffic?.setNight(s.night);
    for (const c of this.worldChunks.values()) {
      for (const u of c.uniforms) { u.uNight.value = s.night; u.uLit.value = litShare(localHour); }
      const bulbs = c.group.getObjectByName('lampBulbs');
      if (bulbs) bulbs.visible = s.night > .35;
    }
    this.recenterWorldLighting();
  }

  private applySky() {
    const sky = monoSky(this.lastSky, colorModeUniforms.uMono.value);
    this.scene.background = sky;
    // ROUND 95 (natureRealism.skyGradient): fog === dome horizon at
    // every hour; the dusty-haze pull is midday-only (dawn/dusk fog
    // takes the warm sky, overcast fog goes grey), and the zenith
    // stays blue-grey at twilight instead of dark orange overhead.
    const grad = skyGradient(sky, this.sunDir.y, this.night, this.cloud, colorModeUniforms.uMono.value);
    const fogCol = new THREE.Color(grad.fog.r, grad.fog.g, grad.fog.b);
    (this.scene.fog as THREE.Fog).color.copy(fogCol);
    const u = this.skyDomeMat.uniforms;
    (u.uZenith.value as THREE.Color).setRGB(grad.zenith.r, grad.zenith.g, grad.zenith.b);
    (u.uHorizon.value as THREE.Color).copy(fogCol);
    (u.uGround.value as THREE.Color).copy(this.hemi.groundColor).multiplyScalar(0.85);
    // Sun glow follows the real sun; fades out as it sets and through the night.
    (u.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    u.uSunAmt.value = sunDiscAmount(this.sunDir.y, this.night, this.cloud); // ROUND 92: cloud hides the disc
    // REALISM ROUND 3: stars follow the night factor.
    u.uNight.value = this.night;
    // REALISM ROUND 5: moon disc follows the computed moon (night-gated,
    // phase-scaled, cloud-dimmed like the stars).
    (u.uMoonDir.value as THREE.Vector3).copy(this.moonDir);
    u.uMoonIllum.value = this.moonIllum; // ROUND 95 terminator
    u.uMoonAmt.value = this.night * THREE.MathUtils.smoothstep(this.moonDir.y, -0.02, 0.08) * (1 - this.cloud * 0.85);
    if (this.light) (u.uSunTint.value as THREE.Color).copy(monoSky(this.light.sunColor, colorModeUniforms.uMono.value));
    // ROUND 92: water reflects this exact sky (mono-adjusted).
    visualUniforms.uSkyHorizon.value.copy(fogCol);
    visualUniforms.uSkyZenith.value.copy(u.uZenith.value as THREE.Color);
    const gr = gradeFor(this.night, colorModeUniforms.uMono.value);
    this.gradePass.uniforms.uSaturation.value = gr.saturation;
  }

  setColorMode(mode: ColorMode) {
    if (mode === this.colorMode) return;
    const wasReal = this.colorMode === 'real';
    this.colorMode = mode;
    if (wasReal !== (mode === 'real')) this.applyRealism(mode === 'real');
    this.modeFrom = colorModeUniforms.uMono.value;
    this.modeChangedAt = performance.now();
  }

  /** Switches between the stylised and the physically based look (#19). */
  private applyRealism(on: boolean) {
    // The stylised gradient dome and the scattering sky never show together.
    this.skyDome.visible = !on;
    if (on) {
      this.realism.apply(this.city);
      if (this.traffic) this.realism.apply(this.traffic.group);
      applyFwuTextures(this.city); // re-attach FWU maps to swapped materials
      this.realism.update(this.scene, this.sunDir, this.night, this.cloud, this.light, this.moonDir, this.moonIllum);
    } else {
      this.realism.restore();
      this.scene.environment = null;
      this.realism.sky.visible = false;
    }
    this.gtao.enabled = on;
    this.sun.shadow.radius = shadowRadiusFor(this.cloud, this.sunAltDeg, on); // ROUND 116
    this.hemi.intensity = on ? this.hemiBase * 0.15 : this.hemiBase;
    this.renderer.shadowMap.needsUpdate = true;
    // Street glow emissive lives on the material, so re-apply it to the swapped materials.
    this.applyStreetGlow();
    this.prewarmShaders(); // ROUND 143: swapped materials compile on idle, not on the toggle frame
  }

  /**
   * ROUND 143 — shader-compile prewarm. First sight of a material
   * set (first frame after build, entering/leaving real mode) used
   * to compile its GLSL programs inside that frame: a hitch right
   * when the user acts. compileAsync (KHR_parallel_shader_compile
   * where available) moves that work off the frame; scheduling it
   * on idle time keeps even the traversal out of the toggle frame,
   * and prewarmDecision dedupes mode flapping. Fire-and-forget:
   * a failed prewarm only means the old first-frame compile.
   * Zero new tris/calls; rendering output unchanged.
   */
  private prewarmShaders() {
    const decision = prewarmDecision(
      this.prewarmState,
      `mode:${this.colorMode === 'real' ? 'real' : 'stylised'}`,
      performance.now(),
      // No parallel compile = compileAsync blocks the main thread;
      // prewarmDecision then holds (weak-GPU safety, R143 bench).
      this.renderer.extensions.has('KHR_parallel_shader_compile'),
    );
    this.prewarmState = decision.state;
    if (!decision.run) return;
    const compile = () => {
      try {
        void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
      } catch { /* prewarm is best-effort only */ }
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    };
    if (idleWindow.requestIdleCallback) idleWindow.requestIdleCallback(compile, { timeout: 2000 });
    else window.setTimeout(compile, 0);
  }

  /** Warm sodium glow on streets after dark (dimmer in the realistic view, which has less ambient light). */
  private applyStreetGlow(root: THREE.Object3D = this.city) {
    // Lamp pools carry most of the street light now; keep only a faint overall tint.
    const k = this.night * (this.colorMode === 'real' ? 0.1 : 0.35);
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
      if (!Array.isArray(m) && m?.userData?.streetGlow) m.emissive.setRGB(0.32, 0.17, 0.06).multiplyScalar(k * m.userData.streetGlow);
    });
  }

  get currentColorMode() {
    return this.colorMode;
  }

  /** Selects a visible place label, building, or ground point at a screen position. */
  pick(clientX: number, clientY: number, closeUp = false): Building | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const namedLabel = this.labels.find(label => {
      if (label.kind === 'destination' || !label.el.isConnected || label.el.style.display === 'none') return false;
      const box = label.el.getBoundingClientRect();
      return clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
    });
    if (namedLabel) {
      const distance = namedLabel.kind === 'road' ? 110 : 75;
      if (namedLabel.building) {
        const chunk = [...this.worldChunks.values()].find(c => c.buildingById.has(namedLabel.building!.id));
        const ids = chunk?.buildingIds ?? this.buildingIds;
        this.select(ids.indexOf(namedLabel.building.id), chunk?.id);
        this.focusBuilding(namedLabel.building, closeUp);
        this.onPick?.(namedLabel.building);
        this.onPlacePick?.(null);
      } else {
        this.select(-1);
        this.focusPoint(namedLabel.pos, closeUp ? Math.max(24, distance * 0.52) : distance);
        this.onPick?.(null);
        this.onPlacePick?.({ name: namedLabel.name, kind: namedLabel.kind === 'road' ? 'road' : 'poi' });
      }
      return null;
    }
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    // Exact buildings carry the id per vertex, prototype instances per instance (#22).
    const candidates = [...this.buildingPickMeshes, ...[...this.worldChunks.values()].flatMap(c => c.pickMeshes)];
    const hit = this.raycaster.intersectObjects(candidates.filter(o => o.visible), false)[0];
    const bidAttr = (hit?.object as THREE.Mesh | undefined)?.geometry.getAttribute('aBid');
    const bid = !hit || !bidAttr ? -1 : hit.instanceId !== undefined ? Math.round(bidAttr.getX(hit.instanceId)) : hit.face ? Math.round(bidAttr.getX(hit.face.a)) : -1;
    const owner = hit ? this.worldPickOwners.get(hit.object) : undefined;
    const b = bid >= 0 ? (owner ? owner.buildingById.get(owner.buildingIds[bid]) : this.buildingById.get(this.buildingIds[bid])) ?? null : null;
    this.select(b ? bid : -1, owner?.id);
    if (b) this.focusBuilding(b, closeUp);
    else {
      const ground = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (ground) this.focusPoint(ground, closeUp ? 48 : 95);
    }
    this.onPick?.(b);
    this.onPlacePick?.(null);
    return b;
  }

  select(bid: number, worldChunkId?: string) {
    if (this.buildingUniforms) this.buildingUniforms.uSelected.value = worldChunkId ? -1 : bid;
    for (const c of this.worldChunks.values()) for (const u of c.uniforms) u.uSelected.value = c.id === worldChunkId ? bid : -1;
  }

  /** Colour buildings by where their height comes from (#3). */
  setSourceView(on: boolean) {
    this.sourceView = on;
    if (this.buildingUniforms) this.buildingUniforms.uSourceView.value = on ? 1 : 0;
    for (const c of this.worldChunks.values()) for (const u of c.uniforms) u.uSourceView.value = on ? 1 : 0;
  }

  setCloud(c: number) {
    // Real-weather feed: adopt the reported cover as the weather
    // system's cloud channel (state follows, transitions ease).
    const cover = Math.min(1, Math.max(0, c));
    this.weather.set(cover > 0.45 ? 'cloudy' : 'clear');
    this.weather.cloud = cover;
    this.cloud = cover;
  }

  /** OVERHAUL PHASE 8 (§20): user weather control + auto cycle. */
  setWeather(state: WeatherState, auto = false) {
    this.weather.set(state, auto);
  }

  setRain(on: boolean) {
    this.weather.set(on ? 'rain' : 'clear');
  }

  /** Pooled camera-local rain: one Points draw, created once,
   * hidden when dry so the clear-day bench is untouched. */
  private ensureRain() {
    if (this.rain) return;
    const n = 6000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 160;
      pos[i * 3 + 1] = Math.random() * 90;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // ROUND 95: streak-sprite shader (tapered, wind-slanted) over
    // the same pooled points — rain reads as falling streaks, not
    // round dots. Same one draw call, hidden when dry.
    this.rain = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uSize: { value: 1.1 }, uOpacity: { value: 0 },
        uSlant: { value: 0 }, uTint: { value: new THREE.Color('#cfe3ff') },
      },
      vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT,
    }));
    this.rain.name = 'rain';
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  /** Round 81 pooled cloud layer: 48 soft instanced puffs (one
   *  draw) + matching ground cloud-shadow instances (one draw),
   *  drifting with the wind. Shader-free, no volumetric claim;
   *  created lazily and hidden under a clear sky (bench-safe). */
  private ensureClouds() {
    if (this.cloudLayer) return;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    // ROUND 95: seeded multi-lobe puff (was one radial-gradient
    // disc — 48 identical soft ellipses). Overlapping lobes with
    // varied alpha break the edge and give internal value; the
    // flatter vertical spread reads as a cloud deck, not a ball.
    for (const lobe of cloudLobes(95)) {
      const cx = lobe.x * size, cy = lobe.y * size, r = lobe.r * size;
      const grad = g.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
      grad.addColorStop(0, `rgba(255,255,255,${lobe.a.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(255,255,255,${(lobe.a * 0.45).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false,
    });
    const n = 48;
    this.cloudLayer = new THREE.InstancedMesh(geo, mat, n);
    this.cloudLayer.name = 'cloud-layer';
    this.cloudLayer.frustumCulled = false;
    this.cloudLayer.renderOrder = 4;
    const shadowMat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false,
      color: '#1c2733', polygonOffset: true, polygonOffsetFactor: -2,
    });
    this.cloudShadow = new THREE.InstancedMesh(geo, shadowMat, n);
    this.cloudShadow.name = 'cloud-shadow';
    this.cloudShadow.frustumCulled = false;
    this.cloudShadow.renderOrder = 1;
    // Deterministic scatter (seeded LCG — no spawn RNG touched).
    let seed = 81;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    this.cloudPuffs = Array.from({ length: n }, () => ({
      x: (rnd() - 0.5) * 2600, y: 250 + rnd() * 110,
      z: (rnd() - 0.5) * 2600, scale: 260 + rnd() * 380, rot: rnd() * Math.PI,
    }));
    // ROUND 95 per-puff value tint so neighbours differ (instance
    // colour multiplies the shared material colour; shadow layer
    // keeps its flat dark tone).
    const tintCol = new THREE.Color();
    this.cloudPuffs.forEach((puff, i) => {
      const t = cloudTint(i * 7 + puff.scale);
      this.cloudLayer!.setColorAt(i, tintCol.setRGB(t, t, Math.min(1, t * 1.02)));
    });
    if (this.cloudLayer.instanceColor) this.cloudLayer.instanceColor.needsUpdate = true;
    this.cloudLayer.visible = false;
    this.cloudShadow.visible = false;
    this.scene.add(this.cloudLayer, this.cloudShadow);
  }

  /** Round 81 gust dust/leaves: one pooled Points draw near the
   *  camera, only in strong dry wind (hidden otherwise). */
  private ensureDust() {
    if (this.dust) return;
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 120;
      pos[i * 3 + 1] = Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({
      color: '#c9b896', size: 0.5, transparent: true, opacity: 0, depthWrite: false,
      map: softParticleTexture(),
    }));
    this.dust.name = 'gust-dust';
    this.dust.frustumCulled = false;
    this.dust.visible = false;
    this.scene.add(this.dust);
  }

  /**
   * Live speeds from Google Routes (#11): one route along each of the longest main roads (up to
   * `maxRoutes`), matched onto every road of the model. Returns how many roads got a reading.
   */
  async applyGoogleTraffic(key: string, maxRoutes = 16, signal?: AbortSignal): Promise<number> {
    const { routeTraffic, matchRoad } = await import('../data/googleTraffic');
    const t = this.traffic, proj = this.proj;
    if (!t || !proj) return 0;
    const major = t.paths
      .filter((p) => ['motorway', 'primary', 'secondary', 'tertiary'].includes(p.road.cls) && p.length > 120)
      .sort((a, b) => b.length - a.length)
      .slice(0, maxRoutes);
    const pieces: { speed: import('../data/googleTraffic').Speed; line: [number, number][] }[] = [];
    for (const p of major) {
      const got = await routeTraffic(proj.unproject(...p.pts[0]), proj.unproject(...p.pts[p.pts.length - 1]), key, signal);
      for (const x of got) pieces.push({ speed: x.speed, line: x.line.map((q) => proj.project(q)) });
    }
    const speeds = new Map<number, number>();
    t.paths.forEach((p, i) => {
      if (p.road.cls === 'path' || p.road.cls === 'service') return;
      const r = matchRoad(p.pts, pieces);
      if (r !== null) speeds.set(i, r);
    });
    t.setObserved(speeds, 'Google');
    return speeds.size;
  }

  setTrafficOverlay(v: boolean) {
    this.traffic?.setOverlayVisible(v);
  }

  get trafficStats() {
    return this.traffic?.stats ?? { vehicles: 0, segments: 0, flow: 1, people: 0, byKind: {} as Record<string, number>, observed: 0 };
  }

  setPixelMode(on: boolean) {
    this.pixelMode = on;
    this.renderer.domElement.classList.toggle('pixelated', on);
    this.resize();
  }

  /** Render-quality setting (Quality Round 2): pixel-ratio policy, see QualityMode. */
  setQuality(quality: QualityMode) {
    // Stage 8: unknown preset names fall back instead of sticking.
    if (!['low', 'medium', 'high', 'ultra', 'auto'].includes(quality)) quality = 'high';
    this.quality = quality;
    // OVERHAUL PHASE 8 (§28): presets scale pixel cap, shadow
    // resolution, scatter and traffic density. Jump straight to the
    // preset's resting ratio; dynamic scaling adapts from there.
    const preset = presetFor(quality);
    this.pixelRatio = Math.min(this.maxPixelRatio, preset.pixelCap);
    const shadowSize = Math.min(preset.shadowSize, MOBILE ? 1024 : 4096);
    if (this.sun.shadow.mapSize.x !== shadowSize) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      const sb = shadowBiasFor(this.shadowExtentState || 280, shadowSize);
      this.sun.shadow.bias = sb.bias;
      this.sun.shadow.normalBias = sb.normalBias;
      this.renderer.shadowMap.needsUpdate = true;
    }
    // ROUND 89: texture anisotropy/detail follow the preset. Ultra
    // (pixelCap 2 × renderScale up to 1.5, backing store capped 2.5×)
    // is the 4K-output path on a 1080p-class display; textures
    // themselves are 512–768² (honest, see R89 QC).
    // item 4: parallax occlusion only on desktop at high/ultra (preset.pom);
    // mobile keeps the bump-only pipeline to protect the fill-rate budget.
    setTextureQuality(Math.min(preset.anisotropy, this.renderer.capabilities.getMaxAnisotropy()), preset.texDetail, MOBILE ? 0 : preset.pom);
    this.trafficScale = preset.trafficScale;
    this.traffic?.setDensityScale(this.trafficScale);
    if (!preset.ao) this.gtao.enabled = false;
    else if (this.colorMode === 'real') this.gtao.enabled = true;
    this.resize();
  }

  getQuality(): QualityMode {
    return this.quality;
  }

  /** Round 80 settings: render-resolution multiplier (0.5–1.5)
   *  on top of the quality preset's pixel ratio. */
  setRenderScale(scale: number) {
    this.renderScale = Number.isFinite(scale) ? Math.min(1.5, Math.max(0.5, scale)) : 1;
    this.resize();
  }

  /** Round 80 settings: shadows on/off. Toggling the shadow map
   *  needs a material refresh so shaders rebuild without it. */
  setShadowsEnabled(on: boolean) {
    if (this.renderer.shadowMap.enabled === on) return;
    this.renderer.shadowMap.enabled = on;
    this.renderer.shadowMap.needsUpdate = true;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.material) {
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
          .forEach((m) => { m.needsUpdate = true; });
      }
    });
  }

  /** Round 80 world-event NPC reaction hook: nearby rigged cast
   *  look toward / step back from the event spot (existing horn
   *  reaction); returns how many reacted. R82 deepens this. */
  eventReaction(x: number, z: number): number {
    // ROUND 82: crowd walkers route to the event and dwell there;
    // the rigged cast turns toward it and chats. Capped both sides.
    const crowd = this.traffic?.attendEvent(x, z) ?? 0;
    const cast = this.people?.eventReaction(x, z) ?? 0;
    return crowd + cast;
  }

  /** Current render state for QA/bench reporting (Quality Round 2). */
  renderQualityInfo() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return {
      quality: this.quality,
      pixelRatio: this.renderer.getPixelRatio(),
      maxPixelRatio: this.maxPixelRatio,
      devicePixelRatio: window.devicePixelRatio || 1,
      drawingBuffer: [size.x, size.y] as [number, number],
      msaaSamples: this.composer.renderTarget1.samples,
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(),
    };
  }

  /**
   * The camera as a MapLibre camera (centre, zoom, pitch, bearing) for the same field of view and
   * viewport height, so the globe can take over seamlessly (#29). `pose` defaults to the current one.
   */
  mapPose(pose = this.saveView()) {
    if (!this.proj) return null;
    const off = pose.pos.clone().sub(pose.target);
    const d = off.length();
    const [lon, lat] = this.proj.unproject(pose.target.x, pose.target.z);
    const h = this.container.clientHeight || 1;
    const fov = (this.camera.fov * Math.PI) / 180;
    const mpp = (d * 2 * Math.tan(fov / 2)) / h;
    const zoom = Math.log2((2 * Math.PI * 6378137 * Math.cos((lat * Math.PI) / 180)) / (512 * mpp));
    const bearing = ((Math.atan2(-off.x, off.z) * 180) / Math.PI + 360) % 360;
    const pitch = (Math.acos(off.y / d) * 180) / Math.PI;
    return { lon, lat, zoom, pitch, bearing, fov: this.camera.fov };
  }

  /** Inverse of mapPose(): put the 3D camera where a MapLibre camera is. */
  applyMapPose(p: { lon: number; lat: number; zoom: number; pitch: number; bearing: number }) {
    if (!this.proj) return;
    const [x, z] = this.proj.project([p.lon, p.lat]);
    const h = this.container.clientHeight || 1;
    const fov = (this.camera.fov * Math.PI) / 180;
    const mpp = (2 * Math.PI * 6378137 * Math.cos((p.lat * Math.PI) / 180)) / (512 * 2 ** p.zoom);
    const d = (mpp * h) / (2 * Math.tan(fov / 2));
    const b = (p.bearing * Math.PI) / 180, t = (p.pitch * Math.PI) / 180;
    // The globe takes the camera far beyond the usual zoom limit.
    this.controls.maxDistance = Infinity;
    this.controls.maxPolarAngle = Math.PI / 2;
    this.controls.target.set(x, 0, z);
    this.camera.position.set(x - Math.sin(b) * Math.sin(t) * d, Math.cos(t) * d, z + Math.cos(b) * Math.sin(t) * d);
    this.camera.far = Math.max(20000, d * 3);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Puts back a saved camera exactly. */
  restoreView(v: { pos: THREE.Vector3; target: THREE.Vector3 }) {
    this.camera.position.copy(v.pos);
    this.controls.target.copy(v.target);
    this.camera.far = 20000;
    this.controls.maxDistance = Math.max(this.size.width, this.size.depth) * 3;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Current camera pose, to come back to it later (space view, #24). */
  saveView() {
    return { pos: this.camera.position.clone(), target: this.controls.target.clone() };
  }

  /** Smoothly moves the camera (ease in-out). */
  animateCamera(pos: THREE.Vector3, target: THREE.Vector3, ms: number): Promise<void> {
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    const start = performance.now();
    return new Promise((done) => {
      const step = () => {
        const k = Math.min(1, (performance.now() - start) / ms);
        const e = smootherstep(k);
        this.camera.position.lerpVectors(p0, pos, e);
        this.controls.target.lerpVectors(t0, target, e);
        this.controls.update();
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      step();
    });
  }

  /** Straight up above the model, for the take-off into space. */
  get skyPose() {
    const ext = Math.max(this.size.width, this.size.depth);
    return { pos: new THREE.Vector3(this.controls.target.x, ext * 4, this.controls.target.z + 0.01), target: this.controls.target.clone() };
  }

  resetView() {
    const ext = Math.max(this.size.width, this.size.depth);
    // Merge: re-evaluate detail-tier hysteresis from the fitted
    // framing, not the pre-build camera near the origin (which left
    // every detail mesh visible at the 878 m bench framing).
    this.detailNearState = false;
    this.detailSmallState = false;
    this.detailApplied = new WeakMap();
    this.controls.target.set(0, 0, 0);
    // Default: looking from the south-east, ~50° tilt like a diorama.
    this.camera.position.set(ext * 0.55, ext * 0.72, ext * 0.62);
    this.controls.update();
  }

  topView() {
    const ext = Math.max(this.size.width, this.size.depth);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0, ext * 1.4, 0.01);
    this.controls.update();
  }

  zoom(factor: number) {
    const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor);
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }

  rotate(deg: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }

  /** Camera bearing (deg from north, clockwise) and tilt from vertical (deg). */
  get view() {
    const off = this.camera.position.clone().sub(this.controls.target);
    const bearing = ((Math.atan2(-off.x, off.z) * 180) / Math.PI + 360) % 360;
    const tilt = (Math.acos(off.y / off.length()) * 180) / Math.PI;
    return { bearing, tilt };
  }

  async exportGLB(): Promise<Blob> {
    const exporter = new GLTFExporter();
    let root: THREE.Object3D = this.city;
    if (this.colorMode === 'mono') {
      root = this.city.clone(true);
      bakeMono(root);
    }
    // Rendering distance must not silently remove distant buildings from the exported model.
    const result = await exporter.parseAsync(root, { binary: true, onlyVisible: false });
    return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  }

  screenshot(): string {
    // Render in this same task so the canvas buffer is still valid to read back
    // (the renderer does not preserve it between frames).
    this.composer.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Keep barrier and prop ownership independent of streamed section residency. */
  private registerPark(data:CityData,parkGroup:THREE.Group|null,resetWatch:boolean,includeProps=false){
    if(resetWatch){this.parkGateWatch=[];this.parkCollisions.clear();}
    if(parkGroup&&this.proj){
      const base=centralParkColliders(data,this.proj);
      if(includeProps)base.push(...collectPropColliders(parkGroup));
      this.parkCollisions.register(parkGroup,base,centralParkGateBands(data,this.proj));
      this.parkGateWatch.push({group:parkGroup,sig:''});
      // Warm pools under the park's own lamps so its paths glow at dusk
      // like the streets do (bulbs sit at instance origin, hence height 0).
      const parkBulbs=parkGroup.getObjectByName('detail-park-lamp-bulbs') as THREE.InstancedMesh|undefined;
      if(parkBulbs){const pools=createLampPools(parkBulbs,0,0.55);parkGroup.add(pools);this.parkLampPools.push(pools);}
    }
    this.syncParkColliders();
  }
  private registerSceneProps(root:THREE.Object3D){
    this.parkCollisions.register(root,collectPropColliders(root),[]);this.syncParkColliders();
  }
  private scheduleSceneProps(root: THREE.Object3D, data: CityData) {
    const collect = () => {
      if (this.data !== data || !this.inScene(root)) return;
      this.registerSceneProps(root);
    };
    const idleWindow = window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number };
    if (idleWindow.requestIdleCallback) idleWindow.requestIdleCallback(collect, { timeout: 1200 });
    else window.setTimeout(collect, 0);
  }
  private syncParkColliders(group?:THREE.Object3D,sig=''){
    if(group)this.parkCollisions.gateState(group,sig);
    this.exploration.setExtraColliders(this.parkCollisions.colliders());
  }

  private inScene(obj: THREE.Object3D): boolean {
    let o: THREE.Object3D | null = obj;
    while (o.parent) o = o.parent;
    return o === this.scene;
  }

  /** item 3: live reflections only pay off close up, in the realistic view,
   * on a desktop GPU at high/ultra — elsewhere the static sky IBL is kept. */
  private reflectionsWanted(): boolean {
    return this.colorMode === 'real'
      && this.exploration.mode !== 'map'
      && !MOBILE
      && (this.quality === 'high' || this.quality === 'ultra');
  }

  /**
   * item 3: refresh the live environment reflection, or hand the scene back its
   * static sky IBL when reflections are not wanted (map mode, stylised view,
   * mobile, low quality). The manager is created on first use so the GPU targets
   * cost nothing until reflections actually run.
   */
  /**
   * item 10: point the god-ray pass at the sun and set its strength, or disable
   * it (zero GPU cost) when the sun is down, behind the camera, off screen, or
   * washed out by night/rain. Desktop high/ultra only.
   */
  private updateGodRays(): void {
    if (MOBILE || (this.quality !== 'high' && this.quality !== 'ultra')) {
      this.godRays.enabled = false;
      return;
    }
    const intensity = godRayIntensityFor(this.sunDir.y, this.night, this.weather.rain);
    const sun = sunScreenPosition(this.camera, this.sunDir);
    if (intensity <= 0.001 || !sun.onScreen) {
      this.godRays.enabled = false;
      return;
    }
    this.godRays.enabled = true;
    const u = this.godRays.uniforms;
    u.uSun.value.set(sun.x, sun.y);
    u.uIntensity.value = intensity;
    (u.uTint.value as THREE.Color).copy(this.light.sunColor);
  }

  /**
   * item 9: drive the heat-haze shimmer, or disable it (pixel-identical) when it
   * is not a clear, hot midday. Desktop high/ultra only.
   */
  private updateHeatHaze(now: number): void {
    if (MOBILE || (this.quality !== 'high' && this.quality !== 'ultra')) {
      this.heatHaze.enabled = false;
      return;
    }
    const intensity = heatHazeIntensityFor(this.sunDir.y, this.night, this.weather.rain);
    if (intensity <= 0.001) {
      this.heatHaze.enabled = false;
      return;
    }
    this.heatHaze.enabled = true;
    // The hot boundary layer sits on the ground plane: place the shimmer band
    // at the horizon line for the current camera pitch and FOV.
    const dir = this.camera.getWorldDirection(this.camDirTmp);
    const pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    const fov = THREE.MathUtils.degToRad((this.camera as THREE.PerspectiveCamera).fov);
    this.heatHaze.uniforms.uTime.value = now * 0.001;
    this.heatHaze.uniforms.uIntensity.value = intensity;
    this.heatHaze.uniforms.uHorizon.value = heatHazeHorizonUv(pitch, fov);
    this.heatHaze.uniforms.uAspect.value = (this.camera as THREE.PerspectiveCamera).aspect;
  }

  /**
   * item 11: camera-velocity motion blur. Reconstructs this frame's screen-space
   * look-rotation (yaw/pitch) and forward travel from the camera's world basis,
   * blurs the frame along that motion and zoom-blurs when flying forward, and
   * disables the pass (zero cost) when the camera is near-still. Honours
   * prefers-reduced-motion; desktop high/ultra only. Deltas are normalised by
   * dt inside motionBlurParams, so the strength does not depend on frame rate.
   */
  private updateMotionBlur(dt: number): void {
    if (MOBILE || REDUCED_MOTION || (this.quality !== 'high' && this.quality !== 'ultra')) {
      this.motionBlur.enabled = false;
      // Keep prev state current so re-enabling later does not spike a huge delta.
      this.camera.getWorldDirection(this.prevCamDir);
      this.prevCamPos.copy(this.camera.position);
      return;
    }
    const cur = this.camera.getWorldDirection(this.camDirTmp); // normalized
    if (!this.motionPrimed) {
      // First frame: just record state so a cold prev doesn't flash a blur.
      this.motionPrimed = true;
      this.motionBlur.enabled = false;
      this.prevCamDir.copy(cur);
      this.prevCamPos.copy(this.camera.position);
      return;
    }
    this.camRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.camUp.setFromMatrixColumn(this.camera.matrixWorld, 1);
    // Per-frame look-rotation delta projected onto the camera right/up axes.
    const dx = cur.x - this.prevCamDir.x;
    const dy = cur.y - this.prevCamDir.y;
    const dz = cur.z - this.prevCamDir.z;
    const screenDx = dx * this.camRight.x + dy * this.camRight.y + dz * this.camRight.z;
    const screenDy = dx * this.camUp.x + dy * this.camUp.y + dz * this.camUp.z;
    // Per-frame forward travel (metres) along the view direction.
    const px = this.camera.position.x - this.prevCamPos.x;
    const py = this.camera.position.y - this.prevCamPos.y;
    const pz = this.camera.position.z - this.prevCamPos.z;
    const forward = px * cur.x + py * cur.y + pz * cur.z;
    // Teleport / camera cut / mode switch: skip the frame instead of streaking.
    if (dt <= 1e-4 || Math.hypot(dx, dy, dz) > 0.8 || Math.hypot(px, py, pz) > 250) {
      this.motionBlur.enabled = false;
      this.prevCamDir.copy(cur);
      this.prevCamPos.copy(this.camera.position);
      return;
    }
    const p = motionBlurParams(screenDx, screenDy, forward, { reducedMotion: REDUCED_MOTION, dt });
    this.motionBlur.enabled = p.amount > 0;
    if (p.amount > 0) {
      (this.motionBlur.uniforms.uBlur.value as THREE.Vector2).set(p.x, p.y);
      this.motionBlur.uniforms.uZoom.value = p.zoom;
      this.motionBlur.uniforms.uAmount.value = p.amount;
    }
    this.prevCamDir.copy(cur);
    this.prevCamPos.copy(this.camera.position);
  }

  private updateReflections(): void {
    if (this.reflectionsWanted()) {
      if (!this.reflections) {
        this.reflections = new DynamicReflections(this.renderer, {
          faceSize: this.quality === 'ultra' ? 256 : 192,
          everyFrames: this.quality === 'ultra' ? 14 : 22,
        });
      }
      this.reflections.update(this.scene, this.exploration.position ?? this.controls.target);
    } else if (this.reflections?.active) {
      this.reflections.restoreTo(this.scene, this.colorMode === 'real' ? this.realism.environmentTexture : null);
    }
  }

  /**
   * Progressive hydration radii (hysteresis). A streamed tile's heavy detail is
   * built while the player is within HYDRATE_IN of the tile centre and freed
   * past HYDRATE_OUT. The band is wider than the 800 m tile's ~566 m
   * half-diagonal, so the tile you stand on never dehydrates, while a neighbour
   * streams its props in ~200 m before you reach the shared border and drops
   * them again once you leave — "skeleton when you are not there".
   */
  private static readonly HYDRATE_IN = 620;
  private static readonly HYDRATE_OUT = 720;
  private lastDetailHydrate = 0;

  /** Hydrate near tiles' detail and free far tiles' detail (throttled). */
  private updateDetailHydration(now: number): void {
    if (now - this.lastDetailHydrate < 300) return;
    this.lastDetailHydrate = now;
    // Map/aerial view hides all detail by distance anyway, so keep every tile a
    // skeleton there and reclaim the memory.
    const mapMode = this.exploration.mode === 'map';
    const p = this.exploration.position ?? this.controls.target;
    for (const chunk of this.worldChunks.values()) {
      if (chunk.detailDescs === null || chunk.detailBusy) continue; // eager fallback / in-flight
      if (mapMode) { if (chunk.detailHydrated) this.dehydrateChunkDetail(chunk); continue; }
      const dist = Math.hypot(p.x - chunk.group.position.x, p.z - chunk.group.position.z);
      if (!chunk.detailHydrated && dist < CityScene.HYDRATE_IN) void this.hydrateChunkDetail(chunk);
      else if (chunk.detailHydrated && dist > CityScene.HYDRATE_OUT) this.dehydrateChunkDetail(chunk);
    }
  }

  /** Free a tile's detail from CPU+GPU, keeping only its serialized descriptors. */
  private dehydrateChunkDetail(chunk: WorldSceneChunk): void {
    if (!chunk.detailHydrated) return;
    // Release realism's per-subtree material tracking before disposal (same
    // order removeWorldChunk uses for the whole tile).
    if (this.colorMode === 'real') this.realism.release(chunk.detailGroup);
    for (const o of [...chunk.detailGroup.children]) {
      chunk.detailGroup.remove(o);
      disposeSubtree(o);
    }
    this.parkCollisions.remove(chunk.detailGroup);
    this.syncParkColliders();
    chunk.details = [];
    chunk.detailHydrated = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Rebuild a tile's detail from its retained descriptors and re-run the same
   * post-build processing the skeleton got at attach. Time-sliced; safe if the
   * tile is evicted or moves out of range mid-flight. */
  private async hydrateChunkDetail(chunk: WorldSceneChunk): Promise<void> {
    if (chunk.detailHydrated || chunk.detailBusy || !chunk.detailDescs) return;
    chunk.detailBusy = true;
    try {
      const { group: built } = await deserializeObjectsSliced(chunk.detailDescs, nextFrame, STREAMING_SLICE_MS);
      if (this.worldChunks.get(chunk.id) !== chunk || !chunk.detailDescs) { disposeSubtree(built); return; }
      const added = [...built.children];
      for (const o of added) chunk.detailGroup.add(o);
      // Same chain as a fresh tile: FWU canvas maps, mono/colour patch, realistic
      // materials (real mode), street-glow tint, then freeze the static matrices.
      applyFwuTextures(chunk.detailGroup);
      patchObject(chunk.detailGroup);
      if (this.colorMode === 'real') this.realism.apply(chunk.detailGroup);
      this.applyStreetGlow(chunk.detailGroup);
      freezeStaticTransforms(chunk.detailGroup);
      const bulbs = chunk.detailGroup.getObjectByName('lampBulbs');
      if (bulbs) bulbs.visible = this.night > 0.35;
      // Keep prop collision in step with the hydrated detail.
      chunk.detailGroup.updateWorldMatrix(true, true);
      this.parkCollisions.register(chunk.detailGroup, collectPropColliders(chunk.detailGroup), []);
      this.syncParkColliders();
      chunk.details = added.filter((o) => o.name.startsWith('detail-'));
      chunk.detailHydrated = true;
      this.renderer.shadowMap.needsUpdate = true;
    } finally {
      chunk.detailBusy = false;
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = this.gamePaused ? 0 : (this.smoothedDt = stableDt(this.timer.getDelta(), this.smoothedDt));
    if (this.gamePaused) this.timer.getDelta();
    // ROUND 116 eye adaptation (dark slower than bright).
    // ROUND 119: looking toward the sun constricts the pupil —
    // exposure target dips and a warm veil gathers around the
    // projected sun (sunGlareFor; 0 looking away/overcast/night,
    // mono veil neutral). Eased by adaptExposure, never a snap.
    this.camera.getWorldDirection(this.glareFwd);
    const glare = sunGlareFor(this.glareFwd.dot(this.sunDir), this.sunAltDeg, this.cloud, this.night);
    if (dt > 0) this.renderer.toneMappingExposure = adaptExposure(this.renderer.toneMappingExposure, this.exposureTarget * glare.exposureMul, dt);
    const gu119 = this.gradePass.uniforms;
    gu119.uGlare.value = glare.veil;
    gu119.uGlareWarm.value = 1 - colorModeUniforms.uMono.value;
    gu119.uAspect.value = this.camera.aspect || 1;
    if (glare.veil > 0.0001) {
      this.glareSun.copy(this.camera.position).addScaledVector(this.sunDir, 1000).project(this.camera);
      gu119.uGlarePos.value.set(
        Math.min(1.5, Math.max(-0.5, (this.glareSun.x + 1) / 2)),
        Math.min(1.5, Math.max(-0.5, (this.glareSun.y + 1) / 2)),
      );
    }
    if (this.exploration.mode === 'map') this.controls.update();
    else { this.exploration.setNightFactor(this.night); this.exploration.setHour(this.localHour); this.exploration.update(dt); }
    // Central Park gates: swing for whoever is near, and keep the gate
    // colliders in step with the leaves.
    if (this.parkGateWatch.length) {
      const player = this.exploration.position ?? this.camera.position;
      for (const entry of [...this.parkGateWatch]) {
        if(!this.inScene(entry.group)){this.parkGateWatch.splice(this.parkGateWatch.indexOf(entry),1);this.parkCollisions.remove(entry.group);this.syncParkColliders();continue;}
        const sig = updateParkGates(entry.group, player, dt);
        if (sig !== entry.sig) { entry.sig = sig; this.syncParkColliders(entry.group,sig); }
      }
    }
    // OVERHAUL PHASE 2: NPCs notice the walking player; the greet
    // prompt appears only while someone is in talking range.
    if (this.people) {
      const p = this.exploration.mode === 'walk' ? this.exploration.position : null;
      this.people.setPlayer(p ? { x: p.x, z: p.z } : null);
      if (p) {
        const at = { x: p.x, z: p.z };
        const rigged = this.people.nearestTalk(at);
        const crowd = this.traffic?.nearestWalkerTalk(at);
        const near = rigged && crowd ? (rigged.distance <= crowd.distance ? rigged : crowd) : rigged ?? crowd;
        this.exploration.setTalkPrompt(near?.prompt ?? '');
      } else this.exploration.setTalkPrompt('');
      this.people.update(dt, this.camera.position);
    }
    this.cameo?.update(dt, this.camera.position);
    if (this.flight && !this.gamePaused) this.stepFlight(performance.now());
    // Ease towards the target colour mode over ~300 ms of wall-clock time (frame-rate independent).
    const u = colorModeUniforms.uMono;
    const target = this.colorMode === 'mono' ? 1 : 0;
    if (u.value !== target) {
      const t = Math.min(1, (performance.now() - this.modeChangedAt) / 300);
      u.value = this.modeFrom + (target - this.modeFrom) * t;
      this.applySky();
    }
    const player=this.exploration.position,mode=this.exploration.mode;
    // OVERHAUL PHASE 5 (§2): player ground speed so pedestrians can
    // react to a fast vehicle; H honks (NPCs look / step back).
    let playerSpeed=0;
    if(player&&this.prevPlayerPos&&dt>0){
      playerSpeed=Math.min(30,Math.hypot(player.x-this.prevPlayerPos.x,player.z-this.prevPlayerPos.z)/dt);
    }
    this.prevPlayerPos=player?{x:player.x,z:player.z}:null;
    const groundPlayer=player&&['walk','bike','tuktuk','race','drive'].includes(mode)?{x:player.x,z:player.z,y:player.y,radius:mode==='tuktuk'?.9:mode==='bike'?.45:(mode==='race'||mode==='drive')?1:.35,speed:playerSpeed}:undefined;
    // OVERHAUL PHASE 8 (§20): weather channels ease; cloud feeds
    // lighting (throttled re-apply), wet feeds road sheen/grip,
    // wind feeds crown sway + helicopter, rain/fog feed lamps.
    const strikes = this.weather.update(dt);
    this.cloud = this.weather.cloud;
    this.wet = this.weather.wet;
    // Round 81: gust-scaled sway (trees/grass/signboard planting
    // share the uWind patch; R83 deepens vegetation wind).
    visualUniforms.uWind.value = Math.min(1.15, this.weather.wind * this.weather.gust);
    this.exploration.setWeather(this.weather.wet, this.weather.heliWind(),
      this.weather.stormFactor(), this.weather.turbulenceFactor(),
      this.weather.swimCurrentFactor(),
      this.weather.rain, this.weather.wind, this.weather.gust);
    // Round 83: NPC footprints near the player (throttled feed;
    // prints land only on soft/wet ground inside explore).
    if (player && this.traffic && mode !== 'map') {
      this.npcStepAcc += dt;
      if (this.npcStepAcc >= 0.12) {
        this.exploration.noteNpcSteps(
          this.traffic.nearbyWalkers(player.x, player.z, 42, 22), this.npcStepAcc);
        this.npcStepAcc = 0;
      }
    }
    // Round 81 lightning: capped sky/ambient flash (real mode
    // gets the hemisphere lift; the dome uniform covers
    // colour/mono) + distance-delayed thunder, panned by bearing.
    this.skyDomeMat.uniforms.uFlash.value = this.weather.flash;
    this.hemi.intensity = (this.colorMode === 'real' ? this.hemiBase * 0.15 : this.hemiBase)
      + this.weather.flash * 0.9;
    for (const strike of strikes) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const heading = Math.atan2(-dir.x, -dir.z);
      const pan = Math.sin(strike.bearingRad - heading);
      this.worldAudio?.thunder(strike.distanceM, strike.thunderDelayS, pan);
    }
    // Round 81 lamp power dip after a near strike (single smooth
    // dip, never a strobe): scale the ground pools back up as the
    // dip timer decays; setTime re-bases the value on time change.
    if (this.lampPools?.visible) {
      const flicker = lampFlickerFactor(this.weather.powerDip);
      (this.lampPools.userData.material as THREE.ShaderMaterial).uniforms.uIntensity.value =
        THREE.MathUtils.smoothstep(
          Math.min(1, this.night + this.weather.lampBoost() * (1 - this.night) * 0.55), 0.3, 0.8)
        * (this.colorMode === 'real' ? 0.75 : 0.45) * (1 + this.weather.wet * 0.7) * flicker;
    }
    // SMOOTHNESS ROUND: in map mode there is no player focus, so traffic
    // used to integrate every vehicle/walker every frame. Tier by
    // distance from the view centre instead, with radii scaled to the
    // camera distance (zoomed out, far traffic is sub-pixel anyway;
    // zoomed in, the radii shrink to street scale). Drawing unchanged.
    // ROUND 100: true camera position drives vehicle/walker LOD
    // (map mode previously used ground distance to the view centre,
    // so near models drew at bench height for sub-pixel silhouettes).
    if (player) this.traffic?.update(dt,player,groundPlayer,undefined,160,340,this.camera.position);
    else {
      const camDist = this.camera.position.distanceTo(this.controls.target);
      this.traffic?.update(dt,undefined,undefined,this.controls.target,Math.max(160,camDist*0.35),Math.max(340,camDist*0.75),this.camera.position);
    }
    if (this.colorMode === 'real') this.realism.updateCrownLod(this.camera.position);
    this.leafCards.update(this.camera.position);
    this.updateFwuGate(dt, player ? [{ x: player.x, z: player.z }] : []);
    this.helicopter?.update(dt);
    this.birds?.update(dt, this.night, this.weather.wind * this.weather.gust, this.weather.windDirection, this.weather.rain); // R122 wind/rain flight
    this.dogs?.update(dt, this.night, this.weather.rain, Math.max(0, this.sunDir.y) * (1 - this.cloud) * (1 - this.weather.wet)); // R145 rest more night/rain/heat
    this.deer?.update(dt, this.night, this.weather.rain); // R152 graze/alert
    this.wetlandBirds?.update(dt, this.night, this.weather.wind * this.weather.gust, this.weather.windDirection, this.weather.rain); // R152
    this.pin.update(dt, this.camera);
    const now = performance.now();
    if (this.lightDirty && now - this.lastLightUpdate > 120) {
      this.lightDirty = false;
      this.lastLightUpdate = now;
      this.renderer.shadowMap.needsUpdate = true;
      if (this.colorMode === 'real') this.realism.update(this.scene, this.sunDir, this.night, this.cloud, this.light, this.moonDir, this.moonIllum);
    }
    realUniforms.uTime.value = this.timer.getElapsed();
    visualUniforms.uTime.value = realUniforms.uTime.value;
    // REALISM ROUND 10: contact shade stretches away from a low sun
    // (shared uniform, groundAO.ts); star twinkle clock for the dome.
    const [aoSunX, aoSunZ] = sunShadeOffset(this.sunDir.x, this.sunDir.y, this.sunDir.z);
    GROUND_AO_SUN.value.set(aoSunX, aoSunZ);
    this.skyDomeMat.uniforms.uTime.value = realUniforms.uTime.value;
    // REALISM ROUND 6: water glitter follows the sun while it is up and
    // the moon (phase-scaled, dimmer) after dark; cloud dims both.
    if (this.sunDir.y > -0.02) {
      visualUniforms.uGlitterDir.value.copy(this.sunDir);
      visualUniforms.uGlitterAmt.value = THREE.MathUtils.smoothstep(this.sunDir.y, -0.02, 0.08) * (1 - this.cloud * 0.8);
    } else {
      visualUniforms.uGlitterDir.value.copy(this.moonDir);
      visualUniforms.uGlitterAmt.value = this.moonIllum * 0.4 * THREE.MathUtils.smoothstep(this.moonDir.y, -0.02, 0.08) * (1 - this.cloud * 0.8);
    }
    realUniforms.uWet.value += (this.wet - realUniforms.uWet.value) * Math.min(1, dt * 0.5);
    // AAA Stage 6 (A4): same smoothed wetness for colour/mono
    // road puddles + merged-detail wet sheen.
    visualUniforms.uWet.value = realUniforms.uWet.value;
    visualUniforms.uRain.value = this.weather.rain; // ROUND 127 NPC wipers
    this.traffic?.setLampWeather(this.weather.rain, this.weather.fog); // ROUND 129 NPC lamps in rain/fog
    // ROUND 114 environment amounts (envSystems): rainbow/heat on
    // the sky dome (+ real-sky rainbow), mist/fireflies on the
    // ground, grain clock on the grade pass. All 0 outside their
    // windows, so clear midday / deep night looks are unchanged.
    const r114Rainbow = rainbowAmount(this.sunDir.y, visualUniforms.uWet.value, this.cloud, this.night, colorModeUniforms.uMono.value);
    this.skyDomeMat.uniforms.uRainbow.value = r114Rainbow;
    realUniforms.uRainbow.value = r114Rainbow;
    this.skyDomeMat.uniforms.uHeat.value = heatHazeAmount(this.sunDir.y, visualUniforms.uWet.value, this.cloud, this.night);
    visualUniforms.uMist.value = Math.max(
      mistAmount(this.sunDir.y, visualUniforms.uWet.value, this.weather.fog, this.night),
      this.park01 * parkMistAmount(this.parkHabitat, (this.lastTimeDate?.getMonth() ?? 0) + 1,
        this.sunDir.y, visualUniforms.uWet.value, this.weather.fog, this.night)); // R153 park wetland/monsoon mist
    visualUniforms.uFirefly.value = fireflyAmount(this.night, visualUniforms.uWet.value, this.weather.rain);
    // ROUND 140: faint Milky Way on both skies — clear deep
    // night only, washed out by an up bright moon / overcast.
    const r140Milky = milkyWayAmount(this.night, this.cloud, this.moonIllum,
      THREE.MathUtils.smoothstep(this.moonDir.y, -0.02, 0.25));
    this.skyDomeMat.uniforms.uMilky.value = r140Milky;
    realUniforms.uMilky.value = r140Milky;
    // ROUND 135 people heat: squint/sweat amounts + sun direction
    // for the crowd cloth shader and cast eyelids.
    const heat135 = heatResponseFor(this.sunDir.y, visualUniforms.uWet.value, this.cloud, this.night, this.weather.rain);
    visualUniforms.uHeatSquint.value = heat135.squint;
    visualUniforms.uHeatSweat.value = heat135.sweat;
    visualUniforms.uPeopleSunDir.value.copy(this.sunDir);
    this.gradePass.uniforms.uTime.value = realUniforms.uTime.value;
    // REALISM ROUND 7: ambient-audio environment feed (~2 Hz, only
    // while the sound runs — a single boolean check when off, so the
    // bench is unaffected). Water proximity from the camera XZ to the
    // nearest precomputed waterway segment: full at the bank, fading
    // to none at 300 m (a gentle town-scale reach, documented choice).
    // Day factor from the existing night state.
    // R153 park context (500 ms, only when protected data loaded).
    if (now - this.lastParkCtxAt > 500) {
      this.lastParkCtxAt = now;
      if (this.proj && this.data?.protectedAreas?.length) {
        const pos = this.proj.unproject(this.camera.position.x, this.camera.position.z);
        this.park01 = insideProtected(pos, this.data.protectedAreas) ? 1 : 0;
        this.parkHabitat = this.park01 ? habitatAtPoint(pos, this.data.areas) : null;
      } else { this.park01 = 0; this.parkHabitat = null; }
    }
    if (this.ambientAudio?.running && now - this.lastAudioEnvAt > 500) {
      this.lastAudioEnvAt = now;
      const dist = this.nearestWaterDistance(this.camera.position.x, this.camera.position.z);
      const waterProximity = Number.isFinite(dist) ? Math.max(0, Math.min(1, 1 - dist / 300)) : 0;
      // REALISM ROUND 9: camera height (0 at street level, full at
      // ~120 m — fly/helicopter altitude) shapes wind/nature gains.
      const altitude = Math.max(0, Math.min(1, this.camera.position.y / 120));
      // REALISM ROUND 10: camera travel speed (full at 25 m/s —
      // fast fly/race pace) adds rushing air to the wind layer.
      const dtS = Math.max(0.001, (now - this.lastCamAt) / 1000);
      const camSpeed = this.lastCamAt ? this.camera.position.distanceTo(this.lastCamPos) / dtS : 0;
      this.lastCamPos.copy(this.camera.position);
      this.lastCamAt = now;
      const speed = Math.max(0, Math.min(1, camSpeed / 25));
      // R146 bazaar murmur: nearest real market/shop/restaurant place.
      let bazaarDist = Infinity;
      for (const p of this.lifePlaces) {
        if (p.kind !== 'market' && p.kind !== 'shop' && p.kind !== 'restaurant') continue;
        const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z);
        if (d < bazaarDist) bazaarDist = d;
      }
      this.ambientAudio.setEnvironment({ waterProximity, dayFactor: 1 - this.night, altitude, speed, rain01: this.weather.rain, bazaarProximity: bazaarProximityFor(bazaarDist), localHour: this.localHour, park01: this.park01, parkHabitat: this.parkHabitat }); // R98/R146/R153
    }
    if (this.worldAudio?.running && now - this.lastWorldAudioAt > 120) {
      this.lastWorldAudioAt = now;
      const a = this.exploration.audioState();
      // R98 traffic pass-by feed: nearest moving vehicle vs the
      // camera listener (3D distance, so aerial views stay quiet),
      // pan from camera heading, radial velocity for Doppler.
      const pv = this.traffic?.nearestAudibleVehicle(this.camera.position.x, this.camera.position.z);
      let passBy = null;
      if (pv) {
        const dx = pv.x - this.camera.position.x, dz = pv.z - this.camera.position.z;
        const distH = Math.max(0.001, Math.hypot(dx, dz));
        const fwd = this.camera.getWorldDirection(new THREE.Vector3());
        const heading = Math.atan2(-fwd.x, -fwd.z);
        passBy = {
          distance: Math.hypot(dx, Math.max(0, this.camera.position.y - 2), dz),
          pan: spatialPan(dx, dz, heading),
          radialMs: -(pv.vx * dx + pv.vz * dz) / distH,
          speedMs: pv.speed, kind: pv.kind,
        };
      }
      this.worldAudio.setState({ ...a, wet: this.weather.wet, rain: this.weather.rain, wind: this.weather.wind, gust: this.weather.gust, storm: this.weather.stormFactor(), dayFactor: 1 - this.night, passBy });
      // Footsteps by distance walked (surface from road proximity).
      if (this.exploration.mode === 'walk' && player) {
        if (this.lastStepPos) {
          this.stepAcc += Math.hypot(player.x - this.lastStepPos.x, player.z - this.lastStepPos.z);
          if (this.stepAcc > 0.78) {
            this.stepAcc = 0;
            // Round 81: wet ground / wading steps splash.
            const puddle = this.weather.wet > 0.45 || this.exploration.waterMode !== 'dry';
            // R98: indoor steps are wood/tile, not asphalt.
            this.worldAudio.oneShot(a.interior ? 'step-wood'
              : puddle ? 'step-puddle'
              : this.exploration.onSoftGround() ? 'step-dirt' : 'step-asphalt', 1);
          }
        }
        this.lastStepPos = { x: player.x, z: player.z };
      } else this.lastStepPos = null;
    }
    if (this.realism.sky.visible) this.realism.sky.position.copy(this.camera.position);
    if (this.skyDome.visible) this.skyDome.position.copy(this.camera.position);
    // Two detail tiers: everything within 850 m (or any non-map mode), and the smallest
    // dressing only within 600 m of the focus. In walk/ride modes the camera sits at the
    // player, so ground-level detail stays; flying high hides the tiny items again.
    // QUALITY ROUND 2: raised from 700/200 m. A first attempt at 2500 m put
    // all ~70 detail meshes on screen at the bench framing (880 m) and blew
    // the 40-call/300k-tri budget (105 calls / 658k tris measured), so the
    // tier stops at 850 m: detail props are 1–3 px beyond that, and the
    // aerial sharpness win comes from MSAA + full pixel ratio + shader
    // band-limiting + pushed-out fog, which cost no calls or tris.
    const focusDist = this.camera.position.distanceTo(this.exploration.position ?? this.controls.target);
    // Realism Completion (item 7): hysteresis bands instead of hard
    // 850/600 m toggles, so detail sets stop flickering at the
    // boundary. (Item 3): at peak traffic density (>1100 shown
    // vehicles, the 17:48 rush) the smallest dressing hides too —
    // peak-only call/triangle relief; noon density is untouched.
    const tier = detailTierFor(focusDist, this.exploration.mode !== 'map', this.detailNearState, this.detailSmallState);
    this.detailNearState = tier.near;
    this.detailSmallState = tier.small;
    const peakDense = (this.traffic?.stats.vehicles ?? 0) > 1100;
    const detailNear = tier.near;
    const detailNearSmall = tier.small && !peakDense;
    const detailKey = `${detailNear}/${detailNearSmall}`;
    const applyDetails = (list: THREE.Object3D[]): boolean => {
      if (!list.length || this.detailApplied.get(list) === detailKey) return false;
      this.detailApplied.set(list, detailKey);
      for (const d of list) d.visible = detailNear && (!SMALL_DETAILS.has(d.name) || detailNearSmall);
      return true;
    };
    if (applyDetails(this.details)) this.shadowPending = true;
    if (this.spatialGraphics) {
      const nearMode = this.exploration.mode !== 'map';
      const flying=['helicopter','jet','fly'].includes(this.exploration.mode);
      const viewDistance=flying?800:480;
      // Fog first: this frame's fog range feeds the distance cull below.
      if (this.scene.fog instanceof THREE.Fog) {
        const extent = Math.max(this.size.width, this.size.depth);
        // QUALITY ROUND 2: map-mode fog pushed out (was extent×1.6 → ×5) so
        // aerial views stay crisp instead of washing into haze; it still
        // hides the far world edge.
        // ROUND 92: fogRangeFor — clear-day street haze 420->1600 m
        // (was a 750 m washout wall), map mode gets aerial depth
        // (was extent*8 = none), night pulls in.
        const fr = fogRangeFor(extent, nearMode, flying, this.camera.position.y, this.weather.fogScale(), this.night);
        this.scene.fog.near = fr.near;
        this.scene.fog.far = fr.far;
        // REALISM item 8: morning/evening mist thickens the aerial haze by
        // pulling the fog far-plane in. This is the cheap, always-visible half
        // of the atmosphere (per-fragment fog in every material shader, no
        // overdraw); the ground-mist billboards add local volume on top.
        this.mistAmount = MOBILE || flying ? 0 : mistDensityFor(this.sunDir.y, this.night, this.weather.fog);
        if (this.mistAmount > 0.02) {
          const pull = Math.min(0.72, this.mistAmount * 0.8);
          this.scene.fog.far = THREE.MathUtils.lerp(this.scene.fog.far, this.scene.fog.near + 160, pull);
        }
      }
      // PERF PLAN P1: small-feature + fog culling. Props under ~1.5 px and
      // fully fogged cells are skipped in every mode (map mode used to draw
      // every prop of every resident tile).
      const view = this.cullView;
      view.pxPerUnit = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
      view.fogCullDistance = this.scene.fog instanceof THREE.Fog ? fogCullDistance(this.scene.fog.far, this.camera.fov, this.camera.aspect) : undefined;
      const ext = this.shadowExtentState, st = this.sun.target.position;
      view.shadowBox!.min.set(st.x - ext, -Infinity, st.z - ext);
      view.shadowBox!.max.set(st.x + ext, Infinity, st.z + ext);
      this.graphicsStats = this.spatialGraphics.update(this.camera, nearMode, viewDistance, view);
      let shadowSig = this.spatialGraphics.shadowSignature;
      for (const chunk of this.worldChunks.values()) {
        applyDetails(chunk.details);
        const stats = chunk.graphics.update(this.camera, nearMode, viewDistance, view);
        this.graphicsStats.visible += stats.visible; this.graphicsStats.total += stats.total;
        shadowSig = (Math.imul(shadowSig, 31) + chunk.graphics.shadowSignature) | 0;
      }
      if (import.meta.env.DEV) {
        this.renderer.domElement.dataset.sceneCells = `${this.graphicsStats.visible}/${this.graphicsStats.total}`;
        this.renderer.domElement.dataset.gpuGeometries = String(this.renderer.info.memory.geometries);
      }
      // Re-render the shadow map only when the casters inside the shadow box
      // change (was: whenever any cell anywhere toggled, i.e. constantly
      // while moving through a streamed world).
      if (shadowSig !== this.lastShadowSig) { this.lastShadowSig = shadowSig; this.shadowPending = true; }
    }
    if (this.shadowPending && now - this.lastShadowFlush > 150) {
      this.shadowPending = false;
      this.lastShadowFlush = now;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.recenterWorldLighting();
    // Progressive hydration: build near tiles' detail, free far tiles' detail.
    this.updateDetailHydration(now);
    // OVERHAUL PHASE 8 (§20): pooled camera-local rain — count and
    // opacity follow rain intensity × preset scatter; wind slants it.
    if (this.weather.rain > 0.02) {
      this.ensureRain();
      const rain = this.rain!;
      rain.visible = true;
      const focus = this.exploration.position ?? this.controls.target;
      rain.position.set(focus.x, Math.max(0, this.camera.position.y - 30), focus.z);
      const mat = rain.material as THREE.ShaderMaterial;
      mat.uniforms.uOpacity.value = 0.15 + this.weather.rain * 0.5;
      mat.uniforms.uSlant.value = this.weather.wind * this.weather.gust * 0.55;
      // ROUND 95: rain tint follows the light (pale by day, dim
      // blue-grey at night, warm under a low sun).
      (mat.uniforms.uTint.value as THREE.Color).set('#cfe3ff')
        .lerp(new THREE.Color('#5a6a80'), this.night * 0.75)
        .lerp(this.light.sunColor, Math.max(0, 0.35 - Math.abs(this.sunDir.y)) * 0.5 * (1 - this.night));
      const draw = Math.floor(6000 * this.weather.rain * presetFor(this.quality).scatterScale);
      rain.geometry.setDrawRange(0, Math.max(0, draw));
      const p = rain.geometry.attributes.position as THREE.BufferAttribute;
      const fall = dt * (38 + this.weather.rain * 30);
      const slant = dt * this.weather.wind * this.weather.gust * 9;
      for (let i = 0; i < draw; i++) {
        let y = p.getY(i) - fall;
        if (y < 0) y += 90;
        p.setY(i, y);
        let x = p.getX(i) + slant;
        if (x > 80) x -= 160;
        p.setX(i, x);
      }
      p.needsUpdate = true;
    } else if (this.rain) this.rain.visible = false;
    // Weather lighting: re-apply sun/sky when cloud has moved enough.
    if (this.lastTimeDate && Math.abs(this.cloud - this.appliedCloud) > 0.04 && now - this.weatherLightAt > 2000) {
      this.weatherLightAt = now;
      this.setTime(this.lastTimeDate, this.localHour);
    }
    this.traffic?.setWeather(this.weather.rain, this.weather.fog, this.weather.wind,
      this.weather.stormFactor());
    // ROUND 82: police chase passing — pedestrians step aside and
    // watch (throttled poll, existing wanted/pursuit state).
    if ((this.frameCount = (this.frameCount + 1) % 120) === 0) {
      const pos = this.exploration.position;
      if (pos && this.exploration.debugPhase6().police) {
        this.traffic?.policeChase(pos.x, pos.z);
      }
    }
    // Stage 7 (A6): rigged-cast dialogue weather context.
    this.people?.setDialogueWeather(this.weather.rain, this.weather.fog, this.weather.wind,
      this.weather.stormFactor());
    // Round 81 moving cloud layer + drifting cloud shadows: one
    // instanced draw each, only when there is real cover (clear
    // bench untouched). Puffs drift with wind direction/speed and
    // wrap around the focus; shadows track them on the ground.
    if (this.weather.cloud > 0.22) {
      this.ensureClouds();
      const layer = this.cloudLayer!, shadow = this.cloudShadow!;
      layer.visible = true;
      const focus = this.exploration.position ?? this.controls.target;
      const drift = cloudDrift(this.weather.wind * this.weather.gust, this.weather.windDirection);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(),
        e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      const cover = Math.min(1, (this.weather.cloud - 0.22) / 0.6);
      (layer.material as THREE.MeshBasicMaterial).opacity = 0.16 + cover * 0.5;
      // ROUND 92: clouds take the sun's colour (warm at dusk,
      // grey overcast, dark at night) instead of flat grey scalar.
      const cloudTone = Math.max(0.08, 1 - this.weather.cloud * 0.45 - this.night * 0.55);
      (layer.material as THREE.MeshBasicMaterial).color
        .copy(this.light.sunColor).lerp(new THREE.Color(1, 1, 1), 0.55).multiplyScalar(cloudTone);
      shadow.visible = this.night < 0.7;
      (shadow.material as THREE.MeshBasicMaterial).opacity =
        cover * 0.13 * (1 - this.night) * (1 - this.weather.rain * 0.5);
      this.cloudPuffs.forEach((puff, i) => {
        puff.x += drift.x * dt; puff.z += drift.z * dt;
        if (puff.x - focus.x > 1400) puff.x -= 2800;
        if (puff.x - focus.x < -1400) puff.x += 2800;
        if (puff.z - focus.z > 1400) puff.z -= 2800;
        if (puff.z - focus.z < -1400) puff.z += 2800;
        e.set(0, puff.rot, 0); q.setFromEuler(e);
        v.set(puff.x, puff.y, puff.z); sc.set(puff.scale, 1, puff.scale * 0.72);
        m.compose(v, q, sc); layer.setMatrixAt(i, m);
        v.y = 0.45; m.compose(v, q, sc); shadow.setMatrixAt(i, m);
      });
      layer.instanceMatrix.needsUpdate = true;
      shadow.instanceMatrix.needsUpdate = true;
    } else {
      if (this.cloudLayer) this.cloudLayer.visible = false;
      if (this.cloudShadow) this.cloudShadow.visible = false;
    }
    // Round 81 gust dust/leaves in strong dry wind.
    if (this.weather.wind > 0.55 && this.weather.rain < 0.4) {
      this.ensureDust();
      const dust = this.dust!;
      dust.visible = true;
      const focus = this.exploration.position ?? this.controls.target;
      dust.position.set(focus.x, 0, focus.z);
      (dust.material as THREE.PointsMaterial).opacity =
        0.1 + (this.weather.wind - 0.55) * 0.5 * Math.min(1.3, this.weather.gust);
      const drift = cloudDrift(this.weather.wind * this.weather.gust, this.weather.windDirection);
      const p = dust.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i) + drift.x * dt * 1.6;
        let z = p.getZ(i) + drift.z * dt * 1.6;
        let y = p.getY(i) + Math.sin(this.weather.time * 2 + i) * dt * 1.5;
        if (x > 60) x -= 120; if (x < -60) x += 120;
        if (z > 60) z -= 120; if (z < -60) z += 120;
        if (y < 0.2) y = 0.2; if (y > 16) y = 16;
        p.setXYZ(i, x, y, z);
      }
      p.needsUpdate = true;
    } else if (this.dust) this.dust.visible = false;
    // REALISM item 8: volumetric ground mist — morning river fog / Chure-hill
    // mist that reacts to the sun and time (thick at dawn/dusk, burns off by
    // midday, lifted by weather fog). Desktop only; the pooled layer is built
    // on first real demand so clear mid-days pay nothing for the GPU object.
    if (!MOBILE) {
      const mistDensity = this.mistAmount;
      if (mistDensity > 0.02) {
        if (!this.groundMist) {
          this.groundMist = new GroundMist();
          this.scene.add(this.groundMist.mesh);
        }
        const focus = this.exploration.position ?? this.controls.target;
        const drift = cloudDrift(this.weather.wind * this.weather.gust, this.weather.windDirection);
        this.groundMist.update(dt, mistDensity, focus, this.camera, this.light.sunColor, this.sunDir.y, this.night, drift);
      } else if (this.groundMist) {
        this.groundMist.mesh.visible = false;
      }
    }
    if (this.paused) return;
    // item 3: capture live reflections of the real surroundings just before the
    // frame renders, so the clearcoat/glass/water mirror the current view.
    this.updateReflections();
    // item 10: aim the god-ray shafts at the sun's screen position (or disable).
    this.updateGodRays();
    // item 9: drive the midday heat-haze shimmer (or disable it).
    this.updateHeatHaze(now);
    // item 11: camera-velocity motion blur (or disable it when near-still).
    this.updateMotionBlur(dt);
    if (this.performanceMonitorEnabled) {
      const info = this.renderer.info;
      const autoReset = info.autoReset;
      info.autoReset = false;
      info.reset();
      try {
        this.composer.render();
      } finally {
        this.performanceStats.calls = info.render.calls;
        this.performanceStats.triangles = info.render.triangles;
        this.performanceStats.geometries = info.memory.geometries;
        this.performanceStats.textures = info.memory.textures;
        info.reset();
        info.autoReset = autoReset;
      }
    } else {
      this.composer.render();
    }
    this.adaptPixelRatio();
    this.updateLabels();
    this.onFrame?.();
  };

  setPerformanceMonitorEnabled(enabled: boolean) {
    this.performanceMonitorEnabled = enabled;
    if (!enabled) {
      this.performanceStats.calls = 0;
      this.performanceStats.triangles = 0;
      this.performanceStats.geometries = 0;
      this.performanceStats.textures = 0;
    }
  }

  private recenterWorldLighting() {
    // Realism Completion (item 1): the shadow box follows the focus
    // in near modes (and in world mode, as before) and tightens to
    // shadowExtentFor — same shadow map, finer texels where the
    // user is. Map mode on the base city keeps the whole-city box
    // centred on the origin, exactly as build() set it.
    const ext = Math.max(this.size.width, this.size.depth);
    if (!ext) return;
    const nearMode = this.exploration.mode !== 'map';
    const extent = shadowExtentFor(ext, nearMode);
    const p = this.exploration.position ?? this.controls.target;
    const t = this.shadowTmp;
    const centre = t.centre.set(
      (this.worldChunks.size || nearMode) ? p.x : 0, 0,
      (this.worldChunks.size || nearMode) ? p.z : 0,
    );
    // item 6: quantise the box centre to whole shadow texels in the light plane,
    // so a continuously-following near cascade does not crawl. The light basis
    // matches three's DirectionalLightShadow lookAt (world-up) convention.
    t.L.copy(this.sun.target.position).sub(this.sun.position);
    if (t.L.lengthSq() > 1e-9) {
      t.L.normalize();
      t.right.crossVectors(t.up0, t.L);
      if (t.right.lengthSq() < 1e-6) t.right.set(1, 0, 0); else t.right.normalize();
      t.up.crossVectors(t.L, t.right).normalize();
      snapShadowCentre(centre, t.right, t.up, extent, this.sun.shadow.mapSize.x, t.snapped);
      centre.copy(t.snapped);
    }
    // Recentre whenever the snapped centre crosses a texel (continuous, but the
    // shadow map only re-renders on an actual texel-step change — bounded cost).
    const texel = (2 * extent) / this.sun.shadow.mapSize.x;
    const moved = this.sun.target.position.distanceToSquared(centre) > (texel * texel * 0.25);
    const resized = Math.abs(extent - this.shadowExtentState) > 1;
    if (!moved && !resized) return;
    if (moved) {
      const dx = centre.x - this.sun.target.position.x;
      const dy = centre.y - this.sun.target.position.y;
      const dz = centre.z - this.sun.target.position.z;
      this.sun.position.x += dx; this.sun.position.y += dy; this.sun.position.z += dz;
      this.sun.target.position.copy(centre);
      this.lastWorldFocus.copy(centre);
    }
    if (resized) {
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -extent;
      cam.right = cam.top = extent;
      cam.updateProjectionMatrix();
      this.shadowExtentState = extent;
      const sb = shadowBiasFor(extent, this.sun.shadow.mapSize.x);
      this.sun.shadow.bias = sb.bias;
      this.sun.shadow.normalBias = sb.normalBias;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Adaptive quality, re-evaluated every second: weak devices step the pixel ratio
   * (and traffic density) down quickly — bigger steps the worse the FPS — and creep
   * back up slowly once there is headroom, so the settings don't oscillate.
   */
  private adaptPixelRatio() {
    const w = this.fpsWindow;
    w.frames++;
    const now = performance.now();
    if (now - w.start < 1000) return;
    this.fps = (w.frames * 1000) / (now - w.start);
    w.start = now;
    w.frames = 0;
    this.adaptRealism();
    // Traffic density follows the same FPS signal: thin the streets out on slow devices,
    // bring vehicles back when there is headroom (vehicles fade, never pop).
    if (this.traffic) {
      if (this.fps < 25 && this.trafficScale > 0.35) {
        this.trafficScale = Math.max(0.35, this.trafficScale - 0.2);
        this.traffic.setDensityScale(this.trafficScale);
      } else if (this.fps < 40 && this.trafficScale > 0.35) {
        this.trafficScale = Math.max(0.35, this.trafficScale - 0.1);
        this.traffic.setDensityScale(this.trafficScale);
      } else if (this.fps > 58 && this.trafficScale < presetFor(this.quality).trafficScale) {
        this.trafficScale = Math.min(presetFor(this.quality).trafficScale, this.trafficScale + 0.1);
        this.traffic.setDensityScale(this.trafficScale);
      }
    }
    if (this.pixelMode || !this.data) return;
    // QUALITY ROUND 2: the floor/recovery policy lives in adaptPixelRatio so
    // the quality setting (auto/high/ultra) is unit-testable. The old inline
    // version sank to 1.0 and only recovered above 58 fps, leaving HiDPI
    // screens permanently soft.
    // ROUND 114: hysteresis gate — sustained evidence + cooldown
    // before any resize, so the ratio cannot yo-yo (resize hitch).
    const decision = adaptDecision(this.adaptState, this.fps);
    this.adaptState = decision.state;
    const next = decision.action === 'hold'
      ? this.pixelRatio
      : adaptPixelRatio(this.pixelRatio, this.fps, this.quality, Math.min(this.maxPixelRatio, presetFor(this.quality).pixelCap));
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.resize();
    }
  }

  /** Draw calls / triangles of one scene render, without post-processing passes (benchmark). */
  measureRender() {
    const info = this.renderer.info;
    info.autoReset = false;
    info.reset();
    // Measure the visible scene only: the on-demand shadow pass would otherwise be
    // counted once here (needsUpdate is set at startup) and never again, making the
    // bench triangle count jump by the whole shadow-caster set depending on timing.
    const shadowAuto = this.renderer.shadowMap.autoUpdate;
    const shadowPending = this.renderer.shadowMap.needsUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = false;
    this.renderer.render(this.scene, this.camera);
    this.renderer.shadowMap.autoUpdate = shadowAuto;
    this.renderer.shadowMap.needsUpdate = shadowPending;
    const r = { calls: info.render.calls, triangles: info.render.triangles };
    info.autoReset = true;
    return r;
  }

  private updateLabels() {
    if (!this.labels.length) return;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const focus=this.exploration.position??this.controls.target,policy=labelPolicy(this.exploration.mode);
    // Still camera + same focus/mode/size/label set: the projected
    // layout cannot have changed, so skip the whole pass.
    const cp=this.camera.position,cq=this.camera.quaternion;
    const camKey=`${cp.x},${cp.y},${cp.z},${cq.x},${cq.y},${cq.z},${cq.w},${focus.x},${focus.z},${this.exploration.mode},${w}x${h},${this.labels.length}`;
    if (camKey===this.labelCamKey) return;
    this.labelCamKey=camKey;
    const v = this.labelScratchV;
    const boxes = this.labelBoxes; boxes.length=0;
    const displayedNames = this.labelNames; displayedNames.clear();
    const candidates = this.labelCandidates; candidates.length=0;
    for (const label of this.labels) candidates.push({label,distance:Math.hypot(label.pos.x-focus.x,label.pos.z-focus.z)});
    candidates.sort((a,b) => (a.label.kind === 'destination' ? -1 : b.label.kind === 'destination' ? 1 : a.label.kind === 'poi' && b.label.kind === 'road' ? -1 : a.label.kind === 'road' && b.label.kind === 'poi' ? 1 : a.distance-b.distance));
    let shown = 0;
    // PERF PLAN P1: decide visibility first, then write only the labels whose
    // state changed. The old pass wrote display:none to every label (thousands
    // with many resident tiles) on every moving frame.
    const place = (l: ScenePlaceLabel, distance: number): string | null => {
      const destination = l.kind === 'destination';
      if(!labelAllowed(l.kind,distance,this.exploration.mode)||(!destination&&shown>=policy.maxLabels))return null;
      v.copy(l.pos).project(this.camera);
      if(v.z < -1 || v.z > 1 || Math.abs(v.x) > .98 || Math.abs(v.y) > .96) return null;
      const x = ((v.x+1)/2)*w, y = ((1-v.y)/2)*h;
      if(y < 82 || y > h-78) return null;
      const key=l.name.toLocaleLowerCase('en');
      if(!destination && displayedNames.has(key)) return null;
      const width=Math.min(260,Math.max(100,l.name.length*6.5+20));
      const box={x:x-width/2,y:y-28,width,height:30};
      if(!destination && boxes.some(b=>box.x<b.x+b.width+10&&box.x+box.width+10>b.x&&box.y<b.y+b.height+6&&box.y+box.height+6>b.y)) return null;
      boxes.push(box);displayedNames.add(key);shown++;
      return `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    };
    for (const {label:l,distance} of candidates) {
      const transform = place(l, distance);
      const visible = transform !== null;
      if (l.shown !== visible) { l.el.style.display = visible ? '' : 'none'; l.shown = visible; }
      if (visible && l.transform !== transform) { l.el.style.transform = transform; l.transform = transform; }
    }
  }

  dispose() {
    this.exploration.dispose();
    cancelAnimationFrame(this.raf);
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    this.controls.dispose();
    this.reflections?.dispose();
    this.groundMist?.dispose();
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
