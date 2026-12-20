import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-005 — District Administration Office and Government Offices,
 * Mahendranagar (see docs/areas/MAH-005-GEOGRAPHIC-REFERENCE.md).
 *
 * The government cluster south of NH01 Mahendra Rajmarg, bisected by
 * Hospital Link: the District Administration Office (जिल्ला प्रशासन
 * कार्यालय) in its own walled compound west of Hospital Link, the
 * CDO Quarter immediately south (separate compound), the District
 * Traffic Office north near NH01, and the District Court / Survey /
 * Ayurved / Inland Revenue offices east of Hospital Link — all
 * SEPARATE institutions, never assumed to belong to the District
 * Administration Office (user directive 2026-11-30). "City Police"
 * is a map label over trees with no distinct building at its pin
 * (imagery study 2026-11-30) — it is classified for the inventory
 * record only and NO building is modelled for it.
 *
 * Anchors are classified by NAME (POIs of any kind, plus named
 * government-kind buildings) because the data carries no dedicated
 * "district administration" kind, and because MAH-004 already owns
 * the townhall-kind anchors. The District Administration pick is
 * the name-matched candidate with the most buildings around it —
 * the same density rule as MAH-001/002/004. The cluster zone is
 * derived from the anchor extent + bounding roads (NH01 north,
 * City Hall Road west, the E–W road at the Hospital Link junction
 * south, and the first N–S road east of the anchor extent — or the
 * extent + 80 m where no eastern road is mapped, the imagery-read
 * cluster extent ~150–250 m east of Hospital Link). The compound
 * rectangle is derived from the anchor + the first N–S road east
 * (Hospital Link) with imagery-measured offsets for the walled
 * edges that have no bounding road (north wall/treeline, south
 * wall vs the CDO Quarter). No coordinates are hardcoded: without
 * name-matched anchors and bounding roads the zone is null and
 * every MAH-005 system stays inert (e.g. in the bundled snapshot,
 * whose bbox stops north 28.9676 / east 80.1821 — the cluster is
 * live in the streamed world + demo only, like MAH-003/004).
 *
 * The compound layout is parametric on the derived compound
 * rectangle with the anchor as the main building (imagery
 * estimates: main building ~35–40 × 25–30 m, 3 floors, wings
 * around a pale-blue translucent-roofed atrium, white east portico,
 * flagpole, one east gate onto Hospital Link, small white sentry
 * hut just inside, blue-roof shed south among trees, trapezoidal
 * forecourt, forecourt parking with some marked bays, mature trees
 * N/W/S, lawn in the southern forecourt). The west compound edge is
 * UNVERIFIED (dense trees/canal) — no west wall is modelled; the
 * tree belt is recorded in the reference doc. The CDO Quarter and
 * Traffic Office layouts are parametric on their anchors. The
 * east-of-Hospital-Link offices get NO hero geometry: they build
 * only from real footprints (civic detail in buildings.ts) and are
 * recorded as labels in the reference doc — buildings are never
 * invented for them. Public Health's building assignment is
 * UNVERIFIED and is not classified at all.
 */

export interface DistrictAdminAnchors {
  districtAdmin: XZ | null;
  cdoQuarter: XZ | null;
  trafficOffice: XZ | null;
  court: XZ | null;
  inlandRevenue: XZ | null;
  survey: XZ | null;
  ayurved: XZ | null;
  /** Label only (no building at the pin) — record only, never built. */
  cityPolice: XZ | null;
}

const NO_ANCHORS: DistrictAdminAnchors = {
  districtAdmin: null, cdoQuarter: null, trafficOffice: null, court: null,
  inlandRevenue: null, survey: null, ayurved: null, cityPolice: null,
};

const BUILDING_KINDS = new Set(['government', 'public', 'civic', 'courthouse']);
const DISTRICT_ADMIN_NAME = /district\s*administration|जिल्ला\s*प्रशासन/i;
const CDO_NAME = /cdo\s*quarter|प्रमुख\s*जिल्ला\s*अधिकारी/i;
const TRAFFIC_NAME = /traffic\s*office|ट्राफिक/i;
const COURT_NAME = /district\s*court|जिल्ला\s*अदालत/i;
const REVENUE_NAME = /inland\s*revenue|आन्तरिक\s*राजस्व/i;
const SURVEY_NAME = /survey\s*office|नापी/i;
const AYURVED_NAME = /ayurved|आयुर्वेद/i;
const CITY_POLICE_NAME = /city\s*police/i;

/** Satellites must sit within this distance of the District Admin anchor (cluster extent ~600 m). */
const SATELLITE_MAX_DIST = 700;

interface Candidate { pos: XZ; name: string }

/** All name-matched anchor candidates: POIs of any kind + named government-kind buildings. */
function candidates(data: CityData, proj: LocalProjection): Candidate[] {
  const out: Candidate[] = [];
  for (const p of data.pois) {
    if (p.name) out.push({ pos: proj.project(p.pos), name: p.name });
  }
  for (const b of data.buildings) {
    if (!b.name || !BUILDING_KINDS.has(b.kind)) continue;
    const ring = b.polygon[0];
    if (!ring || ring.length < 3) continue;
    let cx = 0, cz = 0;
    for (const ll of ring) { const [x, z] = proj.project(ll); cx += x; cz += z; }
    out.push({ pos: [cx / ring.length, cz / ring.length], name: b.name });
  }
  return out;
}

function buildingsWithin(data: CityData, proj: LocalProjection, cx: number, cz: number, r: number): number {
  let n = 0;
  for (const b of data.buildings) {
    const ring = b.polygon[0];
    if (!ring || !ring.length) continue;
    const [x, z] = proj.project(ring[0]);
    if (Math.hypot(x - cx, z - cz) <= r) n++;
  }
  return n;
}

/**
 * Classify the cluster anchors from name-matched candidates. The
 * District Administration Office is the name-matched candidate
 * with the most buildings within 150 m (ties keep the first);
 * satellites are the first name match within 700 m of it. Without
 * a District Administration candidate everything is null.
 */
export function districtAdminAnchors(data: CityData, proj: LocalProjection): DistrictAdminAnchors {
  const cands = candidates(data, proj);
  const daCands = cands.filter((c) => DISTRICT_ADMIN_NAME.test(c.name));
  if (!daCands.length) return { ...NO_ANCHORS };
  let best: Candidate | null = null;
  let bestN = -1;
  for (const c of daCands) {
    const n = buildingsWithin(data, proj, c.pos[0], c.pos[1], 150);
    if (n > bestN) { bestN = n; best = c; }
  }
  if (!best) return { ...NO_ANCHORS };
  const da = best.pos;
  const near = (re: RegExp): XZ | null => {
    for (const c of cands) {
      if (re.test(c.name) && Math.hypot(c.pos[0] - da[0], c.pos[1] - da[1]) <= SATELLITE_MAX_DIST) return c.pos;
    }
    return null;
  };
  return {
    districtAdmin: da,
    cdoQuarter: near(CDO_NAME),
    trafficOffice: near(TRAFFIC_NAME),
    court: near(COURT_NAME),
    inlandRevenue: near(REVENUE_NAME),
    survey: near(SURVEY_NAME),
    ayurved: near(AYURVED_NAME),
    cityPolice: near(CITY_POLICE_NAME),
  };
}

export interface DistrictAdminZone {
  /** Cluster rectangle (bounding roads of the anchor extent). */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** District Admin compound rectangle; null when no east road is mapped. */
  compound: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  /** District Admin anchor (main building). */
  anchor: XZ;
}

const MARGIN = 10;
const SEARCH_R = 400;
/** East fallback when no N–S road is mapped east of the anchor extent (imagery cluster extent). */
const EAST_FALLBACK = 80;
/** Compound depth west of Hospital Link (imagery estimate: forecourt + building + tree belt). */
const COMPOUND_DEPTH = 120;
/** North wall offset from the main building (imagery: wall/treeline ~60–80 m north). */
const COMPOUND_NORTH = 80;
/** South wall offset from the main building (wall vs the CDO Quarter). */
const COMPOUND_SOUTH = 60;

/**
 * Derive the cluster zone from the anchor extent and the bounding
 * roads: north = closest E–W road north of the extent (NH01),
 * south = closest E–W road south (the junction road the Inland
 * Revenue fronts), west = closest N–S road west (City Hall Road),
 * east = closest N–S road east of the extent, or the extent +
 * 80 m where none is mapped. North, west and south roads are
 * required — if any is missing the data is too thin and the zone
 * is null (nothing invented). The compound rectangle additionally
 * needs the first N–S road east of the District Admin anchor
 * (Hospital Link); without it the compound is null but the cluster
 * zone can still exist.
 */
export function districtAdminZone(data: CityData, proj: LocalProjection, anchors: DistrictAdminAnchors): DistrictAdminZone | null {
  const da = anchors.districtAdmin;
  if (!da) return null;
  const pts: XZ[] = [da];
  for (const a of [anchors.cdoQuarter, anchors.trafficOffice, anchors.court, anchors.inlandRevenue, anchors.survey, anchors.ayurved, anchors.cityPolice]) {
    if (a) pts.push(a);
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  let northZ = -Infinity, southZ = Infinity, westX = -Infinity, eastX = Infinity, hospitalLinkX = Infinity;
  for (const r of data.roads) {
    const line = r.line.map((ll) => proj.project(ll));
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (Math.hypot(mx - da[0], mz - da[1]) > SEARCH_R + 400) continue;
      if (Math.abs(dz) <= Math.abs(dx)) {
        // E–W segment: north/south candidates (must overlap the extent in x).
        if (Math.max(ax, bx) < minX - 80 || Math.min(ax, bx) > maxX + 80) continue;
        const zAt = Math.abs(dx) > 0.001 ? az + ((Math.min(Math.max(da[0], Math.min(ax, bx)), Math.max(ax, bx)) - ax) / dx) * dz : mz;
        if (zAt < minZ && zAt > northZ && minZ - zAt <= SEARCH_R) northZ = zAt;
        if (zAt > maxZ && zAt < southZ && zAt - maxZ <= SEARCH_R) southZ = zAt;
      } else {
        // N–S segment: west/east candidates (must overlap the extent in z).
        if (Math.max(az, bz) < minZ - 80 || Math.min(az, bz) > maxZ + 80) continue;
        const xAt = Math.abs(dz) > 0.001 ? ax + ((Math.min(Math.max(da[1], Math.min(az, bz)), Math.max(az, bz)) - az) / dz) * dx : mx;
        if (xAt < minX && xAt > westX && minX - xAt <= SEARCH_R) westX = xAt;
        if (xAt > maxX && xAt < eastX && xAt - maxX <= SEARCH_R) eastX = xAt;
        if (xAt > da[0] && xAt < hospitalLinkX && xAt - da[0] <= SEARCH_R) hospitalLinkX = xAt;
      }
    }
  }
  if (northZ === -Infinity || southZ === Infinity || westX === -Infinity) return null;
  if (eastX === Infinity) eastX = maxX + EAST_FALLBACK;
  const zone: DistrictAdminZone = {
    minX: westX - MARGIN,
    maxX: eastX + MARGIN,
    minZ: northZ - MARGIN,
    maxZ: southZ + MARGIN,
    compound: null,
    anchor: da,
  };
  const width = zone.maxX - zone.minX;
  const depth = zone.maxZ - zone.minZ;
  if (width < 150 || width > 900 || depth < 120 || depth > 700) return null;
  if (da[0] < zone.minX || da[0] > zone.maxX || da[1] < zone.minZ || da[1] > zone.maxZ) return null;
  if (hospitalLinkX !== Infinity) {
    const cMaxX = hospitalLinkX + MARGIN;
    const cMinX = Math.max(zone.minX, cMaxX - COMPOUND_DEPTH);
    const cMinZ = Math.max(zone.minZ, da[1] - COMPOUND_NORTH);
    const cMaxZ = Math.min(zone.maxZ, da[1] + COMPOUND_SOUTH);
    if (cMaxX - cMinX >= 50 && cMaxZ - cMinZ >= 60 && da[0] >= cMinX && da[0] <= cMaxX && da[1] >= cMinZ && da[1] <= cMaxZ) {
      zone.compound = { minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ };
    }
  }
  return zone;
}

export function inDistrictAdmin(x: number, z: number, zone: DistrictAdminZone | null): boolean {
  if (!zone) return false;
  return x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ;
}

export function inDistrictAdminCompound(x: number, z: number, zone: DistrictAdminZone | null): boolean {
  if (!zone?.compound) return false;
  const c = zone.compound;
  return x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ;
}

/**
 * Frontage yaw for a satellite anchor: direction of the nearest
 * road segment within 150 m (same rule as municipalYaw), so the
 * layout fronts its street. 0 when no road is near.
 */
export function districtAdminYaw(data: CityData, proj: LocalProjection, centre: XZ): number {
  let bestD = 150;
  let yaw = 0;
  for (const r of data.roads) {
    const line = r.line.map((ll) => proj.project(ll));
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz;
      if (len2 < 1) continue;
      const t = Math.min(1, Math.max(0, ((centre[0] - ax) * dx + (centre[1] - az) * dz) / len2));
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(centre[0] - px, centre[1] - pz);
      if (d < bestD) { bestD = d; yaw = Math.atan2(-dz, dx); }
    }
  }
  return yaw;
}

/* ------------------------------------------------------------------ */
/* Layouts (pure anchors, no THREE — poiDetails builds the geometry)   */
/* ------------------------------------------------------------------ */

export interface WallSegment { x: number; z: number; len: number; yaw: number }
export interface BlockAnchor { x: number; z: number; len: number; dep: number; yaw: number }
export interface ParkedVehicle { x: number; z: number; yaw: number; color: string }
export interface IdlerSpot { at: XZ; face: XZ }

export interface DistrictAdminLayout {
  /** Perimeter wings around the atrium (N, S, E, W) — imagery ~37 × 27 m overall. */
  wings: BlockAnchor[];
  /** Pale-blue translucent atrium roof slab between the wings. */
  atrium: BlockAnchor;
  /** White east portico before the east wing. */
  portico: BlockAnchor;
  wall: WallSegment[];
  gate: { x: number; z: number; yaw: number };
  driveway: { x: number; z: number; w: number; d: number };
  zebras: { x: number; z: number }[];
  sentry: { x: number; z: number; yaw: number };
  shed: { x: number; z: number; yaw: number };
  flagpole: { x: number; z: number };
  lawn: { x: number; z: number; w: number; d: number };
  parkingBays: { x: number; z: number; yaw: number }[];
  cars: ParkedVehicle[];
  motos: ParkedVehicle[];
  idlerSpots: IdlerSpot[];
}

const CAR_COLORS = ['#d8d8d8', '#b03a30', '#2e5f9e', '#3a3f45', '#8a8f96', '#e8e4da'];
const MOTO_COLORS = ['#b03a30', '#2e5f9e', '#3a3f45', '#c9a227'];

/**
 * District Administration compound layout, parametric on the
 * derived compound rectangle with the anchor as the main building.
 * Axis-aligned like MAH-004's executiveLayout: Hospital Link runs
 * N–S in the real cluster (and in the demo grid), so +x is east
 * toward the road. The main building keeps its imagery size
 * (~37 × 27 m, 3 floors) centred on the anchor, clamped inside
 * the compound with a forecourt to the east. Walls: white wall
 * with a dark top rail on the east (gate gap at the building
 * axis), north and south; the forecourt is trapezoidal — the
 * north wall angles south-east to the gate, the south wall
 * angles north-east. NO west wall (UNVERIFIED tree belt/canal).
 * Cars/motos are seeded inside the forecourt with some marked
 * bays (imagery: forecourt parking E, some marked bays).
 */
export function districtAdminLayout(zone: DistrictAdminZone, seed: number): DistrictAdminLayout | null {
  const c = zone.compound;
  if (!c) return null;
  const r = rng(seed ^ 0xda11);
  const [ax, az] = zone.anchor;
  const W = c.maxX - c.minX;
  const D = c.maxZ - c.minZ;
  // Main building: imagery ~37 (E–W) × 27 (N–S) m, centred on the
  // anchor, clamped so a forecourt of ≥18 m remains to the east.
  const bLen = Math.min(37, W - 30);
  const bDep = Math.min(27, D - 24);
  const bx = Math.min(Math.max(ax, c.minX + bLen / 2 + 6), c.maxX - bLen / 2 - 18);
  const bz = Math.min(Math.max(az, c.minZ + bDep / 2 + 8), c.maxZ - bDep / 2 - 8);
  const wingD = 7;
  // East/west wings run N–S: yaw π/2 puts the block length along
  // world z and the portico face (+z local) toward +x (east, the
  // Hospital Link side).
  const wings: BlockAnchor[] = [
    { x: bx, z: bz - (bDep - wingD) / 2, len: bLen, dep: wingD, yaw: 0 }, // north wing
    { x: bx, z: bz + (bDep - wingD) / 2, len: bLen, dep: wingD, yaw: 0 }, // south wing
    { x: bx + (bLen - wingD) / 2, z: bz, len: bDep - 2 * wingD, dep: wingD, yaw: Math.PI / 2 }, // east wing (portico)
    { x: bx - (bLen - wingD) / 2, z: bz, len: bDep - 2 * wingD, dep: wingD, yaw: Math.PI / 2 }, // west wing
  ];
  const atrium: BlockAnchor = { x: bx, z: bz, len: bLen - 2 * wingD, dep: bDep - 2 * wingD, yaw: 0 };
  const portico: BlockAnchor = { x: bx + bLen / 2 + 1.6, z: bz, len: 3.2, dep: 12, yaw: 0 };
  const gateX = c.maxX - 2;
  const gateZ = bz;
  const wall: WallSegment[] = [];
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 2) return;
    wall.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, len, yaw: Math.atan2(-(z1 - z0), x1 - x0) });
  };
  // North wall (straight) then the angled north-east segment to the gate.
  seg(c.minX + 2, c.minZ + 2, gateX - 26, c.minZ + 2);
  seg(gateX - 26, c.minZ + 2, gateX, gateZ - 4);
  // South wall (straight) then the angled south-east segment to the gate.
  seg(c.minX + 2, c.maxZ - 2, gateX - 26, c.maxZ - 2);
  seg(gateX - 26, c.maxZ - 2, gateX, gateZ + 4);
  // No west wall: the west edge is an UNVERIFIED tree belt/canal.
  const driveway = { x: (portico.x + gateX) / 2, z: bz, w: gateX - portico.x, d: 6 };
  // Zebra crossings on Hospital Link flanking the driveway
  // junction: the compound east edge is the road centreline +
  // MARGIN, so the crossings sit at c.maxX − MARGIN.
  const zebras = [
    { x: c.maxX - MARGIN, z: gateZ - 9 },
    { x: c.maxX - MARGIN, z: gateZ + 9 },
  ];
  const sentry = { x: gateX - 4, z: gateZ - 6, yaw: Math.PI / 2 };
  const shed = { x: bx - bLen / 4, z: Math.min(c.maxZ - 8, bz + bDep / 2 + 16), yaw: 0 };
  const flagpole = { x: portico.x + 4, z: bz };
  const lawn = { x: (bx + gateX) / 2, z: Math.min(c.maxZ - 9, bz + bDep / 2 + 14), w: Math.max(8, gateX - bx - 10), d: 10 };
  // Forecourt parking east of the building: a nose-in row of
  // marked bays along the east forecourt (parallel to Hospital
  // Link) + informal motos by the gate.
  const parkingBays: { x: number; z: number; yaw: number }[] = [];
  const cars: ParkedVehicle[] = [];
  const motos: ParkedVehicle[] = [];
  const bayX = gateX - 7;
  const bayZ0 = Math.max(c.minZ + 10, bz - 22);
  const bayZ1 = Math.min(c.maxZ - 10, bz + 22);
  const nBays = Math.max(0, Math.min(9, Math.floor((bayZ1 - bayZ0) / 5.5)));
  for (let i = 0; i < nBays; i++) {
    const z = bayZ0 + i * 5.5;
    parkingBays.push({ x: bayX, z, yaw: Math.PI / 2 });
    if (r() < 0.8) cars.push({ x: bayX, z, yaw: Math.PI / 2, color: CAR_COLORS[Math.floor(r() * CAR_COLORS.length)] });
  }
  const nMotos = 6 + Math.floor(r() * 5);
  for (let i = 0; i < nMotos; i++) {
    motos.push({
      x: gateX - 6 - r() * Math.max(4, gateX - (bx + bLen / 2 + 6) - 8),
      z: Math.min(c.maxZ - 6, bz + bDep / 2 + 6 + r() * 8),
      yaw: r() * Math.PI * 2,
      color: MOTO_COLORS[Math.floor(r() * MOTO_COLORS.length)],
    });
  }
  return {
    wings,
    atrium,
    portico,
    wall,
    gate: { x: gateX, z: gateZ, yaw: Math.PI / 2 },
    driveway,
    zebras,
    sentry,
    shed,
    flagpole,
    lawn,
    parkingBays,
    cars,
    motos,
    idlerSpots: [
      { at: [gateX - 3, gateZ + 2], face: [bx, bz] },
      { at: [portico.x + 3, bz], face: [gateX, gateZ] },
      { at: [(bx + gateX) / 2, bz - 6], face: [bx, bz] },
    ],
  };
}

export interface CdoQuarterLayout {
  main: BlockAnchor;
  wing: BlockAnchor;
  wall: WallSegment[];
  gate: { x: number; z: number; yaw: number };
  idlerSpots: IdlerSpot[];
}

/**
 * CDO Quarter: own walled compound immediately south of the
 * District Admin compound, own east gate to Hospital Link,
 * L-shaped dark-roof house ~20 × 15 m, 1–2 storeys (imagery).
 * Parametric on the anchor; the gate faces local +z (the
 * frontage-road convention, like MAH-004's multipurpose hall).
 */
export function cdoQuarterLayout(centre: XZ, yaw: number): CdoQuarterLayout {
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const rx = Math.sin(yaw), rz = Math.cos(yaw);
  const at = (u: number, v: number): XZ => [centre[0] + fx * u + rx * v, centre[1] + fz * u + rz * v];
  const main: BlockAnchor = { x: centre[0], z: centre[1], len: 20, dep: 10, yaw };
  const [wx, wz] = at(-6, 8.5);
  const wing: BlockAnchor = { x: wx, z: wz, len: 8, dep: 12, yaw };
  const wall: WallSegment[] = [];
  const seg = (u0: number, v0: number, u1: number, v1: number) => {
    const [x0, z0] = at(u0, v0);
    const [x1, z1] = at(u1, v1);
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 2) return;
    wall.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, len, yaw: Math.atan2(-(z1 - z0), x1 - x0) });
  };
  // Compound ~36 × 30 m; gate gap on the +z (road) side.
  seg(-18, -15, 18, -15);
  seg(-18, -15, -18, 15);
  seg(18, -15, 18, 15);
  seg(-18, 15, -3, 15);
  seg(3, 15, 18, 15);
  const [gx, gz] = at(0, 15);
  const [ix, iz] = at(2, 8);
  return {
    main,
    wing,
    wall,
    gate: { x: gx, z: gz, yaw },
    idlerSpots: [{ at: [ix, iz], face: [gx, gz] }],
  };
}

export interface TrafficOfficeLayout {
  blocks: BlockAnchor[];
  yard: { x: number; z: number; w: number; d: number; yaw: number };
  idlerSpots: IdlerSpot[];
}

/**
 * District Traffic Office: two long low red/orange pitched-roof
 * buildings in an open yard on the south side of NH01 (imagery).
 * Parametric on the anchor, fronting the nearest road (NH01).
 */
export function trafficOfficeLayout(centre: XZ, yaw: number): TrafficOfficeLayout {
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const rx = Math.sin(yaw), rz = Math.cos(yaw);
  const at = (u: number, v: number): XZ => [centre[0] + fx * u + rx * v, centre[1] + fz * u + rz * v];
  const [ax, az] = at(0, -6);
  const [bx, bz] = at(0, 6);
  const [ix, iz] = at(4, 0);
  return {
    blocks: [
      { x: ax, z: az, len: 24, dep: 8, yaw },
      { x: bx, z: bz, len: 24, dep: 8, yaw },
    ],
    yard: { x: centre[0], z: centre[1], w: 34, d: 24, yaw },
    idlerSpots: [{ at: [ix, iz], face: [ax, az] }],
  };
}
