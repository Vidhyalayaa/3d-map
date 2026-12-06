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
 */

export interface AmbientGains {
  wind: number;
  water: number;
  town: number;
  nature: number;
}

export interface AmbientEnvironment {
  /** 0 far from water … 1 at the water's edge. */
  waterProximity: number;
  /** 0 night … 1 day. */
  dayFactor: number;
  /** REALISM ROUND 9: 0 at street level … 1 high above the town. */
  altitude?: number;
  /** REALISM ROUND 10: 0 still … 1 fast camera travel (fly/race). */
  speed?: number;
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

export interface AmbientAudioOptions {
  /** Injectable for tests; default builds a real AudioContext when available. */
  createContext?: () => AudioContext | null;
  volume?: number;
  muted?: boolean;
}

interface LayerNodes {
  source: AudioBufferSourceNode;
  filters: BiquadFilterNode[];
  gains: Record<keyof AmbientGains, GainNode>;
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

      // One looped white-noise buffer feeds every layer.
      const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      const layer = (type: BiquadFilterType, freq: number, q: number): { filter: BiquadFilterNode; gain: GainNode } => {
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

      this.nodes = {
        source,
        filters: [wind.filter, water.filter, town.filter, nature.filter],
        gains: { wind: wind.gain, water: water.gain, town: town.gain, nature: nature.gain },
        master,
        lfos,
        lfoGains,
      };
      source.start();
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
    try {
      nodes.source.stop();
    } catch {
      /* already stopped */
    }
    for (const osc of nodes.lfos) {
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
    }
    const all: AudioNode[] = [nodes.source, ...nodes.filters, ...Object.values(nodes.gains), nodes.master, ...nodes.lfos, ...nodes.lfoGains];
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
    this.env = { waterProximity: clamp01(env.waterProximity), dayFactor: clamp01(env.dayFactor), altitude: clamp01(env.altitude ?? 0), speed: clamp01(env.speed ?? 0) };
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
    this.nodes.gains.town.gain.setTargetAtTime(g.town, t, 1.5);
    this.nodes.gains.nature.gain.setTargetAtTime(g.nature, t, 1.5);
  }
}
