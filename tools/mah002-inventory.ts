// MAH-002 (Planned Market Lanes) geographic inventory generator.
//
//   npx tsx tools/mah002-inventory.ts [snapshot.json] > inventory.json
//
// Runs the exact app pipeline (clipCityToBBox → LocalProjection →
// bazaarCentre → marketLanesZone, see src/scene/buildCity.ts) over the
// bundled Bhimdatta snapshot and emits the MAH-002 zone (grid rectangle
// minus the MAH-001 bazaar disc), road/building/tree/POI/junction
// inventories with stable MAH002-* asset IDs, the boundary-ownership
// record vs MAH-001 (every road/building crossing the disc boundary,
// with 1 m-sampled owner runs), plus people/vehicle density evidence
// computed with the app's own traffic formulas. Everything is derived
// from the dataset — no coordinates are invented here; features the
// data cannot establish are reported as absent, never guessed.
import { readFileSync } from 'node:fs';
import { clipCityToBBox } from '../src/data/clip';
import { LEVEL_H } from '../src/data/buildings';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection, ringArea } from '../src/geo/projection';
import { bazaarCentre, BAZAAR_RADIUS, inBazaar } from '../src/scene/bazaar';
import { inMarketLanes, inMarketLanesRect, laneNumber, marketLanesZone } from '../src/scene/marketLanes';
import { buildRoads } from '../src/scene/roads';
import { kindMix, roadLoad, VEHICLE_KINDS, type VehicleKind } from '../src/scene/trafficModel';

const file = process.argv[2] ?? 'public/snapshots/bhimdatta.json';
const raw = JSON.parse(readFileSync(file, 'utf8')) as CityData;
const data = clipCityToBBox(raw);
const proj = new LocalProjection(data.bbox);
const centre = bazaarCentre(data, proj);
if (!centre) throw new Error('no bazaar centre in dataset');
const zone = marketLanesZone(data, proj, centre);
if (!zone) throw new Error('no market lanes zone in dataset');
const [cx, cz] = centre;
const R = BAZAAR_RADIUS;

const distC = (x: number, z: number) => Math.hypot(x - cx, z - cz);
const ll = (x: number, z: number): LngLat => proj.unproject(x, z);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Owner = 'MAH-001' | 'MAH-002' | 'outside';
const ownerOf = (x: number, z: number): Owner =>
  inBazaar(x, z, centre) ? 'MAH-001' : inMarketLanes(x, z, zone, centre) ? 'MAH-002' : 'outside';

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

/** Owner runs along segment a→b, sampled at 1 m: [{owner, fromM, toM}] in segment-local metres. */
function segOwnerRuns(ax: number, az: number, bx: number, bz: number): { owner: Owner; fromM: number; toM: number }[] {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len));
  const runs: { owner: Owner; fromM: number; toM: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const o = ownerOf(ax + (bx - ax) * t, az + (bz - az) * t);
    const from = (i / steps) * len, to = ((i + 1) / steps) * len;
    const last = runs[runs.length - 1];
    if (last && last.owner === o) last.toM = to;
    else runs.push({ owner: o, fromM: from, toM: to });
  }
  return runs;
}

/** Length of segment a→b owned by `owner` (1 m sampling). */
function segLenOwned(ax: number, az: number, bx: number, bz: number, owner: Owner): number {
  return segOwnerRuns(ax, az, bx, bz).filter((r) => r.owner === owner).reduce((s, r) => s + (r.toM - r.fromM), 0);
}

// ---------- Roads (computed first: building shopfront signal needs them) ----------
interface RdRow {
  id: string; sourceId: string; name: string | null; lane: number | null; cls: string;
  widthM: number; lanes: number; surface: string | null; lengthM: number;
  lengthInRectM: number; lengthMAH001M: number; lengthMAH002M: number;
  owner: Owner | 'crossing'; bridge: boolean; tunnel: boolean; layer: number;
}
const roads: RdRow[] = [];
const roadSegs: [number, number, number, number][] = [];
const crossingRoads: Record<string, unknown>[] = [];
const roadsInRect = data.roads
  .map((r) => {
    const pts = r.line.map((p) => proj.project(p));
    let len = 0, lenRect = 0, len1 = 0, len2 = 0;
    const runs: { owner: Owner; fromM: number; toM: number }[] = [];
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const segLen = Math.hypot(bx - ax, bz - az);
      len += segLen;
      len1 += segLenOwned(ax, az, bx, bz, 'MAH-001');
      len2 += segLenOwned(ax, az, bx, bz, 'MAH-002');
      lenRect += segOwnerRuns(ax, az, bx, bz).filter((x) => x.owner !== 'outside').reduce((s, x) => s + (x.toM - x.fromM), 0);
      for (const run of segOwnerRuns(ax, az, bx, bz)) {
        const last = runs[runs.length - 1];
        if (last && last.owner === run.owner && Math.abs(last.toM - (acc + run.fromM)) < 1e-6) last.toM = acc + run.toM;
        else runs.push({ owner: run.owner, fromM: acc + run.fromM, toM: acc + run.toM });
      }
      acc += segLen;
    }
    return { r, pts, len, lenRect, len1, len2, runs };
  })
  .filter(({ lenRect }) => lenRect > 0)
  .sort((p, q) => q.len2 - p.len2);
roadsInRect.forEach(({ r, pts, len, lenRect, len1, len2, runs }, i) => {
  const id = `MAH002-RD-${String(i + 1).padStart(3, '0')}`;
  const owners = new Set(runs.map((x) => x.owner));
  const owner: Owner | 'crossing' = owners.size === 1 ? runs[0].owner : 'crossing';
  roads.push({
    id,
    sourceId: r.id,
    name: r.name ?? null,
    lane: laneNumber(r.name),
    cls: r.cls,
    widthM: r.width,
    lanes: r.lanes,
    surface: r.surface ?? null,
    lengthM: r1(len),
    lengthInRectM: r1(lenRect),
    lengthMAH001M: r1(len1),
    lengthMAH002M: r1(len2),
    owner,
    bridge: r.bridge,
    tunnel: r.tunnel,
    layer: r.layer,
  });
  for (let j = 1; j < pts.length; j++) roadSegs.push([pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]]);
  if (len1 > 0 && len2 > 0) {
    crossingRoads.push({
      id, sourceId: r.id, name: r.name ?? null,
      lengthMAH001M: r1(len1), lengthMAH002M: r1(len2),
      ownerRuns: runs.map((x) => ({ owner: x.owner, fromM: r1(x.fromM), toM: r1(x.toM) })),
      note: 'Runs are 1 m-sampled along the centreline from the first vertex. The MAH-001/MAH-002 split point is where the centreline crosses the 150 m disc boundary.',
    });
  }
});

// ---------- Buildings ----------
interface BldRow {
  id: string; sourceId: string; lon: number; lat: number; areaM2: number;
  heightM: number; levels: number; levelsDerived: boolean; kind: string;
  archetype: string; roof: string; heightSource: string; footprintSource: string;
  isPart: boolean; lot: boolean; name: string | null; distToCentreM: number;
  shopfrontSignal: boolean; nearestRoadM: number; crossesDiscBoundary: boolean;
}
const buildings: BldRow[] = [];
const crossingBuildings: Record<string, unknown>[] = [];
let discBuildings = 0;
const bldClassified = data.buildings.map((b) => {
  const c = centroid(b.polygon[0]);
  const ringXZ = b.polygon[0].map((p) => proj.project(p));
  const anyInDisc = ringXZ.some(([x, z]) => inBazaar(x, z, centre));
  const anyOutDisc = ringXZ.some(([x, z]) => !inBazaar(x, z, centre));
  const anyInRect = ringXZ.some(([x, z]) => inMarketLanesRect(x, z, zone));
  return { b, c, ringXZ, owner: ownerOf(c[0], c[1]), crosses: anyInDisc && anyOutDisc && anyInRect };
});
for (const { owner } of bldClassified) if (owner === 'MAH-001') discBuildings++;
const bldInZone = bldClassified
  .filter(({ owner }) => owner === 'MAH-002')
  .sort((p, q) => distC(p.c[0], p.c[1]) - distC(q.c[0], q.c[1]));
bldInZone.forEach(({ b, c, ringXZ, crosses }, i) => {
  const [lon, lat] = ll(c[0], c[1]);
  // Shopfront signal (same rule as buildings.ts bandShop): tube
  // archetype with a ring vertex within 10 m of a road centreline.
  let nearest = Infinity;
  for (const [x, z] of ringXZ) for (const [ax, az, bx, bz] of roadSegs) nearest = Math.min(nearest, segDist(x, z, ax, az, bx, bz).d);
  const id = `MAH002-BLD-${String(i + 1).padStart(3, '0')}`;
  buildings.push({
    id,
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
    distToCentreM: r1(distC(c[0], c[1])),
    shopfrontSignal: (b.archetype ?? 'generic') === 'tube' && nearest <= 10,
    nearestRoadM: r1(nearest),
    crossesDiscBoundary: crosses,
  });
  if (crosses) {
    crossingBuildings.push({
      id, sourceId: b.id, lon: r6(lon), lat: r6(lat),
      centroidOwner: 'MAH-002',
      note: 'Footprint straddles the 150 m disc boundary; owned by MAH-002 by the centroid rule (same rule the code uses). The part inside the disc keeps MAH-001 treatment only where the disc systems key on position, not on the building.',
    });
  }
});
// Buildings owned by MAH-001 whose footprint also crosses (recorded for completeness).
for (const { b, c, crosses, owner } of bldClassified) {
  if (owner !== 'MAH-001' || !crosses) continue;
  const [lon, lat] = ll(c[0], c[1]);
  crossingBuildings.push({
    id: null, sourceId: b.id, lon: r6(lon), lat: r6(lat),
    centroidOwner: 'MAH-001',
    note: 'Footprint straddles the 150 m disc boundary; owned by MAH-001 by the centroid rule. Not a MAH002-BLD asset.',
  });
}

// ---------- Junctions (segment-end degree, same rule as streetDetails) ----------
const nodeDegree = new Map<string, number>();
const nodePos = new Map<string, [number, number]>();
const nodeRoads = new Map<string, Set<string>>();
const nodeKey = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
for (const { r, pts } of roadsInRect) {
  pts.forEach(([x, z], i) => {
    const k = nodeKey(x, z);
    nodeDegree.set(k, (nodeDegree.get(k) ?? 0) + (i === 0 || i === pts.length - 1 ? 1 : 2));
    nodePos.set(k, [x, z]);
    if (!nodeRoads.has(k)) nodeRoads.set(k, new Set());
    nodeRoads.get(k)!.add(r.name ?? r.cls);
  });
}
const junctions = [...nodeDegree.entries()]
  .filter(([k, d]) => d >= 3 && ownerOf(nodePos.get(k)![0], nodePos.get(k)![1]) === 'MAH-002')
  .map(([k, d]) => ({ k, d, p: nodePos.get(k)! }))
  .sort((a, b) => b.d - a.d)
  .map(({ k, d, p }, i) => {
    const [lon, lat] = ll(p[0], p[1]);
    return {
      id: `MAH002-JN-${String(i + 1).padStart(3, '0')}`,
      lon: r6(lon), lat: r6(lat), degree: d,
      roads: [...(nodeRoads.get(k) ?? [])].sort(),
    };
  });

// ---------- Trees / POIs / areas ----------
const trees = data.trees
  .map((t) => ({ t, p: proj.project(t) }))
  .filter(({ p }) => ownerOf(p[0], p[1]) === 'MAH-002')
  .sort((a, b) => distC(a.p[0], a.p[1]) - distC(b.p[0], b.p[1]))
  .map(({ t }, i) => ({ id: `MAH002-TR-${String(i + 1).padStart(3, '0')}`, lon: r6(t[0]), lat: r6(t[1]) }));

const pois = data.pois.map((p) => {
  const [x, z] = proj.project(p.pos);
  return { id: p.id, name: p.name, kind: p.kind, lon: r6(p.pos[0]), lat: r6(p.pos[1]), owner: ownerOf(x, z) };
});

const areas = data.areas
  .map((a) => ({ a, c: centroid(a.polygon[0]) }))
  .filter(({ c }) => ownerOf(c[0], c[1]) === 'MAH-002')
  .map(({ a }) => ({ id: a.id, kind: a.kind, sub: a.sub ?? null }));

// ---------- Zone boundary ----------
const corners = {
  NW: ll(zone.minX, zone.minZ), NE: ll(zone.maxX, zone.minZ),
  SE: ll(zone.maxX, zone.maxZ), SW: ll(zone.minX, zone.maxZ),
};
// Centreline bounds (rect minus the 15 m margin).
const centreline = {
  northZ: zone.minZ + 15, southZ: zone.maxZ - 15, westX: zone.minX + 15, eastX: zone.maxX - 15,
};

// ---------- People / vehicle evidence (app formulas, snapshot attractors) ----------
const built = buildRoads(data.roads, data.rails, proj, centre, null, null, null, null, zone);
const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'residential']);
const attractors = data.pois
  .filter((p) => /market|school|college|university|hospital|place_of_worship|stadium/.test(p.kind))
  .map((p) => proj.project(p.pos));
const endKey = (p: [number, number]) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
const major = new Set<string>();
for (const p of built.paths) if (['motorway', 'primary', 'secondary'].includes(p.road.cls)) for (const pt of [p.pts[0], p.pts[p.pts.length - 1]]) major.add(endKey(pt));
const boostOf = (p: (typeof built.paths)[number]) => {
  const mid = p.pts[Math.floor(p.pts.length / 2)];
  let b = 1;
  for (const [ax, az] of attractors) if (Math.hypot(ax - mid[0], az - mid[1]) < 160) b += 0.12;
  if (major.has(endKey(p.pts[0])) || major.has(endKey(p.pts[p.pts.length - 1]))) b += 0.12;
  // MAH-001/MAH-002 (traffic.ts): disc and lanes streets carry market-level load.
  if (ownerOf(mid[0], mid[1]) !== 'outside') b += 0.24;
  return Math.min(1.5, b);
};
const pathLenOwned = (p: (typeof built.paths)[number], owner: Owner) => {
  let len = 0;
  for (let i = 1; i < p.pts.length; i++) len += segLenOwned(p.pts[i - 1][0], p.pts[i - 1][1], p.pts[i][0], p.pts[i][1], owner);
  return len;
};
let walkLenInZone = 0, expectedWalkers = 0, drivableLenInZone = 0;
const expectedVehicles: Record<VehicleKind, number> = { moto: 0, car: 0, bus: 0, truck: 0, bicycle: 0, tempu: 0 };
for (const p of built.paths) {
  const len2 = pathLenOwned(p, 'MAH-002');
  if (len2 <= 0) continue;
  const boost = boostOf(p);
  if ((SIDEWALK.has(p.road.cls) || p.road.cls === 'path') && p.length > 10 && !p.heights.some((h) => Math.abs(h) > 0.8)) {
    walkLenInZone += len2;
    // traffic.ts: band pedestrian want ×1.8 when the path midpoint is in a band.
    const mid = p.pts[Math.floor(p.pts.length / 2)];
    const bandMult = ownerOf(mid[0], mid[1]) !== 'outside' ? 1.8 : 1;
    expectedWalkers += (len2 / 100) * (p.road.cls === 'path' ? 3 : p.road.cls === 'residential' ? 2 : 4) * boost * boost * bandMult;
  }
  if (p.road.cls !== 'path') {
    drivableLenInZone += len2;
    let best = 0;
    for (const h of [7.6, 17.8]) best = Math.max(best, roadLoad(p.road.cls, h, boost).density);
    const total = (best * Math.max(1, p.road.lanes) * len2) / 1000;
    const mix = kindMix(p.road.cls);
    for (const k of VEHICLE_KINDS) expectedVehicles[k] += total * mix[k];
  }
}
// Building frontage distance for zone buildings (walker clipping check).
const frontDists: number[] = [];
for (const { ringXZ } of bldInZone) {
  let best = Infinity;
  for (const [x, z] of ringXZ) for (const [ax, az, bx, bz] of roadSegs) best = Math.min(best, segDist(x, z, ax, az, bx, bz).d);
  frontDists.push(best);
}
frontDists.sort((a, b) => a - b);
const pct = (arr: number[], q: number) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];

// ---------- Camera waypoints (from data) ----------
const waypoints: Record<string, unknown>[] = [];
{
  const midX = (zone.minX + zone.maxX) / 2, midZ = (zone.minZ + zone.maxZ) / 2;
  const [lon, lat] = ll(midX, midZ);
  waypoints.push({ id: 'MAH002-CAM-01', kind: 'aerial', lon: r6(lon), lat: r6(lat), heightM: 220, note: 'Grid centre (inside the MAH-001 disc), looking down over the full 5-lane grid.' });
  const [lon2, lat2] = ll(zone.minX + 40, zone.minZ + 40);
  waypoints.push({ id: 'MAH002-CAM-02', kind: 'aerial', lon: r6(lon2), lat: r6(lat2), heightM: 90, note: 'NW corner oblique (Street Number 5 × Airport Rd) looking SE down the lanes.' });
  const [lon3, lat3] = ll(zone.maxX - 40, zone.maxZ - 40);
  waypoints.push({ id: 'MAH002-CAM-03', kind: 'aerial', lon: r6(lon3), lat: r6(lat3), heightM: 90, note: 'SE corner oblique (Street-1 × southern road) looking NW over the grid.' });
}
{
  // Street level on the easternmost lane (Street-1 / सडक १) at its
  // northernmost snapshot vertex (the snapshot carries only the
  // southern half of Street-1; the Airport Rd junction itself is
  // outside the snapshot).
  const lane1 = roadsInRect.find(({ r }) => laneNumber(r.name) === 1);
  if (lane1) {
    const p = lane1.pts.reduce((a, b) => (b[1] < a[1] ? b : a));
    const [lon, lat] = ll(p[0], p[1]);
    waypoints.push({ id: 'MAH002-CAM-04', kind: 'street', lon: r6(lon), lat: r6(lat), heightM: 1.7, note: `Street level on ${lane1.r.name} (Street-1) at its northernmost snapshot vertex, walk third-person south down the lane.` });
  }
  const spine = roadsInRect.find(({ r }) => r.name === 'अस्पताल रोड');
  if (spine) {
    const p = spine.pts[Math.floor(spine.pts.length / 2)];
    const [lon, lat] = ll(p[0], p[1]);
    waypoints.push({ id: 'MAH002-CAM-05', kind: 'street', lon: r6(lon), lat: r6(lat), heightM: 1.7, note: 'Street level on अस्पताल रोड (probable RAM SHAH PATH-2 spine), walk third-person east toward Hospital Link.' });
  }
}
if (junctions.length) {
  const j = junctions[0];
  waypoints.push({ id: 'MAH002-CAM-06', kind: 'street', lon: j.lon, lat: j.lat, heightM: 2.5, note: `Junction ${j.id} (degree ${j.degree}: ${j.roads.join(', ')}).` });
}

// ---------- Summary stats ----------
const byKind = (rows: { kind: string }[]) => rows.reduce<Record<string, number>>((m, r) => ((m[r.kind] = (m[r.kind] ?? 0) + 1), m), {});
const byArch = buildings.reduce<Record<string, number>>((m, r) => ((m[r.archetype] = (m[r.archetype] ?? 0) + 1), m), {});
const byRoof = buildings.reduce<Record<string, number>>((m, r) => ((m[r.roof] = (m[r.roof] ?? 0) + 1), m), {});
const byHeightSrc = buildings.reduce<Record<string, number>>((m, r) => ((m[r.heightSource] = (m[r.heightSource] ?? 0) + 1), m), {});
const namedRoads = [...new Set(roads.map((r) => r.name).filter(Boolean))].sort();
const laneRoads = roads.filter((r) => r.lane !== null);

const out = {
  generatedFrom: file,
  snapshotBbox: data.bbox,
  snapshotSource: data.source,
  zone: {
    rectXZ: { minX: r2(zone.minX), maxX: r2(zone.maxX), minZ: r2(zone.minZ), maxZ: r2(zone.maxZ) },
    centrelineBoundsXZ: { northZ: r2(centreline.northZ), southZ: r2(centreline.southZ), westX: r2(centreline.westX), eastX: r2(centreline.eastX) },
    cornersLonLat: { NW: corners.NW.map(r6), NE: corners.NE.map(r6), SE: corners.SE.map(r6), SW: corners.SW.map(r6) },
    bazaarCentreLonLat: ll(cx, cz).map(r6),
    bazaarRadiusM: R,
    derivation: 'North = median z of एअरपोर्ट सडक (Airport Rd) vertices within 500 m of the bazaar centre; south = median z of आँखा अस्पताल मार्ग (Eye Hospital Marg); west/east = median x of सडक ५ / सडक १ vertices between those bounds; +15 m margin. See src/scene/marketLanes.ts.',
  },
  counts: {
    buildingsMAH002: buildings.length,
    buildingsMAH001Disc: discBuildings,
    buildingsInRectTotal: buildings.length + discBuildings,
    roadsInRect: roads.length,
    laneRoads: laneRoads.length,
    roadLengthMAH002M: r1(roads.reduce((s, r) => s + r.lengthMAH002M, 0)),
    roadLengthMAH001M: r1(roads.reduce((s, r) => s + r.lengthMAH001M, 0)),
    trees: trees.length,
    junctions: junctions.length,
    poisMAH002: pois.filter((p) => p.owner === 'MAH-002').length,
    areas: areas.length,
    shopfrontSignalBuildings: buildings.filter((b) => b.shopfrontSignal).length,
    crossingRoads: crossingRoads.length,
    crossingBuildings: crossingBuildings.length,
  },
  buildingStats: { byKind: byKind(buildings), byArchetype: byArch, byRoof, byHeightSource: byHeightSrc, named: buildings.filter((b) => b.name).length },
  namedRoads,
  boundaryOwnership: {
    rule: 'A point is MAH-001-owned inside the 150 m bazaar disc, MAH-002-owned inside the grid rectangle outside the disc, outside otherwise. Buildings are owned by centroid; road lengths by 1 m centreline sampling.',
    crossingRoads,
    crossingBuildings,
  },
  peopleVehicles: {
    walkableLengthInZoneM: r1(walkLenInZone),
    expectedWalkersInZone: r1(expectedWalkers),
    drivableLengthInZoneM: r1(drivableLenInZone),
    expectedVehiclesInZone: Object.fromEntries(Object.entries(expectedVehicles).map(([k, v]) => [k, r1(v)])),
    attractorsInSnapshot: attractors.length,
    frontageDistM: frontDists.length ? { min: r2(frontDists[0]), p25: r2(pct(frontDists, 0.25)), median: r2(pct(frontDists, 0.5)), p75: r2(pct(frontDists, 0.75)), max: r2(frontDists[frontDists.length - 1]) } : null,
  },
  roads,
  buildings,
  junctions,
  trees,
  pois,
  areas,
  waypoints,
};
process.stdout.write(JSON.stringify(out, null, 1));
