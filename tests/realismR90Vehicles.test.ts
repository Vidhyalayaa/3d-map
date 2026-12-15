import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  VEHICLE_AUDIT_R85, VEHICLE_NEAR_R, carVariantGeometry, loftBody,
  parkedVariantGeometry, vehicleGeometry, vehicleGeometryFar, vehicleLodFar,
} from '../src/scene/traffic';
import { VEHICLE_KINDS } from '../src/scene/trafficModel';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { DRIVE_PROFILES, type DriveKind } from '../src/scene/vehicleDrive';
import { createRideVehicle } from '../src/scene/rideVehicles';
import { STATION_VEHICLE_SCALE } from '../src/scene/busStation';
import { scooterGeometry } from '../src/scene/streetDetails';

const tris = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;

function bbox(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  return g.boundingBox!;
}

/** Side-flank vertices near an axle: lowest body edge height there. */
function archEdgeY(g: THREE.BufferGeometry, axleZ: number, halfW: number): number {
  const pos = g.getAttribute('position'), limb = g.getAttribute('limb');
  let min = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (limb.getX(i) >= 4) continue; // wheel verts, not body flank
    if (Math.abs(pos.getX(i)) > halfW - 0.03 && Math.abs(pos.getZ(i) - axleZ) < 0.05) {
      min = Math.min(min, pos.getY(i));
    }
  }
  return min;
}

describe('REALISM R90 vehicle geometry', () => {
  it('audit inventory still covers every kind, no tractor/sports car invented', () => {
    for (const k of ['moto', 'car-sedan', 'pickup', 'suv', 'microvan', 'emergency',
      'bus', 'coach', 'minibus', 'van', 'truck', 'tempu', 'bicycle']) {
      expect(VEHICLE_AUDIT_R85).toContain(k);
    }
    expect(Object.keys(STATION_VEHICLE_SCALE).sort()).toEqual(['coach', 'minibus', 'van']);
    expect(Object.keys(DRIVE_PROFILES).sort()).toEqual(
      ['bus', 'car', 'emergency', 'moto', 'pickup', 'suv', 'tempu', 'truck']);
  });

  it('loft normals point outward (side +x, top +y, caps ±z)', () => {
    const g = loftBody([[-1, 0.9, 0.3, 0.95], [0, 0.92, 0.3, 0.95], [1, 0.85, 0.36, 0.88]], null);
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    let side = 0, top = 0, front = 0, rear = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) > 0.85 && Math.abs(pos.getZ(i)) < 0.5 && nor.getX(i) > 0.5) side++;
      if (pos.getY(i) > 0.9 && nor.getY(i) > 0.5) top++;
      if (pos.getZ(i) > 0.99 && nor.getZ(i) > 0.9) front++;
      if (pos.getZ(i) < -0.99 && nor.getZ(i) < -0.9) rear++;
    }
    expect(side).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(0);
    expect(front).toBeGreaterThan(0);
    expect(rear).toBeGreaterThan(0);
  });

  it('every traffic kind is lofted, grounded, inside its envelope', () => {
    const expectTris: Record<string, number> = {
      moto: 396, car: 518, bus: 528, truck: 554, bicycle: 272, tempu: 438,
    };
    for (const kind of VEHICLE_KINDS) {
      const g = vehicleGeometry(kind);
      expect(tris(g), kind).toBe(expectTris[kind]);
      const b = bbox(g);
      expect(Math.abs(b.min.y), `${kind} ground contact`).toBeLessThan(0.002);
      // Smooth loft normals exist (not all axis-aligned box normals).
      const nor = g.getAttribute('normal');
      let diagonal = 0;
      for (let i = 0; i < nor.count; i++) {
        const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
        if (ax > 0.15 && ax < 0.95 && (ay > 0.15 || az > 0.15)) diagonal++;
      }
      expect(diagonal, `${kind} curved-panel normals`).toBeGreaterThan(20);
    }
    for (let v = 0; v < 4; v++) {
      expect(tris(carVariantGeometry(v))).toBe([518, 578, 544, 524][v]);
      expect(tris(parkedVariantGeometry(v))).toBe([344, 394, 344, 344][v]);
      expect(Math.abs(bbox(parkedVariantGeometry(v)).min.y)).toBeLessThan(0.002);
    }
    expect(tris(scooterGeometry())).toBe(158);
    expect(Math.abs(bbox(scooterGeometry()).min.y)).toBeLessThan(0.002);
  });

  it('real wheel-arch openings: flank edge rises over both axles', () => {
    const car = carVariantGeometry(0);
    // Arch top edge ~0.72 at the axle vs sill 0.32 between axles.
    expect(archEdgeY(car, 1.35, 0.9)).toBeGreaterThan(0.6);
    expect(archEdgeY(car, -1.35, 0.9)).toBeGreaterThan(0.6);
    expect(archEdgeY(car, -0.89, 0.81)).toBeLessThan(0.45); // sill between arches
    const bus = vehicleGeometry('bus');
    expect(archEdgeY(bus, 3.4, 1.25)).toBeGreaterThan(0.85);
    expect(archEdgeY(bus, -3.4, 1.25)).toBeGreaterThan(0.85);
    const parked = parkedVariantGeometry(2);
    expect(archEdgeY(parked, 1.4, 0.91)).toBeGreaterThan(0.6);
  });

  it('dished wheels: rim face recessed behind the tyre shoulder', () => {
    const car = carVariantGeometry(0);
    const pos = car.getAttribute('position'), limb = car.getAttribute('limb');
    // Front-right wheel centre (0.78, 0.33, 1.35), limb tag 4.
    let shoulderX = 0, hubX = Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (limb.getX(i) !== 4 || pos.getX(i) < 0.5) continue;
      const rad = Math.hypot(pos.getY(i) - 0.33, pos.getZ(i) - 1.35);
      if (rad > 0.3) shoulderX = Math.max(shoulderX, pos.getX(i));
      if (rad < 0.05) hubX = Math.min(hubX, pos.getX(i));
    }
    expect(shoulderX).toBeGreaterThan(0.86);
    expect(hubX).toBeLessThan(shoulderX - 0.01); // real dish depth
    expect(hubX).toBeGreaterThan(0.78); // still outboard of centre
  });

  it('LOD split: moto/tempu far beyond near radius, others always detailed', () => {
    expect(VEHICLE_NEAR_R).toBe(50);
    expect(vehicleLodFar('moto', VEHICLE_NEAR_R + 1)).toBe(true);
    expect(vehicleLodFar('moto', VEHICLE_NEAR_R - 1)).toBe(false);
    expect(vehicleLodFar('tempu', 200)).toBe(true);
    // R94 re-pin: cars joined the LOD split beyond CAR_NEAR_R (60 m,
    // pooled far mesh) for bench headroom; bus/bicycle stay detailed.
    expect(vehicleLodFar('car', 500)).toBe(true);
    expect(vehicleLodFar('car', 59)).toBe(false);
    // R100 re-pin: bus/bicycle (and truck) joined the LOD split in
    // the final performance reclaim — detailed at every range was
    // the last unreclaimed bench cost at peak density.
    expect(vehicleLodFar('bus', 500)).toBe(true);
    expect(vehicleLodFar('bicycle', 500)).toBe(true);
    // Far models are the pre-R90 pooled geometry, same envelope.
    // R94 re-pin: far wheel caps 6->4 segments (shader circle-clip)
    // and tempu passenger trousers as fins: moto 108->100,
    // tempu 222->202, grounded unchanged.
    expect(tris(vehicleGeometryFar('moto'))).toBe(100);
    expect(tris(vehicleGeometryFar('tempu'))).toBe(202);
    expect(Math.abs(bbox(vehicleGeometryFar('moto')).min.y)).toBeLessThan(0.002);
    expect(Math.abs(bbox(vehicleGeometryFar('tempu')).min.y)).toBeLessThan(0.002);
  });

  it('drive kinds carry lofted body + lathe wheels, grounded, matte paint', () => {
    for (const kind of Object.keys(DRIVE_PROFILES) as DriveKind[]) {
      const root = createDriveVehicle(kind);
      const b = new THREE.Box3().setFromObject(root);
      expect(b.min.y, kind).toBeGreaterThanOrEqual(-0.01);
      if (kind !== 'moto' && kind !== 'tempu') {
        expect(root.getObjectByName('body-lower'), kind).toBeTruthy();
        expect(root.getObjectByName('bumper-front'), kind).toBeTruthy();
        expect(root.getObjectByName('r90-lamp-housing'), kind).toBeTruthy();
        expect(root.getObjectByName('r90-brake-disc'), kind).toBeTruthy();
        const body = root.getObjectByName('body-lower') as THREE.Mesh;
        const mat = body.material as THREE.MeshPhysicalMaterial;
        expect(mat.roughness, `${kind} paint`).toBeLessThanOrEqual(0.4); // R104 user verdict: matte read dull, clearcoat paint
        expect(mat.clearcoat, kind).toBeGreaterThanOrEqual(0.7); // R104
      }
    }
  });

  it('ride tempu/moto carry lofted bodywork, grounded', () => {
    const tuk = createRideVehicle('tuktuk');
    expect(tuk.getObjectByName('r90-body-loft')).toBeTruthy();
    expect(tuk.getObjectByName('r90-cowl-loft')).toBeTruthy();
    expect(tuk.getObjectByName('canopy')).toBeTruthy();
    for (const kind of ['tuktuk', 'bike'] as const) {
      const root = createRideVehicle(kind);
      const b = new THREE.Box3().setFromObject(root);
      expect(b.min.y, kind).toBeGreaterThanOrEqual(-0.01);
      expect(b.max.y, kind).toBeLessThan(2.1);
    }
  });
});
