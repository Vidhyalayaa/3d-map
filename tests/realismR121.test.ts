import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { hornPatienceFor, hornTapStep, NPC_HORN_MIN_GAP_S } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R121 — queued NPC horn taps (traffic/sound)', () => {
  it('patience by kind: tempu/moto tap soonest, bus/truck latest', () => {
    expect(hornPatienceFor('moto', 0.5, 0)).toBeLessThan(hornPatienceFor('car', 0.5, 0));
    expect(hornPatienceFor('tempu', 0.5, 0)).toBeLessThan(hornPatienceFor('car', 0.5, 0));
    expect(hornPatienceFor('car', 0.5, 0)).toBeLessThan(hornPatienceFor('truck', 0.5, 0));
    expect(hornPatienceFor('truck', 0.5, 0)).toBeLessThan(hornPatienceFor('bus', 0.5, 0));
    // A queue tap is seconds of patience, never instant, never minutes.
    expect(hornPatienceFor('moto', 0, 0)).toBeGreaterThan(3);
    expect(hornPatienceFor('bus', 1, 0)).toBeLessThan(20);
  });

  it('bicycles never horn; per-driver seed spreads patience', () => {
    expect(hornPatienceFor('bicycle', 0.5, 0)).toBe(Infinity);
    expect(hornPatienceFor('car', 1, 0)).toBeGreaterThan(hornPatienceFor('car', 0, 0) * 2);
  });

  it('night roughly doubles patience (drivers keep it down)', () => {
    expect(hornPatienceFor('car', 0.5, 1)).toBeCloseTo(hornPatienceFor('car', 0.5, 0) * 2, 10);
    expect(hornPatienceFor('car', 0.5, 0.5)).toBeGreaterThan(hornPatienceFor('car', 0.5, 0));
  });

  it('held up past patience taps once, then a long cooldown', () => {
    let st = { wait: 0, cool: 0, tap: false };
    for (let t = 0; t < 7.9; t += 0.1) st = hornTapStep(st.wait, st.cool, true, 0.1, 8, 0.5);
    expect(st.tap).toBe(false);
    st = hornTapStep(st.wait, st.cool, true, 0.2, 8, 0.5);
    expect(st.tap).toBe(true);
    expect(st.wait).toBe(0);
    expect(st.cool).toBeGreaterThanOrEqual(14);
    expect(st.cool).toBeLessThanOrEqual(30);
    // Still held up during cooldown: no second tap until it lapses
    // and patience runs out again.
    let taps = 0;
    for (let t = 0; t < 20; t += 0.1) {
      st = hornTapStep(st.wait, st.cool, true, 0.1, 8, 0.5);
      if (st.tap) taps++;
    }
    expect(taps).toBe(0);
  });

  it('moving again resets the wait — no tap for a brief stop', () => {
    let st = hornTapStep(7.5, 0, false, 0.1, 8, 0.5);
    expect(st).toEqual({ wait: 0, cool: 0, tap: false });
    st = hornTapStep(st.wait, st.cool, true, 0.1, 8, 0.5);
    expect(st.tap).toBe(false);
    expect(st.wait).toBeCloseTo(0.1, 10);
  });

  it('hostile input never NaNs and never taps', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -99, 99]) {
      const p = hornPatienceFor('car', v, v);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeGreaterThan(0);
      const st = hornTapStep(v, v, true, v, p, v);
      expect(Number.isFinite(st.wait)).toBe(true);
      expect(Number.isFinite(st.cool)).toBe(true);
    }
    expect(hornTapStep(99, 0, true, 0.1, Infinity, 0.5).tap).toBe(false);
    expect(hornPatienceFor('car', Number.NaN, Number.NaN)).toBe(hornPatienceFor('car', 0.5, 0));
  });

  it('wiring: held-up gate excludes parked/dwelling/claimed/bicycle, town gap caps chorus', () => {
    expect(NPC_HORN_MIN_GAP_S).toBeGreaterThanOrEqual(3);
    expect(traffic).toContain("v.kind !== 'bicycle' && !v.claimed && v.parkState === 0 && v.stopState === 0");
    expect(traffic).toContain('yieldToPlayer || (!!leader && leaderSpeed < 0.5');
    expect(traffic).toContain('this.time - this.lastNpcHornAt >= NPC_HORN_MIN_GAP_S');
    expect(traffic).toContain('hornWait: 0, hornCool: 0');
  });

  it('sound: CityScene plays pooled horn with distance/pan, gated + range-capped', () => {
    expect(city).toContain('this.traffic.onNpcHorn = (x, z) => {');
    expect(city).toContain("this.worldAudio.oneShot('horn', Math.max(2, dist), spatialPan(dx, dz, heading));");
    expect(city).toContain('if (dist > 85) return;');
    expect(city).toContain('if (!this.worldAudio?.running) return;');
  });
});
