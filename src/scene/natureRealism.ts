/**
 * ROUND 95 — nature / water / sky / weather pure helpers.
 *
 * Audit gaps these close (shader wiring in visualPatches.ts,
 * realistic.ts, CityScene.ts):
 * - Fog/horizon/zenith: fog was sky lerped 38% toward a fixed dusty
 *   haze at every daylight hour, so at dawn/dusk the fog + dome
 *   horizon washed pale while the sky background burned orange, and
 *   the zenith was just sky*0.78 (dark orange overhead at dusk —
 *   real twilight zenith stays blue-grey while the horizon warms).
 * - Moon: the disc was a full circle dimmed by illuminated fraction
 *   (a faint full moon at crescent phase). The terminator now cuts
 *   the disc; `moonDiscLit` is the CPU mirror of the shader test.
 * - Clouds: all 48 puffs shared one radial-gradient disc texture
 *   (identical soft ellipses). Seeded multi-lobe profiles + per-puff
 *   tint give broken edges and value variation, same one draw call.
 * - Rain: round PointsMaterial dots. A streak-sprite shader draws a
 *   tapered, wind-slanted streak inside each point sprite instead —
 *   same pooled geometry, same draw call, hidden when dry.
 *
 * Ground truth: Mahendranagar Terai — no snow anywhere, no invented
 * species/places; all variation is seeded parametric character.
 */

export interface Rgb { r: number; g: number; b: number }

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => ({
  r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t),
});
const scaleRgb = (a: Rgb, k: number): Rgb => ({ r: a.r * k, g: a.g * k, b: a.b * k });

/** Pale dusty Terai haze the midday fog warms toward (sRGB-ish 0..1). */
export const HAZE_RGB: Rgb = { r: 0.902, g: 0.827, b: 0.659 }; // #e6d3a8
/** Twilight zenith: blue-grey overhead while the horizon is warm. */
export const TWILIGHT_ZENITH_RGB: Rgb = { r: 0.20, g: 0.29, b: 0.45 };

export interface SkyGradient { fog: Rgb; horizon: Rgb; zenith: Rgb; dusk: number }

/**
 * Fog / horizon / zenith colours for one sky state.
 * - horizon === fog exactly, so distant ground fades into the dome
 *   horizon with no seam at any hour.
 * - The dusty-haze pull is a midday effect: it fades out through
 *   dawn/dusk (fog takes the warm sky colour), under cloud (grey
 *   air, not dust), at night and in mono mode.
 * - Zenith deepens from the sky colour by day, swings blue-grey at
 *   twilight, and flattens toward the horizon under overcast (a
 *   cloud deck has almost no vertical gradient).
 */
export function skyGradient(
  skyIn: Rgb,
  sunDirYIn: number,
  nightIn: number,
  cloudIn: number,
  monoIn: number,
): SkyGradient {
  const sky: Rgb = {
    r: Number.isFinite(skyIn?.r) ? skyIn.r : 0.66,
    g: Number.isFinite(skyIn?.g) ? skyIn.g : 0.79,
    b: Number.isFinite(skyIn?.b) ? skyIn.b : 0.89,
  };
  const sunY = Number.isFinite(sunDirYIn) ? Math.min(1, Math.max(-1, sunDirYIn)) : 0.7;
  const night = clamp01(nightIn);
  const cloud = clamp01(cloudIn);
  const mono = clamp01(monoIn);
  // Twilight band: peaks with the sun on the horizon, gone by
  // sin(alt) ~0.35 (mid-morning) and deep night alike.
  const dusk = Math.exp(-(((sunY - 0.01) / 0.16) ** 2)) * (1 - night * 0.55);
  const hazeK = 0.38 * (1 - night) * (1 - mono) * (1 - dusk * 0.88) * (1 - cloud * 0.55);
  const fog = mixRgb(sky, HAZE_RGB, hazeK);
  let zenith = scaleRgb(sky, 0.78);
  // Twilight: overhead stays blue-grey while the horizon warms.
  const twi = mixRgb(TWILIGHT_ZENITH_RGB, scaleRgb(TWILIGHT_ZENITH_RGB, 0.35), night);
  zenith = mixRgb(zenith, twi, dusk * 0.95 * (1 - mono));
  // Overcast deck flattens the gradient toward the horizon colour.
  zenith = mixRgb(zenith, fog, cloud * 0.38 * (1 - night * 0.5));
  return { fog, horizon: { ...fog }, zenith, dusk };
}

/**
 * CPU mirror of the sky-shader moon terminator. `localX` is the
 * disc-local coordinate along the sun direction (-1 at the dark
 * limb, +1 at the sunward limb), `localY` across it; both in disc
 * radii. Lit where the terminator ellipse leaves the point sunward:
 * full moon (illum 1) lights the whole disc, new moon (0) none,
 * quarter (0.5) exactly the sunward half.
 */
export function moonDiscLit(localX: number, localY: number, illumIn: number): boolean {
  const illum = clamp01(illumIn);
  if (!Number.isFinite(localX) || !Number.isFinite(localY)) return false;
  if (localX * localX + localY * localY > 1) return false;
  // Terminator x at this y: ellipse semi-axis (1 - 2*illum) scaled
  // by the disc half-chord, so crescent/gibbous shapes bow correctly.
  const chord = Math.sqrt(Math.max(0, 1 - localY * localY));
  return localX > (1 - 2 * illum) * chord;
}

export interface CloudLobe { x: number; y: number; r: number; a: number }

/** Deterministic seeded lobes for one cloud-puff texture (unit space). */
export function cloudLobes(seedIn: number): CloudLobe[] {
  let seed = Number.isFinite(seedIn) ? Math.abs(Math.floor(seedIn)) % 2147483646 + 1 : 95;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const lobes: CloudLobe[] = [{ x: 0.5, y: 0.52, r: 0.34, a: 0.85 }];
  const n = 6 + Math.floor(rnd() * 4); // 6..9 satellite lobes
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 0.10 + rnd() * 0.24;
    lobes.push({
      x: Math.min(0.88, Math.max(0.12, 0.5 + Math.cos(ang) * dist)),
      y: Math.min(0.82, Math.max(0.18, 0.52 + Math.sin(ang) * dist * 0.62)),
      r: 0.13 + rnd() * 0.17,
      a: 0.32 + rnd() * 0.42,
    });
  }
  return lobes;
}

/** Per-puff value tint 0.82..1.0 (seeded; neighbours differ). */
export function cloudTint(seedIn: number): number {
  const s = Number.isFinite(seedIn) ? seedIn : 0;
  const h = Math.abs(Math.sin(s * 127.1 + 311.7) * 43758.5453) % 1;
  return 0.82 + h * 0.18;
}

/**
 * Rain streak sprite shaders. Each pooled point becomes a tapered
 * vertical streak (bright head, fading tail) skewed by wind slant;
 * fragments outside the streak discard, so rain reads as falling
 * streaks, not round dots. Opacity/tint/slant are uniforms driven
 * by CityScene from the weather channels; hidden entirely when dry.
 */
export const RAIN_VERTEX = `
uniform float uSize;
varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(1.0, -mv.z);
  gl_PointSize = clamp(uSize * 140.0 / dist, 2.0, 42.0);
  vFade = clamp(1.0 - dist / 130.0, 0.15, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

export const RAIN_FRAGMENT = `
uniform float uOpacity;
uniform float uSlant;
uniform vec3 uTint;
varying float vFade;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  // Wind slant skews the streak; width tapers toward the tail (top).
  float x = pc.x + pc.y * uSlant;
  float w = mix(0.055, 0.16, pc.y + 0.5);
  float core = 1.0 - smoothstep(w * 0.35, w, abs(x));
  float tail = smoothstep(-0.5, -0.18, pc.y) * (1.0 - smoothstep(0.28, 0.5, pc.y));
  float a = core * tail * uOpacity * vFade;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uTint, a);
}`;

/**
 * Shared moon-disc GLSL (stylised dome + real scattering sky):
 * terminator-cut disc (crescent/gibbous from the true illuminated
 * fraction and sun direction), soft limb, faint earthshine on the
 * dark side, and subtle maria mottling. `moonDiscLit` above is the
 * CPU mirror of the terminator test. Disc radius matches the
 * established slightly-oversized legibility disc (cos ~0.99955).
 */
export const MOON_DISC_GLSL = `
float moonDisc(vec3 d, vec3 moonDir, vec3 sunDir, float illum) {
  float md = dot(d, moonDir);
  float disc = smoothstep(0.99930, 0.99962, md);
  if (disc <= 0.001) return 0.0;
  vec3 tangent = d - moonDir * md;
  float tl = max(length(tangent), 1e-5);
  vec3 sunTan = sunDir - moonDir * dot(sunDir, moonDir);
  float sl = length(sunTan);
  vec3 sunAxis = sl > 1e-4 ? sunTan / sl : vec3(1.0, 0.0, 0.0);
  vec3 sideAxis = normalize(cross(moonDir, sunAxis));
  float discR = 0.0265; // ~sqrt(2*(1-0.99965)) rad, matches disc edge
  float lx = dot(tangent, sunAxis) / discR;
  float ly = dot(tangent, sideAxis) / discR;
  float chord = sqrt(max(0.0, 1.0 - ly * ly));
  float term = (1.0 - 2.0 * clamp(illum, 0.0, 1.0)) * chord;
  float lit = smoothstep(term - 0.06, term + 0.06, lx);
  float maria = 0.88 + 0.12 * sin(lx * 5.1 + ly * 3.7) * sin(ly * 6.3 - lx * 2.9);
  float limb = 0.82 + 0.18 * smoothstep(1.0, 0.55, length(vec2(lx, ly)));
  return disc * (lit * maria * limb + (1.0 - lit) * 0.045);
}`;
