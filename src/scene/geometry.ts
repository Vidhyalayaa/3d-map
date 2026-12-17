import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type XZ = [number, number];

/** Accumulates triangles with position / normal / color into one buffer. */
export class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  seeds: number[] = [];
  bids: number[] = [];
  lats: number[] = [];
  /** Animation Round 2: per-vertex water flow (aFlow vec2: unit direction
   *  × speed factor; zero = still water). */
  flows: number[] = [];
  /** Animation Round 3: per-vertex water foam factor (aFoam: 0 = calm,
   *  1 = full foam at bridge piers/abutments, baked from data crossings). */
  foams: number[] = [];
  private seed = 0;
  private bid = -1;
  private lat = 0;
  private flow: [number, number] = [0, 0];
  private foam = 0;
  private color = new THREE.Color();

  setColor(c: THREE.ColorRepresentation) {
    this.color.set(c);
    return this;
  }

  setSeed(s: number) {
    this.seed = s;
    return this;
  }

  /** Building index written to the aBid attribute (picking, #10). */
  setBid(i: number) {
    this.bid = i;
    return this;
  }

  /** Animation Round 2: flow vector (direction × speed) written to aFlow. */
  setFlow(x: number, z: number) {
    this.flow = [x, z];
    return this;
  }

  /** Animation Round 3: foam factor (0..1) written to aFoam. */
  setFoam(f: number) {
    this.foam = f;
    return this;
  }

  tri(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like) {
    this.triS(a, b, c, this.seed, this.seed, this.seed);
  }

  /** Triangle with a per-vertex seed (aSeed), e.g. distance along a kerb for shader striping. */
  triS(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, sa: number, sb: number, sc: number) {
    this.triFull(a, b, c, sa, sb, sc, this.lat, this.lat, this.lat);
  }

  /** Triangle with per-vertex seeds and lateral offsets (aLat: -1..1 across a ribbon). */
  triFull(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, sa: number, sb: number, sc: number, la: number, lb: number, lc: number) {
    this.pushTri(a, b, c, sa, sb, sc, la, lb, lc, this.flow, this.flow, this.flow, this.foam, this.foam, this.foam);
  }

  /** Animation Round 2: triangle with per-vertex flow vectors (aFlow). */
  triFlow(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, fa: [number, number], fb: [number, number], fc: [number, number]) {
    this.pushTri(a, b, c, this.seed, this.seed, this.seed, this.lat, this.lat, this.lat, fa, fb, fc, this.foam, this.foam, this.foam);
  }

  /** Animation Round 3: water triangle — per-vertex flow (aFlow), lateral
   *  position across the channel (aLat: -1 bank … 0 centre … +1 bank) and
   *  foam factor (aFoam) so the shader can vary speed across the channel,
   *  foam the banks, and churn around bridge piers. */
  triWater(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, fa: [number, number], fb: [number, number], fc: [number, number], la: number, lb: number, lc: number, foa: number, fob: number, foc: number) {
    this.pushTri(a, b, c, this.seed, this.seed, this.seed, la, lb, lc, fa, fb, fc, foa, fob, foc);
  }

  private pushTri(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, sa: number, sb: number, sc: number, la: number, lb: number, lc: number, fa: [number, number], fb: [number, number], fc: [number, number], foa: number, fob: number, foc: number) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const pts = [a, b, c];
    const ss = [sa, sb, sc];
    const ls = [la, lb, lc];
    const fs = [fa, fb, fc];
    const fos = [foa, fob, foc];
    for (let i = 0; i < 3; i++) {
      const p = pts[i];
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(nx, ny, nz);
      this.colors.push(this.color.r, this.color.g, this.color.b);
      this.seeds.push(ss[i]);
      this.bids.push(this.bid);
      this.lats.push(ls[i]);
      this.flows.push(fs[i][0], fs[i][1]);
      this.foams.push(fos[i]);
    }
  }

  /** Triangle forced to face up (+y), whatever the input winding. */
  triUp(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like) {
    const ny = (c.x - a.x) * (b.z - a.z) - (b.x - a.x) * (c.z - a.z);
    if (ny >= 0) this.tri(a, b, c);
    else this.tri(a, c, b);
  }

  /** Triangle forced to face down (−y). */
  triDown(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like) {
    const ny = (c.x - a.x) * (b.z - a.z) - (b.x - a.x) * (c.z - a.z);
    if (ny <= 0) this.tri(a, b, c);
    else this.tri(a, c, b);
  }

  /** Triangle facing away from `centre`. */
  triOut(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, centre: THREE.Vector3Like) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a.x + b.x + c.x) / 3 - centre.x, my = (a.y + b.y + c.y) / 3 - centre.y, mz = (a.z + b.z + c.z) / 3 - centre.z;
    if (nx * mx + ny * my + nz * mz < 0) this.tri(a, c, b);
    else this.tri(a, b, c);
  }

  /** Quad a-b-c-d, counter-clockwise when seen from the front. */
  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** Quad with per-vertex seeds (see triS). */
  quadS(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, sa: number, sb: number, sc: number, sd: number) {
    this.triS(a, b, c, sa, sb, sc);
    this.triS(a, c, d, sa, sc, sd);
  }

  /** Quad with per-vertex lateral offsets (aLat) and the builder's current seed. */
  quadL(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, la: number, lb: number, lc: number, ld: number) {
    this.triFull(a, b, c, this.seed, this.seed, this.seed, la, lb, lc);
    this.triFull(a, c, d, this.seed, this.seed, this.seed, la, lc, ld);
  }

  /** Animation Round 2: quad with per-vertex flow vectors (aFlow). */
  quadFlow(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, fa: [number, number], fb: [number, number], fc: [number, number], fd: [number, number]) {
    this.triFlow(a, b, c, fa, fb, fc);
    this.triFlow(a, c, d, fa, fc, fd);
  }

  /** Animation Round 3: water quad — per-vertex flow, lateral and foam. */
  quadWater(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, fa: [number, number], fb: [number, number], fc: [number, number], fd: [number, number], la: number, lb: number, lc: number, ld: number, foa: number, fob: number, foc: number, fod: number) {
    this.triWater(a, b, c, fa, fb, fc, la, lb, lc, foa, fob, foc);
    this.triWater(a, c, d, fa, fc, fd, la, lc, ld, foa, foc, fod);
  }

  get empty() {
    return this.positions.length === 0;
  }

  build(withSeed = false, withBid = false, withLat = false, withFlow = false, withFoam = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (withSeed) g.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.seeds, 1));
    if (withBid) g.setAttribute('aBid', new THREE.Float32BufferAttribute(this.bids, 1));
    if (withLat) g.setAttribute('aLat', new THREE.Float32BufferAttribute(this.lats, 1));
    if (withFlow) g.setAttribute('aFlow', new THREE.Float32BufferAttribute(this.flows, 2));
    if (withFoam) g.setAttribute('aFoam', new THREE.Float32BufferAttribute(this.foams, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const v = (x: number, y: number, z: number) => ({ x, y, z });

/**
 * Flat ribbon along a polyline (x/z), with per-vertex heights.
 * Emits upward-facing triangles; optionally side skirts down to `bottom` offsets.
 */
export function ribbon(
  mb: MeshBuilder,
  pts: XZ[],
  heights: number[],
  width: number,
  opts: { offset?: number; skirt?: number; seeds?: number[]; lat?: boolean; flow?: number; flowVecs?: [number, number][]; foam?: number[] } = {},
) {
  if (pts.length < 2) return;
  const half = width / 2;
  const off = opts.offset ?? 0;
  // Animation Round 2: per-vertex flow vectors (travel direction along the
  // polyline × speed factor) for water surfaces — the shader scrolls its
  // ripple pattern downstream along the data direction. Animation Round 3:
  // callers may pass precomputed `flowVecs` (confluence-blended at stream
  // junctions) and per-point `foam` (bridge-pier churn baked from data
  // crossings); the ribbon also writes its lateral position (aLat) so the
  // shader can run the current faster mid-channel and foam the banks.
  const flows: [number, number][] | null = opts.flow === undefined && !opts.flowVecs ? null : opts.flowVecs ?? pts.map((_, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const cur = pts[i];
    const d1 = norm2(cur[0] - prev[0], cur[1] - prev[1]);
    const d2 = norm2(next[0] - cur[0], next[1] - cur[1]);
    let tx = d1[0] + d2[0], tz = d1[1] + d2[1];
    if (i === 0) [tx, tz] = d2;
    else if (i === pts.length - 1) [tx, tz] = d1;
    const t = norm2(tx, tz);
    return [t[0] * opts.flow!, t[1] * opts.flow!] as [number, number];
  });
  // Normalised lateral position for shaders (road-edge dust): -1 at one edge,
  // +1 at the other, 0 on the centreline. Normalised by half-width + |offset|
  // so offset ribbons (drains, parapets) also stay inside ±1.
  const latNorm = half + Math.abs(off) || 1;
  const latL = (off - half) / latNorm;
  const latR = (off + half) / latNorm;
  const left: THREE.Vector3Like[] = [];
  const right: THREE.Vector3Like[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [nx, nz, scale] = miterNormal(pts, i);
    const [x, z] = pts[i];
    const y = heights[i];
    const l = (off - half) * scale;
    const r = (off + half) * scale;
    left.push(v(x + nx * l, y, z + nz * l));
    right.push(v(x + nx * r, y, z + nz * r));
  }
  for (let i = 0; i < pts.length - 1; i++) {
    // The miter normal points to the right of travel, so left→right→right'→left' faces up.
    if (flows) {
      const foa = opts.foam?.[i] ?? 0;
      const fob = opts.foam?.[i + 1] ?? 0;
      mb.quadWater(left[i], right[i], right[i + 1], left[i + 1], flows[i], flows[i], flows[i + 1], flows[i + 1], latL, latR, latR, latL, foa, foa, fob, fob);
      continue;
    }
    const sa = opts.seeds?.[i];
    const sb = opts.seeds?.[i + 1];
    if (sa != null && sb != null) {
      mb.quadS(left[i], right[i], right[i + 1], left[i + 1], sa, sa, sb, sb);
      if (opts.skirt) {
        const s = opts.skirt;
        const lb = (p: THREE.Vector3Like) => v(p.x, p.y - s, p.z);
        mb.quadS(left[i], left[i + 1], lb(left[i + 1]), lb(left[i]), sa, sb, sb, sa);
        mb.quadS(right[i], lb(right[i]), lb(right[i + 1]), right[i + 1], sa, sa, sb, sb);
        mb.quadS(lb(left[i]), lb(left[i + 1]), lb(right[i + 1]), lb(right[i]), sa, sb, sb, sa);
      }
      continue;
    }
    if (opts.lat) {
      mb.quadL(left[i], right[i], right[i + 1], left[i + 1], latL, latR, latR, latL);
      if (opts.skirt) {
        const s = opts.skirt;
        const lb = (p: THREE.Vector3Like) => v(p.x, p.y - s, p.z);
        mb.quadL(left[i], left[i + 1], lb(left[i + 1]), lb(left[i]), latL, latL, latL, latL);
        mb.quadL(right[i], lb(right[i]), lb(right[i + 1]), right[i + 1], latR, latR, latR, latR);
        mb.quadL(lb(left[i]), lb(left[i + 1]), lb(right[i + 1]), lb(right[i]), latL, latL, latR, latR);
      }
      continue;
    }
    mb.quad(left[i], right[i], right[i + 1], left[i + 1]);
    if (opts.skirt) {
      const s = opts.skirt;
      const lb = (p: THREE.Vector3Like) => v(p.x, p.y - s, p.z);
      mb.quad(left[i], left[i + 1], lb(left[i + 1]), lb(left[i]));
      mb.quad(right[i], lb(right[i]), lb(right[i + 1]), right[i + 1]);
      mb.quad(lb(left[i]), lb(left[i + 1]), lb(right[i + 1]), lb(right[i]));
    }
  }
}

/**
 * Animation Round 3: cross-channel current profile — real rivers run
 * fastest mid-channel and slowest against the banks (boundary friction).
 * `lat` is the normalised lateral position (-1 bank … 0 centre … +1 bank);
 * the profile is parabolic: 1.0 at the centre, 0.45 at the banks. The water
 * shaders use the identical formula (pinned by test against the GLSL).
 */
export function flowProfileFor(lat: number): number {
  const l = Math.max(-1, Math.min(1, lat));
  return 1 - 0.55 * l * l;
}

/**
 * Animation Round 3: foam churn baked at a bridge crossing (pier/abutment
 * where a data road crosses data water). Foam is strongest at the crossing
 * and trails downstream (the wake), fading quickly upstream. `along` is the
 * signed distance from the crossing measured along the waterway in the flow
 * direction (negative = upstream of the crossing).
 */
export function foamForCrossing(along: number): number {
  const reach = along >= 0 ? 26 : 7;
  const t = 1 - Math.abs(along) / reach;
  return t <= 0 ? 0 : Math.pow(t, 1.5) * 0.9;
}

/** Unit normal pointing to the right of travel direction, plus miter scale (clamped). */
export function miterNormal(pts: XZ[], i: number): [number, number, number] {
  const prev = pts[Math.max(0, i - 1)];
  const next = pts[Math.min(pts.length - 1, i + 1)];
  const cur = pts[i];
  const d1 = norm2(cur[0] - prev[0], cur[1] - prev[1]);
  const d2 = norm2(next[0] - cur[0], next[1] - cur[1]);
  let tx = d1[0] + d2[0];
  let tz = d1[1] + d2[1];
  if (i === 0) [tx, tz] = d2;
  else if (i === pts.length - 1) [tx, tz] = d1;
  const t = norm2(tx, tz);
  // Right-hand normal in x/z (z points south): rotate tangent by -90° around y.
  const n: [number, number] = [-t[1], t[0]];
  const dot = i === 0 || i === pts.length - 1 ? 1 : n[0] * -d2[1] + n[1] * d2[0];
  return [n[0], n[1], 1 / Math.max(0.35, Math.abs(dot))];
}

function norm2(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

export function polylineLength(pts: XZ[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

/** Walks a polyline and calls `fn` every `step` meters with position and unit direction. */
export function sampleAlong(pts: XZ[], step: number, fn: (x: number, z: number, dx: number, dz: number, i: number, dist: number) => void, start = step / 2) {
  let carry = start;
  let dist = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    let s = carry;
    while (s <= len) {
      fn(ax + dx * s, az + dz * s, dx, dz, i - 1, dist + s);
      s += step;
    }
    carry = s - len;
    dist += len;
  }
}

/** Builds a THREE.Shape from projected rings (outer + holes). Shape space: (x, -z). */
export function shapeFromRings(rings: XZ[][]): THREE.Shape | null {
  if (!rings.length || rings[0].length < 3) return null;
  const toV2 = (r: XZ[]) => r.map(([x, z]) => new THREE.Vector2(x, -z));
  let outer = toV2(rings[0]);
  if (THREE.ShapeUtils.isClockWise(outer)) outer = outer.reverse();
  const shape = new THREE.Shape(outer);
  for (const h of rings.slice(1)) {
    if (h.length < 3) continue;
    let hole = toV2(h);
    if (!THREE.ShapeUtils.isClockWise(hole)) hole = hole.reverse();
    shape.holes.push(new THREE.Path(hole));
  }
  return shape;
}

/** Flat horizontal polygon at height y, facing up. */
export function flatPolygon(rings: XZ[][], y: number, color: THREE.ColorRepresentation): THREE.BufferGeometry | null {
  const shape = shapeFromRings(rings);
  if (!shape) return null;
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.index ? g.toNonIndexed() : g;
}

export function merge(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const filtered = geoms.filter((g) => g.attributes.position.count > 0);
  if (!filtered.length) return null;
  // R108: mergeGeometries refuses mixed indexed/non-indexed lists;
  // normalise (guarded, so no toNonIndexed warning) when mixed.
  const mixed = filtered.some((g) => !!g.index) && filtered.some((g) => !g.index);
  const list = mixed ? filtered.map((g) => (g.index ? g.toNonIndexed() : g)) : filtered;
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (mixed) for (const g of filtered) if (!list.includes(g)) g.dispose();
  return m;
}
