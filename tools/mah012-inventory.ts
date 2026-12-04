// MAH-012 snapshot/demo inventory probe (see MAH-012-GEOGRAPHIC-REFERENCE.md).
// Prints, for the bundled Bhimdatta snapshot AND the demo city: corridor-road
// name counts (University/Campus vs Science Campus, kept separate), institution
// and hostel anchors, the derived zones (segments, lengths, junctions, bridge
// segments), the maidan/pitch candidate, buildings inside either 45 m band, and
// the parametric layout. Run with:
//   npx tsx tools/mah012-inventory.ts
// (tsx ships with the repo dev dependencies; the script only reads data —
// no hardcoded coordinates anywhere; zones come from universityRoad.ts.)
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import {
  classifyCorridorRoad,
  classifyInstitution,
  corridorDistance,
  universityRoadAnchors,
  universityRoadLayout,
  universityRoadZone,
  type UniversityRoadZone,
} from '../src/scene/universityRoad';
import type { CityData } from '../src/data/types';

const snapshot: CityData = JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json', import.meta.url), 'utf8'));

function report(label: string, data: CityData): void {
  const proj = new LocalProjection(data.bbox);
  const anchors = universityRoadAnchors(data, proj);
  console.log(`\n=== ${label} ===`);
  console.log(`bbox: south=${data.bbox.south} west=${data.bbox.west} north=${data.bbox.north} east=${data.bbox.east}`);
  console.log(`buildings: ${data.buildings.length}, roads: ${data.roads.length}, POIs: ${data.pois.length}, areas: ${data.areas.length}`);

  // Corridor-road name counts (the two corridors are classified separately).
  const westNames = new Map<string, number>();
  const eastNames = new Map<string, number>();
  for (const r of data.roads) {
    const cls = classifyCorridorRoad(r.name);
    if (!cls) continue;
    const m = cls === 'university' ? westNames : eastNames;
    m.set(r.name ?? '(unnamed)', (m.get(r.name ?? '(unnamed)') ?? 0) + 1);
  }
  console.log(`West-corridor named roads: ${[...westNames.entries()].map(([n, c]) => `${n}×${c}`).join(', ') || '(none)'}`);
  console.log(`East-corridor named roads: ${[...eastNames.entries()].map(([n, c]) => `${n}×${c}`).join(', ') || '(none)'}`);
  const linesLen = (lines: [number, number][][]) => lines.reduce((s, l) => s + l.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : a), 0), 0);
  console.log(`Anchors: university ${anchors.university.lines.length} lines / ${Math.round(linesLen(anchors.university.lines))} m; science ${anchors.science.lines.length} lines / ${Math.round(linesLen(anchors.science.lines))} m`);
  console.log(`Institution anchors (≤150 m of a corridor): ${anchors.institutions.length} — ${anchors.institutions.map((i) => `${i.name || '(unnamed)'} [${i.cls}]`).join('; ') || '(none)'}`);
  console.log(`Hostel anchors (separate): ${anchors.hostels.length} — ${anchors.hostels.map((h) => h.name || '(unnamed)').join('; ') || '(none)'}`);

  const zone: UniversityRoadZone | null = universityRoadZone(data, proj, anchors);
  if (!zone) {
    console.log('Zone: NULL (no named corridor ≥200 m — MAH-012 derives only in the streamed world / demo for this dataset).');
    return;
  }
  for (const [key, cz] of [['University Road (west)', zone.university], ['Science Campus Road (east)', zone.science]] as const) {
    if (!cz) { console.log(`${key}: does not derive`); continue; }
    const [cx, cy] = cz.centre;
    const ll = proj.unproject(cx, cy);
    console.log(`${key}: ${cz.lines.length} lines, ${Math.round(cz.lengthM)} m, band ±${cz.halfWidth} m, centre=${ll[1].toFixed(6)},${ll[0].toFixed(6)}, bridge segs=${cz.bridgeSegs.length}, junctions=${cz.junctions.length} [${cz.junctions.map((j) => j.names.join('+') || '(unnamed)').join(' | ')}]`);
  }
  console.log(`Pitch candidate: ${zone.pitch ? `${Math.round(zone.pitch.areaM2)} m² at ${zone.pitch.cx.toFixed(0)},${zone.pitch.cz.toFixed(0)} (${zone.pitch.w.toFixed(0)}×${zone.pitch.d.toFixed(0)} m)` : '(none — no grass/field area ≥4,000 m² near the west corridor)'}`);

  let inBand = 0;
  for (const b of data.buildings) {
    const ring = b.polygon[0];
    if (!ring || ring.length === 0) continue;
    let x = 0, z = 0;
    for (const pt of ring) { const p = proj.project(pt); x += p[0]; z += p[1]; }
    x /= ring.length; z /= ring.length;
    const d = Math.min(corridorDistance(x, z, zone.university), corridorDistance(x, z, zone.science));
    if (d <= 45) inBand++;
  }
  console.log(`Buildings within either 45 m band: ${inBand} (of ${data.buildings.length})`);

  const lay = universityRoadLayout(zone);
  console.log(`Layout: pusplalApron=${lay.pusplalApron ? `${lay.pusplalApron.x.toFixed(0)},${lay.pusplalApron.z.toFixed(0)} r=${lay.pusplalApron.r.toFixed(1)}` : 'none'}; footballPitch=${lay.footballPitch ? `${lay.footballPitch.w.toFixed(0)}×${lay.footballPitch.d.toFixed(0)} m @ ${lay.footballPitch.x.toFixed(0)},${lay.footballPitch.z.toFixed(0)}` : 'none'}; sunriseWalls=${lay.sunrise?.walls.length ?? 0}; streamParapets=${lay.streamParapets.length}; schoolFrontages=${lay.schoolFrontages.length}; idlerSpots=${lay.idlerSpots.length}`);
}

report('Bundled snapshot (public/snapshots/bhimdatta.json)', snapshot);
report('Demo city (src/data/demo.ts)', generateDemoCity(snapshot.bbox));
