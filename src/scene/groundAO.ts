import * as THREE from 'three';
import type { LocalProjection } from '../geo/projection';
import type { AreaFeature, Building, LngLat, Waterway } from '../data/types';

/**
 * REALISM ROUND 3 — ground contact darkening (the footprint-texture AO
 * route identified in Quality Round 2 and deferred twice).
 *
 * The ground is a flat slab, so per-vertex darkening cannot ground the
 * buildings. Instead the real building footprints are rasterised once
 * per build into a distance field: every texel stores its distance to
 * the nearest footprint (0 inside, clamped at the falloff). Ground and
 * road shaders sample it and darken within ~3.5 m of a wall, so houses
 * sit in their own contact shadow instead of floating on flat earth.
 * Derived only from data footprints — no invented shadows, no new
 * geometry, no new draw calls. The field is generated on the main
 * thread by CityScene (footprints + projection live there) and handed
 * to the materials through per-material uniforms created by the
 * stylised patches (patchGroundTone / patchRoadWear); serialize.ts
 * re-creates those uniforms after the worker boundary, and the real
 * mode shares the same uniform objects through the copied userData.
 */

export interface GroundAOField {
  /** Row-major texels, row 0 = zMin (-depth/2), col 0 = xMin (-width/2). 255 = far. */
  data: Uint8Array;
  size: number;
}

export interface GroundAOUniforms {
  uGroundAO: { value: THREE.Texture };
  /** (minX, minZ, 1/width, 1/depth) in world metres. */
  uGroundAOBounds: { value: THREE.Vector4 };
  uGroundAOStrength: { value: number };
  /** REALISM ROUND 10: sun-stretch offset (metres, toward the sun). */
  uGroundAOSun: { value: THREE.Vector2 };
}

/**
 * REALISM ROUND 10: shared sun-stretch offset for the contact field.
 * One object shared by every ground material (VEH_NIGHT pattern);
 * CityScene updates it per frame from the sun direction. Sampling
 * the field at (xz + offset) shifts the darkening to the anti-sun
 * side of walls/canopies, so contact shade stretches away from a
 * low sun instead of hugging every wall equally at all hours.
 */
export const GROUND_AO_SUN = { value: new THREE.Vector2(0, 0) };

/**
 * Sun-stretch offset in metres for a sun direction (unit vector
 * pointing from the scene toward the sun). Zero at night / high sun
 * (elevation ≥ ~90° → 0), up to 3 m toward the sun at the horizon
 * (shade then reaches ~3 m further on the anti-sun side). Pure;
 * exported for tests.
 */
export function sunShadeOffset(dirX: number, dirY: number, dirZ: number): [number, number] {
  if (dirY <= 0.02) return [0, 0];
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-4) return [0, 0];
  const elev = Math.min(1, Math.max(0, dirY));
  const mag = 3 * (1 - elev) * (1 - elev);
  return [(dirX / len) * mag, (dirZ / len) * mag];
}

let emptyTex: THREE.DataTexture | null = null;
/** Shared 1×1 white texture so the sampler is always valid before CityScene sets the real field. */
export function emptyGroundAOTexture(): THREE.DataTexture {
  if (!emptyTex) {
    emptyTex = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    emptyTex.needsUpdate = true;
  }
  return emptyTex;
}

export function createGroundAOUniforms(): GroundAOUniforms {
  return {
    uGroundAO: { value: emptyGroundAOTexture() },
    uGroundAOBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uGroundAOStrength: { value: 0 },
    uGroundAOSun: GROUND_AO_SUN,
  };
}

export const GROUND_AO_DECLS = /* glsl */ `
uniform sampler2D uGroundAO;
uniform vec4 uGroundAOBounds;
uniform float uGroundAOStrength;
uniform vec2 uGroundAOSun;`;

/** GLSL snippet multiplying diffuseColor by the contact field at world XZ `xzExpr`. */
export function groundAOSampleGLSL(xzExpr: string): string {
  return /* glsl */ `
          // REALISM ROUND 3: contact darkening from the footprint
          // distance field (groundAO.ts) — ground/roads darken within
          // ~3.5 m of a real building wall. Strength 0 until CityScene
          // supplies the field, so unbuilt scenes are unaffected.
          {
            // REALISM ROUND 10: sample toward the sun so the shade
            // stretches to the anti-sun side at low sun (offset 0 at
            // noon/night — daytime read at high sun is unchanged).
            vec2 aoUv = ((${xzExpr} + uGroundAOSun) - uGroundAOBounds.xy) * uGroundAOBounds.zw;
            float aoIn = smoothstep(-0.01, 0.01, aoUv.x) * smoothstep(1.01, 0.99, aoUv.x)
              * smoothstep(-0.01, 0.01, aoUv.y) * smoothstep(1.01, 0.99, aoUv.y);
            float aoV = texture2D(uGroundAO, clamp(aoUv, 0.0, 1.0)).r;
            diffuseColor.rgb *= 1.0 - uGroundAOStrength * aoIn * (1.0 - aoV);
          }`;
}

const pointInRing = (x: number, z: number, ring: [number, number][]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

/**
 * Rasterise the building footprints over the build rectangle
 * ([-width/2, width/2] × [-depth/2, depth/2] in projected metres) and
 * compute a two-pass chamfer distance transform. Returns null when
 * there is nothing to darken against.
 */
export function buildGroundAOField(
  buildings: Building[],
  proj: LocalProjection,
  width: number,
  depth: number,
  size = 1024,
  falloff = 3.5,
  trees: LngLat[] = [],
): GroundAOField | null {
  if ((!buildings.length && !trees.length) || width <= 0 || depth <= 0 || size < 8) return null;
  const texelW = width / size;
  const texelD = depth / size;
  const diag = Math.hypot(texelW, texelD);
  const dist = new Float32Array(size * size).fill(Infinity);
  let any = false;
  for (const b of buildings) {
    const ring = b.polygon[0];
    if (!ring || ring.length < 3) continue;
    const pts = ring.map((p) => proj.project(p));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const c0 = Math.max(0, Math.floor((minX + width / 2) / texelW));
    const c1 = Math.min(size - 1, Math.floor((maxX + width / 2) / texelW));
    const r0 = Math.max(0, Math.floor((minZ + depth / 2) / texelD));
    const r1 = Math.min(size - 1, Math.floor((maxZ + depth / 2) / texelD));
    if (c1 < c0 || r1 < r0) continue;
    for (let r = r0; r <= r1; r++) {
      const z = -depth / 2 + (r + 0.5) * texelD;
      for (let c = c0; c <= c1; c++) {
        const x = -width / 2 + (c + 0.5) * texelW;
        if (pointInRing(x, z, pts)) {
          dist[r * size + c] = 0;
          any = true;
        }
      }
    }
  }
  // REALISM ROUND 9: real data trees shade the ground too. Each data
  // tree's canopy is rasterised as a disc (crown main lobe r≈1.9 m at
  // the instanced scale range 0.8–1.4, landscape.ts — 2.2 m is the
  // mid-range canopy radius; the 3.5 m field falloff softens the edge
  // into a shade margin). Only data.trees positions are used — never
  // the procedural fill trees — so the shade sits under real trees.
  const CANOPY_R = 2.2;
  for (const t of trees) {
    const [tx, tz] = proj.project(t);
    const c0 = Math.max(0, Math.floor((tx - CANOPY_R + width / 2) / texelW));
    const c1 = Math.min(size - 1, Math.floor((tx + CANOPY_R + width / 2) / texelW));
    const r0 = Math.max(0, Math.floor((tz - CANOPY_R + depth / 2) / texelD));
    const r1 = Math.min(size - 1, Math.floor((tz + CANOPY_R + depth / 2) / texelD));
    if (c1 < c0 || r1 < r0) continue;
    for (let r = r0; r <= r1; r++) {
      const z = -depth / 2 + (r + 0.5) * texelD;
      for (let c = c0; c <= c1; c++) {
        const x = -width / 2 + (c + 0.5) * texelW;
        if ((x - tx) * (x - tx) + (z - tz) * (z - tz) <= CANOPY_R * CANOPY_R) {
          dist[r * size + c] = 0;
          any = true;
        }
      }
    }
  }
  if (!any) return null;
  return distanceField(dist, size, texelW, texelD, diag, falloff);
}

/** Two-pass chamfer distance transform (anisotropic texel weights) + smoothstep falloff packing. */
function distanceField(dist: Float32Array, size: number, texelW: number, texelD: number, diag: number, falloff: number): GroundAOField {
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const i = r * size + c;
      let d = dist[i];
      if (c > 0) d = Math.min(d, dist[i - 1] + texelW);
      if (r > 0) {
        d = Math.min(d, dist[i - size] + texelD);
        if (c > 0) d = Math.min(d, dist[i - size - 1] + diag);
        if (c < size - 1) d = Math.min(d, dist[i - size + 1] + diag);
      }
      dist[i] = d;
    }
  }
  for (let r = size - 1; r >= 0; r--) {
    for (let c = size - 1; c >= 0; c--) {
      const i = r * size + c;
      let d = dist[i];
      if (c < size - 1) d = Math.min(d, dist[i + 1] + texelW);
      if (r < size - 1) {
        d = Math.min(d, dist[i + size] + texelD);
        if (c < size - 1) d = Math.min(d, dist[i + size + 1] + diag);
        if (c > 0) d = Math.min(d, dist[i + size - 1] + diag);
      }
      dist[i] = d;
    }
  }
  const data = new Uint8Array(size * size);
  for (let i = 0; i < dist.length; i++) {
    const t = Math.min(1, dist[i] / falloff);
    data[i] = Math.round(255 * (t * t * (3 - 2 * t)));
  }
  return { data, size };
}

export function groundAOTexture(field: GroundAOField): THREE.DataTexture {
  const tex = new THREE.DataTexture(field.data, field.size, field.size, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  // REALISM ROUND 9: anisotropic filtering so the contact/damp fields
  // stay sharp at grazing street-level angles instead of smearing
  // along the view direction (three clamps to the GPU maximum).
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * REALISM ROUND 7 — water-damp ground field (closes the R6 recorded
 * future work: "a true water-distance ground field remains future
 * work"; R6 only darkened the water's own banks). The same distance-
 * field pattern as the contact AO above, rasterised from the real
 * water instead of the buildings: waterway ribbons at their data
 * width (landscape.ts draws the water surface at `w.width`) plus
 * water area polygons. Ground shaders darken toward the water over
 * ~6 m — the wet soil margin where a bank meets the channel.
 * Intermittent/seasonal channels are excluded: landscape.ts draws
 * them as a dry gravel bed with no water surface, so there is no
 * standing water to dampen the margin. Derived only from data
 * water — no invented damp, no new geometry, no new draw calls.
 * Sampled by the stylised ground tone patch and the realistic
 * soil/greens surfaces only (never roads, so bridges stay dry).
 */

export type WaterDampField = GroundAOField;

export interface WaterDampUniforms {
  uWaterDamp: { value: THREE.Texture };
  /** (minX, minZ, 1/width, 1/depth) in world metres. */
  uWaterDampBounds: { value: THREE.Vector4 };
  uWaterDampStrength: { value: number };
}

export function createWaterDampUniforms(): WaterDampUniforms {
  return {
    uWaterDamp: { value: emptyGroundAOTexture() },
    uWaterDampBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
    uWaterDampStrength: { value: 0 },
  };
}

export const WATER_DAMP_DECLS = /* glsl */ `
uniform sampler2D uWaterDamp;
uniform vec4 uWaterDampBounds;
uniform float uWaterDampStrength;`;

/** GLSL snippet darkening diffuseColor toward wet soil at world XZ `xzExpr`. */
export function waterDampSampleGLSL(xzExpr: string): string {
  return /* glsl */ `
          // REALISM ROUND 7: wet-soil margin from the water-distance
          // field (groundAO.ts) — ground darkens toward real water
          // over ~6 m. Strength 0 until CityScene supplies the field,
          // so unbuilt scenes are unaffected.
          {
            vec2 wdUv = (${xzExpr} - uWaterDampBounds.xy) * uWaterDampBounds.zw;
            float wdIn = smoothstep(-0.01, 0.01, wdUv.x) * smoothstep(1.01, 0.99, wdUv.x)
              * smoothstep(-0.01, 0.01, wdUv.y) * smoothstep(1.01, 0.99, wdUv.y);
            float wdV = texture2D(uWaterDamp, clamp(wdUv, 0.0, 1.0)).r;
            float wdWet = (1.0 - wdV) * uWaterDampStrength * wdIn;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.70), wdWet);
          }`;
}

/**
 * REALISM ROUND 8: wet-sheen companion to waterDampSampleGLSL for
 * Standard-material surfaces (real mode soil/greens) — wet soil is
 * smoother, so roughness eases toward 0.55 where the R7 damp field
 * says the ground is wet (same strength family as the MAH damp
 * patches). Requires the WATER_DAMP_DECLS uniforms and an `rRough`
 * variable in scope; stylised Lambert surfaces must NOT use this.
 */
export function waterDampRoughGLSL(xzExpr: string): string {
  return /* glsl */ `
          {
            vec2 wrUv = (${xzExpr} - uWaterDampBounds.xy) * uWaterDampBounds.zw;
            float wrIn = smoothstep(-0.01, 0.01, wrUv.x) * smoothstep(1.01, 0.99, wrUv.x)
              * smoothstep(-0.01, 0.01, wrUv.y) * smoothstep(1.01, 0.99, wrUv.y);
            float wrV = texture2D(uWaterDamp, clamp(wrUv, 0.0, 1.0)).r;
            float wrWet = (1.0 - wrV) * uWaterDampStrength * wrIn;
            rRough = mix(rRough, 0.55, wrWet * 0.5);
          }`;
}

/** Squared distance from point (x,z) to segment (ax,az)-(bx,bz). */
const dist2ToSegment = (x: number, z: number, ax: number, az: number, bx: number, bz: number): number => {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  const px = ax + dx * t - x, pz = az + dz * t - z;
  return px * px + pz * pz;
};

/**
 * Rasterise the real water (waterway ribbons at data width + water
 * area polygons) over the build rectangle and compute the chamfer
 * distance transform. Returns null when there is no water.
 */
export function buildWaterDampField(
  waterways: Waterway[],
  areas: AreaFeature[],
  proj: LocalProjection,
  width: number,
  depth: number,
  size = 1024,
  falloff = 6,
): WaterDampField | null {
  if (width <= 0 || depth <= 0 || size < 8) return null;
  const texelW = width / size;
  const texelD = depth / size;
  const diag = Math.hypot(texelW, texelD);
  const dist = new Float32Array(size * size).fill(Infinity);
  let any = false;
  const colOf = (x: number) => Math.floor((x + width / 2) / texelW);
  const rowOf = (z: number) => Math.floor((z + depth / 2) / texelD);
  // Waterway ribbons: texels within half the data width of the
  // centreline are water (the same width landscape.ts draws).
  for (const w of waterways) {
    if (w.intermittent || w.line.length < 2 || !(w.width > 0)) continue;
    const pts = w.line.map((p) => proj.project(p));
    const half = w.width / 2;
    const half2 = half * half;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const c0 = Math.max(0, colOf(Math.min(ax, bx) - half));
      const c1 = Math.min(size - 1, colOf(Math.max(ax, bx) + half));
      const r0 = Math.max(0, rowOf(Math.min(az, bz) - half));
      const r1 = Math.min(size - 1, rowOf(Math.max(az, bz) + half));
      if (c1 < c0 || r1 < r0) continue;
      for (let r = r0; r <= r1; r++) {
        const z = -depth / 2 + (r + 0.5) * texelD;
        for (let c = c0; c <= c1; c++) {
          const x = -width / 2 + (c + 0.5) * texelW;
          if (dist2ToSegment(x, z, ax, az, bx, bz) <= half2) {
            dist[r * size + c] = 0;
            any = true;
          }
        }
      }
    }
  }
  // Water area polygons (lakes/ponds): inside the outer ring, outside holes.
  for (const a of areas) {
    if (a.kind !== 'water') continue;
    const rings = a.polygon.map((ring) => ring.map((p) => proj.project(p)));
    const outer = rings[0];
    if (!outer || outer.length < 3) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of outer) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const c0 = Math.max(0, colOf(minX));
    const c1 = Math.min(size - 1, colOf(maxX));
    const r0 = Math.max(0, rowOf(minZ));
    const r1 = Math.min(size - 1, rowOf(maxZ));
    if (c1 < c0 || r1 < r0) continue;
    for (let r = r0; r <= r1; r++) {
      const z = -depth / 2 + (r + 0.5) * texelD;
      for (let c = c0; c <= c1; c++) {
        const x = -width / 2 + (c + 0.5) * texelW;
        if (!pointInRing(x, z, outer)) continue;
        if (rings.slice(1).some((hole) => hole.length >= 3 && pointInRing(x, z, hole))) continue;
        dist[r * size + c] = 0;
        any = true;
      }
    }
  }
  if (!any) return null;
  return distanceField(dist, size, texelW, texelD, diag, falloff);
}

/** Same texture shape as the contact-AO field (red channel, mipmapped). */
export function waterDampTexture(field: WaterDampField): THREE.DataTexture {
  return groundAOTexture(field);
}
