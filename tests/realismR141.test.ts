import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bicycleBellStep, BICYCLE_BELL_MIN_GAP_S } from '../src/scene/traffic';
import { ONE_SHOT_PEAK, CUE_NOTES } from '../src/scene/worldAudio';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R141 — bicycle bell (sound)', () => {
  it('a rolling cyclist blocked ahead rings', () => {
    const s = bicycleBellStep(0, 'bicycle', 3, true, 0.016, 0.5);
    expect(s.ring).toBe(true);
    expect(s.cool).toBeGreaterThanOrEqual(7);
    expect(s.cool).toBeLessThanOrEqual(15);
  });

  it('motorised kinds never bell — they horn', () => {
    for (const kind of ['moto', 'car', 'bus', 'truck', 'tempu'] as const) {
      expect(bicycleBellStep(0, kind, 3, true, 0.016, 0.5).ring).toBe(false);
    }
  });

  it('a stopped cyclist waits silently; clear road is silent', () => {
    expect(bicycleBellStep(0, 'bicycle', 0, true, 0.016, 0.5).ring).toBe(false);
    expect(bicycleBellStep(0, 'bicycle', 0.5, true, 0.016, 0.5).ring).toBe(false);
    expect(bicycleBellStep(0, 'bicycle', 3, false, 0.016, 0.5).ring).toBe(false);
  });

  it('cooldown blocks repeats and decays with dt', () => {
    expect(bicycleBellStep(5, 'bicycle', 3, true, 0.016, 0.5).ring).toBe(false);
    const s = bicycleBellStep(5, 'bicycle', 3, false, 1, 0.5);
    expect(s.cool).toBeCloseTo(4);
    expect(bicycleBellStep(0.01, 'bicycle', 3, true, 1, 0).ring).toBe(true);
  });

  it('seed spreads the cooldown, bounded', () => {
    expect(bicycleBellStep(0, 'bicycle', 3, true, 0, 0).cool).toBe(7);
    expect(bicycleBellStep(0, 'bicycle', 3, true, 0, 1).cool).toBe(15);
    expect(BICYCLE_BELL_MIN_GAP_S).toBe(2.0);
  });

  it('hostile inputs never ring or go non-finite', () => {
    for (const [c, sp, dt, seed] of [[NaN, NaN, NaN, NaN], [Infinity, Infinity, Infinity, 9], [-5, -5, -5, -5]] as any[]) {
      const s = bicycleBellStep(c, 'bicycle', sp, true, dt, seed);
      expect(Number.isFinite(s.cool)).toBe(true);
      expect(s.cool).toBeGreaterThanOrEqual(0);
    }
    expect(bicycleBellStep(NaN as any, 'bicycle', NaN as any, true, NaN as any, NaN as any).ring).toBe(false);
  });

  it('bell one-shot is a quiet ding-ding below horn level', () => {
    expect(ONE_SHOT_PEAK['bicycle-bell']).toBe(0.07);
    expect(ONE_SHOT_PEAK['bicycle-bell']).toBeLessThan(ONE_SHOT_PEAK.horn);
    const notes = CUE_NOTES['bicycle-bell']!;
    expect(notes).toHaveLength(2);
    expect(notes[0][0]).toBe(notes[1][0]);
    expect(notes[0][0]).toBeGreaterThan(1500);
  });

  it('wiring: traffic emits, CityScene plays within 45 m, gated', () => {
    expect(traffic).toContain('onBicycleBell');
    expect(traffic).toContain('bicycleBellStep(v.bellCool');
    expect(traffic).toContain('BICYCLE_BELL_MIN_GAP_S');
    expect(city).toContain("oneShot('bicycle-bell'");
    expect(city).toContain('dist > 45');
    expect(city).toContain('worldAudio?.running');
  });
});
