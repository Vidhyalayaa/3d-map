/**
 * OVERHAUL PHASE 8 (§28 performance) — quality presets.
 * low/medium/high/ultra scale pixel ratio, shadow resolution,
 * rain/scatter density and traffic/AI density; 'auto' keeps the
 * pre-Phase-8 free dynamic scaling. Pure table, unit-tested.
 */
export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'auto';

export interface PresetSpec {
  /** Pixel-ratio cap (× device pixels, itself capped at 2). */
  pixelCap: number;
  /** Lowest pixel ratio dynamic scaling may reach. */
  pixelFloor: number;
  shadowSize: number;
  /** Rain particle + scatter draw fraction. */
  scatterScale: number;
  /** Traffic/AI density fraction. */
  trafficScale: number;
  /** GTAO allowed (real mode). */
  ao: boolean;
  /** ROUND 89: texture anisotropy cap (sharp grazing-angle detail). */
  anisotropy: number;
  /** ROUND 89: texture detail strength scale (0 = procedural only). */
  texDetail: number;
  /** REALISM ROADMAP item 4: parallax-occlusion strength (0 = bump only). */
  pom: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, PresetSpec> = {
  low:    { pixelCap: 1,   pixelFloor: 0.75, shadowSize: 1024, scatterScale: 0.35, trafficScale: 0.55, ao: false, anisotropy: 2, texDetail: 0.6, pom: 0 },
  medium: { pixelCap: 1.5, pixelFloor: 1,    shadowSize: 2048, scatterScale: 0.65, trafficScale: 0.8,  ao: false, anisotropy: 4, texDetail: 0.85, pom: 0 },
  high:   { pixelCap: 2,   pixelFloor: 1.5,  shadowSize: 4096, scatterScale: 1,    trafficScale: 1,    ao: true, anisotropy: 8, texDetail: 1, pom: 1 },
  ultra:  { pixelCap: 2,   pixelFloor: 2,    shadowSize: 4096, scatterScale: 1,    trafficScale: 1,    ao: true, anisotropy: 16, texDetail: 1.15, pom: 1 },
  auto:   { pixelCap: 2,   pixelFloor: 1,    shadowSize: 4096, scatterScale: 1,    trafficScale: 1,    ao: true, anisotropy: 8, texDetail: 1, pom: 1 },
};

export function presetFor(q: QualityPreset): PresetSpec {
  return QUALITY_PRESETS[q] ?? QUALITY_PRESETS.high;
}
