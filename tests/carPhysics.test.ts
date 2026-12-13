import { describe, expect, it } from 'vitest';
import { CarPhysics, type CarInput } from '../src/scene/carPhysics';

const idle: CarInput = { throttle: 0, steer: 0, handbrake: false };
function run(car: CarPhysics, seconds: number, input: CarInput, fps = 60, surface: 'road' | 'offroad' = 'road') {
  for (let i = 0; i < Math.round(seconds * fps); i++) car.update(1 / fps, input, surface);
}

describe('free arcade car physics', () => {
  it('does not rotate at rest and turns freely while accelerating without a road route', () => {
    const car = new CarPhysics();
    run(car, 1, { ...idle, steer: 1 });
    expect(car.yaw).toBe(0);
    run(car, 2, { ...idle, throttle: 1, steer: 1 });
    expect(car.yaw).toBeLessThan(0);
    expect(car.position.x).toBeGreaterThan(1);
    expect(car.velocity.length()).toBeGreaterThan(5);
  });

  it('brakes forwards motion before engaging reverse, then reverses the steering direction', () => {
    const car = new CarPhysics();
    run(car, 2, { ...idle, throttle: 1 });
    const forwardSpeed = car.speed;
    run(car, .3, { ...idle, throttle: -1 });
    expect(car.speed).toBeGreaterThan(0);
    expect(car.speed).toBeLessThan(forwardSpeed);
    run(car, 3, { ...idle, throttle: -1 });
    expect(car.speed).toBeLessThan(0);
    const yaw = car.yaw;
    run(car, .2, { ...idle, throttle: -1, steer: 1 });
    expect(car.yaw).toBeGreaterThan(yaw);
    expect(car.speed).toBeGreaterThanOrEqual(-10);
  });

  it('preserves more lateral slip with handbrake or on loose ground', () => {
    const road = new CarPhysics(), drift = new CarPhysics(), offroad = new CarPhysics();
    for (const car of [road, drift, offroad]) car.velocity.set(8, 0, -15);
    run(road, .2, idle);
    run(drift, .2, { ...idle, handbrake: true });
    run(offroad, .2, idle, 60, 'offroad');
    expect(Math.abs(drift.velocity.x)).toBeGreaterThan(Math.abs(road.velocity.x));
    expect(Math.abs(offroad.velocity.x)).toBeGreaterThan(Math.abs(road.velocity.x));
    expect(drift.speed).toBeLessThan(road.speed);
  });

  it('returns the same position and speed at 30, 60 and 120 fps', () => {
    const cars = [30, 60, 120].map(fps => {
      const car = new CarPhysics();
      run(car, 3, { ...idle, throttle: 1, steer: .2 }, fps);
      return car;
    });
    for (const car of cars.slice(1)) {
      expect(car.position.distanceTo(cars[0].position)).toBeLessThan(1e-7);
      expect(car.velocity.distanceTo(cars[0].velocity)).toBeLessThan(1e-7);
      expect(car.yaw).toBeCloseTo(cars[0].yaw, 8);
    }
  });

  it('rebounds from a narrow wall rather than stepping through it', () => {
    const car = new CarPhysics();
    car.velocity.z = -42;
    car.update(.1, idle, 'road', (_x, z) => z < -.7 && z > -.9);
    expect(car.collided).toBe(true);
    expect(car.collisions).toBeGreaterThan(0);
    expect(car.position.z).toBeGreaterThan(-.7);
    expect(car.velocity.z).toBeGreaterThan(0);
  });

  it('ramps acceleration from rest but brakes instantly', () => {
    const car = new CarPhysics();
    run(car, .1, { ...idle, throttle: 1 });
    expect(car.speed).toBeGreaterThan(.05);
    expect(car.speed).toBeLessThan(.5); // an unsmoothed throttle would already be ~0.83
    run(car, 3, { ...idle, throttle: 1 });
    expect(car.speed).toBeGreaterThan(15);
    const before = car.speed;
    run(car, .3, { ...idle, throttle: -1 });
    expect(before - car.speed).toBeGreaterThan(3); // braking is not smoothed
  });

  it('limits fast and reverse travel, and drops a long-stall catch-up', () => {
    const car = new CarPhysics();
    run(car, 20, { ...idle, throttle: 1 });
    expect(car.speed).toBeLessThanOrEqual(42);
    const before = car.position.clone();
    car.update(20, { ...idle, throttle: 1 });
    expect(car.position.distanceTo(before)).toBeLessThan(11);
  });

  it('cannot drive through a thick building wall when partially embedded and slides along angled walls', () => {
    const thickWall = (_x: number, z: number) => z < -1;
    const car = new CarPhysics();
    car.position.set(0, 0, -1.4);
    for (let i = 0; i < 120; i++) car.update(1 / 60, { ...idle, throttle: 1 }, 'road', thickWall);
    expect(car.position.z).toBeGreaterThan(-1.5);

    const slider = new CarPhysics();
    slider.velocity.set(12, 0, -12);
    slider.update(.2, idle, 'road', (_x, z) => z < -1);
    expect(slider.position.x).toBeGreaterThan(.5);
    expect(slider.position.z).toBeGreaterThan(-1);
  });
});
