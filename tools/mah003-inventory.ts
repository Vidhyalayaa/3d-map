// MAH-003 (Mahendranagar Bus Station and Transport Area) geographic
// inventory generator.
//
//   npx tsx tools/mah003-inventory.ts [snapshot.json] > inventory.json
//
// The real bus park (28.9719, 80.1790) lies OUTSIDE the bundled
// Bhimdatta snapshot (bbox north 28.9676), so the snapshot pass can
// only report that non-coverage plainly: busParkCentre over the
// snapshot returns null and no station zone can be derived from it.
// The inventories below therefore come from the demo city — the same
// data model the streamed world feeds busPark.ts / busStation.ts —
// run through the exact app pipeline (LocalProjection →
// busParkCentre → busStationZone → busStationLayout). Everything is
// derived from the dataset; features the data cannot establish are
// reported as absent, never guessed. Real-world counts and layout
// facts come from the 2026-11-30 imagery study and are recorded in
// MAH-003-GEOGRAPHIC-REFERENCE.md, not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import { generateDemoCity } from '../src/data/demo';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import { busParkCentre, busParkYaw } from '../src/scene/busPark';
import { busStationLayout, busStationZone, inBusStation } from '../src/scene/busStation';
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
const snapCentre = busParkCentre(snap, snapProj);
const snapshotReport = {
  file,
  bbox: snap.bbox,
  busStationPois: snap.pois.filter((p) => p.kind === 'bus_station' || p.kind === 'station').length,
  busParkCentre: snapCentre,
  busStationZone: busStationZone(snap, snapProj, snapCentre),
  note: 'The real Mahendranagar bus park (28.9719, 80.1790) is north of the snapshot bbox (north edge 28.9676). MAH-003 is live in the streamed world + demo city only; no station features can be inventoried from the snapshot.',
};

// ---------- Demo pass: the data model the streamed world feeds ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const centre = busParkCentre(data, proj);
if (!centre) throw new Error('no bus park centre in demo dataset');
const zone = busStationZone(data, proj, centre);
if (!zone) throw new Error('no bus station zone in demo dataset');
const yaw = busParkYaw(data, proj, centre);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);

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
      if (inBusStation(ax + (bx - ax) * t, az + (bz - az) * t, zone)) inLen += segLen / steps;
    }
  }
  if (inLen <= 0) continue;
  roads.push({
    id: `MAH003-RD-${String(roads.length + 1).padStart(3, '0')}`,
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
  if (!inBusStation(c[0], c[1], zone)) continue;
  let front = Infinity;
  for (const p of b.polygon[0]) {
    const [x, z] = proj.project(p);
    for (const [ax, az, bx, bz] of roadSegs) front = Math.min(front, segDist(x, z, ax, az, bx, bz));
  }
  const [lon, lat] = ll(c[0], c[1]);
  buildings.push({
    id: `MAH003-BLD-${String(buildings.length + 1).padStart(3, '0')}`,
    osmId: b.id,
    kind: b.kind,
    archetype: b.archetype ?? null,
    floors: Math.max(1, Math.round(b.height / LEVEL_H)),
    heightM: r1(b.height),
    roof: b.roof,
    footprintM2: r1(ringArea(b.polygon[0].map((p) => proj.project(p)))),
    frontToRoadM: r1(front),
    // Same shopfront signal as buildings.ts (tube + front ≤ 10 m).
    shopfront: b.archetype === 'tube' && front <= 10,
    lon: r6(lon),
    lat: r6(lat),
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
  if (e.roads.size < 2 || !inBusStation(e.x, e.z, zone)) continue;
  const [lon, lat] = ll(e.x, e.z);
  junctions.push({
    id: `MAH003-JN-${String(junctions.length + 1).padStart(3, '0')}`,
    degree: e.roads.size,
    lon: r6(lon),
    lat: r6(lat),
  });
}

// ---------- Trees + POIs in the zone ----------
const trees: Record<string, unknown>[] = [];
for (const t of data.trees) {
  // CityData.trees is a bare LngLat[] (no per-tree id in the model).
  const [x, z] = proj.project(t);
  if (!inBusStation(x, z, zone)) continue;
  const [lon, lat] = ll(x, z);
  trees.push({ id: `MAH003-TR-${String(trees.length + 1).padStart(3, '0')}`, osmId: null, lon: r6(lon), lat: r6(lat) });
}
const pois: Record<string, unknown>[] = [];
for (const p of data.pois) {
  const [x, z] = proj.project(p.pos);
  if (!inBusStation(x, z, zone)) continue;
  const [lon, lat] = ll(x, z);
  pois.push({ id: `MAH003-POI-${String(pois.length + 1).padStart(3, '0')}`, osmId: p.id, name: p.name, kind: p.kind, lon: r6(lon), lat: r6(lat) });
}

// ---------- Station structures + parked vehicles (the layout) ----------
const layout = busStationLayout(centre, yaw, zone, 0x3b57a);
const at = (x: number, z: number) => { const [lon, lat] = ll(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures: Record<string, unknown>[] = [
  { id: 'MAH003-TRN-001', kind: 'shelter-light', lengthM: r1(layout.shelterLight.len), ...at(layout.shelterLight.x, layout.shelterLight.z) },
  { id: 'MAH003-TRN-002', kind: 'ticket-building', lengthM: r1(layout.ticket.len), ...at(layout.ticket.x, layout.ticket.z) },
  { id: 'MAH003-TRN-003', kind: 'shelter-dark', lengthM: r1(layout.shelterDark.len), ...at(layout.shelterDark.x, layout.shelterDark.z) },
  { id: 'MAH003-TRN-004', kind: 'waiting-benches', ...at(layout.waiting.x, layout.waiting.z) },
  { id: 'MAH003-TRN-005', kind: 'concrete-apron', widthM: r1(layout.apron.w), depthM: r1(layout.apron.d), ...at(layout.apron.x, layout.apron.z) },
  ...layout.wall.map((w, i) => ({ id: `MAH003-TRN-${String(6 + i).padStart(3, '0')}`, kind: 'wall-fence-segment', lengthM: r1(w.len), ...at(w.x, w.z) })),
  ...layout.kiosks.map((k, i) => ({ id: `MAH003-TRN-${String(6 + layout.wall.length + i).padStart(3, '0')}`, kind: 'kiosk', ...at(k.x, k.z) })),
];
const vehicles: Record<string, unknown>[] = [
  ...layout.buses.map((b, i) => ({
    id: `MAH003-VEH-${String(i + 1).padStart(3, '0')}`,
    kind: b.kind,
    colour: b.color,
    ...at(b.x, b.z),
  })),
  ...layout.motos.map((m, i) => ({
    id: `MAH003-VEH-${String(layout.buses.length + i + 1).padStart(3, '0')}`,
    kind: 'motorcycle',
    ...at(m.x, m.z),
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
      if (inBusStation(ax + (bx - ax) * t, az + (bz - az) * t, zone)) lenIn += segLen / steps;
    }
  }
  if (lenIn <= 0) continue;
  // traffic.ts: station paths get +0.24 load boost (cap 1.5) and the
  // ×1.8 pedestrian want with the everyday-clothing palette.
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
  waypoints.push({ id: 'MAH003-CAM-01', kind: 'aerial', ...at(midX, midZ), heightM: 200, note: 'Station centre, looking down over the full ground (shelters north, dirt parking south).' });
  waypoints.push({ id: 'MAH003-CAM-02', kind: 'aerial', ...at(zone.minX + 30, zone.minZ + 30), heightM: 80, note: 'NW corner oblique (highway edge) looking SE across the shelters and bays.' });
  waypoints.push({ id: 'MAH003-CAM-03', kind: 'aerial', ...at(zone.maxX - 30, zone.maxZ - 30), heightM: 80, note: 'SE corner oblique looking NW over the southern parking and wall line.' });
  waypoints.push({ id: 'MAH003-CAM-04', kind: 'ground', ...at(centre[0], centre[1]), heightM: 1.7, note: 'At the bus-station POI (northern shelters / ticket building frontage).' });
  waypoints.push({ id: 'MAH003-CAM-05', kind: 'ground', ...at(layout.waiting.x, layout.waiting.z), heightM: 1.7, note: 'Waiting benches under the blue roof, looking across the northern bays.' });
}

console.log(JSON.stringify({
  area: 'MAH-003',
  name: 'Mahendranagar Bus Station and Transport Area',
  generatedBy: 'tools/mah003-inventory.ts',
  snapshot: snapshotReport,
  demo: {
    note: 'Inventories derived from the demo city through the app pipeline (the streamed world feeds the same shapes). Counts scale with the derived zone; the real ground is larger — see MAH-003-GEOGRAPHIC-REFERENCE.md for imagery counts.',
    centre: { x: r2(centre[0]), z: r2(centre[1]), ...at(centre[0], centre[1]) },
    yawRad: r2(yaw),
    zone: { minX: r1(zone.minX), maxX: r1(zone.maxX), minZ: r1(zone.minZ), maxZ: r1(zone.maxZ), widthM: r1(zone.maxX - zone.minX), depthM: r1(zone.maxZ - zone.minZ) },
    counts: {
      roads: roads.length,
      buildings: buildings.length,
      shopfrontBuildings: buildings.filter((b) => b.shopfront).length,
      junctions: junctions.length,
      trees: trees.length,
      pois: pois.length,
      structures: structures.length,
      parkedVehicles: vehicles.length,
      parkedBusesVans: layout.buses.length,
      parkedMotorcycles: layout.motos.length,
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
      note: 'Expected counts from traffic.ts formulas (station boost +0.24 cap 1.5; pedestrian want ×1.8) at peak hours 7.6/17.8; global caps scale these down in large cities.',
    },
    waypoints,
  },
}, null, 2));
