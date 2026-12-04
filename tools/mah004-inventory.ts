// MAH-004 (Municipal Town Hall and Institutional Surroundings,
// Bhimdatta Municipality) geographic inventory generator.
//
//   npx tsx tools/mah004-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30) found THREE distinct municipal
// buildings: the executive office compound (28.9647744, 80.1825477),
// the "City Hall" auditorium (28.9697565, 80.1830356) and the
// Multipurpose Building (28.9664622, 80.1854133). The bundled
// Bhimdatta snapshot (bbox east 80.1821, north 28.9676) carries NO
// municipal POIs and no government-kind buildings, so the snapshot
// pass can only report that non-coverage plainly: municipalAnchors
// over the snapshot returns all-null and no zone can be derived. The
// inventories below therefore come from the demo city — the same data
// model the streamed world feeds municipal.ts — run through the exact
// app pipeline (LocalProjection → municipalAnchors → municipalZone →
// layouts). Everything is derived from the dataset; features the
// data cannot establish are reported as absent, never guessed.
// Real-world counts and layout facts come from the 2026-11-30 imagery
// study and are recorded in MAH-004-GEOGRAPHIC-REFERENCE.md, not
// generated here. The District Administration Office east of City
// Hall is MAH-005 territory — recorded as a neighbour there, not
// inventoried here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import { generateDemoCity } from '../src/data/demo';
import { hashString } from '../src/data/rand';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import {
  cityHallLayout, executiveLayout, inMunicipal, inMunicipalRect,
  municipalAnchors, municipalYaw, municipalZone, multipurposeLayout,
} from '../src/scene/municipal';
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
const snapAnchors = municipalAnchors(snap, snapProj);
const snapshotReport = {
  file,
  bbox: snap.bbox,
  municipalPois: snap.pois.filter((p) => p.kind === 'townhall' || p.kind === 'town_hall').length,
  governmentBuildings: snap.buildings.filter((b) => ['government', 'public', 'civic', 'townhall'].includes(b.kind)).length,
  anchors: snapAnchors,
  zone: municipalZone(snap, snapProj, snapAnchors),
  note: 'The bundled snapshot (east edge 80.1821) has no municipal POIs and no government-kind buildings; the executive compound sits at/beyond its east edge and City Hall + Multipurpose are outside it. MAH-004 is live in the streamed world + demo city only; no municipal features can be inventoried from the snapshot.',
};

// ---------- Demo pass: the data model the streamed world feeds ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = municipalAnchors(data, proj);
if (!anchors.executive) throw new Error('no executive anchor in demo dataset');
const zone = municipalZone(data, proj, anchors);
if (!zone) throw new Error('no municipal zone in demo dataset');
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const at = (x: number, z: number) => { const [lon, lat] = ll(x, z); return { lon: r6(lon), lat: r6(lat) }; };

// The app seeds the executive layout from the POI id hash
// (buildCity poiSpots → poiDetails); reproduce it exactly.
const execPoi = data.pois.find((p) => p.kind === 'townhall' && Math.hypot(...(() => { const [x, z] = proj.project(p.pos); return [x - anchors.executive![0], z - anchors.executive![1]]; })()) < 6);
const execSeed = execPoi ? hashString(execPoi.id) : 0x4d75a;
const lay = executiveLayout(zone, execSeed);
const chLay = anchors.cityHall ? cityHallLayout(anchors.cityHall, municipalYaw(data, proj, anchors.cityHall)) : null;
const mpLay = anchors.multipurpose ? multipurposeLayout(anchors.multipurpose, municipalYaw(data, proj, anchors.multipurpose)) : null;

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
      if (inMunicipal(ax + (bx - ax) * t, az + (bz - az) * t, zone)) inLen += segLen / steps;
    }
  }
  if (inLen <= 0) continue;
  roads.push({
    id: `MAH004-RD-${String(roads.length + 1).padStart(3, '0')}`,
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
  if (!inMunicipal(c[0], c[1], zone)) continue;
  let front = Infinity;
  for (const p of b.polygon[0]) {
    const [x, z] = proj.project(p);
    for (const [ax, az, bx, bz] of roadSegs) front = Math.min(front, segDist(x, z, ax, az, bx, bz));
  }
  buildings.push({
    id: `MAH004-BLD-${String(buildings.length + 1).padStart(3, '0')}`,
    osmId: b.id,
    kind: b.kind,
    archetype: b.archetype ?? null,
    floors: Math.max(1, Math.round(b.height / LEVEL_H)),
    heightM: r1(b.height),
    roof: b.roof,
    footprintM2: r1(ringArea(b.polygon[0].map((p) => proj.project(p)))),
    frontToRoadM: r1(front),
    inCompoundRect: inMunicipalRect(c[0], c[1], zone),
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
  if (e.roads.size < 2 || !inMunicipal(e.x, e.z, zone)) continue;
  junctions.push({
    id: `MAH004-JN-${String(junctions.length + 1).padStart(3, '0')}`,
    degree: e.roads.size,
    ...at(e.x, e.z),
  });
}

// ---------- Trees + POIs in the zone ----------
const trees: Record<string, unknown>[] = [];
for (const t of data.trees) {
  // CityData.trees is a bare LngLat[] (no per-tree id in the model).
  const [x, z] = proj.project(t);
  if (!inMunicipal(x, z, zone)) continue;
  trees.push({ id: `MAH004-TR-${String(trees.length + 1).padStart(3, '0')}`, osmId: null, ...at(x, z) });
}
const pois: Record<string, unknown>[] = [];
for (const p of data.pois) {
  const [x, z] = proj.project(p.pos);
  if (!inMunicipal(x, z, zone)) continue;
  pois.push({ id: `MAH004-POI-${String(pois.length + 1).padStart(3, '0')}`, osmId: p.id, name: p.name, kind: p.kind, ...at(x, z) });
}

// ---------- Institutional structures (the layouts) ----------
const ins = (kind: string, extra: Record<string, unknown>, x: number, z: number) => ({
  id: `MAH004-INS-${String(structures.length + 1).padStart(3, '0')}`,
  kind,
  ...extra,
  ...at(x, z),
});
const structures: Record<string, unknown>[] = [];
for (const w of lay.wall) structures.push(ins('perimeter-wall-segment', { lengthM: r1(w.len) }, w.x, w.z));
for (const h of lay.hedge) structures.push(ins('hedge-segment', { lengthM: r1(h.len) }, h.x, h.z));
structures.push(ins('arched-gateway', {}, lay.gateway.x, lay.gateway.z));
structures.push(ins('guard-hut', {}, lay.guardHut.x, lay.guardHut.z));
structures.push(ins('west-block', { lengthM: r1(lay.westBlock.len), depthM: r1(lay.westBlock.dep) }, lay.westBlock.x, lay.westBlock.z));
structures.push(ins('south-wing', { lengthM: r1(lay.southWing.len), depthM: r1(lay.southWing.dep) }, lay.southWing.x, lay.southWing.z));
structures.push(ins('south-return', { lengthM: r1(lay.southReturn.len), depthM: r1(lay.southReturn.dep) }, lay.southReturn.x, lay.southReturn.z));
for (const s of lay.sheds) structures.push(ins('blue-shed', {}, s.x, s.z));
structures.push(ins('circular-feature', { radiusM: r1(lay.circle.r) }, lay.circle.x, lay.circle.z));
structures.push(ins('flagpole', {}, lay.flagpole.x, lay.flagpole.z));
if (chLay) {
  structures.push(ins('city-hall-hall', { lengthM: r1(chLay.hall.len), widthM: r1(chLay.hall.wid) }, chLay.hall.x, chLay.hall.z));
  structures.push(ins('city-hall-foyer', { lengthM: r1(chLay.foyer.len), widthM: r1(chLay.foyer.wid) }, chLay.foyer.x, chLay.foyer.z));
  for (const w of chLay.wall) structures.push(ins('city-hall-frontage-wall', { lengthM: r1(w.len) }, w.x, w.z));
  structures.push(ins('city-hall-dirt-access', { widthM: r1(chLay.access.w), depthM: r1(chLay.access.d) }, chLay.access.x, chLay.access.z));
}
if (mpLay) {
  structures.push(ins('multipurpose-hall', { lengthM: r1(mpLay.hall.len), depthM: r1(mpLay.hall.dep) }, mpLay.hall.x, mpLay.hall.z));
}
const vehicles: Record<string, unknown>[] = [
  ...lay.cars.map((v, i) => ({
    id: `MAH004-VEH-${String(i + 1).padStart(3, '0')}`,
    kind: 'car',
    colour: v.color,
    ...at(v.x, v.z),
  })),
  ...lay.motos.map((v, i) => ({
    id: `MAH004-VEH-${String(lay.cars.length + i + 1).padStart(3, '0')}`,
    kind: 'motorcycle',
    ...at(v.x, v.z),
  })),
];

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
      if (inMunicipal(ax + (bx - ax) * t, az + (bz - az) * t, zone)) lenIn += segLen / steps;
    }
  }
  if (lenIn <= 0) continue;
  // traffic.ts: municipal paths get +0.24 load boost (cap 1.5) and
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
  waypoints.push({ id: 'MAH004-CAM-01', kind: 'aerial', ...at(midX, midZ), heightM: 200, note: 'Executive compound centre, looking down (wall + hedge north, west block, south L/U block, dirt forecourt).' });
  waypoints.push({ id: 'MAH004-CAM-02', kind: 'aerial', ...at(zone.minX + 25, zone.minZ + 25), heightM: 80, note: 'NW corner oblique (Airport Rd / Street-1) looking SE across the compound.' });
  waypoints.push({ id: 'MAH004-CAM-03', kind: 'ground', ...at(lay.gateway.x, lay.gateway.z - 6), heightM: 1.7, note: 'Outside the arched gateway on Airport Rd, looking in past the guard hut.' });
  waypoints.push({ id: 'MAH004-CAM-04', kind: 'ground', ...at(lay.flagpole.x, lay.flagpole.z - 10), heightM: 1.7, note: 'Forecourt before the south block, flagpole and partly-unfinished north face.' });
  if (anchors.cityHall) {
    waypoints.push({ id: 'MAH004-CAM-05', kind: 'aerial', ...at(anchors.cityHall[0], anchors.cityHall[1]), heightM: 150, note: 'City Hall satellite: barrel-roof hall + glazed foyer on the open grass plot.' });
  }
  if (anchors.multipurpose) {
    waypoints.push({ id: 'MAH004-CAM-06', kind: 'ground', ...at(anchors.multipurpose[0], anchors.multipurpose[1]), heightM: 1.7, note: 'Multipurpose Building on Hospital Link: verandah, paved forecourt, metal gate.' });
  }
}

console.log(JSON.stringify({
  area: 'MAH-004',
  name: 'Municipal Town Hall and Institutional Surroundings',
  generatedBy: 'tools/mah004-inventory.ts',
  snapshot: snapshotReport,
  demo: {
    note: 'Inventories derived from the demo city through the app pipeline (the streamed world feeds the same shapes). Counts scale with the derived zone; the real compound is larger — see MAH-004-GEOGRAPHIC-REFERENCE.md for imagery counts.',
    anchors: {
      executive: { x: r2(anchors.executive[0]), z: r2(anchors.executive[1]), ...at(anchors.executive[0], anchors.executive[1]) },
      cityHall: anchors.cityHall ? { x: r2(anchors.cityHall[0]), z: r2(anchors.cityHall[1]), ...at(anchors.cityHall[0], anchors.cityHall[1]) } : null,
      multipurpose: anchors.multipurpose ? { x: r2(anchors.multipurpose[0]), z: r2(anchors.multipurpose[1]), ...at(anchors.multipurpose[0], anchors.multipurpose[1]) } : null,
    },
    zone: { minX: r1(zone.minX), maxX: r1(zone.maxX), minZ: r1(zone.minZ), maxZ: r1(zone.maxZ), widthM: r1(zone.maxX - zone.minX), depthM: r1(zone.maxZ - zone.minZ) },
    counts: {
      roads: roads.length,
      buildings: buildings.length,
      buildingsInCompoundRect: buildings.filter((b) => b.inCompoundRect).length,
      junctions: junctions.length,
      trees: trees.length,
      pois: pois.length,
      structures: structures.length,
      parkedVehicles: vehicles.length,
      parkedCars: lay.cars.length,
      parkedMotorcycles: lay.motos.length,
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
      note: 'Expected counts from traffic.ts formulas (municipal boost +0.24 cap 1.5; pedestrian want ×1.8) at peak hours 7.6/17.8; global caps scale these down in large cities.',
    },
    waypoints,
  },
}, null, 2));
