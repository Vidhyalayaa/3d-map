// MAH-001 (Central Mahendranagar Bazaar) geographic inventory generator.
//
//   npx tsx tools/mah001-inventory.ts [snapshot.json] > inventory.json
//
// Runs the exact app pipeline (clipCityToBBox → LocalProjection →
// bazaarCentre, see src/scene/buildCity.ts) over the bundled Bhimdatta
// snapshot and emits the MAH-001 boundary, road/building/tree/POI/junction
// inventories with stable MAH001-* asset IDs, plus people/vehicle density
// evidence computed with the app's own traffic formulas. Everything is
// derived from the dataset — no coordinates are invented here; features
// the data cannot establish are reported as absent, never guessed.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import { bazaarCentre, BAZAAR_RADIUS } from '../src/scene/bazaar';
import { buildRoads } from '../src/scene/roads';
import { kindMix, roadLoad, VEHICLE_KINDS, type VehicleKind } from '../src/scene/trafficModel';

const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const data = clipCityToBBox(raw);
const proj = new LocalProjection(data.bbox);
const centre = bazaarCentre(data, proj);
if (!centre) throw new Error('no bazaar centre in dataset');
const [cx, cz] = centre;
const R = BAZAAR_RADIUS;

const distC = (x: number, z: number) => Math.hypot(x - cx, z - cz);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Vertex-average centroid of a ring, projected (same as bazaarCentre). */
function centroid(ring: LngLat[]): [number, number] {
  let x = 0, z = 0;
  for (const p of ring) { const [px, pz] = proj.project(p); x += px; z += pz; }
  return [x / ring.length, z / ring.length];
}

/** Min distance from (px,pz) to segment a→b, and the closest point. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2));
  const qx = ax + dx * t, qz = az + dz * t;
  return { d: Math.hypot(px - qx, pz - qz), qx, qz, t };
}

/** Length of segment a→b lying inside the band disc (sampled at 1 m). */
function segLenInBand(ax: number, az: number, bx: number, bz: number): number {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len));
  let inside = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    if (distC(ax + (bx - ax) * t, az + (bz - az) * t) <= R) inside++;
  }
  return (inside / steps) * len;
}

// ---------- Buildings ----------
interface BldRow {
  id: string; sourceId: string; lon: number; lat: number; areaM2: number;
  heightM: number; levels: number; levelsDerived: boolean; kind: string;
  archetype: string; roof: string; heightSource: string; footprintSource: string;
  isPart: boolean; lot: boolean; name: string | null; distM: number;
}
const buildings: BldRow[] = [];
const bldInBand = data.buildings
  .map((b) => ({ b, c: centroid(b.polygon[0]) }))
  .filter(({ c }) => distC(c[0], c[1]) <= R)
  .sort((p, q) => distC(p.c[0], p.c[1]) - distC(q.c[0], q.c[1]));
bldInBand.forEach(({ b, c }, i) => {
  const ringXZ = b.polygon[0].map((p) => proj.project(p));
  const [lon, lat] = ll(c[0], c[1]);
  buildings.push({
    id: `MAH001-BLD-${String(i + 1).padStart(3, '0')}`,
    sourceId: b.id,
    lon: r6(lon), lat: r6(lat),
    areaM2: r1(Math.abs(ringArea(ringXZ))),
    heightM: r1(b.height),
    levels: b.levels ?? Math.max(1, Math.round(b.height / LEVEL_H)),
    levelsDerived: b.levels === undefined,
    kind: b.kind,
    archetype: b.archetype ?? 'generic',
    roof: b.roof,
    heightSource: b.heightSource,
    footprintSource: b.footprintSource,
    isPart: !!b.isPart,
    lot: !!b.lot,
    name: b.name ?? null,
    distM: r1(distC(c[0], c[1])),
  });
});

// ---------- Roads ----------
interface RdRow {
  id: string; sourceId: string; name: string | null; cls: string; widthM: number;
  lanes: number; surface: string | null; lengthM: number; lengthInBandM: number;
  crossesBoundary: boolean; bridge: boolean; tunnel: boolean; layer: number;
}
const roads: RdRow[] = [];
const roadsInBand = data.roads
  .map((r) => {
    const pts = r.line.map((p) => proj.project(p));
    let minD = Infinity, len = 0, lenIn = 0, anyIn = false, anyOut = false;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      minD = Math.min(minD, segDist(cx, cz, ax, az, bx, bz).d);
      len += Math.hypot(bx - ax, bz - az);
      lenIn += segLenInBand(ax, az, bx, bz);
    }
    for (const [x, z] of pts) { if (distC(x, z) <= R) anyIn = true; else anyOut = true; }
    return { r, pts, minD, len, lenIn, crosses: anyIn && anyOut };
  })
  .filter(({ minD }) => minD <= R)
  .sort((p, q) => q.lenIn - p.lenIn);
roadsInBand.forEach(({ r, len, lenIn, crosses }, i) => {
  roads.push({
    id: `MAH001-RD-${String(i + 1).padStart(3, '0')}`,
    sourceId: r.id,
    name: r.name ?? null,
    cls: r.cls,
    widthM: r.width,
    lanes: r.lanes,
    surface: r.surface ?? null,
    lengthM: r1(len),
    lengthInBandM: r1(lenIn),
    crossesBoundary: crosses,
    bridge: r.bridge,
    tunnel: r.tunnel,
    layer: r.layer,
  });
});

// ---------- Junctions (segment-end degree, same rule as streetDetails) ----------
const nodeDegree = new Map<string, number>();
const nodePos = new Map<string, [number, number]>();
const nodeRoads = new Map<string, Set<string>>();
const nodeKey = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
for (const { r, pts } of roadsInBand) {
  pts.forEach(([x, z], i) => {
    const k = nodeKey(x, z);
    nodeDegree.set(k, (nodeDegree.get(k) ?? 0) + (i === 0 || i === pts.length - 1 ? 1 : 2));
    nodePos.set(k, [x, z]);
    if (!nodeRoads.has(k)) nodeRoads.set(k, new Set());
    nodeRoads.get(k)!.add(r.name ?? r.cls);
  });
}
const junctions = [...nodeDegree.entries()]
  .filter(([k, d]) => d >= 3 && distC(nodePos.get(k)![0], nodePos.get(k)![1]) <= R)
  .map(([k, d]) => ({ k, d, p: nodePos.get(k)! }))
  .sort((a, b) => b.d - a.d)
  .map(({ k, d, p }, i) => {
    const [lon, lat] = ll(p[0], p[1]);
    return {
      id: `MAH001-JN-${String(i + 1).padStart(3, '0')}`,
      lon: r6(lon), lat: r6(lat), degree: d,
      roads: [...(nodeRoads.get(k) ?? [])].sort(),
    };
  });

// ---------- Trees / POIs / areas / waterways ----------
const trees = data.trees
  .map((t) => ({ t, p: proj.project(t) }))
  .filter(({ p }) => distC(p[0], p[1]) <= R)
  .sort((a, b) => distC(a.p[0], a.p[1]) - distC(b.p[0], b.p[1]))
  .map(({ t }, i) => ({ id: `MAH001-TR-${String(i + 1).padStart(3, '0')}`, lon: r6(t[0]), lat: r6(t[1]) }));

const pois = data.pois.map((p) => {
  const [x, z] = proj.project(p.pos);
  return { id: p.id, name: p.name, kind: p.kind, lon: r6(p.pos[0]), lat: r6(p.pos[1]), distM: r1(distC(x, z)), inBand: distC(x, z) <= R };
});

const areas = data.areas
  .map((a) => ({ a, c: centroid(a.polygon[0]) }))
  .filter(({ c }) => distC(c[0], c[1]) <= R)
  .map(({ a }) => ({ id: a.id, kind: a.kind, sub: a.sub ?? null }));

// Waterways: measured on the RAW snapshot (clipCityToBBox drops features
// wholly outside the bbox — all three snapshot waterways sit east of it).
const waterways = raw.waterways.map((w) => {
  const pts = w.line.map((p) => proj.project(p));
  let minD = Infinity;
  for (let i = 1; i < pts.length; i++) minD = Math.min(minD, segDist(cx, cz, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]).d);
  const inBbox = w.line.some(([lon, lat]) => lon >= data.bbox.west && lon <= data.bbox.east && lat >= data.bbox.south && lat <= data.bbox.north);
  return { id: w.id, widthM: w.width, nearestM: r1(minD), insideSnapshotBbox: inBbox };
});

// ---------- Boundary extremes ----------
const circlePts = {
  north: ll(cx, cz - R), south: ll(cx, cz + R), east: ll(cx + R, cz), west: ll(cx - R, cz),
};
let fN = -Infinity, fS = Infinity, fE = -Infinity, fW = Infinity;
for (const { c } of bldInBand) {
  const [lon, lat] = ll(c[0], c[1]);
  fN = Math.max(fN, lat); fS = Math.min(fS, lat); fE = Math.max(fE, lon); fW = Math.min(fW, lon);
}
for (const { pts } of roadsInBand) {
  for (const [x, z] of pts) {
    if (distC(x, z) > R) continue;
    const [lon, lat] = ll(x, z);
    fN = Math.max(fN, lat); fS = Math.min(fS, lat); fE = Math.max(fE, lon); fW = Math.min(fW, lon);
  }
}

// ---------- People / vehicle evidence (app formulas, snapshot attractors) ----------
const built = buildRoads(data.roads, data.rails, proj, centre, null, null, null, null);
const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'residential']);
const attractors = data.pois
  .filter((p) => /market|school|college|university|hospital|place_of_worship|stadium/.test(p.kind))
  .map((p) => proj.project(p.pos));
// Boost per path, exactly as Traffic does (attractors + major-road junctions).
const endKey = (p: [number, number]) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
const major = new Set<string>();
for (const p of built.paths) if (['motorway', 'primary', 'secondary'].includes(p.road.cls)) for (const pt of [p.pts[0], p.pts[p.pts.length - 1]]) major.add(endKey(pt));
const boostOf = (p: (typeof built.paths)[number]) => {
  const mid = p.pts[Math.floor(p.pts.length / 2)];
  let b = 1;
  for (const [ax, az] of attractors) if (Math.hypot(ax - mid[0], az - mid[1]) < 160) b += 0.12;
  if (major.has(endKey(p.pts[0])) || major.has(endKey(p.pts[p.pts.length - 1]))) b += 0.12;
  // MAH-001 deep pass (traffic.ts): bazaar-band streets carry market-level load.
  if (distC(mid[0], mid[1]) <= R) b += 0.24;
  return Math.min(1.5, b);
};
const pathInBand = (p: (typeof built.paths)[number]) => {
  let lenIn = 0;
  for (let i = 1; i < p.pts.length; i++) lenIn += segLenInBand(p.pts[i - 1][0], p.pts[i - 1][1], p.pts[i][0], p.pts[i][1]);
  return lenIn;
};
let walkLenInBand = 0, expectedWalkers = 0, drivableLenInBand = 0;
const expectedVehicles: Record<VehicleKind, number> = { moto: 0, car: 0, bus: 0, truck: 0, bicycle: 0, tempu: 0 };
for (const p of built.paths) {
  const lenIn = pathInBand(p);
  if (lenIn <= 0) continue;
  const boost = boostOf(p);
  if ((SIDEWALK.has(p.road.cls) || p.road.cls === 'path') && p.length > 10 && !p.heights.some((h) => Math.abs(h) > 0.8)) {
    walkLenInBand += lenIn;
    // MAH-001 deep pass (traffic.ts): band pedestrian want ×1.8.
    const bandMult = distC(p.pts[Math.floor(p.pts.length / 2)][0], p.pts[Math.floor(p.pts.length / 2)][1]) <= R ? 1.8 : 1;
    expectedWalkers += (lenIn / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * boost * boost * bandMult;
  }
  if (p.road.cls !== 'path') {
    drivableLenInBand += lenIn;
    let best = 0;
    for (const h of [7.6, 17.8]) best = Math.max(best, roadLoad(p.road.cls, h, boost).density);
    const total = (best * Math.max(1, p.road.lanes) * lenIn) / 1000;
    const mix = kindMix(p.road.cls);
    for (const k of VEHICLE_KINDS) expectedVehicles[k] += total * mix[k];
  }
}
// Building frontage distance: min distance from each band building's ring
// vertices to the nearest road centreline in band (walker lateral is
// width/2 + 0.7…1.8 m; compare against this to judge clipping risk).
const roadSegs: [number, number, number, number][] = [];
for (const { pts } of roadsInBand) for (let i = 1; i < pts.length; i++) roadSegs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
const frontDists: number[] = [];
for (const { b } of bldInBand) {
  let best = Infinity;
  for (const p of b.polygon[0]) {
    const [x, z] = proj.project(p);
    for (const [ax, az, bx, bz] of roadSegs) best = Math.min(best, segDist(x, z, ax, az, bx, bz).d);
  }
  frontDists.push(best);
}
frontDists.sort((a, b) => a - b);
const pct = (arr: number[], q: number) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];

// PeopleManager street-route eligibility (park-anchored cast): roads ≥120 m,
// midpoint within 320 m of the star-plaza centre, outside the park ring.
const plaza = data.areas.find((a) => a.id === 'manual/star-plaza');
let parkCast: Record<string, unknown> = { starPlazaPresent: !!plaza };
if (plaza) {
  const pc = proj.project(plaza.polygon[0][0]);
  const eligible = built.paths.filter((p) => p.road.cls !== 'path' && p.length >= 120
    && Math.hypot(p.pts[Math.floor(p.pts.length / 2)][0] - pc[0], p.pts[Math.floor(p.pts.length / 2)][1] - pc[1]) < 320);
  const touchingBand = eligible.filter((p) => pathInBand(p) > 0);
  const first4 = eligible.slice(0, 4);
  // MAH-001 deep pass (people.ts): band-touching routes sort first.
  const bandFirst4 = [...eligible]
    .sort((p1, p2) => Number(pathInBand(p2) > 0) - Number(pathInBand(p1) > 0))
    .slice(0, 4);
  parkCast = {
    starPlazaPresent: true,
    parkCentreLonLat: ll(pc[0], pc[1]).map(r6),
    bazaarToParkM: r1(Math.hypot(cx - pc[0], cz - pc[1])),
    eligibleStreetRoutes: eligible.length,
    eligibleRoutesTouchingBand: touchingBand.length,
    firstFourRoutesTouchBandDataOrder: first4.filter((p) => pathInBand(p) > 0).length,
    firstFourRoutesTouchBandBandPreferred: bandFirst4.filter((p) => pathInBand(p) > 0).length,
    note: 'PeopleManager takes at most 4 street routes; MAH-001 sorts bazaar-touching routes first. Park routes are separate.',
  };
}

// ---------- Camera waypoints (from data) ----------
const galliRoad = roadsInBand
  .filter(({ r }) => r.name && /सडक\s*[०-९0-9]|street[-\s]*[0-9]|galli/i.test(r.name))
  .sort((a, b) => b.lenIn - a.lenIn)[0];
const waypoints: Record<string, unknown>[] = [];
{
  const [lon, lat] = ll(cx, cz);
  waypoints.push({ id: 'MAH001-CAM-01', kind: 'aerial', lon: r6(lon), lat: r6(lat), heightM: 180, note: 'Band centre, looking down/north over the galli grid.' });
  const [lon2, lat2] = ll(cx + 90, cz + 90);
  waypoints.push({ id: 'MAH001-CAM-02', kind: 'aerial', lon: r6(lon2), lat: r6(lat2), heightM: 90, note: 'SE quadrant oblique toward centre (golden-hour approach).' });
}
if (galliRoad) {
  const pts = galliRoad.pts;
  const mid = pts[Math.floor(pts.length / 2)];
  const [lon, lat] = ll(mid[0], mid[1]);
  waypoints.push({ id: 'MAH001-CAM-03', kind: 'street', lon: r6(lon), lat: r6(lat), heightM: 1.7, note: `Street level on ${galliRoad.r.name} (galli), walk third-person.` });
  const end = pts[pts.length - 1];
  const [lon3, lat3] = ll(end[0], end[1]);
  waypoints.push({ id: 'MAH001-CAM-04', kind: 'street', lon: r6(lon3), lat: r6(lat3), heightM: 1.7, note: `End of ${galliRoad.r.name} segment, junction approach.` });
}
if (junctions.length) {
  // Busiest junction, but not the same spot as CAM-03/04 when avoidable.
  const taken = new Set(waypoints.map((w) => `${w.lon},${w.lat}`));
  const j = junctions.find((jn) => !taken.has(`${jn.lon},${jn.lat}`)) ?? junctions[0];
  waypoints.push({ id: 'MAH001-CAM-05', kind: 'street', lon: j.lon, lat: j.lat, heightM: 2.5, note: `Junction ${j.id} (degree ${j.degree}: ${j.roads.join(', ')}).` });
}
{
  const [lon, lat] = ll(cx - 110, cz - 40);
  waypoints.push({ id: 'MAH001-CAM-06', kind: 'aerial', lon: r6(lon), lat: r6(lat), heightM: 60, note: 'West edge oblique toward centre (night approach over lit gallis).' });
}

// ---------- Summary stats ----------
const byKind = (rows: { kind: string }[]) => rows.reduce<Record<string, number>>((m, r) => ((m[r.kind] = (m[r.kind] ?? 0) + 1), m), {});
const byArch = buildings.reduce<Record<string, number>>((m, r) => ((m[r.archetype] = (m[r.archetype] ?? 0) + 1), m), {});
const byRoof = buildings.reduce<Record<string, number>>((m, r) => ((m[r.roof] = (m[r.roof] ?? 0) + 1), m), {});
const byHeightSrc = buildings.reduce<Record<string, number>>((m, r) => ((m[r.heightSource] = (m[r.heightSource] ?? 0) + 1), m), {});
const namedRoads = [...new Set(roads.map((r) => r.name).filter(Boolean))].sort();

const out = {
  generatedFrom: file,
  snapshotBbox: data.bbox,
  snapshotSource: data.source,
  band: {
    centreXZ: [r2(cx), r2(cz)],
    centreLonLat: ll(cx, cz).map(r6),
    radiusM: R,
    circleExtremes: { north: circlePts.north.map(r6), south: circlePts.south.map(r6), east: circlePts.east.map(r6), west: circlePts.west.map(r6) },
    featureExtremes: { north: r6(fN), south: r6(fS), east: r6(fE), west: r6(fW) },
  },
  counts: {
    buildings: buildings.length,
    roads: roads.length,
    roadLengthInBandM: r1(roads.reduce((s, r) => s + r.lengthInBandM, 0)),
    trees: trees.length,
    junctions: junctions.length,
    poisInBand: pois.filter((p) => p.inBand).length,
    areas: areas.length,
  },
  buildingStats: { byKind: byKind(buildings), byArchetype: byArch, byRoof, byHeightSource: byHeightSrc, named: buildings.filter((b) => b.name).length },
  namedRoads,
  peopleVehicles: {
    walkableLengthInBandM: r1(walkLenInBand),
    expectedWalkersInBand: r1(expectedWalkers),
    drivableLengthInBandM: r1(drivableLenInBand),
    expectedVehiclesInBand: Object.fromEntries(Object.entries(expectedVehicles).map(([k, v]) => [k, r1(v)])),
    attractorsInSnapshot: attractors.length,
    frontageDistM: { min: r2(frontDists[0]), p25: r2(pct(frontDists, 0.25)), median: r2(pct(frontDists, 0.5)), p75: r2(pct(frontDists, 0.75)), max: r2(frontDists[frontDists.length - 1]) },
    parkCast,
  },
  roads,
  buildings,
  junctions,
  trees,
  pois,
  areas,
  waterways,
  waypoints,
};
process.stdout.write(JSON.stringify(out, null, 1));
