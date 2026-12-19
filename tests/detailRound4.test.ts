import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Traffic, applyTint, parkedCarGeometry, vehicleGeometry, walkerGeometry } from '../src/scene/traffic';
import { VEHICLE_KINDS, kindMix } from '../src/scene/trafficModel';
import { buildStreetDetails, isScooterAt, parkedVariantFor, positionHash, scooterGeometry } from '../src/scene/streetDetails';
import { HAIR_COLOURS, SKIN_TONES, bodyScaleFor, hairColourFor, phaseFor, skinToneFor } from '../src/scene/people';
import { classifyParts } from '../src/scene/humanModel';
import type { RoadPath } from '../src/scene/roads';
import type { RoadClass } from '../src/data/types';

const tris = (g: THREE.BufferGeometry) => (g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count) / 3;

function path(id: string, pts: [number, number][], cls: RoadClass = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}

const FIXTURE_PATHS = [
  path('r4/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('r4/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('r4/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
  path('r4/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];

function dispose(t: Traffic) {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
}

describe('Detail Round 4 — vehicle geometry budgets', () => {
  it('per-kind triangle counts (Round 4 additions inside the same meshes)', () => {
    // Animation Round 2 re-pin: every kind gained real spinning wheels
    // (2 wheels × 32 tris for moto/bicycle, 4 × 32 for the rest) and lost
    // its raised underbody slab — geometry grew, draw calls did not.
    // Vehicle Round 1 re-pin: side wheels keep only the outer cap
    // (24 tris; centre-line wheels keep both caps at 32), plates and the
    // bus destination board became 2-tri quads, and the savings fund
    // bumpers + mirrors (car/bus/truck), a tempu front bumper and a moto
    // headlight lens — net −8..+8 tris per kind, draw calls unchanged.
    // Vehicle Completion re-pin: moto +8 (crossed-quad mirrors), car
    // (sedan variant) +24 (mirror fins + interior: dash, 2 seats,
    // steering fin, rearview quad), bus +32 (seat benches + driver
    // interior, mirrors became fins), truck +24 (cab interior, mirrors
    // became fins), bicycle −16 (6-segment wheels), tempu −2 (Bajaj RE
    // reshape: cowl/windshield/roof/bench, 6-seg rear wheels).
    // REALISM ROUND 90 re-pin: lofted bodies/glasshouse/roof, arch
    // openings, dished wheels, mirror/lamp housings, door plates
    // (moto/tempu far LOD keeps the pre-R90 counts beyond 50 m).
    // Realism Round 6 re-pin: moto −16 (6-segment wheels, Part A) +2
    // (contact-shadow quad, Part B); truck +2 (contact quad); bicycle
    // +10 (rider hair cap + contact quad); tempu −8 (6-seg front wheel)
    // +26 (3 hair caps + contact quad). Car/bus net 0 (−2 sealed
    // underbody top, +2 contact quad).
    expect(tris(vehicleGeometry('moto'))).toBe(396); // 134 − 16 wheels − 12 leg fins + 2 quad (Realism R6)
    // Vehicle Round 2 re-pin: car +4 (shark-fin antenna, crossed quads),
    // bus +10 (roof AC pod), truck +14 (exhaust stack + antenna fin),
    // tempu −24 (canopy posts became crossed-quad fins). Net across the
    // demo's shown traffic is negative (tempu is the second-commonest kind).
    // Realism Round 7 re-pin (Part A): car/bus/truck wheel caps 8→6 segs
    // (band stays 8; fragment circle-clip keeps caps round) — −2 tris ×
    // 4 side wheels = −8 per kind. Moto/bicycle/tempu already seg-6.
    expect(tris(vehicleGeometry('car'))).toBe(518); // sedan variant + door panel (Completion R3) − 8 (R7 caps)
    expect(tris(vehicleGeometry('bus'))).toBe(528); // 188 + interior benches/driver seat − 8 (R7 caps)
    expect(tris(vehicleGeometry('truck'))).toBe(554); // 214 + 2 contact quad (Realism R6) − 8 (R7 caps)
    expect(tris(vehicleGeometry('bicycle'))).toBe(272); // 98 + 8 hair + 2 contact quad (Realism R6) + 8 rider arms − 12 leg fins (People Realism)
    expect(tris(vehicleGeometry('tempu'))).toBe(438); // 204 − 8 front wheel + 8 driver hair + 2 contact quad (Realism R6) + 8 driver arms + 8 passenger hair fins (People Realism)
  });

  it('parked car geometry is the R90 lean loft (344 tris)', () => {
    expect(tris(parkedCarGeometry())).toBe(344);
  });

  it('car plates are blank red (Nepal plates; no readable text invented)', () => {
    const g = vehicleGeometry('car');
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const red = new THREE.Color('#a52a2a');
    let found = 0;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - red.r) < 0.01 && Math.abs(col.getY(i) - red.g) < 0.01 && Math.abs(col.getZ(i) - red.b) < 0.01) found++;
    }
    expect(found).toBeGreaterThan(0);
  });

  it('tempu passengers use tint=2 clothing and skin-tone heads', () => {
    const g = vehicleGeometry('tempu', '#8a5a3b');
    const tint = g.getAttribute('tint') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const skin = new THREE.Color('#8a5a3b');
    let tint2 = 0, skinVerts = 0;
    for (let i = 0; i < tint.count; i++) {
      if (tint.getX(i) === 2) tint2++;
      if (Math.abs(col.getX(i) - skin.r) < 0.01 && Math.abs(col.getY(i) - skin.g) < 0.01) skinVerts++;
    }
    expect(tint2).toBeGreaterThan(0);
    expect(skinVerts).toBeGreaterThan(0);
  });
});

describe('Detail Round 4 — pedestrian geometry', () => {
  it('walker is 50 tris plain / 60 with backpack, with arms', () => {
    // Animation Round 2 re-pin: the trousers box is now two stacked boxes
    // (shin + thigh) so the limb shader can bend the knee (+10 tris).
    // Realism Round 6 re-pin: +8 hair cap, +4 contact-shadow disc.
    // People Realism Round re-pin: +8 forearm fins, +4 ponytail fin,
    // −4 sealed faces dropped (head top, upper-trouser top), sleeves
    // became crossed fins (−12), contact disc 4→2 tris, backpack fin
    // (−6) = net −6 plain / −12 bagged vs R6.
    // OVERHAUL PHASE 2 re-pin: +48 cast accessory-fin tris (114/118).
    expect(tris(walkerGeometry('#b07a52', false))).toBe(126); // R130 umbrella +12
    expect(tris(walkerGeometry('#b07a52', true))).toBe(130); // R130 umbrella +12
    const g = walkerGeometry('#b07a52', false);
    g.computeBoundingBox();
    // Arms widen the silhouette past the 0.46 m torso.
    expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeGreaterThan(0.55);
  });

  it('trousers carry tint=2, shirt/arms tint=1, head tint=0 in the skin colour', () => {
    const g = walkerGeometry('#8a5a3b', false);
    const tint = g.getAttribute('tint') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const skin = new THREE.Color('#8a5a3b');
    const seen = new Set<number>();
    let skinVerts = 0;
    for (let i = 0; i < tint.count; i++) {
      seen.add(tint.getX(i));
      if (Math.abs(col.getX(i) - skin.r) < 0.01 && Math.abs(col.getY(i) - skin.g) < 0.01) skinVerts++;
    }
    expect(seen).toEqual(new Set([0, 1, 2]));
    expect(skinVerts).toBeGreaterThan(0);
  });

  it('applyTint keeps tint 0/1 behaviour and adds the trouser branch', () => {
    const mat = applyTint(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const shader = { vertexShader: '#include <common>\n#include <color_vertex>', fragmentShader: '' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('attribute float tint;');
    expect(shader.vertexShader).toContain('clamp(tint, 0.0, 1.0)');
    expect(shader.vertexShader).toContain('tint > 1.5');
    mat.dispose();
  });
});

describe('Detail Round 4 — traffic fixture (densities and spawns unchanged)', () => {
  it('fixture counts equal the pre-Round-4 baseline', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    t.update(0.016);
    expect(t.stats.vehicles).toBe(203);
    expect(t.stats.people).toBe(53);
    expect(t.stats.byKind).toEqual({ moto: 135, car: 20, bus: 3, truck: 3, bicycle: 11, tempu: 31 });
    const bodies = Object.fromEntries([...t.bodies.entries()].map(([k, m]) => [k, m.count]));
    // Vehicle Completion re-pin: the 20 cars split across the four body
    // variants by spawn-index hash (densities unchanged: still 20 cars).
    // R100 re-pin: bus/truck/bicycle far meshes join the map (empty
    // with no focus/camera: all near, densities unchanged).
    expect(bodies).toEqual({ 'moto:0': 135, 'moto:0:far': 0, 'tempu:0:far': 0, 'tempu:1:far': 0, 'car:0:far': 0, // R90/R94 LOD far meshes (empty with no focus: all near)
       'bus:0:far': 0, 'truck:0:far': 0, 'bicycle:0:far': 0, 'bicycle:1:far': 0,
       'car:0': 6, 'car:1': 4, 'car:2': 5, 'car:3': 5, 'bus:0': 3, 'truck:0': 3, 'bicycle:0': 3, 'bicycle:1': 8, 'tempu:0': 14, 'tempu:1': 17 });
    expect(t.walkers.reduce((s, m) => s + (m ? m.count : 0), 0)).toBe(53);
    dispose(t);
  });

  it('backpack carriers are a minority share across 4 walker meshes', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    t.update(0.016);
    // R100 re-pin: 4 near + 4 far walker meshes (far empty here).
    expect(t.walkers).toHaveLength(8);
    const total = t.walkers.reduce((s, m) => s + (m ? m.count : 0), 0);
    const bagged = (t.walkers[1]?.count ?? 0) + (t.walkers[3]?.count ?? 0);
    expect(bagged).toBeGreaterThan(0);
    expect(bagged / total).toBeGreaterThan(0.1);
    expect(bagged / total).toBeLessThan(0.45);
    dispose(t);
  });

  it('construction is deterministic (identical stats and matrices)', () => {
    const a = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    const b = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    a.update(0.016);
    b.update(0.016);
    expect(JSON.stringify(a.stats)).toBe(JSON.stringify(b.stats));
    const ma = a.walkers.find((m) => m && m.count > 0)!;
    const mb = b.walkers.find((m) => m && m.count > 0)!;
    expect([...ma.instanceMatrix.array]).toEqual([...mb.instanceMatrix.array]);
    dispose(a);
    dispose(b);
  });

  it('spawn caps are respected', () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 10, 5, 'left');
    expect(t.stats.vehicles).toBeLessThanOrEqual(10);
    expect(t.stats.people).toBeLessThanOrEqual(5);
    dispose(t);
  });

  it('no emergency vehicles exist (verified character only)', () => {
    expect(VEHICLE_KINDS).toEqual(['moto', 'car', 'bus', 'truck', 'bicycle', 'tempu']);
    for (const cls of ['motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service'] as RoadClass[]) {
      const mix = kindMix(cls);
      expect(Object.keys(mix).sort()).toEqual([...VEHICLE_KINDS].sort());
      expect(Object.values(mix).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    }
  });
});

describe('Detail Round 4 — parked vehicles', () => {
  it('scooter geometry is 60 tris (QR2 trim, was 72)', () => {
    // Vehicle Round 1 re-pin: +12 for the grounding wheel-line box (the
    // step-through body floated ~0.18 m above the road).
    expect(tris(scooterGeometry())).toBe(158);
  });

  it('position hash helpers are deterministic and in range', () => {
    for (let x = -500; x <= 500; x += 37) {
      for (let z = -500; z <= 500; z += 41) {
        const h = positionHash(x, z);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(1);
        expect(positionHash(x, z)).toBe(h);
        expect(isScooterAt(x, z)).toBe(h < 0.4);
        // Completion Round 3: parked-car body variant (0..3) replaces
        // the old fake scale variety.
        const v = parkedVariantFor(x, z);
        expect([0, 1, 2, 3]).toContain(v);
        expect(parkedVariantFor(x, z)).toBe(v);
      }
    }
    let scooters = 0, n = 0;
    for (let x = -1000; x <= 1000; x += 13) for (let z = -1000; z <= 1000; z += 17) { n++; if (isScooterAt(x, z)) scooters++; }
    expect(scooters / n).toBeGreaterThan(0.3);
    expect(scooters / n).toBeLessThan(0.5);
  });

  it('street-details fixture: counts and positions preserved, scooters split out', () => {
    const g = buildStreetDetails(FIXTURE_PATHS, [
      { x: 10, z: 6, yaw: 0.3, seed: 42, food: true },
      { x: -40, z: 86, yaw: -0.2, seed: 7 },
    ]);
    const byName = new Map<string, THREE.InstancedMesh>();
    g.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) byName.set(m.name, m);
    });
    // Completion Round 3: parked cars split across four variant meshes;
    // the total and every placement are the pre-Round-4 baseline.
    const carMeshes = ['detail-parked-cars', 'detail-parked-cars-pickup', 'detail-parked-cars-suv', 'detail-parked-cars-van']
      .map((n) => byName.get(n)).filter((m): m is THREE.InstancedMesh => !!m);
    const bikes = byName.get('detail-parked-bikes')!;
    const scooters = byName.get('detail-parked-scooters')!;
    expect(carMeshes.reduce((a, m) => a + m.count, 0)).toBe(36); // pre-Round-4 baseline
    expect(bikes.count + scooters.count).toBe(21); // pre-Round-4 baseline
    expect(scooters.count).toBeGreaterThan(0);
    expect(bikes.count).toBeGreaterThan(0);
    const posOf = (m: THREE.InstancedMesh, i: number) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(m.instanceMatrix.array as unknown as number[], i * 16));
    // The baseline first car position survives in one of the variant meshes.
    const carPos: [number, number][] = [];
    for (const m of carMeshes) for (let i = 0; i < m.count; i++) { const p = posOf(m, i); carPos.push([p.x, p.z]); }
    expect(carPos.some(([x, z]) => Math.abs(x + 219.5) < 0.1 && Math.abs(z - 4.95) < 0.1)).toBe(true);
    // The baseline first bike position survives in one of the two meshes.
    const all: [number, number][] = [];
    for (const m of [bikes, scooters]) for (let i = 0; i < m.count; i++) { const p = posOf(m, i); all.push([p.x, p.z]); }
    expect(all.some(([x, z]) => Math.abs(x + 282.5) < 0.1 && Math.abs(z - 5.55) < 0.1)).toBe(true);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
    });
  });
});

describe('Detail Round 4 — GLTF cast variety helpers', () => {
  it('skin/hair/phase/scale helpers are deterministic and in range', () => {
    for (let s = 0; s < 10; s += 0.37) {
      expect(SKIN_TONES).toContain(skinToneFor(s));
      expect(HAIR_COLOURS).toContain(hairColourFor(s));
      expect(skinToneFor(s)).toBe(skinToneFor(s));
      expect(phaseFor(s)).toBeGreaterThanOrEqual(0);
      expect(phaseFor(s)).toBeLessThan(1.33);
      const [w, h] = bodyScaleFor(s);
      expect(w).toBeGreaterThanOrEqual(0.94);
      expect(w).toBeLessThanOrEqual(1.06);
      expect(h).toBeGreaterThanOrEqual(0.95);
      expect(h).toBeLessThanOrEqual(1.05);
    }
  });

  it('all skin tones occur; hair is biased dark with a grey tail', () => {
    const skins = new Set<string>();
    let dark = 0, grey = 0;
    for (let i = 0; i < 2000; i++) {
      const s = (i * 0.6180339887) % 10;
      skins.add(skinToneFor(s));
      const idx = HAIR_COLOURS.indexOf(hairColourFor(s));
      if (idx <= 3) dark++; else grey++;
    }
    expect(skins.size).toBe(SKIN_TONES.length);
    expect(dark).toBeGreaterThan(grey);
    expect(grey).toBeGreaterThan(0);
  });

  it('classifyParts records skin/hair materials and keeps clothing bands', () => {
    const scene = new THREE.Group();
    const mk = (name: string, y: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4).translate(0, y, 0), new THREE.MeshStandardMaterial({ name }));
      scene.add(mesh);
    };
    mk('Skin', 1.6);
    mk('Hair', 1.7);
    mk('Moustache', 1.55);
    mk('Shirt', 1.2); // band ~0.67 -> top
    mk('Pants', 0.5); // band ~0.28 -> trousers
    const { parts, skin, hair } = classifyParts(scene, 1.8);
    expect(skin.has('Skin')).toBe(true);
    expect(hair.has('Hair')).toBe(true);
    expect(hair.has('Moustache')).toBe(true);
    expect(parts.get('Shirt')).toBe('top');
    expect(parts.get('Pants')).toBe('trousers');
    expect(parts.has('Skin')).toBe(false);
    expect(parts.has('Hair')).toBe(false);
  });
});
