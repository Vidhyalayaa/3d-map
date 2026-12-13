import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { AreaFeature, CityData, LngLat, PointOfInterest, Road } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  AREA006_MAX_BENCHES, AREA006_MAX_GATES, AREA006_MAX_GOALS, AREA006_MAX_GRASS,
  AREA006_MAX_KERBS, AREA006_MAX_SHRUBS, AREA006_MAX_SIGNBOARDS, AREA006_MAX_STONES,
  AREA006_MAX_TREES, AREA006_MAX_WALLS, campusMaidanLayout, isScienceCampusAnchor,
} from '../src/scene/campusMaidan';

// AREA-006 — Campus / maidan edge (Round 75, final Stage 9).
// Science Campus data anchor only; FWU / Multiple Campus
// (Pradip on main, MAH-012) never anchor and their pitch is
// never grabbed. Goalposts only on a data sub:'pitch'
// maidan; walls/gates only at data barrier endpoints;
// merged into detail-residential-blocks. Nothing invented.
const bbox = { south: 10.74, west: 106.64, north: 10.77, east: 106.67 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}
const sciencePoi = (over: Partial<PointOfInterest> = {}): PointOfInterest =>
  ({ id: 'p/science', pos: ll(0, 0), name: 'Siddhanath Science Campus', kind: 'college', ...over });
function campusPath(over: Partial<Road> = {}): Road {
  return {
    id: 'r/path', line: [ll(-120, 30), ll(120, 30)], cls: 'path', width: 2,
    lanes: 1, oneway: false, bridge: false, tunnel: false, layer: 0, ...over,
  };
}
/** 120×80 m maidan south of the anchor (ring 40 m away). */
function maidan(over: Partial<AreaFeature> = {}): AreaFeature {
  return {
    id: 'a/maidan', kind: 'grass',
    polygon: [[ll(-60, 40), ll(60, 40), ll(60, 120), ll(-60, 120)]],
    ...over,
  };
}
const campus = (over: Partial<CityData> = {}) =>
  city({ pois: [sciencePoi()], roads: [campusPath()], areas: [maidan()], ...over });

describe('AREA-006 campus/maidan edge layout', () => {
  it('details the Science Campus anchor path + maidan edge, capped, no goals on plain grass', () => {
    const lay = campusMaidanLayout(campus(), proj);
    expect(lay.anchorName).toBe('Siddhanath Science Campus');
    expect(lay.pathSamples).toBeGreaterThan(8);
    expect(lay.pathRoads).toBe(1);
    expect(lay.maidan?.pitch).toBe(false);
    expect(lay.maidan!.areaM2).toBeGreaterThan(9000);
    expect(lay.kerbs.length).toBeGreaterThan(8);
    expect(lay.kerbs.length).toBeLessThanOrEqual(AREA006_MAX_KERBS);
    expect(lay.benches.length).toBeGreaterThan(0);
    expect(lay.benches.length).toBeLessThanOrEqual(AREA006_MAX_BENCHES);
    expect(lay.signboards.length).toBeGreaterThan(0);
    expect(lay.signboards.length).toBeLessThanOrEqual(AREA006_MAX_SIGNBOARDS);
    expect(lay.goals).toHaveLength(0); // plain grass: no goalposts invented
    expect(lay.walls).toHaveLength(0); // no data barrier: no wall/gate
    expect(lay.gates).toHaveLength(0);
    expect(lay.stones.length).toBeLessThanOrEqual(AREA006_MAX_STONES);
    expect(lay.shrubs.length).toBeLessThanOrEqual(AREA006_MAX_SHRUBS);
    expect(lay.grass.length).toBeLessThanOrEqual(AREA006_MAX_GRASS);
    expect(lay.trees.length).toBeLessThanOrEqual(AREA006_MAX_TREES);
  });

  it('goalposts only on a data pitch maidan, at its long-axis ends', () => {
    const lay = campusMaidanLayout(campus({ areas: [maidan({ sub: 'pitch' })] }), proj);
    expect(lay.maidan?.pitch).toBe(true);
    expect(lay.goals).toHaveLength(AREA006_MAX_GOALS);
    const xs = lay.goals.map((g) => g.x).sort((a, b) => a - b);
    expect(xs[0]).toBeLessThan(-40);
    expect(xs[1]).toBeGreaterThan(40);
    for (const g of lay.goals) expect(g.z).toBeCloseTo(80, 0);
  });

  it('never anchors on FWU / Multiple Campus / generic schools, never grabs far or farmland ground', () => {
    expect(isScienceCampusAnchor('Siddanath Science Campus', 'university')).toBe(true);
    expect(isScienceCampusAnchor('Far Western University (Central Campus)', 'university')).toBe(false);
    expect(isScienceCampusAnchor('Siddhanath Multiple Campus', 'college')).toBe(false);
    expect(isScienceCampusAnchor('Science Campus FWU', 'university')).toBe(false);
    expect(isScienceCampusAnchor('Sunrise School', 'school')).toBe(false);
    expect(isScienceCampusAnchor('Siddhanath Science Campus', 'fuel')).toBe(false);
    for (const poi of [
      sciencePoi({ name: 'FarWestern University(FWU)', kind: 'university' }),
      sciencePoi({ name: 'Siddhanath Multiple Campus' }),
      sciencePoi({ name: 'Global Academy', kind: 'school' }),
    ]) {
      const lay = campusMaidanLayout(campus({ pois: [poi], areas: [maidan({ sub: 'pitch' })] }), proj);
      expect(lay.anchorName).toBe('');
      expect(lay.kerbs).toHaveLength(0);
      expect(lay.goals).toHaveLength(0);
    }
    // FWU-distance pitch (~500 m away) is never grabbed.
    const far = maidan({ sub: 'pitch', polygon: [[ll(-560, 40), ll(-440, 40), ll(-440, 120), ll(-560, 120)]] });
    expect(campusMaidanLayout(campus({ areas: [far] }), proj).maidan).toBeNull();
    // Farmland / park / small grass never qualify as maidan.
    for (const area of [maidan({ kind: 'field' }), maidan({ kind: 'park' }),
      maidan({ polygon: [[ll(-20, 40), ll(20, 40), ll(20, 70), ll(-20, 70)]] })]) {
      expect(campusMaidanLayout(campus({ areas: [area] }), proj).maidan).toBeNull();
    }
    // Corridor/lane carriageways never qualify as campus paths.
    for (const rd of [campusPath({ cls: 'residential', name: 'Science Campus Road' }),
      campusPath({ cls: 'primary' }), campusPath({ bridge: true }), campusPath({ width: 12 })]) {
      expect(campusMaidanLayout(city({ pois: [sciencePoi()], roads: [rd] }), proj).pathSamples).toBe(0);
    }
    // Anchor alone (no path, no maidan): empty, nothing invented.
    expect(campusMaidanLayout(city({ pois: [sciencePoi()] }), proj).kerbs).toHaveLength(0);
  });

  it('walls/gates only at data barrier endpoints near the anchor', () => {
    const near = campus({ barriers: [{ id: 'b/1', kind: 'wall', line: [ll(-40, -20), ll(40, -20)] }] });
    const lay = campusMaidanLayout(near, proj);
    expect(lay.gates.length).toBe(2);
    expect(lay.gates.length).toBeLessThanOrEqual(AREA006_MAX_GATES);
    expect(lay.walls.length).toBe(2);
    expect(lay.walls.length).toBeLessThanOrEqual(AREA006_MAX_WALLS);
    const far = campus({ barriers: [{ id: 'b/2', kind: 'wall', line: [ll(-40, -400), ll(40, -400)] }] });
    expect(campusMaidanLayout(far, proj).gates).toHaveLength(0);
    expect(campusMaidanLayout(far, proj).walls).toHaveLength(0);
  });

  it('is deterministic and carries no invented structures', () => {
    expect(campusMaidanLayout(campus(), proj)).toEqual(campusMaidanLayout(campus(), proj));
    const lay = campusMaidanLayout(campus(), proj) as unknown as Record<string, unknown>;
    for (const k of ['buildings', 'institutions', 'handPumps', 'poles', 'names']) {
      expect(k in lay).toBe(false);
    }
    expect(campusMaidanLayout(city({}), proj).anchorName).toBe('');
  });

  it('snapshot + FWU south tile empty; SE tile Science Campus path edge measured; demo measured', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    expect(campusMaidanLayout(snap, new LocalProjection(snap.bbox)).anchorName).toBe('');
    const south = JSON.parse(readFileSync('public/snapshots/bhimdatta-tiles/s.json', 'utf8')) as CityData;
    const sLay = campusMaidanLayout(south, new LocalProjection(south.bbox));
    expect(sLay.anchorName).toBe(''); // FWU POIs + pitch: Pradip/MAH-012, never grabbed
    expect(sLay.goals).toHaveLength(0);
    const se = JSON.parse(readFileSync('public/snapshots/bhimdatta-tiles/se.json', 'utf8')) as CityData;
    const seLay = campusMaidanLayout(se, new LocalProjection(se.bbox));
    expect(seLay.anchorName).toBe('Siddanath Science Campus'); // data spelling kept
    expect(seLay.pathSamples).toBe(7);
    expect(seLay.pathRoads).toBe(1);
    expect(seLay.maidan).toBeNull(); // no qualifying grass near the anchor in-tile
    expect(seLay.kerbs).toHaveLength(7);
    expect(seLay.benches).toHaveLength(4);
    expect(seLay.signboards).toHaveLength(2);
    expect(seLay.goals).toHaveLength(0);
    expect(seLay.walls).toHaveLength(0);
    expect(seLay.stones).toHaveLength(14);
    expect(seLay.shrubs).toHaveLength(7);
    expect(seLay.grass).toHaveLength(7);
    expect(seLay.trees).toHaveLength(3);
    const demo = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
    const dLay = campusMaidanLayout(demo, new LocalProjection(demo.bbox));
    expect(dLay.anchorName).toBe('Demo Science Campus');
    expect(dLay.maidan?.pitch).toBe(false);
    expect(dLay.goals).toHaveLength(0);
    expect(dLay.kerbs).toHaveLength(12);
  });

  it('merges into detail-residential-blocks, no new mesh name', () => {
    const withEdge = buildCity(campus()).group;
    const without = buildCity(city({ roads: [campusPath()] })).group;
    const rb = withEdge.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    const rb0 = without.getObjectByName('detail-residential-blocks') as THREE.Mesh | undefined;
    expect(rb).toBeDefined();
    expect(withEdge.getObjectByName('detail-campus-maidan')).toBeUndefined();
    expect(withEdge.getObjectByName('detail-area-006')).toBeUndefined();
    const count = (m?: THREE.Mesh) => m?.geometry.attributes.position.count ?? 0;
    expect(count(rb)).toBeGreaterThan(count(rb0));
  });
});
