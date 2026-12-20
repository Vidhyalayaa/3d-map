import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateDemoCity } from '../src/data/demo';
import { buildCity } from '../src/scene/buildCity';
import { crownGeometry, fieldTint } from '../src/scene/landscape';
import { Realism, crownGeometry as realCrownGeometry } from '../src/scene/realistic';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';
import { patchFoliageTone, patchGroundTone } from '../src/scene/visualPatches';

const bbox = { south: 10.75, west: 106.65, north: 10.756, east: 106.656 };

const fakeShader = () => ({
  vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\nvoid main() {}\n#include <dithering_fragment>',
  uniforms: {} as Record<string, unknown>,
});

const compile = (mat: THREE.Material) => {
  const s = fakeShader();
  mat.onBeforeCompile(s as never, undefined as never);
  return s;
};

const instByName = (root: THREE.Object3D, name: string) => root.getObjectByName(name) as THREE.InstancedMesh | undefined;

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

// Baseline measured on this fixture before Vegetation Round 1
// (44c7424): the round changes LOOK only — counts must not move.
// Completeness Round re-baseline: bridge ways are now densified so
// 2-point bridge ways actually rise (the demo flyover previously sat
// at height 0, so roadMask treated it as ground road and roadside
// trees were planted along it). With the flyover elevated, the mask
// and roadside rows skip it: crowns/trunks +24, bushes +13, lane
// tufts +7 on this fixture. Hand pumps unchanged (19).
const BASELINE_COUNTS: Record<string, number> = {
  crowns: 1706,
  trunks: 1706,
  'detail-bushes': 593,
  'detail-plot-shrubs': 278,
  'detail-lane-tufts': 462,
  'detail-grass-patches': 56,
  'detail-plot-pots': 64,
  'detail-hand-pumps': 19,
};

describe('VEGETATION ROUND 1 — counts and geometry unchanged (look only)', () => {
  it('vegetation instance counts match the pre-round baseline', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    for (const [name, count] of Object.entries(BASELINE_COUNTS)) {
      expect(instByName(group, name)?.count, name).toBe(count);
    }
  });

  it('is deterministic: two builds give identical matrices and instance colours', () => {
    const a = buildCity(generateDemoCity(bbox)).group;
    const b = buildCity(generateDemoCity(bbox)).group;
    for (const name of ['crowns', 'trunks', 'detail-bushes', 'detail-plot-shrubs', 'detail-lane-tufts']) {
      const ia = instByName(a, name)!;
      const ib = instByName(b, name)!;
      expect(Array.from(ia.instanceMatrix.array), name).toEqual(Array.from(ib.instanceMatrix.array));
      expect(Array.from(ia.instanceColor!.array), name).toEqual(Array.from(ib.instanceColor!.array));
    }
  });

  it('crown triangle budgets (19 colour / 111 real, R91) and totals pinned', () => {
    // Realism Round 7 re-pin (Part A): stylised crown 36→23 via the
    // interior-face cull (13 buried faces dropped, silhouette identical);
    // real-mode crown untouched at 180.
    expect(tris(crownGeometry())).toBe(19); // ROUND 91 re-cull
    expect(tris(realCrownGeometry())).toBe(111); // ROUND 91 interior cull
    const { group } = buildCity(generateDemoCity(bbox));
    // Completeness Round: bridge decks at the demo river crossings
    // (+448 tris in the elevated mesh) plus the re-baselined tree
    // counts above (flyover now elevated, mask/roadside rows skip it).
    // Animation Round 2 re-baseline (+8,704): parked/detail vehicles now
    // use the wheeled vehicleGeometry — buses 26×128 + cars 22×128 +
    // motorcycles 40×64. Vegetation counts themselves are unchanged.
    // Animation Round 3 re-baseline (+368): waterway ribbons densified
    // near data road crossings so the baked bridge-pier foam localises
    // (demo river: +184 ribbon segments × 2 tris). Vegetation unchanged.
    // Vehicle Round 1 re-baseline (+2,544): parked/detail vehicle geometry
    // only — side wheels drop the hidden inner cap (−8/wheel) and plates
    // become quads, funding bumpers/mirrors; parked bikes/scooters gain a
    // grounding wheel-line box (+12 each). Vegetation counts unchanged.
    // Quality Round 2 re-baseline (−22,458): low-value geometry trimmed —
    // lamp bulbs 20→8 tris, rocks 20→8, bins 36→25, dishes 30→15, tanks
    // 24→20, parked scooters 72→60, parked bikes 48→36. Vegetation counts
    // and crown budgets unchanged.
    // Vehicle Round 2 re-baseline (+348): parked/detail vehicles only —
    // bus roof AC pods (26 × +10) and car antenna fins (22 × +4) in the
    // POI detail sets. Vegetation counts and crown budgets unchanged.
    // Vehicle Completion re-baseline (+1,680): parked/detail vehicles
    // only — POI buses 26 × +32 (interior benches), POI cars 22 × +24
    // (mirrors + interior), POI motorcycles 40 × +8 (mirror fins).
    // Vegetation counts and crown budgets unchanged.
    // Realism Round 4 re-baseline (+968): dashed lane dividers on the demo's
    // 4+ lane roads (two 6-lane primaries + the 4-lane motorway) in the
    // existing markings mesh. Vegetation counts and crown budgets unchanged.
    // Realism Round 5 re-baseline (+258): demo infrastructure fixture —
    // 3 lattice towers (168) + 2 wire spans (48) + 7 wall/fence segments
    // (42) in the new merged 'infrastructure' mesh. Vegetation unchanged.
    // Realism Round 6 re-baseline (−6,848): Part A budget freeing —
    // 3-sided trunks (−2/tree), slimmer lamp posts/arms, moto leg fins
    // in the parked sets. Crowns and vegetation counts unchanged.
    // Realism Round 7 re-baseline (−23,582 stylised / −1,404 real):
    // Part A budget freeing — crown interior-face cull (−13 × 1,706 demo
    // crowns = −22,178, stylised only; real crown unchanged), lamp poles
    // 4→3 sides (−2 × 510 demo lamps = −1,020), car/bus/truck wheel caps
    // 8→6 segs in the parked/detail sets (−8 × (26 buses + 22 cars) =
    // −384). Vegetation counts and all positions unchanged.
    expect(unculledTris(group)).toBe(656757); // MERGE re-baseline (+14,376): Pradip Terai palms/compound walls/gates + FWU demo geometry from main // REALISM R91 re-baseline (-8,210): crown 23->19 tris interior re-cull + lane tuft blades 8->5 tris, banana/bamboo profiles transform-only; REALISM R90 re-baseline (+206,654): lofted parked-car variants/bikes/scooters/buses in demo detail chunks (detail-LOD culled at bench framing; bench gate held via moto/tempu near/far LOD); AREA-006 Round 75 re-baseline (+2,512): campus/maidan edge kerbs/benches/wall-gate at demo barrier endpoints + edge stones/shrubs/grass/trees merged into detail-residential-blocks in demo (12 kerbs, 8 benches, 2 walls/gates, 24 stones, 12 shrubs/grass, 4 trees; no new draw call); AREA-010 Round 72 re-baseline (+3,848): fields/rural-south bund crests + bund stones/shrubs/grass/corner trees merged into detail-residential-blocks in demo (30 bund segments, caps saturated scatter; no new draw call); AREA-007 Round 71 re-baseline (+4,452): NH01 corridor verge micro-detail merged into detail-mahendra-highway in demo (plain route markers/B/W kerbs/verge stones/shoulder shrubs+grass/corner trees, caps saturated; no new draw call); Overhaul Phase 1 re-baseline (+30,400): city-wide micro-scatter in the small-detail LOD tier (1,800 micro-stones x8 + 1,000 micro-litter discs x10 + 1,200 micro-tufts x5, caps saturated in demo; bench framing hides the tier, bench unchanged); MAH-016: +15,044 (riverfront mesh in demo — piers/parapets/groynes/bank stones/plain sign/planting/corner trees — plus OR'd street/power density inside the 420 m disc); MAH-015 signboards+planting extension: +2,344 (refined direction sign, 2 route markers, canal-bank/verge shrubs+grass, corner trees in demo); MAH-015: +2,416 (canal-bridge mesh in demo — parapets/wing walls/kerbs/sign/floodlight/apron/piles/bank stones); Completion R3: +5,864 (parked-car variants + door panels; noon bench unaffected — parked cars cull at bench framing)
    const realism = new Realism({} as THREE.WebGLRenderer);
    realism.apply(group);
    expect(unculledTris(group)).toBe(813709) // MERGE re-baseline (+14,376, same main Terai/FWU geometry as colour total) /* REALISM R91 re-baseline (-119,100): real crown 180->111 tris interior cull + colour-side crown/tuft reclaim; REALISM R90 re-baseline (+206,654, same lofted parked/detail vehicles as colour total); AREA-006 Round 75 re-baseline (+2,512): campus/maidan edge kerbs/benches/wall-gate at demo barrier endpoints + edge stones/shrubs/grass/trees merged into detail-residential-blocks in demo (12 kerbs, 8 benches, 2 walls/gates, 24 stones, 12 shrubs/grass, 4 trees; no new draw call); AREA-010 Round 72 re-baseline (+3,848): fields/rural-south bund crests + bund stones/shrubs/grass/corner trees merged into detail-residential-blocks in demo (30 bund segments, caps saturated scatter; no new draw call); AREA-007 Round 71 re-baseline (+4,452): NH01 corridor verge micro-detail merged into detail-mahendra-highway in demo (plain route markers/B/W kerbs/verge stones/shoulder shrubs+grass/corner trees, caps saturated; no new draw call); Overhaul Phase 1 re-baseline (+30,400): city-wide micro-scatter in the small-detail LOD tier (1,800 micro-stones x8 + 1,000 micro-litter discs x10 + 1,200 micro-tufts x5, caps saturated in demo; bench framing hides the tier, bench unchanged); MAH-016: +15,044 (riverfront mesh in demo — piers/parapets/groynes/bank stones/plain sign/planting/corner trees — plus OR'd street/power density inside the 420 m disc); MAH-015 signboards+planting extension: +2,344 (same delta as colour total); MAH-015: +2,416 demo canal-bridge mesh (same delta as colour total) */; // Completion R3: +5,864 (parked-car variants + door panels)
    realism.restore();
    expect(unculledTris(group)).toBe(656757); // MERGE re-baseline (+14,376): Pradip Terai palms/compound walls/gates + FWU demo geometry from main // REALISM R91 re-baseline (-8,210): crown 23->19 tris interior re-cull + lane tuft blades 8->5 tris, banana/bamboo profiles transform-only; REALISM R90 re-baseline (+206,654): lofted parked-car variants/bikes/scooters/buses in demo detail chunks (detail-LOD culled at bench framing; bench gate held via moto/tempu near/far LOD); AREA-006 Round 75 re-baseline (+2,512): campus/maidan edge kerbs/benches/wall-gate at demo barrier endpoints + edge stones/shrubs/grass/trees merged into detail-residential-blocks in demo (12 kerbs, 8 benches, 2 walls/gates, 24 stones, 12 shrubs/grass, 4 trees; no new draw call); AREA-010 Round 72 re-baseline (+3,848): fields/rural-south bund crests + bund stones/shrubs/grass/corner trees merged into detail-residential-blocks in demo (30 bund segments, caps saturated scatter; no new draw call); AREA-007 Round 71 re-baseline (+4,452): NH01 corridor verge micro-detail merged into detail-mahendra-highway in demo (plain route markers/B/W kerbs/verge stones/shoulder shrubs+grass/corner trees, caps saturated; no new draw call); Overhaul Phase 1 re-baseline (+30,400): city-wide micro-scatter in the small-detail LOD tier (1,800 micro-stones x8 + 1,000 micro-litter discs x10 + 1,200 micro-tufts x5, caps saturated in demo; bench framing hides the tier, bench unchanged); MAH-016: +15,044 (riverfront mesh in demo — piers/parapets/groynes/bank stones/plain sign/planting/corner trees — plus OR'd street/power density inside the 420 m disc); MAH-015 signboards+planting extension: +2,344 (refined direction sign, 2 route markers, canal-bank/verge shrubs+grass, corner trees in demo); MAH-015: +2,416 (canal-bridge mesh in demo — parapets/wing walls/kerbs/sign/floodlight/apron/piles/bank stones); Completion R3: +5,864 (parked-car variants + door panels; noon bench unaffected — parked cars cull at bench framing)
  });
});

describe('VEGETATION ROUND 1 — stylised foliage/bark patches', () => {
  it('crowns carry foliage tone chained after sway; trunks carry bark tone', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const crownMat = (group.getObjectByName('crowns') as THREE.Mesh).material as THREE.Material;
    expect(crownMat.userData.foliageTone).toBe(1);
    expect(crownMat.userData.foliageBase).toBe(2.2);
    expect(crownMat.userData.foliageGrad).toBe(0.35);
    const cs = compile(crownMat);
    expect(cs.vertexShader).toContain('swayW'); // Animation R1 sway preserved
    expect(cs.vertexShader).toContain('vFolWorld');
    expect(cs.fragmentShader).toContain('folClump');
    expect(cs.vertexShader).toContain('instanceMatrix[3].xz'); // per-instance hash input

    const trunkMat = (group.getObjectByName('trunks') as THREE.Mesh).material as THREE.Material;
    expect(trunkMat.userData.barkTone).toBe(1);
    const ts = compile(trunkMat);
    expect(ts.fragmentShader).toContain('barkFiss');
    expect(ts.fragmentShader).toContain('vBarkLocal');
  });

  it('bushes, plot shrubs and tufts carry foliage tone with full gradient', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    for (const name of ['detail-bushes', 'detail-plot-shrubs', 'detail-lane-tufts']) {
      const mat = (group.getObjectByName(name) as THREE.Mesh).material as THREE.Material;
      expect(mat.userData.foliageTone, name).toBe(1);
      expect(mat.userData.foliageGrad, name).toBe(name === 'detail-lane-tufts' ? 0.6 : 1); // R91 blade tufts: baked gradient + gentler shader dose
      const s = compile(mat);
      expect(s.fragmentShader, name).toContain('folClump');
      expect(s.vertexShader, name).toContain('swayW');
    }
  });

  it('patchFoliageTone is idempotent and ground append adds no uniforms', () => {
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    patchFoliageTone(mat, -0.55, 1.1, 1, 1);
    const key1 = mat.customProgramCacheKey();
    patchFoliageTone(mat, -0.55, 1.1, 1, 1);
    expect(mat.customProgramCacheKey()).toBe(key1);

    const ground = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchGroundTone(ground);
    const s = compile(ground);
    expect(s.fragmentShader).toContain('vegBlade');
    expect(s.fragmentShader).toContain('vegWorn');
    expect(s.fragmentShader).toContain('scrubMask');
    expect(s.fragmentShader).toContain('dampM'); // Round 3 moisture still there
    // REALISM ROUND 3 re-pin: only the three contact-AO uniforms
    // (groundAO.ts, serialize-safe — recreated on deserialize) may
    // ride along; no other uniforms. REALISM ROUND 7 re-pin: the
    // three water-damp uniforms (same pattern/lifecycle) join them.
    // REALISM ROUND 10 re-pin: the shared uGroundAOSun sun-stretch
    // uniform (groundAO.ts) joins them too.
    expect(Object.keys(s.uniforms).sort()).toEqual(['uFirefly', 'uGlitterAmt', 'uGroundAO', 'uGroundAOBounds', 'uGroundAOStrength', 'uGroundAOSun', 'uMist', 'uTime', 'uWaterDamp', 'uWaterDampBounds', 'uWaterDampStrength', 'uWet', 'uWind'] /* ROUND 148 re-pin: shared uWind joins (phanta grass sway, serialize-safe) */);
  });

  it('serialize round-trip re-applies foliage and bark patches', () => {
    const built = buildCity(generateDemoCity(bbox));
    const { objects } = serializeObject(built.group);
    const g = deserializeObjects(structuredClone(objects));
    const crowns = g.getObjectByName('crowns') as THREE.InstancedMesh;
    expect(crowns.count).toBe(BASELINE_COUNTS.crowns);
    expect(compile(crowns.material as THREE.Material).fragmentShader).toContain('folClump');
    const trunks = g.getObjectByName('trunks') as THREE.Mesh;
    expect(compile(trunks.material as THREE.Material).fragmentShader).toContain('barkFiss');
    const bushes = g.getObjectByName('detail-bushes') as THREE.Mesh;
    expect(compile(bushes.material as THREE.Material).fragmentShader).toContain('folClump');
    const tufts = g.getObjectByName('detail-lane-tufts') as THREE.Mesh;
    expect(compile(tufts.material as THREE.Material).fragmentShader).toContain('folClump');
  });
});

describe('VEGETATION ROUND 1 — scrub mask clearance', () => {
  const forest = new THREE.Color('#639f4b');
  const dist = (a: THREE.Color, b: THREE.Color) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

  it('field season tints stay clear of the scrub (forest) mask', () => {
    for (let i = 0; i < 500; i++) {
      expect(dist(fieldTint(`way/${i}`), forest)).toBeGreaterThan(0.05);
    }
  });

  it('other ground colours stay clear of the scrub mask', () => {
    for (const hex of ['#82bf5f', '#96c96e', '#e2d8c2', '#a2ba6c', '#ded0ac', '#c9b088', '#a8895e', '#d9c9a3', '#8a7a5c', '#c8a878', '#54a0d2', '#b9b4aa']) {
      expect(dist(new THREE.Color(hex), forest), hex).toBeGreaterThan(0.05);
    }
    expect(dist(forest, forest)).toBe(0); // forest areas themselves match exactly
  });
});

describe('VEGETATION ROUND 1 — realistic view surfaces', () => {
  it('crowns get foliage with sway restored and per-tree hash', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const realism = new Realism({} as THREE.WebGLRenderer);
    realism.apply(group);
    const crowns = group.getObjectByName('crowns') as THREE.Mesh;
    const s = compile(crowns.material as THREE.Material);
    expect(s.vertexShader).toContain('swayW'); // sway re-application works again
    expect(s.vertexShader).toContain('vFolHash');
    expect(s.fragmentShader).toContain('sparkle');
    expect(s.fragmentShader).toContain('vFolHash');
    realism.restore();
  });

  it('bushes/shrubs/tufts are foliage (not concrete) with sway; patches/soil mapped', () => {
    const { group } = buildCity(generateDemoCity(bbox));
    const realism = new Realism({} as THREE.WebGLRenderer);
    realism.apply(group);
    for (const name of ['detail-bushes', 'detail-plot-shrubs', 'detail-lane-tufts']) {
      const s = compile((group.getObjectByName(name) as THREE.Mesh).material as THREE.Material);
      expect(s.fragmentShader, name).toContain('sparkle'); // foliage surface
      expect(s.fragmentShader, name).not.toContain('abs(vWNormal.y) < 0.5'); // not concrete rain streaks
      expect(s.vertexShader, name).toContain('swayW');
    }
    const patches = compile((group.getObjectByName('detail-grass-patches') as THREE.Mesh).material as THREE.Material);
    expect(patches.fragmentShader).toContain('scrubMask'); // greens surface
    const soil = compile((group.getObjectByName('detail-plot-soil') as THREE.Mesh).material as THREE.Material);
    expect(soil.fragmentShader).toContain('0.36, 0.33, 0.27'); // soil surface
    const trunks = compile((group.getObjectByName('trunks') as THREE.Mesh).material as THREE.Material);
    expect(trunks.fragmentShader).toContain('fiss'); // upgraded bark surface
    const greens = compile((group.getObjectByName('greens') as THREE.Mesh).material as THREE.Material);
    expect(greens.fragmentShader).toContain('scrubMask');
    expect(greens.fragmentShader).toContain('fieldM');
    realism.restore();
  });
});
