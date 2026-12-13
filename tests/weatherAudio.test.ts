import { describe, expect, it } from 'vitest';
import {
  WeatherSystem, WEATHER_STATES, WEATHER_TARGETS, WEATHER_LABEL,
  FLASH_PEAK_CAP, MIN_STRIKE_INTERVAL_S,
  thunderDelayS, thunderGain, gustFactorAt, cloudDrift, lampFlickerFactor,
} from '../src/scene/weather';
import {
  WorldAudio, worldGains, dynamicGains, reverbParams, cabinMuffleHz,
  muffleHz, ONE_SHOT_PEAK, CUE_NOTES, SILENT_STATE,
} from '../src/scene/worldAudio';
import { AircraftPhysics } from '../src/scene/aircraftPhysics';
import { HelicopterPhysics } from '../src/scene/helicopterPhysics';
import { contextualGreeting } from '../src/scene/cityLife';

const settle = (w: WeatherSystem, seconds = 600) => {
  for (let i = 0; i < seconds; i++) w.update(1);
};

describe('round 81 — thunderstorm state', () => {
  it('storm is a first-class state with heavy-rain targets, no snow anywhere', () => {
    expect(WEATHER_STATES).toContain('storm');
    expect(WEATHER_LABEL.storm).toBe('Thunderstorm');
    expect(WEATHER_TARGETS.storm.rain).toBe(1);
    expect(WEATHER_TARGETS.storm.wind).toBe(1);
    expect(WEATHER_STATES.join(' ')).not.toMatch(/snow/i);
    const w = new WeatherSystem(() => 0.5);
    w.set('storm');
    settle(w);
    expect(w.rain).toBeCloseTo(1, 2);
    expect(w.stormFactor()).toBeCloseTo(1, 2);
    expect(w.seekShelter()).toBe(true);
    expect(w.wet).toBeGreaterThan(0.9);
  });

  it('storm effects: shelter pace, traffic caution, swim current, turbulence', () => {
    const calm = new WeatherSystem(() => 0.5);
    const storm = new WeatherSystem(() => 0.5);
    storm.set('storm');
    settle(storm);
    expect(storm.npcPace()).toBeGreaterThan(calm.npcPace() + 0.4);
    expect(storm.trafficCaution()).toBeLessThan(0.72);
    expect(storm.trafficCaution()).toBeGreaterThan(0.5);
    expect(storm.swimCurrentFactor()).toBeGreaterThan(1.8);
    expect(storm.turbulenceFactor()).toBeGreaterThan(0.9);
    expect(calm.turbulenceFactor()).toBeLessThan(0.2);
    expect(calm.seekShelter()).toBe(false);
  });

  it('lightning: capped single pulse, minimum interval, distance-delayed thunder', () => {
    let seed = 12345;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const w = new WeatherSystem(rand);
    w.set('storm');
    settle(w, 120);
    const strikeTimes: number[] = [];
    let t = 0;
    for (let i = 0; i < 6000; i++) {
      const events = w.update(0.1);
      t += 0.1;
      expect(w.flash).toBeLessThanOrEqual(FLASH_PEAK_CAP + 1e-9);
      for (const e of events) {
        strikeTimes.push(t);
        expect(e.flashPeak).toBeLessThanOrEqual(FLASH_PEAK_CAP);
        expect(e.distanceM).toBeGreaterThanOrEqual(350);
        expect(e.thunderDelayS).toBeCloseTo(e.distanceM / 343, 6);
        expect(e.thunderGain).toBeGreaterThan(0);
        expect(e.thunderGain).toBeLessThanOrEqual(1);
      }
    }
    expect(strikeTimes.length).toBeGreaterThan(10);
    for (let i = 1; i < strikeTimes.length; i++) {
      expect(strikeTimes[i] - strikeTimes[i - 1])
        .toBeGreaterThanOrEqual(MIN_STRIKE_INTERVAL_S - 0.11);
    }
  });

  it('no lightning outside a storm; flash decays smoothly to zero', () => {
    const w = new WeatherSystem(() => 0.1);
    w.set('heavy');
    settle(w, 300);
    for (let i = 0; i < 500; i++) expect(w.update(0.5)).toHaveLength(0);
    expect(w.flash).toBe(0);
    w.set('storm');
    settle(w, 180);
    let sawFlash = false;
    for (let i = 0; i < 400 && !sawFlash; i++) {
      w.update(0.1);
      if (w.flash > 0.05) sawFlash = true;
    }
    expect(sawFlash).toBe(true);
    const peak = w.flash;
    w.update(0.1);
    expect(w.flash).toBeLessThan(peak); // decaying, not strobing
    w.set('clear');
    settle(w, 60);
    expect(w.flash).toBe(0);
    expect(w.powerDip).toBe(0);
  });

  it('auto cycle reaches storm rarely and only via heavy rain', () => {
    let seed = 99;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const w = new WeatherSystem(rand);
    w.set('clear', true);
    let prev = w.state;
    let stormEntries = 0;
    let changes = 0;
    for (let i = 0; i < 400000; i++) {
      w.update(5);
      if (w.state !== prev) {
        changes++;
        if (w.state === 'storm') {
          stormEntries++;
          expect(prev).toBe('heavy');
        }
        prev = w.state;
      }
    }
    expect(changes).toBeGreaterThan(100);
    expect(stormEntries).toBeGreaterThan(0);
    expect(stormEntries / changes).toBeLessThan(0.08); // rare
  });

  it('thunder delay/gain pure helpers', () => {
    expect(thunderDelayS(343)).toBeCloseTo(1, 6);
    expect(thunderDelayS(0)).toBe(0);
    expect(thunderDelayS(NaN)).toBe(0);
    expect(thunderGain(0)).toBe(1);
    expect(thunderGain(1000)).toBeGreaterThan(thunderGain(5000));
    expect(thunderGain(9500)).toBe(0);
    expect(thunderGain(NaN)).toBe(0);
  });

  it('lamp power dip factor is a single bounded dip', () => {
    expect(lampFlickerFactor(0)).toBe(1);
    expect(lampFlickerFactor(1)).toBeCloseTo(0.55, 6);
    expect(lampFlickerFactor(5)).toBeCloseTo(0.55, 6);
  });
});

describe('round 81 — wind, gusts and cloud movement', () => {
  it('gust factor is calm in still air and swings in a storm', () => {
    for (let t = 0; t < 120; t += 3) {
      expect(gustFactorAt(t, 0)).toBe(1);
      expect(gustFactorAt(t, 1)).toBeGreaterThanOrEqual(0.35);
      expect(gustFactorAt(t, 1)).toBeLessThanOrEqual(1.6);
    }
    const stormValues = Array.from({ length: 60 }, (_, i) => gustFactorAt(i * 2, 1));
    expect(Math.max(...stormValues) - Math.min(...stormValues)).toBeGreaterThan(0.4);
    expect(gustFactorAt(NaN, NaN)).toBe(1);
  });

  it('cloud drift follows wind speed and direction', () => {
    const calm = cloudDrift(0.15, 0);
    const storm = cloudDrift(1, 0);
    expect(Math.hypot(storm.x, storm.z)).toBeGreaterThan(Math.hypot(calm.x, calm.z) * 3);
    const east = cloudDrift(1, Math.PI / 2);
    expect(east.x).toBeGreaterThan(10);
    expect(Math.abs(east.z)).toBeLessThan(0.01);
    expect(cloudDrift(NaN, NaN).x).toBe(0);
  });

  it('heli wind gusts and veers but clear-day magnitude is preserved', () => {
    const calm = new WeatherSystem(() => 0.5);
    const calmMag = Math.hypot(calm.heliWind().x, calm.heliWind().z);
    expect(calmMag).toBeGreaterThan(1.5);
    expect(calmMag).toBeLessThan(2.2);
    const storm = new WeatherSystem(() => 0.5);
    storm.set('storm');
    settle(storm, 180);
    const mags: number[] = [];
    for (let i = 0; i < 120; i++) {
      storm.update(1);
      mags.push(Math.hypot(storm.heliWind().x, storm.heliWind().z));
    }
    expect(Math.max(...mags)).toBeGreaterThan(calmMag * 3);
    expect(Math.max(...mags) - Math.min(...mags)).toBeGreaterThan(1); // gusting
  });
});

describe('round 81 — dynamic audio (pure gains)', () => {
  it('outdoor defaults unchanged; interior exposure reshapes wind/rain', () => {
    const outdoor = worldGains({ ...SILENT_STATE, rain: 1, wind: 1 });
    expect(outdoor.rain).toBeCloseTo(0.11, 6);
    expect(outdoor.wind).toBeCloseTo(0.07, 6);
    const indoor = worldGains({ ...SILENT_STATE, rain: 1, wind: 1, interior: true });
    expect(indoor.wind).toBeLessThan(outdoor.wind * 0.5);
    expect(indoor.rain).toBeLessThan(outdoor.rain * 0.5);
    const gusty = worldGains({ ...SILENT_STATE, wind: 1, gust: 1.5, storm: 1 });
    expect(gusty.wind).toBeGreaterThan(outdoor.wind * 1.5);
    expect(gusty.wind).toBeLessThanOrEqual(0.2);
  });

  it('spray, squeal, roof rain and cabin layers are bounded and gated', () => {
    expect(dynamicGains(SILENT_STATE)).toEqual({ spray: 0, squeal: 0, roofRain: 0, cabin: 0 });
    const wet = dynamicGains({ ...SILENT_STATE, speed: 24, wet: 1, slip: 1 });
    expect(wet.spray).toBeGreaterThan(0.03);
    expect(wet.squeal).toBeLessThan(0.02); // wet roads spray, barely squeal
    const dry = dynamicGains({ ...SILENT_STATE, speed: 24, wet: 0, slip: 1 });
    expect(dry.squeal).toBeGreaterThan(0.03);
    expect(dry.spray).toBe(0);
    expect(dynamicGains({ ...SILENT_STATE, speed: 24, slip: 0.2 }).squeal).toBe(0);
    expect(dynamicGains({ ...SILENT_STATE, rain: 1 }).roofRain).toBe(0);
    expect(dynamicGains({ ...SILENT_STATE, rain: 1, interior: true }).roofRain).toBeGreaterThan(0.05);
    expect(dynamicGains({ ...SILENT_STATE, cabin: true, aircraft: 1 }).cabin).toBeGreaterThan(0.05);
    for (const v of Object.values({ ...wet, ...dry })) expect(v).toBeLessThanOrEqual(0.1);
  });

  it('reverb params: wet indoors, near-dry outdoors, cabin between', () => {
    expect(reverbParams(true).wet).toBeGreaterThan(reverbParams(false).wet * 3);
    expect(reverbParams(false, true).wet).toBeGreaterThan(reverbParams(false).wet);
    expect(reverbParams(true).wet).toBeLessThan(reverbParams(true, true).wet + 0.1);
    expect(reverbParams(true).decayS).toBeGreaterThan(0);
    expect(cabinMuffleHz(true, true)).toBeLessThan(muffleHz(true));
    expect(cabinMuffleHz(false, false)).toBe(muffleHz(false));
  });

  it('new one-shot cues stay below the existing one-shot level', () => {
    for (const kind of ['step-puddle', 'servo', 'stall-warning'] as const) {
      expect(ONE_SHOT_PEAK[kind]).toBeLessThan(0.22);
      expect(ONE_SHOT_PEAK[kind]).toBeGreaterThan(0);
    }
    expect(CUE_NOTES.servo?.length).toBeGreaterThan(0);
    expect(CUE_NOTES['stall-warning']?.length).toBeGreaterThan(0);
    // R78 cues verified still present.
    expect(ONE_SHOT_PEAK['indicator-click']).toBe(0.05);
    expect(ONE_SHOT_PEAK['gear-shift']).toBe(0.07);
  });
});

// Minimal fake WebAudio graph (same pattern as realismRound7).
class FakeParam {
  value = 0;
  setTargetAtTime(v: number) { this.value = v; }
  setValueAtTime(v: number) { this.value = v; }
  linearRampToValueAtTime(v: number) { this.value = v; }
  exponentialRampToValueAtTime(v: number) { this.value = v; }
}
class FakeNode {
  connect() { /* graph */ }
  disconnect() { /* graph */ }
}
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeFilter extends FakeNode { type = ''; frequency = new FakeParam(); Q = new FakeParam(); }
class FakeSource extends FakeNode {
  buffer: unknown = null; loop = false; playbackRate = new FakeParam();
  onended: (() => void) | null = null; starts: number[] = [];
  start(when = 0) { this.starts.push(when); }
  stop() { /* graph */ }
}
class FakeOsc extends FakeNode {
  type = ''; frequency = new FakeParam(); onended: (() => void) | null = null;
  start() { /* graph */ }
  stop() { /* graph */ }
}
class FakeContext {
  sampleRate = 8000; currentTime = 10; state = 'running';
  destination = new FakeNode();
  sources: FakeSource[] = []; gains: FakeGain[] = []; convolvers = 0;
  createBuffer(_ch: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBiquadFilter() { return new FakeFilter(); }
  createGain() { const g = new FakeGain(); this.gains.push(g); return g; }
  createOscillator() { return new FakeOsc(); }
  createConvolver() { this.convolvers++; return Object.assign(new FakeNode(), { buffer: null }); }
  createStereoPanner() { return Object.assign(new FakeNode(), { pan: new FakeParam() }); }
  suspend() { return Promise.resolve(); }
  resume() { return Promise.resolve(); }
}

describe('round 81 — world audio graph (fake context)', () => {
  it('builds reverb + dynamic layers; thunder schedules after the delay', () => {
    const fake = new FakeContext();
    const audio = new WorldAudio({
      createContext: () => fake as unknown as AudioContext, volume: 0.5,
    });
    audio.thunder(800, 2.3); // before start: silent no-op
    expect(fake.sources).toHaveLength(0);
    expect(audio.start()).toBe(true);
    expect(fake.convolvers).toBe(1);
    const before = fake.sources.length;
    audio.thunder(800, 800 / 343, 0.4); // near: rumble + crack
    expect(fake.sources.length).toBe(before + 2);
    const rumble = fake.sources[before];
    expect(rumble.starts[0]).toBeCloseTo(10 + 800 / 343, 6);
    audio.thunder(20000, 58); // inaudible: nothing scheduled
    expect(fake.sources.length).toBe(before + 2);
    audio.oneShot('step-puddle', 1);
    audio.oneShot('servo', 1);
    audio.oneShot('stall-warning', 1);
    audio.setState({ rain: 1, wind: 1, gust: 1.4, storm: 1, interior: true, speed: 20, wet: 1, slip: 0.9 });
    audio.stop();
    expect(audio.running).toBe(false);
  });

  it('headless: no context, thunder and cues are safe no-ops', () => {
    const audio = new WorldAudio({ createContext: () => null });
    expect(audio.start()).toBe(false);
    audio.thunder(500, 1.5);
    audio.oneShot('servo');
    audio.setState({ storm: 1, cabin: true });
    audio.stop();
    expect(audio.running).toBe(false);
  });
});

describe('round 81 — aircraft flaps and storm turbulence', () => {
  it('flap lever cycles, transits, lowers stall speed; default unchanged', () => {
    const a = new AircraftPhysics('prop');
    expect(a.flap).toBe(0);
    const cleanStall = a.stallSpeedMs;
    expect(a.cycleFlaps()).toBe(0.5);
    expect(a.cycleFlaps()).toBe(1);
    expect(a.cycleFlaps()).toBe(0);
    a.cycleFlaps(); a.cycleFlaps();
    for (let i = 0; i < 240; i++) a.update(1 / 60, { throttle: 0, pitch: 0, roll: 0, yaw: 0 });
    expect(a.flap).toBeCloseTo(1, 2);
    expect(a.stallSpeedMs).toBeLessThan(cleanStall * 0.92);
  });

  it('helicopter turbulence buffets only when set (0 = legacy)', () => {
    const calm = new HelicopterPhysics();
    const storm = new HelicopterPhysics();
    for (const h of [calm, storm]) {
      h.position.y = 60; h.grounded = false; h.rotorSpeed = 1;
    }
    storm.turbulence = 1;
    const input = { forward: 0, lateral: 0, yaw: 0, lift: 0.4 };
    for (let i = 0; i < 600; i++) { calm.update(1 / 60, input); storm.update(1 / 60, input); }
    const drift = Math.hypot(
      storm.position.x - calm.position.x, storm.position.z - calm.position.z);
    expect(drift).toBeGreaterThan(0.05);
    expect(Math.abs(storm.position.y - calm.position.y)).toBeLessThan(8); // buffeted, not thrown
    expect(storm.crashed).toBe(false);
  });

  it('storm greeting clause for NPCs (non-verbal audio stays blips)', () => {
    const line = contextualGreeting({
      archetype: 'elderTopi', hour: 14, rain: 1, wind: 1, storm: 1,
      memory: { count: 0, lastAt: -Infinity }, now: 1000, seed: 7,
    });
    expect(line.toLowerCase()).toMatch(/thunder|chataang|roof/);
  });
});
