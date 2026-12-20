/**
 * ROUND 114 — environment + systems deep detail, pure helpers +
 * shared GLSL.
 *
 * Audit (vs R87/R92/R95/R98/R111): sun disc/limb/aureole, cloud
 * layer + drifting cloud shadows, water foam/flow/glitter, rain
 * streaks + splash rings, mud cracks/pebble speckle, bird/cricket
 * wildlife, horn/indicator, adaptive pixel ratio and damped
 * camera all already exist. Genuinely missing, built here:
 * - Rainbow: wet ground + low sun + broken cloud never produced
 *   the antisolar arc (primary ~42 deg, faint secondary ~51 deg).
 * - Heat haze: Terai midday had no horizon shimmer band.
 * - Ground mist: fog was a uniform range pull; no patchy low
 *   mist drifting over fields/water at dawn/dusk or in fog state.
 * - Fireflies: dusk greens had no insect sparkle (crickets were
 *   audio-only).
 * - Frog chorus lives in ambientAudio.wildlifePlan (water-gated).
 * - Adaptive-quality hysteresis lives in qualityPresets.ts.
 *
 * All amounts are 0..1, hostile-safe, and exactly 0 in the states
 * where the effect must not show (rainbow/heat at night, rainbow
 * in mono, fireflies by day), so existing looks are unchanged
 * outside their windows. Zero new geometry/draw calls: sky-dome
 * and ground-tone fragment terms + shared uniforms only.
 * Ground truth: Mahendranagar Terai — no snow, no invented
 * species/places; generic parametric atmosphere only.
 */

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const sunY = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : -1);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Rainbow strength: needs rain-wet air/ground, sun low but up
 * (arc geometry dies once sin(alt) passes ~0.5), broken cloud
 * (sun must break through while rain still falls nearby — full
 * overcast or a bone-clear sky both kill it), daylight, colour
 * mode. Peaks with sun sin(alt) ~0.12, wet ~1, cloud ~0.45.
 */
export function rainbowAmount(
  sunDirYIn: number, wetIn: number, cloudIn: number, nightIn: number, monoIn: number,
): number {
  const y = sunY(sunDirYIn);
  const wet = clamp01(wetIn);
  const cloud = clamp01(cloudIn);
  const night = clamp01(nightIn);
  const mono = clamp01(monoIn);
  const sunBand = smooth(0.01, 0.09, y) * (1 - smooth(0.34, 0.52, y));
  const cloudBand = smooth(0.08, 0.32, cloud) * (1 - smooth(0.72, 0.95, cloud));
  return clamp01(sunBand * cloudBand * smooth(0.35, 0.85, wet) * (1 - night) * (1 - mono));
}

/**
 * Heat-haze strength: high dry sun, clear air. Terai midday
 * shimmer over hot ground/roads; gone when wet, overcast, low
 * sun or night. Mono keeps a whisper (it is a luminance effect).
 */
export function heatHazeAmount(
  sunDirYIn: number, wetIn: number, cloudIn: number, nightIn: number,
): number {
  const y = sunY(sunDirYIn);
  return clamp01(
    smooth(0.45, 0.8, y)
    * (1 - smooth(0.05, 0.45, clamp01(wetIn)))
    * (1 - smooth(0.25, 0.7, clamp01(cloudIn)))
    * (1 - clamp01(nightIn)),
  );
}

/**
 * Patchy ground-mist strength: low sun (dawn/dusk) over wet
 * ground, or the fog weather state at any daylight hour. Deep
 * night keeps a trace near water-wet ground; midday dry = 0.
 */
export function mistAmount(
  sunDirYIn: number, wetIn: number, fogIn: number, nightIn: number,
): number {
  const y = sunY(sunDirYIn);
  const wet = clamp01(wetIn);
  const fog = clamp01(fogIn);
  const night = clamp01(nightIn);
  const lowSun = Math.exp(-(((y - 0.03) / 0.17) ** 2));
  const dawnMist = lowSun * smooth(0.15, 0.7, wet) * (1 - night * 0.55);
  return clamp01(Math.max(dawnMist, fog * (0.35 + 0.65 * smooth(0.1, 0.6, wet)) * (1 - night * 0.4)));
}

/**
 * Firefly strength: dusk shoulder into early night, humid/wet
 * greens strongest, heavy rain suppresses, day = 0. Peak is a
 * shader speckle gate, not a brightness claim.
 */
export function fireflyAmount(nightIn: number, wetIn: number, rainIn: number): number {
  const night = clamp01(nightIn);
  const dusk = smooth(0.25, 0.55, night) * (1 - smooth(0.92, 1, night) * 0.45);
  return clamp01(dusk * (0.45 + 0.55 * clamp01(wetIn)) * (1 - smooth(0.45, 0.9, clamp01(rainIn))));
}

/**
 * ROUND 139 (MASTER REALISM PROMPT 6 — WATER & RIVER): monsoon
 * turbidity. Audit: flow/current profile, bank+pier foam, algae
 * on still water, static bank sediment, rain dimples, fresnel
 * sky/bank reflection and sun glitter all already existed; the
 * water colour itself never answered the weather — a monsoon
 * downpour left the Mahakali/canal the same clear blue-green as
 * a dry winter morning. Real Terai rivers run muddy tan-brown
 * when rain swells them (runoff carries the silt load) and
 * clear back as the ground dries. `wet01` is the shared soaked
 * ground state (uWet: rises in rain, dries after), so turbidity
 * lags the shower and settles slowly, like the real river.
 * Flowing water carries the full load; still ponds only murk
 * slightly from bank runoff (0.25 floor). Exactly 0 when dry,
 * so the dry look is unchanged. Hostile-safe.
 */
export function waterTurbidityFor(wetIn: number, flowIn: number): number {
  return clamp01(smooth(0.15, 0.85, clamp01(wetIn)) * (0.25 + 0.75 * clamp01(flowIn)));
}

/** GLSL mirror of waterTurbidityFor (stylised + real water). */
export const WATER_TURBIDITY_GLSL = `
float r139Turbidity(float wet, float flow01) {
  return smoothstep(0.15, 0.85, clamp(wet, 0.0, 1.0))
    * (0.25 + 0.75 * clamp(flow01, 0.0, 1.0));
}`;

/**
 * ROUND 147 (MASTER REALISM PROMPT 14 — RIVER, BRIDGE & BARRAGE):
 * fish rises. Audit: flow profile, bank/pier foam, algae,
 * sediment, turbidity (R139), rain dimples and glitter all
 * existed; still ponds and slack river margins were lifeless
 * glass — no fish ever broke the surface. Real Terai ponds and
 * canal/river margins dimple with rising fish, expanding rings
 * that fade in seconds, most visible on calm dry days; rain
 * dimples and current erase them. Amount: still water only
 * (flow kills it), dry/calm only (wet ground state suppresses),
 * exactly 0 in flowing or rain-soaked water so those looks are
 * unchanged. Generic rings only — no species claimed.
 */
export function fishRiseAmount(wetIn: number, flowIn: number): number {
  const still = 1 - clamp01(flowIn);
  return clamp01(still * still * (1 - smooth(0.08, 0.55, clamp01(wetIn))));
}

/** Shared fish-rise GLSL (stylised + real water): hash cells of
 * ~3 m, ~1 in 5 cells hosts a rise on its own 9–17 s cycle —
 * a bright expanding ring (0.1→1.15 m) plus a fainter inner
 * ring, both fading as they spread. `amt` gates (fishRiseAmount
 * mirror computed by caller from stillK/uWet). */
export const FISH_RISE_GLSL = `
float r147Hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float r147FishRise(vec2 p, float t, float amt) {
  if (amt <= 0.001) return 0.0;
  vec2 cell = floor(p / 3.0);
  float h = r147Hash(cell + 147.0);
  if (h > 0.2) return 0.0;
  vec2 centre = (cell + 0.25 + 0.5 * vec2(r147Hash(cell + 31.0), r147Hash(cell + 57.0))) * 3.0;
  float period = 9.0 + h * 40.0;
  float phase = fract(t / period + h * 7.0);
  if (phase > 0.32) return 0.0;
  float age = phase / 0.32;
  float radius = 0.1 + age * 1.05;
  float d = length(p - centre);
  float ring = smoothstep(0.09, 0.0, abs(d - radius));
  float ring2 = smoothstep(0.07, 0.0, abs(d - radius * 0.62)) * 0.55;
  return (ring + ring2) * (1.0 - age) * (1.0 - age) * amt;
}`;

/**
 * Shared rainbow GLSL (stylised dome + real scattering sky):
 * primary bow at 42 deg from the antisolar point, secondary at
 * 51 deg with reversed spectrum and ~1/3 strength, Alexander's
 * dark band between them left untouched. Spectral ramp is a
 * cosine palette across the bow width; horizon fade keeps the
 * feet of the arc in the haze. `rainbowAmount` gates `amt`.
 */
export const RAINBOW_GLSL = `
vec3 r114Rainbow(vec3 d, vec3 sunDir, float amt) {
  if (amt <= 0.001) return vec3(0.0);
  float cosA = clamp(dot(d, -sunDir), -1.0, 1.0);
  float ang = degrees(acos(cosA));
  float horizon = smoothstep(-0.01, 0.06, d.y);
  if (horizon <= 0.001) return vec3(0.0);
  vec3 col = vec3(0.0);
  // Primary bow: red outside (42.4 deg), violet inside (40.6 deg).
  float t1 = (ang - 40.6) / 1.8;
  float band1 = smoothstep(0.0, 0.18, t1) * (1.0 - smoothstep(0.82, 1.0, t1));
  vec3 spec1 = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + t1 * 0.85));
  col += spec1 * band1 * 0.16;
  // Secondary bow: reversed, wider, fainter.
  float t2 = (ang - 50.4) / 2.6;
  float band2 = smoothstep(0.0, 0.2, t2) * (1.0 - smoothstep(0.8, 1.0, t2));
  vec3 spec2 = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + (1.0 - t2) * 0.85));
  col += spec2 * band2 * 0.05;
  return col * amt * horizon;
}`;

/**
 * Shared heat-haze GLSL for the sky dome horizon band: a rising
 * shimmer wobble of the horizon colour (refraction mirage read),
 * strongest just above the horizon, animated by uTime. Pure
 * colour wobble — no geometry distortion, no new pass.
 */
export const HEAT_HAZE_GLSL = `
vec3 r114HeatHaze(vec3 c, vec3 d, float amt, float t) {
  if (amt <= 0.001) return c;
  float band = smoothstep(0.16, 0.015, d.y) * smoothstep(-0.02, 0.01, d.y);
  float wob = sin(d.x * 90.0 + t * 2.6 + sin(d.z * 70.0 - t * 1.9) * 2.0)
    * sin(d.z * 110.0 - t * 3.1);
  return c + vec3(0.035, 0.03, 0.02) * wob * band * amt;
}`;

/**
 * ROUND 140 (MASTER REALISM PROMPT 7 — SKY, LIGHT & WEATHER):
 * faint Milky Way. Audit: sun disc/limb/aureole, golden hour,
 * lightning + thunder delay, rainbow, heat haze, ground mist,
 * cloud layer + drifting cloud shadows, hash stars with twinkle
 * and a terminator moon already existed; the night sky was a
 * uniform star sprinkle at every phase — no galactic band, and
 * moonlight never washed the faint sky out. Real Terai nights
 * away from town glow show the Milky Way as a faint cloudy band
 * with a dark dust lane, only on clear, deep, moonless nights:
 * a full moon or overcast erases it, twilight never shows it.
 * `moonUp01` is how far the moon is above the horizon (0..1);
 * a bright moon below the horizon does not wash the sky.
 * Exactly 0 by day / twilight / overcast, so existing looks are
 * unchanged outside clear deep night. Hostile-safe.
 */
export function milkyWayAmount(
  nightIn: number, cloudIn: number, moonIllumIn: number, moonUpIn: number,
): number {
  const night = clamp01(nightIn);
  const cloud = clamp01(cloudIn);
  const wash = clamp01(moonIllumIn) * clamp01(moonUpIn);
  return clamp01(
    smooth(0.55, 0.95, night)
    * (1 - smooth(0.05, 0.6, cloud))
    * (1 - wash * 0.92),
  );
}

/**
 * Shared Milky Way GLSL (stylised dome + real scattering sky):
 * a fixed generic galactic plane (no constellation or catalogue
 * position claimed, same honesty as the hash stars) — bright
 * core band inside a wider faint glow, value-noise cloud
 * structure along the band, a dark dust lane offset from the
 * core that eats the glow, and dense faint micro-stars only
 * inside the band. Horizon haze/light-pollution fade keeps the
 * feet of the band out of the town glow. `milkyWayAmount`
 * gates `amt`; peak addition stays faint (~0.1) by design.
 */
export const MILKY_WAY_GLSL = `
float r140Hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float r140Noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(r140Hash(i), r140Hash(i + vec2(1.0, 0.0)), u.x),
             mix(r140Hash(i + vec2(0.0, 1.0)), r140Hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 r140MilkyWay(vec3 d, float amt) {
  if (amt <= 0.001) return vec3(0.0);
  float horizon = smoothstep(0.02, 0.32, d.y);
  if (horizon <= 0.001) return vec3(0.0);
  vec3 n = normalize(vec3(0.42, 0.78, -0.46));
  float dist = dot(d, n);
  float core = exp(-pow(dist / 0.15, 2.0));
  float glow = exp(-pow(dist / 0.34, 2.0));
  vec3 ax = normalize(cross(n, vec3(0.0, 1.0, 0.0)));
  vec3 ay = cross(n, ax);
  vec2 bp = vec2(dot(d, ax), dot(d, ay));
  float cloud = 0.45 + 0.55 * r140Noise(bp * 7.0 + r140Noise(bp * 17.0) * 1.6);
  float lane = exp(-pow((dist - 0.045) / 0.035, 2.0));
  float band = (core * 0.75 + glow * 0.35) * cloud * (1.0 - lane * 0.72 * cloud);
  vec3 sp = d * 330.0;
  float sh = r140Hash(floor(sp).xy + floor(sp).z * 17.0);
  float micro = smoothstep(0.5, 0.0, length(fract(sp) - 0.5)) * step(0.982, sh);
  vec3 col = vec3(0.72, 0.80, 1.0) * band * 0.11
    + vec3(0.9, 0.94, 1.0) * micro * core * 0.35;
  return col * amt * horizon;
}`;


/**
 * ROUND 148 Suklaphata-1 (Kanchanpur Smart Tourism plan, user
 * directive 2026-12-20 "start with suklaphata"): tall phanta
 * grass. Audit: Shuklaphanta's defining feature — the great
 * Imperata/Saccharum grassland (largest continuous grassland
 * in Nepal, ~16 km2 Shukla Phanta) — rendered as flat light
 * meadow green, same as a lawn. Meadow polygons (OSM
 * landuse=meadow, the phanta tag) now read as tall grass:
 * wind-combed streaks that travel with gusts, straw-green
 * mix, soaked darker/flatter in rain. Amount pure helper;
 * GLSL mirror in visualPatches ground shader (meadow colour
 * mask). Zero in mono is handled by the mode grade as usual.
 */
export function phantaGrassAmount(windIn: number, wetIn: number): number {
  const wind = clamp01(windIn);
  return clamp01((0.35 + 0.65 * wind) * (1 - 0.55 * clamp01(wetIn)));
}

/**
 * ROUND 149 Suklaphata-2: managed phanta mosaic. Shuklaphanta's
 * grassland is not one uniform sward — park management cuts and
 * burns plots in rotation (Kathmandu Post reporting on phanta
 * management), with cleared fire lines between plots; that
 * rotation is also the swamp-deer habitat character (tall cover
 * beside fresh regrowth). Experience class only: NO deer/herd
 * geometry, NO pinned wildlife location, NO surveyed plot
 * boundary claimed — the mosaic is parametric character on the
 * meadow class, like R148's wind comb. Stage thresholds on the
 * plot hash: tall / cut / fresh-burn / regrowth. Rain and wet
 * ground erase the burn/cut contrast (soaked, greening back).
 * GLSL mirror in visualPatches meadow block.
 */
export const PHANTA_PLOT_STAGES = { cut: 0.22, burn: 0.34, regrowth: 0.52 } as const;
export function phantaMosaicAmount(wetIn: number): number {
  return clamp01(1 - 0.6 * clamp01(wetIn));
}
export function phantaPlotStage(hashIn: number): 'cut' | 'burn' | 'regrowth' | 'tall' {
  const h = Number.isFinite(hashIn) ? hashIn - Math.floor(hashIn) : 0.99;
  if (h < PHANTA_PLOT_STAGES.cut) return 'cut';
  if (h < PHANTA_PLOT_STAGES.burn) return 'burn';
  if (h < PHANTA_PLOT_STAGES.regrowth) return 'regrowth';
  return 'tall';
}

/**
 * ROUND 151 — Shuklaphanta terrain/vegetation character (PROCEDURAL
 * on real mapped polygons; terrain elevation stays Copernicus
 * GLO-30 DEM where tiles exist, no DEM claim added). Audit: meadow
 * phanta had R148 comb + R149 mosaic, sal had R149 floor, but
 * natural=grassland (R150), wetland reed fringe and riverine
 * khair/sissoo floor rendered flat, and no seasonal phenology
 * existed (hot-dry straw/burn, monsoon lush+ flooded, cool-dry
 * green-gold). Pure helpers; GLSL mirrors in visualPatches.
 * Season is APPROXIMATION phenology, never a surveyed state.
 */
export type TeraiSeason = 'hot-dry' | 'monsoon' | 'cool-dry';
export function teraiSeasonForMonth(monthIn: number): TeraiSeason {
  const m = Number.isFinite(monthIn) ? ((Math.floor(monthIn) - 1) % 12 + 12) % 12 + 1 : 1;
  if (m >= 6 && m <= 9) return 'monsoon';
  if (m >= 3 && m <= 5) return 'hot-dry';
  return 'cool-dry';
}
/** Phanta straw-ness 0..1: hot-dry cured straw, monsoon lush, cool-dry mid. Wet suppresses. */
export function phantaStrawAmount(monthIn: number, wetIn = 0): number {
  const base = { 'hot-dry': 0.85, monsoon: 0.12, 'cool-dry': 0.45 }[teraiSeasonForMonth(monthIn)];
  return clamp01(base * (1 - 0.6 * clamp01(wetIn)));
}
/** Wetland open-water/reed contrast: monsoon flooded, hot-dry shrunken. */
export function wetlandFloodAmount(monthIn: number, wetIn = 0): number {
  const base = { 'hot-dry': 0.2, monsoon: 0.9, 'cool-dry': 0.55 }[teraiSeasonForMonth(monthIn)];
  return clamp01(base * 0.7 + 0.3 * clamp01(wetIn));
}
/** Grassland (natural=grassland) tall-grass amount, wind/wet like phanta but denser seed-heads. */
export function grasslandVegAmount(windIn: number, wetIn: number): number {
  return clamp01((0.45 + 0.55 * clamp01(windIn)) * (1 - 0.45 * clamp01(wetIn)));
}
/** Riverine floor damp shade amount (khair/sissoo alluvial floor stays damper than sal). */
export function riverineDampAmount(wetIn: number): number {
  return clamp01(0.35 + 0.65 * clamp01(wetIn));
}
