// MAH-006 (Mahendranagar Park and Surrounding Urban Blocks)
// geographic inventory generator.
//
//   npx tsx tools/mah006-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30) verified TWO central parks that
// must not be conflated. Park A = Mahendra Statue Park
// (28.9674375, 80.1817179): a small ~35 × 25 m walled rectangle
// north of Bhanu Path — yellow wall + spear fence, one main south
// gate, axial concrete path, raised platform + cylindrical pillar
// carrying the golden King Mahendra bust (reinstalled Feb 2026),
// palms/shrubs; NO pool, star plaza, obelisk, memorial or temple.
// Park B = the large triangular park at Campus Rd × Science
// Campus Road (~28.9633, 80.1781, ~3 ha, no Maps label): fenced
// triangle, conifer/palm avenue, lawn compartments, pentagonal
// pavilion, obelisk, memorial bust (identity UNVERIFIED), small
// circular basin ~5 m (water UNVERIFIED), play equipment, benches;
// the temple is across Campus Rd, NOT inside. The "Mahendranagar
// Park" Maps pin is wrong (farmland 1.98 km south); its photos
// depict Park B (name link UNVERIFIED).
//
// The bundled Bhimdatta snapshot carries Park B's ring (one
// park-kind triangle, centroid 80.178180/28.963205) plus park.ts's
// manual features (manual/star-plaza, manual/park-pool,
// manual/monument, manual/memorial, manual/gate-building), so the
// MAH-006 triangular layout is guarded OFF there — park.ts builds
// that park and is left untouched (model discrepancy recorded in
// MAH-006-GEOGRAPHIC-REFERENCE.md). Park A has NO anchor in the
// snapshot (no name-matched POI, no small park area at its
// location) — it is live in the streamed world + demo city only.
// The inventories below therefore come from the demo city — the
// same data model the streamed world feeds mahendraParks.ts — run
// through the exact app pipeline (LocalProjection →
// mahendraParkAnchors → mahendraParksZone → layouts). Everything
// is derived from the dataset; features the data cannot establish
// are reported as absent, never guessed. Real-world layout facts
// come from the 2026-11-30 imagery study and are recorded in
// MAH-006-GEOGRAPHIC-REFERENCE.md, not generated here. Surrounding
// urban blocks are inventoried within the 120 m surroundings band
// (AREA-002 precedent) and flagged inside-park vs band.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import { generateDemoCity } from '../src/data/demo';
import { hashString } from '../src/data/rand';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, pointInRing, ringArea } from '../src/geo/projection';
import {
  inMahendraParksBand, inStatuePark, inTriangularPark, mahendraParkAnchors,
  mahendraParksZone, mahParksDistance, statueParkLayout, triangularParkLayout,
} from '../src/scene/mahendraParks';
import { buildRoads } from '../src/scene/roads';
import { kindMix, roadLoad, VEHICLE_KINDS, type VehicleKind } from '../src/scene/trafficModel';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

// ---------- Snapshot pass: report coverage honestly ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = mahendraParkAnchors(snap, snapProj);
const snapZone = mahendraParksZone(snap, snapProj, snapAnchors);
const snapshotReport = {
  file,
  bbox: snap.bbox,
  parkKindAreas: snap.areas.filter((a) => a.kind === 'park').length,
  parkPois: snap.pois.filter((p) => p.kind === 'park').map((p) => ({ id: p.id, name: p.name, pos: p.pos })),
  manualParkFeatures: snap.areas.filter((a) => a.id.startsWith('manual/')).map((a) => a.id),
  anchors: {
    statuePark: snapAnchors.statuePark,
    statueRingPresent: snapAnchors.statueRing !== null,
    triangularRingPresent: snapAnchors.triangularRing !== null,
    triangularCentre: snapAnchors.triangularCentre,
    manualPark: snapAnchors.manualPark,
  },
  zone: snapZone ? {
    statue: snapZone.statue,
    triangularLayout: snapZone.triangularLayout,
  } : null,
  note: 'The bundled snapshot carries Park B\'s ring (the park-kind triangle at centroid 80.178180/28.963205) together with park.ts\'s manual features, so the MAH-006 triangular layout is guarded OFF in the snapshot — park.ts builds that park and MAH-006 does not duplicate it. Park A (Mahendra Statue Park, 28.9674375, 80.1817179) has no anchor in the snapshot (no name-matched POI, no small park area at its location) — MAH-006 Park A and the Park B layout are live in the streamed world + demo city only. The snapshot still receives the MAH-006 traffic surroundings-band boost around Park B (simulation-level deepening of AREA-002; geometry counts unchanged).',
};

// ---------- Demo pass: the data model the streamed world feeds ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = mahendraParkAnchors(data, proj);
if (!anchors.statuePark) throw new Error('no statue park anchor in demo dataset');
if (!anchors.triangularRing) throw new Error('no triangular park ring in demo dataset');
const zone = mahendraParksZone(data, proj, anchors);
if (!zone) throw new Error('no MAH-006 zone in demo dataset');
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const at = (x: number, z: number) => { const [lon, lat] = ll(x, z); return { lon: r6(lon), lat: r6(lat) }; };

// The app seeds the layouts from the POI id hash (buildCity
// poiSpots → poiDetails); reproduce it exactly.
const poiNear = (p: { pos: LngLat }, c: [number, number]) => {
  const [x, z] = proj.project(p.pos);
  return Math.hypot(x - c[0], z - c[1]) < 6;
};
const statuePoi = data.pois.find((p) => p.kind === 'park' && poiNear(p, anchors.statuePark!));
const triPoi = data.pois.find((p) => p.kind === 'park' && anchors.triangularCentre !== null && poiNear(p, anchors.triangularCentre));
const statueLay = statueParkLayout(zone, statuePoi ? hashString(statuePoi.id) : 0x6006);
const triLay = zone.triangularLayout ? triangularParkLayout(zone.triangularRing!, triPoi ? hashString(triPoi.id) : 0x6006) : null;

/** Vertex-average centroid of a ring, projected. */
function centroid(ring: LngLat[]): [number, number] {
  let x = 0, z = 0;
  for (const p of ring) { const [px, pz] = proj.project(p); x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

/** Min distance from (px,pz) to segment a→b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// Projected road segments (for frontage distances + junction grouping).
const roadSegs: [number, number, number, number][] = [];
const roadsXZ = data.roads.map((r) => ({ road: r, pts: r.line.map((p) => proj.project(p)) }));
for (const { pts } of roadsXZ) {
  for (let i = 1; i < pts.length; i++) roadSegs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
}

const inPark = (x: number, z: number) => inStatuePark(x, z, zone) || inTriangularPark(x, z, zone);

// ---------- Roads intersecting the parks or their 120 m band ----------
const roads: Record<string, unknown>[] = [];
for (const { road, pts } of roadsXZ) {
  let inLen = 0, bandLen = 0, totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    totalLen += segLen;
    const steps = Math.max(1, Math.round(segLen / 5));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (inPark(x, z)) inLen += segLen / steps;
      else if (inMahendraParksBand(x, z, zone)) bandLen += segLen / steps;
    }
  }
  if (inLen + bandLen <= 0) continue;
  roads.push({
    id: `MAH006-RD-${String(roads.length + 1).padStart(3, '0')}`,
    osmId: road.id,
    name: road.name ?? null,
    cls: road.cls,
    widthM: road.width,
    lanes: road.lanes,
    surface: road.surface ?? null,
    lengthInParkM: r1(inLen),
    lengthInBandM: r1(bandLen),
    lengthTotalM: r1(totalLen),
  });
}

// ---------- Buildings with centroid in the parks or the band ----------
const buildings: Record<string, unknown>[] = [];
for (const b of data.buildings) {
  const c = centroid(b.polygon[0]);
  if (!inMahendraParksBand(c[0], c[1], zone)) continue;
  let front = Infinity;
  for (const p of b.polygon[0]) {
    const [x, z] = proj.project(p);
    for (const [ax, az, bx, bz] of roadSegs) front = Math.min(front, segDist(x, z, ax, az, bx, bz));
  }
  buildings.push({
    id: `MAH006-BLD-${String(buildings.length + 1).padStart(3, '0')}`,
    osmId: b.id,
    kind: b.kind,
    archetype: b.archetype ?? null,
    floors: Math.max(1, Math.round(b.height / LEVEL_H)),
    heightM: r1(b.height),
    roof: b.roof,
    footprintM2: r1(ringArea(b.polygon[0].map((p) => proj.project(p)))),
    frontToRoadM: r1(front),
    inPark: inPark(c[0], c[1]),
    distanceToParkM: r1(mahParksDistance(c[0], c[1], zone)),
    ...at(c[0], c[1]),
  });
}

// ---------- Junctions: shared vertices (≥2 roads) in the parks or band ----------
const vertexUse = new Map<string, { x: number; z: number; roads: Set<string> }>();
for (const { road, pts } of roadsXZ) {
  for (const [x, z] of pts) {
    const key = `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
    const e = vertexUse.get(key) ?? { x, z, roads: new Set<string>() };
    e.roads.add(road.id);
    vertexUse.set(key, e);
  }
}
const junctions: Record<string, unknown>[] = [];
for (const e of vertexUse.values()) {
  if (e.roads.size < 2 || !inMahendraParksBand(e.x, e.z, zone)) continue;
  junctions.push({
    id: `MAH006-JN-${String(junctions.length + 1).padStart(3, '0')}`,
    degree: e.roads.size,
    inPark: inPark(e.x, e.z),
    ...at(e.x, e.z),
  });
}

// ---------- Trees + POIs in the parks or the band ----------
const trees: Record<string, unknown>[] = [];
for (const t of data.trees) {
  // CityData.trees is a bare LngLat[] (no per-tree id in the model).
  const [x, z] = proj.project(t);
  if (!inMahendraParksBand(x, z, zone)) continue;
  trees.push({ id: `MAH006-TR-${String(trees.length + 1).padStart(3, '0')}`, osmId: null, inPark: inPark(x, z), ...at(x, z) });
}
const pois: Record<string, unknown>[] = [];
for (const p of data.pois) {
  const [x, z] = proj.project(p.pos);
  if (!inMahendraParksBand(x, z, zone)) continue;
  pois.push({ id: `MAH006-POI-${String(pois.length + 1).padStart(3, '0')}`, osmId: p.id, name: p.name, kind: p.kind, inPark: inPark(x, z), ...at(x, z) });
}

// ---------- Park structures (the layouts) ----------
const structures: Record<string, unknown>[] = [];
const prk = (kind: string, extra: Record<string, unknown>, x: number, z: number) => ({
  id: `MAH006-PRK-${String(structures.length + 1).padStart(3, '0')}`,
  kind,
  ...extra,
  ...at(x, z),
});
if (statueLay) {
  structures.push(prk('statue-park-raised-slab', { widthM: r1(statueLay.slab.w), depthM: r1(statueLay.slab.d) }, statueLay.slab.x, statueLay.slab.z));
  for (const w of statueLay.wall) structures.push(prk('statue-park-wall-segment', { lengthM: r1(w.len) }, w.x, w.z));
  structures.push(prk('statue-park-gate', {}, statueLay.gate.x, statueLay.gate.z));
  structures.push(prk('statue-park-gate-steps', {}, statueLay.steps.x, statueLay.steps.z));
  structures.push(prk('statue-park-axial-path', { lengthM: r1(statueLay.path.w), widthM: r1(statueLay.path.d) }, statueLay.path.x, statueLay.path.z));
  structures.push(prk('statue-park-platform', { lengthM: r1(statueLay.platform.len), depthM: r1(statueLay.platform.dep) }, statueLay.platform.x, statueLay.platform.z));
  structures.push(prk('statue-park-pillar', {}, statueLay.pillar.x, statueLay.pillar.z));
  structures.push(prk('statue-park-bust', { note: 'Golden King Mahendra bust (imagery Feb 2026: reinstalled; empty/flag 2024–25).' }, statueLay.pillar.x, statueLay.pillar.z));
  for (const p of statueLay.palms) structures.push(prk('statue-park-palm', {}, p.x, p.z));
  for (const sh of statueLay.shrubs) structures.push(prk(sh.red ? 'statue-park-shrub-red-flowering' : 'statue-park-shrub', {}, sh.x, sh.z));
  structures.push(prk('statue-park-globe-lamp', {}, statueLay.globeLamp.x, statueLay.globeLamp.z));
  structures.push(prk('statue-park-floodlight', {}, statueLay.floodlight.x, statueLay.floodlight.z));
  structures.push(prk('statue-park-notice-board', { note: 'Plain board — lettering not modelled (only "सूचना पाटी" + "संरक्षण एवं संवर्द्धन" legible in imagery).' }, statueLay.noticeBoard.x, statueLay.noticeBoard.z));
}
if (triLay) {
  for (const f of triLay.fence) structures.push(prk('triangular-park-fence-segment', { lengthM: r1(f.len) }, f.x, f.z));
  structures.push(prk('triangular-park-avenue-path', { lengthM: r1(triLay.avenue.w), widthM: r1(triLay.avenue.d) }, triLay.avenue.x, triLay.avenue.z));
  for (const rp of triLay.radialPaths) structures.push(prk('triangular-park-radial-path', { lengthM: r1(rp.w), widthM: r1(rp.d) }, rp.x, rp.z));
  structures.push(prk('triangular-park-pentagonal-pavilion', {}, triLay.pavilion.x, triLay.pavilion.z));
  structures.push(prk('triangular-park-obelisk', {}, triLay.obelisk.x, triLay.obelisk.z));
  structures.push(prk('triangular-park-basin', { note: 'Modelled dry — water/function UNVERIFIED in imagery.' }, triLay.basin.x, triLay.basin.z));
  structures.push(prk('triangular-park-memorial-bust', { note: 'Painted bust on red pedestal; identity UNVERIFIED — plaque left blank.' }, triLay.memorial.x, triLay.memorial.z));
  structures.push(prk('triangular-park-carousel', {}, triLay.carousel.x, triLay.carousel.z));
  structures.push(prk('triangular-park-swings', {}, triLay.swings.x, triLay.swings.z));
  structures.push(prk('triangular-park-slide', {}, triLay.slide.x, triLay.slide.z));
  structures.push(prk('triangular-park-goalpost', {}, triLay.goalpost.x, triLay.goalpost.z));
  for (const b of triLay.benches) structures.push(prk('triangular-park-bench', {}, b.x, b.z));
}

// ---------- People/vehicle density evidence (app formulas) ----------
const built = buildRoads(data.roads, data.rails, proj);
const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'residential', 'service', 'unclassified']);
let walkLenInBand = 0, expectedWalkers = 0, drivableLenInBand = 0;
const expectedVehicles: Record<VehicleKind, number> = { moto: 0, car: 0, bus: 0, truck: 0, bicycle: 0, tempu: 0 };
for (const p of built.paths) {
  // Sampled length inside the band (5 m steps). traffic.ts itself
  // boosts by path midpoint; streamed OSM ways are segmented so
  // midpoints land in the band there, while the demo city's single
  // long arterials would report zero — the sampled length is the
  // honest density estimate for both.
  let lenIn = 0;
  for (let i = 1; i < p.pts.length; i++) {
    const [ax, az] = p.pts[i - 1], [bx, bz] = p.pts[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.round(segLen / 5));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      if (inMahendraParksBand(ax + (bx - ax) * t, az + (bz - az) * t, zone)) lenIn += segLen / steps;
    }
  }
  if (lenIn <= 0) continue;
  // traffic.ts: park-band paths get +0.24 load boost (cap 1.5)
  // and the ×1.8 pedestrian want with the everyday-clothing palette.
  const boost = Math.min(1.5, 1 + 0.24);
  if ((SIDEWALK.has(p.road.cls) || p.road.cls === 'path') && p.length > 10 && !p.heights.some((h) => Math.abs(h) > 0.8)) {
    walkLenInBand += lenIn;
    expectedWalkers += (lenIn / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * boost * boost * 1.8;
  }
  if (p.road.cls !== 'path') {
    drivableLenInBand += lenIn;
    let best = 0;
    for (const h of [7.6, 17.8]) best = Math.max(best, roadLoad(p.road.cls, h, boost).density);
    const total = (best * Math.max(1, p.road.lanes) * lenIn) / 1000;
    const mix = kindMix(p.road.cls);
    for (const k of VEHICLE_KINDS) expectedVehicles[k] += total * mix[k];
  }
}

// ---------- Camera waypoints (from the derived zones) ----------
const waypoints: Record<string, unknown>[] = [];
{
  if (statueLay && zone.statue) {
    const s = zone.statue;
    waypoints.push({ id: 'MAH006-CAM-01', kind: 'aerial', ...at((s.minX + s.maxX) / 2, (s.minZ + s.maxZ) / 2), heightM: 60, note: 'Statue park aerial: yellow wall + spear fence, axial path from the south gate to the raised platform and pillar.' });
    waypoints.push({ id: 'MAH006-CAM-02', kind: 'ground', ...at(statueLay.gate.x, statueLay.gate.z + 3), heightM: 1.7, note: 'On the frontage street outside the main gate, looking in up the steps along the axial path to the platform, pillar and golden bust.' });
    waypoints.push({ id: 'MAH006-CAM-03', kind: 'ground', ...at(statueLay.platform.x, statueLay.platform.z + statueLay.platform.dep / 2 + 2), heightM: 1.7, note: 'Before the platform: railings, side stairs, light-blue paint band, tapered pillar and bust.' });
  }
  if (triLay && zone.triangularCentre) {
    const [cx, cz] = zone.triangularCentre;
    waypoints.push({ id: 'MAH006-CAM-04', kind: 'aerial', ...at(cx, cz), heightM: 200, note: 'Triangular park aerial: fenced triangle, avenue, lawn compartments, pentagonal pavilion, basin + obelisk north-centre, play cluster east.' });
    waypoints.push({ id: 'MAH006-CAM-05', kind: 'ground', ...at(triLay.pavilion.x, triLay.pavilion.z + 5), heightM: 1.7, note: 'At the pentagonal pavilion looking north across the avenue to the basin and obelisk.' });
    waypoints.push({ id: 'MAH006-CAM-06', kind: 'ground', ...at(triLay.memorial.x + 4, triLay.memorial.z + 2), heightM: 1.7, note: 'Memorial bust on its red pedestal (identity UNVERIFIED — no label); play equipment beyond.' });
  }
}

console.log(JSON.stringify({
  area: 'MAH-006',
  name: 'Mahendranagar Park and Surrounding Urban Blocks',
  generatedBy: 'tools/mah006-inventory.ts',
  snapshot: snapshotReport,
  demo: {
    note: 'Inventories derived from the demo city through the app pipeline (the streamed world feeds the same shapes). Counts scale with the derived zones; the real parks are ~875 m² (statue park) and ~3 ha (triangular park) — see MAH-006-GEOGRAPHIC-REFERENCE.md for imagery counts.',
    anchors: {
      statuePark: { x: r2(anchors.statuePark[0]), z: r2(anchors.statuePark[1]), ...at(anchors.statuePark[0], anchors.statuePark[1]) },
      statueRingPresent: anchors.statueRing !== null,
      triangularCentre: anchors.triangularCentre ? { x: r2(anchors.triangularCentre[0]), z: r2(anchors.triangularCentre[1]), ...at(anchors.triangularCentre[0], anchors.triangularCentre[1]) } : null,
      manualPark: anchors.manualPark,
    },
    zone: {
      statue: zone.statue ? {
        minX: r1(zone.statue.minX), maxX: r1(zone.statue.maxX), minZ: r1(zone.statue.minZ), maxZ: r1(zone.statue.maxZ),
        widthM: r1(zone.statue.maxX - zone.statue.minX), depthM: r1(zone.statue.maxZ - zone.statue.minZ),
      } : null,
      statueFront: zone.statueFront,
      triangularRingAreaM2: zone.triangularRing ? r1(ringArea(zone.triangularRing)) : null,
      triangularLayout: zone.triangularLayout,
      bandM: 120,
    },
    counts: {
      roads: roads.length,
      buildings: buildings.length,
      buildingsInPark: buildings.filter((b) => b.inPark).length,
      junctions: junctions.length,
      trees: trees.length,
      treesInPark: trees.filter((t) => t.inPark).length,
      pois: pois.length,
      structures: structures.length,
      statueParkStructures: structures.filter((s) => String(s.kind).startsWith('statue-park')).length,
      triangularParkStructures: structures.filter((s) => String(s.kind).startsWith('triangular-park')).length,
    },
    roads,
    buildings,
    junctions,
    trees,
    pois,
    structures,
    peopleVehiclesEvidence: {
      walkableLengthInBandM: r1(walkLenInBand),
      expectedWalkers: r1(expectedWalkers),
      drivableLengthInBandM: r1(drivableLenInBand),
      expectedMovingVehicles: Object.fromEntries(Object.entries(expectedVehicles).map(([k, v]) => [k, r1(v)])),
      note: 'Expected counts from traffic.ts formulas (park-band boost +0.24 cap 1.5; pedestrian want ×1.8) at peak hours 7.6/17.8; global caps scale these down in large cities.',
    },
    waypoints,
  },
}, null, 2));
