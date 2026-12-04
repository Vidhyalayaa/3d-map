import { describe, expect, it } from 'vitest';
import { type Mesh } from 'three';
import { Traffic } from '../src/scene/traffic';
import type { RoadPath } from '../src/scene/roads';

function createTraffic() {
  const path = {
    road: { id: 'road', cls: 'primary', width: 8, lanes: 2, oneway: false, bridge: false, tunnel: false },
    pts: [[0, 0], [0, 1000]],
    heights: [0, 0],
    dist: [0, 1000],
    length: 1000,
  } as RoadPath;
  return new Traffic([path], [], [], 60, 0);
}

function dispose(traffic: Traffic) {
  traffic.group.traverse((object) => {
    const mesh = object as Mesh;
    mesh.geometry?.dispose();
    if (mesh.material) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((material) => material.dispose());
  });
}

describe('traffic overlay', () => {
  it('creates road overlay geometry only when enabled and can hide it again', () => {
    const traffic = createTraffic();
    try {
      expect(traffic.overlay).toBeNull();
      expect(traffic.stats.segments).toBe(1);
      const flow = traffic.stats.flow;
      expect(Number.isFinite(flow)).toBe(true);

      traffic.setOverlayVisible(true);
      expect(traffic.overlay?.visible).toBe(true);
      expect(traffic.group.getObjectByName('trafficOverlay')).toBe(traffic.overlay);
      expect(traffic.stats.flow).toBe(flow);

      traffic.setOverlayVisible(false);
      expect(traffic.overlay?.visible).toBe(false);
    } finally {
      dispose(traffic);
    }
  });
});
