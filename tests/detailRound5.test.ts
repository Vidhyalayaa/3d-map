import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LocalProjection } from '../src/geo/projection';
import { hashString, rng } from '../src/data/rand';
import type { Building, CityData, Road, RoadClass } from '../src/data/types';
import type { XZ } from '../src/scene/geometry';
import {
  buildPowerDetails,
  bazaarPoleGeometry,
  poleGeometry,
  poleVariation,
  sagFor,
  telecomBoxGeometry,
  transformerGeometry,
  MAX_SERVICE_DROPS,
  MAX_TELECOM_BOXES,
  type HouseAnchor,
} from '../src/scene/powerDetails';
import { buildLandscape, isDoubleLamp, lampGeometry } from '../src/scene/landscape';
import { MAX_METER_BOXES } from '../src/scene/groundDetails';
import { binGeometry, buildStreetDetails } from '../src/scene/streetDetails';
import { crownGeometry as realCrownGeometry } from '../src/scene/realistic';
import type { RoadPath } from '../src/scene/roads';
import { SpatialGrid } from '../src/scene/spatial';

const bbox = { south: 28.955, west: 80.16, north: 28.9676, east: 80.1821 };
const proj = new LocalProjection(bbox);

const tris = (g: THREE.BufferGeometry) => (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;

const mkCity = (partial: Partial<CityData> = {}): CityData => ({
  bbox,
  buildings: [],
  roads: [],
  rails: [],
  areas: [],
  waterways: [],
  trees: [],
  pois: [],
  source: 'test',
  ...partial,
});
const mkBuilding = (id: string, cx: number, cz: number, w: number, d: number, height: number): Building => ({
  id,
  polygon: [[
    proj.unproject(cx - w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz - d / 2),
    proj.unproject(cx + w / 2, cz + d / 2),
    proj.unproject(cx - w / 2, cz + d / 2),
  ]],
  height,
  minHeight: 0,
  kind: 'house',
  roof: 'flat',
  heightSource: 'heuristic',
  footprintSource: 'demo',
});
function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const road = { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false, line: pts.map(([x, z]) => proj.unproject(x, z)), layer: 0 } as unknown as Road;
  return { road, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}
const instByName = (group: THREE.Group, name: string): THREE.InstancedMesh | undefined => {
  let found: THREE.InstancedMesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh;
  });
  return found;
};
const meshByName = (group: THREE.Group, name: string): THREE.Mesh | undefined => {
  let found: THREE.Mesh | undefined;
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name) found = o as THREE.Mesh;
  });
  return found;
};
/** Building ids that pass the walls pass's walled-plot hash gate. */
const walledIds = (n: number): string[] => {
  const out: string[] = [];
  for (let i = 0; out.length < n && i < 10000; i++) {
    const id = `test/b/${i}`;
    if (rng(hashString(id) ^ 0x77c3d9)() <= 0.35) out.push(id);
  }
  return out;
};

const POWER_PATHS = [
  path('r5/a', [[-400, 0], [400, 0]], 'primary', 12),
  path('r5/b', [[-400, 90], [400, 90]], 'residential', 6.6),
  path('r5/c', [[0, -300], [0, 300]], 'secondary', 10),
];

describe('DETAIL ROUND 5 — pole geometry trim', () => {
  it('triangle budgets: standard pole 26, bazaar pole 44, transformer 48, telecom box 24', () => {
    expect(tris(poleGeometry())).toBe(26); // was 34 (crossarm boxes → tubes)
    expect(tris(bazaarPoleGeometry())).toBe(44); // was 106 (tubes + capped plinth, insulators dropped)
    expect(tris(transformerGeometry())).toBe(48); // was 56 (7 → 6 segments)
    expect(tris(telecomBoxGeometry())).toBe(24);
  });

  it('pole silhouettes are preserved (height 9 m, crossarm span 1.7 m)', () => {
    for (const g of [poleGeometry(), bazaarPoleGeometry()]) {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      expect(bb.max.y).toBeCloseTo(9, 1);
      expect(bb.max.x - bb.min.x).toBeCloseTo(1.7, 1);
      expect(bb.min.y).toBeCloseTo(0, 2);
    }
  });

  it('poleVariation is deterministic and inside its ranges', () => {
    expect(poleVariation(12.3, -45.6)).toEqual(poleVariation(12.3, -45.6));
    let hSum = 0, n = 0;
    for (let x = -300; x < 300; x += 13) {
      for (let z = -300; z < 300; z += 17) {
        const v = poleVariation(x, z);
        expect(v.hScale).toBeGreaterThanOrEqual(0.92);
        expect(v.hScale).toBeLessThanOrEqual(1.08);
        expect(v.armScale).toBeGreaterThanOrEqual(0.88);
        expect(v.armScale).toBeLessThanOrEqual(1.12);
        expect(v.thickScale).toBeGreaterThanOrEqual(0.92);
        expect(v.thickScale).toBeLessThanOrEqual(1.08);
        expect(Math.abs(v.lean)).toBeLessThanOrEqual(0.0105 + 1e-9);
        hSum += v.hScale; n++;
      }
    }
    expect(hSum / n).toBeGreaterThan(0.98);
    expect(hSum / n).toBeLessThan(1.02);
  });

  it('sagFor stays within ±35% of base and is deterministic', () => {
    expect(sagFor(3, 4, 0.45)).toBe(sagFor(3, 4, 0.45));
    for (let x = -200; x < 200; x += 29) {
      const s = sagFor(x, x * 0.7, 0.45);
      expect(s).toBeGreaterThanOrEqual(0.45 * 0.65);
      expect(s).toBeLessThanOrEqual(0.45 * 1.35);
    }
  });
});

describe('DETAIL ROUND 5 — power details build', () => {
  it('places poles with height variation, transformers and wires; deterministic', () => {
    const a = buildPowerDetails(POWER_PATHS);
    const b = buildPowerDetails(POWER_PATHS);
    const polesA = instByName(a, 'detail-power-poles')!;
    const polesB = instByName(b, 'detail-power-poles')!;
    expect(polesA).toBeDefined();
    expect(polesA.count).toBeGreaterThan(20);
    expect(Array.from(polesA.instanceMatrix.array)).toEqual(Array.from(polesB.instanceMatrix.array));
    // Height variation actually applied (not all unit scale).
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let varied = 0;
    for (let i = 0; i < polesA.count; i++) {
      polesA.getMatrixAt(i, m);
      m.decompose(p, q, s);
      expect(s.y).toBeGreaterThanOrEqual(0.92);
      expect(s.y).toBeLessThanOrEqual(1.08);
      if (Math.abs(s.y - 1) > 0.01) varied++;
    }
    expect(varied).toBeGreaterThan(polesA.count / 2);
    expect(instByName(a, 'detail-transformers')!.count).toBeGreaterThan(0);
    const wires = meshByName(a, 'detail-power-wires')!;
    expect(wires).toBeDefined();
    expect(tris(wires.geometry)).toBeGreaterThan(0);
    // Weathering tints applied.
    expect(polesA.instanceColor).not.toBeNull();
  });

  it('telecom boxes appear on a hash subset of poles, within cap', () => {
    const g = buildPowerDetails(POWER_PATHS);
    const poles = instByName(g, 'detail-power-poles')!.count;
    const boxes = instByName(g, 'detail-telecom-boxes')!;
    expect(boxes).toBeDefined();
    expect(boxes.count).toBeGreaterThan(0);
    expect(boxes.count).toBeLessThanOrEqual(MAX_TELECOM_BOXES);
    expect(boxes.count / poles).toBeGreaterThan(0.03);
    expect(boxes.count / poles).toBeLessThan(0.35);
  });

  it('service drops derive only with house anchors, stay capped, and need a house within reach', () => {
    const housesNear: HouseAnchor[] = [];
    for (let x = -380; x <= 380; x += 40) {
      housesNear.push({ ring: [[x - 5, 14], [x + 5, 14], [x + 5, 24], [x - 5, 24]], height: 6 });
    }
    const withHouses = buildPowerDetails(POWER_PATHS, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, housesNear);
    const without = buildPowerDetails(POWER_PATHS);
    const wireTris = (g: THREE.Group) => tris(meshByName(g, 'detail-power-wires')!.geometry);
    expect(wireTris(withHouses)).toBeGreaterThan(wireTris(without));
    // Each drop is one 3-segment span = 6 tris; drops are capped.
    expect(wireTris(withHouses) - wireTris(without)).toBeLessThanOrEqual(MAX_SERVICE_DROPS * 6);
    // Houses beyond reach add nothing.
    const far: HouseAnchor[] = [{ ring: [[-5, 400], [5, 400], [5, 410], [-5, 410]], height: 6 }];
    const withFar = buildPowerDetails(POWER_PATHS, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, far);
    expect(wireTris(withFar)).toBe(wireTris(without));
    // Pole placement itself is unchanged by the anchors.
    expect(Array.from(instByName(withHouses, 'detail-power-poles')!.instanceMatrix.array))
      .toEqual(Array.from(instByName(without, 'detail-power-poles')!.instanceMatrix.array));
  });
});

describe('DETAIL ROUND 5 — street lamps', () => {
  it('lamp geometry budgets: 12 tris single-arm, 18 double-arm', () => {
    // Realism Round 6 re-pin (Part A): post 5→4 sides, arm 4→3 sides.
    // Realism Round 7 re-pin (Part A): post 4→3 sides (8–10 cm pole 6 m
    // up; R6 arm precedent) — −2 tris per lamp, section change invisible.
    expect(tris(lampGeometry(false))).toBe(12);
    expect(tris(lampGeometry(true))).toBe(18);
    const g = lampGeometry(true);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(2.6, 1);
  });

  it('isDoubleLamp is deterministic at ~35% share', () => {
    let n = 0;
    for (let i = 0; i < 2000; i++) if (isDoubleLamp(i)) n++;
    expect(n / 2000).toBeGreaterThan(0.3);
    expect(n / 2000).toBeLessThan(0.4);
    expect(isDoubleLamp(7)).toBe(isDoubleLamp(7));
  });

  it('landscape splits posts single/double and doubles the bulbs on double posts', () => {
    const spots: number[][] = [];
    for (let i = 0; i < 40; i++) spots.push([-300 + i * 15, 0, 20, 1, 0]);
    const { group } = buildLandscape(mkCity(), proj, [], new SpatialGrid<XZ[]>(25), spots);
    const singles = instByName(group, 'lamps')!;
    const doubles = instByName(group, 'lamps-double')!;
    const bulbs = instByName(group, 'lampBulbs')!;
    expect(singles).toBeDefined();
    expect(doubles).toBeDefined();
    expect(singles.count + doubles.count).toBe(40);
    expect(doubles.count).toBeGreaterThan(0);
    expect(bulbs.count).toBe(singles.count + doubles.count * 2);
    // Solar panels keep their established index rule over the full list.
    const panels = instByName(group, 'detail-solar-lamps')!;
    expect(panels).toBeDefined();
    expect(panels.count).toBe(spots.filter((_, i) => (i * 2654435761 >>> 8) % 10 < 4).length);
  });
});

describe('DETAIL ROUND 5 — dustbins', () => {
  it('bin geometry is 25 tris (QR2 trim, was 36)', () => {
    expect(tris(binGeometry())).toBe(25);
  });

  it('bins keep their placements, gain varied weathering colours, deterministic', () => {
    const a = buildStreetDetails(POWER_PATHS);
    const b = buildStreetDetails(POWER_PATHS);
    const binsA = instByName(a, 'detail-dustbins')!;
    const binsB = instByName(b, 'detail-dustbins')!;
    expect(binsA).toBeDefined();
    expect(binsA.count).toBeGreaterThan(0);
    expect(Array.from(binsA.instanceMatrix.array)).toEqual(Array.from(binsB.instanceMatrix.array));
    expect(binsA.instanceColor).not.toBeNull();
    const seen = new Set<string>();
    const c = new THREE.Color();
    for (let i = 0; i < binsA.count; i++) {
      binsA.getColorAt(i, c);
      seen.add(c.getHexString());
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});

describe('DETAIL ROUND 5 — house meter boxes', () => {
  const build = (data: CityData) => buildLandscape(data, proj, [], new SpatialGrid<XZ[]>(25), []);
  const houses = (ids: string[], height = 6) =>
    ids.map((id, i) => mkBuilding(id, -300 + i * 60, -200 + (i % 3) * 80, 10, 12, height));

  it('walled houses gain meter boxes within cap; hand pumps still build', () => {
    const { group } = build(mkCity({ buildings: houses(walledIds(12)) }));
    const meters = instByName(group, 'detail-meter-boxes');
    expect(meters).toBeDefined();
    expect(meters!.count).toBeGreaterThan(0);
    expect(meters!.count).toBeLessThanOrEqual(MAX_METER_BOXES * 2); // cabinet + conduit per house
    const pumps = instByName(group, 'detail-hand-pumps');
    expect(pumps).toBeDefined();
    expect(pumps!.count).toBeGreaterThan(0);
  });

  it('meter boxes sit outside the house footprint (no overlap into buildings)', () => {
    const buildings = houses(walledIds(8));
    const { group } = build(mkCity({ buildings }));
    const meters = instByName(group, 'detail-meter-boxes')!;
    const rings = buildings.map((b) => b.polygon[0].map((p) => proj.project(p)));
    const m = new THREE.Matrix4();
    for (let i = 0; i < meters.count; i++) {
      meters.getMatrixAt(i, m);
      const x = m.elements[12], z = m.elements[14];
      for (const ring of rings) {
        const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
        const inHouse = x > Math.min(...xs) + 0.05 && x < Math.max(...xs) - 0.05 && z > Math.min(...zs) + 0.05 && z < Math.max(...zs) - 0.05;
        expect(inHouse).toBe(false);
      }
    }
  });

  it('meter boxes are deterministic and absent for tall buildings', () => {
    const data = mkCity({ buildings: houses(walledIds(8)) });
    const a = instByName(build(data).group, 'detail-meter-boxes')!;
    const b = instByName(build(data).group, 'detail-meter-boxes')!;
    expect(a.count).toBe(b.count);
    expect(Array.from(a.instanceMatrix.array)).toEqual(Array.from(b.instanceMatrix.array));
    const tall = build(mkCity({ buildings: houses(walledIds(6), 20) }));
    expect(instByName(tall.group, 'detail-meter-boxes')).toBeUndefined();
  });
});

describe('DETAIL ROUND 5 — real-mode crown trim', () => {
  it('real crown is 111 tris (R91 interior cull, was 180), still finer than the 19-tri stylised crown', () => {
    // Realism Round 7: stylised crown 36→23 (interior-face cull); the
    // real-mode crown itself is untouched at 180.
    expect(tris(realCrownGeometry())).toBe(111); // ROUND 91 buried-face cull
  });
});
