/**
 * REALISM ROUND 7 — relaxing ambient sound (user-requested experience
 * feature, like the helicopter exception: it is not a realism claim).
 *
 * Everything is synthesized live with WebAudio from one looped
 * white-noise buffer — no audio files, no voices or speech, no
 * music, and no claim of real recordings. Four gentle layers:
 * wind (lowpass + slow swell), water (bandpass, rises near real
 * water), town (low hum, stronger by day), nature (high rustle).
 * All gains stay low (≤0.15 per layer before the master volume),
 * every change ramps smoothly, and nothing starts without a user
 * gesture (main.ts creates the context inside the button handler).
 *
 * The pure helpers (gainsForEnvironment / clampVolume /
 * volumeToGain / masterGainFor) are exported for tests; the class
 * takes an injectable context factory so tests can drive a fake
 * context. Without an AudioContext (tests/node) the constructor
 * never throws and start() no-ops returning false.
 *
 * ROUND 98 (sound aspect, audit-first): master limiter (none
 * existed in either context), stereo decorrelated noise with a
 * per-layer source/loop offset (was ONE mono 2 s source feeding
 * every layer phase-locked), and a quiet wildlife layer -- the
 * nature rustle was identical day and night and the worldAudio
 * 'bird' one-shot had no caller anywhere. Birds chirp by day,
 * crickets pulse at night, both silenced by rain and altitude.
 * Layer gains (gainsForEnvironment) are EXACTLY unchanged; synth
 * only, NOT listen-checked, no recordings claimed.
 */

export interface AmbientGains {
  wind: number;
  water: number;
  town: number;
  nature: number;
}

import { parkAmbiencePlan, parkNatureLift, parkTownDuck } from './parkEcosystem'; // ROUND 153
import type { HabitatClass } from '../data/habitat'; // ROUND 153

export interface AmbientEnvironment {
  /** 0 far from water … 1 at the water's edge. */
  waterProximity: number;
  /** 0 night … 1 day. */
  dayFactor: number;
  /** REALISM ROUND 9: 0 at street level … 1 high above the town. */
  altitude?: number;
  /** REALISM ROUND 10: 0 still … 1 fast camera travel (fly/race). */
  speed?: number;
  /** ROUND 98: 0 dry … 1 heavy rain (silences wildlife). */
  rain01?: number;
  /** ROUND 146: 0 far from shops … 1 inside the bazaar. */
  bazaarProximity?: number;
  /** ROUND 146: local clock hour 0..24 (bazaar hours curve). */
  localHour?: number;
  /** ROUND 153: 0 outside .. 1 inside OSM protected boundary. */
  park01?: number;
  /** ROUND 153: mapped habitat at camera (null = none mapped). */
  parkHabitat?: HabitatClass | null;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Clamp a user volume to 0..1 (non-finite reads as silence). */
export function clampVolume(v: number): number {
  return clamp01(v);
}

/**
 * Perceptual volume curve: square law, so the lower half of the
 * slider stays quiet and the top end never jumps. 0→0, 0.5→0.25,
 * 1→1 (the master gain itself; layer gains stay ≤0.15).
 */
export function volumeToGain(v: number): number {
  const c = clampVolume(v);
  return c * c;
}

/** Master gain for a volume/mute state (pure; muted is always 0). */
export function masterGainFor(volume: number, muted: boolean): number {
  return muted ? 0 : volumeToGain(volume);
}

/**
 * REALISM ROUND 8: smoothstep easing (3x²−2x³) for environment
 * curves — endpoints and midpoint identical to the old linear ramps
 * (0→0, 0.5→0.5, 1→1), so no layer level changes; the river and
 * town layers now swell/settle gradually instead of tracking
 * distance and daylight linearly. Pure; exported for tests.
 */
export function smooth01(v: number): number {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
}

/**
 * Per-layer gains for an environment. All low (≤0.15 peaks): wind
 * and nature are gentle constants, water rises with proximity to
 * real water, town is higher by day and settles at night. Water and
 * town follow the R8 smoothstep easing above (same 0 / 0.5 / 1
 * values as the original linear ramps).
 */
export function gainsForEnvironment(waterProximity01: number, dayFactor01: number, altitude01 = 0, speed01 = 0): AmbientGains {
  const prox = smooth01(waterProximity01);
  const day = smooth01(dayFactor01);
  // REALISM ROUND 9: altitude shapes wind/nature — wind rises a
  // little with height (open air above the rooftops), ground-level
  // nature rustle fades. At altitude 0 both keep their R7/R8 values
  // exactly (0.06 / 0.05), so street-level levels are unchanged;
  // peaks stay ≤0.15 (wind max 0.10).
  const alt = smooth01(altitude01);
  // REALISM ROUND 10: camera travel adds rushing air — wind rises
  // with speed (full at fast fly/race pace). At speed 0 the R7–R9
  // values are exact; altitude + speed max out at the 0.15 peak cap.
  const spd = smooth01(speed01);
  return {
    wind: 0.06 + 0.04 * alt + 0.05 * spd,
    water: 0.02 + 0.11 * prox,
    town: 0.03 + 0.09 * day,
    nature: 0.05 - 0.02 * alt,
  };
}

export type WildlifeKind = 'bird' | 'cricket' | 'frog' | 'dawn-chorus' | 'insect' | 'none'; // R153 park kinds

/**
 * ROUND 98 wildlife plan (pure): which creatures sound, how loud
 * (peak, well below the 0.15 layer cap) and how often. Day birds
 * (dawn/dusk strongest via the dayFactor shoulders), night
 * crickets, silence in rain or high above the town. Hostile
 * inputs read as a dry street-level day.
 */
export function wildlifePlan(dayFactor01: number, rain01 = 0, altitude01 = 0, water01 = 0):
  { kind: WildlifeKind; peak: number; intervalS: number } {
  const day = clamp01(dayFactor01);
  const rain = clamp01(rain01);
  const alt = clamp01(altitude01);
  const water = clamp01(water01);
  const shelter = (1 - rain) * (1 - alt * 0.85);
  // ROUND 114: frog chorus at the water's edge from dusk into
  // night — Terai ponds/riverbanks. Unlike birds/crickets, light
  // to moderate rain encourages calling; only a downpour (rain
  // near 1) or altitude silences them. Near water they take the
  // slot from crickets; away from water nothing changes.
  if (day < 0.35 && water > 0.45 && alt < 0.5) {
    const chorus = water * (1 - alt * 0.85) * (1 - Math.max(0, rain - 0.65) * 3.2);
    if (chorus > 0.08) {
      return { kind: 'frog', peak: 0.026 * Math.min(1, chorus), intervalS: 4.5 - 1.5 * Math.min(1, chorus) };
    }
  }
  if (shelter <= 0.05) return { kind: 'none', peak: 0, intervalS: 30 };
  if (day > 0.35) {
    // Shoulder boost: most vocal near dawn/dusk (day ~0.45).
    const shoulder = 1 - Math.abs(day - 0.45) * 0.9;
    return { kind: 'bird', peak: 0.032 * shelter * shoulder, intervalS: 7 - 3.5 * shoulder };
  }
  if (day < 0.2) return { kind: 'cricket', peak: 0.018 * shelter, intervalS: 5 };
  return { kind: 'none', peak: 0, intervalS: 20 };
}

/** Seeded chirp variation (pure): repeats differ, always bounded.
 *  A small integer hash -- no RNG stream is consumed. */
export function chirpVariation(seed: number): { freqMul: number; durMul: number; notes: number } {
  let h = (Number.isFinite(seed) ? Math.floor(Math.abs(seed)) : 0) >>> 0;
  h = (h * 2654435761) >>> 0; h ^= h >> 13; h = (h * 2246822519) >>> 0; h ^= h >> 15;
  const r = (h % 1000) / 1000;
  const r2 = ((h >> 10) % 1000) / 1000;
  return { freqMul: 0.85 + r * 0.45, durMul: 0.8 + r2 * 0.6, notes: 2 + (h % 3) };
}

/**
 * ROUND 146 bazaar murmur (MASTER REALISM PROMPT 13 SHOPS &
 * MARKET): audit found town hum/wildlife/water layers but the
 * bazaar itself was silent — no crowd murmur near real market/
 * shop places. Pure gain: proximity to real POIs (CityScene
 * feeds it), bazaar hours (morning build, slight midday dip,
 * evening peak, silent deep night), rain dampens, altitude
 * fades. Peak 0.055, well under the 0.15 layer cap; far from
 * shops or at night exactly 0, so existing layers/levels are
 * unchanged. Synthesised band-passed noise only — no voices,
 * no speech, no recording claimed; NOT listen-checked.
 */
export function bazaarProximityFor(distM: number): number {
  if (!Number.isFinite(distM)) return 0;
  return smooth01(1 - Math.max(0, distM - 25) / 195); // full <=25 m, none >=220 m
}

export function murmurGainFor(bazaarProximity01: number, localHour: number, rain01 = 0, altitude01 = 0): number {
  const prox = smooth01(bazaarProximity01);
  if (prox <= 0) return 0;
  const h = Number.isFinite(localHour) ? ((localHour % 24) + 24) % 24 : 12;
  // Bazaar hours envelope: shut deep night, opens from ~06:30,
  // busy late morning, slight early-afternoon lull, evening peak,
  // winding down after 21:00.
  const seg = (a: number, b: number, x: number) => smooth01((x - a) / (b - a));
  let hours: number;
  if (h < 6.5 || h >= 23) hours = 0;
  else if (h < 10) hours = seg(6.5, 10, h);
  else if (h < 13) hours = 1 - 0.18 * seg(11, 13, h);
  else if (h < 16.5) hours = 0.82 + 0.18 * seg(14, 16.5, h);
  else if (h < 20.5) hours = 1;
  else hours = 1 - seg(20.5, 23, h);
  const rain = clamp01(rain01), alt = clamp01(altitude01);
  return 0.055 * prox * hours * (1 - 0.45 * rain) * (1 - 0.85 * alt);
}

/** ROUND 98 limiter params (pure; mirrors worldAudio's -- each
 *  context limits its own master, transparent below threshold). */
export function ambientLimiterParams() {
  return { thresholdDb: -12, kneeDb: 18, ratio: 12, attackS: 0.003, releaseS: 0.25 };
}

export interface AmbientAudioOptions {
  /** Injectable for tests; default builds a real AudioContext when available. */
  createContext?: () => AudioContext | null;
  volume?: number;
  muted?: boolean;
}

interface LayerNodes {
  sources: AudioBufferSourceNode[];
  filters: BiquadFilterNode[];
  gains: Record<keyof AmbientGains, GainNode>;
  murmurGain: GainNode; // ROUND 146 bazaar murmur layer
  murmurLfoGain: GainNode;
  master: GainNode;
  lfos: OscillatorNode[];
  lfoGains: GainNode[];
}

const defaultContextFactory = (): AudioContext | null => {
  try {
    return typeof AudioContext !== 'undefined' ? new AudioContext() : null;
  } catch {
    return null;
  }
};

export class AmbientAudio {
  private readonly createContext: () => AudioContext | null;
  private ctx: AudioContext | null = null;
  private nodes: LayerNodes | null = null;
  private volumeValue: number;
  private mutedValue: boolean;
  private env: AmbientEnvironment = { waterProximity: 0, dayFactor: 1 };
  private lastEnvAt = -Infinity;
  private nextWildAt = Infinity;
  private wildSeed = 1;

  constructor(options: AmbientAudioOptions = {}) {
    this.createContext = options.createContext ?? defaultContextFactory;
    this.volumeValue = clampVolume(options.volume ?? 0.5);
    this.mutedValue = options.muted ?? false;
  }

  get running(): boolean {
    return this.nodes !== null;
  }

  get volume(): number {
    return this.volumeValue;
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  /** The master gain the graph is (or would be) running at. */
  currentMasterGain(): number {
    return masterGainFor(this.volumeValue, this.mutedValue);
  }

  /**
   * Build the graph and start. Returns false (no-op) when no
   * AudioContext is available. Safe to call while already running.
   * Callers must invoke this from a user gesture so the context is
   * allowed to run.
   */
  start(): boolean {
    if (this.nodes) return true;
    try {
      if (!this.ctx) this.ctx = this.createContext();
      const ctx = this.ctx;
      if (!ctx) return false;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

      // R98: stereo decorrelated 4 s noise, one source per layer
      // with its own loop offset (was one mono 2 s source feeding
      // every layer phase-locked -- correlated, centre-collapsed,
      // audibly repeating). Spectrum and layer gains unchanged.
      const len = Math.max(1, Math.floor(ctx.sampleRate * 4));
      const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      const sources: AudioBufferSourceNode[] = [];

      const master = ctx.createGain();
      master.gain.value = 0;
      // R98 master limiter (guarded): transparent below threshold.
      if (typeof ctx.createDynamicsCompressor === 'function') {
        try {
          const lim = ctx.createDynamicsCompressor();
          const lp = ambientLimiterParams();
          lim.threshold.value = lp.thresholdDb; lim.knee.value = lp.kneeDb;
          lim.ratio.value = lp.ratio; lim.attack.value = lp.attackS;
          lim.release.value = lp.releaseS;
          master.connect(lim); lim.connect(ctx.destination);
        } catch { master.connect(ctx.destination); }
      } else master.connect(ctx.destination);

      const layer = (type: BiquadFilterType, freq: number, q: number): { filter: BiquadFilterNode; gain: GainNode } => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = 0.92 + Math.random() * 0.16;
        sources.push(source);
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = freq;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        return { filter, gain };
      };
      const wind = layer('lowpass', 400, 0.5);
      const water = layer('bandpass', 800, 0.8);
      const town = layer('lowpass', 180, 0.5);
      const nature = layer('highpass', 2500, 0.5);
      const murmur = layer('bandpass', 520, 0.6); // R146 crowd-band murmur

      // Slow swells so the wind breathes and the rustle drifts —
      // gentle LFOs on the layer gains, never sudden sounds.
      const lfos: OscillatorNode[] = [];
      const lfoGains: GainNode[] = [];
      const swell = (target: GainNode, hz: number, depth: number) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = hz;
        const g = ctx.createGain();
        g.gain.value = depth;
        osc.connect(g);
        g.connect(target.gain);
        osc.start();
        lfos.push(osc);
        lfoGains.push(g);
      };
      swell(wind.gain, 0.07, 0.02);
      swell(nature.gain, 0.05, 0.015);
      // R146: murmur breathes like a crowd (depth scaled with gain
      // in applyEnvironment so it never dips below silence).
      const murmurLfo = ctx.createOscillator();
      murmurLfo.type = 'sine'; murmurLfo.frequency.value = 0.11;
      const murmurLfoGain = ctx.createGain(); murmurLfoGain.gain.value = 0;
      murmurLfo.connect(murmurLfoGain); murmurLfoGain.connect(murmur.gain.gain);
      murmurLfo.start(); lfos.push(murmurLfo); lfoGains.push(murmurLfoGain);

      this.nodes = {
        sources,
        filters: [wind.filter, water.filter, town.filter, nature.filter, murmur.filter],
        gains: { wind: wind.gain, water: water.gain, town: town.gain, nature: nature.gain },
        murmurGain: murmur.gain,
        murmurLfoGain,
        master,
        lfos,
        lfoGains,
      };
      for (const src of sources) src.start(0, Math.random() * 3);
      this.nextWildAt = ctx.currentTime + 4; // first chirp shortly after start
      this.applyEnvironment(true);
      this.applyMaster();
      return true;
    } catch {
      this.nodes = null;
      return false;
    }
  }

  /** Stop sources, disconnect everything, suspend the context. Safe to call while stopped. */
  stop(): void {
    const nodes = this.nodes;
    this.nodes = null;
    if (!nodes) return;
    for (const src of nodes.sources) {
      try { src.stop(); } catch { /* already stopped */ }
    }
    for (const osc of nodes.lfos) {
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
    }
    const all: AudioNode[] = [...nodes.sources, ...nodes.filters, ...Object.values(nodes.gains), nodes.murmurGain, nodes.master, ...nodes.lfos, ...nodes.lfoGains];
    for (const n of all) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    try {
      void this.ctx?.suspend().catch(() => undefined);
    } catch {
      /* context gone */
    }
  }

  setVolume(v: number): void {
    this.volumeValue = clampVolume(v);
    this.applyMaster();
  }

  setMuted(muted: boolean): void {
    this.mutedValue = muted;
    this.applyMaster();
  }

  /**
   * Feed the environment (water proximity + day factor). Throttled
   * internally: calls closer than 250 ms are ignored, so the render
   * loop can offer updates freely.
   */
  setEnvironment(env: AmbientEnvironment): void {
    const now = Date.now();
    if (now - this.lastEnvAt < 250) return;
    this.lastEnvAt = now;
    this.env = { waterProximity: clamp01(env.waterProximity), dayFactor: clamp01(env.dayFactor), altitude: clamp01(env.altitude ?? 0), speed: clamp01(env.speed ?? 0), rain01: clamp01(env.rain01 ?? 0), bazaarProximity: clamp01(env.bazaarProximity ?? 0), localHour: Number.isFinite(env.localHour) ? env.localHour : 12, park01: clamp01(env.park01 ?? 0), parkHabitat: env.parkHabitat ?? null };
    this.applyEnvironment(false);
  }

  private applyMaster(): void {
    if (!this.ctx || !this.nodes) return;
    const t = this.ctx.currentTime;
    this.nodes.master.gain.setTargetAtTime(this.currentMasterGain(), t, 0.4);
  }

  private applyEnvironment(force: boolean): void {
    if (!this.ctx || !this.nodes) return;
    if (force) this.lastEnvAt = Date.now();
    const g = gainsForEnvironment(this.env.waterProximity, this.env.dayFactor, this.env.altitude ?? 0, this.env.speed ?? 0);
    const t = this.ctx.currentTime;
    // Long time constant: the soundscape cross-fades over seconds.
    this.nodes.gains.wind.gain.setTargetAtTime(g.wind, t, 1.5);
    this.nodes.gains.water.gain.setTargetAtTime(g.water, t, 1.5);
    this.nodes.gains.town.gain.setTargetAtTime(g.town * parkTownDuck(this.env.park01 ?? 0), t, 1.5); // R153
    this.nodes.gains.nature.gain.setTargetAtTime(g.nature + parkNatureLift(this.env.park01 ?? 0), t, 1.5); // R153
    const murmur = murmurGainFor(this.env.bazaarProximity ?? 0, this.env.localHour ?? 12, this.env.rain01 ?? 0, this.env.altitude ?? 0) * parkTownDuck(this.env.park01 ?? 0); // R146/R153
    this.nodes.murmurGain.gain.setTargetAtTime(murmur, t, 1.5);
    this.nodes.murmurLfoGain.gain.setTargetAtTime(murmur * 0.35, t, 1.5);
    this.scheduleWildlife(t);
  }

  /** R98 wildlife: schedule one chirp/cricket burst when due.
   *  Driven by the environment feed (~2 Hz), so no timer runs
   *  while sound is off. Seeded variation; peak from the plan. */
  private scheduleWildlife(t: number): void {
    if (!this.ctx || !this.nodes || t < this.nextWildAt) return;
    // R153: inside the park, habitat+hour plan replaces town plan.
    const park = (this.env.park01 ?? 0) > 0.5
      ? parkAmbiencePlan(this.env.parkHabitat ?? null, this.env.localHour ?? 12, this.env.rain01 ?? 0, this.env.altitude ?? 0, this.env.waterProximity)
      : null;
    const plan = park
      ? { kind: (park.kind === 'day-birds' ? 'bird' : park.kind === 'night-insect' ? 'cricket' : park.kind) as WildlifeKind, peak: park.peak, intervalS: park.intervalS }
      : wildlifePlan(this.env.dayFactor, this.env.rain01 ?? 0, this.env.altitude ?? 0, this.env.waterProximity); // ROUND 114 frog chorus near water
    const v = chirpVariation(this.wildSeed++);
    this.nextWildAt = t + plan.intervalS * (0.55 + v.durMul * 0.7);
    if (plan.kind === 'none' || plan.peak <= 0.001) return;
    try {
      const ctx = this.ctx;
      const master = this.nodes.master;
      if (plan.kind === 'bird' || plan.kind === 'dawn-chorus') {
        let at = t + 0.05;
        const noteCount = plan.kind === 'dawn-chorus' ? v.notes + 3 : v.notes; // R153 denser chorus
        for (let i = 0; i < noteCount; i++) {
          const osc = ctx.createOscillator(); osc.type = 'sine';
          const f0 = 2700 * v.freqMul * (1 + i * 0.07);
          const dur = 0.09 * v.durMul;
          osc.frequency.setValueAtTime(f0, at);
          osc.frequency.exponentialRampToValueAtTime(f0 * 1.35, at + dur);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(plan.peak, at + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          osc.connect(g); g.connect(master);
          osc.start(at); osc.stop(at + dur + 0.05);
          at += dur + 0.07;
        }
      } else if (plan.kind === 'frog') {
        // ROUND 114 frog croak: low pulsed descending tone, a
        // short train of 3-5 croaks (seeded), peak from the plan.
        let at = t + 0.05;
        const croaks = 3 + (v.notes % 3);
        for (let i = 0; i < croaks; i++) {
          const osc = ctx.createOscillator(); osc.type = 'sine';
          const f0 = 210 * v.freqMul;
          const dur = 0.16 * v.durMul;
          osc.frequency.setValueAtTime(f0, at);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, at + dur);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(plan.peak, at + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          osc.connect(g); g.connect(master);
          osc.start(at); osc.stop(at + dur + 0.05);
          at += dur + 0.14;
        }
      } else if (plan.kind === 'insect') {
        // R153 grassland insect hum: quiet high pulsed train.
        let at = t + 0.05;
        for (let i = 0; i < 9; i++) {
          const osc = ctx.createOscillator(); osc.type = 'sine';
          osc.frequency.value = 6200 * v.freqMul;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(plan.peak, at + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
          osc.connect(g); g.connect(master);
          osc.start(at); osc.stop(at + 0.1);
          at += 0.11;
        }
      } else {
        // Cricket: short high pulses in a train.
        let at = t + 0.05;
        for (let i = 0; i < 5; i++) {
          const osc = ctx.createOscillator(); osc.type = 'sine';
          osc.frequency.value = 4300 * v.freqMul;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(plan.peak, at + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
          osc.connect(g); g.connect(master);
          osc.start(at); osc.stop(at + 0.08);
          at += 0.09;
        }
      }
    } catch { /* wildlife is garnish; never break the soundscape */ }
  }
}
