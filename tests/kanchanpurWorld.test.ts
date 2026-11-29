import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {WORLD_BBOX,WORLD_SPAWN,START_BBOX,districtContains,type DistrictFeature} from '../src/world/kanchanpur';
import {bboxSizeMeters} from '../src/geo/projection';

const district=JSON.parse(readFileSync(new URL('../public/world/kanchanpur.geojson',import.meta.url),'utf8')) as DistrictFeature;
describe('fixed Kanchanpur world',()=>{
  it('uses the mapped district polygon and contains the Bhimdatta start',()=>{
    expect(district.geometry.type).toBe('Polygon');
    expect(districtContains(district,WORLD_SPAWN.lon,WORLD_SPAWN.lat)).toBe(true);
    expect(districtContains(district,85.32,27.71)).toBe(false);
    expect(districtContains(district,80,28.5)).toBe(false);
  });
  it('matches the 800m streaming grid at the fixed start',()=>{
    const size=bboxSizeMeters(START_BBOX);
    expect(size.width).toBeCloseTo(800,5);expect(size.depth).toBeCloseTo(800,5);
    expect((START_BBOX.west+START_BBOX.east)/2).toBeCloseTo(WORLD_SPAWN.lon,8);
    expect(START_BBOX.north).toBeLessThan(WORLD_BBOX.north);
  });
  it('does not confuse the bounding rectangle with the district shape',()=>{
    expect(districtContains(district,WORLD_BBOX.east-.0001,WORLD_BBOX.north-.0001)).toBe(false);
  });
});
