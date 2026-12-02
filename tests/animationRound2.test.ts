import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  Traffic, WHEEL_R, bounceFor, curvatureFactor, headYawFor, vehicleGeometry, walkerGeometry, wheelPhaseFor,
} from '../src/scene/traffic';
import { HelicopterFlight, ROTOR_RAD_PER_S, helicopterMaterial } from '../src/scene/helicopter';
import { MeshBuilder, ribbon } from '../src/scene/geometry';
import { patchWaterGlint } from '../src/scene/visualPatches';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';
import type { VehicleKind } from '../src/scene/trafficModel';

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('r4/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('r4/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('r4/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
  path('r4/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

describe('Animation Round 2 — motion helpers', () => {
  it('wheelPhaseFor rolls without slipping (angle = distance / radius)', () => {
    expect(wheelPhaseFor(0, 0.33)).toBe(0);
    expect(wheelPhaseFor(2 * Math.PI * 0.33, 0.33)).toBeCloseTo(2 * Math.PI, 9);
    expect(wheelPhaseFor(10, 0.5)).toBe(20);
    // Same distance, smaller wheel → more revolutions.
    expect(wheelPhaseFor(10, 0.26)).toBeGreaterThan(wheelPhaseFor(10, 0.5));
  });

  it('curvatureFactor eases off for sharp corners, symmetric and clamped', () => {
    expect(curvatureFactor(0)).toBe(1);
    expect(curvatureFactor(Math.PI / 2)).toBeCloseTo(0.35, 9);
    expect(curvatureFactor(Math.PI)).toBeCloseTo(0.35, 9); // clamped past a right angle
    expect(curvatureFactor(-Math.PI / 3)).toBeCloseTo(curvatureFactor(Math.PI / 3), 12);
    let prev = 1;
    for (let a = 0; a <= Math.PI; a += 0.1) {
      const f = curvatureFactor(a);
      expect(f).toBeLessThanOrEqual(prev + 1e-12);
      expect(f).toBeGreaterThanOrEqual(0.35);
      prev = f;
    }
  });

  it('bounceFor is zero at rest, bounded, speed-scaled and deterministic', () => {
    expect(bounceFor(123.4, 0, 'car', 7)).toBe(0);
    const amps: Record<VehicleKind, number> = { moto: 0.018, car: 0.012, bus: 0.016, truck: 0.016, bicycle: 0.008, tempu: 0.018 };
    for (const kind of Object.keys(amps) as VehicleKind[]) {
      for (let d = 0; d < 200; d += 3.7) {
        // |sin + 0.6·sin| ≤ 1.6, speed factor ≤ 1.
        expect(Math.abs(bounceFor(d, 12, kind, 3))).toBeLessThanOrEqual(1.6 * amps[kind] + 1e-12);
      }
    }
    // Deterministic: same inputs, same bump.
    expect(bounceFor(50, 8, 'bus', 11)).toBe(bounceFor(50, 8, 'bus', 11));
    // Different seeds feel different bumps at the same spot.
    expect(bounceFor(50, 8, 'bus', 11)).not.toBe(bounceFor(50, 8, 'bus', 12));
    // Slower = smaller (speed factor is linear below 6 m/s).
    expect(Math.abs(bounceFor(50, 3, 'car', 5))).toBeCloseTo(Math.abs(bounceFor(50, 6, 'car', 5)) / 2, 12);
  });

  it('headYawFor leads into the turn and clamps to a natural range', () => {
    expect(headYawFor(1.2, 1.2)).toBe(0);
    expect(headYawFor(0, 0.5)).toBeCloseTo(0.35, 12);
    expect(headYawFor(0, -0.5)).toBeCloseTo(-0.35, 12);
    expect(headYawFor(0, Math.PI)).toBeCloseTo(0.55, 12);
    expect(headYawFor(0, -Math.PI + 0.01)).toBeCloseTo(-0.55, 12);
    // Shortest arc across the ±π seam.
    expect(headYawFor(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.14, 12);
  });
});

describe('Animation Round 2 — geometry (wheels, knees, head)', () => {
  it('walker trousers split into shin + thigh around the knee hinge, head tagged', () => {
    const g = walkerGeometry('#b07a52', false);
    const limb = g.getAttribute('limb') as THREE.BufferAttribute;
    const pivot = g.getAttribute('pivot') as THREE.BufferAttribute;
    expect(pivot).toBeTruthy();
    expect(pivot.itemSize).toBe(2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    let shin = 0, thigh = 0, head = 0;
    for (let i = 0; i < limb.count; i++) {
      const tag = limb.getX(i);
      if (tag === 3) {
        if (pos.getY(i) < 0.45) shin++;
        else thigh++;
        expect(pivot.getX(i)).toBeCloseTo(0.85, 6); // hip pivot
      }
      if (tag === 6) head++;
    }
    expect(shin).toBeGreaterThan(0);
    expect(thigh).toBeGreaterThan(0);
    expect(head).toBeGreaterThan(0);
    g.dispose();
  });

  it('every vehicle kind has real wheels rolling on their axle pivot', () => {
    for (const kind of ['moto', 'car', 'bus', 'truck', 'bicycle', 'tempu'] as VehicleKind[]) {
      const g = vehicleGeometry(kind);
      const limb = g.getAttribute('limb') as THREE.BufferAttribute;
      const pivot = g.getAttribute('pivot') as THREE.BufferAttribute;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const r = WHEEL_R[kind];
      const nor = g.getAttribute('normal') as THREE.BufferAttribute;
      let maxRad = 0, capMaxRad = 0, wheelVerts = 0;
      for (let i = 0; i < limb.count; i++) {
        const tag = limb.getX(i);
        if (tag !== 4 && tag !== 5) continue;
        wheelVerts++;
        const dy = pos.getY(i) - pivot.getX(i);
        const dz = pos.getZ(i) - pivot.getY(i);
        // Completion Round 3 re-pin: caps are scaled by 1/cos(π/seg)
        // for the fragment circle-clip (outline reads round; fragments
        // beyond r are discarded). The tread BAND (radial normals)
        // still measures exactly r; cap verts (axial normals) may
        // reach r/cos(π/6) on 6-seg wheels.
        if (Math.abs(nor.getX(i)) > 0.5) capMaxRad = Math.max(capMaxRad, Math.hypot(dy, dz));
        else maxRad = Math.max(maxRad, Math.hypot(dy, dz));
        // Axle height = wheel radius (tyre touches the ground).
        expect(pivot.getX(i)).toBeCloseTo(r, 2);
      }
      expect(wheelVerts).toBeGreaterThan(0);
      expect(maxRad).toBeCloseTo(r, 2);
      expect(capMaxRad).toBeLessThanOrEqual(r / Math.cos(Math.PI / 6) + 0.005);
      g.dispose();
    }
  });
});

describe('Animation Round 2 — traffic runtime', () => {
  it('densities are unchanged after 300 updates (no new people/vehicles)', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const focus = new THREE.Vector3(0, 0, 0);
    for (let i = 0; i < 300; i++) t.update(1 / 60, focus);
    // Same pinned population as the Detail Round 4 / Animation Round 1
    // baselines (mesh.count is the distance-culled render count, not the
    // population — stats carries the cast).
    expect(t.stats.vehicles).toBe(203);
    expect(t.stats.people).toBe(53);
    expect(t.stats.byKind).toEqual({ moto: 135, car: 20, bus: 3, truck: 3, bicycle: 11, tempu: 31 });
    dispose(t);
  });

  it('wheel angles advance for moving vehicles; walker gait attributes exist', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    for (let i = 0; i < 300; i++) t.update(1 / 60);
    let maxWheel = 0;
    for (const m of t.bodies.values()) {
      const aWheel = m.geometry.getAttribute('aWheel') as THREE.InstancedBufferAttribute;
      expect(aWheel).toBeTruthy();
      for (let i = 0; i < aWheel.count; i++) maxWheel = Math.max(maxWheel, aWheel.getX(i));
    }
    expect(maxWheel).toBeGreaterThan(0);
    const walker = t.walkers.find((m) => m && m.count > 0)!;
    const aAnim = walker.geometry.getAttribute('aAnim') as THREE.InstancedBufferAttribute;
    expect(aAnim).toBeTruthy();
    expect(aAnim.itemSize).toBe(3);
    let maxGait = 0;
    for (let i = 0; i < aAnim.count; i++) maxGait = Math.max(maxGait, aAnim.getX(i));
    expect(maxGait).toBeGreaterThan(0); // somebody is walking at full gait
    dispose(t);
  });

  it('two fresh instances stay bit-identical (bounce + curvature are deterministic)', () => {
    const a = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const b = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    for (let i = 0; i < 240; i++) { a.update(1 / 60); b.update(1 / 60); }
    const ma = a.bodies.get('car:0') ?? a.bodies.get('moto:0')!;
    const mb = b.bodies.get('car:0') ?? b.bodies.get('moto:0')!;
    expect([...ma.instanceMatrix.array]).toEqual([...mb.instanceMatrix.array]);
    const wa = a.walkers.find((m) => m && m.count > 0)!;
    const wb = b.walkers.find((m) => m && m.count > 0)!;
    expect([...wa.instanceMatrix.array]).toEqual([...wb.instanceMatrix.array]);
    dispose(a);
    dispose(b);
  });
});

describe('Animation Round 2 — helicopter rotor spool + blur discs', () => {
  it('rotor spools up monotonically and disc opacity follows rotor speed', () => {
    const f = new HelicopterFlight([0, 0], 300);
    expect(f.rotorSpeed).toBe(0);
    expect(f.discAlpha).toBe(0);
    let prev = 0;
    for (let i = 0; i < 60 * 5; i++) {
      f.update(1 / 60);
      expect(f.rotorSpeed).toBeGreaterThanOrEqual(prev);
      expect(f.rotorSpeed).toBeLessThanOrEqual(ROTOR_RAD_PER_S);
      prev = f.rotorSpeed;
    }
    expect(f.rotorSpeed).toBeCloseTo(ROTOR_RAD_PER_S, 6);
    expect(f.discAlpha).toBeCloseTo(1, 6);
    // Half-way through the spool the discs are half-faded.
    const g = new HelicopterFlight([0, 0], 300);
    for (let i = 0; i < 60 * 1.57; i++) g.update(1 / 60);
    expect(g.discAlpha).toBeGreaterThan(0.4);
    expect(g.discAlpha).toBeLessThan(0.6);
  });

  it('shader keeps discs unspun and fades them with uDisc', () => {
    const { material, disc } = helicopterMaterial();
    const shader = {
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <clipping_planes_fragment>',
      uniforms: {} as Record<string, unknown>,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('rotor > 1.5 && rotor < 2.5'); // tail spins, discs (3/4) do not
    expect(shader.fragmentShader).toContain('uDisc');
    expect(shader.uniforms.uDisc).toBe(disc);
    material.dispose();
  });
});

describe('Animation Round 2 — water flow', () => {
  it('MeshBuilder emits aFlow when asked', () => {
    const mb = new MeshBuilder().setColor('#336699').setFlow(0.8, -0.6);
    mb.tri({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    const g = mb.build(false, false, false, true);
    const aFlow = g.getAttribute('aFlow') as THREE.BufferAttribute;
    expect(aFlow).toBeTruthy();
    expect(aFlow.itemSize).toBe(2);
    expect(aFlow.getX(0)).toBeCloseTo(0.8, 6);
    expect(aFlow.getY(0)).toBeCloseTo(-0.6, 6);
    g.dispose();
  });

  it('ribbon flow vectors point along the polyline direction', () => {
    const mb = new MeshBuilder().setColor('#336699');
    // Polyline travels +x then +z; flow speed 1.2.
    ribbon(mb, [[0, 0], [100, 0], [100, 100]], [0, 0, 0], 8, { flow: 1.2 });
    const g = mb.build(false, false, false, true);
    const aFlow = g.getAttribute('aFlow') as THREE.BufferAttribute;
    expect(aFlow.count).toBeGreaterThan(0);
    // First segment flows +x.
    expect(aFlow.getX(0)).toBeCloseTo(1.2, 5);
    expect(aFlow.getY(0)).toBeCloseTo(0, 5);
    // Last vertex flows +z.
    expect(aFlow.getX(aFlow.count - 1)).toBeCloseTo(0, 5);
    expect(aFlow.getY(aFlow.count - 1)).toBeCloseTo(1.2, 5);
    g.dispose();
  });

  it('patchWaterGlint flow variant declares aFlow; plain variant does not', () => {
    const fake = () => ({
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>',
      uniforms: {} as Record<string, unknown>,
    }) as unknown as THREE.WebGLProgramParametersWithUniforms;
    const flowMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchWaterGlint(flowMat, true);
    const s1 = fake();
    flowMat.onBeforeCompile(s1, null as unknown as THREE.WebGLRenderer);
    expect(s1.vertexShader).toContain('attribute vec2 aFlow;');
    expect(s1.fragmentShader).toContain('vFlow');
    expect(flowMat.userData.waterFlow).toBe(1);
    const plainMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchWaterGlint(plainMat);
    const s2 = fake();
    plainMat.onBeforeCompile(s2, null as unknown as THREE.WebGLRenderer);
    expect(s2.vertexShader).not.toContain('aFlow');
    expect(plainMat.userData.waterFlow).toBe(0);
    flowMat.dispose();
    plainMat.dispose();
  });
});
