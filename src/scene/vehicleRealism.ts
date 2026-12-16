import * as THREE from 'three';

/**
 * ROUND 104 — vehicles must FEEL and LOOK real (user verdict on
 * R103: shader finish alone was not enough). Shared helpers for
 * the detailed models: physically-plausible material parameters
 * (dielectric clearcoat paint, dark glazing, real metal/rubber),
 * a soft contact shadow that grounds the vehicle on the road,
 * body heave/roll/pitch derived from suspension corners, tyre
 * squash under load, and eased door/trunk/wiper motion so parts
 * move like hinged metal instead of snapping.
 */

const finite = (v: number, fb = 0) => (Number.isFinite(v) ? v : fb);
export const clamp01 = (v: number) => Math.min(1, Math.max(0, finite(v)));

/** Car paint is a dielectric: near-zero metalness, clearcoat carries
 *  the reflection. R90/R103 matte paint (rough .44, clearcoat .32)
 *  read as dull plastic; real paint is a sharp clear layer over a
 *  slightly rough colour coat, with strong sky reflection. */
export const PAINT_PARAMS = {
  roughness: 0.30, metalness: 0.04, clearcoat: 1,
  clearcoatRoughness: 0.06, envMapIntensity: 1.55,
} as const;
/** Aircraft/helicopter painted metal: a little more metal, satin. */
export const AIRFRAME_PARAMS = {
  roughness: 0.36, metalness: 0.18, clearcoat: 0.7,
  clearcoatRoughness: 0.16, envMapIntensity: 1.25,
} as const;
/** Dark automotive glazing: dielectric, sharp sky reflection,
 *  interior dimly visible — pale translucent blue read as film. */
export const GLASS_PARAMS = {
  color: '#1d2c36', roughness: 0.05, metalness: 0, clearcoat: 1,
  clearcoatRoughness: 0.04, envMapIntensity: 1.7,
  transparent: true, opacity: 0.62, depthWrite: false,
  side: THREE.DoubleSide,
} as const;
export const CHROME_PARAMS = {
  color: '#d7dde2', roughness: 0.16, metalness: 0.95, envMapIntensity: 1.5,
} as const;
export const RUBBER_PARAMS = {
  color: '#101214', roughness: 0.94, metalness: 0, envMapIntensity: 0.35,
} as const;

let shadowTex: THREE.DataTexture | null = null;
/** Radial-gradient alpha texture (generated, no asset, no canvas). */
export function contactShadowTexture(): THREE.DataTexture {
  if (shadowTex) return shadowTex;
  const S = 64, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x / (S - 1)) * 2 - 1, dy = (y / (S - 1)) * 2 - 1;
    const r = Math.hypot(dx, dy);
    const a = Math.pow(Math.max(0, 1 - r), 1.7);
    const i = (y * S + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 8;
    data[i + 3] = Math.round(a * 255);
  }
  shadowTex = new THREE.DataTexture(data, S, S);
  shadowTex.needsUpdate = true;
  return shadowTex;
}

/**
 * Soft elliptical contact shadow under a detailed vehicle. The
 * shadow map is rendered on demand, so without this the player
 * vehicle floats on bright roads (traffic instancing has had a
 * contact quad since R6; the detailed models never did).
 */
export function addContactShadow(
  root: THREE.Object3D, width: number, length: number, opacity = 0.42,
): THREE.Mesh {
  const w = Math.max(0.2, finite(width, 1.8)) * 0.98; // inside footprint
  const l = Math.max(0.2, finite(length, 4)) * 0.99;
  const mat = new THREE.MeshBasicMaterial({
    map: contactShadowTexture(), transparent: true,
    opacity: clamp01(opacity), depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
  m.name = 'r104-contact-shadow';
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.02;
  m.renderOrder = 1;
  root.add(m);
  return m;
}

export interface BodyMotion { heave: number; roll: number; pitch: number }

/**
 * Body motion from suspension corner compression [FL,FR,RL,RR]
 * (metres, positive = compressed). Heave is the mean, roll from
 * left/right difference, pitch from front/rear — the body moves
 * opposite the wheels, which is what reads as weight transfer.
 * Bounded and hostile-input safe.
 */
export function bodyMotionFromSuspension(
  corners: readonly number[] | undefined, wheelbase = 2.7, track = 1.6,
): BodyMotion {
  const c = [0, 1, 2, 3].map((i) =>
    Math.min(0.22, Math.max(-0.12, finite(corners?.[i] ?? 0))));
  const mean = (c[0] + c[1] + c[2] + c[3]) / 4;
  const wb = Math.max(0.6, finite(wheelbase, 2.7));
  const tr = Math.max(0.4, finite(track, 1.6));
  const roll = Math.atan2((c[0] + c[2]) / 2 - (c[1] + c[3]) / 2, tr);
  const pitch = Math.atan2((c[2] + c[3]) / 2 - (c[0] + c[1]) / 2, wb);
  return {
    heave: Math.min(0.1, Math.max(-0.14, -mean * 0.72)),
    roll: Math.min(0.09, Math.max(-0.09, roll * 0.85)),
    pitch: Math.min(0.07, Math.max(-0.07, pitch * 0.85)),
  };
}

/** Tyre sidewall squash under corner load: scaleY < 1, bulge > 1. */
export function tyreSquash(corner: number): { scaleY: number; bulge: number } {
  const load = Math.min(0.22, Math.max(-0.05, finite(corner)));
  const s = load * 0.16;
  return { scaleY: 1 - s, bulge: 1 + s * 0.55 };
}

/** Frame-rate independent easing for hinged parts (doors, trunk). */
export function easeToward(cur: number, target: number, rate: number, dt: number): number {
  const c = Math.min(1e6, Math.max(-1e6, finite(cur)));
  const t = Math.min(1e6, Math.max(-1e6, finite(target)));
  const k = 1 - Math.exp(-Math.max(0, finite(rate, 6)) * Math.min(0.1, Math.max(0, finite(dt))));
  return k === 0 ? c : c + (t - c) * k; // R107 overflow x 0 = NaN
}

/** Engine idle shake amplitude (m): small at idle, grows with rpm
 *  and load, zero when off — a running engine visibly trembles. */
export function idleShake(engineOn: boolean, rpm01: number, speed: number): number {
  if (!engineOn) return 0;
  const rpm = clamp01(rpm01);
  const moving = Math.min(1, Math.abs(finite(speed)) / 6);
  return 0.0016 + rpm * 0.0035 * (1 - moving * 0.55);
}

/** Wiper sweep angle (rad) from rain amount and time; parked at 0. */
export function wiperAngle(rain: number, time: number): number {
  const r = clamp01(rain);
  if (r < 0.04) return 0;
  const rate = 0.55 + r * 1.15; // sweeps per second
  const phase = ((Math.max(0, finite(time)) * rate) % 1 + 1) % 1; // R107 negative time
  const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  return tri * tri * (3 - 2 * tri) * 1.85 * Math.min(1, r * 2.2);
}

/** R106 horizon reflection: real paint/glass mirror the bright
 *  horizon band on near-vertical panels and the sky on up-facing
 *  panels; flat uniform sheen was the remaining plastic tell.
 *  normalY -1..1, fresnel 0..1 -> reflection strength 0..1. */
export function horizonReflection(normalY: number, fresnel: number): number {
  const ny = Math.min(1, Math.max(-1, finite(normalY)));
  const fr = clamp01(fresnel);
  const band = Math.exp(-Math.pow((ny - 0.08) / 0.34, 2)); // horizon line
  const sky = Math.max(0, ny) ** 2;
  return clamp01(band * (0.35 + 0.65 * fr) * 0.8 + sky * (0.25 + 0.75 * fr) * 0.55);
}
/** R106 wheel-arch inner shadow: deepest at arch crown, easing to
 *  the lip; dist01 = distance from axle / arch radius. */
export function archShadow(dist01: number): number {
  const d = Math.min(1.2, Math.max(0, finite(dist01, 1)));
  return clamp01(0.85 * Math.pow(Math.max(0, 1 - d), 0.65));
}
/** R106 panel curvature shade: pressed-steel highlight rolling
 *  across panel height t 0..1, darker at both edges. */
export function panelShade(t: number): number {
  const x = clamp01(t);
  return 0.90 + 0.16 * Math.sin(x * Math.PI) ** 1.4;
}
