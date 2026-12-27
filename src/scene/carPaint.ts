/**
 * REALISM ROADMAP item 2 — clearcoat flake shader.
 *
 * Car paint is a two-layer system: a coloured base coat full of tiny metallic
 * flakes, sealed under a smooth dielectric clear coat. The existing finish
 * (vehicleFinish.ts) adds a flat brightness speckle; this adds the actual
 * flake layer:
 *
 * - **Object-space flake cells** (so flakes stay glued to the body as the car
 *   moves): each ~7 mm cell has a random centre, coverage and tilt.
 * - **Micro-facet normal perturbation** on the base coat only (the clear coat
 *   normal stays smooth, so the sharp sky reflection is untouched): the base
 *   normal tilts toward the flake's random direction, which makes the diffuse
 *   and base specular highlights twinkle as the view angle changes.
 * - **Per-flake roughness + half-vector glint**: flakes are slightly rougher or
 *   glossier than the base and add a tight specular sparkle when the flake
 *   normal lines up with the half-vector of the directional light, weighted by
 *   the clearcoat amount.
 * - **Distance fade**: `flakeFadeFor(distance)` goes to zero by 50 m and the
 *   shader also fades on `fwidth`, so distant paint is smooth with no shimmer.
 *
 * No new draw calls or passes; the flake cell maths is mirrored in TS for unit
 * tests. Applied to the hero car, the detailed drive vehicles and the ride
 * vehicles; traffic instancing keeps its cheaper hash sparkle.
 */
import * as THREE from 'three';

/** Distance (m) at which the metallic flake layer fades out completely. */
export const FLAKE_FADE_M = 50;
/** Flake cells per metre (≈ 7 mm cells). */
export const FLAKE_DENSITY = 140;

/** Flake strength 0..1 by camera distance: full up close, zero by FLAKE_FADE_M. Pure. */
export function flakeFadeFor(distanceM: number): number {
  const d = Number.isFinite(distanceM) ? Math.max(0, distanceM) : FLAKE_FADE_M;
  return Math.min(1, Math.max(0, 1 - d / FLAKE_FADE_M));
}

export interface FlakeCell {
  /** 0..1 flake coverage at this surface point. */
  cover: number;
  /** Random tilt of the flake normal, each component in [-1, 1]. */
  tiltX: number;
  tiltY: number;
  /** Random flake brightness 0..1. */
  brightness: number;
}

/** Same hash as the shader: `cpHash3`. */
function hash3(x: number, y: number): [number, number, number] {
  const f = (v: number) => v - Math.floor(v);
  let px = f(x * 0.1031), py = f(y * 0.1030), pz = f(x * 0.0973);
  const d = px * (py + 33.33) + py * (px + 33.33) + pz * (pz + 33.33);
  px += d; py += d; pz += d;
  return [f((px + py) * pz), f((px + pz) * py), f((py + pz) * px)];
}

/**
 * Deterministic flake cell at surface coordinates (u, v) in metres. Mirrors the
 * GLSL in `CAR_PAINT_FLAKE_GLSL`. Pure/testable.
 */
export function flakeCell(u: number, v: number, density = FLAKE_DENSITY): FlakeCell {
  const x = u * density, y = v * density;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const [hx, hy, hz] = hash3(ix, iy);
  const cx = 0.25 + hx * 0.5, cy = 0.25 + hy * 0.5;
  const r = Math.hypot(fx - cx, fy - cy);
  const disc = Math.max(0, Math.min(1, 1 - (r - 0.16) / (0.34 - 0.16)));
  const sparse = hz >= 0.35 ? 1 : 0;
  return {
    cover: disc * disc * (3 - 2 * disc) * sparse,
    tiltX: hx * 2 - 1,
    tiltY: hy * 2 - 1,
    brightness: 0.55 + 0.45 * hz,
  };
}

export const CAR_PAINT_FLAKE_GLSL = /* glsl */ `
  // REALISM item 2: clearcoat metallic flakes. Object-space cells so the
  // flakes stick to the body; only the base coat normal is perturbed, the
  // clear coat normal stays smooth.
  vec3 cpHash3(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }
  float cpFlakeCover = 0.0;
  float cpFlakeBright = 0.0;
  float cpFlakeClearcoat = 1.0;
`;

/**
 * Chain the clearcoat-flake layer onto a physical paint material. Idempotent;
 * extends the program cache key so patched and unpatched programs compile
 * separately.
 */
export function patchCarPaintFlakes<T extends THREE.MeshPhysicalMaterial>(mat: T, seed = 0): T {
  if (mat.userData.carPaintFlakesPatched) return mat;
  mat.userData.carPaintFlakesPatched = true;
  const s = Number.isFinite(seed) ? Math.abs(Math.floor(seed)) % 9973 : 0;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarPaintPos;\nvarying vec3 vCarPaintNor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPaintPos = position;\nvCarPaintNor = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCarPaintPos;\nvarying vec3 vCarPaintNor;\n${CAR_PAINT_FLAKE_GLSL}`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 cpN0 = normalize(vCarPaintNor);
          vec2 cpPlane = abs(cpN0.y) < 0.9 ? vCarPaintPos.xz : vCarPaintPos.xy;
          vec2 cpP = cpPlane * ${FLAKE_DENSITY.toFixed(1)} + ${s.toFixed(1)};
          vec2 cpCell = floor(cpP);
          vec2 cpF = fract(cpP);
          vec3 cpH = cpHash3(cpCell);
          vec2 cpC = 0.25 + cpH.xy * 0.5;
          float cpR = length(cpF - cpC);
          float cpAA = max(fwidth(cpP.x), fwidth(cpP.y));
          float cpFade = clamp(1.0 - length(vViewPosition) / ${FLAKE_FADE_M.toFixed(1)}, 0.0, 1.0);
          float cpDisc = 1.0 - smoothstep(0.16, 0.34, cpR);
          float cpCover = cpDisc * step(0.35, cpH.z) * cpFade * clamp(1.2 - cpAA, 0.0, 1.0);
          cpFlakeCover = cpCover;
          cpFlakeBright = 0.55 + 0.45 * cpH.z;
          vec3 cpN = normalize(normal);
          vec3 cpUp = abs(cpN.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 cpT = normalize(cross(cpUp, cpN));
          vec3 cpB = cross(cpN, cpT);
          vec2 cpTilt = cpH.xy * 2.0 - 1.0;
          normal = normalize(cpN + (cpT * cpTilt.x + cpB * cpTilt.y) * 0.42 * cpCover);
          roughnessFactor = clamp(roughnessFactor + (cpH.x - 0.5) * 0.14 * cpCover, 0.035, 1.0);
          #ifdef USE_CLEARCOAT
            cpFlakeClearcoat = clearcoat;
          #endif
        }`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
        #if NUM_DIR_LIGHTS > 0
        if (cpFlakeCover > 0.001) {
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
            vec3 cpL = directionalLights[i].direction;
            vec3 cpHalf = normalize(cpL + geometryViewDir);
            float cpSpec = pow(max(dot(geometryNormal, cpHalf), 0.0), 200.0);
            reflectedLight.directSpecular += directionalLights[i].color * vec3(0.95, 0.97, 1.0)
              * cpSpec * cpFlakeCover * cpFlakeBright * (0.35 + 0.65 * cpFlakeClearcoat) * 0.8;
          }
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|carPaintFlakes`;
  mat.needsUpdate = true;
  return mat;
}
