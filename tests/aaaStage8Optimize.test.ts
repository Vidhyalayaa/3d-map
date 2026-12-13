/**
 * AAA STAGE 8 (round 70) — optimize + test the complete experience.
 * Full probes: save/load (3 slots, corrupt, legacy), camera
 * transitions (walk/drive/cockpit/heli/interior), vehicle entry/exit
 * for every kind, interior doors/stairs/seats, weather + quality
 * preset switching, errand/greet flows, memory/dispose leak cycles
 * (repeated interior/vehicle/weather cycles, object counts), and
 * loading time-slice behaviour. Each bug the probes found is pinned
 * here as a regression test; fixes are recorded in the QC report.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { Explore } from '../src/scene/explore';
import {
  Inventory, deleteSave, freshDamage, parseSave, readSave, restoreErrand,
  slotSummary, writeSave, type SaveGame,
} from '../src/scene/damage';
import {
  InteriorStore, createInteriorGroup, interiorCollides, interiorGroundY,
  layoutInterior, stairRun, type EnterableBuilding,
} from '../src/scene/interiors';
import { WeatherSystem, WEATHER_STATES } from '../src/scene/weather';
import { QUALITY_PRESETS, presetFor, type QualityPreset } from '../src/scene/qualityPresets';
import { deserializeObjectsSliced, serializeObject } from '../src/scene/serialize';
import { buildRoads } from '../src/scene/roads';
import { contextualGreeting } from '../src/scene/cityLife';
import { LocalProjection } from '../src/geo/projection';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData, Road } from '../src/data/types';
import type { DriveKind } from '../src/scene/vehicleDrive';

const baseSave = (patch: Partial<SaveGame> = {}): SaveGame => ({
  version: 1, savedAt: 1700000000000,
  player: { x: 1, z: 2, yaw: 0, mode: 'walk' }, vehicle: null,
  interiors: null, inventory: [], wallet: 500, wantedHeat: 0, hour: 12,
  greetings: [], errand: null, stats: { errandsDone: 0, repairs: 0, explosions: 0 },
  ...patch,
});

function fakeStorage() {
  const store = new Map<string, string>();
  return {
    store,
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => { store.set(k, v); },
    remove: (k: string) => { store.delete(k); },
  };
}

function setupExplore() {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    querySelector: () => null, hidden: false, activeElement: null, pointerLockElement: null,
  }));
  const camera = new PerspectiveCamera(35, 1, 1, 20000);
  camera.position.set(100, 200, 100);
  const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
  const scene = new Scene();
  const canvas = Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
  const explore = new Explore(camera, controls, scene, canvas);
  const data = {
    bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 }, roads: [], buildings: [],
  } as unknown as CityData;
  const count = () => { let n = 0; scene.traverse(() => n++); return n; };
  const key = (code: string) => {
    const e = new Event('keydown') as Event & { code: string; repeat: boolean; shiftKey: boolean };
    e.code = code; e.repeat = false; e.shiftKey = false;
    win.dispatchEvent(e);
  };
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) explore.update(1 / 60); };
  return { explore, scene, data, camera, controls, count, key, run };
}

describe('Stage 8 probe: save/load slots, corrupt and legacy saves', () => {
  it('round-trips all three slots independently and deletes cleanly', () => {
    const s = fakeStorage();
    for (const slot of [1, 2, 3]) {
      expect(writeSave(s, slot, baseSave({ wallet: slot * 100 }))).toBe(true);
    }
    expect(readSave(s, 1)?.wallet).toBe(100);
    expect(readSave(s, 2)?.wallet).toBe(200);
    expect(readSave(s, 3)?.wallet).toBe(300);
    expect(slotSummary(s, 2)).toContain('Rs 200');
    deleteSave(s, 2);
    expect(readSave(s, 2)).toBeNull();
    expect(slotSummary(s, 2)).toBe('Slot 2: empty');
    expect(readSave(s, 1)?.wallet).toBe(100);
  });

  it('rejects invalid slot numbers instead of minting orphan keys (bug)', () => {
    const s = fakeStorage();
    for (const slot of [0, 4, 99, -1, 1.5, NaN]) {
      expect(writeSave(s, slot, baseSave())).toBe(false);
      expect(readSave(s, slot)).toBeNull();
      deleteSave(s, slot);
    }
    expect(s.store.size).toBe(0);
  });

  it('survives corrupt saves and migrates legacy pre-version saves (bug)', () => {
    for (const bad of ['', '{no', 'null', '[]', '"x"', '{"version":1}', '{"version":2,"player":{"x":0,"z":0}}']) {
      expect(parseSave(bad)).toBeNull();
    }
    const legacy = baseSave() as unknown as Record<string, unknown>;
    delete legacy.version; delete legacy.errand; delete legacy.greetings; delete legacy.stats;
    const migrated = parseSave(JSON.stringify(legacy));
    expect(migrated?.version).toBe(1);
    expect(migrated?.errand).toBeNull();
    expect(migrated?.stats.errandsDone).toBe(0);
    expect(parseSave(JSON.stringify({ ...baseSave(), version: 0 }))?.wallet).toBe(500);
  });

  it('clamps teleport/objective coords to district scale (bug)', () => {
    const save = parseSave(JSON.stringify(baseSave({
      player: { x: 1e9, z: -1e9, yaw: 0, mode: 'walk' },
      vehicle: { kind: 'car', x: 1e9, z: 0, yaw: 0, damage: freshDamage(), owned: false },
    })));
    expect(save?.player.x).toBe(30000);
    expect(save?.player.z).toBe(-30000);
    expect(save?.vehicle?.x).toBe(30000);
    const errand = restoreErrand({
      kind: 'delivery', state: 'pickup', fromName: 'Alpha Place', toName: 'Beta Place',
      fromX: 1e9, fromZ: 0, toX: 0, toZ: -1e9, reward: 10,
    });
    expect(errand?.fromX).toBe(30000);
    expect(errand?.toZ).toBe(-30000);
    // Same-place errands are never generated; corrupt ones are dropped.
    expect(restoreErrand({
      kind: 'delivery', state: 'pickup', fromName: 'Same Place', toName: 'Same Place',
      fromX: 0, fromZ: 0, toX: 0, toZ: 0, reward: 10,
    })).toBeNull();
  });

  it('restores inventory/interiors without NaN poisoning or stale state (bugs)', () => {
    const inv = Inventory.restore([{ id: 'a', label: 'A', qty: 1, weight: NaN, kind: 'tool' }]);
    expect(Number.isFinite(inv.weightKg)).toBe(true);

    const store = new InteriorStore();
    const eb = { id: 'b1', locked: true, keyId: 'k1' } as EnterableBuilding;
    store.pickupKey(eb); store.useDoor(eb);
    expect(store.doorState(eb)).toBe('open');
    store.restore(null); // legacy save: must reset, not keep previous game
    expect(store.doorState(eb)).toBe('locked');
    expect(store.hasKey(eb)).toBe(false);
    expect(store.wallet).toBe(500);

    store.restore({ wallet: NaN, buyCount: NaN, keys: [], buildings: [null, { id: 7 }, { id: 'x', door: 'open' }] });
    expect(store.wallet).toBe(500);
    expect(() => store.buy({ kind: 'shop' } as EnterableBuilding)).not.toThrow();
  });
});

describe('Stage 8 probe: camera transitions + vehicle entry/exit, all kinds', () => {
  it('walk start/stop restores the map camera exactly; C toggles walk view', () => {
    const { explore, data, camera, controls, key, run } = setupExplore();
    try {
      const before = camera.position.clone();
      explore.start('walk', data); run(0.5);
      key('KeyC'); run(0.5); // third person chase
      expect(explore.mode).toBe('walk');
      key('KeyC'); run(0.5); // back to first person
      explore.stop();
      expect(camera.position.equals(before)).toBe(true);
      expect(camera.fov).toBe(35);
      expect(camera.near).toBe(1);
      expect(controls.enabled).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it('enters and exits every drive kind, cockpit/chase camera included', () => {
    const { explore, data, key, run, count } = setupExplore();
    try {
      explore.start('walk', data); run(0.2);
      let id = 1;
      const counts: number[] = [];
      for (const kind of ['car', 'moto', 'tempu', 'bus', 'truck'] as DriveKind[]) {
        const at = explore.position!;
        explore.findVehicle = () => ({
          id: id++, kind, x: at.x + 2, z: at.z, yaw: 0, speed: 0,
          parked: true, occupied: false, distance: 0.1,
        });
        explore.claimVehicle = () => true;
        expect(explore.tryEnterVehicle('driver')).toBe(true);
        // Round 78: claiming a parked vehicle is theft now —
        // isolate entry mechanics from the police pursuit.
        explore.wanted.heat = 0;
        run(4);
        expect(explore.mode).toBe('drive');
        expect(explore.status).toContain('G start engine');
        key('KeyC'); run(0.5); // chase camera
        key('KeyC'); run(0.5); // cockpit camera
        expect(explore.tryExitVehicle()).toBe(true);
        run(4);
        expect(explore.mode).toBe('walk');
        counts.push(count());
      }
      // Bounded: swapping vehicles does not accumulate scene objects.
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThan(400);
      explore.stop();
    } finally { vi.unstubAllGlobals(); }
  });

  it('helicopter cockpit/passenger/outside cycle and exit/re-enter do not leak (bug)', () => {
    const { explore, data, key, run, count } = setupExplore();
    try {
      explore.start('helicopter', data); run(0.2);
      expect(explore.helicopterView).toBe('cockpit');
      key('KeyC'); expect(explore.helicopterView).toBe('passenger');
      key('KeyC'); expect(explore.helicopterView).toBe('outside');
      key('KeyC'); expect(explore.helicopterView).toBe('cockpit');
      const counts: number[] = [];
      for (let i = 0; i < 5; i++) {
        expect(explore.tryExitHelicopter()).toBe(true);
        expect(explore.mode).toBe('walk');
        run(0.2);
        expect(explore.tryEnterVehicle()).toBe(true);
        expect(explore.mode).toBe('helicopter');
        run(0.2);
        counts.push(count());
      }
      // Was +231 objects per cycle (orphaned cockpit subtree).
      expect(new Set(counts).size).toBe(1);
      explore.stop();
    } finally { vi.unstubAllGlobals(); }
  });

  it('load/new-game from helicopter or drive lands on foot, no stale vehicle (bugs)', () => {
    const { explore, data, run, count } = setupExplore();
    try {
      explore.start('helicopter', data); run(0.2);
      const withVehicle = baseSave({
        vehicle: { kind: 'car', x: 5, z: 5, yaw: 0, damage: freshDamage(), owned: true },
      });
      explore.applySave(withVehicle);
      expect(explore.mode).toBe('walk');
      run(1);
      expect(explore.status).toContain('Game loaded');
      expect(explore.status).not.toContain('Helicopter');
      const withCount = count();
      explore.applySave(baseSave()); // no vehicle: mesh must go too
      expect(count()).toBeLessThan(withCount);
      const bare = count();
      for (let i = 0; i < 3; i++) explore.applySave(baseSave());
      expect(count()).toBe(bare);
      explore.newGame();
      expect(explore.mode).toBe('walk');
      expect(explore.debugPhase6().wallet).toBe(500);
      explore.stop();
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('Stage 8 probe: interior navigation (doors, stairs, seats)', () => {
  const eb = {
    id: 'h1', kind: 'house', name: '', x: 0, z: 0, yaw: 0, width: 10, depth: 9,
    height: 7, floors: 2, door: { x: 0, z: 4.5 }, doorX: 0, locked: true, keyId: 'k1', color: '#fff',
  } as unknown as EnterableBuilding;

  it('locked door needs the key, then opens/closes; doorway collision follows', () => {
    const store = new InteriorStore();
    const layout = layoutInterior(eb);
    expect(store.doorState(eb)).toBe('locked');
    expect(store.useDoor(eb)).toContain('Locked');
    expect(interiorCollides(eb, layout, 0, 4.4, 0.32, false, 0)).toBe(true);
    store.pickupKey(eb);
    expect(store.useDoor(eb)).toContain('unlocked');
    expect(interiorCollides(eb, layout, 0, 4.4, 0.32, true, 0)).toBe(false);
    expect(store.useDoor(eb)).toBe('Door closed.');
    expect(store.useDoor(eb)).toBe('Door opened.');
    // Walls still collide with the door open.
    expect(interiorCollides(eb, layout, 4.9, 0, 0.32, true, 0)).toBe(true);
  });

  it('stairs climb monotonically between floors and seats exist on both floors', () => {
    const s = stairRun(eb);
    let prev = -1;
    for (let t = 0; t <= 1.001; t += 0.1) {
      const lz = s.z0 + (s.z1 - s.z0) * t;
      const y = interiorGroundY(eb, s.x, lz, prev < 0 ? 0 : prev);
      expect(y).toBeGreaterThanOrEqual(prev - 0.001);
      prev = y;
    }
    expect(prev).toBeCloseTo(3.05, 1);
    const layout = layoutInterior(eb);
    const seats = layout.items.filter((i) => i.interact === 'sit' || i.interact === 'sleep');
    expect(seats.some((i) => i.floor === 0)).toBe(true);
    expect(seats.some((i) => i.floor === 1)).toBe(true);
  });

  it('repeated interior build/dispose cycles dispose every geometry', () => {
    const store = new InteriorStore();
    for (let cycle = 0; cycle < 10; cycle++) {
      const view = createInteriorGroup(eb, store);
      let geometries = 0, disposed = 0;
      view.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) {
          geometries++;
          const original = mesh.geometry.dispose.bind(mesh.geometry);
          mesh.geometry.dispose = () => { disposed++; original(); };
        }
      });
      expect(geometries).toBeGreaterThan(0);
      view.dispose();
      expect(disposed).toBe(geometries);
    }
  });
});

describe('Stage 8 probe: weather/preset switching, errand + greet flows', () => {
  it('every weather state converges with bounded channels; invalid state is safe (bug)', () => {
    const w = new WeatherSystem(() => 0.5);
    for (const state of WEATHER_STATES) {
      w.set(state);
      for (let i = 0; i < 400; i++) w.update(5);
      for (const channel of [w.cloud, w.rain, w.fog, w.wind, w.wet]) {
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(1);
      }
    }
    // Repeated switching cycles stay bounded (no accumulation).
    for (let cycle = 0; cycle < 20; cycle++) {
      w.set(cycle % 2 ? 'heavy' : 'clear');
      for (let i = 0; i < 20; i++) w.update(1);
    }
    expect(() => { w.set('bogus' as never); w.update(1); }).not.toThrow();
    expect(w.state).toBe('clear');
    const auto = new WeatherSystem(() => 0.99);
    auto.set('clear', true);
    for (let i = 0; i < 500; i++) { auto.update(5); expect(WEATHER_STATES).toContain(auto.state); }
  });

  it('quality presets are monotonic and invalid names fall back', () => {
    const order: QualityPreset[] = ['low', 'medium', 'high', 'ultra'];
    for (let i = 1; i < order.length; i++) {
      expect(QUALITY_PRESETS[order[i]].pixelCap).toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].pixelCap);
      expect(QUALITY_PRESETS[order[i]].scatterScale).toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].scatterScale);
      expect(QUALITY_PRESETS[order[i]].trafficScale).toBeGreaterThanOrEqual(QUALITY_PRESETS[order[i - 1]].trafficScale);
    }
    expect(presetFor('bogus' as QualityPreset)).toBe(QUALITY_PRESETS.high);
    for (const preset of Object.values(QUALITY_PRESETS)) {
      expect(preset.pixelFloor).toBeLessThanOrEqual(preset.pixelCap);
    }
  });

  it('errand start/cancel and contextual greeting still flow end to end', () => {
    const { explore, data, run } = setupExplore();
    try {
      explore.start('walk', data); run(0.2);
      explore.errandPlaces = () => [
        { name: 'Alpha Place', x: 10, z: 10 }, { name: 'Beta Place', x: 600, z: 600 },
        { name: 'Gamma Place', x: -500, z: 300 },
      ];
      expect(explore.toggleErrand()).toBe(true);
      expect(explore.debugPhase6().errand).toMatch(/delivery|taxi/);
      expect(explore.toggleErrand()).toBe(true); // cancel
      expect(explore.debugPhase6().errand).toBeNull();
      expect(explore.inventory.find('parcel')).toBeUndefined();
      explore.stop();
    } finally { vi.unstubAllGlobals(); }

    const line = contextualGreeting({
      hour: 9, rain: 0.9, fog: 0, wind: 0, seed: 3, now: 1000,
      memory: { count: 0, lastAt: 0 },
    } as Parameters<typeof contextualGreeting>[0]);
    expect(line).toContain('Namaste');
    expect(line.length).toBeGreaterThan(10);
  });
});

describe('Stage 8 probe: loading time-slice + bench reclaim', () => {
  it('time-sliced deserialize yields per budget and tolerates a NaN budget (bug)', async () => {
    const group = new THREE.Group();
    for (let i = 0; i < 50; i++) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
      mesh.position.x = i;
      group.add(mesh);
    }
    const { objects } = serializeObject(group);
    let yields = 0;
    const sliced = await deserializeObjectsSliced(objects, async () => { yields++; }, 0);
    expect(sliced.group.children).toHaveLength(50);
    expect(yields).toBe(49);
    expect(Number.isFinite(sliced.maxSliceMs)).toBe(true);
    const nanBudget = await deserializeObjectsSliced(objects, async () => {}, NaN);
    expect(nanBudget.group.children).toHaveLength(50);
    const empty = await deserializeObjectsSliced([], async () => {});
    expect(empty.group.children).toHaveLength(0);
  });

  it('pillars and caps render as ONE instanced mesh with both tones (bench reclaim)', () => {
    const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
    const proj = new LocalProjection(bbox);
    const road: Road = {
      id: 'test/bridge', line: [proj.unproject(-100, 0), proj.unproject(100, 0)],
      cls: 'residential', width: 6.6, lanes: 2, oneway: false, layer: 1, bridge: true, tunnel: false,
    };
    const built = buildRoads([road], [], proj);
    let pillars: THREE.InstancedMesh | undefined;
    let caps: THREE.Object3D | undefined;
    built.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === 'pillars') pillars = o as THREE.InstancedMesh;
      if (o.name === 'pillarCaps') caps = o;
    });
    expect(pillars).toBeDefined();
    expect(caps).toBeUndefined();
    expect(pillars!.count).toBeGreaterThanOrEqual(2);
    expect(pillars!.instanceColor).not.toBeNull();
    const tones = new Set<string>();
    const color = new THREE.Color();
    for (let i = 0; i < pillars!.count; i++) {
      pillars!.getColorAt(i, color);
      tones.add(color.getHexString());
    }
    expect(tones.size).toBe(2); // pillar tone + cap tone, nothing recoloured
    // Same box triangles as before: 12 tris per instance.
    const g = pillars!.geometry;
    expect(((g.index ? g.index.count : g.attributes.position.count) / 3) * pillars!.count)
      .toBe(12 * pillars!.count);
  });
});
