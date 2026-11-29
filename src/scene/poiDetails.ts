import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import { applyTint, vehicleGeometry } from './traffic';

const MAX_FUEL = 40;
const MAX_EV = 80;
const MAX_SCHOOLS = 80;
const MAX_BUS_STATIONS = 8;
const MAX_BUSES = 80;
const MAX_MARKET_SHEDS = 40;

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

/** Long bus-park shelter: corrugated roof on posts with a bench (bus park has two — catalogue). */
function busShelterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tintGeo(new THREE.BoxGeometry(15, 0.1, 3.4).translate(0, 3, 0), '#7d8a96'),
    tintGeo(new THREE.BoxGeometry(14, 0.07, 0.5).translate(0, 0.5, -1.2), '#6d5a44'),
  ];
  for (const sx of [-7, -2.4, 2.4, 7]) {
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 3, 0.14).translate(sx, 1.5, -1.4), '#5a5e63'));
    parts.push(tintGeo(new THREE.BoxGeometry(0.14, 3, 0.14).translate(sx, 1.5, 1.4), '#5a5e63'));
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
 * goal posts, bus-park shelters with rows of parked buses, and market tin sheds.
 * Everything is instanced ('detail-' names), deterministic per POI seed, and capped.
 */
export function buildPoiDetails(spots: PoiSpot[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'poiDetails';
  const fuel: THREE.Matrix4[] = [];
  const ev: THREE.Matrix4[] = [];
  const schools: THREE.Matrix4[] = [];
  const shelters: THREE.Matrix4[] = [];
  const buses: THREE.Matrix4[] = [];
  const busColors: THREE.Color[] = [];
  const sheds: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));

  let busStations = 0;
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
      if (schools.length >= MAX_SCHOOLS) continue;
      place(schools, spot.x, spot.z, spot.yaw);
    } else if (spot.kind === 'bus_station' || spot.kind === 'station') {
      if (busStations >= MAX_BUS_STATIONS) continue;
      busStations++;
      // Two long shelters behind two rows of parked buses (real bus park layout).
      for (const off of [-8, 8]) place(shelters, spot.x + fx * off - rx * 9, spot.z + fz * off - rz * 9, spot.yaw);
      for (const rowZ of [0, 6.5]) {
        for (let i = 0; i < 5 && buses.length < MAX_BUSES; i++) {
          const along = -13.6 + i * 3.4 + (r() - 0.5) * 0.4;
          place(buses, spot.x + fx * along + rx * rowZ, spot.z + fz * along + rz * rowZ, spot.yaw + Math.PI / 2);
          busColors.push(new THREE.Color(pick(r, BUS_COLORS)));
        }
      }
    } else if (spot.kind === 'marketplace') {
      const n = r() < 0.5 ? 2 : 1;
      for (let i = 0; i < n && sheds.length < MAX_MARKET_SHEDS; i++) {
        const off = (i - (n - 1) / 2) * 13;
        place(sheds, spot.x + fx * off, spot.z + fz * off, spot.yaw + (r() - 0.5) * 0.15);
      }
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
  add('detail-parked-buses', vehicleGeometry('bus'), applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), buses, busColors);
  add('detail-market-sheds', marketShedGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), sheds);
  return group;
}
