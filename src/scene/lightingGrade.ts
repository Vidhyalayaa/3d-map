/**
 * ROUND 92 — lighting / post / fog grade, pure and unit-tested.
 *
 * Audit findings this module fixes (all were fixed constants or
 * step functions before):
 * - ACES exposure was pinned at 1.08 day and night, so dusk never
 *   deepened and overcast never compensated.
 * - The final pass was a constant 0.30 vignette multiply: corners
 *   crushed at night and nothing tamed the oversaturated palette.
 * - Bloom threshold stepped 0.95 -> 0.80 at night = 0.5 (visible pop).
 * - Shadow normalBias was a constant 0.6 m: at the near-mode 280 m
 *   shadow box (texel ~0.14 m) that is >4 texels of offset, so
 *   contact shadows detached from walls/feet (peter-panning); at
 *   map extent it was under one texel (acne risk).
 * - Fog far plane was 750 m at street level on a clear day (the
 *   town washed out) yet extent*8 in map mode (no aerial depth).
 * - The sky sun disc and stars ignored cloud cover: a sharp sun
 *   and full stars showed through an overcast sky.
 *
 * No ray tracing / Lumen claim: this is exposure + a cheap final
 * grade + correctly scaled shadow bias + haze ranges, nothing more.
 */
import { presetFor, type QualityPreset } from './qualityPresets';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * ACES exposure by time of day and cloud. Clear day 1.05 (slightly
 * under the old flat 1.08 so sunlit plaster stops clipping),
 * overcast compensates up to +0.07, dusk lifts a touch so the warm
 * hour reads, deep night drops to 0.94 so lamp pools and lit
 * windows carry the scene instead of a lifted grey ambient.
 */
export function exposureFor(nightIn: number, cloudIn: number, sunAltDegIn: number): number {
  const night = clamp01(nightIn);
  const cloud = clamp01(cloudIn);
  const alt = Number.isFinite(sunAltDegIn) ? sunAltDegIn : 45;
  const dusk = Math.exp(-(((alt - 2) / 7) ** 2)); // peak just above horizon
  const day = 1.05 + cloud * 0.07 * (1 - night) + dusk * 0.05 * (1 - night);
  return lerp(day, 0.94, night);
}

export interface GradeParams {
  /** Saturation multiplier (<1 = natural desaturation). */
  saturation: number;
  /** Mild contrast around mid-grey. */
  contrast: number;
  /** Shadow lift (keeps night detail without grey wash). */
  lift: number;
  /** Vignette strength. */
  vignette: number;
}

/**
 * Final-pass grade: gentle desaturation (the palette's main cartoon
 * tell), a whisper of contrast, shadow lift that grows at night,
 * and a vignette that relaxes after dark instead of crushing the
 * corners the lamps are lighting. Mono mode keeps its warm tint
 * (saturation 1) — the grade must not fight the architectural look.
 */
export function gradeFor(nightIn: number, monoIn: number): GradeParams {
  const night = clamp01(nightIn);
  const mono = clamp01(monoIn);
  return {
    saturation: lerp(lerp(0.92, 0.85, night), 1, mono),
    contrast: lerp(1.04, 1.02, night),
    lift: lerp(0.004, 0.012, night),
    vignette: lerp(0.2, 0.1, night),
  };
}

/** Final-pass fragment shader (runs after OutputPass, sRGB space). */
export const GRADE_FRAGMENT = `uniform sampler2D tDiffuse;
uniform float uSaturation; uniform float uContrast; uniform float uLift; uniform float uVignette;
uniform float uGrain; uniform float uTime;
uniform float uGlare; uniform vec2 uGlarePos; uniform float uGlareWarm; uniform float uAspect;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  c.rgb = mix(vec3(luma), c.rgb, uSaturation);
  c.rgb = (c.rgb - 0.5) * uContrast + 0.5 + uLift * (1.0 - luma);
  c.rgb *= 1.0 - uVignette * smoothstep(0.55, 1.05, distance(vUv, vec2(0.5)));
  // ROUND 119: warm veiling glare around the projected sun when
  // looking toward it (uGlare from sunGlareFor, capped 0.16, no
  // blur — sharpness untouched; mono keeps it neutral grey).
  if (uGlare > 0.0001) {
    vec2 gp = vUv - uGlarePos; gp.x *= max(uAspect, 0.25);
    float fall = exp(-dot(gp, gp) * 5.0);
    vec3 veilCol = mix(vec3(0.92), vec3(1.0, 0.80, 0.55), uGlareWarm);
    c.rgb = mix(c.rgb, veilCol, uGlare * fall);
  }
  // Interleaved-gradient dither breaks 8-bit banding in sky/fog gradients.
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  c.rgb += (ign - 0.5) / 255.0;
  // ROUND 114: whisper of animated film grain after dark (uGrain
  // from grainFor; 0 by day) — breaks the flat digital night
  // without touching daylight sharpness. Luminance-only, capped
  // well under the dither-visible range in bright areas.
  if (uGrain > 0.0001) {
    float gHash = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 371.0, vec2(12.9898, 78.233))) * 43758.5453);
    c.rgb += (gHash - 0.5) * uGrain * (1.0 - luma * 0.7);
  }
  gl_FragColor = c;
}`;

/** ROUND 114: night film-grain amount (0 by day, capped 0.02;
 * mono slightly less — the architectural look stays clean). */
export function grainFor(nightIn: number, monoIn: number): number {
  const night = clamp01(nightIn);
  const mono = clamp01(monoIn);
  return 0.02 * night * night * (1 - mono * 0.5);
}

/** Smooth bloom (no threshold step at night = 0.5). */
export function bloomFor(nightIn: number): { strength: number; threshold: number } {
  const night = clamp01(nightIn);
  return { strength: 0.05 + night * 0.32, threshold: lerp(0.95, 0.82, night) };
}

/**
 * Shadow bias scaled to the shadow-map texel size: normalBias of
 * ~1.2 texels kills acne without detaching contact shadows.
 * Near mode (280 m box, 4096 map): 0.16 m. Map mode (extent
 * ~2000 m): capped 0.9 m. Low preset (1024 map) scales up.
 */
export function shadowBiasFor(extentIn: number, mapSizeIn: number): { bias: number; normalBias: number } {
  const extent = Number.isFinite(extentIn) && extentIn > 0 ? extentIn : 280;
  const mapSize = Number.isFinite(mapSizeIn) && mapSizeIn >= 256 ? mapSizeIn : 4096;
  const texel = (2 * extent) / mapSize;
  return {
    bias: -0.00035,
    normalBias: Math.min(0.9, Math.max(0.05, texel * 1.2)),
  };
}

/**
 * Fog near/far by view mode. Clear-day street: haze starts at
 * 420 m and the town fades by 1600 m (Terai depth, not a 750 m
 * wall). Flying sees further. Map mode gets real aerial depth
 * (extent*1.1 -> extent*3.2) instead of extent*8 nothing.
 * Weather fog (fogK from WeatherSystem.fogScale) and night both
 * pull the range in. Camera height still wins when higher.
 */
export function fogRangeFor(
  extentIn: number,
  nearMode: boolean,
  flying: boolean,
  cameraYIn: number,
  fogKIn: number,
  nightIn: number,
): { near: number; far: number } {
  const extent = Number.isFinite(extentIn) && extentIn > 0 ? extentIn : 1000;
  const camY = Number.isFinite(cameraYIn) ? Math.max(0, cameraYIn) : 0;
  const fogK = Number.isFinite(fogKIn) ? Math.min(1, Math.max(0.05, fogKIn)) : 1;
  const night = clamp01(nightIn);
  const nightK = 1 - night * 0.25;
  let near: number;
  let far: number;
  if (nearMode) {
    near = Math.max(flying ? 700 : 420, camY * 1.1);
    far = Math.max(flying ? 2400 : 1600, camY * 1.9);
  } else {
    near = extent * 1.1;
    far = extent * 3.2;
  }
  near *= fogK * nightK;
  far *= fogK * nightK;
  if (far <= near + 10) far = near + 10;
  return { near, far };
}

/** Sky sun-disc amount: cloud cover now actually hides the sun. */
export function sunDiscAmount(sunDirYIn: number, nightIn: number, cloudIn: number): number {
  const y = Number.isFinite(sunDirYIn) ? sunDirYIn : 0;
  const night = clamp01(nightIn);
  const cloud = clamp01(cloudIn);
  return Math.max(0, Math.min(1, (y + 0.03) * 3.5)) * (1 - night * 0.85) * (1 - cloud * 0.88);
}

/** Star amount: overcast nights have no stars. */
export function starAmount(nightIn: number, cloudIn: number): number {
  return clamp01(nightIn) * (1 - clamp01(cloudIn) * 0.92);
}

/**
 * Backing-store cap (× CSS pixels). Ultra may reach 3× so a
 * 1280-wide window with renderScale 1.5 truly renders ~3840 px
 * wide (the honest 4K-output path); other presets stay at the
 * previous 2.5× cap. The display itself still shows what it can —
 * supersampling buys sharpness, not invented pixels.
 */
export function backingCapFor(quality: QualityPreset): number {
  return quality === 'ultra' ? 3 : 2.5;
}

/** Honest per-preset backing size for a CSS viewport (QA record). */
export function backingSizeFor(
  quality: QualityPreset,
  cssW: number,
  cssH: number,
  devicePixelRatio: number,
  renderScale: number,
): { width: number; height: number; ratio: number } {
  const preset = presetFor(quality);
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const scale = Number.isFinite(renderScale) ? Math.min(1.5, Math.max(0.5, renderScale)) : 1;
  const ratio = Math.min(backingCapFor(quality), Math.max(0.4, Math.min(dpr, 2, preset.pixelCap) * scale));
  return { width: Math.round(cssW * ratio), height: Math.round(cssH * ratio), ratio };
}

/**
 * ROUND 116 — eye adaptation: exposure eases toward its target
 * instead of snapping when the time slider jumps or weather
 * shifts. Adapting to darkness is slower than to brightness
 * (real pupils/rods), so dusk deepens gradually and a jump to
 * noon settles fast without a flash-cut. Hostile-safe; dt is
 * clamped so a long frame cannot teleport the exposure.
 */
export function adaptExposure(currentIn: number, targetIn: number, dtIn: number): number {
  const current = Number.isFinite(currentIn) ? currentIn : 1.05;
  const target = Number.isFinite(targetIn) ? Math.min(1.3, Math.max(0.7, targetIn)) : current;
  const dt = Number.isFinite(dtIn) ? Math.min(0.1, Math.max(0, dtIn)) : 0;
  if (dt === 0 || current === target) return current;
  const rate = target > current ? 2.4 : 1.1; // brighten fast, darken slow
  const next = current + (target - current) * (1 - Math.exp(-rate * dt));
  return Math.abs(target - next) < 0.0005 ? target : next;
}

/**
 * ROUND 116 — cloud-softened shadows: a clear Terai noon casts
 * hard-edged shadows; overcast or a low sun spreads the source,
 * so the PCF radius grows. Real mode keeps its wider base.
 * Radius only — shadow map size/bias unchanged, zero cost.
 */
export function shadowRadiusFor(cloudIn: number, sunAltDegIn: number, realMode: boolean): number {
  const cloud = clamp01(cloudIn);
  const alt = Number.isFinite(sunAltDegIn) ? sunAltDegIn : 45;
  const lowSun = Math.min(1, Math.max(0, (25 - alt) / 25)); // 0 above 25 deg, 1 at horizon
  const base = realMode ? 3 : 1;
  return base + cloud * 5 + lowSun * 2.5;
}

/**
 * ROUND 119 — sun-glare eye response. Audit: exposure (R92/R116)
 * followed time/cloud only, so looking straight into a low Terai
 * sun rendered exactly like looking away — no pupil constriction,
 * no warm veiling glare, no silhouette darkening. Real eyes do
 * all three. Pure logic: alignment of view direction with the
 * sun (dot product) gates a smooth amount, strongest at low sun
 * (the glare hour), killed by cloud cover and night. Returns the
 * exposure multiplier (scene darkens toward silhouette, eased by
 * adaptExposure so turning never flash-cuts) and the grade-pass
 * veil amount (capped 0.16, no blur). Looking away/sideways,
 * map-mode top-down, overcast and night are unchanged (amount 0
 * or near it). Hostile-safe.
 */
export function sunGlareFor(
  viewDotSunIn: number,
  sunAltDegIn: number,
  cloudIn: number,
  nightIn: number,
): { amount: number; exposureMul: number; veil: number } {
  const dot = Number.isFinite(viewDotSunIn) ? Math.min(1, Math.max(-1, viewDotSunIn)) : -1;
  const alt = Number.isFinite(sunAltDegIn) ? sunAltDegIn : 45;
  const cloud = clamp01(cloudIn);
  const night = clamp01(nightIn);
  const t = clamp01((dot - 0.55) / 0.42); // 0 beyond ~57 deg off-sun, 1 on the disc
  const align = (t * t * (3 - 2 * t)) ** 2; // concentrated near the sun
  const risen = clamp01((alt + 1) / 4); // no glare once the sun has set
  const lowSun = clamp01((35 - alt) / 35); // glare hour beats noon
  const amount = clamp01(align * risen * (0.55 + 0.45 * lowSun) * (1 - cloud * 0.9) * (1 - night));
  return { amount, exposureMul: 1 - 0.18 * amount, veil: 0.16 * amount };
}

/**
 * ROUND 144 — wet buildings (MASTER REALISM PROMPT 11 MATERIALS
 * & LIGHTING). Audit: ground/roads, foliage, bark, vehicles and
 * water already darken/shine with the shared soaked-ground state
 * (uWet), and real-mode flat roofs dropped roughness — but walls
 * and pitched tin/tile roofs stayed dry-looking in both shaders,
 * so in rain the town's buildings floated dry over wet streets.
 * Pure logic mirrored by BUILDING_WET_GLSL in both building
 * shaders: upward faces (flat/pitched roofs) take the full dose,
 * walls take wind-driven rain at 0.35 plus a splash-back boost
 * near the ground, window glass is excluded (it beads/reflects,
 * it does not darken). Dry (wet 0) is exactly unchanged.
 */
export function buildingWetFor(
  wetIn: number,
  upIn: number,
  heightIn: number,
  windowIn = 0,
): { amount: number; darken: number; roughnessScale: number } {
  const wet = clamp01(wetIn);
  const up = clamp01(upIn);
  const height = Number.isFinite(heightIn) ? Math.max(0, heightIn) : 99;
  const win = clamp01(windowIn);
  const splashT = clamp01(height / 1.6);
  const splash = (1 - splashT * splashT * (3 - 2 * splashT)) * (1 - up) * 0.35;
  const amount = clamp01(wet * (0.35 + 0.65 * up + splash)) * (1 - win);
  return {
    amount,
    darken: 1 - 0.3 * amount,
    roughnessScale: 1 - 0.6 * amount,
  };
}

/** GLSL mirror of buildingWetFor (amount only; callers apply it). */
export const BUILDING_WET_GLSL = `
float r144BuildingWet(float wet, float up, float height, float win) {
  float w = clamp(wet, 0.0, 1.0);
  float u = clamp(up, 0.0, 1.0);
  float splash = (1.0 - smoothstep(0.0, 1.6, max(height, 0.0))) * (1.0 - u) * 0.35;
  return clamp(w * (0.35 + 0.65 * u + splash), 0.0, 1.0) * (1.0 - clamp(win, 0.0, 1.0));
}`;
