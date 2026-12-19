import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BirdFlock, ParkBirds, birdBankFor, birdClimbFor, birdCrabFor,
  birdsShelter, flapEffortAt, windSpeedFactor,
} from '../src/scene/birds';

const birds = readFileSync(new URL('../src/scene/birds.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R122 — bird flight feel (flap/glide altitude, bank, wind)', () => {
  it('flap effort follows the wing-shader glide envelope, 0..1', () => {
    let lo = 1, hi = 0;
    for (let t = 0; t < 40; t += 0.1) {
      const e = flapEffortAt(t, 1.3);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
      lo = Math.min(lo, e); hi = Math.max(hi, e);
    }
    // Real bursts and real glides, not a constant.
    expect(hi).toBeGreaterThan(0.95);
    expect(lo).toBeLessThan(0.05);
    expect(birds).toContain('0.55 + 0.45 * Math.sin(finB(timeS) * 0.35 + finB(phase) * 2.0)');
  });

  it('hard flapping climbs, gliding sinks, rain weighs both down', () => {
    expect(birdClimbFor(1)).toBeGreaterThan(0.4);
    expect(birdClimbFor(0)).toBeLessThan(-0.3);
    expect(birdClimbFor(0.45)).toBeCloseTo(0, 10);
    expect(birdClimbFor(1, 1)).toBeLessThan(birdClimbFor(1, 0));
    expect(birdClimbFor(0, 1)).toBeLessThan(birdClimbFor(0, 0));
  });

  it('bank is turn physics: faster/tighter banks more, capped', () => {
    expect(birdBankFor(0, 30)).toBe(0);
    expect(Math.abs(birdBankFor(10, 15))).toBeGreaterThan(Math.abs(birdBankFor(10, 60)));
    expect(Math.abs(birdBankFor(10, 60))).toBeGreaterThan(Math.abs(birdBankFor(5, 60)));
    expect(Math.abs(birdBankFor(20, 4))).toBeLessThanOrEqual(0.38);
    expect(birdBankFor(8, 30)).toBeLessThan(0); // into this circuit
  });

  it('wind: downwind legs faster, upwind slower, still air exact', () => {
    expect(windSpeedFactor(1, 0)).toBe(1);
    expect(windSpeedFactor(-1, 0)).toBe(1);
    expect(windSpeedFactor(1, 1)).toBeGreaterThan(1.25);
    expect(windSpeedFactor(-1, 1)).toBeLessThan(0.75);
    expect(windSpeedFactor(0, 1)).toBe(1);
  });

  it('crab points into a crosswind, capped, zero in still air', () => {
    expect(birdCrabFor(1, 0)).toBe(0);
    expect(birdCrabFor(0, 1)).toBe(0);
    expect(birdCrabFor(1, 1)).toBeGreaterThan(0.3);
    expect(birdCrabFor(-1, 1)).toBeLessThan(-0.3);
    expect(Math.abs(birdCrabFor(1, 1))).toBeLessThanOrEqual(0.36);
  });

  it('shelter gate: night roost and heavy rain, light rain flies', () => {
    expect(birdsShelter(0, 0)).toBe(false);
    expect(birdsShelter(0.54, 0)).toBe(false);
    expect(birdsShelter(0.55, 0)).toBe(true);
    expect(birdsShelter(0, 0.5)).toBe(false);
    expect(birdsShelter(0, 0.8)).toBe(true);
    const flock = new ParkBirds([0, 0], 50);
    flock.update(0.1, 0, 0, 0, 0.9);
    expect(flock.mesh.visible).toBe(false);
    flock.update(0.1, 0, 0, 0, 0.2);
    expect(flock.mesh.visible).toBe(true);
    flock.dispose();
  });

  it('flock altitude rides the flap cycle inside its band, deterministic', () => {
    const a = new BirdFlock([0, 0], 50);
    const b = new BirdFlock([0, 0], 50);
    const heights = new Set<number>();
    for (let i = 0; i < 600; i++) {
      a.update(0.1, 0.6, 0.9, 0);
      b.update(0.1, 0.6, 0.9, 0);
      heights.add(Math.round(a.birds[0].pos.y * 20));
      for (const bird of a.birds) {
        expect(bird.pos.y).toBeGreaterThanOrEqual(16 - 1.2);
        expect(bird.pos.y).toBeLessThanOrEqual(16 + 4 * 2.2 + 1.2);
        expect(Number.isFinite(bird.bank)).toBe(true);
      }
    }
    // Altitude genuinely varies with the flap cycle (not fixed rail).
    expect(heights.size).toBeGreaterThan(8);
    expect(a.birds[2].pos.x).toBeCloseTo(b.birds[2].pos.x, 9);
    expect(a.birds[2].pos.y).toBeCloseTo(b.birds[2].pos.y, 9);
    // Banks differ per bird (own radius/speed), all into the turn.
    const banks = new Set(a.birds.map((x) => Math.round(x.bank * 200)));
    expect(banks.size).toBeGreaterThan(3);
    for (const bird of a.birds) expect(bird.bank).toBeLessThan(0);
  });

  it('hostile input never NaNs; CityScene feeds live wind + rain', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, -99, 99]) {
      expect(Number.isFinite(flapEffortAt(v, v))).toBe(true);
      expect(Number.isFinite(birdClimbFor(v, v))).toBe(true);
      expect(Number.isFinite(birdBankFor(v, v))).toBe(true);
      expect(Number.isFinite(windSpeedFactor(v, v))).toBe(true);
      expect(Number.isFinite(birdCrabFor(v, v))).toBe(true);
    }
    const flock = new BirdFlock([0, 0], 40);
    flock.update(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    flock.update(0.1, Number.NaN, Number.NaN, Number.NaN);
    for (const bird of flock.birds) {
      expect(Number.isFinite(bird.pos.x + bird.pos.y + bird.pos.z + bird.yaw)).toBe(true);
    }
    expect(city).toContain(
      'this.birds?.update(dt, this.night, this.weather.wind * this.weather.gust, this.weather.windDirection, this.weather.rain);',
    );
    // Only the pre-existing flap-rate interpolation rides the shader.
    expect(birds.match(/\$\{/g)).toHaveLength(1);
  });
});
