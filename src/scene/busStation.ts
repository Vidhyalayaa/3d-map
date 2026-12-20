import { rng } from '../data/rand';
import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import type { XZ } from './geometry';

/**
 * MAH-003 — Mahendranagar Bus Station and Transport Area as a "place":
 * the single bus park on Mahendra Rajmarg NH01 (verified from Google
 * Maps/Earth imagery 2026-11-30, see docs/areas/MAH-003-GEOGRAPHIC-REFERENCE.md).
 * This deepens the AREA-003 bus-park band (busPark.ts, 110 m disc):
 * the disc keeps driving the established AREA-003 treatments, and the
 * rectangle derived here gates the MAH-003 station layout (shelters,
 * ticket-counter building, waiting benches, wall/fence, B/W-kerb apron,
 * ~45–55 parked buses) plus rectangle-scale shader/people boosts.
 *
 * The rectangle is computed from the data — never hardcoded
 * coordinates: its edges are the median centrelines of the bounding
 * roads around the bus-station POI (north = the highway frontage,
 * south = the E–W road behind the station, east = the N–S road beside
 * it, west = the nearest N–S road/track or a documented open-ground
 * fallback) plus a small margin. Sanity gates reject absurd
 * rectangles; when the bounding roads cannot be established the zone
 * is null and the AREA-003 disc behaviour stands alone — nothing is
 * invented. The station lies outside the bundled Bhimdatta snapshot
 * (bbox north 28.9676 < station 28.9719), so the zone activates in the
 * streamed world and the demo city only.
 */
export interface BusStationZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Margin (m) added beyond the bounding-road centrelines. */
const MARGIN = 10;
/** Bounding-road vertices further than this from the POI centre are ignored. */
const SEARCH_R = 280;
/** Hard cap on parked buses/vans in the deep station layout (imagery: ~45–55). */
export const MAX_STATION_BUSES = 56;

const MAJOR = new Set(['motorway', 'primary', 'secondary', 'tertiary']);


/** True when (x, z) lies inside the MAH-003 station rectangle. */
export function inBusStation(x: number, z: number, zone: BusStationZone | null, margin = 0): boolean {
  return zone !== null && x >= zone.minX - margin && x <= zone.maxX + margin && z >= zone.minZ - margin && z <= zone.maxZ + margin;
}

/**
 * The MAH-003 station rectangle in world XZ, derived from the bounding
 * roads around the bus-station POI centre (see busParkCentre). Requires
 * a major E–W road to the north (the highway), an E–W road to the
 * south and an N–S road to the east; the west edge falls back to open
 * ground mirrored from the east offset when no N–S road/track exists
 * there (the real station's west side is open dirt). Returns null when
 * the boundary cannot be established from the data.
 */
export function busStationZone(data: CityData, proj: LocalProjection, centre: XZ | null): BusStationZone | null {
  if (!centre) return null;
  const [cx, cz] = centre;
  let northZ = -Infinity; // closest major E-W centreline north of the POI
  let southZ = Infinity; // closest E-W centreline south
  let eastX = Infinity; // closest N-S centreline east
  let westX = -Infinity; // closest N-S centreline west
  // Per-segment closest point to the POI: long two-point roads (the
  // demo city's arterials, streamed highway segments) still register,
  // and a diagonal highway gives its edge at the POI's longitude.
  for (const r of data.roads) {
    if (r.line.length < 2) continue;
    const pts = r.line.map((p) => proj.project(p));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz;
      if (len2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cz - a[1]) * dz) / len2));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      if (Math.hypot(px - cx, pz - cz) > SEARCH_R) continue;
      if (Math.abs(dx) >= Math.abs(dz)) {
        // East–west-ish: candidate north/south boundary.
        if (MAJOR.has(r.cls) && pz < cz - 5 && pz > northZ) northZ = pz;
        if (r.cls !== 'path' && pz > cz + 5 && pz < southZ) southZ = pz;
      } else {
        // North–south-ish: candidate east/west boundary.
        if (r.cls !== 'path' && px > cx + 5 && px < eastX) eastX = px;
        if (px < cx - 5 && px > westX) westX = px;
      }
    }
  }
  if (!Number.isFinite(northZ) || !Number.isFinite(southZ) || !Number.isFinite(eastX)) return null;
  // West fallback: open dirt ground (no bounding road in the data) —
  // mirror the east offset, capped so the rectangle stays station-sized.
  if (!Number.isFinite(westX)) westX = cx - Math.min(100, eastX - cx + 30);

  const zone: BusStationZone = {
    minX: westX - MARGIN,
    maxX: eastX + MARGIN,
    minZ: northZ - MARGIN,
    maxZ: southZ + MARGIN,
  };
  // Sanity: the verified station ground is ~185 m × ~155 m
  // (centrelines); allow a generous band for sparser datasets (the demo
  // city's grid derives ~90 × 73 m), and require the POI inside, near
  // the middle.
  const w = zone.maxX - zone.minX;
  const d = zone.maxZ - zone.minZ;
  if (w < 55 || w > 340 || d < 40 || d > 300) return null;
  if (!inBusStation(cx, cz, zone)) return null;
  const rcx = (zone.minX + zone.maxX) / 2;
  const rcz = (zone.minZ + zone.maxZ) / 2;
  if (Math.hypot(rcx - cx, rcz - cz) > 140) return null;
  return zone;
}

/** Parked-vehicle classes in the station layout (scaled bus geometry). */
export type StationVehicleKind = 'coach' | 'minibus' | 'van';

/** Instance scale per parked-vehicle class (x width, y height, z length). */
export const STATION_VEHICLE_SCALE: Record<StationVehicleKind, [number, number, number]> = {
  coach: [1, 1, 1],
  minibus: [0.92, 0.95, 0.74],
  van: [0.8, 0.88, 0.55],
};

/**
 * Plain liveries seen at the real station (Jan 2025 satellite: white
 * roofs predominate; blue/red/green coaches). No operator text exists
 * in this engine — colours only, weighted so white dominates.
 */
const LIVERIES: [string, number][] = [
  ['#f2f2f2', 0.4], ['#c0392b', 0.15], ['#2e86de', 0.15],
  ['#27ae60', 0.12], ['#d8cfb8', 0.1], ['#e67e22', 0.08],
];

export interface StationBus {
  x: number; z: number; yaw: number; kind: StationVehicleKind; color: string;
}

export interface StationLayout {
  /** Northern light-roof shelter (imagery: ~60–70 m × ~10–12 m). */
  shelterLight: { x: number; z: number; yaw: number; len: number };
  /** Mid-south darker-roof shelter. */
  shelterDark: { x: number; z: number; yaw: number; len: number };
  /** Ticket-counter building (southern of the northern pair). */
  ticket: { x: number; z: number; yaw: number; len: number };
  /** Waiting benches under the blue translucent roof. */
  waiting: { x: number; z: number; yaw: number };
  /** Small kiosks/sheds along the southern edge. */
  kiosks: { x: number; z: number; yaw: number }[];
  /** Blue concrete wall + fence segments (gaps at the crossings). */
  wall: { x: number; z: number; yaw: number; len: number }[];
  /** Concrete apron slab with B/W kerbs (northern developed area). */
  apron: { x: number; z: number; yaw: number; w: number; d: number };
  /** Parked buses/vans (permanent scene assets, capped). */
  buses: StationBus[];
  /** Motorcycles at the eastern shop row. */
  motos: { x: number; z: number; yaw: number }[];
  /** Standing-passenger spots for the rigged cast (people.ts). */
  idlerSpots: { at: XZ; face: XZ }[];
}

/**
 * The MAH-003 station layout in world XZ: pure geometry anchors (no
 * THREE) computed from the POI centre, the frontage yaw (busParkYaw)
 * and the derived rectangle, scaled parametrically so sparse datasets
 * (the demo city's ~90 × 73 m rectangle) get a proportionally smaller
 * station and the real ~185 × 155 m ground gets the full imagery
 * layout. Local frame: u along the highway (local +x), v south into
 * the station (local +z); the POI pin sits at the northern shelters,
 * so v ≈ 0 is the highway edge. Deterministic per seed.
 */
export function busStationLayout(centre: XZ, yaw: number, zone: BusStationZone, seed: number): StationLayout {
  const r = rng(seed ^ 0x3b57a);
  const fx = Math.cos(yaw), fz = -Math.sin(yaw); // local +x (along highway)
  const rx = Math.sin(yaw), rz = Math.cos(yaw); // local +z (south, into the station)
  const W = zone.maxX - zone.minX;
  const D = zone.maxZ - zone.minZ;
  const u0 = zone.minX - centre[0], u1 = zone.maxX - centre[0];
  const v0 = zone.minZ - centre[1], v1 = zone.maxZ - centre[1];
  const at = (u: number, v: number): XZ => [centre[0] + fx * u + rx * v, centre[1] + fz * u + rz * v];
  const clampV = (v: number) => Math.min(v, v1 - 6);

  const shelterLight = { ...(() => { const [x, z] = at(0, -4); return { x, z }; })(), yaw, len: Math.min(68, W * 0.72) };
  const ticket = { ...(() => { const [x, z] = at(W * 0.04, 10); return { x, z }; })(), yaw, len: Math.min(62, W * 0.66) };
  const waiting = { ...(() => { const [x, z] = at(-W * 0.26, 3); return { x, z }; })(), yaw };
  const shelterDark = { ...(() => { const [x, z] = at(0, clampV(34)); return { x, z }; })(), yaw, len: Math.min(58, W * 0.62) };
  const apron = { ...(() => { const [x, z] = at(0, 5); return { x, z }; })(), yaw, w: W - 6, d: Math.min(34, D * 0.5) };

  // Blue wall + fence across the station south of the northern bays,
  // with gaps at the crossings (imagery: separates southern parking
  // from the interior). Only when the ground is deep enough.
  const wall: StationLayout['wall'] = [];
  if (v1 > 60) {
    const wv = 54;
    const segs: [number, number][] = [[u0 + 5, -W * 0.18], [-W * 0.1, W * 0.22], [W * 0.3, u1 - 5]];
    for (const [a, b] of segs) {
      if (b - a < 8) continue;
      const [x, z] = at((a + b) / 2, wv);
      wall.push({ x, z, yaw, len: b - a });
    }
  }

  // Kiosks along the southern edge (Adarsh road frontage).
  const kiosks: StationLayout['kiosks'] = [];
  for (let i = 0; i < 5; i++) {
    const u = u0 + 10 + (i / 4) * (W - 20) + (r() - 0.5) * 3;
    const [x, z] = at(u, v1 - 5);
    kiosks.push({ x, z, yaw: yaw + Math.PI }); // counter faces north into the station
  }

  // Parked buses: nose-in N–S rows (length along local z), an E–W
  // shoulder row on the highway frontage, and a sparse western
  // overflow row. Occupancy < 1 so the rows read lived-in, not
  // showroom-full; totals land at the imagery count (~45–55).
  const buses: StationBus[] = [];
  const livery = (): string => {
    let t = r();
    for (const [hex, wgt] of LIVERIES) { if ((t -= wgt) <= 0) return hex; }
    return LIVERIES[0][0];
  };
  const kindFor = (mix: [StationVehicleKind, number][]): StationVehicleKind => {
    let t = r();
    for (const [k, wgt] of mix) { if ((t -= wgt) <= 0) return k; }
    return mix[0][0];
  };
  const noseInRow = (v: number, cap: number, occ: number, mix: [StationVehicleKind, number][]) => {
    const slots = Math.min(cap, Math.max(2, Math.floor((W - 14) / 3.4)));
    for (let i = 0; i < slots && buses.length < MAX_STATION_BUSES; i++) {
      if (r() > occ) continue;
      const u = -(slots - 1) * 1.7 + i * 3.4 + (r() - 0.5) * 0.3;
      const [x, z] = at(u, v + (r() - 0.5) * 0.6);
      buses.push({ x, z, yaw: yaw + (r() - 0.5) * 0.03, kind: kindFor(mix), color: livery() });
    }
  };
  // Highway-shoulder spillover: parallel-parked along the frontage.
  {
    const v = Math.max(v0 + 3, -14);
    const slots = Math.min(6, Math.max(2, Math.floor((W - 16) / 12.5)));
    for (let i = 0; i < slots && buses.length < MAX_STATION_BUSES; i++) {
      if (r() > 0.85) continue;
      const u = -(slots - 1) * 6.25 + i * 12.5;
      const [x, z] = at(u, v);
      buses.push({ x, z, yaw: yaw + Math.PI / 2, kind: kindFor([['coach', 0.85], ['minibus', 0.15]]), color: livery() });
    }
  }
  noseInRow(20, 14, 0.88, [['coach', 0.85], ['minibus', 0.15]]);
  noseInRow(clampV(46), 12, 0.82, [['coach', 0.7], ['minibus', 0.3]]);
  if (v1 > 70) noseInRow(64, 10, 0.75, [['coach', 0.4], ['minibus', 0.35], ['van', 0.25]]);
  if (v1 > 86) noseInRow(78, 8, 0.7, [['coach', 0.4], ['minibus', 0.35], ['van', 0.25]]);
  // Western overflow dirt: a sparse nose-in column (imagery: ~8–10
  // vehicles at the west edge; formal status UNVERIFIED).
  for (const v of [22, 36, 50, 64]) {
    if (v > v1 - 8 || buses.length >= MAX_STATION_BUSES || r() > 0.8) continue;
    const [x, z] = at(u0 + 7, v);
    buses.push({ x, z, yaw: yaw + (r() - 0.5) * 0.05, kind: kindFor([['coach', 0.6], ['minibus', 0.4]]), color: livery() });
  }

  // Motorcycles at the eastern shop row (Campus Rd frontage).
  const motos: StationLayout['motos'] = [];
  for (let i = 0; i < 12; i++) {
    const v = 6 + i * 2.2;
    if (v > v1 - 6) break;
    const [x, z] = at(u1 - 3.5, v);
    motos.push({ x, z, yaw: yaw + Math.PI / 2 + (r() - 0.5) * 0.2 });
  }

  // Standing passengers: under the northern shelter, at the ticket
  // counter, and by the waiting benches — all facing the bays.
  const idlerSpots: StationLayout['idlerSpots'] = [
    { at: at(-6, -3), face: at(-6, 14) },
    { at: at(W * 0.04 + 2, 15), face: at(W * 0.04, 10) },
    { at: at(-W * 0.26 + 1, 4), face: at(-W * 0.26, -6) },
  ];

  return { shelterLight, shelterDark, ticket, waiting, kiosks, wall, apron, buses, motos, idlerSpots };
}
