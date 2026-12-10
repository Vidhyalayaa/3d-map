import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import type { XZ } from './geometry';

/** Bright shopfront colours, like painted bazaar signboards. */
const SHOP_COLORS = ['#e53935', '#fb8c00', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#00acc1', '#ef6c00'] as const;
/** Laundry colours for balcony clotheslines. */
const CLOTH_COLORS = ['#e53935', '#fdd835', '#1e88e5', '#ec407a', '#ffffff', '#43a047', '#fb8c00', '#ab47bc'] as const;

const MAX_VERTICAL_SIGNS = 500;
const MAX_CLOTHESLINES = 300;

/** Paint every vertex of a geometry one colour (for merged multi-part props). */
function tintGeo(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Clothesline across a 1 m unit: dark line + four hanging cloth planes (cloths take the instance colour). */
function clotheslineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [tintGeo(new THREE.BoxGeometry(1, 0.02, 0.02).translate(0, 0, 0), '#3a3a3a')];
  for (let i = 0; i < 4; i++) {
    parts.push(tintGeo(new THREE.PlaneGeometry(0.2, 0.36).translate(-0.375 + i * 0.25, -0.2, 0), '#ffffff'));
  }
  return mergeGeometries(parts)!;
}

/**
 * Procedural, deterministic street-level detail for Vietnamese archetypes (#5): balconies on
 * tube-house fronts, stair huts ("tum thang") and stainless water tanks on flat roofs.
 * Phase 1 detailing adds AC units, shop awnings and signboards, entrance canopies, roof
 * parapets, solar panels, TV antennas and satellite dishes.
 * Everything is instanced (a handful of draw calls) and hidden when the camera is far away.
 */
export class DetailCollector {
  private slabs: THREE.Matrix4[] = [];
  private rails: THREE.Matrix4[] = [];
  private railColors: THREE.Color[] = [];
  private huts: THREE.Matrix4[] = [];
  private hutColors: THREE.Color[] = [];
  private tanks: THREE.Matrix4[] = [];
  private blackTanks: THREE.Matrix4[] = [];
  private solarHeaters: THREE.Matrix4[] = [];
  private acBoxes: THREE.Matrix4[] = [];
  private awnings: THREE.Matrix4[] = [];
  private awningColors: THREE.Color[] = [];
  private signs: THREE.Matrix4[] = [];
  private signColors: THREE.Color[] = [];
  private canopies: THREE.Matrix4[] = [];
  private parapets: THREE.Matrix4[] = [];
  private parapetColors: THREE.Color[] = [];
  private panels: THREE.Matrix4[] = [];
  private antennas: THREE.Matrix4[] = [];
  private dishes: THREE.Matrix4[] = [];
  private verticalSigns: THREE.Matrix4[] = [];
  private verticalSignColors: THREE.Color[] = [];
  private clotheslines: THREE.Matrix4[] = [];
  private clotheslineColors: THREE.Color[] = [];
  private steps: THREE.Matrix4[] = [];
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

  /** Like place(), but also pitched around the local x axis (positive pitch drops the +z edge). */
  private placeSloped(list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, pitch: number, sx: number, sy: number, sz: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(this.up, yaw)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
  }

  /** Front-edge frame shared by the facade details: unit tangent, outward normal, yaw, midpoint. */
  private frontFrame(a: XZ, b: XZ) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    return { len, tx, tz, nx: -tz, nz: tx, yaw: Math.atan2(-tz, tx), mx: (a[0] + b[0]) / 2, mz: (a[1] + b[1]) / 2 };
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
      // Laundry strung across the balcony rail on some floors.
      if (this.clotheslines.length < MAX_CLOTHESLINES && r() < 0.35) {
        this.place(this.clotheslines, mx + nx * (depth + 0.05), y + 1.05, mz + nz * (depth + 0.05), yaw, w * 0.8, 1, 1);
        this.clotheslineColors.push(new THREE.Color(pick(r, CLOTH_COLORS)));
      }
    }
  }

  /**
   * AC outdoor units on the street front: small light-grey boxes mounted high on the wall,
   * offset to one side, on some of the upper floors.
   */
  acUnits(a: XZ, b: XZ, levels: number, floorH: number, seed: number) {
    const r = rng(seed ^ 0x27d4eb2f);
    const { len, tx, tz, nx, nz, yaw } = this.frontFrame(a, b);
    if (len < 2.5 || len > 12) return;
    const side = r() < 0.5 ? 0.24 : 0.76; // position along the front edge
    const px = a[0] + tx * len * side + nx * 0.18;
    const pz = a[1] + tz * len * side + nz * 0.18;
    for (let f = 1; f < Math.floor(levels); f++) {
      if (r() < 0.45) continue; // not every floor has one
      this.place(this.acBoxes, px, f * floorH + 1.9, pz, yaw, 0.8, 0.6, 0.3);
    }
  }

  /** Shopfront: sloped awning over the ground floor plus a bright signboard above it. */
  shopFront(a: XZ, b: XZ, seed: number) {
    const r = rng(seed ^ 0x165667b1);
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 14) return;
    const depth = 1.1 + r() * 0.4;
    this.placeSloped(this.awnings, mx + nx * depth * 0.5, 2.65, mz + nz * depth * 0.5, yaw, 0.32 + r() * 0.15, len * 0.9, 0.08, depth);
    this.awningColors.push(new THREE.Color(pick(r, SHOP_COLORS)));
    this.place(this.signs, mx + nx * 0.09, 3.15, mz + nz * 0.09, yaw, len * (0.55 + r() * 0.25), 0.65 + r() * 0.3, 0.14);
    this.signColors.push(new THREE.Color(pick(r, SHOP_COLORS)));
    // Vertical hanging board near one end of the frontage, perpendicular to the facade
    // so it reads to people walking along the street.
    if (this.verticalSigns.length < MAX_VERTICAL_SIGNS && r() < 0.7) {
      const t = (r() < 0.5 ? 0.14 : 0.86) - 0.5;
      const px = mx + tx * len * t + nx * 0.5;
      const pz = mz + tz * len * t + nz * 0.5;
      this.place(this.verticalSigns, px, 2.9, pz, yaw, 0.09, 1.15, 0.8);
      this.verticalSignColors.push(new THREE.Color(pick(r, SHOP_COLORS)));
    }
  }

  /** Small entrance canopy over the ground-floor front centre (non-shop houses). */
  canopy(a: XZ, b: XZ, seed: number) {
    const r = rng(seed ^ 0x9e3779b9);
    const { len, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 12 || r() < 0.2) return;
    const depth = 0.95;
    this.placeSloped(this.canopies, mx + nx * depth * 0.5, 2.55, mz + nz * depth * 0.5, yaw, 0.18, Math.min(2.2, len * 0.4), 0.1, depth);
    // Concrete entrance steps up to the front door under the canopy (eye-level detail).
    this.place(this.steps, mx + nx * 0.45, 0, mz + nz * 0.45, yaw, Math.min(2.0, len * 0.36), 0.16, 0.9);
    this.place(this.steps, mx + nx * 0.22, 0.16, mz + nz * 0.22, yaw, Math.min(2.0, len * 0.36), 0.16, 0.55);
  }

  /** Low parapet walls (0.5 m high, 0.15 m thick) along the outer ring of a flat roof. */
  parapet(ring: XZ[], roofY: number, facade: THREE.Color) {
    const color = facade.clone().multiplyScalar(0.95);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1.2) continue;
      const yaw = Math.atan2(-(b[1] - a[1]) / len, (b[0] - a[0]) / len);
      this.place(this.parapets, (a[0] + b[0]) / 2, roofY, (a[1] + b[1]) / 2, yaw, len - 0.1, 0.5, 0.15);
      this.parapetColors.push(color);
    }
  }

  /** Stair hut + water tank on a flat roof; `back` is a point towards the rear of the plot. */
  rooftop(centre: XZ, back: XZ, axisYaw: number, roofY: number, facade: THREE.Color, seed: number) {
    const r = rng(seed ^ 0x5bd1e995);
    const bx = back[0] - centre[0], bz = back[1] - centre[1];
    // Rooftop water tank at base height y: the black Sintex-style plastic tank is the common
    // variant on Mahendranagar flat roofs (satellite imagery); the horizontal stainless tank
    // is the older style. The stainless geometry is centred, hence the +0.55 lift.
    const addTank = (x: number, y: number, z: number) => {
      if (r() < 0.62) this.place(this.blackTanks, x, y, z, axisYaw, 1, 1, 1);
      else this.place(this.tanks, x, y + 0.55, z, axisYaw, 1, 1, 1);
    };
    if (r() < 0.75) {
      const hx = centre[0] + bx * 0.45, hz = centre[1] + bz * 0.45;
      this.place(this.huts, hx, roofY, hz, axisYaw, 2.6, 2.7, 2.8);
      this.hutColors.push(facade.clone().multiplyScalar(0.92));
      if (r() < 0.85) addTank(hx, roofY + 2.7, hz);
    } else if (r() < 0.8) {
      addTank(centre[0] + bx * 0.3, roofY, centre[1] + bz * 0.3);
    }
    // Extra rooftop variety, each uncommon so roofs stay uncluttered. Positions are spread
    // sideways from the hut/tank spot using the perpendicular of the centre→back direction.
    const bl = Math.hypot(bx, bz);
    if (bl < 0.5) return;
    const px = -bz / bl, pz = bx / bl;
    if (r() < 0.35) {
      // Solar panel: dark tilted slab, raised a little off the roof.
      const off = (r() - 0.5) * 1.6;
      this.placeSloped(this.panels, centre[0] + bx * 0.1 + px * off, roofY + 0.45, centre[1] + bz * 0.1 + pz * off, axisYaw, 0.45, 1.8, 0.07, 1.1);
    }
    if (r() < 0.3) {
      // TV antenna: thin mast with two crossbars, towards the rear corner.
      const ax = centre[0] + bx * 0.65 + px * 0.8 * (r() < 0.5 ? -1 : 1);
      const az = centre[1] + bz * 0.65 + pz * 0.8 * (r() < 0.5 ? -1 : 1);
      this.place(this.antennas, ax, roofY, az, axisYaw, 0.06, 2.4, 0.06);
      this.place(this.antennas, ax, roofY + 1.7, az, axisYaw, 0.8, 0.05, 0.05);
      this.place(this.antennas, ax, roofY + 2.1, az, axisYaw, 0.55, 0.05, 0.05);
    }
    if (r() < 0.22) {
      // Satellite dish on a short pole, tilted up towards the sky.
      const dx = centre[0] + bx * 0.25 - px * 0.9;
      const dz = centre[1] + bz * 0.25 - pz * 0.9;
      this.place(this.antennas, dx, roofY, dz, axisYaw, 0.07, 0.6, 0.07);
      this.placeSloped(this.dishes, dx, roofY + 0.55, dz, axisYaw, 0.5, 1, 1, 1);
    }
    if (this.solarHeaters.length < 400 && r() < 0.18) {
      // Solar water heater: horizontal tank over a tilted collector, towards the front.
      const off = (r() - 0.5) * 1.8;
      this.place(this.solarHeaters, centre[0] - bx * 0.05 + px * off, roofY, centre[1] - bz * 0.05 + pz * off, axisYaw, 1, 1, 1);
    }
  }

  private edgeBox(list: THREE.Matrix4[], a: XZ, b: XZ, y: number, h: number, thick: number) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.3) return;
    this.place(list, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, Math.atan2(-(b[1] - a[1]), b[0] - a[0]), len, h, thick);
  }

  /** Compound wall + metal gate + pillars around a detached home (Terai
   *  realism; synthetic seeded 2-4.5 m yard, not a surveyed boundary). */
  compound(corners: XZ[], centre: XZ, front: number, facade: THREE.Color, seed: number) {
    const r = rng(seed ^ 0x85ebca6b);
    if (r() < 0.22) return;
    const off = 2 + r() * 2.5, wallH = 1.5 + r() * 0.6;
    const exp = corners.map(([x, z]): XZ => {
      const dx = x - centre[0], dz = z - centre[1], d = Math.hypot(dx, dz) || 1;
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
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const gateW = Math.min(3.4, len * 0.45);
      const t0 = 0.5 - gateW / 2 / len, t1 = 0.5 + gateW / 2 / len;
      const p = (t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (const [s, e] of [[a, p(t0)], [p(t1), b]] as [XZ, XZ][]) {
        const before = this.compoundWalls.length;
        this.edgeBox(this.compoundWalls, s, e, 0, wallH, 0.22);
        if (this.compoundWalls.length > before) this.compoundColors.push(wallCol);
      }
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
      + this.blackTanks.length + this.solarHeaters.length
      + this.acBoxes.length + this.awnings.length + this.signs.length + this.canopies.length
      + this.parapets.length + this.panels.length + this.antennas.length + this.dishes.length
      + this.verticalSigns.length + this.clotheslines.length + this.steps.length
      + this.compoundWalls.length + this.gates.length + this.pillars.length;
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
    // All unit-box Lambert details (balconies, railings, huts, awnings, signboards,
    // canopies, parapets, antennas, vertical signs, entrance steps) share one geometry
    // and one material: merge them into a single InstancedMesh with per-instance
    // colours. Fixed-colour groups fold their colour into the instance colour.
    // AC units stay separate (they belong to the 250 m SMALL_DETAILS tier).
    const boxes: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const pushBoxes = (list: THREE.Matrix4[], colors?: THREE.Color[], fixed?: string) => {
      const fc = fixed ? new THREE.Color(fixed) : null;
      list.forEach((m, i) => boxes.push({ m, c: colors?.[i] ?? fc! }));
    };
    pushBoxes(this.slabs, undefined, '#c9c4ba');
    pushBoxes(this.rails, this.railColors);
    pushBoxes(this.huts, this.hutColors);
    pushBoxes(this.awnings, this.awningColors);
    pushBoxes(this.signs, this.signColors);
    pushBoxes(this.canopies, undefined, '#b8b2a6');
    pushBoxes(this.parapets, this.parapetColors);
    pushBoxes(this.antennas, undefined, '#6b7280');
    pushBoxes(this.verticalSigns, this.verticalSignColors);
    pushBoxes(this.steps, undefined, '#a89f92');
    pushBoxes(this.compoundWalls, this.compoundColors);
    pushBoxes(this.gates, this.gateColors);
    pushBoxes(this.pillars, this.pillarColors);
    if (boxes.length) {
      const inst = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), boxes.length);
      boxes.forEach((b, i) => { inst.setMatrixAt(i, b.m); inst.setColorAt(i, b.c); });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.name = 'detail-boxes';
      g.add(inst);
      // Balcony slabs are the first entries (pushBoxes order above): keep a named,
      // non-rendered view of that prefix for tests/tools that look it up by name.
      const balconyView = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), this.slabs.length);
      this.slabs.forEach((m, i) => balconyView.setMatrixAt(i, m));
      balconyView.count = this.slabs.length;
      balconyView.visible = false;
      balconyView.name = 'detail-balconies';
      g.add(balconyView);
    }
    // Horizontal stainless tank (bồn nước inox) on a small stand.
    const tank = new THREE.CylinderGeometry(0.55, 0.55, 1.7, 8).rotateZ(Math.PI / 2);
    add('detail-tanks', tank, new THREE.MeshStandardMaterial({ color: '#dfe3e8', metalness: 0.6, roughness: 0.3 }), this.tanks);
    // Black plastic water tank (Sintex-style): short wide cylinder, base at y=0.
    const blackTank = new THREE.CylinderGeometry(0.55, 0.58, 1.05, 8).translate(0, 0.525, 0);
    add('detail-black-tanks', blackTank, new THREE.MeshLambertMaterial({ color: '#1d1f24' }), this.blackTanks);
    // Solar water heater: tilted collector panel with a horizontal tank along its top edge.
    const heater = mergeGeometries([
      new THREE.BoxGeometry(1.3, 0.06, 1.0).rotateX(-0.5).translate(0, 0.42, 0),
      new THREE.CylinderGeometry(0.26, 0.26, 1.3, 7).rotateZ(Math.PI / 2).translate(0, 0.78, -0.32),
      new THREE.BoxGeometry(0.07, 0.4, 0.07).translate(-0.55, 0.2, 0.38),
      new THREE.BoxGeometry(0.07, 0.4, 0.07).translate(0.55, 0.2, 0.38),
    ])!;
    add('detail-solar-heaters', heater, new THREE.MeshStandardMaterial({ color: '#2c3e50', metalness: 0.35, roughness: 0.4 }), this.solarHeaters);
    // AC units sit flat against the wall: the back (-z) and bottom (-y) faces are
    // never seen, so drop them (8 tris instead of 12). BoxGeometry non-indexed face
    // order is +x, -x, +y, -y, +z, -z (6 verts each).
    const acBox = (() => {
      const full = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
      const keep = (a: Float32Array) => new Float32Array([...a.slice(0, 18 * 3), ...a.slice(24 * 3, 30 * 3)]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(keep(full.getAttribute('position').array as Float32Array), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(keep(full.getAttribute('normal').array as Float32Array), 3));
      return g;
    })();
    add('detail-ac-units', acBox, new THREE.MeshLambertMaterial({ color: '#d9d9d3' }), this.acBoxes);
    add('detail-solar-panels', box.clone(), new THREE.MeshStandardMaterial({ color: '#16283f', metalness: 0.4, roughness: 0.35 }), this.panels);
    // Satellite dish: shallow spherical cap opening upwards, tilted by the instance matrix.
    const dish = new THREE.SphereGeometry(0.45, 8, 4, 0, Math.PI * 2, 0, 1.0).rotateX(Math.PI * 0.85);
    add('detail-dishes', dish, new THREE.MeshLambertMaterial({ color: '#e5e7eb', side: THREE.DoubleSide }), this.dishes);
    add('detail-clotheslines', clotheslineGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), this.clotheslines, this.clotheslineColors);
    return g;
  }
}

