// MAH-009 (Mahendra Highway Commercial Frontage)
// geographic inventory generator.
//
//   npx tsx tools/mah009-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30, MAH-009-verification-notes.md)
// identified the core NH01 frontage: Madan Chowk canal bridge
// (28.975246, 80.171375) → Baramdev Rd junction (~28.967976,
// 80.193071), ~2.26 km; carriageway 7.5–9.0 m (±1.5 m), 2
// lanes, NO median, dirt shoulders 2–5 m; canal parallel
// 80–120 m north. Junctions: Campus Rd (skewed cross), City
// Hall Rd (T), Hospital Link (T, zebra, speed-20 sign,
// H-pole transformer), Baramdev Rd (skewed cross). Two
// verified petrol pumps with DARK / RUSTY canopies (the
// catalogue's green canopy is NOT VERIFIED — never modelled
// as fact on NH01). EV listings duplicated — physical count
// UNVERIFIED (one charger per POI in the corridor, flagged).
// Bus spillover on the north apron opposite the Bus Park is
// MAH-003's (busStation.ts) — MAH-009 adds only the apron
// ground. Formal bus shelter east of Baramdev verified.
//
// The bundled Bhimdatta snapshot's bbox stops at 28.9676,
// south of NH01 (~28.9705+), and carries no primary roads at
// all, so the snapshot pass reports the zone as null —
// honest non-coverage; the zone activates in the streamed
// world (OSM NH01, Mahendra-named) and the demo city.
// Everything is derived from the dataset; features the data
// cannot establish are reported as absent, never guessed.
// Real-world layout facts come from the 2026-11-30 imagery
// study and are recorded in MAH-009-GEOGRAPHIC-REFERENCE.md,
// not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { generateDemoCity } from '../src/data/demo';
import type { CityData } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { busParkCentre } from '../src/scene/busPark';
import {
  highwayAnchors, highwayDistance, highwayLayout, highwayZone,
  inHighwayFrontage,
  type HighwayZone,
} from '../src/scene/highwayFrontage';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Vertex-average centroid of a projected ring. */
function centroidXZ(ring: [number, number][]): [number, number] {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

function zoneReport(zone: HighwayZone | null, proj: LocalProjection) {
  if (!zone) return null;
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  return {
    roadNames: zone.names,
    lengthM: r1(zone.lengthM),
    roadWidthM: r1(zone.roadWidth),
    corridorHalfWidthM: zone.halfWidth,
    centre: ll(zone.centre),
    dir: [r6(zone.dir[0]), r6(zone.dir[1])],
    junctions: zone.junctions.map((j, i) => ({ id: `MAH009-JN-${String(i + 1).padStart(2, '0')}`, at: ll(j.at), crossingNames: j.names })),
  };
}

function corridorCounts(data: CityData, proj: LocalProjection, zone: HighwayZone) {
  let buildings = 0, trees = 0, pois = 0, areas = 0;
  const fuelPois: { name?: string; at: { lon: number; lat: number } }[] = [];
  const evPois: { name?: string; at: { lon: number; lat: number } }[] = [];
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  for (const b of data.buildings) {
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (inHighwayFrontage(c[0], c[1], zone)) buildings++;
  }
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    if (inHighwayFrontage(x, z, zone)) trees++;
  }
  for (const p of data.pois) {
    const [x, z] = proj.project(p.pos);
    if (!inHighwayFrontage(x, z, zone)) continue;
    pois++;
    if (p.kind === 'fuel') fuelPois.push({ name: p.name, at: ll([x, z]) });
    if (p.kind === 'charging_station') evPois.push({ name: p.name, at: ll([x, z]) });
  }
  for (const a of data.areas) {
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (inHighwayFrontage(c[0], c[1], zone)) areas++;
  }
  // Bridge-flagged segments on the highway (canal bridge
  // parapet coverage via roads.ts — reported, not assumed).
  let bridgeSegs = 0;
  for (const r of data.roads) {
    if (!r.bridge) continue;
    const pts = r.line.map((p) => proj.project(p));
    if (pts.some(([x, z]) => highwayDistance(x, z, zone) <= 5)) bridgeSegs++;
  }
  return { buildings, trees, pois, areas, fuelPois, evPois, bridgeFlaggedRoadsOnHighway: bridgeSegs };
}

// ---------- Snapshot pass: no primary roads, no NH01 ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = highwayAnchors(snap, snapProj);
const snapZone = highwayZone(snap, snapProj, snapAnchors);
const snapClasses: Record<string, number> = {};
for (const r of snap.roads) snapClasses[r.cls] = (snapClasses[r.cls] ?? 0) + 1;

const snapshotReport = {
  file,
  bbox: snap.bbox,
  roadClassesInSnapshot: snapClasses,
  mahendraNamedHighwayRoads: snapAnchors.names,
  zone: zoneReport(snapZone, snapProj),
  note: 'The snapshot bbox north edge is 28.9676, south of NH01 (~28.9705 at Hospital Link, 28.9752 at the Madan Chowk canal bridge per the imagery study), and the snapshot carries no motorway/primary/secondary roads at all — so the MAH-009 zone is null here and the corridor builds only in the streamed world (OSM NH01, Mahendra-named) and the demo. The verified real-world segment (Madan Chowk canal bridge 28.975246, 80.171375 → Baramdev Rd ~28.967976, 80.193071, ~2.26 km) is recorded in MAH-009-GEOGRAPHIC-REFERENCE.md.',
};

// ---------- Demo pass ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = highwayAnchors(data, proj);
if (!anchors.lines.length) throw new Error('no Mahendra Highway anchor in demo dataset');
const zone = highwayZone(data, proj, anchors);
if (!zone) throw new Error('no MAH-009 zone in demo dataset');
const busPark = busParkCentre(data, proj);
const lay = highwayLayout(zone, busPark, 0x9009);
const at = (x: number, z: number) => { const [lon, lat] = proj.unproject(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures = [
  ...(lay.busShelter ? [{ id: 'MAH009-SHL-01', type: 'formal concrete bus shelter, north shoulder E of easternmost junction (verified E of Baramdev; chainage estimated)', at: at(lay.busShelter.x, lay.busShelter.z) }] : []),
  ...(lay.speedSign ? [{ id: 'MAH009-SGN-01', type: 'speed-limit sign at Hospital-named junction (verified; numerals not lettered)', at: at(lay.speedSign.x, lay.speedSign.z) }] : []),
  ...(lay.apron ? [{ id: 'MAH009-APR-01', type: 'dirt parking apron opposite Bus Park (verified; MAH-003 spillover buses park here — ground only)', at: at(lay.apron.x, lay.apron.z), wM: lay.apron.w, dM: lay.apron.d }] : []),
  ...lay.tempus.map((t, i) => ({ id: `MAH009-TMP-${String(i + 1).padStart(2, '0')}`, type: 'parked auto-rickshaw at Campus–City Hall north stand (verified stand; count estimated)', at: at(t.x, t.z) })),
];

// Camera paths: aerial flythrough + vehicle-following along
// the polyline (points every ~150 m), street-level at the
// derived junctions. Demo-derived; real-ground equivalents
// in the reference.
const flyPoints: { lon: number; lat: number }[] = [];
{
  const line = zone.lines.reduce((a, b) => (a.length > b.length ? a : b));
  let acc = 0;
  let next = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const segLen = Math.hypot(bx - ax, bz - az);
    while (next <= acc + segLen) {
      const t = segLen > 0 ? (next - acc) / segLen : 0;
      flyPoints.push(at(ax + (bx - ax) * t, az + (bz - az) * t));
      next += 150;
    }
    acc += segLen;
  }
}
const waypoints = [
  { id: 'MAH009-CAM-01', view: 'Aerial flythrough along the highway (W→E)', path: flyPoints },
  { id: 'MAH009-CAM-02', view: 'Street-level at the westernmost junction looking east', at: zone.junctions.length ? at(zone.junctions[0].at[0], zone.junctions[0].at[1]) : null },
  { id: 'MAH009-CAM-03', view: 'Vehicle-following shot along the corridor (same path, road level)', path: flyPoints },
  { id: 'MAH009-CAM-04', view: 'Bus shelter + north apron from the carriageway', at: lay.busShelter ? at(lay.busShelter.x, lay.busShelter.z) : null },
  { id: 'MAH009-CAM-05', view: 'Spillover apron opposite the Bus Park looking south', at: lay.apron ? at(lay.apron.x, lay.apron.z) : null },
  { id: 'MAH009-CAM-06', view: 'Easternmost junction + frontage looking west', at: zone.junctions.length ? at(zone.junctions[zone.junctions.length - 1].at[0], zone.junctions[zone.junctions.length - 1].at[1]) : null },
];

const demoReport = {
  zone: zoneReport(zone, proj),
  busParkCentre: busPark ? at(busPark[0], busPark[1]) : null,
  corridorCounts: corridorCounts(data, proj, zone),
  structures,
  parkedTempus: lay.tempus.length,
  idlerSpots: lay.idlerSpots.length,
  boundaryOwnership: {
    note: 'MAH-009 yields to every earlier zone (MAH-001 disc, MAH-002 lanes, AREA-004 hospital band, MAH-003 station, MAH-004 municipal, MAH-005 district admin, MAH-006 parks, MAH-007 chowk, MAH-008 eye disc): overlapping buildings/trees/kerbs/poles keep their earlier-area treatment. MAH-003 owns the Bus Park block + its north-apron spillover buses (never duplicated); MAH-004/005 own the City Hall / District Admin blocks south of NH01; MAH-001/002 own the bazaar grid further south.',
  },
  waypoints,
  note: 'Demo structures are parametric on the derived zone (shelter/sign/apron positions estimated from derived junctions; tempu stand only where Campus/City Hall junctions are name-derived — absent in the demo grid). Demo road width (20.8 m, 6 lanes) is the demo arterial, not the real NH01 carriageway (7.5–9.0 m) — data governs, discrepancy recorded.',
};

console.log(JSON.stringify({ snapshot: snapshotReport, demo: demoReport }, null, 2));
