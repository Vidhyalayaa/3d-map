import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { visualUniforms } from './colorMode';
import { applyVehicleFinish } from './vehicleFinish';

/**
 * Ambient helicopter (Animation Round 1, user-requested "helicopter too" —
 * an experience feature for people exploring the map, NOT a realism claim:
 * a helicopter is not a verified regular sight over Mahendranagar, so this
 * is an explicit, user-approved exception to the ground-truth-only rule.
 * Neutral unmarked livery — no airline/army markings, logos or text).
 *
 * One merged mesh = ONE draw call. Body, main rotor and tail rotor are a
 * single geometry; a per-vertex `rotor` tag (0 body / 1 main / 2 tail) lets
 * the vertex shader spin both rotors around their pivots from one uniform
 * angle (tail at 5.1× the main rate, like the real gearing).
 *
 * Flight: a smooth, wide, gently lobed circuit over the town at ~85 m —
 * well above every rooftop, low enough to watch from street level. Speed
 * eases toward cruise, the body banks into turns and pitches slightly
 * nose-down at speed. The circuit is centred on the bazaar (recognizable
 * streets below) and sized from the world bounds, so it works in the
 * snapshot, the demo and the streamed district alike.
 *
 * Local forward is -Z (the player-vehicle convention), tail at +Z, metres.
 */

const MAIN_PIVOT: [number, number] = [0, -0.1]; // (x, z) of the mast
const MAIN_Y = 1.32;
const TAIL_PIVOT: [number, number] = [0.62, 4.95]; // (y, z) of the tail rotor hub
const TAIL_RATIO = 5.1;
/** Main rotor speed: 5 rev/s (a light helicopter turns ~350 rpm). */
export const ROTOR_RAD_PER_S = Math.PI * 2 * 5;

type Part = { geo: THREE.BufferGeometry; color: string; rotor: number };

function finish(p: Part): THREE.BufferGeometry {
  const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
  const n = g.getAttribute('position').count;
  const c = new THREE.Color(p.color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('rotor', new THREE.BufferAttribute(new Float32Array(n).fill(p.rotor), 1));
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const ball = (sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.SphereGeometry(1, 18, 12).scale(sx, sy, sz).translate(x, y, z); // R104 smooth shell (12x8 faceted)
const cyl = (rTop: number, rBot: number, len: number, x: number, y: number, z: number, rx = 0, rz = 0): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rTop, rBot, len, 12).rotateX(rx).rotateZ(rz).translate(x, y, z);

const IVORY = '#e8e6df', GREY = '#9aa0a6', DARK = '#2c3138', GLASS = '#1c2b38', SKID = '#3a4046';

/** Merged helicopter geometry (body + both rotors, tagged). ~900 triangles. */
export function buildHelicopterGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    // Fuselage + glazing + engine cowling.
    { geo: ball(0.95, 0.85, 1.9, 0, 0, -0.3), color: IVORY, rotor: 0 },
    { geo: ball(0.78, 0.58, 0.95, 0, 0.16, -1.55), color: GLASS, rotor: 0 },
    { geo: box(0.9, 0.35, 1.6, 0, 0.78, 0.25), color: GREY, rotor: 0 },
    // Tail boom (tapered, slight rise), fin and stabilizer.
    { geo: cyl(0.1, 0.28, 3.9, 0, 0.4, 3.05, Math.PI / 2 - 0.08), color: IVORY, rotor: 0 },
    { geo: box(0.06, 1.15, 0.75, 0, 0.75, 4.85), color: GREY, rotor: 0 },
    { geo: box(1.7, 0.05, 0.42, 0, 0.52, 4.15), color: GREY, rotor: 0 },
    // Skids: two tubes + four struts.
    { geo: box(0.07, 0.07, 3.3, -0.85, -1.28, -0.25), color: SKID, rotor: 0 },
    { geo: box(0.07, 0.07, 3.3, 0.85, -1.28, -0.25), color: SKID, rotor: 0 },
    { geo: box(0.06, 0.85, 0.06, -0.62, -0.95, -1.15), color: SKID, rotor: 0 },
    { geo: box(0.06, 0.85, 0.06, 0.62, -0.95, -1.15), color: SKID, rotor: 0 },
    { geo: box(0.06, 0.85, 0.06, -0.62, -0.95, 0.75), color: SKID, rotor: 0 },
    { geo: box(0.06, 0.85, 0.06, 0.62, -0.95, 0.75), color: SKID, rotor: 0 },
    // Mast.
    { geo: cyl(0.07, 0.07, 0.55, MAIN_PIVOT[0], 1.05, MAIN_PIVOT[1]), color: DARK, rotor: 0 },
    // Main rotor: hub + 4 blades (tag 1, spins around the mast in the shader).
    { geo: cyl(0.16, 0.18, 0.14, MAIN_PIVOT[0], MAIN_Y, MAIN_PIVOT[1]), color: DARK, rotor: 1 },
    { geo: box(9.0, 0.03, 0.3, MAIN_PIVOT[0], MAIN_Y, MAIN_PIVOT[1]), color: DARK, rotor: 1 },
    { geo: box(0.3, 0.03, 9.0, MAIN_PIVOT[0], MAIN_Y, MAIN_PIVOT[1]), color: DARK, rotor: 1 },
    // Tail rotor: hub + 2 blades in the YZ plane (tag 2, spins around X).
    { geo: cyl(0.07, 0.07, 0.16, 0.12, TAIL_PIVOT[0], TAIL_PIVOT[1], 0, Math.PI / 2), color: DARK, rotor: 2 },
    { geo: box(0.04, 1.15, 0.15, 0.12, TAIL_PIVOT[0], TAIL_PIVOT[1]), color: DARK, rotor: 2 },
    // Animation Round 2: rotor blur discs (tags 3/4) — translucent via
    // screen-door dithering in the fragment shader, fading in with rotor
    // speed (uDisc). Same merged mesh, same single draw call.
    { geo: new THREE.CircleGeometry(4.5, 24).rotateX(-Math.PI / 2).translate(MAIN_PIVOT[0], MAIN_Y, MAIN_PIVOT[1]), color: '#3a4046', rotor: 3 },
    { geo: new THREE.CircleGeometry(0.62, 16).rotateY(Math.PI / 2).translate(0.12, TAIL_PIVOT[0], TAIL_PIVOT[1]), color: '#3a4046', rotor: 4 },
    // R104 airframe detail: engine intake + exhausts, pitot, wire
    // cutters, skid cross-tubes, stabilizer endplates, door handles,
    // landing-light housing, tail fin tip. Neutral livery kept.
    { geo: box(0.62, 0.16, 0.5, 0, 0.98, -0.35), color: DARK, rotor: 0 },
    { geo: cyl(0.09, 0.11, 0.42, -0.34, 0.82, 0.95, Math.PI / 2), color: DARK, rotor: 0 },
    { geo: cyl(0.09, 0.11, 0.42, 0.34, 0.82, 0.95, Math.PI / 2), color: DARK, rotor: 0 },
    { geo: cyl(0.015, 0.015, 0.55, 0.45, -0.25, -2.35, Math.PI / 2), color: GREY, rotor: 0 },
    { geo: box(0.04, 0.34, 0.3, 0, 1.02, -1.55), color: DARK, rotor: 0 },
    { geo: box(0.04, 0.3, 0.26, 0, -1.02, -1.5), color: DARK, rotor: 0 },
    { geo: cyl(0.035, 0.035, 1.78, 0, -1.08, -1.15, 0, Math.PI / 2), color: SKID, rotor: 0 },
    { geo: cyl(0.035, 0.035, 1.78, 0, -1.08, 0.75, 0, Math.PI / 2), color: SKID, rotor: 0 },
    { geo: box(0.05, 0.34, 0.4, -0.85, 0.6, 4.15), color: GREY, rotor: 0 },
    { geo: box(0.05, 0.34, 0.4, 0.85, 0.6, 4.15), color: GREY, rotor: 0 },
    { geo: box(0.03, 0.04, 0.24, -0.96, -0.05, -0.35), color: DARK, rotor: 0 },
    { geo: box(0.03, 0.04, 0.24, 0.96, -0.05, -0.35), color: DARK, rotor: 0 },
    { geo: cyl(0.09, 0.09, 0.08, 0, -0.78, -1.95, Math.PI / 2), color: GREY, rotor: 0 },
    { geo: box(0.07, 0.22, 0.5, 0, 1.38, 4.9), color: DARK, rotor: 0 },
  ];
  return mergeGeometries(parts.map(finish))!;
}

/**
 * Material whose vertex shader spins the tagged rotor vertices.
 * Animation Round 2: the fragment shader dithers the blur discs (tags 3/4)
 * in as the rotor spools up (`uDisc` 0→1) and fades the solid blades out
 * by the same factor, so at full speed the rotors read as translucent
 * blur discs instead of strobing blades — still one opaque draw call
 * (screen-door transparency needs no sorting).
 */
export function helicopterMaterial(): { material: THREE.MeshStandardMaterial; rotor: { value: number }; disc: { value: number } } {
  const rotor = { value: 0 };
  const disc = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.36, metalness: 0.18, envMapIntensity: 1.25 }); // R104 satin airframe (Lambert flat)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRotor = rotor;
    shader.uniforms.uDisc = disc;
    // ROUND 96: live sky for the glazing fresnel (shared uniform,
    // mono-adjusted; was flat dark vertex colour at every hour).
    shader.uniforms.uHeliSky = visualUniforms.uSkyZenith;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uRotor;\nattribute float rotor;\nvarying float vRotor;\nvarying vec3 vLocal;\nvarying vec3 vHeliN;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRotor = rotor;
        vLocal = position;
        vHeliN = normalize(normalMatrix * normal);
        if (rotor > 0.5 && rotor < 1.5) {
          float rc = cos(uRotor), rs = sin(uRotor);
          vec2 rp = vec2(transformed.x - ${MAIN_PIVOT[0].toFixed(2)}, transformed.z - ${MAIN_PIVOT[1].toFixed(2)});
          transformed.x = ${MAIN_PIVOT[0].toFixed(2)} + rp.x * rc - rp.y * rs;
          transformed.z = ${MAIN_PIVOT[1].toFixed(2)} + rp.x * rs + rp.y * rc;
        } else if (rotor > 1.5 && rotor < 2.5) {
          float ta = uRotor * ${TAIL_RATIO.toFixed(1)};
          float tc = cos(ta), ts = sin(ta);
          vec2 tp = vec2(transformed.y - ${TAIL_PIVOT[0].toFixed(2)}, transformed.z - ${TAIL_PIVOT[1].toFixed(2)});
          transformed.y = ${TAIL_PIVOT[0].toFixed(2)} + tp.x * tc - tp.y * ts;
          transformed.z = ${TAIL_PIVOT[1].toFixed(2)} + tp.x * ts + tp.y * tc;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDisc;\nuniform vec3 uHeliSky;\nvarying float vRotor;\nvarying vec3 vLocal;\nvarying vec3 vHeliN;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vRotor < 0.5) {
          // R96 airframe close-up (shader-only, neutral livery kept,
          // no markings): glazing fresnel to the live sky, cabin
          // door shut-lines + window band edge on the flanks,
          // exhaust soot behind the cowling, belly grime gradient.
          float heliFres = pow(1.0 - abs(dot(normalize(vHeliN), normalize(vViewPosition))), 3.0);
          if (diffuseColor.b > diffuseColor.r * 2.0 && diffuseColor.r < 0.05) {
            diffuseColor.rgb = mix(diffuseColor.rgb, uHeliSky * 0.55, 0.18 + 0.62 * heliFres);
          } else {
            float flank = step(0.45, abs(vLocal.x)) * step(-2.1, vLocal.z) * step(vLocal.z, 0.7)
              * step(-0.85, vLocal.y) * step(vLocal.y, 0.85);
            float doorSeam = flank * max(
              1.0 - smoothstep(0.0, 0.02, abs(vLocal.z + 1.15)),
              max(1.0 - smoothstep(0.0, 0.02, abs(vLocal.z - 0.05)),
                  1.0 - smoothstep(0.0, 0.02, abs(vLocal.y + 0.62))));
            diffuseColor.rgb *= 1.0 - 0.28 * doorSeam;
            float soot = smoothstep(0.55, 0.95, vLocal.y) * smoothstep(0.2, 0.9, vLocal.z)
              * (1.0 - smoothstep(1.4, 2.6, vLocal.z)) * step(abs(vLocal.x), 0.5);
            diffuseColor.rgb *= 1.0 - 0.22 * soot;
            diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - smoothstep(-1.3, -0.35, vLocal.y));
          }
        }`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vRotor > 0.5) {
          float dith = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          if (vRotor > 2.5) {
            float rr = vRotor < 3.5
              ? length(vLocal.xz - vec2(${MAIN_PIVOT[0].toFixed(2)}, ${MAIN_PIVOT[1].toFixed(2)})) / 4.5
              : length(vLocal.yz - vec2(${TAIL_PIVOT[0].toFixed(2)}, ${TAIL_PIVOT[1].toFixed(2)})) / 0.62;
            // R96 rotor-blur density: blades sweep more material
            // near the tip and the disc edge feathers out — the
            // uniform disc read as a solid frisbee with a hard rim.
            float discDensity = uDisc * (0.18 + 0.62 * smoothstep(0.12, 0.92, rr))
              * smoothstep(1.0, 0.90, rr);
            if (dith > discDensity) discard;
          } else if (dith < uDisc * 0.75) {
            discard;
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => 'ambient-helicopter-r104';
  // R103 finish chains the R96 patch (dust/mud/wet tone; Lambert colour-only).
  applyVehicleFinish(material, 'paint', 131, 1.3);
  return { material, rotor, disc };
}

/**
 * Pure flight model for the ambient circuit (no scene dependencies, so it
 * is unit-testable). A gently lobed loop around `centre`; speed eases
 * toward cruise; bank follows the turn; pitch follows speed and climb.
 */
export class HelicopterFlight {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  bank = 0;
  pitch = 0;
  speed = 0;
  rotorAngle = 0;
  /** Animation Round 2: rotor speed (rad/s), spooling up from rest so the
   *  blur discs can fade in with it instead of popping on. */
  rotorSpeed = 0;
  private theta = 0;
  private prevYaw = 0;
  private prevY = 0;

  constructor(
    private readonly centre: [number, number],
    readonly radius: number,
    readonly altitude = 85,
    readonly cruise = 22,
  ) {
    this.place(0);
    this.prevYaw = this.yaw;
    this.prevY = this.pos.y;
  }

  /** Loop radius at an angle: a wide circuit with gentle lobes so the
   *  flight crosses different streets instead of a perfect circle. */
  private radiusAt(theta: number): number {
    // Gentle lobes only: stronger modulation makes the heading wobble
    // backwards at the lobe inflections (the helicopter would bank the
    // wrong way for a moment). At this amplitude the heading — and so the
    // bank — stays one-signed all the way around.
    return this.radius * (1 + 0.1 * Math.sin(2 * theta + 0.7) + 0.03 * Math.sin(3 * theta));
  }

  private pointAt(theta: number, out: THREE.Vector3): void {
    const r = this.radiusAt(theta);
    out.set(
      this.centre[0] + r * Math.cos(theta),
      this.altitude + 8 * Math.sin(2 * theta + 1.3) + 4 * Math.sin(5 * theta),
      this.centre[1] + r * Math.sin(theta),
    );
  }

  private place(theta: number): void {
    this.pointAt(theta, this.pos);
    const ahead = new THREE.Vector3();
    this.pointAt(theta + 0.01, ahead);
    const vx = ahead.x - this.pos.x, vz = ahead.z - this.pos.z;
    // Mesh forward is -Z: yaw aligns -Z with the velocity.
    this.yaw = Math.atan2(-vx, -vz);
  }

  /** Blur-disc opacity 0–1: follows the rotor spool-up (Animation Round 2). */
  get discAlpha(): number {
    return THREE.MathUtils.clamp(this.rotorSpeed / ROTOR_RAD_PER_S, 0, 1);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    // Spool the rotor up over ~3 s (10 rad/s²), then hold full speed.
    this.rotorSpeed = Math.min(ROTOR_RAD_PER_S, this.rotorSpeed + 10 * dt);
    this.rotorAngle += this.rotorSpeed * dt;
    // Ease toward cruise (gentle 3 m/s²) — no sudden speed changes.
    const limit = 3 * dt;
    this.speed += Math.max(-limit, Math.min(limit, this.cruise - this.speed));
    // Advance along the loop by arc length (derivative magnitude).
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    this.pointAt(this.theta, a);
    this.pointAt(this.theta + 0.01, b);
    const deriv = Math.max(1, a.distanceTo(b) / 0.01);
    this.theta += (this.speed / deriv) * dt;
    this.place(this.theta);
    // Bank into the turn from the actual yaw rate; pitch nose-down at speed.
    let dyaw = this.yaw - this.prevYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw <= -Math.PI) dyaw += Math.PI * 2;
    const yawRate = dyaw / dt;
    const bankTarget = THREE.MathUtils.clamp(Math.atan2(this.speed * yawRate, 9.81), -0.4, 0.4);
    this.bank = THREE.MathUtils.damp(this.bank, bankTarget, 2.5, dt);
    const climb = (this.pos.y - this.prevY) / dt;
    const pitchTarget = -0.09 * (this.speed / this.cruise) + THREE.MathUtils.clamp(climb * 0.02, -0.05, 0.08);
    this.pitch = THREE.MathUtils.damp(this.pitch, pitchTarget, 2.5, dt);
    this.prevYaw = this.yaw;
    this.prevY = this.pos.y;
  }
}

/** The scene object: one mesh, updated per frame from the flight model. */
export class AmbientHelicopter {
  readonly mesh: THREE.Mesh;
  readonly flight: HelicopterFlight;
  private readonly rotor: { value: number };
  private readonly disc: { value: number };

  constructor(centre: [number, number], radius: number, altitude = 85) {
    this.flight = new HelicopterFlight(centre, radius, altitude);
    const { material, rotor, disc } = helicopterMaterial();
    this.rotor = rotor;
    this.disc = disc;
    this.mesh = new THREE.Mesh(buildHelicopterGeometry(), material);
    this.mesh.name = 'ambient-helicopter';
    this.mesh.rotation.order = 'YXZ';
    // Shadow maps render on demand — a moving helicopter must not cast
    // (same rule as the traffic vehicles).
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.update(0);
  }

  update(dt: number): void {
    this.flight.update(dt);
    this.mesh.position.copy(this.flight.pos);
    this.mesh.rotation.set(this.flight.pitch, this.flight.yaw, this.flight.bank);
    this.rotor.value = this.flight.rotorAngle;
    this.disc.value = this.flight.discAlpha;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
