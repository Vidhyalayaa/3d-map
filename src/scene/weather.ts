/**
 * OVERHAUL PHASE 8 (§20 weather/time) — dynamic weather state machine.
 *
 * Experience dressing, parametric and flagged: states cycle or are
 * user-chosen; every channel (cloud, rain, fog, wind) eases smoothly
 * toward its target so nothing snaps. Wetness accumulates while it
 * rains and dries afterwards, driving wet-road sheen/puddles (the
 * rainy-street reference), reduced driving grip, faster NPC pace and
 * stronger helicopter wind. Pure and unit-tested; CityScene renders
 * it (rain points pooled camera-local, fog, cloud lighting, lamps).
 */

export type WeatherState = 'clear' | 'cloudy' | 'rain' | 'heavy' | 'fog' | 'wind';
export const WEATHER_STATES: WeatherState[] = ['clear', 'cloudy', 'rain', 'heavy', 'fog', 'wind'];
export const WEATHER_LABEL: Record<WeatherState, string> = {
  clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', heavy: 'Heavy rain', fog: 'Fog', wind: 'Windy',
};

export interface WeatherTargets { cloud: number; rain: number; fog: number; wind: number }
export const WEATHER_TARGETS: Record<WeatherState, WeatherTargets> = {
  clear:  { cloud: 0.08, rain: 0,    fog: 0,    wind: 0.15 },
  cloudy: { cloud: 0.75, rain: 0,    fog: 0.08, wind: 0.3 },
  rain:   { cloud: 0.9,  rain: 0.55, fog: 0.18, wind: 0.45 },
  heavy:  { cloud: 1,    rain: 1,    fog: 0.3,  wind: 0.8 },
  fog:    { cloud: 0.55, rain: 0,    fog: 1,    wind: 0.08 },
  wind:   { cloud: 0.35, rain: 0,    fog: 0,    wind: 1 },
};

/** Plausible transitions for the auto cycle (weather evolves, never teleports). */
const NEXT: Record<WeatherState, WeatherState[]> = {
  clear: ['clear', 'cloudy', 'wind'],
  cloudy: ['clear', 'cloudy', 'rain', 'fog', 'wind'],
  rain: ['cloudy', 'rain', 'heavy'],
  heavy: ['rain', 'cloudy'],
  fog: ['cloudy', 'clear', 'fog'],
  wind: ['clear', 'cloudy', 'rain'],
};

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export class WeatherSystem {
  state: WeatherState = 'clear';
  /** Smoothed channels, 0..1. */
  cloud = WEATHER_TARGETS.clear.cloud;
  rain = 0;
  fog = 0;
  wind = WEATHER_TARGETS.clear.wind;
  /** Ground wetness 0..1: builds in rain, dries slowly after. */
  wet = 0;
  auto = false;
  private untilChange = 240;
  private readonly rand: () => number;

  constructor(rand: () => number = Math.random) { this.rand = rand; }

  set(state: WeatherState, auto = false): void {
    // Stage 8: an unknown state (tampered storage/UI cast) crashed
    // update() on WEATHER_TARGETS[state].cloud; fall back to clear.
    this.state = WEATHER_STATES.includes(state) ? state : 'clear';
    this.auto = auto;
    this.untilChange = 180 + this.rand() * 300;
  }

  /** Advance dt seconds; channels ease with ~20 s time constant. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 5);
    if (this.auto) {
      this.untilChange -= step;
      if (this.untilChange <= 0) {
        const options = NEXT[this.state];
        this.state = options[Math.floor(this.rand() * options.length)] ?? 'clear';
        this.untilChange = 180 + this.rand() * 300;
      }
    }
    const t = WEATHER_TARGETS[this.state];
    const k = 1 - Math.exp(-step / 18);
    this.cloud += (t.cloud - this.cloud) * k;
    this.rain += (t.rain - this.rain) * k;
    this.fog += (t.fog - this.fog) * k;
    this.wind += (t.wind - this.wind) * k;
    // Wet ground: rain soaks at ~90 s to full, drying takes ~6 min.
    this.wet = clamp01(this.wet + (this.rain > 0.05 ? this.rain * step / 90 : -step / 360));
  }

  /** Fog distance multiplier (1 = clear-day distances). */
  fogScale(): number { return Math.max(0.08, 1 - this.fog * 0.82 - this.rain * 0.25); }
  /** Street/vehicle lamps come on earlier under dark weather. */
  lampBoost(): number { return clamp01(this.cloud * 0.45 + this.fog * 0.5 + this.rain * 0.35); }
  /** NPC pace in rain (hurry for shelter); umbrellas above 0.3 rain. */
  npcPace(): number { return 1 + this.rain * 0.35; }
  umbrellas(): boolean { return this.rain > 0.3; }
  /** Helicopter wind vector (m/s): base breeze scaled by weather. */
  heliWind(): { x: number; z: number } {
    const s = 0.4 + this.wind * 2.6;
    return { x: 2.2 * s, z: 0.8 * s };
  }
}

/** Wet-road grip multiplier: full dry, ~0.72 soaked (longer braking, more slide). */
export function wetGripFactor(wet: number): number {
  return 1 - clamp01(wet) * 0.28;
}
/** Braking-distance multiplier on wet ground (inverse of grip). */
export function wetBrakingFactor(wet: number): number {
  return 1 / wetGripFactor(wet);
}
