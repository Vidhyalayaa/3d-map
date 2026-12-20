import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DOG_COUNT, DogPack, buildDogGeometry, dogActivityFor, dogRestFor, dogSpeedFor, dogWagFor,
} from '../src/scene/dogs';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const dogsSrc = readFileSync(new URL('../src/scene/dogs.ts', import.meta.url), 'utf8');

describe('R145 — stray dogs (animals & birds)', () => {
  it('activity is lively in mild daylight, resting at night/rain/heat', () => {
    expect(dogActivityFor(0, 0, 0)).toBe(1);
    expect(dogActivityFor(1, 0, 0)).toBeLessThan(0.45);
    expect(dogActivityFor(0, 1, 0)).toBeLessThan(0.55);
    expect(dogActivityFor(0, 0, 1)).toBeLessThan(0.7);
    expect(dogActivityFor(1, 1, 1)).toBeGreaterThanOrEqual(0.12);
  });

  it('rest cycle eases, never snaps, and rests more when inactive', () => {
    let restDay = 0, restNight = 0;
    for (let t = 0; t < 400; t += 0.5) {
      const a = dogRestFor(t, 3, 1), b = dogRestFor(t + 0.5, 3, 1);
      expect(Math.abs(b - a)).toBeLessThan(0.2);
      restDay += a; restNight += dogRestFor(t, 3, 0.15);
    }
    expect(restNight).toBeGreaterThan(restDay * 1.8);
    expect(restDay).toBeGreaterThan(0); // dogs do lie down by day too
  });

  it('speed is exactly 0 lying down, an amble while wandering', () => {
    expect(dogSpeedFor(1, 1)).toBe(0);
    expect(dogSpeedFor(0, 1)).toBeCloseTo(1.3);
    expect(dogSpeedFor(0, 0.15)).toBeLessThan(dogSpeedFor(0, 1));
    expect(dogWagFor(0)).toBeGreaterThan(dogWagFor(1));
  });

  it('pack stays inside the park, off traffic, deterministic', () => {
    const pack = new DogPack([100, -50], 60);
    expect(pack.dogs).toHaveLength(DOG_COUNT);
    for (let s = 0; s < 120; s++) pack.update(0.5, 0, 0, 0);
    for (const d of pack.dogs) {
      expect(Math.hypot(d.pos.x - 100, d.pos.z + 50)).toBeLessThanOrEqual(42);
      expect(d.pos.y).toBeGreaterThanOrEqual(0);
      expect(d.pos.y).toBeLessThan(0.1);
    }
    const again = new DogPack([100, -50], 60);
    for (let s = 0; s < 120; s++) again.update(0.5, 0, 0, 0);
    expect(again.dogs[0].pos.x).toBeCloseTo(pack.dogs[0].pos.x);
  });

  it('dogs move less at night than by day over the same span', () => {
    const dist = (night: number) => {
      const pack = new DogPack([0, 0], 60);
      let total = 0; let prev = pack.dogs.map((d) => [d.pos.x, d.pos.z]);
      for (let s = 0; s < 600; s++) {
        pack.update(0.5, night, 0, 0);
        pack.dogs.forEach((d, i) => { total += Math.hypot(d.pos.x - prev[i][0], d.pos.z - prev[i][1]); });
        prev = pack.dogs.map((d) => [d.pos.x, d.pos.z]);
      }
      return total;
    };
    expect(dist(1)).toBeLessThan(dist(0) * 0.6);
    expect(dist(0)).toBeGreaterThan(10);
  });

  it('geometry is one small merged dog with tagged tail/legs', () => {
    const geo = buildDogGeometry();
    const tris = geo.getAttribute('position').count / 3;
    expect(tris).toBeGreaterThan(40);
    expect(tris).toBeLessThan(160);
    const tags = new Set(Array.from(geo.getAttribute('aPart').array as Float32Array));
    expect(tags).toEqual(new Set([0, 1, 2, 3]));
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect(bb.max.y).toBeGreaterThan(0.75); // shoulder/head height, real dog scale
    expect(bb.max.y).toBeLessThan(1.0);
    expect(bb.min.y).toBeGreaterThanOrEqual(0); // feet on ground
  });

  it('hostile inputs clamp, never throw', () => {
    for (const v of [NaN, Infinity, -Infinity, -5, 99]) {
      expect(Number.isFinite(dogActivityFor(v, v, v))).toBe(true);
      expect(dogRestFor(v, v, v)).toBeGreaterThanOrEqual(0);
      expect(dogRestFor(v, v, v)).toBeLessThanOrEqual(1);
      expect(Number.isFinite(dogSpeedFor(v, v))).toBe(true);
    }
    const pack = new DogPack([0, 0], NaN);
    pack.update(NaN, NaN, NaN, NaN);
    expect(pack.dogs.every((d) => Number.isFinite(d.pos.x))).toBe(true);
  });

  it('wired into the real park only, one instanced draw, no ${} leak', () => {
    expect(city).toContain('new ParkDogs(birdPark.centre, birdPark.radius)');
    expect(city).toContain('this.dogs?.update(dt, this.night, this.weather.rain');
    expect(dogsSrc).toContain("customProgramCacheKey = () => 'stray-dogs-r145'");
    expect(dogsSrc).not.toContain('${');
    expect(dogsSrc.match(/new THREE\.InstancedMesh/g)).toHaveLength(1);
  });
});
