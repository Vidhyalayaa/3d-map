import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  AREA011_MAX_EDGE_MARKERS, AREA011_MAX_FENCE, AREA011_MAX_GRASS,
  AREA011_MAX_POLES, AREA011_MAX_SHRUBS, AREA011_MAX_STONES,
  AREA011_MAX_THRESHOLD_BARS, AREA011_MAX_TREES, airstripLayout,
} from '../src/scene/airstrip';
import { MAHENDRANAGAR_AIRPORT } from '../src/world/airport';

// AREA-011 — Airstrip west (Round 73). Runway evidenced
// (OSM way 27281293, ground, 30 m, CAAN 17/35 884x30) but
// west of the snapshot bbox; detail anchors only on a
// data runway centreline (wide dirt path), plain/generic
// markings, fence/gate/poles/plain signboard, merged into
// detail-residential-blocks. Nothing invented.
const bbox = { south: 10.74, west: 106.64, north: 10.77, east: 106.67 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}
function runwayRoad(over: Partial<Road> = {}): Road {
  return {
    id: 'r/runway', line: [ll(-440, 0), ll(440, 0)], cls: 'path', width: 30,
    lanes: 1, oneway: false, bridge: false, tunnel: false, layer: 0,
    surface: 'dirt', ...over,
  };
}

describe('AREA-011 airstrip layout', () => {
  it('details a qualifying dirt runway centreline, capped, outside the strip', () => {
    const lay = airstripLayout(city({ roads: [runwayRoad()] }), proj);
    expect(lay.runways).toHaveLength(1);
    expect(lay.runways[0].widthM).toBe(30);
    expect(lay.runways[0].lengthM).toBeGreaterThan(870);
    expect(lay.edgeMarkers.length).toBeGreaterThan(20);
    expect(lay.edgeMarkers.length).toBeLessThanOrEqual(AREA011_MAX_EDGE_MARKERS);
    for (const m of lay.edgeMarkers) expect(Math.abs(m.z)).toBeCloseTo(16.2, 0);
    expect(lay.thresholdBars).toHaveLength(AREA011_MAX_THRESHOLD_BARS);
    for (const b of lay.thresholdBars) expect(Math.abs(b.x)).toBeGreaterThan(420);
    expect(lay.fence.length).toBeGreaterThan(20);
    expect(lay.fence.length).toBeLessThanOrEqual(AREA011_MAX_FENCE);
    for (const f of lay.fence) expect(Math.abs(f.z)).toBeCloseTo(27, 0);
    expect(lay.gate).not.toBeNull();
    expect(Math.abs(lay.gate!.x)).toBeLessThan(20);
    expect(Math.abs(lay.gate!.z)).toBeCloseTo(27, 0);
    expect(lay.signboard).not.toBeNull();
    expect(lay.poles.length).toBeGreaterThan(0);
    expect(lay.poles.length).toBeLessThanOrEqual(AREA011_MAX_POLES);
    expect(lay.stones).toHaveLength(AREA011_MAX_STONES);
    expect(lay.shrubs).toHaveLength(AREA011_MAX_SHRUBS);
    expect(lay.grass).toHaveLength(AREA011_MAX_GRASS);
    expect(lay.trees.length).toBeGreaterThan(0);
    expect(lay.trees.length).toBeLessThanOrEqual(AREA011_MAX_TREES);
    for (const s of [...lay.stones, ...lay.shrubs, ...lay.grass, ...lay.trees]) {
      expect(Math.abs(s.z)).toBeGreaterThan(27); // never on the strip
    }
  });

  it('activates on the evidenced OSM runway endpoints', () => {
    const [a, b] = MAHENDRANAGAR_AIRPORT.runway.endpoints;
    const abbox = { south: 28.95, west: 80.135, north: 28.972, east: 80.158 };
    const aproj = new LocalProjection(abbox);
    const lay = airstripLayout({
      ...city({}), bbox: abbox,
      roads: [{
        id: 'osm/way/27281293',
        line: [[a.lon, a.lat], [b.lon, b.lat]],
        cls: 'path', width: MAHENDRANAGAR_AIRPORT.runway.width,
        lanes: 1, oneway: false, bridge: false, tunnel: false, layer: 0,
        surface: 'dirt',
      }],
    }, aproj);
    expect(lay.runways).toHaveLength(1);
    expect(lay.runways[0].lengthM).toBeGreaterThan(850);
    expect(lay.runways[0].lengthM).toBeLessThan(920); // CAAN 884 m class
    expect(lay.edgeMarkers.length).toBeGreaterThan(20);
    expect(lay.gate).not.toBeNull();
    expect(lay.signboard).not.toBeNull();
  });

  it('rejects tracks, paved/short/wide roads and non-paths', () => {
    const cases: Road[] = [
      runwayRoad({ width: 2 }), // snapshot/demo track shape
      runwayRoad({ surface: 'asphalt' }),
      runwayRoad({ surface: undefined }),
      runwayRoad({ line: [ll(-100, 0), ll(100, 0)] }), // too short
      runwayRoad({ cls: 'residential' }),
      runwayRoad({ tunnel: true }),
    ];
    for (const rd of cases) {
      const lay = airstripLayout(city({ roads: [rd] }), proj);
      expect(lay.runways).toHaveLength(0);
      expect(lay.edgeMarkers).toHaveLength(0);
      expect(lay.gate).toBeNull();
      expect(lay.signboard).toBeNull();
    }
  });

  it('is deterministic and carries no invented structures', () => {
    const c = city({ roads: [runwayRoad()] });
    expect(airstripLayout(c, proj)).toEqual(airstripLayout(c, proj));
    const lay = airstripLayout(c, proj) as unknown as Record<string, unknown>;
    for (const k of ['buildings', 'aircraft', 'handPumps', 'taxiways', 'windsock', 'terminal']) {
      expect(k in lay).toBe(false);
    }
    expect(airstripLayout(city({}), proj).runways).toHaveLength(0);
  });

  it('snapshot + demo carry no runway (west of bbox) — layout empty', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    expect(snap.bbox.west).toBeGreaterThan(80.1475412); // runway east end
    const slay = airstripLayout(snap, new LocalProjection(snap.bbox));
    expect(slay.runways).toHaveLength(0);
    expect(slay.fence).toHaveLength(0);
    const demo = generateDemoCity(bbox);
    expect(airstripLayout(demo, proj).runways).toHaveLength(0);
  });

  it('merges into detail-residential-blocks, no new mesh name', () => {
    const withStrip = buildCity(city({ roads: [runwayRoad()] })).group;
    const without = buildCity(city({ roads: [runwayRoad({ surface: 'asphalt' })] })).group;
    const rb = withStrip.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    const rb0 = without.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    expect(rb).toBeDefined();
    expect(withStrip.getObjectByName('detail-airstrip')).toBeUndefined();
    expect(withStrip.getObjectByName('detail-area-011')).toBeUndefined();
    const count = (m?: THREE.Mesh) => m?.geometry.attributes.position.count ?? 0;
    expect(count(rb)).toBeGreaterThan(count(rb0));
  });
});
