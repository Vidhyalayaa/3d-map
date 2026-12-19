import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pick, rng } from '../data/rand';
import type { XZ } from './geometry';
import { DETAIL_KIND, ENV_PATCH, patchEnvDetail } from './envRealism';
import { patchTextureDetail } from './texturePipeline';
import { patchClothFlutter } from './visualPatches'; // ROUND 120 laundry flutter

/** Bright shopfront colours, like painted bazaar signboards. */
const SHOP_COLORS = ['#e53935', '#fb8c00', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#00acc1', '#ef6c00'] as const;
/** Laundry colours for balcony clotheslines. */
const CLOTH_COLORS = ['#e53935', '#fdd835', '#1e88e5', '#ec407a', '#ffffff', '#43a047', '#fb8c00', '#ab47bc'] as const;

const MAX_VERTICAL_SIGNS = 500;
const MAX_CLOTHESLINES = 300;
const MAX_SHUTTERS = 400;
const MAX_DISPLAY_WINDOWS = 400;
/** DETAIL ROUND 1 caps: detached-house frontages, external staircases, balcony pots. */
const MAX_HOUSE_FRONTS = 600;
const MAX_STAIRS = 300;
const MAX_POTS = 250;

/** Lattice-concrete balcony railing paints (catalogue: blue / green / white) + iron / wood. */
const RAIL_COLORS = ['#3b3f46', '#f2efe8', '#7a5236', '#2b6cb0', '#2f7d4f', '#e8e4da'] as const;
/** Potted-plant greens for balcony pots (catalogue: potted plants on balconies). */
const POT_GREENS = ['#3f8a35', '#4f9d3a', '#35702e', '#5cae45'] as const;

/** Grey / blue painted steel of bazaar roller shutters (Google Earth catalogue). */
const SHUTTER_COLORS = ['#8a9099', '#5f7f9e', '#7d838a', '#6b7f96'] as const;

/**
 * MAH-001 deep pass (bazaar band only): wider paint ranges so no two adjacent
 * frontages read identical — the bright boards plus sun-faded tones of older
 * bazaar shops, shutter steel in faded green / rusty brown, and dark shopfront
 * glass for open-front display windows.
 */
const SHOP_COLORS_DEEP = [...SHOP_COLORS, '#c62828', '#ad6c2f', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#00838f', '#d84315', '#5d4037', '#37474f'] as const;
const SHUTTER_COLORS_DEEP = [...SHUTTER_COLORS, '#5f7a63', '#8a5a3b'] as const;
const DISPLAY_GLASS = ['#18202a', '#202a34', '#12181f', '#26313c'] as const;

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
function patchEnvDetailMat<T extends THREE.Material>(m: T, variant: number): T { patchEnvDetail(m, variant); return m; }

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
  private shutters: THREE.Matrix4[] = [];
  private shutterColors: THREE.Color[] = [];
  private utilityBoxes: THREE.Matrix4[] = [];
  private downpipes: THREE.Matrix4[] = [];
  private displayWindows: THREE.Matrix4[] = [];
  private displayColors: THREE.Color[] = [];
  private thresholds: THREE.Matrix4[] = [];
  private lightFixtures: THREE.Matrix4[] = [];
  private clotheslines: THREE.Matrix4[] = [];
  private clotheslineColors: THREE.Color[] = [];
  private steps: THREE.Matrix4[] = [];
  /** DETAIL ROUND 1: porch pillars, external stair flights/landings, balcony pots. */
  private pillars: THREE.Matrix4[] = [];
  private stairs: THREE.Matrix4[] = [];
  private pots: THREE.Matrix4[] = [];
  private potColors: THREE.Color[] = [];
  private houseFronts = 0;
  private compoundWalls: THREE.Matrix4[] = [];
  private compoundColors: THREE.Color[] = [];
  private gates: THREE.Matrix4[] = [];
  private gateColors: THREE.Color[] = [];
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
    // DETAIL ROUND 1: lattice-railing paints from their own stream. The two
    // legacy draws are still consumed (and discarded) so the established
    // balcony rng sequence (slabs, skips, laundry) is byte-identical.
    void (r() < 0.5 ? 0 : r() < 0.5 ? 1 : 2);
    const railColor = new THREE.Color(pick(rng(seed ^ 0x51c0de), RAIL_COLORS));
    const rp = rng(seed ^ 0x70f1a5); // balcony pots stream (own, see above)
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
      // Potted plants on some balcony slabs (catalogue), own stream + cap.
      if (this.pots.length < MAX_POTS && rp() < 0.3) {
        const px = mx + tx * w * (rp() - 0.5) * 0.8 + nx * (depth - 0.15);
        const pz = mz + tz * w * (rp() - 0.5) * 0.8 + nz * (depth - 0.15);
        this.place(this.pots, px, y + 0.16, pz, yaw, 0.22, 0.3, 0.22);
        this.potColors.push(new THREE.Color(pick(rp, POT_GREENS)));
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

  /**
   * Shopfront: sloped awning over the ground floor plus a bright signboard above it.
   * In the bazaar core (`bazaar`), shops also get the concrete entrance step seen
   * outside Mahendranagar shops (catalogue: "concrete steps/ramps").
   * MAH-001 deep pass (`deep`, bazaar band only): per-building variation seeded
   * from a separate stream so non-deep output is unchanged — some shops have no
   * awning, boards/awnings draw from the wider faded palette, and every deep
   * shopfront gets a worn threshold strip at the entrance plus two small
   * exterior light fixtures above the frontage (visual only; this engine has
   * no per-shop dynamic lights).
   */
  shopFront(a: XZ, b: XZ, seed: number, bazaar = false, deep = false) {
    const r = rng(seed ^ 0x165667b1);
    const rd = rng(seed ^ 0x51ab3c9d);
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 14) return;
    const depth = 1.1 + r() * 0.4;
    const pitch = 0.32 + r() * 0.15;
    const awningColor = pick(r, SHOP_COLORS);
    if (!deep || rd() >= 0.25) {
      this.placeSloped(this.awnings, mx + nx * depth * 0.5, 2.65, mz + nz * depth * 0.5, yaw, pitch, len * 0.9, 0.08, depth);
      this.awningColors.push(new THREE.Color(deep ? pick(rd, SHOP_COLORS_DEEP) : awningColor));
    }
    this.place(this.signs, mx + nx * 0.09, 3.15, mz + nz * 0.09, yaw, len * (0.55 + r() * 0.25), 0.65 + r() * 0.3, 0.14);
    const signColor = pick(r, SHOP_COLORS);
    this.signColors.push(new THREE.Color(deep ? pick(rd, SHOP_COLORS_DEEP) : signColor));
    if (bazaar) {
      this.place(this.steps, mx + nx * 0.5, 0, mz + nz * 0.5, yaw, len * 0.7, 0.14, 0.9);
    }
    if (deep) {
      // Worn dark threshold strip where customers step in from the galli.
      this.place(this.thresholds, mx + nx * 0.12, 0, mz + nz * 0.12, yaw, len * 0.8, 0.05, 0.35);
      // Two small exterior light fixtures above the shopfront.
      for (const t of [-0.28, 0.28]) {
        this.place(this.lightFixtures, mx + tx * len * t + nx * 0.12, 2.45, mz + tz * len * t + nz * 0.12, yaw, 0.2, 0.14, 0.14);
      }
    }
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

  /**
   * Closed roller shutter on the ground floor: a grey/blue steel panel filling
   * most of the frontage under the signboard — the standard Mahendranagar
   * bazaar shopfront (catalogue). About half the shops get one (the rest read
   * as open under their awning).
   */
  rollerShutter(a: XZ, b: XZ, seed: number, deep = false): boolean {
    if (this.shutters.length >= MAX_SHUTTERS) return false;
    const r = rng(seed ^ 0x3c6ef372);
    const { len, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 14 || r() < 0.5) return false;
    // Deep pass: shutter heights and paints vary per building.
    const height = deep ? 2.15 + r() * 0.35 : 2.35;
    this.place(this.shutters, mx + nx * 0.07, 0, mz + nz * 0.07, yaw, len * 0.82, height, 0.09);
    this.shutterColors.push(new THREE.Color(pick(r, deep ? SHUTTER_COLORS_DEEP : SHUTTER_COLORS)));
    return true;
  }

  /**
   * Open shopfront display window (MAH-001 deep pass): a dark glass panel in a
   * slim frame under the signboard, for bazaar shops that have no roller
   * shutter — the open-front shops of the catalogue. Folded into detail-boxes
   * (no extra draw call); capped like the shutters.
   */
  displayWindow(a: XZ, b: XZ, seed: number) {
    if (this.displayWindows.length >= MAX_DISPLAY_WINDOWS) return;
    const r = rng(seed ^ 0x6a09e667);
    const { len, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 14) return;
    const w = len * (0.7 + r() * 0.12);
    // Frame slab slightly proud of the wall, glass panel in front of it.
    this.place(this.displayWindows, mx + nx * 0.05, 0.25, mz + nz * 0.05, yaw, w + 0.16, 2.1, 0.06);
    this.displayColors.push(new THREE.Color('#3a3f46'));
    this.place(this.displayWindows, mx + nx * 0.09, 0.35, mz + nz * 0.09, yaw, w, 1.9, 0.05);
    this.displayColors.push(new THREE.Color(pick(r, DISPLAY_GLASS)));
  }

  /**
   * Electric meter / junction box on the shopfront wall: a small grey box
   * beside the shutter at chest height, with a short conduit stub above it —
   * the utility clutter on every bazaar frontage. Most shops get one.
   */
  utilityBox(a: XZ, b: XZ, seed: number) {
    const r = rng(seed ^ 0x51ed27);
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 2.5 || len > 14 || r() < 0.3) return;
    const t = (r() < 0.5 ? 0.18 : 0.82) - 0.5;
    const px = mx + tx * len * t + nx * 0.14;
    const pz = mz + tz * len * t + nz * 0.14;
    this.place(this.utilityBoxes, px, 1.1, pz, yaw, 0.45, 0.65, 0.18);
    this.place(this.utilityBoxes, px, 1.75, pz, yaw, 0.07, 1.1, 0.07);
  }

  /**
   * Rain downpipe at one end of the front edge: a thin vertical pipe from
   * the roof edge to the ground, on larger bazaar buildings.
   */
  downpipe(a: XZ, b: XZ, height: number, seed: number) {
    const r = rng(seed ^ 0x27d4eb2f);
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 3 || len > 14 || height < 5 || r() < 0.35) return;
    const t = (r() < 0.5 ? 0.06 : 0.94) - 0.5;
    const px = mx + tx * len * t + nx * 0.12;
    const pz = mz + tz * len * t + nz * 0.12;
    this.place(this.downpipes, px, 0, pz, yaw, 0.09, height, 0.09);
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

  /**
   * Detached-house frontage (DETAIL ROUND 1): entrance steps, a porch canopy
   * on two slim pillars (veranda pillars — catalogue character), a balcony
   * with lattice-coloured railing on upper floors of a hash subset (Street
   * View verified in the west block), plus downpipe/AC on hash subsets.
   * Front edge a→b, outward normal right of a→b (same convention as
   * balconies()). Parametric placement, deterministic per building seed,
   * hard-capped. Villa/generic houses previously got no street-level detail.
   */
  houseFront(a: XZ, b: XZ, levels: number, floorH: number, seed: number) {
    if (this.houseFronts >= MAX_HOUSE_FRONTS) return;
    const r = rng(seed ^ 0x2f6e2b1);
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 3.5 || len > 18) return;
    this.houseFronts++;
    // Porch: sloped canopy on two pillars + two entrance steps, centred.
    const porchW = Math.min(2.6, len * 0.34);
    const depth = 1.15;
    this.placeSloped(this.canopies, mx + nx * depth * 0.5, 2.55, mz + nz * depth * 0.5, yaw, 0.16, porchW, 0.1, depth);
    for (const t of [-0.42, 0.42]) {
      this.place(this.pillars, mx + tx * porchW * t + nx * (depth - 0.08), 0, mz + tz * porchW * t + nz * (depth - 0.08), yaw, 0.13, 2.55, 0.13);
    }
    this.place(this.steps, mx + nx * 0.5, 0, mz + nz * 0.5, yaw, porchW * 0.85, 0.16, 0.95);
    this.place(this.steps, mx + nx * 0.25, 0.16, mz + nz * 0.25, yaw, porchW * 0.85, 0.16, 0.6);
    // Balcony (front + side rails) on upper floors for a hash subset of
    // low-rise houses (the verified detached-house character is 1–3 storeys;
    // taller blocks are apartments, a different archetype).
    if (levels >= 2 && levels <= 4 && r() < 0.55) {
      const bw = Math.min(len * 0.55, 5.5);
      const bd = 0.95 + r() * 0.3;
      const railColor = new THREE.Color(pick(r, RAIL_COLORS));
      for (let f = 1; f < Math.floor(levels); f++) {
        if (r() < 0.15) continue;
        const y = f * floorH;
        this.place(this.slabs, mx + nx * bd * 0.5, y, mz + nz * bd * 0.5, yaw, bw, 0.16, bd);
        this.place(this.rails, mx + nx * bd, y + 0.5, mz + nz * bd, yaw, bw, 1.0, 0.06);
        this.railColors.push(railColor);
        for (const t of [-0.5, 0.5]) {
          this.place(this.rails, mx + tx * bw * t + nx * bd * 0.5, y + 0.5, mz + tz * bw * t + nz * bd * 0.5, yaw + Math.PI / 2, bd, 1.0, 0.06);
          this.railColors.push(railColor);
        }
      }
    }
    // Rain downpipe + AC units on hash subsets (established placements).
    this.downpipe(a, b, levels * floorH, seed);
    this.acUnits(a, b, levels, floorH, seed);
  }

  /**
   * External staircase (DETAIL ROUND 1): a straight flight from the street
   * to the first-floor balcony — catalogue character on bazaar tube houses.
   * Parametric, hash-gated (~28% of eligible fronts), capped. Sloped flight
   * box + landing box, folded into detail-boxes.
   */
  externalStair(a: XZ, b: XZ, floorH: number, seed: number) {
    if (this.stairs.length >= MAX_STAIRS * 2) return;
    const r = rng(seed ^ 0x4d2a91);
    if (r() < 0.72) return;
    const { len, tx, tz, nx, nz, yaw, mx, mz } = this.frontFrame(a, b);
    if (len < 3 || len > 12) return;
    const side = r() < 0.5 ? -0.3 : 0.3;
    const bx = mx + tx * len * side, bz = mz + tz * len * side;
    const run = 2.2;
    const pitch = Math.atan2(floorH, run);
    const flightLen = Math.hypot(floorH, run);
    this.placeSloped(this.stairs, bx + nx * run * 0.5, floorH * 0.5, bz + nz * run * 0.5, yaw, pitch, 0.9, 0.12, flightLen);
    this.place(this.stairs, bx + nx * 0.45, floorH - 0.12, bz + nz * 0.45, yaw, 0.9, 0.12, 0.9);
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
  rooftop(centre: XZ, back: XZ, axisYaw: number, roofY: number, facade: THREE.Color, seed: number, deep = false) {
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
    if (deep && this.clotheslines.length < MAX_CLOTHESLINES && r() < 0.3) {
      // Laundry strung across the roof (MAH-001 deep pass): same line + cloths
      // geometry as the balcony clotheslines, spanning the roof sideways.
      const off = (r() - 0.5) * 1.2;
      this.place(this.clotheslines, centre[0] + bx * 0.2 + px * off, roofY + 1.35, centre[1] + bz * 0.2 + pz * off, axisYaw, 2.2 + r() * 0.8, 1, 1);
      this.clotheslineColors.push(new THREE.Color(pick(r, CLOTH_COLORS)));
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
      + this.verticalSigns.length + this.clotheslines.length + this.steps.length + this.shutters.length
      + this.utilityBoxes.length + this.downpipes.length + this.displayWindows.length
      + this.thresholds.length + this.lightFixtures.length
      + this.pillars.length + this.stairs.length + this.pots.length
      + this.compoundWalls.length + this.gates.length;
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
    const boxes: { m: THREE.Matrix4; c: THREE.Color; k: number }[] = [];
    const pushBoxes = (list: THREE.Matrix4[], colors?: THREE.Color[], fixed?: string, kind: number = DETAIL_KIND.generic) => {
      const fc = fixed ? new THREE.Color(fixed) : null;
      list.forEach((m, i) => boxes.push({ m, c: colors?.[i] ?? fc!, k: kind }));
    };
    pushBoxes(this.slabs, undefined, '#c9c4ba', DETAIL_KIND.slab);
    pushBoxes(this.rails, this.railColors, undefined, DETAIL_KIND.rail);
    pushBoxes(this.huts, this.hutColors, undefined, DETAIL_KIND.hut);
    pushBoxes(this.awnings, this.awningColors, undefined, DETAIL_KIND.awning);
    pushBoxes(this.signs, this.signColors, undefined, DETAIL_KIND.sign);
    pushBoxes(this.canopies, undefined, '#b8b2a6', DETAIL_KIND.canopy);
    pushBoxes(this.parapets, this.parapetColors, undefined, DETAIL_KIND.parapet);
    pushBoxes(this.antennas, undefined, '#6b7280', DETAIL_KIND.antenna);
    pushBoxes(this.verticalSigns, this.verticalSignColors, undefined, DETAIL_KIND.vsign);
    pushBoxes(this.steps, undefined, '#a89f92', DETAIL_KIND.steps);
    pushBoxes(this.shutters, this.shutterColors, undefined, DETAIL_KIND.shutter);
    pushBoxes(this.utilityBoxes, undefined, '#6e747c', DETAIL_KIND.utility);
    pushBoxes(this.downpipes, undefined, '#5d6167', DETAIL_KIND.downpipe);
    pushBoxes(this.displayWindows, this.displayColors, undefined, DETAIL_KIND.display);
    pushBoxes(this.thresholds, undefined, '#4a4238', DETAIL_KIND.threshold);
    pushBoxes(this.lightFixtures, undefined, '#e8e0c8', DETAIL_KIND.light);
    pushBoxes(this.pillars, this.pillarColors.length ? this.pillarColors : undefined, '#cfc8b8', DETAIL_KIND.pillar);
    pushBoxes(this.compoundWalls, this.compoundColors);
    pushBoxes(this.gates, this.gateColors);
    pushBoxes(this.stairs, undefined, '#b5aea0', DETAIL_KIND.stair);
    pushBoxes(this.pots, this.potColors, undefined, DETAIL_KIND.pot);
    if (boxes.length) {
      // ROUND 87: per-instance kind attribute drives the close-up
      // detail shader (shutter slats, plain sign border, awning
      // stripes, parapet coping…) — zero extra tris/draw calls.
      box.setAttribute('aDetailKind', new THREE.InstancedBufferAttribute(new Float32Array(boxes.map((b) => b.k)), 1));
      const boxMat = new THREE.MeshLambertMaterial();
      patchEnvDetail(boxMat, ENV_PATCH.boxes);
      patchTextureDetail(boxMat, 'plaster'); // ROUND 89
      const inst = new THREE.InstancedMesh(box, boxMat, boxes.length);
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
    // DETAIL ROUND 1: 6 radial segments instead of 8 (32→24 tris; at tank size
    // the silhouette is unchanged) — funds the house-frontage geometry.
    // QUALITY ROUND 2 trim: 6 → 5 radial segments (24 → 20 tris).
    const tank = new THREE.CylinderGeometry(0.55, 0.55, 1.7, 5).rotateZ(Math.PI / 2);
    add('detail-tanks', tank, patchEnvDetailMat(new THREE.MeshStandardMaterial({ color: '#dfe3e8', metalness: 0.6, roughness: 0.3 }), ENV_PATCH.steelTank), this.tanks);
    // Black plastic water tank (Sintex-style): short wide cylinder, base at y=0.
    const blackTank = new THREE.CylinderGeometry(0.55, 0.58, 1.05, 5).translate(0, 0.525, 0);
    add('detail-black-tanks', blackTank, patchEnvDetailMat(new THREE.MeshLambertMaterial({ color: '#1d1f24' }), ENV_PATCH.blackTank), this.blackTanks);
    // Solar water heater: tilted collector panel with a horizontal tank along its top edge.
    const heater = mergeGeometries([
      new THREE.BoxGeometry(1.3, 0.06, 1.0).rotateX(-0.5).translate(0, 0.42, 0),
      new THREE.CylinderGeometry(0.26, 0.26, 1.3, 6).rotateZ(Math.PI / 2).translate(0, 0.78, -0.32),
      new THREE.BoxGeometry(0.07, 0.4, 0.07).translate(-0.55, 0.2, 0.38),
      new THREE.BoxGeometry(0.07, 0.4, 0.07).translate(0.55, 0.2, 0.38),
    ])!;
    add('detail-solar-heaters', heater, patchEnvDetailMat(new THREE.MeshStandardMaterial({ color: '#2c3e50', metalness: 0.35, roughness: 0.4 }), ENV_PATCH.solarHeater), this.solarHeaters);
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
    add('detail-ac-units', acBox, patchEnvDetailMat(new THREE.MeshLambertMaterial({ color: '#d9d9d3' }), ENV_PATCH.ac), this.acBoxes);
    add('detail-solar-panels', new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), patchEnvDetailMat(new THREE.MeshStandardMaterial({ color: '#16283f', metalness: 0.4, roughness: 0.35 }), ENV_PATCH.solarPanel), this.panels);
    // Satellite dish: shallow spherical cap opening upwards, tilted by the instance matrix.
    // DETAIL ROUND 1: 6×3 segments instead of 8×4 (56→30 tris).
    // QUALITY ROUND 2 trim: 5×2 segments (30→15 tris; a 0.9 m dish reads
    // the same from any normal viewing distance).
    const dish = new THREE.SphereGeometry(0.45, 5, 2, 0, Math.PI * 2, 0, 1.0).rotateX(Math.PI * 0.85);
    add('detail-dishes', dish, patchEnvDetailMat(new THREE.MeshLambertMaterial({ color: '#e5e7eb', side: THREE.DoubleSide }), ENV_PATCH.dish), this.dishes);
    const clothMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    patchTextureDetail(clothMat, 'fabric'); // ROUND 89 weave
    patchClothFlutter(clothMat); // ROUND 120: hems swing in the shared wind, wet cloth heavy
    add('detail-clotheslines', clotheslineGeometry(), clothMat, this.clotheslines, this.clotheslineColors);
    return g;
  }
}

