import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildOverpassQuery, parseOverpass } from '../src/data/osm';
import { phantaGrassAmount } from '../src/scene/envSystems';

const vp = readFileSync(new URL('../src/scene/visualPatches.ts', import.meta.url), 'utf8');
const bbox = { south: 28.8, west: 80.15, north: 28.9, east: 80.3 };
const sq = (x: number, y: number, s = 0.01) => [
  { lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x },
];

describe('R148 — Suklaphata-1: protected area + tall phanta grass', () => {
  it('query fetches protected areas and named tourism anchors', () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain('way["leisure"="nature_reserve"]');
    expect(q).toContain('relation["boundary"="protected_area"]');
    expect(q).toContain('node["tourism"~"^(attraction|museum|viewpoint)$"]["name"]');
  });

  it('Shuklaphanta NP boundary becomes a labelled POI, not a filled polygon', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'relation', id: 1, tags: { boundary: 'protected_area', leisure: 'nature_reserve', name: 'Shuklaphanta National Park', protect_class: '2' },
        members: [{ type: 'way', role: 'outer', geometry: sq(80.18, 28.82, 0.08) }] },
    ] });
    expect(out.areas).toHaveLength(0); // boundary never buries real cover inside
    expect(out.pois).toHaveLength(1);
    expect(out.pois[0].name).toBe('Shuklaphanta National Park');
    expect(out.pois[0].kind).toBe('national_park');
    expect(out.pois[0].pos[0]).toBeCloseTo(80.22, 2);
    expect(out.pois[0].pos[1]).toBeCloseTo(28.86, 2);
  });

  it('unnamed protected area adds nothing; land-cover tags still render', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'way', id: 2, tags: { boundary: 'protected_area' }, geometry: sq(80.18, 28.82) },
      { type: 'way', id: 3, tags: { leisure: 'nature_reserve', landuse: 'forest', name: 'Sal Forest' }, geometry: sq(80.2, 28.84) },
      { type: 'way', id: 4, tags: { landuse: 'meadow' }, geometry: sq(80.22, 28.85) },
    ] });
    expect(out.pois).toHaveLength(0);
    expect(out.areas.map((a) => a.kind)).toEqual(['forest', 'grass']);
    expect(out.areas[1].sub).toBe('meadow'); // phanta tag preserved
  });

  it('named tourism museum/viewpoint become POIs (node and way)', () => {
    const out = parseOverpass(bbox, { elements: [
      { type: 'node', id: 5, lat: 28.84, lon: 80.2, tags: { tourism: 'viewpoint', name: 'Rani Tal Viewpoint' } },
      { type: 'way', id: 6, tags: { tourism: 'museum', name: 'Park Museum' }, geometry: sq(80.19, 28.83, 0.001) },
    ] });
    expect(out.pois.map((p) => [p.name, p.kind])).toEqual([
      ['Rani Tal Viewpoint', 'viewpoint'], ['Park Museum', 'museum'],
    ]);
  });

  it('phanta amount: wind combs it, rain flattens, never negative', () => {
    expect(phantaGrassAmount(0, 0)).toBeCloseTo(0.35);
    expect(phantaGrassAmount(1, 0)).toBe(1);
    expect(phantaGrassAmount(1, 1)).toBeCloseTo(0.45);
    expect(phantaGrassAmount(0.5, 0)).toBeGreaterThan(phantaGrassAmount(0, 0));
  });

  it('hostile inputs clamp', () => {
    for (const v of [NaN, Infinity, -5, 99]) {
      const a = phantaGrassAmount(v, v);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('ground shader combs meadow only, cache key bumped, no ${} leak in new GLSL', () => {
    expect(vp).toContain("const MEADOW_GREEN = lin3('#a9d17f')");
    expect(vp).toContain('float meadowMask = 1.0 - smoothstep(0.015, 0.05, distance(baseCol,');
    expect(vp).toContain('phantaAmt = (0.35 + 0.65 * clamp(uWind, 0.0, 1.0)) * (1.0 - 0.55 * uWet)');
    expect(vp).toContain('cropFieldM = greenish * (1.0 - meadowMask)');
    expect(vp).toContain('groundToneR151');
    expect(vp).toContain('shader.uniforms.uWind = visualUniforms.uWind; // ROUND 148');
  });

  it('zero new geometry: data + fragment term only', () => {
    expect(vp).not.toMatch(/meadowMask[\s\S]{0,200}new THREE\.Mesh/);
  });
});
