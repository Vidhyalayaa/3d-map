import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import { busStationLayout, STATION_VEHICLE_SCALE, type BusStationZone } from './busStation';
import { cityHallLayout, executiveLayout, multipurposeLayout, MAX_MUNICIPAL_CARS, MAX_MUNICIPAL_MOTOS, type MunicipalAnchors, type MunicipalZone } from './municipal';
import { cdoQuarterLayout, districtAdminLayout, trafficOfficeLayout, type DistrictAdminAnchors, type DistrictAdminZone } from './districtAdmin';
import { statueParkLayout, triangularParkLayout, type MahendraParkAnchors, type MahendraParksZone } from './mahendraParks';
import { madannChowkLayout, type MadannChowkAnchors, type MadannChowkZone } from './madannChowk';
import { eyeHospitalLayout, type EyeHospitalAnchors, type EyeHospitalZone } from './eyeHospital';
import { highwayLayout, inHighwayFrontage, type HighwayZone } from './highwayFrontage';
import { nh01CorridorLayout } from './nh01Corridor';
import type { FieldsPondsLayout } from './fieldsPonds';
import type { AirstripLayout } from './airstrip';
import type { OutskirtsLayout } from './outskirts';
import type { CampusMaidanLayout } from './campusMaidan';
import { airportRoadLayout, type AirportRoadZone } from './airportRoad';
import { hospitalRoadLayout, type HospitalRoadZone } from './hospitalRoad';
import { universityRoadLayout, type UniversityRoadZone } from './universityRoad';
import { residentialBlockLayout, type ResidentialBlockZone } from './residentialBlocks';
import { residentialSouthTestAnchor, type MangoVariation } from './residentialSouthTest';
import { patchCloseUpSurface } from './visualPatches';
import { westernFrontageLayout, type WesternFrontageZone } from './westernFrontage';
import { madanChowkLayout, type MadanZone } from './madanChowk';
import { mahakaliRiverfrontLayout, type RiverfrontZone } from './mahakaliRiverfront';
import { pointInRing } from '../geo/projection';
import type { XZ } from './geometry';
import { applyTint, applyVehicleDetail, vehicleGeometry } from './traffic';

const MAX_FUEL = 40;
const MAX_EV = 80;
const MAX_SCHOOLS = 80;
const MAX_BUS_STATIONS = 8;
const MAX_BUSES = 168;
const MAX_KIOSKS = 24;
const MAX_MARKET_SHEDS = 40;
const MAX_HOSPITALS = 4;
const MAX_TEMPLES = 1;
/** Completeness Round: generic shrines at mapped places of worship without a temple building. */
const MAX_SHRINES = 120;
const MAX_CAMPUSES = 1;
const MAX_STATION_MOTOS = 24;
const MAX_DA_CARS = 16;
const MAX_DA_MOTOS = 20;

/** Bus colours: red/white decorated coaches dominate the real bus park, plus traffic greens/blues. */
const BUS_COLORS = ['#c0392b', '#f2f2f2', '#27ae60', '#2e86de', '#e67e22', '#16a085'] as const;

/** Parked-motorcycle colours at the station shop row (plain everyday bikes). */
const MOTO_COLORS = ['#2f3238', '#c0392b', '#2e5f9e', '#3d6b35', '#7a4a2b', '#5a5e63'] as const;

/** A real POI (fuel / school / bus station / charger / marketplace) projected to scene space. */
export interface PoiSpot {
  x: number;
  z: number;
  yaw: number;
  seed: number;
  kind: string;
  /** Completeness Round: worship POI from an OFM religion subclass — a real
   *  temple, but never the Siddhanath anchor sanctum. */
  generic?: boolean;
  /** Completeness Round: a worship building already stands at this POI, so
   *  no generic shrine is added on top of it. */
  hasBuilding?: boolean;
}

/** Paint every vertex of a geometry one colour (for merged multi-part props). */
function tintGeo(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Petrol pump: green canopy on four posts over two pump islands (Bipin, NH01 — catalogue). */
function fuelGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(9, 0.25, 6.5).translate(0, 4.3, 0), '#1f7a3d'),
    tintGeo(new THREE.BoxGeometry(9.2, 0.35, 6.7).translate(0, 4.05, 0), '#e8e4da'),
  ];
  for (const sx of [-4, 4]) for (const sz of [-2.6, 2.6]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.2, 4.2, 0.2).translate(sx, 2.1, sz), '#8a8f96'));
  }
  for (const sx of [-2.2, 2.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(2.4, 0.15, 1).translate(sx, 0.08, 0), '#b9b4aa'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx - 0.5, 0.72, 0), '#e8e4da'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx + 0.5, 0.72, 0), '#c0392b'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-009 NH01 petrol pump, dark-canopy variant (Seti Mahakali
 * Oil Store, verified 2026-11-30: tall DARK metal canopy —
 * the catalogue's green canopy was NOT verified on NH01 and
 * is never modelled as fact there). Same pump islands as
 * fuelGeometry, taller dark canopy.
 */
function fuelGeometryDark(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(9.5, 0.25, 7).translate(0, 5.2, 0), '#3a3f45'),
    tintGeo(new THREE.BoxGeometry(9.7, 0.35, 7.2).translate(0, 4.95, 0), '#d8d2c4'),
  ];
  for (const sx of [-4.2, 4.2]) for (const sz of [-2.9, 2.9]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.22, 5.1, 0.22).translate(sx, 2.55, sz), '#5a5e63'));
  }
  for (const sx of [-2.2, 2.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(2.4, 0.15, 1).translate(sx, 0.08, 0), '#b9b4aa'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx - 0.5, 0.72, 0), '#e8e4da'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx + 0.5, 0.72, 0), '#c0392b'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-009 NH01 petrol pump, rusty-canopy variant (Bipin Oil
 * Store, verified 2026-11-30: RUSTY corrugated canopy — not
 * green). Same pump islands, rust-brown sheet canopy.
 */
function fuelGeometryRusty(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(9, 0.18, 6.5).translate(0, 4.3, 0), '#8a5a3a'),
    tintGeo(new THREE.BoxGeometry(9.2, 0.3, 6.7).translate(0, 4.05, 0), '#6e4a30'),
  ];
  for (const sx of [-4, 4]) for (const sz of [-2.6, 2.6]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.2, 4.2, 0.2).translate(sx, 2.1, sz), '#7a6a58'));
  }
  for (const sx of [-2.2, 2.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(2.4, 0.15, 1).translate(sx, 0.08, 0), '#b9b4aa'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx - 0.5, 0.72, 0), '#e8e4da'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 1.15, 0.45).translate(sx + 0.5, 0.72, 0), '#c0392b'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-009 formal bus shelter (verified: concrete shelter on
 * the north shoulder east of Baramdev): two concrete end
 * posts + back posts, flat concrete roof slab, bench. Open
 * face is local +z (toward the carriageway).
 */
function highwayShelterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(5.2, 0.18, 2.2).translate(0, 2.6, 0), '#c9c2b2'),
    tintGeo(new THREE.BoxGeometry(4.6, 0.07, 0.45).translate(0, 0.48, -0.55), '#6d5a44'),
  ];
  for (const sx of [-2.3, 2.3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.3, 2.6, 0.3).translate(sx, 1.3, -0.85), '#b9b4aa'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.3, 2.6, 0.3).translate(sx, 1.3, 0.85), '#b9b4aa'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-009 speed-limit sign (verified at the Hospital Link
 * junction): post + plain round board with a red rim. The
 * numerals are NOT lettered (no textures in this view; the
 * "20" is recorded in the reference only).
 */
function speedSignGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6).translate(0, 1.3, 0), '#8a8f96'),
    tintGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 16).rotateX(Math.PI / 2).translate(0, 2.45, 0), '#b03a30'),
    tintGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 16).rotateX(Math.PI / 2).translate(0, 2.45, 0), '#f2efe8'),
  ])!;
}

/** EV charging point: dark post with a charger head (NH01 charging stations — catalogue). */
function evChargerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.28, 1.25, 0.22).translate(0, 0.62, 0), '#2f3238'),
    tintGeo(new THREE.BoxGeometry(0.4, 0.55, 0.28).translate(0, 1.05, 0.02), '#1f7a3d'),
    tintGeo(new THREE.BoxGeometry(0.3, 0.08, 0.3).translate(0, 0.04, 0), '#5a5e63'),
  ])!;
}

/** School yard: flat dirt pitch with a goal frame at each end (schools all have dirt/grass yards). */
function schoolYardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.PlaneGeometry(26, 18).rotateX(-Math.PI / 2).translate(0, 0.04, 0), '#c9b088'),
  ];
  for (const end of [-1, 1]) {
    const gx = end * 11;
    for (const sz of [-1.8, 1.8]) parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.2, 0.12).translate(gx, 1.1, sz), '#e8e4da'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 0.12, 3.72).translate(gx, 2.2, 0), '#e8e4da'));
  }
  return mergeGeometries(parts)!;
}

/** Long bus-park shelter: grey/blue corrugated roof on posts with a bench (bus park has two — catalogue). */
function busShelterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(24, 0.1, 3.6).translate(0, 3, 0), '#7d8a96'),
    // Darker fascia strip along the roof edge — the corrugated sheet's shadow line.
    tintGeo(new THREE.BoxGeometry(24.1, 0.22, 3.7).translate(0, 2.86, 0), '#5f6e7a'),
    tintGeo(new THREE.BoxGeometry(22, 0.07, 0.5).translate(0, 0.5, -1.25), '#6d5a44'),
  ];
  for (const sx of [-11, -5.5, 0, 5.5, 11]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 3, 0.14).translate(sx, 1.5, -1.5), '#5a5e63'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 3, 0.14).translate(sx, 1.5, 1.5), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** Ticket kiosk: small booth with a dark counter window band and a flat overhanging roof. */
function kioskGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(2.2, 2.3, 2.2).translate(0, 1.15, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(1.9, 0.7, 0.06).translate(0, 1.45, 1.12), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(2.3, 0.08, 0.5).translate(0, 1.02, 1.3), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(2.7, 0.12, 2.7).translate(0, 2.42, 0), '#7d8a96'),
  ])!;
}

/**
 * MAH-003 station shelter: a long open-sided corrugated roof on steel
 * columns with a bench line (imagery: two parallel ~60–70 m shelters in
 * the northern third, light-grey roofs; a third darker one mid-south).
 * Length and roof tint are parameters so the anchor station's three
 * shelters share one builder; generic bus stations keep the shorter
 * busShelterGeometry above.
 */
function stationShelterGeometry(len: number, roofHex: string): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.1, 11).translate(0, 4.2, 0), roofHex),
    tintGeo(new THREE.BoxGeometry(len + 0.2, 0.3, 11.2).translate(0, 4.0, 0), '#5f6e7a'),
    tintGeo(new THREE.BoxGeometry(len - 4, 0.07, 0.5).translate(0, 0.5, -3.4), '#6d5a44'),
  ];
  const n = Math.max(2, Math.round(len / 5.5));
  for (let i = 0; i <= n; i++) {
    const sx = -len / 2 + (i / n) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.16, 4.2, 0.16).translate(sx, 2.1, -5.2), '#5a5e63'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.16, 4.2, 0.16).translate(sx, 2.1, 5.2), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-003 ticket-counter building: the southern of the northern pair —
 * a long single-storey open-front block with a dark ticket-window band
 * on a raised platform and blue steel columns (imagery, place photos).
 * The pale sign band carries no lettering (no textures in this view).
 */
function ticketBuildingGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 3.0, 5).translate(0, 1.5, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(len + 0.6, 0.15, 5.8).translate(0, 3.1, 0), '#7d8a96'),
    // Ticket-window band + counter ledge on the +z (bay) face.
    tintGeo(new THREE.BoxGeometry(len * 0.9, 0.8, 0.08).translate(0, 1.55, 2.53), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.9, 0.08, 0.5).translate(0, 1.1, 2.72), '#8a8f96'),
    // Pale sign band above the windows (lettering not modelled).
    tintGeo(new THREE.BoxGeometry(len * 0.5, 0.5, 0.06).translate(0, 2.62, 2.53), '#f2efe8'),
    // Raised platform along the front.
    tintGeo(new THREE.BoxGeometry(len + 1, 0.35, 2.2).translate(0, 0.18, 3.6), '#b9b4aa'),
  ];
  const n = Math.max(2, Math.round(len / 4));
  for (let i = 0; i <= n; i++) {
    const sx = -len / 2 + (i / n) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.18, 3.0, 0.18).translate(sx, 1.5, 2.62), '#2e5f9e'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-003 waiting benches: three slatted bench rows on blue columns —
 * the waiting area beside the northern bays (imagery: benches under a
 * blue translucent roof on blue columns). The roof is a separate
 * translucent mesh (waitingRoofGeometry).
 */
function waitingBenchesGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const bz of [-1.6, 0, 1.6]) {
    parts.push(tintGeo(new THREE.BoxGeometry(8.6, 0.07, 0.5).translate(0, 0.48, bz), '#6d5a44'));
    parts.push(tintGeo(new THREE.BoxGeometry(8.6, 0.4, 0.06).translate(0, 0.85, bz - 0.28), '#6d5a44'));
    for (const lx of [-4, 0, 4]) parts.push(tintGeo(new THREE.BoxGeometry(0.12, 0.48, 0.44).translate(lx, 0.24, bz), '#4a4238'));
  }
  for (const sx of [-4.6, 4.6]) for (const sz of [-2.2, 2.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 2.7, 0.14).translate(sx, 1.35, sz), '#2e5f9e'));
  }
  return mergeGeometries(parts)!;
}

/** Blue translucent waiting-area roof slab (own transparent material). */
function waitingRoofGeometry(): THREE.BufferGeometry {
  return tintGeo(new THREE.BoxGeometry(10, 0.08, 5.2).translate(0, 2.74, 0), '#4a86c8');
}

/**
 * MAH-003 station wall + fence: a low weathered blue concrete wall
 * with steel posts and two rails above (imagery: blue wall +
 * chain-link fence separating southern parking from the interior; the
 * mesh itself is suggested by the rails — no alpha textures here).
 */
function stationWallGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.9, 0.25).translate(0, 0.45, 0), '#3a5f8a'),
    tintGeo(new THREE.BoxGeometry(len, 0.06, 0.06).translate(0, 1.85, 0), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 1.35, 0), '#8a8f96'),
  ];
  const n = Math.max(2, Math.round(len / 3));
  for (let i = 0; i <= n; i++) {
    const sx = -len / 2 + (i / n) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 1.9, 0.1).translate(sx, 0.95, 0), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-003 concrete apron: a pale slab under the northern shelters and
 * ticket building with black-and-white striped kerb blocks around its
 * edge (imagery: concrete apron with B/W kerbs in the developed north;
 * dirt/gravel elsewhere — the ground shader carries that contrast).
 */
function apronSlabGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.06, d).translate(0, 0.03, 0), '#c9c4b8'),
  ];
  const seg = 2;
  const nx = Math.max(2, Math.round(w / seg));
  const nz = Math.max(2, Math.round(d / seg));
  for (let i = 0; i < nx; i++) {
    const x = -w / 2 + ((i + 0.5) / nx) * w;
    const hex = i % 2 === 0 ? '#22242a' : '#e8e4da';
    parts.push(tintGeo(new THREE.BoxGeometry(w / nx, 0.18, 0.3).translate(x, 0.09, -d / 2 + 0.15), hex));
    parts.push(tintGeo(new THREE.BoxGeometry(w / nx, 0.18, 0.3).translate(x, 0.09, d / 2 - 0.15), hex));
  }
  for (let i = 0; i < nz; i++) {
    const z = -d / 2 + ((i + 0.5) / nz) * d;
    const hex = i % 2 === 0 ? '#e8e4da' : '#22242a';
    parts.push(tintGeo(new THREE.BoxGeometry(0.3, 0.18, d / nz).translate(-w / 2 + 0.15, 0.09, z), hex));
    parts.push(tintGeo(new THREE.BoxGeometry(0.3, 0.18, d / nz).translate(w / 2 - 0.15, 0.09, z), hex));
  }
  return mergeGeometries(parts)!;
}

/**
 * Hospital torana gate: two green pillars carrying a sign beam, each pillar
 * topped with a stepped shikhara finial (Mahakali Provincial Hospital's
 * ornate entrance — catalogue: "green pillars, 2 shikhara finials,
 * Devanagari sign"). The sign board takes a pale face; the lettering is
 * not modelled (no textures in this view).
 */
function toranaGateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-3.2, 3.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.7, 4.6, 0.7).translate(sx, 2.3, 0), '#2f6e46'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.95, 0.25, 0.95).translate(sx, 4.72, 0), '#e8e4da'));
    // Stepped shikhara finial: three shrinking tiers and a tip.
    parts.push(tintGeo(new THREE.BoxGeometry(0.6, 0.4, 0.6).translate(sx, 5.05, 0), '#b03a30'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.44, 0.38, 0.44).translate(sx, 5.44, 0), '#b03a30'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.28, 0.36, 0.28).translate(sx, 5.8, 0), '#b03a30'));
    parts.push(tintGeo(new THREE.ConeGeometry(0.14, 0.4, 6).translate(sx, 6.18, 0), '#c9a227'));
  }
  // Sign beam spanning the pillars, with a pale board face on both sides.
  parts.push(tintGeo(new THREE.BoxGeometry(7.6, 0.85, 0.35).translate(0, 4.25, 0), '#2f6e46'));
  parts.push(tintGeo(new THREE.BoxGeometry(7.0, 0.6, 0.4).translate(0, 4.25, 0), '#f2efe8'));
  parts.push(tintGeo(new THREE.BoxGeometry(7.8, 0.12, 0.55).translate(0, 4.74, 0), '#1f4d30'));
  return mergeGeometries(parts)!;
}

/**
 * Hospital circular garden: a round lawn disc with a pale ring path and a
 * small flower bed at the centre (catalogue: blocks "around dirt courtyard
 * + circular garden"). Flat geometry, vertex-coloured like the other POI
 * props; the real grove trees come from the landscape pass.
 */
function circularGardenGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CircleGeometry(7, 20).rotateX(-Math.PI / 2).translate(0, 0.05, 0), '#7fb55f'),
    tintGeo(new THREE.RingGeometry(5.4, 7, 20).rotateX(-Math.PI / 2).translate(0, 0.07, 0), '#d9cfb8'),
    tintGeo(new THREE.CircleGeometry(1.6, 12).rotateX(-Math.PI / 2).translate(0, 0.09, 0), '#c9b088'),
    tintGeo(new THREE.CylinderGeometry(0.5, 0.6, 0.35, 8).translate(0, 0.18, 0), '#b03a30'),
  ])!;
}

/**
 * Siddhanath temple sanctum: a bright yellow block with red trim under a
 * 2-tier pagoda shikhara and golden finial, fronted by a 3-arch mandapa
 * porch (catalogue: "bright yellow, red trim, 2-tier pagoda shikhara,
 * 3-arch mandapa"). The mandapa sits on the local +z side, the same
 * frontage convention as the hospital garden offset.
 */
function templeSanctumGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Sanctum block and its red trim band near the top.
    tintGeo(new THREE.BoxGeometry(8, 5, 6).translate(0, 2.5, 0), '#f2c230'),
    tintGeo(new THREE.BoxGeometry(8.3, 0.5, 6.3).translate(0, 4.6, 0), '#b03a30'),
    tintGeo(new THREE.BoxGeometry(8.3, 0.35, 6.3).translate(0, 0.18, 0), '#b03a30'),
  ];
  // 2-tier pagoda shikhara: two shrinking stepped tiers, red then dark,
  // each with an overhanging eave slab, topped by the golden finial.
  parts.push(tintGeo(new THREE.BoxGeometry(6.4, 0.3, 5.0).translate(0, 5.15, 0), '#b03a30'));
  parts.push(tintGeo(new THREE.BoxGeometry(5.2, 1.1, 4.0).translate(0, 5.85, 0), '#b03a30'));
  parts.push(tintGeo(new THREE.BoxGeometry(4.4, 0.28, 3.4).translate(0, 6.54, 0), '#5a3a30'));
  parts.push(tintGeo(new THREE.BoxGeometry(3.4, 1.0, 2.7).translate(0, 7.18, 0), '#5a3a30'));
  parts.push(tintGeo(new THREE.ConeGeometry(0.5, 1.1, 8).translate(0, 8.23, 0), '#c9a227'));
  parts.push(tintGeo(new THREE.SphereGeometry(0.22, 8, 6).translate(0, 8.9, 0), '#c9a227'));
  // 3-arch mandapa porch on the +z front: flat slab roof on four short
  // pillars, three dark arch recesses separated by red bands.
  parts.push(tintGeo(new THREE.BoxGeometry(7.6, 0.3, 3.2).translate(0, 3.35, 4.4), '#b03a30'));
  for (const sx of [-3.4, -1.15, 1.15, 3.4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.35, 3.2, 0.35).translate(sx, 1.6, 5.6), '#f2c230'));
  }
  for (const ax of [-2.3, 0, 2.3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.5, 2.4, 0.25).translate(ax, 1.5, 3.15), '#2b2f36'));
  }
  for (const bx of [-1.15, 1.15]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.35, 2.6, 0.3).translate(bx, 1.6, 3.15), '#b03a30'));
  }
  return mergeGeometries(parts)!;
}

/**
 * Completeness Round — generic village shrine for mapped places of worship
 * that have no temple building in the data (the common case: OSM/OFM carry
 * the POI, Overture footprints rarely carry a temple class). A small
 * plinth, plain walls and a two-tier pyramidal roof with a finial — the
 * generic temple silhouette, no name, no iconography. ~84 tris.
 */
function genericShrineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(3.6, 0.5, 3.6).translate(0, 0.25, 0), '#cbbfa8'),
    tintGeo(new THREE.BoxGeometry(2.8, 2.0, 2.8).translate(0, 1.5, 0), '#e8e0cc'),
    tintGeo(new THREE.BoxGeometry(3.4, 0.25, 3.4).translate(0, 2.62, 0), '#b8562f'),
    tintGeo(new THREE.ConeGeometry(2.2, 1.1, 4).rotateY(Math.PI / 4).translate(0, 3.3, 0), '#c4462f'),
    tintGeo(new THREE.BoxGeometry(2.2, 0.22, 2.2).translate(0, 3.95, 0), '#b8562f'),
    tintGeo(new THREE.ConeGeometry(1.4, 0.9, 4).rotateY(Math.PI / 4).translate(0, 4.5, 0), '#8a4a34'),
    tintGeo(new THREE.ConeGeometry(0.28, 0.7, 8).translate(0, 5.3, 0), '#c9a227'),
    // Dark doorway recess on the +z front.
    tintGeo(new THREE.BoxGeometry(0.9, 1.5, 0.15).translate(0, 1.25, 1.42), '#2b2f36'),
  ];
  return mergeGeometries(parts)!;
}

/**
 * Checkered temple courtyard: a flat 16 × 12 m checkerboard of 1 m tiles
 * alternating pale and dark grey (catalogue: "checkered courtyard"),
 * laid at ground level in front of the mandapa.
 */
function checkeredCourtyardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let ix = 0; ix < 16; ix++) {
    for (let iz = 0; iz < 12; iz++) {
      const hex = (ix + iz) % 2 === 0 ? '#e8e4da' : '#5a5e63';
      parts.push(tintGeo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(ix - 7.5, 0.05, iz - 5.5), hex));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * Campus cricket pitch: a long worn dirt strip (22 m) with pale crease
 * lines and three stumps at each end (catalogue: "huge grass maidan
 * with dirt cricket pitch"). The strip runs along local +x, the same
 * frontage convention as the school yard.
 */
function cricketPitchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.PlaneGeometry(22, 3).rotateX(-Math.PI / 2).translate(0, 0.05, 0), '#c8a878'),
  ];
  for (const end of [-1, 1]) {
    const cx = end * 9.5;
    // Crease line across the strip.
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 0.03, 2.8).translate(cx, 0.07, 0), '#e8e4da'));
    // Three stumps on the crease.
    for (const sz of [-0.35, 0, 0.35]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.7, 0.08).translate(cx, 0.35, sz), '#e8dcc0'));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * Maidan pavilion: a small open shelter with a corrugated tin roof on
 * posts and a long bench — where players and spectators sit at the
 * maidan edge (catalogue: campus maidan; schools all have dirt/grass
 * yards with goal frames, the campus yard is the full-size version).
 */
function pavilionGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(10, 0.1, 3.4).translate(0, 2.8, 0), '#7d8a96'),
    tintGeo(new THREE.BoxGeometry(10.1, 0.2, 3.5).translate(0, 2.66, 0), '#5f6e7a'),
    tintGeo(new THREE.BoxGeometry(9, 0.07, 0.5).translate(0, 0.5, -0.9), '#6d5a44'),
    tintGeo(new THREE.BoxGeometry(9, 0.4, 0.06).translate(0, 0.85, -1.15), '#6d5a44'),
  ];
  for (const sx of [-4.6, -2.3, 0, 2.3, 4.6]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.8, 0.12).translate(sx, 1.4, -1.4), '#5a5e63'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.8, 0.12).translate(sx, 1.4, 1.4), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** Market shed: long rusty tin roof on posts (vegetable market sheds — catalogue). */
function marketShedGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(12, 0.08, 4.5).rotateX(0.08).translate(0, 2.6, 0), '#9a5a3c'),
  ];
  for (const sx of [-5.5, 0, 5.5]) for (const sz of [-1.9, 1.9]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.6, 0.12).translate(sx, 1.3, sz), '#6d5a44'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-004 compound wall: a low brick wall with a concrete coping,
 * steel posts and two rails above (imagery: low brick + chain-link
 * + hedge on the executive compound's north side; the mesh itself
 * is suggested by the rails — no alpha textures here).
 */
function compoundWallGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.9, 0.25).translate(0, 0.45, 0), '#9a5a44'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 0.94, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(len, 0.06, 0.06).translate(0, 1.85, 0), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 1.35, 0), '#8a8f96'),
  ];
  const n = Math.max(2, Math.round(len / 3));
  for (let i = 0; i <= n; i++) {
    const sx = -len / 2 + (i / n) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 1.9, 0.1).translate(sx, 0.95, 0), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-004 hedge line: a trimmed green hedge inside the north wall. */
function hedgeGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.8, 0.7).translate(0, 0.4, 0), '#4a7a3a'),
    tintGeo(new THREE.BoxGeometry(len, 0.15, 0.55).translate(0, 0.87, 0), '#568a42'),
  ])!;
}

/** MAH-004 guard hut: small white hut inside the north wall by the gateway. */
function guardHutGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(2.2, 2.4, 2.2).translate(0, 1.2, 0), '#f2efe8'),
    tintGeo(new THREE.BoxGeometry(2.6, 0.12, 2.6).translate(0, 2.46, 0), '#7d8a96'),
    tintGeo(new THREE.BoxGeometry(1.6, 0.6, 0.06).translate(0, 1.6, 1.11), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(0.06, 1.8, 0.7).translate(1.11, 0.9, 0), '#4a4238'),
  ])!;
}

/**
 * MAH-004 arched gateway: red pillars with white caps carrying a
 * sign beam (place photo: red/white arched gateway; exact position
 * UNVERIFIED). The pale board face carries no lettering — official
 * text/seals are never invented (user directive 2026-11-30).
 */
function municipalGatewayGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-3.2, 3.2]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.7, 4.4, 0.7).translate(sx, 2.2, 0), '#b03a30'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.95, 0.25, 0.95).translate(sx, 4.52, 0), '#f2efe8'));
  }
  parts.push(tintGeo(new THREE.BoxGeometry(7.6, 0.8, 0.4).translate(0, 4.0, 0), '#b03a30'));
  parts.push(tintGeo(new THREE.BoxGeometry(6.9, 0.55, 0.44).translate(0, 4.0, 0), '#f2efe8'));
  parts.push(tintGeo(new THREE.BoxGeometry(7.8, 0.12, 0.55).translate(0, 4.46, 0), '#8c2f28'));
  return mergeGeometries(parts)!;
}

/**
 * MAH-004 executive block: a 2-storey flat-roof block with dark
 * window bands. Variants: the west mustard-yellow block gets a
 * columned portico + pale sign board (no lettering) on its +z face;
 * the south white/red block gets a red trim band and an unfinished
 * exposed-concrete panel on its −z (north) face — the part-built
 * state seen in Sep 2024 Street View.
 */
function executiveBlockGeometry(len: number, dep: number, wallHex: string, opts: { portico?: boolean; trimHex?: string; unfinishedNorth?: boolean } = {}): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 6.6, dep).translate(0, 3.3, 0), wallHex),
    tintGeo(new THREE.BoxGeometry(len + 0.5, 0.18, dep + 0.5).translate(0, 6.69, 0), '#8a8f96'),
  ];
  if (opts.trimHex) {
    parts.push(tintGeo(new THREE.BoxGeometry(len + 0.1, 0.4, dep + 0.1).translate(0, 6.2, 0), opts.trimHex));
  }
  // Window bands on both long faces (two floors).
  for (const fz of [dep / 2 + 0.03, -dep / 2 - 0.03]) {
    if (fz < 0 && opts.unfinishedNorth) continue;
    for (const wy of [2.2, 5.0]) {
      parts.push(tintGeo(new THREE.BoxGeometry(len * 0.88, 0.9, 0.06).translate(0, wy, fz), '#2b2f36'));
    }
  }
  if (opts.unfinishedNorth) {
    // Exposed concrete north face with formwork lines (part-built).
    parts.push(tintGeo(new THREE.BoxGeometry(len, 6.6, 0.12).translate(0, 3.3, -dep / 2 - 0.06), '#9a968c'));
    for (const ly of [1.65, 3.3, 4.95]) {
      parts.push(tintGeo(new THREE.BoxGeometry(len, 0.08, 0.13).translate(0, ly, -dep / 2 - 0.07), '#7d7a72'));
    }
  }
  if (opts.portico) {
    const pz = dep / 2;
    parts.push(tintGeo(new THREE.BoxGeometry(len * 0.5, 0.15, 2.2).translate(0, 3.2, pz + 1.1), '#ddd6c4'));
    for (const cx of [-len * 0.22, -len * 0.08, len * 0.08, len * 0.22]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.18, 3.2, 0.18).translate(cx, 1.6, pz + 2.0), '#b9b4aa'));
    }
    // Pale sign board above the portico (lettering not modelled).
    parts.push(tintGeo(new THREE.BoxGeometry(len * 0.42, 0.5, 0.06).translate(0, 3.55, pz + 0.04), '#f2efe8'));
    parts.push(tintGeo(new THREE.BoxGeometry(1.4, 2.4, 0.08).translate(0, 1.2, pz + 0.04), '#2b2f36'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-004 blue shed: small pale shed with a blue roof (imagery: blue sheds NE + S). */
function blueShedGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(4.2, 2.3, 3.2).translate(0, 1.15, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(4.6, 0.1, 3.6).translate(0, 2.35, 0), '#2e5f9e'),
    tintGeo(new THREE.BoxGeometry(0.8, 1.8, 0.06).translate(0, 0.9, 1.63), '#2b2f36'),
  ])!;
}

/** MAH-004 circular ground feature (W-central; function UNVERIFIED — plain disc only). */
function circleFeatureGeometry(r: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2).translate(0, 0.04, 0), '#c9bfa8'),
    tintGeo(new THREE.RingGeometry(r * 0.82, r, 20).rotateX(-Math.PI / 2).translate(0, 0.05, 0), '#b9ac8e'),
  ])!;
}

/**
 * MAH-004 flagpole: a plain pole with a simple crimson flag plane
 * before the south block (imagery: Nepal flagpole). No emblem
 * detail is modelled (user directive 2026-11-30).
 */
function municipalFlagpoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.05, 0.09, 7, 6).translate(0, 3.5, 0), '#8a8f96'),
    tintGeo(new THREE.SphereGeometry(0.1, 6, 5).translate(0, 7.05, 0), '#c9a227'),
    tintGeo(new THREE.BoxGeometry(1.5, 0.95, 0.03).translate(0.78, 6.4, 0), '#b03a30'),
  ])!;
}

/**
 * MAH-004 City Hall hall: side/end walls under a barrel-vault roof
 * (half-cylinder shell, light blue-grey corrugated — imagery) with
 * half-disc gable ends. Length along local x.
 */
function cityHallHallGeometry(len: number, wid: number): THREE.BufferGeometry {
  const R = wid / 2;
  const wallH = 4;
  const vault = new THREE.CylinderGeometry(R, R, len, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, wallH, 0);
  const capE = new THREE.CircleGeometry(R, 14, 0, Math.PI).rotateY(Math.PI / 2).translate(len / 2, wallH, 0);
  const capW = new THREE.CircleGeometry(R, 14, 0, Math.PI).rotateY(-Math.PI / 2).translate(-len / 2, wallH, 0);
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, wallH, 0.3).translate(0, wallH / 2, wid / 2 - 0.15), '#f0ece2'),
    tintGeo(new THREE.BoxGeometry(len, wallH, 0.3).translate(0, wallH / 2, -wid / 2 + 0.15), '#f0ece2'),
    tintGeo(new THREE.BoxGeometry(0.3, wallH, wid).translate(len / 2 - 0.15, wallH / 2, 0), '#f0ece2'),
    tintGeo(new THREE.BoxGeometry(0.3, wallH, wid).translate(-len / 2 + 0.15, wallH / 2, 0), '#f0ece2'),
    tintGeo(vault, '#9fb4c0'),
    tintGeo(capE, '#e8e4da'),
    tintGeo(capW, '#e8e4da'),
    // Dark window band along both side walls.
    tintGeo(new THREE.BoxGeometry(len * 0.9, 1.2, 0.06).translate(0, 2.4, wid / 2 + 0.02), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.9, 1.2, 0.06).translate(0, 2.4, -wid / 2 - 0.02), '#2b2f36'),
  ];
  return mergeGeometries(parts)!;
}

/**
 * MAH-004 City Hall foyer: 3-storey white/red-trim block with a
 * full-height glazed face, columned portico and entrance stairs on
 * the −x face (news photo). Length along local x.
 */
function cityHallFoyerGeometry(len: number, wid: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 9.9, wid).translate(0, 4.95, 0), '#f0ece2'),
    tintGeo(new THREE.BoxGeometry(len + 0.1, 0.5, wid + 0.1).translate(0, 9.4, 0), '#b03a30'),
    tintGeo(new THREE.BoxGeometry(len + 0.5, 0.2, wid + 0.5).translate(0, 10.0, 0), '#8a8f96'),
    // Full-height glazing on the entrance (−x) face.
    tintGeo(new THREE.BoxGeometry(0.08, 8.4, wid * 0.8).translate(-len / 2 - 0.04, 4.7, 0), '#24303c'),
    // Portico slab on four columns.
    tintGeo(new THREE.BoxGeometry(2.4, 0.18, wid * 0.7).translate(-len / 2 - 1.2, 4.2, 0), '#ddd6c4'),
  ];
  for (const cz of [-wid * 0.3, -wid * 0.1, wid * 0.1, wid * 0.3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.2, 4.2, 0.2).translate(-len / 2 - 2.2, 2.1, cz), '#b9b4aa'));
  }
  // Entrance stairs descending away from the portico.
  for (let i = 0; i < 3; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.9, 0.12, wid * 0.5).translate(-len / 2 - 2.5 - i * 0.9, 0.36 - i * 0.12, 0), '#b9b4aa'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-004 City Hall dirt access strip (no marked parking observed). */
function dirtAccessGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.03, 0), '#c9b088');
}

/**
 * MAH-010 Governments Parking forecourt (verified: labelled
 * parking on the north side of Airport Rd at Street-1 —
 * cobbled forecourt with benches/trees; the trees are real
 * OSM trees boosted in landscape.ts, never invented):
 * cobble-grey slab with two simple benches along its road
 * edge. Local +z faces the carriageway.
 */
function forecourtGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.08, d).translate(0, 0.04, 0), '#9a948a'),
  ];
  for (const bx of [-w / 4, w / 4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.9, 0.07, 0.45).translate(bx, 0.46, d / 2 - 1.1), '#6d5a44'));
    parts.push(tintGeo(new THREE.BoxGeometry(1.9, 0.4, 0.06).translate(bx, 0.72, d / 2 - 1.35), '#6d5a44'));
    for (const lx of [-0.8, 0.8]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.44, 0.4).translate(bx + lx, 0.22, d / 2 - 1.15), '#4a4238'));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-010 junction centre marker (verified: small centre
 * marker at the Hospital Link × Airport Rd crossroads):
 * a short tapered concrete post with a lighter cap band.
 * Form generic — no lettering.
 */
function centreMarkerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.16, 0.24, 0.85, 8).translate(0, 0.425, 0), '#b9b4aa'),
    tintGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 8).translate(0, 0.79, 0), '#e8e4da'),
  ])!;
}

/**
 * MAH-011 Hospital Chowk splitter island (verified triangular
 * island at the NW corner of Hospital Rd × Hospital Link):
 * a low concrete triangular slab with a lighter top. Form
 * generic — no lettering.
 */
function splitterIslandGeometry(r: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(r, r, 0.22, 3).translate(0, 0.11, 0), '#b9b4aa'),
    tintGeo(new THREE.CylinderGeometry(r * 0.68, r * 0.68, 0.08, 3).translate(0, 0.26, 0), '#e8e4da'),
  ])!;
}

/**
 * MAH-011 bus shelter (verified: one shelter with a red/blue
 * roof on the east side of Hospital Link just north of
 * Hospital Chowk, Street View Sep 2024): two concrete end
 * posts + back posts, blue roof slab with a red fascia
 * strip, bench. Open face is local +z (toward the road).
 */
function hospitalShelterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(5.2, 0.16, 2.2).translate(0, 2.55, 0), '#2e5f9e'),
    tintGeo(new THREE.BoxGeometry(5.3, 0.28, 0.08).translate(0, 2.38, 1.08), '#b03a30'),
    tintGeo(new THREE.BoxGeometry(4.6, 0.07, 0.45).translate(0, 0.48, -0.55), '#6d5a44'),
  ];
  for (const sx of [-2.3, 2.3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.28, 2.5, 0.28).translate(sx, 1.25, -0.85), '#b9b4aa'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.28, 2.5, 0.28).translate(sx, 1.25, 0.85), '#b9b4aa'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-011 culvert parapet (verified: concrete culvert
 * parapets on Eye Marg near the Eye Hospital; bridge
 * segment on Hospital Rd W of Hospital Chowk): a low
 * concrete wall with a lighter cap, along the road edge.
 */
function culvertParapetGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.55, 0.25).translate(0, 0.28, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.33).translate(0, 0.59, 0), '#e8e4da'),
  ])!;
}

/** MAH-011 veterinary compound wall segment (plain masonry + coping). */
function vetWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.5, 0.25).translate(0, 0.75, 0), '#e8e2d4'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 1.54, 0), '#b9b4aa'),
  ])!;
}

/**
 * MAH-011 veterinary open waiting shed (verified open shed in
 * the compound): four posts + a flat metal roof slab.
 */
function vetShedGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.1, dep).translate(0, 2.4, 0), '#7d8a96'),
  ];
  for (const sx of [-len / 2 + 0.3, len / 2 - 0.3]) for (const sz of [-dep / 2 + 0.3, dep / 2 - 0.3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.4, 0.12).translate(sx, 1.2, sz), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-011 pharmacy shopfront treatment (verified shop rows
 * at Hospital Chowk — Shaubhagya Medico's blue-front row):
 * a paved slab + a blue awning on two posts + a counter
 * block. Local +z faces the carriageway. No lettering.
 */
function pharmacyFrontageGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(8, 0.08, 3).translate(0, 0.04, 0), '#9a948a'),
    tintGeo(new THREE.BoxGeometry(7.6, 0.08, 1.8).translate(0, 2.5, 0.4), '#2e5f9e'),
    tintGeo(new THREE.BoxGeometry(6.5, 0.9, 0.5).translate(0, 0.45, -0.9), '#e8e4da'),
  ];
  for (const sx of [-3.4, 3.4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 2.5, 0.1).translate(sx, 1.25, 1.2), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-012 Pusplal Chowk apron (verified Y/X junction where
 * Campus Rd and Science Campus Road meet at the triangular
 * park's south apex): a low concrete apron slab. Form
 * generic — no lettering, no invented island furniture.
 */
function pusplalApronGeometry(w: number, d: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(w, 0.1, d).translate(0, 0.05, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(w * 0.9, 0.06, d * 0.9).translate(0, 0.13, 0), '#c9c4b8'),
  ])!;
}

/**
 * MAH-012 football pitch markings (verified: white-marked
 * pitch ~100×60 m EST on the FWU / Siddhanath Multiple
 * Campus maidan): boundary lines, halfway line and centre
 * circle as thin white strips just above the grass. Drawn
 * only on a qualifying grass/field area in the data — the
 * catalogue's dirt cricket pitch was NOT observed and is
 * not modelled.
 */
function footballPitchGeometry(w: number, d: number): THREE.BufferGeometry {
  const t = 0.12; // line width
  const y = 0.06;
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.02, t).translate(0, y, -d / 2), '#f2f0ea'),
    tintGeo(new THREE.BoxGeometry(w, 0.02, t).translate(0, y, d / 2), '#f2f0ea'),
    tintGeo(new THREE.BoxGeometry(t, 0.02, d).translate(-w / 2, y, 0), '#f2f0ea'),
    tintGeo(new THREE.BoxGeometry(t, 0.02, d).translate(w / 2, y, 0), '#f2f0ea'),
    tintGeo(new THREE.BoxGeometry(t, 0.02, d).translate(0, y, 0), '#f2f0ea'),
    tintGeo(new THREE.RingGeometry(9.0, 9.3, 28).rotateX(-Math.PI / 2).translate(0, y, 0), '#f2f0ea'),
    tintGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 10).translate(0, y, 0), '#f2f0ea'),
  ];
  return mergeGeometries(parts)!;
}

/** MAH-012 Sunrise compound wall segment (photo-verified grey wall + coping). */
function sunriseWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.8, 0.25).translate(0, 0.9, 0), '#9a948a'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 1.84, 0), '#b9b4aa'),
  ])!;
}

/**
 * MAH-012 Sunrise gate (photo-verified maroon gate + arch):
 * two maroon posts, a maroon gate leaf and an arch beam
 * above. The SUNRISE lettering is recorded in the
 * reference only — no readable text is modelled.
 */
function sunriseGateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.35, 2.6, 0.35).translate(-2.5, 1.3, 0), '#6e1423'),
    tintGeo(new THREE.BoxGeometry(0.35, 2.6, 0.35).translate(2.5, 1.3, 0), '#6e1423'),
    tintGeo(new THREE.BoxGeometry(5.4, 0.5, 0.3).translate(0, 2.75, 0), '#6e1423'),
    tintGeo(new THREE.BoxGeometry(4.6, 1.4, 0.08).translate(0, 0.85, 0), '#6e1423'),
  ])!;
}

/**
 * MAH-012 school frontage treatment (generic paved
 * forecourt at named school/college anchors — schools all
 * have dirt/grass yards and forecourts; no wall or gate is
 * claimed beyond Sunrise's photo-verified compound): a
 * paved slab + a bench. Local +z faces the carriageway.
 */
function schoolFrontageGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(9, 0.08, 4).translate(0, 0.04, 0), '#c9c4b8'),
    tintGeo(new THREE.BoxGeometry(1.9, 0.07, 0.45).translate(-2.5, 0.46, 1.2), '#6d5a44'),
    tintGeo(new THREE.BoxGeometry(1.9, 0.4, 0.06).translate(-2.5, 0.72, 0.95), '#6d5a44'),
  ];
  for (const lx of [-3.3, -1.7]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.44, 0.4).translate(lx, 0.22, 1.15), '#4a4238'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-013 plot compound wall segment (verified character:
 * concrete/brick compound walls around detached houses in
 * walled plots — satellite + Street View): a masonry wall
 * with a concrete coping cap. Generic — no per-plot design
 * is invented (the rectangle follows each footprint's own
 * dominant-axis frame in residentialBlocks.ts).
 */
function plotWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.6, 0.25).translate(0, 0.8, 0), '#c9b8a3'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 1.64, 0), '#b9b4aa'),
  ])!;
}

/**
 * MAH-013 plot gate (verified character: metal gates in
 * the compound walls): two concrete posts + a dark metal
 * gate leaf spanning the 3 m wall gap. No lettering.
 */
function plotGateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.3, 1.9, 0.3).translate(-1.5, 0.95, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(0.3, 1.9, 0.3).translate(1.5, 0.95, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(2.8, 1.3, 0.06).translate(0, 0.75, 0), '#3d444b'),
    tintGeo(new THREE.BoxGeometry(2.8, 0.08, 0.08).translate(0, 1.44, 0), '#5a5e63'),
  ])!;
}

/**
 * MAH-013 rooftop water tank (verified in 19z satellite —
 * black rooftop tanks are common on the flat concrete
 * roofs): a black cylinder tank on a low plinth with a
 * lid. Placed at the data building height (heuristic).
 */
/**
 * AREA-009 Stage 3 close-up courtyard (see
 * docs/areas/AREA-009-GEOGRAPHIC-REFERENCE.md): clay pot at a
 * courtyard wall base — terracotta, everyday plot
 * furniture, parametric (exact pots per plot
 * UNVERIFIED).
 */
function courtyardPotGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.22, 0.16, 0.4, 8).translate(0, 0.2, 0), '#a35a32'),
    tintGeo(new THREE.CylinderGeometry(0.24, 0.22, 0.06, 8).translate(0, 0.42, 0), '#8a4a28'),
  ])!;
}

/** AREA-009 courtyard bucket at the hand-pump side. */
function courtyardBucketGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.16, 0.12, 0.28, 8).translate(0, 0.14, 0), '#3d5a73'),
    tintGeo(new THREE.BoxGeometry(0.3, 0.03, 0.03).translate(0, 0.3, 0), '#2e2e30'),
  ])!;
}

/** AREA-009 gate hinge: small dark metal plate + pin. */
function gateHingeGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.06, 0.18, 0.12).translate(0, 0, 0), '#2e2e30'),
    tintGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6).translate(0, 0, 0.06), '#5a5e63'),
  ])!;
}

/* Stage 6 mango leaf tones (same family as landscape's
 * mangoGreens, darker/denser than generic canopy). */
const MANGO_GREENS = ['#2f7a33', '#357f3a', '#2a6e30', '#3d8a42', '#27632b'];
const MANGO_FRUIT = ['#7fae3f', '#a8b83e', '#d9a83c', '#c98a2e'];

/**
 * AAA Stage 6 (A3) individual mango tree for the
 * AREA-009 test plot: seeded crown width/height/
 * asymmetry, trunk lean, leaf tone and hanging fruit
 * (mangoVariation) so it never reads as a copy of the
 * pooled crowns or of another seeded mango. Fruit is
 * parametric dressing (per-plot fruiting UNVERIFIED).
 */
function mangoTreeGeometry(s: number, v: MangoVariation, seed: number): THREE.BufferGeometry {
  const r = rng(seed ^ 0x66727569);
  const base = Math.floor(v.tone * MANGO_GREENS.length) % MANGO_GREENS.length;
  const pick = (k: number) => MANGO_GREENS[(base + k) % MANGO_GREENS.length];
  const crown = (rad: number, x: number, y: number, z: number, hex: string) =>
    tintGeo(new THREE.IcosahedronGeometry(rad, 0)
      .scale(v.crownW, 0.82 * v.crownH, v.crownW * (0.9 + v.asym * 0.3))
      .translate(x, y, z), hex);
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.CylinderGeometry(0.16 * s, 0.3 * s, 3.2 * s, 6).toNonIndexed()
      .rotateZ(v.lean).translate(Math.sin(v.lean) * 1.6 * s, 1.6 * s, 0), '#5d4630'),
    tintGeo(new THREE.CylinderGeometry(0.06 * s, 0.11 * s, 1.9 * s, 5).toNonIndexed()
      .rotateZ(0.7 + v.asym * 0.5).translate((0.55 + v.asym * 0.4) * s, 3.5 * s, 0), '#5d4630'),
    crown(2.15 * s, v.asym * 0.5 * s, 5.1 * s, 0, pick(0)),
    crown(1.5 * s, (1.35 + v.asym) * s, 4.35 * s, 0.5 * s, pick(2)),
    crown(1.35 * s, (-1.25 + v.asym * 0.6) * s, 4.55 * s, -0.45 * s, pick(4)),
    crown(1.1 * s, 0.2 * s, 6.2 * s * v.crownH, -0.3 * s, pick(1)),
  ];
  // Hanging fruit at the crown underside rim.
  for (let i = 0; i < v.fruit; i++) {
    const ang = r() * Math.PI * 2;
    const rad = (1.1 + r() * 1.3) * s * v.crownW;
    const fx = Math.cos(ang) * rad + v.asym * 0.5 * s;
    const fz = Math.sin(ang) * rad * 0.9;
    const fy = (3.7 + r() * 0.9) * s;
    parts.push(tintGeo(
      new THREE.IcosahedronGeometry(0.09 * s, 0).scale(1, 1.25, 1).translate(fx, fy, fz),
      MANGO_FRUIT[Math.floor(r() * MANGO_FRUIT.length)],
    ));
  }
  return mergeGeometries(parts)!;
}

/** Stage 6 leaf-litter patch: flat irregular disc, dry-leaf tones. */
function leafLitterGeometry(s: number, tone: number): THREE.BufferGeometry {
  const hex = ['#8a6b35', '#7a5c2e', '#96793c', '#6e5a33'][Math.floor(tone * 4) % 4];
  return tintGeo(new THREE.CircleGeometry(0.5 * s, 7).rotateX(-Math.PI / 2).scale(1, 1, 0.72).translate(0, 0.02, 0), hex);
}

/** Stage 6 bare-soil patch: flat disc, damp/dry earth tones. */
function soilPatchGeometry(s: number, tone: number): THREE.BufferGeometry {
  const hex = ['#6b543a', '#7d6444', '#5d4a33', '#8a7050'][Math.floor(tone * 4) % 4];
  return tintGeo(new THREE.CircleGeometry(0.55 * s, 8).rotateX(-Math.PI / 2).scale(1, 1, 0.8).translate(0, 0.015, 0), hex);
}

function waterTankGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(1.4, 0.25, 1.4).translate(0, 0.12, 0), '#b9b4aa'),
    tintGeo(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 12).translate(0, 0.8, 0), '#1c1e20'),
    tintGeo(new THREE.CylinderGeometry(0.58, 0.58, 0.08, 12).translate(0, 1.39, 0), '#2e2e30'),
  ])!;
}

/**
 * MAH-013 corner-shop frontage (verified: small shops only
 * on main-road edges — kirana/cosmetics/store frontages):
 * a paved slab + awning on two posts + a counter block.
 * Local +z faces the carriageway. No lettering, no
 * business identity invented.
 */
function cornerShopGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(7, 0.08, 3).translate(0, 0.04, 0), '#9a948a'),
    tintGeo(new THREE.BoxGeometry(6.6, 0.08, 1.7).translate(0, 2.4, 0.35), '#b03a30'),
    tintGeo(new THREE.BoxGeometry(5.6, 0.9, 0.5).translate(0, 0.45, -0.8), '#e8e4da'),
  ];
  for (const sx of [-3, 3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 2.4, 0.1).translate(sx, 1.2, 1.1), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-013 unfinished concrete frame (verified existence:
 * one bare concrete frame in the west block, 19z
 * satellite): columns + two floor slabs + rebar stubs, no
 * walls. Form generic — the exact structure is not
 * surveyed; the spot is data-derived (residentialBlocks.ts).
 */
function unfinishedFrameGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.25, d).translate(0, 3.1, 0), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(w, 0.25, d).translate(0, 6.1, 0), '#c9c4b8'),
  ];
  for (const sx of [-w / 2 + 0.4, 0, w / 2 - 0.4]) {
    for (const sz of [-d / 2 + 0.4, d / 2 - 0.4]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.35, 6.2, 0.35).translate(sx, 3.1, sz), '#a8a29a'));
      parts.push(tintGeo(new THREE.BoxGeometry(0.06, 0.9, 0.06).translate(sx, 6.6, sz), '#6e6257'));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-013 vacant-plot patch (verified: vacant/dirt plots
 * in the west block, incl. the large dirt plot near Hope
 * Community Church): a flat dirt patch with a low mound
 * and scattered stones. Placed only on data grass/field
 * areas.
 */
function vacantPlotGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.06, d).translate(0, 0.03, 0), '#b09a72'),
    tintGeo(new THREE.BoxGeometry(w * 0.3, 0.35, d * 0.25).translate(-w * 0.2, 0.17, d * 0.15), '#a8906a'),
  ];
  for (const [sx, sz] of [[-0.35, -0.3], [0.3, 0.25], [0.1, -0.35]] as const) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.4, 0.2, 0.32).rotateY(sx * 2).translate(sx * w, 0.1, sz * d), '#8a8478'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 Airport Rd north-strip shopfront (verified: the
 * Ward 4 ribbon shops front Airport Rd — auto parts,
 * snacks, pharmacy, paint, wine shop; shopfronts/shutters
 * UNVERIFIED): a paved forecourt slab + awning on posts +
 * a counter block. Local +z faces the carriageway. No
 * lettering, no business identity invented.
 */
function wfShopfrontGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(8, 0.08, 3.4).translate(0, 0.04, 0), '#9a948a'),
    tintGeo(new THREE.BoxGeometry(7.6, 0.08, 2).translate(0, 2.6, 0.4), '#8a4a3a'),
    tintGeo(new THREE.BoxGeometry(6.4, 1, 0.6).translate(0, 0.5, -0.9), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(6.4, 1.6, 0.1).translate(0, 1.6, -1.2), '#5a5e63'),
  ];
  for (const sx of [-3.6, 3.6]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 2.6, 0.1).translate(sx, 1.3, 1.3), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 institution frontage (verified: schools/college
 * sit behind the Airport Rd north frontage and on the
 * Gobralya frontage — Baijnath Engineering College,
 * United Public Secondary School, Ace Public School): a
 * paved slab + bench + low planter blocks. Local +z faces
 * the road. No lettering, no invented institution detail.
 */
function wfInstitutionGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(9, 0.08, 4).translate(0, 0.04, 0), '#a39c90'),
    tintGeo(new THREE.BoxGeometry(3.2, 0.1, 0.5).translate(0, 0.45, -0.4), '#8a8478'),
    tintGeo(new THREE.BoxGeometry(1.2, 0.5, 0.6).translate(-3.2, 0.25, 1), '#7a8a6a'),
    tintGeo(new THREE.BoxGeometry(1.2, 0.5, 0.6).translate(3.2, 0.25, 1), '#7a8a6a'),
  ];
  for (const sx of [-1.4, 1.4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 0.45, 0.45).translate(sx, 0.22, -0.4), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 Simsar Villa hotel forecourt (verified: a hotel
 * at the Gobralya-18 bend; extent parametric): a paved
 * forecourt slab + gate posts + low wall runs. Local +z
 * faces the road. No lettering, no invented signage.
 */
function wfSimsarForecourtGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(10, 0.08, 6).translate(0, 0.04, 0), '#a39c90'),
    tintGeo(new THREE.BoxGeometry(3.4, 0.9, 0.25).translate(-3.3, 0.45, 3), '#c9b8a3'),
    tintGeo(new THREE.BoxGeometry(3.4, 0.9, 0.25).translate(3.3, 0.45, 3), '#c9b8a3'),
    tintGeo(new THREE.BoxGeometry(0.3, 1.6, 0.3).translate(-1.6, 0.8, 3), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(0.3, 1.6, 0.3).translate(1.6, 0.8, 3), '#b9b4aa'),
    tintGeo(new THREE.BoxGeometry(2.9, 1.1, 0.06).translate(0, 0.65, 3), '#3d444b'),
  ];
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 cricket oval (verified: the Bajinath cricket
 * ground behind the Airport Rd north frontage is open
 * oval ground — no stands or structures beyond data):
 * a flattened oval disc + centre pitch strip + boundary
 * rope ring. Placed only on a qualifying data grass/field
 * area (westernFrontage.ts).
 */
function wfCricketGroundGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const oval = new THREE.CylinderGeometry(0.5, 0.5, 0.06, 28).scale(w, 1, d);
  parts.push(tintGeo(oval.translate(0, 0.03, 0), '#7a9a5a'));
  parts.push(tintGeo(new THREE.BoxGeometry(3.05, 0.08, 20).translate(0, 0.05, 0), '#c2b280'));
  // Boundary rope: a ring of low posts on the oval edge.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 0.5, 0.12).translate(Math.cos(a) * w * 0.46, 0.25, Math.sin(a) * d * 0.46), '#e8e4da'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 warehouse apron (verified: the Shivshakti
 * Garment workshop/warehouse behind the Airport Rd north
 * frontage — large shed buildings from data): a concrete
 * loading apron slab + low dock block. Sized from the
 * data footprint; no invented plant detail.
 */
function wfWarehouseApronGeometry(w: number, d: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(w, 0.1, d).translate(0, 0.05, 0), '#9a948a'),
    tintGeo(new THREE.BoxGeometry(w * 0.5, 0.7, 1.2).translate(0, 0.35, d / 2 - 0.6), '#8a8478'),
  ])!;
}

/**
 * MAH-014 Ncell GSM tower (verified: a GSM tower stands in
 * the west fields — placed only where the data carries a
 * tower/mast POI): a tapered lattice mast (four legs +
 * cross braces) with a top platform and antenna panels.
 * Height parametric (~15 m); no operator lettering.
 */
function wfTowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const H = 15;
  for (const sx of [-1.2, 1.2]) {
    for (const sz of [-1.2, 1.2]) {
      const leg = new THREE.BoxGeometry(0.12, H, 0.12).translate(0, H / 2, 0);
      leg.applyMatrix4(new THREE.Matrix4().makeRotationZ(sx * 0.04).setPosition(sx * 0.6, 0, sz * 0.6));
      parts.push(tintGeo(leg, '#5a5e63'));
    }
  }
  for (let i = 1; i <= 4; i++) {
    const y = (H / 5) * i;
    const s = 1.2 * (1 - (y / H) * 0.5);
    parts.push(tintGeo(new THREE.BoxGeometry(s * 2, 0.08, 0.08).translate(0, y, -s), '#6e7278'));
    parts.push(tintGeo(new THREE.BoxGeometry(s * 2, 0.08, 0.08).translate(0, y, s), '#6e7278'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.08, s * 2).translate(-s, y, 0), '#6e7278'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.08, s * 2).translate(s, y, 0), '#6e7278'));
  }
  parts.push(tintGeo(new THREE.BoxGeometry(1.6, 0.15, 1.6).translate(0, H + 0.1, 0), '#5a5e63'));
  for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.5, 1.6, 0.1).rotateY(a).translate(Math.sin(a) * 0.7, H - 0.9, Math.cos(a) * 0.7), '#3d444b'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-014 paddy patch (verified: open paddy west of
 * Gobralya-18): a flat field-toned patch with low bund
 * ridges. Placed only on data field/grass areas.
 */
function wfPaddyGeometry(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(w, 0.05, d).translate(0, 0.025, 0), '#8aa86a'),
  ];
  const n = Math.max(1, Math.floor(d / 8));
  for (let i = 1; i <= n; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(w, 0.12, 0.35).translate(0, 0.06, -d / 2 + (d / (n + 1)) * i), '#7a9a5a'));
  }
  return mergeGeometries(parts)!;
}


/**
 * MAH-015 bridge parapet (verified: white concrete
 * post-and-rail parapet on the skewed canal bridge):
 * posts every ~3 m + two horizontal rails + a kerb plinth,
 * along one bridge edge. Length from the data bridge
 * segment (madanChowk.ts).
 */
function madanParapetGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.28, 0.32).translate(0, 0.14, 0), '#d8d4c8'),
    tintGeo(new THREE.BoxGeometry(len, 0.09, 0.09).translate(0, 0.95, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(len, 0.07, 0.07).translate(0, 0.58, 0), '#e0dcd0'),
  ];
  const n = Math.max(2, Math.round(len / 3));
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (len / n) * i;
    parts.push(tintGeo(new THREE.BoxGeometry(0.16, 1.0, 0.16).translate(x, 0.5, 0), '#e8e4da'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-015 abutment wing wall: plain concrete splay wall. */
function madanWingWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.1, 0.35).translate(0, 0.55, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(len, 0.12, 0.45).translate(0, 1.16, 0), '#c9c4b8'),
  ])!;
}

/** MAH-015 approach kerb block: black/white painted block. */
function madanKerbBlockGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(1.8, 0.32, 0.4).translate(0, 0.16, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(0.9, 0.34, 0.42).translate(-0.45, 0.17, 0), '#2b2f36'),
  ])!;
}

/**
 * MAH-015 green direction sign (verified at the bridge;
 * text illegible — plain green board on two posts, no
 * lettering invented). Refined 2026-12-08 (user
 * direction: roadside signboards, everything looks
 * real): base plates, cross brackets, white border
 * frame, back stiffener ribs, weathered streaks and a
 * faded patch on the face — still no lettering.
 */
function madanDirectionSignGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(0.09, 2.4, 0.09).translate(-0.8, 1.2, 0), '#5a5e63'),
    tintGeo(new THREE.BoxGeometry(0.09, 2.4, 0.09).translate(0.8, 1.2, 0), '#5a5e63'),
    // Concrete base plates the posts stand in.
    tintGeo(new THREE.BoxGeometry(0.34, 0.14, 0.34).translate(-0.8, 0.07, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(0.34, 0.14, 0.34).translate(0.8, 0.07, 0), '#b8b2a4'),
    // Cross brackets behind the board.
    tintGeo(new THREE.BoxGeometry(1.7, 0.06, 0.05).translate(0, 2.45, -0.07), '#4c5054'),
    tintGeo(new THREE.BoxGeometry(1.7, 0.06, 0.05).translate(0, 1.95, -0.07), '#4c5054'),
    // Board + white border frame.
    tintGeo(new THREE.BoxGeometry(2.4, 0.9, 0.06).translate(0, 2.2, 0), '#1e6b3a'),
    tintGeo(new THREE.BoxGeometry(2.44, 0.07, 0.07).translate(0, 2.62, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(2.44, 0.07, 0.07).translate(0, 1.78, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(0.07, 0.9, 0.07).translate(-1.19, 2.2, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(0.07, 0.9, 0.07).translate(1.19, 2.2, 0), '#e8e4da'),
    // Weathering: sun-faded patch + rain streaks on the
    // face (thin proud plates, no lettering shapes).
    tintGeo(new THREE.BoxGeometry(0.9, 0.5, 0.012).translate(0.55, 2.32, 0.036), '#2a7a45'),
    tintGeo(new THREE.BoxGeometry(0.1, 0.62, 0.012).translate(-0.45, 2.14, 0.036), '#17572f'),
    tintGeo(new THREE.BoxGeometry(0.07, 0.5, 0.012).translate(0.15, 2.2, 0.036), '#17572f'),
    // Back stiffener ribs.
    tintGeo(new THREE.BoxGeometry(0.06, 0.84, 0.05).translate(-0.4, 2.2, -0.055), '#3d444b'),
    tintGeo(new THREE.BoxGeometry(0.06, 0.84, 0.05).translate(0.4, 2.2, -0.055), '#3d444b'),
  ];
  return mergeGeometries(parts)!;
}

/**
 * MAH-015 NH01 route marker (verified corridor sign
 * type, MAH-009 notes; placement parametric): concrete
 * post with a small plain board, green top band over a
 * weathered white face — no numerals modelled.
 */
function madanRouteMarkerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.3, 0.16, 0.3).translate(0, 0.08, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(0.16, 1.5, 0.16).translate(0, 0.75, 0), '#cfc9ba'),
    tintGeo(new THREE.BoxGeometry(0.85, 0.62, 0.05).translate(0, 1.42, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(0.85, 0.2, 0.056).translate(0, 1.63, 0), '#1e6b3a'),
    tintGeo(new THREE.BoxGeometry(0.85, 0.06, 0.056).translate(0, 1.14, 0), '#8a8478'),
    tintGeo(new THREE.BoxGeometry(0.2, 0.34, 0.012).translate(-0.2, 1.3, 0.031), '#d8d2c2'),
  ])!;
}

/**
 * MAH-015 floodlight (verified: tall multi-head floodlight
 * pole at the junction): tapered pole + head frame with
 * four lamp boxes. Height parametric (~12 m).
 */
function madanFloodlightGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.CylinderGeometry(0.09, 0.16, 12, 6).translate(0, 6, 0), '#6e7278'),
    tintGeo(new THREE.BoxGeometry(1.8, 0.1, 0.1).translate(0, 12, 0), '#5a5e63'),
  ];
  for (const dx of [-0.75, -0.25, 0.25, 0.75]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.42, 0.3, 0.18).translate(dx, 11.8, 0.1), '#3d444b'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-015 dirt apron slab (verified widened dirt/paved apron). */
function madanApronGeometry(w: number, d: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(w, 0.07, d).translate(0, 0.035, 0), '#a08b6d'),
    tintGeo(new THREE.BoxGeometry(w * 0.7, 0.09, d * 0.6).translate(0, 0.045, 0), '#96805f'),
  ])!;
}

/** MAH-015 timber pile (verified timber piles on the apron). */
function madanTimberPileGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rows: [number, number][] = [[-0.35, 0.22], [0, 0.22], [0.35, 0.22], [-0.18, 0.58], [0.18, 0.58], [0, 0.92]];
  for (const [dz, y] of rows) {
    parts.push(tintGeo(new THREE.CylinderGeometry(0.17, 0.17, 4.2, 6).rotateZ(Math.PI / 2).translate(0, y, dz), '#7a5c3e'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-015 canal-bank stone (riprap along the canal banks). */
function madanBankStoneGeometry(): THREE.BufferGeometry {
  return tintGeo(new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.65, 1), '#8a8478');
}

/* MAH-015 planting palettes — same families as the
 * groundDetails bushes, landscape tufts and crowns so
 * the junction greenery matches the rest of the town. */
const MADAN_SHRUB_GREENS = ['#3f8a35', '#4f9d3a', '#5cae45', '#35702e', '#69b84d', '#2f6b2f'];
const MADAN_GRASS_GREENS = ['#5da244', '#6db354', '#4c9138', '#7cbc5e', '#8fae4e'];
const MADAN_CROWN_GREENS = ['#4a9c38', '#57a83f', '#63b345', '#3c8531', '#6fba4f', '#2e7d32', '#4f8530'];

/**
 * MAH-015 shrub: three squashed octahedron blobs at
 * varied heights/offsets (reads as a planted bush, not
 * a ball), grounded at y=0. Tone picks the palette row;
 * blob tones step darker toward the base.
 */
function madanShrubGeometry(s: number, tone: number): THREE.BufferGeometry {
  const base = Math.floor(tone * MADAN_SHRUB_GREENS.length) % MADAN_SHRUB_GREENS.length;
  const pick = (k: number) => MADAN_SHRUB_GREENS[(base + k) % MADAN_SHRUB_GREENS.length];
  const blob = (r: number, x: number, y: number, z: number, hex: string) =>
    tintGeo(new THREE.OctahedronGeometry(r, 0).scale(1, 0.72, 1).translate(x, y, z), hex);
  return mergeGeometries([
    blob(0.62 * s, 0, 0.42 * s, 0, pick(0)),
    blob(0.45 * s, 0.42 * s, 0.34 * s, 0.18 * s, pick(2)),
    blob(0.4 * s, -0.4 * s, 0.3 * s, -0.15 * s, pick(4)),
    // Octahedra are non-indexed; the stem must be too.
    tintGeo(new THREE.CylinderGeometry(0.035 * s, 0.05 * s, 0.3 * s, 5).toNonIndexed().translate(0, 0.15 * s, 0), '#5d4630'),
  ])!;
}

/** MAH-015 grass clump: flattened octahedron tuft. */
function madanGrassGeometry(s: number, tone: number): THREE.BufferGeometry {
  const hex = MADAN_GRASS_GREENS[Math.floor(tone * MADAN_GRASS_GREENS.length) % MADAN_GRASS_GREENS.length];
  return mergeGeometries([
    tintGeo(new THREE.OctahedronGeometry(0.55 * s, 0).scale(1, 0.5, 1).translate(0, 0.2 * s, 0), hex),
    tintGeo(new THREE.OctahedronGeometry(0.36 * s, 0).scale(1, 0.55, 1).translate(0.34 * s, 0.15 * s, 0.12 * s), hex),
  ])!;
}

/**
 * MAH-015 corner tree: tapered trunk with a slight lean
 * branch and three icosahedron crown blobs (mature
 * broadleaf read, ~7–9 m at s≈1.2). Static merged
 * geometry — no sway; shadows from the merged mesh.
 */
function madanTreeGeometry(s: number, tone: number): THREE.BufferGeometry {
  const base = Math.floor(tone * MADAN_CROWN_GREENS.length) % MADAN_CROWN_GREENS.length;
  const pick = (k: number) => MADAN_CROWN_GREENS[(base + k) % MADAN_CROWN_GREENS.length];
  const crown = (r: number, x: number, y: number, z: number, hex: string) =>
    tintGeo(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.82, 1).translate(x, y, z), hex);
  return mergeGeometries([
    // Icosahedra are non-indexed; trunk/branch must be too.
    tintGeo(new THREE.CylinderGeometry(0.14 * s, 0.26 * s, 3.4 * s, 6).toNonIndexed().translate(0, 1.7 * s, 0), '#6b4e33'),
    tintGeo(new THREE.CylinderGeometry(0.06 * s, 0.1 * s, 1.8 * s, 5).toNonIndexed()
      .rotateZ(0.7).translate(0.55 * s, 3.6 * s, 0), '#6b4e33'),
    crown(2.1 * s, 0, 5.2 * s, 0, pick(0)),
    crown(1.5 * s, 1.35 * s, 4.4 * s, 0.5 * s, pick(2)),
    crown(1.35 * s, -1.25 * s, 4.6 * s, -0.45 * s, pick(4)),
    crown(1.1 * s, 0.2 * s, 6.3 * s, -0.3 * s, pick(1)),
  ])!;
}

/**
 * AREA-010 raised bund crest segment (fieldsPonds.ts,
 * Round 72): stepped earthen profile over the landscape's
 * flat bund ribbon — wide damp base, narrower dry crest.
 * Local +x runs along the data field edge.
 */
function bundCrestGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.18, 1.1).translate(0, 0.09, 0), '#a8895e'),
    tintGeo(new THREE.BoxGeometry(len, 0.18, 0.55).translate(0, 0.27, 0), '#c9b088'),
  ])!;
}

/** AREA-010 pond-bank crest: wider, darker damp earth. */
function pondBankGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.22, 1.5).translate(0, 0.11, 0), '#7d6a4a'),
    tintGeo(new THREE.BoxGeometry(len, 0.2, 0.8).translate(0, 0.32, 0), '#96805f'),
  ])!;
}

/** AREA-010 reed clump: three leaning blades + seed heads. */
function reedGeometry(s: number, tone: number): THREE.BufferGeometry {
  const hex = ['#4c7a3a', '#5d8a42', '#3f6b35'][Math.floor(tone * 3) % 3];
  const parts: THREE.BufferGeometry[] = [];
  const blades: [number, number, number][] = [[0, 0, 0.08], [0.22, 0.1, -0.14], [-0.2, -0.08, 0.2]];
  for (const [bx, bz, lean] of blades) {
    parts.push(tintGeo(
      new THREE.ConeGeometry(0.09 * s, 1.5 * s, 4).toNonIndexed()
        .rotateZ(lean).translate(bx * s, 0.72 * s, bz * s), hex));
    parts.push(tintGeo(
      new THREE.CylinderGeometry(0.035 * s, 0.035 * s, 0.28 * s, 4).toNonIndexed()
        .rotateZ(lean).translate((bx - Math.sin(lean) * 0.8) * s, 1.52 * s, bz * s), '#7a5c3e'));
  }
  return mergeGeometries(parts)!;
}

/**
 * AREA-011 plain edge-marker block (airstrip.ts, Round
 * 73): pale concrete block outside the dirt strip edge —
 * generic plain marking, no painted centreline/numbers.
 */
function airstripMarkerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(1.6, 0.32, 0.7).translate(0, 0.16, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(1.6, 0.1, 0.74).translate(0, 0.05, 0), '#8a7a5c'),
  ])!;
}

/** AREA-011 plain threshold bar lying on the strip end. */
function airstripThresholdGeometry(len: number): THREE.BufferGeometry {
  return tintGeo(new THREE.BoxGeometry(len, 0.07, 1.1).translate(0, 0.035, 0), '#e3dcc8');
}

/** AREA-011 perimeter fence segment: posts + two rails. */
function airstripFenceGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.07, 0.07).translate(0, 1.25, 0), '#7d838a'),
    tintGeo(new THREE.BoxGeometry(len, 0.07, 0.07).translate(0, 0.7, 0), '#7d838a'),
  ];
  const posts = Math.max(2, Math.round(len / 6));
  for (let i = 0; i <= posts; i++) {
    const x = -len / 2 + (i / posts) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.11, 1.45, 0.11).translate(x, 0.72, 0), '#5d646b'));
  }
  return mergeGeometries(parts)!;
}

/** AREA-011 plain gate: two posts + barrier arm across gap. */
function airstripGateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.28, 1.5, 0.28).translate(-3.4, 0.75, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(0.28, 1.5, 0.28).translate(3.4, 0.75, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(6.8, 0.14, 0.14).translate(0, 1.15, 0), '#c8c2b2'),
    tintGeo(new THREE.BoxGeometry(1.1, 0.5, 0.5).translate(-3.4, 0.25, 0.5), '#8a8478'),
  ])!;
}

/** AREA-011 plain perimeter pole + crossarm (no lamp claim). */
function airstripPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.2, 6.4, 0.2).translate(0, 3.2, 0), '#6e6257'),
    tintGeo(new THREE.BoxGeometry(0.1, 0.1, 1.7).translate(0, 5.9, 0), '#6e6257'),
  ])!;
}

/** AREA-011 plain signboard by the gate — no lettering. */
function airstripSignGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.12, 2.4, 0.12).translate(-1.1, 1.2, 0), '#5d646b'),
    tintGeo(new THREE.BoxGeometry(0.12, 2.4, 0.12).translate(1.1, 1.2, 0), '#5d646b'),
    tintGeo(new THREE.BoxGeometry(3.0, 1.5, 0.1).translate(0, 2.2, 0), '#b9b2a0'),
    tintGeo(new THREE.BoxGeometry(3.06, 0.12, 0.12).translate(0, 2.98, 0), '#7d7663'),
  ])!;
}

/**
 * AREA-012 plain verge kerb block (outskirts.ts, Round
 * 74): low concrete block at the fringe road edge, open-
 * land side — generic plain profile, no painted claim.
 */
function outskirtsKerbGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(2.2, 0.22, 0.32).translate(0, 0.11, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(2.2, 0.08, 0.4).translate(0, 0.04, 0), '#8a7a5c'),
  ])!;
}

/** AREA-012 plain verge marker post — no lettering. */
function outskirtsMarkerGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.16, 0.95, 0.16).translate(0, 0.47, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(0.18, 0.16, 0.18).translate(0, 0.82, 0), '#7d7663'),
  ])!;
}

/** AREA-012 plain signboard — no lettering. */
function outskirtsSignGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.1, 2.1, 0.1).translate(-0.85, 1.05, 0), '#5d646b'),
    tintGeo(new THREE.BoxGeometry(0.1, 2.1, 0.1).translate(0.85, 1.05, 0), '#5d646b'),
    tintGeo(new THREE.BoxGeometry(2.2, 1.1, 0.08).translate(0, 1.95, 0), '#b9b2a0'),
    tintGeo(new THREE.BoxGeometry(2.26, 0.1, 0.1).translate(0, 2.52, 0), '#7d7663'),
  ])!;
}

/**
 * AREA-012 short plain wall stub at a data barrier
 * endpoint (the mapped barrier itself is
 * infrastructure.ts) with a coping cap.
 */
function outskirtsWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.15, 0.24).translate(0, 0.57, 0), '#cbbfa8'),
    tintGeo(new THREE.BoxGeometry(len, 0.1, 0.34).translate(0, 1.2, 0), '#9a9486'),
  ])!;
}

/** AREA-012 plain gate at a data barrier endpoint. */
function outskirtsGateGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.22, 1.45, 0.22).translate(-1.15, 0.72, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(0.22, 1.45, 0.22).translate(1.15, 0.72, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(2.3, 1.05, 0.06).translate(0, 0.62, 0), '#4a5a52'),
    tintGeo(new THREE.BoxGeometry(2.3, 0.08, 0.08).translate(0, 1.18, 0), '#3f4a44'),
  ])!;
}

/**
 * AREA-006 plain campus bench (campusMaidan.ts, Round 75):
 * concrete ends + timber slats, facing the maidan/path.
 */
function campusBenchGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.18, 0.45, 0.5).translate(-0.8, 0.22, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(0.18, 0.45, 0.5).translate(0.8, 0.22, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(1.9, 0.08, 0.5).translate(0, 0.48, 0), '#8a6a48'),
    tintGeo(new THREE.BoxGeometry(1.9, 0.3, 0.07).translate(0, 0.78, -0.24), '#8a6a48'),
  ])!;
}

/**
 * AREA-006 plain goalpost frame — built ONLY on a data
 * sub:'pitch' maidan (never plain grass, never FWU pitch).
 */
function campusGoalGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(-3.6, 1.2, 0), '#e8e4da'),
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(3.6, 1.2, 0), '#e8e4da'),
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 7.3, 6).rotateZ(Math.PI / 2).translate(0, 2.4, 0), '#e8e4da'),
  ])!;
}

/**
 * MAH-016 motorable/barrage pier row: concrete wall pier
 * across the deck with a cap beam and footing, under the
 * data bridge line (Banbasa Barrage / four-lane bridge
 * class; pier spacing/height parametric — deck and
 * abutments stay Completeness Round 1's).
 */
function riverPierGeometry(w: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(w + 1.2, 0.8, 2.6).translate(0, 0.1, 0), '#9a9486'),
    tintGeo(new THREE.BoxGeometry(w, 5.6, 1.5).translate(0, 2.9, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(w + 0.8, 0.7, 2.1).translate(0, 5.9, 0), '#c9c4b8'),
    tintGeo(new THREE.BoxGeometry(w * 0.92, 0.5, 1.56).translate(0, 1.1, 0), '#8a8478'),
  ])!;
}

/**
 * MAH-016 suspension pylon pair (Dodhara Chandani class:
 * eight pylons, published height 32.72 m for the named
 * bridge): two legs either side of the deck, two
 * crossbeams and a saddle cap. Leg spacing follows the
 * data deck width.
 */
function riverPylonGeometry(h: number, deckHalf: number): THREE.BufferGeometry {
  const off = deckHalf + 0.7;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.1, h, 1.1).translate(0, h / 2, side * off), '#c9c4b8'));
    parts.push(tintGeo(new THREE.BoxGeometry(2.2, 1.2, 2.2).translate(0, 0.4, side * off), '#9a9486'));
  }
  for (const fy of [0.42, 0.78]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.8, 1.0, off * 2 + 1.1).translate(0, h * fy, 0), '#b8b2a4'));
  }
  // X-brace between the crossbeams so the tall narrow towers do not
  // read as two disconnected posts.
  const y0 = h * 0.42, y1 = h * 0.78;
  const braceLen = Math.hypot(off * 2, y1 - y0);
  const braceTilt = Math.atan2(off * 2, y1 - y0);
  for (const dir of [-1, 1]) {
    parts.push(tintGeo(
      new THREE.BoxGeometry(0.35, braceLen, 0.35).rotateX(dir * braceTilt).translate(0, (y0 + y1) / 2, 0),
      '#b0aa9c'));
  }
  parts.push(tintGeo(new THREE.BoxGeometry(1.4, 0.7, off * 2 + 1.4).translate(0, h + 0.2, 0), '#8a8f96'));
  return mergeGeometries(parts)!;
}

/** MAH-016 suspension main-cable pair for one sag sub-segment. */
function riverCableGeometry(len: number, y: number, pitch: number, deckHalf: number): THREE.BufferGeometry {
  const off = deckHalf + 0.7;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(tintGeo(
      new THREE.BoxGeometry(len, 0.1, 0.1).rotateZ(pitch).translate(0, y, side * off),
      '#3d444b'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-016 suspension hanger pair: wire, cable clamp on top and a deck
 *  socket at the bottom, one per deck edge. */
function riverHangerGeometry(len: number, y: number, deckHalf: number): THREE.BufferGeometry {
  const off = deckHalf + 0.7;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.05, len, 0.05).translate(0, y, side * off), '#4a5057'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.2, 0.14, 0.2).translate(0, y + len / 2, side * off), '#3d444b'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 0.1, 0.14).translate(0, y - len / 2, side * off), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-016 suspension anchor block (riverbed/bank anchor class). */function riverAnchorGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(7, 2.6, 4.5).translate(0, 1.1, 0), '#a39c8d'),
    tintGeo(new THREE.BoxGeometry(5.4, 1.1, 3.4).translate(0, 2.9, 0), '#b8b2a4'),
    tintGeo(new THREE.BoxGeometry(1.2, 0.8, 1.2).translate(1.8, 3.7, 0), '#5a5e63'),
  ])!;
}

/**
 * MAH-016 bridge parapet run: post-and-rail like MAH-015
 * but post spacing capped for long river spans (tri
 * budget), along one deck edge.
 */
function riverParapetGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.26, 0.3).translate(0, 0.13, 0), '#d8d4c8'),
    tintGeo(new THREE.BoxGeometry(len, 0.09, 0.09).translate(0, 0.98, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(len, 0.07, 0.07).translate(0, 0.6, 0), '#e0dcd0'),
  ];
  const n = Math.max(2, Math.min(14, Math.round(len / 6)));
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (len / n) * i;
    parts.push(tintGeo(new THREE.BoxGeometry(0.16, 1.02, 0.16).translate(x, 0.51, 0), '#e8e4da'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-016 stone groyne: a tapering riprap spur from the
 * bank into the channel (OSM maps groynes on both
 * reaches; exact form parametric).
 */
function riverGroyneGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.7, 2.6).toNonIndexed().translate(0, 0.1, 0), '#8a8478'),
  ];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len / (n - 1)) * i;
    const s = 1.5 - (i / (n - 1)) * 0.7;
    parts.push(tintGeo(
      // Icosahedra are non-indexed; the slab must be too.
      new THREE.IcosahedronGeometry(s, 0).scale(1.3, 0.55, 1).translate(x, 0.45, (i % 2 ? 0.5 : -0.5)),
      i % 2 ? '#948e80' : '#7d7769'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-004 Multipurpose Building: 1-storey yellow/cream hall with
 * blue trim under a red gabled roof (triangular prism), verandah on
 * posts, paved forecourt, metal gate + railing on the +z (road)
 * side. Gable lettering (JFPR/ADB) is recorded in the reference
 * doc only — no readable text is modelled.
 */
function multipurposeGeometry(len: number, dep: number): THREE.BufferGeometry {
  const wallH = 3.3;
  const R = (dep + 0.6) / Math.sqrt(3);
  const roof = new THREE.CylinderGeometry(R, R, len + 0.6, 3, 1)
    .rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.22, 1).translate(0, wallH + 0.5 * R * 0.22, 0);
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, wallH, dep).translate(0, wallH / 2, 0), '#efe6c8'),
    tintGeo(new THREE.BoxGeometry(len + 0.1, 0.35, dep + 0.1).translate(0, 3.1, 0), '#2e5f9e'),
    tintGeo(roof, '#b03a30'),
    // Verandah on the +z face: slab roof on posts, door + window band.
    tintGeo(new THREE.BoxGeometry(len * 0.9, 0.1, 2.4).translate(0, 2.6, dep / 2 + 1.2), '#7d8a96'),
    tintGeo(new THREE.BoxGeometry(1.2, 2.2, 0.06).translate(0, 1.1, dep / 2 + 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.7, 0.8, 0.06).translate(0, 1.9, dep / 2 + 0.03), '#2b2f36'),
    // Paved forecourt.
    tintGeo(new THREE.PlaneGeometry(len + 2, 6).rotateX(-Math.PI / 2).translate(0, 0.04, dep / 2 + 3), '#c9c4b8'),
    // Metal gate at the forecourt edge.
    tintGeo(new THREE.BoxGeometry(0.15, 1.6, 0.15).translate(-2.2, 0.8, dep / 2 + 6), '#5a5e63'),
    tintGeo(new THREE.BoxGeometry(0.15, 1.6, 0.15).translate(2.2, 0.8, dep / 2 + 6), '#5a5e63'),
    tintGeo(new THREE.BoxGeometry(4.4, 1.1, 0.06).translate(0, 0.85, dep / 2 + 6), '#3a5f8a'),
  ];
  for (const px of [-len * 0.42, -len * 0.21, 0, len * 0.21, len * 0.42]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.6, 0.12).translate(px, 1.3, dep / 2 + 2.2), '#5a5e63'));
  }
  // Railing segments either side of the gate.
  for (const sx of [-1, 1]) {
    const segLen = len / 2 - 1.2;
    const cx = sx * (2.2 + segLen / 2);
    parts.push(tintGeo(new THREE.BoxGeometry(segLen, 0.05, 0.05).translate(cx, 1.1, dep / 2 + 6), '#8a8f96'));
    parts.push(tintGeo(new THREE.BoxGeometry(segLen, 0.05, 0.05).translate(cx, 0.6, dep / 2 + 6), '#8a8f96'));
    for (let i = 0; i <= 3; i++) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.08, 1.15, 0.08).translate(sx * (2.2 + (i / 3) * segLen), 0.57, dep / 2 + 6), '#5a5e63'));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-005 District Admin wing: a 3-storey white/off-white flat-roof
 * block with dark window bands on both long faces, ground-floor
 * window grills, a dark roof slab with red-brown trim (imagery:
 * white exterior, 3 floors, flat roof with dark/red-brown trim).
 * The east wing carries the white portico + plain sign board on
 * its +z face — the board carries no lettering (official text is
 * never invented, user directive 2026-11-30).
 */
function districtAdminBlockGeometry(len: number, dep: number, opts: { portico?: boolean } = {}): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 9.9, dep).translate(0, 4.95, 0), '#f0ece2'),
    tintGeo(new THREE.BoxGeometry(len + 0.5, 0.2, dep + 0.5).translate(0, 10.0, 0), '#4a4a4f'),
    tintGeo(new THREE.BoxGeometry(len + 0.1, 0.4, dep + 0.1).translate(0, 9.4, 0), '#7a3b2e'),
  ];
  for (const fz of [dep / 2 + 0.03, -dep / 2 - 0.03]) {
    for (const wy of [2.0, 5.1, 8.2]) {
      parts.push(tintGeo(new THREE.BoxGeometry(len * 0.88, 0.9, 0.06).translate(0, wy, fz), '#2b2f36'));
    }
    // Ground-floor window grills: thin vertical bars over the band.
    const n = Math.max(3, Math.round(len / 1.6));
    for (let i = 0; i <= n; i++) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.05, 1.1, 0.05).translate(-len * 0.44 + (i / n) * len * 0.88, 2.0, fz + Math.sign(fz) * 0.04), '#5a5e63'));
    }
  }
  if (opts.portico) {
    const pz = dep / 2;
    parts.push(tintGeo(new THREE.BoxGeometry(len * 0.7, 0.15, 3.2).translate(0, 3.4, pz + 1.6), '#f2efe8'));
    for (const cx of [-len * 0.3, -len * 0.1, len * 0.1, len * 0.3]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.2, 3.4, 0.2).translate(cx, 1.7, pz + 2.9), '#e8e4da'));
    }
    // Plain sign board above the portico (lettering not modelled).
    parts.push(tintGeo(new THREE.BoxGeometry(len * 0.55, 0.6, 0.06).translate(0, 3.9, pz + 0.04), '#f2efe8'));
    parts.push(tintGeo(new THREE.BoxGeometry(1.6, 2.6, 0.08).translate(0, 1.3, pz + 0.04), '#2b2f36'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-005 atrium roof: pale-blue translucent slab over the central court (imagery). */
function atriumRoofGeometry(len: number, dep: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.15, dep).translate(0, 9.6, 0), '#a8c8dc'),
    tintGeo(new THREE.BoxGeometry(len + 0.3, 0.25, 0.3).translate(0, 9.5, dep / 2), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(len + 0.3, 0.25, 0.3).translate(0, 9.5, -dep / 2), '#8a8f96'),
  ])!;
}

/** MAH-005 compound wall: white plaster wall with a dark top rail (imagery). */
function daWallGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 1.1, 0.25).translate(0, 0.55, 0), '#f2efe8'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.3).translate(0, 1.14, 0), '#3a3f45'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 1.5, 0), '#3a3f45'),
  ];
  const n = Math.max(2, Math.round(len / 3));
  for (let i = 0; i <= n; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.09, 1.55, 0.09).translate(-len / 2 + (i / n) * len, 0.77, 0), '#3a3f45'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-005 gate: two white posts carrying a plain board (imagery:
 * one east gate onto Hospital Link; the gate leaf is UNVERIFIED
 * and not modelled; the board carries no lettering).
 */
function daGatewayGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-3.4, 3.4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.6, 3.6, 0.6).translate(sx, 1.8, 0), '#f2efe8'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.85, 0.2, 0.85).translate(sx, 3.7, 0), '#3a3f45'));
  }
  parts.push(tintGeo(new THREE.BoxGeometry(7.6, 0.7, 0.3).translate(0, 3.2, 0), '#f2efe8'));
  parts.push(tintGeo(new THREE.BoxGeometry(7.8, 0.1, 0.4).translate(0, 3.6, 0), '#3a3f45'));
  return mergeGeometries(parts)!;
}

/** MAH-005 zebra crossing stripes flanking the gate driveway (imagery). */
function zebraGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.5, 0.04, 3.4).translate(-2.4 + i * 1.2, 0.02, 0), '#e8e8e8'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-005 paved driveway slab (gate to portico). */
function drivewayGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.03, 0), '#c9c4b8');
}

/** MAH-005 marked parking bay outline (imagery: some marked bays). */
function parkingBayGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.12, 0.03, 5).translate(-1.25, 0.02, 0), '#e8e8e8'),
    tintGeo(new THREE.BoxGeometry(0.12, 0.03, 5).translate(1.25, 0.02, 0), '#e8e8e8'),
    tintGeo(new THREE.BoxGeometry(2.6, 0.03, 0.12).translate(0, 0.02, -2.5), '#e8e8e8'),
  ])!;
}

/** MAH-005 southern-forecourt lawn (imagery: lawn/grass south). */
function lawnGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.02, 0), '#7fae56');
}

/** MAH-005 CDO Quarter house: pale walls under a dark gabled roof (imagery: dark roof). */
function cdoHouseGeometry(len: number, dep: number): THREE.BufferGeometry {
  const wallH = 3.6;
  const R = (dep + 0.6) / Math.sqrt(3);
  const roof = new THREE.CylinderGeometry(R, R, len + 0.6, 3, 1)
    .rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.22, 1).translate(0, wallH + 0.5 * R * 0.22, 0);
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, wallH, dep).translate(0, wallH / 2, 0), '#efe9dc'),
    tintGeo(roof, '#4a4238'),
    tintGeo(new THREE.BoxGeometry(len * 0.7, 0.8, 0.06).translate(0, 2.0, dep / 2 + 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.7, 0.8, 0.06).translate(0, 2.0, -dep / 2 - 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(1.1, 2.2, 0.06).translate(0, 1.1, dep / 2 + 0.03), '#4a4238'),
  ])!;
}

/** MAH-005 Traffic Office block: low block under a red/orange pitched roof (imagery). */
function trafficOfficeGeometry(len: number, dep: number): THREE.BufferGeometry {
  const wallH = 3.3;
  const R = (dep + 0.6) / Math.sqrt(3);
  const roof = new THREE.CylinderGeometry(R, R, len + 0.6, 3, 1)
    .rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.22, 1).translate(0, wallH + 0.5 * R * 0.22, 0);
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, wallH, dep).translate(0, wallH / 2, 0), '#efe6c8'),
    tintGeo(roof, '#b5533c'),
    tintGeo(new THREE.BoxGeometry(len * 0.8, 0.8, 0.06).translate(0, 1.9, dep / 2 + 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.8, 0.8, 0.06).translate(0, 1.9, -dep / 2 - 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(1.2, 2.2, 0.06).translate(0, 1.1, dep / 2 + 0.03), '#4a4238'),
  ])!;
}

/** MAH-005 Traffic Office open yard (dirt/gravel). */
function yardGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.03, 0), '#c3ab84');
}

/**
 * MAH-006 statue-park wall: low yellow masonry wall carrying a
 * spear-top metal fence (imagery: yellow wall + spear fence).
 */
function statueWallGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.9, 0.25).translate(0, 0.45, 0), '#d9b23a'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.3).translate(0, 0.94, 0), '#c4beb2'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 1.35, 0), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 1.62, 0), '#2b2f36'),
  ];
  const n = Math.max(2, Math.round(len / 1.5));
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (i / n) * len;
    parts.push(tintGeo(new THREE.BoxGeometry(0.05, 0.85, 0.05).translate(x, 1.35, 0), '#2b2f36'));
    parts.push(tintGeo(new THREE.ConeGeometry(0.06, 0.2, 4).translate(x, 1.86, 0), '#2b2f36'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 statue-park gate: double metal leaf on two posts (imagery: one main double gate). */
function statueGateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-2.1, 2.1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.35, 2.1, 0.35).translate(sx, 1.05, 0), '#d9b23a'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.45, 0.12, 0.45).translate(sx, 2.16, 0), '#c4beb2'));
  }
  for (const s of [-1, 1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.9, 0.07, 0.06).translate(s * 1.0, 1.75, 0), '#2b2f36'));
    parts.push(tintGeo(new THREE.BoxGeometry(1.9, 0.07, 0.06).translate(s * 1.0, 0.35, 0), '#2b2f36'));
    for (let i = 0; i < 5; i++) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.05, 1.45, 0.05).translate(s * (0.25 + i * 0.38), 1.05, 0), '#2b2f36'));
    }
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 statue-park gate steps (imagery: wide concrete steps up to the raised interior; ascends toward local +x = inward). */
function statueStepsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.55, 0.33, 4.4).translate(-0.55 + i * 0.55, 0.17 + i * 0.33, 0), '#c9c4b8'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 statue-park raised interior slab (imagery: interior ~1 m above Bhanu Path). */
function statueSlabGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.BoxGeometry(w, 1.0, d).translate(0, 0.5, 0), '#93a06b');
}

/** MAH-006 statue-park axial concrete path (on the raised slab). */
function statuePathGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 1.03, 0), '#c9c4b8');
}

/**
 * MAH-006 statue-park platform: raised rectangular platform on
 * the slab with railings, side stairs and the light-blue paint
 * band (imagery Mar 2025).
 */
function statuePlatformGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.55, dep).translate(0, 1.28, 0), '#c9c9c4'),
    tintGeo(new THREE.BoxGeometry(len + 0.1, 0.18, dep + 0.1).translate(0, 1.1, 0), '#a8c4d4'),
  ];
  // Railings on all four sides.
  for (const fz of [dep / 2 - 0.1, -dep / 2 + 0.1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 2.35, fz), '#2b2f36'));
    const n = Math.max(3, Math.round(len / 1.8));
    for (let i = 0; i <= n; i++) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.05, 0.8, 0.05).translate(-len / 2 + (i / n) * len, 1.95, fz), '#2b2f36'));
    }
  }
  for (const fx of [len / 2 - 0.1, -len / 2 + 0.1]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.05, 0.05, dep).translate(fx, 2.35, 0), '#2b2f36'));
  }
  // Side stairs (front face, both ends).
  for (const sx of [-len / 2 + 1.2, len / 2 - 1.2]) {
    for (let i = 0; i < 2; i++) {
      parts.push(tintGeo(new THREE.BoxGeometry(1.6, 0.28, 0.5).translate(sx, 1.14 + i * 0.28, dep / 2 + 0.25 + i * 0.5), '#c9c4b8'));
    }
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 statue pillar: cylindrical tapered pillar on the platform (imagery ~3–4 m). */
function statuePillarGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.85, 1.0, 0.4, 12).translate(0, 1.75, 0), '#c9c9c4'),
    tintGeo(new THREE.CylinderGeometry(0.42, 0.6, 3.4, 12).translate(0, 3.65, 0), '#e8e4da'),
    tintGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.18, 12).translate(0, 5.44, 0), '#c9c9c4'),
  ])!;
}

/**
 * MAH-006 King Mahendra bust: golden bust with crown hint and
 * marigold garland (imagery Feb 2026: golden bust reinstalled,
 * crown, sceptre, garlands). Own polished-metal mesh.
 */
function statueBustGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.95, 0.55, 0.5).translate(0, 5.8, 0), '#c9a227'),
    tintGeo(new THREE.SphereGeometry(0.3, 10, 8).scale(0.9, 1.1, 0.95).translate(0, 6.35, 0), '#c9a227'),
    tintGeo(new THREE.CylinderGeometry(0.2, 0.24, 0.22, 8).translate(0, 6.72, 0), '#b03a30'),
    tintGeo(new THREE.TorusGeometry(0.42, 0.08, 6, 14).rotateX(Math.PI / 2.4).translate(0, 5.95, 0.05), '#e8912d'),
  ])!;
}

/** MAH-006 white globe lamp on a fence post (imagery). */
function globeLampGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6).translate(0, 1.5, 0), '#3a3f45'),
    tintGeo(new THREE.SphereGeometry(0.3, 10, 8).translate(0, 3.2, 0), '#f2efe8'),
  ])!;
}

/** MAH-006 floodlight pole (imagery). */
function floodlightGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.09, 0.12, 7.0, 6).translate(0, 3.5, 0), '#5a5e63'),
    tintGeo(new THREE.BoxGeometry(0.9, 0.35, 0.3).rotateX(-0.4).translate(0, 7.05, 0), '#3a3f45'),
  ])!;
}

/** MAH-006 notice board on the front fence (plain — lettering not modelled). */
function noticeBoardGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(-0.8, 0.8, 0), '#3a3f45'),
    tintGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(0.8, 0.8, 0), '#3a3f45'),
    tintGeo(new THREE.BoxGeometry(1.9, 1.1, 0.06).translate(0, 1.35, 0), '#e8e4da'),
    tintGeo(new THREE.BoxGeometry(2.0, 0.08, 0.12).translate(0, 1.94, 0), '#3a3f45'),
  ])!;
}

/** MAH-006 palm (statue-park corners; imagery: palms SW/SE). */
function parkPalmGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < 3; i++) {
    parts.push(tintGeo(new THREE.CylinderGeometry(0.16 - i * 0.02, 0.18 - i * 0.02, 2.2, 6).translate(x, y + 1.1, 0), '#8a6a48'));
    x += 0.3; y += 2.05;
  }
  const greens = ['#4f9d3a', '#5cae45', '#3f8a35'];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const frond = new THREE.BoxGeometry(3.4, 0.06, 0.7)
      .translate(1.7, 0, 0)
      .rotateZ(-0.35)
      .rotateY(-a)
      .translate(x, y + 0.8, 0);
    parts.push(tintGeo(frond, greens[i % 3]));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 shrub (green or red-flowering variant). */
function parkShrubGeometry(red: boolean): THREE.BufferGeometry {
  return tintGeo(new THREE.IcosahedronGeometry(0.55, 0).scale(1, 0.75, 1).translate(0, 0.4, 0), red ? '#a04a58' : '#3e7d32');
}

/** MAH-006 triangular-park perimeter fence: low wall + posts + rail (imagery: fence/wall with posts). */
function triangularFenceGeometry(len: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.5, 0.22).translate(0, 0.25, 0), '#9aa0a4'),
    tintGeo(new THREE.BoxGeometry(len, 0.05, 0.05).translate(0, 0.95, 0), '#3a3f45'),
  ];
  const n = Math.max(2, Math.round(len / 3));
  for (let i = 0; i <= n; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 1.0, 0.12).translate(-len / 2 + (i / n) * len, 0.5, 0), '#6b6f66'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 triangular-park path strip (avenue / radial paths; packed earth). */
function parkPathGeometry(w: number, d: number): THREE.BufferGeometry {
  return tintGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, 0.04, 0), '#c9b088');
}

/** MAH-006 pentagonal pavilion: five posts + light pentagonal roof (imagery). */
function pentPavilionGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.CylinderGeometry(4.2, 4.2, 0.15, 5).translate(0, 0.08, 0), '#c9c4b8'),
    tintGeo(new THREE.CylinderGeometry(0.6, 4.6, 1.4, 5).translate(0, 3.6, 0), '#d8d8d8'),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 5;
    parts.push(tintGeo(new THREE.CylinderGeometry(0.09, 0.09, 2.9, 6).translate(Math.cos(a) * 3.6, 1.45, Math.sin(a) * 3.6), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 obelisk: tall tapered square pillar, weathered white, on a plinth (imagery). */
function obeliskGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(2.6, 0.5, 2.6).translate(0, 0.25, 0), '#c9c9c4'),
    tintGeo(new THREE.CylinderGeometry(0.55, 1.05, 9.0, 4).rotateY(Math.PI / 4).translate(0, 5.0, 0), '#e8e4da'),
    tintGeo(new THREE.CylinderGeometry(0.05, 0.55, 0.8, 4).rotateY(Math.PI / 4).translate(0, 9.9, 0), '#e8e4da'),
  ])!;
}

/** MAH-006 circular basin: white rim + dark centre, modelled dry (water UNVERIFIED). */
function basinGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(2.5, 2.5, 0.45, 20).translate(0, 0.22, 0), '#e8e8e8'),
    tintGeo(new THREE.CylinderGeometry(2.1, 2.1, 0.1, 20).translate(0, 0.42, 0), '#3a3f45'),
  ])!;
}

/**
 * MAH-006 memorial bust: painted bust on a red pedestal with
 * railing + plain plaque (imagery). Identity UNVERIFIED — the
 * plaque carries no lettering and nothing labels the person.
 */
function memorialBustGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(3.4, 0.25, 3.4).translate(0, 0.12, 0), '#c9c9c4'),
    tintGeo(new THREE.BoxGeometry(0.6, 1.5, 0.6).translate(0, 1.0, 0), '#b03a30'),
    tintGeo(new THREE.BoxGeometry(0.44, 0.55, 0.04).translate(0, 1.1, 0.32), '#f5f2ea'),
    tintGeo(new THREE.BoxGeometry(0.72, 0.34, 0.42).translate(0, 1.92, 0), '#b98a68'),
    tintGeo(new THREE.SphereGeometry(0.26, 10, 8).scale(0.9, 1.1, 0.95).translate(0, 2.32, 0), '#b98a68'),
    tintGeo(new THREE.TorusGeometry(0.36, 0.07, 6, 14).rotateX(Math.PI / 2.4).translate(0, 2.0, 0.04), '#e8912d'),
  ];
  // Railing square around the platform.
  for (const [w, d, x, z] of [[3.4, 0.05, 0, -1.7], [3.4, 0.05, 0, 1.7], [0.05, 3.4, -1.7, 0], [0.05, 3.4, 1.7, 0]] as const) {
    parts.push(tintGeo(new THREE.BoxGeometry(w, 0.05, d).translate(x, 0.95, z), '#2b2f36'));
  }
  for (const [x, z] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7], [0, -1.7], [0, 1.7], [-1.7, 0], [1.7, 0]] as const) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.06, 0.95, 0.06).translate(x, 0.48, z), '#2b2f36'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 car carousel (imagery: play equipment seen in photos). */
function carouselGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.CylinderGeometry(2.3, 2.3, 0.18, 20).translate(0, 0.09, 0), '#9aa0a4'),
    tintGeo(new THREE.CylinderGeometry(0.14, 0.14, 2.2, 8).translate(0, 1.1, 0), '#9aa0a4'),
    tintGeo(new THREE.CylinderGeometry(0.3, 2.5, 0.5, 20).translate(0, 2.3, 0), '#c03a30'),
  ];
  const carColors = ['#3a7bd4', '#e88bb0', '#3fc1c9', '#e8a33d'];
  carColors.forEach((col, i) => {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const px = Math.cos(a) * 1.55, pz = Math.sin(a) * 1.55;
    parts.push(tintGeo(new THREE.BoxGeometry(0.12, 1.1, 0.12).translate(px, 0.65, pz), '#9aa0a4'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.95, 0.5, 0.6).rotateY(-a).translate(px, 1.32, pz), col));
  });
  return mergeGeometries(parts)!;
}

/** MAH-006 swings: red A-frames + two seats (imagery: red-frame swings). */
function swingsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(4.4, 0.1, 0.1).translate(0, 2.62, 0), '#c03a30'),
  ];
  for (const fx of [-1.9, 1.9]) {
    for (const s of [-1, 1]) {
      parts.push(tintGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 6).rotateX(s * 0.4).translate(fx, 1.32, s * 0.55), '#c03a30'));
    }
  }
  for (const sx of [-0.9, 0.9]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.1, 0.07, 0.32).translate(sx, 0.62, 0), '#8a5a34'));
    for (const hx of [sx - 0.45, sx + 0.45]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.03, 2.0, 0.03).translate(hx, 1.6, 0), '#2b2f36'));
    }
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 slide / climbing frame (imagery: play equipment seen in photos). */
function slideGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(0.9, 0.1, 0.9).translate(-1.2, 1.8, 0), '#3a7bd4'),
    tintGeo(new THREE.BoxGeometry(3.2, 0.08, 0.55).rotateZ(-0.5).translate(0.6, 1.0, 0), '#e8a33d'),
  ];
  for (const [x, z] of [[-1.55, -0.35], [-1.55, 0.35], [-0.85, -0.35], [-0.85, 0.35]] as const) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.08, 1.8, 0.08).translate(x, 0.9, z), '#5a5e63'));
  }
  for (let i = 0; i < 4; i++) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.06, 0.06, 0.7).translate(-1.55, 0.4 + i * 0.4, 0), '#5a5e63'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-006 football goalpost (imagery). */
function goalpostGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(-2.5, 1.2, 0), '#f2efe8'),
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(2.5, 1.2, 0), '#f2efe8'),
    tintGeo(new THREE.CylinderGeometry(0.06, 0.06, 5.1, 6).rotateZ(Math.PI / 2).translate(0, 2.4, 0), '#f2efe8'),
  ])!;
}

/**
 * MAH-007 Madann Chowk island: two-tier circular concrete
 * platform (2011 photo: tiered circular platform; 2025 imagery
 * diameter ~8–12 m) with a black-and-white painted kerb ring
 * (B/W kerbs verified at this junction) and a plain central
 * pole. The central feature's identity is UNVERIFIED (OSM
 * historic=wayside_cross; imagery cannot read it) — no statue
 * form or name is invented.
 */
function chowkIslandGeometry(r: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.CylinderGeometry(r, r, 0.25, 24).translate(0, 0.125, 0), '#b9b4a8'),
    tintGeo(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.25, 24).translate(0, 0.375, 0), '#c4beb2'),
    tintGeo(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6).translate(0, 1.8, 0), '#5f6a72'),
    tintGeo(new THREE.BoxGeometry(0.3, 0.25, 0.3).translate(0, 3.2, 0), '#5f6a72'),
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push(tintGeo(
      new THREE.BoxGeometry(r * 0.5, 0.14, 0.18).rotateY(-a).translate(Math.cos(a) * (r - 0.05), 0.07, Math.sin(a) * (r - 0.05)),
      i % 2 ? '#f0ece2' : '#2e2e30',
    ));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-007 Khula Manch field wall: plain low concrete wall
 * (imagery: curved south wall on the field edge;
 * construction detail UNVERIFIED).
 */
function fieldWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 0.7, 0.25).translate(0, 0.35, 0), '#b9b4a8'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 0.74, 0), '#a39d90'),
  ])!;
}

/** MAH-006 park bench: brown slats (imagery: brown bench seen). */
function parkBenchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(1.8, 0.07, 0.45).translate(0, 0.46, 0), '#8a5a34'),
    tintGeo(new THREE.BoxGeometry(1.8, 0.4, 0.06).rotateX(-0.15).translate(0, 0.78, -0.24), '#8a5a34'),
  ];
  for (const sx of [-0.7, 0.7]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.08, 0.46, 0.4).translate(sx, 0.23, 0), '#3a3f45'));
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-008 Building B (VERIFIED front block): white 1-storey
 * block under a bright blue corrugated roof sheet over a flat
 * slab with a weathered red coping strip; veranda on the −z
 * (road) face — flat canopy on posts with benches under it;
 * glass sliding doors/windows at the east (+x) end; counter
 * window mid-facade; steps/ramp at the west (−x) end. Length
 * along local x. No lettering anywhere.
 */
function eyeFrontBlockGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 3.4, dep).translate(0, 1.7, 0), '#f2efe8'),
    tintGeo(new THREE.BoxGeometry(len + 0.6, 0.16, dep + 0.6).translate(0, 3.48, 0), '#b9b4aa'),
    // Weathered red coping strip around the slab edge.
    tintGeo(new THREE.BoxGeometry(len + 0.66, 0.12, dep + 0.66).translate(0, 3.58, 0), '#8a4a3a'),
    // Bright blue corrugated roof sheet (imagery: the block's
    // most visible feature from the air).
    tintGeo(new THREE.BoxGeometry(len + 0.4, 0.1, dep + 0.4).translate(0, 3.7, 0), '#2e6fc2'),
  ];
  // Veranda on the road (−z) face: canopy slab on posts + benches.
  const vz = -dep / 2;
  parts.push(tintGeo(new THREE.BoxGeometry(len * 0.9, 0.12, 2.4).translate(0, 2.9, vz - 1.2), '#ddd6c4'));
  for (let i = 0; i <= 8; i++) {
    const cx = -len * 0.42 + (i / 8) * len * 0.84;
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 2.9, 0.14).translate(cx, 1.45, vz - 2.3), '#8a8f96'));
  }
  for (const bx of [-len * 0.28, -len * 0.1, len * 0.08, len * 0.26]) {
    parts.push(tintGeo(new THREE.BoxGeometry(2.2, 0.1, 0.5).translate(bx, 0.48, vz - 1.7), '#6e6257'));
    parts.push(tintGeo(new THREE.BoxGeometry(2.2, 0.4, 0.08).translate(bx, 0.75, vz - 1.5), '#6e6257'));
  }
  // Glass sliding doors/windows at the east (+x) end of the
  // road face + the east end wall.
  parts.push(tintGeo(new THREE.BoxGeometry(len * 0.3, 2.2, 0.06).translate(len * 0.3, 1.25, vz - 0.03), '#26333d'));
  parts.push(tintGeo(new THREE.BoxGeometry(0.06, 2.2, dep * 0.6).translate(len / 2 + 0.03, 1.25, 0), '#26333d'));
  // Counter window mid-facade + door openings (dark, no lettering).
  parts.push(tintGeo(new THREE.BoxGeometry(3.2, 1.1, 0.06).translate(-len * 0.05, 1.6, vz - 0.03), '#2b2f36'));
  for (const dx of [-len * 0.34, len * 0.02]) {
    parts.push(tintGeo(new THREE.BoxGeometry(1.2, 2.3, 0.06).translate(dx, 1.15, vz - 0.03), '#2b2f36'));
  }
  // Steps + ramp at the west (−x) end.
  parts.push(tintGeo(new THREE.BoxGeometry(1.6, 0.18, 2.2).translate(-len / 2 - 0.8, 0.09, vz - 1.1), '#b9b4aa'));
  parts.push(tintGeo(new THREE.BoxGeometry(1.6, 0.36, 1.4).translate(-len / 2 - 0.8, 0.18, vz - 0.7), '#b9b4aa'));
  const ramp = new THREE.BoxGeometry(1.2, 0.1, 3.4).rotateX(0.16).translate(-len / 2 - 0.8, 0.28, vz - 2.6);
  parts.push(tintGeo(ramp, '#c9c4b8'));
  // Window bands on the rear (+z) face.
  parts.push(tintGeo(new THREE.BoxGeometry(len * 0.85, 1.0, 0.06).translate(0, 1.9, dep / 2 + 0.03), '#2b2f36'));
  return mergeGeometries(parts)!;
}

/**
 * MAH-008 Building A (main rear block): parametric MASSING
 * block only — the footprint is UNVERIFIED from satellite
 * (tree-canopy-obscured), so the proportions come from
 * ground photos (3–4 levels, blue-grey walls, flat roof with
 * red-brown coping, white balcony railings on the east (+x)
 * facade, rooftop stair bulkhead). Length along local x.
 */
function eyeMainBlockGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 12.8, dep).translate(0, 6.4, 0), '#aebfc9'),
    tintGeo(new THREE.BoxGeometry(len + 0.5, 0.18, dep + 0.5).translate(0, 12.89, 0), '#8a8f96'),
    // Red-brown coping (imagery).
    tintGeo(new THREE.BoxGeometry(len + 0.56, 0.14, dep + 0.56).translate(0, 13.02, 0), '#8a4a3a'),
    // Rooftop stair bulkhead.
    tintGeo(new THREE.BoxGeometry(len * 0.3, 2.4, dep * 0.22).translate(-len * 0.2, 14.1, -dep * 0.2), '#9fb2bf'),
  ];
  // Window bands per floor on the long faces.
  for (const fz of [dep / 2 + 0.03, -dep / 2 - 0.03]) {
    for (const wy of [1.8, 5.0, 8.2, 11.4]) {
      parts.push(tintGeo(new THREE.BoxGeometry(len * 0.85, 1.1, 0.06).translate(0, wy, fz), '#2b2f36'));
    }
  }
  // White balcony railings on the east (+x) facade, upper floors.
  for (const wy of [4.4, 7.6, 10.8]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.9, 0.12, dep * 0.8).translate(len / 2 + 0.45, wy - 0.5, 0), '#c9c4b8'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.06, 0.9, dep * 0.8).translate(len / 2 + 0.88, wy, 0), '#f2efe8'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-008 gatehouse: small hut, blue metal roof + rusted flat roof section, roller shutter. */
function eyeGatehouseGeometry(len: number, dep: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 2.6, dep).translate(0, 1.3, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(len * 0.6, 0.1, dep + 0.4).translate(-len * 0.2, 2.68, 0), '#2e6fc2'),
    tintGeo(new THREE.BoxGeometry(len * 0.42, 0.08, dep + 0.3).translate(len * 0.29, 2.64, 0), '#8a5a3a'),
    // Roller shutter (grey panel; no lettering).
    tintGeo(new THREE.BoxGeometry(len * 0.55, 2.0, 0.06).translate(0, 1.0, -dep / 2 - 0.03), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(0.8, 0.7, 0.06).translate(-len * 0.3, 1.7, -dep / 2 - 0.03), '#2b2f36'),
  ])!;
}

/** MAH-008 "WARD" shed: white shed with a blue gable roof (identity MEDIUM — no function, no text). */
function eyeWardShedGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 2.5, dep).translate(0, 1.25, 0), '#f2efe8'),
    tintGeo(new THREE.BoxGeometry(1.0, 2.0, 0.06).translate(0, 1.0, -dep / 2 - 0.03), '#2b2f36'),
    tintGeo(new THREE.BoxGeometry(len * 0.5, 0.8, 0.06).translate(0, 1.8, -dep / 2 - 0.03), '#2b2f36'),
  ];
  // Blue gable roof: two sloped sheets.
  for (const s of [-1, 1]) {
    const sheet = new THREE.BoxGeometry(len + 0.4, 0.08, dep / 2 + 0.4).rotateX(s * 0.5).translate(0, 3.0, s * (dep / 4 + 0.1));
    parts.push(tintGeo(sheet, '#2e6fc2'));
  }
  return mergeGeometries(parts)!;
}

/** MAH-008 grey-roofed shed SW of Building B (verified relative position). */
function eyeGreyShedGeometry(len: number, dep: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 2.3, dep).translate(0, 1.15, 0), '#ddd6c4'),
    tintGeo(new THREE.BoxGeometry(len + 0.4, 0.1, dep + 0.4).translate(0, 2.38, 0), '#8a8f96'),
    tintGeo(new THREE.BoxGeometry(0.9, 1.8, 0.06).translate(0, 0.9, -dep / 2 - 0.03), '#2b2f36'),
  ])!;
}

/** MAH-008 open shelter: four posts under a dark metal flat roof (imagery). */
function eyeShelterGeometry(len: number, dep: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(len, 0.08, dep).translate(0, 2.5, 0), '#3a3f45'),
    tintGeo(new THREE.BoxGeometry(len * 0.8, 0.1, 0.5).translate(0, 0.48, 0), '#6e6257'),
  ];
  for (const px of [-len / 2 + 0.2, len / 2 - 0.2]) {
    for (const pz of [-dep / 2 + 0.2, dep / 2 - 0.2]) {
      parts.push(tintGeo(new THREE.BoxGeometry(0.12, 2.5, 0.12).translate(px, 1.25, pz), '#5a5e63'));
    }
  }
  return mergeGeometries(parts)!;
}

/**
 * MAH-008 footpath signboard: two posts carrying a plain
 * pale board. The real board reads नेपाल नेत्रज्योति संघ /
 * गेटा आँखा अस्पताल / महेन्द्रनगर आँखा अस्पताल — lettering is
 * NOT modelled (user directive 2026-11-30).
 */
function eyeSignboardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1.4, 1.4]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.1, 2.6, 0.1).translate(sx, 1.3, 0), '#5a5e63'));
  }
  parts.push(tintGeo(new THREE.BoxGeometry(3.6, 1.3, 0.06).translate(0, 2.2, 0), '#f2efe8'));
  parts.push(tintGeo(new THREE.BoxGeometry(3.7, 0.1, 0.1).translate(0, 2.9, 0), '#8a8f96'));
  return mergeGeometries(parts)!;
}

/** MAH-008 roadside wall segment west of Building B (plain masonry + coping). */
function eyeWallGeometry(len: number): THREE.BufferGeometry {
  return mergeGeometries([
    tintGeo(new THREE.BoxGeometry(len, 1.6, 0.25).translate(0, 0.8, 0), '#e8e2d4'),
    tintGeo(new THREE.BoxGeometry(len, 0.08, 0.32).translate(0, 1.64, 0), '#b9b4aa'),
  ])!;
}

/**
 * Street-level detail anchored to real POIs only (computed in buildCity from
 * data.pois): petrol-pump canopies at fuel POIs, EV chargers, school yards with
 * goal posts, bus-park shelters with rows of parked buses, market tin sheds,
 * the provincial hospital's torana gate with its circular garden, the
 * Siddhanath temple's yellow sanctum with its checkered courtyard, and
 * the Science Campus maidan's cricket pitch with its pavilion — the
 * temple and the campus maidan build only at the spots that anchor
 * their bands (`templeCentre`, see temple.ts; `campusCentre`, see
 * campus.ts), never at every place of worship or school.
 * Everything is instanced ('detail-' names), deterministic per POI seed, and capped.
 */
export function buildPoiDetails(spots: PoiSpot[], templeCentre: XZ | null = null, campusCentre: XZ | null = null, stationZone: BusStationZone | null = null, stationCentre: XZ | null = null, municipalZone: MunicipalZone | null = null, municipalAnchors: MunicipalAnchors | null = null, districtAdminZone: DistrictAdminZone | null = null, districtAdminAnchors: DistrictAdminAnchors | null = null, mahParksZone: MahendraParksZone | null = null, mahParksAnchors: MahendraParkAnchors | null = null, chowkZone: MadannChowkZone | null = null, chowkAnchors: MadannChowkAnchors | null = null, eyeZone: EyeHospitalZone | null = null, eyeAnchors: EyeHospitalAnchors | null = null, highwayZone: HighwayZone | null = null, airportZone: AirportRoadZone | null = null, hospitalRoadZone: HospitalRoadZone | null = null, universityZone: UniversityRoadZone | null = null, residentialZone: ResidentialBlockZone | null = null, westernZone: WesternFrontageZone | null = null, madanZone: MadanZone | null = null, riverfrontZone: RiverfrontZone | null = null, fieldsPonds: FieldsPondsLayout | null = null, airstrip: AirstripLayout | null = null, outskirts: OutskirtsLayout | null = null, campusMaidan: CampusMaidanLayout | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'poiDetails';
  const fuel: THREE.Matrix4[] = [];
  const ev: THREE.Matrix4[] = [];
  const schools: THREE.Matrix4[] = [];
  const shelters: THREE.Matrix4[] = [];
  const kiosks: THREE.Matrix4[] = [];
  const buses: THREE.Matrix4[] = [];
  const busColors: THREE.Color[] = [];
  // MAH-003 anchor-station layout (busStation.ts): one terminus gets
  // the imagery layout; other bus stations keep the generic one above.
  const stSheltersLight: THREE.Matrix4[] = [];
  const stSheltersDark: THREE.Matrix4[] = [];
  const stTicket: THREE.Matrix4[] = [];
  const stWaiting: THREE.Matrix4[] = [];
  const stApron: THREE.Matrix4[] = [];
  const stMotos: THREE.Matrix4[] = [];
  const stMotoColors: THREE.Color[] = [];
  const stWallGeos: THREE.BufferGeometry[] = [];
  let stShelterLightLen = 0;
  let stShelterDarkLen = 0;
  let stTicketLen = 0;
  let stApronW = 0;
  let stApronD = 0;
  const sheds: THREE.Matrix4[] = [];
  const gates: THREE.Matrix4[] = [];
  const gardens: THREE.Matrix4[] = [];
  const sanctums: THREE.Matrix4[] = [];
  const courtyards: THREE.Matrix4[] = [];
  const shrines: THREE.Matrix4[] = [];
  const pitches: THREE.Matrix4[] = [];
  const pavilions: THREE.Matrix4[] = [];
  // MAH-004 municipal layouts (municipal.ts): the executive compound
  // and City Hall merge into one mesh each (transformed geometries,
  // like the station wall) so the round costs few draw calls.
  const muCompoundGeos: THREE.BufferGeometry[] = [];
  const muBlockGeos: THREE.BufferGeometry[] = [];
  const muCityHallGeos: THREE.BufferGeometry[] = [];
  const muCars: THREE.Matrix4[] = [];
  const muCarColors: THREE.Color[] = [];
  const muMotos: THREE.Matrix4[] = [];
  const muMotoColors: THREE.Color[] = [];
  const muMulti: THREE.Matrix4[] = [];
  let muMultiLen = 0;
  let muMultiDep = 0;
  // MAH-005 District Admin cluster (districtAdmin.ts): the compound
  // and blocks merge into one mesh each; the atrium roof needs a
  // transparent material; the CDO Quarter and Traffic Office merge.
  const daCompoundGeos: THREE.BufferGeometry[] = [];
  const daBlockGeos: THREE.BufferGeometry[] = [];
  const daAtriumGeos: THREE.BufferGeometry[] = [];
  const daCdoGeos: THREE.BufferGeometry[] = [];
  const daTrafficGeos: THREE.BufferGeometry[] = [];
  const daCars: THREE.Matrix4[] = [];
  const daCarColors: THREE.Color[] = [];
  const daMotos: THREE.Matrix4[] = [];
  const daMotoColors: THREE.Color[] = [];
  // MAH-006 parks (mahendraParks.ts): the statue park and the
  // triangular park merge into one mesh each; the golden bust
  // gets its own polished-metal mesh (like park.ts's bust).
  const mpStatueGeos: THREE.BufferGeometry[] = [];
  const mpBustGeos: THREE.BufferGeometry[] = [];
  const mpTriGeos: THREE.BufferGeometry[] = [];
  // MAH-007 Madann Chowk (madannChowk.ts): the island, field
  // wall and goalposts merge into one mesh.
  const mcGeos: THREE.BufferGeometry[] = [];
  // MAH-008 Eye Hospital (eyeHospital.ts): the compound merges
  // into one mesh; the forecourt motorcycles are instanced.
  const ehGeos: THREE.BufferGeometry[] = [];
  const ehMotos: THREE.Matrix4[] = [];
  const ehMotoColors: THREE.Color[] = [];
  // MAH-009 Mahendra Highway (highwayFrontage.ts): corridor
  // fuel POIs build the verified dark/rusty canopy variants
  // instead of the generic green canopy (the spot still
  // counts toward MAX_FUEL); the shelter/sign/apron merge
  // into one mesh; the stand tempus are instanced.
  const fuelDark: THREE.Matrix4[] = [];
  const fuelRusty: THREE.Matrix4[] = [];
  const hwGeos: THREE.BufferGeometry[] = [];
  const arGeos: THREE.BufferGeometry[] = [];
  // MAH-011 Hospital Road + Eye Marg (hospitalRoad.ts): the
  // chowk island/shelter, culvert parapets, veterinary
  // exterior and pharmacy frontages merge into one mesh.
  const hrGeos: THREE.BufferGeometry[] = [];
  // MAH-012 University Road + Science Campus Road
  // (universityRoad.ts): the Pusplal apron, maidan football
  // markings, Sunrise compound, stream parapets and school
  // frontages merge into one mesh.
  const urGeos: THREE.BufferGeometry[] = [];
  // MAH-013 Central Residential Blocks (residentialBlocks.ts):
  // plot walls/gates, rooftop tanks, corner shops, the
  // unfinished frame and vacant-plot patches merge into one
  // mesh.
  const rbGeos: THREE.BufferGeometry[] = [];
  // MAH-014 Western Frontage (westernFrontage.ts):
  // north-strip shopfronts + institution frontages, the
  // Simsar Villa forecourt, the cricket oval, warehouse
  // aprons, Gobralya plot walls/gates, the Ncell tower
  // and paddy patches merge into one mesh.
  const wfGeos: THREE.BufferGeometry[] = [];
  // MAH-015 Madan Chowk + canal bridge (madanChowk.ts):
  // parapets, wing walls, kerb blocks, direction sign,
  // floodlight, dirt apron, timber piles and canal-bank
  // stones merge into one mesh.
  const mdGeos: THREE.BufferGeometry[] = [];
  // MAH-016 Mahakali riverfront (mahakaliRiverfront.ts):
  // bridge structure dressing, groynes, bank/sand stones,
  // plain signboards and bank planting merge into one mesh.
  const rfGeos: THREE.BufferGeometry[] = [];
  const hwTempus: THREE.Matrix4[] = [];
  const hwTempuColors: THREE.Color[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));
  /** Like place(), with a non-uniform scale (minibus/van variants of the bus geometry). */
  const place3 = (list: THREE.Matrix4[], x: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(sx, sy, sz)));
  /** Bake a placement into a geometry (for merged compound meshes). */
  const xform = (geo: THREE.BufferGeometry, x: number, z: number, yaw: number): THREE.BufferGeometry =>
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));

  let busStations = 0;
  let hospitals = 0;
  let temples = 0;
  let campuses = 0;
  let statueParks = 0;
  let triangularParks = 0;
  let madannChowks = 0;
  let eyeHospitals = 0;
  for (const spot of spots) {
    const r = rng(spot.seed ^ 0x51f7);
    const fx = Math.cos(spot.yaw), fz = -Math.sin(spot.yaw); // local +x in world space
    const rx = Math.sin(spot.yaw), rz = Math.cos(spot.yaw); // local +z in world space
    if (spot.kind === 'fuel') {
      if (fuel.length + fuelDark.length + fuelRusty.length >= MAX_FUEL) continue;
      // MAH-009: a fuel POI inside the NH01 corridor builds
      // one of the two verified canopy variants (Seti Mahakali
      // dark metal / Bipin rusty corrugated — seed-picked)
      // instead of the generic green canopy, which the
      // 2026-11-30 imagery study did NOT verify on NH01. The
      // spot still counts toward MAX_FUEL; fuel stations
      // outside the corridor are unchanged.
      if (highwayZone && inHighwayFrontage(spot.x, spot.z, highwayZone)) {
        place(spot.seed % 2 ? fuelDark : fuelRusty, spot.x, spot.z, spot.yaw);
      } else {
        place(fuel, spot.x, spot.z, spot.yaw);
      }
    } else if (spot.kind === 'charging_station') {
      // MAH-009: EV listings along NH01 are duplicated and
      // the physical count is UNVERIFIED — inside the
      // corridor place one charger per POI (conservative,
      // flagged in the reference) instead of the generic pair.
      const inHw = highwayZone !== null && inHighwayFrontage(spot.x, spot.z, highwayZone);
      for (const off of inHw ? [0] : [-1.4, 1.4]) {
        if (ev.length >= MAX_EV) break;
        place(ev, spot.x + fx * off, spot.z + fz * off, spot.yaw);
      }
    } else if (spot.kind === 'school' || spot.kind === 'college' || spot.kind === 'university' || spot.kind === 'kindergarten') {
      // Only the band's anchor campus gets the full maidan — the spot
      // that computed the campus centre (within 6 m of it), never every
      // mapped school. The anchor gets the cricket pitch on the maidan
      // axis plus the pavilion on the side line; other schools keep
      // the generic dirt yard.
      if (campusCentre && campuses < MAX_CAMPUSES && Math.hypot(spot.x - campusCentre[0], spot.z - campusCentre[1]) <= 6) {
        campuses++;
        place(pitches, spot.x, spot.z, spot.yaw);
        place(pavilions, spot.x - rx * 16, spot.z - rz * 16, spot.yaw);
        continue;
      }
      if (schools.length >= MAX_SCHOOLS) continue;
      place(schools, spot.x, spot.z, spot.yaw);
    } else if (spot.kind === 'bus_station' || spot.kind === 'station') {
      if (busStations >= MAX_BUS_STATIONS) continue;
      busStations++;
      // MAH-003: the anchor terminus (the spot that computed the
      // bus-park centre, within 6 m of it) gets the imagery layout —
      // two northern shelters, the ticket-counter building, waiting
      // benches, a third darker shelter mid-south, the blue wall +
      // fence, the B/W-kerb concrete apron, southern-edge kiosks and
      // ~45–55 parked buses/vans nose-in (see busStation.ts). Other
      // bus stations keep the generic layout below.
      const isAnchor = stationZone !== null && stationCentre !== null
        && Math.hypot(spot.x - stationCentre[0], spot.z - stationCentre[1]) <= 6;
      if (isAnchor) {
        const lay = busStationLayout([spot.x, spot.z], spot.yaw, stationZone, spot.seed);
        place(stSheltersLight, lay.shelterLight.x, lay.shelterLight.z, lay.shelterLight.yaw);
        stShelterLightLen = lay.shelterLight.len;
        place(stSheltersDark, lay.shelterDark.x, lay.shelterDark.z, lay.shelterDark.yaw);
        stShelterDarkLen = lay.shelterDark.len;
        place(stTicket, lay.ticket.x, lay.ticket.z, lay.ticket.yaw);
        stTicketLen = lay.ticket.len;
        place(stWaiting, lay.waiting.x, lay.waiting.z, lay.waiting.yaw);
        place(stApron, lay.apron.x, lay.apron.z, lay.apron.yaw);
        stApronW = lay.apron.w;
        stApronD = lay.apron.d;
        for (const wseg of lay.wall) {
          const g = stationWallGeometry(wseg.len);
          g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(wseg.x, 0, wseg.z), new THREE.Quaternion().setFromAxisAngle(up, wseg.yaw), new THREE.Vector3(1, 1, 1)));
          stWallGeos.push(g);
        }
        for (const k of lay.kiosks) {
          if (kiosks.length >= MAX_KIOSKS) break;
          place(kiosks, k.x, k.z, k.yaw);
        }
        for (const b of lay.buses) {
          if (buses.length >= MAX_BUSES) break;
          const [sx, sy, sz] = STATION_VEHICLE_SCALE[b.kind];
          place3(buses, b.x, b.z, b.yaw, sx, sy, sz);
          busColors.push(new THREE.Color(b.color));
        }
        const mr = rng(spot.seed ^ 0x6d6f74);
        for (const mo of lay.motos) {
          if (stMotos.length >= MAX_STATION_MOTOS) break;
          place(stMotos, mo.x, mo.z, mo.yaw);
          stMotoColors.push(new THREE.Color(pick(mr, MOTO_COLORS)));
        }
        continue;
      }
      // Two long shelters behind the bus rows, ticket kiosks on the shelter
      // line, then three rows of parked buses plus a few angled at the
      // entrance end — the real terminus layout (catalogue: 30+ buses).
      for (const off of [-13, 13]) place(shelters, spot.x + fx * off - rx * 10, spot.z + fz * off - rz * 10, spot.yaw);
      for (const off of [-6, 0, 6]) {
        if (kiosks.length >= MAX_KIOSKS) break;
        place(kiosks, spot.x + fx * off - rx * 6.5, spot.z + fz * off - rz * 6.5, spot.yaw);
      }
      for (const rowZ of [0, 6.5, 13]) {
        for (let i = 0; i < 8 && buses.length < MAX_BUSES; i++) {
          const along = -11.9 + i * 3.4 + (r() - 0.5) * 0.4;
          place(buses, spot.x + fx * along + rx * rowZ, spot.z + fz * along + rz * rowZ, spot.yaw + Math.PI / 2);
          busColors.push(new THREE.Color(pick(r, BUS_COLORS)));
        }
      }
      for (let i = 0; i < 4 && buses.length < MAX_BUSES; i++) {
        const along = 17 + i * 4.2;
        place(buses, spot.x + fx * along + rx * 3, spot.z + fz * along + rz * 3, spot.yaw + Math.PI / 2 + 0.45 + (r() - 0.5) * 0.2);
        busColors.push(new THREE.Color(pick(r, BUS_COLORS)));
      }
    } else if (spot.kind === 'marketplace') {
      const n = r() < 0.5 ? 2 : 1;
      for (let i = 0; i < n && sheds.length < MAX_MARKET_SHEDS; i++) {
        const off = (i - (n - 1) / 2) * 13;
        place(sheds, spot.x + fx * off, spot.z + fz * off, spot.yaw + (r() - 0.5) * 0.15);
      }
    } else if (spot.kind === 'hospital') {
      if (hospitals >= MAX_HOSPITALS) continue;
      hospitals++;
      // MAH-008: the classified Eye Hospital anchor (eyeHospital.ts)
      // builds its own verified compound — the blue-roof front
      // block with its road-side veranda, the rear massing block,
      // gatehouse, signboard, sheds, shelters, wall and dirt
      // forecourt with motorcycle rows — instead of the Provincial
      // hospital's torana gate + circular garden (those belong to
      // AREA-004's anchor; the torana was never verified at the
      // Eye Hospital). The spot still counts toward MAX_HOSPITALS,
      // so every other hospital's treatment is unchanged. No
      // lettering, no invented departments or medical activity.
      if (eyeHospitals < 1 && eyeZone && eyeAnchors?.eyeHospital
        && Math.hypot(spot.x - eyeAnchors.eyeHospital[0], spot.z - eyeAnchors.eyeHospital[1]) <= 6) {
        eyeHospitals++;
        const lay = eyeHospitalLayout(eyeZone, spot.seed);
        ehGeos.push(xform(eyeFrontBlockGeometry(lay.frontBlock.len, lay.frontBlock.dep), lay.frontBlock.x, lay.frontBlock.z, lay.frontBlock.yaw));
        ehGeos.push(xform(eyeMainBlockGeometry(lay.mainBlock.len, lay.mainBlock.dep), lay.mainBlock.x, lay.mainBlock.z, lay.mainBlock.yaw));
        ehGeos.push(xform(eyeGatehouseGeometry(lay.gatehouse.len, lay.gatehouse.dep), lay.gatehouse.x, lay.gatehouse.z, lay.gatehouse.yaw));
        ehGeos.push(xform(eyeSignboardGeometry(), lay.signboard.x, lay.signboard.z, lay.signboard.yaw));
        ehGeos.push(xform(eyeWardShedGeometry(lay.wardShed.len, lay.wardShed.dep), lay.wardShed.x, lay.wardShed.z, lay.wardShed.yaw));
        for (const sh of lay.shelters) ehGeos.push(xform(eyeShelterGeometry(sh.len, sh.dep), sh.x, sh.z, sh.yaw));
        ehGeos.push(xform(eyeGreyShedGeometry(lay.greyShed.len, lay.greyShed.dep), lay.greyShed.x, lay.greyShed.z, lay.greyShed.yaw));
        for (const wseg of lay.wall) ehGeos.push(xform(eyeWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
        ehGeos.push(xform(dirtAccessGeometry(lay.forecourt.w, lay.forecourt.d), lay.forecourt.x, lay.forecourt.z, lay.forecourt.yaw));
        for (const mo of lay.motos) {
          place(ehMotos, mo.x, mo.z, mo.yaw);
          ehMotoColors.push(new THREE.Color(mo.color));
        }
        continue;
      }
      // Torana gate on the campus entrance line, circular garden in the
      // courtyard behind it — the real layout (catalogue: blocks around a
      // dirt courtyard + circular garden, ornate torana gate).
      place(gates, spot.x, spot.z, spot.yaw);
      place(gardens, spot.x + rx * 11, spot.z + rz * 11, spot.yaw);
    } else if (spot.kind === 'place_of_worship') {
      // Only the band's anchor temple gets the Siddhanath sanctum —
      // the spot that computed the temple centre (within 6 m of it),
      // never every mapped place of worship. OFM religion-subclass POIs
      // (spot.generic) are never the anchor.
      const anchor = templeCentre !== null && !spot.generic && Math.hypot(spot.x - templeCentre[0], spot.z - templeCentre[1]) <= 6;
      if (anchor && temples < MAX_TEMPLES) {
        temples++;
        // Sanctum at the anchor, checkered courtyard in front of the
        // mandapa (local +z) — the real layout (catalogue: 3-arch
        // mandapa, checkered courtyard).
        place(sanctums, spot.x, spot.z, spot.yaw);
        place(courtyards, spot.x + rx * 9, spot.z + rz * 9, spot.yaw);
      } else if (!spot.hasBuilding && shrines.length < MAX_SHRINES) {
        // Completeness Round: every other mapped place of worship without
        // a temple building gets the small generic shrine (previously
        // these POIs rendered nothing at all).
        place(shrines, spot.x, spot.z, spot.yaw);
      }
    } else if (spot.kind === 'townhall' || spot.kind === 'town_hall') {
      // MAH-004: only the three classified municipal anchors build
      // (the spot that computed each anchor, within 6 m of it) —
      // other townhall pins (ward offices etc.) are out of scope and
      // build nothing. The executive compound needs the derived
      // rectangle; the satellites build from their own anchors.
      if (!municipalAnchors) continue;
      const near = (a: XZ | null) => a !== null && Math.hypot(spot.x - a[0], spot.z - a[1]) <= 6;
      if (municipalZone && near(municipalAnchors.executive)) {
        const lay = executiveLayout(municipalZone, spot.seed);
        for (const wseg of lay.wall) muCompoundGeos.push(xform(compoundWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
        for (const hseg of lay.hedge) muCompoundGeos.push(xform(hedgeGeometry(hseg.len), hseg.x, hseg.z, hseg.yaw));
        muCompoundGeos.push(xform(municipalGatewayGeometry(), lay.gateway.x, lay.gateway.z, lay.gateway.yaw));
        muCompoundGeos.push(xform(guardHutGeometry(), lay.guardHut.x, lay.guardHut.z, lay.guardHut.yaw));
        for (const sh of lay.sheds) muCompoundGeos.push(xform(blueShedGeometry(), sh.x, sh.z, sh.yaw));
        muCompoundGeos.push(xform(circleFeatureGeometry(lay.circle.r), lay.circle.x, lay.circle.z, 0));
        muBlockGeos.push(xform(executiveBlockGeometry(lay.westBlock.len, lay.westBlock.dep, '#cfa53a', { portico: true }), lay.westBlock.x, lay.westBlock.z, lay.westBlock.yaw));
        muBlockGeos.push(xform(executiveBlockGeometry(lay.southWing.len, lay.southWing.dep, '#f0ece2', { trimHex: '#b03a30', unfinishedNorth: true }), lay.southWing.x, lay.southWing.z, lay.southWing.yaw));
        muBlockGeos.push(xform(executiveBlockGeometry(lay.southReturn.len, lay.southReturn.dep, '#f0ece2', { trimHex: '#b03a30' }), lay.southReturn.x, lay.southReturn.z, lay.southReturn.yaw));
        muBlockGeos.push(xform(municipalFlagpoleGeometry(), lay.flagpole.x, lay.flagpole.z, 0));
        for (const c of lay.cars) {
          if (muCars.length >= MAX_MUNICIPAL_CARS) break;
          place(muCars, c.x, c.z, c.yaw);
          muCarColors.push(new THREE.Color(c.color));
        }
        for (const mo of lay.motos) {
          if (muMotos.length >= MAX_MUNICIPAL_MOTOS) break;
          place(muMotos, mo.x, mo.z, mo.yaw);
          muMotoColors.push(new THREE.Color(mo.color));
        }
      } else if (near(municipalAnchors.cityHall)) {
        const lay = cityHallLayout([spot.x, spot.z], spot.yaw);
        muCityHallGeos.push(xform(cityHallHallGeometry(lay.hall.len, lay.hall.wid), lay.hall.x, lay.hall.z, lay.hall.yaw));
        muCityHallGeos.push(xform(cityHallFoyerGeometry(lay.foyer.len, lay.foyer.wid), lay.foyer.x, lay.foyer.z, lay.foyer.yaw));
        for (const wseg of lay.wall) muCityHallGeos.push(xform(compoundWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
        muCityHallGeos.push(xform(dirtAccessGeometry(lay.access.w, lay.access.d), lay.access.x, lay.access.z, lay.access.yaw));
      } else if (near(municipalAnchors.multipurpose)) {
        const lay = multipurposeLayout([spot.x, spot.z], spot.yaw);
        place(muMulti, lay.hall.x, lay.hall.z, lay.hall.yaw);
        muMultiLen = lay.hall.len;
        muMultiDep = lay.hall.dep;
      }
    } else if (spot.kind === 'government') {
      // MAH-005: only the classified cluster anchors build — the
      // District Admin compound (needs the derived compound
      // rectangle), the CDO Quarter and the Traffic Office from
      // their own anchors. The east-of-Hospital-Link offices
      // (Court, Inland Revenue, Survey, Ayurved) get NO hero
      // geometry — they build only from real footprints (civic
      // detail in buildings.ts). City Police is a label with no
      // building at its pin and builds nothing. Other government
      // pins are out of scope.
      if (!districtAdminAnchors) continue;
      const near = (a: XZ | null) => a !== null && Math.hypot(spot.x - a[0], spot.z - a[1]) <= 6;
      if (districtAdminZone && near(districtAdminAnchors.districtAdmin)) {
        const lay = districtAdminLayout(districtAdminZone, spot.seed);
        if (lay) {
          for (const wseg of lay.wall) daCompoundGeos.push(xform(daWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
          daCompoundGeos.push(xform(daGatewayGeometry(), lay.gate.x, lay.gate.z, lay.gate.yaw));
          daCompoundGeos.push(xform(drivewayGeometry(lay.driveway.w, lay.driveway.d), lay.driveway.x, lay.driveway.z, 0));
          for (const zb of lay.zebras) daCompoundGeos.push(xform(zebraGeometry(), zb.x, zb.z, 0));
          daCompoundGeos.push(xform(guardHutGeometry(), lay.sentry.x, lay.sentry.z, lay.sentry.yaw));
          daCompoundGeos.push(xform(blueShedGeometry(), lay.shed.x, lay.shed.z, lay.shed.yaw));
          daCompoundGeos.push(xform(lawnGeometry(lay.lawn.w, lay.lawn.d), lay.lawn.x, lay.lawn.z, 0));
          for (const bay of lay.parkingBays) daCompoundGeos.push(xform(parkingBayGeometry(), bay.x, bay.z, bay.yaw));
          lay.wings.forEach((w, i) => {
            daBlockGeos.push(xform(districtAdminBlockGeometry(w.len, w.dep, { portico: i === 2 }), w.x, w.z, w.yaw));
          });
          daAtriumGeos.push(xform(atriumRoofGeometry(lay.atrium.len, lay.atrium.dep), lay.atrium.x, lay.atrium.z, 0));
          daBlockGeos.push(xform(municipalFlagpoleGeometry(), lay.flagpole.x, lay.flagpole.z, 0));
          for (const c of lay.cars) {
            if (daCars.length >= MAX_DA_CARS) break;
            place(daCars, c.x, c.z, c.yaw);
            daCarColors.push(new THREE.Color(c.color));
          }
          for (const mo of lay.motos) {
            if (daMotos.length >= MAX_DA_MOTOS) break;
            place(daMotos, mo.x, mo.z, mo.yaw);
            daMotoColors.push(new THREE.Color(mo.color));
          }
        }
      } else if (near(districtAdminAnchors.cdoQuarter)) {
        const lay = cdoQuarterLayout([spot.x, spot.z], spot.yaw);
        daCdoGeos.push(xform(cdoHouseGeometry(lay.main.len, lay.main.dep), lay.main.x, lay.main.z, lay.main.yaw));
        daCdoGeos.push(xform(cdoHouseGeometry(lay.wing.len, lay.wing.dep), lay.wing.x, lay.wing.z, lay.wing.yaw));
        for (const wseg of lay.wall) daCdoGeos.push(xform(daWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
        daCdoGeos.push(xform(daGatewayGeometry(), lay.gate.x, lay.gate.z, lay.gate.yaw));
      } else if (near(districtAdminAnchors.trafficOffice)) {
        const lay = trafficOfficeLayout([spot.x, spot.z], spot.yaw);
        daTrafficGeos.push(xform(yardGeometry(lay.yard.w, lay.yard.d), lay.yard.x, lay.yard.z, lay.yard.yaw));
        for (const b of lay.blocks) daTrafficGeos.push(xform(trafficOfficeGeometry(b.len, b.dep), b.x, b.z, b.yaw));
      }
    } else if (spot.kind === 'park') {
      // MAH-006: only the two classified parks build — the
      // Mahendra Statue Park (needs the derived rectangle) and
      // the triangular Campus Rd park (only where park.ts is
      // not already building it — the manual-feature guard in
      // mahendraParks.ts). Every other park pin (Shalgadi Eco
      // Park, playlots, gardens) is out of scope and builds
      // nothing. Each layout builds at most once.
      if (!mahParksAnchors || !mahParksZone) continue;
      if (statueParks < 1 && mahParksAnchors.statuePark
        && Math.hypot(spot.x - mahParksAnchors.statuePark[0], spot.z - mahParksAnchors.statuePark[1]) <= 6) {
        const lay = statueParkLayout(mahParksZone, spot.seed);
        if (lay) {
          statueParks++;
          mpStatueGeos.push(xform(statueSlabGeometry(lay.slab.w, lay.slab.d), lay.slab.x, lay.slab.z, 0));
          for (const wseg of lay.wall) mpStatueGeos.push(xform(statueWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
          mpStatueGeos.push(xform(statueGateGeometry(), lay.gate.x, lay.gate.z, lay.gate.yaw));
          mpStatueGeos.push(xform(statueStepsGeometry(), lay.steps.x, lay.steps.z, lay.steps.yaw));
          mpStatueGeos.push(xform(statuePathGeometry(lay.path.w, lay.path.d), lay.path.x, lay.path.z, lay.path.yaw));
          mpStatueGeos.push(xform(statuePlatformGeometry(lay.platform.len, lay.platform.dep), lay.platform.x, lay.platform.z, lay.platform.yaw));
          mpStatueGeos.push(xform(statuePillarGeometry(), lay.pillar.x, lay.pillar.z, 0));
          mpBustGeos.push(xform(statueBustGeometry(), lay.pillar.x, lay.pillar.z, 0));
          for (const p of lay.palms) {
            const g = parkPalmGeometry();
            g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p.x, 1.0, p.z), new THREE.Quaternion().setFromAxisAngle(up, p.rot), new THREE.Vector3(p.s, p.s, p.s)));
            mpStatueGeos.push(g);
          }
          for (const sh of lay.shrubs) {
            const g = parkShrubGeometry(sh.red);
            g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(sh.x, 1.0, sh.z), new THREE.Quaternion(), new THREE.Vector3(sh.s, sh.s, sh.s)));
            mpStatueGeos.push(g);
          }
          mpStatueGeos.push(xform(globeLampGeometry(), lay.globeLamp.x, lay.globeLamp.z, 0));
          mpStatueGeos.push(xform(floodlightGeometry(), lay.floodlight.x, lay.floodlight.z, 0));
          mpStatueGeos.push(xform(noticeBoardGeometry(), lay.noticeBoard.x, lay.noticeBoard.z, lay.noticeBoard.yaw));
        }
      } else if (triangularParks < 1 && mahParksZone.triangularLayout && mahParksZone.triangularRing
        && (pointInRing(spot.x, spot.z, mahParksZone.triangularRing)
          || (mahParksZone.triangularCentre !== null
            && Math.hypot(spot.x - mahParksZone.triangularCentre[0], spot.z - mahParksZone.triangularCentre[1]) <= 40))) {
        triangularParks++;
        const lay = triangularParkLayout(mahParksZone.triangularRing, spot.seed);
        for (const fseg of lay.fence) mpTriGeos.push(xform(triangularFenceGeometry(fseg.len), fseg.x, fseg.z, fseg.yaw));
        mpTriGeos.push(xform(parkPathGeometry(lay.avenue.w, lay.avenue.d), lay.avenue.x, lay.avenue.z, lay.avenue.yaw));
        for (const rp of lay.radialPaths) mpTriGeos.push(xform(parkPathGeometry(rp.w, rp.d), rp.x, rp.z, rp.yaw));
        mpTriGeos.push(xform(pentPavilionGeometry(), lay.pavilion.x, lay.pavilion.z, lay.pavilion.yaw));
        mpTriGeos.push(xform(obeliskGeometry(), lay.obelisk.x, lay.obelisk.z, 0));
        mpTriGeos.push(xform(basinGeometry(), lay.basin.x, lay.basin.z, 0));
        mpTriGeos.push(xform(memorialBustGeometry(), lay.memorial.x, lay.memorial.z, lay.memorial.yaw));
        mpTriGeos.push(xform(carouselGeometry(), lay.carousel.x, lay.carousel.z, lay.carousel.yaw));
        mpTriGeos.push(xform(swingsGeometry(), lay.swings.x, lay.swings.z, lay.swings.yaw));
        mpTriGeos.push(xform(slideGeometry(), lay.slide.x, lay.slide.z, lay.slide.yaw));
        mpTriGeos.push(xform(goalpostGeometry(), lay.goalpost.x, lay.goalpost.z, lay.goalpost.yaw));
        for (const b of lay.benches) mpTriGeos.push(xform(parkBenchGeometry(), b.x, b.z, b.yaw));
      }
    } else if (spot.kind === 'attraction') {
      // MAH-007: only the classified Madann Chowk anchor builds
      // (madannChowk.ts) — the island, Khula Manch wall and
      // goalposts, at most once. Every other attraction pin
      // (including any NH01 "Madan Chowk" pin, which the
      // double-n name pattern can never match) builds nothing.
      if (madannChowks < 1 && chowkZone && chowkAnchors?.chowk
        && Math.hypot(spot.x - chowkAnchors.chowk[0], spot.z - chowkAnchors.chowk[1]) <= 6) {
        madannChowks++;
        const lay = madannChowkLayout(chowkZone, spot.seed);
        mcGeos.push(xform(chowkIslandGeometry(lay.island.r), lay.island.x, lay.island.z, 0));
        for (const wseg of lay.fieldWall) mcGeos.push(xform(fieldWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
        for (const g of lay.goalposts) mcGeos.push(xform(goalpostGeometry(), g.x, g.z, g.yaw));
      }
    }
  }

  // MAH-009 corridor structures (highwayFrontage.ts): built
  // once from the derived zone, not per POI — the formal bus
  // shelter east of the easternmost junction, the speed sign
  // at the Hospital Link junction, the dirt apron opposite
  // the Bus Park (ground only — MAH-003's spillover buses
  // already park there and are never duplicated), and the
  // auto-rickshaw stand tempus. Empty without a zone.
  if (highwayZone) {
    const lay = highwayLayout(highwayZone, stationCentre, 0x9009);
    if (lay.busShelter) hwGeos.push(xform(highwayShelterGeometry(), lay.busShelter.x, lay.busShelter.z, lay.busShelter.yaw));
    if (lay.speedSign) hwGeos.push(xform(speedSignGeometry(), lay.speedSign.x, lay.speedSign.z, lay.speedSign.yaw));
    if (lay.apron) hwGeos.push(xform(dirtAccessGeometry(lay.apron.w, lay.apron.d), lay.apron.x, lay.apron.z, lay.apron.yaw));
    for (const t of lay.tempus) {
      place(hwTempus, t.x, t.z, t.yaw);
      hwTempuColors.push(new THREE.Color(t.color));
    }
    // AREA-007 NH01 corridor verge micro-detail
    // (nh01Corridor.ts, Round 71): plain route markers +
    // B/W kerb blocks at junction approaches, verge
    // stones, shoulder shrubs/grass and corner trees —
    // merged into this same mesh, no new draw call.
    // Skip-guarded out of the MAH-015 canal-bridge disc;
    // MAH-009 structures above are never duplicated.
    const a07 = nh01CorridorLayout(highwayZone,
      madanZone ? { x: madanZone.centre[0], z: madanZone.centre[1], r: madanZone.radius } : null);
    for (const m of a07.markers) hwGeos.push(xform(madanRouteMarkerGeometry(), m.x, m.z, m.yaw));
    for (const k of a07.kerbs) hwGeos.push(xform(madanKerbBlockGeometry(), k.x, k.z, k.yaw));
    for (const st of a07.stones) hwGeos.push(xform(madanBankStoneGeometry().scale(st.s, st.s, st.s), st.x, st.z, st.yaw));
    for (const sh of a07.shrubs) hwGeos.push(xform(madanShrubGeometry(sh.s, sh.tone), sh.x, sh.z, sh.tone * Math.PI * 2));
    for (const g of a07.grass) hwGeos.push(xform(madanGrassGeometry(g.s, g.tone), g.x, g.z, g.tone * Math.PI * 2));
    for (const t of a07.trees) hwGeos.push(xform(madanTreeGeometry(t.s, t.tone), t.x, t.z, t.tone * Math.PI * 2));
  }

  // MAH-010 corridor structures (airportRoad.ts): built
  // once from the derived zone, not per POI — the
  // Governments Parking cobbled forecourt at the Street-1
  // junction and the centre marker at the Hospital Link
  // crossroads. Name-gated: absent where the data carries
  // no such junction names. Empty without a zone.
  if (airportZone) {
    const lay = airportRoadLayout(airportZone);
    if (lay.forecourt) arGeos.push(xform(forecourtGeometry(lay.forecourt.w, lay.forecourt.d), lay.forecourt.x, lay.forecourt.z, lay.forecourt.yaw));
    if (lay.centreMarker) arGeos.push(xform(centreMarkerGeometry(), lay.centreMarker.x, lay.centreMarker.z, lay.centreMarker.yaw));
  }

  // MAH-011 corridor structures (hospitalRoad.ts): built
  // once from the derived zone, not per POI — the Hospital
  // Chowk splitter island + Hospital Link bus shelter
  // (name-gated), culvert parapets on bridge-flagged
  // segments, the veterinary compound exterior, and the
  // pharmacy shopfront treatment at named medical POIs.
  // The Mahakali torana (AREA-004) and the Eye Hospital
  // compound (MAH-008) are never duplicated. Empty without
  // a zone.
  if (hospitalRoadZone) {
    const lay = hospitalRoadLayout(hospitalRoadZone);
    if (lay.splitterIsland) hrGeos.push(xform(splitterIslandGeometry(lay.splitterIsland.r), lay.splitterIsland.x, lay.splitterIsland.z, lay.splitterIsland.yaw));
    if (lay.busShelter) hrGeos.push(xform(hospitalShelterGeometry(), lay.busShelter.x, lay.busShelter.z, lay.busShelter.yaw));
    for (const p of lay.culvertParapets) hrGeos.push(xform(culvertParapetGeometry(p.len), p.x, p.z, p.yaw));
    if (lay.veterinary) {
      for (const wseg of lay.veterinary.walls) hrGeos.push(xform(vetWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
      hrGeos.push(xform(vetShedGeometry(lay.veterinary.shed.len, lay.veterinary.shed.dep), lay.veterinary.shed.x, lay.veterinary.shed.z, lay.veterinary.shed.yaw));
    }
    for (const f of lay.pharmacyFrontages) hrGeos.push(xform(pharmacyFrontageGeometry(), f.x, f.z, f.yaw));
  }

  // MAH-012 corridor structures (universityRoad.ts): built
  // once from the derived zone, not per POI — the Pusplal
  // Chowk apron (where the two data corridors meet), the
  // maidan football markings (only on a qualifying
  // grass/field area), the Sunrise compound exterior
  // (photo-verified grey wall + maroon gate), stream
  // parapets on bridge-flagged segments, and school
  // frontage treatment at named school/college anchors.
  // The triangular park interior (MAH-006) and the
  // AREA-006 cricket pitch are never duplicated. Empty
  // without a zone.
  if (universityZone) {
    const lay = universityRoadLayout(universityZone);
    if (lay.pusplalApron) urGeos.push(xform(pusplalApronGeometry(lay.pusplalApron.w, lay.pusplalApron.d), lay.pusplalApron.x, lay.pusplalApron.z, lay.pusplalApron.yaw));
    if (lay.footballPitch) urGeos.push(xform(footballPitchGeometry(lay.footballPitch.w, lay.footballPitch.d), lay.footballPitch.x, lay.footballPitch.z, lay.footballPitch.yaw));
    if (lay.sunrise) {
      for (const wseg of lay.sunrise.walls) urGeos.push(xform(sunriseWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
      urGeos.push(xform(sunriseGateGeometry(), lay.sunrise.gate.x, lay.sunrise.gate.z, lay.sunrise.gate.yaw));
    }
    for (const p of lay.streamParapets) urGeos.push(xform(culvertParapetGeometry(p.len), p.x, p.z, p.yaw));
    for (const f of lay.schoolFrontages) urGeos.push(xform(schoolFrontageGeometry(), f.x, f.z, f.yaw));
  }

  // MAH-013 residential-block structures
  // (residentialBlocks.ts): built once from the derived
  // zone, not per POI — compound walls + metal gates at
  // detached plots (complementing groundDetails' generic
  // walls, never doubling them), rooftop water tanks on
  // flat-roof plots, corner-shop frontages on main-road
  // edges only, one unfinished concrete frame at its
  // data-derived spot, and vacant-plot dirt patches on
  // data grass/field areas. Empty without a zone.
  if (residentialZone) {
    const lay = residentialBlockLayout(residentialZone);
    for (const wseg of lay.plotWalls) rbGeos.push(xform(plotWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
    for (const g of lay.plotGates) rbGeos.push(xform(plotGateGeometry(), g.x, g.z, g.yaw));
    for (const t of lay.waterTanks) rbGeos.push(xform(waterTankGeometry().translate(0, t.y, 0), t.x, t.z, 0));
    for (const s of lay.cornerShops) rbGeos.push(xform(cornerShopGeometry(), s.x, s.z, s.yaw));
    if (lay.unfinishedFrame) rbGeos.push(xform(unfinishedFrameGeometry(lay.unfinishedFrame.w, lay.unfinishedFrame.d), lay.unfinishedFrame.x, lay.unfinishedFrame.z, lay.unfinishedFrame.yaw));
    for (const v of lay.vacantPlots) rbGeos.push(xform(vacantPlotGeometry(v.w, v.d), v.x, v.z, v.yaw));
    // AREA-009 Stage 3 close-up courtyard
    // (residentialSouthTest.ts): ONE south-block plot
    // only — courtyard small stones, clay pots, a
    // bucket at the hand-pump side, gate hinges, and
    // one individual mango tree. Merged into this same
    // mesh: no new draw call. MAH-013's walls/gates/
    // tanks are never rebuilt; the resident and parked
    // bike are the existing MAH-013 systems.
    const testAnchor = residentialSouthTestAnchor(residentialZone);
    if (testAnchor) {
      for (const s of testAnchor.stones) {
        rbGeos.push(xform(madanBankStoneGeometry().scale(s.s * 2, s.s, s.s * 2), s.x, s.z, s.yaw));
      }
      for (const p of testAnchor.pots) rbGeos.push(xform(courtyardPotGeometry(), p.x, p.z, p.yaw));
      rbGeos.push(xform(courtyardBucketGeometry(), testAnchor.bucket[0], testAnchor.bucket[1], 0));
      for (const h of testAnchor.hinges) {
        rbGeos.push(xform(gateHingeGeometry().translate(0, h.y, 0), h.x, h.z, testAnchor.gate.yaw));
      }
      // Stage 6 (A3 + terrain): seeded individual mango
      // (crown/lean/tone/fruit variation), wall shrubs,
      // grass tufts, leaf litter under the canopy and
      // bare-soil courtyard patches — same merged mesh.
      rbGeos.push(xform(
        mangoTreeGeometry(testAnchor.mango.s, testAnchor.mangoVar, testAnchor.plot.seed),
        testAnchor.mango.x, testAnchor.mango.z, testAnchor.mangoVar.yaw,
      ));
      for (const s of testAnchor.shrubs) rbGeos.push(xform(madanShrubGeometry(s.s, s.tone), s.x, s.z, s.yaw));
      for (const gtuft of testAnchor.grass) rbGeos.push(xform(madanGrassGeometry(gtuft.s, gtuft.tone), gtuft.x, gtuft.z, gtuft.yaw));
      for (const l of testAnchor.litter) rbGeos.push(xform(leafLitterGeometry(l.s, l.tone), l.x, l.z, l.yaw));
      for (const sp of testAnchor.soil) rbGeos.push(xform(soilPatchGeometry(sp.s, sp.tone), sp.x, sp.z, sp.yaw));
    }
  }

  // MAH-014 western-frontage structures
  // (westernFrontage.ts): built once from the derived
  // zone, not per POI — generic shopfront treatment at
  // Airport Rd north-side shop anchors (shutters/detail
  // UNVERIFIED, no lettering), institution frontages,
  // the Simsar Villa hotel forecourt at the bend, the
  // cricket oval on a qualifying data area (no stands
  // invented), warehouse loading aprons at data
  // industrial buildings, compound walls + metal gates
  // at detached Gobralya wedge plots (complementing
  // groundDetails' generic walls, never doubling them;
  // MAH-013's plots excluded by the zone), the Ncell
  // GSM tower at a data tower anchor only, and paddy
  // patches on data field/grass areas west of the
  // diagonal. Empty without a zone.
  if (westernZone) {
    const lay = westernFrontageLayout(westernZone);
    for (const s of lay.shopFrontages) wfGeos.push(xform(wfShopfrontGeometry(), s.x, s.z, s.yaw));
    for (const s of lay.institutionFrontages) wfGeos.push(xform(wfInstitutionGeometry(), s.x, s.z, s.yaw));
    if (lay.simsarVilla) wfGeos.push(xform(wfSimsarForecourtGeometry(), lay.simsarVilla.x, lay.simsarVilla.z, lay.simsarVilla.yaw));
    if (lay.cricketGround) wfGeos.push(xform(wfCricketGroundGeometry(lay.cricketGround.w, lay.cricketGround.d), lay.cricketGround.x, lay.cricketGround.z, lay.cricketGround.yaw));
    for (const a of lay.warehouseAprons) wfGeos.push(xform(wfWarehouseApronGeometry(a.w, a.d), a.x, a.z, a.yaw));
    for (const wseg of lay.plotWalls) wfGeos.push(xform(plotWallGeometry(wseg.len), wseg.x, wseg.z, wseg.yaw));
    for (const g of lay.plotGates) wfGeos.push(xform(plotGateGeometry(), g.x, g.z, g.yaw));
    if (lay.tower) wfGeos.push(xform(wfTowerGeometry(), lay.tower.x, lay.tower.z, 0));
    for (const p of lay.paddyPatches) wfGeos.push(xform(wfPaddyGeometry(p.w, p.d), p.x, p.z, p.yaw));
  }

  // MAH-015 canal-bridge structures (madanChowk.ts):
  // built once from the derived zone, not per POI — the
  // white post-and-rail parapets, abutment wing walls,
  // B/W approach kerb blocks, plain green direction sign
  // (no lettering), multi-head floodlight, NW dirt apron
  // with timber piles, and canal-bank stones. Signboards
  // + planting extension (2026-12-08): refined direction
  // sign, two plain NH01 route markers, canal-bank and
  // verge shrubs/grass, parametric corner trees — all in
  // the same merged mesh (no new draw call). The MAH-009
  // corridor treatment and MAH-003 spillover are never
  // duplicated. Empty without a zone.
  if (madanZone) {
    const lay = madanChowkLayout(madanZone);
    for (const p of lay.parapets) mdGeos.push(xform(madanParapetGeometry(p.len), p.x, p.z, p.yaw));
    for (const w of lay.wingWalls) mdGeos.push(xform(madanWingWallGeometry(w.len), w.x, w.z, w.yaw));
    for (const k of lay.kerbBlocks) mdGeos.push(xform(madanKerbBlockGeometry(), k.x, k.z, k.yaw));
    mdGeos.push(xform(madanDirectionSignGeometry(), lay.directionSign.x, lay.directionSign.z, lay.directionSign.yaw));
    for (const m of lay.routeMarkers) mdGeos.push(xform(madanRouteMarkerGeometry(), m.x, m.z, m.yaw));
    mdGeos.push(xform(madanFloodlightGeometry(), lay.floodlight.x, lay.floodlight.z, 0));
    mdGeos.push(xform(madanApronGeometry(lay.apron.w, lay.apron.d), lay.apron.x, lay.apron.z, lay.apron.yaw));
    for (const t of lay.timberPiles) mdGeos.push(xform(madanTimberPileGeometry(), t.x, t.z, t.yaw));
    for (const s of lay.bankStones) mdGeos.push(xform(madanBankStoneGeometry().scale(s.s, s.s, s.s), s.x, s.z, 0));
    for (const p of [...lay.bankPlanting, ...lay.vergePlanting]) {
      mdGeos.push(xform(
        p.kind === 'shrub' ? madanShrubGeometry(p.s, p.tone) : madanGrassGeometry(p.s, p.tone),
        p.x, p.z, p.tone * Math.PI * 2));
    }
    for (const t of lay.cornerTrees) mdGeos.push(xform(madanTreeGeometry(t.s, t.tone), t.x, t.z, t.yaw));
  }

  // MAH-016 riverfront structures (mahakaliRiverfront.ts):
  // built once from the derived zone, not per POI —
  // suspension pylons/cables/anchor blocks or pier rows
  // along the data bridge line, parapet rails both deck
  // edges, stone groynes + dyke-crest stones along the
  // data river line, sand-bar stones on data sand areas,
  // plain direction sign + riverside route markers (no
  // lettering), bank shrubs/grass and corner trees — all
  // in the same merged mesh (one draw call). Completeness
  // R1 decks/abutments/sand bars and landscape water/banks
  // are deepened, never duplicated. Empty without a zone.
  if (riverfrontZone) {
    const lay = mahakaliRiverfrontLayout(riverfrontZone);
    const deckHalf = Math.max(riverfrontZone.bridgeWidth, 1.6) / 2;
    for (const p of lay.piers) rfGeos.push(xform(riverPierGeometry(p.w), p.x, p.z, p.yaw));
    for (const p of lay.pylons) rfGeos.push(xform(riverPylonGeometry(p.h, deckHalf), p.x, p.z, p.yaw));
    for (const c of lay.cables) rfGeos.push(xform(riverCableGeometry(c.len, c.y, c.pitch, deckHalf), c.x, c.z, c.yaw));
    for (const hg of lay.hangers) rfGeos.push(xform(riverHangerGeometry(hg.len, hg.y, deckHalf), hg.x, hg.z, hg.yaw));
    for (const st of lay.stays) rfGeos.push(xform(riverCableGeometry(st.len, st.y, st.pitch, deckHalf), st.x, st.z, st.yaw));
    for (const a of lay.anchorBlocks) rfGeos.push(xform(riverAnchorGeometry(), a.x, a.z, a.yaw));
    for (const p of lay.parapets) rfGeos.push(xform(riverParapetGeometry(p.len), p.x, p.z, p.yaw));
    for (const g of lay.groynes) rfGeos.push(xform(riverGroyneGeometry(g.len), g.x, g.z, g.yaw));
    for (const s of [...lay.bankStones, ...lay.sandStones]) {
      rfGeos.push(xform(madanBankStoneGeometry().scale(s.s, s.s, s.s), s.x, s.z, 0));
    }
    if (lay.directionSign) {
      rfGeos.push(xform(madanDirectionSignGeometry(), lay.directionSign.x, lay.directionSign.z, lay.directionSign.yaw));
    }
    for (const m of lay.routeMarkers) rfGeos.push(xform(madanRouteMarkerGeometry(), m.x, m.z, m.yaw));
    for (const p of lay.planting) {
      rfGeos.push(xform(
        p.kind === 'shrub' ? madanShrubGeometry(p.s, p.tone) : madanGrassGeometry(p.s, p.tone),
        p.x, p.z, p.tone * Math.PI * 2));
    }
    for (const t of lay.cornerTrees) rfGeos.push(xform(madanTreeGeometry(t.s, t.tone), t.x, t.z, t.yaw));
  }

  // AREA-010 fields / rural south + fish ponds
  // (fieldsPonds.ts, Round 72): raised bund crests on
  // data farmland edges, pond-bank crests + reeds on
  // pond-scale water areas, channel/track edge stones
  // and grass where data lines adjoin them, bund shrubs
  // and corner trees — merged into the existing
  // detail-residential-blocks mesh (rbGeos), no new draw
  // call. Landscape flat bunds/water and MAH-013/014
  // treatments are never duplicated; no signboards or
  // hand pumps (none evidenced at this scale).
  if (fieldsPonds) {
    for (const b of fieldsPonds.bunds) rbGeos.push(xform(bundCrestGeometry(b.len), b.x, b.z, b.yaw));
    for (const b of fieldsPonds.pondBanks) rbGeos.push(xform(pondBankGeometry(b.len), b.x, b.z, b.yaw));
    for (const rd of fieldsPonds.reeds) rbGeos.push(xform(reedGeometry(rd.s, rd.tone), rd.x, rd.z, rd.tone * Math.PI * 2));
    for (const st of fieldsPonds.stones) rbGeos.push(xform(madanBankStoneGeometry().scale(st.s, st.s, st.s), st.x, st.z, st.yaw));
    for (const sh of fieldsPonds.shrubs) rbGeos.push(xform(madanShrubGeometry(sh.s, sh.tone), sh.x, sh.z, sh.tone * Math.PI * 2));
    for (const g of fieldsPonds.grass) rbGeos.push(xform(madanGrassGeometry(g.s, g.tone), g.x, g.z, g.tone * Math.PI * 2));
    for (const t of fieldsPonds.trees) rbGeos.push(xform(madanTreeGeometry(t.s, t.tone), t.x, t.z, t.tone * Math.PI * 2));
  }


  // AREA-011 airstrip west (airstrip.ts, Round 73): plain
  // edge markers + threshold bars, parametric perimeter
  // fence/gate/poles/plain signboard and fence-line
  // stones/shrubs/grass/trees on a data runway centreline
  // only — merged into detail-residential-blocks (rbGeos),
  // no new draw call. Empty in snapshot/demo (runway is
  // west of the bbox); no buildings/aircraft/hand pumps.
  if (airstrip) {
    for (const m of airstrip.edgeMarkers) rbGeos.push(xform(airstripMarkerGeometry(), m.x, m.z, m.yaw));
    for (const b of airstrip.thresholdBars) rbGeos.push(xform(airstripThresholdGeometry(b.len), b.x, b.z, b.yaw));
    for (const f of airstrip.fence) rbGeos.push(xform(airstripFenceGeometry(f.len), f.x, f.z, f.yaw));
    if (airstrip.gate) rbGeos.push(xform(airstripGateGeometry(), airstrip.gate.x, airstrip.gate.z, airstrip.gate.yaw));
    for (const p of airstrip.poles) rbGeos.push(xform(airstripPoleGeometry(), p.x, p.z, p.yaw));
    if (airstrip.signboard) rbGeos.push(xform(airstripSignGeometry(), airstrip.signboard.x, airstrip.signboard.z, airstrip.signboard.yaw));
    for (const st of airstrip.stones) rbGeos.push(xform(madanBankStoneGeometry().scale(st.s, st.s, st.s), st.x, st.z, st.yaw));
    for (const sh of airstrip.shrubs) rbGeos.push(xform(madanShrubGeometry(sh.s, sh.tone), sh.x, sh.z, sh.tone * Math.PI * 2));
    for (const g of airstrip.grass) rbGeos.push(xform(madanGrassGeometry(g.s, g.tone), g.x, g.z, g.tone * Math.PI * 2));
    for (const t of airstrip.trees) rbGeos.push(xform(madanTreeGeometry(t.s, t.tone), t.x, t.z, t.tone * Math.PI * 2));
  }

  // AREA-012 remaining outskirts (outskirts.ts, Round
  // 74): plain verge kerbs/markers/signboards, wall stubs
  // + plain gates only at data barrier endpoints, and
  // verge stones/shrubs/grass/trees on unnamed low-density
  // roads adjoining data open land — merged into
  // detail-residential-blocks (rbGeos), no new draw call.
  // Named corridors, AREA-010 south fields, AREA-007 NH01
  // and AREA-011 runway are never duplicated; no village
  // names, buildings or hand pumps invented.
  if (outskirts) {
    for (const k of outskirts.kerbs) rbGeos.push(xform(outskirtsKerbGeometry(), k.x, k.z, k.yaw));
    for (const m of outskirts.markers) rbGeos.push(xform(outskirtsMarkerGeometry(), m.x, m.z, m.yaw));
    for (const s of outskirts.signboards) rbGeos.push(xform(outskirtsSignGeometry(), s.x, s.z, s.yaw));
    for (const w of outskirts.walls) rbGeos.push(xform(outskirtsWallGeometry(w.len), w.x, w.z, w.yaw));
    for (const g of outskirts.gates) rbGeos.push(xform(outskirtsGateGeometry(), g.x, g.z, g.yaw));
    for (const st of outskirts.stones) rbGeos.push(xform(madanBankStoneGeometry().scale(st.s, st.s, st.s), st.x, st.z, st.yaw));
    for (const sh of outskirts.shrubs) rbGeos.push(xform(madanShrubGeometry(sh.s, sh.tone), sh.x, sh.z, sh.tone * Math.PI * 2));
    for (const g of outskirts.grass) rbGeos.push(xform(madanGrassGeometry(g.s, g.tone), g.x, g.z, g.tone * Math.PI * 2));
    for (const tr of outskirts.trees) rbGeos.push(xform(madanTreeGeometry(tr.s, tr.tone), tr.x, tr.z, tr.tone * Math.PI * 2));
  }

  // AREA-006 campus/maidan edge (campusMaidan.ts, Round
  // 75): plain kerbs/benches/signboards, goalposts only on
  // a data pitch, wall/gate only at data barrier endpoints,
  // edge stones/shrubs/grass/trees at the Science Campus
  // anchor — merged into detail-residential-blocks
  // (rbGeos), no new draw call. FWU/Multiple Campus and
  // MAH-012 markings/frontages are never duplicated; no
  // poles or hand pumps invented.
  if (campusMaidan) {
    for (const k of campusMaidan.kerbs) rbGeos.push(xform(outskirtsKerbGeometry(), k.x, k.z, k.yaw));
    for (const b of campusMaidan.benches) rbGeos.push(xform(campusBenchGeometry(), b.x, b.z, b.yaw));
    for (const s of campusMaidan.signboards) rbGeos.push(xform(outskirtsSignGeometry(), s.x, s.z, s.yaw));
    for (const g of campusMaidan.goals) rbGeos.push(xform(campusGoalGeometry(), g.x, g.z, g.yaw));
    for (const w of campusMaidan.walls) rbGeos.push(xform(outskirtsWallGeometry(w.len), w.x, w.z, w.yaw));
    for (const g of campusMaidan.gates) rbGeos.push(xform(outskirtsGateGeometry(), g.x, g.z, g.yaw));
    for (const st of campusMaidan.stones) rbGeos.push(xform(madanBankStoneGeometry().scale(st.s, st.s, st.s), st.x, st.z, st.yaw));
    for (const sh of campusMaidan.shrubs) rbGeos.push(xform(madanShrubGeometry(sh.s, sh.tone), sh.x, sh.z, sh.tone * Math.PI * 2));
    for (const g of campusMaidan.grass) rbGeos.push(xform(madanGrassGeometry(g.s, g.tone), g.x, g.z, g.tone * Math.PI * 2));
    for (const tr of campusMaidan.trees) rbGeos.push(xform(madanTreeGeometry(tr.s, tr.tone), tr.x, tr.z, tr.tone * Math.PI * 2));
  }

  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: THREE.Color[]) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => inst.setMatrixAt(i, mm));
    colors?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  };
  add('detail-fuel-stations', fuelGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), fuel);
  add('detail-ev-chargers', evChargerGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), ev);
  add('detail-school-yards', schoolYardGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), schools);
  add('detail-bus-shelters', busShelterGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), shelters);
  add('detail-bus-kiosks', kioskGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), kiosks);
  add('detail-parked-buses', vehicleGeometry('bus'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'bus', false), buses, busColors);
  add('detail-market-sheds', marketShedGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), sheds);
  add('detail-hospital-gates', toranaGateGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), gates);
  add('detail-hospital-gardens', circularGardenGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), gardens);
  add('detail-temple-sanctum', templeSanctumGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), sanctums);
  add('detail-temple-courtyards', checkeredCourtyardGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), courtyards);
  add('detail-shrine', genericShrineGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), shrines);
  add('detail-campus-pitches', cricketPitchGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), pitches);
  add('detail-campus-pavilions', pavilionGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), pavilions);
  // MAH-003 anchor-station meshes (empty lists add nothing).
  add('detail-bus-shelters-station', stationShelterGeometry(stShelterLightLen || 64, '#aeb6ba'), new THREE.MeshLambertMaterial({ vertexColors: true }), stSheltersLight);
  add('detail-bus-shelters-dark', stationShelterGeometry(stShelterDarkLen || 56, '#6e6257'), new THREE.MeshLambertMaterial({ vertexColors: true }), stSheltersDark);
  add('detail-bus-ticket', ticketBuildingGeometry(stTicketLen || 60), new THREE.MeshLambertMaterial({ vertexColors: true }), stTicket);
  add('detail-bus-waiting-benches', waitingBenchesGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), stWaiting);
  add('detail-bus-waiting-roof', waitingRoofGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55 }), stWaiting);
  add('detail-bus-apron', apronSlabGeometry(stApronW || 60, stApronD || 30), new THREE.MeshLambertMaterial({ vertexColors: true }), stApron);
  add('detail-station-motorcycles', vehicleGeometry('moto'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'moto', false), stMotos, stMotoColors);
  if (stWallGeos.length) {
    const wallMesh = new THREE.Mesh(mergeGeometries(stWallGeos)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    wallMesh.name = 'detail-bus-wall';
    group.add(wallMesh);
  }
  // MAH-004 municipal meshes (empty lists add nothing). The compound
  // and City Hall merge into one mesh each; the barrel vault needs a
  // double-sided material (open shell + gable caps).
  const addMerged = (name: string, geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (!geos.length) return;
    // AAA Stage 6 (A1/A3/A4): close-up surface variation,
    // merged-planting sway and wet sheen on every merged
    // detail mesh (shader only, no new draw call).
    patchCloseUpSurface(mat);
    const mesh = new THREE.Mesh(mergeGeometries(geos)!, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
  };
  addMerged('detail-municipal-compound', muCompoundGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-municipal-blocks', muBlockGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-city-hall', muCityHallGeos, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  add('detail-municipal-cars', vehicleGeometry('car'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'car', false), muCars, muCarColors);
  add('detail-municipal-motorcycles', vehicleGeometry('moto'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'moto', false), muMotos, muMotoColors);
  add('detail-multipurpose-hall', multipurposeGeometry(muMultiLen || 22, muMultiDep || 12), new THREE.MeshLambertMaterial({ vertexColors: true }), muMulti);
  // MAH-005 District Admin meshes (empty lists add nothing). The
  // atrium roof is translucent like the bus waiting roof.
  addMerged('detail-district-admin-compound', daCompoundGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-district-admin-blocks', daBlockGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-district-admin-atrium', daAtriumGeos, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55 }));
  addMerged('detail-cdo-quarter', daCdoGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-traffic-office', daTrafficGeos, new THREE.MeshLambertMaterial({ vertexColors: true }));
  add('detail-district-admin-cars', vehicleGeometry('car'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'car', false), daCars, daCarColors);
  add('detail-district-admin-motorcycles', vehicleGeometry('moto'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'moto', false), daMotos, daMotoColors);
  // MAH-006 park meshes (empty lists add nothing). The golden
  // bust gets polished metal like park.ts's memorial bust.
  // mergeGeometries refuses to mix indexed and non-indexed
  // geometries (the icosahedron shrubs are non-indexed), so the
  // lists are normalised to non-indexed first.
  const nonIndexed = (gs: THREE.BufferGeometry[]) => gs.map((g) => (g.index ? g.toNonIndexed() : g));
  addMerged('detail-statue-park', nonIndexed(mpStatueGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  addMerged('detail-statue-bust', nonIndexed(mpBustGeos), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.4 }));
  addMerged('detail-triangular-park', nonIndexed(mpTriGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-007 Madann Chowk mesh (empty list adds nothing).
  addMerged('detail-madann-chowk', nonIndexed(mcGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-008 Eye Hospital meshes (empty lists add nothing).
  addMerged('detail-eye-hospital', nonIndexed(ehGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  add('detail-eye-hospital-motorcycles', vehicleGeometry('moto'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'moto', false), ehMotos, ehMotoColors);
  // MAH-009 Mahendra Highway meshes (empty lists add nothing).
  addMerged('detail-mahendra-highway', nonIndexed(hwGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  add('detail-highway-tempus', vehicleGeometry('tempu'), applyVehicleDetail(applyTint(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.14, envMapIntensity: 1.15 })), 'tempu', false), hwTempus, hwTempuColors);
  // MAH-010 Airport Road mesh (empty list adds nothing).
  addMerged('detail-airport-road', nonIndexed(arGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-011 Hospital Road + Eye Marg mesh (empty list adds nothing).
  addMerged('detail-hospital-road', nonIndexed(hrGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-012 University Road + Science Campus Road mesh (empty list adds nothing).
  addMerged('detail-university-road', nonIndexed(urGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-013 Central Residential Blocks mesh (empty list adds nothing).
  addMerged('detail-residential-blocks', nonIndexed(rbGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-014 Western Frontage mesh (empty list adds nothing).
  addMerged('detail-western-frontage', nonIndexed(wfGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-015 Madan Chowk + canal bridge mesh (empty list adds nothing).
  addMerged('detail-madan-chowk', nonIndexed(mdGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  // MAH-016 Mahakali riverfront mesh (empty list adds nothing).
  addMerged('detail-mahakali-riverfront', nonIndexed(rfGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  add('detail-fuel-stations-dark', fuelGeometryDark(), new THREE.MeshLambertMaterial({ vertexColors: true }), fuelDark);
  add('detail-fuel-stations-rusty', fuelGeometryRusty(), new THREE.MeshLambertMaterial({ vertexColors: true }), fuelRusty);
  return group;
}
