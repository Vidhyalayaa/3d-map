import * as THREE from 'three';
import type { VehicleDamage } from './damage';
import { applyVehicleFinish, type FinishKind } from './vehicleFinish';
import { softParticleTexture } from './particleTexture';

/**
 * OVERHAUL PHASE 6 — damage visuals + pooled effects (§12).
 * One detailed player vehicle exists at a time, so dents are
 * real geometry offsets on its panels; smoke/fire/debris share
 * ONE pooled Points system (one draw call, visible only while
 * particles live), the explosion is a single reused flash +
 * shockwave ring + persistent scorch disc. Nothing here runs
 * per-frame when idle — update() early-outs with no live
 * particles, keeping the Smoothness Round guarantees.
 */

interface PanelBase { pos: THREE.Vector3; scale: THREE.Vector3; rotX: number; rotZ: number }

const DENT_PANELS: Record<string, { zone: keyof VehicleDamage['zones']; axis: 'x' | 'z'; dir: number }> = {
  hood: { zone: 'front', axis: 'z', dir: 1 },
  'bumper-front': { zone: 'front', axis: 'z', dir: 1 },
  grille: { zone: 'front', axis: 'z', dir: 1 },
  trunk: { zone: 'rear', axis: 'z', dir: -1 },
  'bumper-rear': { zone: 'rear', axis: 'z', dir: -1 },
  roof: { zone: 'roof', axis: 'z', dir: 0 },
};

/**
 * Apply a damage state to a detailed drive vehicle: dented
 * panels pushed in, paint scuffed darker/rougher, cracked glass
 * whitened, broken lamps dark, mirrors knocked askew, flat
 * tyres squashed, burnt wreck charred. Idempotent — safe to call
 * after every impact and on save-load restore. Original
 * transforms/materials are remembered on first call.
 */
export function applyDamageVisual(root: THREE.Group, d: VehicleDamage): void {
  const paintMats = new Set<THREE.MeshPhysicalMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.userData.p6base) {
      mesh.userData.p6base = {
        pos: mesh.position.clone(),
        scale: mesh.scale.clone(),
        rotX: mesh.rotation.x,
        rotZ: mesh.rotation.z,
      } as PanelBase;
      const mat = mesh.material as THREE.Material;
      if (mat instanceof THREE.MeshPhysicalMaterial && mat.clearcoat > 0) {
        // Clone paint once so scuffing never leaks to other vehicles.
        const clone = mat.clone();
        // R107: clone() drops the R103 finish shader — re-apply.
        const fm = mat.userData.vehFinish as { kind: FinishKind; seed: number; yOffset: number } | undefined;
        if (fm) applyVehicleFinish(clone, fm.kind, fm.seed, fm.yOffset);
        clone.userData.p6paint = (mat.color as THREE.Color).getHex();
        mesh.material = clone;
      }
    }
    const base = mesh.userData.p6base as PanelBase;
    mesh.position.copy(base.pos);
    mesh.scale.copy(base.scale);
    mesh.rotation.x = base.rotX;
    mesh.rotation.z = base.rotZ;

    const mat = mesh.material as THREE.Material & { userData: Record<string, unknown> };
    if (mat instanceof THREE.MeshPhysicalMaterial && mat.userData.p6paint != null) {
      paintMats.add(mat);
    }

    const dent = DENT_PANELS[mesh.name];
    if (dent) {
      const depth = d.zones[dent.zone];
      if (dent.zone === 'roof') {
        mesh.position.y -= depth * 0.09;
        mesh.rotation.z = base.rotZ + depth * 0.03;
      } else {
        mesh.position[dent.axis] += dent.dir * depth * 0.16;
        mesh.scale.z = base.scale.z * (1 - depth * 0.18);
        mesh.rotation.x = base.rotX + depth * 0.05 * dent.dir;
      }
    }
    if (mesh.name === 'body-lower') {
      // Side dents pinch the shell inward.
      const pinch = Math.max(d.zones.left, d.zones.right);
      mesh.scale.x = base.scale.x * (1 - pinch * 0.05);
      mesh.position.x += (d.zones.left - d.zones.right) * 0.05;
    }
    if (mesh.name === 'mirror-left' || mesh.name === 'mirror-right') {
      const broken = mesh.name === 'mirror-left' ? d.mirrorLeft : d.mirrorRight;
      mesh.rotation.z = base.rotZ + broken * 0.9;
      mesh.visible = broken < 0.92;
    }
    if (mesh.name === 'tyre') {
      // Flat tyre: squash toward the rim. Wheel order in the
      // group tree is left/right × front/rear; use world-ish
      // local offsets of the parent steer group to pick the tyre.
      const parent = mesh.parent?.parent;
      const px = parent?.position.x ?? 0;
      const pz = parent?.position.z ?? 0;
      const idx = (pz > 0 ? 2 : 0) + (px > 0 ? 1 : 0);
      const flat = d.tires[idx];
      mesh.scale.y = base.scale.y * (1 - flat * 0.34);
      mesh.position.y = base.pos.y - flat * 0.05;
    }
  });

  // Paint: scuffs darken + roughen; burnt is charred black.
  const worst = Math.max(d.zones.front, d.zones.rear, d.zones.left, d.zones.right, d.zones.roof);
  for (const mat of paintMats) {
    const original = new THREE.Color(mat.userData.p6paint as number);
    if (d.burnt) {
      mat.color.set('#171513');
      mat.roughness = 0.95;
      mat.clearcoat = 0;
    } else {
      mat.color.copy(original).multiplyScalar(1 - worst * 0.38);
      mat.roughness = 0.32 + worst * 0.45;
      mat.clearcoat = 0.7 * (1 - worst * 0.8);
    }
  }

  // Glass: cracks whiten and roughen the glazing.
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name.includes('glass') || mesh.name === 'windscreen') {
      const mat = mesh.material as THREE.MeshPhysicalMaterial;
      if (!mat.userData.p6glass) {
        const clone = mat.clone();
        const fm = mat.userData.vehFinish as { kind: FinishKind; seed: number; yOffset: number } | undefined;
        if (fm) applyVehicleFinish(clone, fm.kind, fm.seed, fm.yOffset);
        clone.userData.p6glass = true;
        mesh.material = clone;
      }
      const g = mesh.material as THREE.MeshPhysicalMaterial;
      g.opacity = 0.38 + d.glass * 0.34;
      g.roughness = 0.08 + d.glass * 0.55;
      g.color.set(d.burnt ? '#2a2622' : '#7fa8bc').lerp(new THREE.Color('#dfe8ea'), d.glass * 0.55);
    }
  });

  // Lamps: broken units go dark (updateDriveVehicle keeps
  // driving emissive intensity; colour carries the breakage).
  const lamps = root.userData.lamps as Record<string, THREE.MeshStandardMaterial> | undefined;
  if (lamps) {
    lamps.headlamp.color.set(d.headlamp > 0.65 ? '#4c4638' : '#f4ecd2');
    lamps.tailLamp.color.set(d.taillamp > 0.65 ? '#3d2124' : '#8e1f24');
    lamps.brakeLamp.color.set(d.taillamp > 0.65 ? '#3d2124' : '#a3242c');
  }
}

/** Red/blue light bar for the police pursuit vehicle (fictional,
 *  no invented text/markings beyond the lights themselves). */
export function addPoliceLightBar(root: THREE.Group): { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial } {
  const red = new THREE.MeshStandardMaterial({ color: '#7a1016', emissive: '#ff2020', emissiveIntensity: 0.4 });
  const blue = new THREE.MeshStandardMaterial({ color: '#102a7a', emissive: '#2040ff', emissiveIntensity: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1c1f24', roughness: 0.8 });
  const bar = new THREE.Group();
  bar.name = 'police-lightbar';
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.3), dark);
  bar.add(base);
  const r = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.13, 0.26), red);
  r.position.set(-0.29, 0.09, 0);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.13, 0.26), blue);
  b.position.set(0.29, 0.09, 0);
  bar.add(r, b);
  bar.position.set(0, 1.58, 0.1);
  root.add(bar);
  return { red, blue };
}

const MAX_PARTICLES = 700;

interface Particle {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  r: number; g: number; b: number;
  /** gravity: +up buoyancy / -down fall (m/s²). drag: velocity damping /s.
   *  size: base point size (world m). grow: size added per second of life
   *  (billowing). swirl: horizontal turbulence strength (smoke). opacity: peak. */
  gravity: number; drag: number; size: number; grow: number; swirl: number; opacity: number;
}

/**
 * Pooled particle + explosion effects. One Points draw call for
 * smoke/fire/debris, one ring + one scorch disc + one point
 * light for explosions. All reused; zero allocation per frame.
 */
export class DamageFx {
  readonly group = new THREE.Group();
  private points: THREE.Points;
  private positions = new Float32Array(MAX_PARTICLES * 3);
  private colors = new Float32Array(MAX_PARTICLES * 3);
  private sizes = new Float32Array(MAX_PARTICLES);
  private alphas = new Float32Array(MAX_PARTICLES);
  private time = 0;
  private particles: Particle[] = [];
  private cursor = 0;
  private ring: THREE.Mesh;
  private ringT = 1e9;
  private scorch: THREE.Mesh;
  private flash: THREE.PointLight;
  private flashT = 1e9;
  private smokeAcc = 0;
  private fireAcc = 0;
  private ringReach = 17;
  private flashPeak = 900;
  private exhaustAcc = 0;

  constructor() {
    this.group.name = 'phase6-damage-fx';
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        alive: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, r: 1, g: 1, b: 1, gravity: 0, drag: 0, size: 0.6, grow: 0, swirl: 0, opacity: 0.8,
      });
      this.positions[i * 3 + 1] = -100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    // Per-particle size + alpha so smoke can start small and billow out large
    // (grow) and fade softly, while debris stays small — a PointsMaterial can
    // only size every point the same. Size attenuation matches three's world
    // units via uScale (viewport half-height), refreshed in onBeforeRender.
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uMap: { value: softParticleTexture() }, uScale: { value: 400 } },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uScale;
        void main() {
          vColor = color; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * (uScale / max(0.001, -mv.z)), 1.0, 220.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    // Keep size attenuation correct across viewport size / DPR changes.
    this.points.onBeforeRender = (renderer) => {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      mat.uniforms.uScale.value = s.y * 0.5;
    };
    this.group.add(this.points);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 40),
      new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.group.add(this.ring);

    this.scorch = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 28),
      new THREE.MeshBasicMaterial({ color: '#141210', transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.scorch.rotation.x = -Math.PI / 2;
    this.scorch.position.y = 0.03;
    this.scorch.visible = false;
    this.group.add(this.scorch);

    this.flash = new THREE.PointLight('#ffb060', 0, 60, 1.6);
    this.group.add(this.flash);
  }

  private spawn(p: Partial<Particle> & { x: number; y: number; z: number }): void {
    const slot = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    Object.assign(slot, {
      alive: true, vx: 0, vy: 1, vz: 0, life: 0, maxLife: 1.4,
      r: 0.4, g: 0.4, b: 0.4, gravity: 0, drag: 0.6, size: 0.6, grow: 0, swirl: 0, opacity: 0.8,
    }, p);
  }

  /** Continuous engine smoke / fire at a world position. Call
   *  every frame while smoke > 0; emission is rate-limited. */
  emitSmoke(x: number, y: number, z: number, smoke: number, fire: number, dt: number): void {
    if (smoke <= 0.02 && fire <= 0) return;
    this.smokeAcc += dt * (6 + smoke * 26 + fire * 40);
    while (this.smokeAcc >= 1) {
      this.smokeAcc -= 1;
      const j = () => (Math.random() - 0.5) * 0.5;
      if (fire > 0 && Math.random() < 0.55) {
        this.spawn({
          x: x + j(), y, z: z + j(),
          vx: j() * 1.4, vy: 2.2 + Math.random() * 2.4, vz: j() * 1.4,
          maxLife: 0.6 + Math.random() * 0.6,
          r: 1, g: 0.42 + Math.random() * 0.25, b: 0.1, drag: 1.2,
          size: 0.8, grow: 1.2, swirl: 0.6, opacity: 0.95,
        });
      } else {
        const grey = 0.16 + Math.random() * 0.22;
        this.spawn({
          x: x + j(), y, z: z + j(),
          vx: j(), vy: 1.1 + smoke * 1.6 + Math.random(), vz: j(),
          // Larger, longer-lived, buoyant and billowing: starts ~0.9 m and
          // expands past ~6 m, keeps rising (buoyancy) and swirls (turbulence).
          maxLife: 2.6 + Math.random() * 2.4,
          r: grey, g: grey, b: grey, drag: 0.4,
          size: 0.9, grow: 2.4, swirl: 1.1, gravity: 0.6, opacity: 0.5,
        });
      }
    }
  }

  /** Round 78 exhaust puffs through the same pooled Points
   *  (one draw call, hidden when idle): cold-start vapour reads
   *  pale, diesel smoke under load reads dark; emission rate,
   *  darkness and exit velocity come from vehicleSystems. */
  emitExhaust(x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    rate: number, darkness: number, opacity: number, dt: number): void {
    if (rate <= 0 || opacity <= 0.01) return;
    this.exhaustAcc += dt * rate;
    while (this.exhaustAcc >= 1) {
      this.exhaustAcc -= 1;
      const j = () => (Math.random() - 0.5) * 0.14;
      const grey = (0.88 - darkness * 0.8) * Math.min(1, opacity * 1.9);
      this.spawn({
        x: x + j(), y: y + j() * 0.5, z: z + j(),
        vx: vx + j() * 2, vy: vy + Math.random() * 0.35, vz: vz + j() * 2,
        maxLife: 0.9 + Math.random() * 1.1,
        r: grey, g: grey, b: grey * 1.02, drag: 1.1, gravity: 0.35,
        size: 0.45, grow: 1.1, swirl: 0.5, opacity: Math.min(1, opacity),
      });
    }
  }

  /** R127 motorbike exhaust (Bullet style): soft blue-grey puffs that
   *  start small at the muffler, linger, billow and drift back with the
   *  bike. Separate from drive-car exhaust so car smoke is unchanged. */
  emitBikeSmoke(x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    rate: number, intensity: number, dt: number): void {
    if (rate <= 0 || intensity <= 0.01) return;
    this.exhaustAcc += dt * rate;
    while (this.exhaustAcc >= 1) {
      this.exhaustAcc -= 1;
      const j = () => (Math.random() - 0.5) * 0.2;
      const grey = 0.58 + Math.random() * 0.2;
      this.spawn({
        x: x + j(), y: y + (Math.random() - 0.5) * 0.05, z: z + j(),
        vx: vx + j() * 1.8, vy: vy + 0.15 + Math.random() * 0.35, vz: vz + j() * 1.8,
        maxLife: 1.5 + Math.random() * 1.6,
        r: grey * 0.94, g: grey, b: grey * 1.05, drag: 1.05, gravity: 0.42,
        size: 0.5 + Math.random() * 0.16, grow: 2.35, swirl: 0.95,
        opacity: 0.32 + 0.4 * Math.min(1, intensity),
      });
    }
  }

  /** Impact debris burst (paint chips, glass, dust). */
  burst(x: number, y: number, z: number, strength: number): void {
    const n = Math.min(60, Math.round(8 + strength * 40));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.6 + Math.random() * 2.6) * (0.5 + strength);
      this.spawn({
        x, y, z,
        vx: Math.cos(a) * sp, vy: 1 + Math.random() * 2.6 * strength, vz: Math.sin(a) * sp,
        maxLife: 0.6 + Math.random() * 0.9,
        r: 0.55, g: 0.52, b: 0.48, gravity: -7.5, drag: 0.4,
        size: 0.28, grow: 0, opacity: 1,
      });
    }
  }

  /** Cinematic fictional vehicle explosion: flash, fireball,
   *  debris, shockwave ring, persistent scorch aftermath. */
  explode(x: number, y: number, z: number): void {
    this.explodeScaled(x, y, z, 1, 220, 3.4);
  }

  /** ROUND 101 GTA-feel aircraft blast: same pooled Points/ring/
   *  scorch/flash (zero new draw calls), scaled by crash severity
   *  — bigger fireball, faster debris field, wider shockwave and
   *  scorch, stronger heat flash on surroundings. */
  explodeScaled(x: number, y: number, z: number, scale: number,
    debris: number, scorchRadius: number): void {
    // R107 hostile guard: NaN poisoned particles/ring/scorch.
    const fin = (v: number, f: number) => (Number.isFinite(v) ? v : f);
    x = fin(x, 0); y = fin(y, 0); z = fin(z, 0);
    scale = Math.min(4, Math.max(0.1, fin(scale, 1)));
    debris = fin(debris, 100); scorchRadius = Math.max(0.4, fin(scorchRadius, 3.4));
    const n = Math.min(MAX_PARTICLES - 40, Math.max(40, Math.round(debris)));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (1 + Math.random() * 7) * scale;
      const fire = Math.random() < 0.62;
      this.spawn({
        x: x + (Math.random() - 0.5) * scale, y: y + Math.random() * 0.8 * scale, z: z + (Math.random() - 0.5) * scale,
        vx: Math.cos(a) * sp, vy: (2 + Math.random() * 6.5) * scale, vz: Math.sin(a) * sp,
        maxLife: fire ? 0.7 + Math.random() : 2.4 + Math.random() * 2.4,
        r: fire ? 1 : 0.14, g: fire ? 0.38 + Math.random() * 0.3 : 0.13, b: fire ? 0.08 : 0.12,
        gravity: fire ? 1.5 : 0.4, drag: 0.9,
        size: fire ? 1.1 * scale : 1.3 * scale, grow: fire ? 1.6 : 3.2 * scale,
        swirl: fire ? 0.7 : 1.3, opacity: fire ? 0.95 : 0.55,
      });
    }
    this.ring.position.set(x, Math.max(0.25, y - 0.1), z); // R107 elevated crash
    this.ring.scale.setScalar(1);
    this.ring.visible = true;
    this.ringT = 0;
    this.ringReach = 17 * scale;
    this.scorch.position.set(x, Math.max(0.03, y - 0.3), z);
    this.scorch.scale.setScalar(Math.max(0.4, scorchRadius / 3.4));
    this.scorch.visible = true;
    this.flash.position.set(x, y + 1.6, z);
    this.flash.distance = 60 * scale;
    this.flash.intensity = 900 * scale;
    this.flashPeak = 900 * scale;
    this.flashT = 0;
  }

  /** ROUND 101 water crash: white splash crown + steam, pooled
   *  Points only — no fireball underwater. */
  splashBurst(x: number, y: number, z: number, strength: number): void {
    const fin = (v: number, f: number) => (Number.isFinite(v) ? v : f);
    x = fin(x, 0); y = fin(y, 0); z = fin(z, 0);
    strength = Math.min(1, Math.max(0, fin(strength, 0.5)));
    const n = Math.round(60 + Math.min(1, Math.max(0, strength)) * 160);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 3.4 * strength;
      const steam = Math.random() < 0.35;
      this.spawn({
        x: x + (Math.random() - 0.5) * 2, y, z: z + (Math.random() - 0.5) * 2,
        vx: Math.cos(a) * sp, vy: steam ? 1.2 + Math.random() : 2.5 + Math.random() * 5 * strength,
        vz: Math.sin(a) * sp,
        maxLife: steam ? 2.2 + Math.random() * 1.8 : 0.7 + Math.random() * 0.8,
        r: steam ? 0.75 : 0.85, g: steam ? 0.76 : 0.9, b: steam ? 0.78 : 0.95,
        gravity: steam ? 0.6 : -8.5, drag: 0.7,
        size: steam ? 0.9 : 0.2, grow: steam ? 2.2 : 0, swirl: steam ? 0.9 : 0, opacity: steam ? 0.5 : 0.9,
      });
    }
  }

  /** ROUND 101 burning wreck / ground fire: spread emission over
   *  the wreck footprint through the pooled Points. */
  emitGroundFire(x: number, y: number, z: number, radius: number,
    intensity: number, smoke: number, dt: number): void {
    // R107: NaN dt/intensity permanently poisoned fireAcc; huge
    // dt spawned unboundedly. Sanitise + cap per call.
    const fin = (v: number, f: number) => (Number.isFinite(v) ? v : f);
    x = fin(x, 0); y = fin(y, 0); z = fin(z, 0);
    radius = Math.min(12, Math.max(0.4, fin(radius, 2)));
    intensity = Math.min(1, Math.max(0, fin(intensity, 0)));
    smoke = Math.min(1, Math.max(0, fin(smoke, 0)));
    dt = Math.min(0.1, Math.max(0, fin(dt, 0)));
    if (!Number.isFinite(this.fireAcc)) this.fireAcc = 0;
    if (intensity <= 0.01 && smoke <= 0.01) return;
    this.fireAcc = Math.min(24, this.fireAcc + dt * (10 + intensity * 55 + smoke * 22));
    let emitted = 0;
    while (this.fireAcc >= 1 && emitted < 24) { emitted++;
      this.fireAcc -= 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * Math.max(0.4, radius);
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (intensity > 0.01 && Math.random() < 0.6) {
        this.spawn({
          x: px, y, z: pz,
          vx: (Math.random() - 0.5) * 0.8, vy: 2 + Math.random() * 3 * intensity,
          vz: (Math.random() - 0.5) * 0.8,
          maxLife: 0.5 + Math.random() * 0.6,
          r: 1, g: 0.36 + Math.random() * 0.3, b: 0.08, drag: 1.1, gravity: 1.2,
          size: 0.9, grow: 1.4, swirl: 0.7, opacity: 0.95,
        });
      } else {
        const grey = 0.1 + Math.random() * 0.16;
        this.spawn({
          x: px, y: y + 0.6, z: pz,
          vx: (Math.random() - 0.5) * 0.5, vy: 1.6 + smoke * 2.4 + Math.random(),
          vz: (Math.random() - 0.5) * 0.5,
          maxLife: 3 + Math.random() * 2.8,
          r: grey, g: grey, b: grey, drag: 0.32, gravity: 0.7,
          size: 1.1, grow: 3, swirl: 1.2, opacity: 0.5,
        });
      }
    }
  }

  clearScorch(): void {
    this.scorch.visible = false;
  }

  get scorchAt(): { x: number; z: number } | null {
    return this.scorch.visible ? { x: this.scorch.position.x, z: this.scorch.position.z } : null;
  }

  update(dt: number): void {
    let anyAlive = false;
    this.time += dt;
    const t = this.time;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.alive = false;
        this.positions[i * 3 + 1] = -100;
        this.alphas[i] = 0;
        continue;
      }
      anyAlive = true;
      // Turbulence: smoke/steam curl sideways as they rise instead of going
      // straight up, so the plume churns like real smoke.
      if (p.swirl > 0) {
        p.vx += Math.sin(p.y * 0.5 + p.z * 0.3 + t * 1.3) * p.swirl * dt;
        p.vz += Math.cos(p.x * 0.3 + p.y * 0.5 + t * 1.1) * p.swirl * dt;
      }
      const dragF = Math.max(0, 1 - p.drag * dt);
      p.vx *= dragF; p.vz *= dragF;
      // gravity > 0 is buoyancy (smoke keeps rising), < 0 is fall (debris).
      p.vy = p.vy * dragF + p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.06) { p.y = 0.06; p.vy = Math.abs(p.vy) * 0.3; }
      const lifeN = p.life / p.maxLife;
      // Soft fade in (first 12 %) and out (last 35 %) so puffs don't pop.
      const fadeIn = Math.min(1, p.life / (p.maxLife * 0.12));
      const fadeOut = Math.min(1, (1 - lifeN) / 0.35);
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r;
      this.colors[i * 3 + 1] = p.g;
      this.colors[i * 3 + 2] = p.b;
      // Expansion: billow out over the particle's life.
      this.sizes[i] = p.size + p.grow * p.life;
      this.alphas[i] = p.opacity * Math.min(fadeIn, fadeOut);
    }
    this.points.visible = anyAlive;
    if (anyAlive) {
      (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.ringT < 1.1) {
      this.ringT += dt;
      const t = Math.min(1, this.ringT / 1.1);
      this.ring.scale.setScalar(1 + t * this.ringReach);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.65 * (1 - t);
      if (t >= 1) this.ring.visible = false;
    }
    if (this.flashT < 0.5) {
      this.flashT += dt;
      this.flash.intensity = this.flashPeak * Math.max(0, 1 - this.flashT / 0.5);
    } else if (this.flash.intensity !== 0) {
      this.flash.intensity = 0;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | undefined;
      if (mat) mat.dispose();
    });
  }
}
