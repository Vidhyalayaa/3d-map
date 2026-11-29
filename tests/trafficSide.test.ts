import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { pointAt } from '../src/scene/roads';
import { vehiclePathOffset } from '../src/scene/trafficSide';

describe('regional driving side in scene coordinates', () => {
  for (const [label, end] of [['north', [0, -100]], ['east', [100, 0]]] as const) {
    for (const travel of [1, -1] as const) {
      it(`places ${label} path traffic on the correct side travelling ${travel}`, () => {
        const path = { pts: [[0, 0], [...end]] as [number, number][], heights: [0, 0], dist: [0, 100] };
        const right = new Vector3();
        const left = new Vector3();
        const centre = new Vector3();
        const direction = new Vector3();
        pointAt(path, 50, 0, centre, direction);
        const heading = direction.clone().multiplyScalar(travel);
        const rightNormal = new Vector3(-heading.z, 0, heading.x);
        pointAt(path, 50, vehiclePathOffset(2, travel, 'right'), right, direction);
        pointAt(path, 50, vehiclePathOffset(2, travel, 'left'), left, direction);
        expect(right.clone().sub(centre).dot(rightNormal)).toBeCloseTo(2);
        expect(left.clone().sub(centre).dot(rightNormal)).toBeCloseTo(-2);
        expect(left.distanceTo(right)).toBeCloseTo(4);
      });
    }
  }

  it('mirrors full-width one-way lane offsets without changing distance from centre', () => {
    for (const lane of [-3, 0, 3]) {
      expect(vehiclePathOffset(lane, 1, 'left')).toBeCloseTo(-lane);
      expect(vehiclePathOffset(lane, 1, 'right')).toBeCloseTo(lane);
    }
  });
});
