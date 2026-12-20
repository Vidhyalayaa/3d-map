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
 *
 * ROUND 81 (Master Directive §12): dynamic-audio completion, synth
 * only, conservative levels, ambient defaults untouched, NOT
 * listen-checked (laptop pending): distance-delayed thunder with a
 * near-strike crack, gusting wind with interior/exterior exposure,
 * rain-on-roof patter indoors vs open rain outdoors, aircraft cabin
 * muffling, gear/flap servo + stall-warning cues, tyre squeal and
 * wet spray, puddle/wading footsteps, and an indoor/outdoor reverb
 * approximation (generated-impulse convolver, wet level by interior
 * state). No fake speech: NPC greetings stay non-verbal blips.
 *
 * ROUND 98 (sound aspect, audit-first): master limiter (worst-case
 * layer sum exceeds 1.0 pre-master -- clipping was possible at full
 * volume), distance air absorption + Doppler on one-shots, a spatial
 * traffic pass-by layer (traffic was completely silent; only the
 * player's own horn sounded), stereo decorrelated 4 s noise (was a
 * mono 2 s loop, every layer phase-locked to one buffer), engine
 * idle putter AM, indoor wood footsteps, horn peak normalised to its
 * documented 0.22 (dual-tone sum was 1.55x), NaN pan sanitised.
 * Synth only, NOT listen-checked, ambient defaults untouched.
 */

import { clampVolume, volumeToGain } from './ambientAudio';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Inverse-distance gain: full within `ref` m, fading to silence at `max` m. */
export function spatialGain(distance: number, ref = 4, max = 120): number {
  // R96 final QA: hostile ref/max (NaN, inverted) used to return
  // NaN gain; sanitize to the defaults, finite calls unchanged.
  const r = Number.isFinite(ref) && ref > 0 ? ref : 4;
  const m = Number.isFinite(max) && max > r ? max : Math.max(120, r + 1);
  if (!Number.isFinite(distance) || distance >= m) return 0;
  if (distance <= r) return 1;
  return Math.max(0, (r / distance) * (1 - (distance - r) / (m - r)));
}

/** Stereo pan from a world offset relative to listener heading (radians, 0 = facing -Z). */
export function spatialPan(dx: number, dz: number, heading: number): number {
  const dist = Math.hypot(dx, dz);
  if (!Number.isFinite(dist) || dist < 0.001 || !Number.isFinite(heading)) return 0;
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
  /** Round 81: wind gust factor (~0.35–1.6, 1 = mean wind). */
  gust?: number;
  /** Round 81: storm intensity 0..1 (wind/rain layers deepen). */
  storm?: number;
  /** Round 81: inside an aircraft/helicopter cabin (stronger
   *  muffling than a car/building interior). */
  cabin?: boolean;
  /** Round 81: tyre slip 0..1 for squeal (dry) — wet roads spray. */
  slip?: number;
  /** Round 98: nearest moving traffic vehicle (pass-by layer). */
  passBy?: PassByState | null;
  /** ROUND 102 ride feel: rotor load 0..1 (chop pitch/depth),
   *  buffet/drag/shake 0..1 (cabin rumble). Absent = legacy. */
  rotorLoad?: number;
  feel01?: number;
}

export const SILENT_STATE: WorldAudioState = {
  engineRpm: -1, engineLoad: 0, speed: 0, wet: 0, rain: 0, wind: 0, rotor: 0, interior: false, dayFactor: 1,
};

/** Per-layer target gains (pure; all modest, master volume on top). */
export function worldGains(s: WorldAudioState) {
  const rpm = s.engineRpm < 0 ? 0 : clamp01(s.engineRpm);
  // Round 81 exposure: outdoors the layers keep their exact
  // pre-R81 levels; indoors wind drops behind walls and open-rain
  // hiss gives way to the roof-patter layer (dynamicGains).
  const gust = Number.isFinite(s.gust) ? Math.min(1.6, Math.max(0.35, s.gust as number)) : 1;
  const storm = clamp01(s.storm ?? 0);
  return {
    // R96: NaN rpm read as "not < 0" and idled the engine layer;
    // a non-finite rpm is no engine.
    engine: !Number.isFinite(s.engineRpm) || s.engineRpm < 0 ? 0 : 0.05 + rpm * 0.09 + clamp01(s.engineLoad) * 0.05,
    tyre: clamp01(Math.abs(s.speed) / 28) * (0.05 + clamp01(s.wet) * 0.05),
    rain: clamp01(s.rain) * 0.11 * (s.interior ? 0.35 : 1) * (1 + storm * 0.25),
    wind: clamp01(s.wind) * 0.07 * gust * (s.interior ? 0.4 : 1) * (1 + storm * 0.3),
    rotor: clamp01(s.rotor) * 0.13,
  };
}

/** Round 81 extra dynamic layers (pure; all conservative, master
 *  volume on top, silent at rest so defaults are unchanged):
 *  wet-road spray, dry tyre squeal at the slip limit, rain patter
 *  on a roof/interior shell, and cabin rumble in flight. */
export function dynamicGains(s: WorldAudioState) {
  const speed01 = clamp01(Math.abs(s.speed) / 28);
  const wet = clamp01(s.wet);
  const slip = clamp01(s.slip ?? 0);
  return {
    spray: speed01 * wet * 0.055,
    squeal: slip > 0.45 && Math.abs(s.speed) > 6
      ? clamp01((slip - 0.45) / 0.55) * (1 - wet * 0.75) * 0.045 : 0,
    roofRain: s.interior ? clamp01(s.rain) * 0.075 : 0,
    cabin: s.cabin ? 0.03 + clamp01(s.aircraft ?? s.rotor) * 0.05 + clamp01(s.feel01 ?? 0) * 0.035 : clamp01(s.feel01 ?? 0) * 0.012,
  };
}

/** Round 81 reverb approximation params (pure): a generated-
 *  impulse convolver whose wet level rises indoors (small room)
 *  and all but vanishes outdoors. Impulse is built once at start
 *  (1.4 s stereo decay); per-frame cost is one wet-gain write. */
export function reverbParams(interior: boolean, cabin = false) {
  return {
    wet: cabin ? 0.1 : interior ? 0.16 : 0.03,
    decayS: interior ? 1.4 : 0.7,
    dampingHz: interior ? 3200 : 6000,
  };
}

/** Round 81 cabin muffling: aircraft/helicopter cabins cut more
 *  top end than a car/building interior. */
export function cabinMuffleHz(cabin: boolean, interior: boolean): number {
  return cabin ? 480 : muffleHz(interior);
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

/** ROUND 96 synth realism (pure, bounded, conservative — levels
 *  unchanged, only filter/rate tracking so layers stop sounding
 *  like one fixed synth patch; NOT listen-checked, ambient
 *  defaults untouched): engine lowpass opens with rpm/load,
 *  tyre roar pitch rises with speed and brightens wet, rotor
 *  chop rate follows spool, rain/wind filters follow intensity. */
export function engineFilterHz(rpm01: number, load01: number): number {
  return 420 + clamp01(rpm01) * 1250 + clamp01(load01) * 650; // 420..2320
}
export function tyreFilterHz(speedMs: number, wet01: number): number {
  const sp = Number.isFinite(speedMs) ? clamp01(Math.abs(speedMs) / 28) : 0;
  return 520 + sp * 880 + clamp01(wet01) * 380; // 520..1780
}
export function rotorChopHz(spool01: number): number {
  return 3.5 + clamp01(spool01) * 9.5; // ~13 Hz at full spool
}
/** Chop depth as a fraction of the rotor layer gain. R96 defect:
 *  the LFO depth was a fixed 0.5 added to the gain AudioParam, so
 *  chopped rotor noise sounded at ~half scale even with no
 *  helicopter present. Depth now scales with the layer itself:
 *  silent spool = silent chop. */
export function rotorChopDepth(rotorGain: number): number {
  // ROUND 100 final QA: clamp the layer gain (hostile 1e9 gain
  // produced a 3.5e8 AudioParam depth). Sane gains unchanged.
  return (Number.isFinite(rotorGain) ? Math.min(1, Math.max(0, rotorGain)) : 0) * 0.35;
}
export function rainFilterHz(rain01: number, storm01: number): number {
  return 1400 + clamp01(rain01) * 700 + clamp01(storm01) * 500; // 1400..2600
}
export function windFilterHz(wind01: number, gust: number): number {
  const g = Number.isFinite(gust) ? Math.min(1.6, Math.max(0.35, gust)) : 1;
  return 300 + clamp01(wind01) * 320 * g; // 300..~810
}
/** Per-step variation so footsteps are not one identical burst
 *  looped: filter/duration multipliers from a 0..1 draw. */
export function stepVariation(rand01: number): { freqMul: number; durMul: number } {
  const r = clamp01(rand01);
  return { freqMul: 0.86 + r * 0.3, durMul: 0.85 + r * 0.35 };
}

/** ROUND 98 master limiter params (pure). Audit: no compressor or
 *  limiter existed in either audio context, and the worst-case
 *  layer sum (worstCaseLayerSum) exceeds 1.0 before the master
 *  gain, so full volume + a collision/horn could clip. The limiter
 *  sits after the master gain: below threshold it is transparent
 *  (no loudness change), it only catches peaks. */
/** ROUND 111 concurrent-cue ceiling (pure): stacked one-shots
 *  (horn + collision + thunder) summed linearly toward the
 *  limiter; each extra concurrent cue now scales by
 *  1/sqrt(1+n) so the stack stays clear and conservative
 *  without touching single-cue levels (n=0 -> 1). */
export function cueConcurrencyGain(active: number): number {
  const n = Number.isFinite(active) ? Math.max(0, Math.floor(active)) : 0;
  return 1 / Math.sqrt(1 + n);
}

export function limiterParams() {
  return { thresholdDb: -12, kneeDb: 18, ratio: 12, attackS: 0.003, releaseS: 0.25 };
}

/** Worst-case summed layer gain before the master (pure, derived
 *  from the gain helpers at their extremes + engine sub + pass-by
 *  ceiling). Proves the pre-R98 clipping risk; one-shots add more. */
export function worstCaseLayerSum(): number {
  const extreme: WorldAudioState = {
    engineRpm: 1, engineLoad: 1, speed: 28, wet: 1, rain: 1, wind: 1,
    rotor: 1, aircraft: 1, interior: false, dayFactor: 1, gust: 1.6, storm: 1, slip: 1,
  };
  const g = worldGains(extreme);
  const d = dynamicGains({ ...extreme, interior: true, cabin: true });
  return g.engine + g.engine * 0.4 + g.tyre + g.rain + g.wind + g.rotor
    + aircraftAudioGain(1) * 1.15 + d.spray + d.squeal + d.roofRain + d.cabin
    + PASS_BY_PEAK;
}

/** ROUND 98 air absorption (pure): high frequencies die with
 *  distance, so a far horn/bird is duller, not just quieter.
 *  Transparent within 4 m (existing near cues unchanged), ~3.2 kHz
 *  at 60 m, floor 700 Hz. Hostile distance reads as near. */
export function airAbsorptionHz(distance: number): number {
  if (!Number.isFinite(distance) || distance <= 4) return 14000;
  return Math.max(700, 14000 * Math.exp(-(distance - 4) / 38));
}

/** ROUND 98 Doppler rate (pure): radialMs > 0 = source approaching.
 *  343/(343-v), radial clamped to +-25 m/s (rate 0.93..1.08),
 *  hostile input = no shift. R81 recorded "no Doppler" as a limit. */
export function dopplerRate(radialMs: number): number {
  const v = Number.isFinite(radialMs) ? Math.min(25, Math.max(-25, radialMs)) : 0;
  return 343 / (343 - v);
}

/** Pan sanitiser: NaN pan used to reach the AudioParam (throws /
 *  silences the cue); now it reads as centre. */
export function sanitizePan(pan: number): number {
  return Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;
}

/** ROUND 98 traffic pass-by ceiling (below the 0.22 one-shot level;
 *  spatial falloff + master + limiter apply on top). */
export const PASS_BY_PEAK = 0.1;

/** Pass-by gain (pure): silent for parked/creeping vehicles and
 *  beyond 90 m, full spatial level within 5 m at road speed. */
export function passByGain(distance: number, speedMs: number): number {
  const sp = Number.isFinite(speedMs) ? Math.abs(speedMs) : 0;
  return spatialGain(distance, 5, 90) * PASS_BY_PEAK * clamp01((sp - 1) / 8);
}

/** Pass-by engine fundamental by kind (pure): small engines buzz
 *  higher, bus/truck diesel lower; rises gently with speed.
 *  Bicycles are silent (no engine) -- gain 0 via kind check here. */
export function passByHz(kind: string, speedMs: number): number {
  const base = kind === 'moto' ? 95 : kind === 'tempu' ? 70 : kind === 'car' ? 58
    : kind === 'bus' ? 44 : kind === 'truck' ? 40 : 0;
  if (base === 0) return 0;
  const sp = Number.isFinite(speedMs) ? Math.min(28, Math.abs(speedMs)) : 0;
  return base + sp * 1.6;
}

/** ROUND 98 engine idle putter (pure): amplitude modulation at the
 *  firing rate gives a single-cylinder lope at idle that smooths
 *  out with rpm. Depth is a fraction of the layer gain (the R96
 *  rotor-chop lesson: silent layer = silent modulation). */
export function enginePutterHz(engHz: number): number {
  const v = Number.isFinite(engHz) ? engHz / 2 : 10;
  return Math.min(42, Math.max(10, v));
}
export function enginePutterDepth(engineGain: number, rpm01: number): number {
  // ROUND 100 final QA: clamp the layer gain like rotorChopDepth.
  const g = Number.isFinite(engineGain) ? Math.min(1, Math.max(0, engineGain)) : 0;
  return g * 0.22 * (1 - clamp01(rpm01) * 0.7);
}

/** ROUND 98 pass-by feed: nearest moving traffic vehicle relative
 *  to the listener (CityScene computes it; null = none audible). */
export interface PassByState {
  distance: number;
  pan: number;
  /** > 0 approaching, < 0 receding (Doppler). */
  radialMs: number;
  speedMs: number;
  kind: string;
}

export type OneShotKind =
  | 'horn' | 'door' | 'step-asphalt' | 'step-dirt' | 'collision' | 'bird' | 'dog'
  | 'greet' | 'errand-pickup' | 'errand-done' | 'errand-fail' | 'splash'
  | 'indicator-click' | 'gear-shift' | 'alarm' | 'lock'
  // Round 81: puddle/wading step, gear/flap servo, stall warning.
  | 'step-puddle' | 'servo' | 'stall-warning'
  // Round 98: indoor wood/tile footstep (was asphalt indoors).
  | 'step-wood'
  // Round 101: aircraft crash boom (distance-delayed).
  | 'explosion'
  // Round 123: reversing beeper while backing into a kerb spot.
  | 'reverse-beep'
  // Round 132: bus/truck air-brake hiss settling to a stop.
  | 'air-brake'
  // Round 141: bicycle thumb bell, ding-ding (Prompt 8 SOUND).
  | 'bicycle-bell';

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
  // Round 81 cues, all below the one-shot level.
  'step-puddle': 0.1, servo: 0.06, 'stall-warning': 0.09,
  // Round 98 indoor step, below the one-shot level.
  'step-wood': 0.1,
  // Round 101 boom at collision level; limiter guards peaks.
  explosion: 0.5,
  // Round 123 beeper, below the one-shot level like other cues.
  'reverse-beep': 0.09,
  // Round 132: filtered-noise hiss, below one-shot level.
  'air-brake': 0.08,
  // Round 141: small brass bell, quieter than a horn.
  'bicycle-bell': 0.07,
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
  // Round 81: servo whir (two short steps), stall warning tone.
  servo: [[520, 0.14], [610, 0.18]],
  'stall-warning': [[980, 0.16], [980, 0.16]],
  // Round 123: single periodic warning tone (~950 Hz beeper).
  'reverse-beep': [[950, 0.16]],
  // Round 141: thumb-bell ding-ding -- two bright strikes with a
  // long-ish ring each; the cue synth's exp decay reads as bell.
  'bicycle-bell': [[2093, 0.32], [2093, 0.4]],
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
  // Round 81 dynamic layers + reverb send.
  // Round 96 filter tracking + rotor chop depth + engine sub.
  tyreFilter: BiquadFilterNode;
  rainFilter: BiquadFilterNode;
  windFilter: BiquadFilterNode;
  engineFilter: BiquadFilterNode;
  engineSubOsc: OscillatorNode;
  engineSubGain: GainNode;
  rotorLfoDepth: GainNode;
  sprayGain: GainNode;
  squealOsc: OscillatorNode;
  squealGain: GainNode;
  roofRainGain: GainNode;
  cabinGain: GainNode;
  reverbWet: GainNode | null;
  // Round 98: engine putter LFO + traffic pass-by layer.
  enginePutterLfo: OscillatorNode;
  enginePutterDepth: GainNode;
  passByOsc: OscillatorNode;
  passByFilter: BiquadFilterNode;
  passByGain: GainNode;
  passByNoiseGain: GainNode;
  passByPanner: StereoPannerNode | null;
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
      // R98: stereo decorrelated 4 s noise (was mono 2 s -- every
      // layer phase-locked to one short loop, audibly repeating and
      // collapsing to centre). Same white spectrum and levels.
      const len = Math.max(1, Math.floor(ctx.sampleRate * 4));
      const noise = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = noise.getChannelData(ch);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }

      const master = ctx.createGain();
      master.gain.value = volumeToGain(this.volumeValue) * 0.9;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = muffleHz(false);
      muffle.connect(master);
      // R98 master limiter (guarded like the convolver): transparent
      // below threshold, catches the >1.0 worst-case layer sum.
      if (typeof ctx.createDynamicsCompressor === 'function') {
        try {
          const lim = ctx.createDynamicsCompressor();
          const lp = limiterParams();
          lim.threshold.value = lp.thresholdDb; lim.knee.value = lp.kneeDb;
          lim.ratio.value = lp.ratio; lim.attack.value = lp.attackS;
          lim.release.value = lp.releaseS;
          master.connect(lim); lim.connect(ctx.destination);
        } catch { master.connect(ctx.destination); }
      } else master.connect(ctx.destination);
      // Round 81 indoor/outdoor reverb: generated decaying-noise
      // impulse (built once, 1.4 s stereo) on a parallel send;
      // only the wet gain moves with interior state. Guarded so
      // contexts without a convolver simply run dry.
      let reverbWet: GainNode | null = null;
      if (typeof ctx.createConvolver === 'function') {
        try {
          const conv = ctx.createConvolver();
          const irLen = Math.max(1, Math.floor(ctx.sampleRate * reverbParams(true).decayS));
          const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            let lp = 0;
            for (let i = 0; i < irLen; i++) {
              const decay = Math.pow(1 - i / irLen, 2.6);
              lp += 0.22 * ((Math.random() * 2 - 1) - lp); // damped tail
              d[i] = lp * decay;
            }
          }
          conv.buffer = ir;
          const damp = ctx.createBiquadFilter();
          damp.type = 'lowpass'; damp.frequency.value = reverbParams(false).dampingHz;
          reverbWet = ctx.createGain();
          reverbWet.gain.value = reverbParams(false).wet;
          muffle.connect(conv); conv.connect(damp); damp.connect(reverbWet);
          reverbWet.connect(master);
        } catch { reverbWet = null; }
      }

      const sources: AudioBufferSourceNode[] = [];
      const noiseLayer = (type: BiquadFilterType, freq: number, q = 0.6) => {
        const src = ctx.createBufferSource();
        src.buffer = noise; src.loop = true;
        src.playbackRate.value = 0.9 + Math.random() * 0.2; // decorrelate layers
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(f); f.connect(g); g.connect(muffle);
        src.start(0, Math.random() * 3); sources.push(src); // R98 decorrelate loop phase
        return { gain: g, filter: f };
      };
      const tyreLayer = noiseLayer('bandpass', 900, 0.4);
      const rainLayer = noiseLayer('highpass', 1800, 0.3);
      const windLayer = noiseLayer('lowpass', 500, 0.4);
      const rotorLayer = noiseLayer('bandpass', 220, 1.2);
      const tyreGain = tyreLayer.gain, rainGain = rainLayer.gain;
      const windGain = windLayer.gain, rotorGain = rotorLayer.gain;
      // Rotor chop: amplitude modulation whose rate follows spool
      // and whose depth scales with the layer gain (R96 — a fixed
      // 0.5 depth chopped audibly with no helicopter present).
      const rotorLfo = ctx.createOscillator(); rotorLfo.type = 'square'; rotorLfo.frequency.value = rotorChopHz(0);
      const rotorLfoDepth = ctx.createGain(); rotorLfoDepth.gain.value = 0;
      rotorLfo.connect(rotorLfoDepth); rotorLfoDepth.connect(rotorGain.gain); rotorLfo.start();

      // Round 77 aircraft layer: oscillator (prop pulse / jet
      // whine) + band-passed noise (prop wash / jet rush).
      const aircraftNoiseGain = noiseLayer('bandpass', 700, 0.7).gain;
      const aircraftOsc = ctx.createOscillator();
      aircraftOsc.type = 'sawtooth';
      aircraftOsc.frequency.value = aircraftHz(0, false);
      const aircraftFilter = ctx.createBiquadFilter();
      aircraftFilter.type = 'lowpass'; aircraftFilter.frequency.value = 1600;
      const aircraftGain = ctx.createGain(); aircraftGain.gain.value = 0;
      aircraftOsc.connect(aircraftFilter); aircraftFilter.connect(aircraftGain);
      aircraftGain.connect(muffle);
      aircraftOsc.start();

      // Round 81 layers: wet spray (bright hiss), roof-rain patter
      // (dull drumming), cabin rumble (low wash), tyre squeal osc.
      const sprayGain = noiseLayer('bandpass', 2600, 0.5).gain;
      const roofRainGain = noiseLayer('lowpass', 850, 0.4).gain;
      const cabinGain = noiseLayer('lowpass', 240, 0.5).gain;
      const squealOsc = ctx.createOscillator();
      squealOsc.type = 'sine'; squealOsc.frequency.value = 1050;
      const squealGain = ctx.createGain(); squealGain.gain.value = 0;
      squealOsc.connect(squealGain); squealGain.connect(muffle);
      squealOsc.start();

      const engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = engineHz(0);
      const engineFilter = ctx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 900;
      const engineGain = ctx.createGain(); engineGain.gain.value = 0;
      engineOsc.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(muffle);
      engineOsc.start();
      // R96: sub-octave triangle under the saw fundamental — a
      // lone sawtooth reads as a synth buzz, the sub gives the
      // exhaust body. Gain rides at a fraction of the engine
      // layer (apply), so levels stay conservative.
      const engineSubOsc = ctx.createOscillator(); engineSubOsc.type = 'triangle';
      engineSubOsc.frequency.value = engineHz(0) / 2;
      const engineSubGain = ctx.createGain(); engineSubGain.gain.value = 0;
      engineSubOsc.connect(engineSubGain); engineSubGain.connect(muffle);
      engineSubOsc.start();

      // R98 engine idle putter: sine AM on the engine gain, depth
      // scaled to the layer (apply), rate at the firing frequency.
      const enginePutterLfo = ctx.createOscillator(); enginePutterLfo.type = 'sine';
      enginePutterLfo.frequency.value = enginePutterHz(engineHz(0));
      const enginePutterDepth = ctx.createGain(); enginePutterDepth.gain.value = 0;
      enginePutterLfo.connect(enginePutterDepth);
      enginePutterDepth.connect(engineGain.gain); enginePutterLfo.start();

      // R98 traffic pass-by: saw fundamental + band-passed tyre/
      // exhaust noise through one air-absorption lowpass and a
      // stereo panner; gain/pan/filter/Doppler track the nearest
      // moving vehicle in apply(). Silent with no feed.
      const passByOsc = ctx.createOscillator(); passByOsc.type = 'sawtooth';
      passByOsc.frequency.value = 58;
      const passByFilter = ctx.createBiquadFilter();
      passByFilter.type = 'lowpass'; passByFilter.frequency.value = 14000;
      const passByGainNode = ctx.createGain(); passByGainNode.gain.value = 0;
      const passByNoiseGain = noiseLayer('bandpass', 750, 0.5).gain;
      // Re-route the pass-by noise through the absorption filter:
      // noiseLayer already wired gain->muffle; add filter path by
      // connecting osc->filter->gain->(panner)->muffle and feeding
      // noise gain into the filter as well (its direct muffle feed
      // is the unfiltered remainder at the same small level).
      passByOsc.connect(passByFilter); passByFilter.connect(passByGainNode);
      passByNoiseGain.disconnect(); passByNoiseGain.connect(passByFilter);
      let passByPanner: StereoPannerNode | null = null;
      if (typeof ctx.createStereoPanner === 'function') {
        passByPanner = ctx.createStereoPanner();
        passByGainNode.connect(passByPanner); passByPanner.connect(muffle);
      } else passByGainNode.connect(muffle);
      passByOsc.start();

      this.nodes = { master, muffle, engineOsc, engineGain, tyreGain, rainGain, windGain, rotorGain, rotorLfo, aircraftOsc, aircraftGain, aircraftNoiseGain, tyreFilter: tyreLayer.filter, rainFilter: rainLayer.filter, windFilter: windLayer.filter, engineFilter, engineSubOsc, engineSubGain, rotorLfoDepth, sprayGain, squealOsc, squealGain, roofRainGain, cabinGain, reverbWet, enginePutterLfo, enginePutterDepth, passByOsc, passByFilter, passByGain: passByGainNode, passByNoiseGain, passByPanner, sources, noise };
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
    try { n.engineSubOsc.stop(); } catch { /* done */ }
    try { n.aircraftOsc.stop(); } catch { /* done */ }
    try { n.squealOsc.stop(); } catch { /* done */ }
    try { n.rotorLfo.stop(); } catch { /* done */ }
    try { n.enginePutterLfo.stop(); } catch { /* done */ }
    try { n.passByOsc.stop(); } catch { /* done */ }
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
    const engHz = this.state.engineHz && this.state.engineHz > 0
      ? this.state.engineHz : engineHz(Math.max(0, this.state.engineRpm));
    this.nodes.engineOsc.frequency.setTargetAtTime(engHz, t, 0.08);
    // R96 tone tracking (levels unchanged): filter opens with
    // rpm/load, sub-octave rides under the fundamental.
    this.nodes.engineFilter.frequency.setTargetAtTime(
      engineFilterHz(Math.max(0, this.state.engineRpm), this.state.engineLoad), t, 0.12);
    this.nodes.engineSubOsc.frequency.setTargetAtTime(engHz / 2, t, 0.08);
    this.nodes.engineSubGain.gain.setTargetAtTime(g.engine * 0.4, t, tc);
    // R98 idle putter AM (depth rides the layer gain).
    this.nodes.enginePutterLfo.frequency.setTargetAtTime(enginePutterHz(engHz), t, 0.1);
    this.nodes.enginePutterDepth.gain.setTargetAtTime(
      enginePutterDepth(g.engine, Math.max(0, this.state.engineRpm)), t, tc);
    // R98 traffic pass-by tracking (silent without a feed).
    const pb = this.state.passBy;
    const pbGain = pb ? passByGain(pb.distance, pb.speedMs) : 0;
    const pbHz = pb ? passByHz(pb.kind, pb.speedMs) : 0;
    this.nodes.passByGain.gain.setTargetAtTime(pbHz > 0 ? pbGain : 0, t, 0.18);
    this.nodes.passByNoiseGain.gain.setTargetAtTime(pbHz > 0 ? 0.7 : 0, t, 0.18); // ratio into shared pass-by gain
    if (pb && pbHz > 0) {
      this.nodes.passByOsc.frequency.setTargetAtTime(pbHz, t, 0.18);
      this.nodes.passByOsc.detune.setTargetAtTime(1200 * Math.log2(dopplerRate(pb.radialMs)), t, 0.18);
      this.nodes.passByFilter.frequency.setTargetAtTime(airAbsorptionHz(pb.distance), t, 0.18);
      if (this.nodes.passByPanner) {
        this.nodes.passByPanner.pan.setTargetAtTime(sanitizePan(pb.pan), t, 0.18);
      }
    }
    this.nodes.tyreGain.gain.setTargetAtTime(g.tyre, t, tc);
    this.nodes.tyreFilter.frequency.setTargetAtTime(tyreFilterHz(this.state.speed, this.state.wet), t, tc);
    this.nodes.rainGain.gain.setTargetAtTime(g.rain, t, 1.2);
    this.nodes.rainFilter.frequency.setTargetAtTime(rainFilterHz(this.state.rain, this.state.storm ?? 0), t, 1.2);
    this.nodes.windGain.gain.setTargetAtTime(g.wind, t, 1.2);
    this.nodes.windFilter.frequency.setTargetAtTime(windFilterHz(this.state.wind, this.state.gust ?? 1), t, 1.2);
    // Base gain carries part; the LFO adds the chop on top, with
    // depth scaled to the layer (R96) and rate following spool.
    this.nodes.rotorGain.gain.setTargetAtTime(g.rotor * 0.6, t, tc);
    this.nodes.rotorLfoDepth.gain.setTargetAtTime(rotorChopDepth(g.rotor) * (1 + clamp01(this.state.rotorLoad ?? 0) * 0.6), t, tc);
    // R102 rotor load: loaded rotor chops slower/deeper (pitch droop).
    const rotorLoad = clamp01(this.state.rotorLoad ?? 0);
    this.nodes.rotorLfo.frequency.setTargetAtTime(
      rotorChopHz(this.state.rotor) * (1 - rotorLoad * 0.08), t, 0.3);
    const aircraftGain = aircraftAudioGain(this.state.aircraft ?? 0);
    this.nodes.aircraftGain.gain.setTargetAtTime(aircraftGain * 0.65, t, tc);
    this.nodes.aircraftNoiseGain.gain.setTargetAtTime(aircraftGain * 0.5, t, tc);
    this.nodes.aircraftOsc.frequency.setTargetAtTime(
      aircraftHz(this.state.aircraft ?? 0, !!this.state.aircraftJet), t, 0.12);
    this.nodes.muffle.frequency.setTargetAtTime(
      cabinMuffleHz(!!this.state.cabin, this.state.interior), t, 0.15);
    // Round 81 dynamic layers + reverb wet by interior state.
    const dyn = dynamicGains(this.state);
    this.nodes.sprayGain.gain.setTargetAtTime(dyn.spray, t, tc);
    this.nodes.squealGain.gain.setTargetAtTime(dyn.squeal, t, 0.06);
    this.nodes.squealOsc.frequency.setTargetAtTime(
      900 + clamp01(Math.abs(this.state.speed) / 28) * 500, t, 0.1);
    this.nodes.roofRainGain.gain.setTargetAtTime(dyn.roofRain, t, 0.8);
    this.nodes.cabinGain.gain.setTargetAtTime(dyn.cabin, t, tc);
    if (this.nodes.reverbWet) {
      this.nodes.reverbWet.gain.setTargetAtTime(
        reverbParams(this.state.interior, !!this.state.cabin).wet, t, 0.4);
    }
  }

  /** Round 81 thunder: lowpassed noise rumble scheduled
   *  `delayS` after the flash (distance / speed of sound, from
   *  weather.ts), with a short bright crack first when the strike
   *  is near. Conservative peak, master/effects volume on top,
   *  no-op until start() like every other sound here. */
  thunder(distanceM: number, delayS: number, pan = 0): void {
    if (!this.ctx || !this.nodes || this.oneShots >= 8) return;
    const d = Number.isFinite(distanceM) ? Math.max(0, distanceM) : 3000;
    const delay = Number.isFinite(delayS) ? Math.min(30, Math.max(0, delayS)) : 0;
    const loud = Math.min(1, Math.max(0, 1.15 - d / 8000));
    if (loud <= 0.02) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime + delay;
      const out = ctx.createGain(); out.gain.value = 0;
      const bus = ctx.createGain(); bus.gain.value = 1;
      out.connect(bus);
      let dest: AudioNode = bus;
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = sanitizePan(pan);
        bus.connect(p); dest = p;
      }
      dest.connect(this.nodes.muffle);
      this.oneShots++;
      const dur = 1.6 + loud * 2.2;
      const src = ctx.createBufferSource();
      src.buffer = this.nodes.noise; src.loop = true;
      src.playbackRate.value = 0.32; // slowed noise = deep rumble
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(d < 900 ? 900 : 320, t);
      f.frequency.exponentialRampToValueAtTime(70, t + dur);
      const peak = 0.16 * loud;
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(peak, t + (d < 900 ? 0.03 : 0.35));
      out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(out);
      src.start(t, Math.random()); src.stop(t + dur + 0.1);
      src.onended = () => {
        this.oneShots = Math.max(0, this.oneShots - 1);
        try { out.disconnect(); bus.disconnect(); } catch { /* done */ }
      };
      // Near strike: a brief crack ahead of the rumble.
      if (d < 1400) {
        const crack = ctx.createBufferSource();
        crack.buffer = this.nodes.noise;
        const cf = ctx.createBiquadFilter();
        cf.type = 'highpass'; cf.frequency.value = 1600;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0, t);
        cg.gain.linearRampToValueAtTime(0.07 * loud, t + 0.012);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        crack.connect(cf); cf.connect(cg); cg.connect(bus);
        crack.start(t, Math.random()); crack.stop(t + 0.3);
      }
    } catch { this.oneShots = Math.max(0, this.oneShots - 1); }
  }

  /** Pooled one-shot: horn / door / footstep / collision / bird /
   *  dog / Stage-7 greet + errand cues. No-op until start() —
   *  nothing sounds without the user's sound toggle/gesture. */
  oneShot(kind: OneShotKind, distance = 0, pan = 0, opts?: { radialMs?: number; delayS?: number }): void {
    if (!this.ctx || !this.nodes || this.oneShots >= 8) return;
    const gain = spatialGain(distance) * ONE_SHOT_PEAK[kind] * cueConcurrencyGain(this.oneShots); // R111
    if (gain <= 0.001) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime + Math.min(2.5, Math.max(0, opts?.delayS ?? 0));
      const out = ctx.createGain(); out.gain.value = 0;
      // R98 air absorption: far cues lose top end, near cues are
      // transparent (14 kHz), so existing levels/timbre hold.
      const absorb = ctx.createBiquadFilter();
      absorb.type = 'lowpass'; absorb.frequency.value = airAbsorptionHz(distance);
      out.connect(absorb);
      let dest: AudioNode = absorb;
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner(); p.pan.value = sanitizePan(pan);
        absorb.connect(p); dest = p;
      }
      dest.connect(this.nodes.muffle);
      // R98 Doppler detune for moving sources (0 = no shift).
      const detuneCents = 1200 * Math.log2(dopplerRate(opts?.radialMs ?? 0));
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
          osc.detune.value = detuneCents;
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
        osc.detune.value = detuneCents;
        const base = kind === 'horn' ? 370 : kind === 'bird' ? 2400 + Math.random() * 900 : 480;
        osc.frequency.setValueAtTime(base, t);
        if (kind === 'bird') osc.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.09);
        if (kind === 'dog') osc.frequency.exponentialRampToValueAtTime(300, t + 0.14);
        const dur = kind === 'horn' ? 0.45 : 0.18;
        // R98: dual-tone voices sum to 1.55x -- normalise so the
        // horn peak is its documented ONE_SHOT_PEAK, not above it.
        env(kind === 'horn' ? 1 / 1.55 : 1, dur);
        osc.connect(out); osc.start(t); osc.stop(t + dur + 0.05);
        osc.onended = done;
        if (kind === 'horn') {
          // R96: real horns are dual-tone (~370 + ~440 Hz); a lone
          // square reads as a synth beep. Second voice at lower
          // level through the same envelope, peak unchanged.
          const osc2 = ctx.createOscillator();
          osc2.type = 'square'; osc2.detune.value = detuneCents; osc2.frequency.setValueAtTime(440, t);
          const g2 = ctx.createGain(); g2.gain.value = 0.55;
          osc2.connect(g2); g2.connect(out);
          osc2.start(t); osc2.stop(t + dur + 0.05);
        }
      } else {
        const src = ctx.createBufferSource(); src.buffer = this.nodes.noise;
        const f = ctx.createBiquadFilter();
        f.type = kind === 'collision' || kind === 'explosion' ? 'lowpass' : 'bandpass';
        f.frequency.value = kind === 'explosion' ? 85 : kind === 'collision' ? 160 : kind === 'door' ? 500 : kind === 'splash' ? 850 : kind === 'step-puddle' ? 950 : kind === 'step-wood' ? 900 : kind === 'step-dirt' ? 700 : kind === 'air-brake' ? 3200 : 1400;
        let dur = kind === 'explosion' ? 1.7 : kind === 'collision' ? 0.35 : kind === 'splash' ? 0.28 : kind === 'step-puddle' ? 0.16 : kind === 'step-wood' ? 0.11 : kind === 'door' ? 0.16 : kind === 'air-brake' ? 0.45 : 0.09;
        if (kind.startsWith('step-')) {
          // R96: no two footsteps identical (filter/duration jitter).
          const sv = stepVariation(Math.random());
          f.frequency.value *= sv.freqMul;
          dur *= sv.durMul;
        }
        env(1, dur);
        src.playbackRate.value = dopplerRate(opts?.radialMs ?? 0);
        src.connect(f); f.connect(out);
        src.start(t, Math.random()); src.stop(t + dur + 0.05);
        src.onended = done;
      }
    } catch { this.oneShots = Math.max(0, this.oneShots - 1); }
  }
}
