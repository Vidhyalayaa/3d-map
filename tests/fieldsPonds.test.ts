import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { parseOverpass } from '../src/data/osm';
import { areaFromLandUse } from '../src/data/overtureBase';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  AREA010_MAX_BUNDS, AREA010_MAX_GRASS, AREA010_MAX_POND_BANKS,
  AREA010_MAX_REEDS, AREA010_MAX_SHRUBS, AREA010_MAX_STONES,
  AREA010_MAX_TREES, fieldsPondsLayout,
} from '../src/scene/fieldsPonds';

// AREA-010 — Fields / rural south + fish ponds (Round 72).
// Landscape owns flat bund ribbons/water; MAH-013/014 own
// residential south + Gobralya paddy. This slice is raised
// bund/pond-bank crests, reeds, stones, shrubs/grass and
// corner trees on data polygons south, channel/track edge
// dressing only where data lines adjoin, merged into
// detail-residential-blocks. No crops/signs/hand pumps.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const rect = (x0: number, z0: number, x1: number, z1: number): LngLat[][] =>
  [[ll(x0, z0), ll(x1, z0), ll(x1, z1), ll(x0, z1)]];

function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}
function scene(): CityData {
  return city({
    areas: [
      { id: 'a/field-south', polygon: rect(-220, 80, -60, 200), kind: 'field' },
      { id: 'a/pond', polygon: rect(40, 90, 130, 160), kind: 'water', sub: 'aquaculture' },
      { id: 'a/field-north', polygon: rect(-220, -220, -60, -100), kind: 'field' },
      { id: 'a/orchard', polygon: rect(160, 90, 260, 190), kind: 'field', sub: 'orchard' },
      { id: 'a/lake', polygon: rect(-300, 230, 300, 330), kind: 'water' },
      { id: 'a/cover', polygon: rect(160, 210, 260, 300), kind: 'field', sub: 'cover-crop' },
    ],
    waterways: [
      { id: 'w/channel', line: [ll(-240, 70), ll(150, 70)], width: 3 },
      { id: 'w/far-stream', line: [ll(-240, -60), ll(150, -60)], width: 3 },
      { id: 'w/river', line: [ll(-240, 215), ll(150, 215)], width: 30 },
    ],
    roads: [{
      id: 'r/track', line: [ll(-230, 210), ll(140, 210)], cls: 'path', width: 2,
      lanes: 1, oneway: false, bridge: false, tunnel: false, layer: 0,
    }],
  });
}

describe('AREA-010 fields/ponds layout', () => {
  it('qualifies south farmland + pond only (north/orchard/cover/lake excluded)', () => {
    const lay = fieldsPondsLayout(scene(), proj);
    expect(lay.polygons.map((p) => p.id)).toEqual(['a/field-south', 'a/pond']);
    expect(lay.polygons[1]).toMatchObject({ kind: 'pond', aquaculture: true });
    expect(lay.bunds.length).toBeGreaterThan(0);
    expect(lay.pondBanks.length).toBeGreaterThan(0);
    expect(lay.bunds.length).toBeLessThanOrEqual(AREA010_MAX_BUNDS);
    expect(lay.pondBanks.length).toBeLessThanOrEqual(AREA010_MAX_POND_BANKS);
    for (const b of [...lay.bunds, ...lay.pondBanks]) expect(b.z).toBeGreaterThan(0);
  });

  it('dresses adjoining channel + track only, capped scatter', () => {
    const lay = fieldsPondsLayout(scene(), proj);
    expect(lay.channels).toBe(1); // far stream + wide river excluded
    expect(lay.tracks).toBe(1);
    expect(lay.reeds).toHaveLength(AREA010_MAX_REEDS);
    expect(lay.stones).toHaveLength(AREA010_MAX_STONES);
    expect(lay.shrubs).toHaveLength(AREA010_MAX_SHRUBS);
    expect(lay.grass).toHaveLength(AREA010_MAX_GRASS);
    expect(lay.trees.length).toBeGreaterThan(0);
    expect(lay.trees.length).toBeLessThanOrEqual(AREA010_MAX_TREES);
    for (const s of lay.stones) { expect(s.s).toBeGreaterThanOrEqual(0.2); expect(s.s).toBeLessThanOrEqual(0.7); }
  });

  it('field-only scene gets bunds but no reeds (no pond/channel invented)', () => {
    const lay = fieldsPondsLayout(city({
      areas: [{ id: 'a/f', polygon: rect(-100, 60, 60, 180), kind: 'field' }],
    }), proj);
    expect(lay.bunds.length).toBeGreaterThan(0);
    expect(lay.pondBanks).toHaveLength(0);
    expect(lay.reeds).toHaveLength(0);
    expect(lay.channels).toBe(0);
    expect(lay.tracks).toBe(0);
  });

  it('is deterministic and carries no invented structures', () => {
    expect(fieldsPondsLayout(scene(), proj)).toEqual(fieldsPondsLayout(scene(), proj));
    const lay = fieldsPondsLayout(scene(), proj) as unknown as Record<string, unknown>;
    for (const k of ['crops', 'signboards', 'handPumps', 'fences', 'gates', 'buildings', 'channels2']) {
      expect(k in lay).toBe(false);
    }
    expect(fieldsPondsLayout(city({}), proj).polygons).toHaveLength(0);
  });

  it('preserves aquaculture identity from OSM + Overture land use', () => {
    const sq = (lon: number, lat: number): { lat: number; lon: number }[] => [
      { lat, lon }, { lat, lon: lon + 0.001 }, { lat: lat + 0.001, lon: lon + 0.001 }, { lat: lat + 0.001, lon }, { lat, lon },
    ];
    const d = parseOverpass(bbox, {
      elements: [{ type: 'way', id: 17, tags: { landuse: 'aquaculture' }, geometry: sq(106.652, 10.752) }],
    });
    expect(d.areas[0]).toMatchObject({ kind: 'water', sub: 'aquaculture' });
    expect(areaFromLandUse('agriculture', 'aquaculture')).toEqual({ kind: 'water', sub: 'aquaculture' });
  });

  it('snapshot derives the SW field only; no pond/channel there', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    const lay = fieldsPondsLayout(snap, new LocalProjection(snap.bbox));
    expect(lay.polygons).toHaveLength(1);
    expect(lay.polygons[0].id).toBe('overture/lu/9ffae30b-5e85-31a2-b6b8-1da1e1b5b7b5');
    expect(lay.bunds).toHaveLength(80);
    expect(lay.pondBanks).toHaveLength(0);
    expect(lay.reeds).toHaveLength(0);
    expect(lay.channels).toBe(0);
    expect(lay.tracks).toBe(1);
    expect(lay.stones).toHaveLength(AREA010_MAX_STONES);
    expect(lay.trees).toHaveLength(AREA010_MAX_TREES);
  });

  it('merges into detail-residential-blocks in the demo, no new mesh name', () => {
    const demo = generateDemoCity(bbox);
    const lay = fieldsPondsLayout(demo, proj);
    expect(lay.polygons.map((p) => p.id)).toEqual(['demo/field']);
    expect(lay.bunds).toHaveLength(30);
    expect(lay.reeds).toHaveLength(0);
    const { group } = buildCity(demo);
    const rb = group.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    expect(rb).toBeDefined();
    expect(rb!.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(group.getObjectByName('detail-fields-ponds')).toBeUndefined();
    expect(group.getObjectByName('detail-area-010')).toBeUndefined();
  });
});
