// MAH-011 (Hospital Road and Medical Facilities) geographic
// inventory generator.
//
//   npx tsx tools/mah011-inventory.ts [snapshot.json] > inventory.json
//
// The imagery study (2026-11-30, MAH-011-verification-notes.md)
// corrected the earlier single-road picture: TWO distinct
// parallel E–W roads ~150–180 m apart. UPPER = Hospital Road
// (अस्पताल रोड, OSM Way 249854464): Airport Rd junction →
// bazaar grid → bridge/culvert segment (bridge=yes) →
// Hospital Chowk (28.9651313, 80.1849164; Hospital Link joins
// from N) → Veterinary Hospital → Y-merge with the Airport
// Rd SE diagonal (~28.9648, 80.1890 EST) → Jhilke Chowk
// (28.9649573, 80.1915365) → NH01. LOWER = Eye Hospital Marg
// (आँखा अस्पताल मार्ग, OSM Way 1106794017): Campus Rd triangle
// → Shalghadi Rd → Eye Hospital (S side) → Healthpost N–S
// road. The Eye Hospital fronts Eye Marg, NOT Hospital Road.
// Facilities verified separately (never merged): Shaubhagya
// Medico, Himal Dental Hospital, Wellcare Pharmacy, JK
// Medicare (Hospital Rd); Government Veterinary Hospital =
// ANIMAL, separate; Mahakali Provincial = ONE compound
// BETWEEN the roads (AREA-004, record-only); NRCS = two
// facilities (record-only); Mahakali Optical fronts Hospital
// Link. "Sunil Bakery" + Jyoti Community Center UNVERIFIED —
// not plotted. NO ambulances verified — none invented.
//
// The bundled Bhimdatta snapshot carries BOTH named roads
// (अस्पताल रोड + आँखा अस्पताल मार्ग, 8 segments each, 6.6 m)
// but ZERO medical POIs and zero bridge-flagged roads, so the
// corridors derive in the snapshot while facility anchors
// and culvert parapets live in the streamed world + demo.
// Everything is derived from the dataset; features the data
// cannot establish are reported as absent, never guessed.
// Real-world layout facts come from the 2026-11-30 imagery
// study and are recorded in MAH-011-GEOGRAPHIC-REFERENCE.md,
// not generated here.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { generateDemoCity } from '../src/data/demo';
import type { CityData } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { bazaarCentre } from '../src/scene/bazaar';
import { inMarketLanesRect, marketLanesZone } from '../src/scene/marketLanes';
import { inMadannChowk, madannChowkAnchors, madannChowkZone } from '../src/scene/madannChowk';
import { eyeHospitalAnchors, eyeHospitalZone, inEyeHospital } from '../src/scene/eyeHospital';
import { hospitalCentre, inHospital } from '../src/scene/hospital';
import { airportRoadAnchors, airportRoadZone, inAirportRoad } from '../src/scene/airportRoad';
import {
  corridorDistance, hospitalRoadAnchors, hospitalRoadLayout, hospitalRoadZone,
  inHospitalRoad,
  type CorridorZone, type HospitalRoadZone,
} from '../src/scene/hospitalRoad';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Vertex-average centroid of a projected ring. */
function centroidXZ(ring: [number, number][]): [number, number] {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

function corridorReport(corridor: CorridorZone | null, proj: LocalProjection, idPrefix: string) {
  if (!corridor) return null;
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  return {
    roadNames: corridor.names,
    roadClasses: [...new Set(corridor.classes)],
    segments: corridor.lines.length,
    lengthM: r1(corridor.lengthM),
    roadWidthM: r1(corridor.roadWidth),
    corridorHalfWidthM: corridor.halfWidth,
    bridgeSegments: corridor.bridgeSegs.length,
    centre: ll(corridor.centre),
    dir: [r6(corridor.dir[0]), r6(corridor.dir[1])],
    junctions: corridor.junctions.map((j, i) => ({ id: `${idPrefix}-${String(i + 1).padStart(2, '0')}`, at: ll(j.at), crossingNames: j.names })),
  };
}

function corridorCounts(data: CityData, proj: LocalProjection, zone: HospitalRoadZone) {
  const bz = bazaarCentre(data, proj);
  const lanes = marketLanesZone(data, proj, bz);
  const chowk = madannChowkZone(data, proj, madannChowkAnchors(data, proj));
  const eye = eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj));
  const hosp = hospitalCentre(data, proj);
  const ar = airportRoadZone(data, proj, airportRoadAnchors(data, proj));
  const counts = { hospital: { buildings: 0, trees: 0, pois: 0, areas: 0 }, eye: { buildings: 0, trees: 0, pois: 0, areas: 0 }, either: { buildings: 0, trees: 0, pois: 0, areas: 0 } };
  // Boundary-ownership overlaps (earlier areas keep their
  // treatment; MAH-011 yields — counted, never duplicated).
  let bInLanes = 0, bInChowk = 0, bInEye = 0, bInHosp = 0, bInAirport = 0;
  const buildings: { id: string; lon: number; lat: number; kind: string; levels: number | null; corridor: string }[] = [];
  for (const b of data.buildings) {
    const ring = b.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    const inH = corridorDistance(c[0], c[1], zone.hospital) <= 45;
    const inE = corridorDistance(c[0], c[1], zone.eye) <= 45;
    if (!inH && !inE) continue;
    counts.either.buildings++;
    if (inH) counts.hospital.buildings++;
    if (inE) counts.eye.buildings++;
    if (inMarketLanesRect(c[0], c[1], lanes)) bInLanes++;
    if (inMadannChowk(c[0], c[1], chowk)) bInChowk++;
    if (inEyeHospital(c[0], c[1], eye)) bInEye++;
    if (inHospital(c[0], c[1], hosp)) bInHosp++;
    if (inAirportRoad(c[0], c[1], ar)) bInAirport++;
    const [lon, lat] = proj.unproject(c[0], c[1]);
    buildings.push({ id: b.id, lon: r6(lon), lat: r6(lat), kind: b.kind, levels: b.levels ?? null, corridor: inH && inE ? 'both' : inH ? 'hospital' : 'eye' });
  }
  for (const t of data.trees) {
    const [x, z] = proj.project(t);
    const inH = corridorDistance(x, z, zone.hospital) <= 45;
    const inE = corridorDistance(x, z, zone.eye) <= 45;
    if (!inH && !inE) continue;
    counts.either.trees++;
    if (inH) counts.hospital.trees++;
    if (inE) counts.eye.trees++;
  }
  for (const p of data.pois) {
    const [x, z] = proj.project(p.pos);
    const inH = corridorDistance(x, z, zone.hospital) <= 45;
    const inE = corridorDistance(x, z, zone.eye) <= 45;
    if (!inH && !inE) continue;
    counts.either.pois++;
    if (inH) counts.hospital.pois++;
    if (inE) counts.eye.pois++;
  }
  for (const a of data.areas) {
    const ring = a.polygon[0]?.map((p) => proj.project(p));
    if (!ring?.length) continue;
    const c = centroidXZ(ring);
    const inH = corridorDistance(c[0], c[1], zone.hospital) <= 45;
    const inE = corridorDistance(c[0], c[1], zone.eye) <= 45;
    if (!inH && !inE) continue;
    counts.either.areas++;
    if (inH) counts.hospital.areas++;
    if (inE) counts.eye.areas++;
  }
  return {
    counts,
    boundaryOwnership: {
      buildingsAlsoInMah002Rect: bInLanes,
      buildingsAlsoInMah007Disc: bInChowk,
      buildingsAlsoInMah008Disc: bInEye,
      buildingsAlsoInArea004Band: bInHosp,
      buildingsAlsoInMah010Corridor: bInAirport,
      note: 'Overlapping buildings keep their earlier-area treatment (MAH-002 lanes / MAH-007 chowk / MAH-008 eye disc / AREA-004 hospital band / MAH-010 corridor); MAH-011 adds only the two road corridors + frontage treatment where no earlier zone applies.',
    },
    buildings: buildings.map((b, i) => ({ id: `MAH011-BLD-${String(i + 1).padStart(3, '0')}`, dataId: b.id, lon: b.lon, lat: b.lat, kind: b.kind, levels: b.levels, corridor: b.corridor })),
  };
}

function medicalReport(zone: HospitalRoadZone, proj: LocalProjection) {
  const ll = (p: [number, number]) => { const [lon, lat] = proj.unproject(p[0], p[1]); return { lon: r6(lon), lat: r6(lat) }; };
  let n = 0;
  const med = (name: string, kind: string, at: [number, number], cls: string) => ({
    id: `MAH011-MED-${String(++n).padStart(2, '0')}`, name, kind, at: ll(at), class: cls,
  });
  return [
    ...zone.medical.map((m) => med(m.name, m.kind, m.at, 'human-medical (frontage treatment)')),
    ...zone.veterinary.map((m) => med(m.name, m.kind, m.at, 'veterinary — ANIMAL, separate (exterior treatment)')),
    ...zone.redCross.map((m) => med(m.name, m.kind, m.at, 'red-cross (record-only)')),
    ...(zone.provincial ? [med('(Provincial/Zonal hospital — AREA-004 anchor)', 'hospital', zone.provincial, 'record-only, never built')] : []),
    ...(zone.eyeHospital ? [med('(Eye Hospital — MAH-008 anchor)', 'hospital', zone.eyeHospital, 'record-only, never built')] : []),
  ];
}

// ---------- Snapshot pass: both named roads present ----------
const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const snap = clipCityToBBox(raw);
const snapProj = new LocalProjection(snap.bbox);
const snapAnchors = hospitalRoadAnchors(snap, snapProj);
const snapZone = hospitalRoadZone(snap, snapProj, snapAnchors);
const snapLay = snapZone ? hospitalRoadLayout(snapZone) : null;

const snapshotReport = {
  file,
  bbox: snap.bbox,
  hospitalRoadSegments: snapAnchors.hospital.names.length,
  eyeMargSegments: snapAnchors.eye.names.length,
  hospitalCorridor: corridorReport(snapZone?.hospital ?? null, snapProj, 'MAH011-JN-H'),
  eyeCorridor: corridorReport(snapZone?.eye ?? null, snapProj, 'MAH011-JN-E'),
  medicalAnchors: snapZone ? medicalReport(snapZone, snapProj) : [],
  corridorCounts: snapZone ? corridorCounts(snap, snapProj, snapZone) : null,
  layout: snapLay ? {
    splitterIsland: snapLay.splitterIsland !== null,
    busShelter: snapLay.busShelter !== null,
    culvertParapets: snapLay.culvertParapets.length,
    veterinary: snapLay.veterinary !== null,
    pharmacyFrontages: snapLay.pharmacyFrontages.length,
    idlerSpots: snapLay.idlerSpots.length,
  } : null,
  note: 'The snapshot carries अस्पताल रोड (8 segments) and आँखा अस्पताल मार्ग (8 segments) as residential-class roads (data width 6.6 m vs imagery carriageway est. 6.5–8.0 m / 5.5–7.0 m — data governs, discrepancy recorded). It carries ZERO medical POIs and zero bridge-flagged roads, so the facility anchors, veterinary exterior, pharmacy frontages and culvert parapets derive only in the streamed world + demo; the Hospital Chowk island/shelter additionally need a Hospital-Link-named junction (the chowk at 80.1849164 sits east of the bbox 80.1821). No unnamed-continuation grab is invented. The verified real-world extents are recorded in MAH-011-GEOGRAPHIC-REFERENCE.md.',
};

// ---------- Demo pass ----------
const data = generateDemoCity({ south: 10.75, west: 106.65, north: 10.756, east: 106.656 });
const proj = new LocalProjection(data.bbox);
const anchors = hospitalRoadAnchors(data, proj);
if (!anchors.hospital.lines.length || !anchors.eye.lines.length) throw new Error('missing corridor anchor in demo dataset');
const zone = hospitalRoadZone(data, proj, anchors);
if (!zone || !zone.hospital || !zone.eye) throw new Error('no MAH-011 zone in demo dataset');
const lay = hospitalRoadLayout(zone);
const at = (x: number, z: number) => { const [lon, lat] = proj.unproject(x, z); return { lon: r6(lon), lat: r6(lat) }; };
const structures = [
  ...(lay.splitterIsland ? [{ id: 'MAH011-INS-01', type: 'Hospital Chowk triangular splitter island (verified NW corner; extent parametric)', at: at(lay.splitterIsland.x, lay.splitterIsland.z) }] : []),
  ...(lay.busShelter ? [{ id: 'MAH011-INS-02', type: 'bus shelter, east side of Hospital Link just north of Hospital Chowk (verified red/blue roof; chainage parametric)', at: at(lay.busShelter.x, lay.busShelter.z) }] : []),
  ...lay.culvertParapets.map((p, i) => ({ id: `MAH011-INS-03${String.fromCharCode(97 + i)}`, type: 'culvert parapet on bridge-flagged corridor segment (verified form; data-flagged only)', at: at(p.x, p.z), lenM: r1(p.len) })),
  ...(lay.veterinary ? [{ id: 'MAH011-INS-04', type: 'veterinary compound exterior: wall runs + gate + open waiting shed (verified walled compound; extent parametric)', at: at(lay.veterinary.gate.x, lay.veterinary.gate.z) }] : []),
  ...lay.pharmacyFrontages.map((f, i) => ({ id: `MAH011-INS-05${String.fromCharCode(97 + i)}`, type: 'pharmacy shopfront treatment at named medical POI (slab + awning; parametric)', at: at(f.x, f.z) })),
];

// Camera paths: aerial flythrough + vehicle-following along
// the Hospital Road polyline (points every ~100 m),
// street-level at the derived junctions. Demo-derived;
// real-ground equivalents in the reference.
const flyPoints: { lon: number; lat: number }[] = [];
{
  const line = zone.hospital.lines.reduce((a, b) => (a.length > b.length ? a : b));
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
const hospJ = zone.hospital.junctions;
const waypoints = [
  { id: 'MAH011-CAM-01', view: 'Aerial flythrough along Hospital Road (W→E)', path: flyPoints },
  { id: 'MAH011-CAM-02', view: 'Street-level at the westernmost Hospital Road junction looking east', at: hospJ.length ? at(hospJ[0].at[0], hospJ[0].at[1]) : null },
  { id: 'MAH011-CAM-03', view: 'Vehicle-following shot along Hospital Road (same path, road level)', path: flyPoints },
  { id: 'MAH011-CAM-04', view: 'Veterinary compound exterior from the carriageway', at: lay.veterinary ? at(lay.veterinary.gate.x, lay.veterinary.gate.z) : null },
  { id: 'MAH011-CAM-05', view: 'Pharmacy frontage at mid-segment looking east', at: lay.pharmacyFrontages.length ? at(lay.pharmacyFrontages[0].x, lay.pharmacyFrontages[0].z) : null },
  { id: 'MAH011-CAM-06', view: 'Eye Hospital Marg frontage looking west', at: zone.eye.junctions.length ? at(zone.eye.junctions[zone.eye.junctions.length - 1].at[0], zone.eye.junctions[zone.eye.junctions.length - 1].at[1]) : null },
];

const demoReport = {
  hospitalCorridor: corridorReport(zone.hospital, proj, 'MAH011-JN-H'),
  eyeCorridor: corridorReport(zone.eye, proj, 'MAH011-JN-E'),
  medicalAnchors: medicalReport(zone, proj),
  corridorCounts: corridorCounts(data, proj, zone),
  structures,
  idlerSpots: lay.idlerSpots.length,
  boundaryOwnership: {
    note: 'MAH-011 yields to every earlier zone (MAH-001 disc, MAH-002 lanes, AREA-004 hospital band, MAH-003 station, MAH-004 municipal, MAH-005 district admin, MAH-006 parks, MAH-007 chowk, MAH-008 eye disc, MAH-009 highway corridor, MAH-010 airport corridor): overlapping buildings/trees/kerbs/poles keep their earlier-area treatment. MAH-001/002 own the bazaar grid interior; AREA-004 owns the Mahakali compound between the roads (interior + torana untouched); MAH-008 owns the Eye Hospital compound; MAH-010 owns the Airport Rd SE diagonal beyond the Y-merge.',
  },
  waypoints,
  note: 'Demo structures are parametric on the derived zone (veterinary exterior + pharmacy frontages at the demo medical POIs; the Hospital Chowk island/shelter are absent — the demo grid carries no Hospital-Link-named crossing, and culvert parapets are absent — no demo grid road is bridge-flagged; both derive in the streamed world / synthetic test scene). Demo road width (7.6 m, 2 lanes) and 70 m corridor spacing are the demo grid, not the real carriageways (est. 6.5–8.0 m / 5.5–7.0 m, ~150–180 m apart) — data governs, discrepancy recorded.',
};

console.log(JSON.stringify({ snapshot: snapshotReport, demo: demoReport }, null, 2));
