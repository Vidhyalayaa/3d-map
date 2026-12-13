import { describe, expect, it, vi } from 'vitest';
import {
  WorldAudio, worldGains, dynamicGains, SILENT_STATE, ONE_SHOT_PEAK,
  limiterParams, worstCaseLayerSum, airAbsorptionHz, dopplerRate,
  sanitizePan, passByGain, passByHz, PASS_BY_PEAK,
  enginePutterHz, enginePutterDepth, spatialGain,
} from '../src/scene/worldAudio';
import {
  AmbientAudio, gainsForEnvironment, wildlifePlan, chirpVariation,
  ambientLimiterParams,
} from '../src/scene/ambientAudio';
import { readFileSync } from 'node:fs';

const hostile = [NaN, Infinity, -Infinity, -1e9, 1e9, 0, -0];

describe('round 98 — limiter / clipping audit', () => {
  it('worst-case layer sum exceeds 1.0 pre-master (clipping was real)', () => {
    expect(worstCaseLayerSum()).toBeGreaterThan(1);
    expect(worstCaseLayerSum()).toBeLessThan(1.6);
  });
  it('limiter params are a peak catcher, transparent below threshold', () => {
    const lp = limiterParams();
    expect(lp.thresholdDb).toBe(-12);
    expect(lp.ratio).toBeGreaterThanOrEqual(8);
    expect(lp.attackS).toBeLessThan(0.01);
    expect(ambientLimiterParams()).toEqual(lp);
  });
  it('every layer/one-shot ceiling stays bounded', () => {
    const g = worldGains({ ...SILENT_STATE, engineRpm: 1, engineLoad: 1, speed: 28, wet: 1, rain: 1, wind: 1, rotor: 1, gust: 1.6, storm: 1 });
    for (const v of Object.values(g)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(0.2); }
    const d = dynamicGains({ ...SILENT_STATE, speed: 28, wet: 1, rain: 1, interior: true, cabin: true, aircraft: 1, slip: 1 });
    for (const v of Object.values(d)) expect(v).toBeLessThanOrEqual(0.09);
    for (const v of Object.values(ONE_SHOT_PEAK)) expect(v).toBeLessThanOrEqual(0.5);
    expect(PASS_BY_PEAK).toBeLessThan(0.22);
  });
});

describe('round 98 — air absorption / Doppler / pan (pure, hostile-safe)', () => {
  it('absorption transparent near, dull far, monotone', () => {
    expect(airAbsorptionHz(0)).toBe(14000);
    expect(airAbsorptionHz(4)).toBe(14000);
    expect(airAbsorptionHz(60)).toBeGreaterThan(2500);
    expect(airAbsorptionHz(60)).toBeLessThan(4000);
    expect(airAbsorptionHz(120)).toBeGreaterThanOrEqual(700);
    let prev = Infinity;
    for (let d = 0; d <= 200; d += 10) { const hz = airAbsorptionHz(d); expect(hz).toBeLessThanOrEqual(prev); prev = hz; }
    for (const h of hostile) expect(Number.isFinite(airAbsorptionHz(h))).toBe(true);
  });
  it('doppler: approaching sharpens, receding flattens, clamped', () => {
    expect(dopplerRate(0)).toBe(1);
    expect(dopplerRate(17)).toBeGreaterThan(1.04);
    expect(dopplerRate(-17)).toBeLessThan(0.96);
    expect(dopplerRate(1e9)).toBeCloseTo(dopplerRate(25), 9);
    expect(dopplerRate(-1e9)).toBeCloseTo(dopplerRate(-25), 9);
    for (const h of hostile) { const r = dopplerRate(h); expect(r).toBeGreaterThan(0.9); expect(r).toBeLessThan(1.1); }
    expect(dopplerRate(NaN)).toBe(1);
  });
  it('NaN pan sanitises to centre (was reaching the AudioParam)', () => {
    expect(sanitizePan(NaN)).toBe(0);
    expect(sanitizePan(Infinity)).toBe(0);
    expect(sanitizePan(2)).toBe(1);
    expect(sanitizePan(-0.5)).toBe(-0.5);
  });
});

describe('round 98 — traffic pass-by (pure)', () => {
  it('gain: silent parked/far/bicycle-speed, bounded near', () => {
    expect(passByGain(5, 0)).toBe(0);
    expect(passByGain(5, 1)).toBe(0);
    expect(passByGain(200, 20)).toBe(0);
    expect(passByGain(5, 12)).toBeCloseTo(PASS_BY_PEAK, 6);
    expect(passByGain(30, 12)).toBeLessThan(passByGain(10, 12));
    for (const h of hostile) expect(Number.isFinite(passByGain(h, h))).toBe(true);
    expect(spatialGain(5, 5, 90)).toBe(1);
  });
  it('fundamental by kind: moto > car > bus, bicycle silent', () => {
    expect(passByHz('moto', 10)).toBeGreaterThan(passByHz('car', 10));
    expect(passByHz('car', 10)).toBeGreaterThan(passByHz('bus', 10));
    expect(passByHz('bicycle', 10)).toBe(0);
    expect(passByHz('nonsense', 10)).toBe(0);
    expect(passByHz('car', 20)).toBeGreaterThan(passByHz('car', 5));
    for (const h of hostile) expect(Number.isFinite(passByHz('car', h))).toBe(true);
  });
  it('engine putter: firing-rate AM, depth rides the layer', () => {
    expect(enginePutterHz(60)).toBe(30);
    expect(enginePutterHz(400)).toBe(42);
    expect(enginePutterHz(NaN)).toBe(10);
    expect(enginePutterDepth(0, 0)).toBe(0); // silent layer, silent AM
    expect(enginePutterDepth(0.1, 0)).toBeGreaterThan(enginePutterDepth(0.1, 1));
    expect(enginePutterDepth(0.1, 0)).toBeLessThanOrEqual(0.0221);
    for (const h of hostile) expect(Number.isFinite(enginePutterDepth(h, h))).toBe(true);
  });
});

describe('round 98 — wildlife plan (pure)', () => {
  it('birds by day, crickets at night, silence in rain/altitude', () => {
    expect(wildlifePlan(1).kind).toBe('bird');
    expect(wildlifePlan(0.45).kind).toBe('bird');
    expect(wildlifePlan(0.45).peak).toBeGreaterThan(wildlifePlan(1).peak); // dawn/dusk shoulder
    expect(wildlifePlan(0).kind).toBe('cricket');
    expect(wildlifePlan(1, 1).kind).toBe('none');
    expect(wildlifePlan(0, 1).kind).toBe('none');
    expect(wildlifePlan(0, 0.9).peak).toBeLessThan(wildlifePlan(0).peak * 0.15);
    expect(wildlifePlan(1, 0, 1).peak).toBeLessThan(wildlifePlan(1).peak * 0.2);
    expect(wildlifePlan(1).peak).toBeLessThanOrEqual(0.035);
    expect(wildlifePlan(0).peak).toBeLessThanOrEqual(0.02);
    for (const h of hostile) {
      const p = wildlifePlan(h, h, h);
      expect(Number.isFinite(p.peak)).toBe(true);
      expect(p.peak).toBeGreaterThanOrEqual(0);
    }
  });
  it('chirp variation is seeded, bounded and repeats differ', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const v = chirpVariation(seed);
      expect(v.freqMul).toBeGreaterThanOrEqual(0.85);
      expect(v.freqMul).toBeLessThanOrEqual(1.3);
      expect(v.notes).toBeGreaterThanOrEqual(2);
      expect(v.notes).toBeLessThanOrEqual(4);
      seen.add(`${v.freqMul.toFixed(3)}/${v.notes}`);
    }
    expect(seen.size).toBeGreaterThan(20);
    expect(chirpVariation(7)).toEqual(chirpVariation(7));
    expect(Number.isFinite(chirpVariation(NaN).freqMul)).toBe(true);
  });
});

describe('round 98 — defaults untouched pins', () => {
  it('ambient layer gains are exactly the pre-R98 values', () => {
    expect(gainsForEnvironment(0, 1)).toEqual({ wind: 0.06, water: 0.02, town: 0.12, nature: 0.05 });
    expect(gainsForEnvironment(1, 0)).toEqual({ wind: 0.06, water: 0.13, town: 0.03, nature: 0.05 });
    expect(gainsForEnvironment(0, 1, 1, 1).wind).toBeCloseTo(0.15, 9);
  });
  it('world layer gains at rest/idle unchanged; one-shot peaks unchanged', () => {
    expect(worldGains(SILENT_STATE)).toEqual({ engine: 0, tyre: 0, rain: 0, wind: 0, rotor: 0 });
    expect(ONE_SHOT_PEAK.horn).toBe(0.22);
    expect(ONE_SHOT_PEAK.collision).toBe(0.5);
    expect(ONE_SHOT_PEAK['step-wood']).toBe(0.1);
    expect(ONE_SHOT_PEAK.door).toBe(0.22);
  });
});

// --- fake-context graph wiring ---
class FakeParam { value = 0; setTargetAtTime(v: number) { this.value = v; } setValueAtTime(v: number) { this.value = v; } linearRampToValueAtTime(v: number) { this.value = v; } exponentialRampToValueAtTime(v: number) { this.value = v; } }
class FakeNode { connect() { /* graph */ } disconnect() { /* graph */ } }
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeFilter extends FakeNode { type = ''; frequency = new FakeParam(); Q = new FakeParam(); }
class FakeSource extends FakeNode {
  buffer: unknown = null; loop = false; playbackRate = new FakeParam();
  onended: (() => void) | null = null; starts: number[][] = [];
  start(when = 0, offset = 0) { this.starts.push([when, offset]); }
  stop() { /* graph */ }
}
class FakeOsc extends FakeNode {
  type = ''; frequency = new FakeParam(); detune = new FakeParam();
  onended: (() => void) | null = null; started = 0;
  start() { this.started++; } stop() { /* graph */ }
}
class FakeCompressor extends FakeNode {
  threshold = new FakeParam(); knee = new FakeParam(); ratio = new FakeParam();
  attack = new FakeParam(); release = new FakeParam();
}
class FakeContext {
  sampleRate = 8000; currentTime = 10; state = 'running';
  destination = new FakeNode();
  sources: FakeSource[] = []; oscs: FakeOsc[] = []; compressors: FakeCompressor[] = [];
  buffers: { ch: number; len: number }[] = [];
  createBuffer(ch: number, len: number) { this.buffers.push({ ch, len }); return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBiquadFilter() { return new FakeFilter(); }
  createGain() { return new FakeGain(); }
  createOscillator() { const o = new FakeOsc(); this.oscs.push(o); return o; }
  createConvolver() { return Object.assign(new FakeNode(), { buffer: null }); }
  createStereoPanner() { return Object.assign(new FakeNode(), { pan: new FakeParam() }); }
  createDynamicsCompressor() { const c = new FakeCompressor(); this.compressors.push(c); return c; }
  suspend() { return Promise.resolve(); }
  resume() { return Promise.resolve(); }
}

describe('round 98 — graph wiring (fake context)', () => {
  it('world: limiter built, stereo 4 s noise, pass-by + putter track, cues safe', () => {
    const fake = new FakeContext();
    const audio = new WorldAudio({ createContext: () => fake as unknown as AudioContext, volume: 0.5 });
    expect(audio.start()).toBe(true);
    expect(fake.compressors).toHaveLength(1);
    expect(fake.compressors[0].threshold.value).toBe(-12);
    expect(fake.buffers[0]).toEqual({ ch: 2, len: 32000 }); // stereo, 4 s @8k
    audio.setState({ engineRpm: 0.1, engineLoad: 0.2, passBy: { distance: 12, pan: 0.6, radialMs: 14, speedMs: 13, kind: 'moto' } });
    audio.oneShot('horn', 60, NaN, { radialMs: -12 }); // far + hostile pan: no throw
    audio.oneShot('step-wood', 1);
    audio.oneShot('door', 1.5);
    audio.thunder(800, 2.3, NaN);
    audio.setState({ passBy: null });
    audio.stop();
    expect(audio.running).toBe(false);
  });
  it('ambient: limiter + per-layer sources + wildlife chirps scheduled', () => {
    const fake = new FakeContext();
    const audio = new AmbientAudio({ createContext: () => fake as unknown as AudioContext, volume: 0.5 });
    expect(audio.start()).toBe(true);
    expect(fake.compressors).toHaveLength(1);
    expect(fake.buffers[0].ch).toBe(2);
    expect(fake.sources.length).toBeGreaterThanOrEqual(4); // one per layer
    const oscsBefore = fake.oscs.length;
    let nowMs = Date.now() + 1000;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => (nowMs += 1000));
    fake.currentTime = 100; // past first wildlife due time
    audio.setEnvironment({ waterProximity: 0, dayFactor: 1, rain01: 0 });
    expect(fake.oscs.length).toBeGreaterThan(oscsBefore); // bird chirp notes
    const afterBird = fake.oscs.length;
    fake.currentTime = 200;
    audio.setEnvironment({ waterProximity: 0, dayFactor: 1, rain01: 1 }); // rain: silent
    expect(fake.oscs.length).toBe(afterBird);
    spy.mockRestore();
    audio.stop();
    expect(audio.running).toBe(false);
  });
  it('headless: no context, everything no-ops', () => {
    const w = new WorldAudio({ createContext: () => null });
    expect(w.start()).toBe(false);
    w.oneShot('horn', 10, 0, { radialMs: 10 });
    w.setState({ passBy: { distance: 5, pan: 0, radialMs: 5, speedMs: 10, kind: 'car' } });
    const a = new AmbientAudio({ createContext: () => null });
    expect(a.start()).toBe(false);
    a.setEnvironment({ waterProximity: 0, dayFactor: 0, rain01: 0 });
  });
});

describe('round 98 — wiring tokens in callers', () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it('traffic query, CityScene feed, door + indoor step are wired', () => {
    expect(read('src/scene/traffic.ts')).toContain('nearestAudibleVehicle');
    const city = read('src/scene/CityScene.ts');
    expect(city).toContain('nearestAudibleVehicle');
    expect(city).toContain("'step-wood'");
    expect(city).toContain('rain01: this.weather.rain');
    const explore = read('src/scene/explore.ts');
    expect(explore).toContain("onVehicleCue?.('door')");
    const world = read('src/scene/worldAudio.ts');
    expect(world).toContain('createDynamicsCompressor');
    expect(world).toContain('airAbsorptionHz(distance)');
    expect(read('src/scene/ambientAudio.ts')).toContain('createDynamicsCompressor');
  });
});
