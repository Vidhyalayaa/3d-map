import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  Traffic, MIN_FOLLOW_GAP, desiredGapFor, followCapSpeed, lanesOverlap,
} from '../src/scene/traffic';
import { MeshBuilder, flowProfileFor, foamForCrossing, ribbon } from '../src/scene/geometry';
import { densifyNearCrossings, waterCrossingAlongs, waterwayFlowVecs } from '../src/scene/landscape';
import { patchWaterGlint } from '../src/scene/visualPatches';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';
import type { VehicleKind } from '../src/scene/trafficModel';

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

// Three roads meeting at the origin — vehicles turn here, walkers cross here.
const JUNCTION_PATHS = [
  path('r5/a', [[-200, 0], [0, 0]], 'primary', 12),
  path('r5/b', [[0, 0], [200, 0]], 'primary', 12),
  path('r5/c', [[0, 0], [0, 200]], 'residential', 6.6),
];

const LEN: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
const WID: Record<VehicleKind, number> = { moto: .46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: .42, tempu: 1.35 };

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

describe('Animation Round 3 — behaviour helpers', () => {
  it('desiredGapFor grows with speed from a standstill gap', () => {
    expect(desiredGapFor(0)).toBeCloseTo(2.2, 9);
    expect(desiredGapFor(10)).toBeCloseTo(11.2, 9);
    expect(desiredGapFor(5)).toBeGreaterThan(desiredGapFor(2));
    expect(desiredGapFor(-3)).toBeCloseTo(2.2, 9); // never negative-speed nonsense
  });

  it('followCapSpeed is unconstrained beyond the desired gap, proportional inside it', () => {
    expect(followCapSpeed(10, 15, 11.2)).toBe(Infinity);
    expect(followCapSpeed(10, 11.2, 11.2)).toBe(Infinity);
    expect(followCapSpeed(10, 5.6, 11.2)).toBeCloseTo(5, 9);
    expect(followCapSpeed(10, 0, 11.2)).toBe(0);
    expect(followCapSpeed(0, 5, 11.2)).toBe(0); // stopped leader stops the follower
  });

  it('lanesOverlap matches body widths plus a margin', () => {
    expect(lanesOverlap(1.5, 1.9, 1.5, 1.9)).toBe(true); // same lane
    expect(lanesOverlap(1.5, 1.9, 4.5, 1.9)).toBe(false); // adjacent lane
    expect(lanesOverlap(0, 0.46, 1.4, 1.9)).toBe(true); // moto filtering beside a car
    expect(lanesOverlap(0, 0.46, 1.6, 1.9)).toBe(false);
  });

  it('flowProfileFor is fastest mid-channel, slowest at the banks', () => {
    expect(flowProfileFor(0)).toBe(1);
    expect(flowProfileFor(1)).toBeCloseTo(0.45, 9);
    expect(flowProfileFor(-1)).toBeCloseTo(0.45, 9);
    expect(flowProfileFor(0.5)).toBeCloseTo(0.8625, 9);
    expect(flowProfileFor(2)).toBeCloseTo(0.45, 9); // clamped
    expect(flowProfileFor(0.2)).toBeGreaterThan(flowProfileFor(0.8));
  });

  it('foamForCrossing peaks at the pier and decays downstream', () => {
    expect(foamForCrossing(0)).toBeCloseTo(0.9, 9);
    expect(foamForCrossing(26)).toBe(0);
    expect(foamForCrossing(40)).toBe(0);
    expect(foamForCrossing(-7)).toBe(0);
    expect(foamForCrossing(-3)).toBeGreaterThan(0);
    expect(foamForCrossing(5)).toBeGreaterThan(foamForCrossing(15));
    expect(foamForCrossing(15)).toBeGreaterThan(0);
  });
});

describe('Animation Round 3 — river flow geometry', () => {
  it('ribbon emits aLat (±1 at banks) and aFoam alongside aFlow', () => {
    const mb = new MeshBuilder().setColor('#336699');
    ribbon(mb, [[0, 0], [100, 0]], [0, 0], 10, { flow: 1, foam: [0.9, 0] });
    const g = mb.build(false, false, true, true, true);
    const aLat = g.getAttribute('aLat') as THREE.BufferAttribute;
    const aFoam = g.getAttribute('aFoam') as THREE.BufferAttribute;
    expect(aLat).toBeTruthy();
    expect(aFoam).toBeTruthy();
    const lats = [...(aLat.array as Float32Array)];
    expect(Math.min(...lats)).toBeCloseTo(-1, 5);
    expect(Math.max(...lats)).toBeCloseTo(1, 5);
    // Foam fades from the first point (0.9) to the second (0).
    expect(Math.max(...(aFoam.array as Float32Array))).toBeCloseTo(0.9, 5);
    expect(Math.min(...(aFoam.array as Float32Array))).toBeCloseTo(0, 5);
    g.dispose();
  });

  it('waterCrossingAlongs finds where a data road crosses data water (tunnels excluded)', () => {
    const river = { pts: [[0, -100], [0, 100]] as [number, number][], cum: [0, 200] };
    const bridge = path('r5/bridge', [[-50, 20], [50, 20]], 'primary', 12);
    const tunnel = path('r5/tunnel', [[-50, -20], [50, -20]], 'primary', 12);
    tunnel.road.tunnel = true;
    const far = path('r5/far', [[-50, 500], [50, 500]], 'primary', 12);
    const out = waterCrossingAlongs([bridge, tunnel, far], [river]);
    expect(out[0]).toHaveLength(1);
    expect(out[0][0]).toBeCloseTo(120, 5); // 20 m north of the midpoint
  });

  it('densifyNearCrossings tightens spacing near crossings only', () => {
    const pts: [number, number][] = [[0, 0], [0, 200]];
    const cum = [0, 200];
    const dense = densifyNearCrossings(pts, cum, [100]);
    expect(dense.pts.length).toBeGreaterThan(2);
    // Near the crossing (along 70–130) spacing ≤ 4 m.
    for (let i = 0; i + 1 < dense.cum.length; i++) {
      const mid = (dense.cum[i] + dense.cum[i + 1]) / 2;
      if (mid > 70 && mid < 130) expect(dense.cum[i + 1] - dense.cum[i]).toBeLessThanOrEqual(4.01);
    }
    // No crossings → unchanged.
    expect(densifyNearCrossings(pts, cum, []).pts).toBe(pts);
  });

  it('waterwayFlowVecs bends a tributary toward the receiving stream at a confluence', () => {
    // Main stream flows +x along z=0; tributary flows +z into it at x=50.
    const main = { pts: [[0, 0], [100, 0]] as [number, number][], cum: [0, 100] };
    const tribPts: [number, number][] = [[50, -60], [50, -30], [50, -10], [50, 0]];
    const tribCum = [0, 30, 50, 60];
    const vecs = waterwayFlowVecs(tribPts, tribCum, 1, [main]);
    // Far from the junction the flow is untouched (+z).
    expect(vecs[0][0]).toBeCloseTo(0, 5);
    expect(vecs[0][1]).toBeCloseTo(1, 5);
    // At the mouth it has bent substantially toward +x.
    expect(vecs[3][0]).toBeGreaterThan(0.5);
    // A stream with no neighbour keeps its own direction everywhere.
    const solo = waterwayFlowVecs(tribPts, tribCum, 1, []);
    expect(solo[3][0]).toBeCloseTo(0, 5);
    expect(solo[3][1]).toBeCloseTo(1, 5);
  });

  it('patchWaterGlint flow variant carries profile + foam; plain variant does not', () => {
    const fake = () => ({
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
      uniforms: {} as Record<string, unknown>,
    }) as unknown as THREE.WebGLProgramParametersWithUniforms;
    const flowMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchWaterGlint(flowMat, true);
    const s1 = fake();
    flowMat.onBeforeCompile(s1, null as unknown as THREE.WebGLRenderer);
    expect(s1.vertexShader).toContain('attribute float aLat;');
    expect(s1.vertexShader).toContain('attribute float aFoam;');
    expect(s1.fragmentShader).toContain('1.0 - 0.55 * vLat * vLat'); // matches flowProfileFor
    expect(s1.fragmentShader).toContain('vFoam');
    const plainMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchWaterGlint(plainMat);
    const s2 = fake();
    plainMat.onBeforeCompile(s2, null as unknown as THREE.WebGLRenderer);
    expect(s2.vertexShader).not.toContain('aLat');
    expect(s2.fragmentShader).not.toContain('vFoam');
    flowMat.dispose();
    plainMat.dispose();
  });
});

describe('Animation Round 3 — traffic behaviour', () => {
  it('vehicles never overlap in the same lane over 900 updates, and traffic flows', () => {
    const t = new Traffic(JUNCTION_PATHS, [], [], 2400, 700, 'left');
    // Physical invariant: whenever two vehicles are laterally within
    // each other's body width (truly the same lane), their bumpers keep
    // the standstill gap — bodies never intersect. Filtering two-wheelers
    // may pass through the wider margin band (that is what filtering
    // looks like), but never through a body.
    let minLaneGap = Infinity;
    let speedSum = 0, speedN = 0;
    for (let f = 0; f < 900; f++) {
      t.update(1 / 60);
      if (f % 5 !== 0) continue;
      const vs = t.debugVehicles().filter((v) => v.fade >= 0.3);
      for (const v of vs) { speedSum += v.speed; speedN++; }
      const groups = new Map<string, typeof vs>();
      for (const v of vs) {
        const k = `${v.path}:${v.dir}`;
        const arr = groups.get(k) ?? [];
        arr.push(v);
        groups.set(k, arr);
      }
      for (const arr of groups.values()) {
        arr.sort((a, b) => a.dir * a.d - b.dir * b.d);
        for (let i = 0; i + 1 < arr.length; i++) {
          const a = arr[i], b = arr[i + 1];
          const dLat = Math.abs(a.lateral - b.lateral);
          const bodyBand = (WID[a.kind] + WID[b.kind]) / 2;
          if (dLat >= bodyBand + 0.3) continue; // different lanes entirely
          const gap = b.dir * b.d - a.dir * a.d - (LEN[a.kind] + LEN[b.kind]) / 2;
          if (dLat < bodyBand) minLaneGap = Math.min(minLaneGap, gap);
        }
      }
    }
    expect(minLaneGap).toBeGreaterThanOrEqual(MIN_FOLLOW_GAP - 0.15); // same-lane queue gap
    expect(speedSum / speedN).toBeGreaterThan(1); // flowing, not gridlocked
    dispose(t);
  });

  it('walkers wait at kerbs and cross at junctions (lateral sign flips)', () => {
    const t = new Traffic(JUNCTION_PATHS, [], [], 2400, 700, 'left');
    const initial = t.debugWalkers().map((w) => Math.sign(w.lateral));
    let sawWait = false, sawCross = false;
    const crossed = new Set<number>();
    for (let f = 0; f < 1800; f++) {
      t.update(1 / 60);
      if (f % 10 !== 0) continue;
      t.debugWalkers().forEach((w, i) => {
        if (w.cross === 1) sawWait = true;
        if (w.cross === 2) sawCross = true;
        if (w.cross === 0 && Math.sign(w.lateral) !== 0 && Math.sign(w.lateral) !== initial[i]) crossed.add(i);
      });
    }
    expect(sawWait).toBe(true);
    expect(sawCross).toBe(true);
    expect(crossed.size).toBeGreaterThan(0);
    dispose(t);
  });

  it('walkers keep a minimum separation on the same path (avoidance)', () => {
    const t = new Traffic(JUNCTION_PATHS, [], [], 2400, 700, 'left');
    for (let f = 0; f < 300; f++) t.update(1 / 60); // settle
    let minSep = Infinity;
    for (let f = 0; f < 600; f++) {
      t.update(1 / 60);
      if (f % 10 !== 0) continue;
      const ws = t.debugWalkers().filter((w) => w.cross === 0);
      for (let i = 0; i < ws.length; i++) {
        for (let j = i + 1; j < ws.length; j++) {
          if (ws[i].path !== ws[j].path) continue;
          const dd = Math.abs(ws[i].d - ws[j].d);
          if (dd > 3) continue;
          const sep = Math.hypot(dd, ws[i].lateral - ws[j].lateral);
          minSep = Math.min(minSep, sep);
        }
      }
    }
    expect(minSep).toBeGreaterThan(0.25);
    dispose(t);
  });

  it('some walkers walk in pairs (mate assigned)', () => {
    const t = new Traffic(JUNCTION_PATHS, [], [], 2400, 700, 'left');
    const ws = t.debugWalkers();
    expect(ws.length).toBeGreaterThan(10);
    expect(ws.some((w) => w.mate >= 0)).toBe(true);
    dispose(t);
  });

  it('densities unchanged and two instances stay bit-identical (determinism)', () => {
    const FIXTURE_PATHS = [
      path('r4/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
      path('r4/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
      path('r4/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
      path('r4/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
    ];
    const a = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const b = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    expect(a.stats.vehicles).toBe(203);
    expect(a.stats.people).toBe(53);
    expect(a.stats.byKind).toEqual({ moto: 135, car: 20, bus: 3, truck: 3, bicycle: 11, tempu: 31 });
    for (let i = 0; i < 300; i++) { a.update(1 / 60); b.update(1 / 60); }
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
