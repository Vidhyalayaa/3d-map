// MAH-015 snapshot/demo inventory probe (see MAH-015-GEOGRAPHIC-REFERENCE.md).
// Prints, for the bundled Bhimdatta snapshot AND the demo city: the Mahendra
// Highway lines, bridge-flagged Mahendra segments, waterway lines, single-n
// Madan Chowk POIs (never double-n Madann), the derived canal-bridge zone
// (centre, bridge segment, canal, side-arm junctions, frontage POIs),
// buildings inside the disc, and the parametric layout. Run:
//   npx tsx tools/mah015-inventory.ts
// (tsx ships with the repo dev dependencies; the script only reads data —
// no hardcoded coordinates anywhere; zones come from madanChowk.ts.)
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import {
  inMadanChowk,
  madanChowkAnchors,
  madanChowkLayout,
  madanChowkZone,
  type MadanZone,
} from '../src/scene/madanChowk';
import type { CityData } from '../src/data/types';

const snapshot: CityData = JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json', import.meta.url), 'utf8'));

function report(label: string, data: CityData): void {
  const proj = new LocalProjection(data.bbox);
  const anchors = madanChowkAnchors(data, proj);
  console.log(`\n=== ${label} ===`);
  console.log(`bbox: south=${data.bbox.south} west=${data.bbox.west} north=${data.bbox.north} east=${data.bbox.east}`);
  console.log(`buildings: ${data.buildings.length}, roads: ${data.roads.length}, POIs: ${data.pois.length}, areas: ${data.areas.length}, waterways: ${data.waterways.length}`);

  const lineTotal = (lines: typeof anchors.highway) => Math.round(lines.reduce((s, l) => s + l.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : t), 0), 0));
  console.log(`Mahendra Highway lines: ${anchors.highway.length} / ${lineTotal(anchors.highway)} m`);
  console.log(`Bridge-flagged Mahendra segments: ${anchors.bridgeSegs.length}`);
  console.log(`Waterway lines: ${anchors.waterways.length} / ${lineTotal(anchors.waterways)} m`);
  console.log(`Single-n Madan Chowk POIs: ${anchors.madanPois.length} — ${anchors.madanPois.map((p) => p.name).join('; ') || '(none — name UNVERIFIED at NH01, zone anchors on the bridge form)'}`);

  const zone: MadanZone | null = madanChowkZone(data, proj, anchors);
  if (!zone) {
    console.log('Zone: NULL (no Mahendra-named highway, or no canal-bridge candidate with a side arm — MAH-015 derives only in the streamed world / demo for this dataset).');
    return;
  }
  const c = proj.unproject(zone.centre[0], zone.centre[1]);
  const a = proj.unproject(zone.bridgeA[0], zone.bridgeA[1]);
  const b = proj.unproject(zone.bridgeB[0], zone.bridgeB[1]);
  const bridgeLen = Math.hypot(zone.bridgeB[0] - zone.bridgeA[0], zone.bridgeB[1] - zone.bridgeA[1]);
  console.log(`Zone centre: ${c[1].toFixed(6)},${c[0].toFixed(6)} radius=${zone.radius} m bridgeFlagged=${zone.bridgeFlagged}`);
  console.log(`Bridge segment: ${a[1].toFixed(6)},${a[0].toFixed(6)} -> ${b[1].toFixed(6)},${b[0].toFixed(6)} len=${bridgeLen.toFixed(0)} m width=${zone.bridgeWidth} m`);
  console.log(`Canal: ${zone.canal.length} points in range, data width=${zone.canalWidth} m`);
  console.log(`Side-arm junctions: ${zone.arms.length} [${zone.arms.map((arm) => `${arm.names.join('+') || '(unnamed)'}<${arm.classes.join('/')}>`).join(' | ')}]`);
  console.log(`Frontage POIs in disc: ${zone.frontagePois.length} — ${zone.frontagePois.map((p) => `${p.name || '(unnamed)'} [${p.kind}]`).join('; ') || '(none)'}`);

  let inDisc = 0;
  for (const bld of data.buildings) {
    const ring = bld.polygon[0];
    if (!ring || ring.length === 0) continue;
    let x = 0, z = 0;
    for (const pt of ring) { const p = proj.project(pt); x += p[0]; z += p[1]; }
    x /= ring.length; z /= ring.length;
    if (inMadanChowk(x, z, zone)) inDisc++;
  }
  console.log(`Buildings in disc: ${inDisc} (of ${data.buildings.length})`);

  const lay = madanChowkLayout(zone);
  console.log(`Layout: parapets=${lay.parapets.length}; wingWalls=${lay.wingWalls.length}; kerbBlocks=${lay.kerbBlocks.length}; directionSign=yes; routeMarkers=${lay.routeMarkers.length}; floodlight=yes; apron=${lay.apron.w}x${lay.apron.d} m; timberPiles=${lay.timberPiles.length}; bankStones=${lay.bankStones.length}; bankPlanting=${lay.bankPlanting.length}; vergePlanting=${lay.vergePlanting.length}; cornerTrees=${lay.cornerTrees.length}; idlerSpots=${lay.idlerSpots.length}`);
}

report('Bundled snapshot (public/snapshots/bhimdatta.json)', snapshot);
report('Demo city (src/data/demo.ts)', generateDemoCity(snapshot.bbox));
