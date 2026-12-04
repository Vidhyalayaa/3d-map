// MAH-008 (Eye Hospital and Surrounding Urban Blocks)
// geographic inventory generator.
//
//   npx tsx tools/mah008-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30, MAH-008-verification-notes.md)
// identified the real hospital: "Mahendranagar Eye Hospital"
// (Google pin 28.9631052, 80.1835771) on the E–W road east of
// the Shalghadi Rd junction. Building B (front) is VERIFIED
// (1-storey, ~44–48 × 12–14 m, bright blue corrugated roof,
// road-side veranda); Building A (main rear block) exists but
// its footprint is UNVERIFIED from satellite (canopy-obscured)
// and is modelled as a parametric massing block only. The
// Mahakali Provincial Hospital (~152 m NE) is AREA-004 — a
// separate place, classified here record-only and never built
// by MAH-008. The road name "आँखा अस्पताल मार्ग" is UNVERIFIED
// in Google sources (geometry verified; name recorded only).
//
// The bundled Bhimdatta snapshot carries the fronting road
// (8 segments, east end at 80.184177/28.963144 — right at the
// hospital) but NO hospital POI (the hospital is east of the
// snapshot bbox 80.1821), so the snapshot pass reports the
// zone as null — honest non-coverage; the zone activates in
// the streamed world (OSM amenity=hospital) and the demo
// city. Everything is derived from the dataset; features the
// data cannot establish are reported as absent, never
// guessed. Real-world layout facts come from the 2026-11-30
// imagery study and are recorded in
// MAH-008-GEOGRAPHIC-REFERENCE.md, not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { generateDemoCity } from '../src/data/demo';
import { hashString } from '../src/data/rand';
import type { CityData } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { bazaarCentre } from '../src/scene/bazaar';
import { inMarketLanes, marketLanesZone } from '../src/scene/marketLanes';
import {
  eyeHospitalAnchors, eyeHospitalLayout, eyeHospitalZone,
  inEyeHospital, inEyeHospitalCompound,
  type EyeHospitalZone,
} from '../src/scene/eyeHospital';
import { hospitalCentre, inHospital } from '../src/scene/hospital';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Vertex-average centroid of a projected ring. */
function centroidXZ(ring: [number, number][]): [number, number] {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

function zoneReport(zone: EyeHospitalZone | null, proj: LocalProjection) {
  if (!zone) return null;
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  return {
    anchor: ll(zone.anchor),
    discRadiusM: zone.radius,
    roadPoint: ll(zone.roadPoint),
    roadName: zone.roadName ?? null,
    roadDir: [r6(zone.roadDir[0]), r6(zone.roadDir[1])],
    compoundDir: [r6(zone.compoundDir[0]), r6(zone.compoundDir[1])],
    roadHalfM: r1(zone.roadHalf),
    compound: {
      min: ll([zone.compound.minX, zone.compound.minZ]),
      max: ll([zone.compound.maxX, zone.compound.maxZ]),
      widthM: r1(zone.compound.maxX - zone.compound.minX),
      depthM: r1(zone.compound.maxZ - zone.compound.minZ),
    },
  };
}

function countsWithin(data: CityData, proj: LocalProjection, centre: [number, number], radius: number) {
  let buildings = 0, trees = 0, pois = 0, areas = 0;
  const roadIds = new Set<string>();
  for (const b of data.buildings) {
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (Math.hypot(c[0] - centre[0], c[1] - centre[1]) <= radius) buildings++;
  }
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    if (Math.hypot(x - centre[0], z - centre[1]) <= radius) trees++;
  }
  for (const p of data.pois) {
    const [x, z] = proj.project(p.pos);
    if (Math.hypot(x - centre[0], z - centre[1]) <= radius) pois++;
  }
  for (const a of data.areas) {
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (Math.hypot(c[0] - centre[0], c[1] - centre[1]) <= radius) areas++;
  }
  for (const r of data.roads) {
    const pts = r.line.map((p) => proj.project(p));
    let hit = false;
    for (let i = 1; i < pts.length && !hit; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.min(1, Math.max(0, ((centre[0] - ax) * dx + (centre[1] - az) * dz) / l2));
      if (Math.hypot(centre[0] - (ax + dx * t), centre[1] - (az + dz * t)) <= radius) hit = true;
    }
    if (hit) roadIds.add(r.id);
  }
  return { buildings, roads: roadIds.size, trees, pois, areas };
}

// ---------- Snapshot pass: fronting road present, no hospital POI ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = eyeHospitalAnchors(snap, snapProj);
const snapZone = eyeHospitalZone(snap, snapProj, snapAnchors);
const snapBazaar = bazaarCentre(snap, snapProj);
const snapLanes = marketLanesZone(snap, snapProj, snapBazaar);
const snapHospital = hospitalCentre(snap, snapProj);
const snapHospitalPois = snap.pois.filter((p) => p.kind === 'hospital');

// The fronting road in the snapshot (name UNVERIFIED in Google
// sources — recorded as data evidence only).
const frontingRoads = snap.roads.filter((r) => r.name === 'आँखा अस्पताल मार्ग');
const frontingPts = frontingRoads.flatMap((r) => r.line);
const frontingEastEnd = frontingPts.length
  ? frontingPts.reduce((a, b) => (b[0] > a[0] ? b : a))
  : null;
const frontingEastXZ = frontingEastEnd ? snapProj.project(frontingEastEnd) : null;

// Boundary ownership vs MAH-002: how much of the fronting road
// lies inside the MAH-002 lanes rectangle (the road crosses
// the grid's SE corner at Shalghadi Rd).
let frontingInLanes = 0, frontingTotal = 0;
if (snapLanes) {
  for (const r of frontingRoads) {
    for (const p of r.line) {
      frontingTotal++;
      const [x, z] = snapProj.project(p);
      if (inMarketLanes(x, z, snapLanes, snapBazaar)) frontingInLanes++;
    }
  }
}

const snapshotReport = {
  file,
  bbox: snap.bbox,
  hospitalPoisInSnapshot: snapHospitalPois.map((p) => ({ id: p.id, name: p.name, pos: p.pos })),
  anchors: {
    eyeHospital: snapAnchors.eyeHospital ? (() => { const [lon, lat] = snapProj.unproject(snapAnchors.eyeHospital[0], snapAnchors.eyeHospital[1]); return { lon: r6(lon), lat: r6(lat) }; })() : null,
    provincial: snapAnchors.provincial ? (() => { const [lon, lat] = snapProj.unproject(snapAnchors.provincial[0], snapAnchors.provincial[1]); return { lon: r6(lon), lat: r6(lat) }; })() : null,
  },
  zone: zoneReport(snapZone, snapProj),
  frontingRoad: {
    name: 'आँखा अस्पताल मार्ग (snapshot name; UNVERIFIED in Google sources)',
    segments: frontingRoads.length,
    widthM: frontingRoads[0]?.width ?? null,
    eastEnd: frontingEastEnd ? { lon: r6(frontingEastEnd[0]), lat: r6(frontingEastEnd[1]) } : null,
    verticesInMah002Lanes: snapLanes ? `${frontingInLanes}/${frontingTotal}` : null,
  },
  countsWithin150mOfRoadEastEnd: frontingEastXZ ? countsWithin(snap, snapProj, frontingEastXZ, 150) : null,
  area004CentreInSnapshot: snapHospital ? (() => { const [lon, lat] = snapProj.unproject(snapHospital[0], snapHospital[1]); return { lon: r6(lon), lat: r6(lat) }; })() : null,
  note: 'The snapshot carries the fronting road (east end at the hospital site per the imagery study) but NO hospital POI — the Eye Hospital (pin 80.1835771) is east of the snapshot bbox (80.1821) — so the MAH-008 zone is null here and the compound builds only in the streamed world (OSM amenity=hospital) and the demo. AREA-004 (Provincial hospital) is likewise outside the snapshot. The road name is recorded as data evidence; Google sources do not confirm it (UNVERIFIED).',
};

// ---------- Demo pass ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = eyeHospitalAnchors(data, proj);
if (!anchors.eyeHospital) throw new Error('no Eye Hospital anchor in demo dataset');
const zone = eyeHospitalZone(data, proj, anchors);
if (!zone) throw new Error('no MAH-008 zone in demo dataset');
const demoPoi = data.pois.find((p) => p.kind === 'hospital' && (() => {
  const [x, z] = proj.project(p.pos);
  return Math.hypot(x - anchors.eyeHospital![0], z - anchors.eyeHospital![1]) < 6;
})());
const lay = eyeHospitalLayout(zone, demoPoi ? hashString(demoPoi.id) : 0x8008);
const at = (x: number, z: number) => { const [lon, lat] = proj.unproject(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures = [
  { id: 'MAH008-BLD-01', type: 'Building B front block (VERIFIED dims: blue roof, road-side veranda)', at: at(lay.frontBlock.x, lay.frontBlock.z), lenM: lay.frontBlock.len, depM: lay.frontBlock.dep },
  { id: 'MAH008-BLD-02', type: 'Building A main block (MASSING ONLY — footprint UNVERIFIED, ground-photo proportions)', at: at(lay.mainBlock.x, lay.mainBlock.z), lenM: lay.mainBlock.len, depM: lay.mainBlock.dep },
  { id: 'MAH008-GTH-01', type: 'gatehouse (blue metal roof, roller shutter)', at: at(lay.gatehouse.x, lay.gatehouse.z), lenM: lay.gatehouse.len, depM: lay.gatehouse.dep },
  { id: 'MAH008-SGN-01', type: 'footpath signboard (plain board — lettering not modelled)', at: at(lay.signboard.x, lay.signboard.z) },
  { id: 'MAH008-SHD-01', type: '"WARD" shed east of Building B (identity MEDIUM — no function invented)', at: at(lay.wardShed.x, lay.wardShed.z), lenM: lay.wardShed.len, depM: lay.wardShed.dep },
  ...lay.shelters.map((s, i) => ({ id: `MAH008-SHL-${String(i + 1).padStart(2, '0')}`, type: 'open shelter (position estimated)', at: at(s.x, s.z), lenM: s.len, depM: s.dep })),
  { id: 'MAH008-SHD-02', type: 'grey-roofed shed SW of Building B', at: at(lay.greyShed.x, lay.greyShed.z), lenM: lay.greyShed.len, depM: lay.greyShed.dep },
  ...lay.wall.map((w, i) => ({ id: `MAH008-WAL-${String(i + 1).padStart(2, '0')}`, type: 'roadside wall segment west of Building B (S/W/E wall lines UNVERIFIED)', at: at(w.x, w.z), lenM: r1(w.len) })),
  { id: 'MAH008-FCT-01', type: 'dirt forecourt west (motorcycle parking ground)', at: at(lay.forecourt.x, lay.forecourt.z), wM: lay.forecourt.w, dM: lay.forecourt.d },
];

// Boundary ownership in the demo: structures inside the
// compound rect; disc buildings also inside the AREA-004 band.
let inCompound = 0;
for (const s of [lay.frontBlock, lay.mainBlock, lay.gatehouse, lay.wardShed, lay.greyShed, ...lay.shelters]) {
  if (inEyeHospitalCompound(s.x, s.z, zone)) inCompound++;
}
const demoHospital = hospitalCentre(data, proj);
let discBuildings = 0, alsoInArea004 = 0;
for (const b of data.buildings) {
  const ring = b.polygon[0]?.map((p) => proj.project(p));
  if (!ring?.length) continue;
  const c = centroidXZ(ring);
  if (!inEyeHospital(c[0], c[1], zone)) continue;
  discBuildings++;
  if (demoHospital && inHospital(c[0], c[1], demoHospital)) alsoInArea004++;
}

const waypoints = [
  { id: 'MAH008-CAM-01', view: 'Compound overview from the fronting road (NW)', at: at(zone.roadPoint[0] - 60, zone.roadPoint[1] - 40) },
  { id: 'MAH008-CAM-02', view: 'Building B veranda from the footpath', at: at(lay.frontBlock.x, lay.frontBlock.z - 25) },
  { id: 'MAH008-CAM-03', view: 'Entrance, gatehouse and signboard from the road', at: at(zone.roadPoint[0] - 10, zone.roadPoint[1] - 12) },
  { id: 'MAH008-CAM-04', view: 'Dirt forecourt and motorcycle rows looking east', at: at(lay.forecourt.x - 20, lay.forecourt.z) },
  { id: 'MAH008-CAM-05', view: 'Building A massing block from the shelters', at: at(lay.shelters[0].x, lay.shelters[0].z) },
  { id: 'MAH008-CAM-06', view: 'Surrounding blocks from the compound SE corner', at: at(zone.compound.maxX - 10, zone.compound.maxZ - 10) },
];

const demoReport = {
  zone: zoneReport(zone, proj),
  anchors: {
    eyeHospital: at(anchors.eyeHospital[0], anchors.eyeHospital[1]),
    provincial: anchors.provincial ? at(anchors.provincial[0], anchors.provincial[1]) : null,
    separationM: anchors.provincial ? r1(Math.hypot(anchors.provincial[0] - anchors.eyeHospital[0], anchors.provincial[1] - anchors.eyeHospital[1])) : null,
  },
  countsWithin150mOfAnchor: countsWithin(data, proj, zone.anchor, 150),
  structures,
  parkedMotorcycles: lay.motos.length,
  idlerSpots: lay.idlerSpots.length,
  boundaryOwnership: {
    structuresInCompoundRect: inCompound,
    buildingsInEyeDisc: discBuildings,
    alsoInArea004Band: alsoInArea004,
    note: 'MAH-008 yields to every earlier zone (MAH-001 disc, MAH-002 lanes, AREA-004 hospital band, MAH-003/004/005/006/007 masks): overlapping buildings/trees/kerbs keep their earlier-area treatment. AREA-004 owns the Provincial compound; MAH-002 owns the grid interior west of Shalghadi Rd.',
  },
  waypoints,
  note: 'Demo structures are parametric on the derived zone (Building B at the verified imagery dimensions; Building A a massing block — footprint UNVERIFIED). Demo buildings are the demo grid, not real Mahendranagar buildings.',
};

console.log(JSON.stringify({ snapshot: snapshotReport, demo: demoReport }, null, 2));
