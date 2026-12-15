import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DRIVE_PROFILES, SURFACE_GRIP, VehicleEntry, accelAtSpeed, brakingDistance,
  entryPrompt, type DriveKind, type EnterableVehicle,
} from '../src/scene/vehicleDrive';
import { CarPhysics } from '../src/scene/carPhysics';
import { RidePhysics } from '../src/scene/ridePhysics';
import { createDriveVehicle, updateDriveVehicle } from '../src/scene/driveVehicles';
import { Traffic } from '../src/scene/traffic';

const parkedCar: EnterableVehicle = { id: 7, kind: 'car', x: 10, z: 20, yaw: 0, speed: 0, parked: true, occupied: false, distance: 2 };
const stoppedBus: EnterableVehicle = { id: 9, kind: 'bus', x: 0, z: 0, yaw: 0.6, speed: 0, parked: false, occupied: true, distance: 3 };

function runEntry(entry: VehicleEntry, seconds: number, fps = 60) {
  const path: { x: number; z: number }[] = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    entry.update(1 / fps);
    path.push({ ...entry.playerAt });
  }
  return path;
}

describe('overhaul phase 3 — drive profiles & physics (§3/§6)', () => {
  it('every kind has believable Nepal-common proportions and a right-hand driver seat', () => {
    for (const kind of Object.keys(DRIVE_PROFILES) as DriveKind[]) {
      const P = DRIVE_PROFILES[kind];
      expect(P.mass).toBeGreaterThan(100);
      expect(P.length).toBeGreaterThan(P.width);
      expect(P.wheelbase).toBeLessThan(P.length);
      expect(P.seats.driver[1]).toBeGreaterThan(1); // eye above ground
      if (kind === 'car' || kind === 'bus' || kind === 'truck') expect(P.seats.driver[0]).toBeGreaterThan(0); // RHD
    }
    expect(DRIVE_PROFILES.bus.mass).toBeGreaterThan(DRIVE_PROFILES.truck.mass);
    expect(DRIVE_PROFILES.truck.mass).toBeGreaterThan(DRIVE_PROFILES.car.mass);
    expect(DRIVE_PROFILES.car.mass).toBeGreaterThan(DRIVE_PROFILES.tempu.mass);
    expect(DRIVE_PROFILES.tempu.mass).toBeGreaterThan(DRIVE_PROFILES.moto.mass);
  });

  it('heavy vehicles accelerate slower and brake longer than a car', () => {
    for (const kind of ['bus', 'truck', 'tempu'] as DriveKind[]) {
      expect(accelAtSpeed(DRIVE_PROFILES[kind], 0, 'asphalt')).toBeLessThan(accelAtSpeed(DRIVE_PROFILES.car, 0, 'asphalt'));
      expect(brakingDistance(DRIVE_PROFILES[kind], 15, 'asphalt')).toBeGreaterThan(brakingDistance(DRIVE_PROFILES.car, 15, 'asphalt'));
    }
    // Torque curve tapers toward top speed.
    expect(accelAtSpeed(DRIVE_PROFILES.car, 35, 'asphalt')).toBeLessThan(accelAtSpeed(DRIVE_PROFILES.car, 0, 'asphalt') * 0.6);
  });

  it('loose surfaces grip less, accelerate slower and brake longer', () => {
    for (const surf of ['dirt', 'gravel', 'sand', 'grass', 'offroad'] as const) {
      expect(SURFACE_GRIP[surf].grip).toBeLessThan(SURFACE_GRIP.asphalt.grip);
      expect(brakingDistance(DRIVE_PROFILES.car, 15, surf)).toBeGreaterThan(brakingDistance(DRIVE_PROFILES.car, 15, 'asphalt'));
    }
    const asphalt = CarPhysics.forKind('car'), dirt = CarPhysics.forKind('car');
    for (const c of [asphalt, dirt]) c.velocity.set(8, 0, -15);
    for (let i = 0; i < 12; i++) {
      asphalt.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'asphalt');
      dirt.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'dirt');
    }
    expect(Math.abs(dirt.velocity.x)).toBeGreaterThan(Math.abs(asphalt.velocity.x)); // more slip on dirt
    expect(Math.abs(dirt.slip)).toBeGreaterThan(Math.abs(asphalt.slip));
  });

  it('per-kind physics: bus is slower off the line and stops longer than a car', () => {
    const run = (kind: DriveKind, seconds: number, throttle: number) => {
      const c = CarPhysics.forKind(kind);
      for (let i = 0; i < seconds * 60; i++) c.update(1 / 60, { throttle, steer: 0, handbrake: false }, 'asphalt');
      return c;
    };
    expect(run('bus', 3, 1).speed).toBeLessThan(run('car', 3, 1).speed * 0.6);
    expect(run('truck', 3, 1).speed).toBeLessThan(run('car', 3, 1).speed);
    const stopDist = (kind: DriveKind) => {
      const c = CarPhysics.forKind(kind);
      c.velocity.set(0, 0, -15);
      const z0 = c.position.z;
      for (let i = 0; i < 60 * 10 && c.speed > 0.05; i++) c.update(1 / 60, { throttle: -1, steer: 0, handbrake: false }, 'asphalt');
      return Math.abs(c.position.z - z0);
    };
    expect(stopDist('bus')).toBeGreaterThan(stopDist('car') * 1.8);
  });

  it('body rolls out of a turn, pitches under braking, moto leans in', () => {
    const car = CarPhysics.forKind('car');
    for (let i = 0; i < 60 * 3; i++) car.update(1 / 60, { throttle: 1, steer: 0.7, handbrake: false }, 'asphalt');
    expect(Math.abs(car.roll)).toBeGreaterThan(0.005);
    const braking = CarPhysics.forKind('car');
    braking.velocity.set(0, 0, -18);
    for (let i = 0; i < 30; i++) braking.update(1 / 60, { throttle: -1, steer: 0, handbrake: false }, 'asphalt');
    expect(braking.pitch).toBeGreaterThan(0.005); // nose dive
    const moto = CarPhysics.forKind('moto');
    for (let i = 0; i < 60 * 3; i++) moto.update(1 / 60, { throttle: 1, steer: 0.7, handbrake: false }, 'asphalt');
    expect(Math.abs(moto.roll)).toBeGreaterThan(0.05); // real lean
    expect(Math.sign(moto.roll)).not.toBe(Math.sign(car.roll)); // lean in vs roll out
  });

  it('ride physics honours surface kinds (dirt slides more than asphalt)', () => {
    const a = new RidePhysics('bike'), d = new RidePhysics('bike');
    for (const r of [a, d]) r.velocity.set(6, 0, -12);
    for (let i = 0; i < 12; i++) {
      a.update(1 / 60, { throttle: 0, steer: 0, brake: false }, 'asphalt');
      d.update(1 / 60, { throttle: 0, steer: 0, brake: false }, 'dirt');
    }
    expect(Math.abs(d.velocity.x)).toBeGreaterThan(Math.abs(a.velocity.x));
  });
});

describe('overhaul phase 3 — entry / exit / takeover (§4)', () => {
  it('parked car: door opens, player arcs to the seat with no teleport step', () => {
    const entry = new VehicleEntry(parkedCar);
    const player = { x: 12.2, z: 20.4 };
    expect(entry.beginEnter(player, 'driver')).toBe(true);
    expect(entry.phase).toBe('doorOpening');
    const path = runEntry(entry, 3);
    expect(entry.seated).toBe(true);
    expect(entry.doorOpen).toBeLessThan(0.2); // door closes once seated
    let maxStep = 0;
    for (let i = 1; i < path.length; i++) maxStep = Math.max(maxStep, Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
    expect(maxStep).toBeLessThan(0.12); // continuous motion at 60 fps
    const seat = entry.seatPoint('driver');
    expect(Math.hypot(entry.playerAt.x - seat.x, entry.playerAt.z - seat.z)).toBeLessThan(0.01);
    expect(entry.seatEyeY(1.6)).toBeCloseTo(DRIVE_PROFILES.car.seats.driver[1], 5);
  });

  it('exit returns the player to the door side on foot, engine off', () => {
    const entry = new VehicleEntry(parkedCar);
    entry.beginEnter({ x: 12.2, z: 20.4 }, 'driver');
    runEntry(entry, 3);
    expect(entry.toggleEngine()).toBe(true);
    expect(entry.engineOn).toBe(true);
    expect(entry.beginExit()).toBe(true);
    expect(entry.engineOn).toBe(false);
    runEntry(entry, 3);
    expect(entry.phase).toBe('onFoot');
    const door = entry.doorPoint('driver');
    expect(Math.hypot(entry.playerAt.x - door.x, entry.playerAt.z - door.z)).toBeLessThan(0.05);
    expect(entry.doorOpen).toBe(0);
  });

  it('refuses entry to a moving vehicle and exit while rolling', () => {
    const moving = new VehicleEntry({ ...parkedCar, speed: 6, parked: false, occupied: true });
    expect(moving.beginEnter({ x: 12, z: 20 }, 'driver')).toBe(false);
    expect(moving.refusal({ x: 12, z: 20 })).toMatch(/moving/);
    const entry = new VehicleEntry({ ...parkedCar });
    entry.beginEnter({ x: 12.2, z: 20.4 }, 'driver');
    runEntry(entry, 3);
    entry.vehicle.speed = 8;
    expect(entry.beginExit()).toBe(false);
    expect(entry.switchSeat()).toBe(false);
  });

  it('takeover: occupant steps out and remains present, never vanishes', () => {
    const entry = new VehicleEntry(stoppedBus);
    const door = entry.doorPoint('driver');
    expect(entry.beginEnter({ x: door.x + 0.4, z: door.z + 0.4 }, 'driver')).toBe(true);
    expect(entry.occupantOut).toBe(true);
    expect(entry.occupantAt).not.toBeNull();
    expect(entry.reaction).toMatch(/steps out/);
    runEntry(entry, 3);
    expect(entry.seated).toBe(true);
    expect(entry.occupantOut).toBe(true); // still standing at the kerb
    // Round 67 re-baseline: the yielding driver now steps
    // rearward clear of the door swing / player path instead
    // of standing in the exact spot the player walks to.
    expect(entry.occupantAt).not.toEqual(door);
    expect(Math.hypot(entry.occupantAt!.x - door.x, entry.occupantAt!.z - door.z)).toBeCloseTo(1.05, 5);
  });

  it('passenger seat: engine stays with the driver seat, seats switch at rest', () => {
    const entry = new VehicleEntry(parkedCar);
    const door = entry.doorPoint('passenger');
    expect(entry.beginEnter({ x: door.x - 0.3, z: door.z }, 'passenger')).toBe(true);
    runEntry(entry, 3);
    expect(entry.seat).toBe('passenger');
    expect(entry.toggleEngine()).toBe(false);
    expect(entry.switchSeat()).toBe(true);
    expect(entry.seat).toBe('driver');
    expect(entry.toggleEngine()).toBe(true);
  });

  it('prompts are contextual and range-limited', () => {
    expect(entryPrompt(parkedCar)).toMatch(/parked car/);
    expect(entryPrompt(stoppedBus)).toMatch(/driver to step out/);
    expect(entryPrompt({ ...parkedCar, speed: 9 })).toMatch(/moving/);
    expect(entryPrompt({ ...parkedCar, distance: 40 })).toBe('');
    expect(entryPrompt(null)).toBe('');
  });
});

describe('overhaul phase 3 — detailed models & interiors (§3/§7)', () => {
  it('car/bus/truck carry interiors, opening doors and working lamp states', () => {
    for (const kind of ['car', 'bus', 'truck'] as DriveKind[]) {
      const v = createDriveVehicle(kind);
      for (const name of ['dashboard', 'steering-wheel', 'instrument-cluster', 'speed-needle',
        'seat-driver', 'seat-passenger', 'door-driver', 'door-passenger', 'mirror-right',
        'headlamp', 'brake-lamp', 'reverse-lamp', 'plate-front', 'exhaust', 'wiper']) {
        expect(v.getObjectByName(name), `${kind}:${name}`).toBeTruthy();
      }
      const wheel = v.getObjectByName('steering-wheel')!;
      const needle = v.getObjectByName('speed-needle')!;
      const door = v.getObjectByName('door-driver')!;
      updateDriveVehicle(v, { steering: 0.4, speed: 20, brake: true, reverse: false, indicator: 1, engineOn: true, doorOpen: 1, time: 0 }, 1 / 60);
      expect(Math.abs(wheel.rotation.z)).toBeGreaterThan(0.5); // wheel turns with steering
      expect(needle.rotation.z).toBeLessThan(2.25);           // needle swept up
      expect(door.rotation.y).toBeGreaterThan(0.9);           // door swung open
      const lamps = v.userData.lamps as Record<string, THREE.MeshStandardMaterial>;
      expect(lamps.brakeLamp.emissiveIntensity).toBeGreaterThan(2);
      expect(lamps.indicatorR.emissiveIntensity).toBeGreaterThan(2);
      expect(lamps.indicatorL.emissiveIntensity).toBeLessThan(0.5);
      updateDriveVehicle(v, { steering: 0, speed: -2, brake: false, reverse: true, indicator: 0, engineOn: true, doorOpen: 0, time: 1 }, 1 / 60);
      expect(lamps.reverseLamp.emissiveIntensity).toBeGreaterThan(2);
      // R104: door eases shut like hinged metal instead of snapping.
      expect(door.rotation.y).toBeLessThan(1.05);
      for (let i = 0; i < 240; i++) updateDriveVehicle(v, { steering: 0, speed: 0, brake: false, reverse: false, indicator: 0, engineOn: true, doorOpen: 0, time: 1 }, 1 / 60);
      expect(door.rotation.y).toBeCloseTo(0, 3);
    }
  });

  it('tempu and moto reuse ride models with rider and steering group', () => {
    for (const kind of ['tempu', 'moto'] as DriveKind[]) {
      const v = createDriveVehicle(kind);
      expect(v.getObjectByName('rider')).toBeTruthy();
      expect(v.getObjectByName('steering')).toBeTruthy();
      updateDriveVehicle(v, { steering: 0.3, speed: 8, brake: false, reverse: false, indicator: 0, engineOn: true, doorOpen: 0 }, 1 / 60);
      expect(v.getObjectByName('steering')!.rotation.y).toBeCloseTo(-0.3, 5);
    }
  });

  it('model footprints match their drive profiles', () => {
    for (const kind of ['car', 'bus', 'truck'] as DriveKind[]) {
      const v = createDriveVehicle(kind);
      const size = new THREE.Box3().setFromObject(v).getSize(new THREE.Vector3());
      const P = DRIVE_PROFILES[kind];
      expect(size.z).toBeGreaterThan(P.length * 0.9);
      expect(size.z).toBeLessThan(P.length * 1.15);
      expect(size.y).toBeGreaterThan(P.height * 0.85);
      expect(size.y).toBeLessThan(P.height * 1.1);
    }
  });
});

describe('overhaul phase 3 — traffic claim (§4)', () => {
  it('nearestEnterable finds a vehicle and claim removes it from traffic for good', () => {
    const pts: [number, number][] = [[-300, 0], [0, 0], [300, 0]];
    const dist = [0, 300, 600];
    const paths = [{ road: { id: 'p3/a', cls: 'primary', width: 12, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: [0, 0, 0], dist, length: 600 }] as never[];
    const traffic = new Traffic(paths as never, [], [], 400, 0);
    for (let i = 0; i < 30; i++) traffic.update(1 / 30, new THREE.Vector3(0, 0, 0));
    const before = traffic.debugVehicles().filter(v => v.fade > 0.6).length;
    expect(before).toBeGreaterThan(0);
    const found = traffic.nearestEnterable(0, 0, 400);
    expect(found).not.toBeNull();
    expect(traffic.claimVehicle(found!.id)).toBe(true);
    expect(traffic.claimVehicle(found!.id)).toBe(false); // already claimed
    for (let i = 0; i < 90; i++) traffic.update(1 / 30, new THREE.Vector3(found!.x, 0, found!.z));
    const after = traffic.nearestEnterable(found!.x, found!.z, 400);
    expect(after?.id).not.toBe(found!.id); // never offered again
  });
});
