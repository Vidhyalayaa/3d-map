import * as THREE from 'three';
import type { LocalProjection } from '../geo/projection';
import type { Building } from '../data/types';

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
  };
}

export const GROUND_AO_DECLS = /* glsl */ `
uniform sampler2D uGroundAO;
uniform vec4 uGroundAOBounds;
uniform float uGroundAOStrength;`;

/** GLSL snippet multiplying diffuseColor by the contact field at world XZ `xzExpr`. */
export function groundAOSampleGLSL(xzExpr: string): string {
  return /* glsl */ `
          // REALISM ROUND 3: contact darkening from the footprint
          // distance field (groundAO.ts) — ground/roads darken within
          // ~3.5 m of a real building wall. Strength 0 until CityScene
          // supplies the field, so unbuilt scenes are unaffected.
          {
            vec2 aoUv = (${xzExpr} - uGroundAOBounds.xy) * uGroundAOBounds.zw;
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
): GroundAOField | null {
  if (!buildings.length || width <= 0 || depth <= 0 || size < 8) return null;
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
  if (!any) return null;
  // Two-pass chamfer distance transform (anisotropic texel weights).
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
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
