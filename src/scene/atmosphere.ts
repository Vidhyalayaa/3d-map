/**
 * REALISM ROADMAP item 8 — volumetric atmosphere.
 *
 * Morning river fog / Chure-hill mist that reacts to the sun and the time of
 * day: it is thick while the sun is low at dawn, burns off as the sun climbs,
 * returns gently at dusk, and thickens with weather fog. Rendered as a layer
 * of soft, camera-facing (Y-billboard) sheets that sit low to the ground and
 * drift with the wind, so walking or driving through it reads as real volume
 * rather than one flat sprite. Mirrors the existing cloud/dust layer pattern
 * (focus-centred, wind drift, wrap-around) so it reuses streaming and pooling.
 *
 * The density/tint maths are pure and unit-tested; the GPU layer is built
 * lazily on first use so it costs nothing until atmosphere is actually wanted.
 */
import * as THREE from 'three';

/** Number of mist sheets in the pooled layer. Kept low: each sheet is a large
 * transparent quad, so overdraw (not count) is the cost — a handful of wide,
 * well-spaced sheets read as a fog bank far more cheaply than a dense cloud. */
export const MIST_SHEETS = 22;
/** Radius (m) around the focus the sheets scatter within. */
export const MIST_RADIUS = 300;
/** Minimum distance (m) a sheet keeps from the camera: closer sheets are faded
 * out so a single quad never fills the screen (kills overdraw spikes). */
export const MIST_NEAR = 30;

/**
 * Mist density 0..1 from the sun's vertical direction component, night factor
 * and weather fog. Pure so it can be unit-tested and reused by the bench.
 *
 * - Peaks when the sun is just above/at the horizon (dawn & dusk raking light),
 *   where `sunY` ≈ 0..0.12 — classic radiation/valley fog.
 * - Falls off to a thin haze as the sun climbs (sunY → 1): the fog "burns off".
 * - Deep night keeps a modest cool mist (not zero) so river valleys never go
 *   perfectly clear, but never as thick as the dawn bloom.
 * - Weather fog adds on top and is the floor in storms.
 */
export function mistDensityFor(sunY: number, night: number, weatherFog = 0): number {
  const s = clamp01(sunY);
  // Dawn/dusk bloom: a smooth bump centred on the horizon (raw sunY, so it
  // decays both as the sun climbs and as it sinks well below the horizon).
  const horizonBloom = Math.exp(-(sunY * sunY) / (2 * 0.16 * 0.16));
  // Daytime residual haze once the sun is well up.
  const dayHaze = 0.08 * (1 - s);
  // Night keeps a calm valley mist, strongest in the dead of night.
  const nightMist = 0.22 * clamp01(night);
  const base = Math.max(horizonBloom * 0.85, dayHaze, nightMist);
  // Weather fog lifts the whole thing and sets a floor.
  return clamp01(Math.max(base, clamp01(weatherFog)) * 0.9 + clamp01(weatherFog) * 0.3);
}

/**
 * Tint a mist sheet: cool blue-grey base, warmed toward the sun colour when the
 * sun is low (sodium-warm dawn fog), dimmed at night. Writes into `out`.
 */
export function mistTint(out: THREE.Color, sunColor: THREE.Color, sunY: number, night: number): THREE.Color {
  const s = clamp01(sunY);
  // Low sun → warm; high sun → neutral pale.
  const warm = Math.max(0, 0.6 - s * 1.4);
  out.set('#c6d2dc'); // cool dawn grey-blue
  out.lerp(sunColor, warm * 0.5);
  out.lerp(new THREE.Color('#2b3444'), clamp01(night) * 0.7);
  return out;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

interface MistSheet {
  x: number;
  y: number;
  z: number;
  scale: number;
  phase: number;
  lift: number;
}

/**
 * Pooled ground-mist layer. Build once, drive every frame from the scene's
 * sun/weather state. All sheets share one soft wispy texture and one draw call.
 */
export class GroundMist {
  readonly mesh: THREE.InstancedMesh;
  private sheets: MistSheet[] = [];
  private mat: THREE.MeshBasicMaterial;
  private tmpColor = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private time = 0;

  constructor(seed = 823) {
    const tex = wispTexture();
    const geo = new THREE.PlaneGeometry(1, 1); // upright sheet, Y-billboarded each frame
    this.mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      color: '#c6d2dc',
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MIST_SHEETS);
    this.mesh.name = 'ground-mist';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    // Deterministic scatter (seeded LCG — no spawn RNG touched).
    let s = seed >>> 0;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0xffffffff);
    for (let i = 0; i < MIST_SHEETS; i++) {
      // Minimum ring radius so no sheet ever sits on top of the camera and
      // blends across the whole screen (the overdraw/frame-spike killer).
      const r = MIST_NEAR + Math.sqrt(rnd()) * (MIST_RADIUS - MIST_NEAR);
      const a = rnd() * Math.PI * 2;
      this.sheets.push({
        x: Math.cos(a) * r,
        y: 0.6 + rnd() * 2.6,
        z: Math.sin(a) * r,
        scale: 24 + rnd() * 40,
        phase: rnd() * Math.PI * 2,
        lift: 0.3 + rnd() * 1.0,
      });
    }
  }

  /**
   * @param density  mistDensityFor(...) result, 0..1
   * @param focus    world point the layer centres on (player/camera target)
   * @param camera   for Y-billboarding the sheets toward the viewer
   * @param windDrift per-second x/z drift (reuse cloudDrift)
   */
  update(
    dt: number,
    density: number,
    focus: THREE.Vector3,
    camera: THREE.Camera,
    sunColor: THREE.Color,
    sunY: number,
    night: number,
    windDrift: { x: number; z: number },
  ): void {
    if (density <= 0.02) {
      this.mesh.visible = false;
      return;
    }
    this.time += dt;
    this.mesh.visible = true;
    this.mat.opacity = Math.min(0.62, density * 0.78);
    mistTint(this.tmpColor, sunColor, sunY, night);
    this.mat.color.copy(this.tmpColor);
    // Bearing from each sheet to the camera (Y-billboard): sheets stay upright
    // but turn to face the viewer, so the layer reads as volume from any angle.
    for (let i = 0; i < this.sheets.length; i++) {
      const p = this.sheets[i];
      p.x += windDrift.x * dt * 0.4;
      p.z += windDrift.z * dt * 0.4;
      // Wrap around the focus so the layer always surrounds the player.
      if (p.x - focus.x > MIST_RADIUS) p.x -= MIST_RADIUS * 2;
      if (p.x - focus.x < -MIST_RADIUS) p.x += MIST_RADIUS * 2;
      if (p.z - focus.z > MIST_RADIUS) p.z -= MIST_RADIUS * 2;
      if (p.z - focus.z < -MIST_RADIUS) p.z += MIST_RADIUS * 2;
      const wx = p.x;
      const wz = p.z;
      // Gentle vertical bob so the mist breathes.
      const by = p.y + Math.sin(this.time * 0.25 + p.phase) * p.lift;
      const dx = camera.position.x - wx;
      const dz = camera.position.z - wz;
      const yaw = Math.atan2(dx, dz);
      this.q.setFromAxisAngle(UP, yaw);
      this.v.set(wx, by, wz);
      // Fade a sheet to nothing as it approaches the camera, so no single quad
      // ever blows up to fill the screen (overdraw spike guard).
      const camDist = Math.hypot(dx, dz);
      const nearFade = camDist < MIST_NEAR ? Math.max(0, camDist / MIST_NEAR) : 1;
      // Wider than tall: a low, flat sheet of fog, bigger as density rises.
      const w = p.scale * (0.8 + density * 0.5) * nearFade;
      this.sc.set(w, w * 0.46, 1);
      this.m.compose(this.v, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.map?.dispose();
    this.mat.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Soft, horizontally-stretched wisp texture for a mist sheet. */
function wispTexture(): THREE.Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  // A few overlapping soft horizontal lobes → wispy, uneven edge (not a disc).
  let s = 1337;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0xffffffff);
  for (let i = 0; i < 10; i++) {
    const cx = rnd() * w;
    const cy = h * (0.35 + rnd() * 0.3);
    const rx = w * (0.18 + rnd() * 0.22);
    const ry = rx * (0.35 + rnd() * 0.25);
    const a = 0.1 + rnd() * 0.16;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
    grad.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`);
    grad.addColorStop(0.6, `rgba(255,255,255,${(a * 0.4).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    g.translate(-cx, -cy);
    g.fillStyle = grad;
    g.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
