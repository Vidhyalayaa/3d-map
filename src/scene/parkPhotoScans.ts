import type * as THREE from 'three';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { mahendraParkAnchors, mahendraParksZone, statueParkLayout, triangularParkLayout } from './mahendraParks';
import { addPhotoScanInstances, type ScanPlacement } from './photoScans';

/**
 * Placement plan for the photoscanned park props. Kept on the main thread
 * (called after the city build is deserialized) because the build worker's
 * mesh-only transfer format cannot carry asynchronously loaded scan meshes.
 * Layouts are the same deterministic MAH-006 layouts poiDetails.ts builds;
 * only the presentation seed is fixed, matching people.ts (0x6006), because
 * fence, avenue, slab and benches do not depend on the seed.
 */

export interface ParkScanPlan {
  moonRock: ScanPlacement[];
  brassPot: ScanPlacement[];
  streetSeating: ScanPlacement[];
}

const LAYOUT_SEED = 0x6006;

export function planParkPhotoScans(data: CityData, proj: LocalProjection): ParkScanPlan {
  const plan: ParkScanPlan = { moonRock: [], brassPot: [], streetSeating: [] };
  const anchors = mahendraParkAnchors(data, proj);
  const zone = mahendraParksZone(data, proj, anchors);
  if (!zone) return plan;

  // Statue park: brass pots flank the raised slab.
  if (zone.statue && anchors.statuePark) {
    const lay = statueParkLayout(zone, LAYOUT_SEED);
    if (lay && lay.slab.w > 4 && lay.slab.d > 4) {
      plan.brassPot.push(
        { x: lay.slab.x - lay.slab.w / 2 + 1.4, y: 1.0, z: lay.slab.z + lay.slab.d / 2 - 1.4, yaw: 0.6, scale: 1.8 },
        { x: lay.slab.x + lay.slab.w / 2 - 1.4, y: 1.0, z: lay.slab.z + lay.slab.d / 2 - 1.4, yaw: 2.1, scale: 1.8 },
      );
    }
  }

  // Triangular park: moon rocks just inside the fence, modular street seats
  // beside the avenue.
  if (zone.triangularLayout && zone.triangularRing && zone.triangularCentre) {
    const ring = zone.triangularRing;
    const [cx, cz] = zone.triangularCentre;
    const lay = triangularParkLayout(ring, LAYOUT_SEED);
    for (let i = 0; i < Math.min(4, lay.fence.length); i++) {
      const f = lay.fence[i];
      const dx = cx - f.x, dz = cz - f.z;
      const len = Math.hypot(dx, dz) || 1;
      plan.moonRock.push({
        x: f.x + (dx / len) * 2.4,
        z: f.z + (dz / len) * 2.4,
        yaw: i * 1.7,
        scale: 7 + (i % 3),
      });
    }
    const ax = Math.cos(lay.avenue.yaw), az = -Math.sin(lay.avenue.yaw);
    const px = Math.sin(lay.avenue.yaw), pz = Math.cos(lay.avenue.yaw);
    const long = lay.avenue.w / 0.82;
    // Brass pots flank the pavilion.
    for (const side of [-1, 1]) {
      let x = lay.pavilion.x + px * side * 2.8;
      let z = lay.pavilion.z + pz * side * 2.8;
      for (let k = 0; k < 6 && !pointInRing(x, z, ring); k++) {
        x = cx + (x - cx) * 0.75;
        z = cz + (z - cz) * 0.75;
      }
      plan.brassPot.push({ x, z, yaw: side * 0.9, scale: 1.8 });
    }
    for (const [t, side] of [[-0.22, -1], [0.22, 1]] as const) {
      const across = side * Math.min(5.2, long * 0.12);
      let x = cx + ax * (t * long) + px * across;
      let z = cz + az * (t * long) + pz * across;
      for (let k = 0; k < 6 && !pointInRing(x, z, ring); k++) {
        x = cx + (x - cx) * 0.75;
        z = cz + (z - cz) * 0.75;
      }
      plan.streetSeating.push({ x, z, yaw: lay.avenue.yaw + (side < 0 ? 0 : Math.PI), scale: 1 });
    }
  }
  return plan;
}

/** Adds the scan holders to `parent`; returns how many scan types were scheduled. */
export function addParkPhotoScans(parent: THREE.Object3D, data: CityData, proj: LocalProjection): number {
  const plan = planParkPhotoScans(data, proj);
  let added = 0;
  if (plan.brassPot.length) { addPhotoScanInstances(parent, 'brassPot', plan.brassPot); added++; }
  if (plan.moonRock.length) { addPhotoScanInstances(parent, 'moonRock', plan.moonRock); added++; }
  if (plan.streetSeating.length) { addPhotoScanInstances(parent, 'streetSeating', plan.streetSeating); added++; }
  return added;
}
