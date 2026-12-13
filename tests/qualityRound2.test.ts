import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { buildCity } from '../src/scene/buildCity';
import { Traffic } from '../src/scene/traffic';
import { Realism } from '../src/scene/realistic';
import { applyTint, applyVehicleDetail } from '../src/scene/traffic';
import { adaptPixelRatio, qualityFloor } from '../src/scene/CityScene';
import type { CityData, RoadClass } from '../src/data/types';
import type { RoadPath } from '../src/scene/roads';

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('qr2/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('qr2/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('qr2/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
];

const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };

const meshByName = (root: THREE.Object3D, name: string) => {
  let found: THREE.Mesh | undefined;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name) found = o as THREE.Mesh;
  });
  return found;
};
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const unculledTris = (root: THREE.Object3D) => {
  let t = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
    t += tris(m.geometry) * inst;
  });
  return t;
};

/** Run a material's onBeforeCompile against a fake shader (same helper as detailRound6). */
function compile(mat: THREE.Material): { vertexShader: string; fragmentShader: string } {
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <color_vertex>\n#include <project_vertex>\n#include <beginnormal_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <dithering_fragment>\n}',
    uniforms: {} as Record<string, unknown>,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader as unknown as { vertexShader: string; fragmentShader: string };
}

describe('QUALITY ROUND 2 — render quality policy', () => {
  it('qualityFloor: auto 1.0, high min(1.5, max), ultra max', () => {
    expect(qualityFloor('auto', 2)).toBe(1.0);
    expect(qualityFloor('high', 2)).toBe(1.5);
    expect(qualityFloor('high', 1.2)).toBe(1.2);
    expect(qualityFloor('ultra', 2)).toBe(2);
  });

  it('adaptPixelRatio: ultra pinned, drops under load, recovers when fast, never below floor', () => {
    expect(adaptPixelRatio(2, 5, 'ultra', 2)).toBe(2);
    expect(adaptPixelRatio(2, 10, 'high', 2)).toBeLessThan(2);
    expect(adaptPixelRatio(2, 10, 'high', 2)).toBeGreaterThanOrEqual(1.5);
    expect(adaptPixelRatio(1.6, 120, 'high', 2)).toBeGreaterThan(1.6);
    expect(adaptPixelRatio(2, 120, 'high', 2)).toBe(2);
    expect(adaptPixelRatio(1.1, 5, 'auto', 2)).toBe(1.0);
    expect(adaptPixelRatio(1.5, 5, 'high', 2)).toBe(1.5);
  });

  it('composer renders into a HalfFloat MSAA target (samples 4) at full device pixel ratio (cap 2)', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    expect(src).toContain('samples: 4');
    expect(src).toContain('HalfFloatType');
    expect(src).toContain('Math.min(window.devicePixelRatio || 1, 2)');
    expect(src).not.toContain('isMobile ? 1.5 : 2');
  });

  it('detail stays visible to aerial range (map-mode tiers raised, fog pushed out)', () => {
    const src = readFileSync('src/scene/CityScene.ts', 'utf8');
    // REALISM COMPLETION re-pin: the hard 850/600 toggles became
    // detailTierFor hysteresis (show 820/570, hide 880/630) so
    // tiers no longer flicker at the boundary; detail remains
    // visible through the same aerial range.
    expect(src).toContain('detailTierFor(focusDist');
    expect(src).toContain('focusDist < 820');
    expect(src).toContain('focusDist > 880');
    expect(src).toContain('focusDist < 570');
    expect(src).toContain('focusDist > 630');
    // R92 re-pin: fog ranges moved to fogRangeFor (lightingGrade) —
    // map aerial depth extent*1.1->*3.2, street haze 420->1600.
    expect(src).toContain('fogRangeFor(extent');
    const sg = readFileSync('src/scene/spatialGraphics.ts', 'utf8');
    expect(sg).toContain('c.detail ? 220');
  });
});

describe('QUALITY ROUND 2 — shader band-limiting (no dither dissolve)', () => {
  it('stylised facade: grill bars, mullions, fbm and roof seams are fwidth band-limited', () => {
    const src = readFileSync('src/scene/buildings.ts', 'utf8');
    expect(src).toContain('barsV = mix(0.30, barsV');
    expect(src).toContain('barFw');
    expect(src).toContain('mullV');
    expect(src).toContain('float fbm3(vec2 p)');
  });

  it('real-mode facade + ground speckle are band-limited to their means', () => {
    const real = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(real).toContain('float rFbm(vec2 p)');
    const vp = readFileSync('src/scene/visualPatches.ts', 'utf8');
    expect(vp).toContain('float vpCellAA(vec2 cellCoord)');
    expect(vp).toContain('vpCellAA(gp * 9.0)');
    expect(vp).toContain('vpCellAA(gp * 7.0)');
  });

  it('seed fraction is snapped before hashing (interpolation error cannot decorrelate window hashes)', () => {
    const b = readFileSync('src/scene/buildings.ts', 'utf8');
    expect(b).toContain('float rndB = fract(floor(fract(vSeed) * 32.0 + 0.5) / 32.0);');
    expect(b).not.toContain('h21(cell + fract(vSeed)');
    const r = readFileSync('src/scene/realistic.ts', 'utf8');
    expect(r).toContain('float rnd = fract(floor(fract(vSeed) * 32.0 + 0.5) / 32.0);');
  });

  it('clothing pattern breakup: pedestrian materials carry stripes/checks, vehicle materials do not', () => {
    const cloth = compile(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }), true));
    expect(cloth.fragmentShader).toContain('vClothHash');
    expect(cloth.fragmentShader).toContain('stripes');
    expect(cloth.fragmentShader).toContain('patFade');
    const plain = compile(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })));
    expect(plain.fragmentShader).not.toContain('vClothHash');
  });

  it('vehicle rear detail: panel seams + mud spray on the rear face', () => {
    const s = compile(applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'bus', false));
    expect(s.fragmentShader).toContain('rSeamV');
    expect(s.fragmentShader).toContain('rSeamH');
    expect(s.fragmentShader).toContain('float mud');
  });
});

describe('QUALITY ROUND 2 — coverage parity (every place)', () => {
  it('demo fixture: every detail system emits (facades, water, lamps, crowns, traffic)', () => {
    const data = generateDemoCity(bbox);
    const { group } = buildCity(data);
    const buildings = meshByName(group, 'buildings');
    expect(buildings).toBeTruthy();
    expect(buildings!.geometry.getAttribute('aSeed')).toBeTruthy();
    const water = meshByName(group, 'water');
    expect(water).toBeTruthy();
    expect(water!.geometry.getAttribute('aFlow')).toBeTruthy();
    expect(water!.geometry.getAttribute('aLat')).toBeTruthy();
    expect(water!.geometry.getAttribute('aFoam')).toBeTruthy();
    expect(meshByName(group, 'lampBulbs')).toBeTruthy();
    expect(meshByName(group, 'crowns')).toBeTruthy();
    const traffic = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const vehicles = meshByName(traffic.group, 'vehicles');
    expect(vehicles).toBeTruthy();
    expect(vehicles!.geometry.getAttribute('aAnim')).toBeTruthy();
    expect(meshByName(traffic.group, 'pedestrians')).toBeTruthy();
  });

  it('sparse district-like fixture (few buildings, no POIs, no anchors): generic systems still emit, nothing invented', () => {
    const sparse: CityData = {
      bbox,
      buildings: [
        { id: 'b1', polygon: [[[106.651, 10.751], [106.652, 10.751], [106.652, 10.752], [106.651, 10.752]]], height: 6, minHeight: 0, kind: 'house', roof: 'flat', heightSource: 'osm', footprintSource: 'osm' },
        { id: 'b2', polygon: [[[106.653, 10.753], [106.654, 10.753], [106.654, 10.754], [106.653, 10.754]]], height: 9, minHeight: 0, kind: 'house', roof: 'flat', heightSource: 'osm', footprintSource: 'osm' },
      ],
      roads: [{ id: 'r1', line: [[106.65, 10.75], [106.656, 10.756]], cls: 'residential', width: 6, lanes: 2, oneway: false, layer: 0, bridge: false, tunnel: false }],
      rails: [],
      areas: [],
      waterways: [{ id: 'w1', line: [[106.65, 10.756], [106.656, 10.75]], width: 8 }],
      trees: [[106.652, 10.753], [106.654, 10.751]],
      pois: [],
      source: 'qr2-sparse-fixture',
    };
    const { group } = buildCity(sparse);
    expect(meshByName(group, 'buildings')!.geometry.getAttribute('aSeed')).toBeTruthy();
    expect(meshByName(group, 'water')!.geometry.getAttribute('aFlow')).toBeTruthy();
    expect(meshByName(group, 'lampBulbs')).toBeTruthy();
    expect(meshByName(group, 'crowns')).toBeTruthy();
    const traffic = new Traffic([FIXTURE_PATHS[2]], [], [], 2400, 700, 'left');
    expect(meshByName(traffic.group, 'vehicles')).toBeTruthy();
  });

  it('snapshot mode: frozen data gets the same render systems (lamps, water, crowns)', () => {
    const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
    const { group } = buildCity(snap);
    expect(meshByName(group, 'lampBulbs')).toBeTruthy();
    expect(meshByName(group, 'crowns')).toBeTruthy();
    expect(meshByName(group, 'buildings')!.geometry.getAttribute('aSeed')).toBeTruthy();
  });

  it('real mode parity: building material carries plinth + mullions (R6 mirrored)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const realism = new Realism({} as THREE.WebGLRenderer);
    realism.apply(group);
    const mat = meshByName(group, 'buildings')!.material as THREE.Material;
    const s = compile(mat);
    expect(s.fragmentShader).toContain('plinthLip');
    expect(s.fragmentShader).toContain('mull');
    realism.restore();
  });

  it('seed attribute is constant per triangle (before and after spatial slicing)', async () => {
    const { prepareSpatialGraphics } = await import('../src/scene/spatialGraphics');
    const check = (root: THREE.Object3D) => {
      let bad = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.name !== 'buildings') return;
        const seed = m.geometry.getAttribute('aSeed');
        if (!seed) return;
        for (let i = 0; i + 2 < seed.count; i += 3) {
          if (seed.getX(i) !== seed.getX(i + 1) || seed.getX(i + 1) !== seed.getX(i + 2)) bad++;
        }
      });
      return bad;
    };
    const { group } = buildCity(generateDemoCity(bbox));
    expect(check(group)).toBe(0);
    const mgr = await prepareSpatialGraphics(group);
    let bad = 0;
    for (const m of mgr.meshes) {
      if (m.name !== 'buildings') continue;
      const seed = m.geometry.getAttribute('aSeed');
      if (!seed) continue;
      for (let i = 0; i + 2 < seed.count; i += 3) {
        if (seed.getX(i) !== seed.getX(i + 1) || seed.getX(i + 1) !== seed.getX(i + 2)) bad++;
      }
    }
    expect(bad).toBe(0);
  });

  it('budget: demo unculled total pinned (Overhaul Phase 1 micro-scatter re-baseline)', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    // Overhaul Phase 1: +30,400 micro-scatter tris in the small-detail
    // LOD tier (hidden at bench framing; bench calls/tris unchanged),
    // taking the unculled total past the old Vehicle R1 baseline.
    expect(unculledTris(group)).toBeLessThan(664968); // MERGE re-baseline (+14,376, see pin below) // R90 lofted parked/detail vehicles (see pin below)
    // Vehicle Round 2 re-pin (+348): bus AC pods + car antenna fins in
    // the parked/detail vehicle sets (see vegetationRound1 re-baseline).
    // Vehicle Completion re-pin (+1,680): mirrors + interiors in the
    // parked/detail vehicle sets (see vegetationRound1 re-baseline).
    expect(unculledTris(group)).toBe(656757); // MERGE re-baseline (+14,376): Pradip Terai palms/compound walls/gates + FWU demo geometry from main // REALISM R91 re-baseline (-8,210): crown 23->19 tris interior re-cull + lane tuft blades 8->5 tris, banana/bamboo profiles transform-only; REALISM R90 re-baseline (+206,654): lofted parked-car variants/bikes/scooters/buses in demo detail chunks (detail-LOD culled at bench framing; bench gate held via moto/tempu near/far LOD); AREA-006 Round 75 re-baseline (+2,512): campus/maidan edge kerbs/benches/wall-gate at demo barrier endpoints + edge stones/shrubs/grass/trees merged into detail-residential-blocks in demo (12 kerbs, 8 benches, 2 walls/gates, 24 stones, 12 shrubs/grass, 4 trees; no new draw call); AREA-010 Round 72 re-baseline (+3,848): fields/rural-south bund crests + bund stones/shrubs/grass/corner trees merged into detail-residential-blocks in demo (30 bund segments, caps saturated scatter; no new draw call); AREA-007 Round 71 re-baseline (+4,452): NH01 corridor verge micro-detail merged into detail-mahendra-highway in demo (plain route markers/B/W kerbs/verge stones/shoulder shrubs+grass/corner trees, caps saturated; no new draw call); Overhaul Phase 1 re-baseline (+30,400): city-wide micro-scatter in the small-detail LOD tier (1,800 micro-stones x8 + 1,000 micro-litter discs x10 + 1,200 micro-tufts x5, caps saturated in demo; bench framing hides the tier, bench unchanged); MAH-016: +15,044 (riverfront mesh in demo — piers/parapets/groynes/bank stones/plain sign/planting/corner trees — plus OR'd street/power density inside the 420 m disc); MAH-015 signboards+planting extension: +2,344 (refined direction sign, 2 route markers, canal-bank/verge shrubs+grass, corner trees in demo); MAH-015: +2,416 (canal-bridge mesh in demo — parapets/wing walls/kerbs/sign/floodlight/apron/piles/bank stones); Completion R3: +5,864 (parked-car variants + door panels; noon bench unaffected — parked cars cull at bench framing); Realism R4: +968 (lane divider dashes on 4+ lane roads); Realism R5: +258 (demo infrastructure fixture — towers/wires/walls); Realism R6: −6,848 (3-sided trunks, slimmer lamp posts/arms, moto leg fins in parked sets); Realism R7: −23,582 (crown interior-face cull −22,178, lamp poles 4→3 −1,020, wheel caps 8→6 −384 — see vegetationRound1 re-baseline)
  });
});
