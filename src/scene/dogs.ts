import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * ROUND 145 — stray dogs (MASTER REALISM PROMPT 12 ANIMALS & BIRDS).
 * Audit: park birds (flight feel R122), frog chorus and fireflies
 * existed, but no ground animal existed anywhere — Mahendranagar
 * streets/parks without the stray dogs every Nepali town has read
 * sterile at ground level. Same user-approved experience class as
 * the park birds/helicopter: generic unmarked dogs, no surveyed
 * pack, placed only inside the real park derived from data (the
 * parkBirdCentre anchors) so they never wander into traffic and
 * are never harmed. One InstancedMesh = ONE draw call, ~90 tris
 * per dog, 7 dogs. Trot leg-swing + tail wag in the vertex shader
 * (tagged parts, per-instance phase/move), rest/wander cycle in
 * pure logic: dogs lie down more at night, in rain and in heat.
 * Local forward is -Z (the helicopter/bird convention), metres.
 */

export const DOG_COUNT = 7;

const finD = (v: number): number => (Number.isFinite(v) ? v : 0);
const clamp01D = (v: number): number => Math.max(0, Math.min(1, finD(v)));
const smoothD = (a: number, b: number, x: number): number => {
  const t = clamp01D((finD(x) - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
};

/** Wander activity 0..1: lively in mild daylight, mostly resting
 * at night, in heavy rain, or under a high hot sun. Never 0 —
 * a dog still shifts and settles. */
export function dogActivityFor(nightIn: number, rainIn = 0, heatIn = 0): number {
  const night = clamp01D(nightIn), rain = clamp01D(rainIn), heat = clamp01D(heatIn);
  return Math.max(0.12, Math.min(1, 1 - 0.62 * night - 0.55 * rain - 0.38 * heat));
}

/** Rest factor 0 (trotting) .. 1 (lying down) for one dog: a slow
 * deterministic cycle whose resting share grows as activity
 * falls. Transitions ease over ~4 s, never snap. */
export function dogRestFor(timeS: number, seed: number, activityIn = 1): number {
  const activity = clamp01D(activityIn);
  const period = 47 + (Math.abs(finD(seed)) % 5) * 9; // 47..83 s
  const phase = ((finD(timeS) / period + Math.abs(finD(seed)) * 0.37) % 1 + 1) % 1;
  // Resting share of the cycle: 25% lively day -> 78% night/rain.
  const restShare = 0.78 - 0.53 * activity;
  const edge = 4 / period; // ~4 s ease either side
  if (phase < restShare - edge) return 1;
  if (phase > restShare + edge && phase < 1 - edge) return 0;
  if (phase >= 1 - edge) return smoothD(1 - edge, 1, phase);
  return 1 - smoothD(restShare - edge, restShare + edge, phase);
}

/** Trot speed (m/s) while wandering: unhurried sniff-and-amble,
 * slower when the dog would rather rest. Resting = exactly 0. */
export function dogSpeedFor(restIn: number, activityIn = 1): number {
  const rest = clamp01D(restIn);
  return (1 - rest) * (0.55 + 0.75 * clamp01D(activityIn));
}

/** Tail wag rate (rad/s): brisk when active, a slow thump at rest. */
export function dogWagFor(restIn: number): number {
  return 2.2 + 5.3 * (1 - clamp01D(restIn));
}

type Part = { geo: THREE.BufferGeometry; color: string; tag: number };

function finish(p: Part): THREE.BufferGeometry {
  const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
  const n = g.getAttribute('position').count;
  const c = new THREE.Color(p.color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(p.tag), 1));
  return g;
}

const COAT = '#8a6f52', DARK = '#5d4630', PALE = '#c9b294';

/** One dog (~0.62 m at shoulder): body/head/snout octahedra, ear
 * cones, four legs (diagonal pairs tagged 2/3 for trot swing),
 * tail tagged 1 for wag. Vertex colours are coat shading; the
 * per-instance tint varies the coat dog to dog. */
export function buildDogGeometry(): THREE.BufferGeometry {
  const leg = (x: number, z: number, tag: number): Part => ({
    geo: new THREE.BoxGeometry(0.07, 0.42, 0.08).translate(x, 0.21, z),
    color: DARK, tag,
  });
  const parts: Part[] = [
    { geo: new THREE.OctahedronGeometry(1).scale(0.17, 0.19, 0.36).translate(0, 0.52, 0), color: COAT, tag: 0 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.15, 0.13, 0.2).translate(0, 0.46, 0.3), color: PALE, tag: 0 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.11, 0.11, 0.13).translate(0, 0.68, -0.42), color: COAT, tag: 0 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.055, 0.05, 0.11).translate(0, 0.62, -0.56), color: DARK, tag: 0 },
    { geo: new THREE.ConeGeometry(0.045, 0.13, 4).rotateZ(0.35).translate(-0.08, 0.82, -0.4), color: DARK, tag: 0 },
    { geo: new THREE.ConeGeometry(0.045, 0.13, 4).rotateZ(-0.35).translate(0.08, 0.82, -0.4), color: DARK, tag: 0 },
    leg(-0.1, -0.24, 2), leg(0.1, 0.26, 2), // diagonal pair A
    leg(0.1, -0.24, 3), leg(-0.1, 0.26, 3), // diagonal pair B
    { geo: new THREE.BoxGeometry(0.05, 0.05, 0.34).rotateX(-0.7).translate(0, 0.66, 0.42), color: COAT, tag: 1 },
  ];
  return mergeGeometries(parts.map(finish))!;
}

/** Vertex shader: tail (tag 1) wags around its base, legs (tags
 * 2/3) swing in diagonal trot pairs scaled by per-instance move
 * amount aMove (0 lying still .. 1 trotting). */
export function dogMaterial(): { material: THREE.MeshLambertMaterial; time: { value: number } } {
  const time = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDogTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uDogTime;\nattribute float aPart;\nattribute float aPhase;\nattribute float aMove;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aPart > 0.5 && aPart < 1.5) {
          float wag = sin(uDogTime * (2.2 + 5.3 * aMove) + aPhase) * (0.18 + 0.3 * aMove);
          transformed.x += wag * max(transformed.z - 0.3, 0.0);
        } else if (aPart > 1.5) {
          float swing = sin(uDogTime * 7.0 + aPhase + (aPart > 2.5 ? 3.14159 : 0.0)) * 0.5 * aMove;
          float hipY = 0.42;
          vec2 lp = vec2(transformed.y - hipY, transformed.z);
          float lc = cos(swing), ls = sin(swing);
          transformed.y = hipY + lp.x * lc - lp.y * ls * 0.35;
          transformed.z = lp.x * ls + lp.y * lc;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'stray-dogs-r145';
  return { material, time };
}

export interface DogState {
  pos: THREE.Vector3;
  yaw: number;
  rest: number;
  move: number;
  phase: number;
}

/** Pure pack model: each dog ambles a slow circuit inside the
 * park (radius capped well inside the bird circuit, off paths'
 * traffic), pausing to lie down on its own cycle. Deterministic
 * from index — no RNG draws. */
export class DogPack {
  readonly dogs: DogState[] = [];
  private readonly params: { angle: number; radius: number; seed: number; scale: number }[] = [];
  private t = 0;

  constructor(
    private readonly centre: [number, number],
    readonly radius: number,
    readonly count = DOG_COUNT,
  ) {
    const r = Math.max(6, Math.min(finD(radius) * 0.55, 42));
    for (let i = 0; i < count; i++) {
      const frac = (i * 0.6180339887) % 1;
      this.params.push({
        angle: i * 2.399963,
        radius: r * (0.35 + 0.6 * frac),
        seed: i + 1,
        scale: 0.85 + frac * 0.35,
      });
      this.dogs.push({ pos: new THREE.Vector3(), yaw: 0, rest: 0, move: 0, phase: i * 2.399963 });
    }
    this.place(1);
  }

  private place(activity: number): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.params[i];
      const d = this.dogs[i];
      d.rest = dogRestFor(this.t, p.seed, activity);
      d.move = 1 - d.rest;
      // Lying down: body settles low (scale applied by the mesh).
      d.pos.set(
        this.centre[0] + p.radius * Math.cos(p.angle),
        0.02 - d.rest * 0.01,
        this.centre[1] + p.radius * Math.sin(p.angle),
      );
      const vx = -Math.sin(p.angle), vz = Math.cos(p.angle);
      d.yaw = Math.atan2(-vx, -vz);
    }
  }

  update(dt: number, nightIn = 0, rainIn = 0, heatIn = 0): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 0.5);
    this.t += step;
    const activity = dogActivityFor(nightIn, rainIn, heatIn);
    for (let i = 0; i < this.count; i++) {
      const p = this.params[i];
      const rest = dogRestFor(this.t, p.seed, activity);
      p.angle += (dogSpeedFor(rest, activity) / Math.max(4, p.radius)) * step;
    }
    this.place(activity);
  }

  scaleFor(i: number): number {
    return this.params[i]?.scale ?? 1;
  }
}

const COATS = ['#ffffff', '#d8c2a8', '#9a7a5c', '#6e5a48', '#e8ddc9', '#b08a64', '#7d6a58'];

/** The scene object: one InstancedMesh, updated per frame. */
export class ParkDogs {
  readonly mesh: THREE.InstancedMesh;
  readonly pack: DogPack;
  private readonly time: { value: number };
  private readonly moveAttr: THREE.InstancedBufferAttribute;
  private elapsed = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();

  constructor(centre: [number, number], radius: number) {
    this.pack = new DogPack(centre, radius);
    const { material, time } = dogMaterial();
    this.time = time;
    const geo = buildDogGeometry();
    const phases = new Float32Array(this.pack.count);
    for (let i = 0; i < this.pack.count; i++) phases[i] = this.pack.dogs[i].phase;
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    this.moveAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.pack.count), 1);
    geo.setAttribute('aMove', this.moveAttr);
    this.mesh = new THREE.InstancedMesh(geo, material, this.pack.count);
    this.mesh.name = 'park-dogs';
    for (let i = 0; i < this.pack.count; i++) {
      this.mesh.setColorAt(i, new THREE.Color(COATS[i % COATS.length]));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.update(0, 0);
  }

  update(dt: number, night01: number, rain01 = 0, heat01 = 0): void {
    this.elapsed += Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.time.value = this.elapsed;
    this.pack.update(dt, night01, rain01, heat01);
    for (let i = 0; i < this.pack.count; i++) {
      const d = this.pack.dogs[i];
      const sc = this.pack.scaleFor(i);
      // Trot bob/pitch while moving; lying dogs squash low.
      const bob = d.move * Math.abs(Math.sin(this.elapsed * 7 + d.phase)) * 0.03;
      const pitch = d.move * Math.sin(this.elapsed * 7 + d.phase) * 0.04;
      this.e.set(pitch, d.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.s.set(sc, sc * (1 - d.rest * 0.42), sc);
      const pos = d.pos.clone();
      pos.y += bob;
      this.m.compose(pos, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.moveAttr.setX(i, d.move);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.moveAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
