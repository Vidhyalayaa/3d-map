import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createDriveVehicle } from '../src/scene/driveVehicles';
import { DRIVE_PROFILES } from '../src/scene/vehicleDrive';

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
});
