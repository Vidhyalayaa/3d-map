/**
 * REALISM ROADMAP item 9 — heat haze distortion.
 *
 * Hot air shimmer over sun-baked asphalt and rooftops at midday, modelled as
 * refraction through a heated boundary layer instead of a screen-wide wave:
 *
 * - **Convecting temperature field:** warm air rises under buoyancy (the noise
 *   field is advected upward, with a slow wind drift and a faster second
 *   octave that breaks the pattern up), so the air shimmers turbulently rather
 *   than the whole picture waving in unison.
 * - **Physical refraction:** hot air is less dense, so its refractive index is
 *   lower (∂n/∂T < 0) and light bends toward the cooler air. The sampled UV is
 *   offset along `-∇T`, taken from the analytic gradient of the temperature field.
 * - **Hot boundary layer only:** the optical path through the hot air is
 *   longest for rays grazing the hot ground, i.e. around the horizon line
 *   (`uHorizon`, derived from camera pitch + FOV). The band peaks at the
 *   horizon and falls off both up into the open sky and down toward the near
 *   road under the camera, which stays sharp.
 * - **Clamped:** the offset is clamped to ~1 px so it reads as heat and never
 *   as a broken image. Gated to clear, hot midday (`heatHazeIntensityFor`), off
 *   below high quality / on mobile, and the pass is skipped when intensity is 0
 *   so toggling it off is pixel-identical.
 *
 * A depth-free mask is used on purpose: the composer's MSAA target makes a
 * readable depth texture awkward, and the horizon-band mask localises the
 * effect to the hot boundary layer well enough for a subtle shimmer.
 */
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Heat-haze intensity 0..1 from sun elevation, night and rain. Pure/testable.
 * - Zero while the sun is low (no midday heat) or at night.
 * - Ramps up as the sun climbs, strongest near the midday zenith.
 * - Killed by rain (wet/cool air) and by night.
 */
export function heatHazeIntensityFor(sunY: number, night: number, rain = 0): number {
  // Needs a high sun: nothing below ~0.35 elevation, full by ~0.75.
  const heat = clamp01((sunY - 0.35) / 0.4);
  return clamp01(heat) * clamp01(1 - night) * clamp01(1 - rain * 1.2);
}

/**
 * Screen-space UV y of the horizon (0 = bottom, 1 = top) for a camera pitched
 * by `pitchRad` (positive = looking up) with vertical FOV `fovRad`. Pure.
 */
export function heatHazeHorizonUv(pitchRad: number, fovRad: number): number {
  const halfFov = Math.max(1e-3, fovRad * 0.5);
  const ndc = -Math.tan(pitchRad) / Math.tan(halfFov);
  return 0.5 + 0.5 * clamp(ndc, -1.5, 1.5);
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

const HEAT_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uIntensity; // 0 = off (pixel-identical)
  uniform float uAmp;       // max UV offset (≈ 1 px)
  uniform float uHorizon;  // screen UV y of the horizon (0 bottom, 1 top)
  uniform float uAspect;   // viewport width / height
  varying vec2 vUv;

  float hhHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  // Smooth value noise plus its analytic gradient: (value, d/dx, d/dy).
  vec3 hhNoiseGrad(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = hhHash(i);
    float b = hhHash(i + vec2(1.0, 0.0));
    float c = hhHash(i + vec2(0.0, 1.0));
    float d = hhHash(i + vec2(1.0, 1.0));
    float k1 = b - a;
    float k2 = c - a;
    float k3 = a - b - c + d;
    float n = a + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
    vec2 g = vec2((k1 + k3 * u.y) * du.x, (k2 + k3 * u.x) * du.y);
    return vec3(n, g);
  }
  // Buoyant temperature field in noise-cell space: the first octave rises
  // (advected toward +y in UV) and drifts with the wind, the faster second
  // octave breaks the plumes up into turbulence. Returns (temperature, ∂T/∂x, ∂T/∂y).
  vec3 hhTemp(vec2 p, float t) {
    vec2 q = p + vec2(t * 0.22, -t * 1.35);
    vec3 n1 = hhNoiseGrad(q);
    vec3 n2 = hhNoiseGrad(q * 2.3 + vec2(7.3 - t * 0.35, 2.1 - t * 2.10));
    return vec3(n1.x * 0.65 + n2.x * 0.35, n1.yz * 0.65 + n2.yz * 0.35 * 2.3);
  }

  void main() {
    if (uIntensity <= 0.001) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
    // Optical depth of the hot boundary layer along this view ray: strongest
    // where the ray grazes the hot ground at the horizon, fading up into the
    // sky and down toward the near road so neither region "waves".
    float d = vUv.y - uHorizon;
    float band = d > 0.0 ? exp(-d * 14.0) : exp(d * 5.0);
    band *= 1.0 - smoothstep(0.26, 0.62, abs(d));
    if (band <= 0.002) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
    // Refraction along the temperature gradient: light bends toward the cooler
    // (denser) air, so the UV offset is opposite ∇T.
    vec2 p = vec2(vUv.x * uAspect, vUv.y) * 18.0;
    vec2 grad = hhTemp(p, uTime).yz;
    float mag = length(grad);
    if (mag > 1.0) grad /= mag; // clamp: never offset more than uAmp
    vec2 off = -grad * vec2(1.0 / max(uAspect, 0.001), 1.0) * uAmp * band * uIntensity;
    gl_FragColor = texture2D(tDiffuse, vUv + off);
  }
`;

/** Build the heat-haze ShaderPass (starts disabled / zero intensity). */
export function makeHeatHazePass(): ShaderPass {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uAmp: { value: 0.0014 }, // ≈ 1.1 px at 800 px tall
      uHorizon: { value: 0.5 },
      uAspect: { value: 1.6 },
    },
    vertexShader:
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: HEAT_FRAGMENT,
  });
  pass.enabled = false;
  return pass;
}
