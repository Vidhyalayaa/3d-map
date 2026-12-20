import { describe, expect, it } from 'vitest';
import { parkAmbiencePlan, parkMistAmount, parkNatureLift, parkTownDuck } from '../src/scene/parkEcosystem';
import { habitatAtPoint } from '../src/data/habitat';
import { habitatInfoText } from '../src/data/wildlife';
import type { AreaFeature } from '../src/data/types';

const ring = (x: number, y: number, s: number): [number, number][] =>
  [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

describe('R153 — Shuklaphanta ecosystem/weather/sound/exploration', () => {
  it('park ambience by habitat+hour; town duck exact outside', () => {
    expect(parkAmbiencePlan('phanta-grassland', 6.5).kind).toBe('dawn-chorus');
    expect(parkAmbiencePlan('phanta-grassland', 6.5).peak)
      .toBeGreaterThan(parkAmbiencePlan('phanta-grassland', 10).peak);
    expect(parkAmbiencePlan('phanta-grassland', 13).kind).toBe('insect');
    expect(parkAmbiencePlan('wetland', 20, 0, 0, 0.8).kind).toBe('frog');
    expect(parkAmbiencePlan('sal-forest', 23).kind).toBe('night-insect');
    expect(parkAmbiencePlan(null, 6.5).kind).toBe('none');
    expect(parkAmbiencePlan('phanta-grassland', 6.5, 1).kind).toBe('none'); // heavy rain
    expect(parkAmbiencePlan('phanta-grassland', NaN).kind).toBe('none');
    for (const h of [0, 6, 12, 18, 23])
      expect(parkAmbiencePlan('wetland', h).peak).toBeLessThanOrEqual(0.05);
    expect(parkTownDuck(0)).toBe(1);
    expect(parkTownDuck(1)).toBeCloseTo(0.12);
    expect(parkNatureLift(0)).toBe(0);
    expect(0.05 + parkNatureLift(1)).toBeLessThanOrEqual(0.15);
  });

  it('park mist: wetland dawn/monsoon > dry midday; hostile-safe', () => {
    const dawn = parkMistAmount('wetland', 1, 0.02, 0.6, 0, 0.1); // cool-dry dawn
    const midday = parkMistAmount('wetland', 4, 0.9, 0, 0, 0);
    expect(dawn).toBeGreaterThan(0.4);
    expect(midday).toBeLessThan(0.05);
    expect(parkMistAmount('wetland', 7, 0.02, 0.9, 0.2, 0.1)).toBeGreaterThan(0.3); // monsoon
    expect(parkMistAmount(null, 1, 0.02, 1, 1, 0)).toBe(0);
    expect(parkMistAmount('other', 1, 0.02, 1, 1, 0)).toBe(0);
    expect(Number.isFinite(parkMistAmount('wetland', NaN, NaN, NaN, NaN, NaN))).toBe(true);
  });

  it('habitatAtPoint mapped-only smallest wins; info labels honest', () => {
    const areas: AreaFeature[] = [
      { id: 'big', kind: 'grass', sub: 'meadow', polygon: [ring(80.2, 28.84, 0.04)] },
      { id: 'tal', kind: 'water', sub: 'tal', polygon: [ring(80.21, 28.85, 0.01)] },
      { id: 'town', kind: 'park', polygon: [ring(80.3, 28.9, 0.01)] },
    ];
    expect(habitatAtPoint([80.215, 28.855], areas)).toBe('tal-lake');
    expect(habitatAtPoint([80.23, 28.87], areas)).toBe('phanta-grassland');
    expect(habitatAtPoint([80.305, 28.905], areas)).toBeNull(); // non-habitat never promoted
    expect(habitatAtPoint([0, 0], areas)).toBeNull();
    expect(habitatAtPoint([NaN, NaN], areas)).toBeNull();
    const info = habitatInfoText('phanta-grassland')!;
    expect(info).toContain('VERIFIED');
    expect(info).toContain('SIMULATED');
    expect(info).toContain('APPROXIMATION');
    expect(info).toContain('Swamp deer');
    expect(habitatInfoText('other')).toBeNull();
  });
});
