// RETIRED (Map Completion Round, user decision 2026-12-02): this hand-built
// "Central Park" conflated two real parks (MAH-006 verification 2026-11-30:
// no place called Central Park exists in Mahendranagar; the pool/star/temple
// features match neither real park). The manual snapshot features that gated
// this module (manual/star-plaza etc.) were removed from the data, so nothing
// here renders anymore — the real triangular Campus Rd park is built from
// data by mahendraParks.ts (MAH-006) in every mode. The code is retained
// (inert) for reference; do not re-add manual park features to revive it.
//
// Central Park (Mahendranagar) — hand-built 3D dressing for the Bhimdatta
// snapshot, from the owner's measured spec: satellite measurements (z20/z21),
// Street View heights and ground photos (2026-11-29). Everything here is
// gated on the snapshot's own manual features, so other cities are untouched.
//
// In data (not here): paths, trees, pool/plaza/plot areas, the monument and
// memorial base blocks, the gate building, temple and NW building.
// Here: boundary wall + railings + gates, pool structure, obelisk, star
// inset, memorial dressing, fence posts, benches, shrubs, roses, palms,
// painted north-row trunks and the play area. Still open (owner to pin):
// the water tank and the light-green toilet — deliberately absent.
import * as THREE from 'three';
import type { CityData } from '../data/types';
import { pointInRing, type LocalProjection } from '../geo/projection';
import { flatPolygon, MeshBuilder, sampleAlong, type XZ } from './geometry';
import { buildParkDetails } from './parkDetails';
import { patchGroundTone, patchParkStone, patchWaterGlint } from './visualPatches';

type P = [number, number]; // lon, lat

const WALL_BASE = '#3f9c90'; // weathered turquoise
const RAIL = '#1d1f24'; // black metal
const GATE_BLUE = '#2470d8';
const BOWL_BLUE = '#a8d4f0';
const RIM = '#cfd4d6';
const TILE_BLUE = '#3f7f9e'; // pool coping tiles
const COPING = '#c4beb2'; // wall-top coping stones
const POOL_DARK = '#2e4a55';
const POOL_DISC = '#f4f6f6';
const CREAM = '#ece5d3';
const GREY_DARK = '#8a8d90';
const PLATFORM = '#c9c9c4';
const NICHE = '#2b2b2b';
const STAR_DARK = '#6b6250';
const SALMON = '#e8a0a8';
const PED_PINK = '#c44f68';
const PLAQUE = '#f5f2ea';
const BRONZE = '#3a3a40';
const GARLAND = '#e8912d';
const RED = '#c03a30';
const RED_BAND = '#b8452f';
const TRUNK_WHITE = '#e8e6df';
const BAND_ORANGE = '#d4622a';
const MINT = '#bfe3c8';
const MINT_DARK = '#7d8a80';
const SAND = '#d9c49a';
const WOOD = '#8a5a34';
const POST = '#6b6f66';
const WIRE = '#888c84';
const SHRUB = '#3e7d32';

const GATE_EAST: P = [80.1784, 28.96245];
const GATE_WEST: P = [80.17794, 28.9624];
const PLAY_SPOT: P = [80.178822, 28.96361]; // NE lawn, approximate (owner to confirm)

function ringXZ(data: CityData, proj: LocalProjection, pred: (a: CityData['areas'][number]) => boolean): XZ[] | null {
  const a = data.areas.find(pred);
  if (!a) return null;
  return a.polygon[0].map((p) => proj.project(p));
}
function centroid(xz: XZ[]): XZ {
  let x = 0, z = 0;
  for (const p of xz) { x += p[0]; z += p[1]; }
  return [x / xz.length, z / xz.length];
}

/**
 * The Central Park boundary ring in world XZ, or null when this dataset is
 * not the Bhimdatta snapshot (the hand-built park only exists there). Same
 * identification as buildCentralPark: the park-kind area in data carrying
 * the measured manual features. Defines the park's surroundings band for
 * landscape.ts (mature street trees) and streetDetails.ts (park-edge
 * benches/bins) — computed from the actual ring, never hardcoded coords.
 */
export function centralParkRing(data: CityData, proj: LocalProjection): XZ[] | null {
  if (!data.areas.some((a) => a.id === 'manual/star-plaza')) return null;
  return ringXZ(data, proj, (a) => a.kind === 'park');
}

/** Shortest distance from a point to a polygon ring's edges (metres), with the nearest point. */
export function nearestOnRing(x: number, z: number, ring: XZ[]): { d: number; x: number; z: number } {
  let best = Infinity, bx = ring[0][0], bz = ring[0][1];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [cx, cz] = ring[(i + 1) % ring.length];
    const dx = cx - ax, dz = cz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  return { d: best, x: bx, z: bz };
}

/** Axis box in the builder, rotated around Y by `rot` (radians). */
function box(b: MeshBuilder, cx: number, cy: number, cz: number, w: number, h: number, d: number, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const hw = w / 2, hd = d / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  const corner = (lx: number, lz: number) => ({ x: cx + lx * c - lz * s, z: cz + lx * s + lz * c });
  const A = corner(-hw, -hd), B = corner(hw, -hd), C = corner(hw, hd), D = corner(-hw, hd);
  const t = (p: { x: number; z: number }, y: number) => ({ x: p.x, y, z: p.z });
  b.quad(t(D, y1), t(C, y1), t(B, y1), t(A, y1)); // top
  b.quad(t(A, y0), t(B, y0), t(C, y0), t(D, y0)); // bottom
  b.quad(t(B, y0), t(B, y1), t(C, y1), t(C, y0));
  b.quad(t(C, y0), t(C, y1), t(D, y1), t(D, y0));
  b.quad(t(D, y0), t(D, y1), t(A, y1), t(A, y0));
  b.quad(t(A, y0), t(A, y1), t(B, y1), t(B, y0));
}

/** Vertical prism (n-gon) in the builder; optional taper (top radius factor). */
function prism(b: MeshBuilder, cx: number, cz: number, r: number, y0: number, y1: number, n = 8, taper = 1, rot = 0) {
  const pt = (i: number, rScale: number, y: number) => {
    const a = rot + (i / n) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r * rScale, y, z: cz + Math.sin(a) * r * rScale };
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(pt(i, 1, y0), pt(j, 1, y0), pt(j, taper, y1), pt(i, taper, y1));
    b.tri({ x: cx, y: y1, z: cz }, pt(i, taper, y1), pt(j, taper, y1));
  }
}

/** One palm as builder geometry around the origin (trunk base at 0,0,0). */
function palmGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  // Leaning trunk: three stacked, slightly offset segments.
  let x = 0, z = 0, y = 0;
  for (let i = 0; i < 3; i++) {
    b.setColor('#8a6a48');
    box(b, x, y + 1.1, z, 0.34 - i * 0.05, 2.2, 0.34 - i * 0.05);
    x += 0.28; y += 2.05;
  }
  // Fronds: tapered leaves radiating and drooping from the crown.
  const greens = ['#4f9d3a', '#5cae45', '#3f8a35'];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const dx = Math.cos(a), dz = Math.sin(a);
    const tip = { x: x + dx * 3.1, y: y + 0.9, z: z + dz * 3.1 };
    const end = { x: x + dx * 3.9, y: y - 0.5, z: z + dz * 3.9 };
    const px = -dz * 0.34, pz = dx * 0.34;
    b.setColor(greens[i % 3]);
    b.tri({ x, y: y + 0.75, z }, { x: tip.x + px, y: tip.y, z: tip.z + pz }, { x: tip.x - px, y: tip.y, z: tip.z - pz });
    b.tri({ x: tip.x + px, y: tip.y, z: tip.z + pz }, { x: end.x, y: end.y, z: end.z }, { x: tip.x - px, y: tip.y, z: tip.z - pz });
  }
  return b.build();
}

/** One animated gate: two leaf pivots hinged at the bowl pillars. */
export interface GateAnim {
  centre: THREE.Object3D;
  pivots: { obj: THREE.Group; base: number; sign: number }[];
  state: number; // 0 closed, 1 fully open
  target: number;
}

export function buildCentralPark(data: CityData, proj: LocalProjection): THREE.Group | null {
  if (!data.areas.some((a) => a.id === 'manual/star-plaza')) return null;
  const parkRing = ringXZ(data, proj, (a) => a.kind === 'park');
  if (!parkRing) return null;
  const group = new THREE.Group();
  group.name = 'central-park';
  const solidProps:ParkCollider[]=[];group.userData.solidProps=solidProps;
  const solidBox=(x:number,z:number,width:number,depth:number,height:number,rot=0)=>{
    const c=Math.cos(rot),s=Math.sin(rot);
    solidProps.push({height,ring:[[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]].map(([lx,lz])=>new THREE.Vector2(x+lx*c-lz*s,z+lx*s+lz*c))});
  };
  const b = new MeshBuilder();
  const bb = new MeshBuilder(); // memorial bust, own polished-bronze material
  const centre = centroid(parkRing);
  const P2 = (p: P): XZ => proj.project(p);
  // Anchors handed to the Phase 4 dressing pass (parkDetails.ts).
  let poolA: { c: XZ; r: number } | null = null;
  let plazaA: { c: XZ; r: number } | null = null;
  let monC: XZ | null = null;
  let memC: XZ | null = null;
  const gateFramesList: { p: XZ; u: XZ }[] = [];

  // ---------- Boundary wall, railings, barbed wire, gates ----------
  const gates = [P2(GATE_EAST), P2(GATE_WEST)];
  // The data polygon is an unclosed triangle: close it, and snap each
  // gate to the nearest point ON an edge (a vertex snap put both gates
  // at the south apex, ~40-55 m from the real gates, and left the west
  // edge with no wall at all).
  const ring = [...parkRing, parkRing[0]];
  const gateOnRing = gates.map((g) => {
    let best: XZ = parkRing[0], bd = Infinity;
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], c = ring[i + 1];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const t = Math.max(0, Math.min(1, ((g[0] - a[0]) * dx + (g[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      const d = (px - g[0]) ** 2 + (pz - g[1]) ** 2;
      if (d < bd) { bd = d; best = [px, pz]; }
    }
    return best;
  });
  const nearGate = (x: number, z: number) => gateOnRing.some((g) => Math.hypot(x - g[0], z - g[1]) < 2.4);
  const edges: { pts: XZ[]; wire: boolean }[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], c = ring[i + 1];
    const [alon, alat] = proj.unproject(a[0], a[1]);
    const [clon, clat] = proj.unproject(c[0], c[1]);
    const [elon, elat] = proj.unproject(centre[0], centre[1]);
    const wire = (alon + clon) / 2 < elon && (alat + clat) / 2 < elat; // west / south-west stretch
    edges.push({ pts: [a, c], wire });
  }
  for (const e of edges) {
    sampleAlong(e.pts, 2.4, (x, z, dx, dz) => {
      if (nearGate(x, z)) return;
      const rot = Math.atan2(dz, dx);
      b.setColor(WALL_BASE);
      box(b, x, 0.45, z, 2.5, 0.9, 0.28, rot);
      b.setColor(COPING);
      box(b, x, 0.945, z, 2.5, 0.09, 0.38, rot); // coping stones capping the wall
      b.setColor(RAIL);
      box(b, x, 1.13, z, 2.5, 0.05, 0.05, rot);
      box(b, x, 1.42, z, 2.5, 0.05, 0.05, rot);
      box(b, x, 1.21, z, 0.09, 0.64, 0.09, rot);
      if (e.wire) {
        b.setColor(WIRE);
        box(b, x, 1.62, z, 2.5, 0.03, 0.03, rot);
        box(b, x, 1.74, z, 2.5, 0.03, 0.03, rot);
      }
    }, 1.2);
  }
  // Gates: blue bowl pillars + open-bar leaves on pivots (animated by
  // updateParkGates); red marker pillar at the west gate.
  // Weathered gate iron: warm-dark with a rust tint, matte from years of sun and rain.
  const leafMat = new THREE.MeshStandardMaterial({ color: '#201b16', roughness: .68, metalness: .35 });
  const gatesAnim: GateAnim[] = [];
  gateOnRing.forEach((g, gi) => {
    // Edge direction at the gate: use the nearest ring edge's direction.
    let dir: XZ = [1, 0], bd = Infinity;
    for (let i = 0; i < ring.length - 1; i++) {
      const mx = (ring[i][0] + ring[i + 1][0]) / 2, mz = (ring[i][1] + ring[i + 1][1]) / 2;
      const d = (mx - g[0]) ** 2 + (mz - g[1]) ** 2;
      if (d < bd) { bd = d; dir = [ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]]; }
    }
    const dl = Math.hypot(dir[0], dir[1]) || 1;
    const ux = dir[0] / dl, uz = dir[1] / dl;
    gateFramesList.push({ p: g, u: [ux, uz] });
    for (const s of [-1, 1]) {
      const px = g[0] + ux * s * 2.3, pz = g[1] + uz * s * 2.3;
      b.setColor(GATE_BLUE);
      prism(b, px, pz, 0.38, 0, 2.3, 10);
      b.setColor(BOWL_BLUE);
      prism(b, px, pz, 0.62, 2.3, 2.72, 10, 0.55);
      prism(b, px, pz, 0.34, 2.72, 2.86, 10, 1);
    }
    // Two bar leaves, each hinged at its pillar and reaching to the
    // centre of the opening: three rails + vertical bars, no panel.
    const marker = new THREE.Object3D();
    marker.position.set(g[0], 1, g[1]);
    group.add(marker);
    const pivots: GateAnim['pivots'] = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(g[0] + ux * s * 2.3, 0, g[1] + uz * s * 2.3);
      const dirToCentre: XZ = [-s * ux, -s * uz];
      const base = Math.atan2(-dirToCentre[1], dirToCentre[0]);
      const vel: XZ = [dirToCentre[1], -dirToCentre[0]];
      const inw: XZ = [centre[0] - g[0], centre[1] - g[1]];
      const sign = vel[0] * inw[0] + vel[1] * inw[1] >= 0 ? 1 : -1;
      const bar = (w: number, h: number, d: number, x: number, y: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), leafMat);
        m.position.set(x, y, 0); m.castShadow = true; pivot.add(m);
      };
      bar(2.09, .07, .055, 1.1, 1.31); bar(2.09, .07, .055, 1.1, .7); bar(2.09, .07, .055, 1.1, .1);
      for (let i = 0; i < 8; i++) bar(.05, 1.28, .05, .22 + i * .26, .7);
      bar(.07, 1.35, .07, 2.12, .7);
      pivot.rotation.y = base;
      group.add(pivot);
      pivots.push({ obj: pivot, base, sign });
    }
    gatesAnim.push({ centre: marker, pivots, state: 0, target: 0 });
    if (gi === 1) {
      const px = g[0] + ux * 5.2, pz = g[1] + uz * 5.2;
      b.setColor(RED);
      box(b, px, 2.25, pz, 0.5, 4.5, 0.5);
      b.setColor(PLAQUE);
      box(b, px, 3.45, pz, 0.54, 0.5, 0.54);
    }
  });

  // ---------- Gate aprons: paved entries from each gate to the street ----------
  // The ground right outside the gates is worn bare by feet. A plaza-paved
  // apron (plaza colour, so patchGroundTone gives it paver joints like the
  // star plaza) runs from the gate opening out to the nearest drivable
  // road's sidewalk edge. Gates that already open onto the street get none.
  {
    const drivable = data.roads
      .filter((r) => r.cls !== 'path')
      .map((r) => ({ w: r.width, pts: r.line.map((p) => proj.project(p)) }));
    for (const f of gateFramesList) {
      // Outward normal: perpendicular to the wall, away from the park centre.
      let nx = -f.u[1], nz = f.u[0];
      if (nx * (f.p[0] - centre[0]) + nz * (f.p[1] - centre[1]) < 0) { nx = -nx; nz = -nz; }
      // Nearest point on a drivable road centreline.
      let bd = Infinity, bw = 0, qx = 0, qz = 0;
      for (const r of drivable) {
        for (let i = 0; i + 1 < r.pts.length; i++) {
          const a = r.pts[i], c = r.pts[i + 1];
          const dx = c[0] - a[0], dz = c[1] - a[1];
          const t = Math.max(0, Math.min(1, ((f.p[0] - a[0]) * dx + (f.p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
          const px = a[0] + dx * t, pz = a[1] + dz * t;
          const d = Math.hypot(f.p[0] - px, f.p[1] - pz);
          if (d < bd) { bd = d; bw = r.w; qx = px; qz = pz; }
        }
      }
      if (!Number.isFinite(bd) || bd < 0.01) continue;
      // Apron direction: towards the road, but only when the road really is
      // outside the gate (dot with the outward normal clearly positive).
      const dirx = (qx - f.p[0]) / bd, dirz = (qz - f.p[1]) / bd;
      if (dirx * nx + dirz * nz < 0.3) continue;
      // Reach the sidewalk ribbon (2 m past the kerb) with a small overlap.
      const len = bd - (bw / 2 + 2) + 0.6;
      if (!(len > 1.2)) continue; // gate already opens onto the street
      const hw = 2.7; // half width: gate opening + pillars
      const quad: XZ[] = [
        [f.p[0] - f.u[0] * hw, f.p[1] - f.u[1] * hw],
        [f.p[0] + f.u[0] * hw, f.p[1] + f.u[1] * hw],
        [f.p[0] + f.u[0] * hw + dirx * len, f.p[1] + f.u[1] * hw + dirz * len],
        [f.p[0] - f.u[0] * hw + dirx * len, f.p[1] - f.u[1] * hw + dirz * len],
      ];
      const g = flatPolygon([quad], 0.03, '#e2d8c2');
      if (g) {
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
        patchGroundTone(mat); // paver joints, same as the star plaza
        const mesh = new THREE.Mesh(g, mat);
        mesh.renderOrder = -5;
        mesh.receiveShadow = true;
        mesh.name = 'park-gate-apron';
        group.add(mesh);
      }
    }
  }

  // ---------- Pool structure: rim, dark ring, raised white centre disc ----------
  const poolRing = ringXZ(data, proj, (a) => a.id === 'manual/park-pool');
  if (poolRing) {
    const [cx, cz] = centroid(poolRing);
    poolA = { c: [cx, cz], r: Math.max(4.1, ...poolRing.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) };
    b.setColor(RIM);
    prism(b, cx, cz, 4.1, 0, 0.34, 28);
    // Blue tile band on the rim's top edge (tiled pool coping).
    b.setColor(TILE_BLUE);
    prism(b, cx, cz, 4.1, 0.34, 0.38, 28);
    b.setColor(POOL_DARK);
    prism(b, cx, cz, 3.35, 0.38, 0.42, 28);
    b.setColor(POOL_DISC);
    prism(b, cx, cz, 1.75, 0, 0.62, 24);
    // Animated water surface over the dark pool floor, glinting like the
    // city water (shared patch; uTime already drives it).
    const waterMat = new THREE.MeshStandardMaterial({ color: '#3d8ab5', roughness: 0.12, metalness: 0.05 });
    patchWaterGlint(waterMat);
    const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(3.32, 28).rotateX(-Math.PI / 2), waterMat);
    waterDisc.position.set(cx, 0.425, cz);
    waterDisc.receiveShadow = true;
    waterDisc.name = 'park-pool-water';
    group.add(waterDisc);
  }

  // ---------- Obelisk on its stepped platform ----------
  const mon = data.buildings.find((x) => x.id === 'manual/monument');
  if (mon) {
    const mc = centroid(mon.polygon[0].map((p) => proj.project(p)));
    monC = mc;
    b.setColor(PLATFORM);
    box(b, mc[0], 0.09, mc[1], 7.2, 0.18, 7.2);
    box(b, mc[0], 0.34, mc[1], 6.0, 0.32, 6.0);
    // Low perimeter wall around the platform (present in
    // the ground photos; missing in the first build — park
    // audit, 29 Nov).
    box(b, mc[0], 0.175, mc[1] - 3.51, 7.2, 0.35, 0.18);
    box(b, mc[0], 0.175, mc[1] + 3.51, 7.2, 0.35, 0.18);
    box(b, mc[0] - 3.51, 0.175, mc[1], 0.18, 0.35, 7.2);
    box(b, mc[0] + 3.51, 0.175, mc[1], 0.18, 0.35, 7.2);
    // Tapered square pillar: grey lower section, cream above, dark niche, flat top. Total 12 m (estimate).
    const pillar = (y0: number, y1: number, r0: number, r1: number, color: string) => {
      const geo = new THREE.CylinderGeometry(r1, r0, y1 - y0, 4, 1).rotateY(Math.PI / 4).translate(mc[0], (y0 + y1) / 2, mc[1]);
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }));
      mesh.castShadow = true;
      group.add(mesh);
    };
    pillar(0.5, 3.0, 1.62, 1.42, GREY_DARK);
    pillar(3.0, 12.0, 1.42, 0.8, CREAM);
    b.setColor(NICHE);
    box(b, mc[0], 9.6, mc[1] + 0.72, 0.55, 0.95, 0.12);
  }

  // ---------- Star plaza: dark star inset on the pentagon ----------
  const plazaRing = ringXZ(data, proj, (a) => a.id === 'manual/star-plaza');
  if (plazaRing) {
    const [cx, cz] = centroid(plazaRing);
    plazaA = { c: [cx, cz], r: Math.max(3.1, ...plazaRing.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) };
    const star: XZ[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 3.1 : 1.25;
      star.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    const g = flatPolygon([star], 0.07, STAR_DARK);
    if (g) {
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }));
      mesh.renderOrder = -7;
      group.add(mesh);
    }
  }

  // ---------- Pink memorial: enclosure, pedestal dressing, bust ----------
  const mem = data.buildings.find((x) => x.id === 'manual/memorial');
  if (mem) {
    const [cx, cz] = centroid(mem.polygon[0].map((p) => proj.project(p)));
    memC = [cx, cz];
    b.setColor(SALMON);
    box(b, cx, 0.48, cz - 2.5, 5.2, 0.95, 0.18);
    box(b, cx, 0.48, cz + 2.5, 5.2, 0.95, 0.18);
    box(b, cx - 2.5, 0.48, cz, 0.18, 0.95, 5.2);
    box(b, cx + 2.5, 0.48, cz, 0.18, 0.95, 5.2);
    b.setColor(RAIL);
    box(b, cx, 1.32, cz - 2.5, 5.2, 0.05, 0.05);
    box(b, cx, 1.32, cz + 2.5, 5.2, 0.05, 0.05);
    box(b, cx - 2.5, 1.32, cz, 0.05, 0.05, 5.2);
    box(b, cx + 2.5, 1.32, cz, 0.05, 0.05, 5.2);
    b.setColor(PLATFORM);
    box(b, cx, 0.07, cz + 3.1, 1.6, 0.14, 1.0); // step in front (south)
    b.setColor(PED_PINK);
    box(b, cx, 1.85, cz, 0.58, 1.7, 0.58); // tall pedestal above the base block
    b.setColor(PLAQUE);
    box(b, cx, 2.0, cz + 0.31, 0.44, 0.6, 0.04); // white plaque, front
    bb.setColor(BRONZE);
    box(bb, cx, 2.85, cz, 0.72, 0.32, 0.42); // shoulders
    prism(bb, cx, cz, 0.27, 3.0, 3.55, 10); // head
    b.setColor(GARLAND);
    prism(b, cx, cz, 0.34, 2.68, 2.8, 10); // marigold garland ring
  }

  // ---------- East gate building: red pillars + red lower band ----------
  const gb = data.buildings.find((x) => x.id === 'manual/gate-building');
  if (gb) {
    const ring = gb.polygon[0].map((p) => proj.project(p));
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, z1] = ring[i], [x2, z2] = ring[i + 1];
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
      const len = Math.hypot(x2 - x1, z2 - z1);
      const rot = Math.atan2(z2 - z1, x2 - x1);
      b.setColor(RED_BAND);
      box(b, mx, 0.55, mz, len, 1.1, 0.14, rot);
      b.setColor(RED);
      box(b, x1, 1.6, z1, 0.3, 3.2, 0.3);
    }
  }

  // ---------- Fenced plot: posts + two wire strands ----------
  const plot = ringXZ(data, proj, (a) => a.id === 'manual/fenced-plot');
  if (plot) {
    for (let i = 0; i < plot.length - 1; i++) {
      const seg: XZ[] = [plot[i], plot[i + 1]];
      sampleAlong(seg, 2.0, (x, z, dx, dz) => {
        b.setColor(POST);
        box(b, x, 0.43, z, 0.08, 0.86, 0.08);
        b.setColor(WIRE);
        const rot = Math.atan2(dz, dx);
        box(b, x, 0.5, z, 2.0, 0.025, 0.025, rot);
        box(b, x, 0.78, z, 2.0, 0.025, 0.025, rot);
      }, 0.5);
    }
  }

  // ---------- Benches under trees (singly), shrubs, roses ----------
  const inPark = data.trees.filter((t) => pointInRing(proj.project(t)[0], proj.project(t)[1], parkRing));
  inPark.filter((_, i) => i % 9 === 0).slice(0, 8).forEach((t) => {
    const [x, z] = proj.project(t);
    const rot = Math.atan2(-(centre[0] - x), centre[1] - z);
    const fx = -Math.sin(rot), fz = Math.cos(rot); // local +z (front) in world space
    const bx = x + fx * 1.6, bz = z + fz * 1.6;
    solidBox(bx,bz,1.85,.65,1,rot);
    b.setColor(MINT);
    box(b, bx, 0.46, bz, 1.8, 0.07, 0.45, rot);
    box(b, bx - fx * 0.2, 0.78, bz - fz * 0.2, 1.8, 0.42, 0.06, rot);
    b.setColor(MINT_DARK);
    const ax = Math.cos(rot), az = Math.sin(rot); // local +x (along the bench)
    box(b, bx - ax * 0.7, 0.23, bz - az * 0.7, 0.08, 0.46, 0.4, rot);
    box(b, bx + ax * 0.7, 0.23, bz + az * 0.7, 0.08, 0.46, 0.4, rot);
  });
  const shrubSpots: XZ[] = [];
  for (const e of edges) {
    const [alon, alat] = proj.unproject(e.pts[0][0], e.pts[0][1]);
    const isNorth = alat > 28.9638;
    const isEast = alon > 80.1793;
    if (!isNorth && !isEast) continue;
    sampleAlong(e.pts, 7, (x, z) => {
      const ix = x + (centre[0] - x) * 0.03, iz = z + (centre[1] - z) * 0.03;
      shrubSpots.push([ix, iz]);
    }, 3.5);
  }
  if (shrubSpots.length) {
    const geo = new THREE.IcosahedronGeometry(0.58, 0).scale(1, 0.75, 1).translate(0, 0.42, 0);
    const shrubs = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: SHRUB, flatShading: true }), shrubSpots.length);
    const m = new THREE.Matrix4();
    shrubSpots.forEach(([x, z], i) => shrubs.setMatrixAt(i, m.makeTranslation(x, 0, z)));
    shrubs.name='park-shrubs';shrubs.castShadow = true;
    group.add(shrubs);
  }
  const roseSpots: XZ[] = [];
  for (const g of gateOnRing) {
    for (const [ox, oz] of [[2.8, 1.2], [3.6, -0.6], [-3.0, 1.0]] as const) {
      const ix = g[0] + (centre[0] - g[0]) * 0.02 + ox * 0.4, iz = g[1] + (centre[1] - g[1]) * 0.02 + oz * 0.4;
      roseSpots.push([ix, iz]);
    }
  }
  {
    const geo = new THREE.IcosahedronGeometry(0.42, 0).translate(0, 0.34, 0);
    const roses = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#a04a58', flatShading: true }), roseSpots.length);
    const m = new THREE.Matrix4();
    roseSpots.forEach(([x, z], i) => roses.setMatrixAt(i, m.makeTranslation(x, 0, z)));
    roses.name='park-roses';group.add(roses);
  }

  // ---------- Painted trunks on the north broadleaf row ----------
  for (const t of data.trees) {
    if (t[1] < 28.96364 || t[1] > 28.96374) continue;
    const [x, z] = proj.project(t);
    if (!pointInRing(x, z, parkRing)) continue;
    // Sleeve radii must clear the widest possible trunk:
    // landscape trunks are radius 0.25 at scale up to 1.5
    // (0.375 m). At the old 0.27/0.285 the paint sat INSIDE
    // thick trunks and never showed (park audit, 29 Nov).
    b.setColor(TRUNK_WHITE);
    prism(b, x, z, 0.40, 0, 1.15, 7);
    b.setColor(BAND_ORANGE);
    prism(b, x, z, 0.415, 0.04, 0.44, 7);
  }

  // ---------- Palms along the west grove path + around the plaza ----------
  const palmSpots: { p: XZ; s: number; rot: number }[] = [];
  const grove = data.roads.find((r) => r.id === 'manual/park-path-4');
  if (grove) {
    const pts = grove.line.map((p) => proj.project(p));
    sampleAlong(pts, 9, (x, z, dx, dz, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      palmSpots.push({ p: [x - dz * side * 1.7, z + dx * side * 1.7], s: 0.95 + (i % 3) * 0.12, rot: i * 1.7 });
    }, 4);
  }
  if (plazaRing) {
    const [cx, cz] = centroid(plazaRing);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.5;
      palmSpots.push({ p: [cx + Math.cos(a) * 8.5, cz + Math.sin(a) * 8.5], s: 1.0, rot: i * 2.3 });
    }
  }
  if (palmSpots.length) {
    const palms = new THREE.InstancedMesh(palmGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), palmSpots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    palmSpots.forEach(({ p, s, rot }, i) => {
      q.setFromAxisAngle(up, rot);
      m.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(s, s, s));
      palms.setMatrixAt(i, m);
    });
    palms.name='park-palms';palms.castShadow = true;
    group.add(palms);
  }

  // ---------- Play area: sand patch, red swing, car carousel ----------
  {
    const [cx, cz] = P2(PLAY_SPOT);
    const sandRing: XZ[] = [];
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      sandRing.push([cx + Math.cos(a) * 7, cz + Math.sin(a) * 7]);
    }
    const sg = flatPolygon([sandRing], 0.045, SAND);
    if (sg) {
      const mesh = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }));
      mesh.renderOrder = -7;
      group.add(mesh);
    }
    // Swing: two A-frames, top bar, two wooden seats.
    const sx = cx - 3.2, sz = cz - 2.5;
    for (const fx of [sx - 1.9, sx + 1.9]) {
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 2.9, 6),
          new THREE.MeshLambertMaterial({ color: RED }),
        );
        solidBox(fx,sz+s*.55,.16,.25,2.8);
        leg.position.set(fx, 1.32, sz + s * 0.55);
        leg.rotation.x = s * 0.4;
        leg.castShadow = true;
        group.add(leg);
      }
    }
    b.setColor(RED);
    box(b, sx, 2.62, sz, 4.4, 0.1, 0.1);
    b.setColor(WOOD);
    solidBox(sx-.9,sz,1.1,.35,1.7);solidBox(sx+.9,sz,1.1,.35,1.7);
    box(b, sx - 0.9, 0.62, sz, 1.1, 0.07, 0.32);
    box(b, sx + 0.9, 0.62, sz, 1.1, 0.07, 0.32);
    b.setColor(RAIL);
    for (const hx of [sx - 1.35, sx - 0.45, sx + 0.45, sx + 1.35]) box(b, hx, 1.6, sz, 0.03, 2.0, 0.03);
    // Carousel: centre pole, canopy disc, four small cars.
    const kx = cx + 2.8, kz = cz + 2.2;
    b.setColor('#9aa0a4');
    prism(b, kx, kz, 2.3, 0, 0.18, 20);
    solidBox(kx,kz,.32,.32,2.2);
    prism(b, kx, kz, 0.14, 0, 2.2, 8);
    b.setColor(RED);
    prism(b, kx, kz, 2.5, 2.2, 2.42, 20, 0.25);
    const carColors = ['#3a7bd4', '#e88bb0', '#3fc1c9', '#3a7bd4'];
    carColors.forEach((col, i) => {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const px = kx + Math.cos(a) * 1.55, pz = kz + Math.sin(a) * 1.55;
      b.setColor('#9aa0a4');
      box(b, px, 0.65, pz, 0.12, 1.1, 0.12);
      b.setColor(col);
      solidBox(px,pz,1,.7,1.8,-a);
      box(b, px, 1.32, pz, 0.95, 0.5, 0.6, -a);
      box(b, px, 1.62, pz, 0.5, 0.22, 0.5, -a);
    });
  }

  const staticGeo = b.build();
  const staticMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  patchParkStone(staticMat); // stone/plaster grain, ground grime, rain streaks
  const staticMesh = new THREE.Mesh(staticGeo, staticMat);
  staticMesh.castShadow = true;
  staticMesh.receiveShadow = true;
  staticMesh.name = 'park-static';
  group.add(staticMesh);
  // The bust gets polished bronze: a touch of metalness so the sun catches it.
  const bustMesh = new THREE.Mesh(bb.build(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.42 }));
  bustMesh.castShadow = true;
  bustMesh.name = 'park-bust';
  group.add(bustMesh);
  group.userData.gates = gatesAnim;
  // Phase 4 dressing: benches, lamps, flower beds, signs, bike stands and
  // gate bunting (parkDetails.ts). Visual only; no colliders registered.
  group.add(buildParkDetails(data, proj, {
    parkRing, centre, gates: gateFramesList, pool: poolA, plaza: plazaA,
    monument: monC, memorial: memC, play: P2(PLAY_SPOT),
  }));
  return group;
}

const GATE_OPEN_DIST = 6; // metres from the gate centre: leaves start opening
const GATE_CLOSE_DIST = 7.5; // hysteresis: they close again beyond this
const gateScratch = new THREE.Vector3();

/**
 * Swing the park gates for this frame. Opens when the player comes
 * within GATE_OPEN_DIST of a gate centre, closes beyond
 * GATE_CLOSE_DIST; a full swing takes ~0.75 s. Returns a signature of
 * which gates are passable ('1' = open past halfway) so the caller can
 * swap the gate colliders only when a state actually flips.
 */
export function updateParkGates(group: THREE.Group, player: THREE.Vector3, dt: number): string {
  const gates = (group.userData.gates ?? []) as GateAnim[];
  let sig = '';
  for (const gate of gates) {
    gate.centre.getWorldPosition(gateScratch);
    const dist = Math.hypot(gateScratch.x - player.x, gateScratch.z - player.z);
    if (dist < GATE_OPEN_DIST) gate.target = 1;
    else if (dist > GATE_CLOSE_DIST) gate.target = 0;
    const step = dt / 0.75;
    gate.state = THREE.MathUtils.clamp(gate.state + THREE.MathUtils.clamp(gate.target - gate.state, -step, step), 0, 1);
    for (const p of gate.pivots) p.obj.rotation.y = p.base + p.sign * gate.state * 1.85;
    sig += gate.state > 0.5 ? '1' : '0';
  }
  return sig;
}

/** A collision band polygon for one barrier, in Explore's footprint shape. */
export interface ParkCollider { ring: THREE.Vector2[]; height: number }

/** Offset a path into a closed band polygon of the given half-width. */
function bandFromPath(pts: XZ[], halfWidth: number): THREE.Vector2[] {
  const n = pts.length;
  const side = (sign: number) => pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    return new THREE.Vector2(p[0] - dz * sign * halfWidth, p[1] + dx * sign * halfWidth);
  });
  return [...side(1), ...side(-1).reverse()];
}

/**
 * Collision for the park's barriers, in the same {ring, height} shape
 * Explore uses for building footprints: the boundary wall as two arcs
 * (the east and west gate gaps stay open — they are the only way in or
 * out on foot), the fenced plot's wire, and the memorial railing.
 * Heights follow Explore's rule (blocked while y <= height + 1): the
 * 1.7 m wall stops walkers and cars but aircraft clear it above 2.7 m.
 */
export function centralParkColliders(data: CityData, proj: LocalProjection): ParkCollider[] {
  if (!data.areas.some((a) => a.id === 'manual/star-plaza')) return [];
  const parkRing = ringXZ(data, proj, (a) => a.kind === 'park');
  if (!parkRing) return [];
  const out: ParkCollider[] = [];
  // Densify the closed ring into ~2 m steps (the data polygon is a
  // coarse triangle), then split it at the gate points: the arcs between
  // the gates are wall; the gate gaps stay open.
  const closed = [...parkRing, parkRing[0]];
  const dense: XZ[] = [];
  for (let i = 0; i < closed.length - 1; i++) {
    const a = closed[i], b = closed[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let s = 0; s < steps; s++) dense.push([a[0] + (b[0] - a[0]) * (s / steps), a[1] + (b[1] - a[1]) * (s / steps)]);
  }
  dense.push(closed[closed.length - 1]);
  // Snap the gates onto the ring edges, as the visual wall does (the raw
  // Street View points sit up to ~4 m off the polygon, outside the wall).
  const gatePts = gateFrames(data, proj).map((f) => f.p);
  const nearGate = (p: XZ) => gatePts.some((g) => Math.hypot(p[0] - g[0], p[1] - g[1]) < 2.2);
  const arcs: XZ[][] = [];
  let cur: XZ[] = [];
  for (const p of dense) {
    if (nearGate(p)) { if (cur.length >= 2) arcs.push(cur); cur = []; }
    else cur.push(p);
  }
  if (cur.length >= 2) arcs.push(cur);
  if (arcs.length >= 2 && !nearGate(dense[0])) { const last = arcs.pop()!; arcs[0] = [...last, ...arcs[0]]; }
  for (const arc of arcs) out.push({ ring: bandFromPath(arc, 0.3), height: 1.7 });
  // The gate pillars are solid in every state (open or closed).
  for (const f of gateFrames(data, proj)) {
    const n: XZ = [-f.u[1], f.u[0]];
    for (const s of [-1, 1]) {
      const c: XZ = [f.p[0] + f.u[0] * s * 2.3, f.p[1] + f.u[1] * s * 2.3];
      const sq = [[-.42, -.42], [.42, -.42], [.42, .42], [-.42, .42]].map(([a, b]) =>
        new THREE.Vector2(c[0] + f.u[0] * a + n[0] * b, c[1] + f.u[1] * a + n[1] * b));
      out.push({ ring: sq, height: 1.7 });
    }
  }
  const plot = ringXZ(data, proj, (a) => a.id === 'manual/fenced-plot');
  if (plot) for (let i = 0; i < plot.length; i++) {
    const a = plot[i], b = plot[(i + 1) % plot.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01) out.push({ ring: bandFromPath([a, b], 0.18), height: 0.9 });
  }
  const mem = data.buildings.find((x) => x.id === 'manual/memorial');
  if (mem) {
    const [cx, cz] = centroid(mem.polygon[0].map((p) => proj.project(p)));
    const h = 2.5;
    const corners: XZ[] = [[cx - h, cz - h], [cx + h, cz - h], [cx + h, cz + h], [cx - h, cz + h], [cx - h, cz - h]];
    for (let i = 0; i < 4; i++) out.push({ ring: bandFromPath([corners[i], corners[i + 1]], 0.14), height: 0.95 });
  }
  const pool = ringXZ(data, proj, (a) => a.id === 'manual/park-pool');
  if (pool) {
    const [cx, cz] = centroid(pool);
    const ring: THREE.Vector2[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ring.push(new THREE.Vector2(cx + Math.cos(a) * 4.1, cz + Math.sin(a) * 4.1));
    }
    out.push({ ring, height: 0.62 });
  }
  const mon = data.buildings.find((x) => x.id === 'manual/monument');
  if (mon) {
    const [cx, cz] = centroid(mon.polygon[0].map((p) => proj.project(p)));
    const h = 3.6;
    out.push({
      ring: [
        new THREE.Vector2(cx - h, cz - h),
        new THREE.Vector2(cx + h, cz - h),
        new THREE.Vector2(cx + h, cz + h),
        new THREE.Vector2(cx - h, cz + h),
      ],
      height: 0.5,
    });
  }
  return out;
}

/** Each gate's frame: its point snapped onto the boundary edge, plus the edge's unit direction. */
export function gateFrames(data: CityData, proj: LocalProjection): { p: XZ; u: XZ }[] {
  const parkRing = ringXZ(data, proj, (a) => a.kind === 'park');
  if (!parkRing) return [];
  const closed = [...parkRing, parkRing[0]];
  return [GATE_EAST, GATE_WEST].map((g) => {
    const p = proj.project(g);
    let best: XZ = p, bu: XZ = [1, 0], bd = Infinity;
    for (let i = 0; i < closed.length - 1; i++) {
      const a = closed[i], c = closed[i + 1];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      const d = (px - p[0]) ** 2 + (pz - p[1]) ** 2;
      if (d < bd) { bd = d; best = [px, pz]; const l = Math.hypot(dx, dz) || 1; bu = [dx / l, dz / l]; }
    }
    return { p: best, u: bu };
  });
}

/**
 * One collider per gate [east, west], spanning the whole opening
 * (pillar to pillar, 0.8 m deep). Registered while the gate is
 * closed and removed once it has swung open — see CityScene.
 */
export function centralParkGateBands(data: CityData, proj: LocalProjection): ParkCollider[] {
  if (!data.areas.some((a) => a.id === 'manual/star-plaza')) return [];
  return gateFrames(data, proj).map((f) => {
    const n: XZ = [-f.u[1], f.u[0]];
    const corner = (a: number, b: number) => new THREE.Vector2(f.p[0] + f.u[0] * a + n[0] * b, f.p[1] + f.u[1] * a + n[1] * b);
    return { ring: [corner(-2.7, -0.4), corner(2.7, -0.4), corner(2.7, 0.4), corner(-2.7, 0.4)], height: 1.7 };
  });
}
