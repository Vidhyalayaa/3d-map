import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { AreaFeature, Building, CityData, LngLat, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  AREA012_MAX_GATES, AREA012_MAX_GRASS, AREA012_MAX_KERBS,
  AREA012_MAX_MARKERS, AREA012_MAX_SHRUBS, AREA012_MAX_SIGNBOARDS,
  AREA012_MAX_STONES, AREA012_MAX_TREES, AREA012_MAX_WALLS,
  outskirtsLayout,
} from '../src/scene/outskirts';

// AREA-012 — Remaining outskirts (Round 74). Residual area
// defined by exclusion from data: unnamed low-density roads
// adjoining data open land only; named corridors, NH01,
// AREA-010 south fields and the AREA-011 runway are never
// grabbed. Plain kerbs/markers/signboards, wall/gate only
// at data barrier endpoints, merged into
// detail-residential-blocks. Nothing invented.
const bbox = { south: 10.74, west: 106.64, north: 10.77, east: 106.67 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}
function fringeRoad(over: Partial<Road> = {}): Road {
  return {
    id: 'r/fringe', line: [ll(-200, 0), ll(200, 0)], cls: 'residential', width: 6,
    lanes: 1, oneway: false, bridge: false, tunnel: false, layer: 0, ...over,
  };
}
/** Open land north of the road (z < 0); centroid z = -90. */
function northField(over: Partial<AreaFeature> = {}): AreaFeature {
  return {
    id: 'a/field', kind: 'field',
    polygon: [[ll(-220, -160), ll(220, -160), ll(220, -20), ll(-220, -20)]],
    ...over,
  };
}
function house(x: number, z: number, i: number): Building {
  return {
    id: `b/${i}`, height: 4, minHeight: 0, kind: 'yes', roof: 'flat',
    archetype: 'generic', heightSource: 'heuristic', footprintSource: 'demo',
    polygon: [[ll(x - 4, z - 4), ll(x + 4, z - 4), ll(x + 4, z + 4), ll(x - 4, z + 4)]],
  };
}
const fringe = (over: Partial<CityData> = {}) =>
  city({ roads: [fringeRoad()], areas: [northField()], ...over });

describe('AREA-012 outskirts layout', () => {
  it('details an unnamed low-density road adjoining open land, capped, open-land side', () => {
    const lay = outskirtsLayout(fringe(), proj);
    expect(lay.samples.length).toBeGreaterThan(15);
    expect(lay.roads).toBe(1);
    expect(lay.openPolygons).toBe(1);
    for (const s of lay.samples) expect(s.buildings60m).toBeLessThanOrEqual(8);
    expect(lay.kerbs.length).toBeGreaterThan(15);
    expect(lay.kerbs.length).toBeLessThanOrEqual(AREA012_MAX_KERBS);
    for (const k of lay.kerbs) expect(k.z).toBeCloseTo(-3.35, 0); // north verge only
    expect(lay.markers.length).toBeGreaterThan(5);
    expect(lay.markers.length).toBeLessThanOrEqual(AREA012_MAX_MARKERS);
    expect(lay.signboards.length).toBeGreaterThan(0);
    expect(lay.signboards.length).toBeLessThanOrEqual(AREA012_MAX_SIGNBOARDS);
    for (let i = 0; i < lay.signboards.length; i++) {
      for (let j = i + 1; j < lay.signboards.length; j++) {
        expect(Math.hypot(lay.signboards[i].x - lay.signboards[j].x,
          lay.signboards[i].z - lay.signboards[j].z)).toBeGreaterThanOrEqual(80);
      }
    }
    expect(lay.stones.length).toBeLessThanOrEqual(AREA012_MAX_STONES);
    expect(lay.shrubs.length).toBeLessThanOrEqual(AREA012_MAX_SHRUBS);
    expect(lay.grass.length).toBeLessThanOrEqual(AREA012_MAX_GRASS);
    expect(lay.trees.length).toBeGreaterThan(0);
    expect(lay.trees.length).toBeLessThanOrEqual(AREA012_MAX_TREES);
    for (const p of [...lay.stones, ...lay.shrubs, ...lay.grass, ...lay.trees]) {
      expect(p.z).toBeLessThan(-3); // never on the carriageway
    }
    // No data barrier -> no wall/gate invented.
    expect(lay.walls).toHaveLength(0);
    expect(lay.gates).toHaveLength(0);
  });

  it('rejects named corridors, arterials, wide paths, bridges, dense fabric and owned land', () => {
    const roads: Road[] = [
      fringeRoad({ name: 'Airport Road' }), // MAH corridor
      fringeRoad({ cls: 'primary' }), // NH01 class
      fringeRoad({ cls: 'path', width: 30, surface: 'dirt' }), // AREA-011 runway shape
      fringeRoad({ bridge: true }),
      fringeRoad({ tunnel: true }),
      fringeRoad({ width: 12 }),
    ];
    for (const rd of roads) {
      expect(outskirtsLayout(city({ roads: [rd], areas: [northField()] }), proj).samples).toHaveLength(0);
    }
    // Dense town fabric along the road: MAH-owned, not fringe.
    const dense: Building[] = [];
    for (let x = -195; x <= 195; x += 15) { dense.push(house(x, 14, dense.length)); dense.push(house(x, -14, dense.length)); }
    expect(outskirtsLayout(fringe({ buildings: dense }), proj).samples).toHaveLength(0);
    // Owned / non-open land never qualifies a sample.
    for (const area of [
      northField({ kind: 'park' }),
      northField({ kind: 'grass', sub: 'pitch' }),
      northField({ kind: 'grass' }), // campus/park lawn class
      northField({ kind: 'water', sub: 'aquaculture' }), // AREA-010 pond
      northField({ kind: 'field', sub: 'cover-crop' }), // satellite tint
    ]) {
      expect(outskirtsLayout(city({ roads: [fringeRoad()], areas: [area] }), proj).samples).toHaveLength(0);
    }
    // South-half farmland edge is AREA-010's — never duplicated.
    const southField = northField({
      polygon: [[ll(-220, 20), ll(220, 20), ll(220, 160), ll(-220, 160)]],
    });
    expect(outskirtsLayout(city({ roads: [fringeRoad()], areas: [southField] }), proj).samples).toHaveLength(0);
    // But scrub/meadow/forest edges qualify in any half.
    for (const area of [
      northField({ kind: 'forest' }),
      northField({ kind: 'grass', sub: 'scrub' }),
      northField({ kind: 'field', sub: 'orchard' }),
    ]) {
      expect(outskirtsLayout(city({ roads: [fringeRoad()], areas: [area] }), proj).samples.length).toBeGreaterThan(15);
    }
  });

  it('walls/gates only at data barrier endpoints near the fringe', () => {
    const near = fringe({ barriers: [{ id: 'bar/1', kind: 'wall', line: [ll(0, -8), ll(0, -60)] }] });
    const lay = outskirtsLayout(near, proj);
    expect(lay.gates).toHaveLength(1);
    expect(lay.walls).toHaveLength(1);
    expect(lay.gates.length).toBeLessThanOrEqual(AREA012_MAX_GATES);
    expect(lay.walls.length).toBeLessThanOrEqual(AREA012_MAX_WALLS);
    expect(Math.abs(lay.gates[0].x)).toBeLessThan(2);
    expect(lay.gates[0].z).toBeCloseTo(-8, 0);
    const far = fringe({ barriers: [{ id: 'bar/2', kind: 'fence', line: [ll(0, -200), ll(0, -260)] }] });
    const farLay = outskirtsLayout(far, proj);
    expect(farLay.gates).toHaveLength(0);
    expect(farLay.walls).toHaveLength(0);
  });

  it('is deterministic and carries no invented structures', () => {
    expect(outskirtsLayout(fringe(), proj)).toEqual(outskirtsLayout(fringe(), proj));
    const lay = outskirtsLayout(fringe(), proj) as unknown as Record<string, unknown>;
    for (const k of ['buildings', 'villages', 'handPumps', 'settlements', 'names']) {
      expect(k in lay).toBe(false);
    }
    expect(outskirtsLayout(city({}), proj).samples).toHaveLength(0);
    expect(outskirtsLayout(city({ roads: [fringeRoad()] }), proj).samples).toHaveLength(0);
  });

  it('snapshot fringe is real and measured; demo + north tile empty', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    const lay = outskirtsLayout(snap, new LocalProjection(snap.bbox));
    expect(lay.openPolygons).toBe(5); // 3 forest + 2 field (south field is AREA-010's)
    expect(lay.samples).toHaveLength(36);
    expect(lay.roads).toBe(10);
    expect(lay.kerbs).toHaveLength(36);
    expect(lay.markers).toHaveLength(18);
    expect(lay.signboards).toHaveLength(4);
    expect(lay.walls).toHaveLength(0); // snapshot carries no barriers
    expect(lay.gates).toHaveLength(0);
    expect(lay.stones).toHaveLength(48);
    expect(lay.shrubs).toHaveLength(32);
    expect(lay.grass).toHaveLength(32);
    expect(lay.trees).toHaveLength(6);
    const north = JSON.parse(readFileSync('public/snapshots/bhimdatta-tiles/n.json', 'utf8')) as CityData;
    expect(outskirtsLayout(north, new LocalProjection(north.bbox)).samples).toHaveLength(0);
    const demo = generateDemoCity(bbox);
    expect(outskirtsLayout(demo, proj).samples).toHaveLength(0);
  });

  it('merges into detail-residential-blocks, no new mesh name', () => {
    const withFringe = buildCity(fringe()).group;
    const without = buildCity(city({ roads: [fringeRoad()] })).group;
    const rb = withFringe.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    const rb0 = without.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    expect(rb).toBeDefined();
    expect(withFringe.getObjectByName('detail-outskirts')).toBeUndefined();
    expect(withFringe.getObjectByName('detail-area-012')).toBeUndefined();
    const count = (m?: THREE.Mesh) => m?.geometry.attributes.position.count ?? 0;
    expect(count(rb)).toBeGreaterThan(count(rb0));
  });
});
