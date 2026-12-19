import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AIR_BRAKE_MIN_GAP_S, airBrakeHissStep } from '../src/scene/traffic';
import { ONE_SHOT_PEAK } from '../src/scene/worldAudio';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const cityScene = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const worldAudio = readFileSync(new URL('../src/scene/worldAudio.ts', import.meta.url), 'utf8');

describe('R132 — bus/truck air-brake hiss (traffic/sound)', () => {
  it('bus settling to a stop under braking hisses once', () => {
    const s = airBrakeHissStep(0, 'bus', 3.5, 0.8, -1.2, 0.016);
    expect(s.hiss).toBe(true);
    expect(s.cool).toBe(12);
  });
  it('truck queue stop hisses, hydraulic kinds never do', () => {
    expect(airBrakeHissStep(0, 'truck', 2.0, 0.5, -0.8, 0.016).hiss).toBe(true);
    for (const k of ['car', 'tempu', 'moto', 'bicycle'] as const) {
      expect(airBrakeHissStep(0, k, 3.5, 0.8, -1.2, 0.016).hiss).toBe(false);
    }
  });
  it('rolling, gentle easing and already-stopped stay silent', () => {
    expect(airBrakeHissStep(0, 'bus', 6, 5, -1.2, 0.016).hiss).toBe(false); // still rolling
    expect(airBrakeHissStep(0, 'bus', 1.4, 1.0, -0.1, 0.016).hiss).toBe(false); // gentle creep
    expect(airBrakeHissStep(0, 'bus', 0.4, 0.2, -0.8, 0.016).hiss).toBe(false); // already slow
    expect(airBrakeHissStep(0, 'bus', 0.8, 2.5, 1.0, 0.016).hiss).toBe(false); // pulling away
  });
  it('cooldown prevents stop-start sighing', () => {
    expect(airBrakeHissStep(8, 'bus', 3.5, 0.8, -1.2, 0.016).hiss).toBe(false);
    expect(airBrakeHissStep(0.01, 'bus', 3.5, 0.8, -1.2, 0.016).hiss).toBe(true);
    expect(airBrakeHissStep(5, 'bus', 6, 5, 0, 1).cool).toBe(4);
  });
  it('hostile input is safe', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const s = airBrakeHissStep(bad, 'bus', bad, bad, bad, bad);
      expect(s.hiss).toBe(false);
      expect(Number.isFinite(s.cool)).toBe(true);
    }
  });
  it('town-wide gap keeps buses from chorusing', () => {
    expect(AIR_BRAKE_MIN_GAP_S).toBe(2.5);
    expect(traffic).toContain('this.time - this.lastAirBrakeAt >= AIR_BRAKE_MIN_GAP_S');
    expect(traffic).toContain('if (hs2.hiss && !v.claimed && v.fade > 0.6 && this.onAirBrake');
  });
  it('cue is a quiet filtered-noise hiss below one-shot level', () => {
    expect(ONE_SHOT_PEAK['air-brake']).toBe(0.08);
    expect(ONE_SHOT_PEAK['air-brake']).toBeLessThan(0.22);
    expect(worldAudio).toContain("kind === 'air-brake' ? 3200");
    expect(worldAudio).toContain("kind === 'air-brake' ? 0.45");
  });
  it('CityScene wires distance/pan with a range cap, sound gated', () => {
    expect(cityScene).toContain('this.traffic.onAirBrake = (x, z) => {');
    expect(cityScene).toContain("this.worldAudio.oneShot('air-brake', Math.max(2, dist), spatialPan(dx, dz, heading));");
    expect(cityScene).toContain('if (dist > 70) return;');
  });
});
