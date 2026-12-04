// MAH-005 (District Administration Office and Government Offices,
// Mahendranagar) geographic inventory generator.
//
//   npx tsx tools/mah005-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30) verified the government cluster
// south of NH01: the District Administration Office (जिल्ला प्रशासन
// कार्यालय, pin 28.9694946, 80.1841215) in its own walled compound
// west of Hospital Link, the CDO Quarter immediately south, the
// District Traffic Office north near NH01, and the District Court /
// Survey / Ayurved / Inland Revenue offices east of Hospital Link —
// all separate institutions. "City Police" is a label over trees
// with no building at its pin: it is recorded as an anchor here and
// NO structure is inventoried for it. The bundled Bhimdatta snapshot
// (bbox north 28.9676, east 80.1821) does not reach the cluster and
// carries no government POIs, so the snapshot pass reports that
// non-coverage plainly: districtAdminAnchors over the snapshot
// returns all-null and no zone can be derived. The inventories below
// therefore come from the demo city — the same data model the
// streamed world feeds districtAdmin.ts — run through the exact app
// pipeline (LocalProjection → districtAdminAnchors →
// districtAdminZone → layouts). Everything is derived from the
// dataset; features the data cannot establish are reported as
// absent, never guessed. Real-world layout facts come from the
// 2026-11-30 imagery study and are recorded in
// MAH-005-GEOGRAPHIC-REFERENCE.md, not generated here. The southern
// group (Mahakali Provincial Hospital — AREA-004, Division Forest
// Office, Government Veterinary Hospital, Election Office) is
// neighbouring/future scope, not inventoried here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import { generateDemoCity } from '../src/data/demo';
import { hashString } from '../src/data/rand';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import {
  cdoQuarterLayout, districtAdminAnchors, districtAdminLayout, districtAdminYaw, districtAdminZone,
  inDistrictAdmin, inDistrictAdminCompound, trafficOfficeLayout,
} from '../src/scene/districtAdmin';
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
const snapAnchors = districtAdminAnchors(snap, snapProj);
const snapshotReport = {
  file,
  bbox: snap.bbox,
  governmentPois: snap.pois.filter((p) => p.kind === 'government').length,
  governmentBuildings: snap.buildings.filter((b) => ['government', 'public', 'civic', 'courthouse'].includes(b.kind)).length,
  anchors: snapAnchors,
  zone: districtAdminZone(snap, snapProj, snapAnchors),
  note: 'The bundled snapshot (north edge 28.9676, east edge 80.1821) does not reach the government cluster (District Admin pin 28.9694946, 80.1841215) and carries no government POIs; MAH-005 is live in the streamed world + demo city only; no cluster features can be inventoried from the snapshot.',
};

// ---------- Demo pass: the data model the streamed world feeds ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = districtAdminAnchors(data, proj);
if (!anchors.districtAdmin) throw new Error('no District Admin anchor in demo dataset');
const zone = districtAdminZone(data, proj, anchors);
if (!zone) throw new Error('no District Admin zone in demo dataset');
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const at = (x: number, z: number) => { const [lon, lat] = ll(x, z); return { lon: r6(lon), lat: r6(lat) }; };

// The app seeds the compound layout from the POI id hash
// (buildCity poiSpots → poiDetails); reproduce it exactly.
const daPoi = data.pois.find((p) => p.kind === 'government' && Math.hypot(...(() => { const [x, z] = proj.project(p.pos); return [x - anchors.districtAdmin![0], z - anchors.districtAdmin![1]]; })()) < 6);
const daSeed = daPoi ? hashString(daPoi.id) : 0xda11;
const lay = districtAdminLayout(zone, daSeed);
const cdoLay = anchors.cdoQuarter ? cdoQuarterLayout(anchors.cdoQuarter, districtAdminYaw(data, proj, anchors.cdoQuarter)) : null;
const trLay = anchors.trafficOffice ? trafficOfficeLayout(anchors.trafficOffice, districtAdminYaw(data, proj, anchors.trafficOffice)) : null;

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

// ---------- Roads intersecting the zone (5 m sampled length) ----------
const roads: Record<string, unknown>[] = [];
for (const { road, pts } of roadsXZ) {
  let inLen = 0, totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    totalLen += segLen;
    const steps = Math.max(1, Math.round(segLen / 5));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      if (inDistrictAdmin(ax + (bx - ax) * t, az + (bz - az) * t, zone)) inLen += segLen / steps;
    }
  }
  if (inLen <= 0) continue;
  roads.push({
    id: `MAH005-RD-${String(roads.length + 1).padStart(3, '0')}`,
    osmId: road.id,
    name: road.name ?? null,
    cls: road.cls,
    widthM: road.width,
    lanes: road.lanes,
    surface: road.surface ?? null,
    lengthInZoneM: r1(inLen),
    lengthTotalM: r1(totalLen),
  });
}

// ---------- Buildings with centroid in the zone ----------
const buildings: Record<string, unknown>[] = [];
for (const b of data.buildings) {
  const c = centroid(b.polygon[0]);
  if (!inDistrictAdmin(c[0], c[1], zone)) continue;
  let front = Infinity;
  for (const p of b.polygon[0]) {
    const [x, z] = proj.project(p);
    for (const [ax, az, bx, bz] of roadSegs) front = Math.min(front, segDist(x, z, ax, az, bx, bz));
  }
  buildings.push({
    id: `MAH005-BLD-${String(buildings.length + 1).padStart(3, '0')}`,
    osmId: b.id,
    kind: b.kind,
    archetype: b.archetype ?? null,
    floors: Math.max(1, Math.round(b.height / LEVEL_H)),
    heightM: r1(b.height),
    roof: b.roof,
    footprintM2: r1(ringArea(b.polygon[0].map((p) => proj.project(p)))),
    frontToRoadM: r1(front),
    inCompound: inDistrictAdminCompound(c[0], c[1], zone),
    ...at(c[0], c[1]),
  });
}

// ---------- Junctions: shared vertices (≥2 roads) inside the zone ----------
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
  if (e.roads.size < 2 || !inDistrictAdmin(e.x, e.z, zone)) continue;
  junctions.push({
    id: `MAH005-JN-${String(junctions.length + 1).padStart(3, '0')}`,
    degree: e.roads.size,
    ...at(e.x, e.z),
  });
}

// ---------- Trees + POIs in the zone ----------
const trees: Record<string, unknown>[] = [];
for (const t of data.trees) {
  // CityData.trees is a bare LngLat[] (no per-tree id in the model).
  const [x, z] = proj.project(t);
  if (!inDistrictAdmin(x, z, zone)) continue;
  trees.push({ id: `MAH005-TR-${String(trees.length + 1).padStart(3, '0')}`, osmId: null, ...at(x, z) });
}
const pois: Record<string, unknown>[] = [];
for (const p of data.pois) {
  const [x, z] = proj.project(p.pos);
  if (!inDistrictAdmin(x, z, zone)) continue;
  pois.push({ id: `MAH005-POI-${String(pois.length + 1).padStart(3, '0')}`, osmId: p.id, name: p.name, kind: p.kind, ...at(x, z) });
}

// ---------- Government structures (the layouts) ----------
const structures: Record<string, unknown>[] = [];
const gov = (kind: string, extra: Record<string, unknown>, x: number, z: number) => ({
  id: `MAH005-GOV-${String(structures.length + 1).padStart(3, '0')}`,
  kind,
  ...extra,
  ...at(x, z),
});
if (lay) {
  lay.wings.forEach((w, i) => structures.push(gov(`main-building-wing-${['north', 'south', 'east', 'west'][i]}`, { lengthM: r1(w.len), depthM: r1(w.dep) }, w.x, w.z)));
  structures.push(gov('atrium-roof', { lengthM: r1(lay.atrium.len), depthM: r1(lay.atrium.dep) }, lay.atrium.x, lay.atrium.z));
  structures.push(gov('east-portico', {}, lay.portico.x, lay.portico.z));
  for (const w of lay.wall) structures.push(gov('perimeter-wall-segment', { lengthM: r1(w.len) }, w.x, w.z));
  structures.push(gov('east-gate', {}, lay.gate.x, lay.gate.z));
  structures.push(gov('driveway', { widthM: r1(lay.driveway.w), depthM: r1(lay.driveway.d) }, lay.driveway.x, lay.driveway.z));
  for (const zb of lay.zebras) structures.push(gov('zebra-crossing', {}, zb.x, zb.z));
  structures.push(gov('sentry-hut', {}, lay.sentry.x, lay.sentry.z));
  structures.push(gov('blue-shed', {}, lay.shed.x, lay.shed.z));
  structures.push(gov('flagpole', {}, lay.flagpole.x, lay.flagpole.z));
  structures.push(gov('southern-lawn', { widthM: r1(lay.lawn.w), depthM: r1(lay.lawn.d) }, lay.lawn.x, lay.lawn.z));
  for (const b of lay.parkingBays) structures.push(gov('parking-bay', {}, b.x, b.z));
}
if (cdoLay) {
  structures.push(gov('cdo-quarter-main', { lengthM: r1(cdoLay.main.len), depthM: r1(cdoLay.main.dep) }, cdoLay.main.x, cdoLay.main.z));
  structures.push(gov('cdo-quarter-wing', { lengthM: r1(cdoLay.wing.len), depthM: r1(cdoLay.wing.dep) }, cdoLay.wing.x, cdoLay.wing.z));
  for (const w of cdoLay.wall) structures.push(gov('cdo-quarter-wall-segment', { lengthM: r1(w.len) }, w.x, w.z));
  structures.push(gov('cdo-quarter-gate', {}, cdoLay.gate.x, cdoLay.gate.z));
}
if (trLay) {
  trLay.blocks.forEach((b, i) => structures.push(gov(`traffic-office-block-${i + 1}`, { lengthM: r1(b.len), depthM: r1(b.dep) }, b.x, b.z)));
  structures.push(gov('traffic-office-yard', { widthM: r1(trLay.yard.w), depthM: r1(trLay.yard.d) }, trLay.yard.x, trLay.yard.z));
}
const vehicles: Record<string, unknown>[] = lay ? [
  ...lay.cars.map((v, i) => ({
    id: `MAH005-VEH-${String(i + 1).padStart(3, '0')}`,
    kind: 'car',
    colour: v.color,
    ...at(v.x, v.z),
  })),
  ...lay.motos.map((v, i) => ({
    id: `MAH005-VEH-${String(lay.cars.length + i + 1).padStart(3, '0')}`,
    kind: 'motorcycle',
    ...at(v.x, v.z),
  })),
] : [];

// ---------- People/vehicle density evidence (app formulas) ----------
const built = buildRoads(data.roads, data.rails, proj);
const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'residential', 'service', 'unclassified']);
let walkLenInZone = 0, expectedWalkers = 0, drivableLenInZone = 0;
const expectedVehicles: Record<VehicleKind, number> = { moto: 0, car: 0, bus: 0, truck: 0, bicycle: 0, tempu: 0 };
for (const p of built.paths) {
  // Sampled length inside the zone (5 m steps). traffic.ts itself
  // boosts by path midpoint; streamed OSM ways are segmented so
  // midpoints land in the zone there, while the demo city's single
  // long arterials would report zero — the sampled length is the
  // honest density estimate for both.
  let lenIn = 0;
  for (let i = 1; i < p.pts.length; i++) {
    const [ax, az] = p.pts[i - 1], [bx, bz] = p.pts[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.round(segLen / 5));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      if (inDistrictAdmin(ax + (bx - ax) * t, az + (bz - az) * t, zone)) lenIn += segLen / steps;
    }
  }
  if (lenIn <= 0) continue;
  // traffic.ts: cluster paths get +0.24 load boost (cap 1.5) and
  // the ×1.8 pedestrian want with the everyday-clothing palette.
  const boost = Math.min(1.5, 1 + 0.24);
  if ((SIDEWALK.has(p.road.cls) || p.road.cls === 'path') && p.length > 10 && !p.heights.some((h) => Math.abs(h) > 0.8)) {
    walkLenInZone += lenIn;
    expectedWalkers += (lenIn / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * boost * boost * 1.8;
  }
  if (p.road.cls !== 'path') {
    drivableLenInZone += lenIn;
    let best = 0;
    for (const h of [7.6, 17.8]) best = Math.max(best, roadLoad(p.road.cls, h, boost).density);
    const total = (best * Math.max(1, p.road.lanes) * lenIn) / 1000;
    const mix = kindMix(p.road.cls);
    for (const k of VEHICLE_KINDS) expectedVehicles[k] += total * mix[k];
  }
}

// ---------- Camera waypoints (from the derived zone) ----------
const waypoints: Record<string, unknown>[] = [];
{
  const midX = (zone.minX + zone.maxX) / 2, midZ = (zone.minZ + zone.maxZ) / 2;
  waypoints.push({ id: 'MAH005-CAM-01', kind: 'aerial', ...at(midX, midZ), heightM: 220, note: 'Government cluster centre, looking down (District Admin compound west of Hospital Link, CDO Quarter south, Traffic Office north, Court/Revenue row east).' });
  if (lay) {
    waypoints.push({ id: 'MAH005-CAM-02', kind: 'aerial', ...at(zone.compound!.maxX - 10, zone.compound!.minZ + 10), heightM: 90, note: 'NE corner oblique (Hospital Link / NH01 side) looking SW across the District Admin compound: trapezoidal forecourt, wings around the pale-blue atrium roof.' });
    waypoints.push({ id: 'MAH005-CAM-03', kind: 'ground', ...at(lay.gate.x + 8, lay.gate.z), heightM: 1.7, note: 'On Hospital Link outside the east gate, looking in past the sentry hut to the portico and flagpole (zebra crossings flank the driveway).' });
    waypoints.push({ id: 'MAH005-CAM-04', kind: 'ground', ...at(lay.portico.x + 6, lay.portico.z), heightM: 1.7, note: 'Forecourt before the east portico: white 3-storey wings, window grills, marked parking bays.' });
  }
  if (anchors.cdoQuarter) {
    waypoints.push({ id: 'MAH005-CAM-05', kind: 'ground', ...at(anchors.cdoQuarter[0], anchors.cdoQuarter[1]), heightM: 1.7, note: 'CDO Quarter: own walled compound, L-shaped dark-roof house, own east gate.' });
  }
  if (anchors.trafficOffice) {
    waypoints.push({ id: 'MAH005-CAM-06', kind: 'aerial', ...at(anchors.trafficOffice[0], anchors.trafficOffice[1]), heightM: 120, note: 'District Traffic Office: two long low red/orange pitched-roof buildings in an open yard south of NH01.' });
  }
}

console.log(JSON.stringify({
  area: 'MAH-005',
  name: 'District Administration Office and Government Offices',
  generatedBy: 'tools/mah005-inventory.ts',
  snapshot: snapshotReport,
  demo: {
    note: 'Inventories derived from the demo city through the app pipeline (the streamed world feeds the same shapes). Counts scale with the derived zone; the real cluster is larger — see MAH-005-GEOGRAPHIC-REFERENCE.md for imagery counts.',
    anchors: {
      districtAdmin: { x: r2(anchors.districtAdmin[0]), z: r2(anchors.districtAdmin[1]), ...at(anchors.districtAdmin[0], anchors.districtAdmin[1]) },
      cdoQuarter: anchors.cdoQuarter ? { x: r2(anchors.cdoQuarter[0]), z: r2(anchors.cdoQuarter[1]), ...at(anchors.cdoQuarter[0], anchors.cdoQuarter[1]) } : null,
      trafficOffice: anchors.trafficOffice ? { x: r2(anchors.trafficOffice[0]), z: r2(anchors.trafficOffice[1]), ...at(anchors.trafficOffice[0], anchors.trafficOffice[1]) } : null,
      court: anchors.court ? { x: r2(anchors.court[0]), z: r2(anchors.court[1]), ...at(anchors.court[0], anchors.court[1]) } : null,
      inlandRevenue: anchors.inlandRevenue ? { x: r2(anchors.inlandRevenue[0]), z: r2(anchors.inlandRevenue[1]), ...at(anchors.inlandRevenue[0], anchors.inlandRevenue[1]) } : null,
      survey: anchors.survey ? { x: r2(anchors.survey[0]), z: r2(anchors.survey[1]), ...at(anchors.survey[0], anchors.survey[1]) } : null,
      ayurved: anchors.ayurved ? { x: r2(anchors.ayurved[0]), z: r2(anchors.ayurved[1]), ...at(anchors.ayurved[0], anchors.ayurved[1]) } : null,
      cityPolice: anchors.cityPolice ? { x: r2(anchors.cityPolice[0]), z: r2(anchors.cityPolice[1]), ...at(anchors.cityPolice[0], anchors.cityPolice[1]), note: 'Label only — no distinct building at the pin (imagery 2026-11-30); no structure inventoried or modelled.' } : null,
    },
    zone: {
      minX: r1(zone.minX), maxX: r1(zone.maxX), minZ: r1(zone.minZ), maxZ: r1(zone.maxZ),
      widthM: r1(zone.maxX - zone.minX), depthM: r1(zone.maxZ - zone.minZ),
      compound: zone.compound ? {
        minX: r1(zone.compound.minX), maxX: r1(zone.compound.maxX), minZ: r1(zone.compound.minZ), maxZ: r1(zone.compound.maxZ),
        widthM: r1(zone.compound.maxX - zone.compound.minX), depthM: r1(zone.compound.maxZ - zone.compound.minZ),
      } : null,
    },
    counts: {
      roads: roads.length,
      buildings: buildings.length,
      buildingsInCompound: buildings.filter((b) => b.inCompound).length,
      junctions: junctions.length,
      trees: trees.length,
      pois: pois.length,
      structures: structures.length,
      parkedVehicles: vehicles.length,
      parkedCars: lay?.cars.length ?? 0,
      parkedMotorcycles: lay?.motos.length ?? 0,
    },
    roads,
    buildings,
    junctions,
    trees,
    pois,
    structures,
    vehicles,
    peopleVehiclesEvidence: {
      walkableLengthInZoneM: r1(walkLenInZone),
      expectedWalkers: r1(expectedWalkers),
      drivableLengthInZoneM: r1(drivableLenInZone),
      expectedMovingVehicles: Object.fromEntries(Object.entries(expectedVehicles).map(([k, v]) => [k, r1(v)])),
      note: 'Expected counts from traffic.ts formulas (cluster boost +0.24 cap 1.5; pedestrian want ×1.8) at peak hours 7.6/17.8; global caps scale these down in large cities.',
    },
    waypoints,
  },
}, null, 2));
