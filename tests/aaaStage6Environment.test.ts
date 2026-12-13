import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import { buildCity } from '../src/scene/buildCity';
import {
  residentialBlockAnchors,
  residentialBlockZone,
} from '../src/scene/residentialBlocks';
import {
  AREA009_GRASS_COUNT,
  AREA009_LITTER_COUNT,
  AREA009_SHRUB_COUNT,
  AREA009_SOIL_COUNT,
  mangoVariation,
  residentialSouthTestAnchor,
} from '../src/scene/residentialSouthTest';
import { lighting, sunState } from '../src/scene/sun';
import { WeatherSystem, wetBrakingFactor, wetGripFactor } from '../src/scene/weather';
import { patchCloseUpSurface } from '../src/scene/visualPatches';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';
import { visualUniforms } from '../src/scene/colorMode';
import type { CityData, LngLat, RoadClass } from '../src/data/types';

// AAA Stage 6 / A1+A3+A4 — vegetation, terrain, weather,
// lighting + close-up materials (round 68). Fixture is the
// Stage 3 synthetic scene, copied so the anchor derives
// from the same data south block.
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

describe('AAA Stage 6 — environment (A1/A3/A4)', () => {
  it('mango variation: seeded, bounded, no two seeds alike', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const v = mangoVariation(seed * 7919);
      expect(v.crownW).toBeGreaterThanOrEqual(0.92);
      expect(v.crownW).toBeLessThanOrEqual(1.28);
      expect(v.crownH).toBeGreaterThanOrEqual(0.82);
      expect(v.crownH).toBeLessThanOrEqual(1.08);
      expect(Math.abs(v.asym)).toBeLessThanOrEqual(0.35);
      expect(v.lean).toBeGreaterThanOrEqual(0);
      expect(v.lean).toBeLessThanOrEqual(0.07);
      expect(v.fruit).toBeGreaterThanOrEqual(6);
      expect(v.fruit).toBeLessThanOrEqual(18);
      seen.add(JSON.stringify(v));
    }
    expect(seen.size).toBe(60);
    expect(mangoVariation(42)).toEqual(mangoVariation(42));
  });

  it('test plot planting + ground detail: counts, inside frame, clear of gate', () => {
    const anchor = residentialSouthTestAnchor(zone()!)!;
    expect(anchor.shrubs.length).toBeGreaterThan(0);
    expect(anchor.shrubs.length).toBeLessThanOrEqual(AREA009_SHRUB_COUNT);
    expect(anchor.grass.length).toBeGreaterThan(0);
    expect(anchor.grass.length).toBeLessThanOrEqual(AREA009_GRASS_COUNT);
    expect(anchor.litter).toHaveLength(AREA009_LITTER_COUNT);
    expect(anchor.soil.length).toBeGreaterThan(0);
    expect(anchor.soil.length).toBeLessThanOrEqual(AREA009_SOIL_COUNT);
    const { plot, ux, uz, nx, nz, u0, u1, v0, v1, gate, mango } = anchor;
    for (const p of [...anchor.shrubs, ...anchor.grass, ...anchor.soil]) {
      const du = (p.x - plot.cx) * ux + (p.z - plot.cz) * uz;
      const dv = (p.x - plot.cx) * nx + (p.z - plot.cz) * nz;
      expect(du).toBeGreaterThanOrEqual(u0);
      expect(du).toBeLessThanOrEqual(u1);
      expect(dv).toBeGreaterThanOrEqual(v0);
      expect(dv).toBeLessThanOrEqual(v1);
      expect(p.s).toBeGreaterThan(0);
      expect(p.tone).toBeGreaterThanOrEqual(0);
      expect(p.tone).toBeLessThanOrEqual(1);
    }
    for (const s of anchor.shrubs) {
      expect(Math.hypot(s.x - gate.x, s.z - gate.z)).toBeGreaterThanOrEqual(3);
    }
    // Leaf litter gathers under the mango canopy.
    for (const l of anchor.litter) {
      expect(Math.hypot(l.x - mango.x, l.z - mango.z)).toBeLessThanOrEqual(3);
    }
    // Stage 3 items untouched by the Stage 6 streams.
    expect(anchor.stones).toHaveLength(24);
    expect(anchor.pots).toHaveLength(3);
  });

  it('close-up surface patch: idempotent, flag survives serialize round-trip', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchCloseUpSurface(mat);
    const key = mat.customProgramCacheKey();
    patchCloseUpSurface(mat);
    expect(mat.customProgramCacheKey()).toBe(key);
    expect(mat.userData.closeUpSurface).toBe(1);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const n = geo.getAttribute('position').count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.5), 3));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'cu-probe';
    const { objects } = serializeObject(mesh);
    const back = deserializeObjects(objects);
    let found: THREE.Mesh | null = null;
    back.traverse((o) => { if (o.name === 'cu-probe') found = o as THREE.Mesh; });
    expect(found).not.toBeNull();
    expect((found!.material as THREE.Material).userData.closeUpSurface).toBe(1);
  });

  it('built demo: merged detail meshes carry the close-up patch, no extra names', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    let patched = 0;
    group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !Array.isArray(m) && m.userData.closeUpSurface) patched++;
    });
    expect(patched).toBeGreaterThan(0);
    expect(visualUniforms.uWet.value).toBeGreaterThanOrEqual(0);
  });

  it('weather transitions ease, never snap; wet builds then dries', () => {
    const w = new WeatherSystem(() => 0.5);
    w.set('heavy');
    let prevRain = w.rain;
    for (let i = 0; i < 40; i++) {
      w.update(1);
      expect(w.rain).toBeGreaterThanOrEqual(prevRain - 1e-9);
      expect(w.rain - prevRain).toBeLessThan(0.1); // eased, no snap
      prevRain = w.rain;
    }
    expect(w.rain).toBeGreaterThan(0.8);
    expect(w.wet).toBeGreaterThan(0.2);
    expect(w.umbrellas()).toBe(true);
    expect(w.npcPace()).toBeGreaterThan(1.2);
    expect(w.lampBoost()).toBeGreaterThan(0.5);
    const wetPeak = w.wet;
    w.set('clear');
    for (let i = 0; i < 600; i++) w.update(1);
    expect(w.rain).toBeLessThan(0.05);
    expect(w.wet).toBeLessThan(wetPeak);
    expect(w.umbrellas()).toBe(false);
    expect(w.npcPace()).toBeCloseTo(1, 1);
  });

  it('fog/wind states: fog closes distance, wind leans harder, auto stays plausible', () => {
    const w = new WeatherSystem(() => 0.5);
    w.set('fog');
    for (let i = 0; i < 300; i++) w.update(1);
    expect(w.fogScale()).toBeLessThan(0.35);
    expect(w.lampBoost()).toBeGreaterThan(0.4);
    w.set('wind');
    for (let i = 0; i < 300; i++) w.update(1);
    expect(w.wind).toBeGreaterThan(0.9);
    expect(Math.hypot(w.heliWind().x, w.heliWind().z)).toBeGreaterThan(5);
    const auto = new WeatherSystem(() => 0.99);
    auto.set('clear', true);
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) { auto.update(5); seen.add(auto.state); }
    for (const s of seen) expect(['clear', 'cloudy', 'wind', 'rain', 'fog', 'heavy']).toContain(s);
  });

  it('wet grip: dry exact, soaked longer braking', () => {
    expect(wetGripFactor(0)).toBe(1);
    expect(wetBrakingFactor(0)).toBe(1);
    expect(wetGripFactor(1)).toBeCloseTo(0.72, 6);
    expect(wetBrakingFactor(1)).toBeGreaterThan(1.35);
    expect(wetGripFactor(2)).toBe(wetGripFactor(1)); // clamped
  });

  it('dusk/night lighting balance: sun fades, sky darkens, nothing blows out', () => {
    const noon = lighting(sunState(new Date('2026-12-12T12:00:00+05:45'), 28.961, 80.1807));
    const dusk = lighting(sunState(new Date('2026-12-12T17:30:00+05:45'), 28.961, 80.1807));
    const night = lighting(sunState(new Date('2026-12-12T22:00:00+05:45'), 28.961, 80.1807));
    expect(noon.sunIntensity).toBeGreaterThan(dusk.sunIntensity);
    expect(dusk.sunIntensity).toBeGreaterThanOrEqual(night.sunIntensity);
    expect(night.sunIntensity).toBe(0);
    for (const L of [noon, dusk, night]) {
      expect(L.sunIntensity).toBeLessThanOrEqual(2.95);
      expect(L.hemiIntensity).toBeGreaterThan(0.5); // R92 re-pin: night hemi 1.15->0.62 (lamp washout fix), day unchanged
      expect(L.hemiIntensity).toBeLessThan(1.7);
      for (const c of [L.sky, L.sunColor, L.hemiSky, L.hemiGround]) {
        expect(c.r).toBeGreaterThanOrEqual(0); expect(c.r).toBeLessThanOrEqual(1);
        expect(c.g).toBeGreaterThanOrEqual(0); expect(c.g).toBeLessThanOrEqual(1);
        expect(c.b).toBeGreaterThanOrEqual(0); expect(c.b).toBeLessThanOrEqual(1);
      }
    }
    const lum = (c: THREE.Color) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    expect(lum(night.sky)).toBeLessThan(lum(dusk.sky));
    expect(lum(dusk.sky)).toBeLessThan(lum(noon.sky) + 0.2);
    // Overcast dims the sun but never below zero.
    const grey = lighting(sunState(new Date('2026-12-12T12:00:00+05:45'), 28.961, 80.1807), 1);
    expect(grey.sunIntensity).toBeGreaterThan(0);
    expect(grey.sunIntensity).toBeLessThan(noon.sunIntensity);
  });
});
