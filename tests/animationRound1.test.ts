import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  Traffic, angleDelta, approachSpeed, bankFor, pedalPhaseFor, pitchFor, turnToward, walkPhaseFor,
  PEDAL_RAD_PER_M, WALK_RAD_PER_M,
} from '../src/scene/traffic';
import { AmbientHelicopter, buildHelicopterGeometry, helicopterMaterial, HelicopterFlight, ROTOR_RAD_PER_S } from '../src/scene/helicopter';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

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

describe('Animation Round 1 — motion helpers', () => {
  it('approachSpeed eases with accel/brake limits and never overshoots', () => {
    // From rest toward 10 m/s at 2 m/s²: after 1 s exactly 2, after 10 s exactly 10.
    let v = 0;
    for (let i = 0; i < 60; i++) v = approachSpeed(v, 10, 2, 4, 1 / 60);
    expect(v).toBeCloseTo(2, 6);
    for (let i = 0; i < 600; i++) v = approachSpeed(v, 10, 2, 4, 1 / 60);
    expect(v).toBe(10);
    // Braking from 10 to 0 at 4 m/s²: after 1 s exactly 6, never negative.
    v = 10;
    for (let i = 0; i < 60; i++) v = approachSpeed(v, 0, 2, 4, 1 / 60);
    expect(v).toBeCloseTo(6, 6);
    for (let i = 0; i < 600; i++) v = approachSpeed(v, 0, 2, 4, 1 / 60);
    expect(v).toBe(0);
    // A single huge step lands on the target, not past it.
    expect(approachSpeed(0, 5, 100, 100, 10)).toBe(5);
    expect(approachSpeed(5, 0, 100, 100, 10)).toBe(0);
  });

  it('turnToward respects the turn-rate limit and takes the shortest arc', () => {
    const maxStep = 1.5 / 60;
    let yaw = 0;
    for (let i = 0; i < 30; i++) {
      const next = turnToward(yaw, Math.PI, 1.5, 1 / 60);
      expect(Math.abs(angleDelta(yaw, next))).toBeLessThanOrEqual(maxStep + 1e-9);
      yaw = next;
    }
    expect(yaw).toBeCloseTo(0.75, 6); // 30 steps × 1.5 rad/s × 1/60 s
    // Shortest arc across the ±π seam.
    expect(angleDelta(3.0, -3.0)).toBeCloseTo(Math.PI * 2 - 6.0, 9);
    expect(turnToward(3.0, -3.0, 10, 0.1)).toBeGreaterThan(3.0);
  });

  it('walk phase is tied to distance (feet plant, no skating)', () => {
    expect(walkPhaseFor(0)).toBe(0);
    // One full cycle (two steps) per 1.5 m.
    expect(walkPhaseFor(1.5)).toBeCloseTo(Math.PI * 2, 9);
    expect(WALK_RAD_PER_M).toBeCloseTo((Math.PI * 2) / 1.5, 9);
    // Phase depends only on distance travelled, not on time.
    let a = 0, b = 0;
    for (let i = 0; i < 100; i++) a += walkPhaseFor(0.02); // 100 × 2 cm steps
    b = walkPhaseFor(2); // one 2 m step
    expect(a).toBeCloseTo(b, 9);
  });

  it('pedal phase advances with distance at a realistic cadence', () => {
    expect(pedalPhaseFor(0)).toBe(0);
    expect(pedalPhaseFor(1)).toBeCloseTo(PEDAL_RAD_PER_M, 9);
    // 0.3 rev/m at the 4 m/s bicycle cruise ≈ 72 rpm.
    const rpm = (PEDAL_RAD_PER_M / (Math.PI * 2)) * 4 * 60;
    expect(rpm).toBeGreaterThan(55);
    expect(rpm).toBeLessThan(90);
  });

  it('bank: two-wheelers lean into the turn, four-wheelers roll out slightly', () => {
    // Positive yawRate turns the nose toward +X; leaning the top toward +X
    // is a negative rotation.z, so two-wheeler bank has the opposite sign.
    expect(bankFor(0.2, 8, 'moto')).toBeLessThan(0);
    expect(bankFor(-0.2, 8, 'bicycle')).toBeGreaterThan(0);
    expect(bankFor(0.2, 8, 'car')).toBeGreaterThan(0);
    expect(Math.abs(bankFor(0.2, 8, 'car'))).toBeLessThan(Math.abs(bankFor(0.2, 8, 'moto')));
    // Clamped, and zero when going straight.
    expect(bankFor(0, 8, 'moto')).toBeCloseTo(0, 9);
    expect(Math.abs(bankFor(5, 30, 'moto'))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(bankFor(5, 30, 'bus'))).toBeLessThanOrEqual(0.07);
  });

  it('pitch: nose rises under power, dives under braking, clamped', () => {
    expect(pitchFor(2)).toBeLessThan(0); // accelerating → nose up (negative x-rotation)
    expect(pitchFor(-3)).toBeGreaterThan(0); // braking → nose down
    expect(pitchFor(0)).toBeCloseTo(0, 9);
    expect(pitchFor(-100)).toBeLessThanOrEqual(0.07);
    expect(pitchFor(100)).toBeGreaterThanOrEqual(-0.05);
  });
});

describe('Animation Round 1 — traffic integration (densities pinned)', () => {
  it('counts are unchanged after 300 updates; walkers and bicycles carry a live phase', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const focus = new THREE.Vector3(0, 0, 0);
    t.update(1 / 60, focus);
    const walkerMesh = t.walkers.find((m) => m && m.count > 0)!;
    const phaseAttr = walkerMesh.geometry.getAttribute('aPhase') as THREE.InstancedBufferAttribute;
    expect(phaseAttr).toBeTruthy();
    const phaseBefore = [...(phaseAttr.array as Float32Array)];
    // R100 re-pin: bicycles joined the far-LOD split, so pedal
    // phase may live in the far meshes; sample near+far combined.
    const bikePhases = ['bicycle:0', 'bicycle:1', 'bicycle:0:far', 'bicycle:1:far']
      .map((k) => t.bodies.get(k)?.geometry.getAttribute('aPhase') as THREE.InstancedBufferAttribute)
      .filter(Boolean);
    expect(bikePhases.length).toBeGreaterThan(0);
    const bikeBefore = bikePhases.flatMap((a) => [...(a.array as Float32Array)]);
    for (let i = 0; i < 300; i++) t.update(1 / 60, focus);
    // Densities pinned: same cast as the Detail Round 4 baseline.
    expect(t.stats.vehicles).toBe(203);
    expect(t.stats.people).toBe(53);
    expect(t.stats.byKind).toEqual({ moto: 135, car: 20, bus: 3, truck: 3, bicycle: 11, tempu: 31 });
    // Walk and pedal phases advanced with distance travelled.
    const phaseAfter = [...(phaseAttr.array as Float32Array)];
    const bikeAfter = bikePhases.flatMap((a) => [...(a.array as Float32Array)]);
    expect(phaseAfter.some((v, i) => v !== phaseBefore[i])).toBe(true);
    expect(bikeAfter.some((v, i) => v !== bikeBefore[i])).toBe(true);
    dispose(t);
  });

  it('construction + motion remain deterministic (identical matrices)', () => {
    const a = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const b = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const focus = new THREE.Vector3(0, 0, 0);
    for (let i = 0; i < 120; i++) { a.update(1 / 60, focus); b.update(1 / 60, focus); }
    const ma = a.walkers.find((m) => m && m.count > 0)!;
    const mb = b.walkers.find((m) => m && m.count > 0)!;
    expect([...ma.instanceMatrix.array]).toEqual([...mb.instanceMatrix.array]);
    const va = a.bodies.get('moto:0')!;
    const vb = b.bodies.get('moto:0')!;
    expect([...va.instanceMatrix.array]).toEqual([...vb.instanceMatrix.array]);
    dispose(a);
    dispose(b);
  });

  it('vehicle geometry is unchanged (limb attribute only, same triangles)', () => {
    // Animation Round 2 re-pin: real spinning wheels (tags 4/5) were merged
    // into the same bodies and the walker trousers split into shin + thigh
    // with a head tag (6) — geometry grew, draw calls did not.
    // Vehicle Round 1 re-pin: moto +2 (headlight lens quad); bicycle
    // unchanged (centre-line wheels keep both caps).
    const tris = (g: THREE.BufferGeometry) => (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    // Vehicle Completion re-pin: moto +8 (mirror fins), bicycle −16
    // (6-segment wheels). Realism Round 6 re-pin: moto −26 net (6-seg
    // wheels, leg fins, contact quad), bicycle +10 (hair + contact quad).
    expect(tris(t.bodies.get('moto:0')!.geometry)).toBe(396);
    expect(tris(t.bodies.get('bicycle:0')!.geometry)).toBe(272); // People Realism Round: +8 rider arm fins, −12 leg fins
    const limb = t.bodies.get('bicycle:0')!.geometry.getAttribute('limb') as THREE.BufferAttribute;
    const tags = new Set<number>();
    for (let i = 0; i < limb.count; i++) tags.add(limb.getX(i));
    expect(tags).toEqual(new Set([0, 1, 2, 4, 5])); // body + two pedal legs + two wheels
    const wLimb = t.walkers.find((m) => m)!.geometry.getAttribute('limb') as THREE.BufferAttribute;
    const wTags = new Set<number>();
    for (let i = 0; i < wLimb.count; i++) wTags.add(wLimb.getX(i));
    expect(wTags).toEqual(new Set([0, 1, 2, 3, 6, 10, 11, 12, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31])); // + OVERHAUL PHASE 2 cast accessory fins (20-31)
    dispose(t);
  });
});

describe('Animation Round 1 — ambient helicopter', () => {
  it('geometry is one merged low-poly mesh with body + two rotor tags', () => {
    const g = buildHelicopterGeometry();
    const tris = (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;
    expect(tris).toBeGreaterThan(300);
    expect(tris).toBeLessThan(2200); // R104 smooth shell + airframe detail, one mesh
    const rotor = g.getAttribute('rotor') as THREE.BufferAttribute;
    const tags = new Set<number>();
    for (let i = 0; i < rotor.count; i++) tags.add(rotor.getX(i));
    // Animation Round 2 re-pin: tags 3/4 are the translucent blur discs
    // merged into the same draw call.
    expect(tags).toEqual(new Set([0, 1, 2, 3, 4]));
    g.computeBoundingBox();
    // Rotor disc spans ~9 m; fuselage + boom fits a light helicopter.
    expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeGreaterThan(8.5);
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeGreaterThan(6.5);
    g.dispose();
  });

  it('material shader spins both rotors from one angle uniform', () => {
    const { material, rotor } = helicopterMaterial();
    const shader = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '', uniforms: {} as Record<string, unknown> } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('uniform float uRotor;');
    expect(shader.vertexShader).toContain('attribute float rotor;');
    expect(shader.vertexShader).toContain('uRotor * 5.1'); // tail rotor geared up
    expect(shader.uniforms.uRotor).toBe(rotor);
    material.dispose();
  });

  it('rotor angle advances with time at the rotor rate', () => {
    // Animation Round 2 re-pin: the rotor now spools up from rest
    // (10 rad/s²) so the blur discs can fade in with speed. After the
    // ~3.2 s spool the angle advances at the full rotor rate.
    const f = new HelicopterFlight([0, 0], 300);
    expect(f.rotorAngle).toBe(0);
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    expect(f.rotorSpeed).toBeCloseTo(10, 4); // 1 s of spool-up
    expect(f.rotorAngle).toBeCloseTo(5.08, 1); // ∫₀¹ 10t dt ≈ 5 rad (semi-implicit sum)
    for (let i = 0; i < 60 * 4; i++) f.update(1 / 60);
    expect(f.rotorSpeed).toBeCloseTo(ROTOR_RAD_PER_S, 6);
    const before = f.rotorAngle;
    f.update(0.5);
    expect(f.rotorAngle - before).toBeCloseTo(ROTOR_RAD_PER_S * 0.5, 6);
  });

  it('speed eases toward cruise (no instant full speed)', () => {
    const f = new HelicopterFlight([0, 0], 300);
    expect(f.speed).toBe(0);
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    expect(f.speed).toBeGreaterThan(2.5);
    expect(f.speed).toBeLessThanOrEqual(3.01); // 3 m/s² for 1 s
    for (let i = 0; i < 60 * 20; i++) f.update(1 / 60);
    expect(f.speed).toBeCloseTo(f.cruise, 3);
  });

  it('stays above rooftops and inside its circuit bounds for a full lap', () => {
    const centre: [number, number] = [120, -80];
    const f = new HelicopterFlight(centre, 300, 85);
    let minY = Infinity, maxY = -Infinity, maxR = 0, minR = Infinity;
    // ~100 s of flight: more than one full lap at cruise.
    for (let i = 0; i < 2000; i++) {
      f.update(0.05);
      minY = Math.min(minY, f.pos.y);
      maxY = Math.max(maxY, f.pos.y);
      const r = Math.hypot(f.pos.x - centre[0], f.pos.z - centre[1]);
      maxR = Math.max(maxR, r);
      minR = Math.min(minR, r);
    }
    expect(minY).toBeGreaterThanOrEqual(70); // altitude 85 ± 12 variation
    expect(maxY).toBeLessThanOrEqual(100);
    expect(maxR).toBeLessThanOrEqual(300 * 1.25);
    expect(minR).toBeGreaterThanOrEqual(300 * 0.7);
    expect(f.speed).toBeCloseTo(f.cruise, 2);
  });

  it('banks into the turn (up vector tilts toward the circuit centre)', () => {
    const centre: [number, number] = [0, 0];
    const f = new HelicopterFlight(centre, 300, 85);
    for (let i = 0; i < 60 * 30; i++) f.update(1 / 60); // settle at cruise
    let checked = 0;
    for (let i = 0; i < 60 * 20; i++) {
      f.update(1 / 60);
      if (i % 60 !== 0) continue;
      const up = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(f.pitch, f.yaw, f.bank, 'YXZ'));
      const toCentre = new THREE.Vector3(centre[0] - f.pos.x, 0, centre[1] - f.pos.z).normalize();
      expect(up.x * toCentre.x + up.z * toCentre.z).toBeGreaterThan(0.03);
      expect(Math.abs(f.bank)).toBeGreaterThan(0.05);
      expect(Math.abs(f.bank)).toBeLessThanOrEqual(0.4);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('pitches slightly nose-down at cruise on average', () => {
    const f = new HelicopterFlight([0, 0], 300, 85);
    for (let i = 0; i < 60 * 30; i++) f.update(1 / 60);
    let sum = 0, n = 0;
    for (let i = 0; i < 60 * 60; i++) { f.update(1 / 60); sum += f.pitch; n++; }
    expect(sum / n).toBeLessThan(-0.03); // nose-down is negative pitch here
  });

  it('scene object is a single mesh that follows the flight', () => {
    const h = new AmbientHelicopter([0, 0], 300);
    expect(h.mesh.isMesh).toBe(true);
    expect(h.mesh.children.length).toBe(0);
    const p0 = h.mesh.position.clone();
    for (let i = 0; i < 120; i++) h.update(1 / 60);
    expect(h.mesh.position.distanceTo(p0)).toBeGreaterThan(1);
    expect(h.mesh.position.y).toBeGreaterThanOrEqual(70);
    h.dispose();
  });
});
