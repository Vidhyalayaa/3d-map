/**
 * REALISM ROADMAP item 11 — motion blur (camera-velocity subset).
 *
 * The strict brief asks for *per-object* blur (only wheels, vehicles, running
 * people and the river surface blur; buildings/trees/ground stay sharp). That
 * needs a per-object velocity buffer, which this instanced/streamed renderer
 * does not produce, and a readable depth buffer, which the MSAA composer target
 * makes awkward. The agreed subset is **camera-velocity blur**: the whole frame
 * blurs along the direction the camera is moving/turning and zoom-blurs when
 * flying forward, and is sharp when the camera is still. This reads correctly in
 * drive / helicopter / jet / fast-run, costs one cheap screen-space pass, and is
 * honest about what it is (it blurs the world under camera motion, not moving
 * objects against a static camera).
 *
 * The parameter maths are pure and unit-tested; the pass is disabled (zero cost)
 * when the camera is near-still, under prefers-reduced-motion, or below high
 * quality.
 */
import { Vector2 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface MotionBlurParams {
  /** Screen-space (UV) blur vector from yaw/pitch rotation. */
  x: number;
  y: number;
  /** Radial zoom-blur amount from forward speed. */
  zoom: number;
  /** Overall strength 0..1; 0 means the pass should be disabled. */
  amount: number;
}

export interface MotionBlurOpts {
  /** Gain from screen-space look-rotation delta to UV blur. */
  rotGain?: number;
  /** Gain from forward speed (m/s) to zoom-blur. */
  zoomGain?: number;
  /** Max UV blur magnitude (clamp so it never smears to mush). */
  maxBlur?: number;
  /** Max zoom-blur. */
  maxZoom?: number;
  /** Below this combined magnitude the blur is off (dead-zone). */
  deadZone?: number;
  /** prefers-reduced-motion → always off. */
  reducedMotion?: boolean;
}

/**
 * Compute motion-blur parameters from this frame's camera motion. Pure.
 * @param screenDx look-rotation this frame projected on the camera right axis
 * @param screenDy look-rotation this frame projected on the camera up axis
 * @param forwardSpeed metres/second along the view direction
 */
export function motionBlurParams(
  screenDx: number,
  screenDy: number,
  forwardSpeed: number,
  opts: MotionBlurOpts = {},
): MotionBlurParams {
  const rotGain = opts.rotGain ?? 1.4;
  const zoomGain = opts.zoomGain ?? 0.0016;
  const maxBlur = opts.maxBlur ?? 0.018;
  const maxZoom = opts.maxZoom ?? 0.012;
  const deadZone = opts.deadZone ?? 0.0006;
  if (opts.reducedMotion) return { x: 0, y: 0, zoom: 0, amount: 0 };

  // World moves opposite the look rotation on screen.
  let bx = -screenDx * rotGain;
  let by = -screenDy * rotGain;
  const mag = Math.hypot(bx, by);
  if (mag > maxBlur) {
    const s = maxBlur / mag;
    bx *= s;
    by *= s;
  }
  const zoom = clamp(Math.abs(forwardSpeed) * zoomGain, 0, maxZoom) * Math.sign(forwardSpeed || 1);

  const combined = Math.hypot(bx, by) + Math.abs(zoom);
  if (combined < deadZone) return { x: 0, y: 0, zoom: 0, amount: 0 };
  // Ramp strength in over the dead-zone so blur fades in smoothly.
  const amount = clamp((combined - deadZone) / (maxBlur * 0.5), 0, 1);
  return { x: bx, y: by, zoom, amount };
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

const MOTION_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uBlur;    // UV blur vector (already scaled by strength)
  uniform float uZoom;   // radial zoom-blur (already scaled by strength)
  uniform float uAmount; // 0 = off
  varying vec2 vUv;
  const int TAPS = 9;
  void main() {
    if (uAmount <= 0.001) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
    vec2 toCenter = vec2(0.5) - vUv; // focus of expansion = screen centre
    vec4 sum = vec4(0.0);
    for (int i = 0; i < TAPS; i++) {
      float t = float(i) / float(TAPS - 1) - 0.5; // -0.5 .. 0.5
      vec2 off = (uBlur + toCenter * uZoom) * t;
      sum += texture2D(tDiffuse, vUv + off);
    }
    gl_FragColor = sum / float(TAPS);
  }
`;

/** Build the motion-blur ShaderPass (starts disabled). */
export function makeMotionBlurPass(): ShaderPass {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uBlur: { value: new Vector2(0, 0) },
      uZoom: { value: 0 },
      uAmount: { value: 0 },
    },
    vertexShader:
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: MOTION_FRAGMENT,
  });
  pass.enabled = false;
  return pass;
}
