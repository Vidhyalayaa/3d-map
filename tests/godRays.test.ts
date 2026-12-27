import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { godRayIntensityFor, sunScreenPosition } from '../src/scene/godRays';

describe('godRayIntensityFor (item 10)', () => {
  it('is zero at or below the horizon', () => {
    expect(godRayIntensityFor(0, 0)).toBe(0);
    expect(godRayIntensityFor(-0.3, 0)).toBe(0);
  });

  it('is strongest with a low sun and tapers toward midday', () => {
    const low = godRayIntensityFor(0.12, 0);
    const high = godRayIntensityFor(0.95, 0);
    expect(low).toBeGreaterThan(high);
    expect(low).toBeGreaterThan(0.5);
    expect(high).toBeGreaterThan(0); // still some shafts near noon
  });

  it('is killed by night and damped by rain', () => {
    expect(godRayIntensityFor(0.2, 1)).toBe(0);
    expect(godRayIntensityFor(0.2, 0, 1)).toBeLessThan(godRayIntensityFor(0.2, 0, 0));
    expect(godRayIntensityFor(0.2, 0, 1)).toBeLessThan(0.1);
  });

  it('stays within 0..1', () => {
    for (let y = 0; y <= 1.0001; y += 0.1) {
      const v = godRayIntensityFor(y, 0.3, 0.2);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('sunScreenPosition', () => {
  function cam(): PerspectiveCamera {
    const c = new PerspectiveCamera(60, 1.6, 0.1, 2000);
    c.position.set(0, 2, 0);
    c.lookAt(0, 2, -10); // looking down -Z
    c.updateMatrixWorld(true);
    return c;
  }

  it('reports the sun on screen and centred when looking straight at it', () => {
    const c = cam();
    const s = sunScreenPosition(c, new Vector3(0, 0, -1)); // dead ahead
    expect(s.onScreen).toBe(true);
    expect(s.x).toBeCloseTo(0.5, 1);
    expect(s.y).toBeCloseTo(0.5, 1);
  });

  it('reports off screen when the sun is behind the camera', () => {
    const c = cam();
    const s = sunScreenPosition(c, new Vector3(0, 0, 1)); // behind (camera looks -Z)
    expect(s.onScreen).toBe(false);
  });

  it('places a sun to the right at x > 0.5', () => {
    const c = cam();
    const s = sunScreenPosition(c, new Vector3(0.5, 0, -1).normalize());
    expect(s.onScreen).toBe(true);
    expect(s.x).toBeGreaterThan(0.5);
  });
});
