import { describe, expect, it } from 'vitest';
import { WeatherSystem, WEATHER_STATES, WEATHER_TARGETS, wetBrakingFactor, wetGripFactor } from '../src/scene/weather';
import { WorldAudio, engineHz, muffleHz, spatialGain, spatialPan, worldGains, SILENT_STATE } from '../src/scene/worldAudio';
import { QUALITY_PRESETS, presetFor } from '../src/scene/qualityPresets';
import { CarPhysics } from '../src/scene/carPhysics';
import { qualityFloor } from '../src/scene/CityScene';

describe('overhaul phase 8 — weather (§20)', () => {
  it('channels ease smoothly toward targets, never snap', () => {
    const w = new WeatherSystem(() => 0.5);
    w.set('heavy');
    w.update(1);
    expect(w.rain).toBeGreaterThan(0);
    expect(w.rain).toBeLessThan(0.2); // one second is a beginning, not a jump
    for (let i = 0; i < 600; i++) w.update(1);
    expect(w.rain).toBeCloseTo(1, 2);
    expect(w.cloud).toBeCloseTo(1, 2);
    expect(w.wet).toBeGreaterThan(0.9);
  });

  it('wet ground builds in rain and dries after', () => {
    const w = new WeatherSystem(() => 0.5);
    w.set('rain');
    for (let i = 0; i < 300; i++) w.update(1);
    const soaked = w.wet;
    expect(soaked).toBeGreaterThan(0.5);
    w.set('clear');
    for (let i = 0; i < 60; i++) w.update(1);
    expect(w.wet).toBeLessThan(soaked);
    for (let i = 0; i < 900; i++) w.update(1);
    expect(w.wet).toBe(0);
    expect(w.rain).toBeCloseTo(0, 2);
  });

  it('auto cycle evolves through plausible states', () => {
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const w = new WeatherSystem(rand);
    w.set('clear', true);
    const seen = new Set<string>();
    for (let i = 0; i < 20000; i++) { w.update(5); seen.add(w.state); }
    expect(seen.size).toBeGreaterThan(2);
    for (const s of seen) expect(WEATHER_STATES).toContain(s);
  });

  it('derived effects: fog, lamps, pace, heli wind', () => {
    const w = new WeatherSystem(() => 0.5);
    expect(w.fogScale()).toBeCloseTo(1, 5);
    w.set('fog');
    for (let i = 0; i < 600; i++) w.update(1);
    expect(w.fogScale()).toBeLessThan(0.3);
    w.fog = 1; w.rain = 1;
    expect(w.fogScale()).toBeGreaterThan(0); // fog+rain never inverts distances
    expect(w.lampBoost()).toBeGreaterThan(0.4);
    w.set('heavy');
    for (let i = 0; i < 600; i++) w.update(1);
    expect(w.npcPace()).toBeGreaterThan(1.25);
    expect(w.umbrellas()).toBe(true);
    const calm = new WeatherSystem(() => 0.5).heliWind();
    expect(Math.hypot(w.heliWind().x, w.heliWind().z)).toBeGreaterThan(Math.hypot(calm.x, calm.z) * 2);
  });

  it('every state has bounded targets', () => {
    for (const s of WEATHER_STATES) {
      const t = WEATHER_TARGETS[s];
      for (const v of Object.values(t)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});

describe('overhaul phase 8 — wet grip (§20 × Phase 3)', () => {
  it('grip factor: dry exact, soaked reduced, braking longer', () => {
    expect(wetGripFactor(0)).toBe(1);
    expect(wetGripFactor(1)).toBeCloseTo(0.72, 5);
    expect(wetBrakingFactor(1)).toBeGreaterThan(1.35);
    expect(wetGripFactor(NaN)).toBe(1);
  });

  it('wet braking distance exceeds dry in the physics', () => {
    const stop = (wet: number) => {
      const car = new CarPhysics();
      car.velocity.set(0, 0, -20);
      let d = 0;
      for (let i = 0; i < 120 * 10 && Math.abs(car.speed) > 0.05; i++) {
        const before = car.position.z;
        car.update(1 / 120, { throttle: -1, steer: 0, handbrake: false }, 'asphalt', undefined, wet);
        d += Math.abs(car.position.z - before);
      }
      return d;
    };
    expect(stop(1)).toBeGreaterThan(stop(0) * 1.15);
  });
});

describe('overhaul phase 8 — audio (§14)', () => {
  it('spatial gain/pan helpers', () => {
    expect(spatialGain(0)).toBe(1);
    expect(spatialGain(4)).toBe(1);
    expect(spatialGain(120)).toBe(0);
    expect(spatialGain(40)).toBeLessThan(spatialGain(10));
    expect(spatialPan(10, 0, 0)).toBeCloseTo(1, 5);
    expect(spatialPan(-10, 0, 0)).toBeCloseTo(-1, 5);
    expect(spatialPan(0, -10, 0)).toBeCloseTo(0, 5);
  });

  it('engine pitch and muffling', () => {
    expect(engineHz(0)).toBe(55);
    expect(engineHz(1)).toBe(220);
    expect(engineHz(2)).toBe(220);
    expect(muffleHz(true)).toBeLessThan(muffleHz(false));
  });

  it('layer gains bounded and silent by default', () => {
    const silent = worldGains(SILENT_STATE);
    for (const v of Object.values(silent)) expect(v).toBe(0);
    const loud = worldGains({ engineRpm: 1, engineLoad: 1, speed: 40, wet: 1, rain: 1, wind: 1, rotor: 1, interior: false, dayFactor: 1 });
    for (const v of Object.values(loud)) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThanOrEqual(0.2); }
  });

  it('no AudioContext: start no-ops, one-shots safe', () => {
    const a = new WorldAudio({ createContext: () => null });
    expect(a.running).toBe(false);
    expect(a.start()).toBe(false);
    a.oneShot('horn');
    a.setState({ rain: 1 });
    a.stop();
    expect(a.running).toBe(false);
  });
});

describe('overhaul phase 8 — quality presets (§28)', () => {
  it('presets scale monotonically low → ultra', () => {
    const order = ['low', 'medium', 'high', 'ultra'] as const;
    for (let i = 1; i < order.length; i++) {
      const a = QUALITY_PRESETS[order[i - 1]], b = QUALITY_PRESETS[order[i]];
      expect(b.pixelCap).toBeGreaterThanOrEqual(a.pixelCap);
      expect(b.shadowSize).toBeGreaterThanOrEqual(a.shadowSize);
      expect(b.scatterScale).toBeGreaterThanOrEqual(a.scatterScale);
      expect(b.trafficScale).toBeGreaterThanOrEqual(a.trafficScale);
    }
    expect(presetFor('high').trafficScale).toBe(1);
  });

  it('legacy quality floors preserved', () => {
    expect(qualityFloor('auto', 2)).toBe(1);
    expect(qualityFloor('high', 2)).toBe(1.5);
    expect(qualityFloor('ultra', 2)).toBe(2);
    expect(qualityFloor('low', 2)).toBe(0.75);
    expect(qualityFloor('medium', 2)).toBe(1);
  });
});
