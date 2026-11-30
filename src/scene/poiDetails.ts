import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import type { XZ } from './geometry';
import { applyTint, vehicleGeometry } from './traffic';

const MAX_FUEL = 40;
const MAX_EV = 80;
const MAX_SCHOOLS = 80;
const MAX_BUS_STATIONS = 8;
const MAX_BUSES = 120;
const MAX_KIOSKS = 24;
const MAX_MARKET_SHEDS = 40;
const MAX_HOSPITALS = 4;
const MAX_TEMPLES = 1;
const MAX_CAMPUSES = 1;

/** Bus colours: red/white decorated coaches dominate the real bus park, plus traffic greens/blues. */
const BUS_COLORS = ['#c0392b', '#f2f2f2', '#27ae60', '#2e86de', '#e67e22', '#16a085'] as const;

/** A real POI (fuel / school / bus station / charger / marketplace) projected to scene space. */
export interface PoiSpot {
  x: number;
  z: number;
  yaw: number;
  seed: number;
  kind: string;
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
export function buildPoiDetails(spots: PoiSpot[], templeCentre: XZ | null = null, campusCentre: XZ | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'poiDetails';
  const fuel: THREE.Matrix4[] = [];
  const ev: THREE.Matrix4[] = [];
  const schools: THREE.Matrix4[] = [];
  const shelters: THREE.Matrix4[] = [];
  const kiosks: THREE.Matrix4[] = [];
  const buses: THREE.Matrix4[] = [];
  const busColors: THREE.Color[] = [];
  const sheds: THREE.Matrix4[] = [];
  const gates: THREE.Matrix4[] = [];
  const gardens: THREE.Matrix4[] = [];
  const sanctums: THREE.Matrix4[] = [];
  const courtyards: THREE.Matrix4[] = [];
  const pitches: THREE.Matrix4[] = [];
  const pavilions: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));

  let busStations = 0;
  let hospitals = 0;
  let temples = 0;
  let campuses = 0;
  for (const spot of spots) {
    const r = rng(spot.seed ^ 0x51f7);
    const fx = Math.cos(spot.yaw), fz = -Math.sin(spot.yaw); // local +x in world space
    const rx = Math.sin(spot.yaw), rz = Math.cos(spot.yaw); // local +z in world space
    if (spot.kind === 'fuel') {
      if (fuel.length >= MAX_FUEL) continue;
      place(fuel, spot.x, spot.z, spot.yaw);
    } else if (spot.kind === 'charging_station') {
      for (const off of [-1.4, 1.4]) {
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
      // Torana gate on the campus entrance line, circular garden in the
      // courtyard behind it — the real layout (catalogue: blocks around a
      // dirt courtyard + circular garden, ornate torana gate).
      place(gates, spot.x, spot.z, spot.yaw);
      place(gardens, spot.x + rx * 11, spot.z + rz * 11, spot.yaw);
    } else if (spot.kind === 'place_of_worship') {
      // Only the band's anchor temple gets the Siddhanath sanctum —
      // the spot that computed the temple centre (within 6 m of it),
      // never every mapped place of worship.
      if (!templeCentre || temples >= MAX_TEMPLES) continue;
      if (Math.hypot(spot.x - templeCentre[0], spot.z - templeCentre[1]) > 6) continue;
      temples++;
      // Sanctum at the anchor, checkered courtyard in front of the
      // mandapa (local +z) — the real layout (catalogue: 3-arch
      // mandapa, checkered courtyard).
      place(sanctums, spot.x, spot.z, spot.yaw);
      place(courtyards, spot.x + rx * 9, spot.z + rz * 9, spot.yaw);
    }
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
  add('detail-parked-buses', vehicleGeometry('bus'), applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), buses, busColors);
  add('detail-market-sheds', marketShedGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), sheds);
  add('detail-hospital-gates', toranaGateGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), gates);
  add('detail-hospital-gardens', circularGardenGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), gardens);
  add('detail-temple-sanctum', templeSanctumGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), sanctums);
  add('detail-temple-courtyards', checkeredCourtyardGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), courtyards);
  add('detail-campus-pitches', cricketPitchGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), pitches);
  add('detail-campus-pavilions', pavilionGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), pavilions);
  return group;
}
