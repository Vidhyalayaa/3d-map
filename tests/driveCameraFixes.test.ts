import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { DRIVE_PROFILES } from '../src/scene/vehicleDrive';
import { Explore } from '../src/scene/explore';

/** Follow-up car fixes: cockpit clutter and the chase camera on the roof. */
describe('drive camera fixes', () => {
  it('car cockpit: rear-view mirror and sun visors hang above the driver eye line', () => {
    for (const kind of ['car', 'suv'] as const) {
      const root = createDriveVehicle(kind);
      root.updateMatrixWorld(true);
      const eyeY = DRIVE_PROFILES[kind].seats.driver[1];
      const mirror = root.getObjectByName('rearview-mirror') as THREE.Mesh;
      expect(mirror).toBeTruthy();
      const box = new THREE.Box3().setFromObject(mirror);
      // Bottom edge clears the eye: it used to sit level with it.
      expect(box.min.y).toBeGreaterThan(eyeY + 0.03);
      root.traverse((o) => {
        if (o.name !== 'sun-visor') return;
        expect(new THREE.Box3().setFromObject(o).min.y).toBeGreaterThan(eyeY + 0.15);
      });
    }
  });

  it('camera collision ignores traffic/pedestrians but the body still collides with them', () => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { querySelector: () => null, hidden: false }));
    try {
      const canvas = Object.assign(new EventTarget(), { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
      const controls = { target: new THREE.Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
      const explore = new Explore(new THREE.PerspectiveCamera(), controls, new THREE.Scene(), canvas);
      // A dynamic obstacle (a queued car) everywhere.
      explore.setDynamicCollision(() => true, () => ({ hit: true, nx: 1, nz: 0, depth: 0.2 }));
      const blocked = (explore as unknown as { blocked: (...a: unknown[]) => boolean }).blocked.bind(explore);
      expect(blocked(0, 0, 1.7, 0.35, 0)).toBe(true); // body / default
      expect(blocked(0, 0, 1.7, 0.35, 0, false, false)).toBe(false); // camera probe
      explore.dispose();
    } finally { vi.unstubAllGlobals(); }
  });
});
