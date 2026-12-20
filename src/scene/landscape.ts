import * as THREE from 'three';
import { hashString, pick, rng } from '../data/rand';
import { grassBladeGeometry, treeCharacter, vegProfile, VEG_PROFILE_SCALE } from './envRealism';
import type { AreaFeature, CityData } from '../data/types';
import { bboxSizeMeters, pointInRing, type LocalProjection } from '../geo/projection';
import { flatPolygon, foamForCrossing, merge, MeshBuilder, ribbon, sampleAlong, type XZ } from './geometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildGroundDetails } from './groundDetails';
import { buildLandmarkDetails } from './landmarkDetails';
import { minAreaRect } from './roofs';
import { patchGrassBreakup, segmentCrossing, type RoadPath } from './roads';
import type { SpatialGrid } from './spatial';
import { patchBarkTone, patchCrownSway, patchFoliageTone, patchGroundTone, patchWaterGlint } from './visualPatches';
import { CARD_NAME, leafCardGeometry, patchLeafCard } from './leafCards';
import { patchTextureDetail } from './texturePipeline';
import { bazaarCentre, BAZAAR_RADIUS } from './bazaar';
import { busParkCentre, BUS_PARK_RADIUS } from './busPark';
import { busStationZone } from './busStation';
import { campusCentre, CAMPUS_RADIUS } from './campus';
import { hospitalCentre, HOSPITAL_RADIUS } from './hospital';
import { inMarketLanes, marketLanesZone, type MarketLanesZone } from './marketLanes';
import { inMunicipal, municipalAnchors, municipalZone } from './municipal';
import { districtAdminAnchors, districtAdminZone, inDistrictAdmin } from './districtAdmin';
import { distToParkRing, mahendraParkAnchors, mahendraParksZone } from './mahendraParks';
import { madannChowkAnchors, madannChowkZone } from './madannChowk';
import { eyeHospitalAnchors, eyeHospitalZone } from './eyeHospital';
import { highwayAnchors, highwayDistance, highwayZone } from './highwayFrontage';
import { airportRoadAnchors, airportRoadDistance, airportRoadZone } from './airportRoad';
import { hospitalRoadAnchors, hospitalRoadDistance, hospitalRoadZone } from './hospitalRoad';
import { universityRoadAnchors, universityRoadDistance, universityRoadZone } from './universityRoad';
import { inSouthBlock, inWestBlock, residentialBlockAnchors, residentialBlockDistance, residentialBlockZone } from './residentialBlocks';
import { inGobralyaFrontage, westernFrontageAnchors, westernFrontageDistance, westernFrontageZone } from './westernFrontage';
import { madanChowkAnchors, madanChowkZone, madanDistance } from './madanChowk';
import { mahakaliRiverfrontAnchors, mahakaliRiverfrontZone, riverfrontDistance } from './mahakaliRiverfront';
import { templeCentre, TEMPLE_RADIUS } from './temple';
import { centralParkRing } from './park';

const AREA_COLORS: Record<AreaFeature['kind'], string> = {
  water: '#54a0d2',
  park: '#82bf5f',
  grass: '#96c96e',
  forest: '#639f4b',
  plaza: '#e2d8c2',
  parking: '#b9b4aa',
  field: '#a2ba6c',
  // Completeness Round: mapped river sand bars / beaches — the same pale
  // gravel tone as the sand banks under wide waterways below.
  sand: '#d9c9a3',
};

/**
 * Realism Round 4: ground colours for the finer source classes the data
 * carries (AreaFeature.sub). Every colour is chosen to stay clear of the
 * ground shaders' exact-colour masks (park #82bf5f / plaza #e2d8c2 at
 * 0.04–0.09, forest #639f4b at 0.015–0.05 — distances pinned by
 * tests/realismRound4.test.ts), except cover-forest, which intentionally
 * shares the forest colour so satellite tree-cover gets the forest-floor
 * treatment. cover-crop shares the field colour (crop cover is fields).
 */
export const SUB_COLORS: Record<string, string> = {
  orchard: '#7da653', // plantation green (rows added by the ground shader mask)
  vineyard: '#8aa84b', // yellow-green vine rows
  cemetery: '#b3ba9c', // pale gravel-green
  scrub: '#a39a63', // dry olive scrub, not lawn
  wetland: '#5f8a63', // dark wet green
  meadow: '#a9d17f', // lighter meadow grass
  'sal-forest': '#527f3c', // ROUND 149 deep sal canopy floor (tag-keyed only)
  grassland: '#b5cf7d', // ROUND 150 natural=grassland phanta (distinct from meadow)
  'riverine-forest': '#4f7d46', // ROUND 150 khair/sissoo riverine (tag-keyed only)
  'wetland-marsh': '#5f8a63', 'wetland-reedbed': '#5f8a63', 'wetland-swamp': '#5f8a63',
  'wetland-wet_meadow': '#5f8a63', 'wetland-bog': '#5f8a63', 'wetland-fen': '#5f8a63', // = wetland (one shader mask)
  'cover-forest': '#639f4b', // = AREA_COLORS.forest (intentional mask share)
  'cover-crop': '#a2ba6c', // = AREA_COLORS.field
  'cover-barren': '#d6c096', // satellite bare earth
  'cover-shrub': '#9c945f',
  'cover-grass': '#9cc873',
  'cover-urban': '#d3c4a2', // built-up dusty ground, greyer than the slab
};

/** Satellite land-cover tints: ground palette only, never bunds or tree scatter. */
export const isCoverSub = (sub?: string): boolean => !!sub && sub.startsWith('cover-');

/** Ground colour for an area: finer source class first, then the kind colour (fields keep their season tint). */
export function areaColorOf(a: AreaFeature): THREE.Color | string {
  if (a.sub && SUB_COLORS[a.sub]) return SUB_COLORS[a.sub];
  return a.kind === 'field' ? fieldTint(a.id) : AREA_COLORS[a.kind];
}

/** Paddy bunds outline real farmland only — plantations and satellite crop cover have none. */
export const getsBunds = (a: AreaFeature): boolean => a.kind === 'field' && !a.sub;
/** Dry-season Terai earth: grey-brown tan (satellite), a touch darker/greyer than beach sand. */
export const GROUND_COLOR = '#c9b995';

/**
 * Round 3 paddy season tint: each real field polygon gets its own point
 * on a deep-green → base → dry-tan ramp, chosen by area-id hash. This
 * is a PARAMETRIC season tint (imagery: paddy plots read green/brown by
 * season — MAH-014 notes), never a surveyed crop state. The ramp keeps
 * clear of the ground-tone shader's exact park/plaza colour masks
 * (pinned by test).
 */
const FIELD_DEEP = new THREE.Color('#74984a');
const FIELD_DRY = new THREE.Color('#b3a06d');
export function fieldTint(id: string): THREE.Color {
  const base = new THREE.Color(AREA_COLORS.field);
  const h = (hashString(id) % 1000) / 1000;
  return h < 0.5 ? FIELD_DEEP.clone().lerp(base, h * 2) : base.lerp(FIELD_DRY, (h - 0.5) * 2);
}

/** Bund (earthen field-edge) tone, varied a little per field polygon. */
const BUND_BASE = new THREE.Color('#c9b088');
const BUND_DARK = new THREE.Color('#a8895e');
export function bundTint(id: string): THREE.Color {
  return BUND_BASE.clone().lerp(BUND_DARK, (hashString(id) % 1000) / 1000 * 0.6);
}

export interface LandscapeResult {
  group: THREE.Group;
  water: THREE.Mesh | null;
  treeCount: number;
  lamps: THREE.InstancedMesh | null;
  lampBulbs: THREE.InstancedMesh | null;
}

// --- Gap Fill Round 1: imagery-density canopy planting caps. ---
/** Plot/garden canopy trees per city build (building-anchored scatter). */
export const MAX_PLOT_CANOPY = 1600;
/** Forest canopy top-up trees per city build (on top of Round 3 infill). */
export const MAX_FOREST_TOPUP = 1200;
/** Gobralya-18 corridor trees per city build. */
export const MAX_CORRIDOR_TREES = 350;

/** Imagery canopy class for a building's plot (GAP-ANALYSIS-IMAGERY-SIDE). */
export type PlotCanopyClass = 'west' | 'south' | 'frontage' | 'bazaar' | 'default';

/**
 * Per-class plot-canopy gate + tree count, from satellite canopy cover:
 * Janaki Tol west block 30–45%, south block 25–35%, western frontage
 * 20–35%, bazaar grid <10%, elsewhere a moderate default. Parametric:
 * densities from imagery, positions hash-scattered in real plots.
 */
export function plotCanopyParams(cls: PlotCanopyClass): { p: number; min: number; max: number } {
  switch (cls) {
    case 'west': return { p: 0.85, min: 2, max: 4 };
    case 'south': return { p: 0.75, min: 1, max: 3 };
    case 'frontage': return { p: 0.7, min: 1, max: 3 };
    case 'bazaar': return { p: 0.15, min: 1, max: 1 };
    default: return { p: 0.45, min: 1, max: 2 };
  }
}

/** ~35% of lamp posts are double-arm (Detail Round 5; index hash with its
 *  own salt so it does not correlate with the solar-panel index rule). */
export function isDoubleLamp(i: number): boolean {
  return ((i * 2246822519) >>> 8) % 100 < 35;
}

/** Street-lamp post (Detail Round 5): open post + tube arm baked in at
 *  the top. REALISM ROUND 6 (Part A): post 5→4 sides, arm 4→3 sides —
 *  14 tris single-arm, 20 double-arm (was 18/26). REALISM ROUND 7
 *  (Part A): post 4→3 sides — 12 tris single-arm, 18 double-arm. At
 *  8–10 cm post thickness and 7 cm arm thickness, 6 m up, the section
 *  change is invisible. Local +x = arm direction. */
export function lampGeometry(doubleArm: boolean): THREE.BufferGeometry {
  const arm = (dir: number) => new THREE.CylinderGeometry(0.07 / Math.SQRT2, 0.07 / Math.SQRT2, 1.3, 3, 1, true)
    .rotateZ(Math.PI / 2).rotateX(Math.PI / 4).translate(dir * 0.65, 5.95, 0);
  const parts = [new THREE.CylinderGeometry(0.08, 0.1, 6, 3, 1, true).translate(0, 3, 0), arm(1)];
  if (doubleArm) parts.push(arm(-1));
  return mergeGeometries(parts)!;
}

/**
 * Animation Round 3 — road×water crossing points per waterway, as signed
 * along-line distances (flow direction = line vertex order). Every data
 * road that crosses data water (tagged bridges, untagged crossings and
 * culverts alike; tunnels excluded) churns the water at its piers and
 * abutments — the foam factor is baked per ribbon vertex from these.
 * Pure geometry over projected points; nothing is invented (a crossing
 * exists only where a data road actually crosses data water).
 */
export function waterCrossingAlongs(roads: RoadPath[], waters: { pts: XZ[]; cum: number[] }[]): number[][] {
  const out: number[][] = waters.map(() => []);
  const CELL = 40;
  const MAX_CROSSINGS = 400;
  let total = 0;
  const buckets = new Map<string, { wi: number; i: number; a: XZ; b: XZ }[]>();
  waters.forEach((w, wi) => {
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const a = w.pts[i], b = w.pts[i + 1];
      const seg = { wi, i, a, b };
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          const k = `${cx},${cz}`;
          const arr = buckets.get(k) ?? [];
          arr.push(seg);
          buckets.set(k, arr);
        }
    }
  });
  for (const p of roads) {
    if (total >= MAX_CROSSINGS) break;
    if (p.road.tunnel) continue;
    for (let i = 0; i + 1 < p.pts.length && total < MAX_CROSSINGS; i++) {
      const a = p.pts[i], b = p.pts[i + 1];
      const seen = new Set<object>();
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++)
          for (const ws of buckets.get(`${cx},${cz}`) ?? []) {
            if (seen.has(ws) || total >= MAX_CROSSINGS) continue;
            seen.add(ws);
            const hit = segmentCrossing(a, b, ws.a, ws.b);
            if (!hit) continue;
            const w = waters[ws.wi];
            const segLen = w.cum[ws.i + 1] - w.cum[ws.i] || 1;
            const t = Math.hypot(hit[0] - ws.a[0], hit[1] - ws.a[1]) / segLen;
            out[ws.wi].push(w.cum[ws.i] + Math.min(1, t) * segLen);
            total++;
          }
    }
  }
  return out;
}

/**
 * Animation Round 3: densify a waterway polyline near bridge crossings
 * (≤4 m spacing within 30 m of a crossing) so the baked foam factor
 * localises at the piers instead of smearing over a whole long segment.
 * Bounded: at most ~500 inserted points per waterway.
 */
export function densifyNearCrossings(pts: XZ[], cum: number[], crossings: number[]): { pts: XZ[]; cum: number[] } {
  if (!crossings.length || pts.length < 2) return { pts, cum };
  const out: XZ[] = [pts[0]];
  const outCum: number[] = [0];
  let inserted = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const segLen = cum[i + 1] - cum[i];
    const near = crossings.some((c) => c > cum[i] - 30 && c < cum[i + 1] + 30);
    const pieces = near && inserted < 500 ? Math.max(1, Math.ceil(segLen / 4)) : 1;
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      outCum.push(cum[i] + segLen * t);
      if (k < pieces) inserted++;
    }
  }
  return { pts: out, cum: outCum };
}

/**
 * Animation Round 3: per-point flow vectors for a waterway (tangent ×
 * width speed factor, the same construction `ribbon` uses), with
 * confluence blending: where this waterway's end meets another waterway
 * (within 3 m), its flow vectors over the last ~12 m bend toward the
 * receiving waterway's direction, so tributary and main stream read as
 * one current instead of two ribbons crossing at a hard seam.
 */
export function waterwayFlowVecs(pts: XZ[], cum: number[], speed: number, others: { pts: XZ[]; cum: number[] }[]): [number, number][] {
  const n = pts.length;
  const tangentAt = (line: XZ[], i: number): [number, number] => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  const vecs: [number, number][] = pts.map((_, i) => {
    const t = tangentAt(pts, i);
    return [t[0] * speed, t[1] * speed];
  });
  // Nearest point + tangent of another waterway to a given point.
  const nearestOther = (px: number, pz: number): { d: number; tx: number; tz: number } | null => {
    let best: { d: number; tx: number; tz: number } | null = null;
    for (const o of others) {
      for (let i = 0; i + 1 < o.pts.length; i++) {
        const a = o.pts[i], b = o.pts[i + 1];
        const abx = b[0] - a[0], abz = b[1] - a[1];
        const len2 = abx * abx + abz * abz || 1;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * abx + (pz - a[1]) * abz) / len2));
        const d = Math.hypot(px - (a[0] + abx * t), pz - (a[1] + abz * t));
        if (!best || d < best.d) {
          const l = Math.sqrt(len2);
          best = { d, tx: abx / l, tz: abz / l };
        }
      }
    }
    return best;
  };
  const total = cum[n - 1] || 1;
  for (const end of [0, n - 1]) {
    const near = nearestOther(pts[end][0], pts[end][1]);
    if (!near || near.d > 3) continue;
    for (let i = 0; i < n; i++) {
      const fromEnd = end === 0 ? cum[i] : total - cum[i];
      if (fromEnd > 12) continue;
      const wgt = 1 - fromEnd / 12;
      const vx = vecs[i][0] / speed, vz = vecs[i][1] / speed;
      let bx = vx + (near.tx - vx) * wgt * 0.8;
      let bz = vz + (near.tz - vz) * wgt * 0.8;
      const l = Math.hypot(bx, bz) || 1;
      vecs[i] = [(bx / l) * speed, (bz / l) * speed];
    }
  }
  return vecs;
}

/** REALISM ROUND 6 (Part A): two-group ground slab — group 0 is the top
 * face (material 0, the tonal ground), group 1 is the four sides + bottom
 * (material 1). Replaces a six-group BoxGeometry: identical surfaces
 * (top y −0.01, base y −6.01, same 12 triangles) at two draw calls
 * instead of six. Non-indexed; normals explicit; no uv (the slab
 * materials are untextured and patchGroundTone works in world space). */
export function slabGeometry(width: number, depth: number): THREE.BufferGeometry {
  const hw = width / 2, hd = depth / 2, top = -0.01, bot = -6.01;
  const pos: number[] = [], nor: number[] = [];
  const quad = (
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], d: [number, number, number],
    n: [number, number, number],
  ) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) nor.push(...n);
  };
  // Group 0: top face (+y).
  quad([-hw, top, -hd], [-hw, top, hd], [hw, top, hd], [hw, top, -hd], [0, 1, 0]);
  // Group 1: sides (+x, −x, +z, −z) and bottom (−y).
  quad([hw, top, -hd], [hw, top, hd], [hw, bot, hd], [hw, bot, -hd], [1, 0, 0]);
  quad([-hw, top, hd], [-hw, top, -hd], [-hw, bot, -hd], [-hw, bot, hd], [-1, 0, 0]);
  quad([hw, top, hd], [-hw, top, hd], [-hw, bot, hd], [hw, bot, hd], [0, 0, 1]);
  quad([-hw, top, -hd], [hw, top, -hd], [hw, bot, -hd], [-hw, bot, -hd], [0, 0, -1]);
  quad([-hw, bot, -hd], [hw, bot, -hd], [hw, bot, hd], [-hw, bot, hd], [0, -1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.addGroup(0, 6, 0);
  g.addGroup(6, 30, 1);
  return g;
}

export function buildLandscape(
  data: CityData,
  proj: LocalProjection,
  roads: RoadPath[],
  footprints: SpatialGrid<XZ[]>,
  lampSpots: number[][],
): LandscapeResult {
  const group = new THREE.Group();
  group.name = 'landscape';
  const { width, depth } = bboxSizeMeters(data.bbox);
  // Bazaar core band (see bazaar.ts): ground micro-detail shaders, mature
  // street trees and detailed gates are gated to it. Null without an anchor.
  const bazaar = bazaarCentre(data, proj);
  // MAH-002 market lanes (see marketLanes.ts): the planned-grid rectangle
  // around the disc — ground micro-detail shaders, mature street trees
  // and detailed gates extend over the lanes outside the disc.
  const lanes = marketLanesZone(data, proj, bazaar);
  // Bus park band (see busPark.ts): the gravel-apron ground shader, mature
  // shade trees and detailed gates are gated to it. Null without a POI.
  const busPark = busParkCentre(data, proj);
  // MAH-003 bus station rectangle (see busStation.ts): the concrete/
  // mud ground reads over the station ground.
  const station = busStationZone(data, proj, busPark);
  // Hospital band (see hospital.ts): the swept-courtyard ground shader,
  // mature grove trees and detailed gates are gated to it. Null without
  // a hospital anchor.
  const hospital = hospitalCentre(data, proj);
  // Temple band (see temple.ts): the packed-earth courtyard ground
  // shader, mature peepal shade trees and detailed gates are gated to
  // it. Null without a temple anchor.
  const temple = templeCentre(data, proj);
  // Campus band (see campus.ts): the played-on maidan ground shader,
  // mature shade trees and detailed gates are gated to it. Null
  // without a campus anchor.
  const campus = campusCentre(data, proj);
  // MAH-004 municipal zone (see municipal.ts): the swept
  // institutional ground reads over the compound rectangle +
  // satellite discs. Null without a municipal anchor.
  const municipal = municipalZone(data, proj, municipalAnchors(data, proj));
  // MAH-005 District Admin cluster zone (see districtAdmin.ts):
  // the swept institutional ground reads over the cluster
  // rectangle. Null without a District Administration anchor.
  const districtAdmin = districtAdminZone(data, proj, districtAdminAnchors(data, proj));
  // MAH-006 parks (see mahendraParks.ts): the statue park and
  // the triangular park get hand-built layouts (poiDetails), so
  // the generic park scatter must not plant random trees on
  // their lawns — the same precedent as Central Park's
  // measured rows. Their real OSM trees still get mature scale
  // via allParkRings below.
  const mahParksZone = mahendraParksZone(data, proj, mahendraParkAnchors(data, proj));
  // MAH-007 Madann Chowk zone (see madannChowk.ts): the real
  // OSM trees around the junction and the Khula Manch field
  // (imagery: trees on the field + street trees at the
  // corners) get mature scale via the boost chain below. Null
  // without a Madann Chowk anchor.
  const chowkZone = madannChowkZone(data, proj, madannChowkAnchors(data, proj));
  // MAH-008 Eye Hospital zone (see eyeHospital.ts): the real
  // OSM trees around the compound (imagery: the canopy that
  // hides Building A from satellite + street trees along the
  // fronting road) get mature scale via the boost chain
  // below. Null without an eye-named hospital anchor.
  const eyeZone = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj));
  // MAH-009 Mahendra Highway corridor (see highwayFrontage.ts):
  // the real OSM trees along NH01 (imagery: mature broadleaf
  // continuous along the south verge Campus–City Hall,
  // scattered elsewhere) get mature scale via the boost
  // chain below. Null without a Mahendra-named highway.
  const hwZone = highwayZone(data, proj, highwayAnchors(data, proj));
  // MAH-010 Airport Road corridor (see airportRoad.ts): the
  // real OSM trees along Airport Rd (imagery: scattered
  // mature trees at the Khula Manch walls, compounds and
  // the Governments Parking forecourt) get mature scale via
  // the boost chain below. Null without an Airport-named
  // road.
  const arZone = airportRoadZone(data, proj, airportRoadAnchors(data, proj));
  // MAH-011 Hospital Road + Eye Marg corridors (see
  // hospitalRoad.ts): the real OSM trees along both medical
  // roads (imagery: compound trees between the roads, the
  // Eco Park forest edge S of Eye Marg) get mature scale
  // via the boost chain below. Null without a named
  // corridor road.
  const hrZone = hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj));
  // MAH-012 University Road + Science Campus Road corridors
  // (see universityRoad.ts): the real OSM trees along both
  // education roads (imagery: campus shade trees and
  // roadside trees along the frontages) get mature scale
  // via the boost chain below. Null without a named
  // corridor road.
  const urZone = universityRoadZone(data, proj, universityRoadAnchors(data, proj));
  // MAH-013 Central Residential Blocks (see
  // residentialBlocks.ts): the real OSM trees in the
  // residential plots (imagery: west block dense plot
  // trees in larger greener plots, south block moderate
  // plot trees) get mature scale via the boost chain
  // below. Null without the named boundary roads.
  const rbZone = residentialBlockZone(data, proj, residentialBlockAnchors(data, proj));
  // MAH-014 Western Frontage (see westernFrontage.ts):
  // the real OSM trees along the Airport Rd ribbon and
  // the Gobralya-18 frontage (imagery: scattered mature
  // trees in the plots/fields, the ditch tree-line) get
  // mature scale via the boost chain below. Null without
  // the named Airport Rd + west boundary.
  const wfZone = westernFrontageZone(data, proj, westernFrontageAnchors(data, proj));
  // MAH-015 Madan Chowk + canal bridge (see madanChowk.ts):
  // real OSM trees on the canal banks / junction frontages
  // get mature scale via the boost chain below. Null
  // without a Mahendra-named highway + canal crossing.
  const mdZone = madanChowkZone(data, proj, madanChowkAnchors(data, proj));
  // MAH-016 Mahakali riverfront (see
  // mahakaliRiverfront.ts): real OSM trees on the river
  // banks / riverside verges get mature scale via the
  // boost chain below. Null without a river-class
  // waterway crossing (snapshot stops east of the river).
  const rfZone = mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj));
  const ringCentre = (ring: XZ[]): XZ => {
    let x = 0, z = 0;
    for (const [px, pz] of ring) { x += px; z += pz; }
    return [x / ring.length, z / ring.length];
  };
  const isMahParkRing = (ring: XZ[]): boolean => {
    if (!mahParksZone) return false;
    const c = ringCentre(ring);
    const near = (r: XZ[] | null) => {
      if (!r) return false;
      const rc = ringCentre(r);
      return Math.hypot(c[0] - rc[0], c[1] - rc[1]) < 2;
    };
    return near(mahParksZone.statueRing) || (mahParksZone.triangularLayout && near(mahParksZone.triangularRing));
  };

  // Ground slab with a little thickness so the model reads as a "tiny" diorama.
  // The top face gets world-space tonal variation so bare earth is never one flat colour.
  // REALISM ROUND 6 (Part A): the slab was a BoxGeometry with six material
  // groups (six draw calls for 12 triangles). It is now a hand-built
  // two-group slab — group 0 = the top face (slabTop), group 1 = the four
  // sides + bottom (one side material) — same 12 triangles, same surfaces
  // (top at y −0.01, base at −6.01), four fewer draw calls in every mode.
  const slabTop = new THREE.MeshLambertMaterial({ color: GROUND_COLOR, depthWrite: false });
  patchGroundTone(slabTop, bazaar, busPark, hospital, temple, campus, lanes, station, municipal, districtAdmin);
  patchTextureDetail(slabTop, 'soil'); // ROUND 89
  const slab = new THREE.Mesh(slabGeometry(width, depth), [
    slabTop,
    new THREE.MeshLambertMaterial({ color: '#b9a98a' }),
  ]);
  slab.renderOrder = -10;
  slab.receiveShadow = true;
  slab.name = 'ground';
  group.add(slab);

  // Areas: green first, water on top.
  const greens: THREE.BufferGeometry[] = [];
  const waters: THREE.BufferGeometry[] = [];
  const parkRings: XZ[][] = [];
  // Every park-kind ring (Central Park included): used only to give park
  // trees mature scale, never for scatter.
  const allParkRings: XZ[][] = [];
  const grassRings: XZ[][] = [];
  // Round 3: forest rings on their own list for the denser-canopy
  // infill below (they already ride in parkRings for the base scatter).
  const forestRings: XZ[][] = [];
  // Earthen bunds outlining real farmland polygons (paddy field edges), capped by segments.
  const bunds = new MeshBuilder().setColor('#c9b088');
  let bundSegments = 0;
  const MAX_BUND_SEGMENTS = 6000;
  for (const a of data.areas) {
    const rings = a.polygon.map((r) => r.map((p) => proj.project(p)));
    // Round 3: fields carry a per-polygon parametric season tint
    // (see fieldTint); every other kind keeps its exact base colour.
    // Realism Round 4: finer source classes (sub) carry their own colours.
    const g = flatPolygon(rings, 0, areaColorOf(a));
    if (!g) continue;
    // Animation Round 2: still-water polygons carry a zero flow vector so
    // they merge with the flowing waterway ribbons (same attribute set).
    // Animation Round 3 adds zero lateral/foam for the same reason.
    if (a.kind === 'water') {
      const n = g.attributes.position.count;
      g.setAttribute('aFlow', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g.setAttribute('aLat', new THREE.BufferAttribute(new Float32Array(n), 1));
      g.setAttribute('aFoam', new THREE.BufferAttribute(new Float32Array(n), 1));
    }
    (a.kind === 'water' ? waters : greens).push(g);
    // Cricket pitch: a worn dirt strip down the middle of a real leisure=pitch polygon.
    if (a.sub === 'pitch' && rings[0].length >= 3) {
      const rect = minAreaRect(rings[0]);
      const hl = Math.min(rect.long * 0.3, 11);
      const hw = 1.5;
      const [ax, az] = rect.axis;
      const nx = -az, nz = ax;
      const [cx, cz] = rect.centre;
      const strip: XZ[] = [
        [cx - ax * hl - nx * hw, cz - az * hl - nz * hw],
        [cx + ax * hl - nx * hw, cz + az * hl - nz * hw],
        [cx + ax * hl + nx * hw, cz + az * hl + nz * hw],
        [cx - ax * hl + nx * hw, cz - az * hl + nz * hw],
      ];
      const sg = flatPolygon([strip], 0.04, '#c8a878');
      if (sg) greens.push(sg);
    }
    if (getsBunds(a) && bundSegments < MAX_BUND_SEGMENTS) {
      // Round 3: bund tone varies a little per field polygon.
      bunds.setColor(bundTint(a.id));
      for (const ring of rings) {
        if (ring.length < 3 || bundSegments >= MAX_BUND_SEGMENTS) continue;
        bundSegments += ring.length;
        ribbon(bunds, [...ring, ring[0]], ring.map(() => 0.02).concat(0.02), 0.5);
      }
    }
    // Central Park (Bhimdatta) is planted by hand from measured rows, so the
    // generic park scatter must not add random trees on its lawns. The
    // MAH-006 parks are hand-built the same way (mahendraParks.ts).
    // Realism Round 4: satellite land-cover tints (cover-*) are ground
    // palette only — they never join the tree-scatter rings.
    if (!isCoverSub(a.sub)) {
      if ((a.kind === 'park' || a.kind === 'forest') && a.id !== 'overture/lu/b915fbee-7831-3a06-beff-1e16250c089d' && !isMahParkRing(rings[0])) parkRings.push(rings[0]);
      if (a.kind === 'park') allParkRings.push(rings[0]);
      if (a.kind === 'grass') grassRings.push(rings[0]);
      if (a.kind === 'forest') forestRings.push(rings[0]);
    }
  }
  // Sand/gravel banks under the wide waterways (rivers/canals): a wider pale ribbon
  // beneath the water reads as the braided sand bars of the Mahakali at low water.
  const sb = new MeshBuilder().setColor('#d9c9a3');
  for (const w of data.waterways) {
    if (w.width < 8) continue;
    const pts = w.line.map((p) => proj.project(p));
    ribbon(sb, pts, pts.map(() => 0), w.width * 1.7);
  }
  if (!sb.empty) greens.push(sb.build());
  if (!bunds.empty) greens.push(bunds.build());
  // Realism Round 4: channels the data flags intermittent/seasonal are dry
  // most of the year — draw a pale gravel bed (ground tone, in the greens
  // mesh under the moisture banks) instead of a water surface with flow.
  const db = new MeshBuilder().setColor('#d9c9a3');
  for (const w of data.waterways) {
    if (!w.intermittent) continue;
    const pts = w.line.map((p) => proj.project(p));
    ribbon(db, pts, pts.map(() => 0), w.width);
  }
  if (!db.empty) greens.push(db.build());
  const wb = new MeshBuilder().setColor(AREA_COLORS.water);
  // Animation Round 3: project every waterway once, find where data roads
  // cross them (bridge piers/abutments churn the water), then bake foam
  // and confluence-blended flow into the ribbons. Flow still follows the
  // data direction (line vertex order — usually downstream, not verified
  // per waterway; recorded limit), wider water flowing faster.
  const waterLines = data.waterways.filter((w) => !w.intermittent).map((w) => {
    const pts = w.line.map((p) => proj.project(p));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, width: w.width };
  });
  const crossings = waterCrossingAlongs(roads, waterLines);
  waterLines.forEach((wl, wi) => {
    const { pts, cum } = densifyNearCrossings(wl.pts, wl.cum, crossings[wi]);
    const speed = Math.min(1.4, Math.max(0.35, wl.width / 12));
    const others = waterLines.filter((_, j) => j !== wi);
    const flowVecs = waterwayFlowVecs(pts, cum, speed, others);
    const foam = cum.map((s) => crossings[wi].reduce((m, c) => Math.max(m, foamForCrossing(s - c)), 0));
    ribbon(wb, pts, pts.map(() => 0), wl.width, { flow: speed, flowVecs, foam });
  });
  if (!wb.empty) waters.push(wb.build(false, false, true, true, true));
  // Round 3 moisture banks: a wider dark damp-soil ribbon under the
  // narrow streams/drains (the ditch tree-lines west of Janaki Tol,
  // the far-west stream — MAH-013/014 notes). Ground tone only: the
  // streams are tree-covered in imagery and their water presence is
  // UNVERIFIED, so no water surface is added here (the water ribbons
  // above pre-date this round). Merged into the greens mesh.
  const bankB = new MeshBuilder().setColor('#8a7a5c');
  let bankSegments = 0;
  const MAX_BANK_SEGMENTS = 2000;
  for (const w of data.waterways) {
    if (w.width >= 8 || bankSegments >= MAX_BANK_SEGMENTS) continue;
    const pts = w.line.map((p) => proj.project(p));
    bankSegments += pts.length;
    ribbon(bankB, pts, pts.map(() => 0.01), w.width + 3);
  }
  if (!bankB.empty) greens.push(bankB.build());

  const greenGeo = merge(greens);
  if (greenGeo) {
    const greenMat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
    patchGroundTone(greenMat, bazaar, busPark, hospital, temple, campus, lanes, station, municipal, districtAdmin);
    greenMat.userData.grassBreakup = 1; patchGrassBreakup(greenMat); // dusty, patchy grass
    patchTextureDetail(greenMat, 'dirt'); // ROUND 89 earthy grain under field/grass tints
    const m = new THREE.Mesh(greenGeo, greenMat);
    m.renderOrder = -9;
    m.receiveShadow = true;
    m.name = 'greens';
    group.add(m);
  }
  let water: THREE.Mesh | null = null;
  const waterGeo = merge(waters);
  if (waterGeo) {
    const waterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.0 /* ROUND 92: water is a dielectric — metalness tinted env reflections */, depthWrite: false });
    patchWaterGlint(waterMat, true);
    water = new THREE.Mesh(waterGeo, waterMat);
    water.renderOrder = -8;
    water.receiveShadow = true;
    water.name = 'water';
    group.add(water);
  }

  // Central Park's own ring (snapshot only): street trees in its ~120 m
  // surroundings band get the same mature treatment as the park trees.
  const centralRing = centralParkRing(data, proj);
  // (Bazaar band centre computed at the top of this function: the few real
  // trees among the gallis are mature shade specimens, tapering to street
  // scale at the band edge — see the tree loop below.)

  // Trees: OSM trees + rows along roads + scatter in parks.
  const r = rng(1234);
  const spots: [number, number, number, boolean?][] = [];
  const free = (x: number, z: number, margin = 1.5) =>
    Math.abs(x) < width / 2 - 2 && Math.abs(z) < depth / 2 - 2 && !footprints.contains(x, z, margin);
  const onRoad = roadMask(roads);
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    // Central Park's mid-park row (lat ~28.96355, measured
    // from satellite) is a formal slim row, not broadleaf:
    // flag its trees so buildTrees narrows their crowns
    // (park audit, 29 Nov).
    const slim = t[1] >= 28.9635 && t[1] <= 28.9636 && t[0] >= 80.1772 && t[0] <= 80.1793;
    if (free(x, z, 0)) {
      // Park trees are mature specimens: stretch the same scale draw so
      // their crowns run bigger than street trees, largest near the park
      // boundary where they shade the perimeter paths.
      let k = 0.8 + r() * 0.6;
      let inPark = false;
      for (const ring of allParkRings) {
        if (!pointInRing(x, z, ring)) continue;
        k = 1.05 + (k - 0.8) * 1.1;
        if (distToRing(x, z, ring) < 5) k += 0.15;
        inPark = true;
        break;
      }
      let boosted = inPark;
      if (!inPark && centralRing) {
        // Real OSM street trees around Central Park: the mature specimens
        // continue along the bordering streets, tapering back to normal
        // street scale across the ~120 m surroundings band.
        const d = distToRing(x, z, centralRing);
        if (d < 120) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 120);
          boosted = true;
        }
      }
      if (!boosted && bazaar) {
        const d = Math.hypot(x - bazaar[0], z - bazaar[1]);
        if (d < BAZAAR_RADIUS) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / BAZAAR_RADIUS);
          boosted = true;
        }
      }
      if (!boosted && lanes && inMarketLanes(x, z, lanes, bazaar)) {
        // MAH-002: real OSM trees on the planned lanes outside the disc
        // are the same mature street specimens as the bazaar's, tapering
        // to street scale at the grid edge. No trees are invented.
        const edgeD = Math.min(x - lanes.minX, lanes.maxX - x, z - lanes.minZ, lanes.maxZ - z);
        const parkK = 1.05 + (k - 0.8) * 1.1;
        k += (parkK - k) * Math.min(1, edgeD / 60);
        boosted = true;
      }
      if (!boosted && busPark) {
        // Real OSM trees at the bus park (shade trees at the apron edge and
        // along the frontage): mature specimens like the bazaar's, tapering
        // to street scale at the band edge. No trees are invented — the
        // apron itself stays bare, as in the catalogue.
        const d = Math.hypot(x - busPark[0], z - busPark[1]);
        if (d < BUS_PARK_RADIUS) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / BUS_PARK_RADIUS);
          boosted = true;
        }
      }
      if (!boosted && hospital) {
        // Real OSM trees at the hospital (the catalogue lists a grove at
        // the hospital, with roadside shade trees along Hospital Link):
        // mature specimens like the bazaar's, tapering to street scale at
        // the band edge. No trees are invented — the courtyard stays open.
        const d = Math.hypot(x - hospital[0], z - hospital[1]);
        if (d < HOSPITAL_RADIUS) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / HOSPITAL_RADIUS);
          boosted = true;
        }
      }
      if (!boosted && temple) {
        // Real OSM trees at the temple (the catalogue lists a peepal at
        // the Siddhanath temple): mature specimens like the bazaar's,
        // tapering to street scale at the band edge. No trees are
        // invented — the checkered courtyard stays open.
        const d = Math.hypot(x - temple[0], z - temple[1]);
        if (d < TEMPLE_RADIUS) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / TEMPLE_RADIUS);
          boosted = true;
        }
      }
      if (!boosted && municipal && inMunicipal(x, z, municipal)) {
        // MAH-004: real OSM trees at the municipal compound (imagery:
        // trees SE of the executive compound, tree belt east of City
        // Hall) and around the satellites: mature specimens like the
        // bazaar's, tapering to street scale at the zone edge. No
        // trees are invented — the forecourts stay open.
        const edgeD = Math.min(x - municipal.minX, municipal.maxX - x, z - municipal.minZ, municipal.maxZ - z);
        const parkK = 1.05 + (k - 0.8) * 1.1;
        k += (parkK - k) * Math.min(1, Math.max(0, edgeD) / 60);
        boosted = true;
      }
      if (!boosted && districtAdmin && inDistrictAdmin(x, z, districtAdmin)) {
        // MAH-005: real OSM trees in the government cluster
        // (imagery: mature trees N/W/S of the District Admin
        // compound, the tree belt west, groves around the Court
        // and CDO Quarter): mature specimens like the bazaar's,
        // tapering to street scale at the zone edge. No trees are
        // invented — the forecourts stay open.
        const edgeD = Math.min(x - districtAdmin.minX, districtAdmin.maxX - x, z - districtAdmin.minZ, districtAdmin.maxZ - z);
        const parkK = 1.05 + (k - 0.8) * 1.1;
        k += (parkK - k) * Math.min(1, Math.max(0, edgeD) / 60);
        boosted = true;
      }
      if (!boosted && mahParksZone) {
        // MAH-006: real OSM street trees around the two parks
        // (the statue park's bazaar-edge frontages; the
        // triangular park's bordering streets where AREA-002's
        // centralRing band is absent): mature specimens like
        // Central Park's surroundings, tapering across the
        // ~120 m band. Trees inside the park rings already got
        // mature scale above; no trees are invented.
        let d = Infinity;
        if (mahParksZone.statueRing) d = Math.min(d, distToParkRing(x, z, mahParksZone.statueRing));
        if (!centralRing && mahParksZone.triangularRing) d = Math.min(d, distToParkRing(x, z, mahParksZone.triangularRing));
        if (d < 120) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 120);
          boosted = true;
        }
      }
      if (!boosted && chowkZone) {
        // MAH-007: real OSM trees around the Madann Chowk
        // junction and the Khula Manch field (imagery: trees
        // across the field + mature street trees at the
        // corners): mature scale tapering across the junction
        // disc. No trees are invented. Runs after every earlier
        // area's boost — MAH-001/002/006 keep theirs.
        const d = Math.hypot(x - chowkZone.junction[0], z - chowkZone.junction[1]);
        if (d < chowkZone.radius) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / chowkZone.radius);
          boosted = true;
        }
      }
      if (!boosted && eyeZone) {
        // MAH-008: real OSM trees around the Eye Hospital
        // compound (imagery: dense canopy over the rear block
        // + street trees along the fronting road): mature
        // scale tapering across the disc. No trees are
        // invented. Runs after every earlier area's boost —
        // AREA-004's hospital band (earlier in this chain)
        // keeps its own where the discs touch.
        const d = Math.hypot(x - eyeZone.anchor[0], z - eyeZone.anchor[1]);
        if (d < eyeZone.radius) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / eyeZone.radius);
          boosted = true;
        }
      }
      if (!boosted && hwZone) {
        // MAH-009: real OSM trees along the NH01 corridor
        // (imagery: mature broadleaf continuous along the
        // south verge Campus–City Hall, scattered elsewhere):
        // mature scale tapering across the corridor band.
        // No trees are invented. Runs after every earlier
        // area's boost — MAH-003/005 keep theirs where the
        // corridor overlaps them.
        const d = highwayDistance(x, z, hwZone);
        if (d < hwZone.halfWidth) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / hwZone.halfWidth);
          boosted = true;
        }
      }
      if (!boosted && arZone) {
        // MAH-010: real OSM trees along the Airport Road
        // corridor (imagery: scattered mature trees at the
        // Khula Manch walls, the compounds and the
        // Governments Parking forecourt): mature scale
        // tapering across the corridor band. No trees are
        // invented. Runs after every earlier area's boost —
        // MAH-002/006/007 keep theirs where the corridor
        // overlaps them.
        const d = airportRoadDistance(x, z, arZone);
        if (d < arZone.halfWidth) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / arZone.halfWidth);
          boosted = true;
        }
      }
      if (!boosted && hrZone) {
        // MAH-011: real OSM trees along the Hospital Road +
        // Eye Marg corridors (imagery: mature compound trees
        // between the roads, sal forest edge south of Eye
        // Marg): mature scale tapering across the corridor
        // bands. No trees are invented. Runs after every
        // earlier area's boost — AREA-004/MAH-008 keep
        // theirs where the corridors overlap them.
        const d = hospitalRoadDistance(x, z, hrZone);
        if (d < 45) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 45);
          boosted = true;
        }
      }
      if (!boosted && urZone) {
        // MAH-012: real OSM trees along the University Road +
        // Science Campus Road corridors (imagery: mature
        // campus shade trees at the institutions, roadside
        // trees along the frontages): mature scale tapering
        // across the corridor bands. No trees are invented.
        // Runs after every earlier area's boost — AREA-006
        // keeps its campus boost where the corridors overlap
        // it (the campus block below still applies to trees
        // this boost does not reach).
        const d = universityRoadDistance(x, z, urZone);
        if (d < 45) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 45);
          boosted = true;
        }
      }
      if (!boosted && rbZone) {
        // MAH-013: real OSM trees in the residential plots
        // (imagery: mature plot trees — denser in the west
        // block's greener plots, moderate in the south
        // block): mature scale tapering across the block
        // bands. No trees are invented. Runs after every
        // earlier area's boost — the corridor and park
        // boosts keep theirs where the blocks overlap them.
        const d = residentialBlockDistance(x, z, rbZone);
        if (d < 40) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 40);
          boosted = true;
        }
      }
      if (!boosted && wfZone) {
        // MAH-014: real OSM trees along the western
        // frontage (imagery: scattered mature trees in the
        // ribbon plots/fields and the ditch tree-line):
        // mature scale tapering across the frontage bands.
        // No trees are invented. Runs after every earlier
        // area's boost — the corridor, park and block
        // boosts keep theirs where the frontage overlaps
        // them.
        const d = westernFrontageDistance(x, z, wfZone);
        if (d < 40) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 40);
          boosted = true;
        }
      }
      if (!boosted && mdZone) {
        // MAH-015: real OSM trees around the canal bridge
        // (imagery: mature broadleaf along the canal banks
        // and junction corners): mature scale tapering
        // across the disc. No trees invented; runs after
        // every earlier boost.
        const d = madanDistance(x, z, mdZone);
        if (d < 130) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 130);
          boosted = true;
        }
      }
      if (!boosted && rfZone) {
        // MAH-016: real OSM trees along the riverfront
        // (mapped riverine scrub/wood on both reaches):
        // mature scale tapering across the disc. No trees
        // invented; runs after every earlier boost.
        const d = riverfrontDistance(x, z, rfZone);
        if (d < 420) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / 420);
          boosted = true;
        }
      }
      if (!boosted && campus) {
        // Real OSM trees at the campus (the catalogue lists tall
        // eucalyptus-like trees on the campus): mature specimens like
        // the bazaar's, tapering to street scale at the band edge. No
        // trees are invented — the maidan itself stays open.
        const d = Math.hypot(x - campus[0], z - campus[1]);
        if (d < CAMPUS_RADIUS) {
          const parkK = 1.05 + (k - 0.8) * 1.1;
          k += (parkK - k) * (1 - d / CAMPUS_RADIUS);
        }
      }
      spots.push([x, z, k, slim]);
    }
  }
  for (const p of roads) {
    const c = p.road.cls;
    if (c === 'path' || c === 'service' || p.heights.some((h) => h > 0.5)) continue;
    const step = c === 'residential' ? 16 : 12;
    sampleAlong(p.pts, step, (x, z, dx, dz) => {
      for (const side of [-1, 1]) {
        if (r() < 0.25) continue;
        const off = side * (p.road.width / 2 + 1.6);
        const tx = x - dz * off;
        const tz = z + dx * off;
        if (free(tx, tz) && !onRoad(tx, tz)) spots.push([tx, tz, 0.7 + r() * 0.5]);
      }
    });
  }
  for (const ring of parkRings) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const n = Math.min(400, ((maxX - minX) * (maxZ - minZ)) / 120);
    for (let i = 0; i < n; i++) {
      const x = minX + r() * (maxX - minX);
      const z = minZ + r() * (maxZ - minZ);
      if (pointInRing(x, z, ring) && free(x, z) && !onRoad(x, z)) spots.push([x, z, 0.8 + r() * 0.7]);
    }
  }
  // Round 3 denser forest canopy: a second, denser scatter inside
  // forest landuse only (Salghadi Jungle character — dense forest
  // east of Shalghadi Rd, MAH-013 notes), on its own rng stream and
  // appended after every pre-existing spot, so established tree
  // positions/scales never shift. Data-gated to forest polygons;
  // mature scale so the canopy reads closed. Capped.
  {
    const fr = rng(0xf07e57);
    let added = 0;
    const MAX_FOREST_INFILL = 1200;
    for (const ring of forestRings) {
      if (added >= MAX_FOREST_INFILL) break;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of ring) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const n = Math.min(500, ((maxX - minX) * (maxZ - minZ)) / 55);
      for (let i = 0; i < n && added < MAX_FOREST_INFILL; i++) {
        const x = minX + fr() * (maxX - minX);
        const z = minZ + fr() * (maxZ - minZ);
        if (pointInRing(x, z, ring) && free(x, z) && !onRoad(x, z)) {
          spots.push([x, z, 1.0 + fr() * 0.5]);
          added++;
        }
      }
    }
  }
  // Round 3 stream tree-lines: canopy along the narrow data
  // waterways (streams/drains < 8 m — the tree-covered ditch lines
  // of the MAH-013/014 notes). Trees only, on their own rng stream,
  // appended after every pre-existing spot; no water surface is
  // modelled (stream water UNVERIFIED in imagery). Capped.
  {
    const sr = rng(0x57eeaa);
    let added = 0;
    const MAX_STREAM_TREES = 500;
    for (const w of data.waterways) {
      if (w.width >= 8 || added >= MAX_STREAM_TREES) continue;
      const pts = w.line.map((p) => proj.project(p));
      sampleAlong(pts, 6, (x, z, dx, dz) => {
        if (added >= MAX_STREAM_TREES) return;
        for (const side of [-1, 1]) {
          if (added >= MAX_STREAM_TREES || sr() > 0.55) continue;
          const off = side * (w.width / 2 + 1.5 + sr() * 2.5);
          const tx = x - dz * off;
          const tz = z + dx * off;
          if (free(tx, tz, 0.5) && !onRoad(tx, tz)) {
            spots.push([tx, tz, 0.9 + sr() * 0.5]);
            added++;
          }
        }
      });
    }
  }
  // Gap Fill Round 1 — forest canopy top-up: the Round 3 infill
  // (~1 tree / 55 m²) reads ~25–45% canopy, but imagery puts the
  // Salghadi forest at >80–85% cover (GAP-ANALYSIS-IMAGERY-SIDE
  // Zones 3/7). A second appended pass (own rng stream, after every
  // pre-existing spot, so established positions/scales never shift)
  // brings the combined density to ~1 / 25 m². Data-gated to the
  // same forest polygons; mature scale. Capped.
  {
    const tr = rng(0xf07e58);
    let added = 0;
    for (const ring of forestRings) {
      if (added >= MAX_FOREST_TOPUP) break;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of ring) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const n = Math.min(600, ((maxX - minX) * (maxZ - minZ)) / 45);
      for (let i = 0; i < n && added < MAX_FOREST_TOPUP; i++) {
        const x = minX + tr() * (maxX - minX);
        const z = minZ + tr() * (maxZ - minZ);
        if (pointInRing(x, z, ring) && free(x, z) && !onRoad(x, z)) {
          spots.push([x, z, 1.0 + tr() * 0.5]);
          added++;
        }
      }
    }
  }
  // Gap Fill Round 1 — residential plot/garden canopy: streamed
  // tiles carry ~0 data trees (OSM has none here), so the garden
  // canopy imagery shows in the residential blocks (Janaki Tol
  // 30–45%, south block 25–35%, western frontage 20–35%) was
  // missing entirely. Building-anchored scatter: house-like
  // footprints get hash-gated trees in the ring between the walls
  // and ~2.5 m out (the plot), at per-zone imagery densities
  // (plotCanopyParams). Own per-building rng streams, appended
  // after every pre-existing spot; clearance mirrors the other
  // planting passes (outside every footprint, off carriageways).
  // Parametric placements — densities from imagery, positions
  // hash-scattered in real plots; no per-tree species claimed.
  // Industrial/temple/church archetypes keep their open yards.
  {
    let added = 0;
    for (const b of data.buildings) {
      if (added >= MAX_PLOT_CANOPY) break;
      if (b.isPart || b.minHeight > 0.5 || b.height > 15) continue;
      if (b.archetype === 'industrial' || b.archetype === 'temple' || b.archetype === 'church') continue;
      const ring = b.polygon[0]?.map((p) => proj.project(p));
      if (!ring || ring.length < 3) continue;
      let area2 = 0, cx = 0, cz = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x1, z1] = ring[i];
        const [x2, z2] = ring[(i + 1) % ring.length];
        area2 += x1 * z2 - x2 * z1;
        cx += x1; cz += z1;
      }
      const area = Math.abs(area2) / 2;
      if (area < 20 || area > 600) continue;
      cx /= ring.length; cz /= ring.length;
      let avgR = 0;
      for (const [x, z] of ring) avgR += Math.hypot(x - cx, z - cz);
      avgR /= ring.length;
      if (avgR < 1.5) continue;
      const cls: PlotCanopyClass = inWestBlock(cx, cz, rbZone) ? 'west'
        : inSouthBlock(cx, cz, rbZone) ? 'south'
        : inGobralyaFrontage(cx, cz, wfZone) || westernFrontageDistance(cx, cz, wfZone) < 40 ? 'frontage'
        : bazaar && Math.hypot(cx - bazaar[0], cz - bazaar[1]) < BAZAAR_RADIUS ? 'bazaar'
        : 'default';
      const { p, min, max } = plotCanopyParams(cls);
      const br = rng(hashString(b.id) ^ 0xca40);
      if (br() > p) continue;
      const want = min + Math.floor(br() * (max - min + 1));
      const k = 1 + 2.5 / avgR;
      const outer: XZ[] = ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
      let placed = 0, tries = 0;
      while (placed < want && tries++ < want * 4 && added < MAX_PLOT_CANOPY) {
        const a = br() * Math.PI * 2;
        const d = avgR * (0.75 + br() * 0.55);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (!pointInRing(x, z, outer) || pointInRing(x, z, ring)) continue;
        if (!free(x, z, 1.2) || onRoad(x, z)) continue;
        spots.push([x, z, 0.9 + br() * 0.5]);
        placed++;
        added++;
      }
    }
  }
  // Gap Fill Round 1 — Gobralya-18 corridor canopy: imagery shows
  // dense linear canopy along the diagonal (GAP-ANALYSIS-IMAGERY-
  // SIDE Zone 4; MAH-014 ditch tree-line character). A tighter,
  // denser second row along the derived diagonal polylines, offset
  // a little farther out than the road rows so the two read as one
  // corridor. Own rng stream, appended last; data-gated to the
  // MAH-014 zone derivation (absent zone → no planting). Capped.
  if (wfZone?.gobralya) {
    const cr = rng(0x60b1a);
    let added = 0;
    for (const line of wfZone.gobralya.lines) {
      if (added >= MAX_CORRIDOR_TREES) break;
      sampleAlong(line, 7, (x, z, dx, dz) => {
        for (const side of [-1, 1]) {
          if (added >= MAX_CORRIDOR_TREES || cr() > 0.8) continue;
          const off = side * (3 + cr() * 2.5);
          const tx = x - dz * off;
          const tz = z + dx * off;
          if (free(tx, tz, 1.0) && !onRoad(tx, tz)) {
            spots.push([tx, tz, 0.9 + cr() * 0.5]);
            added++;
          }
        }
      });
    }
  }
  const trees = buildTrees(spots, r, bazaar, busPark, hospital, temple, campus, lanes);
  if (trees) group.add(trees);

  // Round 3 lane-edge grass tufts: small 3D clumps just outside the
  // drain line of residential/tertiary lanes, complementing Round
  // 2's flat grass verges (which they sit on). Parametric placement
  // (hash-gated ~35% of samples, flagged in the QC note), own rng
  // stream, hard-capped, kept off carriageways and footprints.
  {
    const tr = rng(0x7f7a11);
    const TUFT_COLORS = ['#5da244', '#6db354', '#4c9138', '#7cbc5e', '#8fae4e'] as const;
    const tuftMats: THREE.Matrix4[] = [];
    const tuftColors: THREE.Color[] = [];
    const MAX_TUFTS = 1200;
    const tm = new THREE.Matrix4();
    const tq = new THREE.Quaternion();
    const tup = new THREE.Vector3(0, 1, 0);
    for (const p of roads) {
      if (tuftMats.length >= MAX_TUFTS) break;
      const c = p.road.cls;
      if ((c !== 'residential' && c !== 'tertiary') || p.heights.some((h) => h > 0.5)) continue;
      sampleAlong(p.pts, 7, (x, z, dx, dz) => {
        if (tuftMats.length >= MAX_TUFTS || tr() > 0.35) return;
        const side = tr() < 0.5 ? -1 : 1;
        const off = side * (p.road.width / 2 + 1.15);
        const tx = x - dz * off;
        const tz = z + dx * off;
        if (!free(tx, tz, 0.3) || onRoad(tx, tz)) return;
        const s = 0.35 + tr() * 0.3;
        // ROUND 91 blade tuft: base on the soil (y=0), ~0.3–0.5 m tall.
        tuftMats.push(tm.compose(new THREE.Vector3(tx, 0, tz), tq.setFromAxisAngle(tup, tr() * Math.PI * 2), new THREE.Vector3(s * 1.7, s * 1.6, s * 1.7)).clone());
        tuftColors.push(new THREE.Color(pick(tr, TUFT_COLORS)));
      });
    }
    if (tuftMats.length) {
      // ROUND 91: crossed blade cards (5 tris, vertex-coloured
      // dark base → pale tip) instead of the 8-tri octahedron blob.
      const tuftMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      patchCrownSway(tuftMat, -0.1, 0.5, 0.02);
      // Vegetation Round 1: tufts get the foliage tone (full base-to-
      // tip gradient on top of the baked blade shading).
      patchFoliageTone(tuftMat, -0.05, 0.55, 1, 0.6);
      const tufts = new THREE.InstancedMesh(grassBladeGeometry(), tuftMat, tuftMats.length);
      tuftMats.forEach((mm, i) => tufts.setMatrixAt(i, mm));
      tuftColors.forEach((c, i) => tufts.setColorAt(i, c));
      tufts.castShadow = true;
      tufts.receiveShadow = true;
      tufts.name = 'detail-lane-tufts';
      group.add(tufts);
    }
  }

  // Chautari resting platforms around real OSM trees near roads: a low circular
  // concrete seat around the trunk (common at Mahendranagar chowks and tea stalls).
  // Only actual data.trees positions are used — never the procedural fill trees.
  {
    const chautaris: THREE.Matrix4[] = [];
    const MAX_CHAUTARI = 120;
    for (const t of data.trees) {
      if (chautaris.length >= MAX_CHAUTARI) break;
      if (r() > 0.5) continue;
      const [x, z] = proj.project(t);
      if (!free(x, z, 0) || onRoad(x, z)) continue;
      // Must sit near a carriageway (within ~7 m) — chautaris serve the roadside.
      let nearRoad = false;
      for (let a = 0; a < 8 && !nearRoad; a++) {
        const ang = (a / 8) * Math.PI * 2;
        nearRoad = onRoad(x + Math.cos(ang) * 6, z + Math.sin(ang) * 6);
      }
      if (!nearRoad) continue;
      const s = 0.85 + r() * 0.4;
      chautaris.push(new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2),
        new THREE.Vector3(s, 1, s),
      ));
    }
    if (chautaris.length) {
      const platform = mergeGeometries([
        new THREE.CylinderGeometry(1.6, 1.7, 0.45, 10).translate(0, 0.22, 0),
        new THREE.CylinderGeometry(0.35, 0.4, 0.5, 8).translate(0, 0.25, 0),
      ])!;
      const inst = new THREE.InstancedMesh(platform, new THREE.MeshLambertMaterial({ color: '#c9c0ac' }), chautaris.length);
      chautaris.forEach((mm, i) => inst.setMatrixAt(i, mm));
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.name = 'detail-chautari';
      group.add(inst);
    }
  }

  // Phase 3 ground detailing: shrubs, compound walls, grass patches, flowers, stones.
  group.add(buildGroundDetails({ data, proj, footprints, width, depth, parkRings, grassRings, treeSpots: spots, free, onRoad, bazaarCentre: bazaar, busParkCentre: busPark, hospitalCentre: hospital, templeCentre: temple, campusCentre: campus, marketLanesZone: lanes, busStationZone: station, municipalZone: municipal, districtAdminZone: districtAdmin }));

  // Phase 4 landmark surroundings: flag poles, garden beds, boundary pillars, prayer flags.
  group.add(buildLandmarkDetails({ data, proj, footprints, width, depth, free, onRoad }));

  // Street lamps: thin posts plus emissive bulbs that only show at night.
  let lamps: THREE.InstancedMesh | null = null;
  let lampBulbs: THREE.InstancedMesh | null = null;
  const lampList = lampSpots.filter(([x, , z]) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2 && !footprints.contains(x, z, 0));
  if (lampList.length) {
    // Post + arm in ONE geometry (one draw call instead of two): open-ended 5-sided post
    // (caps are underground / under the arm) with the arm baked in at the top.
    // Detail Round 5: arms are square tubes (8 tris, was 12-tri boxes) and
    // ~35% of posts carry a second arm on the far side — double-arm lamps
    // are verified character (Street View SV1 solar lamps, MAH-013 notes;
    // Airport Rd lamps mostly double-arm, MAH-014 notes). Which posts are
    // double is an index hash (lamp spots carry no road class) — parametric,
    // flagged. Double-arm posts ride their own mesh ('lamps-double', +1
    // draw call); bulbs gain a second instance per double post, so the
    // night light pools (derived from bulb matrices) follow automatically.
    const singles: THREE.Matrix4[] = [];
    const doubles: THREE.Matrix4[] = [];
    const bulbMats: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    // Spots store travel direction × side; (oz, -ox) points back towards the carriageway.
    // Bulb sits at (oz, -ox) from the post; local +x rotated by yaw gives (cos, -sin).
    lampList.forEach(([x, y, z, ox, oz], i) => {
      const mat = m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, Math.atan2(ox, oz)), one).clone();
      bulbMats.push(new THREE.Matrix4().makeTranslation(x + oz * 1.2, y + 6, z - ox * 1.2));
      if (isDoubleLamp(i)) {
        doubles.push(mat);
        bulbMats.push(new THREE.Matrix4().makeTranslation(x - oz * 1.2, y + 6, z + ox * 1.2));
      } else {
        singles.push(mat);
      }
    });
    const lampMat = new THREE.MeshLambertMaterial({ color: '#55585f' });
    // REALISM ROUND 3: per-post weathering colours (position hash, no
    // RNG draws — placements untouched), same pattern as the street
    // furniture post-passes. Bulbs stay uncoloured (emissive orbs).
    const lampColor = (mm: THREE.Matrix4, salt: number) => {
      const s = Math.sin(mm.elements[12] * 12.9898 + mm.elements[14] * 78.233 + salt) * 43758.5453;
      const h = s - Math.floor(s);
      const v = 0.8 + 0.32 * h;
      return new THREE.Color().setRGB(v * 1.02, v, v * 0.95);
    };
    if (singles.length) {
      lamps = new THREE.InstancedMesh(lampGeometry(false), lampMat, singles.length);
      singles.forEach((mm, i) => { lamps!.setMatrixAt(i, mm); lamps!.setColorAt(i, lampColor(mm, 3.7)); });
      lamps.name = 'lamps';
      group.add(lamps);
    }
    if (doubles.length) {
      const dbl = new THREE.InstancedMesh(lampGeometry(true), lampMat, doubles.length);
      doubles.forEach((mm, i) => { dbl.setMatrixAt(i, mm); dbl.setColorAt(i, lampColor(mm, 9.1)); });
      dbl.name = 'lamps-double';
      group.add(dbl);
      if (!lamps) lamps = dbl;
    }
    // QUALITY ROUND 2 trim: 20-tri sphere → 8-tri octahedron. Bulbs are
    // small bright orbs; the silhouette difference is invisible at map
    // distances and frees ~8.3k tris on the demo fixture.
    const bulb = new THREE.OctahedronGeometry(0.35, 0);
    lampBulbs = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.8, 1.4), toneMapped: false }), bulbMats.length);
    bulbMats.forEach((mm, i) => lampBulbs!.setMatrixAt(i, mm));
    lampBulbs.name = 'lampBulbs';
    lampBulbs.visible = false;
    group.add(lampBulbs);
    // Solar panels on a share of the posts (solar street lights are common in Bhimdatta):
    // small tilted slabs at the post top, facing the carriageway side.
    const panelSpots = lampList.filter((_, i) => (i * 2654435761 >>> 8) % 10 < 4);
    if (panelSpots.length) {
      const panel = new THREE.BoxGeometry(0.95, 0.05, 0.65);
      const panels = new THREE.InstancedMesh(panel, new THREE.MeshStandardMaterial({ color: '#16283f', metalness: 0.4, roughness: 0.35 }), panelSpots.length);
      const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.45);
      panelSpots.forEach(([x, y, z, ox, oz], i) => {
        const qq = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(ox, oz)).multiply(tilt);
        panels.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 6.25, z), qq, one));
        // REALISM ROUND 3: per-panel tint — most stay deep blue, a
        // hash subset reads dust-filmed (paler, greyer).
        const s = Math.sin(x * 39.7 + z * 17.3) * 24634.6;
        const h = s - Math.floor(s);
        panels.setColorAt(i, h > 0.7 ? new THREE.Color(1.5, 1.55, 1.6) : new THREE.Color(0.9 + 0.2 * h, 0.95 + 0.15 * h, 1.05));
      });
      panels.name = 'detail-solar-lamps';
      panels.castShadow = true;
      group.add(panels);
    }
  }

  return { group, water, treeCount: spots.length, lamps, lampBulbs };
}

/** Shortest distance from a point to a polygon ring's edges (metres). */
function distToRing(x: number, z: number, ring: XZ[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

/** Coarse raster of road surfaces so trees are not planted on the carriageway. */
function roadMask(roads: RoadPath[]): (x: number, z: number) => boolean {
  const cell = 2;
  const set = new Set<string>();
  for (const p of roads) {
    if (p.heights.some((h) => h > 0.5)) continue;
    const half = p.road.width / 2;
    sampleAlong(p.pts, cell, (x, z, dx, dz) => {
      for (let o = -half; o <= half; o += cell) {
        set.add(`${Math.round((x - dz * o) / cell)},${Math.round((z + dx * o) / cell)}`);
      }
    }, 0);
  }
  return (x, z) => set.has(`${Math.round(x / cell)},${Math.round(z / cell)}`);
}

/**
 * Round 3 crown archetypes: generic Terai canopy character as scale
 * profiles on the one shared 36-tri crown geometry — spreading
 * (neem/peepal-type: wide, flatter), round (denser, slightly darker),
 * slender (taller, narrower). Archetypes are generic character, never
 * a per-tree species claim. Chosen by position hash (no rng draws), so
 * every established per-tree draw (yaw, lean, height, tint) is
 * preserved exactly; mango and slim-row trees keep their profiles.
 */
export type CrownArchetype = 'spreading' | 'round' | 'slender';
export const CROWN_ARCHETYPE_SCALE: Record<CrownArchetype, { w: number; h: number }> = {
  spreading: { w: 1.35, h: 0.8 },
  round: { w: 0.95, h: 1.0 },
  slender: { w: 0.72, h: 1.35 },
};
export function crownArchetype(x: number, z: number): CrownArchetype {
  const h = hashString(`${Math.round(x * 2)},${Math.round(z * 2)}`) % 100;
  return h < 40 ? 'spreading' : h < 75 ? 'round' : 'slender';
}

/** ROUND 109 palm per-instance variation (position hash, no rng
 * draws): lean, height/width scale, frond + bark tint multipliers.
 * Generic Terai palm character, never a per-tree species claim. */
export function palmVariation(x: number, z: number): {
  lean: number; leanDir: number; heightScale: number; widthScale: number;
  frondTint: [number, number, number]; barkTint: [number, number, number];
} {
  const fin = (v: number) => (Number.isFinite(v) ? v : 0);
  const h = hashString(`r109palm:${Math.round(fin(x) * 2)},${Math.round(fin(z) * 2)}`);
  const f = (shift: number) => {
    let t = (h ^ Math.imul(shift + 1, 0x9e3779b1)) >>> 0;
    t = Math.imul(t ^ (t >>> 16), 0x45d9f3b) >>> 0;
    t = Math.imul(t ^ (t >>> 16), 0x45d9f3b) >>> 0;
    return (((t ^ (t >>> 16)) >>> 0) % 1000) / 1000;
  };
  const frond = 0.82 + f(4) * 0.36;
  const bark = 0.8 + f(6) * 0.42;
  return {
    lean: f(0) * 0.055,
    leanDir: f(1) * Math.PI * 2,
    heightScale: 0.88 + f(2) * 0.3,
    widthScale: 0.9 + f(3) * 0.24,
    frondTint: [frond * (0.92 + f(5) * 0.22), frond, frond * (0.85 + f(5) * 0.2)],
    barkTint: [bark, bark * (0.94 + f(7) * 0.1), bark * (0.88 + f(7) * 0.12)],
  };
}

function buildTrees(spots: [number, number, number, boolean?][], r: () => number, bazaarCentre: XZ | null = null, busParkCentre: XZ | null = null, hospitalCentre: XZ | null = null, templeCentre: XZ | null = null, campusCentre: XZ | null = null, marketLanesZone: MarketLanesZone | null = null): THREE.Group | null {
  if (!spots.length) return null;
  const g = new THREE.Group();
  g.name = 'trees';
  const crown = crownGeometry();
  // Open-ended trunk: caps sit underground / inside the crown, so they are pure cost.
  // REALISM ROUND 6 (Part A): 3 radial segments (was 4) — at 18–25 cm trunk
  // thickness under the bark shader the triangular section is invisible at
  // street distance; saves 2 tris per tree across every tree in the world.
  const trunk = new THREE.CylinderGeometry(0.18, 0.25, 2.8, 3, 1, true).translate(0, 1.4, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#7a5a3c' });
  // Vegetation Round 1: bark fissures + per-trunk tint (shader only).
  patchBarkTone(trunkMat);
  patchTextureDetail(trunkMat, 'bark'); // ROUND 89
  const trunks = new THREE.InstancedMesh(trunk, trunkMat, spots.length);
  // Bark tone variation for bazaar-band trees (instance-colour multipliers
  // around 1.0; white elsewhere so nothing outside the band changes).
  // Separate rng so the shared draw sequence is untouched.
  const barkR = rng(0xba12c);
  // MAH-002 lanes trees draw bark tints from their own stream so the
  // existing bands' draws (and the bazaar disc's tints) are untouched.
  const lanesBarkR = rng(0x1a2b3c);
  const barkTint = new THREE.Color();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  // Terai canopy range: deep shade green through to dry-season yellow-green, so a
  // street of trees never reads as one flat colour. Mango stays darker and denser.
  const greens = ['#4a9c38', '#57a83f', '#63b345', '#3c8531', '#6fba4f', '#7fb544', '#93b84e', '#2e7d32', '#4f8530',
    // Main-side Terai deep-shade range (Pradip) merged in for variation.
    '#2e5d2a', '#386b31', '#447a38', '#527f3d', '#2a5228', '#5d8a45', '#6b8f4a', '#3d6b35'].map((c) => new THREE.Color(c));
  const mangoGreens = ['#2f7a33', '#357f3a', '#2a6e30', '#3d8a42', '#27632b'].map((c) => new THREE.Color(c));
  // Split deterministically: ~35% of non-slim trees get the mango crown. Both crown
  // shapes share one multi-lobe geometry (mango just scales wider/flatter), so plain
  // and mango crowns live in ONE InstancedMesh — one draw call for all crowns.
  const isPalm = spots.map(([, , , slim]) => !slim && r() < 0.08);
  const isMango = spots.map(([, , , slim], i) => !slim && !isPalm[i] && r() < 0.35);
  // Vertex colours carry the crown's own shading (dark underside, lit top); the
  // instance colour carries the green tone. The two multiply in the shader.
  // ROUND 91: smooth-shaded crowns (flat facets read as low-poly
  // plastic at street level; the baked vertex gradient + leaf
  // texture + rim discard carry the leaf-mass read instead).
  const crownMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Gentle wind sway so the canopy feels alive (realistic view re-applies it to its own crown material).
  patchCrownSway(crownMat);
  // Vegetation Round 1: leaf-cluster breakup + per-tree hue drift +
  // sun-top warmth (shader only; crowns keep their baked vertex
  // gradient, so the shader gradient dose is gentle). ROUND 91:
  // edge=1 turns on the leafy rim discard.
  patchFoliageTone(crownMat, 2.2, 3.5, 1, 0.35, 1);
  patchTextureDetail(crownMat, 'leaf'); // ROUND 89
  const crowns = new THREE.InstancedMesh(crown, crownMat, Math.max(1, spots.length));
  // One shared transform per tree so trunk and crown stay aligned; mango crowns only
  // widen/squash horizontally, keeping the same height scale as their trunk. A slight
  // per-tree lean and non-uniform crown scale keep silhouettes from reading as balls.
  spots.forEach(([x, z, k, slim], i) => {
    if (isPalm[i]) { // palm geometry added below; hide broadleaf trunk/crown
      m.makeScale(0, 0, 0); trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, greens[0]); return;
    }
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
    // Lean up to ~3° around a random horizontal axis (old Terai trees rarely grow plumb).
    const leanAxis = r() * Math.PI * 2;
    tilt.setFromAxisAngle(new THREE.Vector3(Math.sin(leanAxis), 0, Math.cos(leanAxis)), (r() - 0.5) * 0.1);
    q.multiply(tilt);
    const kx = slim ? k * 0.55 : k;
    const ky = k * (0.9 + r() * 0.3);
    // Round 3 archetype profile (position hash, no rng draws): the
    // trunk takes the height factor only, the crown the full profile.
    const arch = !slim && !isMango[i] ? crownArchetype(x, z) : null;
    // ROUND 91: banana/bamboo garden profiles + the R87 species
    // character's crown proportions (crownW/crownH were computed
    // but never wired into the transform) shape every canopy tree;
    // position-hash only, no rng draws, same instanced meshes.
    const profile = !slim && !isMango[i] ? vegProfile(x, z) : 'canopy';
    const vp = VEG_PROFILE_SCALE[profile];
    const tc91 = treeCharacter(x, z);
    let aw = arch ? CROWN_ARCHETYPE_SCALE[arch].w : 1;
    let ah = arch ? CROWN_ARCHETYPE_SCALE[arch].h : 1;
    if (profile !== 'canopy') { aw = vp.crownW; ah = vp.crownH; }
    else if (arch) { aw *= Math.sqrt(tc91.crownW); ah *= Math.sqrt(tc91.crownH); }
    p.set(x, 0, z);
    s.set(kx * vp.trunkW, ky * ah * vp.trunkH / (profile === 'canopy' ? 1 : ah), kx * vp.trunkW);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    if (profile !== 'canopy') {
      // ROUND 91 green stem tint; the bark shader reads it and
      // draws culm rings/sheaths instead of fissures.
      trunks.setColorAt(i, barkTint.setRGB(vp.trunkTint[0], vp.trunkTint[1], vp.trunkTint[2]));
    } else if ((bazaarCentre && Math.hypot(x - bazaarCentre[0], z - bazaarCentre[1]) <= BAZAAR_RADIUS)
      || (busParkCentre && Math.hypot(x - busParkCentre[0], z - busParkCentre[1]) <= BUS_PARK_RADIUS)
      || (hospitalCentre && Math.hypot(x - hospitalCentre[0], z - hospitalCentre[1]) <= HOSPITAL_RADIUS)
      || (templeCentre && Math.hypot(x - templeCentre[0], z - templeCentre[1]) <= TEMPLE_RADIUS)
      || (campusCentre && Math.hypot(x - campusCentre[0], z - campusCentre[1]) <= CAMPUS_RADIUS)) {
      barkTint.setRGB(0.8 + barkR() * 0.4, 0.76 + barkR() * 0.32, 0.7 + barkR() * 0.3);
      trunks.setColorAt(i, barkTint);
    } else if (inMarketLanes(x, z, marketLanesZone, bazaarCentre)) {
      barkTint.setRGB(0.8 + lanesBarkR() * 0.4, 0.76 + lanesBarkR() * 0.32, 0.7 + lanesBarkR() * 0.3);
      trunks.setColorAt(i, barkTint);
    } else {
      // ROUND 87: seeded bark character city-wide (was flat white
      // outside the MAH bands) — position hash, no rng draws, so
      // every established draw/pinned total is preserved.
      const bk = treeCharacter(x, z).bark;
      trunks.setColorAt(i, barkTint.setRGB(bk[0], bk[1], bk[2]));
    }
    if (isMango[i]) {
      // The old mango crown was a radius-2.1 sphere centred at y 4.0 vs the plain
      // icosahedron at 1.9 / y 4.2; fold the radius ratio into the scale and nudge
      // the centre down so the silhouette stays where it was.
      // AAA Stage 6 (A3): wider mango variance so no two
      // pooled mangoes in view match — crown width, squash
      // and a continuous leaf-tone jitter on top of the five
      // base greens. Position-hash derived (no extra rng
      // draws, so every established draw and pinned total is
      // preserved); same geometry/triangle count, snapshot
      // tree data untouched.
      const mangoH = hashString(`mango:${Math.round(x * 2)},${Math.round(z * 2)}`);
      const mangoW = 1.25 * (0.92 + ((mangoH % 1000) / 1000) * 0.36);
      const mangoSquash = 0.8 * (0.85 + (((mangoH >> 10) % 1000) / 1000) * 0.3);
      s.set(k * mangoW * (2.1 / 1.9), ky * mangoSquash, k * mangoW * (2.1 / 1.9) * (0.82 + r() * 0.36));
      p.set(x, -0.2 * ky * mangoSquash, z);
      m.compose(p, q, s);
      crowns.setMatrixAt(i, m);
      const mangoTint = mangoGreens[Math.floor(r() * mangoGreens.length)].clone();
      mangoTint.multiplyScalar(0.88 + (((mangoH >> 20) % 1000) / 1000) * 0.24);
      crowns.setColorAt(i, mangoTint);
    } else {
      // Crown slightly wider/narrower across one axis so no two trees match,
      // scaled by the Round 3 archetype profile (same two rng draws as before).
      // ROUND 91: banana crowns drop toward the pseudostem top.
      s.set(kx * aw, ky * ah, kx * aw * (0.86 + r() * 0.28));
      p.set(x, -vp.crownDrop * ky, z);
      m.compose(p, q, s);
      crowns.setMatrixAt(i, m);
      const tc = greens[Math.floor(r() * greens.length)].clone();
      // Round crowns read denser/darker than the spreading canopy.
      if (arch === 'round' && profile === 'canopy') tc.multiplyScalar(0.85);
      if (profile !== 'canopy') tc.multiply(new THREE.Color(vp.crownTint[0], vp.crownTint[1], vp.crownTint[2]));
      // ROUND 87: seeded tree-character tint (mango/peepal/neem/sal
      // generic profiles, position hash — neighbours differ).
      const ct = treeCharacter(x, z).tint;
      tc.multiply(new THREE.Color(ct[0], ct[1], ct[2]));
      crowns.setColorAt(i, tc);
    }
  });
  crowns.count = spots.length;
  // Palms (Terai realism): tall bare trunk + frond crown for the palm subset;
  const palmIdx = spots.map((_, i) => i).filter((i) => isPalm[i]);
  if (palmIdx.length) {
    // ROUND 109 palm variation: palms were the one tree kind left
    // out of every vegetation pass — identical frond colour, flat
    // trunk tone, uniform scale, no lean, no wind sway, no foliage
    // tone. Position-hash variation (no rng draws, so established
    // draws/chautari placement are untouched), same two instanced
    // meshes, zero new tris/calls.
    const palmTrunkGeo = new THREE.CylinderGeometry(0.13, 0.22, 7.6, 6).translate(0, 3.8, 0);
    const palmTrunkMat = new THREE.MeshLambertMaterial({ color: '#7a6a52' });
    patchBarkTone(palmTrunkMat);
    patchTextureDetail(palmTrunkMat, 'bark');
    const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmIdx.length);
    const palmCrownMat = new THREE.MeshLambertMaterial({ color: '#3d6b35', flatShading: true });
    patchCrownSway(palmCrownMat, 6.4, 1.6, 0.11); // fronds ride the gust model
    patchFoliageTone(palmCrownMat, 6.4, 1.6, 0.85, 0.5, 0); // no rim discard: fronds are thin
    const palmCrowns = new THREE.InstancedMesh(palmCrownGeometry(), palmCrownMat, palmIdx.length);
    const palmTint = new THREE.Color();
    palmIdx.forEach((si, j) => {
      const [x, z, k] = spots[si];
      const pv = palmVariation(x, z);
      const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), si * 2.399963);
      const leanQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(Math.sin(pv.leanDir), 0, Math.cos(pv.leanDir)), pv.lean);
      const mm = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z),
        yawQ.multiply(leanQ),
        new THREE.Vector3(k * pv.widthScale, k * pv.heightScale, k * pv.widthScale));
      palmTrunks.setMatrixAt(j, mm); palmCrowns.setMatrixAt(j, mm);
      palmTrunks.setColorAt(j, palmTint.setRGB(pv.barkTint[0], pv.barkTint[1], pv.barkTint[2]));
      palmCrowns.setColorAt(j, palmTint.setRGB(pv.frondTint[0], pv.frondTint[1], pv.frondTint[2]));
    });
    palmTrunks.name = 'palm-trunks'; palmCrowns.name = 'palm-crowns';
    palmTrunks.castShadow = palmCrowns.castShadow = true;
    g.add(palmTrunks, palmCrowns);
  }
  crowns.name = 'crowns';
  trunks.name = 'trunks';
  crowns.castShadow = trunks.castShadow = true;
  crowns.receiveShadow = true;
  g.add(trunks, crowns);
  // TREE SILHOUETTES: leaf-cluster cards around every crown, same
  // transform and tone. Shipped with all instances; LeafCardLod draws only
  // the nearest trees (count is set at runtime). No shadow pass.
  if (spots.length) {
    const cardMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    patchCrownSway(cardMat);
    patchFoliageTone(cardMat, 2.2, 3.5, 1, 0.35, 0);
    patchLeafCard(cardMat);
    patchTextureDetail(cardMat, 'leaf'); // same world-space leaf texture as the crown
    const cards = new THREE.InstancedMesh(leafCardGeometry(), cardMat, crowns.count);
    (cards.instanceMatrix.array as Float32Array).set(crowns.instanceMatrix.array as Float32Array);
    if (crowns.instanceColor) cards.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(crowns.instanceColor.array as Float32Array), 3);
    cards.name = CARD_NAME;
    // Ships drawing nothing: the instance buffer holds every tree, and
    // LeafCardLod raises count to the nearest few at runtime.
    cards.count = 0;
    cards.castShadow = false;
    cards.receiveShadow = false;
    g.add(cards);
  }
  return g;
}

/**
 * Multi-lobe crown: a displaced icosahedron (20 tris) plus two small octahedron
 * side lobes (8 tris each) — 36 tris before culling, so canopies read as
 * clustered foliage instead of perfect balls. Vertex colours bake in
 * self-shadowing: dark at the underside, sunlit at the top. The realistic
 * view swaps in its own finer crown.
 *
 * REALISM ROUND 7 (Part A): interior-face cull — a triangle whose centroid
 * lies deep inside ANOTHER lobe is buried in opaque geometry and can never
 * be seen, so it is dropped. "Deep" = inside the other lobe's ellipsoid
 * (centre + radii (r, r·squash, r)) shrunk by 0.80; the ±13% lumpiness
 * cannot push a kept face's surface that far inward, so only faces buried
 * under every lump variant drop (13 of 36 tris: 2 main + 5 + 6 side lobes).
 * Kept triangles keep their exact positions, normals and vertex colours.
 */
export function crownGeometry(): THREE.BufferGeometry {
  const v = new THREE.Vector3();
  const lobe = (geo: THREE.BufferGeometry, cx: number, cy: number, cz: number, squash: number, phase: number) => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    geo.computeBoundingSphere();
    const lobeR = geo.boundingSphere?.radius ?? 1;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // ROUND 91: stronger asymmetric lumpiness + a drooping skirt
      // (lower rim pulled down and out, like real branch ends) and
      // a slightly flattened top, so the crown silhouette is a
      // grown canopy, not a ball. Same vertices/tris; the interior
      // cull below is centre/radius based and unchanged.
      const k = 1 + 0.19 * Math.sin(v.x * 2.9 + phase) * Math.sin(v.y * 3.4 - phase) * Math.sin(v.z * 3.1 + phase * 2)
        + 0.07 * Math.sin(v.x * 5.3 - phase * 1.7) * Math.cos(v.z * 4.7 + phase);
      v.multiplyScalar(k);
      v.y *= squash;
      const droop = Math.min(1, Math.max(0, -v.y) / (lobeR * squash));
      v.y -= droop * droop * 0.3 * lobeR;
      const flare = 1 + droop * 0.16;
      v.x *= flare; v.z *= flare;
      const topY = lobeR * 0.62;
      if (v.y > topY) v.y = topY + (v.y - topY) * 0.72;
      v.x += cx; v.y += cy; v.z += cz;
      pos.setXYZ(i, v.x, v.y, v.z);
      const shade = THREE.MathUtils.clamp(0.5 + (v.y - 2.4) / 3.4, 0.48, 1.08);
      colors.set([shade, shade, shade], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    return geo;
  };
  const lobes = [
    { geo: lobe(new THREE.IcosahedronGeometry(1.9, 0), 0, 4.2, 0, 1, 0), c: [0, 4.2, 0], r: [1.9, 1.9, 1.9] },
    { geo: lobe(new THREE.OctahedronGeometry(1.05, 0), 1.05, 3.75, 0.35, 0.8, 1.7), c: [1.05, 3.75, 0.35], r: [1.05, 1.05 * 0.8, 1.05] },
    { geo: lobe(new THREE.OctahedronGeometry(0.95, 0), -0.95, 3.95, -0.55, 0.8, 3.4), c: [-0.95, 3.95, -0.55], r: [0.95, 0.95 * 0.8, 0.95] },
  ];
  const SHRINK = 0.88; // ROUND 91: droop/lump displacement shifted one centroid out of the 0.80 ellipsoid; 0.88 re-culls it (still inside every lump variant)
  const culled = lobes.map((l, i) => {
    const pos = l.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = l.geo.getAttribute('normal') as THREE.BufferAttribute;
    const col = l.geo.getAttribute('color') as THREE.BufferAttribute;
    const idx = l.geo.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const keptPos: number[] = [], keptNor: number[] = [], keptCol: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const ids = idx ? [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)] : [t * 3, t * 3 + 1, t * 3 + 2];
      let cx = 0, cy = 0, cz = 0;
      for (const id of ids) { cx += pos.getX(id) / 3; cy += pos.getY(id) / 3; cz += pos.getZ(id) / 3; }
      const buried = lobes.some((o, j) => {
        if (j === i) return false;
        const dx = (cx - o.c[0]) / (o.r[0] * SHRINK);
        const dy = (cy - o.c[1]) / (o.r[1] * SHRINK);
        const dz = (cz - o.c[2]) / (o.r[2] * SHRINK);
        return dx * dx + dy * dy + dz * dz < 1;
      });
      if (buried) continue;
      for (const id of ids) {
        keptPos.push(pos.getX(id), pos.getY(id), pos.getZ(id));
        keptNor.push(nor.getX(id), nor.getY(id), nor.getZ(id));
        keptCol.push(col.getX(id), col.getY(id), col.getZ(id));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(keptPos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(keptNor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(keptCol), 3));
    return g;
  });
  return foliageShade(mergeGeometries(culled)!);
}

/** Crown mass centre for foliage normals (a little below the main lobe so
 *  the top faces the sky and the skirt faces the ground). */
export const CROWN_NORMAL_CENTRE = new THREE.Vector3(0, 3.6, 0);
/** Share of the radial (mass) normal vs the flat face normal. */
export const CROWN_NORMAL_BLEND = 0.72;

/**
 * FOLIAGE NORMALS: the low-poly crown lit per face read as a cut gem
 * (each facet one flat slab of light). Real canopies light as one soft
 * mass of leaves, so every vertex normal bends toward the direction out
 * of the crown centre, keeping some of the face normal so the lumps
 * still show. A seeded ±9 % per-vertex brightness jitter breaks up the
 * faces under the leaf texture. Zero extra triangles.
 */
function foliageShade(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    r.copy(p).sub(CROWN_NORMAL_CENTRE).normalize();
    n.lerp(r, CROWN_NORMAL_BLEND).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
    // Position-seeded so shared corners of adjacent faces match (no seams).
    const h = Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719) * 43758.5453;
    const jitter = 0.91 + 0.18 * (h - Math.floor(h));
    col.setXYZ(i, col.getX(i) * jitter, col.getY(i) * jitter, col.getZ(i) * jitter);
  }
  nor.needsUpdate = true; col.needsUpdate = true;
  return g;
}

/** Palm frond crown: two tiers of drooping flattened cones at 7.6 m. */
function palmCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let tier = 0; tier < 2; tier++) {
    const n = tier === 0 ? 6 : 5;
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + tier * 0.55;
      const droop = tier === 0 ? 0.62 : 0.28;
      const frond = new THREE.ConeGeometry(0.34, 3.1, 4).translate(0, 1.55, 0).scale(1, 1, 0.28);
      frond.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw)
        .multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2 + droop)));
      frond.translate(0, 7.6 - tier * 0.35, 0);
      parts.push(frond);
    }
  }
  return mergeGeometries(parts)!;
}
