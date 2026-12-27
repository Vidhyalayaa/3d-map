/**
 * REALISM ROADMAP item 4 — parallax occlusion mapping (POM).
 *
 * The triplanar texture pipeline (`texturePipeline.ts`) already packs a height
 * field in each texture's alpha channel (`tS.a`) and today uses it only to
 * perturb the normal (bump mapping — shading relief, but the surface stays
 * geometrically flat). This adds true parallax occlusion on the dominant
 * triplanar plane: the view ray is marched through the height field so rough
 * asphalt, brick, stone, roof tiles and riverbed stones show real depth and
 * self-occlusion at grazing angles, with a short light-march for contact
 * self-shadowing — all without adding a single triangle.
 *
 * It is a shader snippet injected into the existing triplanar material. Cost is
 * contained: the whole effect is gated by `uPomStrength89` (0 → the march is
 * skipped and the surface renders exactly as before) and faded out with
 * distance, so only the near, high-detail foreground pays for it. Marching uses
 * `textureGrad` with the base-UV derivatives so mip selection stays correct
 * inside the loop (sampling in a dynamic loop with implicit derivatives is
 * undefined in WebGL2).
 */
export const POM_GLSL = /* glsl */ `
uniform float uPomStrength89;   // 0 disables POM entirely (identical to bump-only)
uniform float uPomDepth89;      // parallax depth in world metres
uniform vec3  uPomSunDir89;     // world sun/moon direction for self-shadowing

// March the view ray through the height packed in uTex89.a on one triplanar
// plane. uv: base coords; ddx/ddy: screen derivatives of uv; pdir: the maximum
// parallax shift in uv across the full height range; returns the shifted uv.
vec2 pomOffset89(vec2 uv, vec2 ddx, vec2 ddy, vec2 pdir) {
  const int N = 16;
  float layerH = 1.0 / float(N);
  vec2 duv = pdir / float(N);
  float curLayer = 0.0;
  float h = 1.0 - textureGrad(uTex89, uv, ddx, ddy).a;
  vec2 cuv = uv;
  for (int i = 0; i < N; i++) {
    if (curLayer >= h) break;
    cuv -= duv;
    h = 1.0 - textureGrad(uTex89, cuv, ddx, ddy).a;
    curLayer += layerH;
  }
  // Binary-ish refine between the last two layers for a smooth intersection.
  vec2 prevUv = cuv + duv;
  float after = h - curLayer;
  float before = (1.0 - textureGrad(uTex89, prevUv, ddx, ddy).a) - (curLayer - layerH);
  float denom = after - before;
  float w = abs(denom) > 1e-5 ? clamp(after / denom, 0.0, 1.0) : 0.0;
  return mix(cuv, prevUv, w);
}

// Soft contact self-shadow: from the shifted point, step toward the light in
// the plane; if the height field rises above the light ray, the point is in
// shadow. Returns a 0.4..1 multiplier.
float pomShadow89(vec2 uv, vec2 ddx, vec2 ddy, vec2 lp) {
  float h0 = textureGrad(uTex89, uv, ddx, ddy).a;
  if (h0 >= 0.99) return 1.0;
  const int M = 6;
  float stepH = (1.0 - h0) / float(M);
  vec2 duv = lp / float(M);
  vec2 cuv = uv;
  float rayH = h0;
  float occ = 0.0;
  for (int i = 0; i < M; i++) {
    cuv += duv;
    rayH += stepH;
    float hs = textureGrad(uTex89, cuv, ddx, ddy).a;
    occ = max(occ, (hs - rayH) * (1.0 - float(i) / float(M)));
  }
  return clamp(1.0 - occ * 1.6, 0.4, 1.0);
}
`;
