// MAH-013 snapshot/demo inventory probe (see MAH-013-GEOGRAPHIC-REFERENCE.md).
// Prints, for the bundled Bhimdatta snapshot AND the demo city: the named
// boundary roads (Sadak 5/Campus, Airport, Eye Marg, Shalghadi), the two
// blocks' lanes (kept separate), corner-shop anchors, the derived zones
// (lanes, lengths, junctions, plots), vacant west areas, the construction
// spot, buildings inside either 40 m band, and the parametric layout. Run:
//   npx tsx tools/mah013-inventory.ts
// (tsx ships with the repo dev dependencies; the script only reads data —
// no hardcoded coordinates anywhere; zones come from residentialBlocks.ts.)
import { readFileSync } from 'node:fs';
import { generateDemoCity } from '../src/data/demo';
import { LocalProjection } from '../src/geo/projection';
import {
  blockDistance,
  classifyBoundaryRoad,
  residentialBlockAnchors,
  residentialBlockLayout,
  residentialBlockZone,
  type ResidentialBlockZone,
} from '../src/scene/residentialBlocks';
import type { CityData } from '../src/data/types';

const snapshot: CityData = JSON.parse(readFileSync(new URL('../public/snapshots/bhimdatta.json', import.meta.url), 'utf8'));

function report(label: string, data: CityData): void {
  const proj = new LocalProjection(data.bbox);
  const anchors = residentialBlockAnchors(data, proj);
  console.log(`\n=== ${label} ===`);
  console.log(`bbox: south=${data.bbox.south} west=${data.bbox.west} north=${data.bbox.north} east=${data.bbox.east}`);
  console.log(`buildings: ${data.buildings.length}, roads: ${data.roads.length}, POIs: ${data.pois.length}, areas: ${data.areas.length}`);

  const boundaryNames = new Map<string, Map<string, number>>();
  for (const r of data.roads) {
    const cls = classifyBoundaryRoad(r.name);
    if (!cls) continue;
    let m = boundaryNames.get(cls);
    if (!m) boundaryNames.set(cls, (m = new Map()));
    m.set(r.name ?? '(unnamed)', (m.get(r.name ?? '(unnamed)') ?? 0) + 1);
  }
  for (const [cls, m] of boundaryNames) {
    console.log(`Boundary ${cls}: ${[...m.entries()].map(([n, c]) => `${n}×${c}`).join(', ')}`);
  }
  const laneTotal = (lanes: typeof anchors.west) => Math.round(lanes.reduce((s, l) => s + l.lengthM, 0));
  console.log(`Anchors: west ${anchors.west.length} lanes / ${laneTotal(anchors.west)} m (named: ${anchors.west.filter((l) => l.name).map((l) => l.name).join(', ') || 'none'}); south ${anchors.south.length} lanes / ${laneTotal(anchors.south)} m (named: ${anchors.south.filter((l) => l.name).map((l) => l.name).join(', ') || 'none'})`);
  console.log(`Corner-shop anchors (main-road edges only): ${anchors.shops.length} — ${anchors.shops.map((s) => `${s.name || '(unnamed)'} [${s.block}]`).join('; ') || '(none)'}`);

  const zone: ResidentialBlockZone | null = residentialBlockZone(data, proj, anchors);
  if (!zone) {
    console.log('Zone: NULL (no named boundaries or no block ≥200 m of lanes — MAH-013 derives only in the streamed world / demo for this dataset).');
    return;
  }
  for (const [key, bz] of [['West block', zone.west], ['South block', zone.south]] as const) {
    if (!bz) { console.log(`${key}: does not derive`); continue; }
    const [cx, cy] = bz.centre;
    const ll = proj.unproject(cx, cy);
    console.log(`${key}: ${bz.lines.length} lanes, ${Math.round(bz.lengthM)} m, band ±${bz.halfWidth} m, centre=${ll[1].toFixed(6)},${ll[0].toFixed(6)}, junctions=${bz.junctions.length} [${bz.junctions.slice(0, 8).map((j) => j.names.join('+') || '(unnamed)').join(' | ')}${bz.junctions.length > 8 ? ' | …' : ''}], plots=${bz.plots.length}`);
  }
  console.log(`Vacant west areas: ${zone.vacantWest.length} — ${zone.vacantWest.map((v) => `${Math.round(v.areaM2)} m² (${v.kind})`).join('; ') || '(none)'}`);
  console.log(`Construction spot: ${zone.construction ? `${zone.construction.w.toFixed(0)}×${zone.construction.d.toFixed(0)} m @ ${zone.construction.x.toFixed(0)},${zone.construction.z.toFixed(0)}` : '(none — no construction-tagged building and no vacant west area)'}`);

  let inBand = 0;
  for (const b of data.buildings) {
    const ring = b.polygon[0];
    if (!ring || ring.length === 0) continue;
    let x = 0, z = 0;
    for (const pt of ring) { const p = proj.project(pt); x += p[0]; z += p[1]; }
    x /= ring.length; z /= ring.length;
    const d = Math.min(blockDistance(x, z, zone.west), blockDistance(x, z, zone.south));
    if (d <= 40) inBand++;
  }
  console.log(`Buildings within either 40 m band: ${inBand} (of ${data.buildings.length})`);

  const lay = residentialBlockLayout(zone);
  console.log(`Layout: plotWalls=${lay.plotWalls.length}; plotGates=${lay.plotGates.length}; waterTanks=${lay.waterTanks.length}; cornerShops=${lay.cornerShops.length}; unfinishedFrame=${lay.unfinishedFrame ? 'yes' : 'no'}; vacantPlots=${lay.vacantPlots.length}; idlerSpots=${lay.idlerSpots.length}`);
}

report('Bundled snapshot (public/snapshots/bhimdatta.json)', snapshot);
report('Demo city (src/data/demo.ts)', generateDemoCity(snapshot.bbox));
