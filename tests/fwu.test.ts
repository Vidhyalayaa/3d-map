import { describe, expect, it } from 'vitest';
import { LocalProjection } from '../src/geo/projection';
import { buildFwu, FWU_CENTER, FWU_SIZE_M, fwuInBBox } from '../src/scene/fwu';

const fwuBBox = { south: 28.948, west: 80.170, north: 28.962, east: 80.186 };
const hanoiBBox = { south: 20.9992, west: 105.8152, north: 21.0068, east: 105.8238 };

describe('Far Western University monument', () => {
  it('only builds when the bbox covers the real campus centre', () => {
    expect(fwuInBBox(fwuBBox)).toBe(true);
    expect(fwuInBBox(hanoiBBox)).toBe(false);
    expect(buildFwu(new LocalProjection(hanoiBBox), hanoiBBox)).toBeNull();
  });

  it('places the campus at its real projected location, ~600x340 m', () => {
    const proj = new LocalProjection(fwuBBox);
    const g = buildFwu(proj, fwuBBox)!;
    expect(g.name).toBe('far-western-university');
    const [x, z] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
    expect(g.position.x).toBeCloseTo(x, 6);
    expect(g.position.z).toBeCloseTo(z, 6);
    expect(FWU_SIZE_M).toEqual({ width: 600, depth: 340 });
  });

  it('contains the full hero set: buildings, fields, gate garden, instanced trees', () => {
    const g = buildFwu(new LocalProjection(fwuBBox), fwuBBox)!;
    let meshes = 0, instanced = 0, treeInstances = 0;
    g.traverse((o) => {
      const m = o as { isMesh?: boolean; isInstancedMesh?: boolean; count?: number };
      if (m.isMesh) meshes++;
      if (m.isInstancedMesh) { instanced++; treeInstances += m.count ?? 0; }
    });
    expect(meshes).toBeGreaterThan(120);
    expect(instanced).toBe(3); // trunks, crowns, poplars
    expect(treeInstances).toBeGreaterThan(180);
  });
});
