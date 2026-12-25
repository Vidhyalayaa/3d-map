/**
 * REALISM ROADMAP item 9 — heat-haze distortion.
 *
 * Hot air shimmer rising off asphalt and rooftops at midday. A screen-space
 * refraction `ShaderPass`: it offsets the sampled UV by an animated, upward-
 * scrolling noise, confined to a horizontal band over the ground/horizon (where
 * hot surfaces sit — never the open sky), clamped to a couple of pixels so it
 * always reads as heat and never as a broken image, and faded with distance up
 * the frame. Gated to clear, hot midday: strongest with a high sun, off at
 * night / in rain / when cold, and off below high quality — so toggling it off
 * is pixel-identical.
 *
 * A depth-free band mask is used on purpose: the composer's MSAA target makes a
 * readable depth texture awkward, and the band + distance fade localises the
 * effect well enough for the subtle, "local only" look the brief asks for.
 * (Per-engine exhaust plumes would need per-vehicle screen positions — a
 * possible later extension; this delivers the asphalt/rooftop shimmer.)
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

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

const HEAT_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uIntensity; // 0 = off (pixel-identical)
  uniform float uAmp;       // max UV offset (≈ 2 px)
  varying vec2 vUv;
  void main() {
    if (uIntensity <= 0.001) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
    // Band mask: full over the ground/horizon (lower frame), zero in the sky
    // (upper frame). Heat rises from hot surfaces, not from open air above.
    float band = smoothstep(0.72, 0.48, vUv.y);
    if (band <= 0.0) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
    float t = uTime * 1.7;
    // Upward-scrolling shimmer: crossed sine lobes + a slower sway.
    float w1 = sin(vUv.y * 42.0 + t * 3.1 + sin(vUv.x * 31.0 + t) * 2.0);
    float w2 = sin(vUv.y * 24.0 - t * 2.3 + vUv.x * 19.0);
    vec2 off = vec2(w1 * 0.6 + w2 * 0.4, (w2 - w1) * 0.35) * uAmp * band * uIntensity;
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
      uAmp: { value: 0.0026 }, // ~2 px at 800 px tall
    },
    vertexShader:
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: HEAT_FRAGMENT,
  });
  pass.enabled = false;
  return pass;
}
