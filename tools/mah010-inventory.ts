// MAH-010 (Airport Road and Adjoining Built-Up Area)
// geographic inventory generator.
//
//   npx tsx tools/mah010-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30, MAH-010-verification-notes.md)
// identified the urban Airport Road segment: Madann Chowk
// (28.967465, 80.179715) east to the Hospital Link crossroads
// (28.966955, 80.185129), ~0.53 km; width est. 14–18 m (±3 m),
// NO median, paved throughout, B/W kerb + narrow footpath
// south side. Junctions: Madann Chowk (MAH-007), Street-4 T,
// Galli No. 3 T, City Hall Rd / Street-2 staggered, Street-1
// at Governments Parking, Hospital Link 4-way (zebras all
// arms + small centre marker; OSM Dasharath Chand Chowk).
// South frontage = bazaar shops ONE block deep to Bhanu Path
// (MAH-002 territory); north = jewellers' row shops,
// Khanepani compound, Vegetable Market, Nepal Telecom,
// wooded Court compound (MAH-005 territory). NO airport
// buildings anywhere in the segment — none invented. KJS
// Inn / Hotel Laxmi are on NH01, NOT Airport Rd.
//
// The bundled Bhimdatta snapshot DOES carry the named road
// (एअरपोर्ट सडक, residential class, 6.6 m) — but only the
// arm WEST of Madann Chowk (clipped at the bbox west edge);
// the recommended Madann → Hospital Link segment is the
// UNNAMED east arm in the snapshot (MAH-007 recorded the
// arms as एअरपोर्ट सडक W / unnamed E) and the Hospital Link
// crossroads (80.185129) sits east of the bbox (80.1821).
// So the snapshot zone covers the named western arm +
// Madann junction; the full named segment derives in the
// streamed world (OSM way 240345730, ref 72A003R — the ref
// is not kept by this engine). No unnamed-continuation grab
// is invented. Everything is derived from the dataset;
// features the data cannot establish are reported as
// absent, never guessed. Real-world layout facts come from
// the 2026-11-30 imagery study and are recorded in
// MAH-010-GEOGRAPHIC-REFERENCE.md, not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { generateDemoCity } from '../src/data/demo';
import type { CityData } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { bazaarCentre } from '../src/scene/bazaar';
import { inMarketLanesRect, marketLanesZone } from '../src/scene/marketLanes';
import { inMadannChowk, madannChowkAnchors, madannChowkZone } from '../src/scene/madannChowk';
import {
  airportRoadAnchors, airportRoadLayout, airportRoadZone,
  inAirportRoad,
  type AirportRoadZone,
} from '../src/scene/airportRoad';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Vertex-average centroid of a projected ring. */
function centroidXZ(ring: [number, number][]): [number, number] {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

function zoneReport(zone: AirportRoadZone | null, proj: LocalProjection) {
  if (!zone) return null;
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  return {
    roadNames: zone.names,
    roadClasses: [...new Set(zone.classes)],
    lengthM: r1(zone.lengthM),
    roadWidthM: r1(zone.roadWidth),
    corridorHalfWidthM: zone.halfWidth,
    centre: ll(zone.centre),
    dir: [r6(zone.dir[0]), r6(zone.dir[1])],
    junctions: zone.junctions.map((j, i) => ({ id: `MAH010-JN-${String(i + 1).padStart(2, '0')}`, at: ll(j.at), crossingNames: j.names })),
  };
}

function corridorCounts(data: CityData, proj: LocalProjection, zone: AirportRoadZone) {
  let buildings = 0, trees = 0, pois = 0, areas = 0;
  // Boundary-ownership overlaps (earlier areas keep their
  // treatment; MAH-010 yields — counted, never duplicated).
  const bz = bazaarCentre(data, proj);
  const lanes = marketLanesZone(data, proj, bz);
  const chowk = madannChowkZone(data, proj, madannChowkAnchors(data, proj));
  let buildingsInLanesRect = 0, buildingsInChowkDisc = 0, treesInLanesRect = 0;
  for (const b of data.buildings) {
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (!inAirportRoad(c[0], c[1], zone)) continue;
    buildings++;
    if (inMarketLanesRect(c[0], c[1], lanes)) buildingsInLanesRect++;
    if (inMadannChowk(c[0], c[1], chowk)) buildingsInChowkDisc++;
  }
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    if (!inAirportRoad(x, z, zone)) continue;
    trees++;
    if (inMarketLanesRect(x, z, lanes)) treesInLanesRect++;
  }
  for (const p of data.pois) {
    const [x, z] = proj.project(p.pos);
    if (inAirportRoad(x, z, zone)) pois++;
  }
  for (const a of data.areas) {
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    if (inAirportRoad(c[0], c[1], zone)) areas++;
  }
  return {
    buildings, trees, pois, areas,
    boundaryOwnership: {
      buildingsAlsoInMah002Rect: buildingsInLanesRect,
      buildingsAlsoInMah007Disc: buildingsInChowkDisc,
      treesAlsoInMah002Rect: treesInLanesRect,
      note: 'Overlapping buildings/trees keep their earlier-area treatment (MAH-002 lanes / MAH-007 chowk); MAH-010 adds only the road corridor + frontage treatment where no earlier zone applies.',
    },
  };
}

// ---------- Snapshot pass: named road present (west arm) ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = airportRoadAnchors(snap, snapProj);
const snapZone = airportRoadZone(snap, snapProj, snapAnchors);
const snapLay = snapZone ? airportRoadLayout(snapZone) : null;

const snapshotReport = {
  file,
  bbox: snap.bbox,
  airportNamedRoads: snapAnchors.names.length,
  zone: zoneReport(snapZone, snapProj),
  corridorCounts: snapZone ? corridorCounts(snap, snapProj, snapZone) : null,
  layout: snapLay ? {
    forecourt: snapLay.forecourt !== null,
    centreMarker: snapLay.centreMarker !== null,
    idlerSpots: snapLay.idlerSpots.length,
  } : null,
  note: 'The snapshot carries एअरपोर्ट सडक as residential-class segments WEST of Madann Chowk (clipped at the bbox west edge 80.1739; data width 6.6 m vs imagery width est. 14–18 m — data governs, discrepancy recorded). The recommended Madann Chowk (28.967465, 80.179715) → Hospital Link (28.966955, 80.185129) segment is the UNNAMED east arm in the snapshot and the Hospital Link crossroads sits east of the bbox (80.1821), so the Street-1 forecourt and the Hospital Link centre marker derive only in the streamed world (OSM way 240345730). No unnamed-continuation grab is invented. The verified real-world segment is recorded in MAH-010-GEOGRAPHIC-REFERENCE.md.',
};

// ---------- Demo pass ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = airportRoadAnchors(data, proj);
if (!anchors.lines.length) throw new Error('no Airport Road anchor in demo dataset');
const zone = airportRoadZone(data, proj, anchors);
if (!zone) throw new Error('no MAH-010 zone in demo dataset');
const lay = airportRoadLayout(zone);
const at = (x: number, z: number) => { const [lon, lat] = proj.unproject(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures = [
  ...(lay.forecourt ? [{ id: 'MAH010-FCT-01', type: 'Governments Parking cobbled forecourt, north side at Street-1 junction (verified labelled parking; extent parametric)', at: at(lay.forecourt.x, lay.forecourt.z), wM: lay.forecourt.w, dM: lay.forecourt.d }] : []),
  ...(lay.centreMarker ? [{ id: 'MAH010-MRK-01', type: 'small centre marker at Hospital Link crossroads (verified; form generic)', at: at(lay.centreMarker.x, lay.centreMarker.z) }] : []),
];

// Camera paths: aerial flythrough + vehicle-following along
// the polyline (points every ~100 m), street-level at the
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
      next += 100;
    }
    acc += segLen;
  }
}
const waypoints = [
  { id: 'MAH010-CAM-01', view: 'Aerial flythrough along Airport Road (W→E)', path: flyPoints },
  { id: 'MAH010-CAM-02', view: 'Street-level at the westernmost junction looking east', at: zone.junctions.length ? at(zone.junctions[0].at[0], zone.junctions[0].at[1]) : null },
  { id: 'MAH010-CAM-03', view: 'Vehicle-following shot along the corridor (same path, road level)', path: flyPoints },
  { id: 'MAH010-CAM-04', view: 'Governments Parking forecourt from the carriageway', at: lay.forecourt ? at(lay.forecourt.x, lay.forecourt.z) : null },
  { id: 'MAH010-CAM-05', view: 'South shopfront frontage at mid-segment looking east', at: flyPoints.length ? flyPoints[Math.floor(flyPoints.length / 2)] : null },
  { id: 'MAH010-CAM-06', view: 'Easternmost junction + frontage looking west', at: zone.junctions.length ? at(zone.junctions[zone.junctions.length - 1].at[0], zone.junctions[zone.junctions.length - 1].at[1]) : null },
];

const demoReport = {
  zone: zoneReport(zone, proj),
  corridorCounts: corridorCounts(data, proj, zone),
  structures,
  idlerSpots: lay.idlerSpots.length,
  boundaryOwnership: {
    note: 'MAH-010 yields to every earlier zone (MAH-001 disc, MAH-002 lanes, AREA-004 hospital band, MAH-003 station, MAH-004 municipal, MAH-005 district admin, MAH-006 parks, MAH-007 chowk, MAH-008 eye disc, MAH-009 highway corridor): overlapping buildings/trees/kerbs/poles keep their earlier-area treatment. MAH-007 owns Madann Chowk; MAH-001/002 own the grid south of Bhanu Path; MAH-004 owns the Municipality compound; MAH-005 owns the Court compound north; MAH-006 owns Mahendra Statue Park.',
  },
  waypoints,
  note: 'Demo structures are parametric on the derived zone (forecourt at the Demo Street 1 junction; the Hospital Link centre marker is absent — the demo grid carries no Hospital-named crossing on Airport Road). Demo road width (7.6 m, 2 lanes) is the demo grid road, not the real Airport Rd carriageway (est. 14–18 m) — data governs, discrepancy recorded.',
};

console.log(JSON.stringify({ snapshot: snapshotReport, demo: demoReport }, null, 2));
