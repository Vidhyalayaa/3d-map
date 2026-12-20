import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { driverWheelFor, DRIVER_WHEEL_R, steerFor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');

describe('R136 — driver hands on the wheel (vehicles)', () => {
  it('straight ahead: hands at 9-and-3 on the rim', () => {
    const d = driverWheelFor(0, 'car')!;
    expect(d.wheelAngle).toBe(0);
    expect(d.leftHand[0]).toBeCloseTo(DRIVER_WHEEL_R);
    expect(d.rightHand[0]).toBeCloseTo(-DRIVER_WHEEL_R);
    expect(d.leftHand[1]).toBeCloseTo(0);
    expect(d.rightHand[1]).toBeCloseTo(0);
  });
  it('left turn drops the left hand and lifts the right (windscreen view)', () => {
    const d = driverWheelFor(0.3, 'car')!;
    expect(d.wheelAngle).toBeGreaterThan(0);
    expect(d.leftHand[1]).toBeLessThan(0);
    expect(d.rightHand[1]).toBeGreaterThan(0);
    const r = driverWheelFor(-0.3, 'car')!;
    expect(r.leftHand[1]).toBeGreaterThan(0);
    expect(r.rightHand[1]).toBeLessThan(0);
  });
  it('hands stay on the rim ellipse at any steer', () => {
    for (const st of [-0.55, -0.2, 0.15, 0.55]) {
      const d = driverWheelFor(st, 'bus')!;
      for (const h of [d.leftHand, d.rightHand]) {
        expect(Math.hypot(h[0], h[1] * 1.35)).toBeCloseTo(DRIVER_WHEEL_R, 6);
      }
    }
  });
  it('rack ratio per kind: bus/truck steering slower than car, all bounded', () => {
    expect(driverWheelFor(0.2, 'bus')!.wheelAngle)
      .toBeGreaterThan(driverWheelFor(0.2, 'car')!.wheelAngle);
    expect(driverWheelFor(0.2, 'truck')!.wheelAngle)
      .toBeGreaterThan(driverWheelFor(0.2, 'car')!.wheelAngle);
    expect(driverWheelFor(9, 'car')!.wheelAngle).toBeCloseTo(0.55 * 2.6);
    expect(driverWheelFor(-9, 'bus')!.wheelAngle).toBeCloseTo(-0.55 * 3.4);
  });
  it('rider-geometry kinds have no silhouette driver', () => {
    expect(driverWheelFor(0.3, 'moto')).toBeNull();
    expect(driverWheelFor(0.3, 'bicycle')).toBeNull();
    expect(driverWheelFor(0.3, 'tempu')).toBeNull();
  });
  it('hostile steer reads as straight ahead, never NaN hands', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const d = driverWheelFor(bad, 'car')!;
      expect(Number.isFinite(d.wheelAngle)).toBe(true);
      expect(d.leftHand.every(Number.isFinite)).toBe(true);
      expect(d.rightHand.every(Number.isFinite)).toBe(true);
    }
  });
  it('cabin wheel follows the real road-wheel steer relation', () => {
    // A genuine turning vehicle (steerFor) turns its cabin wheel the
    // same way; going straight leaves hands level.
    const turning = steerFor(0.25, 6, 'car');
    expect(turning).toBeGreaterThan(0);
    expect(driverWheelFor(turning, 'car')!.wheelAngle).toBeGreaterThan(0);
    expect(driverWheelFor(steerFor(0, 6, 'car'), 'car')!.wheelAngle).toBe(0);
  });
  it('shader draws hands/forearms/spokes from vVehSteer; cache key bumped', () => {
    expect(traffic).toContain('// ROUND 136 driver hands on the wheel (driverWheelFor');
    expect(traffic).toContain('vVehSteer = clamp(aAnim.y, -0.55, 0.55);');
    // R137 fix: vertex varying must be declared too (was fragment-
    // only at 5cb3973, vehicle programs failed to compile).
    expect(traffic).toContain('varying float vVehDoor;\n        varying float vVehSteer;`,');
    expect(traffic).toContain('float hand136 = max(');
    expect(traffic).toContain('float arm136 = max(');
    expect(traffic).toContain('vehdetail-r96-r113-r127-r129-r136/');
    const start = traffic.indexOf('// ROUND 136 driver hands');
    const block = traffic.slice(start, traffic.indexOf('vehKeep = max(vehKeep, max(hand136', start));
    expect(block).not.toMatch(/\$\{(?!f\()/); // only baked f() constants interpolate
  });
});
