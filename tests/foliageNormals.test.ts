import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CROWN_NORMAL_CENTRE, crownGeometry } from '../src/scene/landscape';

describe('crown foliage normals', () => {
  it('every normal points out of the canopy mass, with no extra triangles', () => {
    const g = crownGeometry();
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    expect(pos.count / 3).toBeLessThanOrEqual(24); // still the ~19-tri crown
    const p = new THREE.Vector3(), n = new THREE.Vector3(), r = new THREE.Vector3();
    let minDot = 1;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i);
      expect(n.length()).toBeCloseTo(1, 4);
      minDot = Math.min(minDot, n.dot(r.copy(p).sub(CROWN_NORMAL_CENTRE).normalize()));
    }
    expect(minDot).toBeGreaterThan(0.6);
  });

  it('shared corners of neighbouring faces get the same shade (no seams)', () => {
    const g = crownGeometry();
    const pos = g.getAttribute('position'), col = g.getAttribute('color');
    const byCorner = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(5)).join(',');
      const prev = byCorner.get(key);
      if (prev !== undefined) expect(col.getX(i)).toBeCloseTo(prev, 5);
      else byCorner.set(key, col.getX(i));
    }
  });
});
