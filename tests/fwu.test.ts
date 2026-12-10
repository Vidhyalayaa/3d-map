import { describe, expect, it } from 'vitest';
import { LocalProjection } from '../src/geo/projection';
import { buildFwu, FWU_CENTER, FWU_DETAIL17, FWU_GATE_ENG_PHOTO, FWU_LANDCOVER, FWU_LATEST18, FWU_LAYOUT, FWU_MAXZOOM, FWU_SCENES, FWU_SIGNS, FWU_SIZE_M, fwuInBBox } from '../src/scene/fwu';

const fwuBBox = { south: 28.948, west: 80.170, north: 28.962, east: 80.186 };
const hanoiBBox = { south: 20.9992, west: 105.8152, north: 21.0068, east: 105.8238 };

describe('Far Western University monument', () => {
  it('only builds when the bbox covers the real campus centre', () => {
    expect(fwuInBBox(fwuBBox)).toBe(true);
    expect(fwuInBBox(hanoiBBox)).toBe(false);
    expect(buildFwu(new LocalProjection(hanoiBBox), hanoiBBox)).toBeNull();
  });

  it('places the campus at its real projected location, ~600x340 m', () => {
    const proj = new LocalProjection(fwuBBox);
    const g = buildFwu(proj, fwuBBox)!;
    expect(g.name).toBe('far-western-university');
    const [x, z] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
    expect(g.position.x).toBeCloseTo(x, 6);
    expect(g.position.z).toBeCloseTo(z, 6);
    expect(FWU_SIZE_M).toEqual({ width: 600, depth: 340 });
  });

  it('contains the full hero set: buildings, fields, gate garden, instanced trees', () => {
    const g = buildFwu(new LocalProjection(fwuBBox), fwuBBox)!;
    let meshes = 0, instanced = 0, treeInstances = 0;
    g.traverse((o) => {
      const m = o as { isMesh?: boolean; isInstancedMesh?: boolean; count?: number };
      if (m.isMesh) meshes++;
      if (m.isInstancedMesh) { instanced++; treeInstances += m.count ?? 0; }
    });
    expect(meshes).toBeGreaterThan(40);
    expect(meshes).toBeLessThan(260); // merged static geometry, was ~2,186 draw calls
    expect(g.getObjectByName('detail-fwu')).toBeTruthy(); // LOD detail tier
    expect(instanced).toBe(3); // trunks, crowns, poplars
    expect(treeInstances).toBeGreaterThan(180);
  });
  it('8-angle layout: library NE of Management, triangular garden, dark-blue link, exact wall corners', () => {
    const { management: mgmt, centralLibrary: lib, gateGarden: garden, engineeringLink: link } = FWU_LAYOUT;
    // Small blue-roofed Central Library north-east of Management, not west.
    expect(lib.x).toBeGreaterThan(mgmt.x + mgmt.w / 2);
    expect(lib.z).toBeLessThan(mgmt.z - mgmt.d / 2);
    expect(lib.w).toBeLessThan(mgmt.w);
    expect(lib.roof).toBe('#2563a8');
    // Triangular garden: apex north of a horizontal base, non-zero area.
    expect(garden.apex[1]).toBeLessThan(garden.southwest[1]);
    expect(garden.southwest[1]).toBe(garden.southeast[1]);
    const area = Math.abs((garden.southeast[0] - garden.southwest[0]) * (garden.apex[1] - garden.southwest[1])) / 2;
    expect(area).toBe(1008);
    // Engineering link roof is dark blue, distinct from grey wings.
    expect(link.roof).toBe('#0d2b47');
    // Exact wall corners.
    expect(FWU_LAYOUT.engineeringWallCorners).toEqual([[-26, 61], [116, 61], [116, 175], [-26, 175]]);
    expect(FWU_LAYOUT.campusWallCorners).toEqual([[-298, -163], [298, -163], [298, 168], [-298, 168]]);
    expect(FWU_LAYOUT.libraryCompoundCorners).toEqual([[-140, 82], [-38, 82], [-38, 148], [-140, 148]]);
  });

  it('sign text is the exact photo wording', () => {
    // Updated gate both faces: English; navy/gold Devanagari was older.
    expect(FWU_SIGNS.gateArch).toEqual([
      'FAR WESTERN UNIVERSITY', 'CENTRAL CAMPUS', 'MAHENDRANAGAR, KANCHANPUR', 'WELCOME',
    ]);
    expect(FWU_SIGNS.gatePillars).toEqual(['WELCOME', 'स्वागतम्']);
    // Inside face is separate English lettering, verbatim.
    expect(FWU_SIGNS.gateArchInside).toEqual([
      'FAR WESTERN UNIVERSITY', 'CENTRAL CAMPUS', 'MAHENDRANAGAR, KANCHANPUR', 'THANKS FOR VISIT',
    ]);
    expect(FWU_SIGNS.library).toEqual(['LIBRARY', 'केन्द्रीय पुस्तकालय']);
  });

  it('max-zoom photo detail set is present', () => {
    expect(FWU_MAXZOOM.gateUpdatedSameBothFaces).toBe(true);
    expect(FWU_MAXZOOM.gateOldNavyGold).toBe('reference-only');
    expect(FWU_SIGNS.gateArch.slice(0, 3)).toEqual(FWU_SIGNS.gateArchInside.slice(0, 3));
    expect(FWU_MAXZOOM).toMatchObject({ gateUpdatedSameBothFaces: true, kalashBases: 2, scrollCurls: 8, engineeringFins: 17, acFanGrilles: 8, parapetSlab: true, libraryChainLink: true, managementFlag: true });
    expect(FWU_MAXZOOM.glassGrid).toEqual([5, 4]);
  });

  it('every-scene small-plant/detail pass is present, generic forms only', () => {
    expect(FWU_SCENES).toMatchObject({
      gateGardenPlots: 2, gateRoundShrubs: 10, guardBuildingDetail: true,
      engineeringSaplings: 12, engineeringBareWestYard: true, leaflessSwTrees: 3,
      managementCylindricalShrubs: 8, uBlockHedgeShrubs: 10,
      siddhanathWallSegments: 6, siddhanathWhiteShed: true, siddhanathOrangeSeShed: true,
      centreFieldPatches: 36, centreFieldWeedTufts: 48, centreFieldStones: 28, slenderTrees: 10,
      eastGreySheds: 2, eastDitch: true, herringbonePavers: 72, redFlowerRows: 2,
      entrancePots: 12, untrimmedFacadeShrubs: 16, utilityPoles: 15,
    });
    // No invented species/drums/goalposts in the scene manifest.
    expect(Object.keys(FWU_SCENES).join(' ')).not.toMatch(/species|drum|goalpost/i);
  });

  it('inside-gate + Engineering photo pass is present', () => {
    expect(FWU_GATE_ENG_PHOTO).toMatchObject({
      gateInsideFace: 'light-sky-blue-brick', gateOutsideFace: 'light-sky-blue-brick',
      pillarRedFlowers: 2, pillarGoldStars: 2, pillarDarkCircles: 2,
      kalashPaintedGreenOrange: 2, nepalFlagRightPillar: true,
      silverScrollGatesOpenInward: 2, guardHouse: 'white-dark-blue-roof',
      engineeringTurquoise: 'muted-edited-photo-caution',
      engineeringSecondGlassLeftWing: true, engineeringBackPlainFins: true,
      engineeringBackSparseWindows: 6, entranceWideSteps: true,
      stainlessRailingBallFinials: 6, entranceRamp: true, brickPaving: true,
      motorcycles: 3,
    });
  });

  it('commit-17 close-detail pass is present, updated gate kept both faces', () => {
    expect(FWU_DETAIL17).toMatchObject({
      gateUpdatedSameBothFaces: true, gateOldNavyGold: 'reference-only',
      engineeringMarbleSteps: 5, engineeringMarbleVeins: 15,
      engineeringGlassAluminiumDoorsOpenInward: 2,
      engineeringTurquoiseSquarePillars: 2, engineeringRecessedNiches: 8,
      engineeringGreyInterlockingPavers: 40, engineeringFacadeWires: 4,
      libraryCourtyardMotorcycles: 1,
      managementLawnBarePatches: 10, managementLawnWeedTufts: 18,
      managementLawnStones: 12, fieldExtraBarePatches: 14,
      fieldExtraWeedTufts: 24, fieldExtraStones: 16,
      roundShrubsRedFlowers: 12,
    });
    // Gate faces stay the updated sky-blue English version, not navy/gold.
    expect(FWU_GATE_ENG_PHOTO.gateOutsideFace).toBe('light-sky-blue-brick');
    expect(FWU_GATE_ENG_PHOTO.gateInsideFace).toBe('light-sky-blue-brick');
  });

  it('commit-18 latest-photo pass, photo-date rule recorded', () => {
    expect(FWU_LATEST18).toMatchObject({
      photoDateRule: 'latest-2025-2026-only-older-excluded',
      gateUpdatedSameBothFaces: true, gateOldNavyGold: 'reference-only',
      corridorBuildingStoreys: 2, corridorBluePillars: 14,
      corridorCreamWalls: true, corridorBalconyRailPosts: 27,
      corridorConicalTrees: 9, corridorBrickPathPavers: 36,
      redRoofBuilding: true, redRoofBroadleafCrowns: 3,
      guardHouseBrickUpperWall: true, guardHouseBlueRoof: true,
      nepalFlagsArchAndPillars: 3, gatePinkRedRosettePetals: 32,
    });
    expect(FWU_GATE_ENG_PHOTO.gateOutsideFace).toBe('light-sky-blue-brick');
  });

  it('landcover fractions are the sampled WorldCover values and sum to ~1', () => {
    const sum = FWU_LANDCOVER.tree + FWU_LANDCOVER.grass + FWU_LANDCOVER.cropland
      + FWU_LANDCOVER.built + FWU_LANDCOVER.bare;
    expect(sum).toBeCloseTo(0.999, 2);
    expect(FWU_LANDCOVER.tree).toBeGreaterThan(FWU_LANDCOVER.built * 5);
  });
});
