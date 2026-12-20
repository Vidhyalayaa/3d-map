import type { HabitatClass } from '../data/habitat';
import { teraiSeasonForMonth, wetlandFloodAmount } from './envSystems';

/**
 * ROUND 153 — Shuklaphanta twin ecosystem/weather/sound/exploration.
 * Audit vs R148-R152 + R98/R114/R146: phanta mosaic/season shader,
 * species DB, SIMULATED herd/birds, generic bird/cricket/frog plan,
 * generic ground mist and parkInfoText all existed — but parkInfoText
 * was unwired, ambient audio had NO park/habitat input (town hum and
 * bazaar murmur played inside the park, dawn chorus was the same
 * sparse town chirp), and mist never answered park wetland/monsoon
 * state. Built here (pure helpers, zero geometry/draw calls):
 * habitat+hour park ambience plan, town ducking inside the OSM
 * protected boundary, park wetland/monsoon mist amount. Labels are
 * wired in CityScene.addPlaceLabels from mapped data only.
 * Sound is synthesised, never a recording/species call claim;
 * wildlife remains SIMULATED, sensitive species info-only (R152).
 */
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export type ParkAmbienceKind = 'dawn-chorus' | 'day-birds' | 'insect' | 'frog' | 'night-insect' | 'none';

/**
 * Park soundscape by habitat + local hour (APPROXIMATION phenology:
 * dawn chorus strongest ~05:30-08:00 in phanta/sal/riverine, wetland
 * waterbirds by day + frog chorus dusk/night, insect hum hot
 * afternoon grassland, night insects after dark). Rain/altitude
 * shelter like R98; frogs tolerate light rain (R114 rule kept).
 * Peak stays under the 0.15 layer cap; hostile inputs = none.
 */
export function parkAmbiencePlan(
  habitat: HabitatClass | null, localHourIn: number,
  rain01 = 0, altitude01 = 0, water01 = 0,
): { kind: ParkAmbienceKind; peak: number; intervalS: number } {
  const none = { kind: 'none' as const, peak: 0, intervalS: 30 };
  if (!habitat || habitat === 'other') return none;
  const h = Number.isFinite(localHourIn) ? ((localHourIn % 24) + 24) % 24 : -1;
  if (h < 0) return none;
  const rain = clamp01(rain01), alt = clamp01(altitude01), water = clamp01(water01);
  const shelter = (1 - rain) * (1 - alt * 0.85);
  const wetHabitat = habitat === 'wetland' || habitat === 'tal-lake' || habitat === 'river-water';
  // Dusk/night wetland: frog chorus (light rain encourages, R114).
  if (wetHabitat && (h >= 18 || h < 5) && alt < 0.5) {
    const chorus = (0.45 + 0.55 * Math.max(water, 0.5)) * (1 - alt * 0.85)
      * (1 - Math.max(0, rain - 0.65) * 3.2);
    if (chorus > 0.08)
      return { kind: 'frog', peak: 0.03 * Math.min(1, chorus), intervalS: 4.5 - 1.5 * Math.min(1, chorus) };
  }
  if (shelter <= 0.05) return none;
  // Dawn chorus: denser + louder than town birds, phanta/forest peak.
  if (h >= 5.25 && h < 8.5) {
    const bell = 1 - Math.abs(h - 6.5) / 2.25;
    const hab = wetHabitat ? 0.8 : 1;
    return { kind: 'dawn-chorus', peak: 0.045 * shelter * hab * (0.55 + 0.45 * bell), intervalS: 3.2 - 1.4 * bell };
  }
  if (h >= 8.5 && h < 17.5) {
    // Hot grassland afternoon: insect hum under sparse birds.
    if (habitat === 'phanta-grassland' && h >= 11 && h < 16)
      return { kind: 'insect', peak: 0.02 * shelter, intervalS: 6 };
    return { kind: 'day-birds', peak: 0.03 * shelter * (wetHabitat ? 1.1 : 1), intervalS: wetHabitat ? 5 : 6.5 };
  }
  if (h >= 17.5 && h < 19.5) // dusk shoulder, settling
    return { kind: 'day-birds', peak: 0.026 * shelter, intervalS: 5.5 };
  return { kind: 'night-insect', peak: 0.02 * shelter, intervalS: 5 };
}

/** Town hum/murmur duck inside the protected boundary: full town
 *  outside (park01=0 -> 1, existing levels exact), 12% deep inside. */
export function parkTownDuck(park01: number): number {
  return 1 - 0.88 * clamp01(park01);
}

/** Nature rustle lift inside the park (grass/leaf, still <=0.15 cap
 *  when added to the R7 nature layer: 0.05 + 0.035 max). */
export function parkNatureLift(park01: number): number {
  return 0.035 * clamp01(park01);
}

/**
 * Park ground-mist amount: wetland/tal/riverine habitats hold dawn
 * mist longer than town ground, monsoon flood state (R151
 * wetlandFloodAmount) feeds it, cool-dry dawns are the classic
 * Shuklaphanta fog. Exactly 0 at dry midday / outside park habitats
 * is the caller's park01 gate; hostile-safe. SIMULATED atmosphere,
 * not a measured visibility claim.
 */
export function parkMistAmount(
  habitat: HabitatClass | null, monthIn: number, sunDirYIn: number,
  wetIn: number, fogIn: number, nightIn: number,
): number {
  if (!habitat || habitat === 'other' || habitat === 'sand-bar') return 0;
  const y = Number.isFinite(sunDirYIn) ? Math.min(1, Math.max(-1, sunDirYIn)) : -1;
  const wet = clamp01(wetIn), fog = clamp01(fogIn), night = clamp01(nightIn);
  const hab = habitat === 'wetland' || habitat === 'tal-lake' ? 1
    : habitat === 'riverine-forest' || habitat === 'river-water' ? 0.85
    : habitat === 'phanta-grassland' ? 0.7 : 0.5;
  const season = teraiSeasonForMonth(monthIn);
  const seasonK = season === 'cool-dry' ? 1 : season === 'monsoon' ? 0.85 : 0.55;
  const flood = wetlandFloodAmount(monthIn, wet);
  const lowSun = Math.exp(-(((y - 0.02) / 0.16) ** 2));
  const dawn = lowSun * (0.3 + 0.7 * Math.max(wet, flood * 0.8)) * (1 - night * 0.5);
  return clamp01(Math.max(dawn, fog * 0.8) * hab * seasonK);
}
