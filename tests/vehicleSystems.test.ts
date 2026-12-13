import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';
import {
  DRIVE_PROFILES, brakingDistance, turningCircle, type DriveKind,
} from '../src/scene/vehicleDrive';
import {
  POWERTRAINS, acquireVehicle, blinkAt, engineHzFor, entryLegality,
  exhaustEmission, freshGearbox, freshTitle, gearLabel, gearTopSpeed,
  headlightIntensity, manualShift, parkedLocked, rentExpired,
  restoreTitle, rpm01, setLocked, setSelector, setTrunkOpen,
  suspensionFor, theftHeat, trunkCanStore, trunkCapacity, updateGearbox,
} from '../src/scene/vehicleSystems';
import { createDriveVehicle, updateDriveVehicle } from '../src/scene/driveVehicles';
import { CarPhysics } from '../src/scene/carPhysics';
import { parseSave, serializeSave, type SaveGame } from '../src/scene/damage';
import { ONE_SHOT_PEAK } from '../src/scene/worldAudio';
import { Explore } from '../src/scene/explore';

const KINDS = Object.keys(DRIVE_PROFILES) as DriveKind[];
const runGb = (kind: DriveKind, speed: number, throttle: number, seconds = 3) => {
  const gb = freshGearbox();
  gb.selector = 'D';
  for (let t = 0; t < seconds; t += 1 / 60) updateGearbox(gb, kind, 1 / 60, speed, throttle, true);
  return gb;
};

describe('vehicle completion profiles (Round 78)', () => {
  it('eight kinds with distinct mass/wheelbase/turning circle/braking', () => {
    expect(KINDS.sort()).toEqual(
      ['bus', 'car', 'emergency', 'moto', 'pickup', 'suv', 'tempu', 'truck']);
    expect(turningCircle(DRIVE_PROFILES.bus)).toBeGreaterThan(turningCircle(DRIVE_PROFILES.truck));
    expect(turningCircle(DRIVE_PROFILES.truck)).toBeGreaterThan(turningCircle(DRIVE_PROFILES.pickup));
    expect(turningCircle(DRIVE_PROFILES.pickup)).toBeGreaterThan(turningCircle(DRIVE_PROFILES.car));
    expect(brakingDistance(DRIVE_PROFILES.bus, 15, 'asphalt'))
      .toBeGreaterThan(brakingDistance(DRIVE_PROFILES.car, 15, 'asphalt') * 1.8);
    expect(DRIVE_PROFILES.suv.mass).toBeGreaterThan(DRIVE_PROFILES.car.mass);
    expect(DRIVE_PROFILES.suv.height).toBeGreaterThan(DRIVE_PROFILES.car.height + 0.25);
    expect(DRIVE_PROFILES.pickup.wheelbase).toBeGreaterThan(DRIVE_PROFILES.suv.wheelbase);
    expect(DRIVE_PROFILES.emergency.brake).toBeGreaterThan(DRIVE_PROFILES.suv.brake);
    for (const kind of KINDS) {
      expect(POWERTRAINS[kind].gears).toBeGreaterThanOrEqual(4);
      expect(POWERTRAINS[kind].trunkKg).toBeGreaterThan(0);
    }
  });

  it('bus/truck/suv/pickup/emergency drive slower/heavier than car in physics', () => {
    const topAfter = (kind: DriveKind, seconds: number) => {
      const car = CarPhysics.forKind(kind);
      for (let t = 0; t < seconds; t += 1 / 60) {
        car.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, 'asphalt');
      }
      return car.speed;
    };
    expect(topAfter('bus', 6)).toBeLessThan(topAfter('car', 6) * 0.55);
    expect(topAfter('truck', 6)).toBeLessThan(topAfter('car', 6) * 0.6);
    expect(topAfter('suv', 6)).toBeLessThan(topAfter('car', 6));
    expect(topAfter('emergency', 6)).toBeGreaterThan(topAfter('suv', 6));
  });
});

describe('gearbox + RPM (Round 78)', () => {
  it('automatic upshifts with speed, light throttle earlier than full', () => {
    const cruise = runGb('car', 14, 0.3);
    const flat = runGb('car', 14, 1);
    expect(cruise.gear).toBeGreaterThanOrEqual(3);
    expect(flat.gear).toBeLessThanOrEqual(cruise.gear);
    expect(runGb('car', 30, 0.4).gear).toBeGreaterThanOrEqual(4);
    expect(runGb('bus', 12, 0.5).gear).toBeGreaterThanOrEqual(3);
    expect(gearTopSpeed('car', 5)).toBeGreaterThan(DRIVE_PROFILES.car.topSpeed * 0.8);
  });

  it('kickdown drops gears on full demand at cruise; downshifts slowing', () => {
    const gb = runGb('car', 15, 0.3);
    const before = gb.gear;
    let shifted: string | null = null;
    for (let t = 0; t < 2; t += 1 / 60) {
      updateGearbox(gb, 'car', 1 / 60, 15, 1, true);
      if (gb.shifted) shifted = gb.shifted;
    }
    expect(shifted).toBe('down');
    expect(gb.gear).toBeLessThan(before);
    const slow = runGb('car', 3, 0.2);
    expect(slow.gear).toBe(1);
  });

  it('selector interlocks: no P/R at speed, no D/R engine-off; P/N free-rev', () => {
    const gb = freshGearbox();
    expect(setSelector(gb, 'D', 0, false)).toBe(false);
    expect(setSelector(gb, 'D', 0, true)).toBe(true);
    expect(setSelector(gb, 'P', 9, true)).toBe(false);
    expect(setSelector(gb, 'R', 9, true)).toBe(false);
    expect(setSelector(gb, 'N', 9, true)).toBe(true);
    gb.selector = 'N';
    for (let t = 0; t < 2; t += 1 / 60) updateGearbox(gb, 'car', 1 / 60, 0, 1, true);
    expect(gb.rpm).toBeGreaterThan(POWERTRAINS.car.idleRpm + 1500);
    expect(gearLabel(gb)).toBe('N');
  });

  it('manual override holds gear, redline protection + anti-stall only', () => {
    const gb = freshGearbox();
    gb.selector = 'D';
    expect(manualShift(gb, 'car', 1)).toBe(true);
    expect(gb.selector).toBe('M');
    expect(gearLabel(gb)).toBe('M2');
    for (let t = 0; t < 3; t += 1 / 60) updateGearbox(gb, 'car', 1 / 60, 14, 0.2, true);
    expect(gb.gear).toBe(2); // held despite cruise speed
    for (let t = 0; t < 3; t += 1 / 60) updateGearbox(gb, 'car', 1 / 60, 1, 0, true);
    expect(gb.gear).toBe(1); // anti-stall
    expect(manualShift(gb, 'car', -1)).toBe(false);
  });

  it('RPM model: idle floor, rises with speed/gear, diesel lower pitch', () => {
    const idle = runGb('car', 0, 0);
    expect(idle.rpm).toBeGreaterThan(POWERTRAINS.car.idleRpm * 0.9);
    expect(idle.rpm).toBeLessThan(POWERTRAINS.car.idleRpm * 1.25);
    const fast = runGb('car', 10, 0.8);
    expect(fast.rpm).toBeGreaterThan(idle.rpm + 800);
    expect(rpm01(fast, 'car')).toBeGreaterThan(0.15);
    const bus = runGb('bus', 8, 0.9);
    expect(engineHzFor('bus', bus)).toBeLessThan(engineHzFor('car', fast));
    const off = freshGearbox();
    updateGearbox(off, 'car', 1 / 60, 0, 0, false);
    expect(off.rpm).toBe(0);
  });
});

describe('exhaust / indicators / suspension / headlights (Round 78)', () => {
  it('cold-start vapour fades; diesel smoke under load; off = nothing', () => {
    const cold = freshGearbox(); cold.selector = 'D'; cold.runTime = 1; cold.rpm = 900;
    const warm = freshGearbox(); warm.selector = 'D'; warm.runTime = 120; warm.rpm = 900;
    expect(exhaustEmission('car', cold, 0.2, true).opacity)
      .toBeGreaterThan(exhaustEmission('car', warm, 0.2, true).opacity + 0.1);
    const busIdle = exhaustEmission('bus', warm, 0, true);
    const busLoad = exhaustEmission('bus', { ...warm, rpm: 2200 }, 1, true);
    expect(busLoad.darkness).toBeGreaterThan(busIdle.darkness + 0.3);
    expect(busLoad.rate).toBeGreaterThan(busIdle.rate);
    expect(exhaustEmission('bus', warm, 1, false).rate).toBe(0);
  });

  it('indicator/hazard blink sides and click edges', () => {
    expect(blinkAt(-1, 0).leftOn).toBe(true);
    expect(blinkAt(-1, 0).rightOn).toBe(false);
    expect(blinkAt('hazard', 0).leftOn && blinkAt('hazard', 0).rightOn).toBe(true);
    expect(blinkAt(0, 0).leftOn).toBe(false);
    const t0 = 0.6, t1 = 0.65; // crosses a 1.6 Hz phase edge
    expect(blinkAt(1, t1, t0).clicked).toBe(true);
    expect(blinkAt(0, t1, t0).clicked).toBe(false);
  });

  it('suspension: brake dive, accel squat, corner load, per-kind travel', () => {
    const brake = suspensionFor('car', -6, 0);
    expect(brake.corners[0]).toBeGreaterThan(0.02);
    expect(brake.corners[2]).toBeLessThan(0);
    const accel = suspensionFor('car', 6, 0);
    expect(accel.corners[2]).toBeGreaterThan(0.02);
    const corner = suspensionFor('suv', 0, 0.6);
    expect(corner.corners[0]).toBeGreaterThan(corner.corners[1]);
    const bus = suspensionFor('bus', -6, 0);
    expect(bus.corners[0]).toBeGreaterThan(brake.corners[0]);
    for (const c of suspensionFor('truck', -20, 2).corners) {
      expect(Math.abs(c)).toBeLessThanOrEqual(POWERTRAINS.truck.suspensionTravel);
    }
  });

  it('headlight cone only at night with engine on', () => {
    expect(headlightIntensity('car', 0, true)).toBe(0);
    expect(headlightIntensity('car', 1, false)).toBe(0);
    expect(headlightIntensity('car', 1, true)).toBeGreaterThan(50);
    expect(headlightIntensity('moto', 1, true)).toBeLessThan(headlightIntensity('bus', 1, true));
  });
});

describe('ownership / locking / theft / trunk (Round 78)', () => {
  it('legality + heat: own/passenger legal, forced hottest', () => {
    const base = { parked: true, occupied: false, locked: false, hasKey: false, seat: 'driver' as const };
    expect(entryLegality({ ...base, hasKey: true })).toBe('own');
    expect(entryLegality({ ...base, seat: 'passenger', locked: true })).toBe('passenger');
    expect(entryLegality(base)).toBe('unlocked');
    expect(entryLegality({ ...base, locked: true })).toBe('forced');
    expect(entryLegality({ ...base, parked: false, occupied: true })).toBe('takeover');
    expect(theftHeat('forced')).toBeGreaterThan(theftHeat('takeover'));
    expect(theftHeat('takeover')).toBeGreaterThan(theftHeat('unlocked'));
    expect(theftHeat('own')).toBe(0);
  });

  it('parked locked state is deterministic; occupied never locked', () => {
    const locked = Array.from({ length: 100 }, (_, i) => parkedLocked(i, true, false));
    expect(locked.filter(Boolean).length).toBeGreaterThan(45);
    expect(locked.filter(Boolean).length).toBeLessThan(90);
    expect(parkedLocked(3, true, true)).toBe(false);
    expect(parkedLocked(3, false, false)).toBe(false);
    expect(parkedLocked(7, true, false)).toBe(parkedLocked(7, true, false));
  });

  it('buy/rent rules: rent-only kinds, wallet check, key + expiry', () => {
    const now = 1_700_000_000_000;
    expect(acquireVehicle('bus', 'buy', 99_000_000, 'Test Workshop', now).ok).toBe(false);
    expect(acquireVehicle('car', 'buy', 100, 'Test Workshop', now).ok).toBe(false);
    const bought = acquireVehicle('suv', 'buy', 99_000_000, 'Test Workshop', now);
    expect(bought.ok).toBe(true);
    expect(bought.title!.ownership).toBe('owned');
    expect(bought.title!.keyId).toBe('vehicle-key-suv');
    const rented = acquireVehicle('emergency', 'rent', 99_000, 'Test Workshop', now);
    expect(rented.ok).toBe(true);
    expect(rentExpired(rented.title!, now + 25 * 3600 * 1000)).toBe(true);
    expect(rentExpired(rented.title!, now + 3600 * 1000)).toBe(false);
  });

  it('lock/trunk need the key; capacity hook enforced', () => {
    const title = freshTitle('pickup');
    title.ownership = 'owned'; title.keyId = 'vehicle-key-pickup';
    expect(setLocked(title, true, false)).toBe(false);
    expect(setLocked(title, true, true)).toBe(true);
    expect(setTrunkOpen(title, true, false)).toBe(false);
    expect(setTrunkOpen(title, true, true)).toBe(true);
    expect(trunkCapacity('pickup').kg).toBeGreaterThan(trunkCapacity('car').kg);
    expect(trunkCanStore(title, 100)).toBe(true);
    expect(trunkCanStore(title, 5000)).toBe(false);
    setLocked(title, true, true);
    expect(title.trunkOpen).toBe(false); // locking shuts the trunk
  });

  it('title restore validates; corrupt save invents no ownership', () => {
    expect(restoreTitle(null, 'car').ownership).toBe('none');
    expect(restoreTitle({ kind: 'bus', ownership: 'owned' }, 'car').ownership).toBe('none');
    const ok = restoreTitle(
      { kind: 'suv', ownership: 'rented', locked: true, rentUntil: 123, trunkKgUsed: 99999 }, 'suv');
    expect(ok.ownership).toBe('rented');
    expect(ok.locked).toBe(true);
    expect(ok.keyId).toBe('vehicle-key-suv');
    expect(ok.trunkKgUsed).toBe(POWERTRAINS.suv.trunkKg);
    // Save round-trip keeps the new kinds + title.
    const save = {
      version: 1, savedAt: 1, player: { x: 0, z: 0, yaw: 0, mode: 'walk' },
      vehicle: { kind: 'emergency', x: 1, z: 2, yaw: 0, damage: undefined, owned: true, title: ok },
      interiors: null, inventory: [], wallet: 500, wantedHeat: 0, hour: 12,
      greetings: [], errand: null, stats: { errandsDone: 0, repairs: 0, explosions: 0 },
    } as unknown as SaveGame;
    const parsed = parseSave(serializeSave(save));
    expect(parsed!.vehicle!.kind).toBe('emergency');
    expect(parsed!.vehicle!.title).toBeTruthy();
  });
});

describe('drive models (Round 78)', () => {
  it('suv/pickup/emergency silhouettes + interiors + trunk + beam', () => {
    for (const kind of ['suv', 'pickup', 'emergency', 'bus', 'truck'] as DriveKind[]) {
      const v = createDriveVehicle(kind);
      expect(v.getObjectByName('dashboard')).toBeTruthy();
      expect(v.getObjectByName('steering-wheel')).toBeTruthy();
      expect(v.getObjectByName('speed-needle')).toBeTruthy();
      expect(v.getObjectByName('tach-needle')).toBeTruthy();
      expect(v.getObjectByName('gear-indicator')).toBeTruthy();
      expect(v.getObjectByName('trunk-lid')).toBeTruthy();
      expect(v.getObjectByName('headlight-beam')).toBeTruthy();
      expect(v.getObjectByName('door-driver')).toBeTruthy();
    }
    const suv = createDriveVehicle('suv');
    expect(suv.getObjectByName('side-step')).toBeTruthy();
    const pickup = createDriveVehicle('pickup');
    expect(pickup.getObjectByName('cargo-wall')).toBeTruthy();
    const emergency = createDriveVehicle('emergency');
    expect(emergency.getObjectByName('lightbar-red')).toBeTruthy();
    expect(emergency.getObjectByName('plain-stripe')).toBeTruthy();
    // Trunk + hazard + light bar + beam animate without error.
    updateDriveVehicle(emergency, {
      steering: 0.2, speed: 5, brake: false, reverse: false, indicator: 'hazard',
      engineOn: true, doorOpen: 0, time: 0, night: 1, rpm01: 0.7,
      selector: 'D', trunkOpen: 1, suspension: [0.05, -0.02, 0.01, 0.03], lightBar: 0.1,
    }, 1 / 60);
    expect(emergency.getObjectByName('trunk-lid')!.rotation.x).toBeLessThan(-0.5);
    const spot = emergency.userData.headlight as { intensity: number };
    expect(spot.intensity).toBeGreaterThan(50);
    const bar = emergency.userData.lightBar as { red: { emissiveIntensity: number } };
    expect(bar.red.emissiveIntensity).toBeGreaterThan(1);
  });

  it('vehicle cue peaks stay conservative', () => {
    expect(ONE_SHOT_PEAK['indicator-click']).toBeLessThan(0.1);
    expect(ONE_SHOT_PEAK.alarm).toBeLessThan(ONE_SHOT_PEAK.horn);
    expect(ONE_SHOT_PEAK['gear-shift']).toBeLessThan(0.1);
  });
});

describe('Explore integration (Round 78)', () => {
  function setup() {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(),
      { querySelector: () => null, hidden: false }));
    const camera = new PerspectiveCamera();
    const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
    const scene = new Scene();
    const canvas = Object.assign(new EventTarget(),
      { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
    const explore = new Explore(camera, controls, scene, canvas);
    const data = {
      bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 },
      roads: [], buildings: [],
    } as unknown as CityData;
    const runFor = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) explore.update(1 / 60);
    };
    const key = (code: string, shiftKey = false) => {
      const ev = new Event('keydown');
      Object.assign(ev, { code, preventDefault: () => undefined, repeat: false, shiftKey });
      window.dispatchEvent(ev);
    };
    return { explore, scene, data, runFor, key };
  }

  it('bus is enterable/drivable: gearbox engages, gear shown, indicators toggle', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      const at = explore.position!;
      explore.findVehicle = () => ({
        id: 42, kind: 'bus', x: at.x + 2, z: at.z, yaw: 0, speed: 0,
        parked: true, occupied: false, distance: 0.1, locked: false,
      });
      explore.claimVehicle = () => true;
      expect(explore.tryEnterVehicle('driver')).toBe(true);
      explore.wanted.heat = 0; // isolate driving from the theft pursuit
      runFor(4);
      expect(explore.mode).toBe('drive');
      key('KeyG');
      explore.hold('KeyW', true);
      runFor(5);
      explore.hold('KeyW', false);
      expect(explore.debugVehicleSystems().gear).toMatch(/^D[1-6]$/);
      expect(explore.debugVehicleSystems().rpm).toBeGreaterThan(600);
      expect(explore.status).toContain('Bus');
      key('KeyQ');
      expect(explore.debugVehicleSystems().indicator).toBe(-1);
      key('KeyY');
      expect(explore.debugVehicleSystems().indicator).toBe('hazard');
      key('BracketRight');
      expect(explore.debugVehicleSystems().gear).toMatch(/^M[1-6]$/);
      expect(explore.audioState().engineHz).toBeGreaterThan(20);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('forced locked entry alarms + wanted; rent at workshop gives key/lock/trunk', () => {
    const { explore, data, runFor, key } = setup();
    try {
      explore.start('walk', data); runFor(0.2);
      const at = explore.position!;
      explore.findVehicle = () => ({
        id: 7, kind: 'suv', x: at.x + 2, z: at.z, yaw: 0, speed: 0,
        parked: true, occupied: false, distance: 0.1, locked: true,
      });
      explore.claimVehicle = () => true;
      expect(explore.tryEnterVehicle('passenger')).toBe(false); // locked
      expect(explore.tryEnterVehicle('driver')).toBe(true); // forced
      expect(explore.debugPhase6().heat).toBeGreaterThanOrEqual(60);
      expect(explore.debugVehicleSystems().alarmT).toBeGreaterThan(0);
      runFor(4);
      expect(explore.mode).toBe('drive');
      expect(explore.tryExitVehicle()).toBe(true);
      runFor(4);
      expect(explore.mode).toBe('walk');
      // Legal acquisition at a (test-supplied) workshop POI.
      explore.findPlace = () => ({ name: 'Test Workshop', x: explore.position!.x, z: explore.position!.z });
      explore.interiorStore.wallet = 50000;
      expect(explore.acquireAtWorkshop('pickup', 'rent')).toBe(true);
      // The stolen SUV was replaced by the rented pickup.
      expect(explore.debugVehicleSystems().parkedKind).toBe('pickup');
      expect(explore.debugVehicleSystems().hasKey).toBe(true);
      expect(explore.tryToggleLock()).toBe(true);
      expect(explore.debugVehicleSystems().parkedLocked).toBe(true);
      expect(explore.tryToggleTrunk()).toBe(true); // key opens locked trunk
      expect(explore.debugVehicleSystems().trunkOpen).toBe(true);
      key('KeyK'); // unlock again via key handler
      expect(explore.debugVehicleSystems().parkedLocked).toBe(false);
      // Save keeps title/kind.
      const save = explore.snapshotSave(12, []);
      expect(save.vehicle!.kind).toBe('pickup');
      expect((save.vehicle!.title as { ownership: string }).ownership).toBe('rented');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
