// Completion Round 3 (2026-12-02): every remaining fixable gap from the
// "built them all" list, pinned item by item:
//   1. parked-car body variants (sedan/pickup/SUV/microvan)
//   2. rounder wheels (cap scale + fragment circle-clip, 0 extra tris)
//   3. wider offline snapshot tiles (merge dedupe + centre preservation)
//   4. finer near glass (interleaved-gradient dither + near-clear pane)
//   5. moto/tempu graze fix (1800-frame zero plan-view overlap)
//   6. opening doors (kerb-parked cars only; parked street cars closed)
//   7. peak-hour draw-radius tiering (noon radius unchanged)
//   8. remaining estimated heights (0 resolved — pinned honestly)
//   9. Park A verified POI anchor (rectangle still gated out by road data)
//  10. CI tile budget (workflow file, not testable here)
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mergeSnapshotTiles } from '../src/data/snapshotMerge';
import type { CityData, LngLat } from '../src/data/types';
import { LocalProjection } from '../src/geo/projection';
import { mahendraParkAnchors, mahendraParksZone } from '../src/scene/mahendraParks';
import type { RoadPath } from '../src/scene/roads';
import {
  Traffic, WHEEL_R, applyTint, applyVehicleDetail, carVariantGeometry, cullRadiusFor,
  parkedVariantGeometry, vehicleGeometry,
} from '../src/scene/traffic';
import type { VehicleKind } from '../src/scene/trafficModel';
import { parkedVariantFor } from '../src/scene/streetDetails';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

function path(id: string, pts: [number, number][], cls: 'primary' | 'secondary' | 'tertiary' | 'residential' = 'residential', width = 6.6): RoadPath {
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { road: { id, cls, width, lanes: 2, oneway: false, bridge: false, tunnel: false }, pts, heights: pts.map(() => 0), dist, length: dist[dist.length - 1] } as RoadPath;
}
const FIXTURE_PATHS = [
  path('vc/a', [[-300, 0], [0, 0], [300, 0]], 'primary', 12),
  path('vc/b', [[-300, 80], [0, 80], [300, 80]], 'tertiary', 8),
  path('vc/c', [[-300, 160], [0, 160], [300, 160]], 'residential', 6.6),
  path('vc/d', [[0, -200], [0, 0], [0, 200]], 'secondary', 10),
];
const dispose = (t: Traffic) => {
  t.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((v) => v.dispose());
  });
};

describe('Completion R3 — parked-car variants (item 1)', () => {
  it('variant tri counts pinned; dims inside the moving-variant class ranges', () => {
    expect(tris(parkedVariantGeometry(0))).toBe(344); // original sedan
    expect(tris(parkedVariantGeometry(1))).toBe(394); // pickup: body+cab+roof+2 bed walls+tailgate+slab
    expect(tris(parkedVariantGeometry(2))).toBe(344); // SUV
    expect(tris(parkedVariantGeometry(3))).toBe(344); // microvan
    const dims = (g: THREE.BufferGeometry) => {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      return { w: b.max.x - b.min.x, h: b.max.y - b.min.y, l: b.max.z - b.min.z, minY: b.min.y };
    };
    const d0 = dims(parkedVariantGeometry(0));
    expect(d0.l).toBeCloseTo(4.3, 1);
    expect(d0.minY).toBeCloseTo(0, 3);
    const d1 = dims(parkedVariantGeometry(1));
    expect(d1.l).toBeCloseTo(4.6, 1); // matches moving pickup
    expect(d1.h).toBeGreaterThan(1.6);
    expect(d1.h).toBeLessThan(1.75);
    const d2 = dims(parkedVariantGeometry(2));
    expect(d2.l).toBeCloseTo(4.56, 1);
    expect(d2.h).toBeGreaterThan(1.7);
    const d3 = dims(parkedVariantGeometry(3));
    expect(d3.l).toBeCloseTo(4.4, 1);
    expect(d3.h).toBeGreaterThan(1.65);
    // Parked variants carry no door panels (tag 7) and no wheels (4/5).
    for (let v = 0; v < 4; v++) {
      const limb = parkedVariantGeometry(v).getAttribute('limb') as THREE.BufferAttribute;
      for (let i = 0; i < limb.count; i++) expect([0]).toContain(limb.getX(i));
    }
  });

  it('parkedVariantFor is deterministic with the ~40/20/25/15 mix', () => {
    const counts = [0, 0, 0, 0];
    let n = 0;
    for (let x = -1000; x <= 1000; x += 7) {
      for (let z = -1000; z <= 1000; z += 11) {
        const v = parkedVariantFor(x, z);
        expect(parkedVariantFor(x, z)).toBe(v);
        counts[v]++;
        n++;
      }
    }
    expect(counts[0] / n).toBeGreaterThan(0.34);
    expect(counts[0] / n).toBeLessThan(0.46);
    expect(counts[1] / n).toBeGreaterThan(0.14);
    expect(counts[1] / n).toBeLessThan(0.26);
    expect(counts[2] / n).toBeGreaterThan(0.19);
    expect(counts[2] / n).toBeLessThan(0.31);
    expect(counts[3] / n).toBeGreaterThan(0.09);
    expect(counts[3] / n).toBeLessThan(0.21);
  });
});

describe('Completion R3 — rounder wheels + finer glass (items 2, 4)', () => {
  it('wheel caps are circle-scaled; band radius exact; tyres touch y=0', () => {
    for (const kind of ['moto', 'car', 'bus', 'truck', 'bicycle', 'tempu'] as VehicleKind[]) {
      const g = vehicleGeometry(kind);
      g.computeBoundingBox();
      expect(Math.abs(g.boundingBox!.min.y), `${kind} ground contact`).toBeLessThan(0.002);
      const limb = g.getAttribute('limb') as THREE.BufferAttribute;
      const pivot = g.getAttribute('pivot') as THREE.BufferAttribute;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const nor = g.getAttribute('normal') as THREE.BufferAttribute;
      const r = WHEEL_R[kind];
      let bandMax = 0, capMax = 0;
      for (let i = 0; i < limb.count; i++) {
        const tag = limb.getX(i);
        if (tag !== 4 && tag !== 5) continue;
        const rad = Math.hypot(pos.getY(i) - pivot.getX(i), pos.getZ(i) - pivot.getY(i));
        if (Math.abs(nor.getX(i)) > 0.5) capMax = Math.max(capMax, rad);
        else bandMax = Math.max(bandMax, rad);
      }
      expect(bandMax, `${kind} band`).toBeCloseTo(r, 2);
      // Caps scaled so flats sit on the circle: rim verts reach r/cos(π/seg).
      expect(capMax, `${kind} cap`).toBeGreaterThan(r * 1.05);
      expect(capMax, `${kind} cap`).toBeLessThanOrEqual(r / Math.cos(Math.PI / 6) + 0.005);
      g.dispose();
    }
  });

  it('detail shader carries the circle-clip and the near-clear glass dither', () => {
    const fakeShader = () => ({
      vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\nvoid main() {}\n#include <dithering_fragment>',
      uniforms: {} as Record<string, unknown>,
    });
    const compile = (mat: THREE.Material) => {
      const s = fakeShader();
      mat.onBeforeCompile(s as never, undefined as never);
      return s;
    };
    const moving = compile(applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', true)).fragmentShader;
    expect(moving).toContain('if (rad >'); // circle-clip discard (bound baked as a number)
    expect(moving).toContain('discard;');
    expect(moving).toContain('52.9829189'); // interleaved-gradient dither
    expect(moving).toContain('vehNear'); // near-clear pane factor
    const parked = compile(applyVehicleDetail(applyTint(new THREE.MeshLambertMaterial({ vertexColors: true })), 'car', false)).fragmentShader;
    expect(parked).not.toContain('vehSee'); // parked glass stays opaque
  });
});

describe('Completion R3 — graze fix + doors + tiering (items 5, 6, 7)', () => {
  const LEN: Record<VehicleKind, number> = { moto: 1.9, car: 4.3, bus: 11, truck: 7.5, bicycle: 1.7, tempu: 2.5 };
  const WID: Record<VehicleKind, number> = { moto: 0.46, car: 1.9, bus: 2.52, truck: 2.5, bicycle: 0.42, tempu: 1.35 };

  it('zero plan-view body intersections over 1800 frames (incl. spawn)', { timeout: 60000 }, () => {
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    let worst = 0;
    for (let f = 0; f < 1800; f++) {
      t.update(1 / 60);
      const vs = t.debugVehicles().filter((v) => v.fade >= 0.3);
      const groups = new Map<string, typeof vs>();
      for (const v of vs) {
        const k = `${v.path}:${v.dir}`;
        const arr = groups.get(k) ?? [];
        arr.push(v);
        groups.set(k, arr);
      }
      for (const arr of groups.values()) {
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            const a = arr[i], b = arr[j];
            const ds = Math.abs(b.dir * b.d - a.dir * a.d);
            const halfLens = (LEN[a.kind] + LEN[b.kind]) / 2;
            if (ds >= halfLens) continue;
            const dLat = Math.abs(a.lateral - b.lateral);
            const bodyBand = (WID[a.kind] + WID[b.kind]) / 2;
            if (dLat >= bodyBand) continue;
            worst = Math.max(worst, Math.min(halfLens - ds, bodyBand - dLat));
          }
        }
      }
    }
    expect(worst).toBe(0);
    dispose(t);
  });

  it('doors open only while kerb-parked; door panels exist on cars only', { timeout: 60000 }, () => {
    // Geometry: tag 7 (door) on every car variant, on no other kind.
    for (let v = 0; v < 4; v++) {
      const limb = carVariantGeometry(v).getAttribute('limb') as THREE.BufferAttribute;
      let doors = 0;
      for (let i = 0; i < limb.count; i++) if (limb.getX(i) === 7) doors++;
      expect(doors, `variant ${v} door verts`).toBeGreaterThan(0);
    }
    for (const kind of ['moto', 'bus', 'truck', 'bicycle', 'tempu'] as VehicleKind[]) {
      const limb = vehicleGeometry(kind).getAttribute('limb') as THREE.BufferAttribute;
      for (let i = 0; i < limb.count; i++) expect(limb.getX(i)).not.toBe(7);
    }
    // Behaviour: over 120 s of traffic, door > 0 only for cars in
    // parkState 2 (first park attempts start at nextParkAt ≥ 25 s).
    const t = new Traffic(FIXTURE_PATHS, [], [], 2400, 700, 'left');
    let sawOpen = false;
    for (let f = 0; f < 7200; f++) {
      t.update(1 / 60);
      for (const v of t.debugVehicles()) {
        if (v.door > 0.01) {
          expect(v.kind).toBe('car');
          expect(v.park).toBe(2);
          sawOpen = true;
        }
        if (v.kind !== 'car') expect(v.door).toBe(0);
      }
    }
    expect(sawOpen).toBe(true);
    dispose(t);
  });

  it('cullRadiusFor: noon radius unchanged, peak shrinks, floor holds', () => {
    expect(cullRadiusFor(705)).toBe(220); // noon bench density
    expect(cullRadiusFor(750)).toBe(220);
    // REALISM COMPLETION re-pin: curve steepened (exponent 0.6,
    // floor 0.5) so peak shrinks further; noon values unchanged.
    expect(cullRadiusFor(1414)).toBeCloseTo(150.4, 0); // 17:48 peak
    expect(cullRadiusFor(100000)).toBeCloseTo(110, 0); // floor 0.5×
    expect(cullRadiusFor(0)).toBe(220);
  });
});

describe('Completion R3 — snapshot tiles + Park A + heights (items 3, 8, 9)', () => {
  const snap = JSON.parse(readFileSync('public/snapshots/bhimdatta.json', 'utf8')) as CityData;
  const manifest = JSON.parse(readFileSync('public/snapshots/index.json', 'utf8')) as { id: string; tiles?: { id: string; bbox: CityData['bbox'] }[] }[];
  const entry = manifest.find((m) => m.id === 'bhimdatta')!;

  it('manifest lists 8 neighbour tiles; generated tiles share no building with centre or each other', () => {
    expect(entry.tiles).toHaveLength(8);
    const centreIds = new Set(snap.buildings.map((b) => b.id));
    const seen = new Set<string>();
    const centroid = (ring: LngLat[]): LngLat =>
      ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length] as LngLat, [0, 0] as LngLat);
    let tileBuildings = 0;
    for (const t of entry.tiles!) {
      const tile = JSON.parse(readFileSync(`public/snapshots/bhimdatta-tiles/${t.id}.json`, 'utf8')) as CityData;
      // Tile files round coordinates to 6 dp; manifest cores carry raw
      // float arithmetic — compare at 6 dp.
      const r6 = (b: CityData['bbox']) => ({ south: +b.south.toFixed(6), west: +b.west.toFixed(6), north: +b.north.toFixed(6), east: +b.east.toFixed(6) });
      expect(r6(tile.bbox)).toEqual(r6(t.bbox));
      for (const b of tile.buildings) {
        expect(centreIds.has(b.id), `${b.id} also in centre`).toBe(false);
        expect(seen.has(b.id), `${b.id} in two tiles`).toBe(false);
        seen.add(b.id);
        const c = centroid(b.polygon[0]);
        expect(c[0]).toBeGreaterThanOrEqual(t.bbox.west);
        expect(c[0]).toBeLessThan(t.bbox.east);
        expect(c[1]).toBeGreaterThanOrEqual(t.bbox.south);
        expect(c[1]).toBeLessThan(t.bbox.north);
        tileBuildings++;
      }
    }
    expect(tileBuildings).toBeGreaterThan(9000);
  });

  it('merge: base wins, ids dedupe, union bbox, centre trees preserved', () => {
    const tiles = entry.tiles!.map((t) => JSON.parse(readFileSync(`public/snapshots/bhimdatta-tiles/${t.id}.json`, 'utf8')) as CityData);
    const merged = mergeSnapshotTiles(snap, tiles);
    expect(merged.buildings.length).toBe(snap.buildings.length + tiles.reduce((a, t) => a + t.buildings.length, 0));
    expect(new Set(merged.buildings.map((b) => b.id)).size).toBe(merged.buildings.length);
    expect(new Set(merged.roads.map((r) => r.id)).size).toBe(merged.roads.length);
    expect(JSON.stringify(merged.trees.slice(0, snap.trees.length))).toBe(JSON.stringify(snap.trees));
    expect(merged.bbox).toEqual({ south: 28.9532, west: 80.1657, north: 28.9748, east: 80.1903 });
    // Merging nothing returns the base untouched.
    expect(mergeSnapshotTiles(snap, [])).toBe(snap);
  });

  it('height sources pinned: 0 of 464 heuristic resolved by any live source', () => {
    const counts = snap.buildings.reduce((m: Record<string, number>, b) => ((m[b.heightSource] = (m[b.heightSource] ?? 0) + 1), m), {});
    expect(counts).toEqual({ gob: 1360, heuristic: 464, osm: 2 });
  });

  it('Park A: verified POI anchors; rectangle still gated out by road data (honest partial)', () => {
    const poi = snap.pois.find((p) => p.id === 'verified/mah006-statue-park');
    expect(poi).toBeTruthy();
    expect(poi!.name).toBe('Mahendra Statue Park');
    expect(poi!.pos[0]).toBeCloseTo(80.1817179, 5);
    expect(poi!.pos[1]).toBeCloseTo(28.9674375, 5);
    const proj = new LocalProjection(snap.bbox);
    const anchors = mahendraParkAnchors(snap, proj);
    expect(anchors.statuePark).not.toBeNull();
    // The bounding-road rectangle would be ~12.8 m wide (west lane is
    // ~4 m from the pin) — below MAH-006's 15 m sanity gate, so no
    // rectangle derives and nothing is invented. If road data improves,
    // this pin flips and the layout builds automatically.
    const zone = mahendraParksZone(snap, proj, anchors);
    expect(zone?.statue ?? null).toBeNull();
  });
});
