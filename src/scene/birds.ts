import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData } from '../data/types';
import { ringArea, type LocalProjection } from '../geo/projection';
import { mahendraParkAnchors } from './mahendraParks';
import type { XZ } from './geometry';

/**
 * Ambient park birds (Peak Detailing Round, user-requested 2026-12-06
 * "birds flying in park" — an experience feature for people exploring
 * the map, NOT a realism claim: no species, flock size or flight path
 * is surveyed, so this is an explicit, user-approved exception to the
 * ground-truth-only rule, same class as the ambient helicopter.
 * Neutral unmarked plumage — no species colours, logos or text).
 *
 * One InstancedMesh = ONE draw call (~22 tris per bird, 14 birds).
 * Wings flap in the vertex shader from a shared time uniform and a
 * per-instance phase, with slow flap/glide amplitude modulation.
 * The flock circles the real park derived from data (MAH-006 anchors,
 * else the largest park-kind area) at 16–25 m — above the trees, low
 * enough to watch from the paths. Birds roost at night (hidden when
 * the night factor passes 0.55).
 *
 * Local forward is -Z (the helicopter convention), metres.
 */

export const BIRD_COUNT = 14;
/** Wingbeat frequency (rad/s): ~1.6 Hz, small-bird pace. */
export const FLAP_RAD_PER_S = Math.PI * 2 * 1.6;

type Part = { geo: THREE.BufferGeometry; color: string; wing: number };

function finish(p: Part): THREE.BufferGeometry {
  const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
  const n = g.getAttribute('position').count;
  const c = new THREE.Color(p.color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wing', new THREE.BufferAttribute(new Float32Array(n).fill(p.wing), 1));
  return g;
}

const BODY = '#7a7268', HEAD = '#5d564e', WING = '#4f4942', TAIL = '#5d564e';

/** One low-poly bird (~22 tris): body + head octahedra, two wing quads
 *  (tagged −1/+1 for the flap shader), tail quad. */
export function buildBirdGeometry(): THREE.BufferGeometry {
  const wingGeo = (side: 1 | -1): THREE.BufferGeometry =>
    new THREE.PlaneGeometry(0.55, 0.18)
      .rotateX(-Math.PI / 2)
      .rotateY(side * -0.35)
      .translate(side * 0.32, 0.04, 0.03);
  const parts: Part[] = [
    { geo: new THREE.OctahedronGeometry(1).scale(0.1, 0.085, 0.26), color: BODY, wing: 0 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.055, 0.05, 0.07).translate(0, 0.03, -0.26), color: HEAD, wing: 0 },
    { geo: wingGeo(-1), color: WING, wing: -1 },
    { geo: wingGeo(1), color: WING, wing: 1 },
    { geo: new THREE.PlaneGeometry(0.16, 0.14).rotateX(-Math.PI / 2).translate(0, 0.01, 0.3), color: TAIL, wing: 0 },
  ];
  return mergeGeometries(parts.map(finish))!;
}

/**
 * Material whose vertex shader flaps the tagged wing vertices around
 * the shoulder line (z axis at x = ±0.05). Amplitude breathes slowly
 * per bird (flap bursts and glides) from the per-instance phase.
 */
export function birdMaterial(): { material: THREE.MeshLambertMaterial; time: { value: number } } {
  const time = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBirdTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBirdTime;\nattribute float wing;\nattribute float aFlap;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (abs(wing) > 0.5) {
          float glide = 0.55 + 0.45 * sin(uBirdTime * 0.35 + aFlap * 2.0);
          float flap = sin(uBirdTime * ${FLAP_RAD_PER_S.toFixed(3)} + aFlap) * 0.75 * glide;
          float ang = flap * wing;
          float fc = cos(ang), fs = sin(ang);
          vec2 wp = vec2(transformed.x - wing * 0.05, transformed.y - 0.04);
          transformed.x = wing * 0.05 + wp.x * fc - wp.y * fs;
          transformed.y = 0.04 + wp.x * fs + wp.y * fc;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'ambient-birds';
  return { material, time };
}

export interface BirdState {
  pos: THREE.Vector3;
  yaw: number;
  bank: number;
  phase: number;
}

/**
 * Pure flock model (no scene dependencies, unit-testable): every bird
 * circles the park centre on its own radius/height/speed, all the
 * same way round, with a gentle vertical bob. Deterministic from the
 * bird index (golden-angle spread) — no RNG draws.
 */
export class BirdFlock {
  readonly birds: BirdState[] = [];
  private readonly params: { angle: number; radius: number; height: number; speed: number; bob: number }[] = [];
  private t = 0;

  constructor(
    private readonly centre: [number, number],
    readonly radius: number,
    readonly count = BIRD_COUNT,
  ) {
    for (let i = 0; i < count; i++) {
      const frac = (i * 0.6180339887) % 1;
      this.params.push({
        angle: i * 2.399963, // golden angle spread
        radius: radius * (0.55 + 0.45 * frac),
        height: 16 + (i % 5) * 2.2,
        speed: 7 + (i % 4),
        bob: i * 1.7,
      });
      this.birds.push({ pos: new THREE.Vector3(), yaw: 0, bank: 0, phase: i * 2.399963 });
    }
    this.place();
  }

  private place(): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.params[i];
      const b = this.birds[i];
      b.pos.set(
        this.centre[0] + p.radius * Math.cos(p.angle),
        p.height + Math.sin(this.t * 0.7 + p.bob) * 1.2,
        this.centre[1] + p.radius * Math.sin(p.angle),
      );
      // Tangent heading; mesh forward is -Z.
      const vx = -Math.sin(p.angle), vz = Math.cos(p.angle);
      b.yaw = Math.atan2(-vx, -vz);
      // Gentle bank into the turn (same sign all the way round).
      b.bank = -0.18;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.t += dt;
    for (const p of this.params) p.angle += (p.speed / p.radius) * dt;
    this.place();
  }
}

/**
 * Park centre + circuit radius derived from data only: MAH-006
 * triangular park (Park B) first, then the statue park (Park A),
 * then the largest park-kind area. Null when the dataset has no
 * park at all (birds stay absent — nothing invented).
 */
export function parkBirdCentre(data: CityData, proj: LocalProjection): { centre: XZ; radius: number } | null {
  const anchors = mahendraParkAnchors(data, proj);
  if (anchors.triangularCentre && anchors.triangularRing) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of anchors.triangularRing) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const halfDiag = Math.hypot(maxX - minX, maxZ - minZ) / 2;
    return { centre: anchors.triangularCentre, radius: THREE.MathUtils.clamp(halfDiag * 0.5, 25, 90) };
  }
  if (anchors.statuePark) return { centre: anchors.statuePark, radius: 22 };
  let best: { centre: XZ; area: number } | null = null;
  for (const a of data.areas) {
    if (a.kind !== 'park' || !a.polygon[0] || a.polygon[0].length < 3) continue;
    const ring = a.polygon[0].map((p) => proj.project(p));
    const area = ringArea(ring);
    if (!best || area > best.area) {
      let x = 0, z = 0;
      for (const [px, pz] of ring) { x += px; z += pz; }
      best = { centre: [x / ring.length, z / ring.length], area };
    }
  }
  if (!best) return null;
  return { centre: best.centre, radius: THREE.MathUtils.clamp(Math.sqrt(best.area) * 0.45, 20, 80) };
}

/** The scene object: one InstancedMesh, updated per frame. */
export class ParkBirds {
  readonly mesh: THREE.InstancedMesh;
  readonly flock: BirdFlock;
  private readonly time: { value: number };
  private elapsed = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(centre: [number, number], radius: number) {
    this.flock = new BirdFlock(centre, radius);
    const { material, time } = birdMaterial();
    this.time = time;
    const geo = buildBirdGeometry();
    const phases = new Float32Array(this.flock.count);
    for (let i = 0; i < this.flock.count; i++) phases[i] = this.flock.birds[i].phase;
    geo.setAttribute('aFlap', new THREE.InstancedBufferAttribute(phases, 1));
    this.mesh = new THREE.InstancedMesh(geo, material, this.flock.count);
    this.mesh.name = 'park-birds';
    // Shadow maps render on demand — moving birds must not cast
    // (same rule as the traffic vehicles and the helicopter).
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.update(0, 0);
  }

  /** `night01` 0 day → 1 night; birds roost (hidden) past 0.55. */
  update(dt: number, night01: number): void {
    this.mesh.visible = night01 < 0.55;
    if (!this.mesh.visible) return;
    this.elapsed += Math.max(0, dt);
    this.time.value = this.elapsed;
    this.flock.update(dt);
    for (let i = 0; i < this.flock.count; i++) {
      const b = this.flock.birds[i];
      this.e.set(0, b.yaw, b.bank, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(b.pos, this.q, this.one);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
