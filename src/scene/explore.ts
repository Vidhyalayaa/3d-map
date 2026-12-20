import * as THREE from 'three';
import type { CityData } from '../data/types';
import { bboxSizeMeters, LocalProjection } from '../geo/projection';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { RoadPath } from './roads';
import { createPlayerVehicle } from './playerVehicles';
import { moveWalking } from './walkCollision';
import { movementNavigation } from './navigation';
import {
  AircraftPhysics, AIRCRAFT_SPECS, runwayGuidance,
  type AircraftClass,
} from './aircraftPhysics';
import { createAircraftModel, updateAircraftModel } from './aircraftModel';
import { createAircraftCockpit, updateAircraftCockpit } from './aircraftCockpit';
import { airstripLayout } from './airstrip';
import { createHelicopterCockpit, updateHelicopterCockpit } from './helicopterCockpit';
import { HelicopterPhysics, assessRotorStrike, ROTOR_PLANE_OFFSET_M, ROTOR_RADIUS_M } from './helicopterPhysics';
import { GroundContact, RoadGroundSampler, slopeSlide, slopeSpeedFactor, STEP_UP_MAX } from './groundContact';
import { RidePhysics, type RideKind } from './ridePhysics';
import { createRideVehicle } from './rideVehicles';
import { CarPhysics } from './carPhysics';
import { buildRaceRoute } from './raceRoute';
import { createWalker, animateWalker } from './walker';
import { createCharacterBody, charactersReady, type CharacterBody, type ClothingPart, type ClothingTint } from './humanModel';
import type { CharacterModel, PlayerCharacter } from './characterModels';
import { findWalkSpawn, type WalkSpawn } from './walkSpawn';
import { clampFov, clampPitch, clampZoom, closeScale, dampAngle, lookDelta, pinchFactor, wheelFactor, LOOK_DAMPING, WALK_FOV, ZOOM_DAMPING, ZOOM_MIN } from './lookMath';
import { clipCityToBBox } from '../data/clip';
import { smoothTurnRate, WALK, landingDip, landingStrength, walkLean, leanStep, exertionStep, breathFor, breathOffset, sprintFov, type WalkLean } from './motion';
import { ARCHETYPE_BY_ID, eyeHeightFor, EYE_HEIGHT, jumpStep, JUMP_VELOCITY, PLAYER_HEIGHT, type NepaliArchetypeId } from './nepaliCast';
import { buildRoads, roadSurfaceKind, type RoadSurfaceKind } from './roads';
import { VehicleEntry, entryPrompt, DRIVE_PROFILES, type DriveKind, type DriveSurface, type EnterableVehicle, type SeatId } from './vehicleDrive';
import { createDriveVehicle, updateDriveVehicle } from './driveVehicles';
import {
  POWERTRAINS, acquireVehicle, blinkAt, engineHzFor, entryLegality,
  exhaustEmission, freshGearbox, freshTitle, gearLabel, manualShift, updateGearbox,
  rentExpired, restoreTitle, rpm01, setLocked, setSelector, setTrunkOpen,
  suspensionFor, trunkCapacity,
  type GearboxState, type IndicatorState, type Selector, type VehicleTitle,
} from './vehicleSystems';
import {
  InteriorStore, createDoorAssembly, createInteriorGroup, deriveEnterable, doorPrompt,
  interiorCollides, interiorGroundY, layoutInterior, playDoorSound, toLocal, toWorld,
  FLOOR_H, type EnterableBuilding, type InteriorGroup, type InteriorItem, type InteriorLayout,
} from './interiors';
import {
  Inventory, addOffense, applyImpact, clearWanted, damageLabel, errandHudLine,
  errandObjective, errandProgress, freshDamage, freshWanted, generateErrand,
  performanceFactors, tickErrand,
  repairCost, repairDamage, tickDamage, tickWanted, wantedFine, wantedLevel,
  type Errand, type ErrandPlace, type InventoryItem,
  type SaveGame, type VehicleDamage, type WantedState,
} from './damage';
import { DamageFx, applyDamageVisual } from './damageFx';
import { dustSpraySmoke, feelFor, feelShakeOffset, fovForSpeed, playerBreakerFeel, shakeAmplitude, shiftJerkMul } from './rideFeel';
import { breakerSpots } from './streetDetails'; // ROUND 128
import { assessCrash, boomDelaySeconds, crashFireAt, shakeOffset, type CrashKind, type CrashPlan } from './crashBlast';
import {
  LootState, SearchSession, carryBlockLine, carryBlocks, carryPaceFactor,
  choosePrompt, containerContents, containerForInteriorType, contentsLine,
  earn, giveMoneyReaction, giveReaction, goodsFor, isGiveable, isPermitted,
  isSellable, itemsWeightKg, priceListLine, searchPrompt, sellValue, spend,
  throwVelocity, transferItem, trunkCapFor, venueHoursLine, venueOpen,
  GLOVEBOX_CAP, GIVE_MONEY_RS, INVENTORY_CAPACITY_KG,
  type ContainerKind, type ContainerOwnership, type VenueKind,
} from './lootEconomy';
import { LocationPin } from './locationPin';
import type { TouchContext } from './touchActions';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchTextureDetail } from './texturePipeline';
import { quadsGeometry, runwayMarkingLayout } from './runwayMarkings';
import {
  WaterIndex, SwimState, SplashPool, LadderClimb, findMantle, mantlePose,
  waterPace, currentPush, swimEyeY, swimBodyPose,
  type LadderVolume, type MantlePlan, type WaterMode,
} from './swimClimb';
import {
  DestructibleState, DustDevil, EnvFx, EnvParticlePool, FootprintPool, FootstepTracker,
  MudCoat, RipplePool, TireMarkPool, classifyGround, dustRate, footDustRate,
  leafFallRate, mudSprayRate, puddleSprayRate, slipIntensity, washDustStrength,
  type DestructibleKind, type GroundKind,
} from './envInteractions';

export type ExploreMode = 'map' | 'walk' | 'fly' | 'helicopter' | 'jet' | 'race' | 'tuktuk' | 'bike' | 'drive';

/** Player vehicles and a road-following race; procedural models are gameplay objects. */
export class Explore {
  mode: ExploreMode = 'map';
  status = '';
  /** Structured driving read-out for the HUD (UI ROUND: in-vehicle HUD).
   * Set every frame by the ground-vehicle modes (race, drive, tuk-tuk,
   * bike); null in every other mode. The status line stays the place for
   * hints; the HUD shows these big and steady. */
  driveHud: { kind: string; speedKmh: number; gear: string | null; reverse: boolean; note: string } | null = null;
  private keys = new Set<string>();
  private saved: { position: THREE.Vector3; target: THREE.Vector3; near: number; fov: number } | null = null;
  private yaw = 0;
  private pitch = 0;
  /** Smoothed look: input moves these targets, update() damps yaw/pitch toward them. */
  private lookYaw = 0;
  private lookPitch = 0;
  /** Chase-camera dolly (wheel/pinch): target from input, scale damped toward it. */
  private zoomScale = 1;
  private zoomTarget = 1;
  /** First-person lens zoom target (narrower = closer inspection). */
  private fovTarget = WALK_FOV;
  /** Smoothed walking velocity (m/s, XZ): ramps toward the input so starts/stops glide. */
  private walkMove = new THREE.Vector3();
  private halfX = 200;
  private halfZ = 200;
  private objects = new THREE.Group();
  private vehicle: THREE.Group | null = null;
  /** Round 77: fixed-wing aircraft (mode 'jet' kept for UI
   *  compatibility; class is prop trainer or small jet). */
  private aircraft: AircraftPhysics | null = null;
  aircraftView: 'cockpit' | 'chase' | 'outside' = 'cockpit';
  private aircraftLookYaw = 0; private aircraftLookPitch = 0;
  private aircraftLookYawApplied = 0; private aircraftLookPitchApplied = 0;
  private aircraftTime = 0;
  /** The two aircraft parked beside the real strip; position and
   *  damage persist across modes like the parked helicopter. */
  private parkedAircraft: Partial<Record<AircraftClass,
    { x: number; z: number; yaw: number; damage: number }>> = {};
  private aircraftMeshes = new Map<AircraftClass, THREE.Group>();
  private aircraftDamageState: Partial<Record<AircraftClass, VehicleDamage>> = {};
  private helicopter: HelicopterPhysics | null = null;
  helicopterView: 'cockpit' | 'passenger' | 'outside' = 'cockpit';
  /** OVERHAUL PHASE 8 (§20): weather feed from CityScene — wet grip
   * for driving, wind vector for the helicopter. */
  private weatherWet = 0;
  private weatherWind = { x: 2.2, z: 0.8 };
  /** Round 81 storm feed: intensity, turbulence, swim-current
   *  multiplier (all eased channels from WeatherSystem). */
  private weatherStorm = 0;
  /** Round 83 env feed: rain level + wind/gust for ripples,
   *  leaf fall and print wash-off. */
  private weatherRain = 0;
  private weatherWind01 = 0.15;
  private weatherGust = 1;
  private weatherTurbulence = 0;
  private swimCurrentMul = 1;
  setWeather(wet: number, wind: { x: number; z: number },
    storm = 0, turbulence = 0, swimCurrentMul = 1,
    rain = 0, wind01 = 0.15, gust = 1) {
    this.weatherRain = Math.min(1, Math.max(0, rain));
    this.weatherWind01 = Math.min(1, Math.max(0, wind01));
    this.weatherGust = Number.isFinite(gust) ? Math.max(0, gust) : 1;
    this.weatherWet = Math.min(1, Math.max(0, wet));
    this.weatherWind = wind;
    this.weatherStorm = Math.min(1, Math.max(0, storm));
    this.weatherTurbulence = Math.min(1, Math.max(0, turbulence));
    this.swimCurrentMul = Number.isFinite(swimCurrentMul)
      ? Math.min(2.2, Math.max(0.5, swimCurrentMul)) : 1;
    if (this.helicopter) {
      this.helicopter.wind.set(wind.x, 0, wind.z);
      this.helicopter.turbulence = this.weatherTurbulence;
    }
    if (this.aircraft) {
      this.aircraft.wind.set(wind.x, 0, wind.z);
      // Turbulence from the same weather state: wind strength
      // plus wet (rain) air plus storm, capped conservative.
      this.aircraft.turbulence = Math.min(1, Math.max(this.weatherTurbulence,
        Math.hypot(wind.x, wind.z) / 9 + this.weatherWet * 0.35
        + this.weatherStorm * 0.45));
    }
  }
  /** Round 81 aircraft cue hook (servo / stall warning). */
  onAircraftCue?: (kind: 'servo' | 'stall-warning') => void;
  private stallCueT = 0;
  /** Stage 8: remove + GPU-dispose a procedural object subtree
   *  (vehicle/occupant/cockpit). Repeated enter/exit/load cycles used
   *  to drop references without disposing, leaking geometries,
   *  materials and (for the cockpit) whole object subtrees. */
  private disposeObject(root: THREE.Object3D | null) {
    if (!root) return;
    this.objects.remove(root);
    root.userData.dispose?.();
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => materials.add(m));
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  }

  /** Audio hooks (Phase 8 §14): set by CityScene/main when sound on. */
  onHorn?: () => void;
  onCollisionSound?: (strength: number) => void;
  onDoorSound?: () => void;
  onFootstep?: (surface: string) => void;
  /** OVERHAUL PHASE 7 (§13): the helicopter left parked after
   *  landing and stepping out — re-enterable, damage retained. */
  private parkedHeli: { x: number; z: number; yaw: number; damage: number } | null = null;
  private heliLookYaw = 0; private heliLookPitch = 0;
  private heliLookYawApplied = 0; private heliLookPitchApplied = 0;
  private rotorWash: { points: THREE.Points; vel: Float32Array } | null = null;
  /** Rotor-wash reaction hook (people look up / step back). */
  onRotorWash?: (x: number, z: number, radius: number, strength: number) => void;
  private cockpit: THREE.Group | null = null;
  private cyclic = { forward: 0, lateral: 0 };
  private walkAxes = {forward:0,lateral:0};
  private airport: { position: THREE.Vector3; yaw: number; runwayLength: number; runwayWidth: number } | null = null;
  get helicopterCrash(): string | null { return this.helicopter?.crashed ? this.helicopter.crashReason : null; }
  get aircraftCrash(): string | null { return this.aircraft?.crashed ? this.aircraft.crashReason : null; }
  get aircraftKind(): AircraftClass | null { return this.aircraft?.kind ?? null; }
  /** Round 77 test/QC view. */
  debugAircraft() {
    const a = this.aircraft;
    return {
      kind: a?.kind ?? null, view: this.aircraftView,
      parked: Object.keys(this.parkedAircraft),
      meshes: [...this.aircraftMeshes.keys()],
      grounded: a?.grounded ?? null, airspeed: a?.airspeed ?? null,
      heading: a?.heading ?? null, pitch: a?.pitch ?? null, throttle: a?.throttle ?? null,
      rotationSpeedMs: a?.rotationSpeedMs ?? null,
      flap: a?.flap ?? null, turbulence: a?.turbulence ?? null,
      storm: this.weatherStorm,
      agl: a?.agl ?? null, gearDown: a?.gearDown ?? null,
      damage: a?.damage ?? null, crashed: a?.crashed ?? null,
      lastTouchdown: a?.lastTouchdown ?? null,
    };
  }
  setHelicopterAirport(position: THREE.Vector3, yaw: number, runwayLength=0, runwayWidth=30) { this.airport={position:position.clone(),yaw,runwayLength,runwayWidth}; }
  setHelicopterCyclic(forward:number,lateral:number) { this.cyclic={forward,lateral}; }
  setWalkJoystick(forward:number,lateral:number) {
    this.walkAxes={forward:Number.isFinite(forward)?THREE.MathUtils.clamp(forward,-1,1):0,lateral:Number.isFinite(lateral)?THREE.MathUtils.clamp(lateral,-1,1):0};
  }
  private route: THREE.Vector3[] = [];
  private distances: number[] = [];
  private progress = 0;
  private car: CarPhysics | null = null;
  private ride: RidePhysics | null = null;
  private rideAxes={forward:0,lateral:0};
  /** View offsets for orbiting around the ridden vehicle; they never affect steering. */
  private rideCameraYaw = 0;
  private rideCameraHeight = 0;
  setRideJoystick(forward:number,lateral:number){this.rideAxes={forward:THREE.MathUtils.clamp(Number.isFinite(forward)?forward:0,-1,1),lateral:THREE.MathUtils.clamp(Number.isFinite(lateral)?lateral:0,-1,1)};}
  private checkpointIndex = 0;
  private raceStarted = false;
  private roadSegments: { a: THREE.Vector3; b: THREE.Vector3; width: number; surface: RoadSurfaceKind; isBridge: boolean; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private roadCells = new Map<string, number[]>();
  /** Stage 5 (round 67): grid-indexed ground sampler over the
   *  same road segments + the player's foot-contact resolver. */
  private groundSampler: RoadGroundSampler | null = null;
  private walkGround = new GroundContact();
  private elapsed = 0;
  private finished = false;
  private footprints: { ring: THREE.Vector2[]; height: number; minHeight: number; minX: number; maxX: number; minZ: number; maxZ: number; id?: string }[] = [];
  private buildingFootprintCount = 0;
  /** OVERHAUL PHASE 4 (§8/§9): enterable buildings + persistent
   *  door/lock/key/object state. The store survives stop()/start()
   *  so the world remembers doors within the session. */
  readonly interiorStore = new InteriorStore();
  private enterables: EnterableBuilding[] = [];
  private enterableCells = new Map<string, number[]>();
  private activeInterior: { eb: EnterableBuilding; view: InteriorGroup; layout: InteriorLayout; greeted: boolean } | null = null;
  private doorView: { eb: EnterableBuilding; view: InteriorGroup } | null = null;
  private interiorPromptText = '';
  /** ROUND 82: ambient NPC door use near the player (capped 1). */
  private npcDoorT = 18;
  private npcDoorOpenT = 0;
  private npcDoorEb: EnterableBuilding | null = null;
  private insideInterior = false;
  private interiorGround = 0;
  private seatedAt: { eb: EnterableBuilding; item: InteriorItem; x: number; z: number; yaw: number } | null = null;
  private footprintCells = new Map<string, number[]>();
  private waterPolygons: { ring: THREE.Vector2[]; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private waterPolyCells = new Map<string, number[]>();
  private waterSegments: { ax: number; az: number; bx: number; bz: number; halfWidth: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private waterSegCells = new Map<string, number[]>();
  private abort = new AbortController();
  private canvas: HTMLCanvasElement;
  private walkPhase = 0;
  private walkVelocity = new THREE.Vector3();
  private walkTurnRate = 0;
  private walker: THREE.Group | null = null;
  private walkerBody: CharacterBody | null = null;
  /** Player customisation (Settings panel): which cast
   * member the player is, and clothing tints. Applied at
   * walk start, on the model-load swap, and live through
   * the setters below. */
  playerModel: PlayerCharacter = 'hoodie';
  playerTint: Required<ClothingTint> = { top: null, trousers: null };
  /** Round 80: chosen Nepali cast archetype (null = model default). */
  playerArchetype: NepaliArchetypeId | null = null;
  /** Round 80 game systems: while a menu screen is open the world
   *  is paused (CityScene feeds dt=0) and explore ignores keys;
   *  Escape asks main.ts for the pause menu instead of exiting. */
  uiPaused = false;
  onPauseRequest?: () => void;
  /** Round 80 recovery hook: explosion/arrest already respawned
   *  here; main.ts applies the unified fee/time/banner rules. */
  onRecovery?: (kind: 'explosion' | 'arrest', placeName: string | null, x: number, z: number) => void;
  /** Round 80 input remapping: physical code -> canonical code. */
  keyRemap = new Map<string, string>();
  lookSensitivity = 1;
  invertY = false;
  baseFov = WALK_FOV;
  swimSpeedScale = 1;
  private walkEye: THREE.Vector3 | null = null;
  private walkGroundY = 0;
  private walkView: 'third' | 'first' = 'first';
  private walkSnap = false;
  private walkerBlend = 0;
  private dynamicCollision:((x:number,z:number,radius:number)=>boolean)|null=null;
  private dynamicResolve:((x:number,z:number,radius:number)=>{hit:boolean;nx:number;nz:number;depth:number})|null=null;
  setDynamicCollision(
    check:(x:number,z:number,radius:number)=>boolean,
    resolve?:(x:number,z:number,radius:number)=>{hit:boolean;nx:number;nz:number;depth:number},
  ){this.dynamicCollision=check;this.dynamicResolve=resolve??null;}
  private extraColliders: { ring: THREE.Vector2[]; height: number; minHeight?: number }[] = [];
  onExit?: () => void;
  /** OVERHAUL PHASE 2: E-key greeting — CityScene answers with the
   * nearest NPC's line (or null when nobody is in talking range). */
  onInteract?: () => string | null;
  private talkPromptText = '';
  /** OVERHAUL PHASE 3 (§4): vehicle entry/exit/takeover. CityScene
   *  provides the nearest enterable traffic vehicle + claim hook. */
  findVehicle?: (x: number, z: number) => EnterableVehicle | null;
  claimVehicle?: (id: number) => boolean;
  private entry: VehicleEntry | null = null;
  /** CAR FIX: cars and the race start in the chase camera (the
   * cockpit-first start read as being stuck in the passenger's view);
   * C toggles, and the choice is remembered for the session. */
  private driveView: 'cockpit' | 'chase' = 'chase';
  private driveViewPref: 'cockpit' | 'chase' = 'chase';
  private vehiclePromptText = '';
  private promptTimer = 0;
  private occupantFigure: THREE.Group | null = null;
  /** The detailed vehicle left parked in the world after exit —
   *  re-enterable; never teleports or vanishes. */
  private parkedDrive: { kind: DriveKind; x: number; z: number; yaw: number; damage: VehicleDamage; owned: boolean; title: VehicleTitle } | null = null;
  /** Stage 8: visual of the parked vehicle while the player drives a
   *  different one — it stays in the world instead of vanishing, and
   *  is retired (disposed) when a new vehicle is parked, so at most
   *  two detailed vehicle meshes ever exist. */
  private parkedMesh: THREE.Group | null = null;
  /** OVERHAUL PHASE 6 (§12/§19/§25/§27): damage, wanted state,
   *  inventory, errands and persistence. These survive stop()/
   *  start() and camera/area changes; save/load serializes them. */
  readonly inventory = new Inventory();
  readonly wanted: WantedState = freshWanted();
  private damageState: VehicleDamage = freshDamage();
  private vehicleOwned = false;
  /** Round 78 vehicle systems: gearbox/RPM, indicators/hazard,
   *  ownership title (lock/key/rent/trunk), night factor for the
   *  headlight cone, catalogue offer at a workshop POI. */
  private gearbox: GearboxState = freshGearbox();
  private lastShiftDir: 'up' | 'down' | null = null; // R102 shift jerk
  private feelTime = 0; // R102 deterministic camera shake clock
  private indicator: IndicatorState = 0;
  private indicatorAge = 0;
  private title: VehicleTitle = freshTitle('car');
  private trunkAnim = 0;
  private lightBarOn = false;
  private nightFactor = 0;
  private alarmCueT = 0;
  private offerIndex = 0;
  /** R110: a workshop hire offer is on screen (set by cycleOffer,
   *  cleared on a successful confirm, a failed cycle, or stop()),
   *  so touch can show the Rent button only while it means
   *  something. Walking out of hire range hides it via
   *  touchContext()'s nearWorkshop check. */
  private offerShown = false;
  /** R110: cached nearWorkshop probe for touchContext() —
   *  findPlace scans the repair-place pool, so it runs at most
   *  twice a second instead of every frame. */
  private workshopProbe: { at: number; near: boolean } | null = null;
  /** R110: touch "Pack" button / KeyI tap action. main.ts owns the
   *  inventory overlay, so it wires this to the same toggle the
   *  inventory key binding uses. */
  onInventoryRequest?: () => void;
  onVehicleCue?: (kind: 'indicator-click' | 'gear-shift' | 'alarm' | 'lock' | 'door') => void; // R98: door thunk wired (kind was dead)
  setNightFactor(n: number) { this.nightFactor = Math.min(1, Math.max(0, n)); }
  private hasKey(title: VehicleTitle = this.title): boolean {
    return !!title.keyId && !!this.inventory.find(title.keyId);
  }
  debugVehicleSystems() {
    return {
      gear: gearLabel(this.gearbox), rpm: Math.round(this.gearbox.rpm),
      indicator: this.indicator, ownership: this.title.ownership,
      locked: this.title.locked, hasKey: this.hasKey(),
      trunkOpen: this.title.trunkOpen, alarmT: this.title.alarmT,
      parkedKind: this.parkedDrive?.kind ?? null,
      parkedLocked: this.parkedDrive?.title.locked ?? null,
    };
  }
  private fx = new DamageFx();
  private prevCollided = false;
  private recklessT = 0;
  private offenseCooldown = 0;
  private notice = '';
  private noticeT = 0;
  private errand: Errand | null = null;
  private errandSeed = 1;
  /** Stage 7: objective marker over the current errand target
   *  (real named POI). Hidden unless an errand is active in an
   *  explore mode — zero draw calls otherwise (bench-safe). */
  private errandPin = new LocationPin('#f59e0b');
  /** Stage 7: synthesized errand/greet cues (CityScene owns the
   *  audio; off by default, user-gesture gated there). */
  onErrandCue?: (kind: 'errand-pickup' | 'errand-done' | 'errand-fail') => void;
  readonly stats = { errandsDone: 0, repairs: 0, explosions: 0 };
  private police: {
    group: THREE.Group; x: number; z: number; yaw: number; speed: number;
    red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial; stopT: number;
  } | null = null;
  private dropped: { item: InventoryItem; mesh: THREE.Mesh; x: number; z: number;
    vx?: number; vy?: number; vz?: number; y?: number }[] = [];
  /** Round 79 loot/economy: looted containers, trunk/glovebox
   *  contents, carried item, economy stats (persist in save). */
  readonly loot = new LootState();
  private worldHour = 12;
  setHour(hour: number) { this.worldHour = ((hour % 24) + 24) % 24; }
  private search: { id: string; kind: ContainerKind; ownership: ContainerOwnership;
    session: SearchSession; x: number; z: number; heldFor: number; witnessed: boolean } | null = null;
  private lootPromptText = '';
  private catalogue: { venue: VenueKind; placeName: string; mode: 'buy' | 'sell';
    index: number } | null = null;
  private carriedMesh: THREE.Mesh | null = null;
  private worldItems: { item: InventoryItem; x: number; z: number; taken: boolean }[] = [];
  private worldItemMesh: THREE.InstancedMesh | null = null;
  private props: { kind: DestructibleKind; slot: number; x: number; z: number; yaw: number; broken: number; env: DestructibleState }[] = [];
  private propMeshes: Partial<Record<DestructibleKind, THREE.InstancedMesh>> = {};
  /** Round 83: witness count hook (CityScene -> traffic); property
   *  heat only lands when somebody saw the damage. */
  countWitnesses?: (x: number, z: number, radius: number) => number;
  /** Round 83 pooled environment interactions (decals, ripples,
   *  particles) — hidden while empty, explore mode only. */
  private envFx = new EnvFx();
  private envPrints = new FootprintPool();
  private envTires = new TireMarkPool();
  private envRipples = new RipplePool();
  private envParticles = new EnvParticlePool();
  private dustDevil = new DustDevil(); // ROUND 138 dry-wind street whirlwind
  private envMud = new MudCoat();
  private playerSteps = new FootstepTracker();
  private npcSteps = new Map<number, FootstepTracker>();
  private envEmitAcc = { dust: 0, mud: 0, spray: 0, leaf: 0, foot: 0, smoke: 0 }; // ROUND 109 tyre smoke
  private envTime = 0;
  private mudTintBase = new WeakMap<THREE.Material, THREE.Color>();
  private mudTintApplied = -1;
  private propGroup = new THREE.Group();
  /** CityScene hooks: real named places (hospital respawn,
   *  workshop repair, errand endpoints, prop spots), danger
   *  reactions and traffic scuffing. */
  findPlace?: (kind: 'hospital' | 'workshop' | 'police', x: number, z: number) => ErrandPlace | null;
  errandPlaces?: () => ErrandPlace[];
  onDanger?: (x: number, z: number, radius?: number) => void;
  /** Round 101 crash boom hook (severity 0..1); CityScene owns audio. */
  onCrashBlast?: (severity: number, delayS?: number) => void;
  private crashFire: { x: number; y: number; z: number; plan: CrashPlan; t: number } | null = null;
  private crashShake: { plan: CrashPlan; t: number } | null = null;
  // R107 accessibility: honour prefers-reduced-motion for shake/FOV.
  private reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  scuffTraffic?: (x: number, z: number, severity: number) => boolean;
  private driveTime = 0;
  private talkMessage = '';
  private talkMessageT = 0;
  private jumpY = 0;
  private jumpVy = 0;
  private landDipT = 99; // ROUND 116 landing camera dip
  private landDipStrength = 0;
  private prevWalkVel = { x: 0, z: 0 }; // ROUND 117 body lean
  private leanState: WalkLean = { pitch: 0, roll: 0 };
  private exertion = 0; // ROUND 118 sprint breath + lens
  private breathPhase = 0;
  private crouched = false;
  private walkTime = 0;
  /** Round 76 swim/climb: water index over the data geometry
   *  landscape.ts already draws (ponds + waterways), swim state,
   *  pooled splash points (hidden unless splashing — zero bench
   *  draw calls), mantle traversal and generic ladder volumes
   *  (none placed: no ladder is evidenced in the data). */
  private waterIndex: WaterIndex | null = null;
  private swim = new SwimState();
  private splashPool = new SplashPool();
  private splashPoints: THREE.Points | null = null;
  private mantle: { plan: MantlePlan; t: number } | null = null;
  private mantlePromptText = '';
  private spaceWasDown = false;
  private ladders: LadderVolume[] = [];
  private ladder = new LadderClimb();
  /** Splash cue hook (CityScene -> worldAudio 'splash'). */
  onSplash?: (strength: number) => void;
  get waterMode(): WaterMode { return this.swim.mode; }
  get isSwimming(): boolean { return this.swim.mode === 'swim'; }
  /** Register evidenced ladder volumes (none exist in current data). */
  setLadders(list: LadderVolume[]) { this.ladders = list; }
  debugSwimClimb() {
    return {
      mode: this.swim.mode, depth: this.swim.depth, wet: this.swim.wet,
      waterBodies: this.waterIndex?.size ?? 0,
      mantling: !!this.mantle, ladderActive: this.ladder.active,
      laddersPlaced: this.ladders.length, splashAlive: this.splashPool.alive,
    };
  }
  private resetSwimClimb() {
    this.swim.reset(); this.mantle = null; this.ladder.reset();
    this.mantlePromptText = ''; this.spaceWasDown = false;
    this.splashPool.clear();
    if (this.splashPoints) this.splashPoints.visible = false;
    if (this.walker) { this.walker.rotation.x = 0; this.walker.rotation.z = 0; }
  }
  /** Contextual prompt shown only while an NPC is in talking range. */
  setTalkPrompt(text: string) { this.talkPromptText = text; }
  get isCrouched() { return this.crouched; }
  private worldInside: ((x:number,z:number)=>boolean) | null = null;
  private worldReady: ((x:number,z:number)=>boolean) | null = null;
  private waitingForWorld = false;
  private latestWorld: CityData | null = null;
  private latestPaths: RoadPath[] = [];

  /** OVERHAUL PHASE 8 (§14): audio state for the layered world sound. */
  audioState(): { engineRpm: number; engineLoad: number; speed: number; rotor: number; interior: boolean; aircraft: number; aircraftJet: boolean; engineHz: number; cabin: boolean; slip: number; rotorLoad: number; feel01: number } {
    const driving = ['drive', 'race', 'bike', 'tuktuk'].includes(this.mode);
    const speed = this.car ? Math.abs(this.car.speed) : this.ride ? Math.abs(this.ride.speed) : 0;
    // Round 78: drive-mode pitch follows the real gearbox RPM
    // model per kind (diesel growl / petrol / moto).
    const inDrive = this.mode === 'drive' && this.entry;
    return {
      engineRpm: inDrive
        ? (this.entry!.engineOn ? 0.08 + rpm01(this.gearbox, this.entry!.vehicle.kind) * 0.92 : -1)
        : driving ? Math.min(1, 0.18 + speed / 32) : -1,
      engineHz: inDrive && this.entry!.engineOn
        ? engineHzFor(this.entry!.vehicle.kind, this.gearbox) : 0,
      engineLoad: driving ? Math.min(1, Math.abs(this.car?.accel ?? 0) / 6 + (this.car?.wheelspin01 ?? 0) * .35) : this.ride ? Math.min(1, Math.abs(this.ride.accel) / 6) : 0, // R102
      speed,
      rotor: this.mode === 'helicopter' && this.helicopter ? this.helicopter.rotorSpeed : 0,
      interior: this.insideInterior || ((this.mode === 'drive' || this.mode === 'race') && this.driveView === 'cockpit') || (this.mode === 'helicopter' && this.helicopterView === 'cockpit') || (this.mode === 'jet' && this.aircraftView === 'cockpit'),
      // Round 77: aircraft engine spool for the synth cue.
      aircraft: this.mode === 'jet' && this.aircraft ? this.aircraft.spool : 0,
      aircraftJet: this.aircraft?.kind === 'jet',
      // Round 81: cabin muffling in flight cockpits; tyre slip
      // for squeal/spray layers.
      cabin: (this.mode === 'helicopter' && this.helicopterView === 'cockpit')
        || (this.mode === 'jet' && this.aircraftView === 'cockpit'),
      slip: this.car ? Math.min(1, Math.max(Math.abs(this.car.slip) / 0.35, this.car.screech01, this.car.drift01)) : this.ride ? this.ride.rearSlide01 : 0, // R102
      rotorLoad: this.mode === 'helicopter' && this.helicopter ? this.helicopter.rotorLoad01 : 0,
      feel01: this.mode === 'jet' && this.aircraft ? Math.max(this.aircraft.buffet01, this.aircraft.dragNoise01, this.aircraft.brakeJudder01)
        : this.mode === 'helicopter' && this.helicopter ? this.helicopter.vibration01
        : this.car ? this.car.shake01 : this.ride ? this.ride.shake01 : 0,
    };
  }

  get position(): THREE.Vector3 | null {
    return this.mode==='map'?null:this.ride?.position??this.car?.position??this.helicopter?.position??this.aircraft?.position??(this.mode==='walk'?this.walkEye:null)??this.camera.position;
  }

  get navigation(): {heading:number;course:number|null}|null {
    if(this.helicopter)return movementNavigation(this.helicopter.yaw,this.helicopter.velocity.x,this.helicopter.velocity.z);
    if(this.ride)return movementNavigation(this.ride.yaw,this.ride.velocity.x,this.ride.velocity.z);
    if(this.car)return movementNavigation(this.car.yaw,this.car.velocity.x,this.car.velocity.z);
    if(this.aircraft)return movementNavigation(this.aircraft.yaw,this.aircraft.velocity.x,this.aircraft.velocity.z);
    if(this.mode==='walk')return movementNavigation(this.yaw,this.walkVelocity.x,this.walkVelocity.z);
    return null;
  }

  setWorldBoundary(inside:(x:number,z:number)=>boolean, ready?:(x:number,z:number)=>boolean) {
    this.worldInside=inside;this.worldReady=ready??null;
  }

  private makeCollider(ring: THREE.Vector2[], height: number, minHeight = 0) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of ring) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minZ) minZ = p.y; if (p.y > maxZ) maxZ = p.y;
    }
    return { ring, height, minHeight, minX, maxX, minZ, maxZ };
  }

  refreshWorld(data:CityData,paths:RoadPath[]) {
    this.latestWorld=data;this.latestPaths=paths;
    const proj=new LocalProjection(data.bbox);
    this.footprints=(data.buildings??[]).filter(b=>!b.isPart&&b.minHeight<2).map(b=>({...this.makeCollider(b.polygon[0].map(p=>new THREE.Vector2(...proj.project(p))),b.height,b.minHeight??0),id:b.id}));
    this.buildingFootprintCount=this.footprints.length;
    for(const extra of this.extraColliders)this.footprints.push(this.makeCollider(extra.ring,extra.height,extra.minHeight??0));
    this.indexFootprints();
    // OVERHAUL PHASE 4: derive enterable buildings (front = side
    // nearest a road, via a coarse road-point grid).
    const roadPts: [number, number][] = [];
    for (const path of paths) for (let i = 0; i < path.pts.length; i++) {
      roadPts.push(path.pts[i]);
      const next = path.pts[i + 1];
      if (next) {
        const steps = Math.floor(Math.hypot(next[0] - path.pts[i][0], next[1] - path.pts[i][1]) / 12);
        for (let k = 1; k < steps; k++) roadPts.push([path.pts[i][0] + (next[0] - path.pts[i][0]) * k / steps, path.pts[i][1] + (next[1] - path.pts[i][1]) * k / steps]);
      }
    }
    const roadGrid = new Map<string, [number, number][]>();
    for (const pt of roadPts) {
      const key = `${Math.floor(pt[0] / 40)}:${Math.floor(pt[1] / 40)}`;
      const cell = roadGrid.get(key) ?? []; cell.push(pt); roadGrid.set(key, cell);
    }
    const roadDistance = (x: number, z: number) => {
      let best = 400;
      for (let cx = Math.floor(x / 40) - 2; cx <= Math.floor(x / 40) + 2; cx++)
        for (let cz = Math.floor(z / 40) - 2; cz <= Math.floor(z / 40) + 2; cz++)
          for (const pt of roadGrid.get(`${cx}:${cz}`) ?? []) best = Math.min(best, Math.hypot(pt[0] - x, pt[1] - z));
      return best;
    };
    this.enterables = [];
    this.enterableCells.clear();
    for (const b of data.buildings) {
      const ring = b.polygon[0].map((pt) => proj.project(pt)) as [number, number][];
      const eb = deriveEnterable(b, ring, roadDistance);
      if (!eb) continue;
      const idx = this.enterables.length;
      this.enterables.push(eb);
      const key = `${Math.floor(eb.door.x / 40)}:${Math.floor(eb.door.z / 40)}`;
      const cell = this.enterableCells.get(key) ?? []; cell.push(idx); this.enterableCells.set(key, cell);
    }
    // A refresh while inside keeps the live interior (same building id).
    if (this.activeInterior && !this.enterables.some((e) => e.id === this.activeInterior!.eb.id)) {
      this.activeInterior.view.dispose(); this.objects.remove(this.activeInterior.view.group);
      this.activeInterior = null; this.insideInterior = false; this.interiorGround = 0; this.seatedAt = null;
    }
    this.roadSegments=[];this.roadCells.clear();
    for(const p of paths){
      if(p.road.cls==='path'||p.road.tunnel)continue;
      const isBridge=!!p.road.bridge||p.heights.some(h=>h>0.8);
      const width=p.road.width||6;
      for(let i=1;i<p.pts.length;i++){
        const a=new THREE.Vector3(p.pts[i-1][0],p.heights[i-1]??0,p.pts[i-1][1]);
        const b=new THREE.Vector3(p.pts[i][0],p.heights[i]??0,p.pts[i][1]);
        const pad=width/2+2;
        const minX=Math.min(a.x,b.x)-pad,maxX=Math.max(a.x,b.x)+pad;
        const minZ=Math.min(a.z,b.z)-pad,maxZ=Math.max(a.z,b.z)+pad;
        const idx=this.roadSegments.length;
        this.roadSegments.push({a,b,width,surface:roadSurfaceKind(p.road),isBridge,minX,maxX,minZ,maxZ});
        for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
          for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
            const key=`${x}:${z}`,cell=this.roadCells.get(key)??[];cell.push(idx);this.roadCells.set(key,cell);
          }
      }
    }
    this.groundSampler=new RoadGroundSampler(this.roadSegments.map(seg=>({
      ax:seg.a.x,az:seg.a.z,bx:seg.b.x,bz:seg.b.z,ay:seg.a.y,by:seg.b.y,
      width:seg.width,surface:seg.surface,
    })));
    this.waterPolygons=[];this.waterPolyCells.clear();
    for(const area of data.areas??[]){
      if(area.kind!=='water'||!area.polygon?.[0]?.length)continue;
      const ring=area.polygon[0].map(p=>new THREE.Vector2(...proj.project(p)));
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(const p of ring){if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;if(p.y<minZ)minZ=p.y;if(p.y>maxZ)maxZ=p.y;}
      const idx=this.waterPolygons.length;
      this.waterPolygons.push({ring,minX,maxX,minZ,maxZ});
      for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
        for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
          const key=`${x}:${z}`,cell=this.waterPolyCells.get(key)??[];cell.push(idx);this.waterPolyCells.set(key,cell);
        }
    }

    this.waterSegments=[];this.waterSegCells.clear();
    for(const w of data.waterways??[]){
      if(!w.line||w.line.length<2)continue;
      const halfWidth=Math.max(0.5,(w.width||4)/2);
      const pts=w.line.map(p=>proj.project(p));
      for(let i=1;i<pts.length;i++){
        const [ax,az]=pts[i-1],[bx,bz]=pts[i];
        const minX=Math.min(ax,bx)-halfWidth,maxX=Math.max(ax,bx)+halfWidth;
        const minZ=Math.min(az,bz)-halfWidth,maxZ=Math.max(az,bz)+halfWidth;
        const idx=this.waterSegments.length;
        this.waterSegments.push({ax,az,bx,bz,halfWidth,minX,maxX,minZ,maxZ});
        for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
          for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
            const key=`${x}:${z}`,cell=this.waterSegCells.get(key)??[];cell.push(idx);this.waterSegCells.set(key,cell);
          }
      }
    }
    // Round 76: swim water = exactly what landscape.ts draws —
    // kind:'water' polygons + non-intermittent waterway ribbons.
    // No new water body is invented; intermittent beds stay dry.
    this.waterIndex=new WaterIndex(
      (data.areas??[]).filter(a=>a.kind==='water').map(a=>({
        rings:a.polygon.map(r=>r.map(p=>proj.project(p))),
      })),
      (data.waterways??[]).map(w=>({
        pts:w.line.map(p=>proj.project(p)),width:w.width,intermittent:w.intermittent,
      })),
    );
    // Round 77: a data runway centreline (AREA-011 shape) anchors
    // the parked aircraft + landing guidance on the real strip.
    // Snapshot/demo carry none; main.ts sets the evidenced anchor
    // explicitly when travelling to the airport.
    const runway = airstripLayout(data, proj).runways[0];
    if (runway) {
      this.airport = {
        position: new THREE.Vector3(runway.mid[0], 0, runway.mid[1]),
        yaw: runway.yaw, runwayLength: runway.lengthM, runwayWidth: runway.widthM,
      };
    }
  }

  /**
   * Stage 5: ground height under a walker at (x,z) — interior
   * floor inside, door step at the threshold, road height with
   * kerb blend outside. A road deck far above the feet (bridge
   * overhead) is not ground and is ignored.
   */
  private walkGroundTarget(x:number,z:number):number{
    if(this.insideInterior)return this.interiorGround;
    let target=this.groundSampler?this.groundSampler.sample(x,z).height:0;
    if(target-this.walkGround.y>1.2)target=0;
    const eb=this.activeInterior?.eb??this.doorView?.eb;
    if(eb){
      const l=toLocal(eb,x,z);
      // Door step slab (interiors.ts: 1.5 x 0.8 m, top 0.14 m).
      if(Math.abs(l.x-eb.doorX)<0.75&&l.z>eb.depth/2+0.02&&l.z<eb.depth/2+0.82){
        target=Math.max(target,0.14);
      }
    }
    return target;
  }

  /** Round 76: nearby existing colliders in swimClimb shape. Only
   *  the footprint grid cells around the player are converted. */
  private nearbyClimbColliders(x:number,z:number){
    const indices=new Set<number>();
    for(let cx=Math.floor((x-2)/40);cx<=Math.floor((x+2)/40);cx++)
      for(let cz=Math.floor((z-2)/40);cz<=Math.floor((z+2)/40);cz++)
        for(const index of this.footprintCells.get(`${cx}:${cz}`)??[])indices.add(index);
    return [...indices].map(i=>({
      ring:this.footprints[i].ring.map(p=>[p.x,p.y] as [number,number]),
      height:this.footprints[i].height,
    }));
  }

  /** Mantle/vault candidate ahead of the player, or null. Works
   *  from dry ground, wading and swimming (climb-out over a low
   *  bank fence/railing); never inside an interior or seated. */
  private mantleCandidate(running:boolean):MantlePlan|null{
    if(!this.walkEye||this.insideInterior||this.seatedAt||this.crouched||carryBlocks(this.loot.carried,'climb'))return null;
    const dirX=-Math.sin(this.yaw),dirZ=-Math.cos(this.yaw);
    const fromY=this.swim.mode==='swim'?0:this.walkGround.y;
    return findMantle(this.walkEye.x,this.walkEye.z,dirX,dirZ,
      this.nearbyClimbColliders(this.walkEye.x,this.walkEye.z),
      (x,z,radius)=>this.blocked(x,z,1.7,radius),
      {running,fromY,landY:0});
  }

  private tryLadderAttach():boolean{
    if(carryBlocks(this.loot.carried,'climb')){this.showNotice(carryBlockLine(this.loot.carried!,'climb'));return false;}
    if(!this.walkEye||!this.ladders.length||this.ladder.active)return false;
    return this.ladder.tryAttach(this.walkEye.x,this.walkEye.z,this.yaw,this.ladders);
  }

  /** Shared camera/walker placement for mantle + ladder frames. */
  private placeTraversalEye(x:number,feetY:number,z:number,pitch:number,crouch:number,dt:number){
    const eye=new THREE.Vector3(x,feetY+EYE_HEIGHT,z);
    (this.walkEye??(this.walkEye=new THREE.Vector3())).copy(eye);
    this.walkGround.snap(feetY);
    if(this.walker){
      this.walker.position.set(x,feetY,z);
      this.walker.rotation.order='YXZ';
      this.walker.rotation.y=this.yaw;
      this.walker.rotation.x=pitch;
      this.walker.rotation.z=0;
      this.walker.scale.y=crouch;
      this.walker.visible=this.walkView==='third';
      if(this.walkerBody)this.walkerBody.update(dt,0.6);
      else animateWalker(this.walker,this.walkPhase,0.6,0);
    }
    if(this.walkView==='third'&&this.walker){
      this.chase(eye.clone().add(new THREE.Vector3(0,-0.5,0)),this.yaw,4.2,
        THREE.MathUtils.clamp(2.0-this.pitch*1.4,.5,4.2),dt,false);
    }else{
      this.camera.position.copy(eye);
      this.controls.target.copy(eye).add(new THREE.Vector3(-Math.sin(this.yaw)*Math.cos(this.pitch),Math.sin(this.pitch),-Math.cos(this.yaw)*Math.cos(this.pitch)));
      this.camera.lookAt(this.controls.target);
    }
  }

  private updateMantle(dt:number){
    const m=this.mantle;if(!m)return;
    const seconds=THREE.MathUtils.clamp(dt,0,.25);
    m.t+=seconds/m.plan.duration;
    const pose=mantlePose(m.plan,Math.min(1,m.t));
    this.walkPhase+=dt*9;
    this.placeTraversalEye(pose.x,pose.y,pose.z,pose.pitch,pose.crouch,dt);
    this.status=m.plan.kind==='vault'?'Vaulting over':'Climbing over';
    if(m.t>=1){
      this.mantle=null;
      this.walkMove.set(0,0,0);
      this.walkGround.snap(m.plan.landY);
      if(this.walker){this.walker.rotation.x=0;this.walker.scale.y=1;}
      // Landing in water on the far side splashes next frame via
      // the normal swim transition; landing dry stays dry.
    }
  }

  private updateLadder(dt:number){
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const up=!!k('KeyW','ArrowUp'),down=!!k('KeyS','ArrowDown');
    const r=this.ladder.update(dt,up,down);
    const stand=this.ladder.standPoint();
    this.walkPhase+=dt*(up||down?7:0);
    if(r.exited){
      this.placeTraversalEye(r.exitX,r.exitY,r.exitZ,0,1,dt);
      this.walkGround.snap(r.exitY);
      this.status=r.exited==='top'?'Climbed up':'Climbed down';
      return;
    }
    if(stand)this.placeTraversalEye(stand.x,r.y,stand.z,-0.12,1,dt);
    this.status='Climbing · W up · S down';
  }

  private indexFootprints() {
    this.footprintCells.clear();
    this.footprints.forEach(({minX,maxX,minZ,maxZ},i)=>{
      for(let x=Math.floor(minX/40);x<=Math.floor(maxX/40);x++)
        for(let z=Math.floor(minZ/40);z<=Math.floor(maxZ/40);z++){
          const key=`${x}:${z}`,cell=this.footprintCells.get(key)??[];cell.push(i);this.footprintCells.set(key,cell);
        }
    });
  }

  /** Barriers that are not buildings (park walls, fences). They persist across world refreshes and merge into the collision index every time. */
  setExtraColliders(list: { ring: THREE.Vector2[]; height: number; minHeight?: number }[]) {
    this.footprints.length = this.buildingFootprintCount;
    this.extraColliders = list;
    for (const extra of list) this.footprints.push(this.makeCollider(extra.ring, extra.height, extra.minHeight ?? 0));
    this.indexFootprints();
  }

  constructor(private camera: THREE.PerspectiveCamera, private controls: MapControls, private scene: THREE.Scene, canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D city. In walk mode click or hold the right mouse button and drag to look around, use WASD to walk, scroll to zoom, Escape to exit.');
    const options = { signal: this.abort.signal };
    const editable = () => document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') || !!document.querySelector('dialog[open]');
    document.addEventListener('pointerlockchange', () => {
      // The browser consumes the first Escape pressed in
      // pointer lock and only releases the lock: the page
      // never receives that keydown. Treat losing the lock
      // in walk mode as the exit the user asked for, so a
      // single Escape always leaves the mode and the cursor
      // comes back with the overview, never mid-mode.
      if (this.mode === 'walk' && !this.uiPaused && document.pointerLockElement !== canvas) { this.exit(); this.onExit?.(); }
    }, options);
    window.addEventListener('keydown', (e) => {
      // Round 80: remapped physical keys act as their canonical key.
      const code = this.keyRemap.get(e.code) ?? e.code;
      if (code !== e.code) {
        try { Object.defineProperty(e, 'code', { value: code }); } catch { /* read-only event */ }
      }
      if (this.uiPaused) return; // menus own the keyboard (main.ts)
      if (e.code === 'Escape') {
        // A native dialog handles its own Escape (close or
        // cancel). Otherwise Escape always leaves the mode,
        // even when focus sits in a search box or panel:
        // focus must never trap the player in a mode.
        if (document.querySelector('dialog[open]')) return;
        // Round 80: Escape opens the pause menu (main.ts) when a
        // game is running; without the hook it exits as before.
        if (this.mode !== 'map' && this.onPauseRequest) { this.onPauseRequest(); return; }
        if (this.mode !== 'map') { this.exit(); this.onExit?.(); }
        return;
      }
      if (this.mode === 'map' || editable()) return;
      // R108: tap actions shared with touch buttons (tapAction).
      if(['KeyC','KeyG','KeyL'].includes(e.code)&&!e.repeat&&this.tapAction(e.code)){e.preventDefault();return;}
      if(e.code==='KeyF'){e.preventDefault();if(!e.repeat){if(this.mode==='walk'&&e.shiftKey)this.tryEnterVehicle('passenger');else this.tapAction('KeyF');}return;}
      if(e.code==='KeyB'&&this.mode==='jet'){e.preventDefault();if(!e.repeat)this.tapAction('KeyB');return;}
      if(e.code==='KeyV'&&this.mode==='drive'){e.preventDefault();if(!e.repeat)this.tapAction('KeyV');return;}
      // Round 78 vehicle keys (drive): Q/E indicators, Y hazard,
      // B selector P-R-N-D-M, [ ] manual shift, L light bar,
      // K lock/unlock, U trunk. Walk: K/U on the parked vehicle,
      // O workshop catalogue, Enter rent / Shift+Enter buy.
      if(this.mode==='drive'&&!e.repeat){
        if(e.code==='KeyQ'){e.preventDefault();this.indicator=this.indicator===-1?0:-1;this.indicatorAge=0;return;}
        if(e.code==='KeyE'){e.preventDefault();this.indicator=this.indicator===1?0:1;this.indicatorAge=0;return;}
        if(e.code==='KeyY'){e.preventDefault();this.tapAction('KeyY');return;}
        if(e.code==='KeyB'){e.preventDefault();this.tapAction('KeyB');return;}
        if(e.code==='BracketLeft'){e.preventDefault();if(this.entry&&manualShift(this.gearbox,this.entry.vehicle.kind,-1))this.onVehicleCue?.('gear-shift');return;}
        if(e.code==='BracketRight'){e.preventDefault();if(this.entry&&manualShift(this.gearbox,this.entry.vehicle.kind,1))this.onVehicleCue?.('gear-shift');return;}
        if(e.code==='KeyL'){e.preventDefault();this.lightBarOn=!this.lightBarOn;this.status=this.entry?.vehicle.kind==='emergency'?(this.lightBarOn?'Light bar on':'Light bar off'):'Headlights come on automatically at night';return;}
        // R110: K/U shared with touch via tapAction.
        if(e.code==='KeyK'){e.preventDefault();this.tapAction('KeyK');return;}
        if(e.code==='KeyU'){e.preventDefault();this.tapAction('KeyU');return;}
        if(e.code==='KeyJ'){e.preventDefault();this.tapAction('KeyJ',{shift:e.shiftKey});return;}
      }
      if(this.mode==='walk'&&!e.repeat){
        // R110: K/U/O/Enter shared with touch via tapAction;
        // Shift+Enter still buys (touch Enter only rents).
        if(e.code==='KeyK'){e.preventDefault();this.tapAction('KeyK');return;}
        if(e.code==='KeyU'){e.preventDefault();this.tapAction('KeyU');return;}
        if(e.code==='KeyO'){e.preventDefault();this.tapAction('KeyO');return;}
        if(e.code==='KeyJ'){e.preventDefault();this.tapAction('KeyJ',{shift:e.shiftKey});return;}
        if(e.code==='KeyM'){e.preventDefault();this.tapAction('KeyM',{shift:e.shiftKey});return;}
        if(e.code==='KeyZ'){e.preventDefault();this.tapAction('KeyZ');return;}
        if(e.code==='Enter'){e.preventDefault();this.tapAction('Enter',{shift:e.shiftKey});return;}
      }
      if(e.code==='KeyE'&&this.mode==='walk'){e.preventDefault();if(!e.repeat){
        // Round 79 hold-vs-tap: holding E searches a container in
        // reach; a quick tap keeps the old interact/greet action.
        if(this.beginSearch())return;
        this.tapAction('KeyE');}return;}
      if(e.code==='KeyX'&&this.mode==='walk'){e.preventDefault();if(!e.repeat)this.tapAction('KeyX');return;}
      // R110: R/T shared with touch via tapAction. (KeyI stays in
      // main.ts, which owns the overlay + the remappable binding;
      // the touch Pack button reaches it via onInventoryRequest.)
      if(e.code==='KeyR'&&(this.mode==='walk'||this.mode==='drive')){e.preventDefault();if(!e.repeat)this.tapAction('KeyR');return;}
      if(e.code==='KeyT'&&(this.mode==='walk'||this.mode==='drive')){e.preventDefault();if(!e.repeat)this.tapAction('KeyT');return;}
      if(e.code==='KeyP'&&this.mode==='walk'){e.preventDefault();if(!e.repeat)this.tapAction('KeyP',{shift:e.shiftKey});return;}
      if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','KeyR','KeyZ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space'].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
    }, options);
    window.addEventListener('keyup', e => { this.keys.delete(this.keyRemap.get(e.code) ?? e.code);
      if(e.code==='KeyE'&&this.search)this.releaseSearch(); }, options);
    window.addEventListener('blur', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);this.walkTurnRate=0;}, options);
    document.addEventListener('visibilitychange', () => {this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);this.walkTurnRate=0;}, options);
    // Look input feeds yaw/pitch targets through lookDelta (one
    // sensitivity, per-event spike clamp); update() damps the
    // applied angles toward them, so no single event — pointer
    // lock engage jumps included — can slam the view around.
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt: { x: number; y: number } | null = null;
    let downTravel = 0;
    let pinch = 0;
    canvas.addEventListener('pointerdown', e => {
      if (this.mode !== 'walk' && this.mode !== 'drive' && this.mode !== 'race' && this.mode !== 'helicopter' && this.mode !== 'jet') return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY }; downTravel = 0; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    }, options);
    canvas.addEventListener('pointermove', e => {
      if ((this.mode === 'walk' || this.mode === 'drive' || this.mode === 'race') && document.pointerLockElement === canvas) {
        const d = lookDelta(e.movementX, e.movementY * (this.invertY ? -1 : 1), this.lookScale() * this.lookSensitivity);
        this.lookYaw += d.dyaw;
        this.lookPitch = clampPitch(this.lookPitch + d.dpitch);
        return;
      }
      const prev = pointers.get(e.pointerId);
      if (!prev || (this.mode !== 'walk' && this.mode !== 'drive' && this.mode !== 'race' && this.mode !== 'helicopter' && this.mode !== 'jet')) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // Two fingers: pinch dollies the camera; look is suspended
        // so the second finger cannot corrupt the drag anchor.
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) this.dollyBy(pinchFactor(pinch, dist));
        pinch = dist;
        return;
      }
      if (!(e.buttons & 1)) return;
      const d = lookDelta(e.clientX - prev.x, (e.clientY - prev.y) * (this.invertY ? -1 : 1), this.lookScale() * this.lookSensitivity);
      if (this.mode === 'helicopter') {
        // Phase 7: drag to look around the cockpit (clamped to
        // what a seated pilot can see); applied angles damp.
        this.heliLookYaw = THREE.MathUtils.clamp(this.heliLookYaw + d.dyaw, -2.2, 2.2);
        this.heliLookPitch = THREE.MathUtils.clamp(this.heliLookPitch + d.dpitch, -.7, .55);
      } else if (this.mode === 'jet') {
        // Round 77: same clamped drag-look in the aircraft cockpit.
        this.aircraftLookYaw = THREE.MathUtils.clamp(this.aircraftLookYaw + d.dyaw, -2.2, 2.2);
        this.aircraftLookPitch = THREE.MathUtils.clamp(this.aircraftLookPitch + d.dpitch, -.7, .55);
      } else {
        this.lookYaw += d.dyaw;
        this.lookPitch = clampPitch(this.lookPitch + d.dpitch);
      }
      if (downAt) downTravel = Math.max(downTravel, Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y));
    }, options);
    const releasePointer = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) downAt = null;
    };
    canvas.addEventListener('pointerup', releasePointer, options);
    canvas.addEventListener('pointercancel', releasePointer, options);
    canvas.addEventListener('lostpointercapture', releasePointer, options);
    canvas.addEventListener('wheel', e => {
      if (this.mode === 'map') return; // MapControls owns the wheel in map mode.
      e.preventDefault();
      this.dollyBy(wheelFactor(e.deltaY, e.deltaMode));
    }, { ...options, passive: false });
    canvas.addEventListener('click', e => {
      const travelled = downTravel; downTravel = 0;
      if ((this.mode !== 'walk' && this.mode !== 'drive' && this.mode !== 'race') || document.pointerLockElement === canvas) return;
      canvas.focus();
      // A click that ends a look-drag must not capture the mouse:
      // only a clean click asks for pointer lock.
      if (travelled > 6 || (e as PointerEvent).pointerType === 'touch') return;
      try { const request = canvas.requestPointerLock?.(); request?.catch(() => {}); } catch { /* Drag-look remains available. */ }
    }, options);
    let drag: { x: number; y: number } | null = null;
    let orbitDrag: { id: number; x: number; y: number } | null = null;
    window.addEventListener('contextmenu', e => {
      if (this.mode === 'walk' || this.mode === 'race' || this.mode === 'bike' || this.mode === 'tuktuk') e.preventDefault();
    }, { ...options, capture: true });
    // Listen at window capture so drag input still reaches the camera when a
    // transparent HUD/control layer sits above the WebGL canvas. Right-drag
    // works directly; Ctrl + left-drag is the single-button alternative.
    window.addEventListener('pointerdown', e => {
      const onHud = !!(e.target as Element | null)?.closest?.('button, a, input, select, textarea, label, dialog');
      if (this.mode === 'walk' && e.button === 2) {
        drag = { x: e.clientX, y: e.clientY };
        e.preventDefault();
      }
      else if ((this.mode === 'race' || this.mode === 'drive' || this.mode === 'bike' || this.mode === 'tuktuk') && !onHud && (e.button === 2 || e.button === 0)) {
        // Plain left-drag orbits the ride camera too: drag right to look
        // around the taxi, back over the shoulder, or from the front.
        orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.preventDefault();
      }
    }, { ...options, capture: true });
    window.addEventListener('pointermove', e => {
      if (orbitDrag?.id === e.pointerId) {
        this.rideCameraYaw = THREE.MathUtils.euclideanModulo(this.rideCameraYaw + (e.clientX - orbitDrag.x) * .008 + Math.PI, Math.PI * 2) - Math.PI;
        this.rideCameraHeight = THREE.MathUtils.clamp(this.rideCameraHeight - (e.clientY - orbitDrag.y) * .035, -2, 8);
        orbitDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.preventDefault();
        return;
      }
      if (!(e.buttons & 2)) { drag = null; return; }
      if (!drag || this.mode !== 'walk') return;
      // Feed the branch damped look targets, not yaw/pitch directly.
      this.lookYaw -= (e.clientX - drag.x) * .004;
      this.lookPitch = clampPitch(this.lookPitch - (e.clientY - drag.y) * .004);
      drag = { x: e.clientX, y: e.clientY };
    }, { ...options, capture: true });
    window.addEventListener('pointerup', () => { drag = null; orbitDrag = null; }, { ...options, capture: true });
    window.addEventListener('pointercancel', () => { drag = null; orbitDrag = null; }, { ...options, capture: true });
    this.scene.add(this.objects);
    // Round 76 splash pool: one Points draw call, visible only
    // while particles are alive in walk mode (bench-safe).
    {
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.BufferAttribute(this.splashPool.positions,3));
      const mat=new THREE.PointsMaterial({color:'#cfe8f5',size:.09,transparent:true,opacity:.85,depthWrite:false});
      this.splashPoints=new THREE.Points(geo,mat);
      this.splashPoints.name='swim-splash';
      this.splashPoints.frustumCulled=false;
      this.splashPoints.visible=false;
      this.scene.add(this.splashPoints);
    }
    this.scene.add(this.errandPin.group);
    this.scene.add(this.fx.group);
    this.scene.add(this.envFx.group);
    this.propGroup.name = 'phase6-destructible-props';
    // Round 84 QA: props are explore-only dressing, but the group
    // rendered in map mode too (3 bench draw calls in the demo, up
    // to 10 kinds in the snapshot). Hidden until start(), hidden
    // again on stop() — content unchanged while exploring.
    this.propGroup.visible = false;
    this.scene.add(this.propGroup);
  }

  private shakeOff(t: number, amp: number) { return feelShakeOffset(t, this.reducedMotion ? 0 : amp); }
  hold(code: string, pressed: boolean) {
    // R107: touch Q/E in drive toggles indicators (keydown-only before = dead buttons).
    if (pressed && this.mode === 'drive' && (code === 'KeyQ' || code === 'KeyE')) {
      const want = code === 'KeyQ' ? -1 : 1;
      this.indicator = this.indicator === want ? 0 : want; this.indicatorAge = 0; return;
    }
    if (pressed) this.keys.add(code); else this.keys.delete(code);
  }

  /** R108: one tap action, shared by keyboard and touch buttons so
   * the two can never drift. Returns true when handled.
   * R110 adds the deeper actions: K lock, U trunk, O workshop
   * catalogue, Enter rent/confirm, R repair, T errand, I pack.
   * `shift` is keyboard-only: Shift+Enter buys the shown vehicle,
   * while a touch Enter tap only rents (or confirms an open
   * buy/sell catalogue), so a stray tap cannot spend the buy
   * price. Actions that refuse (no key, moving, too far) still
   * count as handled — they explain themselves via showNotice. */
  tapAction(code: string, opts?: { shift?: boolean }): boolean {
    if (code === 'KeyC') {
      if (this.helicopter) { this.toggleHelicopterView(); return true; }
      if (this.mode === 'jet') { this.toggleAircraftView(); return true; }
      if (this.mode === 'walk') { this.walkView = this.walkView === 'third' ? 'first' : 'third'; this.walkSnap = true; return true; }
      if (this.mode === 'drive' || this.mode === 'race') { this.driveView = this.driveViewPref = this.driveView === 'cockpit' ? 'chase' : 'cockpit'; return true; }
      return false;
    }
    if (code === 'KeyF') {
      if (this.mode === 'walk') { this.tryEnterVehicle('driver'); return true; }
      if (this.mode === 'drive') { this.tryExitVehicle(); return true; }
      if (this.mode === 'helicopter') { this.tryExitHelicopter(); return true; }
      if (this.mode === 'jet') { this.tryExitAircraft(); return true; }
      return false;
    }
    if (code === 'KeyG') {
      if (this.mode === 'jet' && this.aircraft) { this.aircraft.setEngine(!this.aircraft.engineOn); this.status = this.aircraft.engineFailed ? 'Engine failed — glide to a landing, flare before touchdown' : this.aircraft.engineOn ? 'Engine started — W throttle, taxi to the runway centreline' : 'Engine off'; return true; }
      if (this.mode === 'helicopter' && this.helicopter) { this.helicopter.setEngine(!this.helicopter.engineOn); this.status = this.helicopter.engineFailed ? 'Engine failed — autorotate down, flare with collective near the ground' : this.helicopter.engineOn ? 'Engine started — rotor spooling up' : 'Engine off — rotor spooling down'; return true; }
      if (this.mode === 'drive' && this.entry?.toggleEngine()) { this.status = this.entry.engineOn ? 'Engine started' : 'Engine off'; return true; }
      return false;
    }
    if (code === 'KeyB') {
      if (this.mode === 'jet' && this.aircraft) { const f = this.aircraft.cycleFlaps(); this.status = `Flaps ${Math.round(f * 100)}%`; this.onAircraftCue?.('servo'); return true; }
      if (this.mode === 'drive') { this.cycleSelector(); return true; }
      return false;
    }
    if (code === 'KeyL' && this.mode === 'jet' && this.aircraft) {
      const down = !this.aircraft.gearDown; const ok = this.aircraft.setGear(down);
      this.status = ok ? (down ? 'Gear down' : 'Gear up') : 'Gear stays down on the ground';
      if (ok) this.onAircraftCue?.('servo');
      return true;
    }
    if (code === 'KeyY' && this.mode === 'drive') { this.indicator = this.indicator === 'hazard' ? 0 : 'hazard'; this.indicatorAge = 0; return true; }
    if (code === 'KeyE' && this.mode === 'walk') {
      const line = (this.tryLadderAttach() ? null : this.tryInteriorInteract() ?? this.onInteract?.());
      if (line) { this.talkMessage = line; this.talkMessageT = 4.5; }
      return true;
    }
    // R110 deeper actions (keyboard handlers route here too).
    if (code === 'KeyK' && (this.mode === 'walk' || this.mode === 'drive')) {
      this.tryToggleLock(); return true;
    }
    if (code === 'KeyU' && (this.mode === 'walk' || this.mode === 'drive')) {
      this.tryToggleTrunk(); return true;
    }
    if (code === 'KeyO' && this.mode === 'walk') {
      this.cycleOffer(); return true;
    }
    if (code === 'Enter' && this.mode === 'walk') {
      // Exact pre-R110 keyboard semantics: an open buy/sell
      // catalogue confirms on plain Enter; Shift+Enter always
      // means buy the workshop vehicle. Touch passes no shift,
      // so it rents / confirms the catalogue, never buys.
      if (this.catalogue && !opts?.shift) this.confirmCatalogue();
      else this.confirmOffer(opts?.shift ? 'buy' : 'rent');
      return true;
    }
    if (code === 'KeyR' && (this.mode === 'walk' || this.mode === 'drive')) {
      this.tryRepair(); return true;
    }
    if (code === 'KeyT' && (this.mode === 'walk' || this.mode === 'drive')) {
      this.toggleErrand(); return true;
    }
    if (code === 'KeyI' && (this.mode === 'walk' || this.mode === 'drive')) {
      if (!this.onInventoryRequest) return false;
      this.onInventoryRequest(); return true;
    }
    // R111 remaining actions. Pseudo codes KeyJ+shift /
    // KeyP+shift come from touch buttons (no shift key on a
    // thumb); keyboard passes opts.shift. Spend guards: touch
    // Give never gives money (Shift+M keyboard only), touch
    // Glovebox only takes out (storing is Shift+J keyboard),
    // Trade only cycles — Confirm is the deliberate spend tap.
    const shift = !!opts?.shift || code.endsWith('+shift');
    const base = code.replace('+shift', '');
    if (base === 'KeyJ' && this.mode === 'drive') { this.gloveboxTransfer(shift); return true; }
    if (base === 'KeyJ' && this.mode === 'walk') { this.cycleCatalogue(shift); return true; }
    if (base === 'KeyM' && this.mode === 'walk') { this.giveToNpc(shift); return true; }
    if (base === 'KeyZ' && this.mode === 'walk') { this.throwCarried(); return true; }
    if (base === 'KeyX' && this.mode === 'walk') { this.crouched = !this.crouched; return true; }
    if (base === 'KeyP' && this.mode === 'walk') {
      if (shift) this.storeToTrunk(); else this.pickupDropped();
      return true;
    }
    if (base === 'KeyV' && this.mode === 'drive') { this.entry?.switchSeat(); return true; }
    return false;
  }

  /** R110: relevance context for the touch thumb row
   *  (touchActionButtons). Cheap enough to call every frame:
   *  the only scan, findPlace('workshop'), is throttled to
   *  twice a second; everything else is a field read. */
  touchContext(): TouchContext {
    const walk = this.mode === 'walk';
    let nearWorkshop = false;
    if (walk && this.walkEye && this.findPlace) {
      const now = performance.now();
      if (!this.workshopProbe || now - this.workshopProbe.at >= 500) {
        const workshop = this.findPlace('workshop', this.walkEye.x, this.walkEye.z);
        this.workshopProbe = {
          at: now,
          near: !!workshop
            && Math.hypot(workshop.x - this.walkEye.x, workshop.z - this.walkEye.z) <= 70,
        };
      }
      nearWorkshop = this.workshopProbe.near;
    } else {
      this.workshopProbe = null;
    }
    return {
      hasVehicle: this.mode === 'drive'
        || (walk && (this.parkedDrive != null || this.hasKey())),
      nearWorkshop,
      damaged: repairCost(this.damageState) > 0
        || (this.parkedDrive != null && repairCost(this.parkedDrive.damage) > 0),
      // The offer is remembered while you stay in hire range;
      // walking away hides Rent, walking back restores it.
      offerActive: walk && this.offerShown && nearWorkshop,
      errandActive: !!this.errand,
      // R111 relevance (field reads only; tradeNear reuses the
      // workshop probe plus interior counters, no new scan).
      carrying: walk && !!this.loot.carried,
      pickupNear: walk && !this.loot.carried && this.lootPromptText.startsWith('P —'),
      npcNear: walk && (!!this.talkPromptText
        || !!(this.activeInterior && this.insideInterior
          && this.activeInterior.layout.occupants.length)),
      tradeNear: walk && (nearWorkshop
        || !!(this.activeInterior && this.insideInterior
          && (this.activeInterior.eb.kind === 'shop'
            || this.activeInterior.eb.kind === 'restaurant'))),
      catalogueOpen: walk && !!this.catalogue,
      trunkReady: walk && this.nearOwnParked(9)
        && !!this.parkedDrive?.title.trunkOpen,
      crouched: walk && this.crouched,
    };
  }

  /** How close the walk view is (1 = default framing): finer look and
   * a slower pace when zoomed in on details. */
  private lookScale(): number {
    if (this.mode !== 'walk') return 1;
    return closeScale(this.walkView === 'first' ? this.camera.fov / this.baseFov : this.zoomScale);
  }

  /** Wheel/pinch dolly: factor >1 moves the camera farther, <1 closer.
   * In walk first person it is a lens zoom (narrower field of view for
   * close inspection); dollying out past the widest lens steps into
   * third person at the closest framing, and dollying in past that
   * steps back to first person. */
  private dollyBy(factor: number) {
    if (!Number.isFinite(factor) || factor === 1) return;
    if (this.mode === 'walk') {
      if (this.walkView === 'first') {
        if (factor < 1 || this.fovTarget < this.baseFov) { this.fovTarget = Math.min(this.baseFov, clampFov(this.fovTarget * factor)); return; }
        this.walkView = 'third'; this.walkSnap = true; this.zoomTarget = ZOOM_MIN;
        return;
      }
      const next = this.zoomTarget * factor;
      if (next < ZOOM_MIN) { this.walkView = 'first'; this.walkSnap = true; this.zoomTarget = ZOOM_MIN; return; }
      this.zoomTarget = clampZoom(next);
    } else if (this.mode !== 'map') {
      this.zoomTarget = clampZoom(this.zoomTarget * factor);
    }
  }

  start(mode: Exclude<ExploreMode, 'map'>, data: CityData, paths: RoadPath[] = [], walkAt?: WalkSpawn, preferredWalkLocation?: { x: number; z: number }) {
    const entry = this.position?.clone() ?? this.controls.target.clone();
    this.stop();
    this.saved = { position: this.camera.position.clone(), target: this.controls.target.clone(), near: this.camera.near, fov: this.camera.fov };
    this.mode = mode === 'fly' ? 'helicopter' : mode;
    this.propGroup.visible = true;
    this.controls.enabled = false;
    const size = bboxSizeMeters(data.bbox);
    this.halfX = size.width / 2; this.halfZ = size.depth / 2;
    const proj = new LocalProjection(data.bbox);
    this.refreshWorld(data,paths);
    this.yaw = 0; this.pitch = 0; this.lookYaw = 0; this.lookPitch = 0; this.zoomScale = 1; this.zoomTarget = 1; this.fovTarget = WALK_FOV; this.walkMove.set(0, 0, 0); this.elapsed = 0; this.finished = false;    this.rideCameraYaw = 0; this.rideCameraHeight = 0;
    this.progress = 0; this.checkpointIndex=0; this.raceStarted=false;this.waitingForWorld=false;

    this.camera.near = .15; this.camera.fov = this.baseFov; this.fovTarget = this.baseFov; this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 1.7, 0);
    if (this.mode === 'walk') {
      // Prefer the same clipped paths as the renderer. Never spawn on raw regional roads.
      let groundPaths = paths;
      if (!groundPaths.length && data.roads.length) {
        const built = buildRoads(clipCityToBBox(data).roads, [], proj);
        groundPaths = built.paths;
        built.group.traverse(o => { const m=o as THREE.Mesh; m.geometry?.dispose(); if(m.material) (Array.isArray(m.material)?m.material:[m.material]).forEach(v=>v.dispose()); });
      }
      const preferred = preferredWalkLocation ?? (this.worldInside ? { x: entry.x, z: entry.z } : { x: 0, z: 0 });
      const within = this.worldInside
        ? (x: number, z: number) => this.worldInside!(x, z) && (!this.worldReady || this.worldReady(x, z))
        : undefined;
      const spawn = walkAt ?? findWalkSpawn(groundPaths,this.halfX,this.halfZ,(x,z)=>this.blocked(x,z,1.7,.32),preferred,within);
      if (spawn) { this.camera.position.copy(spawn.position); this.camera.position.y=Math.max(EYE_HEIGHT, spawn.position.y-0.1); this.yaw=spawn.yaw; } // spawn y is ground+1.7 (main); branch eye is 1.60
      else if (preferredWalkLocation || this.blocked(0,0)) {
        // No safe street: fail visibly rather than leaving the player inside a building.
        this.stop(); this.status='No clear walking street here. Select another area.'; return;
      }
      this.pitch=-.06; this.lookYaw=this.yaw; this.lookPitch=this.pitch; this.walkPhase=0;
      this.walkGroundY=Math.max(0,this.camera.position.y-EYE_HEIGHT);
      this.walkGround.snap(this.walkGroundY);
      this.walkEye=this.camera.position.clone();
      // Use the rigged character when available; the procedural walker is replaced if the
      // background model load finishes during a walk.
      const body = this.buildPlayerBody();
      if (body) { this.walkerBody = body; this.walker = body.root; }
      else this.walker=createWalker();
      this.objects.add(this.walker);
      this.walkView='first'; this.walkSnap=true; this.walkerBlend=0;
      if (this.parkedHeli && !this.vehicle) {
        this.vehicle = createPlayerVehicle('helicopter');
        const clearance = -new THREE.Box3().setFromObject(this.vehicle).min.y + .05;
        this.vehicle.position.set(this.parkedHeli.x, clearance, this.parkedHeli.z);
        this.vehicle.rotation.set(0, this.parkedHeli.yaw, 0);
        this.objects.add(this.vehicle);
      }
      // Round 77: both aircraft parked beside the real strip are
      // visible and enterable on foot at the airstrip.
      this.ensureParkedAircraft();
      if (this.parkedDrive && !this.vehicle) {
        this.vehicle = createDriveVehicle(this.parkedDrive.kind);
        this.vehicle.position.set(this.parkedDrive.x,
          this.roadSurface(new THREE.Vector3(this.parkedDrive.x, 0, this.parkedDrive.z)).height,
          this.parkedDrive.z);
        this.vehicle.rotation.set(0, this.parkedDrive.yaw, 0);
        applyDamageVisual(this.vehicle, this.parkedDrive.damage);
        this.objects.add(this.vehicle);
      }
    }
    if (this.mode === 'race') {
      this.damageState = freshDamage();
      let startIndex:number|undefined;
      if(this.worldInside){
        let best=Infinity;
        paths.forEach((p,i)=>{if(p.road.cls==='path'||p.road.tunnel)return;for(const point of p.pts){const d=(point[0]-entry.x)**2+(point[1]-entry.z)**2;if(d<best){best=d;startIndex=i;}}});
      }
      this.route = buildRaceRoute(paths,startIndex);
      // Keep the course drivable: a data road can run through a building
      // collider, so the car would meet a wall it cannot pass. Densify the
      // line and slide every blocked sample sideways to the nearest clear
      // spot. Bounded search, only where something is actually blocked.
      if (this.worldInside) {
        const dense: THREE.Vector3[] = [];
        for (let i = 1; i < this.route.length; i++) {
          const a = this.route[i - 1], b = this.route[i];
          const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 6));
          for (let k = 0; k < steps; k++) dense.push(a.clone().lerp(b, k / steps));
        }
        dense.push(this.route[this.route.length - 1].clone());
        for (const p of dense) {
          if (!this.blocked(p.x, p.z, 1.5, 0.8)) continue;
          search: for (let rad = 1; rad <= 8; rad++) {
            for (let a = 0; a < 12; a++) {
              const ang = (a / 12) * Math.PI * 2;
              const x = p.x + Math.cos(ang) * rad, z = p.z + Math.sin(ang) * rad;
              if (!this.blocked(x, z, 1.5, 0.8)) { p.set(x, p.y, z); break search; }
            }
          }
        }
        this.route = dense;
      }
      this.distances = [0];
      for (let i=1; i<this.route.length; i++) this.distances.push(this.distances[i-1]+this.route[i].distanceTo(this.route[i-1]));
      if (this.route.length < 2) { this.stop(); this.status = 'No connected driving course here. Choose an area with roads.'; return; }
      this.vehicle = createDriveVehicle('car');
      this.objects.add(this.vehicle);
      this.driveView = this.driveViewPref; // CAR FIX: chase unless the player chose cockpit
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(this.route.map(p => p.clone().add(new THREE.Vector3(0,.08,0)))), new THREE.LineBasicMaterial({ color: '#b1a4ff', transparent:true, opacity:.65 }));
      this.objects.add(line);
      for (let d=80; d < this.routeLength + 79; d+=80) {
        const point=this.routePoint(Math.min(d,this.routeLength));
        const gate=new THREE.Mesh(new THREE.TorusGeometry(4.5,.12,6,32),new THREE.MeshBasicMaterial({color:'#9cf6be',transparent:true,opacity:.8}));
        gate.position.copy(point.position).add(new THREE.Vector3(0,3,0));
        gate.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),point.tangent);
        gate.userData.checkpoint=Math.min(d,this.routeLength);
        this.objects.add(gate);
      }
      this.car=new CarPhysics();
      // Keep the car clear of the clipped map edge so the boundary collider cannot trap it.
      let first=this.routePoint(Math.min(8,this.routeLength*.1));
      for(let d=8;d<Math.min(65,this.routeLength);d+=2){
        const candidate=this.routePoint(d);
        if(Math.abs(candidate.position.x)<this.halfX-4 && Math.abs(candidate.position.z)<this.halfZ-4 && !this.blocked(candidate.position.x,candidate.position.z)) { first=candidate;break; }
      }
      this.car.position.copy(first.position);
      this.car.yaw=Math.atan2(-first.tangent.x,-first.tangent.z);
      this.updateCar(0,0,0,false,true);
    } else if(this.mode==='tuktuk'||this.mode==='bike'){
      const kind=this.mode;
      const roads=paths.filter(p=>p.road.cls!=='path'&&!p.road.bridge&&!p.road.tunnel);
      const spawn=findWalkSpawn(roads,this.halfX,this.halfZ,(x,z)=>this.blocked(x,z,1.7,kind==='tuktuk'?.9:.46),{x:entry.x,z:entry.z},(x,z)=>(!this.worldInside||this.worldInside(x,z))&&(!this.worldReady||this.worldReady(x,z)),(x,z,yaw)=>{
        const front=kind==='tuktuk'?.7:.68,radius=kind==='tuktuk'?.88:.43;
        return [0,front,-front].every(offset=>{
          const px=x-Math.sin(yaw)*offset,pz=z-Math.cos(yaw)*offset;
          return (!this.worldInside||this.worldInside(px,pz))&&(!this.worldReady||this.worldReady(px,pz))&&!this.blocked(px,pz,1.7,radius);
        });
      });
      if(!spawn){this.stop();this.status='No clear road nearby. Travel to a mapped street to ride.';return;}
      this.ride=new RidePhysics(kind);this.ride.position.copy(spawn.position).add(new THREE.Vector3(0,-1.67,0));this.ride.yaw=spawn.yaw;
      this.vehicle=createRideVehicle(kind);this.objects.add(this.vehicle);this.updateRide(0,true);
    } else if (this.mode === 'helicopter') {
      this.vehicle=createPlayerVehicle('helicopter'); this.objects.add(this.vehicle);
      this.helicopterView='cockpit';this.cockpit=createHelicopterCockpit();this.objects.add(this.cockpit);
      const clearance=-new THREE.Box3().setFromObject(this.vehicle).min.y+.05;
      this.helicopter=new HelicopterPhysics(clearance);
      // Phase 7: a light steady breeze (parametric dressing, not
      // a weather claim) so drift/weathervaning are felt.
      this.helicopter.wind.set(this.weatherWind.x,0,this.weatherWind.z);this.helicopter.turbulence=this.weatherTurbulence;
      const startPoint=this.airport?.position??entry;
      // If helicopter mode starts inside a building footprint, place the
      // aircraft on the roof instead of spawning inside and colliding at once.
      const startRoof=this.helicopterSurfaceHeight(startPoint.x,startPoint.z,1000,clearance);
      this.helicopter.position.copy(startPoint).setY(startRoof+clearance);
      this.helicopter.yaw=this.airport?.yaw??0;
      this.ensureRunwayStrip();
      // Gameplay pad marks a verified airport spawn; it is not surveyed infrastructure.
      const pad=new THREE.Mesh(new THREE.CylinderGeometry(7,7,.08,48),new THREE.MeshStandardMaterial({color:'#52676a',roughness:1}));
      pad.position.copy(this.helicopter.position).setY(.05);this.objects.add(pad);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(5.5,.13,6,48),new THREE.MeshBasicMaterial({color:'#f4e6a5'}));
      ring.rotation.x=-Math.PI/2;ring.position.copy(pad.position).setY(.11);this.objects.add(ring);
      this.updateHelicopter(0,true);
    } else if (this.mode === 'jet') {
      // Round 77: start parked in the small jet beside the real
      // strip (the prop trainer is parked alongside — get out
      // with F and walk to it to choose the other class). With no
      // airport anchor (demo), park at the entry point on the
      // ground; never spawn airborne.
      if (!this.airport) {
        this.airport = { position: entry.clone().setY(0), yaw: 0, runwayLength: 884, runwayWidth: 30 };
      }
      this.ensureRunwayStrip();
      this.enterAircraft('jet');
    } else if (this.mode !== 'walk') {
      this.stop(); this.status = 'Unknown explore mode.'; return;
    } else this.update(0);
  }

  private get routeLength() { return this.distances[this.distances.length-1] ?? 0; }
  private routePoint(d: number) {
    let i=1; while(i<this.distances.length-1 && this.distances[i]<d) i++;
    const a=this.route[i-1], b=this.route[i];
    const t=THREE.MathUtils.clamp((d-this.distances[i-1])/(this.distances[i]-this.distances[i-1]||1),0,1);
    return {position:a.clone().lerp(b,t),tangent:b.clone().sub(a).normalize()};
  }

  private polygonResolve(ring: THREE.Vector2[], x: number, z: number, radius: number): { hit: boolean; nx: number; nz: number; depth: number } {
    let inside = false;
    let bestDistSq = Infinity, bestCx = x, bestCz = z;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > z) !== (b.y > z) && x < (b.x - a.x) * (z - a.y) / (b.y - a.y) + a.x) inside = !inside;
      const dx = b.x - a.x, dz = b.y - a.y;
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const cx = a.x + dx * t, cz = a.y + dz * t;
      const dSq = (x - cx) ** 2 + (z - cz) ** 2;
      if (dSq < bestDistSq) { bestDistSq = dSq; bestCx = cx; bestCz = cz; }
    }
    if (!inside && bestDistSq > radius * radius) return { hit: false, nx: 0, nz: 0, depth: 0 };
    const dist = Math.sqrt(bestDistSq);
    if (inside) {
      const nx = dist > 1e-6 ? (bestCx - x) / dist : 0;
      const nz = dist > 1e-6 ? (bestCz - z) / dist : 1;
      return { hit: true, nx, nz, depth: dist + radius };
    }
    const nx = dist > 1e-6 ? (x - bestCx) / dist : 0;
    const nz = dist > 1e-6 ? (z - bestCz) / dist : 1;
    return { hit: true, nx, nz, depth: radius - dist };
  }

  private probeCircle(x: number, z: number, y = 1.7, radius = 0, minY = 0, checkWater = true, dynamic = true): { hit: boolean; nx: number; nz: number; depth: number } {
    let bestHit = false, bestDepth = -1, bestNx = 0, bestNz = 0;
    const consider = (res: { hit: boolean; nx: number; nz: number; depth: number }) => {
      if (!res.hit) return;
      bestHit = true;
      if (res.depth > bestDepth) { bestDepth = res.depth; bestNx = res.nx; bestNz = res.nz; }
    };
    if (radius > 0 && dynamic) {
      if (this.dynamicResolve) consider(this.dynamicResolve(x, z, radius));
      else if (this.dynamicCollision?.(x, z, radius)) consider({ hit: true, nx: 0, nz: 0, depth: 0.05 });
    }
    const indices = new Set<number>();
    for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
      for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
        for (const index of this.footprintCells.get(`${cx}:${cz}`) ?? []) indices.add(index);
    for (const index of indices) {
      const c = this.footprints[index];
      // Phase 4: the active interior's own footprint never blocks
      // the player inside it or crossing its doorway.
      if (c.id && this.activeInterior && c.id === this.activeInterior.eb.id && (this.insideInterior || this.nearDoorway(x, z))) continue;
      if (radius > 0 ? (c.height < Math.max(0.2, minY + 0.35) || c.minHeight > y) : (y > c.height + 1 || y < c.minHeight)) continue;
      if (x + radius < c.minX || x - radius > c.maxX || z + radius < c.minZ || z - radius > c.maxZ) continue;
      consider(this.polygonResolve(c.ring, x, z, radius));
    }
    if (checkWater && radius > 0 && minY < 1.0 && (this.waterPolygons.length || this.waterSegments.length)) {
      const road = this.roadSurfaceAt(x, z, minY);
      const onBridge = road.isBridge && road.distance < road.width / 2 + 0.5;
      if (!onBridge) {
        const wPoly = new Set<number>();
        for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
          for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
            for (const index of this.waterPolyCells.get(`${cx}:${cz}`) ?? []) wPoly.add(index);
        for (const index of wPoly) {
          const wp = this.waterPolygons[index];
          if (x + radius < wp.minX || x - radius > wp.maxX || z + radius < wp.minZ || z - radius > wp.maxZ) continue;
          consider(this.polygonResolve(wp.ring, x, z, radius));
        }
        const wSeg = new Set<number>();
        for (let cx = Math.floor((x - radius) / 40); cx <= Math.floor((x + radius) / 40); cx++)
          for (let cz = Math.floor((z - radius) / 40); cz <= Math.floor((z + radius) / 40); cz++)
            for (const index of this.waterSegCells.get(`${cx}:${cz}`) ?? []) wSeg.add(index);
        for (const index of wSeg) {
          const ws = this.waterSegments[index];
          if (x + radius < ws.minX || x - radius > ws.maxX || z + radius < ws.minZ || z - radius > ws.maxZ) continue;
          const dx = ws.bx - ws.ax, dz = ws.bz - ws.az;
          const t = THREE.MathUtils.clamp(((x - ws.ax) * dx + (z - ws.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const px = x - ws.ax - dx * t, pz = z - ws.az - dz * t;
          const dist = Math.hypot(px, pz), limit = ws.halfWidth + radius;
          if (dist <= limit) {
            const nx = dist > 1e-6 ? px / dist : 0, nz = dist > 1e-6 ? pz / dist : 1;
            consider({ hit: true, nx, nz, depth: limit - dist });
          }
        }
      }
    }
    return bestHit ? { hit: true, nx: bestNx, nz: bestNz, depth: Math.max(0, bestDepth) } : { hit: false, nx: 0, nz: 0, depth: 0 };
  }

  private blocked(x:number,z:number,y=1.7,radius=0,minY=0,checkWater=true,dynamic=true):boolean {
    return this.probeCircle(x, z, y, radius, minY, checkWater, dynamic).hit;
  }

  private chase(position: THREE.Vector3, yaw: number, distance: number, height: number, dt: number, snap=false, orbitYaw=0, orbitHeight=0) {
    distance *= this.zoomScale; // wheel/pinch dolly, damped in update()
    const viewYaw=yaw+orbitYaw;
    const forward=new THREE.Vector3(-Math.sin(viewYaw),0,-Math.cos(viewYaw));
    const desired=position.clone().addScaledVector(forward,-distance).add(new THREE.Vector3(0,height+orbitHeight,0));
    const anchor=position.clone().add(new THREE.Vector3(0,2,0));
    const samples=Math.max(24,Math.ceil(anchor.distanceTo(desired)/.4));
    let clear=anchor.clone();
    for(let i=1;i<=samples;i++){
      const p=anchor.clone().lerp(desired,i/samples);
      // CAR FIX: the camera avoids buildings/walls only. Counting traffic
      // and pedestrians pulled it onto the player's own roof whenever a car
      // queued behind or someone walked past.
      if(this.blocked(p.x,p.z,p.y,.35,Math.max(0,p.y-.35),false,false)) {
        clear.lerp(anchor, 0.05);
        break;
      }
      clear.copy(p);
    }
    this.camera.position.lerp(clear,snap?1:1-Math.exp(-5*dt));
    if(this.blocked(this.camera.position.x,this.camera.position.z,this.camera.position.y,.35,Math.max(0,this.camera.position.y-.35),false,false))this.camera.position.copy(clear);
    const lookAhead = Math.abs(orbitYaw) < .05 ? distance * .55 : 0;
    this.controls.target.copy(position).addScaledVector(forward,lookAhead).add(new THREE.Vector3(0,1,0));
    this.camera.lookAt(this.controls.target);
  }

  private helicopterSurfaceHeight(x: number, z: number, currentY: number, clearance: number): number {
    let surface = 0;
    const skidY = currentY - clearance;
    const road = this.roadSurfaceAt(x, z, skidY);
    if (road.isBridge && road.onRoad && skidY >= road.height - 0.6) surface = Math.max(surface, road.height);
    const indices = new Set<number>();
    for (const index of this.footprintCells.get(`${Math.floor(x / 40)}:${Math.floor(z / 40)}`) ?? []) indices.add(index);
    for (const index of indices) {
      const c = this.footprints[index];
      if (c.height < 0.5 || skidY < c.height - 0.6) continue;
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (this.polygonResolve(c.ring, x, z, 0).hit) surface = Math.max(surface, c.height);
    }
    return surface;
  }

  private updateHelicopter(dt:number,snap=false) {
    const h=this.helicopter!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const previous=h.position.clone();
    const preVelocity=h.velocity.clone();
    const heliWasCrashed=h.crashed;
    let boundary=false;
    const groundY=this.helicopterSurfaceHeight(h.position.x,h.position.z,h.position.y,h.baseGroundHeight)+h.baseGroundHeight;
    h.update(dt,{forward:THREE.MathUtils.clamp(this.cyclic.forward+k('KeyW')-k('KeyS'),-1,1),lateral:THREE.MathUtils.clamp(this.cyclic.lateral+k('KeyD')-k('KeyA'),-1,1),yaw:k('KeyQ','ArrowLeft')-k('KeyE','ArrowRight'),lift:k('ArrowUp','Space')-k('ArrowDown'),boost:!!k('ShiftLeft','ShiftRight')},groundY);
    if(!h.crashed) {
      if(this.worldReady&&!this.worldReady(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);h.speed=0;h.verticalSpeed=0;this.waitingForWorld=true;}
      // Stage 5: tighter sweep sampling (0.9 m) so fast flight
      // cannot tunnel past a narrow obstacle between samples.
      const samples=Math.max(1,Math.ceil(previous.distanceTo(h.position)/.9));
      for(let i=1;i<=samples;i++){
        const p=previous.clone().lerp(h.position,i/samples);
        const tailX=Math.sin(h.yaw)*5.2,tailZ=Math.cos(h.yaw)*5.2;
        const minY=Math.max(0,p.y-h.baseGroundHeight+.3);
        const bodyHit=[[0,0],[2,0],[-2,0],[0,2],[0,-2],[tailX,tailZ]].some(([x,z])=>this.blocked(p.x+x,p.z+z,p.y,0,minY));
        // Stage 5 rotor strike: probe the actual disc — a ring
        // at blade radius on the rotor plane, plus the tail
        // rotor. Obstacles/trees only; people are never strike
        // targets (blocked() with radius 0 ignores dynamic
        // bodies, and the disc is above head height at rest).
        let rotorHit=false;
        if(!bodyHit&&h.rotorSpeed>.25){
          const planeY=p.y+ROTOR_PLANE_OFFSET_M;
          for(let a=0;a<8&&!rotorHit;a++){
            const ang=a*Math.PI/4;
            rotorHit=this.blocked(p.x+Math.cos(ang)*(ROTOR_RADIUS_M-.3),
              p.z+Math.sin(ang)*(ROTOR_RADIUS_M-.3),planeY+.9);
          }
          if(!rotorHit){
            const tx=p.x+.22*Math.cos(h.yaw)+5.6*Math.sin(h.yaw);
            const tz=p.z-.22*Math.sin(h.yaw)+5.6*Math.cos(h.yaw);
            rotorHit=this.blocked(tx,tz,p.y+.57+.9);
          }
        }
        if(bodyHit||rotorHit){
          // Phase 7 (§12/§13): a slow scrape damages the airframe
          // and bounces clear; a fast impact crashes. Damage can
          // kill the engine, forcing an autorotation landing.
          const impactSpeed=preVelocity.length();
          h.position.copy(previous);
          // A rotor strike above 11 m/s destroys the disc:
          // crash, same threshold as a body impact.
          if(impactSpeed>11){h.crash(rotorHit?'Rotor strike':'Building impact');}
          else if(rotorHit){
            const strike=assessRotorStrike(impactSpeed,h.rotorSpeed);
            this.fx.burst(p.x,p.y+ROTOR_PLANE_OFFSET_M,p.z,.7);
            h.rotorStrikes++;
            const broke=h.applyDamage(Math.max(strike.damage,.04));
            h.velocity.copy(preVelocity).multiplyScalar(-.25);
            this.showNotice(broke?'Rotor strike — engine failed, autorotate down'
              :`Rotor strike (${strike.kind}) — airframe damage ${Math.round(h.damage*100)}%, fly clear of obstacles`,4);
          }
          else{
            const broke=h.applyDamage(.06+impactSpeed*.035);
            h.velocity.copy(preVelocity).multiplyScalar(-.25);
            this.showNotice(broke?'Engine failed — autorotate down, flare near the ground':`Airframe damage ${Math.round(h.damage*100)}% — fly gently`,4);
          }
          break;
        }
      }
      if(this.worldInside&&!this.worldInside(h.position.x,h.position.z)){h.position.copy(previous);h.velocity.set(0,0,0);h.speed=0;h.verticalSpeed=0;boundary=true;}
      if(h.position.y>900){h.position.y=900;h.velocity.y=Math.min(0,h.velocity.y);}
    }
    if(!heliWasCrashed&&h.crashed)this.triggerCrashBlast('helicopter',h.position,preVelocity,h.crashReason,/rotor/i.test(h.crashReason));
    vehicle.position.copy(h.position);
    vehicle.position.y-=h.gearCompression*.09;
    vehicle.rotation.set(h.pitch+h.swingPitch,h.yaw,h.roll+h.swingRoll,'YXZ'); // R102 pendulum swing
    const rotor=vehicle.getObjectByName('main-rotor'),tail=vehicle.getObjectByName('tail-rotor');
    if(rotor)rotor.rotation.y+=dt*45*h.rotorSpeed;if(tail)tail.rotation.x+=dt*65*h.rotorSpeed;
    vehicle.traverse(o=>{if(o.name==='rotor-blur'){o.visible=h.rotorSpeed>.5;const mat=(o as THREE.Mesh).material as THREE.MeshBasicMaterial;mat.opacity=Math.max(0,h.rotorSpeed-.5)*.22;}});
    this.updateRotorWash(dt);
    const inside=this.helicopterView!=='outside';
    vehicle.visible=!inside;
    if(this.cockpit)this.cockpit.visible=inside;
    const fov=fovForSpeed(inside?75:65,this.reducedMotion?0:h.speed,38); // R102 speed FOV
    if(Math.abs(this.camera.fov-fov)>.01){this.camera.fov=THREE.MathUtils.damp(this.camera.fov,fov,3,Math.max(dt,.001));this.camera.updateProjectionMatrix();}
    if(inside){
      // Phase 7 (§26): pilot + passenger seats, drag look-around
      // with damped applied angles, subtle airframe vibration
      // scaled by rotor speed and damage (never sickness shake).
      this.heliLookYawApplied=THREE.MathUtils.damp(this.heliLookYawApplied,this.heliLookYaw,7,Math.max(dt,.001));
      this.heliLookPitchApplied=THREE.MathUtils.damp(this.heliLookPitchApplied,this.heliLookPitch,7,Math.max(dt,.001));
      const seatX=this.helicopterView==='passenger'?-.62:.3;
      this.camera.position.copy(h.position).add(new THREE.Vector3(seatX,.42,-1.05).applyQuaternion(vehicle.quaternion));
      this.camera.quaternion.copy(vehicle.quaternion);
      this.camera.rotateY(this.heliLookYawApplied);
      this.camera.rotateX(-.045+this.heliLookPitchApplied);
      const vib=h.rotorSpeed*(0.0016+h.damage*.004)+h.vibration01*.006; // R102 RPM/load vibration
      this.camera.position.y+=Math.sin(performance.now()*.09)*vib;
      const hsh=this.shakeOff(this.feelTime+=dt,shakeAmplitude({engine:h.vibration01,wind:this.weatherStorm*.5,damage:h.damage}));
      this.camera.position.x+=hsh.x;this.camera.position.y+=hsh.y;
      this.controls.target.copy(this.camera.position).add(new THREE.Vector3(0,0,-20).applyQuaternion(this.camera.quaternion));
      this.camera.updateMatrixWorld();
      if(this.cockpit){
        this.cockpit.position.copy(this.camera.position);this.cockpit.quaternion.copy(this.camera.quaternion);
        updateHelicopterCockpit(this.cockpit,{speed:h.speed,altitude:h.agl,verticalSpeed:h.verticalSpeed,rotorSpeed:h.rotorSpeed,pitch:h.pitch,roll:h.roll,yaw:h.yaw,forward:this.cyclic.forward+k('KeyW')-k('KeyS'),lateral:this.cyclic.lateral+k('KeyD')-k('KeyA'),lift:h.collective,heading:h.heading,warning:h.engineFailed||h.vortexRing||h.damage>.55,damage:h.damage});
      }
    }else{this.chase(h.position,h.yaw,19,14,dt,snap);
      const hsh=this.shakeOff(this.feelTime+=dt,h.vibration01*.55);
      this.camera.position.x+=hsh.x;this.camera.position.y+=hsh.y;}
    // Landing guidance: clear ground below at low altitude.
    let landingHint='';
    if(!h.grounded&&!h.crashed&&h.agl<35){
      const clear=![[0,0],[4,0],[-4,0],[0,4],[0,-4]].some(([x,z])=>this.blocked(h.position.x+x,h.position.z+z,2.5));
      landingHint=clear?' · Clear to land below':' · Obstructed below — find open ground';
      // Stage 5: warn before the disc reaches an obstacle —
      // anything tall enough to enter the band 1.6 m below the
      // rotor plane at blade radius.
      if(h.rotorSpeed>.25){
        const bandY=h.position.y+ROTOR_PLANE_OFFSET_M-1.6+.9;
        let near=false;
        for(let a=0;a<8&&!near;a++){
          const ang=a*Math.PI/4;
          near=this.blocked(h.position.x+Math.cos(ang)*(ROTOR_RADIUS_M-.3),
            h.position.z+Math.sin(ang)*(ROTOR_RADIUS_M-.3),bandY);
        }
        if(near)landingHint+=' · Rotor clearance low';
      }
    }
    if(this.crashShake&&!this.reducedMotion){const sh=shakeOffset(this.crashShake.plan,this.crashShake.t);this.camera.position.x+=sh.x;this.camera.position.y+=sh.y;}
    this.status=h.crashed?`Helicopter crashed · ${h.crashReason} · You wake up unhurt`
      :h.engineFailed?`ENGINE FAILED · Autorotate · ${Math.round(h.agl)} m · flare with collective near the ground`
      :h.vortexRing?`VORTEX RING · Push cyclic forward to fly out of it`
      :`Helicopter · ${h.grounded?(h.engineOn?'Ready for takeoff · G engine off · F get out':'Engine off · G start engine · F get out'):`${Math.round(h.agl)} m`} · ${Math.round(h.speed*3.6)} km/h · ${h.verticalSpeed>=0?'+':''}${h.verticalSpeed.toFixed(1)} m/s · HDG ${String(Math.round(h.heading)).padStart(3,'0')}${h.damage>0?` · Damage ${Math.round(h.damage*100)}%`:''}${landingHint}${!h.grounded&&this.weatherStorm>0.35?' · STORM TURBULENCE — land when safe':''}${this.waitingForWorld?' · Loading nearby world…':''}${boundary?' · District boundary: turn back':''}`;
  }

  /** Phase 7: rotor-wash dust ring near the ground + people
   *  reaction hook. One Points cloud, only while flying low. */
  private updateRotorWash(dt:number) {
    const h=this.helicopter!;
    const strength=h.crashed?0:THREE.MathUtils.clamp(h.rotorSpeed-.45,0,1)*THREE.MathUtils.clamp(1-h.agl/16,0,1);
    this.onRotorWash?.(h.position.x,h.position.z,13,strength);
    if(strength<=0.01){if(this.rotorWash)this.rotorWash.points.visible=false;return;}
    if(!this.rotorWash){
      const count=320,positions=new Float32Array(count*3),vel=new Float32Array(count*3);
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.BufferAttribute(positions,3));
      const points=new THREE.Points(geo,new THREE.PointsMaterial({color:'#c9b896',size:.55,transparent:true,opacity:.4,depthWrite:false}));
      points.name='rotor-wash-dust';points.frustumCulled=false;
      this.objects.add(points);
      this.rotorWash={points,vel};
      for(let i=0;i<count;i++)positions[i*3+1]=-50;
    }
    const {points,vel}=this.rotorWash;
    points.visible=true;
    // Round 83: wash also lifts leaves/dust through the env pool.
    if(Math.random()<dt*22*strength){
      const a=Math.random()*Math.PI*2;
      this.envParticles.spawn(Math.random()<0.4?'leaf':'dust',
        h.position.x+Math.cos(a)*4,0.35,h.position.z+Math.sin(a)*4,
        Math.cos(a)*6*strength,0.8,Math.sin(a)*6*strength,1.2);
    }
    (points.material as THREE.PointsMaterial).opacity=.42*strength;
    const pos=(points.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const count=pos.length/3;
    for(let i=0;i<count;i++){
      const j=i*3;
      if(pos[j+1]<-10||Math.random()<dt*1.4){
        const a=Math.random()*Math.PI*2,r=1.5+Math.random()*3;
        pos[j]=h.position.x+Math.cos(a)*r;pos[j+1]=.25+Math.random()*.5;pos[j+2]=h.position.z+Math.sin(a)*r;
        const out=(5+Math.random()*7)*strength;
        vel[j]=Math.cos(a)*out;vel[j+1]=.6+Math.random()*1.4*strength;vel[j+2]=Math.sin(a)*out;
      }else{
        pos[j]+=vel[j]*dt;pos[j+1]+=vel[j+1]*dt;pos[j+2]+=vel[j+2]*dt;
        vel[j]*=1-dt*.7;vel[j+2]*=1-dt*.7;vel[j+1]-=dt*1.1;
        if(pos[j+1]<.12)pos[j+1]=.12;
      }
    }
    points.geometry.getAttribute('position').needsUpdate=true;
  }

  toggleHelicopterView() {
    if(!this.helicopter)return;
    this.helicopterView=this.helicopterView==='cockpit'?'passenger':this.helicopterView==='passenger'?'outside':'cockpit';
    this.heliLookYaw=0;this.heliLookPitch=0;
    this.updateHelicopter(0,true);
  }

  /** Phase 7 (§4/§13): land, shut down, step out. The helicopter
   *  stays parked in the world, re-enterable with F. */
  tryExitHelicopter(): boolean {
    const h=this.helicopter;
    if(this.mode!=='helicopter'||!h||!this.vehicle)return false;
    if(!h.grounded&&!h.crashed){this.status='Land before getting out';return false;}
    this.parkedHeli={x:h.position.x,z:h.position.z,yaw:h.yaw,damage:h.crashed?1:h.damage};
    this.vehicle.visible=true;
    this.vehicle.position.copy(h.position);this.vehicle.rotation.set(0,h.yaw,0);
    // Stage 8 leak: the cockpit subtree (+231 objects) was hidden and
    // orphaned on every exit; re-entry built another. Dispose it.
    this.disposeObject(this.cockpit);
    if(this.rotorWash)this.rotorWash.points.visible=false;
    this.onRotorWash?.(h.position.x,h.position.z,13,0);
    this.helicopter=null;this.cockpit=null;
    this.mode='walk';
    const door=new THREE.Vector3(2.6,0,-.4).applyAxisAngle(new THREE.Vector3(0,1,0),h.yaw);
    this.walkEye=new THREE.Vector3(h.position.x+door.x,1.7,h.position.z+door.z);
    this.camera.position.copy(this.walkEye);
    this.yaw=Math.atan2(-(h.position.x-this.walkEye.x),-(h.position.z-this.walkEye.z));
    this.lookYaw=this.yaw;this.lookPitch=-.06;this.pitch=-.06;
    this.walkView='first';this.walkSnap=true;
    if(!this.walker){
      // Stage 8: keep the CharacterBody handle so it animates/disposes.
      {const body=this.buildPlayerBody();if(body){this.walkerBody=body;this.walker=body.root;}else this.walker=createWalker();}
      this.objects.add(this.walker);
    }
    this.walker.visible=false;
    this.status='On foot · F to get back in the helicopter';
    return true;
  }

  /** Phase 7: walk up and get back in the parked helicopter. */
  private tryEnterParkedHelicopter(): boolean {
    if(this.mode!=='walk'||!this.parkedHeli||!this.walkEye)return false;
    const p=this.parkedHeli;
    if(Math.hypot(p.x-this.walkEye.x,p.z-this.walkEye.z)>7)return false;
    if(!this.vehicle){this.vehicle=createPlayerVehicle('helicopter');this.objects.add(this.vehicle);}
    const clearance=-new THREE.Box3().setFromObject(this.vehicle).min.y+.05;
    this.helicopter=new HelicopterPhysics(clearance);
    this.helicopter.position.set(p.x,clearance,p.z);
    this.helicopter.yaw=p.yaw;
    this.helicopter.damage=p.damage;
    this.helicopter.wind.set(this.weatherWind.x,0,this.weatherWind.z);this.helicopter.turbulence=this.weatherTurbulence;
    if(p.damage>=1)this.helicopter.applyDamage(0),this.helicopter.engineFailed=true,this.helicopter.engineOn=false;
    this.parkedHeli=null;
    this.mode='helicopter';
    this.helicopterView='cockpit';
    this.cockpit=createHelicopterCockpit();this.objects.add(this.cockpit);
    if(this.walker)this.walker.visible=false;
    this.status=this.helicopter.engineFailed?'Helicopter is wrecked — engine will not start':'Helicopter · G start engine · C camera · F get out';
    this.updateHelicopter(0,true);
    return true;
  }

  /** Round 77: generic strip deck + centreline marks at the
   *  evidenced airport anchor (gameplay surface, not surveyed
   *  infrastructure — same status as the helicopter spawn). */
  private ensureRunwayStrip() {
    if (!this.airport?.runwayLength) return;
    if (this.objects.getObjectByName('airstrip-strip')) return;
    const runway = new THREE.Group();
    runway.name = 'airstrip-strip';
    runway.position.copy(this.airport.position).setY(.025);
    runway.rotation.y = this.airport.yaw;
    const stripMat = new THREE.MeshStandardMaterial({ color: '#9a8b6c', roughness: 1 });
    // RUNWAY MARKINGS: the shared world-space dirt detail texture breaks up
    // the flat colour (same texture the soil ground uses, cached per kind).
    patchTextureDetail(stripMat, 'dirt');
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(this.airport.runwayWidth, .03, this.airport.runwayLength), stripMat);
    strip.receiveShadow = true;
    runway.add(strip);
    // Paint and tyre rubber are one merged mesh each (was ~25 dash meshes
    // with a MeshBasicMaterial apiece, which also glowed at night).
    const layout = runwayMarkingLayout(this.airport.runwayLength, this.airport.runwayWidth,
      ((-this.airport.yaw * 180) / Math.PI % 360 + 360) % 360);
    const paint = new THREE.Mesh(quadsGeometry(layout.paint, .022), new THREE.MeshStandardMaterial({
      color: '#e6ddc4', roughness: .85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    paint.name = 'airstrip-paint'; paint.receiveShadow = true;
    const rubber = new THREE.Mesh(quadsGeometry(layout.rubber, .019), new THREE.MeshStandardMaterial({
      color: '#2a241d', roughness: .7, transparent: true, opacity: .42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    rubber.name = 'airstrip-rubber'; rubber.receiveShadow = true;
    runway.add(paint, rubber);
    this.objects.add(runway);
  }

  /** Default parked spots beside the strip (gameplay placement
   *  on the grass east of the centreline, clear of the runway;
   *  no apron/taxiway/hangar invented). */
  private defaultParkedAircraft() {
    if (!this.airport) return;
    const { position, yaw } = this.airport;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const spot = (along: number) => ({
      x: position.x + fx * along + rx * 22,
      z: position.z + fz * along + rz * 22,
      yaw, damage: 0,
    });
    this.parkedAircraft.prop ??= spot(-45);
    // JET FIX: the jet used to park 22 m off the centreline, where on the
    // real Mahendranagar strip its wing overlapped the terminal buildings;
    // the overlap scraped 5% damage per frame and wrecked it before the
    // player could press G. The fighter now waits lined up on the runway
    // threshold (runway ahead), on the first spot whose footprint is clear.
    if (!this.parkedAircraft.jet) {
      const half = Math.max(120, (this.airport.runwayLength || 884) / 2);
      let placed: { x: number; z: number; yaw: number; damage: number } | null = null;
      for (const along of [-half + 70, -half + 140, -half + 220, 0, 45]) {
        const lateral = along === 45 ? 22 : 0;
        const x = position.x + fx * along + rx * lateral, z = position.z + fz * along + rz * lateral;
        if (!this.aircraftFootprintBlocked('jet', x, z, yaw)) { placed = { x, z, yaw, damage: 0 }; break; }
      }
      this.parkedAircraft.jet = placed ?? spot(45);
    }
  }

  /** Inside the runway rectangle (with a small margin). */
  private onRunwayStrip(x: number, z: number): boolean {
    const ap = this.airport;
    if (!ap?.runwayLength) return false;
    const dx = x - ap.position.x, dz = z - ap.position.z;
    const along = -dx * Math.sin(ap.yaw) - dz * Math.cos(ap.yaw);
    const lateral = dx * Math.cos(ap.yaw) - dz * Math.sin(ap.yaw);
    return Math.abs(along) <= ap.runwayLength / 2 + 30 && Math.abs(lateral) <= ap.runwayWidth / 2 + 8;
  }

  /** True when any nose/tail/wingtip/centre probe of the parked
   *  aircraft footprint sits inside a building or barrier. */
  private aircraftFootprintBlocked(kind: AircraftClass, x: number, z: number, yaw: number): boolean {
    const spec = AIRCRAFT_SPECS[kind];
    const halfSpan = spec.wingspanM / 2 - 0.4, halfLen = spec.lengthM / 2 - 0.4;
    for (const [lx, lz] of [[0, -halfLen], [0, halfLen], [-halfSpan, 0], [halfSpan, 0], [0, 0]] as [number, number][]) {
      const wx = x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
      const wz = z - lx * Math.sin(yaw) + lz * Math.cos(yaw);
      if (this.blocked(wx, wz, spec.groundHeightM)) return true;
    }
    return false;
  }

  /** Build/refresh both parked aircraft meshes (walk + jet). */
  private ensureParkedAircraft() {
    if (!this.airport) return;
    this.defaultParkedAircraft();
    for (const kind of ['prop', 'jet'] as AircraftClass[]) {
      if (this.aircraft?.kind === kind) continue;
      const parked = this.parkedAircraft[kind];
      if (!parked) continue;
      let mesh = this.aircraftMeshes.get(kind);
      if (!mesh) {
        mesh = createAircraftModel(kind);
        this.aircraftMeshes.set(kind, mesh);
        this.objects.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(parked.x, AIRCRAFT_SPECS[kind].groundHeightM, parked.z);
      mesh.rotation.set(0, parked.yaw, 0);
      const dmg = this.aircraftDamageState[kind];
      if (dmg) applyDamageVisual(mesh, dmg);
      updateAircraftModel(mesh, {
        elevator: 0, aileron: 0, rudder: 0, spool: 0, gearTransit: 1,
        groundSpeed: 0, engineOn: false, time: this.aircraftTime, dt: 0,
      });
    }
  }

  private nearestParkedAircraft(): { kind: AircraftClass; distance: number } | null {
    if (!this.walkEye) return null;
    let best: { kind: AircraftClass; distance: number } | null = null;
    for (const kind of ['prop', 'jet'] as AircraftClass[]) {
      const parked = this.parkedAircraft[kind];
      if (!parked) continue;
      const distance = Math.hypot(parked.x - this.walkEye.x, parked.z - this.walkEye.z);
      if (distance <= 9 && (!best || distance < best.distance)) best = { kind, distance };
    }
    return best;
  }

  /** Sit in a parked aircraft (class chosen by walking to it). */
  private enterAircraft(kind: AircraftClass): boolean {
    this.defaultParkedAircraft();
    const parked = this.parkedAircraft[kind];
    if (!parked) return false;
    this.ensureParkedAircraft();
    const mesh = this.aircraftMeshes.get(kind) ?? createAircraftModel(kind);
    if (!this.aircraftMeshes.has(kind)) {
      this.aircraftMeshes.set(kind, mesh);
      this.objects.add(mesh);
    }
    this.vehicle = mesh;
    const a = new AircraftPhysics(kind);
    a.position.set(parked.x, AIRCRAFT_SPECS[kind].groundHeightM, parked.z);
    a.yaw = parked.yaw;
    a.damage = parked.damage;
    if (parked.damage >= 1) { a.engineFailed = true; }
    a.wind.set(this.weatherWind.x, 0, this.weatherWind.z);
    a.turbulence = Math.min(1, Math.max(this.weatherTurbulence,
      Math.hypot(this.weatherWind.x, this.weatherWind.z) / 9
      + this.weatherWet * 0.35 + this.weatherStorm * 0.45));
    this.aircraft = a;
    delete this.parkedAircraft[kind];
    this.mode = 'jet';
    this.aircraftView = 'cockpit';
    this.aircraftLookYaw = 0; this.aircraftLookPitch = 0;
    this.disposeObject(this.cockpit);
    this.cockpit = createAircraftCockpit(kind);
    this.objects.add(this.cockpit);
    if (this.walker) this.walker.visible = false;
    this.vehiclePromptText = '';
    this.updateAircraft(0, true);
    this.status = a.engineFailed
      ? `${a.spec.label} is wrecked — engine will not start · F get out`
      : a.spec.dryThrustN
        ? `${a.spec.label} lined up on the runway · G start engine · hold Shift for full power (afterburner) · S/↓ pull up at ${Math.round(a.rotationSpeedMs * 3.6)} km/h · A/D steer · L gear · C camera · F get out`
        : `${a.spec.label} parked beside the strip · G start engine · Shift/Z throttle · A/D steer · C camera · F get out`;
    return true;
  }

  toggleAircraftView() {
    if (!this.aircraft) return;
    this.aircraftView = this.aircraftView === 'cockpit' ? 'chase'
      : this.aircraftView === 'chase' ? 'outside' : 'cockpit';
    this.aircraftLookYaw = 0; this.aircraftLookPitch = 0;
    this.updateAircraft(0, true);
  }

  /** Land, stop, step out: the aircraft stays parked, re-enterable. */
  tryExitAircraft(): boolean {
    const a = this.aircraft;
    if (this.mode !== 'jet' || !a || !this.vehicle) return false;
    if (!a.crashed && (!a.grounded || a.groundSpeed > 2.5)) {
      this.status = 'Land and stop before getting out';
      return false;
    }
    this.parkedAircraft[a.kind] = {
      x: a.position.x, z: a.position.z, yaw: a.yaw,
      damage: a.crashed ? 1 : a.damage,
    };
    this.vehicle.visible = true;
    this.vehicle.position.copy(a.position).setY(AIRCRAFT_SPECS[a.kind].groundHeightM);
    this.vehicle.rotation.set(0, a.yaw, 0);
    this.disposeObject(this.cockpit);
    this.cockpit = null;
    const kind = a.kind;
    this.aircraft = null;
    this.vehicle = null;
    this.mode = 'walk';
    const door = new THREE.Vector3(2.8, 0, -0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw);
    this.walkEye = new THREE.Vector3(a.position.x + door.x, EYE_HEIGHT, a.position.z + door.z);
    this.camera.position.copy(this.walkEye);
    this.yaw = Math.atan2(-(a.position.x - this.walkEye.x), -(a.position.z - this.walkEye.z));
    this.lookYaw = this.yaw; this.lookPitch = -0.06; this.pitch = -0.06;
    this.walkView = 'first'; this.walkSnap = true;
    if (!this.walker) {
      { const body = this.buildPlayerBody(); if (body) { this.walkerBody = body; this.walker = body.root; } else this.walker = createWalker(); }
      this.objects.add(this.walker);
    }
    this.walker.visible = false;
    this.ensureParkedAircraft();
    this.status = `On foot · F to get back in the ${AIRCRAFT_SPECS[kind].label.toLowerCase()}`;
    return true;
  }

  private tryEnterParkedAircraft(): boolean {
    if (this.mode !== 'walk') return false;
    const near = this.nearestParkedAircraft();
    if (!near) return false;
    return this.enterAircraft(near.kind);
  }

  /** Mirror aircraft damage into the Phase 6 damage system so
   *  scuffs/dents show on the model (people never harmed). */
  private recordAircraftDamage(closingSpeed: number, localX: number, localZ: number) {
    const a = this.aircraft;
    if (!a || !this.vehicle) return;
    const state = this.aircraftDamageState[a.kind] ?? freshDamage();
    applyImpact(state, { closingSpeed, massRatio: 2.5, localX, localZ });
    this.aircraftDamageState[a.kind] = state;
    applyDamageVisual(this.vehicle, state);
  }

  private updateAircraft(dt: number, snap = false) {
    const a = this.aircraft!, vehicle = this.vehicle!;
    // Round 81 stall-warning tone: repeats gently while the
    // warning is active (synth cue, sound-gated in CityScene).
    this.stallCueT = Math.max(0, this.stallCueT - dt);
    if (a.stallWarning && this.stallCueT <= 0) {
      this.onAircraftCue?.('stall-warning');
      this.stallCueT = 1.8;
    }
    const k = (...codes: string[]) => codes.some((c) => this.keys.has(c)) ? 1 : 0;
    this.aircraftTime += dt;
    const previous = a.position.clone();
    const preVelocity = a.velocity.clone();
    const preTouchdown = a.lastTouchdown;
    const aircraftWasCrashed = a.crashed;
    const wasGrounded = a.grounded;
    let boundary = false;
    // JET CONTROLS (flight-sim layout, same keys as the car's WASD/arrows):
    // W/↑ push the nose down, S/↓ pull it up (stick forward/back), A/← D/→
    // bank — the physics turns from bank angle, so turns are coordinated —
    // and steer the nose wheel on the ground. Shift/Z move the throttle,
    // Q/E are the rudder, Space the brakes.
    const bank = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    a.update(dt, {
      throttle: k('ShiftLeft', 'ShiftRight') - k('KeyZ'),
      pitch: k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp'),
      roll: bank,
      yaw: THREE.MathUtils.clamp(k('KeyE') - k('KeyQ') + (a.grounded ? bank : 0), -1, 1),
      brake: !!k('Space'),
      level: !!k('KeyR'),
    });
    // Touchdown damage mirrors into the damage system once.
    if (!wasGrounded && a.grounded && a.lastTouchdown && a.lastTouchdown !== preTouchdown
      || (!wasGrounded && a.crashed && a.lastTouchdown === 'crash')) {
      if (a.lastTouchdown === 'hard' || a.lastTouchdown === 'crash') {
        this.recordAircraftDamage(Math.abs(preVelocity.y) * 2.2, 0, 1);
        this.onCollisionSound?.(a.lastTouchdown === 'crash' ? 1 : 0.55);
      } else if (a.lastTouchdown === 'firm') {
        this.recordAircraftDamage(3.2, 0, 1);
      }
    }
    if (!a.crashed) {
      if (this.worldReady && !this.worldReady(a.position.x, a.position.z)) {
        // JET FIX: freezing in flight zeroed the velocity mid-air (the jet
        // stalled and fell whenever it outran streaming). Only a jet on the
        // ground holds for the world; airborne it keeps flying.
        // The runway itself is a cleared gameplay surface, so a take-off
        // roll on it never waits for the surrounding tiles to stream.
        if (a.grounded && !this.onRunwayStrip(a.position.x, a.position.z)) {
          a.position.copy(previous); a.velocity.set(0, 0, 0);
          this.waitingForWorld = true;
        } else if (!a.grounded) this.waitingForWorld = true;
      }
      // Swept body/wingtip collision at existing fidelity:
      // nose, tail and both wingtips probe the footprint grid.
      const samples = Math.max(1, Math.ceil(previous.distanceTo(a.position) / 1.2));
      const halfSpan = a.spec.wingspanM / 2 - 0.4;
      const halfLen = a.spec.lengthM / 2 - 0.4;
      const probes: [number, number][] = [[0, -halfLen], [0, halfLen], [-halfSpan, 0], [halfSpan, 0], [0, 0]];
      outer: for (let i = 1; i <= samples; i++) {
        const p = previous.clone().lerp(a.position, i / samples);
        for (const [lx, lz] of probes) {
          const wx = p.x + lx * Math.cos(a.yaw) + lz * Math.sin(a.yaw);
          const wz = p.z - lx * Math.sin(a.yaw) + lz * Math.cos(a.yaw);
          if (!this.blocked(wx, wz, p.y)) continue;
          // JET FIX: a probe already inside at the previous position is a
          // pre-existing overlap (spawn, streamed-in building), not a new
          // impact: let the jet taxi out of it instead of pinning it.
          const px0 = previous.x + lx * Math.cos(a.yaw) + lz * Math.sin(a.yaw);
          const pz0 = previous.z - lx * Math.sin(a.yaw) + lz * Math.cos(a.yaw);
          if (this.blocked(px0, pz0, previous.y)) continue;
          const impactSpeed = preVelocity.length();
          a.position.copy(previous);
          if (impactSpeed < 2) { a.velocity.set(0, 0, 0); break outer; } // a nudge, not a crash
          if (impactSpeed > 13) {
            a.crash('Building impact');
            this.recordAircraftDamage(impactSpeed, lx, lz);
            this.onCollisionSound?.(1);
          } else {
            const broke = a.applyDamage(0.05 + impactSpeed * 0.03);
            a.velocity.copy(preVelocity).multiplyScalar(-0.18);
            if (a.grounded) a.velocity.y = 0;
            this.recordAircraftDamage(Math.max(2.5, impactSpeed), lx, lz);
            this.onCollisionSound?.(Math.min(1, impactSpeed / 12));
            this.showNotice(broke ? 'Engine failed — glide to a landing'
              : `Airframe damage ${Math.round(a.damage * 100)}% — steer clear of obstacles`, 4);
          }
          break outer;
        }
      }
      if (this.worldInside && !this.worldInside(a.position.x, a.position.z)) {
        a.position.copy(previous); a.velocity.multiplyScalar(0.4); boundary = true;
      }
      if (a.position.y > 900) { a.position.y = 900; a.velocity.y = Math.min(0, a.velocity.y); }
    }
    if (!aircraftWasCrashed && a.crashed) {
      this.triggerCrashBlast(a.kind === 'jet' ? 'jet' : 'prop',
        a.position, preVelocity, a.crashReason);
    }
    vehicle.position.copy(a.position);
    vehicle.position.y += a.bumpM + a.float01 * .04; // R102 runway bumps / lift float
    vehicle.rotation.set(a.pitch, a.yaw, a.roll, 'YXZ');
    updateAircraftModel(vehicle, {
      elevator: a.elevator, aileron: a.aileron, rudder: a.rudder,
      spool: a.spool, gearTransit: a.gearTransit,
      groundSpeed: a.groundSpeed, engineOn: a.engineOn,
      time: this.aircraftTime, dt, afterburner: a.afterburner01,
    });
    // Round 83 prop/jet wash dust near the ground (helicopter
    // rotor wash already existed; fixed-wing joins it).
    {
      const wash = washDustStrength(a.kind === 'jet' ? 'jet' : 'prop',
        a.agl, a.spool);
      if (wash > 0.04 && Math.random() < dt * 30 * wash) {
        const back = a.kind === 'jet' ? 7 : 2.5;
        this.envParticles.spawn('dust',
          a.position.x + Math.sin(a.yaw) * back, 0.3,
          a.position.z + Math.cos(a.yaw) * back,
          Math.sin(a.yaw) * 7 * wash, 0.5, Math.cos(a.yaw) * 7 * wash, 1.3);
      }
    }
    // The other parked aircraft's lights idle with the clock.
    for (const [kind, mesh] of this.aircraftMeshes) {
      if (kind !== a.kind && mesh.visible) {
        updateAircraftModel(mesh, {
          elevator: 0, aileron: 0, rudder: 0, spool: 0, gearTransit: 1,
          groundSpeed: 0, engineOn: false, time: this.aircraftTime, dt,
        });
      }
    }
    const inside = this.aircraftView === 'cockpit';
    vehicle.visible = !inside;
    if (this.cockpit) this.cockpit.visible = inside;
    const fov = fovForSpeed(inside ? 72 : 62,this.reducedMotion?0: a.airspeed, a.kind === 'jet' ? 95 : 55, a.push01 * 5); // R102
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, fov, 3, Math.max(dt, 0.001));
      this.camera.updateProjectionMatrix();
    }
    if (inside) {
      this.aircraftLookYawApplied = THREE.MathUtils.damp(
        this.aircraftLookYawApplied, this.aircraftLookYaw, 7, Math.max(dt, 0.001));
      this.aircraftLookPitchApplied = THREE.MathUtils.damp(
        this.aircraftLookPitchApplied, this.aircraftLookPitch, 7, Math.max(dt, 0.001));
      const seat = (vehicle.userData.seat as THREE.Vector3) ?? new THREE.Vector3(0, 0.45, -1.8);
      this.camera.position.copy(a.position)
        .add(seat.clone().applyQuaternion(vehicle.quaternion));
      this.camera.quaternion.copy(vehicle.quaternion);
      this.camera.rotateY(this.aircraftLookYawApplied);
      this.camera.rotateX(-0.04 + this.aircraftLookPitchApplied);
      // Subtle airframe vibration with spool/damage/stall buffet.
      const vib = a.spool * (0.0012 + a.damage * 0.003) + a.buffet01 * 0.009 + a.brakeJudder01 * 0.004; // R102 stall buffet
      this.camera.position.y += Math.sin(performance.now() * 0.09) * vib - a.gOffsetM; // R102 G camera
      const ash = this.shakeOff(this.feelTime += dt, shakeAmplitude({buffet: a.buffet01, road: Math.abs(a.bumpM) * 8, engine: a.spool * .3, damage: a.damage}));
      this.camera.position.x += ash.x; this.camera.position.y += ash.y;
      this.controls.target.copy(this.camera.position)
        .add(new THREE.Vector3(0, 0, -20).applyQuaternion(this.camera.quaternion));
      this.camera.updateMatrixWorld();
      if (this.cockpit) {
        this.cockpit.position.copy(this.camera.position);
        this.cockpit.quaternion.copy(this.camera.quaternion);
        updateAircraftCockpit(this.cockpit, {
          airspeedMs: a.airspeed, altitudeM: a.agl,
          verticalSpeedMs: a.verticalSpeed, headingDeg: a.heading,
          pitch: a.pitch, roll: a.roll, throttle: a.throttle,
          spool: a.spool, gearTransit: a.gearTransit, gearDown: a.gearDown,
          stallWarning: a.stallWarning, stalled: a.stalled,
          warning: a.engineFailed || a.damage > 0.55,
          elevator: a.elevator, aileron: a.aileron,
          mach: a.mach, loadFactor: a.loadFactor, afterburner: a.afterburner01,
        });
      }
    } else if (this.aircraftView === 'chase') {
      this.chase(a.position, a.yaw, a.kind === 'jet' ? 24 : 19, 6.5, dt, snap);
    } else {
      this.chase(a.position, a.yaw, a.kind === 'jet' ? 42 : 34, 15, dt, snap);
    }
    // Runway alignment guidance for takeoff/landing.
    let guidance = '';
    if (this.airport?.runwayLength) {
      const g = runwayGuidance(a.position.x, a.position.z, a.yaw, {
        x: this.airport.position.x, z: this.airport.position.z,
        yaw: this.airport.yaw, lengthM: this.airport.runwayLength,
        widthM: this.airport.runwayWidth,
      });
      const hdg = String(Math.round(g.runwayHeadingDeg)).padStart(3, '0');
      if (a.grounded) {
        guidance = g.onRunway
          ? (Math.abs(g.headingErrorDeg) < 10
            ? ` · On runway HDG ${hdg} — Shift full throttle, S/↓ pull up at ${Math.round(a.rotationSpeedMs * 3.6)} km/h`
            : ` · On runway — align HDG ${hdg}`)
          : ' · Taxi to the runway centreline';
      } else if (a.agl < 160) {
        const side = Math.abs(g.lateralM) < 4 ? 'centred'
          : `${Math.round(Math.abs(g.lateralM))} m ${g.lateralM > 0 ? 'right' : 'left'} of centreline`;
        guidance = ` · Runway HDG ${hdg} · ${side}${a.gearTransit < 0.92 ? ' · GEAR NOT DOWN (L)' : ''}`;
      }
    }
    if (this.crashShake && !this.reducedMotion) { const sh = shakeOffset(this.crashShake.plan, this.crashShake.t); this.camera.position.x += sh.x; this.camera.position.y += sh.y; }
    const label = a.spec.label;
    this.status = a.crashed
      ? `${label} crashed · ${a.crashReason} · You wake up unhurt · F get out`
      : a.stalled
        ? `STALL · Lower the nose, add throttle`
        : `${label} · ${a.grounded
          ? (this.waitingForWorld ? 'Holding — loading runway area…'
            : a.engineOn
              ? (a.spec.dryThrustN ? `Shift afterburner · S/↓ pull up at ${Math.round(a.rotationSpeedMs * 3.6)} km/h · G engine off` : 'G engine off · F get out')
              : 'Engine off · G start · F get out')
          : `${Math.round(a.agl)} m`} · IAS ${Math.round(a.airspeed * 3.6)} km/h${a.spec.dryThrustN && a.mach > 0.3 ? ` · M ${a.mach.toFixed(2)}` : ''}${a.afterburner01 > 0.05 ? ' · AFTERBURNER' : ''}`
          + ` · ${a.verticalSpeed >= 0 ? '+' : ''}${a.verticalSpeed.toFixed(1)} m/s`
          + ` · HDG ${String(Math.round(a.heading)).padStart(3, '0')}`
          + ` · Thr ${Math.round(a.throttle * 100)}%`
          + ` · Gear ${a.gearTransit > 0.92 ? 'down' : a.gearTransit < 0.08 ? 'up' : 'moving'}`
          + ` · Flaps ${Math.round(a.flap * 100)}%`
          + `${a.stallWarning ? ' · STALL WARNING' : ''}`
          + `${!a.grounded && this.weatherStorm > 0.35 ? ' · STORM TURBULENCE — land when safe' : ''}`
          + `${a.damage > 0 ? ` · Damage ${Math.round(a.damage * 100)}%` : ''}`
          + `${guidance}${this.waitingForWorld ? ' · Loading nearby world…' : ''}`
          + `${boundary ? ' · District boundary: turn back' : ''}`;
  }

  private roadSurface(position: THREE.Vector3, currentGroundY = position.y) {
    // Merge: main bridge-aware roadSurfaceAt (height/distance/width/
    // isBridge) + branch Stage 5 sampler surface kind + kerb blend.
    const at = this.roadSurfaceAt(position.x, position.z, currentGroundY);
    if(!this.groundSampler)return {...at,surface:'offroad' as RoadSurfaceKind|'offroad'};
    const s=this.groundSampler.sample(position.x,position.z);
    return {...at,
      onRoad:at.onRoad||s.onRoad,
      height:at.isBridge?at.height:s.height,
      surface:(s.onRoad?s.surface:'offroad') as RoadSurfaceKind|'offroad'};
  }

  /** Stage 5: signed road grade along a vehicle heading. */
  private gradeAlong(position:THREE.Vector3,yaw:number):number{
    if(!this.groundSampler)return 0;
    return this.groundSampler.gradeAlong(position.x,position.z,-Math.sin(yaw),-Math.cos(yaw));
  }

  private roadSurfaceAt(x: number, z: number, currentGroundY = 0) {
    let bestCompatDist = Infinity, bestCompatH = 0, bestCompatW = 6, bestCompatBridge = false, bestCompatNx = 0, bestCompatNz = 0;
    let bestGroundDist = Infinity, bestGroundH = 0, bestGroundW = 6, bestGroundBridge = false, bestGroundNx = 0, bestGroundNz = 0;
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    const seen = new Set<number>();
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        for (const idx of this.roadCells.get(`${ix}:${iz}`) ?? []) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          const s = this.roadSegments[idx];
          if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
          const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
          const t = THREE.MathUtils.clamp(((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const px = s.a.x + dx * t, pz = s.a.z + dz * t;
          const d = Math.hypot(x - px, z - pz);
          const h = THREE.MathUtils.lerp(s.a.y, s.b.y, t);
          const nx = d > 1e-6 ? (px - x) / d : 0, nz = d > 1e-6 ? (pz - z) / d : 0;
          if (Math.abs(h - currentGroundY) <= 2.8 && d < bestCompatDist) {
            bestCompatDist = d; bestCompatH = h; bestCompatW = s.width; bestCompatBridge = s.isBridge; bestCompatNx = nx; bestCompatNz = nz;
          }
          if (h < 1.5 && d < bestGroundDist) {
            bestGroundDist = d; bestGroundH = h; bestGroundW = s.width; bestGroundBridge = s.isBridge; bestGroundNx = nx; bestGroundNz = nz;
          }
        }
      }
    }
    const useCompat = bestCompatDist < bestCompatW / 2 + 1.5 || bestGroundDist >= bestGroundW / 2 + 1.5;
    const distance = useCompat ? bestCompatDist : bestGroundDist;
    const height = useCompat ? bestCompatH : bestGroundH;
    const width = useCompat ? bestCompatW : bestGroundW;
    const isBridge = useCompat ? bestCompatBridge : bestGroundBridge;
    const nx = useCompat ? bestCompatNx : bestGroundNx;
    const nz = useCompat ? bestCompatNz : bestGroundNz;
    return {
      onRoad: distance < width / 2,
      height: distance < width / 2 + 1 ? height : 0,
      distance,
      width,
      isBridge,
      nx,
      nz,
    };
  }

  private boundaryHit(x: number, z: number, margin: number): { hit: boolean; nx: number; nz: number; depth: number } | null {
    if (this.worldInside) {
      if (!this.worldInside(x, z)) {
        const len = Math.hypot(x, z) || 1;
        return { hit: true, nx: -x / len, nz: -z / len, depth: 0.2 };
      }
    } else if (Math.abs(x) > this.halfX - margin || Math.abs(z) > this.halfZ - margin) {
      const nx = x > this.halfX - margin ? -1 : x < -(this.halfX - margin) ? 1 : 0;
      const nz = z > this.halfZ - margin ? -1 : z < -(this.halfZ - margin) ? 1 : 0;
      const len = Math.hypot(nx, nz) || 1;
      const depth = Math.max(Math.abs(x) - (this.halfX - margin), Math.abs(z) - (this.halfZ - margin));
      return { hit: true, nx: nx / len, nz: nz / len, depth };
    }
    if (this.worldReady && !this.worldReady(x, z)) {
      this.waitingForWorld = true;
      return { hit: true, nx: 0, nz: 0, depth: 0 };
    }
    return null;
  }

  private resolveBridgeEdge(x: number, z: number, currentGroundY: number, halfWidthMargin: number): { hit: boolean; nx: number; nz: number; depth: number } | null {
    if (currentGroundY <= 1.2) return null;
    const surface = this.roadSurfaceAt(x, z, currentGroundY);
    if (surface.distance > surface.width / 2 - halfWidthMargin) {
      return { hit: true, nx: surface.nx, nz: surface.nz, depth: Math.max(0.05, surface.distance - (surface.width / 2 - halfWidthMargin)) };
    }
    return null;
  }

  private updateCar(dt:number, throttle:number, steering:number, handbrake=false, snap=false) {
    if(!this.vehicle || !this.car || this.route.length<2) return;
    const car=this.car, previous=car.position.clone();
    const prevGroundY=Math.max(0,car.position.y-.25);
    const surface=this.roadSurface(car.position,prevGroundY);
    const preVel=car.velocity.clone(), preSpeed=car.speed;
    if(!this.finished) {
      if(throttle>0 || car.velocity.lengthSq()>.1)this.raceStarted=true;
      if(this.raceStarted)this.elapsed+=dt;
      car.update(dt,{throttle,steer:steering,handbrake},surface.surface,(x,z,yaw=car.yaw)=>{
        const fx=-Math.sin(yaw),fz=-Math.cos(yaw);
        let best:{hit:boolean;nx:number;nz:number;depth:number}={hit:false,nx:0,nz:0,depth:0};
        for(const offset of [0,1.25,-1.25]){
          const px=x+fx*offset,pz=z+fz*offset;
          const b=this.boundaryHit(px,pz,2);
          if(b)return b;
          const bridge=this.resolveBridgeEdge(px,pz,prevGroundY,.85);
          if(bridge&&bridge.depth>=best.depth)best=bridge;
          const res=this.probeCircle(px,pz,prevGroundY+1.8,.9,prevGroundY);
          if(res.hit&&res.depth>=best.depth)best=res;
        }
        return best;
      }, this.weatherWet, this.gradeAlong(car.position,car.yaw));
      const nextSurface=this.roadSurface(car.position,prevGroundY);
      car.position.y=THREE.MathUtils.damp(car.position.y,nextSurface.height+.25,12,dt);
      this.handleCollisionEdge(car,preVel,preSpeed,'car');
      const nextCheckpoint=Math.min((this.checkpointIndex+1)*80,this.routeLength);
      const target=this.routePoint(nextCheckpoint).position;
      const span=car.position.clone().sub(previous);
      const along=THREE.MathUtils.clamp(target.clone().sub(previous).dot(span)/(span.lengthSq()||1),0,1);
      if(target.distanceTo(previous.clone().addScaledVector(span,along))<5.5) {
        this.checkpointIndex++;this.progress=nextCheckpoint;
        if(nextCheckpoint>=this.routeLength){this.finished=true;car.velocity.set(0,0,0);}
      }
    }
    const brk128=playerBreakerFeel(breakerSpots,car.position.x,car.position.z,car.yaw,car.speed,'car',DRIVE_PROFILES.car.wheelbase);
    this.vehicle.position.copy(car.position);
    this.vehicle.position.y+=car.bumpM+brk128.liftM; // R102 road bump heave + R128 breaker lift
    this.vehicle.rotation.set(car.pitch+brk128.pitchRad,car.yaw,car.roll,'YXZ');
    updateDriveVehicle(this.vehicle,{steering:car.steering,speed:car.speed,brake:car.accel<-2,reverse:car.speed<-.1,indicator:Math.abs(car.steering)>.12?(car.steering>0?1:-1):0,engineOn:true,doorOpen:0,time:this.elapsed},dt);
    this.noteVehicleEnv('car',car.position.x,car.position.z,car.yaw,car.speed,car.steering,car.accel<-2,handbrake,car.accel,dt,{throttle:Math.max(0,throttle),spin:car.wheelspin01,drift:car.drift01,slip:car.slip}); // ROUND 109
    this.objects.children.forEach(o=>{if(o.userData.checkpoint!=null)o.visible=o.userData.checkpoint>this.progress;});
    if(this.driveView==='cockpit')this.cockpitCamera(car.position,car.yaw,DRIVE_PROFILES.car.seats.driver,dt);
    else this.chase(car.position,car.yaw,8+Math.min(4,Math.abs(car.speed)*.1),3.5,dt,snap,this.rideCameraYaw,this.rideCameraHeight);
    this.applyGroundFeelCamera(car.speed,car.accel,Math.min(1,car.shake01+brk128.shake),feelFor('car').fovSpeed,dt);
    const target=this.routePoint(Math.min((this.checkpointIndex+1)*80,this.routeLength)).position;
    const targetYaw=Math.atan2(-(target.x-car.position.x),-(target.z-car.position.z));
    const angle=THREE.MathUtils.euclideanModulo(targetYaw-car.yaw+Math.PI,Math.PI*2)-Math.PI;
    const direction=Math.abs(angle)<.35?'↑':angle>0?'←':'→';
    this.driveHud={kind:'Road race',speedKmh:Math.round(Math.abs(car.speed)*3.6),gear:null,reverse:car.speed<-.1,note:this.finished?`Finished · ${this.elapsed.toFixed(1)} s`:`${this.checkpointIndex}/${Math.ceil(this.routeLength/80)} gates · ${direction} ${Math.round(target.distanceTo(car.position))} m · ${this.elapsed.toFixed(1)} s`};
    this.status=this.finished?`Finished · ${this.elapsed.toFixed(1)} s · Restart for another run`:`Road race · ${Math.round(Math.abs(car.speed)*3.6)} km/h · ${this.checkpointIndex}/${Math.ceil(this.routeLength/80)} gates · ${direction} ${Math.round(target.distanceTo(car.position))} m · ${this.elapsed.toFixed(1)} s${surface.onRoad?'':' · Off-road'}`;
  }

  private updateRide(dt:number,snap=false){
    const ride=this.ride!,vehicle=this.vehicle!;
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    const prevGroundY=Math.max(0,ride.position.y-.03);
    const surface=this.roadSurface(ride.position,prevGroundY),kind=this.mode as RideKind;
    ride.update(dt,{throttle:THREE.MathUtils.clamp(this.rideAxes.forward+k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),-1,1),steer:THREE.MathUtils.clamp(this.rideAxes.lateral+k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),-1,1),brake:!!k('Space')},surface.surface,(x,z,yaw=ride.yaw,lean=ride.lean)=>{
      const front=kind==='tuktuk'?.7:.68,radius=kind==='tuktuk'?.88:.43;
      let best:{hit:boolean;nx:number;nz:number;depth:number}={hit:false,nx:0,nz:0,depth:0};
      for(const offset of [0,front,-front]){
        const px=x-Math.sin(yaw)*offset,pz=z-Math.cos(yaw)*offset;
        const b=this.boundaryHit(px,pz,1);
        if(b)return b;
        const bridge=this.resolveBridgeEdge(px,pz,prevGroundY,radius);
        if(bridge&&bridge.depth>=best.depth)best=bridge;
        const res=this.probeCircle(px,pz,prevGroundY+1.7,radius,prevGroundY);
        if(res.hit&&res.depth>=best.depth)best=res;
      }
      if(kind==='bike'){
        const shift=-Math.sin(lean)*1.3;
        const res=this.probeCircle(x+Math.cos(yaw)*shift,z-Math.sin(yaw)*shift,prevGroundY+1.7,.3,prevGroundY);
        if(res.hit&&res.depth>=best.depth)best=res;
      }
      return best;
    },this.weatherWet,this.gradeAlong(ride.position,ride.yaw));
    ride.position.y=THREE.MathUtils.damp(ride.position.y,this.roadSurface(ride.position,prevGroundY).height+.03,12,dt);
    const brk128=playerBreakerFeel(breakerSpots,ride.position.x,ride.position.z,ride.yaw,ride.speed,kind==='bike'?'moto':'tempu',kind==='bike'?DRIVE_PROFILES.moto.wheelbase:DRIVE_PROFILES.tempu.wheelbase);
    vehicle.position.copy(ride.position);vehicle.position.y+=ride.bumpM+brk128.liftM;vehicle.rotation.set(-ride.pitch+brk128.pitchRad,ride.yaw,ride.lean+ride.riderRoll,'YXZ'); // R102 wheelie/dive + rider shift, R128 breaker
    const steering=vehicle.getObjectByName('steering');if(steering)steering.rotation.y=-ride.steering;
    vehicle.traverse(o=>{if(o.type==='Group'&&o.name.startsWith('wheel-'))o.rotation.x-=ride.speed*dt/(Number(vehicle.userData.wheelRadius)||(kind==='bike'?.32:.29));});
    this.noteVehicleEnv(kind==='bike'?'moto':'tempu',ride.position.x,ride.position.z,ride.yaw,ride.speed,ride.steering,!!k('Space'),false,0,dt,{throttle:Math.max(0,Math.min(1,ride.accel/4)),spin:ride.rearSlide01,drift:ride.rearSlide01,slip:ride.rearSlide01*0.3}); // ROUND 109
    this.chase(ride.position,ride.yaw,kind==='bike'?5.5:7,kind==='bike'?2.7:3.7,dt,snap,this.rideCameraYaw,this.rideCameraHeight);
    this.applyGroundFeelCamera(ride.speed,ride.accel,Math.min(1,ride.shake01+brk128.shake),feelFor(kind==='bike'?'moto':'tempu').fovSpeed,dt); // R128 breaker shake + Pradip drive HUD below
    this.driveHud={kind:kind==='bike'?'Motorbike':'Tuk-tuk',speedKmh:Math.round(Math.abs(ride.speed)*3.6),gear:null,reverse:ride.speed<-.1,note:surface.onRoad?'':'Off-road'};
    this.status=`${kind==='bike'?'Motorbike':'Tuk-tuk'} · ${Math.round(Math.abs(ride.speed)*3.6)} km/h${ride.speed<-.1?' · Reverse':''}${surface.onRoad?'':' · Off-road'}${ride.collided?' · Barrier: brake or reverse':''}${this.errandStatus()}${this.waitingForWorld?' · Loading nearby streets…':''} · Drag to look`;
  }

  update(dt: number) {
    if(this.mode==='map')return;
    this.waitingForWorld=false;
    if(document.querySelector('dialog[open]')||document.hidden){this.keys.clear();this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkMove.set(0,0,0);this.walkTurnRate=0;return;}
    this.zoomScale=THREE.MathUtils.damp(this.zoomScale,this.zoomTarget,ZOOM_DAMPING,dt);
    const k=(...codes:string[])=>codes.some(c=>this.keys.has(c))?1:0;
    this.updatePhase6(dt);
    if(this.mode==='drive'){this.updateDrive(dt);return;}
    if(this.ride){this.updateRide(dt);return;}
    if(this.mode==='race'){this.updateCar(dt,k('KeyW','ArrowUp')-k('KeyS','ArrowDown'),k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),!!k('Space'));if(this.waitingForWorld)this.status+=' · Loading nearby streets…';return;}
    if(this.helicopter){this.updateHelicopter(dt);return;}
    if(this.aircraft){this.updateAircraft(dt);return;}
    // OVERHAUL PHASE 3: entry transition runs inside walk mode —
    // door opens, player arcs to the seat, then mode flips to drive.
    if(this.entry?.transitioning){this.updateEntryTransition(dt);return;}
    // Round 76: mantle/vault and ladder traversals own the frame
    // (like the vehicle-entry transition) until they land.
    if(this.mantle){this.updateMantle(dt);return;}
    if(this.ladder.active){this.updateLadder(dt);return;}
    this.promptTimer-=dt;
    if(this.promptTimer<=0){this.promptTimer=.25;this.refreshVehiclePrompt();
      // Round 76 climb prompt only when a low obstacle is ahead.
      const plan=this.swim.mode==='dry'?this.mantleCandidate(false):null;
      const nearLadder=this.ladders.length&&this.walkEye
        ?this.ladders.some(l=>Math.hypot(l.x-this.walkEye!.x,l.z-this.walkEye!.z)<=0.85):false;
      this.mantlePromptText=nearLadder?'E climb ladder':plan?'Space climb over':'';
      this.refreshLootPrompt();
    }
    this.tickSearch(dt);
    this.updateInterior(dt);
    this.walkTurnRate=smoothTurnRate(this.walkTurnRate,k('ArrowLeft')-k('ArrowRight'),dt);
    this.lookYaw+=this.walkTurnRate*dt;
    this.lookPitch=clampPitch(this.lookPitch+(k('ArrowUp')-k('ArrowDown'))*dt*WALK.pitchRate);
    this.yaw=dampAngle(this.yaw,this.lookYaw,LOOK_DAMPING,dt);
    this.pitch=THREE.MathUtils.damp(this.pitch,this.lookPitch,LOOK_DAMPING,dt);
    const forward=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const move=forward.multiplyScalar(THREE.MathUtils.clamp(this.walkAxes.forward+k('KeyW')-k('KeyS'),-1,1)).addScaledVector(right,THREE.MathUtils.clamp(this.walkAxes.lateral+k('KeyD')-k('KeyA'),-1,1));
    if(move.lengthSq()>1)move.normalize();
    const running=!!k('ShiftLeft','ShiftRight')&&!this.crouched;
    // First person drives the camera itself (the original contract); in
    // third person the chase camera is detached, so the eye is tracked.
    const base=this.walkView==='third'&&this.walkEye?this.walkEye:this.camera.position;
    const previous=base.clone();
    const walkGroundY=this.walkGround.y;
    if(this.dynamicResolve&&!this.insideInterior&&!this.seatedAt){
      const overlap=this.dynamicResolve(previous.x,previous.z,.32);
      if(overlap.hit&&(overlap.nx!==0||overlap.nz!==0)){
        const push=Math.min(overlap.depth+.02,.45);
        const px=previous.x+overlap.nx*push,pz=previous.z+overlap.nz*push;
        const clearStatic=!this.probeCircle(px,pz,walkGroundY+1.7,.32,walkGroundY).hit;
        if(clearStatic&&(!this.worldInside||this.worldInside(px,pz))){previous.x=px;previous.z=pz;}
      }
    }
    const seconds=THREE.MathUtils.clamp(dt,0,.25);
    // Smooth starts/stops: velocity ramps toward the input instead of
    // snapping, and slides along walls via moveWalking's axis split.
    // Zoomed-in inspection also slows the pace (lookScale < 1 up close).
    // Stage 5 slope footing: uphill slows, past grip the feet
    // slide downhill (never harmed). Inside, floors/stairs are
    // handled by interiorGround + the contact resolver.
    let pace=(running?5:this.crouched?0.9:2)*this.lookScale()*carryPaceFactor(this.loot.carried);
    let slide={x:0,z:0};
    if(!this.insideInterior&&this.groundSampler){
      if(move.lengthSq()>0.001){
        pace*=slopeSpeedFactor(this.groundSampler.gradeAlong(previous.x,previous.z,move.x,move.z,1.2));
      }
      const grad=this.groundSampler.gradient(previous.x,previous.z);
      if(Math.abs(grad.x)<2&&Math.abs(grad.z)<2)slide=slopeSlide(grad.x,grad.z);
    }
    // Round 76: water pace replaces land pace (wade slows with
    // depth, swim is slower than walk/run); no slope slide in water.
    if(this.swim.mode!=='dry'){pace=waterPace(this.swim.mode,this.swim.depth,running)*this.swimSpeedScale;slide={x:0,z:0};}
    this.walkMove.x=THREE.MathUtils.damp(this.walkMove.x,move.x*pace,10,seconds);
    this.walkMove.z=THREE.MathUtils.damp(this.walkMove.z,move.z*pace,10,seconds);
    // Gentle river current push (through the same collision sweep,
    // so banks/buildings still stop the player; always escapable).
    const rawPush=currentPush(this.swim.sample,this.swim.mode);
    // Round 81: storm runoff strengthens the current (still
    // escapable — banks shallow everywhere, no drowning).
    const push={x:rawPush.x*this.swimCurrentMul,z:rawPush.z*this.swimCurrentMul};
    const result=this.seatedAt?{x:previous.x,z:previous.z,blocked:false}
    :moveWalking({x:previous.x,z:previous.z},
      {x:(this.walkMove.x+slide.x+push.x)*seconds,z:(this.walkMove.z+slide.z+push.z)*seconds},(x,z,radius)=>{
      // Stage 5 step-up limit: a rise beyond STEP_UP_MAX (but
      // below overhead-deck height) is a wall, not a step.
      if(!this.insideInterior&&this.jumpY===0){
        const rise=this.walkGroundTarget(x,z)-this.walkGround.y;
        if(rise>STEP_UP_MAX&&rise<=1.2)return true;
      }
      if(this.worldInside?!this.worldInside(x,z):Math.abs(x)>this.halfX||Math.abs(z)>this.halfZ)return true;
      if(this.worldReady&&!this.worldReady(x,z)){this.waitingForWorld=true;return true;}
      if(this.parkedDrive&&this.insideParkedDrive(x,z,radius))return true;
      // OVERHAUL PHASE 4: inside (or crossing the doorway) the
      // interior walls/partitions/furniture are the collision.
      if(this.activeInterior&&(this.insideInterior||this.nearDoorway(x,z))){
        const l=toLocal(this.activeInterior.eb,x,z);
        if(Math.abs(l.x)<this.activeInterior.eb.width/2+0.6&&l.z<this.activeInterior.eb.depth/2+0.6){
          return interiorCollides(this.activeInterior.eb,this.activeInterior.layout,l.x,l.z,radius,
            this.interiorStore.doorState(this.activeInterior.eb)==='open',this.interiorGround,
            this.activeInterior.view.doorAngle());
        }
      }
      if(this.resolveBridgeEdge(x,z,this.walkGround.y,radius))return true;
      return this.blocked(x,z,this.walkGround.y+1.7,radius,this.walkGround.y,false); // round 76: water is swum/waded, not a wall
    },.32);
    // OVERHAUL PHASE 2: grounded jump (Space) + crouch (X) + real
    // eye height with breathing/stride bob. Head movement is a
    // visual offset; never integrate it into ground movement.
    this.walkTime+=seconds;
    // Round 76: Space at a low fence/railing/bench mantles/vaults
    // over it instead of jumping (edge-triggered, so holding Space
    // cannot chain traversals). Everywhere else Space still jumps;
    // in deep water Space does nothing (no jump out of a swim).
    const spaceDown=!!k('Space');
    if(spaceDown&&!this.spaceWasDown&&this.jumpY===0){
      const plan=this.mantleCandidate(running);
      if(plan){this.spaceWasDown=true;this.mantle={plan,t:0};this.updateMantle(dt);return;}
    }
    this.spaceWasDown=spaceDown;
    if(k('Space')&&this.jumpY===0&&!this.crouched&&this.swim.mode!=='swim')this.jumpVy=JUMP_VELOCITY;
    const prevJumpY=this.jumpY, prevJumpVy=this.jumpVy;
    [this.jumpY,this.jumpVy]=jumpStep(this.jumpY,this.jumpVy,seconds);
    // ROUND 116: landing dip — knees absorb the impact.
    if(prevJumpY>0&&this.jumpY===0&&prevJumpVy<-1.2){this.landDipT=0;this.landDipStrength=landingStrength(prevJumpVy);}
    this.landDipT+=seconds;
    // Stage 5 foot contact: feet track the sampled ground
    // (road/kerb/step/interior floor/stair) with step-up,
    // step-down and fall handling — no floating or sinking.
    // Teleports (spawn/respawn/load, flagged by walkSnap) and
    // sitting snap instead of falling through the world.
    const groundTarget=this.seatedAt?this.interiorGround:this.walkGroundTarget(result.x,result.z);
    this.walkGroundY=groundTarget;
    if(this.walkSnap||this.seatedAt)this.walkGround.snap(groundTarget);
    else this.walkGround.update(groundTarget,seconds);
    // Round 76 swim/wade: sample the data water under the player.
    // A bridge/causeway deck (ground well above the surface),
    // an interior, a seat or mid-jump all stay dry; landing in
    // water splashes through the entered transition. No drowning:
    // depth shallows to every bank, so exit is always walkable,
    // and a low bank obstacle can be mantled out of the water.
    const waterSample=(!this.insideInterior&&!this.seatedAt&&this.jumpY===0&&groundTarget<=0.3)
      ?this.waterIndex?.sample(result.x,result.z)??null:null;
    const swimSpeed=Math.hypot(this.walkMove.x,this.walkMove.z);
    const transition=this.swim.update(waterSample,seconds,swimSpeed);
    if(transition.entered&&this.swim.mode==='swim'&&carryBlocks(this.loot.carried,'swim')){
      this.dropCarried(previous.x,previous.z);
      this.showNotice('Too heavy to swim with — you leave it at the bank (P picks it up).',5);
    }
    if(transition.entered||transition.exited||transition.stroke){
      const strength=transition.stroke?0.55:0.9;
      this.splashPool.spawn(result.x,0,result.z,strength,this.walkTime*7);
      this.onSplash?.(strength);
    }
    // ROUND 118: exertion builds running, recovers after; breath
    // quickens/deepens with it (reduced-motion: no eye rise).
    const moveSpeed=Math.hypot(this.walkMove.x,this.walkMove.z);
    this.exertion=exertionStep(this.exertion,this.seatedAt||this.swim.mode==='swim'?0:moveSpeed,seconds);
    this.breathPhase+=breathFor(this.exertion).rate*seconds;
    const breathRise=this.reducedMotion||this.seatedAt?0:breathOffset(this.breathPhase,this.exertion,Math.min(1,moveSpeed/2));
    const eyeY=this.seatedAt?this.interiorGround+1.18
      :this.swim.mode==='swim'?swimEyeY(0,this.swim.bobPhase)
      :this.swim.mode==='wade'?Math.max(-this.swim.depth+EYE_HEIGHT,0.28)
      :this.walkGround.y+eyeHeightFor({time:this.walkTime,speed:moveSpeed,phase:this.walkPhase,crouched:this.crouched,jumpY:this.jumpY})+breathRise-(this.reducedMotion?0:landingDip(this.landDipStrength,this.landDipT));
    const next=new THREE.Vector3(result.x,eyeY,result.z);
    this.walkVelocity.copy(next).sub(previous).divideScalar(dt>0?dt:1);this.walkVelocity.y=0;
    (this.walkEye??(this.walkEye=new THREE.Vector3())).copy(next);
    const eye=this.walkEye;
    const speedNow=Math.hypot(this.walkVelocity.x,this.walkVelocity.z);
    // ROUND 117: body lean from real acceleration in the yaw frame
    // + uphill grade pitch-in; damped so weight shifts, never snaps.
    {const ax=dt>0?(this.walkVelocity.x-this.prevWalkVel.x)/dt:0,az=dt>0?(this.walkVelocity.z-this.prevWalkVel.z)/dt:0;
     this.prevWalkVel={x:this.walkVelocity.x,z:this.walkVelocity.z};
     const fx=-Math.sin(this.yaw),fz=-Math.cos(this.yaw),rx=Math.cos(this.yaw),rz=-Math.sin(this.yaw);
     const grade=!this.insideInterior&&this.groundSampler&&speedNow>.05?this.groundSampler.gradeAlong(eye.x,eye.z,fx,fz,1.2):0;
     const target=this.reducedMotion||this.seatedAt||this.jumpY>0?{pitch:0,roll:0}
       :walkLean(ax*fx+az*fz,ax*rx+az*rz,speedNow,grade);
     this.leanState=leanStep(this.leanState,target,dt);}
    const moving=speedNow>.05;
    if(moving) this.walkPhase+=dt*(running?13:9)*Math.min(1,speedNow/Math.max(pace,.1));
    // Round 83 footprints: gait-tied left/right stamps on soft or
    // wet ground (never dry concrete), wading splash per stride,
    // dust when running on dry soil. Interiors/seated/jumping skip.
    if(moving&&!this.insideInterior&&!this.seatedAt&&this.jumpY===0){
      const side=this.playerSteps.advance(speedNow*seconds,speedNow,seconds);
      if(side!==0)this.stampFoot(this.playerSteps,eye.x,eye.z,this.yaw,side,speedNow,true);
    } else {
      this.playerSteps.advance(0,0,seconds);
    }
    this.walkerBlend=THREE.MathUtils.damp(this.walkerBlend,moving?1:0,10,dt);
    if(this.walker){
      this.walker.position.set(eye.x,this.walkGround.y+this.jumpY,eye.z);
      this.walker.scale.y=THREE.MathUtils.damp(this.walker.scale.y,this.crouched?0.82:1,10,dt);
      this.walker.rotation.y=this.yaw;
      if (this.walkerBody) this.walkerBody.update(dt, Math.hypot(this.walkVelocity.x, this.walkVelocity.z));
      else animateWalker(this.walker,this.walkPhase,this.walkerBlend,running?1:0);
      if(this.seatedAt&&!this.walkerBody){
        for(const name of ['leg-l','leg-r']){const leg=this.walker.getObjectByName(name);if(leg)leg.rotation.x=-1.45;}
        for(const name of ['shin-l','shin-r']){const shin=this.walker.getObjectByName(name);if(shin)shin.rotation.x=1.45;}
      }
      // Round 76 body pose in water: prone swim with surface bob
      // and stroke roll (root shifted back so the body centres on
      // the player), wading feet on the bed with a forward lean.
      // Rigged bodies keep their gait cycle under the root pose
      // (no swim clip exists — recorded limit); the procedural
      // walker gets an alternating arm stroke + leg flutter.
      this.walker.rotation.order='YXZ';
      if(this.swim.mode!=='dry'){
        const pose=swimBodyPose(this.swim.mode,this.swim.depth,this.swim.bobPhase,speedNow);
        const fx=-Math.sin(this.yaw),fz=-Math.cos(this.yaw);
        this.walker.position.set(eye.x-fx*pose.backShift,pose.rootY,eye.z-fz*pose.backShift);
        this.walker.rotation.x=pose.pitch;
        this.walker.rotation.z=pose.roll;
        if(this.swim.mode==='swim'&&!this.walkerBody){
          const stroke=Math.sin(this.swim.bobPhase*2);
          const armL=this.walker.getObjectByName('arm-l'),armR=this.walker.getObjectByName('arm-r');
          if(armL)armL.rotation.x=stroke*1.9-0.6;
          if(armR)armR.rotation.x=-stroke*1.9-0.6;
          const legL=this.walker.getObjectByName('leg-l'),legR=this.walker.getObjectByName('leg-r');
          if(legL)legL.rotation.x=stroke*0.45;
          if(legR)legR.rotation.x=-stroke*0.45;
        }
      }else{
        // ROUND 117: lean into accel/turn/slope (dry ground only).
        this.walker.rotation.x=this.leanState.pitch;
        this.walker.rotation.z=this.leanState.roll;
      }
      this.walker.visible=this.walkView==='third';
    }
    // Splash particles: pooled, one draw call while alive only.
    this.splashPool.update(seconds);
    if(this.splashPoints){
      this.splashPoints.visible=this.splashPool.alive>0;
      if(this.splashPoints.visible){
        (this.splashPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate=true;
      }
    }
    const snap=this.walkSnap;this.walkSnap=false;
    const sprintWiden=this.reducedMotion?0:sprintFov(this.baseFov,speedNow)-this.baseFov; // ROUND 118
    if(this.walkView==='third'&&this.walker){
      // Third-person follow, the same chase the helicopter's outside view uses.
      // Pitch tilts the camera height so look input still answers here:
      // mouse up lowers the camera (view tilts up), mouse down raises it.
      {const fovT=this.baseFov+sprintWiden;if(Math.abs(this.camera.fov-fovT)>.01){this.camera.fov=THREE.MathUtils.damp(this.camera.fov,fovT,ZOOM_DAMPING,dt);this.camera.updateProjectionMatrix();}}
      this.chase(eye.clone().add(new THREE.Vector3(0,-0.5,0)),this.yaw,4.2,THREE.MathUtils.clamp(2.0-this.pitch*1.4,.5,4.2),dt,snap);
    } else {
      // Lens zoom for close inspection, eased like the dolly.
      {const fovT=this.fovTarget>=this.baseFov-.01?this.fovTarget+sprintWiden:this.fovTarget;if(Math.abs(this.camera.fov-fovT)>.01){this.camera.fov=THREE.MathUtils.damp(this.camera.fov,fovT,ZOOM_DAMPING,dt);this.camera.updateProjectionMatrix();}}
      this.camera.position.copy(eye);
      // Subtle head movement gives walking a sense of motion without rotating the horizon.
      // (stride bob + breathing already ride in eye.y via eyeHeightFor)
      this.controls.target.copy(eye).add(new THREE.Vector3(-Math.sin(this.yaw)*Math.cos(this.pitch),Math.sin(this.pitch),-Math.cos(this.yaw)*Math.cos(this.pitch)));
      this.camera.lookAt(this.controls.target);
      if(this.leanState.roll!==0)this.camera.rotateZ(this.leanState.roll*0.35); // ROUND 117 subtle horizon bank
    }
    // Round 76 camera guard: never dip the chase camera under the
    // surface while swimming (simple handling, no underwater view).
    if(this.swim.mode==='swim'&&this.camera.position.y<0.18)this.camera.position.y=0.18;
    this.syncCarriedMesh(eye);
    this.talkMessageT=Math.max(0,this.talkMessageT-dt);
    const promptText=choosePrompt([
      {id:'loot',text:this.lootPromptText,distance:1,priority:60},
      {id:'interior',text:this.interiorPromptText,distance:1.5,priority:55},
      {id:'vehicle',text:this.vehiclePromptText,distance:2,priority:50},
      {id:'talk',text:this.talkPromptText,distance:2.5,priority:40},
      {id:'mantle',text:this.mantlePromptText,distance:1,priority:35},
    ])?.text??'';
    this.status=this.waitingForWorld?'Loading nearby streets…'
      :this.noticeT>0?this.notice
      :this.talkMessageT>0?this.talkMessage
      :this.swim.mode==='swim'?`Swimming · WASD swim · Shift faster · Space climb out at a low bank · C ${this.walkView==='third'?'first':'third'} person · Esc exit`
      :this.swim.mode==='wade'?'Wading · WASD move · deeper water swims · Esc exit'
      :this.search?`Searching… ${Math.round(this.search.session.progress*100)}% — keep holding E (release cancels)`
      :promptText?promptText
      :`Walking · WASD move · Shift run · Space jump/climb · X crouch · E greet · C ${this.walkView==='third'?'first':'third'} person · Esc exit${this.errandStatus()}`;
  }


  // ---------- OVERHAUL PHASE 4: enterable buildings (§8/§9/§10/§11) ----------

  private nearDoorway(x: number, z: number): boolean {
    if (!this.activeInterior) return false;
    const eb = this.activeInterior.eb;
    const l = toLocal(eb, x, z);
    return Math.abs(l.x - eb.doorX) < 1.1 && l.z > eb.depth / 2 - 1.6 && l.z < eb.depth / 2 + 1.4;
  }

  private nearestEnterable(x: number, z: number, maxDist: number): EnterableBuilding | null {
    let best: EnterableBuilding | null = null;
    let bestD = maxDist;
    for (let cx = Math.floor(x / 40) - 1; cx <= Math.floor(x / 40) + 1; cx++)
      for (let cz = Math.floor(z / 40) - 1; cz <= Math.floor(z / 40) + 1; cz++)
        for (const idx of this.enterableCells.get(`${cx}:${cz}`) ?? []) {
          const eb = this.enterables[idx];
          const d = Math.hypot(eb.door.x - x, eb.door.z - z);
          if (d < bestD) { bestD = d; best = eb; }
        }
    return best;
  }

  /** Per-frame interior upkeep: door assembly near, full interior
   *  only when opened/entered, disposed when the player leaves. */
  private updateInterior(dt: number) {
    if (!this.walkEye) { this.interiorPromptText = ''; return; }
    const px = this.walkEye.x, pz = this.walkEye.z;
    const near = this.nearestEnterable(px, pz, 30);
    // Door assembly for the nearest building (LOD: nothing city-wide).
    if (near && (!this.activeInterior || this.activeInterior.eb.id !== near.id)) {
      if (!this.doorView || this.doorView.eb.id !== near.id) {
        if (this.doorView) { this.doorView.view.dispose(); this.objects.remove(this.doorView.view.group); }
        const view = createDoorAssembly(near, this.interiorStore);
        this.objects.add(view.group);
        this.doorView = { eb: near, view };
      }
    } else if (this.doorView && (!near || (this.activeInterior && this.activeInterior.eb.id === this.doorView.eb.id))) {
      this.doorView.view.dispose(); this.objects.remove(this.doorView.view.group); this.doorView = null;
    }
    // Full interior when its door is open nearby or the player is inside.
    const candidate = this.activeInterior?.eb ?? near;
    if (candidate && !this.activeInterior
      && this.interiorStore.doorState(candidate) === 'open'
      && Math.hypot(candidate.door.x - px, candidate.door.z - pz) < 16) {
      const view = createInteriorGroup(candidate, this.interiorStore);
      this.objects.add(view.group);
      this.activeInterior = { eb: candidate, view, layout: layoutInterior(candidate), greeted: false };
      if (this.doorView?.eb.id === candidate.id) {
        this.doorView.view.dispose(); this.objects.remove(this.doorView.view.group); this.doorView = null;
      }
    }
    const act = this.activeInterior;
    if (act) {
      const l = toLocal(act.eb, px, pz);
      const wasInside = this.insideInterior;
      this.insideInterior = Math.abs(l.x) < act.eb.width / 2 && l.z < act.eb.depth / 2 - 0.15 && l.z > -act.eb.depth / 2;
      if (this.insideInterior) {
        this.interiorGround = interiorGroundY(act.eb, l.x, l.z, this.interiorGround);
        if (!wasInside) {
          this.interiorStore.markVisited(act.eb);
          if (!act.greeted && act.layout.occupants.length) {
            act.greeted = true;
            this.talkMessage = act.layout.occupants[0].line;
            this.talkMessageT = 4.5;
          }
        }
      } else if (l.z > act.eb.depth / 2 + 0.4) {
        this.interiorGround = 0;
        act.greeted = false;
      }
      act.view.update(dt, this.walkTime, l, act.greeted && this.insideInterior, this.worldHour);
      const distDoor = Math.hypot(act.eb.door.x - px, act.eb.door.z - pz);
      if (!this.insideInterior && distDoor > 45) {
        act.view.dispose(); this.objects.remove(act.view.group);
        this.activeInterior = null; this.interiorGround = 0; this.seatedAt = null;
      }
    } else {
      this.insideInterior = false;
      this.interiorGround = 0;
    }
    this.doorView?.view.update(dt, this.walkTime, near ? toLocal(near, px, pz) : null, false, this.worldHour);
    // ROUND 82: scheduled NPCs enter/exit the nearest enterable
    // building through its real door (shared DoorSwing animation)
    // during its open hours — at most one door at a time, never
    // the building the player is inside, never a locked door.
    if (this.npcDoorOpenT > 0) {
      this.npcDoorOpenT -= dt;
      if (this.npcDoorOpenT <= 0 && this.npcDoorEb
        && (!this.activeInterior || this.activeInterior.eb.id !== this.npcDoorEb.id)
        && Math.hypot(this.npcDoorEb.door.x - px, this.npcDoorEb.door.z - pz) > 3.4) {
        this.interiorStore.npcCloseDoor(this.npcDoorEb);
      }
      if (this.npcDoorOpenT <= 0) this.npcDoorEb = null;
    } else if (near && !this.insideInterior
      && (!this.activeInterior || this.activeInterior.eb.id !== near.id)
      && this.interiorStore.doorState(near) === 'closed') {
      this.npcDoorT -= dt;
      if (this.npcDoorT <= 0) {
        this.npcDoorT = 25 + (near.hash % 20);
        const role = near.kind === 'school' ? 'student'
          : near.kind === 'house' ? 'visitor' : 'customer';
        if (this.interiorStore.npcUseDoor(near, role, this.worldHour)) {
          this.npcDoorEb = near;
          this.npcDoorOpenT = 5;
        }
      }
    }
    this.interiorPromptText = this.interiorPrompt();
  }

  private interiorPrompt(): string {
    if (!this.walkEye) return '';
    if (this.seatedAt) return 'E — stand up';
    const px = this.walkEye.x, pz = this.walkEye.z;
    const act = this.activeInterior;
    if (act && this.insideInterior) {
      const l = toLocal(act.eb, px, pz);
      const floor = Math.max(0, Math.min(act.eb.floors - 1, Math.round(this.interiorGround / FLOOR_H)));
      let best: { d: number; text: string } | null = null;
      for (const it of act.layout.items) {
        if (!it.interact || it.floor !== floor) continue;
        const d = Math.hypot(it.x - l.x, it.z - l.z);
        if (d < 2.1 && (!best || d < best.d)) {
          const containerKind = containerForInteriorType(it.type);
          const verb = containerKind
            ? searchPrompt(containerKind, this.containerOwnership(act.eb.kind),
                this.loot.isLooted(`${act.eb.id}:${it.id}`)).replace(/^Hold E — /,'hold E to ')
            : it.interact === 'sit' ? `sit on the ${it.label}`
            : it.interact === 'sleep' ? `rest on the ${it.label}`
            : it.interact === 'buy' ? 'see the price list · J choose goods · Shift+J sell'
            : it.interact === 'tv' ? (this.interiorStore.objectOn(act.eb, it.id) ? 'switch the television off' : 'switch the television on')
            : it.interact === 'fan' ? (this.interiorStore.objectOn(act.eb, it.id) ? 'switch the fan off' : 'switch the fan on')
            : it.interact === 'lamp' ? (this.interiorStore.objectOn(act.eb, it.id) ? 'switch the light off' : 'switch the light on')
            : it.interact === 'tap' ? (this.interiorStore.objectOn(act.eb, it.id) ? 'close the tap' : 'open the tap')
            : `${this.interiorStore.objectOn(act.eb, it.id) ? 'close' : 'open'} the ${it.label}`;
          best = { d, text: `E — ${verb}` };
        }
      }
      if (best) return best.text;
      if (Math.hypot(act.eb.door.x - px, act.eb.door.z - pz) < 2.8) return doorPrompt(act.eb, this.interiorStore, true);
      const occ = act.layout.occupants.find((o) => o.floor === floor && Math.hypot(o.x - l.x, o.z - l.z) < 2.6);
      if (occ) return `E — talk to the ${occ.role}`;
      return '';
    }
    const near = this.nearestEnterable(px, pz, 3.4);
    if (!near) return '';
    if (near.locked && !this.interiorStore.hasKey(near)) {
      const ks = this.interiorStore.keySpot(near);
      if (Math.hypot(ks.x - px, ks.z - pz) < 2.2) return 'E — pick up the brass key by the planter';
    }
    return doorPrompt(near, this.interiorStore, false);
  }

  /** E inside/near a building: door, key, object, occupant. */
  private tryInteriorInteract(): string | null {
    if (!this.walkEye) return null;
    const px = this.walkEye.x, pz = this.walkEye.z;
    if (this.seatedAt) {
      const s = this.seatedAt;
      const out = toWorld(s.eb, s.item.x, s.item.z + 0.85);
      // Stage 5: never stand up into furniture/a wall — try
      // the other sides of the seat first, else stay seated.
      const act = this.activeInterior;
      const spots = [[s.item.x, s.item.z + 0.85], [s.item.x, s.item.z - 0.85],
        [s.item.x + 0.85, s.item.z], [s.item.x - 0.85, s.item.z]] as const;
      const free = act ? spots.find(([lx, lz]) =>
        !interiorCollides(act.eb, act.layout, lx, lz, .32, true, this.interiorGround)) : undefined;
      if (act && !free) return 'No room to stand up here.';
      const dest = free ? toWorld(s.eb, free[0], free[1]) : out;
      this.seatedAt = null;
      this.walkEye.x = dest.x; this.walkEye.z = dest.z;
      return 'You stand up.';
    }
    const act = this.activeInterior;
    if (act && this.insideInterior) {
      const l = toLocal(act.eb, px, pz);
      const floor = Math.max(0, Math.min(act.eb.floors - 1, Math.round(this.interiorGround / FLOOR_H)));
      let best: InteriorItem | null = null;
      let bestD = 2.1;
      for (const it of act.layout.items) {
        if (!it.interact || it.floor !== floor) continue;
        const d = Math.hypot(it.x - l.x, it.z - l.z);
        if (d < bestD) { bestD = d; best = it; }
      }
      if (best) {
        if (best.interact === 'sit' || best.interact === 'sleep') {
          const w = toWorld(act.eb, best.x, best.z);
          this.seatedAt = { eb: act.eb, item: best, x: w.x, z: w.z, yaw: act.eb.yaw + best.yaw };
          this.walkEye.x = w.x; this.walkEye.z = w.z;
          this.yaw = act.eb.yaw + best.yaw + Math.PI;
          this.lookYaw = this.yaw;
          return best.interact === 'sleep' ? 'You lie down and rest a while. E to get up.' : `You sit on the ${best.label}. E to stand.`;
        }
        if (best.interact === 'buy') {
          const venue: VenueKind = act.eb.kind === 'restaurant' ? 'restaurant' : 'shop';
          const place = act.eb.name ?? (venue === 'restaurant' ? 'Restaurant' : 'Shop');
          return venueOpen(venue, this.worldHour)
            ? priceListLine(venue, place, this.interiorStore.wallet)
            : venueHoursLine(venue, place);
        }
        return this.interiorStore.toggleObject(act.eb, best);
      }
      if (Math.hypot(act.eb.door.x - px, act.eb.door.z - pz) < 2.8) {
        const line = this.interiorStore.useDoor(act.eb);
        const lockedNow = this.interiorStore.doorState(act.eb) === 'locked';
        if (lockedNow) act.view.rattleDoor();
        playDoorSound(this.interiorStore.doorState(act.eb) === 'open', lockedNow);
        return line;
      }
      const occ = act.layout.occupants.find((o) => o.floor === floor && Math.hypot(o.x - l.x, o.z - l.z) < 2.6);
      if (occ) return occ.line;
      return null;
    }
    const near = this.nearestEnterable(px, pz, 3.4);
    if (!near) return null;
    if (near.locked && !this.interiorStore.hasKey(near)) {
      const ks = this.interiorStore.keySpot(near);
      if (Math.hypot(ks.x - px, ks.z - pz) < 2.2) return this.interiorStore.pickupKey(near);
    }
    const before = this.interiorStore.doorState(near);
    const line = this.interiorStore.useDoor(near);
    const stillLocked = before === 'locked' && this.interiorStore.doorState(near) === 'locked';
    // Stage 5 locked feedback: panel rattles, stays shut.
    if (stillLocked) (this.activeInterior?.eb.id === near.id
      ? this.activeInterior.view : this.doorView?.eb.id === near.id ? this.doorView.view : null)?.rattleDoor();
    playDoorSound(this.interiorStore.doorState(near) === 'open', stillLocked);
    return line;
  }


  // ---------- OVERHAUL PHASE 3: vehicle entry / driving (§4/§6/§7) ----------

  private nearestVehicle(): EnterableVehicle | null {
    if (!this.walkEye) return null;
    const { x, z } = this.walkEye;
    // The detailed vehicle left parked earlier wins when closest.
    if (this.parkedDrive) {
      const d = Math.hypot(this.parkedDrive.x - x, this.parkedDrive.z - z);
      const traffic = this.findVehicle?.(x, z) ?? null;
      if (!traffic || d <= traffic.distance) {
        return { id: -1, kind: this.parkedDrive.kind, x: this.parkedDrive.x, z: this.parkedDrive.z, yaw: this.parkedDrive.yaw, speed: 0, parked: true, occupied: false, distance: d, locked: this.parkedDrive.title.locked, owned: this.hasKey(this.parkedDrive.title) };
      }
      return traffic;
    }
    return this.findVehicle?.(x, z) ?? null;
  }

  private refreshVehiclePrompt() {
    if (this.mode !== 'walk' || this.entry) { this.vehiclePromptText = ''; return; }
    const nearAircraft = this.nearestParkedAircraft();
    this.vehiclePromptText = nearAircraft
      ? `F — get in the ${AIRCRAFT_SPECS[nearAircraft.kind].label.toLowerCase()}`
      : (this.parkedHeli && this.walkEye && Math.hypot(this.parkedHeli.x-this.walkEye.x,this.parkedHeli.z-this.walkEye.z)<=7
        ? 'F — get in the helicopter' : entryPrompt(this.nearestVehicle()));
  }

  private insideParkedDrive(x: number, z: number, radius: number): boolean {
    const v = this.parkedDrive!;
    const P = DRIVE_PROFILES[v.kind];
    const dx = x - v.x, dz = z - v.z;
    const lx = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
    const lz = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
    return Math.abs(lx) < P.width / 2 + radius && Math.abs(lz) < P.length / 2 + radius;
  }

  /** Stage 5: is a standing point clear of walls/props/traffic?
   *  (Dynamic collision in drive mode tests traffic only, so a
   *  pedestrian beside the vehicle never traps the driver.) */
  private standingClear(x:number,z:number):boolean{
    if(this.worldInside?!this.worldInside(x,z):Math.abs(x)>this.halfX||Math.abs(z)>this.halfZ)return false;
    return !this.blocked(x,z,1.7,.32);
  }

  /** F in walk mode: enter the nearest stopped/parked vehicle. */
  tryEnterVehicle(seat: SeatId = 'driver'): boolean {
    if (this.mode !== 'walk' || this.entry || !this.walkEye) return false;
    if (carryBlocks(this.loot.carried, 'drive')) {
      this.showNotice(carryBlockLine(this.loot.carried!, 'drive')); return false;
    }
    if (this.tryEnterParkedAircraft()) return true;
    if (this.tryEnterParkedHelicopter()) return true;
    const found = this.nearestVehicle();
    if (!found) { this.status = 'No vehicle nearby — walk up to a parked or stopped vehicle'; return false; }
    // Round 78: locked parked vehicle + passenger seat is refused
    // (forcing is a driver-seat theft with alarm, below).
    const foundTitle = found.id === -1 && this.parkedDrive ? this.parkedDrive.title : null;
    const foundHasKey = foundTitle ? this.hasKey(foundTitle) : false;
    if (seat === 'passenger' && found.parked && found.locked && !foundHasKey) {
      this.status = `Locked ${DRIVE_PROFILES[found.kind].label.toLowerCase()} — no way in as a passenger`;
      return false;
    }
    const entry = new VehicleEntry(found);
    const player = { x: this.walkEye.x, z: this.walkEye.z };
    if (!entry.beginEnter(player, seat, (x, z) => this.standingClear(x, z))) {
      this.status = entry.reaction || entry.refusal(player) || 'Cannot get in right now';
      return false;
    }
    // Claim first: the instanced traffic copy fades out while the
    // detailed model takes its place at the same pose.
    if (found.id >= 0) this.claimVehicle?.(found.id);
    // Phase 6: re-entering your parked vehicle restores its exact
    // damage; a fresh claim starts undamaged. Taking an occupied
    // vehicle as driver draws police attention (wanted foundation).
    if (found.id === -1 && this.parkedDrive) {
      this.damageState = this.parkedDrive.damage;
      this.title = this.parkedDrive.title;
      this.vehicleOwned = this.title.ownership !== 'none';
      if (this.title.locked && foundHasKey) {
        setLocked(this.title, false, true);
        this.onVehicleCue?.('lock');
      }
    } else {
      this.damageState = freshDamage();
      this.title = freshTitle(found.kind);
      this.vehicleOwned = false;
      // Round 78 theft rules: own/key = legal, passenger = legal,
      // occupied takeover / unlocked parked theft / forced locked
      // entry raise wanted heat (alarm on forced). Nobody harmed.
      const legality = entryLegality({
        parked: found.parked, occupied: found.occupied,
        locked: !!found.locked, hasKey: false, seat,
      });
      if (legality === 'forced') {
        this.title.alarmT = 12;
        this.alarmCueT = 0;
        addOffense(this.wanted, 'forced-entry');
        this.showNotice('Alarm! You forced the locked vehicle — police have been alerted!');
      } else if (legality === 'takeover') {
        addOffense(this.wanted, 'takeover');
        this.showNotice('You took the vehicle — police have been alerted!');
      } else if (legality === 'unlocked') {
        addOffense(this.wanted, 'theft');
        this.showNotice('You took an unlocked parked vehicle — police have been alerted!', 2.5);
      }
    }
    this.gearbox = freshGearbox();
    this.indicator = 0;
    this.trunkAnim = this.title.trunkOpen ? 1 : 0;
    this.lightBarOn = false;
    if (this.parkedDrive && found.id === -1) this.parkedDrive = null;
    if (found.id === -1 && this.parkedMesh && !this.vehicle) {
      this.vehicle = this.parkedMesh; this.parkedMesh = null;
    }
    if (!this.vehicle || found.id >= 0) {
      if (this.vehicle && found.id >= 0 && this.parkedDrive) {
        // Stage 8: the parked car stays visible in the world while
        // driving another vehicle (it used to vanish on entry).
        this.disposeObject(this.parkedMesh);
        this.parkedMesh = this.vehicle;
      } else if (this.vehicle) {
        this.disposeObject(this.vehicle);
      }
      this.vehicle = createDriveVehicle(found.kind);
      this.objects.add(this.vehicle);
    }
    this.vehicle.position.set(found.x, this.roadSurface(new THREE.Vector3(found.x, 0, found.z)).height, found.z);
    this.vehicle.rotation.set(0, found.yaw, 0);
    applyDamageVisual(this.vehicle, this.damageState);
    this.entry = entry;
    this.vehiclePromptText = '';
    if (entry.occupantOut && entry.occupantAt) {
      // The yielding driver remains present at the kerb. Stage 8:
      // dispose the previous figure — takeovers accumulated walkers.
      this.disposeObject(this.occupantFigure);
      this.occupantFigure = createWalker();
      this.occupantFigure.position.set(entry.occupantAt.x, this.roadSurface(new THREE.Vector3(entry.occupantAt.x,0,entry.occupantAt.z)).height, entry.occupantAt.z);
      this.occupantFigure.rotation.y = found.yaw + Math.PI / 2;
      this.objects.add(this.occupantFigure);
    }
    this.status = entry.reaction || `Getting in the ${DRIVE_PROFILES[found.kind].label.toLowerCase()}…`;
    return true;
  }

  /** Round 78: B cycles the selector P-R-N-D-M (interlocks in
   *  vehicleSystems refuse P/R at speed). */
  cycleSelector(): boolean {
    if (this.mode !== 'drive' || !this.entry || !this.car) return false;
    const order: Selector[] = ['P', 'R', 'N', 'D', 'M'];
    const next = order[(order.indexOf(this.gearbox.selector) + 1) % order.length];
    const ok = setSelector(this.gearbox, next, this.car.speed, this.entry.engineOn);
    this.status = ok
      ? `Gear ${gearLabel(this.gearbox)}${next === 'M' ? ' — [ ] shift' : ''}`
      : `Cannot select ${next} now — stop first${this.entry.engineOn ? '' : ' and start the engine (G)'}`;
    return ok;
  }

  /** Round 78: K locks/unlocks your vehicle with its key —
   *  seated, or standing beside the parked vehicle. */
  tryToggleLock(): boolean {
    const seated = this.mode === 'drive' && !!this.entry;
    const parked = !seated && this.mode === 'walk' && this.parkedDrive && this.walkEye
      && Math.hypot(this.parkedDrive.x - this.walkEye.x, this.parkedDrive.z - this.walkEye.z) < 9
      ? this.parkedDrive : null;
    const title = seated ? this.title : parked?.title;
    if (!title) { this.showNotice('No vehicle of yours here to lock. Buy or rent one at a workshop (O).'); return false; }
    if (!this.hasKey(title)) { this.showNotice('You do not have this vehicle\'s key.'); return false; }
    setLocked(title, !title.locked, true);
    this.onVehicleCue?.('lock');
    this.showNotice(title.locked
      ? `${DRIVE_PROFILES[title.kind].label} locked.`
      : `${DRIVE_PROFILES[title.kind].label} unlocked.`);
    return true;
  }

  /** Round 78: U opens/closes the trunk / tailgate / luggage
   *  door (capacity model now, contents in R79). */
  tryToggleTrunk(): boolean {
    const seated = this.mode === 'drive' && !!this.entry && !!this.car;
    if (seated && Math.abs(this.car!.speed) > 0.5) {
      this.showNotice('Stop before opening the trunk.'); return false;
    }
    const parked = !seated && this.mode === 'walk' && this.parkedDrive && this.walkEye
      && Math.hypot(this.parkedDrive.x - this.walkEye.x, this.parkedDrive.z - this.walkEye.z) < 9
      ? this.parkedDrive : null;
    const title = seated ? this.title : parked?.title;
    if (!title) { this.showNotice('Walk up to your parked vehicle to open its trunk.'); return false; }
    if (!setTrunkOpen(title, !title.trunkOpen, this.hasKey(title))) {
      this.showNotice('Trunk is locked — unlock the vehicle first (K).'); return false;
    }
    const cap = trunkCapacity(title.kind);
    const contents = this.loot.trunk.map((i) => `${i.label}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ');
    this.showNotice(title.trunkOpen
      ? `Trunk open — ${cap.litres} L / ${cap.kg} kg (${itemsWeightKg(this.loot.trunk).toFixed(1)} kg used)${contents ? `: ${contents}` : ': empty'}. Shift+P stores, P takes.`
      : 'Trunk closed.');
    return true;
  }

  private static OFFER_KINDS: DriveKind[] =
    ['car', 'suv', 'pickup', 'moto', 'tempu', 'bus', 'truck', 'emergency'];

  /** Round 78: O cycles the workshop catalogue (real workshop/
   *  garage POI from the data; no business invented). Enter
   *  rents the shown kind for 24 h, Shift+Enter buys it. */
  cycleOffer(): boolean {
    if (this.mode !== 'walk' || !this.walkEye) return false;
    const workshop = this.findPlace?.('workshop', this.walkEye.x, this.walkEye.z) ?? null;
    if (!workshop || Math.hypot(workshop.x - this.walkEye.x, workshop.z - this.walkEye.z) > 70) {
      this.offerShown = false; // R110: no live offer to rent
      this.showNotice(workshop
        ? `Vehicle hire is at ${workshop.name} — walk there first.`
        : 'No workshop or garage nearby to hire a vehicle from.');
      return false;
    }
    const kind = Explore.OFFER_KINDS[this.offerIndex % Explore.OFFER_KINDS.length];
    this.offerIndex++;
    this.offerShown = true; // R110: Rent button appears
    const pt = POWERTRAINS[kind];
    const label = DRIVE_PROFILES[kind].label;
    this.showNotice(
      `${workshop.name}: ${label} — rent Rs ${pt.rentPerDay.toLocaleString('en-IN')}/day (Enter)` +
      (pt.buyPrice ? ` · buy Rs ${pt.buyPrice.toLocaleString('en-IN')} (Shift+Enter)` : ' · rent-only') +
      ` · wallet Rs ${this.interiorStore.wallet.toLocaleString('en-IN')} · O next vehicle`, 8);
    return true;
  }

  confirmOffer(mode: 'buy' | 'rent'): boolean {
    if (this.mode !== 'walk' || !this.walkEye) return false;
    const kind = Explore.OFFER_KINDS[(this.offerIndex - 1 + Explore.OFFER_KINDS.length) % Explore.OFFER_KINDS.length];
    const ok = this.acquireAtWorkshop(kind, mode);
    // R110: a completed hire retires the offer (Rent hides). A
    // refused one (no funds/space, already have a vehicle) keeps
    // it, so fixing the problem and tapping Rent again retries
    // the same vehicle instead of cycling to the next kind.
    if (ok) this.offerShown = false;
    return ok;
  }

  /** Legally buy/rent at the nearest real workshop/garage POI.
   *  The vehicle is parked beside the player, key in inventory,
   *  title persisted in the save. One player vehicle at a time:
   *  an owned/rented vehicle must be the one you keep. */
  acquireAtWorkshop(kind: DriveKind, mode: 'buy' | 'rent'): boolean {
    if (this.mode !== 'walk' || !this.walkEye) return false;
    if (this.parkedDrive && this.parkedDrive.title.ownership !== 'none') {
      this.showNotice(`You already have your ${DRIVE_PROFILES[this.parkedDrive.kind].label.toLowerCase()} — one vehicle at a time.`);
      return false;
    }
    const workshop = this.findPlace?.('workshop', this.walkEye.x, this.walkEye.z) ?? null;
    if (!workshop || Math.hypot(workshop.x - this.walkEye.x, workshop.z - this.walkEye.z) > 70) {
      this.showNotice(workshop
        ? `Vehicle hire is at ${workshop.name} — walk there first.`
        : 'No workshop or garage nearby to hire a vehicle from.');
      return false;
    }
    const result = acquireVehicle(kind, mode, this.interiorStore.wallet, workshop.name, Date.now());
    if (!result.ok || !result.title) { this.showNotice(result.line, 7); return false; }
    // Park it on clear ground beside the player.
    const P = DRIVE_PROFILES[kind];
    let spot: { x: number; z: number } | null = null;
    for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4], [6, 3], [-6, -3]]) {
      const x = this.walkEye.x + dx, z = this.walkEye.z + dz;
      if (this.standingClear(x, z) && !this.blocked(x, z, 1.7, Math.min(1.6, P.width * 0.55))) {
        spot = { x, z }; break;
      }
    }
    if (!spot) { this.showNotice('No clear space here to park the vehicle — move to open ground.'); return false; }
    this.interiorStore.wallet -= result.cost;
    this.inventory.add({
      id: result.title.keyId!, kind: 'key',
      label: `${P.label} key`, qty: 1, weight: 0.05,
    });
    this.title = result.title;
    this.vehicleOwned = true;
    this.damageState = freshDamage();
    this.parkedDrive = {
      kind, x: spot.x, z: spot.z, yaw: this.yaw,
      damage: this.damageState, owned: true, title: result.title,
    };
    this.disposeObject(this.parkedMesh); this.parkedMesh = null;
    this.disposeObject(this.vehicle);
    this.vehicle = createDriveVehicle(kind);
    this.vehicle.position.set(spot.x,
      this.roadSurface(new THREE.Vector3(spot.x, 0, spot.z)).height, spot.z);
    this.vehicle.rotation.set(0, this.yaw, 0);
    this.objects.add(this.vehicle);
    this.showNotice(`${result.line} Wallet: Rs ${this.interiorStore.wallet.toLocaleString('en-IN')}.`, 8);
    return true;
  }

  /** F in drive mode: stop, engine off, step out at the door. */
  tryExitVehicle(): boolean {
    if (this.mode !== 'drive' || !this.entry || !this.car) return false;
    this.syncEntryVehicle();
    setSelector(this.gearbox, 'P', this.car.speed, this.entry.engineOn);
    if (!this.entry.beginExit((x, z) => this.standingClear(x, z))) {
      this.status = this.entry.exitRefusal || 'Stop the vehicle before getting out';
      return false;
    }
    this.status = 'Getting out…';
    this.onVehicleCue?.('door'); // R98 door thunk (was a dead cue kind)
    return true;
  }

  private syncEntryVehicle() {
    if (!this.entry || !this.car) return;
    this.entry.vehicle.x = this.car.position.x;
    this.entry.vehicle.z = this.car.position.z;
    this.entry.vehicle.yaw = this.car.yaw;
    this.entry.vehicle.speed = this.car.speed;
  }

  private updateEntryTransition(dt: number) {
    const entry = this.entry!;
    const done = entry.update(dt);
    const eyeY = entry.seatEyeY(EYE_HEIGHT);
    if (this.walker) {
      this.walker.position.set(entry.playerAt.x, Math.max(0, eyeY - EYE_HEIGHT), entry.playerAt.z);
      this.walker.rotation.y = entry.vehicle.yaw;
      this.walker.visible = true;
    }
    if (this.vehicle) {
      updateDriveVehicle(this.vehicle, {
        steering: 0, speed: 0, brake: false, reverse: false, indicator: 0,
        engineOn: entry.engineOn, night: this.nightFactor,
        trunkOpen: this.trunkAnim,
        doorOpen: entry.seat === 'driver' ? entry.doorOpen : 0,
        passengerDoorOpen: entry.seat === 'passenger' ? entry.doorOpen : 0,
        time: this.driveTime += dt,
      }, dt);
    }
    // Watch the transition from a step back, then settle into the seat.
    const v = entry.vehicle;
    const back = new THREE.Vector3(entry.playerAt.x - Math.sin(v.yaw) * -3.2, eyeY + 1.1, entry.playerAt.z - Math.cos(v.yaw) * -3.2);
    this.camera.position.lerp(back, 1 - Math.exp(-6 * dt));
    this.camera.lookAt(entry.playerAt.x, eyeY - 0.2, entry.playerAt.z);
    if (done && entry.seated) {
      // Seated: hand over to drive mode with per-kind physics.
      this.mode = 'drive';
      this.car = CarPhysics.forKind(v.kind);
      this.car.position.set(v.x, this.vehicle?.position.y ?? 0, v.z);
      this.car.yaw = v.yaw;
      this.lookYaw = 0; this.lookPitch = 0; this.yaw = 0; this.pitch = 0;
      this.driveView = this.driveViewPref;
      this.onVehicleCue?.('door'); // R98 door shut on seating
      if (this.walker) this.walker.visible = false;
      this.status = `${DRIVE_PROFILES[v.kind].label} · G start engine · C camera · V switch seat · F get out`;
    }
  }

  /** ROUND 102 ground-vehicle camera feel: speed FOV widening +
   *  deterministic road/engine/damage shake (bounded, gentle). */
  private applyGroundFeelCamera(speed: number, accel: number, shake01: number, fovSpeed: number, dt: number, baseFov = 62) {
    const fov = fovForSpeed(baseFov,this.reducedMotion?0: speed, fovSpeed, accel);
    if (Math.abs(this.camera.fov - fov) > .01) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, fov, 3.2, Math.max(dt, .001));
      this.camera.updateProjectionMatrix();
    }
    const sh = this.shakeOff(this.feelTime += dt,
      shakeAmplitude({ road: shake01, wind: Math.min(1, Math.abs(speed) / 40) * .35 }));
    this.camera.position.x += sh.x; this.camera.position.y += sh.y;
  }

  /** First-person cockpit camera at a seat eye point, with free
   *  look around the interior (drag / arrow keys), like the
   *  reference cockpit view. */
  private cockpitCamera(vehiclePos: THREE.Vector3, vehicleYaw: number, seat: [number, number, number], dt: number) {
    const k = (...codes: string[]) => codes.some(c => this.keys.has(c)) ? 1 : 0;
    this.lookYaw = THREE.MathUtils.clamp(this.lookYaw + (k('ArrowLeft') - k('ArrowRight')) * dt * 1.3, -2.4, 2.4);
    this.lookPitch = clampPitch(this.lookPitch + (k('ArrowUp') - k('ArrowDown')) * dt * .8);
    this.yaw = dampAngle(this.yaw, this.lookYaw, LOOK_DAMPING, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.lookPitch, LOOK_DAMPING, dt);
    const eye = new THREE.Vector3(seat[0], seat[1], seat[2])
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), vehicleYaw)
      .add(vehiclePos);
    this.camera.position.copy(eye);
    const heading = vehicleYaw + this.yaw;
    this.controls.target.copy(eye).add(new THREE.Vector3(
      -Math.sin(heading) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(heading) * Math.cos(this.pitch)));
    this.camera.lookAt(this.controls.target);
    if (Math.abs(this.camera.fov - 68) > .01) { this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 68, ZOOM_DAMPING, dt); this.camera.updateProjectionMatrix(); }
  }

  private updateDrive(dt: number) {
    const entry = this.entry, car = this.car, vehicle = this.vehicle;
    if (!entry || !car || !vehicle) { this.mode = 'walk'; return; }
    this.driveTime += dt;
    if (entry.transitioning) {
      // Exit transition: door opens, player steps to the kerb,
      // vehicle stays parked in the world, re-enterable.
      const done = entry.update(dt);
      const eyeY = entry.seatEyeY(EYE_HEIGHT);
      if (this.walker) {
        this.walker.position.set(entry.playerAt.x, Math.max(0, eyeY - EYE_HEIGHT), entry.playerAt.z);
        this.walker.visible = true;
      }
      updateDriveVehicle(vehicle, {
        steering: car.steering, speed: 0, brake: false, reverse: false, indicator: 0,
        engineOn: false,
        doorOpen: entry.seat === 'driver' ? entry.doorOpen : 0,
        passengerDoorOpen: entry.seat === 'passenger' ? entry.doorOpen : 0,
        time: this.driveTime,
      }, dt);
      this.camera.position.set(entry.playerAt.x, eyeY, entry.playerAt.z);
      this.camera.lookAt(car.position.x, 1, car.position.z);
      if (done && entry.phase === 'onFoot') {
        this.parkedDrive = { kind: entry.vehicle.kind, x: car.position.x, z: car.position.z, yaw: car.yaw, damage: this.damageState, owned: this.vehicleOwned, title: this.title };
        // Stage 8: the previously parked mesh is retired now that a
        // new vehicle is parked (bounded at two vehicle meshes).
        this.disposeObject(this.parkedMesh); this.parkedMesh = null;
        this.mode = 'walk';
        this.walkEye = new THREE.Vector3(entry.playerAt.x, EYE_HEIGHT, entry.playerAt.z);
        this.yaw = Math.atan2(-(car.position.x - entry.playerAt.x), -(car.position.z - entry.playerAt.z));
        this.lookYaw = this.yaw; this.lookPitch = -0.06; this.pitch = -0.06;
        this.walkView = 'first'; this.walkSnap = true;
        this.entry = null; this.car = null;
        this.status = this.hasKey() ? 'On foot · F to get back in · K lock · U trunk' : 'On foot · F to get back in';
      }
      return;
    }
    const k = (...codes: string[]) => codes.some(c => this.keys.has(c)) ? 1 : 0;
    const driving = entry.seat === 'driver' && entry.engineOn && performanceFactors(this.damageState).canDrive;
    const perf = performanceFactors(this.damageState);
    const demand = driving ? k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') : 0;
    // Round 78 selector: W/S from P/N auto-engages D/R (legacy
    // flow kept); B cycles P-R-N-D-M with real interlocks. In
    // P/N the engine free-revs and only braking input acts; in
    // R, W brakes and S reverses; D/M drive normally.
    if (driving && (this.gearbox.selector === 'P' || this.gearbox.selector === 'N')) {
      if (demand > 0) setSelector(this.gearbox, 'D', car.speed, true);
      else if (demand < 0 && Math.abs(car.speed) < 0.8) setSelector(this.gearbox, 'R', car.speed, true);
    }
    let throttle = demand;
    if (this.gearbox.selector === 'P' || this.gearbox.selector === 'N') {
      throttle = demand < 0 && car.speed > 0.1 ? demand : 0;
    } else if (this.gearbox.selector === 'R') {
      throttle = demand > 0 && car.speed >= -0.1 ? 0 : demand;
    }
    // Phase 6: engine damage cuts power and top speed; uneven
    // tyre damage pulls the steering.
    if (throttle > 0) throttle *= perf.accelMul;
    if (throttle > 0 && Math.abs(car.speed) > DRIVE_PROFILES[entry.vehicle.kind].topSpeed * perf.topMul) throttle = 0;
    // Gearbox/RPM from road speed + demand; shift cue on change.
    updateGearbox(this.gearbox, entry.vehicle.kind, dt, car.speed, demand, entry.engineOn);
    if (this.gearbox.shifted) { this.onVehicleCue?.('gear-shift'); this.lastShiftDir = this.gearbox.shifted; }
    if (throttle > 0) throttle *= shiftJerkMul(entry.vehicle.kind, this.gearbox.sinceShift, this.lastShiftDir); // R102 shift jerk
    car.damage01 = Math.min(1, Math.max(0, (100 - this.damageState.health) / 100)); // R102 damage pull/vibration
    // Indicator auto-cancel after the turn completes.
    this.indicatorAge += dt;
    if (this.indicator !== 0 && this.indicator !== 'hazard'
      && this.indicatorAge > 2.5 && Math.abs(car.steering) < 0.03 && Math.abs(car.speed) > 2) {
      this.indicator = 0;
    }
    if (blinkAt(this.indicator, this.driveTime, this.driveTime - dt).clicked) {
      this.onVehicleCue?.('indicator-click');
    }
    // Forced-entry alarm repeats while it runs.
    if (this.title.alarmT > 0) {
      this.title.alarmT = Math.max(0, this.title.alarmT - dt);
      this.alarmCueT -= dt;
      if (this.alarmCueT <= 0) { this.onVehicleCue?.('alarm'); this.alarmCueT = 1.35; }
    }
    this.trunkAnim = THREE.MathUtils.damp(this.trunkAnim, this.title.trunkOpen ? 1 : 0, 7, dt);
    const steer = (entry.seat === 'driver' ? k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') : 0)
      + (Math.abs(car.speed) > 2 ? perf.steerPull * 0.35 : 0);
    const surface = this.roadSurface(car.position);
    const preVel = car.velocity.clone();
    const preSpeed = car.speed;
    car.update(dt, { throttle, steer, handbrake: !!k('Space') }, surface.surface, (x, z) => {
      if (this.worldInside ? !this.worldInside(x, z) : Math.abs(x) > this.halfX - 2 || Math.abs(z) > this.halfZ - 2) return true;
      if (this.worldReady && !this.worldReady(x, z)) { this.waitingForWorld = true; return true; }
      const y = car.position.y + 1;
      const r = Math.min(1.6, DRIVE_PROFILES[entry.vehicle.kind].width * 0.55);
      return this.blocked(x, z, y, r) || this.blocked(x + r, z, y) || this.blocked(x - r, z, y) || this.blocked(x, z + r, y) || this.blocked(x, z - r, y);
    }, this.weatherWet, this.gradeAlong(car.position, car.yaw));
    car.position.y = THREE.MathUtils.damp(car.position.y, this.roadSurface(car.position).height + .02, 12, dt);
    this.handleCollisionEdge(car, preVel, preSpeed, entry.vehicle.kind);
    this.syncEntryVehicle();
    // Round 78 suspension: visible wheel travel + body heave/
    // pitch/roll from accel/brake/cornering, per kind.
    const P0 = DRIVE_PROFILES[entry.vehicle.kind];
    const lateralG = car.speed * car.speed * Math.tan(car.steering) / P0.wheelbase / 9.81;
    const susp = suspensionFor(entry.vehicle.kind, car.accel, lateralG);
    const brk128 = playerBreakerFeel(breakerSpots, car.position.x, car.position.z, car.yaw, car.speed, entry.vehicle.kind, P0.wheelbase);
    vehicle.position.copy(car.position);
    vehicle.position.y += susp.heave + car.bumpM + brk128.liftM; // R102 suspension bounce + R128 breaker lift
    vehicle.rotation.set(car.pitch + susp.pitch + brk128.pitchRad, car.yaw, car.roll + susp.roll, 'YXZ');
    updateDriveVehicle(vehicle, {
      steering: car.steering, speed: car.speed,
      brake: throttle < 0 && car.speed > .1 || !!k('Space'),
      reverse: car.speed < -.1,
      indicator: this.indicator,
      engineOn: entry.engineOn, doorOpen: 0, passengerDoorOpen: 0,
      time: this.driveTime, night: this.nightFactor,
      rpm01: rpm01(this.gearbox, entry.vehicle.kind),
      selector: this.gearbox.selector,
      trunkOpen: this.trunkAnim,
      suspension: susp.corners, rain: this.weatherRain,
      lightBar: this.lightBarOn && entry.vehicle.kind === 'emergency' ? this.driveTime : -1,
    }, dt);
    // Round 78 exhaust: pooled puffs scaled by throttle/RPM,
    // cold-start vapour, diesel smoke under load.
    const emission = exhaustEmission(entry.vehicle.kind, this.gearbox, demand, entry.engineOn);
    if (emission.rate > 0) {
      const [ex, ey, ez] = POWERTRAINS[entry.vehicle.kind].exhaustAt;
      const cos = Math.cos(car.yaw), sin = Math.sin(car.yaw);
      this.fx.emitExhaust(
        car.position.x + ex * cos + ez * sin,
        car.position.y + ey,
        car.position.z - ex * sin + ez * cos,
        car.velocity.x + sin * emission.exitSpeed, 0.25,
        car.velocity.z + cos * emission.exitSpeed,
        emission.rate, emission.darkness, emission.opacity, dt);
    }
    // Round 83 tire marks / dust / mud / puddle spray / body mud.
    this.noteVehicleEnv(entry.vehicle.kind, car.position.x, car.position.z, car.yaw,
      car.speed, car.steering, throttle < 0 && car.speed > .1, !!k('Space'), car.accel, dt,
      { throttle: Math.max(0, throttle), spin: car.wheelspin01, drift: car.drift01, slip: car.slip }); // ROUND 109
    const P = DRIVE_PROFILES[entry.vehicle.kind];
    if (this.driveView === 'cockpit') {
      this.cockpitCamera(car.position, car.yaw, P.seats[entry.seat], dt);
      // Hide the built-in rider head/body from inside tempu/moto.
      const rider = vehicle.getObjectByName('rider');
      if (rider) rider.visible = false;
    } else {
      const rider = vehicle.getObjectByName('rider');
      if (rider) rider.visible = true;
      this.chase(car.position, car.yaw, Math.max(6, P.length * 1.5), Math.max(2.6, P.height + 1.2), dt);
    }
    this.applyGroundFeelCamera(car.speed, car.accel, Math.min(1, car.shake01 + brk128.shake), feelFor(entry.vehicle.kind).fovSpeed, dt, this.driveView === 'cockpit' ? 68 : 62);
    const label = P.label;
    // CAR FIX: the speed panel stays up while a notice (police, impact…)
    // takes over the status line — it used to vanish until the notice ended.
    this.driveHud = { kind: label, speedKmh: Math.round(Math.abs(car.speed) * 3.6), gear: entry.seat === 'passenger' || !entry.engineOn ? null : gearLabel(this.gearbox), reverse: car.speed < -0.1, note: this.driveHud?.note ?? '' };
    if (this.noticeT > 0) { this.status = this.notice; if (this.waitingForWorld) this.status += ' · Loading nearby streets…'; return; }
    const dmg = this.damageState.health < 97 || this.damageState.fire > 0
      ? ` · ${damageLabel(this.damageState)}${Math.abs(car.speed) < 0.5 && repairCost(this.damageState) > 0 ? ` · R repair Rs ${repairCost(this.damageState)}` : ''}`
      : '';
    const want = wantedLevel(this.wanted) > 0 ? ` · Police ${'★'.repeat(wantedLevel(this.wanted))}` : '';
    const err = this.errandStatus();
    this.driveHud = { kind: label, speedKmh: Math.round(Math.abs(car.speed) * 3.6), gear: entry.seat === 'passenger' || !entry.engineOn ? null : gearLabel(this.gearbox), reverse: car.speed < -0.1, note: entry.seat === 'passenger' ? 'Passenger seat' : !entry.engineOn ? 'Engine off · G to start' : surface.onRoad ? '' : 'Off-road' };
    this.status = (entry.seat === 'passenger'
      ? `${label} passenger seat · V switch to driver seat · C camera · F get out`
      : !entry.engineOn
        ? `${label} · G start engine · C camera · V switch seat · F get out`
        : `${label} · ${Math.round(Math.abs(car.speed) * 3.6)} km/h · ${gearLabel(this.gearbox)}${surface.onRoad ? ` · ${surface.surface}` : ' · Off-road'}${car.collided ? ' · Barrier: brake or reverse' : ''}${this.title.locked ? ' · Locked' : ''}${Math.abs(car.speed) < 0.5 ? ' · B gear · Q/E indicators · Y hazard · U trunk · K lock' : ''} · C camera · F get out`) + dmg + want + err;
    if (this.waitingForWorld) this.status += ' · Loading nearby streets…';
  }

  /** Player Exit disembarks locally; stop() remains the internal teardown API. */
  exit() {
    if((!this.helicopter&&!this.ride&&!this.aircraft)||!this.latestWorld){this.stop();return;}
    const transport=this.helicopter??this.aircraft??this.ride!;
    const origin=transport.position.clone(),yaw=transport.yaw;
    let ground:THREE.Vector3|null=null;
    for(const radius of this.ride?[1.2,2,3,6,10,16,24,40]:[0,3,6,10,16,24,40]){
      for(let i=0;i<(radius===0?1:16);i++){
        const angle=-yaw+i*Math.PI/8,x=origin.x+Math.cos(angle)*radius,z=origin.z+Math.sin(angle)*radius;
        if(this.worldInside&&!this.worldInside(x,z)||this.worldReady&&!this.worldReady(x,z))continue;
        if(this.blocked(x,z,1.7,.34))continue;
        ground=new THREE.Vector3(x,EYE_HEIGHT,z);break;
      }
      if(ground)break;
    }
    if(!ground){this.status='No clear ground nearby · move away from buildings before exiting';return;}
    if (this.aircraft) {
      // Round 77: leaving mid-flight parks the aircraft on the
      // ground below (player wakes unhurt); it stays enterable.
      this.parkedAircraft[this.aircraft.kind] = {
        x: origin.x, z: origin.z, yaw,
        damage: this.aircraft.crashed ? 1 : this.aircraft.damage,
      };
      this.aircraft = null;
    }
    this.start('walk',this.latestWorld,this.latestPaths,{position:ground,yaw});
  }

  /** Build the body for the current player model; null while its
   * GLB is still downloading (the procedural walker covers the gap).
   * OVERHAUL PHASE 2: cast models wear the matching Nepali archetype
   * dressing. */
  private buildPlayerBody(): CharacterBody | null {
    if (!charactersReady()) return null;
    const byModel: Partial<Record<CharacterModel, NepaliArchetypeId>> = {
      hoodie: 'hoodieYouth', casual: 'studentBoy', businessman: 'shopkeeper',
      farmer: 'elderTopi', worker: 'worker', adventurer: 'worker',
      'woman-casual': 'kurtaWoman', 'woman-dress': 'kurtaWoman', anne: 'kurtaWoman',
    };
    const arch = ARCHETYPE_BY_ID.get(this.playerArchetype ?? byModel[this.playerModel] ?? 'hoodieYouth');
    // R86: fixed seed — the player's own variation is stable.
    return createCharacterBody(this.playerModel, PLAYER_HEIGHT, this.playerTint, arch, 7);
  }

  refreshWalkerModel() {
    if (this.mode !== 'walk' || this.walkerBody || !this.walker) return;
    if (!charactersReady()) return;
    this.replaceWalkerBody();
  }

  /** Swap the visible walker for a fresh body built from
   * the current player customisation, keeping position,
   * facing and visibility. No-op outside walk mode. */
  private replaceWalkerBody() {
    if (this.mode !== 'walk' || !this.walker) return;
    const body = this.buildPlayerBody();
    if (!body) return;
    const previous = this.walker;
    const position = previous.position.clone();
    const rotation = previous.rotation.clone();
    const visible = previous.visible;
    if (this.walkerBody) { this.walkerBody.dispose(); this.walkerBody = null; }
    else previous.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material.dispose());
    });
    this.objects.remove(previous);
    this.walkerBody = body;
    this.walker = body.root;
    this.walker.position.copy(position);
    this.walker.rotation.copy(rotation);
    this.walker.visible = visible;
    this.objects.add(this.walker);
  }

  /** Settings panel: switch the player's character live. */
  setPlayerCharacter(model: PlayerCharacter) {
    this.playerModel = model;
    if (this.walkerBody) this.replaceWalkerBody();
  }

  /** Round 80 character creation: wear a Nepali cast archetype
   *  (nearest rigged model + archetype dressing), live. */
  setPlayerArchetype(archetype: NepaliArchetypeId, model: CharacterModel) {
    this.playerArchetype = archetype;
    this.playerModel = model;
    if (this.walkerBody) this.replaceWalkerBody();
  }

  /** Round 80 recovery respawn: on foot at a real place (hospital
   *  / police station POI supplied by main.ts), transports parked
   *  where they were. Nobody is harmed; the player wakes unhurt. */
  respawnAt(x: number, z: number, notice: string) {
    const at = this.position;
    if (this.helicopter) {
      this.parkedHeli = { x: this.helicopter.position.x, z: this.helicopter.position.z, yaw: this.helicopter.yaw, damage: this.helicopter.crashed ? 1 : this.helicopter.damage };
      this.helicopter = null;
    }
    if (this.aircraft) {
      this.parkedAircraft[this.aircraft.kind] = { x: this.aircraft.position.x, z: this.aircraft.position.z, yaw: this.aircraft.yaw, damage: this.aircraft.crashed ? 1 : this.aircraft.damage };
      this.aircraft = null;
    }
    if ((this.mode === 'drive' || this.mode === 'race') && this.car) {
      const kind = this.entry?.vehicle.kind ?? 'car';
      this.parkedDrive = { kind, x: this.car.position.x, z: this.car.position.z, yaw: this.car.yaw, damage: this.damageState, owned: this.vehicleOwned, title: this.title };
      this.entry = null; this.car = null;
    }
    this.ride = null;
    this.disposeObject(this.cockpit); this.cockpit = null;
    this.disposeObject(this.occupantFigure); this.occupantFigure = null;
    this.mode = 'walk';
    this.walkEye = new THREE.Vector3(x, EYE_HEIGHT, z);
    this.camera.position.copy(this.walkEye);
    if (at) this.yaw = Math.atan2(-(at.x - x), -(at.z - z));
    this.lookYaw = this.yaw; this.lookPitch = -0.06; this.pitch = -0.06;
    this.walkView = 'first'; this.walkSnap = true;
    this.keys.clear();
    if (!this.walker) {
      { const body = this.buildPlayerBody(); if (body) { this.walkerBody = body; this.walker = body.root; } else this.walker = createWalker(); }
      this.objects.add(this.walker);
    }
    if (this.walker) this.walker.visible = false;
    this.showNotice(notice, 8);
  }

  /** Settings panel: dye one clothing part live, or clear
   * it back to the outfit's original colour with null. */
  setPlayerTint(part: ClothingPart, colour: string | null) {
    this.playerTint[part] = colour;
    this.walkerBody?.setTint(part, colour);
  }


  // ---------- OVERHAUL PHASE 6: damage / wanted / inventory / persistence ----------

  private showNotice(line: string, seconds = 4.5) {
    this.notice = line;
    this.noticeT = seconds;
    this.status = line;
  }

  /** Collision rising edge while driving: speed/mass/zone-based
   *  damage (§12), debris, traffic scuffing, wanted heat. */
  private handleCollisionEdge(car: CarPhysics, preVel: THREE.Vector3, preSpeed: number, kind: DriveKind) {
    const hit = car.collided && !this.prevCollided;
    this.prevCollided = car.collided;
    if (!hit) return;
    const closing = preVel.length();
    if (closing < 1.2) return;
    const lx = preVel.x * Math.cos(car.yaw) - preVel.z * Math.sin(car.yaw);
    const lz = preVel.x * Math.sin(car.yaw) + preVel.z * Math.cos(car.yaw);
    const hitVehicle = this.scuffTraffic?.(car.position.x, car.position.z, Math.min(1, closing / 14)) ?? false;
    const ownMass = DRIVE_PROFILES[kind].mass;
    const result = applyImpact(this.damageState, {
      closingSpeed: closing,
      massRatio: hitVehicle ? 1 : 4,
      localX: lx, localZ: lz,
    });
    void ownMass; void preSpeed;
    this.onCollisionSound?.(Math.min(1, closing / 12));
    if (result.severity === 'none') return;
    const fwd = { x: -Math.sin(car.yaw), z: -Math.cos(car.yaw) };
    const px = car.position.x + fwd.x * (result.zone === 'rear' ? -2 : 2);
    const pz = car.position.z + fwd.z * (result.zone === 'rear' ? -2 : 2);
    this.fx.burst(px, 0.7, pz, Math.min(1, closing / 12));
    if (this.vehicle) applyDamageVisual(this.vehicle, this.damageState);
    if ((result.severity === 'dent' || result.severity === 'heavy' || result.severity === 'severe')
      && this.offenseCooldown <= 0 && this.mode === 'drive') {
      addOffense(this.wanted, 'collision');
      this.offenseCooldown = 8;
    }
    if (result.caughtFire) {
      this.showNotice('The vehicle is on fire — get out, quickly!');
      this.onDanger?.(car.position.x, car.position.z);
    } else if (result.broke.length) {
      this.showNotice(`Impact! Broken: ${result.broke.join(', ')}. ${damageLabel(this.damageState)}.`);
    } else if (result.severity === 'heavy' || result.severity === 'severe') {
      this.showNotice(`Heavy impact — ${damageLabel(this.damageState)}.`);
    }
  }


  // ---------- ROUND 83: environment interactions ----------

  /** Ground kind under a point (data surface + wetness + water). */
  private groundKindAt(x: number, z: number): { kind: GroundKind; height: number; surface: DriveSurface } {
    const surf = this.roadSurface(new THREE.Vector3(x, 0, z));
    const inWater = !!this.waterIndex?.sample(x, z) && surf.height <= 0.3;
    return { kind: classifyGround(surf.surface, this.weatherWet, inWater), height: surf.height, surface: surf.surface };
  }

  /** Soft-ground check for footstep audio (dirt/mud vs asphalt). */
  onSoftGround(): boolean {
    const pos = this.position;
    if (!pos) return false;
    const { kind } = this.groundKindAt(pos.x, pos.z);
    return kind !== 'asphalt' && kind !== 'concrete' && kind !== 'paving';
  }

  /** Stamp one landed foot (player or NPC) + foot dust / wade splash. */
  private stampFoot(tracker: FootstepTracker, x: number, z: number, yaw: number,
    side: number, speed: number, isPlayer: boolean) {
    const { kind, height } = this.groundKindAt(x, z);
    const stamp = tracker.stampFor(kind, this.weatherWet);
    this.envPrints.stamp(x, height, z, yaw, side, stamp);
    if (kind === 'water' && speed > 0.4) {
      // Wading splash per stride (extends the R76 entry splash).
      this.splashPool.spawn(x, 0, z, Math.min(0.85, 0.3 + speed * 0.16), this.envTime * 7 + side);
      if (isPlayer) this.onSplash?.(0.45);
    }
    const dust = footDustRate(kind, this.weatherWet, speed);
    if (dust > 0) {
      this.envParticles.burst('dust', x, height + 0.08, z, 2,
        -Math.sin(yaw) * -0.6, 0.2, -Math.cos(yaw) * -0.6, 0.7);
    }
  }

  /** Nearby NPC footsteps fed by CityScene from traffic walkers
   *  (capped there); prints only land on soft/wet ground. */
  noteNpcSteps(walkers: { id: number; x: number; z: number; yaw: number; speed: number }[], dt: number) {
    if (this.mode === 'map') return;
    const seen = new Set<number>();
    for (const w of walkers) {
      seen.add(w.id);
      let tracker = this.npcSteps.get(w.id);
      if (!tracker) { tracker = new FootstepTracker(); this.npcSteps.set(w.id, tracker); }
      const side = tracker.advance(w.speed * dt, w.speed, dt);
      if (side !== 0) this.stampFoot(tracker, w.x, w.z, w.yaw, side, w.speed, false);
    }
    if (this.npcSteps.size > 64) {
      for (const id of [...this.npcSteps.keys()]) if (!seen.has(id)) this.npcSteps.delete(id);
    }
  }

  /** Per-wheel tire marks + dust/mud/puddle spray + body mud for
   *  the player vehicle (car/bike/bus/truck/tempu/moto kinds). */
  private noteVehicleEnv(kind: DriveKind, x: number, z: number, yaw: number,
    speed: number, steer: number, brake: boolean, handbrake: boolean,
    accel: number, dt: number,
    feel?: { throttle?: number; spin?: number; drift?: number; slip?: number }) {
    const P = DRIVE_PROFILES[kind];
    const { kind: ground, height, surface } = this.groundKindAt(x, z);
    const slip = slipIntensity({ speed, steer, brake, handbrake, accel, wet: this.weatherWet });
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const halfTrack = kind === 'moto' ? 0 : P.width * 0.42;
    const wheelWidth = kind === 'bus' || kind === 'truck' ? 0.34 : kind === 'moto' ? 0.13 : 0.24;
    const wheels: [number, number][] = halfTrack === 0
      ? [[0, -P.wheelbase / 2], [0, P.wheelbase / 2]]
      : [[-halfTrack, -P.wheelbase / 2], [halfTrack, -P.wheelbase / 2],
         [-halfTrack, P.wheelbase / 2], [halfTrack, P.wheelbase / 2]];
    wheels.forEach(([lx, lz], i) => {
      this.envTires.feedWheel(`player-${i}`,
        x + lx * cos + lz * sin, height, z - lx * sin + lz * cos,
        { slip, ground, wet: this.weatherWet, width: wheelWidth });
    });
    // Emission accumulators (rate -> whole particles).
    const emit = (key: 'dust' | 'mud' | 'spray' | 'smoke', rate: number,
      particle: 'dust' | 'mud' | 'spray' | 'smoke', strength: number) => {
      this.envEmitAcc[key] += rate * dt;
      while (this.envEmitAcc[key] >= 1) {
        this.envEmitAcc[key] -= 1;
        const side = (this.envParticles.alive % 2 === 0 ? 1 : -1) * halfTrack;
        const lx = side, lz = P.wheelbase / 2;
        this.envParticles.spawn(particle,
          x + lx * cos + lz * sin, height + 0.16, z - lx * sin + lz * cos,
          sin * speed * 0.35, 0.3, cos * speed * 0.35, strength);
      }
    };
    // ROUND 109: dustSpraySmoke (R102 helper, previously test-only)
    // now drives the work-dependent part of emission — wheelspin /
    // drift / slip kick up dust on loose ground, spray on wet, and
    // pale tyre smoke on dry asphalt, on top of the R83 ground-rate
    // baseline (which knew only ground + wet + speed).
    const dss = dustSpraySmoke({
      throttle: feel?.throttle ?? 0, speedMs: speed, surface,
      wet: this.weatherWet, slipRad: feel?.slip ?? 0,
      spin: feel?.spin ?? 0, drift: feel?.drift ?? 0,
    });
    emit('dust', dustRate(ground, this.weatherWet, speed) + dss.dust * 34, 'dust', Math.min(1.6, Math.abs(speed) / 9));
    emit('mud', mudSprayRate(ground, this.weatherWet, speed), 'mud', Math.min(1.5, Math.abs(speed) / 8));
    emit('spray', puddleSprayRate(ground, this.weatherWet, speed) + dss.spray * 26, 'spray', Math.min(1.7, Math.abs(speed) / 8));
    emit('smoke', dss.smoke * 30, 'smoke', Math.min(1.4, 0.5 + Math.abs(speed) / 12));
    // Body mud builds on wet soft ground, rain washes it off.
    const before = this.envMud.amount;
    this.envMud.update(dt, ground, this.weatherWet, speed, this.weatherRain);
    if (Math.abs(this.envMud.amount - before) > 0.004 || this.mudTintApplied < 0) {
      this.applyMudTint();
    }
  }

  /** Brown tint over the current vehicle body materials (base
   *  colours remembered per material; damage visuals still win
   *  on the panels they darken). */
  private applyMudTint() {
    if (!this.vehicle) return;
    const mix = this.envMud.tintMix();
    this.mudTintApplied = mix;
    const mud = new THREE.Color('#5a4630');
    this.vehicle.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if (!std.color) continue;
        if (!this.mudTintBase.has(mat)) this.mudTintBase.set(mat, std.color.clone());
        std.color.copy(this.mudTintBase.get(mat)!).lerp(mud, mix);
      }
    });
  }

  /** Rain ripples, gust leaves, pool ageing and renderer sync. */
  private updateEnv(dt: number) {
    this.envTime += dt;
    const pos = this.position;
    if (pos && this.weatherRain > 0.08 && this.weatherWet > 0.3) {
      const { height } = this.groundKindAt(pos.x, pos.z);
      this.envRipples.feed(dt, this.weatherRain, pos.x, Math.max(0.02, height), pos.z, 13);
    }
    if (pos) {
      const leaves = leafFallRate(this.weatherWind01, this.weatherGust);
      this.envEmitAcc.leaf += leaves * dt;
      while (this.envEmitAcc.leaf >= 1) {
        this.envEmitAcc.leaf -= 1;
        const a = this.envTime * 2.39996 + this.envParticles.alive;
        this.envParticles.spawn('leaf',
          pos.x + Math.cos(a) * 9, 3.2 + (this.envParticles.alive % 5) * 0.7,
          pos.z + Math.sin(a) * 9,
          this.weatherWind.x * 0.5, -0.2, this.weatherWind.z * 0.5, 0.9);
      }
    }
    // ROUND 138: rare dust devil in dry daylight wind, emitted
    // into the same pooled dust Points (zero new tris/calls).
    this.dustDevil.update(dt, {
      night: this.nightFactor, wet: this.weatherWet,
      rain: this.weatherRain, wind01: this.weatherWind01,
      gust: this.weatherGust, storm: this.weatherStorm,
    }, pos, (x, z) => this.groundKindAt(x, z),
    (x, y, z, vx, vy, vz, strength) =>
      this.envParticles.spawn('dust', x, y, z, vx, vy, vz, strength),
    this.weatherWind);
    this.envPrints.update(dt, this.weatherRain);
    this.envTires.update(dt, this.weatherRain);
    this.envRipples.update(dt);
    this.envParticles.update(dt, this.weatherWind.x, this.weatherWind.z);
    this.envFx.sync({
      footprints: this.envPrints, tires: this.envTires,
      ripples: this.envRipples, particles: this.envParticles,
    });
  }

  /** Clear decals/particles and set every prop right (save load,
   *  new game, stop). */
  private resetEnv() {
    this.envPrints.clear(); this.envTires.clear();
    this.envRipples.clear(); this.envParticles.clear();
    this.dustDevil.reset(); // ROUND 138
    this.envMud.clear(); this.mudTintApplied = -1;
    this.npcSteps.clear();
    for (const prop of this.props) {
      prop.env.reset(); prop.broken = 0; this.setPropMatrix(prop);
    }
    this.envFx.sync({
      footprints: this.envPrints, tires: this.envTires,
      ripples: this.envRipples, particles: this.envParticles,
    });
  }

  /** Round 83 test/QC view. */
  debugEnv() {
    return {
      footprints: this.envPrints.alive, printsStamped: this.envPrints.stamped,
      tireSegments: this.envTires.alive, tireEmitted: this.envTires.emitted,
      ripples: this.envRipples.alive, particles: this.envParticles.alive,
      mud: Math.round(this.envMud.amount * 100) / 100,
      props: this.props.map((p) => `${p.kind}:${p.env.state}`),
      rain: this.weatherRain, wind: this.weatherWind01,
      dustDevil: this.dustDevil.active,
      dustDevilStrength: Math.round(this.dustDevil.strength * 100) / 100,
    };
  }

  /** ROUND 101: GTA-feel aircraft crash — blast/splash by impact
   *  physics, NPCs flee, boom + shake, burning wreck timeline.
   *  People never harmed; player wakes unhurt (existing status). */
  private triggerCrashBlast(kind: CrashKind, pos: THREE.Vector3,
    preVelocity: THREE.Vector3, reason: string, rotorStrike = false) {
    const inWater = !!this.waterIndex?.sample(pos.x, pos.z) && pos.y < 4;
    const surface = inWater ? 'water' as const
      : /building|rotor/i.test(reason) ? 'building' as const
      : this.roadSurfaceAt(pos.x, pos.z, pos.y).onRoad ? 'road' as const : 'field' as const;
    const plan = assessCrash({
      kind, speedMs: preVelocity.length(), verticalMs: preVelocity.y,
      surface, rotorStrike,
    });
    const y = Math.max(0.4, Math.min(pos.y, 3));
    if (plan.splash) {
      this.fx.splashBurst(pos.x, 0.25, pos.z, 0.4 + plan.severity);
      this.showNotice('Water crash — splash and steam, wreck sinking. You scramble clear unhurt.', 7);
    } else if (plan.blast) {
      this.fx.explodeScaled(pos.x, y, pos.z, plan.blastScale,
        plan.debrisCount, plan.scorchRadiusM);
      this.stats.explosions++;
      this.showNotice(plan.tier === 'catastrophic'
        ? 'Catastrophic crash — the aircraft blasted apart. People are running clear; you wake up unhurt.'
        : 'The aircraft exploded on impact — people are running clear; you wake up unhurt.', 8);
    } else {
      this.fx.burst(pos.x, y, pos.z, 0.5 + plan.severity);
      this.fx.emitSmoke(pos.x, y + 0.5, pos.z, 0.8, plan.tier === 'medium' ? 0.7 : 0.15, 0.5);
      this.showNotice(plan.rotorBreak
        ? 'Rotor destroyed — blades broke apart. You wake up unhurt.'
        : 'Hard crash — smoke and fire. You wake up unhurt.', 7);
    }
    this.crashFire = { x: pos.x, y: Math.max(0.35, y), z: pos.z, plan, t: 0 }; // R107 elevated wreck
    this.crashShake = { plan, t: 0 };
    this.onDanger?.(pos.x, pos.z, plan.fleeRadiusM);
    // R107: boom arrives at sound speed from camera distance.
    const camD = this.camera.position.distanceTo(pos);
    this.onCrashBlast?.(plan.severity, boomDelaySeconds(camD));
    if (plan.blast) this.onVehicleCue?.('alarm');
  }

  /** ROUND 134: NPC bus/truck diesel puffs through the same
   * pooled DamageFx Points as the player's R78 exhaust. */
  emitNpcExhaust(x: number, y: number, z: number, vx: number, vz: number,
    rate: number, darkness: number, opacity: number, dt: number): void {
    this.fx.emitExhaust(x, y, z, vx, 0.25, vz, rate, darkness, opacity, dt);
  }

  private updatePhase6(dt: number) {
    this.fx.update(dt);
    // Round 101 burning wreck: fire -> smoke column -> burnt
    // wreck stays (scorch disc persists in DamageFx).
    if (this.crashFire) {
      const cf = this.crashFire;
      cf.t += dt;
      const { phase, intensity } = crashFireAt(cf.plan, cf.t);
      if (phase === 'burnt') this.crashFire = null;
      else this.fx.emitGroundFire(cf.x, cf.y, cf.z,
        Math.max(1.2, cf.plan.scorchRadiusM * 0.55),
        phase === 'fire' ? intensity : 0,
        phase === 'smoke' ? intensity : 0.55 * intensity, dt);
    }
    if (this.crashShake) {
      this.crashShake.t += dt;
      if (this.crashShake.t >= this.crashShake.plan.shakeSeconds) this.crashShake = null;
    }
    this.updateEnv(dt);
    this.noticeT = Math.max(0, this.noticeT - dt);
    this.offenseCooldown = Math.max(0, this.offenseCooldown - dt);
    const player = this.position;
    const speed = this.mode === 'drive' || this.mode === 'race'
      ? Math.abs(this.car?.speed ?? 0) : 0;
    tickWanted(this.wanted, dt, {
      policeNear: !!this.police && !!player
        && Math.hypot(this.police.x - player.x, this.police.z - player.z) < 60,
      lyingLow: this.mode === 'walk' || speed < 3,
    });
    // Reckless driving: sustained very high speed in town.
    if (this.mode === 'drive' && speed > 15) {
      this.recklessT += dt;
      if (this.recklessT > 3 && this.offenseCooldown <= 0) {
        addOffense(this.wanted, 'reckless');
        this.offenseCooldown = 20;
        this.recklessT = 0;
        this.showNotice('Reckless driving — police attention rising.');
      }
    } else this.recklessT = 0;
    this.updatePolice(dt);
    // Fire / smoke on the current or parked vehicle.
    const burning = this.mode === 'drive' || this.mode === 'race'
      ? { d: this.damageState, x: this.car?.position.x, z: this.car?.position.z, yaw: this.car?.yaw }
      : this.parkedDrive
        ? { d: this.parkedDrive.damage, x: this.parkedDrive.x, z: this.parkedDrive.z, yaw: this.parkedDrive.yaw }
        : null;
    if (burning && burning.x != null && burning.z != null) {
      const perf = performanceFactors(burning.d);
      if (perf.smoke > 0.03 || burning.d.fire > 0) {
        const yaw = burning.yaw ?? 0;
        this.fx.emitSmoke(
          burning.x - Math.sin(yaw) * 1.6, 0.85, burning.z - Math.cos(yaw) * 1.6,
          perf.smoke, burning.d.fire, dt);
      }
      if (tickDamage(burning.d, dt) === 'explosion') {
        this.handleExplosion(burning.x, burning.z);
      } else if (burning.d.fire > 0 && this.vehicle) {
        applyDamageVisual(this.vehicle, burning.d);
      }
    }
    // Round 83 destructible props: impulse/tumble state machine
    // (crates, clay pots, cones, bollards, plain sign poles,
    // barriers, stall awnings, fences, haystacks; bushes shake
    // and shed leaves). Buildings/temples/heritage/hand pumps
    // are never props and never break. Heat only if witnessed.
    {
      const driving = (this.mode === 'drive' || this.mode === 'race') && this.car;
      const riding = !!this.ride;
      const walking = this.mode === 'walk' && !!this.walkEye;
      const px = driving ? this.car!.position.x : riding ? this.ride!.position.x : walking ? this.walkEye!.x : null;
      const pz = driving ? this.car!.position.z : riding ? this.ride!.position.z : walking ? this.walkEye!.z : null;
      const hitSpeed = driving ? Math.abs(this.car!.speed)
        : riding ? Math.abs(this.ride!.speed)
        : walking ? Math.hypot(this.walkVelocity.x, this.walkVelocity.z) : 0;
      const hitRadius = driving ? 1.7 : riding ? 0.9 : 0.62;
      if (px != null && pz != null && hitSpeed > 0.55) {
        const vx = driving ? this.car!.velocity.x : riding ? this.ride!.velocity.x : this.walkVelocity.x;
        const vz = driving ? this.car!.velocity.z : riding ? this.ride!.velocity.z : this.walkVelocity.z;
        for (const prop of this.props) {
          if (prop.env.down) continue;
          const d = Math.hypot(prop.x + prop.env.dx - px, prop.z + prop.env.dz - pz);
          if (d >= hitRadius) continue;
          const witnessed = this.countWitnesses
            ? this.countWitnesses(prop.x, prop.z, 42) > 0 : true;
          const outcome = prop.env.hit(hitSpeed, vx, vz, witnessed);
          if (!outcome.changed) continue;
          prop.broken = prop.env.respawnIn;
          this.setPropMatrix(prop);
          if (outcome.debris > 0) {
            this.envParticles.burst('debris', prop.x, 0.45, prop.z, outcome.debris, vx * 0.25, 0.6, vz * 0.25, 1);
            this.fx.burst(prop.x, 0.5, prop.z, 0.45);
          }
          if (outcome.leaves > 0) {
            this.envParticles.burst('leaf', prop.x, 1.1, prop.z, outcome.leaves, vx * 0.2, 0.8, vz * 0.2, 1.1);
          }
          if (outcome.heat > 0 && this.offenseCooldown <= 0) {
            addOffense(this.wanted, 'property');
            this.offenseCooldown = 8;
          }
          if (outcome.notice) {
            this.showNotice(outcome.heat > 0
              ? `${outcome.notice} Someone saw that.`
              : outcome.notice);
            this.onDanger?.(prop.x, prop.z);
          }
        }
      }
      for (const prop of this.props) {
        if (prop.env.state === 'intact' && prop.env.shake === 0) continue;
        const restored = prop.env.update(dt);
        prop.broken = prop.env.respawnIn;
        this.setPropMatrix(prop);
        void restored;
      }
    }
    // Round 78: rental expiry — the yard takes the vehicle back
    // (parked) or the title lapses (driving; key surrendered).
    if (this.parkedDrive && rentExpired(this.parkedDrive.title, Date.now())
      && this.mode !== 'drive') {
      const label = DRIVE_PROFILES[this.parkedDrive.kind].label.toLowerCase();
      if (this.parkedDrive.title.keyId) this.inventory.remove(this.parkedDrive.title.keyId, 1);
      this.disposeObject(this.parkedMesh); this.parkedMesh = null;
      if (this.vehicle && !this.entry) { this.disposeObject(this.vehicle); this.vehicle = null; }
      this.parkedDrive = null;
      this.vehicleOwned = false;
      this.showNotice(`Rental ended — the yard collected the ${label}.`, 7);
    } else if (this.mode === 'drive' && rentExpired(this.title, Date.now())) {
      if (this.title.keyId) this.inventory.remove(this.title.keyId, 1);
      this.title.ownership = 'none';
      this.title.keyId = null;
      this.title.rentUntil = 0;
      this.vehicleOwned = false;
      this.showNotice('Rental ended — return the vehicle to a workshop, or it counts as taken.', 7);
    }
    // Parked trunk lid animation while on foot.
    if (this.mode === 'walk' && this.parkedDrive && this.vehicle && !this.entry) {
      this.trunkAnim = THREE.MathUtils.damp(
        this.trunkAnim, this.parkedDrive.title.trunkOpen ? 1 : 0, 7, dt);
      if (this.trunkAnim > 0.001 || this.parkedDrive.title.trunkOpen) {
        updateDriveVehicle(this.vehicle, {
          steering: 0, speed: 0, brake: false, reverse: false,
          indicator: this.parkedDrive.title.alarmT > 0 ? 'hazard' : 0,
          engineOn: false, doorOpen: 0, time: this.driveTime += dt,
          night: this.nightFactor, trunkOpen: this.trunkAnim,
        }, dt);
      }
      if (this.parkedDrive.title.alarmT > 0) {
        this.parkedDrive.title.alarmT = Math.max(0, this.parkedDrive.title.alarmT - dt);
      }
    }
    // Errand progress (cheap distance checks) + Stage 7 timer,
    // objective marker and completion/failure feedback.
    if (this.errand && this.errand.state !== 'done' && player) {
      const before = this.errand.state;
      const line = errandProgress(this.errand, { x: player.x, z: player.z });
      if (line) {
        if (before === 'pickup' && this.errand.kind === 'delivery') {
          this.inventory.add({ id: 'parcel', kind: 'parcel', label: `Parcel for ${this.errand.toName}`, qty: 1, weight: 1.2 });
        }
        if ((this.errand.state as string) === 'done') {
          this.inventory.remove('parcel', 1);
          this.interiorStore.wallet += this.errand.reward;
          this.stats.errandsDone++;
          this.errand = null;
          this.onErrandCue?.('errand-done');
          this.showNotice(`${line} Wallet: Rs ${this.interiorStore.wallet} · Errands done: ${this.stats.errandsDone}. Press T for another.`, 7);
        } else {
          this.onErrandCue?.('errand-pickup');
          const hud = errandHudLine(this.errand, { x: player.x, z: player.z });
          this.showNotice(hud ? `${line} ${hud}.` : line, 7);
        }
      } else if (tickErrand(this.errand, Math.min(dt, 0.25)) === 'failed') {
        const failed = this.errand;
        this.inventory.remove('parcel', 1);
        this.errand = null;
        this.onErrandCue?.('errand-fail');
        this.showNotice(failed.kind === 'delivery'
          ? `Delivery to ${failed.toName} ran out of time — no reward, no penalty. Press T to try another.`
          : `Taxi to ${failed.toName} ran out of time — no reward, no penalty. Press T to try another.`, 7);
      }
    }
    // Round 79 thrown items: simple gravity arc to the ground.
    for (const d of this.dropped) {
      if (d.vy === undefined) continue;
      d.vy -= 9.8 * Math.min(dt, 0.05);
      d.x += (d.vx ?? 0) * dt;
      d.z += (d.vz ?? 0) * dt;
      d.y = (d.y ?? 1.2) + d.vy * dt;
      if (d.y <= 0.18) { d.y = 0.18; d.vx = d.vy = d.vz = undefined; }
      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.x += dt * 4;
    }
    this.syncErrandPin(dt);
  }

  /** Cinematic fictional explosion at extreme damage: flash,
   *  debris, shockwave, scorch aftermath; NPCs flee; the player
   *  wakes at the nearest real hospital place (or clear ground). */
  private handleExplosion(x: number, z: number) {
    this.fx.explode(x, 0.6, z);
    this.onDanger?.(x, z);
    addOffense(this.wanted, 'explosion');
    this.stats.explosions++;
    const kind = this.entry?.vehicle.kind ?? this.parkedDrive?.kind ?? 'car';
    const yaw = this.car?.yaw ?? this.parkedDrive?.yaw ?? 0;
    this.parkedDrive = { kind, x, z, yaw, damage: this.damageState, owned: this.vehicleOwned, title: this.title };
    if (this.vehicle) {
      this.vehicle.position.set(x, this.vehicle.position.y, z);
      this.vehicle.rotation.set(0, yaw, 0);
      applyDamageVisual(this.vehicle, this.damageState);
    }
    const player = this.position;
    const nearBlast = this.mode === 'drive' || this.mode === 'race'
      || (!!player && Math.hypot(player.x - x, player.z - z) < 10);
    this.entry = null;
    this.car = null;
    if (nearBlast) {
      const hospital = this.findPlace?.('hospital', x, z) ?? null;
      const rx = hospital ? hospital.x : x + 14;
      const rz = hospital ? hospital.z : z + 14;
      this.mode = 'walk';
      this.walkEye = new THREE.Vector3(rx, EYE_HEIGHT, rz);
      this.camera.position.copy(this.walkEye);
      this.yaw = Math.atan2(-(x - rx), -(z - rz));
      this.lookYaw = this.yaw; this.lookPitch = -0.06; this.pitch = -0.06;
      this.walkView = 'first'; this.walkSnap = true;
      if (this.walker) this.walker.visible = false;
      this.showNotice(hospital
        ? `The vehicle exploded. You wake up at ${hospital.name}, unhurt. The wreck remains where it burned — R repairs it.`
        : 'The vehicle exploded. You scramble clear, unhurt. The wreck remains where it burned — R repairs it.', 8);
      this.onRecovery?.('explosion', hospital?.name ?? null, x, z);
    } else {
      this.showNotice('A vehicle exploded nearby — people are running clear.', 6);
    }
  }

  /** R: repair at a real workshop/garage place when near one,
   *  otherwise call a mechanic (surcharge). Pay from wallet. */
  tryRepair(): boolean {
    const inDrive = this.mode === 'drive';
    const d = inDrive ? this.damageState : this.parkedDrive?.damage;
    const at = inDrive ? this.car?.position
      : this.parkedDrive ? { x: this.parkedDrive.x, z: this.parkedDrive.z } : null;
    if (!d || !at) { this.showNotice('No vehicle to repair here.'); return false; }
    if (inDrive && Math.abs(this.car?.speed ?? 0) > 0.5) {
      this.showNotice('Stop the vehicle before repairing.'); return false;
    }
    if (!inDrive && this.walkEye
      && Math.hypot(this.walkEye.x - at.x, this.walkEye.z - at.z) > 7) {
      this.showNotice('Walk up to your vehicle to repair it.'); return false;
    }
    const base = repairCost(d);
    if (base <= 0) { this.showNotice('Vehicle is undamaged — nothing to repair.'); return false; }
    const workshop = this.findPlace?.('workshop', at.x, at.z) ?? null;
    const nearWorkshop = !!workshop
      && Math.hypot(workshop.x - at.x, workshop.z - at.z) < 70;
    const cost = nearWorkshop ? base : Math.round(base * 1.5 / 10) * 10;
    if (this.interiorStore.wallet < cost) {
      this.showNotice(`Repair costs Rs ${cost} — wallet has Rs ${this.interiorStore.wallet}. Earn with errands (T).`);
      return false;
    }
    this.interiorStore.wallet -= cost;
    repairDamage(d);
    this.stats.repairs++;
    this.vehicleOwned = true;
    // Round 78: paying for the repair registers the vehicle to
    // you (legacy owned semantics) — title + key follow.
    const repairTitle = inDrive ? this.title : this.parkedDrive?.title;
    if (repairTitle && repairTitle.ownership === 'none') {
      repairTitle.ownership = 'owned';
      repairTitle.keyId = `vehicle-key-${repairTitle.kind}`;
      if (!this.inventory.find(repairTitle.keyId)) {
        this.inventory.add({ id: repairTitle.keyId, kind: 'key', label: `${DRIVE_PROFILES[repairTitle.kind].label} key`, qty: 1, weight: 0.05 });
      }
    }
    if (this.parkedDrive && !inDrive) this.parkedDrive.owned = true;
    this.fx.clearScorch();
    if (this.vehicle) applyDamageVisual(this.vehicle, d);
    this.showNotice(nearWorkshop
      ? `Repaired at ${workshop!.name} for Rs ${cost}. Wallet: Rs ${this.interiorStore.wallet}.`
      : `Mechanic repaired the vehicle for Rs ${cost}. Wallet: Rs ${this.interiorStore.wallet}.`, 6);
    return true;
  }

  /** Stage 7: keep the objective marker on the current errand
   *  target (pickup, then dropoff); hidden with no errand. */
  private syncErrandPin(dt: number) {
    const player = this.position;
    const objective = this.errand && player
      ? errandObjective(this.errand, { x: player.x, z: player.z }) : null;
    if (!objective || this.mode === 'map') { this.errandPin.hide(); return; }
    this.errandPin.set(objective.x, objective.z);
    this.errandPin.update(dt, this.camera);
  }

  /** Stage 7: live errand HUD segment for status lines. */
  private errandStatus(): string {
    const player = this.position;
    if (!this.errand || !player) return '';
    const line = errandHudLine(this.errand, { x: player.x, z: player.z });
    return line ? ` · ${line}` : '';
  }

  /** T: take or cancel an optional errand between real places. */
  toggleErrand(): boolean {
    if (this.errand) {
      this.inventory.remove('parcel', 1);
      this.errand = null;
      this.errandPin.hide();
      this.onErrandCue?.('errand-fail');
      this.showNotice('Errand cancelled. Free roam as you like.');
      return true;
    }
    const places = this.errandPlaces?.() ?? [];
    const player = this.position;
    if (!player) return false;
    const errand = generateErrand(places, { x: player.x, z: player.z }, this.errandSeed++);
    if (!errand) { this.showNotice('No errands available in this area right now.'); return false; }
    this.errand = errand;
    const hud = errandHudLine(errand, { x: player.x, z: player.z });
    this.showNotice(errand.kind === 'delivery'
      ? `Delivery accepted: collect a parcel at ${errand.fromName}, take it to ${errand.toName}. Follow the amber marker. ${hud ?? ''}`
      : `Taxi accepted: pick up a passenger at ${errand.fromName}, drive to ${errand.toName}. Follow the amber marker. ${hud ?? ''}`, 8);
    return true;
  }

  /** Inventory actions for the UI overlay. */
  useItem(id: string): string {
    const line = this.inventory.use(id);
    this.showNotice(line);
    return line;
  }
  dropItem(id: string): string {
    const result = this.inventory.drop(id);
    if (!result) return 'Nothing to drop.';
    if (result.item.qty > 0) {
      const player = this.position;
      const x = (player?.x ?? 0) + 0.8, z = (player?.z ?? 0) + 0.8;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.24, 0.34),
        new THREE.MeshStandardMaterial({ color: '#a4763a', roughness: 0.9 }));
      mesh.position.set(x, 0.14, z);
      mesh.castShadow = true;
      this.fx.group.add(mesh);
      this.dropped.push({ item: result.item, mesh, x, z });
      // Stage 8: bound dropped-item meshes (oldest despawns).
      while (this.dropped.length > 24) {
        const old = this.dropped.shift()!;
        this.fx.group.remove(old.mesh);
        old.mesh.geometry.dispose();
        (old.mesh.material as THREE.Material).dispose();
      }
    }
    this.showNotice(result.line);
    return result.line;
  }
  pickupDropped(): boolean {
    if (!this.walkEye) return false;
    // P while carrying drops the carried item at your feet.
    if (this.loot.carried) {
      const fwd = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
      return this.dropCarried(this.walkEye.x + fwd.x * 0.9, this.walkEye.z + fwd.z * 0.9);
    }
    // P at your open trunk takes the first stored item back.
    if (this.nearOwnParked(9) && this.parkedDrive!.title.trunkOpen && this.loot.trunk.length) {
      const result = transferItem(this.loot.trunk, this.inventory.items,
        this.loot.trunk[0].id, 1, { kg: INVENTORY_CAPACITY_KG }, 'Inventory');
      this.syncTrunkKg();
      this.showNotice(result.ok ? `${result.line} Trunk: ${this.trunkContentsLine()}` : result.line);
      return result.ok;
    }
    // Nearest dropped or world item: heavy/large is carried in
    // both hands, small goes into the inventory.
    let bestDropped = -1, bestWorld = -1, bestD = 3;
    this.dropped.forEach((d, i) => {
      const dist = Math.hypot(d.x - this.walkEye!.x, d.z - this.walkEye!.z);
      if (dist < bestD) { bestD = dist; bestDropped = i; bestWorld = -1; }
    });
    this.worldItems.forEach((w, i) => {
      if (w.taken) return;
      const dist = Math.hypot(w.x - this.walkEye!.x, w.z - this.walkEye!.z);
      if (dist < bestD) { bestD = dist; bestWorld = i; bestDropped = -1; }
    });
    if (bestDropped < 0 && bestWorld < 0) { this.showNotice('Nothing to pick up here.'); return false; }
    let item: InventoryItem;
    if (bestWorld >= 0) {
      const w = this.worldItems[bestWorld];
      w.taken = true;
      this.syncWorldItemMesh();
      item = { ...w.item };
    } else {
      const [d] = this.dropped.splice(bestDropped, 1);
      this.fx.group.remove(d.mesh);
      d.mesh.geometry.dispose();
      (d.mesh.material as THREE.Material).dispose();
      item = d.item;
    }
    if (item.weight * item.qty >= 2.5) {
      this.loot.carried = { item };
      this.showNotice(`Carrying the ${item.label.toLowerCase()} (${(item.weight * item.qty).toFixed(1)} kg) — P drops${item.weight * item.qty >= 4 ? ', too heavy to drive/swim/climb' : ''}, Z throws light items.`);
      return true;
    }
    const line = this.inventory.add(item);
    if (line.startsWith('Too heavy')) {
      this.spawnDropped(item, this.walkEye.x + 0.8, this.walkEye.z + 0.8);
    }
    this.showNotice(line);
    return true;
  }

  // ---------- ROUND 79: looting / interaction / economy ----------

  private containerOwnership(kind: string): ContainerOwnership {
    if (kind === 'house') return 'occupied';
    if (kind === 'shop' || kind === 'restaurant') return 'shop';
    return 'public'; // office / school / hospital
  }

  private nearOwnParked(maxDist: number): boolean {
    return !!this.parkedDrive && !!this.walkEye
      && this.parkedDrive.title.ownership !== 'none'
      && Math.hypot(this.parkedDrive.x - this.walkEye.x,
        this.parkedDrive.z - this.walkEye.z) < maxDist;
  }

  private trunkContentsLine(): string {
    return this.loot.trunk.length
      ? this.loot.trunk.map((i) => `${i.label}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ')
      : 'empty';
  }

  private syncTrunkKg() {
    const kg = itemsWeightKg(this.loot.trunk);
    this.title.trunkKgUsed = kg;
    if (this.parkedDrive) this.parkedDrive.title.trunkKgUsed = kg;
  }

  /** Nearest searchable container in reach, or null. Interior
   *  furniture first, then outdoor crates, then a parked
   *  vehicle's glovebox (own = legal, others = stealing). */
  private searchCandidate(): { id: string; kind: ContainerKind;
    ownership: ContainerOwnership; x: number; z: number; witnessed: boolean } | null {
    if (!this.walkEye || this.seatedAt) return null;
    const px = this.walkEye.x, pz = this.walkEye.z;
    const act = this.activeInterior;
    if (act && this.insideInterior) {
      const l = toLocal(act.eb, px, pz);
      const floor = Math.max(0, Math.min(act.eb.floors - 1, Math.round(this.interiorGround / FLOOR_H)));
      let best: { d: number; id: string; kind: ContainerKind; x: number; z: number } | null = null;
      for (const it of act.layout.items) {
        const kind = containerForInteriorType(it.type);
        if (!kind || it.floor !== floor) continue;
        const d = Math.hypot(it.x - l.x, it.z - l.z);
        if (d < 2.1 && (!best || d < best.d)) {
          const w = toWorld(act.eb, it.x, it.z);
          best = { d, id: `${act.eb.id}:${it.id}`, kind, x: w.x, z: w.z };
        }
      }
      if (best) {
        const witnessed = act.layout.occupants.some((o) => o.floor === floor
          && Math.hypot(o.x - l.x, o.z - l.z) < 7);
        return { ...best, ownership: this.containerOwnership(act.eb.kind), witnessed };
      }
      return null;
    }
    // Outdoor crates beside real market/shop places: public.
    let bestProp: { d: number; x: number; z: number } | null = null;
    for (const prop of this.props) {
      if (prop.kind !== 'crate' || prop.broken > 0) continue;
      const d = Math.hypot(prop.x - px, prop.z - pz);
      if (d < 2.4 && (!bestProp || d < bestProp.d)) bestProp = { d, x: prop.x, z: prop.z };
    }
    if (bestProp) {
      return { id: `crate:${Math.round(bestProp.x)}:${Math.round(bestProp.z)}`,
        kind: 'crate', ownership: 'public', x: bestProp.x, z: bestProp.z,
        witnessed: false };
    }
    // Parked vehicle glovebox.
    const vehicle = this.nearestVehicle();
    if (vehicle && vehicle.parked && vehicle.distance < 3.2) {
      if (vehicle.id === -1 && this.parkedDrive) {
        const own = this.parkedDrive.title.ownership !== 'none' && this.hasKey(this.parkedDrive.title);
        if (!own && this.parkedDrive.title.locked) return null;
        return { id: `glovebox:own:${this.parkedDrive.kind}`, kind: 'glovebox',
          ownership: own ? 'own' : 'occupied', x: vehicle.x, z: vehicle.z,
          witnessed: !!this.talkPromptText };
      }
      if (vehicle.locked) return null; // forcing = F, with alarm
      return { id: `glovebox:${vehicle.id}`, kind: 'glovebox',
        ownership: 'occupied', x: vehicle.x, z: vehicle.z,
        witnessed: !!this.talkPromptText || vehicle.occupied };
    }
    return null;
  }

  private refreshLootPrompt() {
    if (this.worldItemMesh) this.worldItemMesh.visible = this.mode === 'walk';
    if (this.mode !== 'walk' || !this.walkEye) { this.lootPromptText = ''; return; }
    if (this.loot.carried) {
      this.lootPromptText = `Carrying ${this.loot.carried.item.label} — P drop · Z throw`;
      return;
    }
    const candidate = this.searchCandidate();
    if (candidate) {
      this.lootPromptText = searchPrompt(candidate.kind, candidate.ownership,
        this.loot.isLooted(candidate.id));
      return;
    }
    const nearItem = [...this.dropped.map((d) => ({ item: d.item, x: d.x, z: d.z })),
      ...this.worldItems.filter((w) => !w.taken)]
      .find((d) => Math.hypot(d.x - this.walkEye!.x, d.z - this.walkEye!.z) < 3);
    this.lootPromptText = nearItem ? `P — pick up the ${nearItem.item.label.toLowerCase()}` : '';
  }

  /** E pressed near a container: start the hold-to-search.
   *  Already-looted containers fall through to the tap action. */
  private beginSearch(): boolean {
    const candidate = this.searchCandidate();
    if (!candidate) return false;
    if (this.loot.isLooted(candidate.id)) {
      this.showNotice(searchPrompt(candidate.kind, candidate.ownership, true), 2.5);
      return true;
    }
    this.search = { ...candidate, session: new SearchSession(candidate.kind), heldFor: 0 };
    return true;
  }

  /** E released: a quick tap (<0.35 s) does the old interact;
   *  a longer hold cancels the search, nothing taken. */
  private releaseSearch() {
    const search = this.search;
    if (!search) return;
    this.search = null;
    if (search.session.done) return;
    search.session.cancel();
    if (search.heldFor < 0.35) {
      const line = this.tryInteriorInteract() ?? this.onInteract?.();
      if (line) { this.talkMessage = line; this.talkMessageT = 4.5; }
    } else {
      this.showNotice('Search cancelled — nothing taken.', 2.5);
    }
  }

  private tickSearch(dt: number) {
    const search = this.search;
    if (!search || !this.walkEye) return;
    search.heldFor += dt;
    if (Math.hypot(search.x - this.walkEye.x, search.z - this.walkEye.z) > 3.4) {
      search.session.cancel();
      this.search = null;
      this.showNotice('Search cancelled — you walked away.', 2.5);
      return;
    }
    if (!search.session.tick(dt)) return;
    this.search = null;
    this.completeSearch(search);
  }

  private completeSearch(search: NonNullable<Explore['search']>) {
    const contents = containerContents(search.id, search.kind);
    this.loot.markLooted(search.id);
    this.loot.stats.searched++;
    const stealing = !isPermitted(search.ownership);
    if (stealing) this.loot.stats.stolen++;
    let line = contentsLine(search.kind, contents);
    if (contents.money > 0) {
      const { wallet, added } = earn(this.interiorStore.wallet, contents.money);
      this.interiorStore.wallet = wallet;
      this.loot.stats.earnedRs += added;
      line += ` Wallet: Rs ${wallet.toLocaleString('en-IN')}.`;
    }
    for (const item of contents.items) {
      const added = this.inventory.add(item);
      if (added.startsWith('Too heavy')) {
        // No room: it goes on the ground beside you, never lost.
        this.spawnDropped(item, search.x + 0.7, search.z + 0.7);
        line += ` ${item.label} left beside it (pack full, P picks up).`;
      }
    }
    if (stealing && search.witnessed) {
      addOffense(this.wanted, 'theft');
      line += ' Someone saw you — police have been alerted!';
    } else if (stealing) {
      line += ' Nobody saw you.';
    }
    this.showNotice(line, 6);
  }

  private spawnDropped(item: InventoryItem, x: number, z: number,
    vel?: { vx: number; vy: number; vz: number }) {
    const size = Math.min(0.7, 0.3 + item.weight * 0.06);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size, size * 0.75, size),
      new THREE.MeshStandardMaterial({
        color: item.kind === 'food' ? '#b45309' : item.kind === 'drink' ? '#2563eb' : '#a4763a',
        roughness: 0.9 }));
    mesh.position.set(x, vel ? 1.2 : size * 0.4, z);
    mesh.castShadow = true;
    this.fx.group.add(mesh);
    this.dropped.push({ item, mesh, x, z,
      ...(vel ? { vx: vel.vx, vy: vel.vy, vz: vel.vz, y: 1.2 } : {}) });
    while (this.dropped.length > 24) {
      const old = this.dropped.shift()!;
      this.fx.group.remove(old.mesh);
      old.mesh.geometry.dispose();
      (old.mesh.material as THREE.Material).dispose();
    }
  }

  dropCarried(x: number, z: number): boolean {
    if (!this.loot.carried) return false;
    const item = this.loot.carried.item;
    this.loot.carried = null;
    this.spawnDropped(item, x, z);
    this.showNotice(`Dropped the ${item.label.toLowerCase()}. P picks it up again.`);
    return true;
  }

  /** Z: throw a light carried item ahead; heavy loads refuse. */
  throwCarried(): boolean {
    if (this.mode !== 'walk' || !this.walkEye) return false;
    if (!this.loot.carried) { this.showNotice('Nothing in your hands to throw — pick something up (P).'); return false; }
    const item = this.loot.carried.item;
    if (item.weight * item.qty > 2) {
      this.showNotice(`The ${item.label.toLowerCase()} is too heavy to throw — P puts it down.`);
      return false;
    }
    this.loot.carried = null;
    this.spawnDropped(item, this.walkEye.x, this.walkEye.z, throwVelocity(this.yaw));
    this.showNotice(`Threw the ${item.label.toLowerCase()}.`);
    return true;
  }

  private syncCarriedMesh(eye: THREE.Vector3) {
    if (!this.loot.carried) {
      if (this.carriedMesh) this.carriedMesh.visible = false;
      return;
    }
    if (!this.carriedMesh) {
      this.carriedMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.42, 0.52),
        new THREE.MeshStandardMaterial({ color: '#9a743f', roughness: 0.92 }));
      this.carriedMesh.name = 'carried-item';
      this.carriedMesh.castShadow = true;
      this.objects.add(this.carriedMesh);
    }
    const item = this.loot.carried.item;
    const scale = Math.min(1.5, 0.7 + item.weight * 0.12);
    this.carriedMesh.scale.setScalar(scale);
    (this.carriedMesh.material as THREE.MeshStandardMaterial).color.set(
      item.kind === 'food' ? '#b45309' : item.kind === 'parcel' ? '#c9b18c' : '#9a743f');
    const fwd = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    const right = { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) };
    if (this.walkView === 'third') {
      this.carriedMesh.position.set(
        eye.x + fwd.x * 0.45, this.walkGround.y + 1.02, eye.z + fwd.z * 0.45);
    } else {
      this.carriedMesh.position.set(
        eye.x + fwd.x * 0.55 + right.x * 0.22, eye.y - 0.42,
        eye.z + fwd.z * 0.55 + right.z * 0.22);
    }
    this.carriedMesh.rotation.y = this.yaw;
    this.carriedMesh.visible = true;
  }

  /** Where trading is possible right now: shop/restaurant
   *  counter inside, or a real workshop/garage POI nearby. */
  private tradeVenue(): { venue: VenueKind; placeName: string } | null {
    const act = this.activeInterior;
    if (act && this.insideInterior
      && (act.eb.kind === 'shop' || act.eb.kind === 'restaurant')) {
      const venue: VenueKind = act.eb.kind === 'restaurant' ? 'restaurant' : 'shop';
      return { venue, placeName: act.eb.name ?? (venue === 'restaurant' ? 'Restaurant' : 'Shop') };
    }
    if (this.walkEye) {
      const workshop = this.findPlace?.('workshop', this.walkEye.x, this.walkEye.z) ?? null;
      if (workshop && Math.hypot(workshop.x - this.walkEye.x, workshop.z - this.walkEye.z) <= 70) {
        return { venue: 'workshop', placeName: workshop.name };
      }
    }
    return null;
  }

  /** J cycles the buy catalogue at a counter/workshop;
   *  Shift+J cycles what you can sell. Enter confirms. */
  cycleCatalogue(sellMode: boolean): boolean {
    if (this.mode !== 'walk') return false;
    const trade = this.tradeVenue();
    if (!trade) {
      this.showNotice('Trading happens at a shop counter or a workshop — walk to one first.');
      this.catalogue = null;
      return false;
    }
    if (!venueOpen(trade.venue, this.worldHour)) {
      this.showNotice(venueHoursLine(trade.venue, trade.placeName), 6);
      this.catalogue = null;
      return false;
    }
    const mode = sellMode ? 'sell' : 'buy';
    const index = this.catalogue && this.catalogue.mode === mode
      && this.catalogue.placeName === trade.placeName
      ? this.catalogue.index + 1 : 0;
    this.catalogue = { ...trade, mode, index };
    if (mode === 'buy') {
      const goods = goodsFor(trade.venue);
      const good = goods[index % goods.length];
      this.showNotice(
        `${trade.placeName}: buy ${good.label} — Rs ${good.price} (Enter) · ` +
        `wallet Rs ${this.interiorStore.wallet.toLocaleString('en-IN')} · J next · Shift+J sell`, 8);
    } else {
      const sellable = this.inventory.items.filter(isSellable);
      if (!sellable.length) {
        this.showNotice('Nothing to sell — food, drink and tools sell; keys, phone and documents do not.');
        this.catalogue = null;
        return false;
      }
      const item = sellable[index % sellable.length];
      this.showNotice(
        `${trade.placeName}: sell ${item.label} — Rs ${sellValue(item)} (Enter) · ` +
        `wallet Rs ${this.interiorStore.wallet.toLocaleString('en-IN')} · Shift+J next`, 8);
    }
    return true;
  }

  confirmCatalogue(): boolean {
    if (this.mode !== 'walk' || !this.catalogue) return false;
    const trade = this.tradeVenue();
    if (!trade || trade.placeName !== this.catalogue.placeName) {
      this.showNotice('Walk back to the counter to finish trading.');
      this.catalogue = null;
      return false;
    }
    if (!venueOpen(trade.venue, this.worldHour)) {
      this.showNotice(venueHoursLine(trade.venue, trade.placeName), 6);
      this.catalogue = null;
      return false;
    }
    if (this.catalogue.mode === 'buy') {
      const goods = goodsFor(trade.venue);
      const good = goods[this.catalogue.index % goods.length];
      if (this.inventory.weightKg + good.weight > INVENTORY_CAPACITY_KG) {
        this.showNotice(`Too heavy to carry ${good.label} (${this.inventory.weightKg.toFixed(1)}/${INVENTORY_CAPACITY_KG} kg) — sell or drop something first.`);
        return false;
      }
      const paid = spend(this.interiorStore.wallet, good.price);
      if (!paid.ok) { this.showNotice(paid.line, 6); return false; }
      this.interiorStore.wallet = paid.wallet;
      this.loot.stats.bought++;
      this.loot.stats.spentRs += good.price;
      this.inventory.add({ id: good.id, kind: good.kind, label: good.label, qty: 1, weight: good.weight });
      this.showNotice(`Bought ${good.label} at ${trade.placeName} — Rs ${good.price}. Wallet: Rs ${paid.wallet.toLocaleString('en-IN')}.`, 6);
      return true;
    }
    const sellable = this.inventory.items.filter(isSellable);
    if (!sellable.length) { this.catalogue = null; return false; }
    const item = sellable[this.catalogue.index % sellable.length];
    const value = sellValue(item);
    const removed = this.inventory.remove(item.id, 1);
    if (!removed) return false;
    const { wallet, added } = earn(this.interiorStore.wallet, value);
    this.interiorStore.wallet = wallet;
    this.loot.stats.sold++;
    this.loot.stats.earnedRs += added;
    this.showNotice(`Sold ${item.label} at ${trade.placeName} — Rs ${added}. Wallet: Rs ${wallet.toLocaleString('en-IN')}.`, 6);
    return true;
  }

  /** M gives food/drink/a found parcel to the nearest person;
   *  Shift+M gives Rs 50. Nobody nearby = nothing given. */
  giveToNpc(money: boolean): boolean {
    if (this.mode !== 'walk') return false;
    const act = this.activeInterior;
    const occupantNear = !!(act && this.insideInterior && act.layout.occupants.length);
    if (!occupantNear && !this.talkPromptText) {
      this.showNotice('Nobody close enough to give to — walk up to someone first.');
      return false;
    }
    if (money) {
      const paid = spend(this.interiorStore.wallet, GIVE_MONEY_RS);
      if (!paid.ok) { this.showNotice(paid.line, 6); return false; }
      this.interiorStore.wallet = paid.wallet;
      this.loot.stats.given++;
      this.loot.stats.spentRs += GIVE_MONEY_RS;
      this.talkMessage = giveMoneyReaction();
      this.talkMessageT = 4.5;
      this.showNotice(`You give Rs ${GIVE_MONEY_RS}. Wallet: Rs ${paid.wallet.toLocaleString('en-IN')}.`);
      return true;
    }
    const item = this.inventory.items.find(isGiveable);
    if (!item) {
      this.showNotice('Nothing to give — food, drink or a wrapped parcel works (Shift+M gives Rs 50).');
      return false;
    }
    this.inventory.remove(item.id, 1);
    this.loot.stats.given++;
    this.talkMessage = giveReaction(item);
    this.talkMessageT = 4.5;
    this.showNotice(`You give the ${item.label.toLowerCase()}.`);
    return true;
  }

  /** Shift+P stores the first storable item in your open trunk. */
  storeToTrunk(): boolean {
    if (!this.nearOwnParked(9) || !this.parkedDrive) {
      this.showNotice('Walk up to your parked vehicle to use its trunk.');
      return false;
    }
    if (!this.parkedDrive.title.trunkOpen) {
      this.showNotice('Open the trunk first (U).');
      return false;
    }
    const item = this.inventory.items.find((i) =>
      !['wallet', 'document', 'phone'].includes(i.kind) && i.id !== 'parcel'
      && i.id !== this.parkedDrive!.title.keyId);
    if (!item) { this.showNotice('Nothing storable in your pack.'); return false; }
    const result = transferItem(this.inventory.items, this.loot.trunk, item.id, 1,
      trunkCapFor(this.parkedDrive.kind), 'Trunk');
    this.syncTrunkKg();
    this.showNotice(result.ok ? `${result.line} Trunk: ${this.trunkContentsLine()}` : result.line);
    return result.ok;
  }

  /** J in drive mode: take from the glovebox; Shift+J stores. */
  gloveboxTransfer(store: boolean): boolean {
    if (this.mode !== 'drive' || !this.entry) return false;
    if (this.car && Math.abs(this.car.speed) > 0.5) {
      this.showNotice('Stop before opening the glovebox.');
      return false;
    }
    if (store) {
      const item = this.inventory.items.find((i) =>
        !['wallet', 'document', 'phone'].includes(i.kind) && i.id !== 'parcel');
      if (!item) { this.showNotice('Nothing storable in your pack.'); return false; }
      const result = transferItem(this.inventory.items, this.loot.glovebox,
        item.id, 1, { ...GLOVEBOX_CAP }, 'Glovebox');
      this.showNotice(result.ok
        ? `${result.line} Glovebox: ${this.loot.glovebox.map((i) => i.label).join(', ')}`
        : result.line);
      return result.ok;
    }
    if (!this.loot.glovebox.length) {
      this.showNotice('Glovebox is empty — Shift+J stores something in it.');
      return false;
    }
    const result = transferItem(this.loot.glovebox, this.inventory.items,
      this.loot.glovebox[0].id, 1, { kg: INVENTORY_CAPACITY_KG }, 'Inventory');
    this.showNotice(result.line);
    return result.ok;
  }

  private syncWorldItemMesh() {
    if (!this.worldItemMesh) return;
    const m = new THREE.Matrix4();
    const colour = new THREE.Color();
    this.worldItems.forEach((w, i) => {
      const scale = w.taken ? 0 : Math.min(1.4, 0.7 + w.item.weight * 0.12);
      m.makeRotationY(i * 0.7).scale(new THREE.Vector3(scale, scale, scale))
        .setPosition(w.x, 0.26 * scale, w.z);
      this.worldItemMesh!.setMatrixAt(i, m);
      colour.set(w.item.kind === 'food' ? '#b45309'
        : w.item.kind === 'parcel' ? '#c9b18c' : '#8a6a4a');
      this.worldItemMesh!.setColorAt(i, colour);
    });
    this.worldItemMesh.instanceMatrix.needsUpdate = true;
    if (this.worldItemMesh.instanceColor) this.worldItemMesh.instanceColor.needsUpdate = true;
    this.worldItemMesh.visible = this.mode === 'walk';
  }

  /** Round 79 test/QC + inventory-overlay view. */
  debugLoot() {
    return {
      looted: this.loot.looted.size,
      trunk: this.loot.trunk.map((i) => `${i.id}×${i.qty}`),
      glovebox: this.loot.glovebox.map((i) => `${i.id}×${i.qty}`),
      carried: this.loot.carried?.item.id ?? null,
      searching: !!this.search,
      searchProgress: this.search?.session.progress ?? 0,
      worldItems: this.worldItems.filter((w) => !w.taken).length,
      stats: { ...this.loot.stats },
    };
  }

  /** Destructible props at real market/shop places (parametric
   *  kerbside placement, flagged in QC). Buildings never break. */
  setPropSpots(spots: { x: number; z: number }[]) {
    for (const mesh of Object.values(this.propMeshes)) {
      if (mesh) {
        this.propGroup.remove(mesh); mesh.geometry.dispose();
        // Stage 8: materials leaked on every prop-spot refresh.
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
        mesh.dispose();
      }
    }
    this.propMeshes = {};
    this.props = [];
    // Round 83: the full destructible set beside the same real
    // market/shop places (parametric kerbside offsets, QC-flagged;
    // sign boards plain — no invented lettering). One instanced
    // mesh per kind, explore mode only (bench pays nothing).
    const PROP_CYCLE: DestructibleKind[] = [
      'crate', 'pot', 'cone', 'crate', 'barrier', 'bollard',
      'signPole', 'awning', 'bush', 'fence', 'haystack', 'pot',
    ];
    const placed = spots.slice(0, 36).map((spot, i) => ({
      kind: PROP_CYCLE[i % PROP_CYCLE.length],
      x: spot.x + ((i * 37) % 13) - 6,
      z: spot.z + ((i * 53) % 13) - 6,
      yaw: (i * 0.7) % Math.PI,
    }));
    const crateGeo = mergeGeometries([
      new THREE.BoxGeometry(0.62, 0.62, 0.62).translate(0, 0.31, 0),
      new THREE.BoxGeometry(0.5, 0.5, 0.5).rotateY(0.4).translate(0, 0.87, 0),
    ])!;
    const barrierGeo = mergeGeometries([
      new THREE.BoxGeometry(1.7, 0.32, 0.08).translate(0, 0.72, 0),
      new THREE.BoxGeometry(0.08, 0.72, 0.08).translate(-0.72, 0.36, 0),
      new THREE.BoxGeometry(0.08, 0.72, 0.08).translate(0.72, 0.36, 0),
    ])!;
    const potGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.17, 0.24, 0.42, 9).translate(0, 0.21, 0),
      new THREE.CylinderGeometry(0.2, 0.17, 0.1, 9).translate(0, 0.47, 0),
      new THREE.CylinderGeometry(0.14, 0.19, 0.34, 9).translate(0.34, 0.17, 0.12),
    ])!;
    const coneGeo = mergeGeometries([
      new THREE.ConeGeometry(0.19, 0.55, 10).translate(0, 0.3, 0),
      new THREE.BoxGeometry(0.36, 0.05, 0.36).translate(0, 0.025, 0),
    ])!;
    const bollardGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.09, 0.1, 0.78, 9).translate(0, 0.39, 0),
      new THREE.CylinderGeometry(0.095, 0.095, 0.12, 9).translate(0, 0.62, 0),
    ])!;
    const signPoleGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.045, 0.045, 2.5, 7).translate(0, 1.25, 0),
      new THREE.BoxGeometry(0.85, 0.55, 0.05).translate(0, 2.15, 0),
    ])!;
    const awningGeo = mergeGeometries([
      new THREE.BoxGeometry(2.3, 0.06, 1.5).rotateX(0.32).translate(0, 2.25, 0),
      new THREE.BoxGeometry(0.07, 2.1, 0.07).translate(-1.05, 1.05, 0.6),
      new THREE.BoxGeometry(0.07, 2.1, 0.07).translate(1.05, 1.05, 0.6),
      new THREE.BoxGeometry(2.1, 0.75, 0.9).translate(0, 0.38, 0),
    ])!;
    const fenceGeo = mergeGeometries([
      new THREE.BoxGeometry(2.2, 0.09, 0.05).translate(0, 0.85, 0),
      new THREE.BoxGeometry(2.2, 0.09, 0.05).translate(0, 0.45, 0),
      new THREE.BoxGeometry(0.09, 1.0, 0.09).translate(-1.0, 0.5, 0),
      new THREE.BoxGeometry(0.09, 1.0, 0.09).translate(0, 0.5, 0),
      new THREE.BoxGeometry(0.09, 1.0, 0.09).translate(1.0, 0.5, 0),
    ])!;
    const haystackGeo = mergeGeometries([
      new THREE.ConeGeometry(0.95, 1.7, 10).translate(0, 0.85, 0),
      new THREE.CylinderGeometry(0.95, 1.02, 0.35, 10).translate(0, 0.17, 0),
    ])!;
    const bushGeo = mergeGeometries([
      new THREE.OctahedronGeometry(0.62, 0).scale(1, 0.82, 1).translate(0, 0.52, 0),
      new THREE.OctahedronGeometry(0.42, 0).translate(0.42, 0.4, 0.2),
    ])!;
    const geos: Partial<Record<DestructibleKind, THREE.BufferGeometry>> = {
      crate: crateGeo, barrier: barrierGeo, pot: potGeo, cone: coneGeo,
      bollard: bollardGeo, signPole: signPoleGeo, awning: awningGeo,
      fence: fenceGeo, haystack: haystackGeo, bush: bushGeo,
    };
    const std = (color: string, roughness = 0.9) =>
      new THREE.MeshStandardMaterial({ color, roughness });
    const mats: Partial<Record<DestructibleKind, THREE.Material>> = {
      crate: std('#9a743f', 0.92), barrier: std('#c8cdd2', 0.7),
      pot: std('#a85f3d', 0.95), cone: std('#d96a28', 0.8),
      bollard: std('#5d646b', 0.6), signPole: std('#7d8894', 0.65),
      awning: std('#b8563f', 0.95), fence: std('#8a6f4d', 0.95),
      haystack: std('#c2a355', 1), bush: std('#4d7a35', 1),
    };
    // Round 79: pick-up world items beside the same real market/
    // shop places (parametric kerbside offsets like the props,
    // QC-flagged). One instanced mesh, visible only in walk mode
    // so the map bench pays nothing.
    if (this.worldItemMesh) {
      this.propGroup.remove(this.worldItemMesh);
      this.worldItemMesh.geometry.dispose();
      (this.worldItemMesh.material as THREE.Material).dispose();
      this.worldItemMesh.dispose();
      this.worldItemMesh = null;
    }
    const worldKinds: InventoryItem[] = [
      { id: 'goods-crate', kind: 'tool', label: 'Goods crate', qty: 1, weight: 6 },
      { id: 'travel-bag', kind: 'tool', label: 'Travel bag', qty: 1, weight: 3 },
      { id: 'rope-coil', kind: 'tool', label: 'Rope coil', qty: 1, weight: 1.1 },
      { id: 'found-parcel', kind: 'parcel', label: 'Wrapped parcel', qty: 1, weight: 1.2 },
      { id: 'rice-sack', kind: 'food', label: 'Rice sack', qty: 1, weight: 5 },
      { id: 'water-bottle', kind: 'drink', label: 'Water bottle', qty: 1, weight: 0.6 },
    ];
    this.worldItems = spots.slice(0, 12).map((spot, i) => ({
      item: { ...worldKinds[i % worldKinds.length] },
      x: spot.x + ((i * 41) % 11) - 5,
      z: spot.z + ((i * 59) % 11) - 5,
      taken: false,
    }));
    if (this.worldItems.length) {
      this.worldItemMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.55, 0.52, 0.55),
        new THREE.MeshStandardMaterial({ roughness: 0.92 }),
        this.worldItems.length);
      this.worldItemMesh.castShadow = true;
      this.worldItemMesh.name = 'round79-world-items';
      this.propGroup.add(this.worldItemMesh);
      this.syncWorldItemMesh();
    }
    for (const kind of Object.keys(geos) as DestructibleKind[]) {
      const mine = placed.filter((p) => p.kind === kind);
      if (!mine.length) { geos[kind]?.dispose(); mats[kind]?.dispose(); continue; }
      const mesh = new THREE.InstancedMesh(geos[kind]!, mats[kind]!, mine.length);
      mesh.castShadow = true;
      mesh.name = `phase6-props-${kind}`;
      this.propGroup.add(mesh);
      this.propMeshes[kind] = mesh;
      mine.forEach((p, slot) => {
        const prop = { kind, slot, x: p.x, z: p.z, yaw: p.yaw, broken: 0, env: new DestructibleState(kind) };
        this.props.push(prop);
        this.setPropMatrix(prop);
      });
    }
  }

  /** One instanced matrix per prop from its Round 83 tumble
   *  state: slide offset, tip toward the fall direction, shake
   *  wobble for bushes; set right again on respawn. */
  private setPropMatrix(prop: { kind: DestructibleKind; slot: number; x: number; z: number; yaw: number; env: DestructibleState }) {
    const mesh = this.propMeshes[prop.kind];
    if (!mesh) return;
    const env = prop.env;
    const shakeWobble = env.shake > 0
      ? Math.sin(this.envTime * 26 + prop.x) * 0.09 * env.shake : 0;
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(
        Math.cos(env.fallYaw) * env.tilt + shakeWobble,
        prop.yaw,
        -Math.sin(env.fallYaw) * env.tilt + shakeWobble * 0.6, 'YXZ'))
      .setPosition(prop.x + env.dx, env.dy + (env.down ? 0.1 : 0), prop.z + env.dz);
    mesh.setMatrixAt(prop.slot, m);
    mesh.instanceMatrix.needsUpdate = true;
  }

  private removePolice() {
    if (!this.police) return;
    this.scene.remove(this.police.group);
    this.police.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      // Stage 8: police vehicle materials leaked per pursuit.
      if (mesh.material) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
    });
    this.police = null;
  }

  /** Wanted-state police pursuit: one patrol car closes in,
   *  light bar flashing; stopping for them pays the fine and
   *  clears the heat. They never ram or harm anyone. */
  private updatePolice(dt: number) {
    const level = wantedLevel(this.wanted);
    const player = this.position;
    if (level <= 0 || !player || !['walk', 'drive', 'race', 'bike', 'tuktuk'].includes(this.mode)) {
      if (level <= 0) this.removePolice();
      return;
    }
    if (!this.police) {
      // Round 78: pursuit uses the plain-marked emergency model
      // (light bar + plain stripe, no invented livery text).
      const group = createDriveVehicle('emergency');
      const lamps = group.userData.lightBar as { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
      const angle = Math.random() * Math.PI * 2;
      const x = player.x + Math.cos(angle) * 42;
      const z = player.z + Math.sin(angle) * 42;
      group.position.set(x, 0, z);
      this.scene.add(group);
      this.police = { group, x, z, yaw: 0, speed: 0, red: lamps.red, blue: lamps.blue, stopT: 0 };
      this.showNotice('Police are coming — stop to pay the fine, or lose them.', 5);
    }
    const p = this.police;
    const dx = player.x - p.x, dz = player.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 240) {
      // Lost sight: reposition far behind rather than teleporting in.
      const angle = Math.atan2(dz, dx) + Math.PI;
      p.x = player.x + Math.cos(angle) * 90;
      p.z = player.z + Math.sin(angle) * 90;
    }
    const targetYaw = Math.atan2(-dx, -dz);
    let turn = targetYaw - p.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    p.yaw += THREE.MathUtils.clamp(turn, -1.7 * dt, 1.7 * dt);
    const topSpeed = 13 + level * 3.5;
    const desired = dist > 9 ? topSpeed : dist > 5 ? 4 : 0;
    p.speed = THREE.MathUtils.damp(p.speed, desired, 1.6, dt);
    p.x += -Math.sin(p.yaw) * p.speed * dt;
    p.z += -Math.cos(p.yaw) * p.speed * dt;
    p.group.position.set(p.x, this.roadSurface(new THREE.Vector3(p.x, 0, p.z)).height, p.z);
    p.group.rotation.set(0, p.yaw, 0);
    const flash = Math.sin(performance.now() / 130) > 0;
    p.red.emissiveIntensity = flash ? 3.2 : 0.25;
    p.blue.emissiveIntensity = flash ? 0.25 : 3.2;
    const playerSpeed = this.mode === 'drive' || this.mode === 'race'
      ? Math.abs(this.car?.speed ?? 0) : this.mode === 'walk' ? 1 : 6;
    if (dist < 8 && playerSpeed < 1.2) {
      p.stopT += dt;
      if (p.stopT > 1.6) {
        const fine = wantedFine(this.wanted);
        const paid = Math.min(fine, this.interiorStore.wallet);
        this.interiorStore.wallet -= paid;
        clearWanted(this.wanted);
        this.removePolice();
        // Round 80 unified recovery: settle at the nearest real
        // police/office place; the vehicle stays where it stopped
        // (main.ts marks it with the waypoint). Nobody is harmed.
        const station = this.findPlace?.('police', player.x, player.z) ?? null;
        if (station && Math.hypot(station.x - player.x, station.z - player.z) > 25) {
          const vx = player.x, vz = player.z;
          this.respawnAt(station.x, station.z,
            `Police stopped you. Fine Rs ${paid}${paid < fine ? ' (all you had)' : ''}. You settle it at ${station.name} and walk out. Wallet: Rs ${this.interiorStore.wallet}.`);
          this.onRecovery?.('arrest', station.name, vx, vz);
        } else {
          this.showNotice(`Police stopped you. Fine Rs ${paid}${paid < fine ? ' (all you had)' : ''}. Wallet: Rs ${this.interiorStore.wallet}. Drive carefully.`, 7);
          this.onRecovery?.('arrest', station?.name ?? null, player.x, player.z);
        }
      }
    } else p.stopT = 0;
  }

  /** §27 save snapshot (hour + greetings supplied by CityScene). */
  snapshotSave(hour: number, greetings: number[]): SaveGame {
    const player = this.position;
    const vehicle = this.mode === 'drive' && this.entry && this.car
      ? { kind: this.entry.vehicle.kind, x: this.car.position.x, z: this.car.position.z, yaw: this.car.yaw, damage: this.damageState, owned: this.vehicleOwned, title: { ...this.title, alarmT: 0, trunkOpen: false } }
      : this.parkedDrive
        ? { kind: this.parkedDrive.kind, x: this.parkedDrive.x, z: this.parkedDrive.z, yaw: this.parkedDrive.yaw, damage: this.parkedDrive.damage, owned: this.parkedDrive.owned, title: { ...this.parkedDrive.title, alarmT: 0, trunkOpen: false } }
        : null;
    return {
      version: 1,
      savedAt: Date.now(),
      player: {
        x: player?.x ?? 0, z: player?.z ?? 0,
        yaw: this.mode === 'walk' ? this.yaw : this.car?.yaw ?? 0,
        mode: this.mode,
      },
      vehicle,
      interiors: this.interiorStore.serialize(),
      inventory: this.inventory.serialize(),
      wallet: this.interiorStore.wallet,
      wantedHeat: this.wanted.heat,
      hour,
      greetings,
      errand: this.errand,
      loot: this.loot.serialize(),
      game: null,
      stats: { ...this.stats },
    };
  }

  /** Stage 8: load/new-game from ANY mode (the I overlay opens in
   *  helicopter/ride/drive too). Previously applySave flipped mode to
   *  'walk' but left helicopter/flight/ride alive, so update() kept
   *  flying the helicopter while supposedly on foot. Clears every
   *  transport, cockpit, interior seat and stale vehicle mesh. */
  private clearTransportForLoad() {
    this.helicopter = null; this.aircraft = null; this.ride = null;
    this.parkedAircraft = {}; this.aircraftDamageState = {};
    for (const mesh of this.aircraftMeshes.values()) this.disposeObject(mesh);
    this.aircraftMeshes.clear();
    this.entry = null; this.car = null; this.parkedHeli = null;
    this.disposeObject(this.cockpit); this.cockpit = null;
    if (this.rotorWash) this.rotorWash.points.visible = false;
    this.onRotorWash?.(0, 0, 13, 0);
    if (this.activeInterior) { this.activeInterior.view.dispose(); this.objects.remove(this.activeInterior.view.group); this.activeInterior = null; }
    if (this.doorView) { this.doorView.view.dispose(); this.objects.remove(this.doorView.view.group); this.doorView = null; }
    this.insideInterior = false; this.interiorGround = 0; this.seatedAt = null;
    this.disposeObject(this.vehicle); this.vehicle = null;
    this.disposeObject(this.parkedMesh); this.parkedMesh = null;
    this.disposeObject(this.occupantFigure); this.occupantFigure = null;
    this.resetSwimClimb();
    this.keys.clear();
    if (!this.walker) {
      { const body = this.buildPlayerBody(); if (body) { this.walkerBody = body; this.walker = body.root; } else this.walker = createWalker(); }
      this.objects.add(this.walker);
    }
  }

  /** Restore a save consistently: doors/keys/wallet, inventory,
   *  wanted heat, errand, parked vehicle with its damage, and
   *  the player on foot at the saved spot (beside the vehicle
   *  when they saved while driving — never mid-transition). */
  applySave(save: SaveGame): void {
    this.resetEnv(); // props set right, decals cleared on load
    this.interiorStore.restore(save.interiors);
    this.interiorStore.wallet = save.wallet;
    this.inventory.items = Inventory.restore(save.inventory).items;
    this.wanted.heat = save.wantedHeat;
    this.wanted.sinceOffense = 999;
    this.errand = save.errand && save.errand.state !== 'done' ? save.errand : null;
    const restoredLoot = LootState.restore(save.loot);
    this.loot.reset();
    restoredLoot.looted.forEach((id) => this.loot.looted.add(id));
    this.loot.trunk = restoredLoot.trunk;
    this.loot.glovebox = restoredLoot.glovebox;
    this.loot.carried = restoredLoot.carried;
    this.loot.stats = restoredLoot.stats;
    this.search = null;
    this.catalogue = null;
    this.syncTrunkKg();
    this.stats.errandsDone = save.stats.errandsDone;
    this.stats.repairs = save.stats.repairs;
    this.stats.explosions = save.stats.explosions;
    this.removePolice();
    this.clearTransportForLoad();
    if (save.vehicle) {
      // Round 78: restore the ownership title (locked/rented/
      // key); legacy owned saves synthesize an owned title.
      const title = restoreTitle(save.vehicle.title, save.vehicle.kind);
      if (title.ownership === 'none' && save.vehicle.owned) {
        title.ownership = 'owned';
        title.keyId = `vehicle-key-${save.vehicle.kind}`;
      }
      this.title = title;
      this.parkedDrive = {
        kind: save.vehicle.kind, x: save.vehicle.x, z: save.vehicle.z,
        yaw: save.vehicle.yaw, damage: save.vehicle.damage,
        owned: title.ownership !== 'none', title,
      };
      this.damageState = save.vehicle.damage;
      this.vehicleOwned = title.ownership !== 'none';
      this.gearbox = freshGearbox();
      this.indicator = 0;
      this.trunkAnim = 0;
      this.vehicle = createDriveVehicle(save.vehicle.kind);
      this.vehicle.position.set(save.vehicle.x,
        this.roadSurface(new THREE.Vector3(save.vehicle.x, 0, save.vehicle.z)).height,
        save.vehicle.z);
      this.vehicle.rotation.set(0, save.vehicle.yaw, 0);
      applyDamageVisual(this.vehicle, save.vehicle.damage);
      this.objects.add(this.vehicle);
    } else {
      // Stage 8: no-vehicle save removes the old vehicle mesh too
      // (clearTransportForLoad disposed it; it used to linger stale).
      this.parkedDrive = null;
    }
    this.mode = 'walk';
    const px = save.vehicle && save.player.mode === 'drive'
      ? save.vehicle.x + 2.4 : save.player.x;
    const pz = save.vehicle && save.player.mode === 'drive'
      ? save.vehicle.z + 2.4 : save.player.z;
    this.walkEye = new THREE.Vector3(px, EYE_HEIGHT, pz);
    this.camera.position.copy(this.walkEye);
    this.yaw = save.player.yaw;
    this.lookYaw = this.yaw; this.lookPitch = -0.06; this.pitch = -0.06;
    this.walkView = 'first'; this.walkSnap = true;
    if (this.walker) this.walker.visible = false;
    this.showNotice(this.errand
      ? `Game loaded. Errand restored: ${this.errand.kind === 'delivery' ? 'deliver to' : 'taxi to'} ${this.errand.state === 'pickup' ? this.errand.fromName : this.errand.toName} — follow the amber marker.`
      : 'Game loaded. Your vehicle, keys, wallet and errands are as you left them.', 6);
  }

  /** New game: reset every Phase 6 + Phase 4 persistent state. */
  newGame(): void {
    this.resetEnv();
    this.interiorStore.reset();
    this.loot.reset();
    this.search = null;
    this.catalogue = null;
    this.inventory.items = new Inventory().items;
    clearWanted(this.wanted);
    this.wanted.offenses = 0;
    this.damageState = freshDamage();
    this.vehicleOwned = false;
    this.title = freshTitle('car');
    this.gearbox = freshGearbox();
    this.indicator = 0;
    this.parkedDrive = null;
    this.errand = null;
    this.stats.errandsDone = 0;
    this.stats.repairs = 0;
    this.stats.explosions = 0;
    this.removePolice();
    this.fx.clearScorch();
    // Stage 8: reset from any mode, not just walk — driving/flying
    // state must not survive a new game with reset damage/errand.
    if (this.mode !== 'map') {
      const at = this.position?.clone();
      this.clearTransportForLoad();
      this.mode = 'walk';
      if (at) { this.walkEye = new THREE.Vector3(at.x, EYE_HEIGHT, at.z); this.camera.position.copy(this.walkEye); }
      this.walkView = 'first'; this.walkSnap = true;
      if (this.walker) this.walker.visible = false;
    }
    this.showNotice('New game started. Wallet Rs 500 — good luck in Mahendranagar.', 6);
  }

  /** Phase 6 test/QC view. */
  debugPhase6() {
    return {
      health: this.damageState.health,
      burnt: this.damageState.burnt,
      wantedLevel: wantedLevel(this.wanted),
      heat: this.wanted.heat,
      police: !!this.police,
      errand: this.errand ? `${this.errand.kind}:${this.errand.state}` : null,
      inventory: this.inventory.items.map((i) => i.id),
      wallet: this.interiorStore.wallet,
      props: this.props.length,
      propsBroken: this.props.filter((p) => p.broken > 0).length,
    };
  }

  stop() {
    if(document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    this.keys.clear();this.cyclic={forward:0,lateral:0};this.walkAxes={forward:0,lateral:0};this.rideAxes={forward:0,lateral:0};this.walkVelocity.set(0,0,0);this.walkTurnRate=0;this.mode='map';this.driveHud=null;
    this.walkerBody?.dispose();
    this.walkerBody=null;
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
    this.objects.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material){if(Array.isArray(m.material))m.material.forEach(x=>materials.add(x));else materials.add(m.material);}});
    this.cockpit?.userData.dispose?.();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.objects.clear();
    this.errandPin.hide();this.search=null;this.lootPromptText='';this.offerShown=false;this.workshopProbe=null;
    if(this.carriedMesh)this.carriedMesh.visible=false;
    if(this.worldItemMesh)this.worldItemMesh.visible=false;
    this.propGroup.visible=false;
    this.talkPromptText='';this.talkMessage='';this.talkMessageT=0;this.jumpY=0;this.jumpVy=0;this.crouched=false;
    this.resetSwimClimb();
    this.resetEnv();
    if(this.activeInterior){this.activeInterior.view.dispose();this.activeInterior=null;}
    if(this.doorView){this.doorView.view.dispose();this.doorView=null;}
    this.interiorPromptText='';this.insideInterior=false;this.interiorGround=0;this.seatedAt=null;
    this.vehicle=null;this.parkedMesh=null;this.cockpit=null;this.helicopter=null;this.rotorWash=null;this.aircraft=null;this.aircraftMeshes.clear();this.car=null;this.ride=null;this.walker=null;this.walkEye=null;this.route=[];this.distances=[];this.roadSegments=[];this.footprintCells.clear();this.roadCells.clear();this.waterPolygons=[];this.waterPolyCells.clear();this.waterSegments=[];this.waterSegCells.clear();this.buildingFootprintCount=0;this.walkGroundY=0;this.rideCameraYaw=0;this.rideCameraHeight=0;this.entry=null;this.occupantFigure=null;this.vehiclePromptText='';
    // Phase 6: parked vehicle + damage/wanted/inventory/errand
    // persist across modes (the model is rebuilt on walk start).
    this.removePolice();
    if(this.saved){this.camera.position.copy(this.saved.position);this.controls.target.copy(this.saved.target);this.camera.near=this.saved.near;this.camera.fov=this.saved.fov;this.camera.updateProjectionMatrix();this.saved=null;}
    this.controls.enabled=true;this.controls.update();
  }
  dispose(){
    this.stop();this.abort.abort();
    this.scene.remove(this.objects);this.scene.remove(this.errandPin.group);
    if(this.splashPoints){this.scene.remove(this.splashPoints);this.splashPoints.geometry.dispose();(this.splashPoints.material as THREE.Material).dispose();this.splashPoints=null;}
    this.scene.remove(this.fx.group);this.scene.remove(this.propGroup);
    this.scene.remove(this.envFx.group);this.envFx.dispose();
    this.fx.dispose();
    // Stage 8: pin + prop instanced meshes own GPU resources too.
    this.errandPin.group.traverse((o)=>{const m=o as THREE.Mesh;if(m.geometry)m.geometry.dispose();if(m.material)(Array.isArray(m.material)?m.material:[m.material]).forEach((x)=>x.dispose());});
    for(const mesh of Object.values(this.propMeshes)){if(mesh){mesh.geometry.dispose();(Array.isArray(mesh.material)?mesh.material:[mesh.material]).forEach((x)=>x.dispose());mesh.dispose();}}
    this.propMeshes={};this.props=[];this.dropped=[];
  }
}
