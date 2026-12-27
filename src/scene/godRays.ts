/**
 * REALISM ROADMAP item 10 — god rays (crepuscular / volumetric sun shafts).
 *
 * Screen-space radial light scattering (the classic GPU Gems 3 approach): from
 * each pixel we march toward the sun's projected screen position and accumulate
 * the scene's luminance with an exponential decay. Bright sky near the sun casts
 * shafts; dark building/tree/bridge silhouettes contribute little, so they
 * occlude the beams for free — no depth buffer needed (the composer's MSAA
 * target makes a depth texture awkward). Runs as a ShaderPass on the bloomed
 * HDR scene, so the shafts bloom and tone-map naturally.
 *
 * The sun-projection and intensity maths are pure and unit-tested; the pass is
 * disabled (zero cost) whenever the sun is down, behind the camera, off screen,
 * or washed out by night/heavy rain.
 */
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface SunScreen {
  /** Sun position in UV space (0..1), valid only when onScreen. */
  x: number;
  y: number;
  /** Sun is in front of the camera and inside the viewport. */
  onScreen: boolean;
}

const _clip = new THREE.Vector4();

/**
 * Project the sun (a direction, treated as infinitely far) to screen UV using
 * the camera. Pure given camera matrices + sun direction. Because the sun is at
 * infinity we project the *direction* (w = 0) through view·projection and use
 * the clip-space w to tell front from behind — projecting a finite point far
 * along the ray would fall beyond the far plane and misreport as behind.
 * `onScreen` is false when the sun is behind the camera or outside a small
 * margin around the frame.
 */
export function sunScreenPosition(camera: THREE.Camera, sunDir: THREE.Vector3): SunScreen {
  _clip.set(sunDir.x, sunDir.y, sunDir.z, 0)
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4((camera as THREE.PerspectiveCamera).projectionMatrix);
  if (_clip.w <= 1e-6) return { x: 0.5, y: 0.5, onScreen: false }; // behind the camera
  const x = (_clip.x / _clip.w) * 0.5 + 0.5;
  const y = (_clip.y / _clip.w) * 0.5 + 0.5;
  const onScreen = x > -0.3 && x < 1.3 && y > -0.3 && y < 1.3;
  return { x, y, onScreen };
}

/**
 * God-ray intensity 0..1 from sun elevation, night and rain. Pure/testable.
 * - Zero while the sun is at or below the horizon.
 * - Strongest with a low sun (long raking shafts), tapering as it climbs high.
 * - Killed by night and strongly damped by rain/overcast.
 */
export function godRayIntensityFor(sunY: number, night: number, rain = 0): number {
  if (sunY <= 0.02) return 0;
  // Low-sun bias: peak around sunY≈0.12, ease off toward midday.
  const lowSun = Math.exp(-Math.pow((sunY - 0.12) / 0.33, 2));
  const base = 0.35 + 0.65 * lowSun; // keep some shafts even near noon
  return clamp01(base) * clamp01(1 - night) * clamp01(1 - rain * 0.9);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

const GODRAY_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uSun;        // sun screen UV
  uniform vec3 uTint;       // sun colour
  uniform float uIntensity; // 0 = off
  uniform float uDensity;   // march length scale
  uniform float uDecay;     // per-step falloff
  uniform float uWeight;    // per-sample weight
  uniform float uExposure;  // overall shaft exposure
  varying vec2 vUv;
  const int SAMPLES = 36;
  void main() {
    vec4 scene = texture2D(tDiffuse, vUv);
    if (uIntensity <= 0.001) { gl_FragColor = scene; return; }
    vec2 texCoord = vUv;
    vec2 deltaTex = (vUv - uSun) * (uDensity / float(SAMPLES));
    float illum = 1.0;
    vec3 shaft = vec3(0.0);
    for (int i = 0; i < SAMPLES; i++) {
      texCoord -= deltaTex;
      vec3 s = texture2D(tDiffuse, texCoord).rgb;
      // Weight by luminance so only bright sky near the sun streaks; dark
      // silhouettes (buildings, trees) contribute little → they occlude.
      float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
      shaft += s * lum * illum * uWeight;
      illum *= uDecay;
    }
    shaft *= uExposure * uIntensity;
    // Fade the whole effect out toward the screen edges away from the sun so it
    // never brightens a far corner; strongest around the sun itself.
    float d = distance(vUv, uSun);
    float radial = clamp(1.0 - d * 0.45, 0.0, 1.0);
    gl_FragColor = vec4(scene.rgb + shaft * uTint * radial, scene.a);
  }
`;

/** Build the god-rays ShaderPass (starts disabled / zero intensity). */
export function makeGodRaysPass(): ShaderPass {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uSun: { value: new THREE.Vector2(0.5, 0.8) },
      uTint: { value: new THREE.Color('#fff2d6') },
      uIntensity: { value: 0 },
      uDensity: { value: 0.85 },
      uDecay: { value: 0.95 },
      uWeight: { value: 0.11 },
      uExposure: { value: 1.1 },
    },
    vertexShader:
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: GODRAY_FRAGMENT,
  });
  pass.enabled = false;
  return pass;
}
