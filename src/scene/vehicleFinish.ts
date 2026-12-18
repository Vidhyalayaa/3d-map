import * as THREE from 'three';
import { visualUniforms } from './colorMode';

/**
 * ROUND 103 — close-up vehicle finish for the detailed (non-instanced)
 * models: player drive vehicles, ride tempu/moto, helicopter, prop/jet.
 * Audit vs R85/R90/R96: traffic/parked/station vehicles already carry a
 * deep fragment-shader finish, but these detailed models used flat
 * material colours — paint read as uniform plastic close up, tyres had
 * no dust, glass no streaks, and nothing wetted in rain while roads did.
 *
 * Shader-only, zero new geometry/draw calls: metallic flake + orange
 * peel on paint, dust film on up-facing panels, mud splash low on the
 * body, sparse scratches, rain streaks on glass, dust in rubber, brushed
 * metal, and wet darkening + roughness drop driven by the shared uWet
 * uniform (same weather state as roads/foliage). Seeded per vehicle kind
 * so neighbours differ; hostile seeds sanitised. No logos/text invented.
 */

export type FinishKind = 'paint' | 'glass' | 'rubber' | 'metal' | 'plastic' | 'fabric';

export interface FinishProfile {
  seed: number;
  dirt: number;    // 0..1 dust/mud amount
  scratch: number; // 0..1 scratch density
  flake: number;   // 0..1 metallic flake strength
}

const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const clamp01 = (v: number) => Math.min(1, Math.max(0, finite(v, 0)));

/** Deterministic per-vehicle finish variation; neighbours differ. */
export function finishProfile(seed: number): FinishProfile {
  const s = Math.abs(Math.floor(finite(seed, 1))) % 100000;
  const h = (n: number) => {
    const x = Math.sin(s * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    seed: s,
    dirt: 0.25 + 0.65 * h(1),
    scratch: 0.15 + 0.7 * h(2),
    flake: 0.35 + 0.6 * h(3),
  };
}

/** Wet surfaces darken and shine: roughness falls toward a wet floor. */
export function wetRoughness(base: number, wet: number, kind: FinishKind): number {
  const b = clamp01(finite(base, 0.5));
  const w = clamp01(wet);
  const floor = kind === 'glass' ? 0.03 : kind === 'rubber' ? 0.45 : kind === 'fabric' ? 0.75 : 0.12;
  return Math.min(1, Math.max(floor, b * (1 - 0.72 * w)));
}

/** ROUND 113 wax beading: rain beads on up-facing finished paint
 *  only, scaled by wetness; vertical/dry panels stay clean. */
export function beadingAmount(wet: number, normalY: number): number {
  const w = clamp01(wet);
  const ny = Math.min(1, Math.max(-1, finite(normalY, 0)));
  return clamp01(w * Math.max(0, ny) ** 2);
}
/** ROUND 113 sun-bleach share for a finish profile: the dirtiest
 *  (oldest) third bleaches on top panels, fresh paint never does. */
export function bleachShare(dirt: number): number {
  return clamp01((clamp01(dirt) - 0.62) / 0.38);
}

/** ROUND 115 sidewall moulding rings: concentric raised rings
 *  on the tyre shoulder (plain moulding, no lettering invented),
 *  strongest mid-shoulder, fading at tread and rim. Input is
 *  normalised shoulder position 0..1. Hostile-safe. */
export function sidewallRingAmount(shoulder: number): number {
  const t = clamp01(shoulder);
  return clamp01(Math.sin(t * Math.PI) ** 2);
}

/** Mud splash amount by height above ground (vehicle-space y, metres). */
export function mudAmount(y: number, dirt: number): number {
  const h = finite(y, 1);
  const d = clamp01(dirt);
  const band = 1 - Math.min(1, Math.max(0, (h - 0.08) / 0.55));
  return clamp01(band * band * d);
}

const KIND_ID: Record<FinishKind, number> = {
  paint: 0, glass: 1, rubber: 2, metal: 3, plastic: 4, fabric: 5,
};

/**
 * Chain a finish finPatch onto a material. Safe on Standard/Physical/
 * Lambert (roughness chunk absent on Lambert = colour finish only).
 * Idempotent per material+kind+seed via cache key.
 */
export function applyVehicleFinish(
  mat: THREE.Material, kind: FinishKind, seed = 1, yOffset = 0,
): THREE.Material {
  // R107: validate kind (prototype keys threw at first render),
  // stay idempotent (double-apply duplicated GLSL declarations),
  // and record metadata so clones can be re-finished (THREE
  // Material.clone() drops onBeforeCompile/customProgramCacheKey).
  if (!Object.hasOwn(KIND_ID, kind)) kind = 'paint';
  const yOff = finite(yOffset, 0);
  const meta = { kind, seed: finishProfile(seed).seed, yOffset: yOff };
  const prevMeta = mat.userData.vehFinish as typeof meta | undefined;
  // Clone() copies userData but not the shader patch: only skip
  // when this material actually carries the finish program.
  if (prevMeta && prevMeta.kind === meta.kind && prevMeta.seed === meta.seed
    && prevMeta.yOffset === meta.yOffset
    && mat.customProgramCacheKey().includes('vehfinish')) return mat;
  mat.userData.vehFinish = meta;
  const prof = finishProfile(seed);
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uFinishWet = visualUniforms.uWet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        '#include <common>\nvarying vec3 vFinPos;\nvarying vec3 vFinNor;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvFinPos = position;\nvFinNor = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFinPos;
        varying vec3 vFinNor;
        uniform float uFinishWet;
        float finHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float finNoise(vec2 p) {
          vec2 i = floor(p), q = fract(p);
          q = q * q * (3.0 - 2.0 * q);
          return mix(mix(finHash(i), finHash(i + vec2(1.0, 0.0)), q.x),
                     mix(finHash(i + vec2(0.0, 1.0)), finHash(i + vec2(1.0, 1.0)), q.x), q.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float finKind = ${KIND_ID[kind].toFixed(1)};
          float finSeed = ${prof.seed.toFixed(1)};
          float finDirt = ${prof.dirt.toFixed(3)};
          float finScratch = ${prof.scratch.toFixed(3)};
          float finFlake = ${prof.flake.toFixed(3)};
          vec3 fp = vFinPos;
          vec3 fn = normalize(vFinNor);
          float finMicro = 1.0; // R107: vViewPosition absent on Basic/Lambert variants in some paths; distance fade via patch noise instead
          vec2 fuv = fp.xz * 3.1 + fp.xy * 2.3 + finSeed * 0.37;
          float grain = finNoise(fuv * 14.0);
          float finPatch = finNoise(fuv * 2.2);
          // Dust film settles on up-facing panels; washed off when wet.
          float dust = smoothstep(0.45, 0.95, fn.y) * (0.35 + 0.65 * finPatch)
            * finDirt * (1.0 - 0.75 * uFinishWet);
          // Mud splash low on the body, streaked upward by spray.
          float mudBand = 1.0 - smoothstep(0.08, 0.63, fp.y + ${yOff.toFixed(3)});
          float mud = mudBand * mudBand * finDirt
            * (0.45 + 0.55 * finNoise(vec2(fp.x * 22.0 + fp.z * 22.0, fp.y * 3.0) + finSeed));
          if (finKind < 0.5) {
            // Paint: metallic flake sparkle + orange-peel tone breakup,
            // sparse hairline scratches catching light, dust + mud,
            // wet darkening (clearcoat shine comes from roughness drop).
            float flake = step(0.965, finHash(floor(fuv * 90.0))) * finFlake;
            diffuseColor.rgb *= 0.94 + 0.10 * grain;
            diffuseColor.rgb += flake * 0.10 * finMicro;
            float scr = step(1.0 - 0.012 * finScratch, finHash(vec2(floor(fp.y * 160.0), floor((fp.x + fp.z) * 6.0) + finSeed)));
            diffuseColor.rgb += scr * 0.06 * finMicro;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.30, 0.22), dust * 0.28);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.18, 0.12), mud * 0.55);
            diffuseColor.rgb *= 1.0 - 0.22 * uFinishWet;
            // R106 horizon reflection band + sky on up-facing paint:
            // vertical panels mirror the bright horizon line, roofs/
            // bonnets mirror sky — uniform sheen read as plastic.
            float horizon = exp(-pow((fn.y - 0.08) / 0.34, 2.0));
            float skyFace = pow(max(fn.y, 0.0), 2.0);
            diffuseColor.rgb += (horizon * 0.10 + skyFace * 0.13)
              * (0.55 + 0.45 * finPatch) * (1.0 + 0.7 * uFinishWet);
            // R106 panel curvature: darker low, highlight roll mid-panel.
            diffuseColor.rgb *= 0.94 + 0.09 * smoothstep(0.15, 0.75, fp.y)
              * (1.0 - smoothstep(0.95, 1.45, fp.y));
            // ROUND 113 detailed-model age: sun-bleached top panels
            // on the oldest profiles, wax beading while wet, and
            // primer stone chips low on the body.
            float bleachF = smoothstep(0.62, 1.0, finDirt) * pow(max(fn.y, 0.0), 2.0);
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuseColor.rgb * 1.20 + vec3(0.032, 0.030, 0.024), bleachF * 0.5);
            float beadF = step(0.90, finNoise(fp.xz * 85.0 + fp.yy * 60.0 + finSeed))
              * pow(max(fn.y, 0.0), 2.0) * uFinishWet;
            diffuseColor.rgb += beadF * vec3(0.10, 0.11, 0.12);
            float primerF = (1.0 - smoothstep(0.30, 0.60, fp.y))
              * step(0.94, finNoise(fp.yz * 70.0 + fp.xx * 41.0 + finSeed));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.31, 0.29), primerF * 0.65);
          } else if (finKind < 1.5) {
            // Glass: dust at edges, rain streaks running down when wet,
            // faint wipe arc cleanliness difference.
            float streak = finNoise(vec2((fp.x + fp.z) * 55.0 + finSeed, fp.y * 2.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.40, 0.34), dust * 0.18);
            diffuseColor.rgb *= 1.0 - uFinishWet * 0.18 * smoothstep(0.55, 0.9, streak);
            diffuseColor.rgb += uFinishWet * 0.05 * smoothstep(0.85, 1.0, streak) * finMicro;
            // R106 glass horizon line: bright reflected band low on pane.
            diffuseColor.rgb += exp(-pow((fp.y - 0.95) / 0.22, 2.0)) * 0.06 * finMicro;
            // ROUND 113 condensation fog low on the pane while wet
            // (cabin humidity), clearing in the wiper-swept arc band.
            float fogF = uFinishWet * (1.0 - smoothstep(0.55, 1.05, fp.y))
              * (0.5 + 0.5 * finNoise(fp.xy * 34.0 + finSeed));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.60, 0.63), fogF * 0.30);
          } else if (finKind < 2.5) {
            // Rubber: dust lodged in the surface, wet sheen darkening.
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.26, 0.20),
              (0.25 + 0.5 * grain) * finDirt * (1.0 - 0.6 * uFinishWet) * 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.09), mud * 0.4);
            diffuseColor.rgb *= 1.0 - 0.30 * uFinishWet;
            // ROUND 113 sidewall scuff sheen where the tyre rubs
            // kerbs (outer shoulder band, seeded patches).
            float scuffF = smoothstep(0.55, 0.9, abs(fn.x))
              * smoothstep(0.6, 0.95, finNoise(fp.yz * 26.0 + finSeed));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.34, 0.31), scuffF * 0.35);
            // ROUND 115 sidewall moulding rings + contact dust:
            // concentric plain rings on the shoulder (no brand
            // lettering invented) and a pale dust ring low where
            // the tyre meets Terai dust, washed off when wet.
            float ringBand = pow(sin(clamp(abs(fn.x), 0.0, 1.0) * 3.14159), 2.0);
            float ringLine = smoothstep(0.75, 0.98, 0.5 + 0.5 * sin(length(fp.yz) * 90.0 + finSeed));
            diffuseColor.rgb *= 1.0 + ringLine * ringBand * 0.10;
            float contactDust = (1.0 - smoothstep(0.02, 0.20, fp.y + ${yOff.toFixed(3)}))
              * (0.4 + 0.6 * finNoise(fp.xz * 30.0 + finSeed)) * (1.0 - 0.8 * uFinishWet);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.37, 0.28), contactDust * 0.45);
          } else if (finKind < 3.5) {
            // Metal/chrome: brushed lines, tarnish patches, wet shine.
            float brush = finNoise(vec2(fuv.x * 4.0, fuv.y * 120.0));
            diffuseColor.rgb *= 0.90 + 0.16 * brush;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.30, 0.27), finPatch * finDirt * 0.25);
            diffuseColor.rgb *= 1.0 - 0.12 * uFinishWet;
            // ROUND 113 rust speckle low on brightwork (exhaust /
            // bumper chrome on older vehicles).
            float rustF = (1.0 - smoothstep(0.25, 0.55, fp.y))
              * step(0.88, finNoise(fp.xy * 55.0 + finSeed)) * finDirt;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.20, 0.12), rustF * 0.55);
          } else if (finKind < 4.5) {
            // Matte plastic trim: sun-fade patchiness, dust, mud.
            diffuseColor.rgb *= 0.92 + 0.14 * finPatch;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.34, 0.28), dust * 0.30);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.19, 0.13), mud * 0.45);
            diffuseColor.rgb *= 1.0 - 0.20 * uFinishWet;
          } else {
            // Fabric/seat: weave grain, sun fade, damp darkening.
            float weave = finNoise(fuv * 60.0);
            diffuseColor.rgb *= 0.90 + 0.16 * weave;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + 0.03, dust * 0.35);
            diffuseColor.rgb *= 1.0 - 0.28 * uFinishWet;
            // ROUND 113 seat stitch seams + bolster wear sheen so
            // interiors read as upholstery through the glass.
            float seamF = 1.0 - smoothstep(0.0, 0.012, abs(fract(fp.x * 3.2 + finSeed * 0.1) - 0.5) / 3.2);
            diffuseColor.rgb *= 1.0 - 0.30 * seamF;
            float bolsterF = smoothstep(0.5, 0.9, abs(fn.x)) * (0.4 + 0.6 * finPatch);
            diffuseColor.rgb *= 1.0 + 0.10 * bolsterF;
          }
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        {
          float finKindR = ${KIND_ID[kind].toFixed(1)};
          float finFloor = finKindR < 0.5 ? 0.12 : finKindR < 1.5 ? 0.03
            : finKindR < 2.5 ? 0.45 : finKindR > 4.5 ? 0.75 : 0.12;
          roughnessFactor = clamp(roughnessFactor * (1.0 - 0.72 * uFinishWet), finFloor, 1.0);
          // R106 orange-peel micro roughness breakup on paint/glass.
          if (finKindR < 1.5) roughnessFactor = clamp(roughnessFactor
            + (finNoise(vFinPos.xz * 38.0 + vFinPos.xy * 29.0) - 0.5) * 0.07, finFloor, 1.0);
          // Dusty paint/trim is rougher than clean; wet overrides.
          if (finKindR < 0.5 || (finKindR > 3.5 && finKindR < 4.5)) {
            roughnessFactor = clamp(roughnessFactor
              + ${(prof.dirt * 0.12).toFixed(3)} * (1.0 - uFinishWet), 0.05, 1.0);
          }
        }`);
  };
  mat.customProgramCacheKey = () =>
    `${prevKey}|vehfinish-r115/${kind}/${prof.seed}/${yOff}`;
  return mat;
}
