import { describe, expect, it } from 'vitest';
import { HelicopterPhysics, assessTouchdown, type HelicopterInput } from '../src/scene/helicopterPhysics';
import { createHelicopterCockpit, updateHelicopterCockpit } from '../src/scene/helicopterCockpit';

const idle: HelicopterInput = { forward: 0, lateral: 0, yaw: 0, lift: 0 };
function run(model: HelicopterPhysics, seconds: number, input = idle, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) model.update(1 / fps, input);
  return model;
}
function airborne(y = 100) {
  const model = new HelicopterPhysics();
  model.position.y = y; model.rotorSpeed = 1; model.grounded = false;
  return model;
}

describe('overhaul phase 7 helicopter (§13/§26)', () => {
  it('classifies touchdowns: gentle, firm, hard, crash', () => {
    expect(assessTouchdown(-1, 0, 0).kind).toBe('gentle');
    expect(assessTouchdown(-3, 0, 0).kind).toBe('firm');
    expect(assessTouchdown(-5, 0, 0).kind).toBe('hard');
    expect(assessTouchdown(-8, 0, 0).kind).toBe('crash');
    expect(assessTouchdown(-1, 12, 0).kind).toBe('hard');
    expect(assessTouchdown(-1, 20, 0).kind).toBe('crash');
    expect(assessTouchdown(-3, 0, 0).damage).toBeGreaterThan(0);
  });

  it('firm landing damages the airframe but does not crash', () => {
    const model = airborne();
    model.position.y = model.groundHeight + .05; model.velocity.y = -3;
    run(model, .2);
    expect(model.grounded).toBe(true);
    expect(model.crashed).toBe(false);
    expect(model.damage).toBeGreaterThan(0);
    expect(model.lastTouchdown).toBe('firm');
  });

  it('engine shutdown on the ground spools the rotor down and blocks takeoff', () => {
    const model = run(new HelicopterPhysics(), 2);
    expect(model.rotorSpeed).toBeGreaterThan(.98);
    model.setEngine(false);
    run(model, 6, { ...idle, lift: 1 });
    expect(model.rotorSpeed).toBeLessThan(.1);
    expect(model.grounded).toBe(true);
    model.setEngine(true);
    run(model, 3, { ...idle, lift: 1 });
    expect(model.grounded).toBe(false);
  });

  it('autorotates after engine failure and flares to a survivable landing', () => {
    const model = airborne(120);
    expect(model.applyDamage(1)).toBe(true);
    expect(model.engineFailed).toBe(true);
    expect(model.engineOn).toBe(false);
    // Descend in autorotation, forward cyclic for airspeed,
    // flare with collective in the last metres.
    for (let i = 0; i < 60 * 60 && !model.grounded && !model.crashed; i++) {
      const flare = model.agl < 10;
      model.update(1 / 60, { forward: flare ? -.55 : .7, lateral: 0, yaw: 0, lift: flare ? 1 : 0 });
    }
    expect(model.crashed).toBe(false);
    expect(model.grounded).toBe(true);
    expect(model.rotorSpeed).toBeGreaterThan(.2);
  });

  it('ground effect softens the sink near the surface', () => {
    const high = run(airborne(100), 6);
    const low = airborne();
    low.position.y = low.groundHeight + 3;
    run(low, 2.5);
    // Still descending (lands eventually) but slower than the
    // free-air neutral sink.
    expect(low.verticalSpeed).toBeGreaterThan(high.verticalSpeed);
    expect(low.verticalSpeed).toBeLessThan(0);
  });

  it('translational lift reduces sink at airspeed', () => {
    const hover = run(airborne(200), 6);
    const fast = airborne(200);
    fast.velocity.z = -18;
    run(fast, 6, { ...idle, forward: .55 });
    expect(fast.speed).toBeGreaterThan(10);
    expect(fast.verticalSpeed).toBeGreaterThan(hover.verticalSpeed);
  });

  it('wind carries the helicopter and drag acts on airspeed', () => {
    const model = airborne(200);
    model.wind.set(6, 0, 0);
    run(model, 20, { ...idle, lift: .28 });
    expect(model.velocity.x).toBeGreaterThan(3);
    expect(model.position.x).toBeGreaterThan(30);
  });

  it('vortex-ring state robs lift in a fast vertical descent and recovers forward', () => {
    const model = airborne(300);
    model.velocity.y = -6;
    run(model, 1.5, { ...idle, lift: .4 });
    expect(model.vortexRing).toBe(true);
    const sinkInRing = model.verticalSpeed;
    run(model, 4, { forward: 1, lateral: 0, yaw: 0, lift: .6 });
    expect(model.vortexRing).toBe(false);
    expect(model.speed).toBeGreaterThan(6);
    expect(sinkInRing).toBeLessThan(-2);
  });

  it('damage degrades climb performance', () => {
    const clean = run(airborne(200), 4, { ...idle, lift: 1 });
    const hurt = airborne(200);
    hurt.applyDamage(.8);
    run(hurt, 4, { ...idle, lift: 1 });
    expect(hurt.verticalSpeed).toBeLessThan(clean.verticalSpeed);
    expect(hurt.position.y).toBeLessThan(clean.position.y);
  });

  it('hover assist damps drift with centred cyclic at low altitude', () => {
    const model = airborne();
    model.position.y = model.groundHeight + 20;
    model.velocity.x = 2.5;
    run(model, 4, { ...idle, lift: .28 });
    expect(Math.abs(model.velocity.x)).toBeLessThan(.6);
  });

  it('heading wraps to compass degrees', () => {
    const model = new HelicopterPhysics();
    expect(model.heading).toBeCloseTo(0);
    model.yaw = -Math.PI / 2;
    expect(model.heading).toBeCloseTo(90);
    model.yaw = Math.PI;
    expect(model.heading).toBeCloseTo(180);
  });

  it('cockpit has live VSI, rotor RPM, compass and warning lamp', () => {
    const cockpit = createHelicopterCockpit();
    for (const name of ['airspeed', 'altitude', 'attitude', 'vertical-speed', 'rotor-rpm', 'compass', 'cockpit-warning', 'cockpit-cyclic', 'cockpit-collective']) {
      expect(cockpit.getObjectByName(name), name).toBeTruthy();
    }
    updateHelicopterCockpit(cockpit, {
      speed: 20, altitude: 120, verticalSpeed: -3, rotorSpeed: .95,
      pitch: -.1, roll: .05, yaw: 0, forward: .5, lateral: 0, lift: .4,
      heading: 90, warning: true, damage: .6,
    });
    const compass = cockpit.getObjectByName('compass-needle')!;
    expect(compass.rotation.z).toBeCloseTo(-Math.PI / 2);
    const vsi = cockpit.getObjectByName('vertical-speed-needle')!;
    expect(Number.isFinite(vsi.rotation.z)).toBe(true);
  });
});
