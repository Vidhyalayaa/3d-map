// MAH-014 snapshot/demo inventory probe (see MAH-014-GEOGRAPHIC-REFERENCE.md).
// Prints, for the bundled Bhimdatta snapshot AND the demo city: the Airport Rd
// lines, the west boundary lines, the Gobralya-18 diagonal derivation (name or
// geometry), the ditch waterway lines, the two sub-zones (kept separate), the
// classified POI anchors, the cricket candidate, warehouse anchors, paddy
// areas, buildings inside either band, and the parametric layout. Run:
//   npx tsx tools/mah014-inventory.ts
// (tsx ships with the repo dev dependencies; the script only reads data —
// no hardcoded coordinates anywhere; zones come from westernFrontage.ts.)
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import {
  gobralyaDistance,
  inNorthStrip,
  stripDistance,
  westernFrontageAnchors,
  westernFrontageLayout,
  westernFrontageZone,
  type WesternFrontageZone,
} from '../src/scene/westernFrontage';
import type { CityData } from '../src/data/types';

const snapshot: CityData = JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json', import.meta.url), 'utf8'));

function report(label: string, data: CityData): void {
  const proj = new LocalProjection(data.bbox);
  const anchors = westernFrontageAnchors(data, proj);
  console.log(`\n=== ${label} ===`);
  console.log(`bbox: south=${data.bbox.south} west=${data.bbox.west} north=${data.bbox.north} east=${data.bbox.east}`);
  console.log(`buildings: ${data.buildings.length}, roads: ${data.roads.length}, POIs: ${data.pois.length}, areas: ${data.areas.length}, waterways: ${data.waterways.length}`);

  const lineTotal = (lines: typeof anchors.airport) => Math.round(lines.reduce((s, l) => s + l.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : t), 0), 0));
  console.log(`Airport Rd lines: ${anchors.airport.length} / ${lineTotal(anchors.airport)} m`);
  console.log(`West boundary lines: ${anchors.westBoundary.length} / ${lineTotal(anchors.westBoundary)} m`);
  console.log(`Gobralya-18 diagonal: ${anchors.gobralya.length} lines / ${lineTotal(anchors.gobralya)} m (source: ${anchors.gobralyaSource ?? 'none — no named road and no qualifying diagonal component'})`);
  console.log(`Ditch waterway lines: ${anchors.ditch.length} / ${lineTotal(anchors.ditch)} m`);
  console.log(`POI anchors: ${anchors.anchors.length} — ${anchors.anchors.map((a) => `${a.name || '(unnamed)'} [${a.cls}/${a.zone}]`).join('; ') || '(none)'}`);

  const zone: WesternFrontageZone | null = westernFrontageZone(data, proj, anchors);
  if (!zone) {
    console.log('Zone: NULL (no named Airport Rd + west boundary, or neither sub-zone ≥200 m — MAH-014 derives only in the streamed world / demo for this dataset).');
    return;
  }
  if (zone.strip) {
    const [cx, cy] = zone.strip.centre;
    const ll = proj.unproject(cx, cy);
    console.log(`North strip: Airport Rd ${Math.round(zone.strip.lengthM)} m west of the boundary, depth ${zone.strip.depth} m, centre=${ll[1].toFixed(6)},${ll[0].toFixed(6)}, junctions=${zone.strip.junctions.length} [${zone.strip.junctions.slice(0, 8).map((j) => j.names.join('+') || '(unnamed)').join(' | ')}${zone.strip.junctions.length > 8 ? ' | …' : ''}]`);
  } else {
    console.log('North strip: does not derive');
  }
  if (zone.gobralya) {
    const [cx, cy] = zone.gobralya.centre;
    const ll = proj.unproject(cx, cy);
    const bend = zone.gobralya.bend ? proj.unproject(zone.gobralya.bend[0], zone.gobralya.bend[1]) : null;
    console.log(`Gobralya frontage: ${zone.gobralya.lines.length} lines / ${Math.round(zone.gobralya.lengthM)} m (north segment), band ${zone.gobralya.halfWidth} m, centre=${ll[1].toFixed(6)},${ll[0].toFixed(6)}, junctions=${zone.gobralya.junctions.length} [${zone.gobralya.junctions.slice(0, 8).map((j) => j.names.join('+') || '(unnamed)').join(' | ')}${zone.gobralya.junctions.length > 8 ? ' | …' : ''}], plots=${zone.gobralya.plots.length}, bend=${bend ? `${bend[1].toFixed(6)},${bend[0].toFixed(6)}` : 'none (straight diagonal)'}`);
  } else {
    console.log('Gobralya frontage: does not derive');
  }
  console.log(`Cricket candidate: ${zone.cricket ? `${Math.round(zone.cricket.areaM2)} m² (${zone.cricket.kind}) ${zone.cricket.w.toFixed(0)}×${zone.cricket.d.toFixed(0)} m` : '(none — no grass/field area ≥4,000 m² in the strip)'}`);
  console.log(`Warehouse anchors: ${zone.warehouses.length} — ${zone.warehouses.map((w) => `${w.w.toFixed(0)}×${w.d.toFixed(0)} m [${w.zone}]`).join('; ') || '(none)'}`);
  console.log(`Paddy areas: ${zone.paddy.length} — ${zone.paddy.map((p) => `${Math.round(p.areaM2)} m²`).join('; ') || '(none)'}`);

  let inStrip = 0, inGob = 0;
  for (const b of data.buildings) {
    const ring = b.polygon[0];
    if (!ring || ring.length === 0) continue;
    let x = 0, z = 0;
    for (const pt of ring) { const p = proj.project(pt); x += p[0]; z += p[1]; }
    x /= ring.length; z /= ring.length;
    if (inNorthStrip(x, z, zone)) inStrip++;
    else if (gobralyaDistance(x, z, zone) <= 150) inGob++;
  }
  console.log(`Buildings in the north strip: ${inStrip}; within the 150 m Gobralya band: ${inGob} (of ${data.buildings.length})`);
  console.log(`(strip band check: ${stripDistance(0, 0, zone) === Infinity ? 'centre outside' : 'centre inside'} strip bbox)`);

  const lay = westernFrontageLayout(zone);
  console.log(`Layout: shopFrontages=${lay.shopFrontages.length}; institutionFrontages=${lay.institutionFrontages.length}; simsarVilla=${lay.simsarVilla ? 'yes' : 'no'}; cricketGround=${lay.cricketGround ? `${lay.cricketGround.w.toFixed(0)}×${lay.cricketGround.d.toFixed(0)} m` : 'no'}; warehouseAprons=${lay.warehouseAprons.length}; plotWalls=${lay.plotWalls.length}; plotGates=${lay.plotGates.length}; tower=${lay.tower ? 'yes' : 'no'}; paddyPatches=${lay.paddyPatches.length}; idlerSpots=${lay.idlerSpots.length}`);
}

report('Bundled snapshot (public/snapshots/bhimdatta.json)', snapshot);
report('Demo city (src/data/demo.ts)', generateDemoCity(snapshot.bbox));
