/**
 * OVERHAUL PHASE 8 (§14 audio) — spatial layered synthesized audio.
 *
 * Companion to ambientAudio.ts (the relaxing soundscape, levels
 * untouched): engine pitch follows RPM/load, tyre roar follows speed
 * and surface wetness, rain/wind layers follow the weather, rotor
 * chop follows helicopter spool, and pooled one-shots cover horns,
 * doors, footsteps (by surface), collisions, birds and dogs. All
 * synthesized — no files, no voices. Distance/direction attenuation
 * and interior muffling are pure helpers. Off by default; the same
 * master toggle/volume as the ambient sound drives it, and nothing
 * starts without a user gesture (main.ts).
 */

import { clampVolume, volumeToGain } from './ambientAudio';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Inverse-distance gain: full within `ref` m, fading to silence at `max` m. */
export function spatialGain(distance: number, ref = 4, max = 120): number {
  if (!Number.isFinite(distance) || distance >= max) return 0;
  if (distance <= ref) return 1;
  return Math.max(0, (ref / distance) * (1 - (distance - ref) / (max - ref)));
}

/** Stereo pan from a world offset relative to listener heading (radians, 0 = facing -Z). */
export function spatialPan(dx: number, dz: number, heading: number): number {
  const dist = Math.hypot(dx, dz);
  if (dist < 0.001) return 0;
  const right = Math.cos(heading) * dx - Math.sin(heading) * dz;
  return Math.max(-1, Math.min(1, right / dist));
}

/** Engine fundamental (Hz) from normalized RPM 0..1 (idle ~55 Hz, redline ~220). */
export function engineHz(rpm01: number): number {
  return 55 + clamp01(rpm01) * 165;
}

/** Interior muffling: lowpass cutoff inside a vehicle/building vs outside. */
export function muffleHz(interior: boolean): number {
  return interior ? 700 : 14000;
}

export interface WorldAudioState {
  /** Player vehicle engine: rpm 0..1, load 0..1; rpm<0 = engine off/absent. */
  engineRpm: number;
  engineLoad: number;
  /** Ground speed m/s for tyre roar; wet 0..1 brightens spray. */
  speed: number;
  wet: number;
  rain: number;
  wind: number;
  /** Helicopter rotor spool 0..1 (0 = absent/stopped). */
  rotor: number;
  /** Round 77: fixed-wing engine spool 0..1 (0 = absent/stopped). */
  aircraft?: number;
  /** True for the small jet (turbine whine), false for the prop. */
  aircraftJet?: boolean;
  interior: boolean;
  dayFactor: number;
  /** Round 78: per-kind engine fundamental (diesel growl vs
   *  petrol vs moto) from the gearbox RPM model; 0 = legacy. */
  engineHz?: number;
}

export const SILENT_STATE: WorldAudioState = {
  engineRpm: -1, engineLoad: 0, speed: 0, wet: 0, rain: 0, wind: 0, rotor: 0, interior: false, dayFactor: 1,
};

/** Per-layer target gains (pure; all modest, master volume on top). */
export function worldGains(s: WorldAudioState) {
  const rpm = s.engineRpm < 0 ? 0 : clamp01(s.engineRpm);
  return {
    engine: s.engineRpm < 0 ? 0 : 0.05 + rpm * 0.09 + clamp01(s.engineLoad) * 0.05,
    tyre: clamp01(Math.abs(s.speed) / 28) * (0.05 + clamp01(s.wet) * 0.05),
    rain: clamp01(s.rain) * 0.11,
    wind: clamp01(s.wind) * 0.07,
    rotor: clamp01(s.rotor) * 0.13,
  };
}

/** Round 77 aircraft engine cue: conservative gain (below the
 *  rotor layer), prop = low pulse fundamental, jet = turbine
 *  whine rising with spool. Not listen-checked (laptop pending,
 *  ambient levels untouched). */
export function aircraftAudioGain(spool: number): number {
  const v = clamp01(spool);
  return v <= 0.01 ? 0 : 0.02 + v * 0.075;
}
export function aircraftHz(spool: number, jet: boolean): number {
  const v = clamp01(spool);
  return jet ? 320 + v * 980 : 42 + v * 95;
}

export type OneShotKind =
  | 'horn' | 'door' | 'step-asphalt' | 'step-dirt' | 'collision' | 'bird' | 'dog'
  | 'greet' | 'errand-pickup' | 'errand-done' | 'errand-fail' | 'splash'
  | 'indicator-click' | 'gear-shift' | 'alarm' | 'lock';

/**
 * Stage 7 (A5, round 69): conservative one-shot peak factors.
 * Existing kinds keep their exact levels (collision 0.5, the
 * rest 0.22 — ambient/layer levels untouched, no blind change);
 * the new synthesized cues sit BELOW the existing one-shot
 * level. Spatial falloff (spatialGain) and the master volume
 * apply on top. Listen-check on the laptop is still pending —
 * these are deliberately quiet until verified by ear.
 */
export const ONE_SHOT_PEAK: Record<OneShotKind, number> = {
  horn: 0.22, door: 0.22, 'step-asphalt': 0.22, 'step-dirt': 0.22,
  collision: 0.5, bird: 0.22, dog: 0.22,
  greet: 0.10, 'errand-pickup': 0.12, 'errand-done': 0.14, 'errand-fail': 0.10,
  // Round 76 swim splash: filtered-noise burst below one-shot level.
  splash: 0.12,
  // Round 78 vehicle cues, all below the one-shot level.
  'indicator-click': 0.05, 'gear-shift': 0.07, alarm: 0.16, lock: 0.08,
};

/** Two-note synthesized cue shapes (Hz, seconds) — soft sine
 *  blips, no voice, no files. Greet rises gently, pickup
 *  confirms, done resolves up, fail falls softly. */
export const CUE_NOTES: Partial<Record<OneShotKind, readonly (readonly [number, number])[]>> = {
  greet: [[660, 0.09], [880, 0.12]],
  'errand-pickup': [[587, 0.09], [880, 0.12]],
  'errand-done': [[659, 0.10], [988, 0.16]],
  'errand-fail': [[440, 0.12], [330, 0.16]],
  // Round 78: flasher click, shift blip, alarm two-tone, lock chirp.
  'indicator-click': [[1900, 0.03]],
  'gear-shift': [[320, 0.06], [240, 0.07]],
  alarm: [[880, 0.16], [660, 0.16], [880, 0.16], [660, 0.16]],
  lock: [[1200, 0.05], [1600, 0.06]],
};

export interface WorldAudioOptions {
  createContext?: () => AudioContext | null;
  volume?: number;
}

const defaultFactory = (): AudioContext | null => {
  try { return typeof AudioContext !== 'undefined' ? new AudioContext() : null; } catch { return null; }
};

interface Nodes {
  master: GainNode;
  muffle: BiquadFilterNode;
  engineOsc: OscillatorNode;
  engineGain: GainNode;
  tyreGain: GainNode;
  rainGain: GainNode;
  windGain: GainNode;
  rotorGain: GainNode;
  rotorLfo: OscillatorNode;
  aircraftOsc: OscillatorNode;
  aircraftGain: GainNode;
  aircraftNoiseGain: GainNode;
  sources: AudioBufferSourceNode[];
  noise: AudioBuffer;
}

export class WorldAudio {
  private readonly createContext: () => AudioContext | null;
  private ctx: AudioContext | null = null;
  private nodes: Nodes | null = null;
  private volumeValue: number;
  private state: WorldAudioState = { ...SILENT_STATE };
  private lastAt = -Infinity;
  private oneShots = 0;

  constructor(options: WorldAudioOptions = {}) {
    this.createContext = options.createContext ?? defaultFactory;
    this.volumeValue = clampVolume(options.volume ?? 0.5);
  }

  get running(): boolean { return this.nodes !== null; }
  get volume(): number { return this.volumeValue; }

  start(): boolean {
    if (this.nodes) return true;
    try {
      if (!this.ctx) this.ctx = this.createContext();
      const ctx = this.ctx;
      if (!ctx) return false;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
      const noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      const master = ctx.createGain();
      master.gain.value = volumeToGain(this.volumeValue) * 0.9;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = muffleHz(false);
      muffle.connect(master);
      master.connect(ctx.destination);

      const sources: AudioBufferSourceNode[] = [];
      const noiseLayer = (type: BiquadFilterType, freq: number, q = 0.6) => {
        const src = ctx.createBufferSource();
        src.buffer = noise; src.loop = true;
        src.playbackRate.value = 0.9 + Math.random() * 0.2; // decorrelate layers
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(f); f.connect(g); g.connect(muffle);
        src.start(); sources.push(src);
        return g;
      };
      const tyreGain = noiseLayer('bandpass', 900, 0.4);
      const rainGain = noiseLayer('highpass', 1800, 0.3);
      const windGain = noiseLayer('lowpass', 500, 0.4);
      const rotorGain = noiseLayer('bandpass', 220, 1.2);
      // Rotor chop: ~13 Hz amplitude modulation.
      const rotorLfo = ctx.createOscillator(); rotorLfo.type = 'square'; rotorLfo.frequency.value = 13;
      const lfoDepth = ctx.createGain(); lfoDepth.gain.value = 0.5;
      rotorLfo.connect(lfoDepth); lfoDepth.connect(rotorGain.gain); rotorLfo.start();

      // Round 77 aircraft layer: oscillator (prop pulse / jet
      // whine) + band-passed noise (prop wash / jet rush).
      const aircraftNoiseGain = noiseLayer('bandpass', 700, 0.7);
      const aircraftOsc = ctx.createOscillator();
      aircraftOsc.type = 'sawtooth';
      aircraftOsc.frequency.value = aircraftHz(0, false);
      const aircraftFilter = ctx.createBiquadFilter();
      aircraftFilter.type = 'lowpass'; aircraftFilter.frequency.value = 1600;
      const aircraftGain = ctx.createGain(); aircraftGain.gain.value = 0;
      aircraftOsc.connect(aircraftFilter); aircraftFilter.connect(aircraftGain);
      aircraftGain.connect(muffle);
      aircraftOsc.start();

      const engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = engineHz(0);
      const engineFilter = ctx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 900;
      const engineGain = ctx.createGain(); engineGain.gain.value = 0;
      engineOsc.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(muffle);
      engineOsc.start();

      this.nodes = { master, muffle, engineOsc, engineGain, tyreGain, rainGain, windGain, rotorGain, rotorLfo, aircraftOsc, aircraftGain, aircraftNoiseGain, sources, noise };
      this.apply(true);
      return true;
    } catch {
      this.nodes = null;
      return false;
    }
  }

  stop(): void {
    const n = this.nodes;
    this.nodes = null;
    if (!n) return;
    for (const s of n.sources) { try { s.stop(); } catch { /* done */ } }
    try { n.engineOsc.stop(); } catch { /* done */ }
    try { n.aircraftOsc.stop(); } catch { /* done */ }
    try { n.rotorLfo.stop(); } catch { /* done */ }
    try { n.master.disconnect(); } catch { /* done */ }
    try { void this.ctx?.suspend().catch(() => undefined); } catch { /* gone */ }
  }

  setVolume(v: number): void {
    this.volumeValue = clampVolume(v);
    if (this.ctx && this.nodes) {
      this.nodes.master.gain.setTargetAtTime(volumeToGain(this.volumeValue) * 0.9, this.ctx.currentTime, 0.2);
    }
  }

  /** Feed world state (~10 Hz is plenty; internally throttled). */
  setState(s: Partial<WorldAudioState>): void {
    Object.assign(this.state, s);
    const now = Date.now();
    if (now - this.lastAt < 100) return;
    this.lastAt = now;
    this.apply(false);
  }

  private apply(force: boolean): void {
    if (!this.ctx || !this.nodes) return;
    if (force) this.lastAt = Date.now();
    const g = worldGains(this.state);
    const t = this.ctx.currentTime;
    const tc = 0.25;
    this.nodes.engineGain.gain.setTargetAtTime(g.engine, t, tc);
    this.nodes.engineOsc.frequency.setTargetAtTime(
      this.state.engineHz && this.state.engineHz > 0
        ? this.state.engineHz : engineHz(Math.max(0, this.state.engineRpm)), t, 0.08);
    this.nodes.tyreGain.gain.setTargetAtTime(g.tyre, t, tc);
    this.nodes.rainGain.gain.setTargetAtTime(g.rain, t, 1.2);
    this.nodes.windGain.gain.setTargetAtTime(g.wind, t, 1.2);
    // Base gain carries half; the LFO adds the chop on top.
    this.nodes.rotorGain.gain.setTargetAtTime(g.rotor * 0.6, t, tc);
    const aircraftGain = aircraftAudioGain(this.state.aircraft ?? 0);
    this.nodes.aircraftGain.gain.setTargetAtTime(aircraftGain * 0.65, t, tc);
    this.nodes.aircraftNoiseGain.gain.setTargetAtTime(aircraftGain * 0.5, t, tc);
    this.nodes.aircraftOsc.frequency.setTargetAtTime(
      aircraftHz(this.state.aircraft ?? 0, !!this.state.aircraftJet), t, 0.12);
    this.nodes.muffle.frequency.setTargetAtTime(muffleHz(this.state.interior), t, 0.15);
  }

  /** Pooled one-shot: horn / door / footstep / collision / bird /
   *  dog / Stage-7 greet + errand cues. No-op until start() —
   *  nothing sounds without the user's sound toggle/gesture. */
  oneShot(kind: OneShotKind, distance = 0, pan = 0): void {
    if (!this.ctx || !this.nodes || this.oneShots >= 8) return;
    const gain = spatialGain(distance) * ONE_SHOT_PEAK[kind];
    if (gain <= 0.001) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const out = ctx.createGain(); out.gain.value = 0;
      let dest: AudioNode = out;
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
        out.connect(p); dest = p;
      }
      dest.connect(this.nodes.muffle);
      this.oneShots++;
      const done = () => { this.oneShots--; try { out.disconnect(); } catch { /* done */ } };
      const env = (peak: number, dur: number) => {
        out.gain.setValueAtTime(0, t);
        out.gain.linearRampToValueAtTime(peak * gain, t + 0.015);
        out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      };
      const notes = CUE_NOTES[kind];
      if (notes) {
        // Sequential soft sine notes through the same envelope
        // shape as the other one-shots (fast attack, exp decay).
        let at = t;
        let last: OscillatorNode | null = null;
        for (const [hz, dur] of notes) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(hz, at);
          const noteGain = ctx.createGain();
          noteGain.gain.setValueAtTime(0, at);
          noteGain.gain.linearRampToValueAtTime(gain, at + 0.015);
          noteGain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          osc.connect(noteGain); noteGain.connect(out);
          out.gain.value = 1;
          osc.start(at); osc.stop(at + dur + 0.05);
          last = osc;
          at += dur * 0.85;
        }
        if (last) last.onended = done; else done();
      } else if (kind === 'horn' || kind === 'bird' || kind === 'dog') {
        const osc = ctx.createOscillator();
        osc.type = kind === 'horn' ? 'square' : 'sine';
        const base = kind === 'horn' ? 370 : kind === 'bird' ? 2400 + Math.random() * 900 : 480;
        osc.frequency.setValueAtTime(base, t);
        if (kind === 'bird') osc.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.09);
        if (kind === 'dog') osc.frequency.exponentialRampToValueAtTime(300, t + 0.14);
        const dur = kind === 'horn' ? 0.45 : 0.18;
        env(1, dur);
        osc.connect(out); osc.start(t); osc.stop(t + dur + 0.05);
        osc.onended = done;
      } else {
        const src = ctx.createBufferSource(); src.buffer = this.nodes.noise;
        const f = ctx.createBiquadFilter();
        f.type = kind === 'collision' ? 'lowpass' : 'bandpass';
        f.frequency.value = kind === 'collision' ? 160 : kind === 'door' ? 500 : kind === 'splash' ? 850 : kind === 'step-dirt' ? 700 : 1400;
        const dur = kind === 'collision' ? 0.35 : kind === 'splash' ? 0.28 : kind === 'door' ? 0.16 : 0.09;
        env(1, dur);
        src.connect(f); f.connect(out);
        src.start(t, Math.random()); src.stop(t + dur + 0.05);
        src.onended = done;
      }
    } catch { this.oneShots = Math.max(0, this.oneShots - 1); }
  }
}
