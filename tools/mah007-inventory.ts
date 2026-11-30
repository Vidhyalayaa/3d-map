// MAH-007 (Madann Chowk and Connecting Streets) geographic
// inventory generator.
//
//   npx tsx tools/mah007-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30) resolved the name confusion:
// Madann Chowk (double-n, OSM way 557839436) is the bazaar's
// NW junction — Airport Road × Campus Road / Street Number 5
// at 28.967519, 80.179599 — a staggered/curved 4-way cross
// (NOT a roundabout) with a small circular island/platform
// (~8–12 m) at the curve apex on the north side of Airport
// Rd (central feature UNVERIFIED), the Khula Manch open field
// NW, and dense 2–4-storey shop-houses NE/SE. The NH01 "Madan
// Chowk" (single-n, Google pin 28.9754402, 80.1710071, ~1.23
// km NW) is a SEPARATE junction — documented in
// MAH-007-GEOGRAPHIC-REFERENCE.md, never built by MAH-007.
//
// Unlike MAH-003/004/005, the bundled Bhimdatta snapshot DOES
// carry this junction (POI ofm/poi/11840/6813/2 "Madann
// Chowk", kind attraction, at 80.179601/28.967518, just inside
// the snapshot's north edge 28.9676), so the snapshot pass
// derives the real zone: junction node, arms and the Khula
// Manch grass candidate. The Campus Rd north arm is clipped
// ~9 m north of the junction in the snapshot; the streamed
// world carries the full road. The demo pass exercises the
// same pipeline on the demo city. Everything is derived from
// the dataset; features the data cannot establish are
// reported as absent, never guessed. Real-world layout facts
// come from the 2026-11-30 imagery study and are recorded in
// MAH-007-GEOGRAPHIC-REFERENCE.md, not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { generateDemoCity } from '../src/data/demo';
import { hashString } from '../src/data/rand';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import { bazaarCentre, inBazaar } from '../src/scene/bazaar';
import { inMarketLanes, marketLanesZone } from '../src/scene/marketLanes';
import {
  inMadannChowk, madannChowkAnchors, madannChowkLayout, madannChowkZone,
  type MadannChowkZone,
} from '../src/scene/madannChowk';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Vertex-average centroid of a projected ring. */
function centroidXZ(ring: [number, number][]): [number, number] {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

function zoneReport(zone: MadannChowkZone | null, proj: LocalProjection) {
  if (!zone) return null;
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  return {
    junction: ll(zone.junction),
    island: ll(zone.island),
    islandJunctionDistanceM: r1(Math.hypot(zone.island[0] - zone.junction[0], zone.island[1] - zone.junction[1])),
    islandRadiusM: zone.islandRadius,
    discRadiusM: zone.radius,
    arms: zone.arms.map((a, i) => ({
      id: `MAH007-ARM-${String(i + 1).padStart(2, '0')}`,
      name: a.name,
      cls: a.cls,
      widthM: a.width,
      dirDeg: Math.round(((Math.atan2(a.dir[1], a.dir[0]) * 180) / Math.PI + 360) % 360),
    })),
    khulaRingPresent: zone.khulaRing !== null,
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

// ---------- Snapshot pass: the real junction ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = madannChowkAnchors(snap, snapProj);
const snapZone = madannChowkZone(snap, snapProj, snapAnchors);
const snapBazaar = bazaarCentre(snap, snapProj);
const snapLanes = marketLanesZone(snap, snapProj, snapBazaar);
const snapPoi = snap.pois.find((p) => p.name && /madann\s*chowk|मदन\s*चोक/i.test(p.name)) ?? null;

// Boundary ownership: buildings inside the chowk disc that also
// fall in the MAH-001 disc / MAH-002 lanes rectangle.
let discBuildings = 0, inBazaarDisc = 0, inLanesRect = 0;
if (snapZone) {
  for (const b of snap.buildings) {
    const ring = b.polygon[0]?.map((p) => snapProj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (!inMadannChowk(c[0], c[1], snapZone)) continue;
    discBuildings++;
    if (snapBazaar && inBazaar(c[0], c[1], snapBazaar)) inBazaarDisc++;
    if (snapLanes && inMarketLanes(c[0], c[1], snapLanes, snapBazaar)) inLanesRect++;
  }
}

const snapshotReport = {
  file,
  bbox: snap.bbox,
  madannPoi: snapPoi ? { id: snapPoi.id, name: snapPoi.name, kind: snapPoi.kind, pos: snapPoi.pos } : null,
  anchors: {
    chowk: snapAnchors.chowk ? (() => { const [lon, lat] = snapProj.unproject(snapAnchors.chowk[0], snapAnchors.chowk[1]); return { lon: r6(lon), lat: r6(lat) }; })() : null,
    khulaRingPresent: snapAnchors.khulaRing !== null,
    khulaAreaM2: snapAnchors.khulaRing ? Math.round(Math.abs(ringArea(snapAnchors.khulaRing))) : null,
  },
  zone: zoneReport(snapZone, snapProj),
  countsWithin150mOfPoi: snapAnchors.chowk ? countsWithin(snap, snapProj, snapAnchors.chowk, 150) : null,
  boundaryOwnership: snapZone ? {
    buildingsInChowkDisc: discBuildings,
    alsoInMah001Disc: inBazaarDisc,
    alsoInMah002Lanes: inLanesRect,
    note: 'MAH-002 owns the grid interior (lanes/buildings S/E of the junction); MAH-007 owns the junction, island, Khula Manch corner, Campus Rd N arm and NW/NE/SW corner frontages. MAH-007 systems yield to the MAH-001/002 masks, so overlapping buildings keep their MAH-001/002 treatment.',
  } : null,
  note: 'The snapshot carries the junction (unlike MAH-003/004/005): POI at 80.179601/28.967518 just inside the north edge (28.9676). The Campus Rd north arm is clipped ~9 m north of the junction in the snapshot; the streamed world carries the full road to NH01. The Khula Manch grass polygon (overture/l/c7248bbe, 32,440 m² unclipped, centroid 80.178844/28.968516) extends north beyond the bbox: clipCityToBBox leaves only ~808 m², below the 5,000 m² classification gate — so in the snapshot the island builds but the field wall/goalposts do not; they are live in the streamed world + demo where the polygon survives clipping. The NH01 "Madan Chowk" (single-n) is outside the snapshot and is never classified (double-n name pattern).',
};

// ---------- Demo pass ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = madannChowkAnchors(data, proj);
if (!anchors.chowk) throw new Error('no Madann Chowk anchor in demo dataset');
const zone = madannChowkZone(data, proj, anchors);
if (!zone) throw new Error('no MAH-007 zone in demo dataset');
const demoPoi = data.pois.find((p) => p.kind === 'attraction' && (() => {
  const [x, z] = proj.project(p.pos);
  return Math.hypot(x - anchors.chowk![0], z - anchors.chowk![1]) < 6;
})());
const lay = madannChowkLayout(zone, demoPoi ? hashString(demoPoi.id) : 0x7007);
const at = (x: number, z: number) => { const [lon, lat] = proj.unproject(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures = [
  { id: 'MAH007-ISL-01', type: 'island platform (two-tier, B/W kerb ring, plain pole)', at: at(lay.island.x, lay.island.z), radiusM: lay.island.r },
  ...lay.fieldWall.map((w, i) => ({ id: `MAH007-WAL-${String(i + 1).padStart(2, '0')}`, type: 'field wall segment', at: at(w.x, w.z), lenM: r1(w.len) })),
  ...lay.goalposts.map((g, i) => ({ id: `MAH007-GOL-${String(i + 1).padStart(2, '0')}`, type: 'football goalpost', at: at(g.x, g.z) })),
];
const waypoints = [
  { id: 'MAH007-CAM-01', view: 'Junction overview from SE (bazaar side)', at: at(zone.junction[0] + 55, zone.junction[1] + 55) },
  { id: 'MAH007-CAM-02', view: 'Island at the curve apex from Airport Rd', at: at(zone.island[0] + 18, zone.island[1] + 12) },
  { id: 'MAH007-CAM-03', view: 'Khula Manch field from the SE corner', at: at(zone.junction[0] - 12, zone.junction[1] - 12) },
  { id: 'MAH007-CAM-04', view: 'Campus Rd north arm looking north', at: at(zone.junction[0] + 6, zone.junction[1] - 40) },
  { id: 'MAH007-CAM-05', view: 'Street Number 5 south arm into the bazaar grid', at: at(zone.junction[0] + 6, zone.junction[1] + 40) },
  { id: 'MAH007-CAM-06', view: 'Airport Rd east arm along the bazaar north edge', at: at(zone.junction[0] + 45, zone.junction[1] + 6) },
];

const demoReport = {
  zone: zoneReport(zone, proj),
  countsWithin150mOfJunction: countsWithin(data, proj, zone.junction, 150),
  structures,
  idlerSpots: lay.idlerSpots.length,
  waypoints,
  note: 'Demo structures are parametric on the derived zone (island radius 5 m from the imagery 8–12 m diameter estimate; field wall + goalposts on the classified grass ring). Demo buildings are the demo grid, not real Mahendranagar buildings.',
};

console.log(JSON.stringify({ snapshot: snapshotReport, demo: demoReport }, null, 2));
