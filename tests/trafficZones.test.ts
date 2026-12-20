import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LocalProjection } from '../src/geo/projection';
import { trafficZones } from '../src/scene/trafficZones';
import type { CityData } from '../src/data/types';

// The build worker derives these and posts them to the main thread, so
// they must survive structured cloning unchanged (no functions, no class
// instances that would lose their prototype).
describe('trafficZones (worker-derived)', () => {
  for (const name of ['bhimdatta', 'ennam']) {
    it(`${name}: zones survive structuredClone exactly`, () => {
      const data = JSON.parse(readFileSync(`public/snapshots/${name}.json`, 'utf8')) as CityData;
      const zones = trafficZones(data, new LocalProjection(data.bbox));
      expect(structuredClone(zones)).toStrictEqual(zones);
    });
  }

  it('bhimdatta derives the zones the town traffic relies on', () => {
    const data = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    const zones = trafficZones(data, new LocalProjection(data.bbox));
    expect(zones.bazaar).not.toBeNull();
    expect(zones.residentialBlock).not.toBeNull();
  });
});
