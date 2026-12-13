import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import {
  GroundContact, RoadGroundSampler, canStepUp, slopeGrade,
  slopeSlide, slopeSpeedFactor, STEP_UP_MAX,
} from '../src/scene/groundContact';
import { DoorSwing, DOOR_OPEN_ANGLE, DOOR_PASSABLE_ANGLE, interiorCollides, layoutInterior, deriveEnterable } from '../src/scene/interiors';
import { VehicleEntry, type EnterableVehicle } from '../src/scene/vehicleDrive';
import { CarPhysics } from '../src/scene/carPhysics';
import { RidePhysics } from '../src/scene/ridePhysics';
import { moveWalking } from '../src/scene/walkCollision';
import {
  HelicopterPhysics, assessRotorStrike, rotorTipClearance, ROTOR_RADIUS_M,
} from '../src/scene/helicopterPhysics';

const parkedCar: EnterableVehicle = { id: 7, kind: 'car', x: 10, z: 20, yaw: 0, speed: 0, parked: true, occupied: false, distance: 2 };
const run = (e: VehicleEntry, seconds: number, fps = 60) => {
  for (let i = 0; i < Math.round(seconds * fps); i++) e.update(1 / fps);
};

describe('AAA stage 5 — foot placement / ground contact', () => {
  it('kerb and door step are stepped onto smoothly, never popped or sunk', () => {
    const g = new GroundContact();
    let prev = 0, maxJump = 0;
    for (let i = 0; i < 60; i++) {
      const st = g.update(0.14, 1 / 60);
      maxJump = Math.max(maxJump, Math.abs(st.y - prev));
      prev = st.y;
      expect(st.y).toBeLessThanOrEqual(0.14);
      expect(st.grounded).toBe(true);
    }
    expect(g.y).toBeCloseTo(0.14, 3);
    expect(maxJump).toBeLessThan(0.05); // eased lift, no teleport
  });

  it('step-up limit: a ledge above STEP_UP_MAX is refused, a step is not', () => {
    expect(canStepUp(0, 0.14)).toBe(true);
    expect(canStepUp(0, STEP_UP_MAX)).toBe(true);
    expect(canStepUp(0, STEP_UP_MAX + 0.01)).toBe(false);
    const g = new GroundContact();
    for (let i = 0; i < 60; i++) g.update(0.8, 1 / 60);
    expect(g.y).toBe(0); // never climbs a wall by walking
  });

  it('stepping down a kerb follows promptly (no floating); a deep drop falls and lands once', () => {
    const g = new GroundContact();
    g.snap(0.14);
    for (let i = 0; i < 30; i++) g.update(0, 1 / 60);
    expect(g.y).toBeCloseTo(0, 3);
    expect(g.grounded).toBe(true);
    const f = new GroundContact();
    f.snap(3);
    let landed = 0, airborne = 0;
    for (let i = 0; i < 180; i++) {
      const st = f.update(0, 1 / 60);
      if (!st.grounded) airborne++;
      if (st.landed) landed++;
      expect(st.y).toBeGreaterThanOrEqual(0);
    }
    expect(airborne).toBeGreaterThan(10);
    expect(landed).toBe(1);
    expect(f.y).toBe(0);
  });

  it('stair ramp is tracked with centimetre lag at walk and run pace', () => {
    for (const pace of [2, 5]) {
      const g = new GroundContact();
      let target = 0;
      for (let i = 0; i < 60 * 3 && target < 3.05; i++) {
        target = Math.min(3.05, target + pace * (3.05 / 4.2) / 60);
        g.update(target, 1 / 60);
      }
      expect(Math.abs(g.y - 3.05)).toBeLessThan(0.05);
    }
  });

  it('road sampler: carriageway height, kerb blend, off-road plane, grade', () => {
    const s = new RoadGroundSampler([
      { ax: -50, az: 0, bx: 50, bz: 0, ay: 0.3, by: 0.3, width: 7, surface: 'asphalt' },
      { ax: 100, az: -50, bx: 100, bz: 50, ay: 0, by: 6, width: 7, surface: 'asphalt' },
    ]);
    expect(s.sample(0, 0)).toMatchObject({ height: 0.3, onRoad: true });
    const kerb = s.sample(0, 3.8); // 0.3 m past the edge
    expect(kerb.height).toBeGreaterThan(0);
    expect(kerb.height).toBeLessThan(0.3);
    expect(kerb.onRoad).toBe(false);
    expect(s.sample(0, 30).height).toBe(0); // flat plane away from roads
    expect(s.gradeAlong(100, 0, 0, 1)).toBeCloseTo(0.06, 2); // 6 m over 100 m
    expect(slopeGrade(0, 1, 4)).toBe(0.25);
  });

  it('slope footing: uphill slows, gentle downhill helps, past grip slides gently', () => {
    expect(slopeSpeedFactor(0)).toBe(1);
    expect(slopeSpeedFactor(0.3)).toBeLessThan(0.9);
    expect(slopeSpeedFactor(-0.3)).toBeGreaterThan(1);
    expect(slopeSpeedFactor(1.2)).toBe(0.25);
    expect(slopeSlide(0.3, 0)).toEqual({ x: 0, z: 0 });
    const slide = slopeSlide(1.4, 0);
    expect(slide.x).toBeLessThan(0); // downhill
    expect(Math.hypot(slide.x, slide.z)).toBeLessThanOrEqual(2.2); // never violent
  });

  it('player and NPC wiring is in place (ground target, foot sampler, hand pumps untouched)', () => {
    const explore = fs.readFileSync('src/scene/explore.ts', 'utf8');
    const people = fs.readFileSync('src/scene/people.ts', 'utf8');
    const city = fs.readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(explore).toContain('walkGroundTarget');
    expect(explore).toContain('STEP_UP_MAX');
    expect(people).toContain('groundAt');
    expect(people).toContain('canStepUp');
    expect(city).toContain('RoadGroundSampler');
    const details = fs.readFileSync('src/scene/groundDetails.ts', 'utf8');
    expect(details.toLowerCase()).toContain('pump');
  });
});

describe('AAA stage 5 — building door / entry timing', () => {
  it('door swing eases with a latch pause and never overshoots', () => {
    const d = new DoorSwing(false);
    d.setOpen(true);
    expect(d.update(1 / 60)).toBe(0); // latch pause first
    let prev = 0, maxStep = 0, t = 0;
    while (d.moving && t < 3) {
      const a = d.update(1 / 60);
      maxStep = Math.max(maxStep, a - prev);
      expect(a).toBeGreaterThanOrEqual(prev);
      expect(a).toBeLessThanOrEqual(DOOR_OPEN_ANGLE);
      prev = a; t += 1 / 60;
    }
    expect(d.angle).toBe(DOOR_OPEN_ANGLE);
    expect(t).toBeGreaterThan(0.6);
    expect(t).toBeLessThan(1.2);
    expect(maxStep).toBeLessThan(0.09); // eased, no snap
    d.setOpen(false);
    t = 0;
    while (d.moving && t < 3) { d.update(1 / 60); t += 1 / 60; }
    expect(d.angle).toBe(0); // soft latch, no slam past frame
  });

  it('doorway is passable only once the panel has swung clear', () => {
    const d = new DoorSwing(false);
    d.setOpen(true);
    expect(d.passable()).toBe(false);
    let guard = 0;
    while (!d.passable() && guard++ < 300) d.update(1 / 60);
    expect(d.angle).toBeGreaterThanOrEqual(DOOR_PASSABLE_ANGLE);
    // Collision gate honours the live angle.
    const eb = deriveEnterable(
      { id: 'way/stage5', polygon: [[[0, 0], [0.0001, 0], [0.0001, 0.0001], [0, 0.0001], [0, 0]]], height: 6, kind: 'house' } as never,
      [[-5, -4], [5, -4], [5, 4], [-5, 4]], () => 1)!;
    const layout = layoutInterior(eb);
    const hz = eb.depth / 2 - 0.18;
    expect(interiorCollides(eb, layout, eb.doorX, hz + 0.1, 0.32, true, 0, 0.2)).toBe(true);
    expect(interiorCollides(eb, layout, eb.doorX, hz + 0.1, 0.32, true, 0, 1.85)).toBe(false);
    expect(interiorCollides(eb, layout, eb.doorX, hz + 0.1, 0.32, false, 0, 1.85)).toBe(true);
  });

  it('locked rattle moves a few degrees and settles shut; swing holds for a player in the arc', () => {
    const d = new DoorSwing(false);
    d.rattle();
    let peak = 0;
    for (let i = 0; i < 60; i++) peak = Math.max(peak, d.update(1 / 60));
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(0.06);
    expect(d.angle).toBe(0);
    const held = new DoorSwing(false);
    held.setOpen(true);
    for (let i = 0; i < 120; i++) held.update(1 / 60, true);
    expect(held.angle).toBe(0); // never pushes through the player
    for (let i = 0; i < 180; i++) held.update(1 / 60, false);
    expect(held.angle).toBe(DOOR_OPEN_ANGLE);
  });
});

describe('AAA stage 5 — vehicle entry / exit polish', () => {
  it('exit opens the door fully before the body moves (no panel clip)', () => {
    const e = new VehicleEntry(parkedCar);
    e.beginEnter({ x: 12.2, z: 20.4 }, 'driver');
    run(e, 3);
    expect(e.beginExit()).toBe(true);
    const seat = e.seatPoint('driver');
    let movedBeforeOpen = false;
    for (let i = 0; i < 180 && e.phase === 'unseating'; i++) {
      e.update(1 / 60);
      const moved = Math.hypot(e.playerAt.x - seat.x, e.playerAt.z - seat.z);
      if (moved > 0.05 && e.doorOpen < 0.95) movedBeforeOpen = true;
    }
    expect(movedBeforeOpen).toBe(false);
    run(e, 2);
    expect(e.phase).toBe('onFoot');
    expect(e.doorOpen).toBe(0);
  });

  it('exit placement picks a clear side; fully boxed-in exit is refused, player stays seated', () => {
    const e = new VehicleEntry(parkedCar);
    e.beginEnter({ x: 12.2, z: 20.4 }, 'driver');
    run(e, 3);
    const door = e.doorPoint('driver');
    // Wall tight on the driver side: exit must choose elsewhere.
    expect(e.beginExit((x) => x < door.x - 0.4)).toBe(true);
    run(e, 3);
    expect(e.phase).toBe('onFoot');
    expect(e.playerAt.x).toBeLessThan(door.x - 0.4);
    const boxed = new VehicleEntry(parkedCar);
    boxed.beginEnter({ x: 12.2, z: 20.4 }, 'driver');
    run(boxed, 3);
    expect(boxed.beginExit(() => false)).toBe(false);
    expect(boxed.exitRefusal).toMatch(/No clear space/);
    expect(boxed.seated).toBe(true);
    // Every candidate stands outside the bodywork.
    for (const c of boxed.exitCandidates()) {
      const inside = Math.abs(c.x - parkedCar.x) < 0.91 && Math.abs(c.z - parkedCar.z) < 2.15;
      expect(inside).toBe(false);
    }
  });

  it('entry refuses a blocked door side with a reason instead of clipping', () => {
    const e = new VehicleEntry(parkedCar);
    expect(e.beginEnter({ x: 12.2, z: 20.4 }, 'driver', () => false)).toBe(false);
    expect(e.reaction).toMatch(/blocked/);
    expect(e.phase).toBe('onFoot');
    const ok = new VehicleEntry(parkedCar);
    expect(ok.beginEnter({ x: 12.2, z: 20.4 }, 'driver', () => true)).toBe(true);
  });
});

describe('AAA stage 5 — collision edge cases', () => {
  it('car slides along a wall keeping tangential speed; head-on still bounces', () => {
    const wall = (x: number) => x > 2; // wall plane at x=2
    const car = CarPhysics.forKind('car');
    car.velocity.set(6, 0, -14); // diagonal into the wall
    for (let i = 0; i < 30; i++) car.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'asphalt', wall);
    expect(car.position.x).toBeLessThanOrEqual(2.01);
    expect(car.position.z).toBeLessThan(-3); // kept sliding along it
    expect(car.velocity.z).toBeLessThan(-2); // tangential speed retained
    const headOn = CarPhysics.forKind('car');
    headOn.velocity.set(0, 0, -20);
    for (let i = 0; i < 60; i++) headOn.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'asphalt', (_x, z) => z < -3);
    expect(headOn.collided || headOn.velocity.z > -20).toBe(true);
    expect(headOn.position.z).toBeGreaterThan(-3.2);
  });

  it('wall corner: walker slides around the corner without sticking or tunnelling', () => {
    const blocked = (x: number, z: number, r: number) =>
      (Math.abs(x - 1) < r && z < 2) || (Math.abs(z - 2) < r && x > -2);
    let pos = { x: 0, z: 0 };
    for (let i = 0; i < 120; i++) pos = moveWalking(pos, { x: 0.05, z: 0.05 }, blocked);
    expect(pos.x).toBeLessThan(1); // never through either wall
    expect(pos.z).toBeLessThan(2);
    expect(pos.x).toBeGreaterThan(0.5); // but did slide up to the corner
    expect(pos.z).toBeGreaterThan(1.5);
  });

  it('high-speed tunnelling guard: car and walker cannot skip a thin wall', () => {
    const car = CarPhysics.forKind('car');
    car.velocity.set(0, 0, -42); // top speed
    let crossed = false;
    for (let i = 0; i < 120; i++) {
      car.update(1 / 30, { throttle: 1, steer: 0, handbrake: false }, 'asphalt',
        (_x, z) => z < -5 && z > -5.3);
      if (car.position.z < -5.3) crossed = true;
    }
    expect(crossed).toBe(false);
    const walk = moveWalking({ x: 0, z: 0 }, { x: 0, z: -8 },
      (_x, z, r) => Math.abs(z + 2) < r);
    expect(walk.z).toBeGreaterThan(-2);
    expect(walk.blocked).toBe(true);
  });

  it('slope grip: car rolls downhill past grip, brake holds within it; flat is legacy', () => {
    const flat = CarPhysics.forKind('car');
    for (let i = 0; i < 120; i++) flat.update(1 / 60, { throttle: 0, steer: 0, handbrake: true }, 'asphalt', undefined, 0, 0);
    expect(Math.abs(flat.speed)).toBeLessThan(0.01);
    const held = CarPhysics.forKind('car');
    for (let i = 0; i < 120; i++) held.update(1 / 60, { throttle: 0, steer: 0, handbrake: true }, 'asphalt', undefined, 0, 0.25);
    expect(Math.abs(held.speed)).toBeLessThan(0.05); // handbrake holds on asphalt grade
    const sliding = CarPhysics.forKind('car');
    for (let i = 0; i < 120; i++) sliding.update(1 / 60, { throttle: 0, steer: 0, handbrake: true }, 'offroad', undefined, 0, 0.6);
    expect(sliding.speed).toBeLessThan(-0.5); // loose steep slope: slides downhill
    const uphill = CarPhysics.forKind('car');
    uphill.velocity.set(0, 0, -10);
    const level = CarPhysics.forKind('car');
    level.velocity.set(0, 0, -10);
    for (let i = 0; i < 60; i++) {
      uphill.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'asphalt', undefined, 0, 0.12);
      level.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, 'asphalt');
    }
    expect(uphill.speed).toBeLessThan(level.speed - 0.5); // gravity works uphill
    const ride = new RidePhysics('bike');
    for (let i = 0; i < 120; i++) ride.update(1 / 60, { throttle: 0, steer: 0, brake: true }, 'offroad', undefined, 0, 0.6);
    expect(ride.speed).toBeLessThan(-0.3);
  });

  it('rotor strike: classification, tip clearance, people never targets', () => {
    expect(assessRotorStrike(0, 0.1).kind).toBe('none'); // rotor barely turning
    expect(assessRotorStrike(1, 1).kind).toBe('graze');
    expect(assessRotorStrike(6, 1).kind).toBe('strike');
    expect(assessRotorStrike(14, 1).kind).toBe('severe');
    expect(assessRotorStrike(14, 1).damage).toBeLessThan(1); // survivable, engine may fail
    // Disc at rest is above head height; extreme tilt low down strikes ground.
    expect(rotorTipClearance(0, 1.25, 0)).toBeGreaterThan(1.9);
    expect(rotorTipClearance(0, 1.25, 0.42)).toBeGreaterThan(0.8);
    expect(rotorTipClearance(0, 1.25, 0.9)).toBeLessThan(0.05);
    expect(ROTOR_RADIUS_M).toBeCloseTo(4.58, 2);
    const explore = fs.readFileSync('src/scene/explore.ts', 'utf8');
    expect(explore).toContain('Rotor strike');
    expect(explore).toContain('Rotor clearance low');
    expect(explore).toContain('people are never strike');
  });

  it('helicopter ground rotor strike damages and levels, rate-limited, pilot unharmed', () => {
    const h = new HelicopterPhysics(1.25);
    h.rotorSpeed = 1;
    h.position.y = 1.25 + 0.4; // just airborne
    h.pitch = 0.85; h.roll = 0.3; // extreme tilt: tip in the ground
    h.velocity.set(0, 0.5, 0);
    for (let i = 0; i < 30; i++) h.update(1 / 60, { forward: 0, lateral: 0, yaw: 0, lift: 1 });
    expect(h.rotorStrikes).toBeGreaterThanOrEqual(1);
    expect(h.damage).toBeGreaterThan(0);
    expect(h.crashed).toBe(false);
  });
});
