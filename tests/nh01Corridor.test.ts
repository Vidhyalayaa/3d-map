import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { highwayAnchors, highwayZone } from '../src/scene/highwayFrontage';
import {
  AREA007_MAX_GRASS, AREA007_MAX_KERBS, AREA007_MAX_MARKERS,
  AREA007_MAX_SHRUBS, AREA007_MAX_STONES, AREA007_MAX_TREES,
  nh01CorridorLayout,
} from '../src/scene/nh01Corridor';

// AREA-007 — NH01 corridor verge micro-detail (Round 71).
// MAH-009/015 + generic systems own shelter/sign/apron/
// bridge/milestones/fuel/EV; this slice is only junction-
// approach plain route markers + B/W kerbs, verge stones,
// shoulder shrubs/grass and corner trees, skip-guarded out
// of the MAH-015 disc, merged into detail-mahendra-highway.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 8): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 2, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}
function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}
function scene(): CityData {
  return city({
    roads: [
      road('r/hw', [[-800, 0], [-200, 0], [800, 0]], 'primary', 'Mahendra Rajmarg'),
      road('r/campus', [[-200, -150], [-200, 0], [-200, 150]], 'residential', 'Campus Road'),
      road('r/cityhall', [[-50, -150], [-50, 150]], 'residential', 'City Hall Road'),
      road('r/hospital', [[100, -150], [100, 150]], 'residential', 'Hospital Link'),
      road('r/baramdev', [[300, -150], [300, 150]], 'residential', 'Baramdev Road'),
    ],
  });
}
const zoneOf = (d: CityData) => highwayZone(d, proj, highwayAnchors(d, proj));

describe('AREA-007 NH01 corridor layout', () => {
  it('derives markers/kerbs at every junction, capped, on the shoulders', () => {
    const zone = zoneOf(scene())!;
    expect(zone.junctions.length).toBe(4);
    const lay = nh01CorridorLayout(zone);
    expect(lay.markers).toHaveLength(8); // 2 per junction
    expect(lay.kerbs).toHaveLength(16); // 4 per junction
    expect(lay.markers.length).toBeLessThanOrEqual(AREA007_MAX_MARKERS);
    expect(lay.kerbs.length).toBeLessThanOrEqual(AREA007_MAX_KERBS);
    for (const m of [...lay.markers, ...lay.kerbs]) {
      expect(Math.abs(m.z)).toBeGreaterThan(4); // off the 8 m carriageway
      expect(Math.abs(m.z)).toBeLessThan(8); // on the shoulder, not frontage
    }
    expect(lay.trees.length).toBeGreaterThan(0);
    expect(lay.trees.length).toBeLessThanOrEqual(AREA007_MAX_TREES);
    for (const t of lay.trees) expect(t.z).toBeLessThan(0); // north shoulder
  });

  it('scatters verge stones/shrubs/grass between junctions, capped + clear of corners', () => {
    const zone = zoneOf(scene())!;
    const lay = nh01CorridorLayout(zone);
    expect(lay.stones).toHaveLength(AREA007_MAX_STONES);
    expect(lay.shrubs).toHaveLength(AREA007_MAX_SHRUBS);
    expect(lay.grass).toHaveLength(AREA007_MAX_GRASS);
    for (const p of [...lay.stones, ...lay.shrubs, ...lay.grass]) {
      expect(Math.abs(p.z)).toBeGreaterThan(4);
      expect(Math.abs(p.z)).toBeLessThan(9);
      for (const j of zone.junctions) {
        expect(Math.hypot(p.x - j.at[0], p.z - j.at[1])).toBeGreaterThan(10);
      }
    }
    for (const s of lay.stones) { expect(s.s).toBeGreaterThanOrEqual(0.2); expect(s.s).toBeLessThanOrEqual(0.7); }
  });

  it('skip-guards everything out of the MAH-015 exclusion disc', () => {
    const zone = zoneOf(scene())!;
    const disc = { x: -200, z: 0, r: 130 }; // Campus junction inside
    const lay = nh01CorridorLayout(zone, disc);
    const all = [...lay.markers, ...lay.kerbs, ...lay.stones, ...lay.shrubs, ...lay.grass, ...lay.trees];
    expect(all.length).toBeGreaterThan(0);
    for (const p of all) expect(Math.hypot(p.x - disc.x, p.z - disc.z)).toBeGreaterThan(disc.r);
    expect(lay.markers.length).toBeLessThan(8);
  });

  it('is deterministic and carries no invented structures', () => {
    const zone = zoneOf(scene())!;
    expect(nh01CorridorLayout(zone)).toEqual(nh01CorridorLayout(zone));
    const lay = nh01CorridorLayout(zone) as unknown as Record<string, unknown>;
    for (const k of ['bridges', 'culverts', 'gates', 'walls', 'handPumps', 'buses', 'fuel', 'ev']) {
      expect(k in lay).toBe(false);
    }
  });

  it('snapshot derives no zone (bbox south of NH01) — nothing built there', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    const sp = new LocalProjection(snap.bbox);
    expect(highwayZone(snap, sp, highwayAnchors(snap, sp))).toBeNull();
  });

  it('merges into detail-mahendra-highway in the demo, no new mesh name', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const hw = group.getObjectByName('detail-mahendra-highway') as THREE.Mesh | undefined;
    expect(hw).toBeDefined();
    expect(hw!.geometry.attributes.position.count).toBeGreaterThan(0);
    expect(group.getObjectByName('detail-nh01-corridor')).toBeUndefined();
    expect(group.getObjectByName('detail-area-007')).toBeUndefined();
  });
});
