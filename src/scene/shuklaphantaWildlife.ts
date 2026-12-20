import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData } from '../data/types';
import { habitatOfArea, insideProtected } from '../data/habitat';
import { ringArea, type LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * ROUND 152 — SIMULATED swamp-deer herd + wetland bird anchor for
 * Shuklaphanta. Experience class (birds/dogs/helicopter precedent):
 * behaviour is simulated, generalised and unpinned — never a
 * sighting claim. The herd exists ONLY where data proves habitat:
 * a mapped phanta-grassland polygon whose centroid lies inside a
 * mapped OSM protected boundary. No boundary/grassland in the
 * loaded data (e.g. Mahendranagar town bench) = no deer, zero
 * added draw calls there. One InstancedMesh when present.
 * Tiger/rhino/elephant: info-only (wildlife.ts), no geometry.
 */
export const DEER_COUNT = 24;
const fin = (v: number) => (Number.isFinite(v) ? v : 0);
const clamp01 = (v: number) => Math.max(0, Math.min(1, fin(v)));

/** Graze cycle: head-down share high at dawn/day, alert scans between;
 * heavy rain/night mostly standing alert/resting. 0 alert .. 1 grazing. */
export function deerGrazeFor(timeS: number, seed: number, nightIn = 0, rainIn = 0): number {
  const period = 26 + (Math.abs(fin(seed)) % 5) * 7;
  const phase = (((fin(timeS) / period + Math.abs(fin(seed)) * 0.41) % 1) + 1) % 1;
  const grazeShare = 0.72 - 0.4 * clamp01(nightIn) - 0.35 * clamp01(rainIn);
  const edge = 2.5 / period;
  if (phase < grazeShare - edge) return 1;
  if (phase > grazeShare + edge) return 0;
  const t = clamp01((phase - (grazeShare - edge)) / (2 * edge));
  return 1 - t * t * (3 - 2 * t);
}
/** Slow herd drift speed m/s; grazing deer barely move, alert walk on. */
export function deerSpeedFor(grazeIn: number): number {
  return 0.08 + 0.55 * (1 - clamp01(grazeIn));
}

export interface HabitatAnchor { centre: XZ; radius: number; kind: 'phanta' | 'wetland' }

/** Largest mapped habitat polygon inside a protected boundary, or null. */
export function habitatAnchor(data: CityData, proj: LocalProjection, kind: 'phanta' | 'wetland'): HabitatAnchor | null {
  if (!data.protectedAreas?.length) return null;
  let best: { centre: XZ; area: number } | null = null;
  for (const a of data.areas) {
    const h = habitatOfArea(a);
    const match = kind === 'phanta' ? h === 'phanta-grassland' : (h === 'wetland' || h === 'tal-lake');
    if (!match || !a.polygon[0] || a.polygon[0].length < 3) continue;
    let lon = 0, lat = 0;
    for (const p of a.polygon[0]) { lon += p[0]; lat += p[1]; }
    const c: [number, number] = [lon / a.polygon[0].length, lat / a.polygon[0].length];
    if (!insideProtected(c, data.protectedAreas)) continue;
    const ring = a.polygon[0].map((p) => proj.project(p));
    const area = Math.abs(ringArea(ring));
    if (!best || area > best.area) best = { centre: proj.project(c), area };
  }
  if (!best) return null;
  return { centre: best.centre, radius: THREE.MathUtils.clamp(Math.sqrt(best.area) * 0.4, 18, 160), kind };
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
const COAT = '#9a7a54', DARK = '#6e5638', PALE = '#cbb693', ANTLER = '#8a7a5f';
/** One swamp deer (~1.25 m shoulder, barasingha): body/neck/head
 * (tag 1 = graze pitch), multi-tine antlers on stags via instance
 * scale variance, legs tags 2/3 diagonal walk swing, short tail. */
export function buildDeerGeometry(): THREE.BufferGeometry {
  const leg = (x: number, z: number, tag: number): Part => ({
    geo: new THREE.BoxGeometry(0.09, 0.85, 0.11).translate(x, 0.43, z), color: DARK, tag,
  });
  const antler = (side: number): Part[] => [
    { geo: new THREE.CylinderGeometry(0.02, 0.03, 0.62, 4).rotateZ(side * -0.42).translate(side * 0.17, 1.78, -0.78), color: ANTLER, tag: 1 },
    { geo: new THREE.CylinderGeometry(0.012, 0.02, 0.34, 4).rotateZ(side * -0.9).translate(side * 0.3, 1.98, -0.78), color: ANTLER, tag: 1 },
    { geo: new THREE.CylinderGeometry(0.012, 0.02, 0.3, 4).rotateX(0.5).rotateZ(side * -0.3).translate(side * 0.24, 1.9, -0.68), color: ANTLER, tag: 1 },
  ];
  const parts: Part[] = [
    { geo: new THREE.OctahedronGeometry(1).scale(0.34, 0.38, 0.78).translate(0, 1.12, 0), color: COAT, tag: 0 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.3, 0.3, 0.34).translate(0, 1.02, 0.62), color: PALE, tag: 0 },
    { geo: new THREE.CylinderGeometry(0.13, 0.2, 0.62, 6).rotateX(0.55).translate(0, 1.38, -0.68), color: COAT, tag: 1 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.16, 0.18, 0.3).translate(0, 1.62, -0.88), color: COAT, tag: 1 },
    { geo: new THREE.OctahedronGeometry(1).scale(0.09, 0.09, 0.18).translate(0, 1.54, -1.12), color: DARK, tag: 1 },
    { geo: new THREE.ConeGeometry(0.07, 0.22, 4).rotateZ(0.8).translate(-0.2, 1.66, -0.8), color: DARK, tag: 1 },
    { geo: new THREE.ConeGeometry(0.07, 0.22, 4).rotateZ(-0.8).translate(0.2, 1.66, -0.8), color: DARK, tag: 1 },
    ...antler(-1), ...antler(1),
    leg(-0.2, -0.52, 2), leg(0.2, 0.55, 2), leg(0.2, -0.52, 3), leg(-0.2, 0.55, 3),
    { geo: new THREE.BoxGeometry(0.08, 0.34, 0.08).rotateX(0.4).translate(0, 1.12, 0.82), color: PALE, tag: 0 },
  ];
  return mergeGeometries(parts.map(finish))!;
}

export function deerMaterial(): { material: THREE.MeshLambertMaterial; time: { value: number } } {
  const time = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDeerTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uDeerTime;\nattribute float aPart;\nattribute float aPhase;\nattribute float aGraze;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aPart > 0.5 && aPart < 1.5) {
          float pitch = aGraze * 0.85;
          vec2 np = vec2(transformed.y - 1.25, transformed.z + 0.55);
          float c = cos(pitch), s = sin(pitch);
          transformed.y = 1.25 + np.x * c - np.y * s;
          transformed.z = -0.55 + np.x * s + np.y * c;
        } else if (aPart > 1.5) {
          float swing = sin(uDeerTime * 3.4 + aPhase + (aPart > 2.5 ? 3.14159 : 0.0)) * 0.32 * (1.0 - aGraze);
          vec2 lp = vec2(transformed.y - 0.85, transformed.z);
          float c = cos(swing), s = sin(swing);
          transformed.y = 0.85 + lp.x * c - lp.y * s * 0.3;
          transformed.z = lp.x * s + lp.y * c;
        }`);
  };
  material.customProgramCacheKey = () => 'shuklaphanta-deer-r152';
  return { material, time };
}

export class DeerHerd {
  readonly mesh: THREE.InstancedMesh;
  private readonly time: { value: number };
  private readonly grazeAttr: THREE.InstancedBufferAttribute;
  private readonly params: { angle: number; radius: number; seed: number; scale: number }[] = [];
  private elapsed = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(private readonly centre: XZ, readonly radius: number, readonly count = DEER_COUNT) {
    const r = Math.max(8, Math.min(fin(radius) * 0.8, 130));
    for (let i = 0; i < count; i++) {
      const frac = (i * 0.6180339887) % 1;
      this.params.push({ angle: i * 2.399963, radius: r * (0.25 + 0.7 * frac), seed: i + 1, scale: 0.82 + frac * 0.36 });
    }
    const { material, time } = deerMaterial();
    this.time = time;
    const geo = buildDeerGeometry();
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(
      new Float32Array(this.params.map((p) => p.seed * 2.399963)), 1));
    this.grazeAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    geo.setAttribute('aGraze', this.grazeAttr);
    this.mesh = new THREE.InstancedMesh(geo, material, count);
    this.mesh.name = 'shuklaphanta-deer-simulated';
    const tints = ['#ffffff', '#e8dcc8', '#cbb693', '#a98a64'];
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, new THREE.Color(tints[i % tints.length]));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    this.update(0, 0, 0);
  }

  update(dt: number, night01: number, rain01 = 0): void {
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.5) : 0;
    this.elapsed += step;
    this.time.value = this.elapsed;
    for (let i = 0; i < this.count; i++) {
      const p = this.params[i];
      const graze = deerGrazeFor(this.elapsed, p.seed, night01, rain01);
      p.angle += (deerSpeedFor(graze) / Math.max(6, p.radius)) * step;
      const x = this.centre[0] + p.radius * Math.cos(p.angle);
      const z = this.centre[1] + p.radius * Math.sin(p.angle);
      const yaw = Math.atan2(Math.sin(p.angle), -Math.cos(p.angle));
      this.e.set(0, yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.s.setScalar(p.scale);
      this.v.set(x, 0.02, z);
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.grazeAttr.setX(i, graze);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.grazeAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
