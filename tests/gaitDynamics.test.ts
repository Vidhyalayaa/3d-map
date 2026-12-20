import { describe, expect, it } from 'vitest';
import { closeUpPose, GAIT_DYNAMICS } from '../src/scene/closeUpCharacter';

const pose = (speed: number, extra: { accel?: number; turnRate?: number; phase?: number } = {}) =>
  closeUpPose({ time: 3, speed, phase: extra.phase ?? 0.25, greeting: null, accel: extra.accel, turnRate: extra.turnRate });

describe('gait dynamics (GAIT 2)', () => {
  it('runs lean further forward than walks, and the head stays nearer the horizon', () => {
    const walk = pose(1.4), run = pose(4.5);
    expect(run.chestPitch - walk.chestPitch).toBeGreaterThan(GAIT_DYNAMICS.runLean * 0.9);
    expect(run.headPitch).toBeLessThan(walk.headPitch);
  });

  it('running arms lock the elbows near 90° and the hands close into loose fists', () => {
    const walk = pose(1.4), run = pose(4.5);
    expect(run.elbowL).toBeLessThan(walk.elbowL - 0.5);
    expect(run.elbowR).toBeLessThan(walk.elbowR - 0.5);
    expect(run.fingerCurl).toBeGreaterThan(0.95);
    expect(walk.fingerCurl).toBeLessThan(0.5);
  });

  it('leans forward when speeding up and back when braking, within the clamps', () => {
    const steady = pose(3), go = pose(3, { accel: 6 }), stop = pose(3, { accel: -8 });
    expect(go.chestPitch).toBeGreaterThan(steady.chestPitch);
    expect(stop.chestPitch).toBeLessThan(steady.chestPitch);
    expect(go.chestPitch - steady.chestPitch).toBeLessThanOrEqual(GAIT_DYNAMICS.accelLeanMax + 1e-9);
    expect(steady.chestPitch - pose(3, { accel: -100 }).chestPitch).toBeLessThanOrEqual(GAIT_DYNAMICS.brakeLeanMax + 1e-9);
  });

  it('banks into turns by speed × turn rate: sprints lean, walks barely, standing never', () => {
    const sprint = pose(5, { turnRate: 1 }), walk = pose(1.4, { turnRate: 1 });
    expect(Math.abs(sprint.leanRoll)).toBeGreaterThan(Math.abs(walk.leanRoll) * 2);
    expect(Math.sign(pose(5, { turnRate: -1 }).leanRoll)).toBe(-Math.sign(sprint.leanRoll));
    expect(Math.abs(pose(9, { turnRate: 6 }).leanRoll)).toBeLessThanOrEqual(GAIT_DYNAMICS.bankMax);
    expect(pose(0, { turnRate: 3 }).leanRoll).toBe(0);
    // The head counter-rolls to keep the eyes level.
    expect(Math.sign(sprint.headRoll - pose(5).headRoll)).toBe(-Math.sign(sprint.leanRoll));
  });

  it('hostile accel/turn inputs never poison the pose', () => {
    const p = pose(3, { accel: NaN, turnRate: Infinity });
    for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
    expect(p).toEqual(pose(3));
  });
});
