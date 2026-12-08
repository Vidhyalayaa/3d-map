import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { Traffic, brakeHoldFor, taillightFor } from '../src/scene/traffic';
import { shopfrontGroupFlanks } from '../src/scene/people';
import { createBuildingMaterial } from '../src/scene/buildings';
import { buildingMaterial } from '../src/scene/realistic';
import { patchMarkingWear } from '../src/scene/roads';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

// Realism Round 11 — four genuine, visible systems at +0 triangles /
// +0 draw calls (shader + pure-logic only, plus 6 standing people):
// shopfront standing groups, living lit windows (slow switching +
// warm facade spill), worn road paint, and brake-hold + reverse lamps.
// Candidates verified against the code first: lit windows, tree sway
// and brake-light brightening already existed (R3/Animation R1/R2),
// so they were NOT rebuilt — only their genuine gaps were.

function path(id: string, pts: [number, number][], cls: RoadClass = 'primary', width = 12): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('r11/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('r11/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('r11/c', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>\nvoid main() {}',
  uniforms: {} as Record<string, unknown>,
});

describe('Realism Round 11 — shopfront standing groups', () => {
  it('flanks stand 0.95 m either side along the footpath, facing the idler', () => {
    const flanks = shopfrontGroupFlanks({ at: [10, 20], face: [10, 25] });
    expect(flanks).toHaveLength(2);
    // Facing +z: the pair spreads along x, 1.9 m apart (side -0.95
    // lands on +x because the footpath direction is -z rotated).
    expect(flanks[0]!.at[0]).toBeCloseTo(10.95, 5);
    expect(flanks[0]!.at[1]).toBeCloseTo(20, 5);
    expect(flanks[1]!.at[0]).toBeCloseTo(9.05, 5);
    expect(flanks[1]!.at[1]).toBeCloseTo(20, 5);
    expect(flanks[0]!.face).toEqual([10, 20]);
    expect(flanks[1]!.face).toEqual([10, 20]);
    const gap = Math.hypot(flanks[1]!.at[0] - flanks[0]!.at[0], flanks[1]!.at[1] - flanks[0]!.at[1]);
    expect(gap).toBeCloseTo(1.9, 5);
  });

  it('flanks follow the facing direction (facing +x spreads along z)', () => {
    const flanks = shopfrontGroupFlanks({ at: [0, 0], face: [5, 0] });
    expect(flanks[0]!.at).toEqual([0, -0.95]);
    expect(flanks[1]!.at).toEqual([0, 0.95]);
  });

  it('zero-length facing falls back to +x instead of collapsing onto the spot', () => {
    const flanks = shopfrontGroupFlanks({ at: [3, 4], face: [3, 4] });
    expect(flanks[0]!.at).toEqual([3, 3.05]);
    expect(flanks[1]!.at).toEqual([3, 4.95]);
  });
});

describe('Realism Round 11 — living lit windows', () => {
  it('stylised building shader carries the slow switch + warm spill (uTime wired)', () => {
    const mat = createBuildingMaterial();
    const s = fakeShader();
    mat.onBeforeCompile(s as never, undefined as never);
    expect(s.fragmentShader).toContain('uniform float uTime');
    expect(s.fragmentShader).toContain('rLit = r + 0.05 * sin(uTime * 0.021 + r * 47.0)');
    expect(s.fragmentShader).toContain('step(rLit, uLit)');
    expect(s.fragmentShader).toContain('spillLit');
    expect(s.fragmentShader).toContain('spillLit * uNight');
    expect(s.uniforms.uTime).toBeDefined();
    mat.dispose();
  });

  it('real building shader carries the same slow switch + warm spill', () => {
    const mat = buildingMaterial(createBuildingMaterial());
    const s = fakeShader();
    mat.onBeforeCompile(s as never, undefined as never);
    expect(s.fragmentShader).toContain('rLit = r + 0.05 * sin(uTime * 0.021 + r * 47.0)');
    expect(s.fragmentShader).toContain('step(rLit, uLit)');
    expect(s.fragmentShader).toContain('spillLit');
    expect(s.fragmentShader).toContain('spillLit * uNight');
    // The shop shutter split still uses plain r, not the wobble.
    expect(s.fragmentShader).toContain('if (r < 0.45)');
    mat.dispose();
  });

  it('spill is upper-floor only: glass walls and doors stay dark', () => {
    const mat = createBuildingMaterial();
    const s = fakeShader();
    mat.onBeforeCompile(s as never, undefined as never);
    expect(s.fragmentShader).toContain('(glassWall ? 0.0 : 1.0)');
    expect(s.fragmentShader).toContain('(1.0 - doorCell)');
    mat.dispose();
  });
});

describe('Realism Round 11 — worn road paint', () => {
  it('patchMarkingWear fades paint per world cell, AA-faded at distance', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
    patchMarkingWear(mat);
    const s = fakeShader();
    mat.onBeforeCompile(s as never, undefined as never);
    expect(s.vertexShader).toContain('vMkWPos');
    expect(s.fragmentShader).toContain('vMkWPos');
    expect(s.fragmentShader).toContain('wearCell = vMkWPos.xz * 0.4');
    expect(s.fragmentShader).toContain('wearAA');
    expect(s.fragmentShader).toContain('diffuseColor.rgb *= mix(1.0, wear, wearAA)');
    expect(mat.userData.markingWear).toBe(1);
    expect(mat.customProgramCacheKey()).toBe('markingWear');
    mat.dispose();
  });

  it('patchMarkingWear is idempotent (second call does not re-wrap)', () => {
    const mat = new THREE.MeshLambertMaterial();
    patchMarkingWear(mat);
    const first = mat.onBeforeCompile;
    patchMarkingWear(mat);
    expect(mat.onBeforeCompile).toBe(first);
    mat.dispose();
  });

  it('serialize re-applies the patch after the worker boundary', () => {
    const src = readFileSync('src/scene/serialize.ts', 'utf8');
    expect(src).toContain('patchMarkingWear');
    expect(src).toContain('if (d.userData.markingWear) patchMarkingWear(m);');
  });
});

describe('Realism Round 11 — brake hold + reverse lamps', () => {
  it('brakeHoldFor: hard braking sets 1.2, waiting in traffic holds, rolling decays', () => {
    expect(brakeHoldFor(-2, 5, 0, 0, 1 / 60)).toBe(1.2);
    expect(brakeHoldFor(0, 0, 0, 0.4, 1 / 60)).toBe(1.2); // stopped at a yield
    expect(brakeHoldFor(0, 0, 2, 1.2, 0.5)).toBeCloseTo(0.7, 5); // parked: no hold
    expect(brakeHoldFor(0.5, 3, 0, 1.2, 0.5)).toBeCloseTo(0.7, 5); // rolling: decays
    expect(brakeHoldFor(0, 3, 0, 0.1, 0.5)).toBe(0); // never below zero
  });

  it('taillightFor: reverse gear is white, braking/hold is bright, cruising is dim', () => {
    expect(taillightFor(0, 0, 0, 4)).toBe('reverse'); // reverse-in, speed held at 0
    expect(taillightFor(-0.5, 0, 0, 0)).toBe('reverse');
    expect(taillightFor(5, -2, 0, 0)).toBe('brake');
    expect(taillightFor(0, 0, 1.2, 0)).toBe('brake'); // held at a yield
    expect(taillightFor(2, 0, 1.2, 0)).toBe('dim'); // hold only reads below 0.5 m/s
    expect(taillightFor(8, 0.5, 0, 0)).toBe('dim');
  });

  it('sim: some vehicle holds its brake lamps while waiting in traffic', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    let sawHold = false;
    for (let f = 0; f < 30 * 300 && !sawHold; f++) {
      t.update(1 / 30);
      if (f % 30 === 0) sawHold = t.debugVehicles().some((v) => v.brakeHold > 0);
    }
    expect(sawHold).toBe(true);
    dispose(t);
  }, 60000);

  it('sim: a reversing car (parkState 4) reads reverse on its taillight', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    let sawReverse = false;
    for (let f = 0; f < 30 * 600 && !sawReverse; f++) {
      t.update(1 / 30);
      if (f % 30 === 0) {
        sawReverse = t.debugVehicles().some(
          (v) => v.park === 4 && taillightFor(v.speed, v.accel, v.brakeHold, v.park) === 'reverse',
        );
      }
    }
    expect(sawReverse).toBe(true);
    dispose(t);
  }, 60000);
});
