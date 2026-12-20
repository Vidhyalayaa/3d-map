import { describe, expect, it } from 'vitest';
import { buildOverpassQuery, parseOverpass, slimOverpass } from '../src/data/osm';
import { habitatOfArea, habitatSummary, insideProtected, polygonAreaKm2, SHUKLAPHANTA_FACTS } from '../src/data/habitat';
import { SUB_COLORS } from '../src/scene/landscape';

const bbox = { south: 28.8, west: 80.1, north: 28.98, east: 80.3 };
const sq = (x: number, y: number, s = 0.01) => [
  { lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x },
];

describe('R150 — Shuklaphanta twin: boundary/habitat data layer', () => {
  it('query fetches grassland + wetland/meadow relations', () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain('wetland|grassland');
    expect(q).toContain('relation["natural"~"^(wetland|grassland)$"]');
    expect(q).toContain('relation["landuse"~"^(meadow|grass)$"]');
  });

  it('protected boundary polygon retained as data, not filled; POI kept', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'relation', id: 1, tags: { boundary: 'protected_area', name: 'Shuklaphanta National Park', protect_class: '2' },
        members: [{ type: 'way', role: 'outer', geometry: sq(80.18, 28.82, 0.08) }] },
    ] });
    expect(out.protectedAreas).toHaveLength(1);
    expect(out.protectedAreas![0]).toMatchObject({ name: 'Shuklaphanta National Park', protectClass: '2' });
    expect(out.areas).toHaveLength(0); // never filled over real cover
    expect(out.pois.map((p) => [p.name, p.kind])).toEqual([['Shuklaphanta National Park', 'national_park']]);
    expect(insideProtected([80.22, 28.86], out.protectedAreas)?.name).toContain('Shuklaphanta');
    expect(insideProtected([80.0, 28.9], out.protectedAreas)).toBeNull();
    expect(insideProtected([NaN, 28.9], out.protectedAreas)).toBeNull();
  });

  it('habitat subs from tags only: grassland, wetland subtype, riverine, tal', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'way', id: 2, tags: { natural: 'grassland' }, geometry: sq(80.2, 28.84) },
      { type: 'way', id: 3, tags: { natural: 'wetland', wetland: 'reedbed' }, geometry: sq(80.21, 28.84) },
      { type: 'way', id: 4, tags: { natural: 'wetland' }, geometry: sq(80.22, 28.84) },
      { type: 'way', id: 5, tags: { landuse: 'forest', species: 'Acacia catechu' }, geometry: sq(80.23, 28.84) },
      { type: 'way', id: 6, tags: { landuse: 'forest', leaf_type: 'broadleaved' }, geometry: sq(80.24, 28.84) },
      { type: 'way', id: 7, tags: { natural: 'water', name: 'Rani Tal' }, geometry: sq(80.22, 28.837, 0.005) },
      { type: 'way', id: 8, tags: { natural: 'water' }, geometry: sq(80.25, 28.84) },
    ] });
    expect(out.areas.map((a) => a.sub)).toEqual(
      ['grassland', 'wetland-reedbed', 'wetland', 'riverine-forest', undefined, 'tal', undefined]);
    expect(out.areas.map(habitatOfArea)).toEqual(
      ['phanta-grassland', 'wetland', 'wetland', 'riverine-forest', 'forest', 'tal-lake', 'river-water']);
    expect(out.pois.map((p) => [p.name, p.kind])).toEqual([['Rani Tal', 'lake']]);
    for (const sub of ['grassland', 'riverine-forest', 'wetland-reedbed']) expect(SUB_COLORS[sub]).toBeTruthy();
  });

  it('slim keeps wetland/water tags; summary + facts honest labels', () => {
    const slim = slimOverpass({ elements: [
      { type: 'way', id: 9, tags: { natural: 'wetland', wetland: 'marsh', water: 'lake', note: 'x' }, geometry: sq(80.2, 28.84) },
    ] });
    expect(slim.elements[0].tags).toEqual({ natural: 'wetland', wetland: 'marsh', water: 'lake' });
    const out = parseOverpass(bbox, { elements: [
      { type: 'relation', id: 1, tags: { boundary: 'protected_area', name: 'Shuklaphanta National Park', protect_class: '2' },
        members: [{ type: 'way', role: 'outer', geometry: sq(80.18, 28.82, 0.08) }] },
      { type: 'way', id: 2, tags: { landuse: 'meadow' }, geometry: sq(80.2, 28.84) },
      { type: 'way', id: 3, tags: { landuse: 'meadow' }, geometry: sq(80.05, 28.84) },
    ] });
    const s = habitatSummary(out);
    expect(s.counts['phanta-grassland']).toBe(2);
    expect(s.insideProtected).toBe(1);
    expect(s.protectedAreas[0].areaKm2).toBeGreaterThan(50);
    expect(polygonAreaKm2([[80, 28], [80.01, 28], [80.01, 28.01], [80, 28.01]])).toBeCloseTo(1.08, 1);
    expect(SHUKLAPHANTA_FACTS).toMatchObject({ areaKm2: 305, bufferKm2: 243.5, label: 'VERIFIED' });
    expect(SHUKLAPHANTA_FACTS.boundaryGeometryLabel).toContain('APPROXIMATION');
  });
});
