import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MIN_FOLLOW_GAP, Traffic, VEH_NIGHT, WHEEL_R, applyTint, applyVehicleDetail, carVariantFor, carVariantGeometry, vehicleGeometry,
} from '../src/scene/traffic';
import type { VehicleKind } from '../src/scene/trafficModel';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

// Vehicle Completion Round — body variants, blinking indicators, moto
// mirrors, tempu reshape, real interior geometry, night headlight
// beams, kerb-parking manoeuvres. Shared instanced models; variant
// assignment and parking timing are spawn-index hashes (parametric,
// flagged in the QC note). Densities, car-following, the no-overlap
// clamp and the instant player-yield stop are untouched.

const tris = (g: THREE.BufferGeometry) => (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('vc/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('vc/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('vc/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
  path('vc/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <color_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\nvoid main() {}',
  uniforms: {} as Record<string, unknown>,
});

function compiled(kind: VehicleKind, limbs: boolean, variant = 0) {
  const mat = applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), kind, limbs, variant);
  const s = fakeShader();
  mat.onBeforeCompile(s as never, undefined as never);
  mat.dispose();
  return s;
}

const LEN: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
const WID: Record<VehicleKind, number> = { moto: .46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: .42, tempu: 1.35 };

describe('Vehicle Completion — car body variants', () => {
  it('variant assignment is a stable hash with a sane mix', () => {
    const dist = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) dist[carVariantFor(i)]++;
    expect(dist[0]).toBeGreaterThan(300); // sedan/hatch commonest
    for (const n of dist) expect(n).toBeGreaterThan(100);
    expect(carVariantFor(7)).toBe(carVariantFor(7));
  });

  it('each variant measures inside its real Nepalese class range', () => {
    const ranges: Record<number, { l: [number, number]; w: [number, number]; h: [number, number] }> = {
      0: { l: [4.2, 4.6], w: [1.7, 2.0], h: [1.45, 1.75] }, // sedan/hatch
      1: { l: [4.4, 4.8], w: [1.8, 2.15], h: [1.55, 1.8] }, // pickup (Bolero class)
      2: { l: [4.4, 4.8], w: [1.85, 2.2], h: [1.75, 1.95] }, // SUV (Scorpio class)
      3: { l: [4.3, 4.6], w: [1.7, 2.0], h: [1.65, 1.85] }, // microvan
    };
    const heights: number[] = [];
    for (let v = 0; v < 4; v++) {
      const g = carVariantGeometry(v);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const r = ranges[v];
      expect(b.max.z - b.min.z, `v${v} length`).toBeGreaterThanOrEqual(r.l[0]);
      expect(b.max.z - b.min.z, `v${v} length`).toBeLessThanOrEqual(r.l[1]);
      expect(b.max.x - b.min.x, `v${v} width`).toBeGreaterThanOrEqual(r.w[0]);
      expect(b.max.x - b.min.x, `v${v} width`).toBeLessThanOrEqual(r.w[1]);
      expect(b.max.y - b.min.y, `v${v} height`).toBeGreaterThanOrEqual(r.h[0]);
      expect(b.max.y - b.min.y, `v${v} height`).toBeLessThanOrEqual(r.h[1]);
      expect(Math.abs(b.min.y), `v${v} tyres on ground`).toBeLessThan(0.002);
      heights.push(b.max.y - b.min.y);
      g.dispose();
    }
    expect(heights[2]).toBeGreaterThan(heights[0]); // SUV stands taller than sedan
  });

  it('pickup has an open bed: walls present, no roof over the bed', () => {
    const g = carVariantGeometry(1);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    let bedWall = false, roofOverBed = false;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // Bed side walls / tailgate top edge sits at y≈1.36 behind the cab.
      if (z < -0.9 && Math.abs(x) > 0.6 && y > 1.2) bedWall = true;
      if (z < -0.9 && y > 1.4) roofOverBed = true;
    }
    expect(bedWall).toBe(true);
    expect(roofOverBed).toBe(false);
    g.dispose();
  });

  it('variant tri counts pinned; traffic bodies carry all four variants, densities unchanged', () => {
    // Realism Round 7 re-pin (Part A): wheel caps 8→6 segs on all four
    // variants (shared wheels() helper) — −8 tris each, band stays 8.
    expect(tris(carVariantGeometry(0))).toBe(518); // +2 door panel (Completion R3) − 8 (R7 caps)
    expect(tris(carVariantGeometry(1))).toBe(578); // − 8 (R7 caps)
    expect(tris(carVariantGeometry(2))).toBe(544); // − 8 (R7 caps)
    expect(tris(carVariantGeometry(3))).toBe(524); // − 8 (R7 caps)
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    for (const k of ['car:0', 'car:1', 'car:2', 'car:3']) expect(t.bodies.has(k), k).toBe(true);
    expect(t.stats.byKind.car).toBe(20);
    expect(t.stats.vehicles).toBe(203);
    dispose(t);
  });

  it('each variant gets its own shader detail (glass band + arch radius)', () => {
    const shaders = [0, 1, 2, 3].map((v) => compiled('car', true, v).fragmentShader);
    for (const s of shaders) {
      expect(s).toContain('archIn');
      const m = s.match(/archIn = 1\.0 - smoothstep\(([0-9.]+)/);
      expect(m).not.toBeNull();
      expect(parseFloat(m![1])).toBeGreaterThan(WHEEL_R.car);
    }
    // Glass bands differ per variant (SUV glass sits higher than sedan).
    expect(shaders[2]).not.toBe(shaders[0]);
  });
});

describe('Vehicle Completion — turn indicators', () => {
  it('shader carries the blink system (front/side/rear + moto strips)', () => {
    const s = compiled('car', true).fragmentShader;
    for (const token of ['vVehInd', 'indOn', 'rInd', 'uVehNight', 'vehGlow']) {
      expect(s, token).toContain(token);
    }
    const moto = compiled('moto', true).fragmentShader;
    expect(moto).toContain('mInd');
    // Parked vehicles (limbs=false) get a permanently dark indicator.
    const parked = compiled('car', false);
    expect(parked.vertexShader).toContain('vVehInd = 0.0;');
  });

  it('indicators fire on bends, stay dark on straight narrow roads, blink values are −1/0/1', () => {
    const bent = [
      path('vc/bent', [[-300, 0], [-60, 0], [0, 60], [60, 60], [300, 60]], 'primary', 12),
    ];
    const t = new Traffic(bent, [], [], 2400, 700, 'left');
    let sawInd = false;
    for (let f = 0; f < 900 && !sawInd; f++) {
      t.update(1 / 60);
      if (t.debugVehicles().some((v) => v.ind !== 0)) sawInd = true;
    }
    expect(sawInd).toBe(true);
    // Blink attribute values are exactly −1, 0 or 1.
    const anim = (t as unknown as { bodyAnim: Map<string, THREE.InstancedBufferAttribute> }).bodyAnim;
    for (const attr of anim.values()) {
      const arr = attr.array as Float32Array;
      for (let i = 2; i < arr.length; i += 3) expect([-1, 0, 1]).toContain(arr[i]);
    }
    dispose(t);

    const straightNarrow = [path('vc/str', [[-400, 0], [400, 0]], 'residential', 6.6)];
    const t2 = new Traffic(straightNarrow, [], [], 2400, 700, 'left');
    // Mid-path, straight-ahead vehicles stay dark. (Vehicles U-turning at
    // the path ends legitimately indicate — |steer| is large there.)
    let violations = 0;
    for (let f = 0; f < 600; f++) {
      t2.update(1 / 60);
      for (const v of t2.debugVehicles()) {
        const toEnd = v.dir > 0 ? 800 - v.d : v.d;
        if (v.ind !== 0 && Math.abs(v.steer) <= 0.06 && toEnd > 30 && v.park === 0) violations++;
      }
    }
    expect(violations).toBe(0);
    dispose(t2);
  });
});

describe('Vehicle Completion — moto mirrors + tempu reshape', () => {
  it('moto carries mirror fins outboard of the bars', () => {
    const g = vehicleGeometry('moto');
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    let mirrors = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i)) > 0.28 && pos.getY(i) > 1.05) mirrors++;
    }
    expect(mirrors).toBeGreaterThan(0);
    expect(tris(g)).toBe(396); // R90 lofted moto (was 108 pre-R90; Realism R6: −16 (6-seg wheels) −12 (leg fins) +2 (contact quad)
    g.dispose();
  });

  it('tempu reads as a Bajaj RE: cowl + windshield + roof + bench', () => {
    const g = vehicleGeometry('tempu');
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.z - b.min.z).toBeGreaterThanOrEqual(2.3);
    expect(b.max.z - b.min.z).toBeLessThanOrEqual(2.8);
    expect(b.max.x - b.min.x).toBeGreaterThanOrEqual(1.3);
    expect(b.max.x - b.min.x).toBeLessThanOrEqual(1.5);
    expect(b.max.y - b.min.y).toBeGreaterThanOrEqual(1.8);
    expect(b.max.y - b.min.y).toBeLessThanOrEqual(2.05);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    let windshield = false, roof = false;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      // Windshield: glass-coloured verts up front, above the cowl.
      if (z > 0.8 && y > 0.95 && col.getZ(i) > col.getX(i) * 1.6) windshield = true;
      if (y > 1.8) roof = true;
    }
    expect(windshield).toBe(true);
    expect(roof).toBe(true);
    expect(tris(g)).toBe(438); // R90 lofted tempu (was 222 pre-R90; Realism R6: −8 (6-seg front wheel) +8 (driver hair) +2 (contact quad); People Realism: +8 driver arms +8 passenger hair fins
    g.dispose();
  });
});

describe('Vehicle Completion — real interior geometry', () => {
  it('cars, bus and truck carry seat/dash/steering geometry inside the glass', () => {
    const seat = new THREE.Color('#2e2a26');
    const steer = new THREE.Color('#1e1c1a');
    const hasColour = (g: THREE.BufferGeometry, c: THREE.Color) => {
      const col = g.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < col.count; i++) {
        if (Math.abs(col.getX(i) - c.r) < 0.01 && Math.abs(col.getY(i) - c.g) < 0.01 && Math.abs(col.getZ(i) - c.b) < 0.01) return true;
      }
      return false;
    };
    for (let v = 0; v < 4; v++) {
      const g = carVariantGeometry(v);
      expect(hasColour(g, seat), `variant ${v} seats`).toBe(true);
      expect(hasColour(g, steer), `variant ${v} steering`).toBe(true);
      g.dispose();
    }
    for (const kind of ['bus', 'truck'] as VehicleKind[]) {
      const g = vehicleGeometry(kind);
      expect(hasColour(g, seat), `${kind} seats`).toBe(true);
      expect(hasColour(g, steer), `${kind} steering`).toBe(true);
      g.dispose();
    }
  });

  it('see-through glass only in moving traffic; parked glass stays opaque', () => {
    const moving = compiled('car', true).fragmentShader;
    expect(moving).toContain('vehSee');
    expect(moving).toContain('vehKeep');
    expect(moving).toContain('discard');
    const parked = compiled('car', false).fragmentShader;
    expect(parked).not.toContain('vehSee');
    expect(parked).not.toContain('vehIgn'); // Completion R3: wheel circle-clip adds a discard to all vehicle shaders; parked GLASS stays opaque (no vehSee/vehIgn)
  });
});

describe('Vehicle Completion — night headlight beams', () => {
  it('lights mesh carries head + tail + beam instances; beams gated by night', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const lights = t.group.getObjectByName('vehicleLights') as THREE.InstancedMesh;
    expect(lights).toBeDefined();
    // Capacity covers every spawned vehicle (visible + faded pool) × 3.
    expect(lights.instanceMatrix.count).toBe(t.debugVehicles().length * 3);
    const aBeam = lights.geometry.getAttribute('aBeam') as THREE.InstancedBufferAttribute;
    expect(aBeam).toBeDefined();
    for (let i = 0; i < aBeam.count; i++) expect(aBeam.getX(i)).toBe(i % 3 === 2 ? 1 : 0);

    t.setNight(0);
    expect(VEH_NIGHT.value).toBe(0);
    expect(lights.visible).toBe(false);
    t.setNight(1);
    expect(VEH_NIGHT.value).toBe(1);
    expect(lights.visible).toBe(true);

    t.update(1 / 60);
    expect(lights.count % 3).toBe(0);
    expect(lights.count).toBeGreaterThan(0);
    // Beam instance colours: non-zero for motor vehicles, zero for bicycles.
    const col = lights.instanceColor!;
    let sawBeam = false;
    for (let i = 2; i < lights.count; i += 3) {
      if (col.getX(i) > 0) sawBeam = true;
    }
    expect(sawBeam).toBe(true);
    dispose(t);
  });
});

describe('Vehicle Completion — kerb-parking manoeuvres', () => {
  it('a car pulls over, parks at the kerb, rejoins — no overlaps, densities pinned', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const vehiclesBefore = t.stats.vehicles;
    let sawParked = false;
    let sawRejoined = false;
    // The no-overlap guarantee this round must preserve: pairs involving
    // a parking-state vehicle keep the standstill gap (the general
    // invariant stays pinned by animationRound3 on its own fixture;
    // this harsher fixture shows a pre-existing R3 filtering artefact
    // between two-wheelers even before parking is possible).
    let minParkGap = Infinity;
    let parkPairs = 0;
    const parkedIdx = new Set<number>();
    for (let f = 0; f < 14400 && !(sawParked && sawRejoined && parkPairs > 0); f++) {
      t.update(1 / 60);
      const vs = t.debugVehicles();
      vs.forEach((v, i) => {
        if (v.park === 2) {
          parkedIdx.add(i);
          if (v.speed < 0.12) sawParked = true;
        }
        if (v.park === 0 && parkedIdx.has(i)) sawRejoined = true;
      });
      if (f % 5 !== 0) continue;
      const shown = vs.filter((v) => v.fade >= 0.3);
      const groups = new Map<string, typeof shown>();
      for (const v of shown) {
        const k = `${v.path}:${v.dir}`;
        const arr = groups.get(k) ?? [];
        arr.push(v);
        groups.set(k, arr);
      }
      for (const arr of groups.values()) {
        arr.sort((a, b) => a.dir * a.d - b.dir * b.d);
        for (let i = 0; i + 1 < arr.length; i++) {
          const a = arr[i], b = arr[i + 1];
          if (a.park === 0 && b.park === 0) continue;
          const dLat = Math.abs(a.lateral - b.lateral);
          const bodyBand = (WID[a.kind] + WID[b.kind]) / 2;
          if (dLat >= bodyBand) continue;
          const gap = b.dir * b.d - a.dir * a.d - (LEN[a.kind] + LEN[b.kind]) / 2;
          parkPairs++;
          minParkGap = Math.min(minParkGap, gap);
        }
      }
    }
    expect(sawParked).toBe(true);
    expect(sawRejoined).toBe(true);
    expect(parkPairs).toBeGreaterThan(0);
    expect(minParkGap).toBeGreaterThanOrEqual(MIN_FOLLOW_GAP - 0.15);
    expect(t.stats.vehicles).toBe(vehiclesBefore);
    dispose(t);
  }, 30000);
});
