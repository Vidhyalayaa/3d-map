import { describe, expect, it } from 'vitest';
import { footPath, gaitParams, gaitPose, runWeight, solveLeg, type LegDims } from '../src/scene/pradipGait';

// Pradip's rig measurements (m): hip→knee, knee→ankle, ankle height.
const dims: LegDims = { thigh: 0.45, shin: 0.4, ankle: 0.099 };
const deg = (r: number) => (r * 180) / Math.PI;
const N = 200;
const sample = (speed: number) => {
  const p = gaitParams(speed);
  return { p, poses: Array.from({ length: N }, (_, i) => gaitPose(i / N, p, dims)) };
};
/** Ankle position from the solved angles (forward kinematics). */
const fk = (hipHeight: number, hip: number, knee: number) => ({
  x: dims.thigh * Math.sin(hip) + dims.shin * Math.sin(hip - knee),
  y: hipHeight - dims.thigh * Math.cos(hip) - dims.shin * Math.cos(hip - knee),
});

describe('pradip gait', () => {
  it('blends walk to run between 2.3 and 3.3 m/s', () => {
    expect(runWeight(2)).toBe(0);
    expect(runWeight(5)).toBe(1);
    expect(runWeight(2.8)).toBeGreaterThan(0.3);
    expect(runWeight(2.8)).toBeLessThan(0.7);
  });

  it('uses human cadence and stance shares', () => {
    const walk = gaitParams(1.4), run = gaitParams(5);
    expect(walk.cadence).toBeCloseTo(0.95, 2); // ~114 steps/min
    expect(walk.stance).toBeCloseTo(0.6, 2);
    expect(run.cadence).toBeGreaterThan(1.4);
    expect(run.cadence).toBeLessThan(1.6);
    expect(run.stance).toBeLessThan(0.36);
    expect(run.stance).toBeGreaterThan(0.2);
  });

  it('solves the leg so forward kinematics reaches the target', () => {
    const r = solveLeg(0.2, 0.75, dims);
    expect(r.reached).toBe(true);
    const a = fk(0.75 + 0, r.hip, r.knee);
    expect(a.x).toBeCloseTo(0.2, 4);
    expect(0.75 - a.y).toBeCloseTo(0.75 + 0, 4);
    expect(r.knee).toBeGreaterThan(0); // knee bends forward
  });

  for (const speed of [1.4, 2, 5]) {
    it(`keeps the planted foot fixed to the ground at ${speed} m/s`, () => {
      const { p, poses } = sample(speed);
      const dt = 1 / N;
      for (let i = 0; i < N; i++) {
        const l = poses[i].left;
        // The angles really put the ankle where the path says.
        const a = fk(poses[i].hipHeight, l.hip, l.knee);
        expect(Math.abs(a.x - l.ankleX)).toBeLessThan(0.01);
        expect(Math.abs(a.y - l.ankleY)).toBeLessThan(0.01);
        // Flat-foot mid-stance: on the ground and sliding back at body speed.
        const g = i / N;
        if (g > 0.25 * p.stance && g + dt < 0.55 * p.stance) {
          expect(l.ankleY).toBeCloseTo(dims.ankle, 3);
          const next = footPath(g + dt, p, dims);
          expect((l.ankleX - next.x) / dt).toBeCloseTo(p.cycle, 1);
        }
      }
    });
  }

  it('bends the knee most in the swing (clears the ground)', () => {
    for (const [speed, lo, hi] of [[1.4, 55, 80], [2, 60, 85], [5, 95, 130]] as const) {
      const { poses } = sample(speed);
      const swing = Math.max(...poses.filter((q) => !q.left.stance).map((q) => deg(q.left.knee)));
      const stance = Math.max(...poses.filter((q) => q.left.stance && q.right.stance === false).map((q) => deg(q.left.knee)));
      expect(swing).toBeGreaterThan(lo);
      expect(swing).toBeLessThan(hi);
      expect(stance).toBeLessThan(swing - 30);
      // The swing foot is off the ground for its whole travel.
      const midSwing = poses.filter((q) => !q.left.stance).map((q) => q.left.ankleY);
      expect(Math.min(...midSwing)).toBeGreaterThan(dims.ankle);
    }
  });

  it('vaults over the walking leg and compresses into the running leg', () => {
    const mid = (speed: number) => {
      const { p, poses } = sample(speed);
      const at = (g: number) => poses[Math.round(g * N) % N].hipHeight;
      return { midStance: at(p.stance / 2), strike: at(0) };
    };
    const walk = mid(1.4), run = mid(5);
    expect(walk.midStance).toBeGreaterThan(walk.strike + 0.03); // highest over the planted foot
    const { p, poses } = sample(5);
    const hs = poses.map((q) => q.hipHeight);
    const lowest = hs.indexOf(Math.min(...hs)) / N;
    // Lowest point while a foot is planted, highest in flight.
    expect(lowest % 0.5).toBeLessThan(p.stance);
    expect(Math.max(...hs) - Math.min(...hs)).toBeGreaterThan(0.05);
    expect(run.midStance).toBeLessThan(Math.max(...hs) - 0.04);
  });

  it('is continuous and finite across the cycle', () => {
    for (const speed of [0.6, 1.4, 2.6, 3.2, 5, 7]) {
      const { poses } = sample(speed);
      for (let i = 0; i < N; i++) {
        const a = poses[i], b = poses[(i + 1) % N];
        for (const k of ['hipHeight', 'sway', 'pelvisYaw', 'pelvisList', 'spineYaw'] as const) {
          expect(Number.isFinite(a[k])).toBe(true);
          expect(Math.abs(a[k] - b[k])).toBeLessThan(0.05);
        }
        for (const s of ['left', 'right'] as const) {
          expect(Number.isFinite(a[s].hip) && Number.isFinite(a[s].knee) && Number.isFinite(a[s].foot)).toBe(true);
          expect(Math.abs(a[s].hip - b[s].hip)).toBeLessThan(0.25);
          expect(Math.abs(a[s].knee - b[s].knee)).toBeLessThan(0.3);
        }
      }
    }
  });

  it('mirrors the right leg half a cycle later', () => {
    const { poses } = sample(2);
    for (let i = 0; i < N; i++) {
      const l = poses[i].left, r = poses[(i + N / 2) % N].right;
      expect(r.hip).toBeCloseTo(l.hip, 2);
      expect(r.knee).toBeCloseTo(l.knee, 2);
    }
  });
});
