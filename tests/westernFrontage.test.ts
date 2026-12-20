import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { rng } from '../src/data/rand';
import type { CityData, LngLat, RoadClass } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';
import { residentialBlockAnchors, residentialBlockZone } from '../src/scene/residentialBlocks';
import {
  GOBRALYA_HALF_WIDTH,
  MAX_WF_PLOTS,
  NORTH_STRIP_DEPTH,
  classifyWesternPoi,
  gobralyaDistance,
  inGobralyaFrontage,
  inGobralyaWedge,
  inNorthStrip,
  inWesternFrontage,
  isGobralyaRoad,
  stripDistance,
  westernFrontageAnchors,
  westernFrontageLayout,
  westernFrontageZone,
} from '../src/scene/westernFrontage';

// MAH-014 — Western Frontage (Option B narrow scope)
// (see docs/areas/MAH-014-GEOGRAPHIC-REFERENCE.md). Synthetic scene:
// Sadak ५ (west boundary) at x=0, Airport Road at z=-300
// (z+ = south), Eye Marg at z=100 — with the Gobralya-18
// diagonal (unnamed, OSM-style: (-400,-300) → (-250,-100)
// → (-100,100) [Simsar Villa bend] → (0,300) [Pusplal]),
// the ditch waterway converging at the bend, Janaki Tol
// lanes east of the ditch (MAH-013), and decoys that must
// never classify: an east-of-boundary diagonal, orthogonal
// west lanes, the bazaar lane सडक १, shops south of
// Airport Rd / east of the boundary / in the Janaki grid.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 5): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 1, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
}

function house(id: string, cx: number, cz: number, kind = 'house', w = 12, d = 10): CityData['buildings'][number] {
  const r: [number, number][] = [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
  return { id, polygon: [r.map(([x, z]) => ll(x, z))], height: 6, levels: 2, kind, roof: 'flat', color: '#c9b8a3', roofColor: '#8a8f96', minHeight: 0, heightSource: 'heuristic', footprintSource: 'demo' };
}

function city(over: Partial<CityData>): CityData {
  return {
    bbox,
    buildings: [],
    roads: [],
    rails: [],
    areas: [],
    waterways: [],
    trees: [],
    pois: [],
    source: 'test',
    ...over,
  };
}

/** The MAH-014 synthetic scene (see header). */
function scene(): CityData {
  return city({
    roads: [
      // Boundaries.
      road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
      road('r/airport', [[-600, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
      road('r/eye', [[-400, 100], [500, 100]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
      // Gobralya-18 diagonal, unnamed (OSM noname=yes) — 3 ways.
      road('r/g1', [[-400, -300], [-250, -100]], 'residential'),
      road('r/g2', [[-250, -100], [-100, 100]], 'residential'),
      road('r/g3', [[-100, 100], [0, 300]], 'residential'),
      // Janaki Tol lanes east of the ditch (MAH-013 west block).
      road('r/j-ns1', [[-50, -280], [-50, 380]], 'residential'),
      road('r/j-ns2', [[-120, -280], [-120, 380]], 'residential'),
      road('r/j-ew1', [[-300, 0], [0, 0]], 'residential'),
      // Decoys that must never classify as the diagonal.
      road('r/decoy-diag', [[100, -300], [300, 100]], 'residential'), // diagonal EAST of the boundary
      road('r/west-ns', [[-450, -280], [-450, 300]], 'residential'), // orthogonal west lane
      road('r/west-ew', [[-600, -100], [-350, -100]], 'residential'), // orthogonal west lane
      road('r/lane1', [[100, -300], [100, 100]], 'residential', 'सडक १'), // bazaar lane
      road('r/hwy', [[-600, -500], [600, -500]], 'primary', 'Mahendra Highway', 9), // MAH-009
    ],
    waterways: [
      // The ditch tree-line: from Airport Rd converging on the bend.
      { id: 'w/ditch', line: [ll(-280, -300), ll(-100, 100), ll(-60, 300)], width: 3 },
    ],
    areas: [
      // Cricket ground: large grass north of Airport Rd (200×80 m).
      { id: 'a/cricket', polygon: [[ll(-420, -420), ll(-220, -420), ll(-220, -340), ll(-420, -340)]], kind: 'grass' },
      // Small grass decoy north of Airport Rd (below the area gate).
      { id: 'a/small', polygon: [[ll(-100, -360), ll(-70, -360), ll(-70, -330), ll(-100, -330)]], kind: 'grass' },
      // Paddy west of the diagonal (90×100 m).
      { id: 'a/paddy', polygon: [[ll(-430, -100), ll(-340, -100), ll(-340, 0), ll(-430, 0)]], kind: 'field' },
      // Paddy decoy EAST of the diagonal (in the wedge).
      { id: 'a/paddy-east', polygon: [[ll(-190, -60), ll(-140, -60), ll(-140, -20), ll(-190, -20)]], kind: 'field' },
    ],
    pois: [
      poi('p/shop-n', -200, -315, 'Arun Nasta Pasal', 'cafe'), // Airport Rd north ribbon shop
      poi('p/shop-s', -200, -285, 'South Pasal', 'convenience'), // south of Airport, east of ditch — decoy
      poi('p/shop-e', 200, -315, 'East Pasal', 'convenience'), // east of boundary — decoy
      poi('p/shop-janaki', -80, -50, 'Janaki Kirana', 'convenience'), // Janaki grid — decoy
      poi('p/school-n', -250, -360, 'United Public Secondary School', 'school'), // north strip institution
      poi('p/ace', -280, -180, 'Ace Public School', 'school'), // Gobralya frontage institution
      poi('p/simsar', -124, 60, 'Simsar Villa', 'hotel'), // hotel near the bend
      poi('p/tower', -380, -150, 'Ncell Tower', 'tower'), // tower west of the diagonal
      poi('p/temple', -300, -340, 'Hanuman Mandir', 'place_of_worship'), // north strip temple
    ],
    buildings: [
      // Detached wedge houses (between diagonal and ditch, clear of lanes).
      house('b/w0', -290, -220), house('b/w1', -240, -130), house('b/w2', -255, -190),
      // Janaki grid house (east of the ditch) — never an MAH-014 plot.
      house('b/j0', -80, -160),
      // North-strip house — never a Gobralya plot.
      house('b/n0', -200, -380),
      // West-of-diagonal house — never a Gobralya plot.
      house('b/x0', -450, -200),
      // Industrial shed in the north strip (warehouse apron).
      house('b/ind0', -350, -390, 'industrial', 40, 20),
    ],
  });
}

describe('MAH-014 classification', () => {
  it('classifies POIs into western-frontage classes', () => {
    expect(classifyWesternPoi('Simsar Villa', 'hotel')).toBe('simsar-villa');
    expect(classifyWesternPoi('Ace Public School', 'school')).toBe('ace-school');
    expect(classifyWesternPoi('Demo Ace Public', 'education')).toBe('ace-school');
    expect(classifyWesternPoi('Ace Hardware', 'shop')).toBe('shop'); // no school signal → shop kind
    expect(classifyWesternPoi('Ncell Tower', 'tower')).toBe('tower');
    expect(classifyWesternPoi('GSM Mast', 'mast')).toBe('tower');
    expect(classifyWesternPoi('Hanuman Mandir', 'place_of_worship')).toBe('temple');
    expect(classifyWesternPoi('United Public Secondary School', 'school')).toBe('school');
    expect(classifyWesternPoi('Baijnath Engineering College', 'college')).toBe('college');
    expect(classifyWesternPoi('Arun Nasta Pasal', 'cafe')).toBe('shop');
    expect(classifyWesternPoi('Kalpana Pharmacy', 'pharmacy')).toBeNull(); // no shop signal — never invented
    expect(classifyWesternPoi('District Police Office', 'police')).toBeNull();
  });

  it('recognises the Gobralya-18 name only', () => {
    expect(isGobralyaRoad('Gobralya-18')).toBe(true);
    expect(isGobralyaRoad('Demo Gobralya Road')).toBe(true);
    expect(isGobralyaRoad('गोबराल्या सडक')).toBe(true);
    expect(isGobralyaRoad('सडक ५')).toBe(false);
    expect(isGobralyaRoad(undefined)).toBe(false);
  });
});

describe('MAH-014 anchors', () => {
  it('derives the diagonal by geometry and keeps decoys out', () => {
    const data = scene();
    const anchors = westernFrontageAnchors(data, proj);
    expect(anchors.airport.length).toBeGreaterThan(0);
    expect(anchors.westBoundary.length).toBeGreaterThan(0);
    // Unnamed OSM diagonal found by geometry (3 ways), not by name.
    expect(anchors.gobralyaSource).toBe('geometry');
    expect(anchors.gobralya).toHaveLength(3);
    expect(anchors.ditch).toHaveLength(1);
    // Anchors: the strip and Gobralya sets stay separate; decoys absent.
    const names = anchors.anchors.map((a) => `${a.name}:${a.zone}`).sort();
    expect(names).toEqual([
      'Ace Public School:gobralya',
      'Arun Nasta Pasal:strip',
      'Hanuman Mandir:strip',
      'Ncell Tower:gobralya',
      'Simsar Villa:gobralya',
      'United Public Secondary School:strip',
    ]);
  });

  it('prefers the name when the data carries it', () => {
    const data = scene();
    data.roads = data.roads.map((r) => (r.id.startsWith('r/g') ? { ...r, name: 'Gobralya-18' } : r));
    const anchors = westernFrontageAnchors(data, proj);
    expect(anchors.gobralyaSource).toBe('name');
    expect(anchors.gobralya).toHaveLength(3);
  });

  it('has no anchors without named Airport Rd + west boundary', () => {
    const data = city({ roads: [road('r/x', [[0, 0], [100, 0]], 'residential')] });
    const anchors = westernFrontageAnchors(data, proj);
    expect(anchors.airport).toHaveLength(0);
    expect(westernFrontageZone(data, proj, anchors)).toBeNull();
  });
});

describe('MAH-014 zone', () => {
  it('derives both sub-zones, kept separate, with the derived bend', () => {
    const data = scene();
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    expect(zone.strip).not.toBeNull();
    expect(zone.gobralya).not.toBeNull();
    // Strip: 600 m of Airport Rd west of Sadak ५.
    expect(zone.strip!.lengthM).toBeGreaterThan(550);
    expect(zone.strip!.lengthM).toBeLessThan(650);
    expect(zone.strip!.depth).toBe(NORTH_STRIP_DEPTH);
    // Gobralya: north segment only (g1+g2 ≈ 500 m), bend at (-100, 100).
    expect(zone.gobralya!.lengthM).toBeGreaterThan(450);
    expect(zone.gobralya!.lengthM).toBeLessThan(550);
    expect(zone.gobralya!.halfWidth).toBe(GOBRALYA_HALF_WIDTH);
    expect(zone.gobralya!.bend).not.toBeNull();
    expect(Math.hypot(zone.gobralya!.bend![0] + 100, zone.gobralya!.bend![1] - 100)).toBeLessThan(5);
    // Junctions: Airport × Gobralya + Airport × Sadak ५ in the strip.
    expect(zone.strip!.junctions.length).toBeGreaterThanOrEqual(2);
    expect(zone.gobralya!.junctions.length).toBeGreaterThanOrEqual(1);
    // Cricket candidate: the 16,000 m² grass, not the small decoy.
    expect(zone.cricket).not.toBeNull();
    expect(zone.cricket!.areaM2).toBeGreaterThan(15000);
    // Warehouse anchor: the industrial shed in the strip.
    expect(zone.warehouses).toHaveLength(1);
    expect(zone.warehouses[0].zone).toBe('strip');
    // Paddy: the west field only (east decoy excluded).
    expect(zone.paddy).toHaveLength(1);
  });

  it('keeps the Janaki Tol grid and the carriageway out of both sub-zones', () => {
    const data = scene();
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    // Strip point (north of Airport Rd, west of boundary).
    expect(inNorthStrip(-200, -350, zone)).toBe(true);
    expect(inGobralyaFrontage(-200, -350, zone)).toBe(false);
    // Wedge point (between diagonal and ditch, >40 m from
    // the diagonal — MAH-013 claims the diagonal itself as
    // a west lane, so its 40 m band is MAH-013's).
    expect(inGobralyaFrontage(-260, -220, zone)).toBe(true);
    expect(inNorthStrip(-260, -220, zone)).toBe(false);
    // Inside MAH-013's 40 m lane band along the diagonal —
    // yielded, never double-classified.
    expect(inGobralyaFrontage(-290, -220, zone)).toBe(false);
    // Janaki grid point (east of the ditch) — MAH-013, never MAH-014.
    expect(inWesternFrontage(-80, -160, zone)).toBe(false);
    // On the Airport Rd carriageway (MAH-010) — never MAH-014.
    expect(inWesternFrontage(-200, -300, zone)).toBe(false);
    // East of the west boundary, north of Airport Rd — not the strip.
    expect(inNorthStrip(200, -350, zone)).toBe(false);
    // South of the bend, east of the diagonal extension — MAH-013 side.
    expect(inGobralyaFrontage(-60, 200, zone)).toBe(false);
    expect(inGobralyaWedge(-60, 200, zone)).toBe(false);
    // West of the diagonal (paddy side) — not the frontage.
    expect(inGobralyaFrontage(-450, -200, zone)).toBe(false);
    // Distances honour the sub-zone spines.
    expect(stripDistance(-200, -350, zone)).toBeCloseTo(50, 0);
    expect(gobralyaDistance(-260, -220, zone)).toBeLessThan(GOBRALYA_HALF_WIDTH);
  });

  it('treats only detached wedge houses as plots, complementing groundDetails', () => {
    const data = scene();
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    const plots = zone.gobralya!.plots;
    expect(plots.length).toBeGreaterThan(0);
    expect(plots.length).toBeLessThanOrEqual(MAX_WF_PLOTS);
    // Every plot house passes the groundDetails hash gate (no double-walling)
    // and sits in the wedge (never Janaki / north strip / west fields).
    for (const p of plots) {
      expect(rng(p.seed ^ 0x77c3d9)()).toBeGreaterThan(0.35);
      expect(inGobralyaFrontage(p.cx, p.cz, zone)).toBe(true);
    }
    const centres = plots.map((p) => `${Math.round(p.cx)},${Math.round(p.cz)}`);
    expect(centres).not.toContain('-80,-160'); // Janaki house
    expect(centres).not.toContain('-200,-380'); // north-strip house
    expect(centres).not.toContain('-450,-200'); // west-of-diagonal house
    // MAH-013's own zone still derives over the same scene (yield, not replace).
    const rb = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
    expect(rb?.west).not.toBeNull();
  });

  it('derives the strip alone when the diagonal is absent', () => {
    const data = scene();
    data.roads = data.roads.filter((r) => !r.id.startsWith('r/g'));
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    expect(zone.strip).not.toBeNull();
    expect(zone.gobralya).toBeNull();
    expect(inGobralyaFrontage(-290, -220, zone)).toBe(false);
  });

  it('derives the bend from heading change without ditch data and guards past it', () => {
    const data = scene();
    data.waterways = []; // no ditch in the data
    // Sharper bend: g3 turns east toward Pusplal.
    data.roads = data.roads.map((r) => (r.id === 'r/g3' ? road('r/g3', [[-100, 100], [0, 150]], 'residential') : r));
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    expect(zone.gobralya).not.toBeNull();
    expect(zone.gobralya!.bend).not.toBeNull();
    expect(Math.hypot(zone.gobralya!.bend![0] + 100, zone.gobralya!.bend![1] - 100)).toBeLessThan(5);
    // North of the bend, in the wedge: qualifies.
    expect(inGobralyaWedge(-90, 80, zone)).toBe(true);
    // Past the bend along the diagonal (south segment):
    // side tests pass but the arclength guard excludes it —
    // south of Simsar Villa the east frontage is MAH-013.
    expect(inGobralyaWedge(-30, 145, zone)).toBe(false);
  });
});

describe('MAH-014 layout', () => {
  it('places every verified element at its data anchor', () => {
    const data = scene();
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    const lay = westernFrontageLayout(zone);
    expect(lay.shopFrontages).toHaveLength(1); // Arun Nasta Pasal (strip only)
    expect(lay.institutionFrontages).toHaveLength(2); // United Public + Ace
    expect(lay.simsarVilla).not.toBeNull();
    expect(lay.cricketGround).not.toBeNull();
    expect(lay.cricketGround!.w).toBeLessThanOrEqual(130);
    expect(lay.cricketGround!.d).toBeLessThanOrEqual(100);
    expect(lay.warehouseAprons).toHaveLength(1);
    expect(lay.tower).not.toBeNull();
    expect(lay.paddyPatches).toHaveLength(1);
    expect(lay.plotWalls.length).toBeGreaterThan(0);
    expect(lay.plotGates.length).toBe(zone.gobralya!.plots.length);
    expect(lay.idlerSpots).toHaveLength(3);
  });

  it('places nothing without data (data-gated elements stay absent)', () => {
    const data = scene();
    data.pois = [];
    data.areas = [];
    data.buildings = [];
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    const lay = westernFrontageLayout(zone);
    expect(lay.shopFrontages).toHaveLength(0);
    expect(lay.institutionFrontages).toHaveLength(0);
    expect(lay.simsarVilla).toBeNull();
    expect(lay.cricketGround).toBeNull();
    expect(lay.warehouseAprons).toHaveLength(0);
    expect(lay.tower).toBeNull();
    expect(lay.paddyPatches).toHaveLength(0);
    expect(lay.plotWalls).toHaveLength(0);
    expect(lay.idlerSpots.length).toBeGreaterThan(0); // zone-centre fallbacks only
  });
});

describe('MAH-014 demo', () => {
  it('builds the frontage in the demo city (MAH-001…013 intact)', () => {
    const demo = generateDemoCity(bbox);
    const { group } = buildCity(demo);
    expect(group.getObjectByName('detail-western-frontage')).toBeDefined();
    // Earlier rounds' meshes untouched.
    expect(group.getObjectByName('detail-residential-blocks')).toBeDefined();
    expect(group.getObjectByName('detail-university-road')).toBeDefined();
    expect(group.getObjectByName('detail-hospital-road')).toBeDefined();
    expect(group.getObjectByName('detail-madann-chowk')).toBeDefined();
    expect(group.getObjectByName('detail-mahendra-highway')).toBeDefined();
    expect(group.getObjectByName('detail-airport-road')).toBeDefined();
    expect(group.getObjectByName('detail-eye-hospital')).toBeDefined();
    const gates = group.getObjectByName('detail-hospital-gates') as THREE.InstancedMesh | undefined;
    expect(gates!.count).toBe(1); // AREA-004 torana never duplicated
    // MAH-013 demo corner shops unchanged (the north-strip
    // demo shop can never be one).
    const rb = residentialBlockZone(demo, proj, residentialBlockAnchors(demo, proj))!;
    expect(rb.shops.map((s) => s.name).sort()).toEqual(['Demo Corner Store', 'Demo Kirana Store']);
    // MAH-014 demo derivation: named diagonal, both sub-zones,
    // the four demo/west anchors with the right classes.
    const anchors = westernFrontageAnchors(demo, proj);
    expect(anchors.gobralyaSource).toBe('name');
    const west = anchors.anchors.filter((a) => a.name.startsWith('Demo ') && ['Demo Ace Public', 'Demo Simsar Villa', 'Demo Ncell Tower', 'Demo Highway Store'].includes(a.name));
    expect(west.map((a) => `${a.name}:${a.cls}:${a.zone}`).sort()).toEqual([
      'Demo Ace Public:ace-school:gobralya',
      'Demo Highway Store:shop:strip',
      'Demo Ncell Tower:tower:gobralya',
      'Demo Simsar Villa:simsar-villa:gobralya',
    ]);
    const zone = westernFrontageZone(demo, proj, anchors)!;
    // At the small test bbox the demo Airport Rd's western
    // share is ~175 m — below the 200 m strip gate — so
    // only the Gobralya frontage derives here (the strip
    // derives at snapshot scale, asserted below).
    expect(zone.strip).toBeNull();
    expect(zone.gobralya).not.toBeNull();
    const lay = westernFrontageLayout(zone);
    expect(lay.simsarVilla).not.toBeNull();
    expect(lay.tower).not.toBeNull();
    expect(lay.idlerSpots).toHaveLength(3);
  });

  it('derives the north strip + cricket at snapshot scale', () => {
    // The bundled snapshot's bbox (the inventory scale):
    // the demo Airport Rd's western share is ~250 m, so
    // the strip derives and the demo/west/cricket grass
    // carries the oval.
    const demo = generateDemoCity({ south: 28.9604, west: 80.1739, north: 28.9676, east: 80.1821 });
    const zone = westernFrontageZone(demo, proj, westernFrontageAnchors(demo, proj))!;
    expect(zone.strip).not.toBeNull();
    expect(zone.gobralya).not.toBeNull();
    expect(zone.cricket).not.toBeNull();
    const lay = westernFrontageLayout(zone);
    expect(lay.shopFrontages.length).toBeGreaterThanOrEqual(1);
    expect(lay.cricketGround).not.toBeNull();
    expect(lay.idlerSpots).toHaveLength(3);
  });
});

function walkerTotal(t: Traffic): number {
  return t.walkers.reduce((s, m) => s + (m ? m.count : 0), 0);
}

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const mesh = o as THREE.InstancedMesh;
    if (mesh.isInstancedMesh) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });
}

describe('MAH-014 people & vehicles', () => {
  it('boosts walkers on the Gobralya frontage only', () => {
    const mkPath = (id: string, pts: [number, number][]): RoadPath => {
      const dist = [0];
      for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return {
        road: { id, cls: 'residential', width: 5, lanes: 1, oneway: false, bridge: false, tunnel: false },
        pts,
        heights: pts.map(() => 0),
        dist,
        length: dist[dist.length - 1],
      } as RoadPath;
    };
    // One path in the wedge east of the diagonal (middle
    // vertex in the frontage band, >40 m from the diagonal
    // lane — Traffic samples the middle vertex), one far
    // away east of the boundary.
    const paths = () => [mkPath('p/wedge', [[-320, -280], [-260, -220], [-200, -160]]), mkPath('p/far', [[300, -200], [300, -100], [300, 0]])];
    const data = scene();
    const zone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj))!;
    const plain = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    const withZone = new Traffic(paths(), [], [], 2400, 700, 'right', null, null, null, null, null, null, null, null, null, null, null, null, null, zone);
    const walkersInX = (t: Traffic, lo: number, hi: number): number => {
      t.update(0);
      const m4 = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      let n = 0;
      for (const mesh of t.walkers) {
        if (!mesh) continue;
        for (let k = 0; k < mesh.count; k++) {
          mesh.getMatrixAt(k, m4);
          pos.setFromMatrixPosition(m4);
          if (pos.x >= lo && pos.x <= hi) n++;
        }
      }
      return n;
    };
    expect(walkerTotal(withZone)).toBeGreaterThan(0);
    expect(walkersInX(withZone, -400, 0)).toBeGreaterThan(walkersInX(plain, -400, 0));
    dispose(plain);
    dispose(withZone);
  });
});
