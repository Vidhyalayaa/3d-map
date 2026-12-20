import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  residentialBlockAnchors,
  residentialBlockLayout,
  residentialBlockZone,
} from '../src/scene/residentialBlocks';
import {
  AREA009_POT_COUNT,
  AREA009_STONE_COUNT,
  residentialSouthTestAnchor,
  residentialSouthTestResident,
} from '../src/scene/residentialSouthTest';
import { sunState } from '../src/scene/sun';
import type { CityData, LngLat, RoadClass } from '../src/data/types';

// AREA-009 — Residential South, Stage 3 AAA test area
// (see docs/areas/AREA-009-GEOGRAPHIC-REFERENCE.md). MAH-013 already
// covers the residential south at area scale; this round
// adds ONLY the close-up courtyard on ONE south-block
// plot: courtyard stones, clay pots, a bucket at the
// hand-pump side, gate hinges, one individual mango
// tree. The resident and parked bike are the existing
// MAH-013 systems, asserted near the plot — no new
// person or vehicle is added here.
//
// Fixture: the MAH-013 synthetic scene (same boundaries
// and south-block lanes/houses as residentialBlocks.test.ts)
// — Sadak ५ (west boundary) at x=0, Airport Road at
// z=-300, Hospital Road at z=0, Eye Marg at z=100
// (south block's north boundary), Shalghadi Road at
// x=500 (east boundary), unnamed south E–W lanes at
// z=200/300 with detached houses.
const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

function road(id: string, pts: [number, number][], cls: RoadClass, name?: string, width = 5): CityData['roads'][number] {
  return { id, line: pts.map(([x, z]) => ll(x, z)), cls, width, lanes: 1, name, oneway: false, bridge: false, tunnel: false, layer: 0 };
}

function house(id: string, cx: number, cz: number, roof: 'flat' | 'gabled' = 'flat', kind = 'house'): CityData['buildings'][number] {
  const r: [number, number][] = [[cx - 6, cz - 5], [cx + 6, cz - 5], [cx + 6, cz + 5], [cx - 6, cz + 5]];
  return { id, polygon: [r.map(([x, z]) => ll(x, z))], height: 9, levels: 3, kind, roof, color: '#c9b8a3', roofColor: '#8a8f96', minHeight: 0, heightSource: 'heuristic', footprintSource: 'demo' };
}

function city(over: Partial<CityData>): CityData {
  return { bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [], source: 'test', ...over };
}

function poi(id: string, x: number, z: number, name: string, kind: string): CityData['pois'][number] {
  return { id, pos: ll(x, z), name, kind };
}

// The full MAH-013 synthetic scene (residentialBlocks.test.ts):
// south-block plots only derive for houses within 40 m of a
// lane — the west houses at exactly 40 m from w-ns2 are the
// ones that qualify there, so the scene is copied whole
// rather than trimmed.
function scene(): CityData {
  return city({
    roads: [
      road('r/sadak5', [[0, -400], [0, 400]], 'residential', 'सडक ५', 6.6),
      road('r/airport', [[-400, -300], [600, -300]], 'residential', 'एअरपोर्ट सडक', 6.6),
      road('r/eye', [[-100, 100], [500, 100]], 'residential', 'आँखा अस्पताल मार्ग', 6.6),
      road('r/shalghadi', [[500, -100], [500, 400]], 'residential', 'Shalghadi Road', 6.6),
      road('r/hosp', [[0, 0], [500, 0]], 'residential', 'अस्पताल रोड', 6.6),
      road('r/w-ns1', [[-100, -280], [-100, 380]], 'residential'),
      road('r/w-ns2', [[-200, -280], [-200, 380]], 'residential'),
      road('r/w-janaki', [[-150, -280], [-150, 380]], 'residential', 'Janaki toll hospital road'),
      road('r/w-ew1', [[-300, -100], [0, -100]], 'residential'),
      road('r/w-ew2', [[-300, 200], [0, 200]], 'residential'),
      road('r/s-ew1', [[0, 200], [400, 200]], 'residential'),
      road('r/s-ew2', [[0, 300], [400, 300]], 'residential'),
      road('r/s-ns1', [[200, 100], [200, 400]], 'residential'),
      road('r/trans', [[0, 50], [400, 50]], 'residential'),
      road('r/north', [[-300, -400], [0, -400]], 'residential'),
      road('r/northbelt', [[0, -400], [400, -400]], 'residential'),
      road('r/east', [[600, 100], [600, 400]], 'residential'),
      road('r/lane1', [[100, -300], [100, 100]], 'residential', 'सडक १'),
      road('r/science', [[300, 100], [300, 400]], 'residential', 'Science Campus Road'),
      road('r/hwy', [[-400, -500], [600, -500]], 'primary', 'Mahendra Highway', 9),
    ],
    areas: [
      {
        id: 'a/vacant',
        polygon: [[ll(-250, 150), ll(-180, 150), ll(-180, 220), ll(-250, 220)]],
        kind: 'grass',
      },
    ],
    pois: [
      poi('p/shop-w', -15, -50, 'Mahika Kirana', 'convenience'),
      poi('p/shop-s', 315, 250, 'Lekhakh Kirana', 'convenience'),
      poi('p/shop-deep', 200, 250, 'Lane Kirana', 'convenience'),
      poi('p/shop-trans', 15, 50, 'Strip Kirana', 'convenience'),
      poi('p/cafe', -15, -80, 'Tea Shop', 'cafe'),
    ],
    buildings: [
      house('b/w0', -160, -160), house('b/w1', -240, -160), house('b/w2', -160, -40),
      house('b/w3', -240, -40), house('b/w4', -160, 140), house('b/w5', -240, 140),
      house('b/w6', -160, 300, 'gabled'), house('b/w7', -240, 300),
      // South houses sit 30 m from the E–W lanes (inside the
      // 40 m plot band — the original MAH-013 fixture's south
      // houses at z=250/350 are 50 m out, so no south plot
      // derives there; this fixture moves them into the band).
      house('b/s0', 140, 230), house('b/s1', 260, 230), house('b/s2', 140, 270),
      house('b/s3', 260, 270, 'gabled'), house('b/s4', 60, 230), house('b/s5', 60, 270),
      house('b/a0', 340, 230), house('b/a1', 354, 230),
      house('b/t0', 150, 50),
      house('b/frame', -120, 180, 'flat', 'construction'),
    ],
  });
}

function zone() {
  const data = scene();
  return residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
}

describe('AREA-009 residential south — Stage 3 test area', () => {
  it('anchor derives from the data south block, never hardcoded', () => {
    const z = zone();
    expect(z).not.toBeNull();
    expect(z!.south).not.toBeNull();
    const anchor = residentialSouthTestAnchor(z!);
    expect(anchor).not.toBeNull();
    // Representative plot: nearest the south-block centre.
    const centre = z!.south!.centre;
    const d = Math.hypot(anchor!.plot.cx - centre[0], anchor!.plot.cz - centre[1]);
    for (const p of z!.south!.plots) {
      expect(Math.hypot(p.cx - centre[0], p.cz - centre[1])).toBeGreaterThanOrEqual(d - 1e-9);
    }
    // Gate sits on the plot frame, courtyard between house and gate.
    const { u0, u1, v0, v1, ux, uz, nx, nz, plot, gate, courtyard } = anchor!;
    const gdu = (gate.x - plot.cx) * ux + (gate.z - plot.cz) * uz;
    const gdv = (gate.x - plot.cx) * nx + (gate.z - plot.cz) * nz;
    expect(Math.min(Math.abs(gdu - u0), Math.abs(gdu - u1), Math.abs(gdv - v0), Math.abs(gdv - v1))).toBeLessThan(0.01);
    const cdu = (courtyard[0] - plot.cx) * ux + (courtyard[1] - plot.cz) * uz;
    const cdv = (courtyard[0] - plot.cx) * nx + (courtyard[1] - plot.cz) * nz;
    expect(cdu).toBeGreaterThanOrEqual(u0 - 0.01);
    expect(cdu).toBeLessThanOrEqual(u1 + 0.01);
    expect(cdv).toBeGreaterThanOrEqual(v0 - 0.01);
    expect(cdv).toBeLessThanOrEqual(v1 + 0.01);
  });

  it('no south block, no test plot — nothing invented', () => {
    const data = scene();
    const empty = { ...data, roads: [], buildings: [] };
    const z = residentialBlockZone(empty, proj, residentialBlockAnchors(empty, proj));
    expect(z === null || residentialSouthTestAnchor(z) === null).toBe(true);
  });

  it('courtyard stones: 24, inside the frame, clear of house and gate path', () => {
    const anchor = residentialSouthTestAnchor(zone()!)!;
    expect(anchor.stones).toHaveLength(AREA009_STONE_COUNT);
    const { plot, ux, uz, nx, nz, u0, u1, v0, v1 } = anchor;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, z] of plot.ring) {
      const du = (x - plot.cx) * ux + (z - plot.cz) * uz;
      const dv = (x - plot.cx) * nx + (z - plot.cz) * nz;
      minU = Math.min(minU, du); maxU = Math.max(maxU, du);
      minV = Math.min(minV, dv); maxV = Math.max(maxV, dv);
    }
    const gdx = anchor.gate.x - plot.cx, gdz = anchor.gate.z - plot.cz;
    const gl = Math.hypot(gdx, gdz) || 1;
    const gux = gdx / gl, guz = gdz / gl;
    for (const s of anchor.stones) {
      const du = (s.x - plot.cx) * ux + (s.z - plot.cz) * uz;
      const dv = (s.x - plot.cx) * nx + (s.z - plot.cz) * nz;
      expect(du).toBeGreaterThanOrEqual(u0);
      expect(du).toBeLessThanOrEqual(u1);
      expect(dv).toBeGreaterThanOrEqual(v0);
      expect(dv).toBeLessThanOrEqual(v1);
      expect(du > minU - 0.5 && du < maxU + 0.5 && dv > minV - 0.5 && dv < maxV + 0.5).toBe(false);
      const along = (s.x - plot.cx) * gux + (s.z - plot.cz) * guz;
      const across = Math.abs((s.x - plot.cx) * -guz + (s.z - plot.cz) * gux);
      expect(!(along > 0 && across < 0.9)).toBe(true);
      expect(s.s).toBeGreaterThanOrEqual(0.08);
      expect(s.s).toBeLessThanOrEqual(0.22);
    }
  });

  it('pots, bucket, hinges, mango tree are on the plot', () => {
    const anchor = residentialSouthTestAnchor(zone()!)!;
    expect(anchor.pots).toHaveLength(AREA009_POT_COUNT);
    expect(anchor.hinges).toHaveLength(2);
    expect(anchor.hinges[0].y).toBe(0.5);
    expect(anchor.hinges[1].y).toBe(1.5);
    // Bucket at the hand-pump side: 0.88 of the way to the gate.
    const bx = anchor.plot.cx + (anchor.gate.x - anchor.plot.cx) * 0.88;
    const bz = anchor.plot.cz + (anchor.gate.z - anchor.plot.cz) * 0.88;
    expect(Math.hypot(anchor.bucket[0] - bx, anchor.bucket[1] - bz)).toBeLessThan(0.01);
    // Mango tree inside the frame, in the corner farthest from the gate.
    const { u0, u1, v0, v1, ux, uz, nx, nz, plot } = anchor;
    const mdu = (anchor.mango.x - plot.cx) * ux + (anchor.mango.z - plot.cz) * uz;
    const mdv = (anchor.mango.x - plot.cx) * nx + (anchor.mango.z - plot.cz) * nz;
    expect(mdu).toBeGreaterThanOrEqual(u0);
    expect(mdu).toBeLessThanOrEqual(u1);
    expect(mdv).toBeGreaterThanOrEqual(v0);
    expect(mdv).toBeLessThanOrEqual(v1);
    const corners = [
      [u0 + 1.5, v0 + 1.5], [u1 - 1.5, v0 + 1.5],
      [u0 + 1.5, v1 - 1.5], [u1 - 1.5, v1 - 1.5],
    ];
    const md = Math.hypot(anchor.mango.x - anchor.gate.x, anchor.mango.z - anchor.gate.z);
    for (const [cu, cv] of corners) {
      const cx = plot.cx + ux * cu + nx * cv;
      const cz = plot.cz + uz * cu + nz * cv;
      expect(Math.hypot(cx - anchor.gate.x, cz - anchor.gate.z)).toBeLessThanOrEqual(md + 1e-9);
    }
  });

  it('resident: an existing MAH-013 idler stands near the test plot', () => {
    const z = zone()!;
    const anchor = residentialSouthTestAnchor(z)!;
    const lay = residentialBlockLayout(z);
    const resident = residentialSouthTestResident(anchor, lay.idlerSpots);
    expect(resident).not.toBeNull();
    expect(Math.hypot(resident!.at[0] - anchor.plot.cx, resident!.at[1] - anchor.plot.cz)).toBeLessThanOrEqual(150);
  });

  it('late-afternoon sun at the test plot: low, warm, above the horizon', () => {
    const sun = sunState(new Date('2026-12-12T17:00:00+05:45'), 28.961, 80.1807);
    expect(sun.altitudeDeg).toBeGreaterThan(0);
    expect(sun.altitudeDeg).toBeLessThan(25);
    expect(sun.night).toBeLessThan(1);
    expect(sun.direction.y).toBeGreaterThan(0);
  });

  it('built demo: the residential-blocks mesh exists and parked motorcycles exist', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    let found: THREE.Object3D | null = null;
    group.traverse((o) => { if (o.name === 'detail-residential-blocks') found = o; });
    expect(found).not.toBeNull();
    const mesh = found as unknown as THREE.Mesh;
    const pos = (mesh.geometry as THREE.BufferGeometry).getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    const names: string[] = [];
    group.traverse((o) => { if (o.name) names.push(o.name); });
    expect(names.some((n) => /motorcycle|bike|moto/i.test(n))).toBe(true);
  });
});
