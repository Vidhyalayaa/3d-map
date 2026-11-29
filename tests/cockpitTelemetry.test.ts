import { describe, expect, it, vi } from 'vitest';
import { cockpitReadings, createCockpitTelemetry, updateCockpitTelemetry, type CockpitTelemetryState } from '../src/scene/cockpitTelemetry';

const state: CockpitTelemetryState = { speed: 10, altitude: 31.25, verticalSpeed: -1.4, rotorSpeed: .987, pitch: 0, roll: 0, yaw: -Math.PI / 2, forward: .5, lateral: -.3, lift: 1 };

describe('live cockpit telemetry', () => {
  it('uses simulation values with correct speed, heading, altitude and command units', () => {
    expect(cockpitReadings(state)).toEqual({ speedKmh: 36, altitudeM: 31.3, verticalSpeedMs: -1.4, headingDegrees: 90, rotorPercent: 99, forwardPercent: 50, lateralPercent: -30, liftPercent: 100, pitchDegrees: 0, rollDegrees: 0 });
    expect(cockpitReadings({ ...state, yaw: Math.PI / 2 }).headingDegrees).toBe(270);
    expect(cockpitReadings({ ...state, yaw: Math.PI * 8 }).headingDegrees).toBe(0);
    expect(cockpitReadings({ ...state, yaw: .001 }).headingDegrees).toBe(0);
  });
  it('keeps malformed values finite and clamps physical percentages', () => {
    const r = cockpitReadings({ ...state, speed: -10, altitude: -2, verticalSpeed: NaN, rotorSpeed: 8, yaw: Infinity, pitch: NaN, roll: Infinity, forward: 12, lateral: -12, lift: NaN });
    expect(r.speedKmh).toBe(0); expect(r.altitudeM).toBe(0); expect(r.verticalSpeedMs).toBe(0);
    expect(r.rotorPercent).toBe(100); expect(r.forwardPercent).toBe(100); expect(r.lateralPercent).toBe(-100); expect(r.liftPercent).toBe(0);
    expect(Object.values(r).every(Number.isFinite)).toBe(true);
  });
  it('retains current readings without a browser canvas', () => {
    vi.stubGlobal('document', {});
    try {
      const mesh = createCockpitTelemetry();
      updateCockpitTelemetry(mesh, state); expect(mesh.userData.readings.speedKmh).toBe(36);
      updateCockpitTelemetry(mesh, { ...state, speed: 20, lift: -1 });
      expect(mesh.userData.readings.speedKmh).toBe(72); expect(mesh.userData.readings.liftPercent).toBe(-100);
      mesh.geometry.dispose();
    } finally { vi.unstubAllGlobals(); }
  });
  it('throttles GPU texture uploads and skips unchanged displayed values', () => {
    const fillText = vi.fn(), context = { fillText, fillRect: vi.fn() };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    let now = 0; const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const mesh = createCockpitTelemetry();
      updateCockpitTelemetry(mesh, state); const first = fillText.mock.calls.length;
      now = 10; updateCockpitTelemetry(mesh, { ...state, speed: 20 }); expect(fillText).toHaveBeenCalledTimes(first);
      now = 100; updateCockpitTelemetry(mesh, { ...state, speed: 20 }); expect(fillText.mock.calls.length).toBe(first * 2);
      now = 500; updateCockpitTelemetry(mesh, { ...state, speed: 20 }); expect(fillText.mock.calls.length).toBe(first * 2);
      mesh.userData.dispose(); mesh.geometry.dispose();
    } finally { clock.mockRestore(); vi.unstubAllGlobals(); }
  });
});
