// MAH-016 snapshot/demo inventory probe (see MAH-016-GEOGRAPHIC-REFERENCE.md).
// Prints, for the bundled Bhimdatta snapshot AND the demo city: river-class
// waterways (width >= 20 m), bridge-flagged roads near a river, geometric
// road x river crossings, riverside roads, data sand areas, named riverfront
// POIs, the derived riverfront zone (centre, kind, bridge line, river,
// riverside roads) and the parametric layout. Run:
//   npx tsx tools/mah016-inventory.ts
// (tsx ships with the repo dev dependencies; the script only reads data —
// no hardcoded coordinates anywhere; zones come from mahakaliRiverfront.ts.)
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import {
  inRiverfront,
  mahakaliRiverfrontAnchors,
  mahakaliRiverfrontLayout,
  mahakaliRiverfrontZone,
  type RiverfrontZone,
} from '../src/scene/mahakaliRiverfront';
import type { CityData } from '../src/data/types';

const snapshot: CityData = JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json', import.meta.url), 'utf8'));

function report(label: string, data: CityData): void {
  const proj = new LocalProjection(data.bbox);
  const anchors = mahakaliRiverfrontAnchors(data, proj);
  console.log(`\n=== ${label} ===`);
  console.log(`bbox: south=${data.bbox.south} west=${data.bbox.west} north=${data.bbox.north} east=${data.bbox.east}`);
  console.log(`buildings: ${data.buildings.length}, roads: ${data.roads.length}, POIs: ${data.pois.length}, areas: ${data.areas.length}, waterways: ${data.waterways.length}, trees: ${data.trees.length}`);

  const lineLen = (l: [number, number][]) => Math.round(l.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : t), 0));
  console.log(`River-class waterways (width>=20): ${anchors.rivers.length} [${anchors.rivers.map((l, i) => `${lineLen(l)} m w=${anchors.riverWidths[i]}`).join('; ') || '(none)'}]`);
  console.log(`Bridge-flagged roads near a river: ${anchors.bridges.length} [${anchors.bridges.map((b) => `${b.name || '(unnamed)'}<${b.cls}> ${lineLen(b.line)} m w=${b.width}`).join(' | ') || '(none)'}]`);
  console.log(`Road x river crossings: ${anchors.crossings.length} [${anchors.crossings.map((c) => `${c.name || '(unnamed)'}<${c.cls}> ${lineLen(c.line)} m`).join(' | ') || '(none)'}]`);
  console.log(`Riverside roads: ${anchors.riversideRoads.length} [${anchors.riversideRoads.map((r) => `${r.name || '(unnamed)'}<${r.cls}>`).join(' | ') || '(none)'}]`);
  console.log(`Data sand areas near river: ${anchors.sandAreas.length}`);
  console.log(`Named riverfront POIs: ${anchors.frontagePois.length} — ${anchors.frontagePois.map((p) => `${p.name || '(unnamed)'} [${p.kind}]`).join('; ') || '(none)'}`);

  const zone: RiverfrontZone | null = mahakaliRiverfrontZone(data, proj, anchors);
  if (!zone) {
    console.log('Zone: NULL (no river-class waterway crossing — MAH-016 derives only in the streamed world / demo for this dataset; the snapshot stops far east of the Mahakali).');
    return;
  }
  const c = proj.unproject(zone.centre[0], zone.centre[1]);
  console.log(`Zone centre: ${c[1].toFixed(6)},${c[0].toFixed(6)} radius=${zone.radius} m kind=${zone.kind}`);
  console.log(`Bridge: name=${zone.bridgeName || '(unnamed — never invented)'} cls=${zone.bridgeCls} width=${zone.bridgeWidth} m length=${Math.round(zone.bridgeLength)} m clippedPoints=${zone.bridgeLine.length}`);
  console.log(`River: ${zone.river.length} points in range, data width=${zone.riverWidth} m`);
  console.log(`Riverside roads in disc: ${zone.riversideRoads.length} [${zone.riversideRoads.map((r) => `${r.name || '(unnamed)'}<${r.cls}> ${lineLen(r.line)} m`).join(' | ') || '(none)'}]`);
  console.log(`Sand areas in disc: ${zone.sandAreas.length}; frontage POIs in disc: ${zone.frontagePois.length}`);

  let inDisc = 0;
  for (const bld of data.buildings) {
    const ring = bld.polygon[0];
    if (!ring || ring.length === 0) continue;
    let x = 0, z = 0;
    for (const pt of ring) { const p = proj.project(pt); x += p[0]; z += p[1]; }
    x /= ring.length; z /= ring.length;
    if (inRiverfront(x, z, zone)) inDisc++;
  }
  console.log(`Buildings in disc: ${inDisc} (of ${data.buildings.length})`);

  const lay = mahakaliRiverfrontLayout(zone);
  console.log(`Layout: piers=${lay.piers.length}; pylons=${lay.pylons.length}; cables=${lay.cables.length}; anchorBlocks=${lay.anchorBlocks.length}; parapets=${lay.parapets.length}; groynes=${lay.groynes.length}; bankStones=${lay.bankStones.length}; sandStones=${lay.sandStones.length}; directionSign=${lay.directionSign ? 'yes' : 'no'}; routeMarkers=${lay.routeMarkers.length}; planting=${lay.planting.length}; cornerTrees=${lay.cornerTrees.length}; idlerSpots=${lay.idlerSpots.length}`);
}

report('Bundled snapshot (public/snapshots/bhimdatta.json)', snapshot);
report('Demo city (src/data/demo.ts)', generateDemoCity(snapshot.bbox));
