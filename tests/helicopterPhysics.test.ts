import { describe, expect, it } from 'vitest';
import { HelicopterPhysics, type HelicopterInput } from '../src/scene/helicopterPhysics';

const idle: HelicopterInput = { forward: 0, lateral: 0, yaw: 0, lift: 0 };
function run(model: HelicopterPhysics, seconds: number, input = idle, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) model.update(1 / fps, input);
  return model;
}
function airborne() {
  const model = new HelicopterPhysics();
  model.position.y = 100; model.rotorSpeed = 1;
  return model;
}

describe('assisted helicopter dynamics', () => {
  it('starts on the skids, spools up and takes off with collective', () => {
    const model = run(new HelicopterPhysics(), 2);
    expect(model.grounded).toBe(true);
    expect(model.position.y).toBe(model.groundHeight);
    expect(model.rotorSpeed).toBeGreaterThan(.98);
    run(model, 2, { ...idle, lift: 1 });
    expect(model.grounded).toBe(false);
    expect(model.position.y).toBeGreaterThan(6);
    expect(model.crashed).toBe(false);
  });
  it('settles into a slow descent after controls are released, with no altitude lock', () => {
    const model = airborne();
    model.update(1 / 60, idle);
    expect(model.verticalSpeed).toBeLessThan(0);
    expect(model.verticalSpeed).toBeGreaterThan(-.1);
    run(model, 6);
    expect(model.verticalSpeed).toBeGreaterThan(-1.6);
    expect(model.verticalSpeed).toBeLessThan(-1.2);
    expect(model.position.y).toBeLessThan(95);
    expect(model.position.y).toBeGreaterThan(90);
    expect(model.crashed).toBe(false);
  });
  it('regains lift promptly and transitions back to descent smoothly on release', () => {
    const model = run(airborne(), 6);
    expect(model.verticalSpeed).toBeLessThan(-1.2);
    run(model, .5, { ...idle, lift: 1 });
    expect(model.verticalSpeed).toBeGreaterThan(.8);
    run(model, 1.5, { ...idle, lift: 1 });
    const height = model.position.y, climb = model.verticalSpeed;
    expect(climb).toBeGreaterThan(3);
    model.update(1 / 60, idle);
    expect(model.verticalSpeed).toBeGreaterThan(climb - .2);
    run(model, 6);
    expect(model.verticalSpeed).toBeLessThan(-1.2);
    expect(model.position.y).toBeGreaterThan(height - 5);
  });
  it('can settle from flight onto the skids without a hard-landing crash', () => {
    const model = airborne(); model.position.y = model.groundHeight + 12;
    run(model, 15);
    expect(model.grounded).toBe(true);
    expect(model.crashed).toBe(false);
    expect(model.position.y).toBe(model.groundHeight);
    expect(model.verticalSpeed).toBe(0);
  });
  it('tilts before accelerating, retains momentum and self-levels on release', () => {
    const model = airborne(); run(model, 2, { ...idle, forward: 1 });
    expect(model.pitch).toBeLessThan(-.35);
    expect(model.position.z).toBeLessThan(-3);
    const speed = model.speed, position = model.position.z;
    model.update(1 / 60, idle);
    expect(model.speed).toBeGreaterThan(speed * .9);
    run(model, 5);
    expect(Math.abs(model.pitch)).toBeLessThan(.001);
    expect(model.position.z).toBeLessThan(position);
    expect(model.speed).toBeGreaterThan(speed * .45);
    expect(model.speed).toBeLessThan(speed);
  });
  it('builds speed progressively under sustained forward cyclic rather than selecting a target speed', () => {
    const model = airborne();
    run(model, 2, { ...idle, forward: 1 });
    const first = model.speed;
    run(model, 4, { ...idle, forward: 1 });
    expect(first).toBeGreaterThan(4);
    expect(model.speed).toBeGreaterThan(first * 2);
    expect(model.position.z).toBeLessThan(-45);
    expect(model.crashed).toBe(false);
  });
  it('coasts after release and brakes with opposite cyclic before reversing', () => {
    const coast = run(airborne(), 6, { ...idle, forward: 1 });
    const brake = run(airborne(), 6, { ...idle, forward: 1 });
    const initial = coast.speed;
    run(coast, 2);run(brake, 2, { ...idle, forward: -1 });
    expect(coast.speed).toBeGreaterThan(initial * .75);
    expect(brake.speed).toBeLessThan(coast.speed * .8);
    expect(brake.velocity.z).toBeLessThan(0);
    run(brake, 6, { ...idle, forward: -1 });
    expect(brake.velocity.z).toBeGreaterThan(0);
    expect(brake.pitch).toBeGreaterThan(.4);
  });
  it('uses aerodynamic resistance to bound cruise and boost speeds without a diagonal advantage', () => {
    const forward = airborne(), boost = airborne(), diagonal = airborne();
    for (const model of [forward, boost, diagonal])model.position.y=1000;
    run(forward, 90, { ...idle, forward: 1 });
    run(boost, 90, { ...idle, forward: 1, boost: true });
    run(diagonal, 90, { ...idle, forward: 1, lateral: 1 });
    expect(forward.speed * 3.6).toBeGreaterThan(110);
    expect(forward.speed * 3.6).toBeLessThan(140);
    expect(boost.speed * 3.6).toBeGreaterThan(forward.speed * 3.6 + 20);
    expect(boost.speed * 3.6).toBeLessThan(175);
    expect(diagonal.speed).toBeLessThanOrEqual(forward.speed * 1.01);
    const cruise=forward.speed;run(forward, 10, { ...idle, forward: 1 });
    expect(Math.abs(forward.speed-cruise)).toBeLessThan(.01);
  });
  it('keeps cyclic translation separate from yaw pedals', () => {
    const lateral = run(airborne(), 2, { ...idle, lateral: 1 });
    expect(lateral.position.x).toBeGreaterThan(3);
    expect(lateral.roll).toBeLessThan(-.35);
    expect(lateral.yaw).toBe(0);
    const yaw = run(airborne(), 2, { ...idle, yaw: 1 });
    expect(yaw.yaw).toBeGreaterThan(1);
    expect(Math.hypot(yaw.position.x, yaw.position.z)).toBeCloseTo(0);
  });
  it('has the same trajectory across frame rates', () => {
    const models = [30, 60, 120].map(fps => run(airborne(), 4, { ...idle, forward: .6, lateral: .4, yaw: .2, lift: .4 }, fps));
    for (const model of models.slice(1)) expect(model.position.distanceTo(models[0].position)).toBeLessThan(1e-6);
  });
  it('lands gently and remains grounded after collective release', () => {
    const model = airborne(); model.position.y = model.groundHeight + .02; model.velocity.y = -1;
    run(model, .1);
    expect(model.grounded).toBe(true);
    expect(model.crashed).toBe(false);
    run(model, 2);
    expect(model.position.y).toBe(model.groundHeight);
  });
  it('recognizes hard landings and freezes a collision while rotors spin down', () => {
    const model = airborne(); model.position.y = model.groundHeight + .02; model.velocity.y = -8;
    run(model, .1);
    expect(model.crashed).toBe(true);
    expect(model.crashReason).toContain('descent');
    const position = model.position.clone();
    run(model, 3, { ...idle, lift: 1, forward: 1 });
    expect(model.position.equals(position)).toBe(true);
    expect(model.rotorSpeed).toBeLessThan(.03);
    expect(model.velocity.length()).toBe(0);
  });
  it('clamps malformed input and ignores invalid time or long frame stalls', () => {
    const model = airborne();
    model.update(NaN, idle); model.update(-1, idle);
    expect(model.position.y).toBe(100);
    model.update(100, { forward: NaN, lateral: Infinity, yaw: NaN, lift: 10 });
    expect(model.position.y).toBeLessThan(101);
    expect(Number.isFinite(model.position.length())).toBe(true);
  });
  it('does not yaw-spin on the skids and supports gentle rooftop landings at dynamic groundHeight', () => {
    const model = run(new HelicopterPhysics(), 2, { ...idle, yaw: 1 });
    expect(model.grounded).toBe(true);
    expect(model.yaw).toBe(0);
    const roof = airborne();
    roof.position.y = 22;
    for (let i = 0; i < 60 * 10; i++) roof.update(1 / 60, idle, 21.6);
    expect(roof.grounded).toBe(true);
    expect(roof.crashed).toBe(false);
    expect(roof.position.y).toBeCloseTo(21.6);
  });
});
