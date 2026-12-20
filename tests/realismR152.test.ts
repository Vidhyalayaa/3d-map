import { describe, expect, it } from 'vitest';
import { SHUKLAPHANTA_SPECIES, speciesForHabitat, parkInfoText } from '../src/data/wildlife';
import { deerGrazeFor, deerSpeedFor, habitatAnchor, buildDeerGeometry, DEER_COUNT } from '../src/scene/shuklaphantaWildlife';
import { LocalProjection } from '../src/geo/projection';
import type { CityData } from '../src/data/types';

const base: CityData = {
  bbox: { south: 28.8, west: 80.1, north: 28.98, east: 80.3 },
  buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test',
};
const ring = (x: number, y: number, s: number): [number, number][] =>
  [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

describe('R152 — Shuklaphanta wildlife DB + simulated herd/birds', () => {
  it('species DB credible, sensitive info-only, labels honest', () => {
    const byId = Object.fromEntries(SHUKLAPHANTA_SPECIES.map((s) => [s.id, s]));
    expect(byId['swamp-deer']).toMatchObject({ scientific: 'Rucervus duvaucelii duvaucelii', simulated: 'herd' });
    for (const id of ['bengal-tiger', 'one-horned-rhino', 'asian-elephant'])
      expect(byId[id].simulated).toBe('info-only');
    expect(speciesForHabitat('phanta-grassland').map((s) => s.id)).toContain('bengal-florican');
    expect(speciesForHabitat('tal-lake').map((s) => s.id)).toContain('mugger-crocodile');
    expect(parkInfoText('national_park', 'Shuklaphanta National Park')).toContain('SIMULATED');
    expect(parkInfoText('lake', 'Rani Tal')).toContain('SIMULATED');
    expect(parkInfoText('fuel', 'x')).toBeNull();
  });

  it('herd anchor only on mapped phanta inside protected boundary', () => {
    const proj = new LocalProjection(base.bbox);
    const data: CityData = { ...base,
      protectedAreas: [{ id: 'p', name: 'Shuklaphanta National Park', protectClass: '2', polygon: [ring(80.18, 28.82, 0.08)] }],
      areas: [
        { id: 'a', kind: 'grass', sub: 'meadow', polygon: [ring(80.2, 28.84, 0.02)] },
        { id: 'b', kind: 'water', sub: 'tal', polygon: [ring(80.22, 28.837, 0.005)] },
        { id: 'c', kind: 'grass', sub: 'meadow', polygon: [ring(80.05, 28.84, 0.05)] }, // outside: ignored
      ] };
    expect(habitatAnchor(data, proj, 'phanta')?.kind).toBe('phanta');
    expect(habitatAnchor(data, proj, 'wetland')?.kind).toBe('wetland');
    expect(habitatAnchor(base, proj, 'phanta')).toBeNull(); // town: zero added calls
    expect(habitatAnchor({ ...data, protectedAreas: [] }, proj, 'phanta')).toBeNull();
  });

  it('graze/alert behaviour + deer geometry bounded', () => {
    const day = Array.from({ length: 60 }, (_, i) => deerGrazeFor(i * 2, 3, 0, 0));
    const night = Array.from({ length: 60 }, (_, i) => deerGrazeFor(i * 2, 3, 1, 1));
    expect(Math.max(...day)).toBe(1);
    expect(day.reduce((a, b) => a + b, 0)).toBeGreaterThan(night.reduce((a, b) => a + b, 0));
    expect(deerSpeedFor(1)).toBeLessThan(deerSpeedFor(0));
    for (const v of [deerGrazeFor(NaN, NaN, NaN, NaN), deerSpeedFor(NaN)])
      expect(Number.isFinite(v)).toBe(true);
    const tris = buildDeerGeometry().getAttribute('position').count / 3;
    expect(tris).toBeGreaterThan(80);
    expect(tris * DEER_COUNT).toBeLessThan(6000);
  });
});
