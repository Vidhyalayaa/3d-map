import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  REVERSE_BEEP_INTERVAL_S, REVERSE_BEEP_MIN_GAP_S, reverseBeepStep,
} from '../src/scene/traffic';
import { CUE_NOTES, ONE_SHOT_PEAK } from '../src/scene/worldAudio';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');
const audio = readFileSync(new URL('../src/scene/worldAudio.ts', import.meta.url), 'utf8');

describe('R123 — reversing beeper (traffic/sound)', () => {
  it('first beep fires as the car starts rolling backward', () => {
    const st = reverseBeepStep(0, true, 0.016, 0);
    expect(st.beep).toBe(true);
    expect(st.timer).toBeCloseTo(REVERSE_BEEP_INTERVAL_S, 10);
  });

  it('then beeps periodically, never every frame', () => {
    let st = reverseBeepStep(0, true, 0.016, 0);
    let beeps = 1;
    for (let t = 0; t < 4.5; t += 0.05) {
      st = reverseBeepStep(st.timer, true, 0.05, 0);
      if (st.beep) beeps++;
    }
    // ~0.9 s cadence over ~4.5 s of reversing: 5-6 beeps total.
    expect(beeps).toBeGreaterThanOrEqual(5);
    expect(beeps).toBeLessThanOrEqual(6);
    expect(REVERSE_BEEP_INTERVAL_S).toBeGreaterThan(0.6);
    expect(REVERSE_BEEP_INTERVAL_S).toBeLessThan(1.3);
  });

  it('held or finished manoeuvre is silent and resets', () => {
    expect(reverseBeepStep(0.4, false, 0.1, 0)).toEqual({ timer: 0, beep: false });
    // Rolling again after a hold beeps straight away.
    expect(reverseBeepStep(0, true, 0.016, 0).beep).toBe(true);
  });

  it('night cadence is a touch slower, never silent', () => {
    const day = reverseBeepStep(0, true, 0.016, 0);
    const night = reverseBeepStep(0, true, 0.016, 1);
    expect(night.beep).toBe(true);
    expect(night.timer).toBeGreaterThan(day.timer);
    expect(night.timer).toBeLessThan(day.timer * 1.5);
  });

  it('hostile input never NaNs and never beeps when not reversing', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, -99, 99]) {
      const st = reverseBeepStep(v, true, v, v);
      expect(Number.isFinite(st.timer)).toBe(true);
      expect(reverseBeepStep(v, false, v, v).beep).toBe(false);
    }
  });

  it('wiring: only rolling backward in state 4, claimed excluded, town gap', () => {
    expect(REVERSE_BEEP_MIN_GAP_S).toBeGreaterThan(0.3);
    expect(REVERSE_BEEP_MIN_GAP_S).toBeLessThan(REVERSE_BEEP_INTERVAL_S);
    expect(traffic).toContain(
      'const reversing = v.parkState === 4 && dist < -0.001 && !v.claimed && v.fade > 0.6;',
    );
    expect(traffic).toContain('this.time - this.lastReverseBeepAt >= REVERSE_BEEP_MIN_GAP_S');
    expect(traffic).toContain('beepT: 0');
  });

  it('sound: pooled reverse-beep one-shot, distance/pan, gated + capped', () => {
    expect(city).toContain('this.traffic.onReverseBeep = (x, z) => {');
    expect(city).toContain(
      "this.worldAudio.oneShot('reverse-beep', Math.max(2, dist), spatialPan(dx, dz, heading));",
    );
    expect(city).toContain('if (dist > 60) return;');
    expect(audio).toContain("| 'reverse-beep';");
  });

  it('beeper tone is a single warning note below one-shot level', () => {
    expect(CUE_NOTES['reverse-beep']).toEqual([[950, 0.16]]);
    expect(ONE_SHOT_PEAK['reverse-beep']).toBeGreaterThan(0.05);
    expect(ONE_SHOT_PEAK['reverse-beep']).toBeLessThan(ONE_SHOT_PEAK.horn);
  });
});
