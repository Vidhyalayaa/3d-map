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

/**
 * ROUND 114 — adaptive-quality hysteresis (pure state machine).
 * adaptPixelRatio alone could yo-yo: one 56 fps probe steps the
 * ratio up (canvas resize = visible hitch), the next 39 fps probe
 * steps it back down. This gate requires sustained evidence:
 * - step DOWN only after 2 consecutive bad probes (fps < 40),
 *   unless fps < 18 (genuinely struggling: act at once);
 * - step UP only after 6 consecutive good probes (fps > 55);
 * - after any change, an 8-probe cooldown blocks the opposite
 *   direction (same-direction down-steps still allowed when bad
 *   probes persist, so weak devices reach their floor).
 * Probes are the existing ~1 s FPS windows. Hostile fps holds.
 */
export interface AdaptState {
  badProbes: number;
  goodProbes: number;
  /** Probes since the last applied change (cooldown clock). */
  sinceChange: number;
  lastDirection: 'down' | 'up' | 'none';
}

export const ADAPT_INITIAL: AdaptState = {
  badProbes: 0, goodProbes: 0, sinceChange: 99, lastDirection: 'none',
};

export function adaptDecision(
  stateIn: AdaptState, fpsIn: number,
): { state: AdaptState; action: 'down' | 'up' | 'hold' } {
  const state: AdaptState = {
    badProbes: Math.max(0, Math.floor(stateIn?.badProbes) || 0),
    goodProbes: Math.max(0, Math.floor(stateIn?.goodProbes) || 0),
    sinceChange: Math.min(99, Math.max(0, Math.floor(stateIn?.sinceChange) || 0) + 1),
    lastDirection: stateIn?.lastDirection === 'down' || stateIn?.lastDirection === 'up'
      ? stateIn.lastDirection : 'none',
  };
  if (!Number.isFinite(fpsIn) || fpsIn <= 0) return { state, action: 'hold' };
  if (fpsIn < 40) { state.badProbes++; state.goodProbes = 0; }
  else if (fpsIn > 55) { state.goodProbes++; state.badProbes = 0; }
  else { state.badProbes = 0; state.goodProbes = 0; }
  const cooldown = state.sinceChange < 8;
  if (state.badProbes > 0 && (fpsIn < 18 || state.badProbes >= 2)
    && !(cooldown && state.lastDirection === 'up')) {
    state.badProbes = 0; state.sinceChange = 0; state.lastDirection = 'down';
    return { state, action: 'down' };
  }
  if (state.goodProbes >= 6 && !(cooldown && state.lastDirection === 'down')) {
    state.goodProbes = 0; state.sinceChange = 0; state.lastDirection = 'up';
    return { state, action: 'up' };
  }
  return { state, action: 'hold' };
}

/**
 * ROUND 143 — shader-compile prewarm gate (pure). Materials first
 * seen mid-frame (entering real mode, first frame after build)
 * used to compile their programs on that frame: a visible hitch
 * exactly when the user acts. CityScene now asks compileAsync on
 * idle time instead; this gate stops mode flapping or repeated
 * build calls from re-asking for the same material set — a key
 * (material-set identity, e.g. 'mode:real') re-runs only after a
 * 10 s cooldown, by which time streamed chunks may have added
 * genuinely new materials. A different key always runs at once.
 * Without KHR_parallel_shader_compile compileAsync still compiles
 * synchronously on the main thread, so prewarm is skipped entirely
 * there (first-frame compile beats a giant idle block on weak
 * GPUs — measured: SwiftShader bench stalls minutes). Hostile
 * key/clock holds (never throws, never spams compiles).
 */
export interface PrewarmState {
  lastKey: string;
  /** performance.now() of the last accepted prewarm. */
  lastAt: number;
}

export const PREWARM_INITIAL: PrewarmState = { lastKey: '', lastAt: -Infinity };
export const PREWARM_COOLDOWN_MS = 10_000;

export function prewarmDecision(
  stateIn: PrewarmState, keyIn: string, nowIn: number, parallelCompile = true,
): { state: PrewarmState; run: boolean } {
  const state: PrewarmState = {
    lastKey: typeof stateIn?.lastKey === 'string' ? stateIn.lastKey : '',
    lastAt: Number.isFinite(stateIn?.lastAt) ? stateIn.lastAt : -Infinity,
  };
  const key = typeof keyIn === 'string' ? keyIn.trim() : '';
  if (!key || !Number.isFinite(nowIn) || parallelCompile !== true) return { state, run: false };
  if (key === state.lastKey && nowIn - state.lastAt < PREWARM_COOLDOWN_MS) {
    return { state, run: false };
  }
  return { state: { lastKey: key, lastAt: nowIn }, run: true };
}
