import { describe, expect, it } from 'vitest';
import {
  assessCrash, boomDelaySeconds, crashFireAt, shakeOffset,
} from '../src/scene/crashBlast';

describe('Round 101 GTA-feel aircraft crash/blast', () => {
  it('jet high-speed ground hit = catastrophic blast, debris field, scorch', () => {
    const p = assessCrash({ kind: 'jet', speedMs: 72, verticalMs: -18, surface: 'road' });
    expect(p.tier).toBe('catastrophic');
    expect(p.blast).toBe(true);
    expect(p.blastScale).toBeGreaterThan(2);
    expect(p.debrisCount).toBeGreaterThan(350);
    expect(p.scorchRadiusM).toBeGreaterThan(7);
    expect(p.shockwaveRadiusM).toBeGreaterThan(40);
    expect(p.fireSeconds).toBeGreaterThan(25);
    expect(p.fleeRadiusM).toBeGreaterThan(80);
  });

  it('helicopter rotor strike breaks rotor and blasts at speed', () => {
    const p = assessCrash({
      kind: 'helicopter', speedMs: 26, verticalMs: -4,
      surface: 'building', rotorStrike: true,
    });
    expect(p.rotorBreak).toBe(true);
    expect(p.blast).toBe(true);
    expect(p.severity).toBeGreaterThan(0.5);
  });

  it('light prop arrival = sparks/smoke tier, no blast', () => {
    const p = assessCrash({ kind: 'prop', speedMs: 9, verticalMs: -2, surface: 'field' });
    expect(p.tier).toBe('light');
    expect(p.blast).toBe(false);
    expect(p.fireSeconds).toBe(0);
  });

  it('medium jet impact blasts; medium prop burns without full blast', () => {
    const jet = assessCrash({ kind: 'jet', speedMs: 30, verticalMs: -6, surface: 'field' });
    const prop = assessCrash({ kind: 'prop', speedMs: 30, verticalMs: -6, surface: 'field' });
    expect(jet.severity).toBeGreaterThan(prop.severity);
    if (jet.tier === 'medium') expect(jet.blast).toBe(true);
  });

  it('water crash splashes, never fireball, no scorch/fire', () => {
    const p = assessCrash({ kind: 'jet', speedMs: 60, verticalMs: -14, surface: 'water' });
    expect(p.splash).toBe(true);
    expect(p.blast).toBe(false);
    expect(p.fireSeconds).toBe(0);
    expect(p.scorchRadiusM).toBe(0);
    expect(p.smokeSeconds).toBeGreaterThan(0); // steam column
  });

  it('building hits harder than field at same speed', () => {
    const b = assessCrash({ kind: 'helicopter', speedMs: 20, verticalMs: -5, surface: 'building' });
    const f = assessCrash({ kind: 'helicopter', speedMs: 20, verticalMs: -5, surface: 'field' });
    expect(b.severity).toBeGreaterThan(f.severity);
  });

  it('burning timeline: fire -> smoke -> burnt wreck stays', () => {
    const p = assessCrash({ kind: 'jet', speedMs: 65, verticalMs: -16, surface: 'road' });
    expect(crashFireAt(p, 0.2).phase).toBe('fire');
    expect(crashFireAt(p, 2).intensity).toBeGreaterThan(0.8);
    expect(crashFireAt(p, p.fireSeconds + 2).phase).toBe('smoke');
    const burnt = crashFireAt(p, p.fireSeconds + p.smokeSeconds + 1);
    expect(burnt.phase).toBe('burnt');
    expect(burnt.intensity).toBe(0);
  });

  it('boom delay follows speed of sound, capped', () => {
    expect(boomDelaySeconds(0)).toBe(0);
    expect(boomDelaySeconds(343)).toBeCloseTo(1, 5);
    expect(boomDelaySeconds(10000)).toBe(2.5);
    expect(boomDelaySeconds(Number.NaN)).toBe(0);
  });

  it('shake decays to zero and hostile inputs stay finite', () => {
    const p = assessCrash({ kind: 'jet', speedMs: Number.NaN, verticalMs: Number.POSITIVE_INFINITY, surface: 'road' });
    expect(Number.isFinite(p.severity)).toBe(true);
    const hard = assessCrash({ kind: 'jet', speedMs: 70, verticalMs: -18, surface: 'road' });
    const early = shakeOffset(hard, 0.1);
    expect(Math.abs(early.x) + Math.abs(early.y)).toBeGreaterThan(0);
    expect(shakeOffset(hard, hard.shakeSeconds + 1)).toEqual({ x: 0, y: 0 });
  });
});
