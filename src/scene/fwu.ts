import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BBox } from '../data/types';
import type { LocalProjection } from '../geo/projection';

/**
 * Far Western University hero monument, hand-modelled from Google Earth
 * reference (docs/realism-2026-12-10/FWU-REFERENCE.md, imagery 17 Jan 2025).
 * Local metres relative to campus centre: x east, z south. Buildings sit in
 * the southern strip; open dry fields dominate the north, as in the imagery.
 * Storeys/windows are approximate — tilted satellite cannot resolve them.
 */
export const FWU_CENTER = { lat: 28.9548, lon: 80.1777 };
export const FWU_SIZE_M = { width: 600, depth: 340 };
/** ESA WorldCover 10m 2021 v200 tile N27E078, pixels sampled 10 Dec 2026
 * over campus bbox (2812 px): tree .584 grass .153 cropland .187 built .073
 * bare .002. Sentinel-2 L2A S2A_44RMT_20261208: NDVI mean .49, >0.3 on
 * 93.9% of campus pixels. Ground/tree density below follows these real
 * fractions, not synthetic guess. */
export const FWU_LANDCOVER = { tree: 0.584, grass: 0.153, cropland: 0.187, built: 0.073, bare: 0.002, ndviMean: 0.49 };

/** Layout corrections from the 8-angle close pass (local metres: x east,
 * z south). Central Library is the small blue-roofed block north-east of
 * Management, the entrance garden is triangular, Engineering's connecting
 * link carries a dark-blue roof, and wall corners land on these exact
 * coordinates rather than approximately meeting. */
export const FWU_LAYOUT = {
  management: { x: -100, z: 122, w: 50, d: 21, h: 9.6 }, // scale audit: 3 floors, not 56x25x12 bank-like
  centralLibrary: { x: -60, z: 96, w: 22, d: 12, h: 7.2, roof: '#2563a8' },
  libraryCompoundCorners: [[-140, 82], [-38, 82], [-38, 148], [-140, 148]],
  gateGarden: { apex: [30, -92], southwest: [6, -50], southeast: [54, -50] },
  engineeringLink: { x: 35, z: 106, w: 42, d: 7, h: 9.6, roof: '#0d2b47' },
  engineeringWallCorners: [[-26, 61], [116, 61], [116, 175], [-26, 175]],
  campusWallCorners: [[-298, -163], [298, -163], [298, 168], [-298, 168]],
  gate: { x: 30, z: -163, gapWest: 22.4, gapEast: 37.6, approachX: 30 },
} as const;

/** User correction 10 Dec 2026: gate must sit ON the main entrance road
 * junction, joined to the road — modelled gate stood ~80 m ahead (north)
 * of the real entrance. Whole hero group shifts so gate local (30,-163)
 * lands on the verified entrance pin 28.9555481, 80.1777107. */
export const FWU_OFFSET = { x: -29, z: 80 } as const;
export const FWU_GATE_REAL = { lat: 28.9555481, lon: 80.1777107 } as const;
/** Hero-modelled blocks (local rects). ONLY original/OSM buildings whose
 * centroid falls in one of these are duplicates and may be dropped;
 * every other original building inside campus stays (user correction). */
export const FWU_HERO_RECTS: readonly (readonly [number, number, number, number])[] = [
  [-268, 85, -182, 141],   // Sudhurpaschim U-block
  [-126, 110, -74, 134],   // Faculty of Management
  [-71, 90, -49, 102],     // Central Library
  [-38, 49, 128, 187],     // Engineering compound + 12 m (close generic crowd)
  [250, -48, 274, 42],     // east orange/blue pair
  [-277, 146, -220, 164],  // south-west pair
];
/** User correction 10 Dec 2026 (authoritative): gate goes straight to
 * the road, NO building in front of the gate. Clear generic/original
 * buildings from the outside approach + inside drive corridor. The
 * Nepal Rastra Bank-like block (Management/Library) is INSIDE the gate
 * perimeter (local z~122, hero rect above), never outside/front. */
export const FWU_GATE_CLEAR_RECTS: readonly (readonly [number, number, number, number])[] = [
  [0, -240, 60, -163],   // outside front of gate: approach + junction mouth
  [16, -163, 44, -88],   // inside drive corridor, gate straight south
];
export const FWU_NRB_LIKE_INSIDE_PERIMETER = true;
export const FWU_FIX20 = { gateOnRoadJunction: true, gateOffset: FWU_OFFSET, originalBuildingsKept: true } as const;
/** Scale audit 10 Dec 2026 (user: NRB-like block too large): Management
 * was 56x25 m, 12 m + 12.5 m blue end towers (4 floors) — the bank-like
 * mass. Photos show 3 storeys. Now 50x21x9.6, ends 9.9. U-block
 * 80x18x10 -> 72x16x8.8. Engineering 12/11 m -> 10.2 (3 floors+parapet).
 * East pair/red-roof/guard house already 2-storey scale, unchanged. */
export const FWU_SCALE_AUDIT = { management: [50, 21, 9.6], managementEndsH: 9.9, uBlockSouth: [72, 16, 8.8], engineeringH: 10.2, maxHeroH: 10.2, campusOriginalHeightCapM: 11 } as const;

/** Exact sign text read from uploaded place photos (front view). Rendered
 * as canvas textures in the browser; headless/test runs fall back to motif
 * bands, with these strings kept verbatim here and in FWU-REFERENCE.md. */
export const FWU_SIGNS = {
  // UPDATED gate (user correction 10 Dec 2026): same light sky-blue brick
  // and English lettering on BOTH faces. The navy/gold Devanagari arch was
  // the OLDER gate — historical reference only, not modelled as current.
  gateArch: ['FAR WESTERN UNIVERSITY', 'CENTRAL CAMPUS', 'MAHENDRANAGAR, KANCHANPUR', 'WELCOME'],
  // Inside (south, campus-facing) face: same colours, verbatim
  // "THANKS FOR VISIT" as the fourth line.
  gateArchInside: ['FAR WESTERN UNIVERSITY', 'CENTRAL CAMPUS', 'MAHENDRANAGAR, KANCHANPUR', 'THANKS FOR VISIT'],
  gatePillars: ['WELCOME', 'स्वागतम्'],
  library: ['LIBRARY', 'केन्द्रीय पुस्तकालय'],
} as const;

export const FWU_MAXZOOM = {
  gateUpdatedSameBothFaces: true, gateOldNavyGold: 'reference-only', kalashBases: 2, scrollCurls: 8,
  engineeringFins: 17, glassGrid: [5, 4], acFanGrilles: 8, parapetSlab: true,
  libraryChainLink: true, libraryHedges: 2, managementCones: 9, managementFlag: true,
} as const;

/** Every-scene small-plant/detail pass (zoomed scene-by-scene reference).
 * Generic forms only: no species, drums or goalposts are claimed where the
 * imagery/photos cannot identify them. */
export const FWU_SCENES = {
  gateGardenPlots: 2, gateRoundShrubs: 10, guardBuildingDetail: true,
  engineeringSaplings: 12, engineeringBareWestYard: true, leaflessSwTrees: 3,
  managementCylindricalShrubs: 8, uBlockHedgeShrubs: 10,
  siddhanathWallSegments: 6, siddhanathWhiteShed: true, siddhanathOrangeSeShed: true,
  centreFieldPatches: 36, centreFieldWeedTufts: 48, centreFieldStones: 28, slenderTrees: 10,
  eastGreySheds: 2, eastDitch: true, herringbonePavers: 72, redFlowerRows: 2,
  entrancePots: 12, wallTufts: 78, untrimmedFacadeShrubs: 16,
  utilityPoles: 15, southDitchWaterSegments: 8,
} as const;

/** Inside-gate + Engineering uploaded-photo pass. Engineering photo colours
 * look edited/saturated, so turquoise is modelled muted, not photo-bright. */
export const FWU_GATE_ENG_PHOTO = {
  gateInsideFace: 'light-sky-blue-brick', gateOutsideFace: 'light-sky-blue-brick',
  pillarRedFlowers: 2, pillarGoldStars: 2, pillarDarkCircles: 2,
  kalashPaintedGreenOrange: 2, nepalFlagRightPillar: true,
  silverScrollGatesOpenInward: 2, guardHouse: 'white-dark-blue-roof',
  engineeringTurquoise: 'muted-edited-photo-caution',
  engineeringSecondGlassLeftWing: true, engineeringBackPlainFins: true,
  engineeringBackSparseWindows: 6, entranceWideSteps: true,
  stainlessRailingBallFinials: 6, entranceRamp: true, brickPaving: true,
  motorcycles: 3,
} as const;

/** Commit-17 close-detail pass: Engineering entrance materials/doors,
 * Library courtyard scale cue, and patchy Management/field lawns. The
 * UPDATED gate remains sky-blue on both faces; the older navy gate is
 * reference-only and is not reintroduced here. */
export const FWU_DETAIL17 = {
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
} as const;

/** Commit-18 latest-photo pass (Dec 2026 photo). PHOTO-DATE RULE (user,
 * 10 Dec 2026): analyse which image is LATEST — model from 2025-2026
 * photos only; older uploaded images (pre-completion, old gate) are
 * excluded as current-state evidence, kept as history only. Updated gate
 * stays sky-blue on both faces. */
export const FWU_LATEST18 = {
  photoDateRule: 'latest-2025-2026-only-older-excluded',
  gateUpdatedSameBothFaces: true, gateOldNavyGold: 'reference-only',
  corridorBuildingRemoved: true, corridorBuildingStoreys: 0,
  redRoofBuilding: true, redRoofBroadleafCrowns: 3,
  guardHouseBrickUpperWall: true, guardHouseBlueRoof: true,
  nepalFlagsArchAndPillars: 3, gatePinkRedRosettePetals: 32,
} as const;

/** Commit-19 preview-audit fix: fake long corridor building removed;
 * updated sky-blue gate verified exactly in the north-wall entry gap
 * (x 22.4-37.6, centre 30, z -163), approach road connected straight
 * into the gate drive, north tree row cleared wider around the entry
 * so the gate/sign are not occluded. No old navy gate geometry. */
export const FWU_FIX19 = {
  corridorBuildingRemoved: true, gateX: 30, gateZ: -163,
  gateGap: [22.4, 37.6], gateCentredInGap: true,
  approachRoadAlignedX: 30, approachRoadConnectsGate: true,
  northTreeClearHalfWidthM: 22, gateSkyBlueBothFaces: true,
  redRoofKeptPhotoVerified: true, guardHouseKeptPhotoVerified: true,
} as const;

/** Gate-detail pass (user 10 Dec 2026 evening: movable confirmed, gate
 * detailing not good enough). Both faces stay light sky-blue brick with
 * exact text (outside WELCOME / inside THANKS FOR VISIT); older navy/gold
 * gate remains reference-only. All added parts reuse existing material
 * buckets so mergeStatic draw calls stay under the 260 bound. */
export const FWU_GATE_DETAIL = {
  gateSkyBlueBothFaces: true, gateOldNavyGold: 'reference-only',
  brickTextureJoints: true, brickMortarContrast: true,
  pillarSteppedCaps: 2, pillarPlinths: 2, pillarPilasters: 8,
  archEmblemBothFaces: 2, emblemGoldRing: true, emblemStarSpikes: 16,
  rosetteGoldSpikes: 32, rosetteWhiteDots: 32, rosetteRedCentres: 4,
  kalashLeafCrowns: 2, kalashCoconuts: 2, kalashBands: 2,
  flagClothWave: true, flagPoleFinials: 3,
  leafSpearFinials: 22, leafHingeBarrels: 6, leafDiagonalBraces: 2,
  leafMedallionRings: 2, leafLatchPlates: 2, leafScrollCurls: 16,
  signLetteringDepth: true, signBackingBoards: 6, signBrickCourses: true,
  guardHouseDoor: true, guardHouseWindowFrames: 4, guardHouseEaves: true,
  guardHousePlinth: true, guardHouseStep: true, guardHouseDownpipe: true,
  gateContactShadows: 3, gateWeatheringStreaks: 16, gateBaseGrime: true,
} as const;

export function fwuInBBox(b: BBox): boolean {
  // Overlap, not centre-in-bbox: selecting the gate/entry area (centre
  // outside the picked bbox) must still build the campus, otherwise FWU
  // silently vanishes in exactly the view the user opens first.
  const dLat = FWU_SIZE_M.depth / 2 / 111320;
  const dLon = FWU_SIZE_M.width / 2 / (111320 * Math.cos(FWU_CENTER.lat * Math.PI / 180));
  return FWU_CENTER.lon + dLon >= b.west && FWU_CENTER.lon - dLon <= b.east
    && FWU_CENTER.lat + dLat >= b.south && FWU_CENTER.lat - dLat <= b.north;
}
/** Modelled gate position (local x30,z-163 from FWU_CENTER). Audit note:
 * Maps place pin ~28.95555,80.17771 sits ~80 m south of this modelled
 * north-edge gate; campus depth/centre are approximate, gate is at the
 * modelled north wall gap on the entry drive. */
export const FWU_GATE = { lat: FWU_GATE_REAL.lat, lon: FWU_GATE_REAL.lon };

// ---- Procedural canvas textures (concrete/brick/grass/dirt/roof/plaster/
// foliage). buildCity runs in a worker and serialize.ts only carries
// colour + numeric userData across, so textures are encoded as a numeric
// kind in material.userData and (re)created on the main thread by
// applyFwuTextures(). Flat Lambert colours read as toy plastic; these
// seeded noise/streak/course patterns are what make surfaces read real.
export const FWU_TEX = { plaster: 1, concrete: 2, brick: 3, grass: 4, dirt: 5, roof: 6, foliage: 7 } as const;
type TexKind = keyof typeof FWU_TEX;
const TEX_BY_CODE: TexKind[] = ['plaster', 'plaster', 'concrete', 'brick', 'grass', 'dirt', 'roof', 'foliage'];
function seededRand(seedStr: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; };
}
const texCache = new Map<string, THREE.CanvasTexture>();
function proceduralTexture(_color: string, kind: TexKind): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const key = kind; // neutral modulation map; material colour carries the tint
  const hit = texCache.get(key);
  if (hit) return hit;
  const S = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rnd = seededRand(key);
  // Neutral near-white base: the map only modulates. Colour lives in
  // material.color, so it survives worker serialisation AND the realistic
  // material swap (which copies colour but used to drop the map, leaving
  // every FWU surface white in 'real' mode).
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, S, S);
  // Large soft tonal patches (weathering / uneven paint / dry patches).
  // Radial gradients only: hard-edged ellipses read as oval wallpaper
  // blotches on walls and polka dots on dirt (visual audit 10 Dec 22:57).
  for (let i = 0; i < 22; i++) {
    const x = rnd() * S, y = rnd() * S, r = 26 + rnd() * 64;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rnd() < 0.5;
    grad.addColorStop(0, dark ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.05)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // Fine grain.
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(rnd() * S, rnd() * S, 1.6, 1.6);
  }
  if (kind === 'brick') { // courses + staggered joints + mortar (visible:
    // pale mortar on a near-white modulation map was invisible, gate read
    // as flat painted plastic instead of sky-blue brick)
    for (let row = 0; row < S / 21; row++) // per-brick tonal variation
      for (let x = (row % 2) * 32 - 64; x <= S; x += 64) {
        ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.09)';
        ctx.fillRect(x + 1, row * 21 + 1, 62, 19);
        if (rnd() < 0.3) { ctx.fillStyle = 'rgba(70,60,45,0.20)'; ctx.fillRect(x + 6 + rnd() * 44, row * 21 + 4 + rnd() * 10, 3 + rnd() * 6, 2.5); } // chip/spall
      }
    ctx.strokeStyle = 'rgba(88,78,66,0.50)'; ctx.lineWidth = 2.4;
    for (let y = 0; y <= S; y += 21) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
    for (let row = 0; row < S / 21; row++)
      for (let x = (row % 2) * 32; x <= S; x += 64) { ctx.beginPath(); ctx.moveTo(x, row * 21); ctx.lineTo(x, row * 21 + 21); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1; // mortar top-light
    for (let y = 1.6; y <= S; y += 21) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
  } else if (kind === 'grass' || kind === 'foliage') { // blade/leaf strokes
    for (let i = 0; i < 1500; i++) {
      ctx.strokeStyle = rnd() < 0.45 ? 'rgba(20,45,15,0.35)' : rnd() < 0.5 ? 'rgba(190,205,120,0.28)' : 'rgba(90,120,55,0.35)';
      const x = rnd() * S, y = rnd() * S;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 5, y - 3 - rnd() * 6); ctx.stroke();
    }
  } else if (kind === 'dirt') { // stones + dry cracks
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(120,105,85,0.22)' : 'rgba(235,225,200,0.18)';
      ctx.beginPath(); ctx.ellipse(rnd() * S, rnd() * S, 1 + rnd() * 3.4, 1 + rnd() * 2.2, rnd() * 3, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(90,70,45,0.35)';
    for (let i = 0; i < 22; i++) { const x = rnd() * S, y = rnd() * S; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 46, y + (rnd() - 0.5) * 46); ctx.stroke(); }
  } else if (kind === 'roof') { // sheet seams + rust/stain streaks running down-slope
    ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 2;
    for (let x = 0; x <= S; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke(); }
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = rnd() < 0.4 ? 'rgba(140,80,45,0.16)' : 'rgba(0,0,0,0.13)';
      ctx.fillRect(rnd() * S, rnd() * S * 0.5, 2 + rnd() * 5, 40 + rnd() * 130);
    }
  } else { // plaster/concrete: vertical rain streaks + hairline cracks
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = 'rgba(70,65,55,0.055)';
      ctx.fillRect(rnd() * S, rnd() * S * 0.6, 1 + rnd() * 2.4, 24 + rnd() * 80);
    }
    ctx.strokeStyle = 'rgba(60,55,45,0.22)';
    for (let i = 0; i < 9; i++) { const x = rnd() * S, y = rnd() * S; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 30, y + 18 + rnd() * 40); ctx.stroke(); }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}
/** Infer surface kind from colour when the caller did not specify one. */
function inferKind(color: string): TexKind {
  const c = new THREE.Color(color);
  const { r, g, b } = c;
  if (g > r + 0.04 && g >= b) return 'foliage';
  if (r > 0.45 && r > g + 0.16 && g > b + 0.03) return 'brick';
  if (Math.abs(r - g) < 0.05 && Math.abs(g - b) < 0.06) return 'concrete';
  return 'plaster';
}
const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string, doubleSide = false, kind?: TexKind): THREE.MeshLambertMaterial {
  const k = kind ?? inferKind(color);
  const key = `${color}|${k}${doubleSide ? '|ds' : ''}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
    m.userData.fwuTex = FWU_TEX[k];
    m.userData.fwuTint = new THREE.Color(color).getHex();
    const tex = proceduralTexture(color, k);
    if (tex) m.map = tex;
    mats.set(key, m);
  }
  return m;
}
/** Main-thread texture (re)creation after worker deserialisation: materials
 * arrive with only colour + numeric userData, so rebuild canvas maps (and
 * sign lettering) from the encoded kind/sign id. Safe to call on any group. */
export function applyFwuTextures(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mm of list) {
      const m = mm as THREE.MeshLambertMaterial;
      const signId = m.userData?.fwuSign as number | undefined;
      if (signId) {
        const spec = FWU_SIGN_TEXTURES[signId - 1];
        if (spec && !m.map) { const t = cachedSignTexture(signId, spec); if (t) { m.map = t; m.color.set('#ffffff'); m.needsUpdate = true; } }
        continue;
      }
      const code = m.userData?.fwuTex as number | undefined;
      if (!code || m.map) continue;
      const tint = (m.userData.fwuTint as number | undefined) ?? m.color.getHex();
      const tex = proceduralTexture('#' + tint.toString(16).padStart(6, '0'), TEX_BY_CODE[code] ?? 'plaster');
      if (tex) { m.map = tex; m.color.setHex(tint); m.needsUpdate = true; }
    }
  });
}
const FWU_SIGN_TEXTURES: { lines: readonly string[]; bg: string; fg: string }[] = [
  { lines: FWU_SIGNS.library, bg: '#22384c', fg: '#f2f4f6' },
  { lines: FWU_SIGNS.gateArch, bg: '#a9cfe8', fg: '#10294f' },
  { lines: FWU_SIGNS.gateArchInside, bg: '#a9cfe8', fg: '#10294f' },
  { lines: [...'WELCOME'], bg: '#a9cfe8', fg: '#10294f' },
  { lines: ['स्वा', 'ग', 'तम्'], bg: '#a9cfe8', fg: '#10294f' },
  { lines: ['SCHOOL OF ENGINEERING'], bg: '#5b3a8e', fg: '#f4f2ec' },
];
/** PERF PLAN P1: one canvas texture per sign id for the page lifetime. The
 * signs were redrawn into a fresh 1024-px canvas texture on every call —
 * each FWU tile reload and each realism material swap — and chunk disposal
 * never freed material maps, so they leaked. Six textures, shared and
 * never disposed by chunk eviction (disposeChunkObjects leaves maps alone). */
const SIGN_CACHE = new Map<number, THREE.CanvasTexture>();
function cachedSignTexture(signId: number, spec: { lines: readonly string[]; bg: string; fg: string }): THREE.CanvasTexture | null {
  const hit = SIGN_CACHE.get(signId);
  if (hit) return hit;
  const t = signTexture(spec.lines, spec.bg, spec.fg);
  if (t) SIGN_CACHE.set(signId, t);
  return t;
}
function signTexture(lines: readonly string[], bg: string, fg: string, aspect = 0.24): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = Math.max(96, Math.round(1024 * aspect));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Brick courses behind the lettering: gate signs are painted/raised on
  // sky-blue brick, not on a flat board.
  const rndS = seededRand(bg + lines.join('|'));
  ctx.strokeStyle = 'rgba(70,95,120,0.35)'; ctx.lineWidth = 2;
  for (let y = 0; y <= canvas.height; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
  for (let row = 0; row * 34 <= canvas.height; row++)
    for (let x = (row % 2) * 64; x <= canvas.width; x += 128) { ctx.beginPath(); ctx.moveTo(x, row * 34); ctx.lineTo(x, row * 34 + 34); ctx.stroke(); }
  for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(80,70,55,0.10)'; ctx.fillRect(rndS() * canvas.width, rndS() * canvas.height, 3 + rndS() * 22, 2 + rndS() * 5); } // weathering flecks
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const lineH = canvas.height / lines.length;
  lines.forEach((line, i) => {
    let size = lineH * 0.72;
    ctx.font = `700 ${size}px "Noto Sans Devanagari", sans-serif`;
    const measured = ctx.measureText(line).width;
    if (measured > canvas.width * 0.94) { size *= (canvas.width * 0.94) / measured; ctx.font = `700 ${size}px "Noto Sans Devanagari", sans-serif`; }
    // Lettering depth: stacked extrusion offsets (raised navy letters
    // catching light on top, shadowed side wall below-right).
    for (let d = 6; d >= 1; d--) {
      ctx.fillStyle = d > 3 ? 'rgba(16,28,48,0.90)' : 'rgba(38,62,96,0.90)';
      ctx.fillText(line, canvas.width / 2 + size * 0.012 * d, lineH * (i + 0.5) + size * 0.014 * d);
    }
    ctx.fillStyle = 'rgba(255,246,200,0.65)';
    ctx.fillText(line, canvas.width / 2 - size * 0.018, lineH * (i + 0.5) - size * 0.026);
    ctx.fillStyle = fg;
    ctx.fillText(line, canvas.width / 2, lineH * (i + 0.5));
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

const SKIRT_MAT = new THREE.MeshBasicMaterial({ color: '#2e2a1e', transparent: true, opacity: 0.20, depthWrite: false });
export function buildFwu(proj: LocalProjection, bbox: BBox): THREE.Group | null {
  if (!fwuInBBox(bbox)) return null;
  const [ox, oz] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
  const g = new THREE.Group();
  g.name = 'far-western-university';
  g.position.set(ox + FWU_OFFSET.x, 0, oz + FWU_OFFSET.z); // gate on road junction

  const box = (x: number, z: number, w: number, d: number, h: number, color: string, y = h / 2, ry = 0, kind?: TexKind) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, false, kind));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = h > 1;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const flat = (x: number, z: number, w: number, d: number, color: string, ry = 0, y = 0.06, kind?: TexKind) =>
    box(x, z, w, d, 0.12, color, y, ry, kind ?? (new THREE.Color(color).g > new THREE.Color(color).r ? 'grass' : 'dirt'));
  // Soft elliptical ground patch (dry grass / bare earth): rectangular
  // patches read as a quilt from above and at eye level (visual audit).
  const patchDisc = (x: number, z: number, w: number, d: number, color: string, ry = 0, y = 0.07) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 18),
      mat(color, false, new THREE.Color(color).g > new THREE.Color(color).r ? 'grass' : 'dirt'));
    m.rotation.set(-Math.PI / 2, 0, ry);
    m.scale.set(w, d, 1);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Sign plane with exact photo text as a canvas texture. Excluded from
  // mergeStatic (uvs/texture must survive); without a DOM canvas (tests)
  // it degrades to a plain motif band in the sign's colours.
  const signPlane = (
    lines: readonly string[], x: number, y: number, z: number, w: number, h: number,
    bg: string, fg: string, ry = 0,
  ) => {
    let material: THREE.Material = mat(bg);
    const signId = FWU_SIGN_TEXTURES.findIndex((t) => t.lines.join('|') === lines.join('|') && t.bg === bg) + 1;
    if (typeof document !== 'undefined') {
      const tex = signTexture(lines, bg, fg, h / w);
      if (tex) {
        material = new THREE.MeshLambertMaterial({ map: tex });
        if (signId) material.userData.fwuSign = signId;
      }
    }
    if (signId && !material.userData.fwuSign) material = Object.assign(material.clone(), { userData: { fwuSign: signId } });
    // Raised backing board + frame trim: the lettering panel stands proud
    // of the brick face instead of reading as a flat decal.
    const backDz = Math.cos(ry) * -0.07;
    box(x, z + backDz, w + 0.22, 0.1, h + 0.22, '#10294f', y);
    box(x, z + backDz * 0.4, w + 0.34, 0.06, 0.14, '#8fb8d8', y + h / 2 + 0.1);
    box(x, z + backDz * 0.4, w + 0.34, 0.06, 0.14, '#8fb8d8', y - h / 2 - 0.1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.userData.keep = true; // mergeStatic must not merge textured signs
    m.name = 'detail-fwu-sign'; // unreadable beyond detail tier
    g.add(m);
    return m;
  };

  // ---- Grounds: dry straw campus, two big fields, dirt tracks ----
  // Trapezoid campus ground (narrower north edge), as in imagery.
  const trap = new THREE.Shape([
    new THREE.Vector2(-270, 170), new THREE.Vector2(285, 170),
    new THREE.Vector2(300, -170), new THREE.Vector2(-300, -170),
  ]);
  const trapMesh = new THREE.Mesh(new THREE.ShapeGeometry(trap), mat('#a9a06b', false, 'grass'));
  trapMesh.rotation.x = -Math.PI / 2;
  trapMesh.position.y = 0.03;
  trapMesh.receiveShadow = true;
  g.add(trapMesh);
  flat(-195, -45, 200, 130, '#b3a878', 0, 0.06, 'grass'); // west field: dry-grass mix (WorldCover grass+crop)
  flat(95, -55, 250, 120, '#8f9a5c', 0, 0.06, 'grass'); // centre/east field: NDVI .49 green-olive
  // Curved-ish dirt track west field + diagonal tracks east field (segments).
  const track = (x1: number, z1: number, x2: number, z2: number, w = 3) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    flat((x1 + x2) / 2, (z1 + z2) / 2, len, w, '#d8c49a', -Math.atan2(z2 - z1, x2 - x1), 0.1, 'dirt');
  };
  track(-285, -95, -120, -105); track(-120, -105, -100, 5); track(-100, 5, -280, 15);
  track(-280, 15, -285, -95); // close the curved west-field track loop
  track(-20, -110, 210, 0); track(210, -110, -10, 5); track(40, -115, 60, 10, 2.4);
  track(-30, -60, 150, 8, 2); track(120, -112, 205, -20, 2); // extra desire lines
  // Worn cricket pitch strip, centre/east field (dry-season Terai campus).
  flat(105, -48, 20, 3, '#cbb27e', 0.35, 0.11);
  // Siddhanath football pitch markings (close Earth): white border, halfway
  // line, centre circle, penalty boxes on the west field.
  flat(-195, -95, 150, 0.45, '#f2f0e6', 0, 0.16); flat(-195, 5, 150, 0.45, '#f2f0e6', 0, 0.16);
  flat(-270, -45, 0.45, 100, '#f2f0e6', 0, 0.16); flat(-120, -45, 0.45, 100, '#f2f0e6', 0, 0.16);
  flat(-195, -45, 0.45, 100, '#f2f0e6', 0, 0.16); // halfway line
  const circle = new THREE.Mesh(new THREE.TorusGeometry(10, 0.22, 5, 40), mat('#f2f0e6'));
  circle.rotation.x = Math.PI / 2; circle.position.set(-195, 0.17, -45); g.add(circle);
  box(-195, -45, 0.7, 0.7, 0.18, '#f2f0e6', 0.16); // centre spot
  for (const gx of [-258, -132]) { // penalty boxes
    flat(gx, -65, 24, 0.4, '#f2f0e6', 0, 0.16); flat(gx, -25, 24, 0.4, '#f2f0e6', 0, 0.16);
    flat(gx + (gx < -195 ? 12 : -12), -45, 0.4, 40, '#f2f0e6', 0, 0.16);
  }
  box(96, -51.5, 0.18, 0.18, 0.7, '#e8e2d2'); box(114, -44.5, 0.18, 0.18, 0.7, '#e8e2d2'); // stumps

  // ---- Building helper: walls + roof form + parapet/window strips ----
  type Roof = 'flat' | 'gable' | 'hip';
  const building = (
    x: number, z: number, w: number, d: number, h: number,
    wall: string, roofColor: string, roof: Roof = 'flat', ry = 0,
  ) => {
    const b = new THREE.Group();
    b.position.set(x, 0, z);
    b.rotation.y = ry;
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(wall, false, 'plaster'));
    // Contact darkening: soft dark skirt grounds the block (fake AO where
    // shadow map resolution is too coarse at campus scale).
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(w + 3.2, d + 3.2), SKIRT_MAT);
    skirt.rotation.x = -Math.PI / 2; skirt.position.y = 0.045; skirt.renderOrder = 1;
    b.add(skirt); // merged with other skirts in mergeStatic
    // Plinth band: facade depth at ground line, darker weathered concrete.
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.85, d + 0.24), mat('#8d8574', false, 'concrete'));
    plinth.position.y = 0.42; plinth.receiveShadow = true; b.add(plinth);
    walls.position.y = h / 2;
    walls.castShadow = walls.receiveShadow = true;
    b.add(walls);
    // Window bands on long facades (approximate; not resolved in imagery).
    const floors = Math.max(1, Math.round(h / 3.2));
    for (let f = 0; f < floors; f++) {
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 1.1, 0.15), mat('#33424a'));
        strip.position.set(0, 1.9 + f * 3.2, s * (d / 2 + 0.08));
        const sill = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.16, 0.34), mat('#cfc8b4', false, 'concrete'));
        sill.position.set(0, 1.28 + f * 3.2, s * (d / 2 + 0.14)); b.add(sill);
        b.add(strip);
        // Mullions break the toy uniform band into individual windows.
        const nWin = Math.max(2, Math.floor(w / 3.4));
        for (let wi = 0; wi <= nWin; wi++) {
          const mull = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, 0.2), mat(wall));
          mull.position.set(-w * 0.46 + (wi / nWin) * w * 0.92, 1.9 + f * 3.2, s * (d / 2 + 0.09));
          b.add(mull);
        }
        // Window AC boxes, minute facade detail (Terai heat).
        for (let wi = 0; wi < nWin; wi += 3) {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.65, 0.45), mat('#c9cdd1'));
          ac.position.set(-w * 0.4 + wi * 3.4, 1.15 + f * 3.2, s * (d / 2 + 0.3));
          b.add(ac);
        }
      }
    }
    if (roof === 'flat') {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6), mat(roofColor, false, 'roof'));
      slab.position.y = h + 0.25;
      slab.castShadow = slab.receiveShadow = true;
      b.add(slab);
      // Parapet upstand.
      for (const [px, pz, pw, pd] of [
        [0, -d / 2, w, 0.35], [0, d / 2, w, 0.35], [-w / 2, 0, 0.35, d], [w / 2, 0, 0.35, d],
      ] as const) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.9, pd), mat(wall));
        p.position.set(px, h + 0.7, pz);
        b.add(p);
      }
      // Black rooftop tank + stair-head room, Terai signature.
      // Rooftop drums/tanks cluster: black Sintex + blue drums with lids,
      // the minute detail Deep asked to see. Count scales with roof area.
      // Evidence: satellite rooftop dots are NOT identifiable as drums
      // (Management ~15 dark dots, Engineering generic boxes); photos show
      // occasional black tanks only. Model 1 tank per block, 2 on the
      // largest roofs — never a drum farm. Exact count is unreadable.
      const nDrums = w * d > 650 ? 2 : 1;
      for (let di = 0; di < nDrums; di++) {
        const dx = w * 0.32 - (di % 3) * 2.3, dz = d * 0.22 - Math.floor(di / 3) * 2.3;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.35, 12),
          mat(di % 3 === 2 ? '#1f4e79' : '#1c1c1e'));
        drum.position.set(dx, h + 1.18, dz);
        drum.castShadow = true;
        b.add(drum);
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.16, 12), mat('#2c2c2e'));
        lid.position.set(dx, h + 1.93, dz);
        b.add(lid);
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.05, 5, 14), mat('#333336'));
        rib.rotation.x = Math.PI / 2;
        rib.position.set(dx, h + 1.2, dz);
        b.add(rib);
      }
      // Downpipe from roof edge to ground.
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, h, 6), mat('#8a8f94'));
      pipe.position.set(w / 2 - 0.4, h / 2, d / 2 + 0.25);
      b.add(pipe);
      const stair = new THREE.Mesh(new THREE.BoxGeometry(4, 2.2, 3.4), mat(wall));
      stair.position.set(-w * 0.3, h + 1.35, -d * 0.18);
      stair.castShadow = true;
      b.add(stair);
    } else {
      // Gable/hip prism along x.
      const rh = Math.min(3.2, d * 0.28);
      const inset = roof === 'hip' ? Math.min(w * 0.22, d * 0.7) : 0;
      const hw = w / 2 + 0.5, hd = d / 2 + 0.5;
      const v = [
        -hw, h, -hd, hw, h, -hd, hw, h, hd, -hw, h, hd,
        -hw + inset, h + rh, 0, hw - inset, h + rh, 0,
      ];
      const idx = [0, 1, 5, 0, 5, 4, 3, 5, 2, 3, 4, 5, 0, 4, 3, 1, 2, 5];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat(roofColor, true, 'roof'));
      m.castShadow = m.receiveShadow = true;
      b.add(m);
    }
    g.add(b);
    return b;
  };
  const wallRun = (x1: number, z1: number, x2: number, z2: number, color = '#d8cfc0', h = 2.2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    box((x1 + x2) / 2, (z1 + z2) / 2, len, 0.4, h, color, h / 2, -Math.atan2(z2 - z1, x2 - x1));
  };
  const walledRect = (cx: number, cz: number, w: number, d: number, color?: string) => {
    wallRun(cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, color);
    wallRun(cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, color);
    wallRun(cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, color);
    wallRun(cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, color);
  };
  // Exact wall corners: square posts centred on the surveyed corner
  // coordinates, so adjoining runs meet flush instead of overshooting.
  const cornerPosts = (points: readonly (readonly [number, number])[], color = '#cfc4ae', h = 2.7) => {
    for (const [x, z] of points) box(x, z, 0.95, 0.95, h, color);
  };

  // ---- West: Sudhurpaschim U-block, dark flat roof, courtyard north ----
  building(-225, 132, 72, 16, 8.8, '#e8e0d0', '#33363a');
  building(-255, 105, 12, 36, 8.8, '#e8e0d0', '#33363a');
  building(-195, 105, 12, 36, 8.8, '#e8e0d0', '#33363a');
  flat(-225, 108, 50, 32, '#bfa87c', 0, 0.08); // courtyard earth
  flat(-225, 108, 4, 34, '#d8c49a', 0, 0.11); // courtyard centre path
  flat(-225, 100, 58, 3, '#d8c49a', 0, 0.11);
  box(-225, 84, 10, 2.4, 0.5, '#cbbfa8', 0.25); // north entrance steps to courtyard
  box(-225, 82.6, 12, 1.2, 0.28, '#b8a888', 0.14);

  // ---- Management: cyan + white facade, white speckled roof, blue ends ----
  building(-100, 122, 50, 21, 9.6, '#f0ece0', '#f2efe6');
  box(-100, 111.2, 50, 0.6, 9.6, '#2fa8b5'); // cyan principal (north) facade only
  // Dark window rows ON the cyan facade (place photo) + white trim bands;
  // the generic strips sit behind the cyan slab, so redraw them in front.
  for (let f = 0; f < 3; f++) {
    box(-100, 110.82, 44, 0.18, 1.15, '#22333c', 1.9 + f * 3.2);
    box(-100, 110.86, 50, 0.2, 0.45, '#f5f5f0', 0.55 + f * 3.2); // white horizontal band
    for (let wi = 0; wi <= 12; wi++) box(-122 + wi * 3.7, 110.8, 0.7, 0.2, 1.3, '#2fa8b5', 1.9 + f * 3.2);
  }
  box(-100, 110.7, 12, 1.6, 3.4, '#1d6f7a', 1.7); // recessed main entrance, north
  box(-100, 109.6, 16, 2.2, 0.4, '#d8d2c2', 3.7); // entrance canopy
  for (let i = 0; i < 3; i++) box(-100, 108.6 - i * 0.9, 14 - i * 2, 0.9, 0.3, '#cbbfa8', 0.15 + i * 0.28); // steps
  // Max-zoom photo detail: brown louvred windows + vents on cyan facade,
  // conical shrubs, yellow flowering bushes, kerb, flag on roof.
  for (let wi = 0; wi < 6; wi++) for (let f = 0; f < 3; f++) {
    const wx = -120 + wi * 8, wy = 2.6 + f * 3.2;
    box(wx, 110.72, 2.6, 0.22, 1.7, '#6d4a2f', wy); // brown louvred window
    for (let slat = 0; slat < 4; slat++) box(wx, 110.58, 2.6, 0.1, 0.16, '#4c3018', wy - 0.6 + slat * 0.4);
    box(wx + 3.4, 110.7, 1.1, 0.2, 0.8, '#5a3d24', wy + 0.9); // brown vent
    for (let slat = 0; slat < 3; slat++) box(wx + 3.4, 110.58, 1.1, 0.1, 0.12, '#38240f', wy + 0.65 + slat * 0.25);
  }
  for (let i = 0; i < 9; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.4, 8), mat('#356030'));
    cone.position.set(-122 + i * 5.5, 1.2, 106.5); cone.castShadow = true; g.add(cone);
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), mat(i % 2 ? '#d9b23c' : '#c9a227'));
    bush.position.set(-119 + i * 5.5, 0.65, 105.2); bush.castShadow = true; g.add(bush);
  }
  box(-100, 104.2, 52, 0.7, 0.32, '#d8d2c2', 0.16); // pale kerb along facade
  box(-100, 103.8, 52, 0.25, 0.36, '#8a8f94', 0.18);
  box(-100, 118, 0.14, 0.14, 4.2, '#c9cdd1', 12.0); // flag pole
  box(-98.7, 118, 2.6, 0.08, 1.5, '#dc143c', 13.6); // crimson flag
  box(-98.7, 117.93, 2.6, 0.06, 0.35, '#003893', 13.0);
  // Roof ends per reference: small bright-blue section east, dark-blue west.
  box(-76.5, 122, 5, 18, 9.9, '#2b7cd3');
  box(-123.5, 122, 5, 18, 9.9, '#173a5e');
  // Speckled/patched white roof texture (material unconfirmed in imagery).
  for (let i = 0; i < 22; i++) { // 15+ speckled dots, close Earth
    const sx = -122 + ((i * 37) % 44), sz = 115 + ((i * 23) % 14);
    flat(sx, sz, 5 + (i % 3) * 2.4, 3.4, i % 2 ? '#ddd8c8' : '#cfc9b8', 0, 10.16);
  }
  // Courtyard cuts in Management roof (close Earth): dark inset courts.
  for (const [cx, cz] of [[-112, 122], [-88, 118]] as const) {
    flat(cx, cz, 13, 9, '#6d675a', 0, 10.18);
    box(cx, cz - 4.6, 13.4, 0.5, 1.1, '#e8e2d2', 10.5); box(cx, cz + 4.6, 13.4, 0.5, 1.1, '#e8e2d2', 10.5);
    box(cx - 6.6, cz, 0.5, 9.4, 1.1, '#e8e2d2', 10.5); box(cx + 6.6, cz, 0.5, 9.4, 1.1, '#e8e2d2', 10.5);
  }
  // Blue boundary wall around Management + Central Library, exact corners
  // (-140,82) (-38,82) (-38,148) (-140,148).
  walledRect(-89, 115, 102, 66, '#2563a8');
  cornerPosts(FWU_LAYOUT.libraryCompoundCorners, '#1d4e82');
  flat(-104, 102, 64, 8, '#7d9a55', 0, 0.09); // lawn strip north of Management
  flat(-60, 105.5, 5, 7, '#d8c49a', 0, 0.11); // path Library -> Management
  // ---- Central Library: SMALL blue-roofed block NORTH-EAST of Management
  // (8-angle close pass; not the larger block west of Management modelled
  // before). Blue-grey walls, LIBRARY sign, blue porch + balcony north. ----
  const lib = FWU_LAYOUT.centralLibrary;
  building(lib.x, lib.z, lib.w, lib.d, lib.h, '#9dbfd6', lib.roof); // pale blue walls, photo front
  box(lib.x, lib.z - lib.d / 2 - 0.15, lib.w, 0.3, 1.1, '#4a7fa8', 0.55); // mid-blue plinth band
  box(lib.x, lib.z - lib.d / 2 - 0.3, 15, 0.5, 1.6, '#22384c', 6.25); // LIBRARY sign band
  // Exact sign text, canvas texture: "LIBRARY" / "केन्द्रीय पुस्तकालय".
  signPlane(FWU_SIGNS.library, lib.x, 6.25, lib.z - lib.d / 2 - 0.58, 15, 1.6, '#22384c', '#f2f4f6', Math.PI);
  // Window bands on the pale/mid-blue north front + AC units under them.
  for (let f = 0; f < 2; f++) {
    box(lib.x, lib.z - lib.d / 2 - 0.12, 19, 0.2, 1.25, '#2c4256', 2.4 + f * 2.6);
    for (let wi = 0; wi <= 8; wi++) box(lib.x - 9 + wi * 2.25, lib.z - lib.d / 2 - 0.16, 0.6, 0.24, 1.4, '#9dbfd6', 2.4 + f * 2.6);
    for (let wi = 0; wi < 4; wi++) box(lib.x - 7.5 + wi * 5, lib.z - lib.d / 2 - 0.45, 1.0, 0.55, 0.7, '#c9cdd1', 1.55 + f * 2.6); // AC
  }
  // Brick forecourt + porch pots (terracotta + green) flanking entrance.
  flat(lib.x, lib.z - lib.d / 2 - 5.5, 20, 7, '#a9705a', 0, 0.13);
  for (let i = 0; i < 5; i++) flat(lib.x - 8 + i * 4, lib.z - lib.d / 2 - 5.5, 0.28, 7, '#8d5a48', 0, 0.16);
  for (const px of [-67.5, -64.5, -55.5, -52.5]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 0.8, 9), mat('#b05a38'));
    pot.position.set(px, 0.4, lib.z - lib.d / 2 - 3.6);
    pot.castShadow = true;
    g.add(pot);
    const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), mat('#41663a'));
    shrub.position.set(px, 1.25, lib.z - lib.d / 2 - 3.6);
    shrub.castShadow = true;
    g.add(shrub);
  }
  box(lib.x, lib.z - lib.d / 2 - 1.5, 12, 3, 0.45, '#2563a8', 2.95); // blue porch canopy
  for (const px of [-66, -60, -54]) box(px, lib.z - lib.d / 2 - 2.7, 0.55, 0.55, 2.8, '#2b5f9e');
  box(lib.x, lib.z - lib.d / 2 - 0.3, 4.4, 0.6, 2.7, '#22333c', 1.35); // entrance
  box(lib.x, lib.z - lib.d / 2 - 1.1, 14, 2.4, 0.4, '#8fa9bd', 4.9); // balcony slab
  box(lib.x, lib.z - lib.d / 2 - 2.25, 14, 0.18, 0.95, '#33424a', 5.5); // balcony railing
  for (let i = 0; i <= 9; i++) box(lib.x - 6.75 + i * 1.5, lib.z - lib.d / 2 - 2.25, 0.14, 0.14, 0.95, '#55606a', 5.5);
  // Max-zoom: brown louvred window + vent on library front.
  box(lib.x - 8.6, lib.z - lib.d / 2 - 0.2, 2.4, 0.24, 1.9, '#6d4a2f', 2.5);
  for (let slat = 0; slat < 5; slat++) box(lib.x - 8.6, lib.z - lib.d / 2 - 0.36, 2.4, 0.1, 0.18, '#4c3018', 1.85 + slat * 0.34);
  box(lib.x + 8.6, lib.z - lib.d / 2 - 0.2, 1.2, 0.22, 0.9, '#5a3d24', 5.6);
  for (let slat = 0; slat < 3; slat++) box(lib.x + 8.6, lib.z - lib.d / 2 - 0.35, 1.2, 0.1, 0.14, '#38240f', 5.35 + slat * 0.26);
  // Chain-link fence + hedges flanking brick forecourt.
  for (const fx of [lib.x - 11.5, lib.x + 11.5]) {
    for (let i = 0; i <= 5; i++) box(fx, lib.z - lib.d / 2 - 9 + i * 1.8, 0.12, 0.12, 1.7, '#8a8f94', 0.85);
    box(fx, lib.z - lib.d / 2 - 4.5, 0.08, 9, 0.1, '#aab0b6', 1.68);
    box(fx, lib.z - lib.d / 2 - 4.5, 0.08, 9, 0.1, '#aab0b6', 0.25);
    for (let i = 0; i < 8; i++) { // diagonal chain-link wires
      const wire = box(fx, lib.z - lib.d / 2 - 8.6 + i * 1.15, 0.05, 1.9, 0.05, '#c9cdd1', 0.95);
      wire.rotation.x = i % 2 ? 0.85 : -0.85;
    }
    box(fx + (fx < lib.x ? 1.1 : -1.1), lib.z - lib.d / 2 - 4.5, 1.5, 9.5, 0.95, '#3f6b35', 0.48); // hedge
    for (let i = 0; i < 5; i++) {
      const h = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 1), mat('#41663a'));
      h.position.set(fx + (fx < lib.x ? 1.1 : -1.1), 1.05, lib.z - lib.d / 2 - 8 + i * 1.9);
      h.castShadow = true; g.add(h);
    }
  }

  // Library courtyard scale cue: one parked motorcycle at true ~2 m length
  // beside the brick forecourt (generic, no plate/rider).
  {
    const mx = -46.5, mz = lib.z - lib.d / 2 - 6.2;
    for (const wx of [-0.82, 0.82]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.1, 6, 14), mat('#22262a'));
      wheel.position.set(mx + wx, 0.43, mz); g.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 8), mat('#8a8f94'));
      hub.rotation.x = Math.PI / 2; hub.position.set(mx + wx, 0.43, mz); g.add(hub);
    }
    box(mx, mz, 1.65, 0.34, 0.42, '#315f7d', 0.76); // fuel tank/body
    box(mx - 0.3, mz, 0.95, 0.4, 0.18, '#22262a', 1.06); // seat
    box(mx + 0.78, mz, 0.13, 0.6, 0.13, '#8a8f94', 1.16); // fork/handlebar stem
    box(mx + 0.78, mz, 0.11, 0.76, 0.1, '#8a8f94', 1.48); // handlebar
    box(mx - 0.92, mz, 0.42, 0.3, 0.3, '#3c444a', 0.92); // rear carrier
    box(mx - 0.15, mz + 0.34, 0.1, 0.08, 0.72, '#55606a', 0.38); // side stand
  }

  // ---- Engineering: walled complex, south donut + north U/E, grey roofs ----
  flat(45, 118, 140, 112, '#c9b489', 0, 0.05);
  // South donut ~60x50 around courtyard.
  building(35, 152, 60, 13, 10.2, '#8fb4b6', '#8d9299'); // pale turquoise, photo-verified
  building(35, 115, 60, 13, 10.2, '#8fb4b6', '#8d9299');
  building(8.5, 133.5, 13, 24, 10.2, '#87aeb2', '#8d9299');
  building(61.5, 133.5, 13, 24, 10.2, '#87aeb2', '#8d9299');
  flat(35, 133.5, 40, 24, '#a8a06a', 0, 0.09); // courtyard
  // North U/E ~50x35.
  building(35, 82, 50, 12, 10.2, '#93b8ba', '#969ca3');
  building(13, 97, 12, 20, 10.2, '#93b8ba', '#969ca3');
  building(57, 97, 12, 20, 10.2, '#93b8ba', '#969ca3');
  building(35, 97, 26, 9, 10.2, '#93b8ba', '#969ca3'); // E middle bar
  // Connecting link between north U/E block and south donut: long
  // DARK-BLUE roof strip (8-angle close pass), not grey like the wings.
  const link = FWU_LAYOUT.engineeringLink;
  building(link.x, link.z, link.w, link.d, link.h, '#87aeb2', link.roof);
  box(link.x, link.z, link.w + 1, link.d + 0.6, 0.55, link.roof, link.h + 0.55); // dark-blue link roof cap
  building(92, 150, 22, 14, 6, '#e5ddca', '#2563a8', 'gable'); // blue annex SE
  // Mottled beige stepped roofs (close Earth): patch tones + stepped tiers
  // + generic rooftop boxes. Drums are NOT identifiable from satellite, so
  // rooftop clutter stays generic boxes, never claimed as drums.
  for (let i = 0; i < 26; i++) {
    const onSouth = i % 2 === 0;
    flat(12 + ((i * 29) % 48), (onSouth ? 152 : 115) + ((i * 7) % 9) - 4,
      6 + (i % 3) * 2.5, 4.2, ['#c4b294', '#a99a7e', '#d0c2a4'][i % 3], 0, 10.78);
  }
  for (let i = 0; i < 14; i++)
    flat(16 + ((i * 23) % 40), 82 + ((i * 5) % 8) - 4, 5.5, 3.8, i % 2 ? '#c4b294' : '#b3a184', 0, 10.78);
  box(35, 152, 34, 9, 1.2, '#b8ab90', 11.3); box(35, 115, 26, 9, 1.2, '#c0b198', 11.3); // stepped tiers
  box(35, 82, 28, 8, 1.2, '#b8ab90', 11.3);
  for (let i = 0; i < 12; i++) // generic rooftop boxes (plant/stair), unlabelled
    box(10 + ((i * 17) % 52), [152, 115, 82][i % 3] + ((i * 3) % 7) - 3,
      2.2 + (i % 3), 2 + (i % 2), 1.3 + (i % 3) * 0.4, i % 2 ? '#9aa0a4' : '#c9bda2',
      10.78 + 0.8);
  wallRun(-26, 61, 116, 61); wallRun(-26, 61, -26, 175); wallRun(116, 61, 116, 175);
  // Photo-verified Engineering detail (user-uploaded place photos, reference
  // only): dark-blue glass curtain corner, purple sign band, entrance steps,
  // brick walkway, metal gate in low turquoise wall, arched walkway columns.
  // Uploaded photos look edited/saturated: turquoise above is MUTED
  // (#8fb4b6 family), deliberately not the bright cyan of the edited shots.
  box(9, 158.8, 13, 0.7, 10.2, '#173a5e'); // glass curtain, south facade west end
  box(2.2, 152, 0.7, 13, 10.2, '#1d4568'); // glass curtain wraps west corner
  // Glass grid 5 cols x 4 rows over the curtain (photo front).
  for (let i = 0; i <= 5; i++) box(2.5 + i * 2.6, 159.25, 0.22, 0.22, 10.2, '#7fa8c9'); // vertical mullions
  for (let i = 0; i <= 3; i++) box(9, 159.3, 13, 0.25, 0.35, '#7fa8c9', 0.4 + i * 3.1); // horizontal bands
  // Vertical fins shading the turquoise south facade east of the glass.
  for (let i = 0; i < 17; i++) box(19 + i * 2.7, 159.1, 0.45, 1.1, 10.2, '#5f8f96');
  // Weather streaks: pale grime runs below the south window bands.
  for (let i = 0; i < 14; i++)
    box(20 + i * 3.3, 158.95, 0.8, 0.14, 2.6 + (i % 3) * 1.1, i % 2 ? '#8aa8a2' : '#7d9a94', 8.6 - (i % 3) * 0.55);
  // Max-zoom: shadow grooves beside each fin, sky-reflection pane
  // variation in glass grid, AC fan grilles, parapet slab.
  for (let i = 0; i < 17; i++) box(19.42 + i * 2.7, 158.9, 0.34, 0.3, 10.2, '#3d6b74'); // fin shadow groove
  const skyPanes = ['#2e6ea8', '#7fb2d9', '#1d4568', '#a8cfe8', '#35648f'];
  for (let cx = 0; cx < 5; cx++) for (let cy = 0; cy < 3; cy++)
    box(3.8 + cx * 2.6, 159.18, 2.3, 0.14, 2.75, skyPanes[(cx * 3 + cy * 2) % 5], 1.95 + cy * 3.1);
  for (let i = 0; i < 8; i++) { // AC units with circular fan grille + spokes
    const ax = 24 + i * 5.2, ay = 2.2 + (i % 3) * 3.2;
    box(ax, 159.15, 1.5, 0.65, 1.05, '#d4d8db', ay);
    const fan = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.06, 5, 16), mat('#4a545c'));
    fan.position.set(ax, ay, 159.52); g.add(fan);
    box(ax, 159.54, 0.72, 0.06, 0.09, '#4a545c', ay);
    box(ax, 159.54, 0.09, 0.06, 0.72, '#4a545c', ay);
  }
  box(35, 158.9, 61.5, 1.5, 0.65, '#e8e2d2', 10.65); // parapet slab, south roof edge
  box(35, 158.9, 61.5, 1.1, 0.4, '#b8ab90', 11.15);
  // Second dark-glass panel on the LEFT (west) wing of the north block,
  // south face, smaller grid than the main 5x4 curtain.
  box(13, 107.25, 9.5, 0.55, 9.6, '#173a5e', 5.6);
  for (let i = 0; i <= 3; i++) box(8.6 + i * 2.95, 107.58, 0.2, 0.2, 9.6, '#7fa8c9', 5.6);
  for (let i = 0; i <= 3; i++) box(13, 107.6, 9.5, 0.22, 0.32, '#7fa8c9', 1.1 + i * 3.05);
  for (let cx = 0; cx < 3; cx++) for (let cy = 0; cy < 3; cy++)
    box(10.1 + cx * 2.95, 107.55, 2.6, 0.12, 2.7, skyPanes[(cx + cy * 2) % 5], 2.6 + cy * 3.05);
  // Back (north exterior) is PLAIN: muted fins, only sparse small windows,
  // no glass curtain / sign / AC clutter as on the photo front.
  for (let i = 0; i < 15; i++) box(12 + i * 3.3, 75.75, 0.45, 0.9, 10.2, '#5f8f96');
  for (let i = 0; i < 6; i++)
    box(16 + i * 7.6, 75.7, 1.7, 0.25, 1.5, '#22333c', 3.1 + (i % 3) * 3.1); // sparse windows
  // Blue front wall lawn + shrubs inside the compound gate.
  flat(45, 169, 120, 7, '#6f9250', 0, 0.1);
  for (let i = 0; i < 18; i++) {
    if (i > 6 && i < 10) continue; // keep brick walkway clear
    const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), mat(i % 2 ? '#41663a' : '#4d7342'));
    shrub.position.set(-12 + i * 6.4, 0.8, 169);
    shrub.castShadow = true;
    g.add(shrub);
  }
  box(38, 158.9, 26, 0.5, 1.7, '#5b3a8e', 9.3); // purple School of Engineering sign band
  signPlane(['SCHOOL OF ENGINEERING'], 38, 9.3, 159.18, 24, 1.5, '#5b3a8e', '#f4f2ec', 0);
  // Entrance canopy over the marble steps, on the two turquoise pillars:
  // the approach axis (compound gate -> forecourt -> steps -> doors) is
  // kept completely clear of shrubs/motorcycles.
  box(30, 161.6, 15, 5.6, 0.35, '#d8e4e2', 6.15);
  box(30, 164.3, 15, 0.3, 0.55, '#5f9aa2', 5.95); // canopy front fascia
  flat(27.2, 171, 0.45, 8, '#e8e2d2', 0, 0.26); flat(32.8, 171, 0.45, 8, '#e8e2d2', 0, 0.26); // approach edge lines
  // Wide entrance steps with stainless railing + ball finials, side ramp,
  // brick paving (photo entrance detail). Close detail: five pink/grey
  // veined-marble treads, each with three darker mineral veins.
  for (let i = 0; i < 5; i++) {
    const stepW = 20 - i * 1.4, stepZ = 160.6 + i * 0.95, stepY = 0.17 + i * 0.3;
    box(30, stepZ, stepW, 0.95, 0.34, i % 2 ? '#c9a9a4' : '#b9b3b2', stepY);
    box(30, stepZ + 0.49, stepW, 0.06, 0.2, i % 2 ? '#a98b8d' : '#989294', stepY); // marble nosing
    for (let v = 0; v < 3; v++)
      box(25.2 + v * 4.7 + (i % 2) * 1.3, stepZ - 0.22 + v * 0.2, 3.4, 0.09, 0.05,
        v % 2 ? '#7d7478' : '#d8c2bd', stepY + 0.2, (v - 1) * 0.16); // stone veins
  }
  // Recessed entrance bay behind the steps: dark reveal, glass/aluminium
  // double doors swung OPEN INWARD (north), aluminium frames + handles.
  box(30, 158.62, 7.4, 0.35, 4.6, '#24333c', 2.3); // shadowed recess
  box(30, 158.78, 8.2, 0.3, 0.55, '#c9cdd1', 4.85); // aluminium lintel
  for (const sgn of [-1, 1]) {
    const hingeX = 30 + sgn * 2.35;
    const leaf = box(hingeX - sgn * 0.72, 157.95, 2.3, 0.14, 3.9, '#9fc4d4', 2.15, sgn * 0.82); // glass leaf
    leaf.castShadow = true;
    box(hingeX - sgn * 0.72, 157.95, 2.42, 0.2, 0.22, '#c9cdd1', 4.12, sgn * 0.82); // top rail
    box(hingeX - sgn * 0.72, 157.95, 2.42, 0.2, 0.3, '#aab0b6', 0.32, sgn * 0.82); // bottom rail
    box(hingeX, 158.55, 0.24, 0.24, 4.3, '#c9cdd1', 2.2); // hinge jamb
    box(30 + sgn * 0.42, 157.35, 0.12, 0.12, 1.25, '#e3e7ea', 2.05); // pull handle
  }
  // Turquoise square pillars flanking the entrance, with pale capitals/bases.
  for (const px of [24.4, 35.6]) {
    box(px, 160.1, 1.05, 1.05, 5.6, '#5f9aa2', 2.8);
    box(px, 160.1, 1.35, 1.35, 0.42, '#d8e4e2', 5.82); // capital
    box(px, 160.1, 1.3, 1.3, 0.5, '#4d858e', 0.25); // base
    box(px, 159.52, 0.72, 0.1, 4.4, '#79b3ba', 2.9); // lit south face inset
  }
  // Recessed niches in the fin wall: dark panels set between fins, each
  // with a pale sill, alternating heights along the south facade.
  for (let i = 0; i < 8; i++) {
    const nx = 20.8 + i * 5.4, ny = i % 2 ? 5.9 : 2.7;
    box(nx, 158.68, 2.5, 0.28, 2.7, '#31545c', ny);
    box(nx, 158.52, 2.1, 0.18, 2.3, '#1f3d46', ny);
    box(nx, 158.48, 2.75, 0.34, 0.24, '#d8e4e2', ny - 1.48); // sill
    box(nx, 158.48, 2.75, 0.34, 0.2, '#8fb4b6', ny + 1.46); // head trim
  }
  // Overhead wires crossing the facade diagonally, with a shallow sag made
  // from three straight segments per run.
  for (let wi = 0; wi < 4; wi++) {
    const y0 = 9.8 - wi * 1.15, y1 = 7.4 - wi * 0.95;
    for (let seg = 0; seg < 3; seg++) {
      const x1 = 8 + seg * 18, x2 = x1 + 18;
      const ya = y0 + (y1 - y0) * (seg / 3) - (seg === 1 ? 0.55 : 0);
      const yb = y0 + (y1 - y0) * ((seg + 1) / 3) - (seg === 0 ? 0.55 : 0);
      const len = Math.hypot(x2 - x1, yb - ya);
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 5), mat('#2c3136'));
      wire.position.set((x1 + x2) / 2, (ya + yb) / 2, 159.75 + wi * 0.14);
      wire.rotation.z = Math.PI / 2 - Math.atan2(yb - ya, x2 - x1);
      g.add(wire);
    }
  }
  for (const sx of [20.6, 39.4]) {
    for (let i = 0; i < 3; i++) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.15, 8), mat('#c9cdd1'));
      post.position.set(sx, 0.75 + i * 0.42, 164.2 - i * 1.9); g.add(post);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), mat('#dfe3e6'));
      ball.position.set(sx, 1.42 + i * 0.42, 164.2 - i * 1.9); g.add(ball); // ball finial
    }
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.6, 8), mat('#c9cdd1'));
    rail.position.set(sx, 1.85, 162.3); rail.rotation.x = Math.PI / 2 - 0.22; g.add(rail);
  }
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 6.4), mat('#b8a888'));
  ramp.position.set(43.5, 0.62, 162.6); ramp.rotation.x = 0.19; ramp.castShadow = true; g.add(ramp);
  box(41.8, 162.6, 0.18, 6.4, 0.5, '#9a8f78', 0.55); // ramp kerb
  // Grey interlocking-brick forecourt to the compound gate: staggered
  // rectangular pavers in three grey tones over a dark joint bed.
  flat(30, 169.5, 15.5, 9.5, '#5f6468', 0, 0.12); // joint bed
  for (let row = 0; row < 5; row++) for (let col = 0; col < 8; col++) {
    const px = 23.3 + col * 1.82 + (row % 2) * 0.9;
    box(px, 166.05 + row * 1.72, 1.62, 1.5, 0.16,
      ['#9aa0a4', '#878e94', '#aeb4b8'][(row * 2 + col) % 3], 0.2);
  }
  box(30, 164.55, 15.8, 0.35, 0.28, '#c9cdd1', 0.16); // forecourt edge kerb
  box(30, 174.45, 15.8, 0.35, 0.28, '#c9cdd1', 0.16);
  // Parked motorcycles motif by the entrance (generic, no plate/rider).
  for (let i = 0; i < 3; i++) {
    const mx = 49 + i * 3.4, mz = 163.8, body = ['#7a2e2e', '#2e4a7a', '#3c444a'][i];
    for (const wx of [-0.85, 0.85]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 6, 14), mat('#22262a'));
      wheel.position.set(mx + wx, 0.45, mz); g.add(wheel);
    }
    box(mx, mz, 1.7, 0.34, 0.42, body, 0.78);
    box(mx - 0.25, mz, 0.95, 0.4, 0.18, '#22262a', 1.08); // seat
    box(mx + 0.82, mz, 0.14, 0.62, 0.14, '#8a8f94', 1.18); // handlebar stem
    box(mx + 0.82, mz, 0.12, 0.78, 0.1, '#8a8f94', 1.5);
  }
  // Engineering perimeter SMALL GATE (user 10 Dec: missed in design):
  // in the blue boundary wall at the compound opening (SW/left end by
  // the annex, motorcycles parked here in photos), axis x=30 to the
  // marble-step entrance. Turquoise pillars + caps, sign beam, silver
  // leaves OPEN inward and MOVABLE like the main gate (named
  // fwu-eng-gate-leaf, FwuGateController second instance).
  for (const px of [25.2, 34.8]) {
    box(px, 175, 1.15, 1.15, 3.5, '#2563a8'); // blue pillars
    box(px, 175, 1.5, 1.5, 0.35, '#f4f2ec', 3.65); // pale caps
    box(px, 175, 0.9, 0.9, 0.5, '#a9cfe8', 4.05); // sky-blue finial blocks
  }
  box(30, 175, 11.5, 1.3, 1.05, '#2563a8', 3.95); // sign beam
  signPlane(['SCHOOL OF ENGINEERING'], 30, 3.95, 175.32, 9.5, 0.78, '#5b3a8e', '#f4f2ec', 0);
  signPlane(['SCHOOL OF ENGINEERING'], 30, 3.95, 174.68, 9.5, 0.78, '#5b3a8e', '#f4f2ec', Math.PI);
  for (const [hingeX, dir] of [[25.9, 1], [34.1, -1]] as const) {
    const leaf = new THREE.Group();
    leaf.position.set(hingeX, 0, 175);
    leaf.rotation.y = dir * 1.15; // open inward (north, -z)
    const geos: THREE.BufferGeometry[] = [];
    const lb = (lx: number, w: number, d: number, h: number, y: number) => {
      const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      geo.translate(dir * lx, y, 0); geos.push(geo);
    };
    lb(2.0, 4.0, 0.14, 0.24, 2.65); lb(2.0, 4.0, 0.14, 0.24, 0.35);
    for (let i = 0; i <= 8; i++) lb(0.12 + i * 0.47, 0.08, 0.08, 2.45, 1.5);
    for (let i = 0; i < 4; i++) lb(2.0, 4.0, 0.08, 0.1, 0.75 + i * 0.5);
    const lm = mat('#c9cdd1').clone();
    lm.userData = { ...mat('#c9cdd1').userData, fwuGateLeaf: dir };
    const leafMesh = new THREE.Mesh(mergeGeometries(geos, false)!, lm);
    leafMesh.name = 'fwu-eng-gate-leaf'; leafMesh.userData.keep = true; leafMesh.castShadow = true;
    leaf.add(leafMesh); g.add(leaf);
  }
  // Path: outside south road -> small gate -> forecourt -> entrance.
  flat(30, 183, 7, 17, '#b8ab90', 0, 0.1);
  flat(26.8, 183, 0.4, 17, '#e8e2d2', 0, 0.13); flat(33.2, 183, 0.4, 17, '#e8e2d2', 0, 0.13);
  wallRun(-26, 175, 24.6, 175, '#2563a8', 1.5); wallRun(35.4, 175, 116, 175, '#2563a8', 1.5); // blue front wall
  cornerPosts(FWU_LAYOUT.engineeringWallCorners); // exact compound corners
  for (let i = 0; i < 7; i++) box(14 + i * 7, 101.5, 0.8, 0.8, 4.6, '#e8e2d2'); // arched walkway columns, north block
  box(35, 101.5, 46, 2.6, 0.5, '#d8d2c2', 4.85); // walkway canopy slab, clear of dark-blue link
  // Cricket nets east of complex: pale strips + net posts and top rails.
  for (let i = 0; i < 3; i++) {
    flat(128, 105 + i * 16, 20, 3.4, '#d9c9a3', 0, 0.1);
    for (const px of [119, 128, 137]) for (const pz of [-1.7, 1.7])
      box(px, 105 + i * 16 + pz, 0.16, 0.16, 3.4, '#4a545c');
    box(128, 105 + i * 16 - 1.7, 19, 0.12, 0.12, '#6a747c', 3.4);
    box(128, 105 + i * 16 + 1.7, 19, 0.12, 0.12, '#6a747c', 3.4);
  }

  // ---- East pair + SW ancillary: orange hipped, blue gable ----
  // Reference: east pair is long NORTH-SOUTH on the NE edge along the east
  // road, in dense trees — rotated 90 degrees, not E-W in the south strip.
  building(262, -28, 35, 12, 6, '#f3ead8', '#d96f26', 'hip', Math.PI / 2);
  building(262, 22, 40, 12, 6, '#f3ead8', '#2563a8', 'gable', Math.PI / 2);
  flat(262, -3, 22, 96, '#bfa87c', 0, 0.07); // bare-earth apron around east pair
  // East blue shed roof seams (close Earth): ridge cap + panel seam strips
  // down both slopes of the blue gable (ridge runs north-south).
  box(262, 22, 0.45, 41, 0.3, '#1d4e82', 9.28);
  for (let i = 0; i < 9; i++) for (const sgn of [-1, 1]) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(7.1, 0.14, 0.22), mat('#1d4e82'));
    seam.position.set(262 + sgn * 3.3, 7.62, 4 + i * 4.5);
    seam.rotation.z = -sgn * Math.atan2(3.2, 6.5);
    g.add(seam);
  }
  track(238, 48, 262, 8, 2.6); // dirt path west to east pair
  building(-262, 152, 30, 12, 6, '#f3ead8', '#d96f26', 'hip');
  building(-228, 158, 16, 9, 4.5, '#e5ddca', '#2563a8', 'gable');
  building(160, 78, 18, 10, 5, '#eee6d4', '#2563a8', 'gable');
  building(-160, 70, 14, 9, 4.5, '#eee6d4', '#3a6ea8', 'gable');

  // ---- Gate + drive + TRIANGULAR hedged entrance garden (8-angle pass):
  // apex north toward the gate, base south; drive splits along both edges.
  // ---- Exact road to Central Campus (user 10 Dec: road must read
  // clearly). Satellite: E-W boundary road + ditch cross AT the gate,
  // approach curves in along the boundary, gate spans the top of a
  // straight pale concrete drive (6-8 m) running south, triangular
  // garden west, open field east. Layered contrast: dark gravel
  // centre, pale earth shoulders, drain lines, faded edge lines at
  // the apron only (no lane markings elsewhere).
  const roadSeg = (x1: number, z1: number, x2: number, z2: number, w: number, color: string, y = 0.1) => {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    return flat((x1 + x2) / 2, (z1 + z2) / 2, w, len + w * 0.6, color, Math.atan2(dx, dz), y);
  };
  const road = (x1: number, z1: number, x2: number, z2: number, w: number) => {
    roadSeg(x1, z1, x2, z2, w + 3.2, '#b8ab90', 0.07); // pale earth shoulder
    roadSeg(x1, z1, x2, z2, w, '#969ca3', 0.11); // dark gravel centre
    roadSeg(x1, z1, x2, z2, w * 0.55, '#878e94', 0.13); // worn wheel tracks
  };
  road(-190, -174, 230, -174, 7.5); // boundary road E-W through gate junction
  flat(20, -180.5, 430, 1.8, '#5f7050', 0, 0.08); // drain/ditch north of road
  flat(20, -168.2, 430, 1.1, '#a99a7e', 0, 0.09); // south verge
  for (const sgn of [1, -1]) { // curved approach flares into apron
    let px = 30 + sgn * 95, pz = -196;
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, qx = 30 + sgn * 95 * (1 - t) * (1 - t), qz = -196 + 26 * t * t;
      road(px, pz, qx, qz, 7); px = qx; pz = qz;
    }
  }
  flat(30, -183, 11, 44, '#e8e2d2', 0, 0.12); // gate apron z -205..-161
  flat(30, -183, 7.6, 44, '#b8ab90', 0, 0.14);
  flat(25.2, -183, 0.5, 44, '#f4f2ec', 0, 0.16); flat(34.8, -183, 0.5, 44, '#f4f2ec', 0, 0.16);
  flat(23.6, -183, 1.4, 44, '#5f7050', 0, 0.08); flat(36.4, -183, 1.4, 44, '#5f7050', 0, 0.08); // drains
  road(30, -162, 30, -94, 8); // straight drive south from gate
  flat(24.6, -128, 0.45, 66, '#e8e2d2', 0, 0.15); flat(35.4, -128, 0.45, 66, '#e8e2d2', 0, 0.15);
  flat(23.4, -128, 1.2, 66, '#5f7050', 0, 0.08); flat(36.6, -128, 1.2, 66, '#5f7050', 0, 0.08);
  road(30, -94, 8, -50, 7); road(30, -94, 52, -50, 7); // split around garden
  road(30, -50, 30, 58, 7.5); // south to buildings
  road(30, 58, -32, 58, 7); // spur west toward library/engineering
  building(48, -140, 14, 10, 4.5, '#f7f7f2', '#10294f', 'gable'); // guard house: white, dark-blue roof
  box(41, -140, 0.5, 4, 2.6, '#33424a', 1.3); // guard window facing drive
  // Formal TRIANGULAR entrance garden: apex (30,-92), base (6,-50)-(54,-50).
  // ShapeGeometry y maps to -z after the -90 degree x rotation (as grounds).
  const garden = FWU_LAYOUT.gateGarden;
  const tri = new THREE.Shape([
    new THREE.Vector2(garden.apex[0], -garden.apex[1]),
    new THREE.Vector2(garden.southeast[0], -garden.southeast[1]),
    new THREE.Vector2(garden.southwest[0], -garden.southwest[1]),
  ]);
  const triMesh = new THREE.Mesh(new THREE.ShapeGeometry(tri), mat('#6f9250'));
  triMesh.rotation.x = -Math.PI / 2;
  triMesh.position.y = 0.14;
  triMesh.receiveShadow = true;
  g.add(triMesh);
  // Inner lawn triangle, inset toward the centroid (30,-64).
  const inner = new THREE.Shape([
    new THREE.Vector2(30, 84), new THREE.Vector2(47, 55), new THREE.Vector2(13, 55),
  ]);
  const innerMesh = new THREE.Mesh(new THREE.ShapeGeometry(inner), mat('#7da35a'));
  innerMesh.rotation.x = -Math.PI / 2;
  innerMesh.position.y = 0.2;
  innerMesh.receiveShadow = true;
  g.add(innerMesh);
  // Hedge along all three exact edges + corner shrubs.
  wallRun(garden.apex[0], garden.apex[1], garden.southwest[0], garden.southwest[1], '#3f6b35', 1.0);
  wallRun(garden.apex[0], garden.apex[1], garden.southeast[0], garden.southeast[1], '#3f6b35', 1.0);
  wallRun(garden.southwest[0], garden.southwest[1], garden.southeast[0], garden.southeast[1], '#3f6b35', 1.0);
  for (const [cx, cz] of [garden.apex, garden.southwest, garden.southeast])
    box(cx, cz, 1.6, 1.6, 1.15, '#356030', 0.58);
  // Paths: centre spine apex->base and one cross path; flower rows narrow
  // toward the apex, staying inside the triangle.
  flat(30, -71, 3.2, 42, '#d8c49a', 0, 0.24);
  flat(30, -62, 30, 3.2, '#d8c49a', 0, 0.24);
  for (let row = 0; row < 4; row++) {
    const fz = -82 + row * 8, half = 4 + row * 4.5;
    for (let fi = 0; fi < 5; fi++)
      box(30 - half + fi * (half / 2), fz, 0.7, 0.7, 0.55, (fi + row) % 3 ? '#c94f4f' : '#e8b13c', 0.45);
  }
  box(30, -64, 2.2, 2.2, 1.1, '#d8cfc0', 0.55); // centroid plinth (no invented statue)
  // Main gate, UPDATED version (user correction): light sky-blue brick,
  // English lettering, SAME colours/pillars inside and outside; navy/gold
  // Devanagari was the older gate (reference only). WELCOME + स्वागतम्
  // pillars, flower+star relief, kalash, silver scroll gates, brick wall.
  box(23.6, -163, 1.9, 1.9, 5.4, '#a9cfe8', 2.7, 0, 'brick'); box(36.4, -163, 1.9, 1.9, 5.4, '#a9cfe8', 2.7, 0, 'brick');
  for (const px of [23.6, 36.4]) { // stepped plinth + stepped pillar cap + moulding
    box(px, -163, 2.7, 2.7, 0.5, '#8fb8d8', 0.25);
    box(px, -163, 2.35, 2.35, 0.42, '#a9cfe8', 0.71, 0, 'brick');
    box(px, -163, 2.5, 2.5, 0.55, '#f4f2ec', 5.65);
    box(px, -163, 2.15, 2.15, 0.34, '#8fb8d8', 6.08);
    box(px, -163, 1.8, 1.8, 0.26, '#f4f2ec', 6.36);
    for (const fz of [-164.02, -161.98]) for (const sgn of [-1, 1]) // corner pilasters, both faces
      box(px + sgn * 0.82, fz, 0.26, 0.14, 4.9, '#8fb8d8', 2.85);
    box(px, -163, 2.05, 2.05, 0.3, '#7fa8c9', 4.62); // string course below medallion
  }
  box(30, -163, 17.5, 1.15, 3.3, '#a9cfe8', 7.35, 0, 'brick'); // updated sky-blue arch beam, both faces
  box(30, -163, 17.5, 1.35, 0.4, '#8fb8d8', 9.2); // sky-blue beam cap
  box(30, -163, 17.9, 1.5, 0.22, '#f4f2ec', 9.5); // pale coping slab over cap
  box(30, -163, 17.5, 1.3, 0.34, '#7fa8c9', 5.62); // beam underside band
  // Both faces: light sky-blue brick + navy English lettering. Outside
  // fourth line WELCOME; inside fourth line THANKS FOR VISIT (verbatim).
  for (const faceZ of [-163.64, -162.36]) {
    box(30, faceZ, 17.5, 0.12, 3.3, '#a9cfe8', 7.35, 0, 'brick');
    const courseZ = faceZ + (faceZ < -163 ? -0.07 : 0.07);
    for (let i = 0; i < 8; i++) box(30, courseZ, 17.5, 0.05, 0.09, '#7fa8c9', 5.95 + i * 0.42); // brick courses
    for (let i = 0; i < 12; i++) box(22.2 + i * 1.42, courseZ, 0.09, 0.05, 3.3, '#8fb8d8', 7.35); // brick joints
  }
  signPlane(FWU_SIGNS.gateArch, 30, 7.35, -163.74, 16.6, 2.95, '#a9cfe8', '#10294f', Math.PI);
  signPlane(FWU_SIGNS.gateArchInside, 30, 7.35, -162.26, 16.6, 2.95, '#a9cfe8', '#10294f', 0);
  // Pillar faces, inside AND outside: same light sky-blue brick.
  for (const px of [23.6, 36.4]) for (const faceZ of [-164.0, -162.0]) {
    box(px, faceZ, 1.9, 0.12, 5.4, '#a9cfe8', 2.7, 0, 'brick');
    const courseZ = faceZ + (faceZ < -163 ? -0.07 : 0.07);
    for (let i = 0; i < 11; i++) box(px, courseZ, 1.9, 0.05, 0.09, '#7fa8c9', 0.35 + i * 0.5);
    for (let i = 0; i < 3; i++) box(px - 0.55 + i * 0.55, courseZ, 0.09, 0.05, 5.4, '#8fb8d8');
  }
  // Brick inner pillar faces (red/orange) with pale mortar courses.
  for (const [px, dir] of [[23.6, 1], [36.4, -1]] as const) {
    box(px + dir * 1.0, -163, 0.18, 1.85, 5.4, '#a85438');
    for (let i = 0; i < 9; i++) box(px + dir * 1.12, -163, 0.1, 1.85, 0.12, '#d8c8b0', 0.45 + i * 0.58);
  }
  // Kalash relief bases on pillar heads: stepped gold/red pot + finial.
  for (const px of [23.6, 36.4]) {
    box(px, -163, 1.5, 1.5, 0.35, '#2e7d4f', 6.05); // painted kalash base: green
    const pot = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 9), mat('#d97a26')); // painted orange pot
    pot.scale.y = 0.82; pot.position.set(px, 6.72, -163); pot.castShadow = true; g.add(pot);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 0.42, 10), mat('#2e7d4f')); // green neck band
    neck.position.set(px, 7.32, -163); g.add(neck);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.85, 9), mat('#e8c85a'));
    finial.position.set(px, 7.95, -163); finial.castShadow = true; g.add(finial);
    // Painted kalash detail: pot ridge bands, mango-leaf crown, coconut.
    for (const [ry2, rr] of [[6.45, 0.6], [6.95, 0.52]] as const) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.055, 6, 18), mat('#c22e2e'));
      band.rotation.x = Math.PI / 2; band.position.set(px, ry2, -163); g.add(band);
    }
    for (let leafI = 0; leafI < 5; leafI++) {
      const a = (leafI / 5) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.72, 6), mat('#2e7d4f'));
      leaf.position.set(px + Math.cos(a) * 0.34, 7.62, -163 + Math.sin(a) * 0.34);
      leaf.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55);
      leaf.castShadow = true; g.add(leaf);
    }
    const coconut = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), mat('#6b3a32'));
    coconut.position.set(px, 7.78, -163); coconut.castShadow = true; g.add(coconut);
  }
  // Arch emblem, both faces: dark disc + gold ring + 8-point star on a
  // pedestal at the beam apex (photo apex emblem), sky-blue gate kept.
  box(30, -163, 1.5, 1.2, 0.5, '#8fb8d8', 9.85);
  for (const fz of [-163.78, -162.22]) {
    const out = fz < -163 ? -1 : 1;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.16, 24), mat('#22303c'));
    disc.rotation.x = Math.PI / 2; disc.position.set(30, 10.85, fz); disc.castShadow = true; g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.07, 6, 28), mat('#e8c85a'));
    ring.position.set(30, 10.85, fz + out * 0.08); g.add(ring);
    for (let spike = 0; spike < 8; spike++) {
      const a = (spike / 8) * Math.PI * 2;
      const sMesh = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.52, 5), mat('#e8c85a'));
      sMesh.scale.z = 0.45;
      sMesh.position.set(30 + Math.cos(a) * 0.42, 10.85 + Math.sin(a) * 0.42, fz + out * 0.14);
      sMesh.rotation.z = a - Math.PI / 2; g.add(sMesh);
    }
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 0), mat('#c22e2e'));
    core.scale.z = 0.5; core.position.set(30, 10.85, fz + out * 0.16); g.add(core);
  }
  // Pillar text: WELCOME (west) + स्वागतम् (east), vertical navy on
  // sky blue, same on both faces (updated gate).
  for (const [pz, rot] of [[-164.1, Math.PI], [-161.9, 0]] as const) {
    signPlane([...'WELCOME'], 23.6, 3.4, pz, 1.7, 3.6, '#a9cfe8', '#10294f', rot);
    signPlane(['स्वा', 'ग', 'तम्'], 36.4, 3.4, pz, 1.7, 3.6, '#a9cfe8', '#10294f', rot);
  }
  // Star/flower relief medallions on both pillars, both faces.
  for (const px of [23.6, 36.4]) for (const fz of [-164.05, -161.88]) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.14, 20), mat('#22303c'));
    disc.rotation.x = Math.PI / 2; disc.position.set(px, 5.05, fz); g.add(disc); // dark circle
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), mat('#e8c85a'));
    star.scale.set(1, 1, 0.3);
    star.position.set(px, 5.05, fz + (fz < -163 ? -0.12 : 0.12));
    g.add(star); // gold star centre
    for (let petal = 0; petal < 8; petal++) { // red flower ring
      const a = (petal / 8) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 0), mat('#c22e2e'));
      p.scale.z = 0.4;
      p.position.set(px + Math.cos(a) * 0.68, 5.05 + Math.sin(a) * 0.68, fz + (fz < -163 ? -0.1 : 0.1));
      g.add(p);
    }
    // Eight-pointed gold star spikes + white dot ring + red centre, so the
    // medallion reads as flower+star relief, not a plain disc.
    const out = fz < -163 ? -1 : 1;
    for (let spike = 0; spike < 8; spike++) {
      const a = (spike / 8) * Math.PI * 2 + Math.PI / 8;
      const sMesh = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.44, 5), mat('#e8c85a'));
      sMesh.scale.z = 0.45;
      sMesh.position.set(px + Math.cos(a) * 0.38, 5.05 + Math.sin(a) * 0.38, fz + out * 0.16);
      sMesh.rotation.z = a - Math.PI / 2; g.add(sMesh);
      const dot = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), mat('#f4f6f8'));
      dot.scale.z = 0.5;
      dot.position.set(px + Math.cos(a) * 0.86, 5.05 + Math.sin(a) * 0.86, fz + out * 0.12);
      g.add(dot);
    }
    const centre = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), mat('#c22e2e'));
    centre.scale.z = 0.55; centre.position.set(px, 5.05, fz + out * 0.2); g.add(centre);
  }
  // Nepal flag on the RIGHT pillar (east, x=36.4, inside view): double
  // pennant, blue border behind crimson, white moon/sun dots, on a pole.
  box(37.9, -161.7, 0.12, 0.12, 4.6, '#8a8f94', 4.4);
  for (const [scale, color, fz] of [[1.12, '#003893', -161.72], [1, '#dc143c', -161.66]] as const) {
    const flagShape = new THREE.Shape([
      new THREE.Vector2(0, 0), new THREE.Vector2(1.55 * scale, -0.42 * scale),
      new THREE.Vector2(0.55 * scale, -0.78 * scale), new THREE.Vector2(1.7 * scale, -1.28 * scale),
      new THREE.Vector2(0, -1.85 * scale),
    ]);
    const flagGeo = new THREE.ShapeGeometry(flagShape);
    { // cloth wave: bend the pennant out of plane toward the fly end
      const pos = flagGeo.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) pos.setZ(vi, Math.sin(pos.getX(vi) * 3.1) * 0.09 * (pos.getX(vi) / 1.7));
      flagGeo.computeVertexNormals();
    }
    const flag = new THREE.Mesh(flagGeo, mat(color, true));
    flag.position.set(37.96, 6.55, fz); flag.castShadow = true; g.add(flag);
  }
  { const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), mat('#e8c85a'));
    ball.position.set(37.9, 6.85, -161.7); g.add(ball); } // pole finial
  for (const [fy, r] of [[6.05, 0.17], [5.15, 0.21]] as const) {
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 12), mat('#f4f6f8'));
    dot.rotation.x = Math.PI / 2; dot.position.set(38.45, fy, -161.6); g.add(dot);
  }
  // SILVER scroll gates, OPEN INWARD (into campus, south): each leaf hinged
  // at its pillar and swung ~66 degrees inward, as in the inside photo.
  for (const [hingeX, dir] of [[24.8, 1], [35.2, -1]] as const) {
    const leaf = new THREE.Group();
    leaf.position.set(hingeX, 0, -163);
    leaf.rotation.y = -dir * 1.15; // swing toward +z (inward)
    // Movable leaf (user 10 Dec): excluded from mergeStatic, named and
    // tagged so FwuGateController can pivot it on the hinge after
    // worker serialisation (name + numeric material userData survive).
    const leafMat = (color: string) => {
      const m = mat(color).clone();
      m.userData = { ...mat(color).userData, fwuGateLeaf: dir };
      return m;
    };
    const leafGeos: THREE.BufferGeometry[] = [];
    const lbox = (lx: number, w: number, d: number, h: number, _color: string, y: number) => {
      const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      geo.translate(dir * lx, y, 0); leafGeos.push(geo);
    };
    lbox(2.75, 5.5, 0.16, 0.28, '#c9cdd1', 3.15); lbox(2.75, 5.5, 0.16, 0.28, '#c9cdd1', 0.35);
    for (let i = 0; i <= 10; i++) lbox(0.15 + i * 0.52, 0.09, 0.09, 2.9, '#d4d8db', 1.75);
    for (let i = 0; i < 5; i++) lbox(2.75, 5.5, 0.09, 0.12, '#d4d8db', 0.8 + i * 0.55);
    for (let i = 0; i < 4; i++) { // silver scrollwork curls along gate top
      const curl = new THREE.TorusGeometry(0.42, 0.07, 5, 14).toNonIndexed();
      curl.translate(dir * (0.8 + i * 1.3), 3.55, 0); leafGeos.push(curl);
      const curl2 = new THREE.TorusGeometry(0.26, 0.055, 5, 12).toNonIndexed(); // second smaller row
      curl2.translate(dir * (1.45 + i * 1.3), 2.62, 0); leafGeos.push(curl2);
    }
    for (let i = 0; i <= 10; i++) { // spear finials on every vertical bar
      const spear = new THREE.ConeGeometry(0.11, 0.42, 6).toNonIndexed();
      spear.translate(dir * (0.15 + i * 0.52), 3.52, 0); leafGeos.push(spear);
    }
    for (const hy of [0.6, 1.75, 2.9]) { // hinge barrels on the pillar edge
      const barrel = new THREE.CylinderGeometry(0.14, 0.14, 0.55, 8).toNonIndexed();
      barrel.translate(dir * 0.02, hy, 0); leafGeos.push(barrel);
      const strap = new THREE.BoxGeometry(0.85, 0.16, 0.06).toNonIndexed(); // hinge strap
      strap.translate(dir * 0.45, hy, 0.1); leafGeos.push(strap);
    }
    { // diagonal brace, centre medallion ring, meeting-edge latch plate
      const brace = new THREE.BoxGeometry(5.9, 0.14, 0.07).toNonIndexed();
      brace.rotateZ(dir * Math.atan2(2.5, 5.3)); brace.translate(dir * 2.75, 1.75, -0.09); leafGeos.push(brace);
      const ring = new THREE.TorusGeometry(0.62, 0.08, 6, 20).toNonIndexed();
      ring.translate(dir * 2.75, 1.78, 0.1); leafGeos.push(ring);
      const hub = new THREE.IcosahedronGeometry(0.2, 0).toNonIndexed();
      hub.scale(1, 1, 0.5); hub.translate(dir * 2.75, 1.78, 0.12); leafGeos.push(hub);
      const latch = new THREE.BoxGeometry(0.34, 0.9, 0.1).toNonIndexed();
      latch.translate(dir * 5.32, 1.6, 0.12); leafGeos.push(latch);
      const kick = new THREE.BoxGeometry(5.5, 0.34, 0.08).toNonIndexed(); // bottom kick rail
      kick.translate(dir * 2.75, 0.55, 0.09); leafGeos.push(kick);
    }
    const leafMesh = new THREE.Mesh(mergeGeometries(leafGeos, false)!, leafMat('#ccd1d5'));
    leafMesh.name = 'fwu-gate-leaf'; leafMesh.userData.keep = true; leafMesh.castShadow = true;
    leaf.add(leafMesh);
    g.add(leaf);
  }
  // Dark brick wall flanking gate + barbed-wire strands on angled posts.
  wallRun(-90, -163, 22.4, -163, '#6b3a32', 2.7); wallRun(37.6, -163, 130, -163, '#6b3a32', 2.7);
  for (const wy of [3.05, 3.4, 3.75]) {
    box(-34, -163, 112, 0.07, 0.07, '#4a4a4c', wy); box(84, -163, 92, 0.07, 0.07, '#4a4a4c', wy);
  }
  for (let x = -86; x <= 126; x += 13) {
    if (x > 18 && x < 42) continue;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.14), mat('#4a4a4c'));
    post.position.set(x, 3.25, -163); post.rotation.z = 0.5; g.add(post);
  }

  // ---- Boundary: mixed, per reference — clear wall on north (gate gap),
  // partial east/west segments, south is road + ditch + tree line, not wall.
  // North wall gap ends exactly at the gate brick-wall ends (22.4 / 37.6).
  wallRun(-298, -163, 22.4, -163); wallRun(37.6, -163, 298, -163);
  wallRun(298, -163, 298, 40); wallRun(298, 90, 298, 168); // east, gap mid
  wallRun(-298, -163, -298, -30); wallRun(-298, 60, -298, 168); // west, gap mid
  cornerPosts(FWU_LAYOUT.campusWallCorners); // exact campus wall corners
  flat(0, 171, 596, 3.4, '#5f7050', 0, 0.08); // south ditch/canal line
  flat(0, 176, 596, 6, '#9a8f78', 0, 0.07); // south main road dusty shoulder
  // East road (Street View verified 10 Dec): asphalt 5-6 m, faded
  // yellow edges, black-white kerb blocks in sections, open drains,
  // brick+barbed campus wall west, pale blue wall east, poles/wires,
  // no centre line, no pavement.
  flat(313, 0, 9, 340, '#b8ab90', 0, 0.07); // earth shoulder
  flat(313, 0, 5.6, 340, '#878e94', 0, 0.11); // asphalt
  flat(310.5, 0, 0.35, 340, '#e8b13c', 0, 0.14); flat(315.5, 0, 0.35, 340, '#e8b13c', 0, 0.14); // faded yellow edges
  flat(308.6, 0, 1.3, 340, '#5f7050', 0, 0.08); flat(317.4, 0, 1.3, 340, '#5f7050', 0, 0.08); // open drains
  for (let z = -160; z <= 160; z += 4) { // black-white kerb blocks, sections only
    if (Math.floor((z + 160) / 40) % 2) continue;
    const c = (z / 4) % 2 ? '#22303c' : '#f4f2ec';
    box(309.9, z, 0.55, 3.6, 0.42, c, 0.21); box(316.1, z, 0.55, 3.6, 0.42, c, 0.21);
  }
  wallRun(321, -165, 321, 168, '#a9cfe8', 2.4); // pale blue wall east
  for (let z = -150; z <= 160; z += 38) { // poles + sagging wires east side
    box(319, z, 0.32, 0.32, 8.5, '#55606a', 4.25);
    box(319, z, 2.2, 0.18, 0.18, '#55606a', 8.1);
    if (z < 160) for (const wy of [8.1, 7.6]) box(319, z + 19, 0.06, 38, 0.06, '#22303c', wy - 0.35);
  }
  // Boundary wall coping + pillars at intervals, minute detail.
  for (let x = -290; x <= 290; x += 29) {
    if (Math.abs(x - 30) < 16) continue;
    box(x, -163, 0.9, 0.9, 2.7, '#cfc4ae');
  }

  // ---- Trees: instanced broadleaf boundary + poplar row + courtyard ----
  const spots: [number, number, number][] = [];
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let x = -290; x <= 290; x += 14) { // north + south boundaries, dense
    if (Math.abs(x - 30) > 22) spots.push([x + rnd() * 6 - 3, -152 + rnd() * 6, 0.9 + rnd() * 0.5]); // 22m clear half-width: gate/sign unoccluded
    spots.push([x + rnd() * 6 - 3, 158 + rnd() * 6, 0.9 + rnd() * 0.5]);
  }
  for (let z = -140; z <= 150; z += 15) { // east dense, west sparser
    spots.push([286 + rnd() * 6, z + rnd() * 6, 0.95 + rnd() * 0.55]);
    if (rnd() < 0.55) spots.push([-288 + rnd() * 6, z + rnd() * 6, 0.85 + rnd() * 0.5]);
  }
  for (let i = 0; i < 84; i++) { // informal clusters east + around buildings
    spots.push([150 + rnd() * 130, 55 + rnd() * 110, 0.8 + rnd() * 0.6]);
  }
  spots.push([35, 133, 1.25]); // donut courtyard tree
  spots.push([-225, 96, 1.05], [-245, 118, 0.9], [-205, 118, 0.9]); // U courtyard trees
  spots.push([30, -96, 0.95], [2, -46, 0.9], [58, -46, 0.9]); // triangular garden corners, outside hedges
  // Entrance axes stay clear: no random tree in front of Engineering
  // sign/steps (x 14-46, z 140-182) or the main gate drive.
  for (let i = spots.length - 1; i >= 0; i--) {
    const [sx, sz] = spots[i];
    if (sx > 14 && sx < 46 && sz > 140 && sz < 182) spots.splice(i, 1);
  }
  spots.push([244, -44, 1.15], [244, -8, 1.1], [244, 34, 1.15], [280, 2, 1.05]); // east pair in dense trees
  spots.push([-115, 92, 1.1], [-132, 140, 1.0], [-88, 146, 1.0]);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6), mat('#5d4630'), spots.length);
  // Irregular canopy: seeded radial displacement so crowns are lumpy
  // broadleaf masses, not identical lollipop spheres (visual audit).
  const crownGeo = new THREE.IcosahedronGeometry(4.2, 1);
  {
    const pos = crownGeo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453;
      v.multiplyScalar(0.84 + (h - Math.floor(h)) * 0.34);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    crownGeo.computeVertexNormals();
  }
  const crown = new THREE.InstancedMesh(crownGeo, mat('#e8f0e2', false, 'foliage'), spots.length); // near-white: instance tint carries colour
  const crown2 = new THREE.InstancedMesh(crownGeo, mat('#e8f0e2', false, 'foliage'), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  spots.forEach(([x, z, sc], i) => {
    e.set(0, rnd() * Math.PI, 0); q.setFromEuler(e);
    p.set(x, 1.7 * sc, z); s.set(sc, sc, sc);
    trunk.setMatrixAt(i, m4.compose(p, q, s));
    p.set(x, (3.4 + 3.1) * sc, z); s.set(sc * (0.95 + rnd() * 0.3), sc * (0.72 + rnd() * 0.28), sc * (0.95 + rnd() * 0.3));
    crown.setMatrixAt(i, m4.compose(p, q, s));
    // Per-tree canopy tint: dusty olive to deep green, no two alike.
    crown.setColorAt(i, new THREE.Color().setHSL(0.25 + rnd() * 0.06, 0.30 + rnd() * 0.20, 0.23 + rnd() * 0.13));
    // Second offset lobe: multi-lobe crown silhouette, one extra draw call.
    p.set(x + (rnd() - 0.5) * 4.4 * sc, (3.4 + 2.2) * sc, z + (rnd() - 0.5) * 4.4 * sc);
    s.set(sc * 0.58, sc * 0.46, sc * 0.58);
    crown2.setMatrixAt(i, m4.compose(p, q, s));
    crown2.setColorAt(i, new THREE.Color().setHSL(0.25 + rnd() * 0.06, 0.30 + rnd() * 0.20, 0.25 + rnd() * 0.13));
  });
  trunk.name = 'detail-fwu-trunks'; crown.name = 'detail-fwu-crowns'; crown2.name = 'detail-fwu-crowns2';
  trunk.castShadow = crown.castShadow = crown2.castShadow = true;
  if (crown.instanceColor) crown.instanceColor.needsUpdate = true;
  if (crown2.instanceColor) crown2.instanceColor.needsUpdate = true;
  g.add(trunk, crown, crown2);
  // Contact shadow discs under canopy trees (instanced, one draw call).
  const discs = new THREE.InstancedMesh(new THREE.CircleGeometry(4.6, 14),
    new THREE.MeshBasicMaterial({ color: '#2e2a1e', transparent: true, opacity: 0.16, depthWrite: false }), spots.length);
  spots.forEach(([x, z, sc], i) => {
    e.set(-Math.PI / 2, 0, 0); q.setFromEuler(e);
    p.set(x + 1.2, 0.05, z + 0.8); s.set(sc, sc, sc);
    discs.setMatrixAt(i, m4.compose(p, q, s));
  });
  discs.name = 'detail-fwu-discs'; discs.renderOrder = 1; g.add(discs);
  // Ground patch variation: olive/bare/grass patches, seeded, so fields
  // are not one flat toy colour. Proportions echo WorldCover fractions.
  const patchCols = ['#97a35f', '#b3a878', '#7d8f52', '#c0af7e'];
  for (let i = 0; i < 90; i++) {
    const px = -285 + rnd() * 570, pz = -155 + rnd() * 205;
    patchDisc(px, pz, 14 + rnd() * 34, 9 + rnd() * 22, patchCols[i % 4], rnd() * 0.6, 0.07);
  }
  // Poplar-like row, south-central field: slim tall cones.
  const poplars = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 11, 7), mat('#4a7040'), 16);
  for (let i = 0; i < 16; i++) {
    p.set(-70 + i * 9, 5.5, 28 + (i % 2) * 2);
    s.set(1, 0.9 + (i % 3) * 0.12, 1);
    poplars.setMatrixAt(i, m4.compose(p, q.identity(), s));
  }
  poplars.name = 'detail-fwu-poplars'; poplars.castShadow = true;
  g.add(poplars);

  // ---- Every-scene small-plant/detail pass ----
  // Generic plant forms only (round/cylindrical/conical/untrimmed, tufts,
  // saplings, leafless/slender trees): species are not identifiable at
  // reference resolution and are never claimed. No drums, no goalposts.
  const shrubBall = (x: number, z: number, r: number, color = '#41663a', squash = 0.82) => {
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color));
    s.scale.y = squash;
    s.position.set(x, r * squash * 0.92, z);
    s.castShadow = true;
    g.add(s);
    return s;
  };
  const tuft = (x: number, z: number, h = 0.55, color = '#6d7f45') => {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.34, h, 6), mat(color));
    t.position.set(x, h / 2, z);
    g.add(t);
  };
  const potPlant = (x: number, z: number) => {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.36, 0.72, 9), mat('#b05a38'));
    pot.position.set(x, 0.36, z); pot.castShadow = true; g.add(pot);
    shrubBall(x, z, 0.62, '#4d7342').position.y = 1.12;
  };
  const sapling = (x: number, z: number, h = 2.1) => {
    box(x, z, 0.13, 0.13, h, '#5d4630');
    box(x + 0.45, z, 0.09, 0.09, h * 0.82, '#8a6f4d'); // support stake
    box(x + 0.22, z, 0.55, 0.07, 0.09, '#8a6f4d', h * 0.62); // tie bar
    shrubBall(x, z, 0.85, '#5a7f46', 0.95).position.y = h + 0.55;
  };
  const leaflessTree = (x: number, z: number, h = 6.5) => {
    const trunkMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, h, 7), mat('#6b5138'));
    trunkMesh.position.set(x, h / 2, z); trunkMesh.castShadow = true; g.add(trunkMesh);
    for (let i = 0; i < 7; i++) { // bare branches, no crown blob
      const a = (i / 7) * Math.PI * 2 + x * 0.01;
      const len = 2.4 - (i % 3) * 0.45;
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, len, 5), mat('#6b5138'));
      br.position.set(x + Math.cos(a) * len * 0.32, h - 0.5 + (i % 3) * 0.55, z + Math.sin(a) * len * 0.32);
      br.rotation.z = Math.cos(a) * 0.85;
      br.rotation.x = -Math.sin(a) * 0.85;
      br.castShadow = true;
      g.add(br);
    }
  };
  const slenderTree = (x: number, z: number, h = 8.5) => {
    box(x, z, 0.24, 0.24, h * 0.62, '#5d4630');
    const crownMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 1), mat('#4d7342'));
    crownMesh.scale.set(0.78, 1.9, 0.78);
    crownMesh.position.set(x, h * 0.82, z);
    crownMesh.castShadow = true;
    g.add(crownMesh);
  };
  const utilityPole = (x: number, z: number, ry = 0) => {
    box(x, z, 0.34, 0.34, 8.6, '#7a7d80');
    box(x, z, 2.6, 0.18, 0.22, '#5a5e62', 8.05, ry); // crossarm
    box(x, z, 1.9, 0.16, 0.2, '#5a5e62', 7.25, ry);
    for (const off of [-1.1, 0, 1.1])
      box(x + Math.cos(ry) * off, z - Math.sin(ry) * off, 0.2, 0.2, 0.42, '#e8e2d2', 8.35); // insulators
  };

  // 1) Gate garden: two triangular planting plots flanking the pale spine
  // path, pale gravel edging, round shrubs, guard-building detail.
  for (const sgn of [-1, 1]) {
    const plot = new THREE.Shape([
      new THREE.Vector2(30 + sgn * 1.9, 87),
      new THREE.Vector2(30 + sgn * 16.5, 54.5),
      new THREE.Vector2(30 + sgn * 1.9, 54.5),
    ]);
    const plotMesh = new THREE.Mesh(new THREE.ShapeGeometry(plot), mat(sgn < 0 ? '#7da35a' : '#74994f'));
    plotMesh.rotation.x = -Math.PI / 2;
    plotMesh.position.y = 0.225;
    plotMesh.receiveShadow = true;
    g.add(plotMesh);
  }
  flat(28.1, -71, 0.55, 40, '#e6dcc2', 0, 0.27); flat(31.9, -71, 0.55, 40, '#e6dcc2', 0, 0.27); // pale path edging
  flat(30, -60.1, 29, 0.55, '#e6dcc2', 0, 0.27); flat(30, -63.9, 29, 0.55, '#e6dcc2', 0, 0.27);
  for (let i = 0; i < 5; i++) for (const sgn of [-1, 1]) // round shrubs, rows widen toward base
    shrubBall(30 + sgn * (4.6 + i * 1.7), -83 + i * 6.4, 0.72, i % 2 ? '#3f6b35' : '#4d7342');
  // Guard building (48,-140): west door/window bars, porch, pots, hedge, path.
  box(40.85, -136.5, 0.35, 2.2, 2.7, '#4a3524', 1.35); // door facing drive
  for (let i = 0; i < 4; i++) box(40.8, -142.6 + i * 0.85, 0.16, 0.14, 2.4, '#55606a', 1.7); // window bars
  box(39.6, -139, 2.6, 7.5, 0.32, '#8d9299', 3.05); // porch slab
  for (const pz of [-142.2, -135.8]) box(38.6, pz, 0.34, 0.34, 3.0, '#d8cfc0');
  flat(36.5, -139, 6, 3.4, '#d8c49a', 0, 0.13); // pale path guard -> drive
  potPlant(39.2, -134.6); potPlant(39.2, -143.4);
  for (let i = 0; i < 5; i++) shrubBall(43 + i * 2.6, -133.6, 0.68, '#41663a'); // hedge row, north side

  // 2) Engineering: sapling lawn (north strip inside compound), bare west
  // yard, leafless trees at the SW corner.
  flat(45, 67.5, 128, 8, '#7d9a55', 0, 0.1); // sapling lawn inside north wall
  for (let i = 0; i < 12; i++) sapling(-14 + i * 10.5, 67.5 + (i % 2) * 2.2 - 1.1, 1.9 + (i % 3) * 0.3);
  flat(-13, 118, 22, 104, '#c2a87e', 0, 0.085); // bare-earth west yard
  for (let i = 0; i < 10; i++) {
    flat(-20 + ((i * 13) % 15), 76 + i * 9.5, 5 + (i % 3) * 2, 4.5, i % 2 ? '#b39a6e' : '#cdb088', i * 0.17, 0.1);
    tuft(-21 + ((i * 7) % 16), 80 + i * 9, 0.5);
  }
  leaflessTree(-19, 163, 7.2); leaflessTree(-8, 169, 6.1); leaflessTree(-21, 148, 5.6);

  // 3) Management cylindrical shrubs between the conical row and facade.
  for (let i = 0; i < 8; i++) {
    const cx = -124 + i * 6.8 + (i > 3 ? 3.4 : 0); // gap at central entrance
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.8, 1.7, 10), mat(i % 2 ? '#356030' : '#3f6b35'));
    cyl.position.set(cx, 0.85, 106.3);
    cyl.castShadow = true;
    g.add(cyl);
    shrubBall(cx, 106.3, 0.72, '#41663a', 0.45).position.y = 1.78; // rounded top
  }

  // 4) U-block hedge row across the courtyard north edge + pots/tufts.
  for (let i = 0; i < 11; i++) {
    if (i === 5) continue; // centre path gap
    shrubBall(-250 + i * 5, 88.5, 1.05, i % 2 ? '#3f6b35' : '#356030', 0.75);
  }
  box(-237.5, 88.5, 21, 1.3, 0.8, '#356030', 0.4); box(-212.5, 88.5, 21, 1.3, 0.8, '#356030', 0.4); // hedge body
  potPlant(-231, 93); potPlant(-219, 93);
  for (let i = 0; i < 8; i++) tuft(-252 + i * 7.5, 92.5, 0.5);

  // 5) Siddhanath: broken wall segments, white shed NW, orange-roof shed SE.
  // (Pitch markings already modelled; goalposts are NOT added — not resolved.)
  const siddWalls: [number, number, number, number][] = [
    [-292, -112, -238, -112], [-226, -112, -160, -112], // north, with gap
    [-292, -112, -292, -62], [-292, -48, -292, 8], // west, with gap
    [-292, 18, -238, 18], [-150, 18, -104, 18], // south segments
  ];
  for (const [x1, z1, x2, z2] of siddWalls) {
    wallRun(x1, z1, x2, z2, '#c9bda2', 1.9);
    box(x1, z1, 0.85, 0.85, 2.3, '#b8a888'); box(x2, z2, 0.85, 0.85, 2.3, '#b8a888'); // segment end pillars
  }
  building(-274, -100, 13, 8, 3.6, '#f4f2ec', '#8d9299', 'gable'); // white shed, NW
  box(-274, -95.8, 2.4, 0.3, 2.5, '#4a3524', 1.25); // shed door
  building(-112, 10, 12, 8, 3.8, '#f3ead8', '#d96f26', 'gable'); // orange-roof shed, SE
  box(-112, 5.8, 2.6, 0.3, 2.6, '#4a3524', 1.3);
  for (let i = 0; i < 10; i++) tuft(-286 + i * 18, -108.5, 0.55); // weeds along north wall

  // 6) Centre/east field: patchy grass, weed tufts, stones, slender trees.
  for (let i = 0; i < 36; i++) {
    const px = -18 + ((i * 53) % 228), pz = -108 + ((i * 37) % 104);
    patchDisc(px, pz, 10 + (i % 4) * 5, 7 + (i % 3) * 4,
      ['#a9a06b', '#7d8f52', '#97a35f', '#b3a878'][i % 4], (i % 5) * 0.14, 0.085);
  }
  for (let i = 0; i < 48; i++)
    tuft(-14 + ((i * 41) % 224), -106 + ((i * 29) % 100), 0.45 + (i % 3) * 0.16, i % 2 ? '#6d7f45' : '#7d8f52');
  for (let i = 0; i < 28; i++) {
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32 + (i % 3) * 0.14, 0), mat(i % 2 ? '#9a958c' : '#b0aa9e'));
    stone.scale.y = 0.62;
    stone.position.set(-10 + ((i * 47) % 216), 0.2, -102 + ((i * 31) % 94));
    stone.rotation.y = i * 0.7;
    g.add(stone);
  }
  for (let i = 0; i < 10; i++) // slender trees along field edges, clear of tracks
    slenderTree(i < 5 ? -24 + i * 4 : 196 + (i - 5) * 6, i < 5 ? -96 + i * 22 : -88 + (i - 5) * 21, 7.6 + (i % 3) * 0.9);

  // 7) East: grey sheds west of the east pair + ditch along the east edge.
  building(238, -52, 14, 9, 4.2, '#c9cdd1', '#7d8288', 'gable');
  building(238, 56, 14, 9, 4.2, '#bfc4c9', '#6f757c', 'gable');
  box(238, -47.3, 2.6, 0.3, 2.7, '#4a545c', 1.35); box(238, 51.3, 2.6, 0.3, 2.7, '#4a545c', 1.35); // shed doors
  flat(279, -4, 3.6, 150, '#4f6440', 0, 0.09); // east ditch line
  for (let i = 0; i < 6; i++) flat(279, -62 + i * 23, 2.2, 13, '#5f7f7a', 0, 0.12); // ditch water glints
  for (let i = 0; i < 16; i++) tuft(276.6, -72 + i * 9.2, 0.6);
  box(262, 46, 30, 3.2, 0.5, '#b8a888', 0.25); // culvert crossing over ditch line

  // 8) Herringbone paver path (gate garden base -> south drive) with red
  // flower rows flanking. Alternating +/-45 degree pavers.
  flat(30, -28, 5.2, 40, '#cbbfa8', 0, 0.12); // paver bed
  for (let row = 0; row < 18; row++) for (let col = 0; col < 4; col++) {
    const px = 28.35 + col * 1.1 + (row % 2) * 0.3, pz = -46.5 + row * 2.05;
    box(px, pz, 1.45, 0.72, 0.16, (row + col) % 2 ? '#a9705a' : '#b98a6e', 0.19, (row + col) % 2 ? Math.PI / 4 : -Math.PI / 4);
  }
  for (let i = 0; i < 14; i++) for (const sgn of [-1, 1]) {
    shrubBall(30 + sgn * 3.6, -46 + i * 2.8, 0.5, '#41663a', 0.7);
    box(30 + sgn * 3.6, -46 + i * 2.8, 0.55, 0.55, 0.4, '#c94f4f', 0.72); // red flowers
  }

  // 9) Small plants everywhere: entrance pots, wall-base tufts, untrimmed
  // irregular facade shrubs (varied scale/rotation, not clipped shapes).
  for (const [px, pz] of [[22, 163], [38, 163], [24, 166], [36, 166]] as const) potPlant(px, pz); // Engineering
  for (const [px, pz] of [[-108, 105], [-92, 105], [-106, 102.8], [-94, 102.8]] as const) potPlant(px, pz); // Management
  for (const [px, pz] of [[-70, 86], [-50, 86], [-70, 106], [-50, 106]] as const) potPlant(px, pz); // Library compound
  for (let i = 0; i < 40; i++) { // tufts along compound/boundary wall bases
    const along = -280 + i * 14.5;
    if (Math.abs(along - 30) > 12) tuft(along, -159.8, 0.5);
    tuft(-24 + (i % 12) * 12, 172.2, 0.48);
  }
  for (let i = 0; i < 16; i++) { // untrimmed facade shrubs, Engineering + Management
    const eng = i < 10;
    const s = shrubBall(eng ? 12 + i * 5.4 : -122 + (i - 10) * 9, eng ? 161.2 : 107.6,
      0.95 + (i % 4) * 0.28, i % 2 ? '#4d7342' : '#3f6b35', 0.68 + (i % 3) * 0.14);
    s.scale.x = 1 + (i % 3) * 0.35;
    s.rotation.y = i * 0.83;
  }

  // 10) Walls/roads/ditch/utility poles: poles + wires along south road and
  // east edge, south ditch water, wall pillars on east/west segments.
  for (let i = 0; i < 8; i++) utilityPole(-262 + i * 74, 181.5, 0);
  for (let i = 0; i < 7; i++) utilityPole(304, -138 + i * 46, Math.PI / 2);
  for (const wy of [8.32, 7.5]) { // sagging-look straight wire runs between poles
    box(-3, 181.5, 522, 0.06, 0.06, '#3c4044', wy);
    box(304, 0, 0.06, 282, 0.06, '#3c4044', wy);
  }
  for (let i = 0; i < 8; i++) flat(-252 + i * 72, 171, 42, 2.0, '#5f7f7a', 0, 0.12); // south ditch water
  for (let i = 0; i < 24; i++) tuft(-284 + i * 24.5, 168.6, 0.58); // ditch bank grass
  box(30, 171, 12, 4.2, 0.55, '#b8a888', 0.28); // culvert where drive meets south road
  for (let z = -140; z <= 150; z += 29) { // east/west wall pillars
    if (z < 40 || z > 90) box(298, z, 0.9, 0.9, 2.7, '#cfc4ae');
    if (z < -30 || z > 60) box(-298, z, 0.9, 0.9, 2.7, '#cfc4ae');
  }

  // 11) Commit-17 lawns: Management strip and open fields are patchy, not
  // uniform green — bare-earth worn patches, weed tufts and scattered
  // stones, plus round shrubs carrying red flowers along the lawn edges.
  for (let i = 0; i < 10; i++) // Management lawn bare patches
    flat(-128 + ((i * 29) % 52), 99.6 + ((i * 7) % 5), 4.5 + (i % 3) * 1.8, 2.2,
      i % 2 ? '#b3a878' : '#a3906a', i * 0.21, 0.14);
  for (let i = 0; i < 18; i++) // Management lawn weeds
    tuft(-130 + ((i * 17) % 56), 99.2 + ((i * 11) % 6), 0.42 + (i % 3) * 0.14,
      i % 2 ? '#6d7f45' : '#7d8f52');
  for (let i = 0; i < 12; i++) { // Management lawn stones
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 + (i % 3) * 0.1, 0),
      mat(i % 2 ? '#9a958c' : '#b0aa9e'));
    stone.scale.y = 0.6;
    stone.position.set(-127 + ((i * 23) % 50), 0.16, 99.8 + ((i * 13) % 5));
    stone.rotation.y = i * 0.9;
    g.add(stone);
  }
  for (let i = 0; i < 14; i++) // extra field bare/worn patches
    flat(-16 + ((i * 61) % 218), -104 + ((i * 43) % 96), 9 + (i % 4) * 4, 6 + (i % 3) * 3,
      i % 2 ? '#bfa87c' : '#a99a6e', (i % 5) * 0.17, 0.1);
  for (let i = 0; i < 24; i++) // extra field weeds
    tuft(-12 + ((i * 47) % 214), -100 + ((i * 37) % 92), 0.45 + (i % 3) * 0.15,
      i % 2 ? '#6d7f45' : '#87955a');
  for (let i = 0; i < 16; i++) { // extra field stones
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + (i % 3) * 0.13, 0),
      mat(i % 2 ? '#9a958c' : '#b0aa9e'));
    stone.scale.y = 0.62;
    stone.position.set(-8 + ((i * 53) % 208), 0.19, -98 + ((i * 41) % 88));
    stone.rotation.y = i * 0.64;
    g.add(stone);
  }
  for (let i = 0; i < 12; i++) { // round shrubs + red flower heads
    const onMgmt = i < 7;
    const sx = onMgmt ? -126 + i * 8.6 + (i > 2 ? 4 : 0) : -4 + (i - 7) * 16;
    const sz = onMgmt ? 100.6 : 12.5;
    shrubBall(sx, sz, 0.78, i % 2 ? '#3f6b35' : '#4d7342', 0.8);
    for (let f = 0; f < 4; f++)
      box(sx - 0.45 + (f % 2) * 0.9, sz - 0.4 + Math.floor(f / 2) * 0.8,
        0.34, 0.34, 0.28, f % 2 ? '#c94f4f' : '#a83a3a', 1.02);
  }

  // 12) Commit-19 correction: the commit-18 long corridor building
  // (64 m cream block at -165,38, with balcony/path/conical trees) does
  // NOT exist at FWU (user preview audit 10 Dec 2026 — it read as a
  // Nepal Rastra Bank-like long block). Removed entirely; the ground
  // there is open field/trees as in the satellite imagery. Red-roof
  // building and gate guard house below are photo-verified, kept.

  // Red-roof building beside a large broadleaf at the field edge.
  building(150, 38, 30, 12, 5.5, '#f3ead8', '#c22e2e', 'hip');
  box(128, 30, 0.7, 0.7, 4.6, '#6b3a32', 2.3); // broadleaf trunk
  for (const [cx, cy, cz, r] of [[128, 7.6, 30, 4.6], [124.4, 6.4, 32.5, 3.4], [131.8, 6.6, 27.8, 3.6]] as const) {
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat('#356030'));
    crown.scale.y = 0.78; crown.position.set(cx, cy, cz);
    crown.castShadow = true; g.add(crown);
  }
  flat(150, 27.5, 34, 3, '#d8c49a', 0, 0.12); // pale path, building to field

  // Gate guard house (latest photo): brick UPPER wall under blue roof.
  box(48, -145.15, 14.3, 0.35, 1.9, '#a85438', 3.55); // brick upper band, north
  box(48, -134.85, 14.3, 0.35, 1.9, '#a85438', 3.55); // brick upper band, south
  box(40.85, -140, 0.35, 10.3, 1.9, '#9c4c34', 3.55); // brick upper band, west
  box(55.15, -140, 0.35, 10.3, 1.9, '#9c4c34', 3.55); // brick upper band, east
  for (let i = 0; i < 4; i++) { // pale mortar courses in the brick band
    box(48, -145.36, 14.3, 0.08, 0.1, '#d8c8b0', 2.85 + i * 0.48);
    box(48, -134.64, 14.3, 0.08, 0.1, '#d8c8b0', 2.85 + i * 0.48);
  }
  // Nepal flags: one on the arch apex + one on each pillar (right pillar
  // flag already modelled; add arch + left pillar, same double pennant).
  const nepalFlag = (fx: number, fy: number, fz: number) => {
    box(fx - 0.06, fz, 0.12, 0.12, 3.4, '#8a8f94', fy - 1.2); // pole
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), mat('#e8c85a'));
    ball.position.set(fx - 0.06, fy + 0.58, fz); g.add(ball); // pole finial
    for (const [scale, color, dz] of [[1.12, '#003893', -0.05], [1, '#dc143c', 0.02]] as const) {
      const shape = new THREE.Shape([
        new THREE.Vector2(0, 0), new THREE.Vector2(1.5 * scale, -0.4 * scale),
        new THREE.Vector2(0.53 * scale, -0.75 * scale), new THREE.Vector2(1.64 * scale, -1.24 * scale),
        new THREE.Vector2(0, -1.8 * scale),
      ]);
      const flagGeo = new THREE.ShapeGeometry(shape);
      const pos = flagGeo.attributes.position; // cloth wave toward fly end
      for (let vi = 0; vi < pos.count; vi++) pos.setZ(vi, Math.sin(pos.getX(vi) * 3.1) * 0.09 * (pos.getX(vi) / 1.7));
      flagGeo.computeVertexNormals();
      const flag = new THREE.Mesh(flagGeo, mat(color, true));
      flag.position.set(fx, fy, fz + dz); flag.castShadow = true; g.add(flag);
    }
    for (const [dy, r] of [[-0.5, 0.16], [-1.35, 0.2]] as const) {
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 12), mat('#f4f6f8'));
      dot.rotation.x = Math.PI / 2; dot.position.set(fx + 0.48, fy + dy, fz + 0.07); g.add(dot);
    }
  };
  nepalFlag(30, 11.6, -163); // arch apex flag
  nepalFlag(22.1, 7.6, -161.7); // left pillar flag (right pillar exists)
  // Pink/red rosette: pink outer petal ring around each pillar medallion,
  // both faces, outside the existing red flower ring.
  for (const px of [23.6, 36.4]) for (const fz of [-164.05, -161.88])
    for (let petal = 0; petal < 8; petal++) {
      const a = ((petal + 0.5) / 8) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 0),
        mat(petal % 2 ? '#c94f4f' : '#c22e2e'));
      p.scale.z = 0.4;
      p.position.set(px + Math.cos(a) * 1.02, 5.05 + Math.sin(a) * 1.02,
        fz + (fz < -163 ? -0.1 : 0.1));
      g.add(p);
    }


  // Guard house detail: door to drive, framed windows, eaves, plinth.
  box(48, -140, 14.6, 10.6, 0.45, '#cfc4ae', 0.22); // plinth
  box(48, -140, 15.2, 11.2, 0.3, '#10294f', 4.62); // eaves fascia under blue roof
  box(48, -140, 15.0, 0.5, 0.34, '#22384c', 6.05); // ridge cap
  box(40.8, -137.5, 0.18, 1.15, 2.35, '#33424a', 1.35); // door facing drive (west)
  box(40.68, -137.5, 0.1, 1.35, 2.55, '#f4f2ec', 1.4); // door frame
  box(40.55, -136.75, 0.14, 0.14, 0.14, '#e8c85a', 1.25); // door handle
  box(39.9, -137.5, 1.6, 2.2, 0.28, '#d8cfc0', 0.14); // entrance step
  for (const [wx, wz, ww, wd] of [[44, -145.25, 2.2, 0.16], [52, -145.25, 2.2, 0.16], [44, -134.75, 2.2, 0.16], [55.3, -140, 0.16, 2.4]] as const) {
    box(wx, wz, ww + 0.3, wd, 1.7, '#f4f2ec', 2.0); // window frame
    box(wx, wz, ww, wd + 0.06, 1.45, '#33424a', 2.0); // glass
    box(wx, wz, ww > 1 ? 0.1 : ww + 0.1, wd + 0.1, 1.45, '#f4f2ec', 2.0); // mullion
    box(wx, wz, ww + 0.44, wd + 0.22, 0.14, '#cfc4ae', 1.08); // sill
  }
  box(55.35, -136.5, 0.16, 0.16, 4.4, '#55606a', 2.2); // downpipe
  box(43, -145.4, 2.6, 0.12, 0.7, '#10294f', 3.1); // small guard sign board
  // Gate contact shadows + weathering: dark skirts ground the pillars,
  // rain streaks/grime run down both sky-blue faces.
  for (const [sx, sz, sw, sd] of [[23.6, -163, 5.2, 5.2], [36.4, -163, 5.2, 5.2], [30, -163, 19, 4.6]] as const) {
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), SKIRT_MAT);
    skirt.rotation.x = -Math.PI / 2; skirt.position.set(sx, 0.05, sz); skirt.renderOrder = 1;
    g.add(skirt);
  }
  for (const fz of [-164.14, -161.86]) {
    for (let i = 0; i < 8; i++) { // rain streaks under beam/pillar caps
      const sx = 22.6 + i * 2.1 + (i % 3) * 0.4;
      box(sx, fz, 0.34, 0.04, 1.5 + (i % 4) * 0.45, '#7fa8c9', 4.9 - (i % 4) * 0.2);
    }
    box(30, fz, 17.5, 0.04, 0.55, '#a99a7e', 0.3); // base grime/splash zone
    box(23.6, fz, 1.9, 0.04, 0.8, '#a99a7e', 0.42); box(36.4, fz, 1.9, 0.04, 0.8, '#a99a7e', 0.42);
  }

  mergeStatic(g);
  return g;
}

/**
 * Optimisation: the minute-detail pass creates ~2,200 tiny meshes (mullions,
 * AC boxes, drums, gate bars...), each a draw call. Merge all static meshes
 * by material + shadow flags into a handful of meshes. Thin/small parts go
 * to a `detail-fwu` group, which CityScene's existing LOD toggle hides when
 * the camera is >700 m from its target (invisible at that range anyway).
 * Instanced trees/poplars stay instanced. Triangles unchanged.
 */
function mergeStatic(g: THREE.Group): void {
  const saved = g.position.clone();
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const buckets = new Map<string, { geos: THREE.BufferGeometry[]; material: THREE.Material; cast: boolean; receive: boolean; detail: boolean }>();
  const originals: THREE.Mesh[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || m.userData.keep) return;
    originals.push(m);
    // Normalise to non-indexed: custom prism/shape geometries have no
    // index and mergeGeometries refuses mixed buckets (silently dropping
    // whole colour groups — a real cause of missing detail).
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!geo.attributes.uv) { // custom roof prism: synthesise planar uv
      const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2);
      for (let vi = 0; vi < pos.count; vi++) { uv[vi * 2] = pos.getX(vi) / 6; uv[vi * 2 + 1] = pos.getZ(vi) / 6; }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    } else { // scale uv to ~6 m per texture tile, whatever the part size
      geo.computeBoundingBox();
      const sz = new THREE.Vector3(); geo.boundingBox!.getSize(sz);
      const uvA = geo.attributes.uv as THREE.BufferAttribute;
      const su = Math.max(sz.x, sz.z, 0.6) / 6, sv = Math.max(sz.y, Math.min(sz.x, sz.z), 0.6) / 6;
      for (let vi = 0; vi < uvA.count; vi++) uvA.setXY(vi, uvA.getX(vi) * su, uvA.getY(vi) * sv);
    }
    geo.applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox();
    const size = new THREE.Vector3();
    geo.boundingBox!.getSize(size);
    const dims = [size.x, size.y, size.z].sort((a, b) => b - a);
    const partTris = geo.attributes.position.count / 3;
    const detail = dims[1] <= 4.0 || (partTris >= 60 && dims[0] <= 12); // thin/small/high-tri minute detail (merge bench gate)
    // receiveShadow not in key: merged meshes all receive (cheap, correct
    // look) — splitting on it only multiplied draw calls per colour.
    const mm = m.material as THREE.MeshLambertMaterial;
    // Merge integration: bake the material colour into a vertex-colour
    // attribute and bucket by texture kind only. Colour-bucketing made
    // ~218 draw calls for the campus alone, blowing the world bench
    // gate (<=40 calls); vertex colours keep every surface colour and
    // texture kind identical in a handful of meshes.
    const tint = mm.color ?? new THREE.Color(1, 1, 1);
    const posCount = geo.attributes.position.count;
    const existing = geo.attributes.color as THREE.BufferAttribute | undefined;
    const colours = new Float32Array(posCount * 3);
    for (let vi = 0; vi < posCount; vi++) {
      colours[vi * 3] = tint.r * (existing ? existing.getX(vi) : 1);
      colours[vi * 3 + 1] = tint.g * (existing ? existing.getY(vi) : 1);
      colours[vi * 3 + 2] = tint.b * (existing ? existing.getZ(vi) : 1);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    const texCode = (mm.userData?.fwuTex as number | undefined) ?? 0;
    // Texture-kind groups: brick / foliage / ground keep their pattern;
    // plaster/concrete/roof share the neutral modulation (merge bench gate).
    const texGroup = texCode === 3 ? 3 : texCode === 7 ? 7 : texCode === 4 || texCode === 5 ? 4 : 1;
    const spec = `${mm.type}|${texGroup}|${mm.side}|${mm.transparent ? mm.opacity : 1}`;
    // Cast flag not in key either: same-spec parts merge, bucket casts if
    // any part did (shadow look preserved, fewer draw calls).
    const key = `${spec}|${detail}`;
    let b = buckets.get(key);
    if (!b) {
      const bm = (m.material as THREE.Material).clone();
      bm.userData = { ...bm.userData, fwuTex: texGroup };
      buckets.set(key, (b = { geos: [], material: bm, cast: false, receive: m.receiveShadow, detail }));
    }
    if (!detail && m.castShadow) b.cast = true;
    b.geos.push(geo);
  });
  for (const m of originals) { m.removeFromParent(); m.geometry.dispose(); }
  // Merge integration: detail-tier buckets are NOT folded into the main
  // bucket — folding kept every minute part visible at map distance and
  // blew the bench triangle gate. Detail specs hide beyond the detail
  // tier like all other detail meshes.
  const detailGroup = new THREE.Group();
  detailGroup.name = 'detail-fwu';
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((geo) => geo.dispose());
    if (!merged) continue;
    const material = (b.material as THREE.MeshLambertMaterial).clone();
    material.color?.set('#ffffff');
    material.vertexColors = true;
    material.userData = { ...material.userData, fwuTint: 0xffffff };
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = b.detail ? 'detail-fwu-mesh' : 'fwu-static';
    mesh.castShadow = b.cast;
    mesh.receiveShadow = true;
    (b.detail ? detailGroup : g).add(mesh);
  }
  if (detailGroup.children.length) g.add(detailGroup);
  g.position.copy(saved);
}

/** Movable FWU gate (user 10 Dec 2026): silver scroll leaves are NOT
 * fixed — a vehicle/truck touching or approaching swings them on their
 * pillar hinges with spring overshoot, then they settle back to the
 * modelled open-inward rest pose. Leaves are named 'fwu-gate-leaf' and
 * excluded from mergeStatic; material userData.fwuGateLeaf = hinge dir
 * (+1 west leaf, -1 east) survives worker serialisation.
 * API: new FwuGateController(root, gateWorldXZ); .hit(strength,
 * fromNorth); .open()/.close(); .update(dt, vehiclePositions) each
 * frame (positions in scene x/z; vx/vz optional for hit strength). */
export const FWU_GATE_MOVABLE = {
  movable: true, hingeOffsetM: 5.2, restOpenDeg: 66,
  proximityM: 16, corridorHalfWidthM: 7, contactM: 3,
} as const;
export interface FwuVehiclePos { x: number; z: number; vx?: number; vz?: number }
interface GateLeaf { pivot: THREE.Group; dir: number; swing: number; vel: number }
export class FwuGateController {
  private leaves: GateLeaf[] = [];
  private manual: number | null = null;
  private cooldown = 0;
  constructor(root: THREE.Object3D, private gate: { x: number; z: number }, leafName = 'fwu-gate-leaf', private hingeOffsetM: number = FWU_GATE_MOVABLE.hingeOffsetM) {
    root.updateMatrixWorld(true);
    const found: THREE.Mesh[] = [];
    root.traverse((o) => { if (o.name === leafName) found.push(o as THREE.Mesh); });
    const byDir = new Map<number, THREE.Mesh[]>();
    for (const m of found) {
      const dir = ((m.material as THREE.Material).userData?.fwuGateLeaf as number) || 1;
      byDir.set(dir, [...(byDir.get(dir) ?? []), m]);
    }
    for (const [dir, meshes] of byDir) {
      const parent = meshes[0].parent ?? root;
      const pivot = new THREE.Group();
      pivot.name = 'fwu-gate-pivot';
      const hinge = new THREE.Vector3(gate.x - dir * this.hingeOffsetM, 0, gate.z);
      pivot.position.copy(parent.worldToLocal(hinge.clone()));
      parent.add(pivot);
      pivot.updateMatrixWorld(true);
      for (const m of meshes) pivot.attach(m); // keep world pose, rotate about hinge
      this.leaves.push({ pivot, dir, swing: 0, vel: 0 });
    }
  }
  get leafCount(): number { return this.leaves.length; }
  get swing(): number { return this.leaves.length ? this.leaves.reduce((a, l) => a + l.swing, 0) / this.leaves.length : 0; }
  /** Vehicle/truck hit: impulse inward (fromNorth) or outward. */
  hit(strength = 1, fromNorth = true): void {
    for (const l of this.leaves) l.vel += (fromNorth ? 1 : -1) * Math.max(0.2, strength) * 2.4;
  }
  open(): void { this.manual = 0.55; }
  close(): void { this.manual = 0; }
  update(dt: number, vehicles: readonly FwuVehiclePos[] = []): boolean {
    if (!this.leaves.length || dt <= 0) return false;
    this.cooldown = Math.max(0, this.cooldown - dt);
    let target = this.manual ?? 0;
    for (const v of vehicles) {
      const dx = v.x - this.gate.x, dz = v.z - this.gate.z;
      if (Math.abs(dx) > FWU_GATE_MOVABLE.corridorHalfWidthM || Math.abs(dz) > FWU_GATE_MOVABLE.proximityM) continue;
      target = Math.max(target, 0.55 * (1 - Math.abs(dz) / FWU_GATE_MOVABLE.proximityM) + 0.15);
      if (Math.abs(dz) < FWU_GATE_MOVABLE.contactM && this.cooldown === 0) {
        const speed = Math.hypot(v.vx ?? 0, v.vz ?? 0);
        this.hit(0.7 + Math.min(speed, 12) / 8, dz < 0); // north side pushes inward
        this.cooldown = 1.2;
      }
    }
    let moving = false;
    for (const l of this.leaves) {
      const accel = (target - l.swing) * 14 - l.vel * 3.2; // spring + damping
      l.vel += accel * dt;
      l.swing += l.vel * dt;
      if (l.swing > 0.65) { l.swing = 0.65; l.vel *= -0.35; } // fully open stop, bounce
      if (l.swing < -1.0) { l.swing = -1.0; l.vel *= -0.35; } // pushed outward stop
      l.pivot.rotation.y = -l.dir * l.swing;
      if (Math.abs(l.vel) > 0.01 || Math.abs(target - l.swing) > 0.01) moving = true;
    }
    return moving;
  }
}
