/**
 * REALISM ROADMAP item 5 — leaf translucency.
 *
 * Sunlight passes through leaves: when the sun is behind a canopy, light is
 * scattered through the leaf and exits toward the camera, so the canopy glows
 * warm instead of going dark. This is a physically-inspired transmission term
 * added to the standard lighting pipeline, not a colour multiply:
 *
 * - Back-lit transmission lobe: zero when the light is in front of the leaf,
 *   rising as `dot(-N, L)` grows (light entering the far side of the leaf).
 * - View phase: the transmitted light is strongest when the camera looks
 *   toward the light through the leaf (`dot(-V, L)`), i.e. when you face the
 *   sun through the tree.
 * - Warm tint (leaves pass red/yellow and absorb blue), driven by the actual
 *   directional light colour/intensity, so it fades at night/overcast and with
 *   the sun moving.
 *
 * Injected after `#include <lights_fragment_begin>` into `reflectedLight.directDiffuse`
 * on the existing foliage materials — zero new passes, zero extra draw calls,
 * works for both the realistic (MeshStandardMaterial) and stylised (MeshLambertMaterial)
 * foliage materials. The pure transmission maths is unit-tested.
 */
import * as THREE from 'three';

/** Peak transmittance of the lobe (~0.17): leaves transmit a fraction of light. */
export const LEAF_TRANSMISSION_GAIN = 0.25;

/**
 * Leaf back-lit transmission lobe. Pure.
 * @param cosTheta `dot(-N, L)`: 1 when light is directly behind the leaf, 0 at grazing
 * @param thickness 0..1 leaf thickness/opacity scale
 */
export function leafTransmission(cosTheta: number, thickness = 1): number {
  const c = Math.max(0, Math.min(1, Number.isFinite(cosTheta) ? cosTheta : 0));
  const k = Math.max(0, Math.min(1, Number.isFinite(thickness) ? thickness : 1));
  // Forward-scattering lobe: a strong peak straight through the leaf plus a
  // soft grazing shoulder so canopies do not only glow dead-on to the sun.
  // LEAF_TRANSMISSION_GAIN keeps the peak at ~17% of incident light (real
  // leaves transmit a fraction of the light, not all of it).
  return (0.55 * Math.pow(c, 3) + 0.12 * c) * k * LEAF_TRANSMISSION_GAIN;
}

/**
 * View phase for transmitted light: strongest when looking toward the light
 * through the leaf (`dot(-V, L)` → 1). Pure.
 */
export function leafViewPhase(cosThetaView: number): number {
  const c = Math.max(0, Math.min(1, Number.isFinite(cosThetaView) ? cosThetaView : 0));
  return 0.35 + 0.65 * c * c;
}

/** Warm transmission tint: leaves pass red/yellow and absorb blue. */
export const LEAF_TRANSMISSION_TINT = [1.12, 1.04, 0.58] as const;

export const FOLIAGE_TRANSLUCENCY_GLSL = /* glsl */ `
  // REALISM item 5: back-lit leaf transmission. N and L are view-space unit
  // vectors (N = surface normal, L = surface -> light), V = surface -> camera.
  float foliageTransmissionLobe(vec3 N, vec3 V, vec3 L) {
    float back = max(dot(-N, L), 0.0);
    float lobe = (pow(back, 3.0) * 0.55 + back * 0.12) * 0.25;
    float phase = 0.35 + 0.65 * pow(max(dot(-V, L), 0.0), 2.0);
    return lobe * phase;
  }
`;

/**
 * Chain the leaf-translucency patch onto a foliage material. Idempotent; extends
 * the program cache key so patched and unpatched programs compile separately.
 */
export function patchFoliageTranslucency(mat: THREE.Material): THREE.Material {
  if (mat.userData.foliageTranslucencyPatched) return mat;
  mat.userData.foliageTranslucencyPatched = true;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOLIAGE_TRANSLUCENCY_GLSL}`)
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
        #if NUM_DIR_LIGHTS > 0
        {
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
            float leafT = foliageTransmissionLobe(geometryNormal, geometryViewDir, directionalLights[i].direction);
            reflectedLight.directDiffuse += directionalLights[i].color * diffuseColor.rgb
              * vec3(1.12, 1.04, 0.58) * leafT * RECIPROCAL_PI;
          }
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|leafTranslucency`;
  mat.needsUpdate = true;
  return mat;
}
