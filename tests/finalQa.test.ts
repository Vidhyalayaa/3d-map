/**
 * Round 84 — Milestone 10 final QA: full-experience probes +
 * regression tests for every defect fixed this round.
 * Pure/headless where possible (existing bench/test patterns);
 * the live boot/menu/GLSL/bench flow is verified separately via
 * vite preview + bench/run.cjs (see MASTER-R84-FINAL-QA-QC.md).
 */
import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';
import { Explore } from '../src/scene/explore';
import {
  acceptMission, completeMission, freshGameState, freshMission, menuTransition,
  MISSION_DEFS, recoveryFor, remapBinding, restoreGameState, sanitizeSettings,
  scheduleEvent, skillLevel, skillRewardBonus, swimPaceFactor, tickEvent,
  tickMissions, mapToWorld, worldToMap, waypointInfo, worldPausedFor,
} from '../src/scene/gameSystems';
import {
  addOffense, applyImpact, freshDamage, freshWanted, Inventory, parseSave,
  readSave, repairCost, serializeSave, tickDamage, tickWanted, wantedFine,
  wantedLevel, writeSave, type SaveGame, type SaveStorage,
} from '../src/scene/damage';
import {
  acquireVehicle, blinkAt, entryLegality, freshGearbox, freshTitle, gearLabel,
  restoreTitle, rpm01, setLocked, setSelector, setTrunkOpen, theftHeat,
  trunkCanStore, updateGearbox,
} from '../src/scene/vehicleSystems';
import { DRIVE_PROFILES, VehicleEntry, type DriveKind } from '../src/scene/vehicleDrive';
import { earn, spend, transferItem, containerContents, goodsFor, venueOpen } from '../src/scene/lootEconomy';
import { WeatherSystem, WEATHER_STATES, FLASH_PEAK_CAP } from '../src/scene/weather';
import { AircraftPhysics, rotationSpeed, AIRCRAFT_SPECS } from '../src/scene/aircraftPhysics';
import { HelicopterPhysics } from '../src/scene/helicopterPhysics';
import { SwimState, WaterIndex, LadderClimb, findMantle } from '../src/scene/swimClimb';
import { FootprintPool, TireMarkPool, DestructibleState } from '../src/scene/envInteractions';
import { dayPlanFor, planAt, reactionFor, chooseShelter } from '../src/scene/npcLife';
import { spatialGain, spatialPan, worldGains, dynamicGains, SILENT_STATE } from '../src/scene/worldAudio';
import { presetFor, QUALITY_PRESETS } from '../src/scene/qualityPresets';
import { GroundContact } from '../src/scene/groundContact';

const KINDS = Object.keys(DRIVE_PROFILES) as DriveKind[];
const finite = (v: number) => expect(Number.isFinite(v)).toBe(true);

describe('R84 defect regressions (found by QA probes)', () => {
  it('NaN wallet cannot buy/rent a vehicle for free', () => {
    for (const kind of KINDS) {
      expect(acquireVehicle(kind, 'buy', NaN, 'Shop', 0).ok).toBe(false);
      expect(acquireVehicle(kind, 'rent', NaN, 'Shop', NaN).ok).toBe(false);
      expect(acquireVehicle(kind, 'rent', 10_000_000, 'Shop', NaN).title?.rentUntil)
        .toBe(24 * 3600 * 1000);
    }
  });

  it('inventory rejects NaN/negative qty and weight; remove cannot grow a stack', () => {
    const inv = new Inventory(false);
    inv.add({ id: 'a', kind: 'tool', label: 'A', qty: NaN, weight: 1 });
    inv.add({ id: 'b', kind: 'tool', label: 'B', qty: -3, weight: 1 });
    inv.add({ id: 'c', kind: 'tool', label: 'C', qty: 2, weight: NaN });
    expect(inv.find('a')).toBeUndefined();
    expect(inv.find('b')).toBeUndefined();
    finite(inv.weightKg);
    expect(inv.remove('c', -5)).toBeNull();
    expect(inv.find('c')!.qty).toBe(2);
    expect(inv.remove('c', NaN)).toBeNull();
    expect(inv.find('c')!.qty).toBe(2);
  });

  it('transfer with NaN qty corrupts neither stack', () => {
    const from = [{ id: 'x', kind: 'food' as const, label: 'X', qty: 3, weight: 1 }];
    const to: typeof from = [];
    expect(transferItem(from, to, 'x', NaN, { kg: 10 }, 'Trunk').ok).toBe(false);
    expect(from[0].qty).toBe(3);
    expect(to).toHaveLength(0);
  });

  it('skill level/bonus/swim pace are finite for NaN xp', () => {
    expect(skillLevel(NaN)).toBe(1);
    finite(skillRewardBonus(NaN));
    finite(swimPaceFactor(NaN));
    expect(skillLevel(100000)).toBe(10);
  });

  it('damage/wanted survive NaN and negative dt without poisoning', () => {
    const d = freshDamage();
    const r = applyImpact(d, { closingSpeed: NaN, massRatio: NaN, localX: 0, localZ: -1 });
    expect(r.healthLost).toBe(0);
    finite(d.health);
    applyImpact(d, { closingSpeed: 14, massRatio: 4, localX: 0, localZ: -14 });
    finite(d.health);
    finite(repairCost(d));
    d.fire = 0.5;
    const health = d.health;
    expect(tickDamage(d, -10)).toBeNull();
    expect(tickDamage(d, NaN)).toBeNull();
    expect(d.health).toBe(health);
    const w = freshWanted();
    addOffense(w, 'theft');
    tickWanted(w, NaN);
    tickWanted(w, -100);
    finite(w.heat);
    expect(wantedLevel(w)).toBe(1);
    finite(wantedFine(w));
    w.heat = NaN;
    tickWanted(w, 1);
    finite(w.heat);
  });

  it('recovery fee is finite for NaN wallet/fine (hospital + arrest)', () => {
    for (const kind of ['crash', 'explosion', 'hard-landing', 'arrest'] as const) {
      const r = recoveryFor(kind, NaN, NaN);
      finite(r.fee);
      expect(r.fee).toBeGreaterThanOrEqual(0);
    }
    expect(recoveryFor('arrest', 100, 4000).fee).toBe(100);
  });

  it('menu transition tolerates an unknown action', () => {
    const state = { screen: 'main' as const, returnTo: 'main' as const, slotMode: 'load' as const };
    expect(menuTransition(state, { type: 'bogus' } as never)).toBe(state);
  });

  it('spatial pan is finite for NaN offsets', () => {
    expect(spatialPan(NaN, 0, 0)).toBe(0);
    expect(spatialPan(1, 0, NaN)).toBe(0);
    finite(spatialGain(NaN));
  });

  it('tire-mark wheel-chain map stays bounded under unique keys (soak)', () => {
    const pool = new TireMarkPool();
    for (let i = 0; i < 5000; i++) {
      pool.feedWheel(`veh-${i}`, i, 0, 0, { slip: 1, ground: 'asphalt', wet: 0, width: 0.22 });
    }
    const last = (pool as unknown as { last: Map<string, unknown> }).last;
    expect(last.size).toBeLessThanOrEqual(64);
    expect(pool.segments.length).toBeLessThanOrEqual(1400);
  });

  it('destructible props are hidden in map mode, shown while exploring', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    const camera = new PerspectiveCamera(65, 1, 0.15, 20000);
    const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
    const scene = new Scene();
    const explore = new Explore(camera, controls, scene,
      Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement);
    const props = scene.getObjectByName('phase6-destructible-props')!;
    expect(props.visible).toBe(false);
    explore.setPropSpots([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }]);
    expect(props.visible).toBe(false); // bench/map pays no draw calls
    const bbox = { south: 28.96, west: 80.17, north: 28.966, east: 80.176 };
    const data = { bbox, roads: [], buildings: [], areas: [], waterways: [], trees: [], pois: [], source: 'test' } as unknown as CityData;
    explore.start('walk', data);
    expect(props.visible).toBe(true);
    explore.stop();
    expect(props.visible).toBe(false);
    explore.dispose();
    vi.unstubAllGlobals();
  });
});

describe('R84 full-experience probes', () => {
  it('menus: main -> settings -> back -> pause/resume, pause state correct', () => {
    let s = menuTransition({ screen: 'none', returnTo: 'none', slotMode: 'load' }, { type: 'open-main' });
    expect(s.screen).toBe('main');
    expect(worldPausedFor(s)).toBe(true);
    s = menuTransition(s, { type: 'open', screen: 'settings' });
    s = menuTransition(s, { type: 'back' });
    expect(s.screen).toBe('main');
    s = menuTransition(s, { type: 'close' });
    expect(worldPausedFor(s)).toBe(false);
    s = menuTransition(s, { type: 'open-pause' });
    expect(s.screen).toBe('pause');
    s = menuTransition(s, { type: 'resume' });
    expect(s.screen).toBe('none');
  });

  it('settings sanitize + remap conflicts refused, valid remap applies', () => {
    const s = sanitizeSettings({ renderScale: 99, masterVolume: NaN, fov: -1 });
    expect(s.renderScale).toBeLessThanOrEqual(2);
    finite(s.masterVolume);
    expect(remapBinding(s, 'forward', 'KeyS').ok).toBe(false); // back's key
    const ok = remapBinding(s, 'forward', 'KeyU');
    expect(ok.ok).toBe(true);
    expect(ok.settings.bindings.forward).toBe('KeyU');
  });

  it('character/progression/missions: accept, complete, fail, tick', () => {
    const g = freshGameState();
    expect(g.missions).toHaveLength(MISSION_DEFS.length);
    const m = freshMission(MISSION_DEFS[0].id);
    const places = [{ name: 'Bazaar', kind: 'market', x: 10, z: 0 }];
    const obs = { mode: 'walk', x: 0, z: 0, altitude: 0, errandsDone: 0, repairs: 0, given: 0, traded: 0, ownership: 'none', swimming: false, distanceM: 0, mapOpened: false, inventoryOpened: false } as never;
    expect(acceptMission([m], m.defId, 5, places, obs).ok).toBe(true);
    expect(m.state).toBe('active');
    const reward = completeMission(m, { ...(obs as object), distanceM: 10000 } as never, g.progression);
    expect(reward).not.toBeNull();
    expect(m.state).toBe('done');
    const timed = MISSION_DEFS.find((d) => d.timeLimitS);
    if (timed) {
      const tm = freshMission(timed.id);
      acceptMission([tm], tm.defId, 5, places, obs);
      tickMissions([tm], -100); // negative dt must not fail/complete it
      expect(tm.state).toBe('active');
    }
  });

  it('world events schedule and expire', () => {
    const places = [{ name: 'Office', kind: 'office', x: 0, z: 0 }];
    const ev = scheduleEvent({ hour: 10, rain: 0.9, wantedLevel: 0, seed: 3, places, player: { x: 0, z: 0 } });
    expect(ev?.kind).toBe('rain-warning');
    let outcome: string | null = null;
    for (let i = 0; i < 1000 && !outcome; i++) outcome = tickEvent(ev!, 1, { x: 9999, z: 9999 });
    expect(outcome).toBe('expired');
  });

  it('map/minimap math round-trips and waypoint bearing is sane', () => {
    const view = { centreX: 100, centreZ: -50, scale: 2, width: 800, height: 600 };
    const [px, py] = worldToMap(view, 123, -456);
    const [x, z] = mapToWorld(view, px, py);
    expect(x).toBeCloseTo(123);
    expect(z).toBeCloseTo(-456);
    const info = waypointInfo({ x: 0, z: 0 }, { x: 30, z: -40 }); // NE
    expect(info.distanceM).toBeCloseTo(50);
    expect(info.bearingDeg).toBeGreaterThan(0);
    expect(info.bearingDeg).toBeLessThan(90);
  });

  it('save slots 1-3 round-trip; old/corrupt saves migrate or reject safely', () => {
    const store = new Map<string, string>();
    const storage: SaveStorage = {
      get: (k) => store.get(k) ?? null,
      set: (k, v) => { store.set(k, v); },
      remove: (k) => { store.delete(k); },
    };
    const save = {
      version: 1, savedAt: 1, player: { x: 5, z: 6, yaw: 0, mode: 'walk' },
      vehicle: null, interiors: null, inventory: [], wallet: 777,
      wantedHeat: 0, hour: 10, greetings: [], errand: null,
      stats: { errandsDone: 0, repairs: 0, explosions: 0 },
    } as SaveGame;
    for (const slot of [1, 2, 3]) {
      expect(writeSave(storage, slot, save)).toBe(true);
      expect(readSave(storage, slot)?.wallet).toBe(777);
    }
    expect(writeSave(storage, 99, save)).toBe(false);
    store.set('kanchanpur-save-1', JSON.stringify({ version: 0, player: { x: 1, z: 2 }, wallet: 42 }));
    expect(readSave(storage, 1)?.wallet).toBe(42); // legacy migration
    expect(parseSave('{corrupt')).toBeNull();
    expect(parseSave(serializeSave(save))?.wallet).toBe(777);
    // R80 game state: old save (no game field) migrates to defaults.
    expect(restoreGameState(undefined).missions).toHaveLength(MISSION_DEFS.length);
    expect(restoreGameState({ progression: { xp: NaN } }).progression.xp).toBe(0);
  });

  it('every vehicle kind: gearbox shifts, indicators blink, trunk/lock rules', () => {
    for (const kind of KINDS) {
      const gb = freshGearbox();
      expect(setSelector(gb, 'D', 0, true)).toBe(true);
      for (let i = 0; i < 600; i++) updateGearbox(gb, kind, 1 / 60, 20, 1, true);
      expect(gb.gear).toBeGreaterThanOrEqual(2);
      expect(gearLabel(gb)).toMatch(/^D\d$/);
      const rpm = rpm01(gb, kind);
      expect(rpm).toBeGreaterThan(0);
      expect(rpm).toBeLessThanOrEqual(1.05);
      const title = freshTitle(kind);
      expect(setLocked(title, true, false)).toBe(false); // no key, no lock
      expect(trunkCanStore(title, NaN)).toBe(false);
      title.locked = true;
      expect(setTrunkOpen(title, true, false)).toBe(false); // locked, no key
      title.locked = false;
      expect(restoreTitle({ kind: 'bogus' }, kind).kind).toBe(kind);
    }
    expect(blinkAt('hazard', 0.1).leftOn).toBe(blinkAt('hazard', 0.1).rightOn);
    expect(theftHeat(entryLegality({ parked: true, locked: true, occupied: false, hasKey: false, seat: 'driver' })))
      .toBeGreaterThan(0);
    expect(new VehicleEntry({ id: 1, kind: 'car', x: 0, z: 0, yaw: 0, speed: 0 } as never)).toBeTruthy();
  });

  it('helicopter takes off and lands gently; aircraft prop+jet rotate, gear/flaps cycle', () => {
    const h = new HelicopterPhysics();
    h.setEngine(true);
    let maxY = 0;
    for (let i = 0; i < 60 * 25; i++) { h.update(1 / 60, { forward: 0, lateral: 0, yaw: 0, lift: 1 }); maxY = Math.max(maxY, h.position.y); }
    expect(maxY).toBeGreaterThan(20);
    expect(h.crashed).toBe(false);
    for (let i = 0; i < 60 * 90 && !h.grounded; i++) {
      const lift = h.position.y > 8 ? -0.55 : -0.18;
      h.update(1 / 60, { forward: 0, lateral: 0, yaw: 0, lift });
    }
    expect(h.grounded).toBe(true);
    expect(h.crashed).toBe(false);

    for (const cls of ['prop', 'jet'] as const) {
      const a = new AircraftPhysics(cls);
      a.setEngine(true);
      let lifted = false;
      for (let i = 0; i < 60 * 60 && !lifted; i++) {
        const pitch = a.airspeed > rotationSpeed(AIRCRAFT_SPECS[cls]) ? 0.7 : 0;
        a.update(1 / 60, { throttle: 1, pitch, roll: 0, yaw: 0 });
        lifted = !a.grounded;
      }
      expect(lifted).toBe(true);
      expect(a.crashed).toBe(false);
      expect(a.setGear(false)).toBe(true);
      expect(a.cycleFlaps()).toBe(0.5);
      for (let i = 0; i < 60 * 6; i++) a.update(1 / 60, { throttle: 0.4, pitch: 0, roll: 0, yaw: 0, level: true });
      expect(a.gearTransit).toBe(0);
      expect(a.flap).toBeCloseTo(0.5, 1);
      finite(a.position.y);
    }
  });

  it('swim enter/exit, mantle and ladder probes', () => {
    const pond = { rings: [[[-20, -20], [20, -20], [20, 20], [-20, 20]] as [number, number][]] };
    const idx = new WaterIndex([pond], []);
    const swim = new SwimState();
    let sawSwim = false;
    for (let x = -30; x <= 30; x += 1) {
      swim.update(idx.sample(x, 0), 0.25, 1.4);
      if (swim.mode === 'swim') sawSwim = true;
    }
    expect(sawSwim).toBe(true);
    expect(swim.mode).toBe('dry');
    const fence = { ring: [[-5, -2.2], [5, -2.2], [5, -1.8], [-5, -1.8]] as [number, number][], height: 0.9 };
    const blocked = (x: number, z: number, r: number) =>
      x > -5 - r && x < 5 + r && z > -2.2 - r && z < -1.8 + r;
    const plan = findMantle(0, -1.2, 0, -1, [fence], blocked);
    expect(plan).not.toBeNull();
    expect(plan!.kind).toBe('mantle');
    const ladder = new LadderClimb();
    expect(ladder).toBeTruthy();
  });

  it('ground contact: kerb step-up, no NaN poisoning (walk/run/jump base)', () => {
    const g = new GroundContact();
    g.snap(0);
    for (let i = 0; i < 60; i++) g.update(0.14, 1 / 60);
    expect(g.y).toBeCloseTo(0.14, 1);
    g.update(NaN, 1 / 60);
    finite(g.y);
  });

  it('weather: every state settles, storm strikes within flash cap, day wet/dry', () => {
    for (const state of WEATHER_STATES) {
      const ws = new WeatherSystem(() => 0.5);
      ws.set(state);
      let strikes = 0;
      let maxFlash = 0;
      for (let i = 0; i < 60 * 120; i++) {
        strikes += ws.update(1 / 60).length;
        maxFlash = Math.max(maxFlash, ws.flash);
      }
      for (const v of [ws.cloud, ws.rain, ws.fog, ws.wind, ws.wet]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(maxFlash).toBeLessThanOrEqual(FLASH_PEAK_CAP + 1e-9);
      if (state === 'storm') expect(strikes).toBeGreaterThan(0);
      if (state === 'clear') expect(ws.wet).toBe(0);
    }
  });

  it('NPC day plans, shelter and reactions are total over hours/archetypes', () => {
    const archetypes = ['hoodieYouth', 'kurtaWoman', 'schoolgirl', 'elderTopi', 'bogusArchetype'] as const;
    for (const a of archetypes) {
      const plan = dayPlanFor(a as never, 7);
      for (let hour = 0; hour < 24; hour += 0.5) {
        expect(planAt(plan, hour)).toBeTruthy();
      }
    }
    const shelter = chooseShelter(
      [{ name: 'Shop', kind: 'shop', x: 5, z: 0 }, { name: 'Park', kind: 'park', x: 1, z: 0 }] as never,
      { x: 0, z: 0 },
    );
    expect(shelter?.place.name).toBe('Shop'); // indoors before awning/park
    expect(reactionFor({ storm: true, dangerDist: 999, eventDist: 999, policeChase: false, fastVehicleDist: 999 } as never).kind)
      .toBeTruthy();
  });

  it('economy/interiors: buy/sell goods, venue hours, container determinism', () => {
    expect(earn(100, 50)).toEqual({ wallet: 150, added: 50 });
    expect(spend(100, 150).ok).toBe(false);
    expect(goodsFor('shop').length).toBeGreaterThan(0);
    expect(venueOpen('shop', 10)).toBe(true);
    expect(venueOpen('shop', 3)).toBe(false);
    expect(containerContents('spot-1', 'crate')).toEqual(containerContents('spot-1', 'crate'));
  });

  it('audio graph helpers: silent state is silent, gains bounded (levels unchanged)', () => {
    const g = worldGains(SILENT_STATE);
    expect(g.engine).toBe(0);
    expect(g.rain).toBe(0);
    const loud = worldGains({ ...SILENT_STATE, engineRpm: 1, engineLoad: 1, speed: 30, rain: 1, wind: 1, rotor: 1 });
    for (const v of Object.values(loud)) { finite(v); expect(v).toBeLessThan(0.25); }
    const dyn = dynamicGains({ ...SILENT_STATE, speed: 30, wet: 1, slip: 1, interior: true, rain: 1, cabin: true, aircraft: 1 });
    for (const v of Object.values(dyn)) { finite(v); expect(v).toBeLessThan(0.1); }
  });

  it('quality presets low->ultra are monotonic; bogus falls back to high', () => {
    const order = ['low', 'medium', 'high', 'ultra'] as const;
    for (let i = 1; i < order.length; i++) {
      expect(QUALITY_PRESETS[order[i]].pixelCap).toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].pixelCap);
    }
    expect(presetFor('bogus' as never)).toBe(QUALITY_PRESETS.high);
  });

  it('footprints/destructibles pools soak at cap with stable counts', () => {
    const fp = new FootprintPool();
    const stamp = { stamp: true, alpha: 0.8, depth: 0.5, wetPrint: false, ttl: 600 };
    for (let i = 0; i < 5000; i++) fp.stamp(i, 0, 0, 0, 1, stamp as never);
    fp.update(1, 0);
    expect(fp.prints.length).toBe(600);
    expect(fp.alive).toBeLessThanOrEqual(600);
    const pot = new DestructibleState('pot');
    pot.hit(6, 1, 0, false);
    expect(pot.down).toBe(true);
    const pump = new DestructibleState('handPump' as never);
    pump.hit(30, 1, 0, true);
    expect(pump.down).toBe(false); // protected forever
  });

  it('CPU soak: env pools + weather + npc plans stay cheap (generous bound)', () => {
    const t0 = performance.now();
    const fp = new FootprintPool();
    const tp = new TireMarkPool();
    const stamp = { stamp: true, alpha: 0.8, depth: 0.5, wetPrint: false, ttl: 600 };
    for (let i = 0; i < 600; i++) fp.stamp(i, 0, 0, 0, 1, stamp as never);
    const ws = new WeatherSystem(() => 0.5);
    ws.set('storm');
    for (let i = 0; i < 3600; i++) { // 60 s at 60 fps
      fp.update(1 / 60, 0.5);
      tp.update(1 / 60, 0);
      ws.update(1 / 60);
    }
    for (let i = 0; i < 2000; i++) dayPlanFor('hoodieYouth' as never, i);
    // VM is slow/shared; this guards order-of-magnitude regressions only.
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
