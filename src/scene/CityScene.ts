import { labelPolicy, labelAllowed } from './labelVisibility';
import { MOTION, smootherstep, stableDt } from './motion';
import { ParkCollisionRegistry } from './parkCollisionRegistry';
import { collectPropColliders } from './propColliders';
import * as THREE from 'three';
import { LocationPin } from './locationPin';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BBox, Building, CityData, ProgressFn } from '../data/types';
import { isLandmark, type BuildingUniforms } from './buildings';
import { bboxSizeMeters, LocalProjection } from '../geo/projection';
import { cityWorker } from '../worker/client';
import { buildCity } from './buildCity';
import { applyFwuTextures, FwuGateController, FWU_GATE_REAL } from './fwu';
import { buildCentralPark, centralParkColliders, centralParkGateBands, updateParkGates } from './park';
import { PeopleManager } from './people';
import { loadCharacters } from './humanModel';
import { loadRideTukTuk } from './rideVehicles';
import { loadPradipCharacter } from './pradipCharacter';
import { spawnCameo, type Cameo } from './cameoCharacter';
import { bakeMono, type ColorMode, colorModeUniforms, monoSky, patchObject } from './colorMode';
import type { RailPath, RoadPath } from './roads';
import { Realism, realUniforms } from './realistic';
import { deserializeObjects } from './serialize';
import { createLampPools, litShare } from './nightLights';
import { lighting, sunState, type SunState } from './sun';
import { Traffic } from './traffic';
import { ACTIVE_REGION } from '../config';
import { Explore } from './explore';
import { prepareSpatialGraphics, type SpatialGraphics } from './spatialGraphics';

export interface BuildStats {
  buildings: number;
  trees: number;
  vehicles: number;
  seconds: number;
  areaKm2: number;
}

/** Phones and small tablets get lighter defaults (#23). */
export const MOBILE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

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
}

interface ScenePlaceLabel {
  el: HTMLElement;
  pos: THREE.Vector3;
  owner: string;
  kind: 'poi' | 'road' | 'destination';
  name: string;
  building?: Building;
}

export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: MapControls;
  readonly exploration: Explore;
  roadPaths: RoadPath[] = [];
  private parkGateWatch: { group: THREE.Group; sig: string }[] = [];
  private people: PeopleManager | null = null;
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
  private localHour = 12;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  /** Ambient occlusion, only in the realistic view (#19). */
  private gtao: GTAOPass;
  private realism: Realism;
  private hemiBase = 1.2;
  private sunDir = new THREE.Vector3(0, 1, 0);
  private night = 0;
  private wet = 0;
  private lightDirty = false;
  private lastLightUpdate = 0;
  /** Visibility-driven shadow refreshes are coalesced (≤1 per 150 ms) so camera
   * movement through streamed cells doesn't re-render the shadow map every frame. */
  private shadowPending = false;
  private lastShadowFlush = 0;
  private light = lighting(sunState(new Date(), 10.8, 106.7), 0);
  private sun = new THREE.DirectionalLight('#ffffff', 2.5);
  private hemi = new THREE.HemisphereLight('#bcd8ff', '#d8c9a8', 1.2);
  private city = new THREE.Group();
  private traffic: Traffic | null = null;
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
   * Animated teleportTo: ease in-out along a gentle arc (rise, travel,
   * descend) over ~1.5-2.5 s, ending in teleportTo's framing. Exits any
   * exploration mode first, like teleportTo. Any user input — drag,
   * wheel (the controls' 'start' event) or a key press — cancels the
   * flight immediately and leaves the camera where it is.
   */
  flyTo(lon: number, lat: number): void {
    const point = this.worldCoordinate(lon, lat);
    this.exploration.stop();
    const dist = this.controls.target.distanceTo(point);
    this.flight = {
      t0: performance.now(),
      dur: Math.min(2500, Math.max(1500, dist / 1.2)),
      fromPos: this.camera.position.clone(),
      toPos: point.clone().add(new THREE.Vector3(90, 110, 90)),
      fromTg: this.controls.target.clone(),
      toTg: point.clone(),
      arc: THREE.MathUtils.clamp(dist * 0.22, 25, 350),
    };
  }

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

  private removePlaceLabels(owner: string): void {
    for (const label of this.labels) if (label.owner === owner) label.el.remove();
    this.labels = this.labels.filter(label => label.owner !== owner);
  }

  private addPlaceLabels(data: CityData, owner: string): void {
    if (!this.proj) return;
    this.removePlaceLabels(owner);
    const seen = new Set<string>();
    const add = (name: string, lon: number, lat: number, kind: 'poi'|'road', elevation = kind === 'road' ? 1.5 : 6, building?: Building) => {
      const clean = name.trim();
      if (clean.length < 2 || lon < data.bbox.west || lon > data.bbox.east || lat < data.bbox.south || lat > data.bbox.north) return;
      const key = `${kind}:${clean.toLocaleLowerCase('en')}`;
      if (seen.has(key)) return;
      seen.add(key);
      const [x,z] = this.proj!.project([lon,lat]);
      const el = document.createElement('div');
      el.className = kind === 'road' ? 'poi-label road-label' : 'poi-label';
      el.textContent = clean; this.labelLayer.appendChild(el);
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
    for (const p of data.pois.slice(0,100)) add(p.name,p.pos[0],p.pos[1],'poi');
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
  private pixelMode = false;
  // Phones: lower resolution cap; their screens are dense enough (#23).
  private maxPixelRatio = Math.min(window.devicePixelRatio, MOBILE ? 1.5 : 2);
  private pixelRatio = this.maxPixelRatio;
  private fpsWindow = { start: performance.now(), frames: 0 };
  /** Skip rendering (used by the benchmark to measure pure build cost). */
  paused = false;
  /** Durations (ms) of the synchronous main-thread steps of the last build (benchmark). */
  mainThreadSlices: Record<string, number> = {};
  /** Average FPS over the last 2 s window. */
  fps = 0;
  performanceStats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };
  private performanceMonitorEnabled = false;
  private cloud = 0;
  private colorMode: ColorMode = 'color';
  private modeFrom = 0;
  private modeChangedAt = 0;
  private lastSky = new THREE.Color('#9fd3f2');
  data: CityData | null = null;
  sunInfo: SunState | null = null;
  onFrame?: () => void;

  constructor(private readonly container: HTMLElement, private readonly labelLayer: HTMLElement) {
    // No canvas MSAA: the scene always renders through the EffectComposer's offscreen
    // target (no samples), so the default framebuffer only ever shows the final quad.
    // No preserveDrawingBuffer either: screenshot() renders synchronously before reading.
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(this.maxPixelRatio);
    this.renderer.shadowMap.enabled = true;
    // Shadows only change with the sun or the model, so render them on demand (#8).
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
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
    window.addEventListener('keydown', (e) => {
      if (!this.flight) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return;
      this.flight = null;
    });
    this.exploration = new Explore(this.camera, this.controls, this.scene, this.renderer.domElement);
    this.exploration.setDynamicCollision(
      (x, z, radius) => this.traffic?.blocksCircle(x, z, radius) ?? false,
      (x, z, radius) => {
        const trafficHit = this.traffic?.resolveCircle(x, z, radius);
        const peopleHit = this.people?.resolveCircle(x, z, radius);
        return peopleHit?.hit && (!trafficHit?.hit || peopleHit.depth > trafficHit.depth)
          ? peopleHit
          : trafficHit ?? { hit: false, nx: 0, nz: 0, depth: 0 };
      },
    );

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.city, this.pin.group);
    this.scene.fog = new THREE.Fog('#9fd3f2', 2000, 6000);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = new GTAOPass(this.scene, this.camera, 512, 512);
    this.gtao.updateGtaoMaterial({ radius: 6, distanceExponent: 1.5, thickness: 4, scale: 1.2, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6 });
    this.gtao.blendIntensity = 0.9;
    this.gtao.enabled = false;
    this.composer.addPass(this.gtao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.realism = new Realism(this.renderer);
    this.scene.add(this.realism.sky);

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
    const pr = this.pixelMode ? 0.3 : this.pixelRatio;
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
    this.data = data;
    const proj = (this.proj = new LocalProjection(data.bbox));
    this.size = bboxSizeMeters(data.bbox);
    // Start the character downloads now so they overlap the
    // geometry build below; the await further down only waits
    // for whatever is still in flight by then.
    const characters = loadCharacters().catch(() => undefined);
    const pradipCharacter = loadPradipCharacter().catch(() => undefined);
    void loadRideTukTuk().catch(() => undefined);

    // Geometry is generated off the main thread when module workers are available (#8).
    let built: { group: THREE.Group; paths: RoadPath[]; railPaths: RailPath[]; buildings: number; trees: number; buildingIds: string[] };
    const report = (f: number, d: string) => onProgress('build', Math.min(0.9, f), d);
    if (cityWorker.available) {
      try {
        const r = await cityWorker.build(data, report);
        const t = performance.now();
        built = { ...r, group: deserializeObjects(r.objects) };
        this.mainThreadSlices.deserialize = performance.now() - t;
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
    this.spatialGraphics = await prepareSpatialGraphics(built.group, nextFrame);
    this.buildingPickMeshes = this.spatialGraphics.meshes.filter(o => o.name === 'buildings' || o.name.startsWith('buildings-'));
    this.details = [];
    built.group.traverse((o) => o.name.startsWith('detail-') && this.details.push(o));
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
        this.people = parkGroup ? PeopleManager.spawn(this.scene, data, proj) : null;
      } catch {
        this.people = null;
      }
    });
    void pradipCharacter.then(() => {
      if (this.data !== data) return;
      // The default player body is the static Pradip scan; its GLB
      // may still be landing when a walk starts.
      this.exploration.refreshWalkerModel();
    });

    onProgress('build', 0.92, 'Traffic');
    await nextFrame();
    const tTraffic = performance.now();
    const attractors = data.pois.filter((p) => /market|school|college|university|hospital|place_of_worship|stadium/.test(p.kind)).map((p) => proj.project(p.pos));
    this.roadPaths = built.paths;
    this.traffic = new Traffic(built.paths, built.railPaths, attractors, MOBILE ? 1100 : 2400, MOBILE ? 300 : 700, ACTIVE_REGION.drivingSide);
    this.mainThreadSlices.traffic = performance.now() - tTraffic;
    this.scene.add(this.traffic.group);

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
    this.scene.fog = new THREE.Fog('#9fd3f2', ext * 1.6, ext * 5);
    this.controls.maxDistance = ext * 3;
    this.controls.minDistance = 20;
    this.resetView();

    patchObject(this.city);
    patchObject(this.traffic.group);
    if (this.colorMode === 'real') this.applyRealism(true);

    onProgress('build', 1, 'Xong');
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
      if (cityWorker.available) {
        try {
          const result = await cityWorker.build(data);
          built = { ...result, group: (() => { const g = deserializeObjects(result.objects); applyFwuTextures(g); return g; })() };
        } catch {
          if (!current()) return;
          await nextFrame();
          built = buildCity(data);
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

      if (!current()) return;
      const bbox: BBox = data.bbox;
      const lon = (bbox.west + bbox.east) / 2, lat = (bbox.south + bbox.north) / 2;
      const origin = this.worldCoordinate(lon, lat);
      // Both projections use the same north/south scale; compensate the longitude scale too.
      const scaleX = Math.cos(this.proj.lat0 * Math.PI / 180) / Math.cos(lat * Math.PI / 180);
      group.position.copy(origin);
      group.scale.x = scaleX;
      group.name = `world-${id}`;
      const bulbs = group.getObjectByName('lampBulbs');
      if (bulbs) bulbs.visible = this.night > .35;
      this.registerSceneProps(group);
      graphics = await prepareSpatialGraphics(group, nextFrame);
      if (!current()) return;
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
          pts: path.pts.map(([x, z]) => [x * scaleX + origin.x, z + origin.z]),
          // Distances change imperceptibly with this small longitude correction; recompute exactly.
          dist: [], length: 0,
        })),
        uniforms: [...uniforms], details, buildingIds: built.buildingIds,
        buildingById: new Map(data.buildings.map(b => [b.id, b])),
        pickMeshes: graphics.meshes.filter(o => o.name === 'buildings' || o.name.startsWith('buildings-')),
      };
      for (const path of chunk.paths) {
        path.dist = [0];
        for (let i = 1; i < path.pts.length; i++) path.dist.push(path.dist[i - 1] + Math.hypot(path.pts[i][0] - path.pts[i - 1][0], path.pts[i][1] - path.pts[i - 1][1]));
        path.length = path.dist.at(-1) ?? 0;
      }
      for (const u of chunk.uniforms) {
        u.uNight.value = this.night; u.uLit.value = litShare(this.localHour);
        u.uSourceView.value = this.sourceView ? 1 : 0; u.uSelected.value = -1;
      }
      for (const mesh of chunk.pickMeshes) this.worldPickOwners.set(mesh, chunk);
      patchObject(group);
      this.city.add(group);
      this.registerPark(data, parkGroup, false);
      this.worldChunks.set(id, chunk);
      this.addPlaceLabels(data, id);
      graphics.update(this.camera, this.exploration.mode !== 'map');
      if (this.colorMode === 'real') { this.realism.apply(group); applyFwuTextures(group); }
      this.applyStreetGlow();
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
    // Realism retains original materials; restore before disposing so it cannot retain evicted meshes.
    const realistic = this.colorMode === 'real';
    if (realistic) this.realism.restore();
    chunk.graphics.dispose();
    this.city.remove(chunk.group);
    this.parkCollisions.remove(chunk.group);
    for (let i = this.parkGateWatch.length - 1; i >= 0; i--) {
      const entry = this.parkGateWatch[i];
      if (!this.inScene(entry.group)) {
        this.parkGateWatch.splice(i, 1);
        this.parkCollisions.remove(entry.group);
      }
    }
    this.syncParkColliders();
    this.worldChunks.delete(id);
    this.disposeChunkObjects(chunk.group);
    if (realistic) this.applyRealism(true);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private disposeChunkObjects(root: THREE.Object3D) {
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
    root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(m => materials.add(m));
    });
    geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose());
    root.clear();
  }

  clear() {
    this.parkGateWatch=[];this.parkCollisions.clear();this.exploration.setExtraColliders([]);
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
    dispose(this.city);
    this.city.clear();
    this.buildingIds = [];
    this.buildingById.clear();
    if (this.traffic) {
      dispose(this.traffic.group);
      this.scene.remove(this.traffic.group);
      this.traffic = null;
    }
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.destinationLabel = null;
    this.pinAt = null; this.pin.hide();
    this.setRain(false);
  }

  /** Apply time of day. `localHour` is the clock hour at the area (drives traffic density). */
  setTime(date: Date, localHour: number) {
    this.localHour = localHour;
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
      // Moonlight: a dim, cool key light from a fixed high angle so night scenes keep their shape.
      // It fades in from zero as the sun sinks, so the switch of light direction is invisible (#22).
      this.sun.position.set(-0.4, 0.8, -0.45).normalize().multiplyScalar(ext * 1.5);
      this.sun.color.set('#8fa2ff');
      this.sun.intensity = (this.colorMode === 'real' ? 0.3 : 0.55) * THREE.MathUtils.smoothstep(-s.direction.y, 0.01, 0.25);
    }
    this.hemiBase = L.hemiIntensity;
    this.hemi.intensity = this.colorMode === 'real' ? L.hemiIntensity * 0.15 : L.hemiIntensity;
    this.sunDir.copy(s.direction);
    this.night = s.night;
    this.hemi.color.copy(L.hemiSky);
    this.hemi.groundColor.copy(L.hemiGround);
    // Shadows and image-based lighting are expensive; they are refreshed from the render loop at a
    // limited rate instead of on every slider event (#22).
    this.lightDirty = true;
    this.lastSky.copy(L.sky);
    this.applySky();
    this.bloom.strength = 0.06 + s.night * 0.4;
    this.bloom.threshold = s.night > 0.5 ? 0.8 : 0.95;
    this.applyStreetGlow();
    if (this.buildingUniforms) this.buildingUniforms.uNight.value = s.night;
    if (this.lampBulbs) this.lampBulbs.visible = s.night > 0.35;
    if (this.lampPools) {
      this.lampPools.visible = s.night > 0.3;
      (this.lampPools.userData.material as THREE.ShaderMaterial).uniforms.uIntensity.value = THREE.MathUtils.smoothstep(s.night, 0.3, 0.8) * (this.colorMode === 'real' ? 0.75 : 0.45);
    }
    if (this.buildingUniforms) this.buildingUniforms.uLit.value = litShare(localHour);
    this.traffic?.setHour(localHour);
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
    (this.scene.fog as THREE.Fog).color.copy(sky);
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
    if (on) {
      this.realism.apply(this.city);
      if (this.traffic) this.realism.apply(this.traffic.group);
      applyFwuTextures(this.city); // re-attach FWU maps to swapped materials
      this.realism.update(this.scene, this.sunDir, this.night, this.cloud, this.light);
    } else {
      this.realism.restore();
      this.scene.environment = null;
      this.realism.sky.visible = false;
    }
    this.gtao.enabled = on;
    this.sun.shadow.radius = on ? 3 : 1;
    this.hemi.intensity = on ? this.hemiBase * 0.15 : this.hemiBase;
    this.renderer.shadowMap.needsUpdate = true;
    // Street glow emissive lives on the material, so re-apply it to the swapped materials.
    this.applyStreetGlow();
  }

  /** Warm sodium glow on streets after dark (dimmer in the realistic view, which has less ambient light). */
  private applyStreetGlow() {
    // Lamp pools carry most of the street light now; keep only a faint overall tint.
    const k = this.night * (this.colorMode === 'real' ? 0.1 : 0.35);
    this.city.traverse((o) => {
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
    this.cloud = Math.min(1, Math.max(0, c));
  }

  setRain(on: boolean) {
    this.wet = on ? 1 : 0;
    if (!on) {
      if (this.rain) {
        this.scene.remove(this.rain);
        this.rain.geometry.dispose();
        (this.rain.material as THREE.Material).dispose();
        this.rain = null;
      }
      return;
    }
    if (this.rain) return;
    const n = 6000;
    const pos = new Float32Array(n * 3);
    const { width, depth } = this.size;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * width;
      pos[i * 3 + 1] = Math.random() * 220;
      pos[i * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfe3ff', size: 1.2, transparent: true, opacity: 0.6 }));
    this.rain.name = 'rain';
    this.scene.add(this.rain);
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

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = (this.smoothedDt = stableDt(this.timer.getDelta(), this.smoothedDt));
    const prevPlayer = this.exploration.position;
    const mode = this.exploration.mode;
    const groundPlayer = prevPlayer && ['walk', 'bike', 'tuktuk', 'race'].includes(mode)
      ? { x: prevPlayer.x, z: prevPlayer.z, y: prevPlayer.y, radius: mode === 'tuktuk' ? .95 : mode === 'bike' ? .45 : mode === 'race' ? 1.4 : .35 }
      : undefined;
    this.traffic?.update(dt, prevPlayer ?? undefined, groundPlayer);
    this.updateFwuGate(dt, prevPlayer ? [{ x: prevPlayer.x, z: prevPlayer.z }] : []);
    if (this.exploration.mode === 'map') this.controls.update();
    else this.exploration.update(dt);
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
    if (this.people) this.people.update(dt, this.camera.position);
    this.cameo?.update(dt);
    if (this.flight) this.stepFlight(performance.now());
    // Ease towards the target colour mode over ~300 ms of wall-clock time (frame-rate independent).
    const u = colorModeUniforms.uMono;
    const target = this.colorMode === 'mono' ? 1 : 0;
    if (u.value !== target) {
      const t = Math.min(1, (performance.now() - this.modeChangedAt) / 300);
      u.value = this.modeFrom + (target - this.modeFrom) * t;
      this.applySky();
    }
    this.pin.update(dt, this.camera);
    const now = performance.now();
    if (this.lightDirty && now - this.lastLightUpdate > 120) {
      this.lightDirty = false;
      this.lastLightUpdate = now;
      this.renderer.shadowMap.needsUpdate = true;
      if (this.colorMode === 'real') this.realism.update(this.scene, this.sunDir, this.night, this.cloud, this.light);
    }
    realUniforms.uTime.value = this.timer.getElapsed();
    realUniforms.uWet.value += (this.wet - realUniforms.uWet.value) * Math.min(1, dt * 0.5);
    if (this.realism.sky.visible) this.realism.sky.position.copy(this.camera.position);
    // Two detail tiers: everything within 700 m (or any non-map mode), and the smallest
    // dressing only within 200 m of the focus. In walk/ride modes the camera sits at the
    // player, so ground-level detail stays; flying high hides the tiny items again.
    const focusDist = this.camera.position.distanceTo(this.exploration.position ?? this.controls.target);
    const detailNear = this.exploration.mode !== 'map' || focusDist < 700;
    const detailNearSmall = focusDist < 200;
    const detailKey = `${detailNear}/${detailNearSmall}`;
    const applyDetails = (list: THREE.Object3D[]): boolean => {
      if (!list.length || this.detailApplied.get(list) === detailKey) return false;
      this.detailApplied.set(list, detailKey);
      for (const d of list) d.visible = detailNear && (!SMALL_DETAILS.has(d.name) || detailNearSmall);
      return true;
    };
    if (applyDetails(this.details)) this.shadowPending = true;
    if (this.spatialGraphics) {
      const previous = this.graphicsStats.visible;
      const nearMode = this.exploration.mode !== 'map';
      const flying=['helicopter','jet','fly'].includes(this.exploration.mode);
      const viewDistance=flying?800:480;
      this.graphicsStats = this.spatialGraphics.update(this.camera, nearMode,viewDistance);
      for (const chunk of this.worldChunks.values()) {
        applyDetails(chunk.details);
        const stats = chunk.graphics.update(this.camera, nearMode,viewDistance);
        this.graphicsStats.visible += stats.visible; this.graphicsStats.total += stats.total;
      }
      if (import.meta.env.DEV) {
        this.renderer.domElement.dataset.sceneCells = `${this.graphicsStats.visible}/${this.graphicsStats.total}`;
        this.renderer.domElement.dataset.gpuGeometries = String(this.renderer.info.memory.geometries);
      }
      if (this.scene.fog instanceof THREE.Fog) {
        const extent = Math.max(this.size.width, this.size.depth);
        this.scene.fog.near = nearMode ? Math.max(flying?550:320, this.camera.position.y * 1.1) : extent * 1.6;
        this.scene.fog.far = nearMode ? Math.max(flying?1100:750, this.camera.position.y * 1.5) : extent * 5;
      }
      if (previous !== this.graphicsStats.visible) this.shadowPending = true;
    }
    if (this.shadowPending && now - this.lastShadowFlush > 150) {
      this.shadowPending = false;
      this.lastShadowFlush = now;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.recenterWorldLighting();
    if (this.rain) {
      if (this.worldChunks.size) { const p = this.exploration.position ?? this.controls.target; this.rain.position.set(p.x, 0, p.z); }
      const p = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - dt * 60;
        if (y < 0) y += 220;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    }
    if (this.paused) return;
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
    if (!this.worldChunks.size) return;
    const p = this.exploration.position ?? this.controls.target;
    if (this.lastWorldFocus.distanceToSquared(p) < 70 * 70 && Math.hypot(this.sun.target.position.x - p.x, this.sun.target.position.z - p.z) < 70) return;
    const target = new THREE.Vector3(p.x, 0, p.z);
    const delta = target.clone().sub(this.sun.target.position);
    this.sun.position.add(delta); this.sun.target.position.copy(target);
    this.lastWorldFocus.copy(p);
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
      } else if (this.fps > 58 && this.trafficScale < 1) {
        this.trafficScale = Math.min(1, this.trafficScale + 0.1);
        this.traffic.setDensityScale(this.trafficScale);
      }
    }
    if (this.pixelMode || !this.data) return;
    if (this.fps < 25 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.35);
      this.resize();
    } else if (this.fps < 40 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.15);
      this.resize();
    } else if (this.fps > 58 && this.pixelRatio < this.maxPixelRatio) {
      this.pixelRatio = Math.min(this.maxPixelRatio, this.pixelRatio + 0.15);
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
    const v = new THREE.Vector3();
    const boxes: {x:number;y:number;width:number;height:number}[] = [];
    const displayedNames = new Set<string>();
    const focus=this.exploration.position??this.controls.target,policy=labelPolicy(this.exploration.mode);
    const candidates = this.labels.map(label => ({label,distance:Math.hypot(label.pos.x-focus.x,label.pos.z-focus.z)}));
    candidates.sort((a,b) => (a.label.kind === 'destination' ? -1 : b.label.kind === 'destination' ? 1 : a.label.kind === 'poi' && b.label.kind === 'road' ? -1 : a.label.kind === 'road' && b.label.kind === 'poi' ? 1 : a.distance-b.distance));
    let shown = 0;
    for (const {label:l,distance} of candidates) {
      l.el.style.display = 'none';
      const destination = l.kind === 'destination';
      if(!labelAllowed(l.kind,distance,this.exploration.mode)||(!destination&&shown>=policy.maxLabels))continue;
      v.copy(l.pos).project(this.camera);
      if(v.z < -1 || v.z > 1 || Math.abs(v.x) > .98 || Math.abs(v.y) > .96) continue;
      const x = ((v.x+1)/2)*w, y = ((1-v.y)/2)*h;
      if(y < 82 || y > h-78) continue;
      const key=l.name.toLocaleLowerCase('en');
      if(!destination && displayedNames.has(key)) continue;
      const width=Math.min(260,Math.max(100,l.name.length*6.5+20));
      const box={x:x-width/2,y:y-28,width,height:30};
      if(!destination && boxes.some(b=>box.x<b.x+b.width+10&&box.x+box.width+10>b.x&&box.y<b.y+b.height+6&&box.y+box.height+6>b.y)) continue;
      boxes.push(box);displayedNames.add(key);shown++;
      l.el.style.display='';
      l.el.style.transform=`translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }

  dispose() {
    this.exploration.dispose();
    cancelAnimationFrame(this.raf);
    this.clear();
    this.renderer.dispose();
  }
}
