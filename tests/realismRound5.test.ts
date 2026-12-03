import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LocalProjection } from '../src/geo/projection';
import type { CityData } from '../src/data/types';
import { parseOverpass } from '../src/data/osm';
import { infraKindOf } from '../src/data/overtureBase';
import { clipCityToBBox } from '../src/data/clip';
import { mergeSnapshotTiles } from '../src/data/snapshotMerge';
import { buildInfrastructure, MAX_BARRIER_SEGMENTS, MAX_TOWERS } from '../src/scene/infrastructure';
import { applyNightSkyPatch } from '../src/scene/realistic';
import { moonIllumination, moonPosition, sunState } from '../src/scene/sun';
import { generateDemoCity } from '../src/data/demo';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);
const ll = (x: number, z: number) => proj.unproject(x, z);

const emptyData = (extra: Partial<CityData> = {}): CityData => ({
  bbox, buildings: [], roads: [], rails: [], areas: [], waterways: [], trees: [], pois: [],
  source: 'test', ...extra,
});

const triCount = (mesh: THREE.Mesh | null): number => {
  if (!mesh) return 0;
  const g = mesh.geometry as THREE.BufferGeometry;
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
};

describe('REALISM ROUND 5 — Overture infrastructure mapping', () => {
  it('walls/fences/towers/lines map; bridges and POI-ish features do not', () => {
    expect(infraKindOf('barrier', 'wall')).toBe('wall');
    expect(infraKindOf('barrier', 'fence')).toBe('fence');
    expect(infraKindOf('power', 'power_tower')).toBe('tower');
    expect(infraKindOf('power', 'power_line')).toBe('line');
    // Owned by other pipelines or not renderable honestly:
    expect(infraKindOf('bridge', 'bridge')).toBeNull();
    expect(infraKindOf('pedestrian', 'atm')).toBeNull();
    expect(infraKindOf('transit', 'bus_stop')).toBeNull();
    expect(infraKindOf('transit', 'bus_station')).toBeNull();
    expect(infraKindOf('water', 'weir')).toBeNull();
    expect(infraKindOf('utility', 'storage_tank')).toBeNull();
    expect(infraKindOf('barrier', 'gate')).toBeNull();
    expect(infraKindOf('barrier', 'entrance')).toBeNull();
    expect(infraKindOf('airport', 'helipad')).toBeNull();
    expect(infraKindOf('', '')).toBeNull();
  });
});

describe('REALISM ROUND 5 — OSM barrier/power parsing', () => {
  const lineGeom = [{ lat: 28.96, lon: 80.17 }, { lat: 28.961, lon: 80.171 }, { lat: 28.962, lon: 80.172 }];

  it('barrier=wall/fence ways become barriers with their kind', () => {
    const data = parseOverpass(bbox, {
      elements: [
        { type: 'way', id: 1, tags: { barrier: 'wall' }, geometry: lineGeom },
        { type: 'way', id: 2, tags: { barrier: 'fence' }, geometry: lineGeom },
        { type: 'way', id: 3, tags: { barrier: 'gate' }, geometry: lineGeom },
      ],
    });
    expect(data.barriers).toHaveLength(2);
    expect(data.barriers![0]).toMatchObject({ id: 'way/1', kind: 'wall' });
    expect(data.barriers![1]).toMatchObject({ id: 'way/2', kind: 'fence' });
    expect(data.barriers![0].line).toHaveLength(3);
  });

  it('power=tower nodes and power=line ways are carried', () => {
    const data = parseOverpass(bbox, {
      elements: [
        { type: 'node', id: 4, lat: 28.96, lon: 80.17, tags: { power: 'tower' } },
        { type: 'node', id: 5, lat: 28.961, lon: 80.171, tags: { power: 'pole' } },
        { type: 'way', id: 6, tags: { power: 'line' }, geometry: lineGeom },
        { type: 'way', id: 7, tags: { power: 'minor_line' }, geometry: lineGeom },
      ],
    });
    expect(data.powerTowers).toEqual([[80.17, 28.96]]);
    expect(data.powerLines).toHaveLength(1);
    expect(data.powerLines![0].id).toBe('way/6');
  });

  it('datasets without infrastructure parse to empty lists (snapshot-safe)', () => {
    const data = parseOverpass(bbox, { elements: [] });
    expect(data.barriers).toEqual([]);
    expect(data.powerTowers).toEqual([]);
    expect(data.powerLines).toEqual([]);
  });
});

describe('REALISM ROUND 5 — clip + merge carry infrastructure', () => {
  it('clip drops towers outside the bbox and clips barrier lines', () => {
    const data = emptyData({
      barriers: [{ id: 'b/1', kind: 'wall', line: [[80.15, 28.96], [80.17, 28.96], [80.19, 28.96]] }],
      powerTowers: [[80.17, 28.96], [80.3, 28.96]],
      powerLines: [{ id: 'p/1', line: [[80.15, 28.96], [80.19, 28.96]] }],
    });
    const clipped = clipCityToBBox(data);
    expect(clipped.powerTowers).toEqual([[80.17, 28.96]]);
    expect(clipped.barriers).toHaveLength(1);
    for (const [lon] of clipped.barriers![0].line) expect(lon).toBeGreaterThanOrEqual(bbox.west - 1e-9);
    for (const [lon] of clipped.barriers![0].line) expect(lon).toBeLessThanOrEqual(bbox.east + 1e-9);
    expect(clipped.powerLines).toHaveLength(1);
  });

  it('clip leaves absent infrastructure undefined (frozen snapshot shape)', () => {
    const clipped = clipCityToBBox(emptyData());
    expect(clipped.barriers).toBeUndefined();
    expect(clipped.powerLines).toBeUndefined();
    expect(clipped.powerTowers).toBeUndefined();
  });

  it('merge dedupes barriers/lines by id and towers by coordinate', () => {
    const base = emptyData({
      barriers: [{ id: 'b/1', kind: 'wall', line: [[80.17, 28.96], [80.171, 28.96]] }],
      powerTowers: [[80.17, 28.96]],
      powerLines: [{ id: 'p/1', line: [[80.17, 28.96], [80.18, 28.96]] }],
    });
    const tile = emptyData({
      barriers: [
        { id: 'b/1', kind: 'wall', line: [[80.17, 28.96], [80.171, 28.96]] },
        { id: 'b/2', kind: 'fence', line: [[80.172, 28.96], [80.173, 28.96]] },
      ],
      powerTowers: [[80.17, 28.96], [80.175, 28.961]],
      powerLines: [{ id: 'p/1', line: [[80.17, 28.96], [80.18, 28.96]] }],
    });
    const merged = mergeSnapshotTiles(base, [tile]);
    expect(merged.barriers!.map((b) => b.id)).toEqual(['b/1', 'b/2']);
    expect(merged.powerLines).toHaveLength(1);
    expect(merged.powerTowers).toHaveLength(2);
  });
});

describe('REALISM ROUND 5 — infrastructure renderer', () => {
  it('returns null when the dataset carries no infrastructure', () => {
    expect(buildInfrastructure(emptyData(), proj)).toBeNull();
    expect(buildInfrastructure(emptyData({ barriers: [], powerTowers: [], powerLines: [] }), proj)).toBeNull();
  });

  it('walls build extruded geometry with the wall colour', () => {
    const mesh = buildInfrastructure(emptyData({
      barriers: [{ id: 'b/1', kind: 'wall', line: [ll(0, 0), ll(40, 0), ll(40, 30)] }],
    }), proj);
    expect(mesh).not.toBeNull();
    expect(mesh!.name).toBe('infrastructure');
    // 2 segments × (2 sides + cap) × 2 tris = 12 tris.
    expect(triCount(mesh)).toBe(12);
    const col = (mesh!.geometry as THREE.BufferGeometry).getAttribute('color') as THREE.BufferAttribute;
    const base = new THREE.Color('#b3aa9c');
    let near = false;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - base.r) < 0.12 && Math.abs(col.getY(i) - base.g) < 0.12) near = true;
    }
    expect(near).toBe(true);
  });

  it('towers build lattice geometry; wires appear only between towers on a line', () => {
    const towersOnly = buildInfrastructure(emptyData({
      powerTowers: [ll(0, 0), ll(120, 0), ll(240, 0)],
    }), proj);
    const withLine = buildInfrastructure(emptyData({
      powerTowers: [ll(0, 0), ll(120, 0), ll(240, 0)],
      powerLines: [{ id: 'p/1', line: [ll(-60, 0), ll(0, 0), ll(120, 0), ll(240, 0), ll(300, 0)] }],
    }), proj);
    expect(triCount(towersOnly)).toBeGreaterThan(0);
    // 2 spans × 3 conductors × 4 segments × 2 tris = 48 wire tris on top.
    expect(triCount(withLine)).toBe(triCount(towersOnly) + 48);
  });

  it('a tower far from any line gets no wires (no floating conductors)', () => {
    const mesh = buildInfrastructure(emptyData({
      powerTowers: [ll(0, 0), ll(120, 0)],
      powerLines: [{ id: 'p/1', line: [ll(0, 500), ll(120, 500)] }],
    }), proj);
    const towersOnly = buildInfrastructure(emptyData({ powerTowers: [ll(0, 0), ll(120, 0)] }), proj);
    expect(triCount(mesh)).toBe(triCount(towersOnly));
  });

  it('caps bound pathological inputs (segments + towers)', () => {
    const manyBarriers = Array.from({ length: 400 }, (_, i) => ({
      id: `b/${i}`, kind: 'wall' as const,
      line: [ll(i * 2, 0), ll(i * 2 + 1, 0), ll(i * 2 + 1, 1), ll(i * 2 + 2, 1), ll(i * 2 + 2, 2), ll(i * 2 + 3, 2)],
    }));
    const mesh = buildInfrastructure(emptyData({ barriers: manyBarriers }), proj);
    // 5 segments per barrier × 6 tris; the cap stops at MAX_BARRIER_SEGMENTS.
    expect(triCount(mesh)).toBeLessThanOrEqual(MAX_BARRIER_SEGMENTS * 6);
    expect(triCount(mesh)).toBeGreaterThan(0);

    const manyTowers = Array.from({ length: MAX_TOWERS + 40 }, (_, i) => ll(i * 30, 0));
    const capped = buildInfrastructure(emptyData({ powerTowers: manyTowers }), proj);
    const atCap = buildInfrastructure(emptyData({ powerTowers: manyTowers.slice(0, MAX_TOWERS) }), proj);
    expect(triCount(capped)).toBe(triCount(atCap));
  });

  it('is deterministic (same input → same triangle count)', () => {
    const data = emptyData({
      barriers: [{ id: 'b/1', kind: 'fence', line: [ll(0, 0), ll(50, 10), ll(90, 10)] }],
      powerTowers: [ll(10, -40), ll(130, -40)],
      powerLines: [{ id: 'p/1', line: [ll(10, -40), ll(130, -40)] }],
    });
    expect(triCount(buildInfrastructure(data, proj))).toBe(triCount(buildInfrastructure(data, proj)));
  });

  it('the demo fixture carries infrastructure (bench exercises the renderer)', () => {
    const demo = generateDemoCity(bbox);
    expect(demo.barriers!.length).toBeGreaterThan(0);
    expect(demo.powerTowers).toHaveLength(3);
    expect(demo.powerLines).toHaveLength(1);
    const mesh = buildInfrastructure(demo, proj);
    expect(mesh).not.toBeNull();
    // Demo cost stays small: 3 towers + 2 spans + 8 barrier segments.
    expect(triCount(mesh)).toBeLessThan(600);
  });
});

describe('REALISM ROUND 5 — moon astronomy', () => {
  const LAT = 28.964, LON = 80.178;

  it('moon direction is a unit vector and illumination stays in [0, 1]', () => {
    for (let h = 0; h < 24 * 30; h += 7) {
      const s = sunState(new Date(Date.UTC(2026, 11, 1) + h * 3600_000), LAT, LON);
      expect(s.moonDirection.length()).toBeCloseTo(1, 6);
      expect(s.moonIllumination).toBeGreaterThanOrEqual(0);
      expect(s.moonIllumination).toBeLessThanOrEqual(1);
    }
  });

  it('the phase cycle runs new → full over a synodic month (scan finds both extremes)', () => {
    let min = 1, max = 0;
    for (let h = 0; h < 24 * 31; h += 6) {
      const f = moonIllumination(new Date(Date.UTC(2026, 11, 1) + h * 3600_000));
      min = Math.min(min, f);
      max = Math.max(max, f);
    }
    expect(min).toBeLessThan(0.05);
    expect(max).toBeGreaterThan(0.95);
  });

  it('illumination repeats after one synodic month (29.53 days)', () => {
    const t0 = Date.UTC(2026, 11, 3, 12);
    const a = moonIllumination(new Date(t0));
    const b = moonIllumination(new Date(t0 + 29.53 * 86_400_000));
    expect(Math.abs(a - b)).toBeLessThan(0.08);
  });

  it('the moon rises and sets (altitude crosses the horizon within a day)', () => {
    let sawUp = false, sawDown = false;
    for (let h = 0; h < 48; h++) {
      const { altitude } = moonPosition(new Date(Date.UTC(2026, 11, 3) + h * 3600_000), LAT, LON);
      if (altitude > 0.1) sawUp = true;
      if (altitude < -0.1) sawDown = true;
    }
    expect(sawUp).toBe(true);
    expect(sawDown).toBe(true);
  });
});

describe('REALISM ROUND 5 — real-mode night sky', () => {
  it('the night patch adds star + moon uniforms and shader terms to the Sky', () => {
    const sky = new Sky();
    applyNightSkyPatch(sky);
    const u = sky.material.uniforms;
    expect(u.uStars.value).toBe(0);
    expect(u.uMoonAmt.value).toBe(0);
    expect(u.uMoonDir.value).toBeInstanceOf(THREE.Vector3);
    const frag = sky.material.fragmentShader;
    expect(frag).toContain('starHash');
    expect(frag).toContain('uStars');
    expect(frag).toContain('uMoonAmt');
    expect(frag).toContain('#include <tonemapping_fragment>');
    // The fade mix from the original patch is preserved inside the new code.
    expect(frag).toContain('mix(uBg, min(gl_FragColor.rgb * 0.2, vec3(1.1)), uFade)');
  });

  it('CityScene wires the moon into the dome, the moonlight and the real sky (source pins)', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(src).toContain('uMoonDir');
    expect(src).toContain('uMoonAmt');
    expect(src).toContain('s.moonDirection');
    expect(src).toContain('this.moonDir, this.moonIllum');
    const real = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(real).toContain('applyNightSkyPatch');
    expect(real).toContain('u.uStars.value = night * (1 - cloud * 0.8)');
    expect(real).toContain('u.uStars.value > 0.001');
  });
});
