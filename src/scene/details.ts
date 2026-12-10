import * as THREE from 'three';
import { rng } from '../data/rand';
import type { XZ } from './geometry';

/**
 * Procedural, deterministic street-level detail: balconies, stair huts and
 * rooftop water tanks, plus the Terai/Mahendranagar signature (realism pass
 * 2, 10 Dec 2026): flat-RCC-roof parapets, black plastic rooftop tanks,
 * compound (boundary) walls with metal gates and gate pillars around
 * detached homes. Placement is synthetic seeded variation around real
 * OSM/Overture footprints — labelled synthetic, never measured.
 * Everything is instanced (a handful of draw calls).
 */
export class DetailCollector {
  private slabs: THREE.Matrix4[] = [];
  private rails: THREE.Matrix4[] = [];
  private railColors: THREE.Color[] = [];
  private huts: THREE.Matrix4[] = [];
  private hutColors: THREE.Color[] = [];
  private tanks: THREE.Matrix4[] = [];
  private blackTanks: THREE.Matrix4[] = [];
  private parapets: THREE.Matrix4[] = [];
  private parapetColors: THREE.Color[] = [];
  private compoundWalls: THREE.Matrix4[] = [];
  private compoundColors: THREE.Color[] = [];
  private gates: THREE.Matrix4[] = [];
  private gateColors: THREE.Color[] = [];
  private pillars: THREE.Matrix4[] = [];
  private pillarColors: THREE.Color[] = [];
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);

  private place(list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) {
    this.q.setFromAxisAngle(this.up, yaw);
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz)));
  }

  /**
   * Balconies on every storey above the ground floor, centred on the front edge a→b
   * (wall outward normal = right of a→b, matching the wall winding).
   */
  balconies(a: XZ, b: XZ, levels: number, floorH: number, seed: number) {
    const r = rng(seed);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2.5 || len > 9) return;
    const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    const nx = -tz, nz = tx; // outward
    const yaw = Math.atan2(-tz, tx); // local x along the edge, local z outward
    const w = len * (0.6 + r() * 0.25);
    const depth = 0.9 + r() * 0.4;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const railColor = new THREE.Color(r() < 0.5 ? '#3b3f46' : r() < 0.5 ? '#f2efe8' : '#7a5236');
    for (let f = 1; f < Math.floor(levels); f++) {
      if (r() < 0.12) continue; // some storeys enclosed
      const y = f * floorH;
      this.place(this.slabs, mx + nx * depth * 0.5, y, mz + nz * depth * 0.5, yaw, w, 0.16, depth);
      this.place(this.rails, mx + nx * depth, y + 0.5, mz + nz * depth, yaw, w, 1.0, 0.06);
      this.railColors.push(railColor);
    }
  }

  /** Stair hut + water tank on a flat roof; `back` is a point towards the rear of the plot. */
  rooftop(centre: XZ, back: XZ, axisYaw: number, roofY: number, facade: THREE.Color, seed: number) {
    const r = rng(seed ^ 0x5bd1e995);
    const bx = back[0] - centre[0], bz = back[1] - centre[1];
    if (r() < 0.75) {
      const hx = centre[0] + bx * 0.45, hz = centre[1] + bz * 0.45;
      this.place(this.huts, hx, roofY, hz, axisYaw, 2.6, 2.7, 2.8);
      this.hutColors.push(facade.clone().multiplyScalar(0.92));
      // Terai roofs carry a black plastic tank (Sintex-style) far more
      // often than a horizontal stainless one.
      if (r() < 0.8) this.place(this.blackTanks, hx, roofY + 2.7, hz, axisYaw, 1, 1, 1);
      else if (r() < 0.7) this.place(this.tanks, hx, roofY + 2.7 + 0.55, hz, axisYaw, 1, 1, 1);
    } else if (r() < 0.85) {
      const tx = centre[0] + bx * 0.3, tz = centre[1] + bz * 0.3;
      if (r() < 0.8) this.place(this.blackTanks, tx, roofY, tz, axisYaw, 1, 1, 1);
      else this.place(this.tanks, tx, roofY + 0.55, tz, axisYaw, 1, 1, 1);
    }
  }

  /** One instanced thin box spanning edge a→b at height y (box origin at its base). */
  private edgeBox(list: THREE.Matrix4[], a: XZ, b: XZ, y: number, h: number, thick: number) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.3) return;
    const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    this.place(list, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, yaw, len, h, thick);
  }

  /**
   * Parapet around a flat RCC roof: the low upstand wall visible on almost
   * every Mahendranagar concrete roof in tilted satellite views. Corners in
   * ring order; colour follows the facade, slightly weathered darker.
   */
  parapet(corners: XZ[], roofY: number, facade: THREE.Color, seed: number) {
    const r = rng(seed ^ 0x9e3779b9);
    if (r() < 0.12) return; // a few roofs genuinely have none
    const h = 0.45 + r() * 0.35;
    const col = facade.clone().multiplyScalar(0.88 + r() * 0.1);
    for (let i = 0; i < corners.length; i++) {
      const before = this.parapets.length;
      this.edgeBox(this.parapets, corners[i], corners[(i + 1) % corners.length], roofY, h, 0.18);
      if (this.parapets.length > before) this.parapetColors.push(col);
    }
  }

  /**
   * Compound (boundary) wall + metal gate + pillars around a detached home.
   * `front` is the edge index (corner i → i+1) facing the street; the gate
   * gap sits in that edge. Wall is offset outward from the footprint rect;
   * offset is synthetic seeded (2–4.5 m yard) — real plot lines are not in
   * OSM, so this reads as a typical Terai compound, not a surveyed boundary.
   */
  compound(corners: XZ[], centre: XZ, front: number, facade: THREE.Color, seed: number) {
    const r = rng(seed ^ 0x85ebca6b);
    if (r() < 0.22) return; // some homes open straight to the lane
    const off = 2 + r() * 2.5;
    const wallH = 1.5 + r() * 0.6;
    const exp = corners.map(([x, z]): XZ => {
      const dx = x - centre[0], dz = z - centre[1];
      const d = Math.hypot(dx, dz) || 1;
      return [x + (dx / d) * off * 1.15, z + (dz / d) * off * 1.15];
    });
    const wallCol = new THREE.Color(['#e8e0cc', '#ddd2b8', '#cfc4a8', '#e3d7c2'][Math.floor(r() * 4)]);
    if (r() < 0.3) wallCol.copy(facade).multiplyScalar(0.94);
    const gateCol = new THREE.Color(['#2e3a42', '#3a4a52', '#5a3b2e', '#274435', '#6e2f28'][Math.floor(r() * 5)]);
    for (let i = 0; i < exp.length; i++) {
      const a = exp[i], b = exp[(i + 1) % exp.length];
      if (i !== front) {
        const before = this.compoundWalls.length;
        this.edgeBox(this.compoundWalls, a, b, 0, wallH, 0.22);
        if (this.compoundWalls.length > before) this.compoundColors.push(wallCol);
        continue;
      }
      // Front edge: wall segments either side of a centred gate gap.
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const gateW = Math.min(3.4, len * 0.45);
      const t0 = 0.5 - gateW / 2 / len, t1 = 0.5 + gateW / 2 / len;
      const p = (t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (const [s, e] of [[a, p(t0)], [p(t1), b]] as [XZ, XZ][]) {
        const before = this.compoundWalls.length;
        this.edgeBox(this.compoundWalls, s, e, 0, wallH, 0.22);
        if (this.compoundWalls.length > before) this.compoundColors.push(wallCol);
      }
      // Closed metal gate panel + two pillars capped a little above the wall.
      const before = this.gates.length;
      this.edgeBox(this.gates, p(t0), p(t1), 0.05, wallH * 0.92, 0.08);
      if (this.gates.length > before) this.gateColors.push(gateCol);
      for (const t of [t0, t1]) {
        const [px, pz] = p(t);
        this.place(this.pillars, px, 0, pz, 0, 0.42, wallH + 0.35, 0.42);
        this.pillarColors.push(wallCol.clone().multiplyScalar(1.04));
      }
    }
  }

  get count() {
    return this.slabs.length + this.rails.length + this.huts.length + this.tanks.length
      + this.blackTanks.length + this.parapets.length + this.compoundWalls.length + this.gates.length + this.pillars.length;
  }

  build(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'details';
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: THREE.Color[]) => {
      if (!list.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mm, i) => inst.setMatrixAt(i, mm));
      colors?.forEach((c, i) => inst.setColorAt(i, c));
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.name = name;
      g.add(inst);
    };
    add('detail-balconies', box, new THREE.MeshLambertMaterial({ color: '#c9c4ba' }), this.slabs);
    add('detail-railings', box.clone(), new THREE.MeshLambertMaterial(), this.rails, this.railColors);
    add('detail-huts', box.clone(), new THREE.MeshLambertMaterial(), this.huts, this.hutColors);
    // Horizontal stainless tank (bồn nước inox) on a small stand.
    const tank = new THREE.CylinderGeometry(0.55, 0.55, 1.7, 10).rotateZ(Math.PI / 2);
    add('detail-tanks', tank, new THREE.MeshStandardMaterial({ color: '#dfe3e8', metalness: 0.6, roughness: 0.3 }), this.tanks);
    // Black plastic rooftop tank: vertical cylinder with a slightly domed lid line.
    const blackTank = new THREE.CylinderGeometry(0.58, 0.62, 1.15, 12).translate(0, 0.575, 0);
    add('detail-black-tanks', blackTank, new THREE.MeshLambertMaterial({ color: '#1c1e20' }), this.blackTanks);
    add('detail-parapets', box.clone(), new THREE.MeshLambertMaterial(), this.parapets, this.parapetColors);
    add('detail-compound-walls', box.clone(), new THREE.MeshLambertMaterial(), this.compoundWalls, this.compoundColors);
    add('detail-gates', box.clone(), new THREE.MeshLambertMaterial(), this.gates, this.gateColors);
    add('detail-gate-pillars', box.clone(), new THREE.MeshLambertMaterial(), this.pillars, this.pillarColors);
    return g;
  }
}

