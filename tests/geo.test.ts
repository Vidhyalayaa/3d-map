import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { bboxAreaKm2, bboxAround, LocalProjection, metersPerDegLat, metersPerDegLon } from '../src/geo/projection';
import { compassLabel, sunPosition } from '../src/scene/sun';
import { densityAt } from '../src/scene/traffic';
import { kindMix, roadLoad } from '../src/scene/trafficModel';

const bbox = { south: 20.9992, west: 105.8152, north: 21.0068, east: 105.8238 };

describe('projection', () => {
  it('round-trips and centres on the bbox', () => {
    const p = new LocalProjection(bbox);
    const [cx, cz] = p.project([p.lon0, p.lat0]);
    expect(Math.abs(cx) + Math.abs(cz)).toBe(0);
    const [x, z] = p.project([105.82, 21.005]);
    const [lon, lat] = p.unproject(x, z);
    expect(lon).toBeCloseTo(105.82, 9);
    expect(lat).toBeCloseTo(21.005, 9);
    // North is -z.
    expect(p.project([p.lon0, bbox.north])[1]).toBeLessThan(0);
  });

  it('computes area in km²', () => {
    expect(bboxAreaKm2(bbox)).toBeGreaterThan(0.7);
    expect(bboxAreaKm2(bbox)).toBeLessThan(0.8);
  });

  it('uses WGS84 metres-per-degree at the centre latitude', () => {
    // Reference values (WGS84 series): at 29°N, 1° lat ≈ 110,836 m, 1° lon ≈ 97,439 m.
    expect(metersPerDegLat(29)).toBeCloseTo(110836, -1);
    expect(metersPerDegLon(29)).toBeCloseTo(97439, -1);
    expect(metersPerDegLat(0)).toBeCloseTo(110574, -1);
    expect(metersPerDegLon(0)).toBeCloseTo(111319, -1);
    // A 0.1° step north from Mahendranagar spawn must measure ~11,084 m, not the
    // 11,057 m the old equatorial constant produced.
    const spawn = { south: 28.96, west: 80.174, north: 28.968, east: 80.182 };
    const p = new LocalProjection(spawn);
    const [, z0] = p.project([80.178, 28.964]);
    const [, z1] = p.project([80.178, 29.064]);
    expect(Math.abs(z1 - z0)).toBeCloseTo(11084, -1);
  });

  it('tile-local points rescaled into the spawn frame match the spawn projection', () => {
    // The exact identity CityScene.addWorldChunk relies on when attaching a
    // streamed tile: tileProj point × (spawn scale / tile scale) + tile centre
    // in the spawn frame == spawn projection of the same lon/lat.
    const spawn = new LocalProjection({ south: 28.96, west: 80.174, north: 28.968, east: 80.182 });
    const tileBox = { south: 29.03, west: 80.24, north: 29.038, east: 80.248 };
    const tile = new LocalProjection(tileBox);
    const centre: [number, number] = [(tileBox.west + tileBox.east) / 2, (tileBox.south + tileBox.north) / 2];
    const [ox, oz] = spawn.project(centre);
    const sx = spawn.kx / metersPerDegLon(centre[1]);
    const sz = spawn.ky / metersPerDegLat(centre[1]);
    for (const pt of [[80.241, 29.031], [80.2479, 29.0379], centre] as [number, number][]) {
      const [lx, lz] = tile.project(pt);
      const [wx, wz] = spawn.project(pt);
      expect(lx * sx + ox).toBeCloseTo(wx, 6);
      expect(lz * sz + oz).toBeCloseTo(wz, 6);
    }
  });

  it('builds a square bbox around a point without map dependencies', () => {
    const around = bboxAround(105.82, 21.005, 400);
    expect(around.west).toBeLessThan(105.82);
    expect(around.east).toBeGreaterThan(105.82);
    expect(around.south).toBeLessThan(21.005);
    expect(around.north).toBeGreaterThan(21.005);
    expect(bboxAreaKm2(around)).toBeCloseTo(0.64, 1);
  });
});

describe('sun', () => {
  it('is high around noon and below the horizon at midnight in Hanoi', () => {
    // 12:00 local (UTC+7) = 05:00 UTC
    const noon = sunPosition(new Date(Date.UTC(2026, 5, 21, 5, 0)), 21, 105.8);
    const midnight = sunPosition(new Date(Date.UTC(2026, 5, 20, 17, 0)), 21, 105.8);
    expect((noon.altitude * 180) / Math.PI).toBeGreaterThan(80);
    expect(midnight.altitude).toBeLessThan(0);
  });

  it('rises in the east', () => {
    const morning = sunPosition(new Date(Date.UTC(2026, 2, 20, 0, 30)), 21, 105.8); // 07:30 local
    expect(morning.azimuth).toBeLessThan(-Math.PI / 3); // negative = east of south
  });

  it('labels compass directions', () => {
    expect(compassLabel(0)).toBe('North');
    expect(compassLabel(135)).toBe('Southeast');
    expect(compassLabel(350, true)).toBe('N');
  });
});

describe('traffic model', () => {
  it('is busier at rush hour than at night', () => {
    expect(densityAt(8)).toBeGreaterThan(densityAt(3));
    // Slower at rush hour, and more so near attractors.
    expect(roadLoad('primary', 8).speedRatio).toBeLessThan(roadLoad('primary', 3).speedRatio);
    expect(roadLoad('primary', 8, 1.4).speedRatio).toBeLessThan(roadLoad('primary', 8).speedRatio);
    // Arterials carry far more than alleys.
    expect(roadLoad('primary', 8).flow).toBeGreaterThan(2 * roadLoad('residential', 8).flow);
  });

  it('is mostly motorbikes on city streets (#26)', () => {
    const mix = kindMix('secondary');
    expect(mix.moto).toBeGreaterThan(0.7);
    expect(Object.values(mix).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    expect(Object.values(kindMix('motorway')).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    expect(Object.values(kindMix('residential')).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });
});

describe('demo city', () => {
  it('is deterministic and non-trivial', () => {
    const a = generateDemoCity(bbox);
    const b = generateDemoCity(bbox);
    expect(a.buildings.length).toBeGreaterThan(300);
    expect(a.buildings.length).toBe(b.buildings.length);
    expect(a.roads.some((r) => r.bridge)).toBe(true);
  });
});

describe('mono colour mode', () => {
  it('maps colours to the tint while keeping relative brightness', async () => {
    const THREE = await import('three');
    const { monoColor, MONO_TINT } = await import('../src/scene/colorMode');
    const water = monoColor(new THREE.Color('#5fa8d8'));
    const road = monoColor(new THREE.Color('#40444d'));
    const white = monoColor(new THREE.Color('#ffffff'));
    expect(white.r).toBeCloseTo(MONO_TINT.r, 5);
    expect(road.r).toBeLessThan(water.r);
    // Near-neutral: channels follow the tint ratios.
    expect(water.r / water.b).toBeCloseTo(MONO_TINT.r / MONO_TINT.b, 5);
    // amount = 0 is identity.
    expect(monoColor(new THREE.Color('#ff0000'), 0).getHexString()).toBe('ff0000');
  });
});

describe('clipping to the area', () => {
  it('cuts polylines and polygons at the bbox', async () => {
    const { clipPolyline, clipPolygon } = await import('../src/data/clip');
    const b = { south: 0, west: 0, north: 1, east: 1 };
    expect(clipPolyline([[-1, 0.5], [2, 0.5]], b)).toEqual([[[0, 0.5], [1, 0.5]]]);
    // Leaves and re-enters: two pieces.
    expect(clipPolyline([[0.2, 0.2], [0.2, 2], [0.8, 2], [0.8, 0.2]], b)).toHaveLength(2);
    expect(clipPolyline([[2, 2], [3, 3]], b)).toEqual([]);
    const sq = clipPolygon([[[-1, -1], [0.5, -1], [0.5, 0.5], [-1, 0.5]]], b)!;
    expect(sq[0]).toHaveLength(4);
    expect(clipPolygon([[[2, 2], [3, 2], [3, 3]]], b)).toBeNull();
  });
});

describe('Overture segments with ranged rules (#25)', () => {
  it('cuts a segment where a tunnel starts and ends', async () => {
    const { roadsFromSegment } = await import('../src/data/overtureBase');
    const line: [number, number][] = [[105.84, 21.0], [105.85, 21.0]];
    const props = { class: 'primary', level_rules: JSON.stringify([{ value: -1, between: [0.3, 0.7] }]) };
    const roads = roadsFromSegment(props, line, 's1');
    expect(roads.map((r) => r.tunnel)).toEqual([false, true, false]);
    expect(roads[1].line[0][0]).toBeCloseTo(105.843, 4);
    expect(roads[1].line[roads[1].line.length - 1][0]).toBeCloseTo(105.847, 4);
    expect(roadsFromSegment({ class: 'primary' }, line, 's2')).toHaveLength(1);
  });
});

describe('reverse geocoding (#28)', () => {
  it('formats a Vietnamese address from Nominatim parts', async () => {
    const { formatAddress } = await import('../src/services/geocode');
    expect(formatAddress({ house_number: '101', road: 'Châu Thị Hoá', quarter: 'Phường Chánh Hưng', city: 'Thành phố Hồ Chí Minh' })).toBe('101 Châu Thị Hoá, Phường Chánh Hưng, Thành phố Hồ Chí Minh');
    expect(formatAddress({ road: 'Đường Láng', suburb: 'Phường Láng', city: 'Hà Nội', amenity: 'Trường X' })).toBe('Trường X, Đường Láng, Phường Láng, Hà Nội');
  });
});
