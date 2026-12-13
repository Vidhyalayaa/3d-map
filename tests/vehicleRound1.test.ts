import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  Traffic, WHEEL_R, applyLimbMotion, applyTint, applyVehicleDetail, bounceFor,
  narrowFactor, steerFor, turnSpeedFactor, vehicleGeometry, VEHICLE_LIMBS, BICYCLE_LIMBS,
  MIN_FOLLOW_GAP, lanesOverlap,
} from '../src/scene/traffic';
import { VEHICLE_KINDS, type VehicleKind } from '../src/scene/trafficModel';
import { buildStreetDetails, parkedLeanFor, scooterGeometry } from '../src/scene/streetDetails';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('vr1/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('vr1/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('vr1/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
  path('vr1/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <color_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\nvoid main() {}',
  uniforms: {} as Record<string, unknown>,
});

describe('Vehicle Round 1 — dimensions in real ranges, wheels on the ground', () => {
  // Real Nepalese vehicle classes: commuter moto ~1.9–2.0 m, hatchback/sedan
  // 3.8–4.4 m × 1.7–1.8 m (mirrors ~1.95), local bus ~11 m × 2.5 m, medium
  // truck ~7.5 m, e-rickshaw ~2.5–2.7 m × 1.35 m. Heights include riders
  // where the model carries one.
  const RANGES: Record<VehicleKind, { l: [number, number]; w: [number, number]; h: [number, number] }> = {
    moto: { l: [1.8, 2.1], w: [0.4, 0.75], h: [1.6, 1.85] },
    car: { l: [3.6, 4.6], w: [1.7, 2.0], h: [1.4, 1.7] },
    bus: { l: [9.5, 12], w: [2.4, 2.9], h: [2.9, 3.3] },
    truck: { l: [6, 8.5], w: [2.3, 2.6], h: [2.8, 3.4] },
    bicycle: { l: [1.6, 1.9], w: [0.35, 0.5], h: [1.6, 1.85] },
    tempu: { l: [2.3, 2.8], w: [1.3, 1.5], h: [1.8, 2.05] },
  };
  it('every kind measures inside its real-world range and touches y=0', () => {
    for (const kind of VEHICLE_KINDS) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const r = RANGES[kind];
      expect(b.max.z - b.min.z, `${kind} length`).toBeGreaterThanOrEqual(r.l[0]);
      expect(b.max.z - b.min.z, `${kind} length`).toBeLessThanOrEqual(r.l[1]);
      expect(b.max.x - b.min.x, `${kind} width`).toBeGreaterThanOrEqual(r.w[0]);
      expect(b.max.x - b.min.x, `${kind} width`).toBeLessThanOrEqual(r.w[1]);
      expect(b.max.y - b.min.y, `${kind} height`).toBeGreaterThanOrEqual(r.h[0]);
      expect(b.max.y - b.min.y, `${kind} height`).toBeLessThanOrEqual(r.h[1]);
      // Wheel contact: the lowest geometry point is the tyre bottom at y=0.
      expect(Math.abs(b.min.y), `${kind} ground contact`).toBeLessThan(0.002);
      g.dispose();
    }
  });

  it('runtime ride height keeps tyres on the road (no float, no sink)', () => {
    // update() places vehicles at road height + 0.04 + bounceY; bounceFor
    // is bounded by 1.6 × per-kind amplitude. Sweep the whole envelope.
    for (const kind of VEHICLE_KINDS) {
      let lo = Infinity, hi = -Infinity;
      for (let d = 0; d < 400; d += 0.37) {
        for (const speed of [1, 3, 6, 12]) {
          const y = 0.04 + bounceFor(d, speed, kind, 1.37);
          lo = Math.min(lo, y); hi = Math.max(hi, y);
        }
      }
      expect(lo, `${kind} never sinks`).toBeGreaterThanOrEqual(0);
      expect(hi, `${kind} float bounded`).toBeLessThanOrEqual(0.08);
    }
  });

  it('parked two-wheeler geometry is grounded (was floating)', () => {
    const sc = scooterGeometry();
    sc.computeBoundingBox();
    expect(Math.abs(sc.boundingBox!.min.y)).toBeLessThan(0.002);
    sc.dispose();
    const g = buildStreetDetails(FIXTURE_PATHS, []);
    const bikes = g.getObjectByName('detail-parked-bikes') as THREE.InstancedMesh;
    bikes.geometry.computeBoundingBox();
    expect(Math.abs(bikes.geometry.boundingBox!.min.y)).toBeLessThan(0.002);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
    });
  });
});

describe('Vehicle Round 1 — steering', () => {
  it('steerFor: sign follows turn direction, clamped, wheelbase-aware', () => {
    expect(steerFor(0.5, 5, 'car')).toBeGreaterThan(0); // left turn → wheels yaw left (+)
    expect(steerFor(-0.5, 5, 'car')).toBeLessThan(0);
    expect(steerFor(0, 5, 'car')).toBe(0);
    expect(Math.abs(steerFor(3, 1, 'bus'))).toBeLessThanOrEqual(0.55);
    // Same yaw rate/speed: the long-wheelbase bus steers more than a car.
    expect(Math.abs(steerFor(0.3, 6, 'bus'))).toBeGreaterThan(Math.abs(steerFor(0.3, 6, 'car')));
    // Faster at the same yaw rate → less steer (wider arc).
    expect(Math.abs(steerFor(0.3, 12, 'car'))).toBeLessThan(Math.abs(steerFor(0.3, 3, 'car')));
  });

  it('limb shader carries the steering block for vehicle configs only', () => {
    for (const cfg of [VEHICLE_LIMBS, BICYCLE_LIMBS]) {
      const mat = applyLimbMotion(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), cfg);
      const s = fakeShader();
      mat.onBeforeCompile(s as never, undefined as never);
      expect(s.vertexShader).toContain('attribute float pivotX;');
      expect(s.vertexShader).toContain('limb > 3.5 && limb < 4.5'); // front wheels only
      expect(s.vertexShader).toContain('cos(aAnim.y)');
      mat.dispose();
    }
  });

  it('vehicles steer through a bend at runtime (aAnim.y written)', () => {
    const bent = [path('vr1/bend', [[-300, 0], [0, 0], [0, 300]], 'primary', 12)];
    const t = new Traffic(bent, [], [], 2400, 700, 'left');
    for (let i = 0; i < 900; i++) t.update(1 / 60);
    const steers = t.debugVehicles().map((v) => v.steer);
    expect(Math.max(...steers.map(Math.abs))).toBeGreaterThan(0.03);
    let attrMax = 0;
    for (const m of t.bodies.values()) {
      const a = m.geometry.getAttribute('aAnim') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < a.count; i++) attrMax = Math.max(attrMax, Math.abs(a.getY(i)));
    }
    expect(attrMax).toBeGreaterThan(0.03);
    dispose(t);
  });
});

describe('Vehicle Round 1 — detail shader', () => {
  it('car detail shader: glass gradient, seams, lamps, rims (moving + parked variants)', () => {
    for (const limbs of [true, false]) {
      const mat = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', limbs);
      const s = fakeShader();
      mat.onBeforeCompile(s as never, undefined as never);
      expect(s.vertexShader).toContain('vVehPos = transformed;');
      expect(s.vertexShader).toContain('vVehGlass');
      if (!limbs) expect(s.vertexShader).toContain('attribute float pivotX;');
      expect(s.fragmentShader).toContain('vehNoise');
      // Vehicle Round 2 re-pin: the flat sky gradient became a fresnel
      // environment reflection (R96: live sky uniforms, was hardcoded day-blue).
      expect(s.fragmentShader).toContain('uVehSkyZenith * 0.60'); // live-sky env reflection top of glass
      expect(s.fragmentShader).toContain('abs(vp.z - 0.880)'); // front door seam
      expect(s.fragmentShader).toContain('0.795775'); // 5-spoke rim pattern
      expect(s.fragmentShader).toContain('3.8197'); // tread grooves
      mat.dispose();
    }
  });

  it('bus/truck/tempu variants carry their own systems; moto/bicycle stay minimal', () => {
    const bus = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'bus', true);
    const sb = fakeShader();
    bus.onBeforeCompile(sb as never, undefined as never);
    expect(sb.fragmentShader).toContain('5.464'); // window pillar rhythm
    bus.dispose();
    const truck = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'truck', true);
    const st = fakeShader();
    truck.onBeforeCompile(st as never, undefined as never);
    expect(st.fragmentShader).toContain('fract((vp.z + 3.8) / 1.3'); // cargo panel joints
    truck.dispose();
    const moto = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'moto', true);
    const sm = fakeShader();
    moto.onBeforeCompile(sm as never, undefined as never);
    expect(sm.fragmentShader).not.toContain('uVehSkyHorizon * 0.42'); // no glass system (R96 live-sky env)
    expect(sm.fragmentShader).toContain('0.795775'); // wheels still detailed
    moto.dispose();
  });

  it('plates stay blank red quads, front and rear (no invented numbers)', () => {
    const g = vehicleGeometry('car');
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const red = new THREE.Color('#a52a2a');
    let front = 0, rear = 0;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - red.r) < 0.01 && Math.abs(col.getY(i) - red.g) < 0.01 && Math.abs(col.getZ(i) - red.b) < 0.01) {
        if (pos.getZ(i) > 2) front++; else if (pos.getZ(i) < -2) rear++;
      }
    }
    expect(front).toBe(6); // one quad = 2 tris = 6 verts
    expect(rear).toBe(6);
    g.dispose();
  });
});

describe('Vehicle Round 1 — traffic mix and behaviour', () => {
  it('densities unchanged (pinned population)', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    t.update(0.016);
    expect(t.stats.vehicles).toBe(203);
    expect(t.stats.people).toBe(53);
    expect(t.stats.byKind).toEqual({ moto: 135, car: 20, bus: 3, truck: 3, bicycle: 11, tempu: 31 });
    dispose(t);
  });

  // Completion Round 3: explicit timeout — 1800 traffic updates take
  // ~3 s alone and flake past the 5 s default under parallel test load
  // (assertions unchanged).
  it('driving, stopped-in-traffic and parked vehicles all present', { timeout: 30000 }, () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    // Sample over 30 s of traffic: queues form and dissolve at the
    // fixture junctions, so stopped vehicles are transient.
    let sawDriving = false, sawStopped = false;
    for (let i = 0; i < 1800; i++) {
      t.update(1 / 60);
      if (i % 60 === 0) {
        const shown = t.debugVehicles().filter((v) => v.fade > 0.5);
        if (shown.some((v) => v.speed > 2)) sawDriving = true;
        if (shown.some((v) => v.speed < 0.3)) sawStopped = true;
      }
    }
    expect(sawDriving).toBe(true);
    expect(sawStopped).toBe(true);
    dispose(t);
    const g = buildStreetDetails(FIXTURE_PATHS, []);
    const byName = new Map<string, THREE.InstancedMesh>();
    g.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) byName.set(m.name, m);
    });
    expect(byName.get('detail-parked-cars')!.count).toBeGreaterThan(0);
    expect(byName.get('detail-parked-bikes')!.count + byName.get('detail-parked-scooters')!.count).toBeGreaterThan(0);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
    });
  });

  it('no same-lane overlap after 300 updates (R3 guarantee holds)', () => {
    const LENGTHS: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
    const WIDTHS: Record<VehicleKind, number> = { moto: 0.46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: 0.42, tempu: 1.35 };
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    for (let i = 0; i < 300; i++) t.update(1 / 60);
    const vs = t.debugVehicles().filter((v) => v.fade >= 0.3);
    let minGap = Infinity;
    for (let i = 0; i < vs.length; i++) {
      for (let j = 0; j < vs.length; j++) {
        if (i === j) continue;
        const a = vs[i], b = vs[j];
        if (a.path !== b.path || a.dir !== b.dir) continue;
        if (!lanesOverlap(a.lateral, WIDTHS[a.kind], b.lateral, WIDTHS[b.kind])) continue;
        const ds = (b.d - a.d) * a.dir;
        if (ds <= 0) continue;
        minGap = Math.min(minGap, ds - (LENGTHS[a.kind] + LENGTHS[b.kind]) / 2);
      }
    }
    expect(minGap).toBeGreaterThanOrEqual(MIN_FOLLOW_GAP - 0.15);
    dispose(t);
  });

  it('narrowFactor / turnSpeedFactor: large vehicles slow on narrow roads and turns', () => {
    expect(narrowFactor('car', 4)).toBe(1);
    expect(narrowFactor('moto', 3)).toBe(1);
    expect(narrowFactor('bus', 4.5)).toBe(0.55);
    expect(narrowFactor('truck', 6)).toBe(0.75);
    expect(narrowFactor('bus', 9)).toBe(1);
    expect(turnSpeedFactor('car', Math.PI / 2)).toBeCloseTo(0.35, 5);
    expect(turnSpeedFactor('bus', Math.PI / 2)).toBeCloseTo(0.35 * 0.35, 5);
    expect(turnSpeedFactor('bus', 0)).toBe(1);
  });

  it('parked two-wheelers lean on their stands (hash lean, both sides)', () => {
    let pos = 0, neg = 0;
    for (let x = -400; x <= 400; x += 29) {
      for (let z = -400; z <= 400; z += 31) {
        const lean = parkedLeanFor(x, z);
        expect(Math.abs(lean)).toBeGreaterThanOrEqual(0.09);
        expect(Math.abs(lean)).toBeLessThanOrEqual(0.16);
        expect(parkedLeanFor(x, z)).toBe(lean); // deterministic
        if (lean > 0) pos++; else neg++;
      }
    }
    expect(pos).toBeGreaterThan(0);
    expect(neg).toBeGreaterThan(0);
    // Runtime: placed bike/scooter instances are actually tilted.
    const g = buildStreetDetails(FIXTURE_PATHS, []);
    const up = new THREE.Vector3();
    let tilted = 0, total = 0;
    for (const name of ['detail-parked-bikes', 'detail-parked-scooters']) {
      const m = g.getObjectByName(name) as THREE.InstancedMesh;
      for (let i = 0; i < m.count; i++) {
        const mat = new THREE.Matrix4().fromArray(m.instanceMatrix.array as unknown as number[], i * 16);
        up.set(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(mat));
        total++;
        if (Math.acos(Math.min(1, up.y)) > 0.05) tilted++;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(tilted / total).toBeGreaterThan(0.9);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
    });
  });

  it('wheel radii unchanged (rolling contract from Animation Round 2)', () => {
    expect(WHEEL_R).toEqual({ moto: 0.32, car: 0.33, bus: 0.48, truck: 0.5, bicycle: 0.34, tempu: 0.26 });
  });
});
