import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashString, pick, rng } from '../data/rand';
import type { RoadClass } from '../data/types';
import { sampleAlong } from './geometry';
import type { RoadPath } from './roads';
import { applyTint, vehicleGeometry } from './traffic';

/** Muted colours for parked cars, as in the traffic palette but duller. */
const PARKED_COLORS = ['#d8d8d8', '#3a3d44', '#9aa0a6', '#7d2e2e', '#33506e', '#5d6d5a', '#8a7a5b', '#4c4c4c'] as const;
const BIKE_COLORS = ['#2f3238', '#5b3a3a', '#33506e', '#3f4a3f'] as const;
/** Wood / painted-metal tones for vendor carts (thelas). */
const CART_COLORS = ['#8a6f4d', '#7a7f85', '#6d5a44', '#5d6d5a', '#9a4a38'] as const;
/** Bright tarp colours over street-vendor carts. */
const TARP_COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00', '#ec407a'] as const;

const MAX_CARTS = 200;
const MAX_BUS_STOPS = 40;

/** A real retail frontage or food POI where vendor carts cluster (computed in buildCity). */
export interface VendorSpot {
  x: number;
  z: number;
  /** Direction the cart faces (towards the road), radians around Y. */
  yaw: number;
  seed: number;
}

/** Chance that a 7 m curb slot holds a parked car, by road class. */
const PARK_CHANCE: Partial<Record<RoadClass, number>> = {
  residential: 0.3,
  tertiary: 0.22,
  secondary: 0.12,
  primary: 0.06,
};

/** Simple bench: two leg blocks, a seat slab and a backrest, facing +z. */
function benchGeometry(): THREE.BufferGeometry {
  const leg = (x: number) => new THREE.BoxGeometry(0.12, 0.45, 0.5).translate(x, 0.225, 0);
  return mergeGeometries([
    leg(-0.75),
    leg(0.75),
    new THREE.BoxGeometry(1.8, 0.08, 0.5).translate(0, 0.47, 0),
    new THREE.BoxGeometry(1.8, 0.45, 0.07).translate(0, 0.78, -0.24),
  ])!;
}

/** Dustbin: tapered cylinder with a slightly wider rim. */
function binGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.3, 0.24, 0.65, 9).translate(0, 0.325, 0),
    new THREE.CylinderGeometry(0.33, 0.33, 0.07, 9).translate(0, 0.66, 0),
  ])!;
}

/** Parked motorbike without a rider: dark body block, seat and handlebar nub. */
function bikeGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(0.4, 0.55, 1.7).translate(0, 0.42, 0),
    new THREE.BoxGeometry(0.34, 0.12, 0.7).translate(0, 0.78, -0.3),
    new THREE.BoxGeometry(0.5, 0.08, 0.1).translate(0, 0.95, 0.72),
  ])!;
}

/** Vendor pushcart (thela): bed with a goods pile, two wheels and two legs, front +z. */
function cartGeometry(): THREE.BufferGeometry {
  const wheel = (x: number) => new THREE.CylinderGeometry(0.2, 0.2, 0.07, 8).rotateZ(Math.PI / 2).translate(x, 0.2, -0.1);
  const leg = (x: number) => new THREE.BoxGeometry(0.07, 0.55, 0.07).translate(x, 0.275, 0.38);
  return mergeGeometries([
    new THREE.BoxGeometry(1.7, 0.5, 0.95).translate(0, 0.8, 0),
    new THREE.BoxGeometry(1.55, 0.28, 0.8).translate(0, 1.19, 0),
    wheel(-0.8),
    wheel(0.8),
    leg(-0.72),
    leg(0.72),
  ])!;
}

/** Tarp canopy on four thin poles, sized to straddle a vendor cart. */
function tarpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.65, 0.65]) parts.push(new THREE.BoxGeometry(0.05, 2.1, 0.05).translate(sx, 1.05, sz));
  parts.push(new THREE.BoxGeometry(2.05, 0.05, 1.6).rotateX(0.1).translate(0, 2.16, 0));
  return mergeGeometries(parts)!;
}

/** Bus stop shelter: roof on two back posts with a bench, open side facing +z (the road). */
function busStopGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.BoxGeometry(3.6, 0.08, 1.5).translate(0, 2.45, 0),
    new THREE.BoxGeometry(0.1, 2.45, 0.1).translate(-1.6, 1.225, -0.6),
    new THREE.BoxGeometry(0.1, 2.45, 0.1).translate(1.6, 1.225, -0.6),
    new THREE.BoxGeometry(3.2, 0.07, 0.45).translate(0, 0.5, -0.45),
    new THREE.BoxGeometry(0.12, 0.5, 0.4).translate(-1.4, 0.25, -0.45),
    new THREE.BoxGeometry(0.12, 0.5, 0.4).translate(1.4, 0.25, -0.45),
  ])!;
}

/**
 * Street-level dressing along ground-level roads: benches and dustbins on the sidewalks,
 * parked cars and motorbikes at the kerb, bus stop shelters on through roads, and vendor
 * carts (thelas) at real retail frontages / food POIs passed in as `vendorSpots`.
 * Everything is instanced ('detail-' names, so the distance toggling in CityScene
 * applies), deterministic per road id / spot seed, and capped so huge scenes stay cheap.
 */
export function buildStreetDetails(paths: RoadPath[], vendorSpots: VendorSpot[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'streetDetails';
  const benches: THREE.Matrix4[] = [];
  const bins: THREE.Matrix4[] = [];
  const cars: THREE.Matrix4[] = [];
  const carColors: THREE.Color[] = [];
  const bikes: THREE.Matrix4[] = [];
  const bikeColors: THREE.Color[] = [];
  const busStops: THREE.Matrix4[] = [];
  const carts: THREE.Matrix4[] = [];
  const cartColors: THREE.Color[] = [];
  const tarps: THREE.Matrix4[] = [];
  const tarpColors: THREE.Color[] = [];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (list: THREE.Matrix4[], x: number, z: number, yaw: number) =>
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1)));

  for (const { road, pts, heights, length } of paths) {
    if (road.tunnel || heights.some((y) => y > 0.8)) continue;
    if (road.cls === 'path' || road.cls === 'service' || road.cls === 'motorway') continue;
    const r = rng(hashString(road.id) ^ 0x51ab3c);
    const clearOfEnds = (d: number) => d > 7 && d < length - 7;

    // Benches on the sidewalk (ribbon extends 2 m past the kerb), facing the road.
    if (benches.length < 500) {
      sampleAlong(pts, 45, (x, z, dx, dz, _i, d) => {
        if (benches.length >= 500 || !clearOfEnds(d) || r() > 0.35) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 1.15);
        // Bench front (+z local) points back towards the carriageway.
        place(benches, x - dz * off, z + dx * off, Math.atan2(dz * side, -dx * side));
      });
    }

    // Dustbins near the kerb, a little denser than benches.
    if (bins.length < 700) {
      sampleAlong(pts, 35, (x, z, dx, dz, _i, d) => {
        if (bins.length >= 700 || !clearOfEnds(d) || r() > 0.3) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 0.75);
        place(bins, x - dz * off, z + dx * off, r() * Math.PI * 2);
      });
    }

    // Bus stop shelters on through roads, roughly every 250 m, open side facing the road.
    if ((road.cls === 'primary' || road.cls === 'secondary') && busStops.length < MAX_BUS_STOPS) {
      sampleAlong(pts, 250, (x, z, dx, dz, _i, d) => {
        if (busStops.length >= MAX_BUS_STOPS || d <= 15 || d >= length - 15) return;
        const side = r() < 0.5 ? 1 : -1;
        const off = side * (road.width / 2 + 1.3);
        place(busStops, x - dz * off, z + dx * off, Math.atan2(dz * side, -dx * side));
      });
    }

    // Parked cars at the kerb edge of wider roads, aligned with the road direction.
    const parkChance = PARK_CHANCE[road.cls] ?? 0;
    if (parkChance > 0 && road.width >= 7 && cars.length < 900) {
      sampleAlong(pts, 7, (x, z, dx, dz, _i, d) => {
        if (cars.length >= 900 || !clearOfEnds(d)) return;
        const roll = r();
        if (roll < parkChance) {
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 - 1.05);
          const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
          place(cars, x - dz * off, z + dx * off, yaw);
          carColors.push(new THREE.Color(pick(r, PARKED_COLORS)));
        } else if (roll < parkChance + 0.08 && bikes.length < 400) {
          const side = r() < 0.5 ? 1 : -1;
          const off = side * (road.width / 2 - 0.45);
          const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
          place(bikes, x - dz * off, z + dx * off, yaw);
          bikeColors.push(new THREE.Color(pick(r, BIKE_COLORS)));
        }
      });
    }
  }

  // Vendor carts cluster only at real retail frontages / food POIs (spots from buildCity):
  // one cart, sometimes two side by side along the frontage, each under a bright tarp.
  for (const spot of vendorSpots) {
    if (carts.length >= MAX_CARTS) break;
    const r = rng(spot.seed ^ 0x3f7a1);
    const n = r() < 0.35 ? 2 : 1;
    const fx = Math.cos(spot.yaw), fz = -Math.sin(spot.yaw); // along the frontage
    for (let i = 0; i < n && carts.length < MAX_CARTS; i++) {
      const along = (r() - 0.5) * 2 + i * 2.3;
      const yaw = spot.yaw + (r() - 0.5) * 0.3;
      const px = spot.x + fx * along, pz = spot.z + fz * along;
      place(carts, px, pz, yaw);
      cartColors.push(new THREE.Color(pick(r, CART_COLORS)));
      place(tarps, px, pz, yaw);
      tarpColors.push(new THREE.Color(pick(r, TARP_COLORS)));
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
  add('detail-benches', benchGeometry(), new THREE.MeshLambertMaterial({ color: '#6d5a44' }), benches);
  add('detail-dustbins', binGeometry(), new THREE.MeshLambertMaterial({ color: '#4a5560' }), bins);
  add('detail-parked-cars', vehicleGeometry('car'), applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), cars, carColors);
  add('detail-parked-bikes', bikeGeometry(), new THREE.MeshLambertMaterial(), bikes, bikeColors);
  add('detail-bus-stops', busStopGeometry(), new THREE.MeshLambertMaterial({ color: '#5f6a72' }), busStops);
  add('detail-vendor-carts', cartGeometry(), new THREE.MeshLambertMaterial(), carts, cartColors);
  add('detail-vendor-tarps', tarpGeometry(), new THREE.MeshLambertMaterial(), tarps, tarpColors);
  return group;
}
