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
 *
 * ROUND 81 (Master Directive §11): thunderstorm state — heavy rain,
 * gusting wind, photosensitivity-safe lightning (single capped
 * pulse, enforced minimum interval, never a strobe), thunder events
 * delayed by strike distance for the synth audio, lamp power dip
 * after a near strike, NPC shelter pace, extra traffic caution,
 * stronger swim current and aircraft/helicopter turbulence. Wind
 * direction veers slowly and a deterministic gust model drives
 * cloud drift, tree/grass sway amplitude and dust. No snow: this
 * is the Terai.
 */

export type WeatherState = 'clear' | 'cloudy' | 'rain' | 'heavy' | 'fog' | 'wind' | 'storm';
export const WEATHER_STATES: WeatherState[] = ['clear', 'cloudy', 'rain', 'heavy', 'storm', 'fog', 'wind'];
export const WEATHER_LABEL: Record<WeatherState, string> = {
  clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', heavy: 'Heavy rain',
  storm: 'Thunderstorm', fog: 'Fog', wind: 'Windy',
};

export interface WeatherTargets { cloud: number; rain: number; fog: number; wind: number }
export const WEATHER_TARGETS: Record<WeatherState, WeatherTargets> = {
  clear:  { cloud: 0.08, rain: 0,    fog: 0,    wind: 0.15 },
  cloudy: { cloud: 0.75, rain: 0,    fog: 0.08, wind: 0.3 },
  rain:   { cloud: 0.9,  rain: 0.55, fog: 0.18, wind: 0.45 },
  heavy:  { cloud: 1,    rain: 1,    fog: 0.3,  wind: 0.8 },
  storm:  { cloud: 1,    rain: 1,    fog: 0.35, wind: 1 },
  fog:    { cloud: 0.55, rain: 0,    fog: 1,    wind: 0.08 },
  wind:   { cloud: 0.35, rain: 0,    fog: 0,    wind: 1 },
};

/** Plausible transitions for the auto cycle (weather evolves, never
 *  teleports). Duplicates weight the draw: a thunderstorm is a rare
 *  escalation of heavy rain (~1 in 10 heavy exits) and always decays
 *  back through heavy/rain — it never appears from a clear sky. */
const NEXT: Record<WeatherState, WeatherState[]> = {
  clear: ['clear', 'cloudy', 'wind'],
  cloudy: ['clear', 'cloudy', 'rain', 'fog', 'wind'],
  rain: ['cloudy', 'rain', 'heavy'],
  heavy: ['rain', 'cloudy', 'rain', 'storm', 'rain', 'cloudy', 'rain', 'heavy', 'rain', 'cloudy'],
  storm: ['heavy', 'rain', 'heavy', 'rain', 'cloudy'],
  fog: ['cloudy', 'clear', 'fog'],
  wind: ['clear', 'cloudy', 'rain'],
};

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Photosensitivity caps (Round 81): one smooth pulse per strike,
 *  peak added sky/ambient brightness never above FLASH_PEAK_CAP,
 *  and strikes never closer than MIN_STRIKE_INTERVAL_S apart
 *  (~0.29 flashes/s worst case, far below the 3/s strobe limit). */
export const FLASH_PEAK_CAP = 0.35;
export const MIN_STRIKE_INTERVAL_S = 3.5;
export const SPEED_OF_SOUND_MS = 343;

/** Seconds between the flash and its thunder for a strike distance. */
export function thunderDelayS(distanceM: number): number {
  if (!Number.isFinite(distanceM) || distanceM <= 0) return 0;
  return distanceM / SPEED_OF_SOUND_MS;
}

/** Thunder loudness 0..1 by distance: near strikes crack, far ones
 *  rumble quietly; beyond ~9 km inaudible under rain. */
export function thunderGain(distanceM: number): number {
  if (!Number.isFinite(distanceM)) return 0;
  const d = Math.max(0, distanceM);
  return clamp01(1.15 - d / 8000) * (d < 9000 ? 1 : 0);
}

/** Deterministic gust factor 0..1.6 around the mean wind: layered
 *  sines (no RNG stream), stronger swing the windier it is, calm
 *  air stays near 1 so clear-day behaviour is unchanged. */
export function gustFactorAt(timeS: number, wind01: number): number {
  const w = clamp01(wind01);
  const t = Number.isFinite(timeS) ? timeS : 0;
  const swing = 0.45 * w
    * (0.6 * Math.sin(t * 0.23) + 0.4 * Math.sin(t * 0.71 + 1.7));
  return Math.min(1.6, Math.max(0.35, 1 + swing));
}

/** Cloud-layer drift velocity (m/s) from wind channel + direction:
 *  a few m/s in a breeze, fast scudding under a storm. */
export function cloudDrift(wind01: number, directionRad: number): { x: number; z: number } {
  const speed = 1.5 + clamp01(wind01) * 13;
  const dir = Number.isFinite(directionRad) ? directionRad : 0;
  return { x: Math.sin(dir) * speed, z: Math.cos(dir) * speed };
}

/** Lamp brightness factor during a storm power dip: 1 normally,
 *  dipping to ~0.55 for a beat after a near strike, never a strobe
 *  (single smooth dip driven by the decaying dip timer). */
export function lampFlickerFactor(powerDip01: number): number {
  return 1 - clamp01(powerDip01) * 0.45;
}

export interface LightningEvent {
  /** Strike distance from the listener, metres. */
  distanceM: number;
  /** Bearing of the strike relative to north, radians (for pan). */
  bearingRad: number;
  /** Flash peak actually applied (≤ FLASH_PEAK_CAP). */
  flashPeak: number;
  /** Thunder delay after the flash, seconds (distance / 343). */
  thunderDelayS: number;
  /** Thunder loudness 0..1 for the synth. */
  thunderGain: number;
}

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
  /** Round 81: elapsed weather time (s), gust factor, lightning
   *  flash level 0..FLASH_PEAK_CAP, lamp power-dip 0..1, and the
   *  slowly veering wind direction (radians, blowing toward). */
  time = 0;
  gust = 1;
  flash = 0;
  powerDip = 0;
  windDirection = 0.9;
  private untilChange = 240;
  private untilStrike = 6;
  private sinceStrike = Infinity;
  private readonly rand: () => number;

  constructor(rand: () => number = Math.random) {
    // R88 QA: a rand returning NaN/>1 poisoned timers and made
    // lightning flashPeak NaN; clamp every draw to 0..1.
    this.rand = () => { const v = rand(); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; };
  }

  set(state: WeatherState, auto = false): void {
    // Stage 8: an unknown state (tampered storage/UI cast) crashed
    // update() on WEATHER_TARGETS[state].cloud; fall back to clear.
    this.state = WEATHER_STATES.includes(state) ? state : 'clear';
    this.auto = auto;
    this.untilChange = 180 + this.rand() * 300;
    if (this.state === 'storm') this.untilStrike = Math.min(this.untilStrike, 2.5 + this.rand() * 4);
  }

  /** Advance dt seconds; channels ease with ~20 s time constant.
   *  Returns any lightning strikes that fired this step (usually
   *  empty) so CityScene can flash the sky and schedule thunder. */
  update(dt: number): LightningEvent[] {
    if (!Number.isFinite(dt) || dt <= 0) return [];
    const step = Math.min(dt, 5);
    this.time += step;
    if (this.auto) {
      this.untilChange -= step;
      if (this.untilChange <= 0) {
        const options = NEXT[this.state];
        this.state = options[Math.floor(this.rand() * options.length)] ?? 'clear';
        this.untilChange = 180 + this.rand() * 300;
        if (this.state === 'storm') this.untilStrike = 2.5 + this.rand() * 4;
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
    // Round 81: gusts + slow wind veer (deterministic, no RNG).
    this.gust = gustFactorAt(this.time, this.wind);
    this.windDirection += Math.sin(this.time * 0.013) * 0.02 * step;
    // Lightning: single capped pulse decaying smoothly; the next
    // strike is scheduled 4–14 s out and hard-gated by the minimum
    // interval whatever the draw says (photosensitivity).
    this.flash *= Math.exp(-step / 0.16);
    if (this.flash < 0.001) this.flash = 0;
    this.powerDip = Math.max(0, this.powerDip - step / 0.9);
    this.sinceStrike += step;
    const events: LightningEvent[] = [];
    if (this.state === 'storm' && this.rain > 0.45) {
      this.untilStrike -= step;
      if (this.untilStrike <= 0 && this.sinceStrike >= MIN_STRIKE_INTERVAL_S) {
        const distanceM = 350 + this.rand() * 5650;
        const nearness = clamp01(1 - distanceM / 6000);
        const flashPeak = Math.min(FLASH_PEAK_CAP, 0.12 + nearness * 0.23);
        this.flash = flashPeak;
        // Near strikes dip the lamp supply for a beat.
        if (distanceM < 1600) this.powerDip = Math.min(1, 0.4 + nearness * 0.6);
        this.sinceStrike = 0;
        this.untilStrike = 4 + this.rand() * 10;
        events.push({
          distanceM,
          bearingRad: this.rand() * Math.PI * 2,
          flashPeak,
          thunderDelayS: thunderDelayS(distanceM),
          thunderGain: thunderGain(distanceM),
        });
      } else if (this.untilStrike <= 0) {
        this.untilStrike = MIN_STRIKE_INTERVAL_S - this.sinceStrike;
      }
    }
    return events;
  }

  /** Fog distance multiplier (1 = clear-day distances). */
  fogScale(): number { return Math.max(0.08, 1 - this.fog * 0.82 - this.rain * 0.25); }
  /** Street/vehicle lamps come on earlier under dark weather. */
  lampBoost(): number { return clamp01(this.cloud * 0.45 + this.fog * 0.5 + this.rain * 0.35); }
  /** NPC pace in rain (hurry for shelter); umbrellas above 0.3 rain.
   *  Round 81: a storm adds a further shelter hurry on top. */
  npcPace(): number { return 1 + this.rain * 0.35 + this.stormFactor() * 0.2; }
  umbrellas(): boolean { return this.rain > 0.3; }
  /** Storm intensity 0..1 (ramps with the eased channels, so the
   *  effects below fade in/out with the weather, never snap). */
  stormFactor(): number {
    return this.state === 'storm' ? clamp01((this.rain - 0.45) / 0.55) : 0;
  }
  /** True when NPCs should seek shelter / hurry (storm rain). */
  seekShelter(): boolean { return this.stormFactor() > 0.35; }
  /** Traffic speed multiplier: rain caution, storm caution on top. */
  trafficCaution(): number {
    return 1 - this.rain * 0.18 - this.stormFactor() * 0.14;
  }
  /** Swim/wade current multiplier: storm runoff strengthens flow. */
  swimCurrentFactor(): number { return 1 + this.stormFactor() * 0.9 + this.rain * 0.15; }
  /** Aircraft/helicopter turbulence 0..1 from wind, rain and storm. */
  turbulenceFactor(): number {
    return clamp01(this.wind * 0.55 + this.rain * 0.25 + this.stormFactor() * 0.45);
  }
  /** Helicopter wind vector (m/s): base breeze scaled by weather,
   *  gusting and veering with the Round 81 wind model. The clear-
   *  day magnitude matches the pre-R81 breeze. */
  heliWind(): { x: number; z: number } {
    const s = (0.4 + this.wind * 2.6) * this.gust;
    // Direction rotates around the original (2.2, 0.8) breeze axis.
    const base = Math.atan2(2.2, 0.8);
    const dir = base + (this.windDirection - 0.9) * 0.6;
    const mag = Math.hypot(2.2, 0.8) * s;
    return { x: Math.sin(dir) * mag, z: Math.cos(dir) * mag };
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
