import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildOverpassQuery, parseOverpass, slimOverpass, type OverpassResponse } from '../src/data/osm';
import { phantaMosaicAmount, phantaPlotStage, PHANTA_PLOT_STAGES } from '../src/scene/envSystems';
import { SUB_COLORS } from '../src/scene/landscape';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const bbox = { south: 28.8, west: 80.1, north: 28.98, east: 80.3 };
const sq = (x: number, y: number, s = 0.01) => [
  { lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x },
];

describe('R149 — Suklaphata-2: gate/HQ/watchtower POIs, sal sub, phanta mosaic, firebreak tracks', () => {
  it('query fetches government office, towers and gates (OSM positions only)', () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain('node["office"="government"]["name"]');
    expect(q).toContain('way["office"="government"]["name"]');
    expect(q).toContain('node["man_made"="tower"]');
    expect(q).toContain('way["man_made"="tower"]');
    expect(q).toContain('node["barrier"="gate"]');
  });

  it('named gate/HQ/watchtower nodes become POIs at their OSM position; unnamed dropped', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'node', id: 1, lat: 28.949, lon: 80.147, tags: { barrier: 'gate', name: 'Majhgaun Gate' } },
      { type: 'node', id: 2, lat: 28.95, lon: 80.148, tags: { office: 'government', name: 'Shuklaphanta National Park Office' } },
      { type: 'node', id: 3, lat: 28.837, lon: 80.22, tags: { man_made: 'tower', 'tower:type': 'observation', name: 'Rani Tal Watchtower' } },
      { type: 'node', id: 4, lat: 28.84, lon: 80.21, tags: { man_made: 'tower', name: 'Water Tower' } },
      { type: 'node', id: 5, lat: 28.85, lon: 80.2, tags: { barrier: 'gate' } }, // unnamed: no invented label
      { type: 'node', id: 6, lat: 28.86, lon: 80.2, tags: { man_made: 'tower' } },
    ] });
    expect(out.pois.map((p) => [p.name, p.kind, p.pos])).toEqual([
      ['Majhgaun Gate', 'gate', [80.147, 28.949]],
      ['Shuklaphanta National Park Office', 'government_office', [80.148, 28.95]],
      ['Rani Tal Watchtower', 'watchtower', [80.22, 28.837]],
      ['Water Tower', 'tower', [80.21, 28.84]],
    ]);
  });

  it('HQ building and tower/gate ways become POIs; land-cover falls through', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'way', id: 7, tags: { building: 'yes', office: 'government', name: 'Park Headquarters' }, geometry: sq(80.147, 28.949, 0.001) },
      { type: 'way', id: 8, tags: { man_made: 'tower', name: 'Observation Tower' }, geometry: sq(80.22, 28.837, 0.0005) },
      { type: 'way', id: 9, tags: { office: 'government', landuse: 'forest', name: 'Sal Forest' }, geometry: sq(80.2, 28.84) },
    ] });
    expect(out.buildings).toHaveLength(1);
    expect(out.pois.map((p) => [p.name, p.kind])).toEqual([
      ['Park Headquarters', 'government_office'],
      ['Observation Tower', 'watchtower'],
    ]);
    expect(out.areas).toHaveLength(1);
    expect(out.areas[0].kind).toBe('forest');
  });

  it('slim keeps R148+R149 tags so the cached loader path parses them', () => {
    const raw: OverpassResponse = { elements: [
      { type: 'relation', id: 10, tags: { boundary: 'protected_area', name: 'Shuklaphanta National Park', protect_class: '2', note: 'x' },
        members: [{ type: 'way', role: 'outer', geometry: sq(80.18, 28.82, 0.08) }] },
      { type: 'node', id: 11, lat: 28.837, lon: 80.22, tags: { man_made: 'tower', 'tower:type': 'observation', name: 'Rani Tal Watchtower' } },
      { type: 'way', id: 12, tags: { landuse: 'forest', species: 'Shorea robusta', leaf_type: 'broadleaved' }, geometry: sq(80.2, 28.84) },
    ] };
    const slim = slimOverpass(raw);
    expect(slim.elements[0].tags).not.toHaveProperty('note');
    const out = parseOverpass(bbox, slim);
    expect(out.pois.map((p) => p.kind)).toEqual(['national_park', 'watchtower']);
    expect(out.areas[0].sub).toBe('sal-forest');
  });

  it('sal sub is tag-keyed only: species/genus/name, never leaf_type alone', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'way', id: 13, tags: { landuse: 'forest', species: 'Shorea robusta' }, geometry: sq(80.2, 28.84) },
      { type: 'way', id: 14, tags: { natural: 'wood', genus: 'Shorea' }, geometry: sq(80.21, 28.84) },
      { type: 'way', id: 15, tags: { landuse: 'forest', name: 'Salghaudi Sal Forest' }, geometry: sq(80.22, 28.84) },
      { type: 'way', id: 16, tags: { landuse: 'forest', leaf_type: 'broadleaved' }, geometry: sq(80.23, 28.84) },
      { type: 'way', id: 17, tags: { landuse: 'forest', name: 'Salsbury Wood' }, geometry: sq(80.24, 28.84) },
    ] });
    expect(out.areas.map((a) => [a.kind, a.sub])).toEqual([
      ['forest', 'sal-forest'], ['forest', 'sal-forest'], ['forest', 'sal-forest'],
      ['forest', undefined], ['forest', undefined],
    ]);
    expect(SUB_COLORS['sal-forest']).toBe('#527f3c');
  });

  it('firebreak tracks default to dirt surface; explicit surface wins; paths untouched', () => {
    const line = [{ lat: 28.84, lon: 80.2 }, { lat: 28.85, lon: 80.21 }];
    const out = parseOverpass(bbox, { elements: [
      { type: 'way', id: 18, tags: { highway: 'track' }, geometry: line },
      { type: 'way', id: 19, tags: { highway: 'track', surface: 'gravel' }, geometry: line },
      { type: 'way', id: 20, tags: { highway: 'bridleway' }, geometry: line },
      { type: 'way', id: 21, tags: { highway: 'path' }, geometry: line },
      { type: 'way', id: 22, tags: { highway: 'residential' }, geometry: line },
    ] });
    expect(out.roads.map((r) => [r.cls, r.surface])).toEqual([
      ['path', 'dirt'], ['path', 'gravel'], ['path', 'dirt'],
      ['path', undefined], ['residential', undefined],
    ]);
  });

  it('phanta mosaic stages + wet suppression; hostile inputs clamp', () => {
    expect(PHANTA_PLOT_STAGES).toEqual({ cut: 0.22, burn: 0.34, regrowth: 0.52 });
    expect(phantaPlotStage(0.1)).toBe('cut');
    expect(phantaPlotStage(0.3)).toBe('burn');
    expect(phantaPlotStage(0.45)).toBe('regrowth');
    expect(phantaPlotStage(0.9)).toBe('tall');
    expect(phantaPlotStage(NaN)).toBe('tall');
    expect(phantaMosaicAmount(0)).toBe(1);
    expect(phantaMosaicAmount(1)).toBeCloseTo(0.4);
    for (const v of [NaN, Infinity, -5, 99]) {
      const a = phantaMosaicAmount(v);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('ground shader: mosaic + fire lines + sal floor, key bumped, no deer geometry', () => {
    expect(vp).toContain("const SAL_GREEN = lin3('#527f3c')");
    expect(vp).toContain('ROUND 149 managed phanta mosaic');
    expect(vp).toContain('float plotH = vpHash(plotCell + 149.0);');
    expect(vp).toContain('float fireLine = 1.0 - smoothstep(1.2, 3.0, plotEdge);');
    expect(vp).toContain('float salMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol,');
    expect(vp).toContain('groundToneR151');
    const i = vp.indexOf('ROUND 149 managed phanta mosaic');
    const block = vp.slice(i, i + 2600).replaceAll('${SAL_GREEN}', '').replaceAll('${GRASSLAND_GREEN}', '').replaceAll('${WETLAND_GREEN}', '').replaceAll('${RIVERINE_GREEN}', '');
    expect(block).not.toContain('${');
    expect(block).not.toContain('new THREE.Mesh'); // zero new tris/calls, no invented herd
  });
});
