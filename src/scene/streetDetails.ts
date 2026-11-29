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

/**
 * Street-level dressing along ground-level roads: benches and dustbins on the sidewalks,
 * parked cars and motorbikes at the kerb. Everything is instanced ('detail-' names, so the
 * distance toggling in CityScene applies), deterministic per road id, and capped so huge
 * scenes stay cheap.
 */
export function buildStreetDetails(paths: RoadPath[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'streetDetails';
  const benches: THREE.Matrix4[] = [];
  const bins: THREE.Matrix4[] = [];
  const cars: THREE.Matrix4[] = [];
  const carColors: THREE.Color[] = [];
  const bikes: THREE.Matrix4[] = [];
  const bikeColors: THREE.Color[] = [];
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
  return group;
}
