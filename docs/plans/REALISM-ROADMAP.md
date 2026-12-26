# Realism graphics roadmap (Three.js) — to be implemented

> **Status:** To be implemented (planning document, no code written yet).
> **Date:** 2026-12-25
> **Branch:** `feature/aircraft-fighter-2026-12-19`
> **Renderer:** `THREE.WebGLRenderer` (WebGL2), Three.js r186 (`three@^0.186.1`), Vite + TypeScript.
> **Entry point:** OSM build (`openstreetmap/index.html` → `src/main.ts` → `src/scene/CityScene.ts`).

This document lists eleven visual realism upgrades requested for the Kanchanpur 3D world and how each one will be built in Three.js. Every item is ordered so the cheap/high-impact ones land first. None of these are implemented yet unless the "Current state" line says partial.

## Rules that apply to every item

- Follow [`PERFORMANCE-PLAN.md`](PERFORMANCE-PLAN.md) before touching the render loop: measure (`npm run bench` + `bench/world.cjs`), update the measurement table, and keep the guardrails in §6.
- Add each effect behind the existing quality presets (`src/scene/qualityPresets.ts`) with a low-end fallback. No effect may break the first frame or cause a frame-time spike when toggled.
- Shader injections go through `onBeforeCompile` with a matching `customProgramCacheKey()` so materials don't share the wrong compiled program.
- Everything must still work offline: generated `DataTexture` / `Data3DTexture` / shaders, not remote asset downloads.
- Before pushing: `npm run typecheck && npm test && npm run build`; for performance work also `npm run bench`.
- New asset files need their source and licence recorded (same convention as `docs/humans/ASSET-LICENCE.md`).

## Implementation order

| Phase | Items | Why |
|---|---|---|
| 1 — Car look | 1, 2, 3 | Most visible close-up upgrade; builds the hero car asset. |
| 2 — Surface materials | 4, 5 | Upgrade ground/brick/foliage without new passes. |
| 3 — Lighting & shadows | 6, 10 | Biggest global lighting jump; needs CSM first for light shafts. |
| 4 — Simulation & volumetrics | 7, 8, 9 | Water, smoke, heat haze; each is a self-contained module. |
| 5 — Post-processing | 11 | Needs a velocity buffer; touches the whole render pipeline, so last. |

---

## 1. Photoscanned assets and a detailed new car

**Goal:** Replace the box-built hero vehicles with a real, detailed car model, and bring in photoscanned props (rocks, trees, statues, furniture, signs) so nearby objects read as real instead of procedural primitives.

**Current state:** Vehicles are procedural boxes with shader detail (`src/scene/traffic.ts` `applyVehicleDetail`, `src/scene/rideVehicles.ts` uses `GLTFLoader` + `MeshoptDecoder` for tuk-tuk etc.), materials in `src/scene/vehicleRealism.ts`. Some GLB characters exist under `public/models/`. No photoscanned environment assets.

**Status:** Implemented 2026-12-25 (hero car GLB, 3 CC0 photoscanned park props, offline heavy-asset pipeline) — see [`docs/releases/v0.1.1.md`](../releases/v0.1.1.md).

**Three.js approach:**
- Assets: `.glb` with Meshopt or Draco geometry and KTX2/Basis textures. Use `GLTFLoader` + `MeshoptDecoder` (already the project convention in `humanModel.ts`, `rideVehicles.ts`), `DRACOLoader` and `KTX2Loader` only when an asset needs them. Always call `ensureVertexNormals()` from `src/scene/gltfSafety.ts` after load.
- New hero car: a single detailed GLB (`public/models/cars/*.glb`) with a clearcoat `MeshPhysicalMaterial` on the body, separate named wheel nodes (needed for item 11), glass, chrome, rubber, lights. Reuse `PAINT_PARAMS` / `AIRFRAME_PARAMS` / `GLASS_PARAMS` / `CHROME_PARAMS` / `RUBBER_PARAMS` from `vehicleRealism.ts` and the existing contact shadow helper `addContactShadow`.
- Photoscans: small polycount, 2K max textures, triangulated and decimated; place with `InstancedMesh` where the same scan repeats (rocks, bushes, poles). Keep a low-poly fallback mesh for far LOD and while loading.
- Loading: asynchronous `GLTFLoader` load with the procedural mesh shown until the GLB resolves, so first frame is never blocked. Cache decoded geometry.
- Budget: hero car ≤ 150k triangles, 4K/2K textures; each scan ≤ 20k triangles; instanced scans share one material.

**Files:** new `src/scene/heroCar.ts` (or extend `rideVehicles.ts`), `public/models/cars/`, `public/models/scans/`, `src/scene/vehicleRealism.ts`.

**Acceptance:**
- Player car loads and drives with all existing physics, collision and HUD gates unchanged.
- Missing/failed GLB falls back to the current procedural vehicle with no console error.
- `npm run bench` shows no regression in draw calls or frame time beyond the documented budget.

---

## 2. Clearcoat flake shader

**Goal:** Car paint looks like real metallic paint: a glossy clear layer on top, with tiny metallic flakes sparkling under it at close range.

**Current state:** Partial. `PAINT_PARAMS` in `src/scene/vehicleRealism.ts` already sets `clearcoat: 1`, `clearcoatRoughness: 0.06`, and `traffic.ts` has a cheap hash-based flake sparkle inside the procedural vehicle shader. There is no dedicated flake normal/roughness layer on physical materials.

**Three.js approach:**
- Base: `MeshPhysicalMaterial` with `clearcoat = 1`, `clearcoatRoughness ≈ 0.04–0.08`, metallic base coat `metalness ≈ 0.6–0.9` (the metallic particles sit in the base coat; the clear coat is dielectric).
- Flakes: generate a tileable flake texture once as a `DataTexture` (or procedural GLSL): fine random normal perturbation + sparse bright flakes. Use `onBeforeCompile` on `MeshPhysicalMaterial` to:
  - perturb the base-layer normal (`normal` in the fragment shader) with the flake normal using the tangent frame from Three's `getTangentFrame(-vViewPosition, normal, uv)` (defined in `normalmap_pars_fragment.glsl.js`),
  - modulate `roughnessFactor` slightly per flake,
  - boost specular sparkle only where the flake faces the half-vector, weighted by `clearcoat`.
- Alternatively feed the flake texture through `normalMap` + `clearcoatNormalMap` (`clearcoatNormalScale`), which gets most of the look with zero shader code; use the shader path if the flakes need view-dependent sparkle.
- Fade flakes with `fwidth(uv)` so they do not alias into noise at distance.
- Apply the same helper to the new hero car and the player vehicle materials; traffic instancing keeps the cheaper existing hash sparkle.

**Files:** new `src/scene/carPaint.ts` (material factory + flake GLSL), `src/scene/vehicleRealism.ts`, `src/scene/rideVehicles.ts`.

**Acceptance:** Close-up orbit of the car shows distinct specks under a sharp clear reflection; at 50 m the paint is smooth with no shimmer. No NaN/black-frame regressions (see `gltfSafety.ts` note about HalfFloat bloom).

**Status:** Implemented 2026-12-26 (`src/scene/carPaint.ts`). `patchCarPaintFlakes(mat, seed)` adds object-space flake cells (~7 mm, `FLAKE_DENSITY` 140/m) on the base coat: each cell gets a random centre/coverage/tilt; the base `normal` is tilted toward the flake micro-facet normal (the clearcoat normal stays smooth, so the clear reflection is untouched), `roughnessFactor` gets a per-flake ±0.07 modulation, and a tight half-vector glint (`pow(dot(N, H), 200)`) is added to `reflectedLight.directSpecular` weighted by `0.35 + 0.65 * clearcoat`. Distance fade `flakeFadeFor(distance)` plus `fwidth` AA kills the flakes by 50 m (no shimmer at range). Applied to the hero car (`heroCar.ts`), detailed drive vehicles (`driveVehicles.ts`) and ride vehicles (`rideVehicles.ts`); traffic instancing keeps its cheaper hash sparkle. `carPaint.test.ts` 7/7 covers the fade, deterministic sparse cell pattern, idempotent patch/cache key, shader injection and that hero/drive paint are patched. Zero new draw calls/passes.

---

## 3. Dynamic reflections

**Goal:** Reflections update live as the car and camera move: sky, buildings, trees and sun appear on the paint, glass, wet road and water and change with position and time of day.

**Current state:** `src/scene/realistic.ts` builds a PMREM environment map from the procedural `Sky` (`PMREMGenerator`, `scene.environment` updated when the light changes). That is a uniform IBL, not a dynamic reflection of the actual scene. Glass currently mirrors a sky gradient.

**Status:** Implemented 2026-12-25 (`src/scene/dynamicReflections.ts`). A pooled `CubeCamera` + reused `PMREMGenerator` target captures the live surroundings from the player's eye and feeds `scene.environment`, so clearcoat, glass, chrome, wet asphalt and water (all `envMapIntensity`-driven) mirror the real scene and the mirror changes as the camera moves. Gated to the realistic view in near modes on desktop at high/ultra; throttled (recapture on `moveThreshold` / `everyFrames`, reused targets, stable texture identity), `restoreTo` puts the static sky IBL back in map/stylised modes. Verified: 0 bench errors, leak pass, no frame-time regression, probe confirms activate/restore. Chose the `scene.environment` swap over per-material `envMap` + planar `Reflector`/SSR — one integration point, no per-material churn across streaming, fully reversible; a true planar river/puddle `Reflector` remains a possible later upgrade.

**Three.js approach:**
- Dynamic environment for vehicles/props: `THREE.CubeCamera` + `THREE.WebGLCubeRenderTarget` (256², `HalfFloatType`, `generateMipmaps: true`) placed at the car, re-rendered when the car/camera moves more than a threshold or every N frames. Hide the car itself with layers while rendering so it doesn't reflect into itself. Assign `material.envMap = cubeRenderTarget.texture`; keep `scene.environment` for global IBL. Feed the cube capture through `PMREMGenerator.fromCubemap()` if prefiltered roughness is needed.
- Planar reflection for water and wet asphalt: `three/examples/jsm/objects/Reflector.js` (or `ReflectorForSSRPass.js`) on a low-res target (e.g. 512×512), clipped to the water/road plane, blended into the existing water/wet-road shaders in `realistic.ts` / `groundAO.ts` with Fresnel weighting.
- Optional SSR for hero surfaces: `three/examples/jsm/postprocessing/SSRPass.js` (`selects` + `groundReflector`), off by default because it is expensive.
- Update throttling: update the cube camera only when the vehicle moved/changed, or every 6th frame; reuse one cube map for all nearby vehicles; disable on the lowest quality preset.

**Files:** new `src/scene/dynamicReflections.ts`, `src/scene/CityScene.ts` (render loop hook), `src/scene/realistic.ts`.

**Acceptance:** Moving the car past a building changes what appears in its clearcoat reflection within a fraction of a second, without a frame-time spike; turning reflections off restores the previous look exactly.

---

## 4. Parallax occlusion mapping

**Goal:** Flat surfaces look deep and 3D: rough road, bricks, stone plinths, corrugated sheets and ground soil show real depth at grazing angles, with self-occlusion, without adding geometry.

**Current state:** Buildings/roads are flat low-poly meshes with procedural material detail (`src/scene/realistic.ts`, `src/scene/texturePipeline.ts`, `src/scene/buildings.ts`).

**Status:** Implemented 2026-12-25 (`src/scene/parallax.ts`, injected into `texturePipeline.ts`). The triplanar textures already pack a height field in the alpha channel; the shader now marches the view ray through it (`pomOffset89`, 16 steps + refine) on the dominant triplanar plane so asphalt, brick, stone, roof tiles and riverbed stones show real depth and self-occlusion at grazing angles, plus a short light-march contact self-shadow (`pomShadow89`). Uses `textureGrad` with base-UV derivatives (correct mips in the loop). Contained: gated by the shared `uPomStrength89` (0 = early-out, bump-only as before), faded out by ~45 m, on desktop at high/ultra only (`qualityPresets.pom`, off on mobile), sun direction fed live. Verified: shader compiles and runs (0 bench errors), leak pass, no frame-time regression (16.98 ms steady). Depth amount/sign are a `pomDepth` tune for visual review in the live app.

**Three.js approach:**
- Input: a grayscale height map per material kind, generated as a tileable `DataTexture` (or baked into a channel of the existing procedural texture).
- Fragment shader injected with `onBeforeCompile` on `MeshStandardMaterial`:
  1. Compute the tangent frame: `mat3 TBN = getTangentFrame(-vViewPosition, normal, vUv);` and the view direction in tangent space.
  2. Ray-march the height map from the current UV along the tangent-space view direction in N steps (start 12–16 steps, scale with distance), then refine with 4–6 binary-search steps (standard parallax occlusion mapping).
  3. Use the refined UV for color/normal/roughness samples and offset the normal accordingly. Optional self-shadowing: one extra march toward the light.
  4. Use texture mip bias (`texture2D(tex, uv, bias)`) and fade to plain UV when the surface is distant or at steep angles to kill shimmer.
- Scope: only close-range, high-detail materials (brick walls, road texture, stone). Far LOD keeps normal maps only. Expose `pomScale` / `pomMinLayers` / `pomMaxLayers` uniforms per material and scale down with quality preset.
- `customProgramCacheKey()` must include the POM flag so patched and unpatched materials compile separately.

**Files:** new `src/scene/parallax.ts` (shader helper + material patch), `src/scene/realistic.ts`, `src/scene/texturePipeline.ts`.

**Acceptance:** At 1–5 m, brick joints and road cracks shift with view angle and occlude correctly; no swimming at 30 m+; shader compile time and frame time within the performance plan budget.

---

## 5. Leaf translucency

**Goal:** Sunlight passes through leaves so trees look soft and natural instead of solid dark cards; back-lit canopies glow.

**Current state:** To be implemented. Trees are generated in `src/scene/envRealism.ts` / `src/scene/landscape.ts` (instanced/low-poly crowns) and realistic mode swaps foliage to `surfaceMaterial(m, 'foliage', …)` in `src/scene/realistic.ts`.

**Three.js approach:**
- Leaf cards: two-sided alpha-tested (`alphaTest`, `side: THREE.DoubleSide`) so the same geometry can be lit from behind. Prefer `alphaTest` over `transparent` to keep depth writes and avoid sorting issues.
- Translucency in the material: approximate subsurface scattering by wrapping the diffuse term and adding a back-lit transmission term:
  - `wrap = (dot(N, L) + w) / (1 + w)` with a small wrap `w ≈ 0.3–0.5`;
  - `transmission = pow(max(dot(-N, L), 0.0), p) * thickness * leafColor` multiplied by the view-dependent factor, added in the lighting section via `onBeforeCompile` on `MeshStandardMaterial` (inject after `#include <lights_fragment_begin>` or modify `reflectedLight.directDiffuse`), using the sun direction/color uniforms already available (`uSunDir`, `uGlitterDir`, or the scene's directional light).
  - Optionally modulate by a generated leaf thickness/vein texture and add a slight yellow-green tint for transmission.
- `MeshPhysicalMaterial.transmission` + `thickness` + `attenuationColor` is the built-in route, but Three.js renders a separate transmission pass for every transmissive object, so do not use it on hundreds of instanced trees — reserve it for a few hero leaves.
- Combine with the existing crown sway (`patchCrownSway` in `src/scene/visualPatches.ts`).

**Files:** `src/scene/realistic.ts`, `src/scene/envRealism.ts`, new `src/scene/foliageTranslucency.ts`.

**Acceptance:** Trees seen against the sun brighten through the canopy and darken when the sun is behind the camera; no white/black halo at alpha edges; no extra draw pass per tree.

**Status:** Implemented 2026-12-26 (`src/scene/foliageTranslucency.ts`). `patchFoliageTranslucency(mat)` injects a back-lit transmission term after `#include <lights_fragment_begin>` into `reflectedLight.directDiffuse` for every directional light: the lobe `(0.55·dot(-N,L)³ + 0.12·dot(-N,L))·0.25` (zero when the light is in front) times the view phase `0.35 + 0.65·dot(-V,L)²` (peaks when looking toward the sun through the leaf) times the light's real colour/intensity, `RECIPROCAL_PI` (matching three's Lambert BRDF units) and a warm leaf tint (1.12, 1.04, 0.58) — peak transmitted radiance ≈16% of incident sunlight. Works in both the realistic (`surfaceMaterial` foliage) and stylised (`patchFoliageTone`) materials, replacing the old colour-only `uGlitterDir` backlight hack. Zero new passes/draw calls, no `transparent`/`MeshPhysicalMaterial.transmission` pass. `leafTransmission` and `leafViewPhase` are pure and unit-tested in `foliageTranslucency.test.ts` (6/6: zero in front, monotonic back-lit lobe, thickness scale, view phase, idempotent patch/cache key, shader injection).

---

## 6. Cascaded shadow maps

**Goal:** Sharp shadows near the player and longer, still readable shadows in the distance, without one blurry 280 m shadow map covering everything.

**Current state:** `src/scene/CityScene.ts` uses a single directional `this.sun` with a 4096² shadow map, `renderer.shadowMap.type = THREE.PCFShadowMap`, `shadowMap.autoUpdate = false` with manual `needsUpdate` calls.

**Status:** Partially implemented 2026-12-25 — the safe, self-contained part. The single adaptive cascade now (a) tightens the near-mode box from 280 m → 200 m for ~1.4× finer street-level texels, and (b) adds **texel snapping** (`snapShadowCentre`, unit-tested) so the box can follow the player **continuously** without edge-crawl, replacing the old 70 m jump-recentre. This delivers two of CSM's three goals — crisper near contact shadows and no shimmer while walking/flying — with zero shader changes and no regression risk (verified: 0 bench errors, leak pass, 16.97 ms steady; elevated screenshot shows crisp stable ground shadows). **Not yet done:** true multi-cascade (crisp near *and* far-city shadows simultaneously). That needs `three/examples/jsm/csm/CSM.js`, which injects a shader chunk into every shadow-receiving material and so must compose with the engine's many custom `onBeforeCompile` chains across streamed tiles — invasive, visually-unverifiable in CI, and low marginal payoff while cast shadows are intentionally soft/low-contrast. Recommend doing it on its own branch with live visual review; a higher-value shadow win first is raising shadow contrast + enabling tree-crown casting.

**Three.js approach:**
- Use Three's own `CSM` from `three/examples/jsm/csm/CSM.js` (WebGLRenderer-compatible in r186; `CSMHelper` for debugging). It creates one `DirectionalLight` per cascade and injects `CSMShader` into materials.
  - Suggested config: 3 cascades, `mode: 'practical'`, `maxFar ≈ 600–1500 m` (tie to fog far `this.scene.fog`), `shadowMapSize: 2048` per cascade (keep total texels reasonable), `lightMargin: 100`.
  - Keep `PCFShadowMap` and tune `shadow.bias` / `shadow.normalBias` per cascade using the existing `shadowBiasFor` helper scaled to each cascade's texel size, to avoid peter-panning and shimmer.
  - `csm.update()` must run on camera movement and on sun/light changes; with on-demand shadow updates (`autoUpdate = false`), call `needsUpdate = true` for cascade lights in the same places `this.sun` currently does.
  - Integrate with the existing `this.sun` usage (sun position, time of day, exposure, `uSunDir` shader uniform) so the cascades follow the same light direction. CSM replaces the single shadow-casting light; keep a non-shadow-casting light for the look if needed.
  - Optional extra: texel snapping of cascade frusta to eliminate shadow edge crawl.
- Low quality preset falls back to the current single shadow map.

**Files:** `src/scene/CityScene.ts`, new `src/scene/cascadedShadows.ts`, `src/scene/qualityPresets.ts`.

**Acceptance:** Contact shadows at 1–20 m are crisper than today, shadows still exist beyond 280 m, no visible cascade seam at the split boundaries, and shadow update cost stays within the budget. Bench before/after and fill the table.

---

## 7. Ripple simulation

**Goal:** Water surfaces (ponds in `src/scene/fieldsPonds.ts`, riverfront `src/scene/mahakaliRiverfront.ts`, pool in Central Park) move with natural ripples and react to the player, vehicles and rain.

**Current state:** To be implemented. Water is a flat surface with shader-based glitter/damping (`src/scene/realistic.ts`, `WATER_DAMP_DECLS` in `src/scene/groundAO.ts`).

**Three.js approach:** two options, recommended order:
1. **GPU ping-pong height field (recommended):** two `THREE.WebGLRenderTarget` targets (`HalfFloatType`, `FloatType` if `EXT_color_buffer_float`, 128×128) and an orthographic camera with a full-screen quad. Each frame run a wave-equation step in a `ShaderMaterial`:
   `height = (h_left + h_right + h_up + h_down) * 0.5 - h_prev`, then damp by `0.98` → 0.995. Swap targets every frame.
   - Input drops: player/vehicle wheels write a moving radius into the height texture (a small second pass or uniforms `uDropPos`, `uDropStrength`, plus rain drops seeded per frame).
   - Output: a normal/height `DataTexture`-like view sampled by the water `MeshStandardMaterial` (`normalMap` or custom shader) to perturb normals and displace vertices slightly, plus Fresnel reflection from item 3.
2. **CPU heightfield fallback:** 64×64 `Float32Array` wave simulation on the main thread at fixed 30 Hz, uploaded as a `DataTexture`. Simpler to unit-test in Vitest and usable on low-end devices; used when float render targets are unavailable.

- Reference: `three/examples/jsm/objects/Water.js` (normal-map ripples) — use it only as a reference; the interactive part needs the simulation above.
- Simulate only water bodies within a radius of the player (one shared simulation texture is enough).
- Write a pure unit test for the stepping function (energy decays, a drop spreads outward and damps to zero).

**Files:** new `src/scene/waterRipples.ts`, `src/scene/realistic.ts`, `src/scene/groundAO.ts`.

**Acceptance:** Dropping a ripple (walking in the edge, vehicle splash, rain) spreads outward, reflects off nothing/fades smoothly, and returns to calm; costs ≤ 1 ms/frame at 128².

---

## 8. Volumetric smoke

**Goal:** Smoke from crash fire, tyre smoke and exhaust has real volume, self-shadowing and depth instead of a flat transparent sprite.

**Current state:** To be implemented. Crash fire/smoke timeline exists in `src/scene/crashBlast.ts`; smoke/dust amounts are computed in `src/scene/rideFeel.ts`; rendering is flat transparent geometry/particles.

**Three.js approach:**
- Ray-marched volume in a fragment shader on a bounding box (`BackSide`, `depthWrite: false`, `transparent: true`):
  - Density field: 3D fbm noise from a generated `Data3DTexture` (64³, `RedFormat`, `LinearFilter`, `RepeatWrapping`) scrolled by wind and time, shaped by an emitter mask (sphere/column), plus density from particle emitters.
  - For each pixel, intersect the view ray with the box in the vertex/fragment shader (`vOrigin`, `vDirection` in local space), march 16–24 steps, accumulate transmittance `T *= exp(-sigma * density * stepSize)`.
  - Lighting: single-scattering toward the sun `L = sunColor * phase(dot(viewDir, sunDir)) * (1 - T)`, with an extinction-based shadow estimate (short shadow march or sample the sun shadow map).
  - Depth-aware soft intersection: render scene depth to a `WebGLRenderTarget` with `depthTexture` (`THREE.DepthTexture`), reconstruct linear depth, and stop marching at the scene depth so smoke doesn't show through buildings.
- Render the volume pass at half resolution into a render target and composite into the existing `EffectComposer` (`src/scene/CityScene.ts` already uses `EffectComposer` + `RenderPass` + `GTAOPass` + `UnrealBloomPass` + `OutputPass` + grade `ShaderPass`). Only allocate/render while smoke is active.
- For tyre smoke/exhaust puffs, reuse the same material with smaller bounds and analytic density.
- Fallback on low quality: current billboard sprites.

**Files:** new `src/scene/volumetricSmoke.ts`, `src/scene/crashBlast.ts`, `src/scene/explore.ts`, `src/scene/CityScene.ts`.

**Acceptance:** Smoke column from a burning vehicle occludes and is occluded correctly by geometry, darkens on the shadow side, and looks volumetric from all camera angles; frame cost bounded at half-res.

**Status:** Atmosphere part implemented 2026-12-25 (`src/scene/atmosphere.ts`). The broader item-8 *atmosphere* clause — morning river fog / Chure-hill mist, distance haze, reacting to the sun and time of day — is done: `mistDensityFor` (pure, unit-tested) peaks at dawn/dusk when the sun rakes the horizon, burns off by midday, keeps a calm valley mist at night, and is lifted by weather fog; it drives two layers — (a) the scene fog far-plane is pulled in (per-fragment fog in every material, **zero overdraw**, the always-visible distance haze), and (b) a pooled `GroundMist` layer of 22 soft Y-billboarded, ground-hugging sheets that drift with the wind, warm toward the sun colour at dawn and surround the player (focus-centred, wrap-around, built lazily, desktop only). Overdraw was the risk: an early 64-sheet version cost ~11 ms/frame; a near-camera fade + fewer/smaller sheets brought the measured cost to **~0.3–0.8 ms/frame** (interleaved A/B, high/walk). Verified: 0 probe errors, dawn sunY −0.016 → mist on, noon sunY 0.61 → mist fully burned off (crisp before/after screenshots), typecheck + build green, `atmosphere.test.ts` 6/6. Cooking smoke / road dust already exist as sprites (`damageFx`, gust-dust). **Not done:** the ray-marched *volumetric smoke* for crash fire / tyre smoke / exhaust described above — that is a separate, heavier pass (half-res 3D-noise volume + depth-aware compositing) and remains a follow-up.

---

## 9. Heat haze distortion

**Goal:** Hot air bends the view, like heat rising off hot asphalt and the exhaust/engine of a vehicle.

**Current state:** To be implemented. No distortion pass exists; `EffectComposer` has only Render/GTAO/Bloom/Output/grade passes.

**Three.js approach:**
- Screen-space refraction in a `ShaderPass` inserted after `RenderPass` (before `OutputPass`):
  - Read the scene color `tDiffuse` and scene depth `tDepth`. Reconstruct world position from depth using `cameraInverseProjection` + `cameraMatrixWorld` (uniforms updated each frame).
  - Heat mask: sum of Gaussian falloffs around heat sources — the road surface when `airTemp` / sun is high (from `src/scene/sun.ts` / weather), and a plume behind a running engine (`uHeatPos`, `uHeatRadius`, `uHeatStrength`).
  - Distortion: offset UV by `noise(worldPos.xz + time, worldPos.y - time*speed)` × mask × strength, with a slight upward stretch and two-sample chromatic split (sample R and B at ±offset). Animated noise gives rising shimmer.
  - Clamp offset to 1–3 px so it reads as heat, never as a broken image; fade with distance from the camera.
- Render the heat pass at half resolution or only when `heatMask > 0` so it costs nothing at night/rain/cold.
- Optionally add a tiny amount of vertical blur to sell the shimmer.
- Add a boolean in quality presets; off on low.

**Files:** new `src/scene/heatHaze.ts`, `src/scene/CityScene.ts`, `src/scene/qualityPresets.ts`.

**Acceptance:** Behind a running engine and above hot asphalt the image wavers subtly and rises; toggling it off is pixel-identical to before; no distortion at night/rain.

**Status:** Implemented 2026-12-25 (`src/scene/heatHaze.ts`), screen-space refraction `ShaderPass` after Bloom/god-rays, before `OutputPass`. It offsets the sampled UV by an upward-scrolling crossed-sine shimmer, **confined by a band mask to the ground/horizon zone** (lower frame) and zero in the open sky, clamped to ~2 px so it always reads as heat and never as a broken image. `heatHazeIntensityFor` (pure, unit-tested, `heatHaze.test.ts` 4/4) needs a high sun — zero below ~0.35 elevation, full near the zenith — and is killed by night and rain. Disabled (**pixel-identical**, shader early-outs *and* the pass is skipped) outside clear hot midday or below high/ultra desktop. A depth-free band mask is used on purpose (the MSAA composer target makes a readable depth texture awkward; the band + shipped subtlety give the "local only" look). Verified: midday sunY 0.61 → on (intensity 0.65), night sunY −0.92 → off, 0 probe errors, FPS cost **below the noise floor** (~0 ms), and an 8×-amplitude proof screenshot shows trunks/poles/kerbs wobbling in the ground band while the sky stays perfectly sharp. **Reworked 2026-12-25 (physical model):** the first version displaced the whole lower ~70% of the screen with crossed sine lobes, which made *everything* in the frame (buildings, vehicles, people, road) feel like it was waving. `heatHaze.ts` now models refraction through a convecting hot boundary layer instead: a buoyant temperature noise field (rising plumes + wind drift + a faster turbulence octave) and a UV offset along `-∇T` from the analytic noise gradient, clamped to ~1 px (`uAmp` 0.0014 UV). The shimmer is confined to a band around the horizon line (`heatHazeHorizonUv(pitch, fov)` → `uHorizon`), where rays graze the hot ground, and fades out both into the sky and toward the near road under the camera. `heatHaze.test.ts` 7/7 covers intensity and horizon projection. **Engine exhaust plume (2026-12-26):** `Explore.exhaustHeat` exposes the active vehicle's exhaust exit point, radius and heat load (car/race, bike, tuk-tuk, helicopter, jet; null with the engine off); `CityScene.updateHeatHaze` projects it with `projectHeatSource(camera, world, radiusM)` and feeds `uPlume`/`uPlumeRadius`/`uPlumeStrength`, and the shader adds a compact, upward-elongated, hotter eddy (extra high-frequency temperature octave) around that point on top of the horizon band. `plumeRadiusUv` scales the screen radius with distance/FOV, `exhaustPlumeStrength` is the pure load curve (base idle heat + speed + acceleration, sanitised). `heatHaze.test.ts` 12/12 covers intensity, horizon projection, plume radius, strength and projection (including behind-camera rejection).

---

## 10. God rays

**Goal:** Sun light beams through trees, clouds and buildings.

**Current state:** To be implemented. The sky shader draws a sun disc and aureole (`src/scene/CityScene.ts` `skyDomeMat`); no light-shaft pass.

**Three.js approach:** pick one, prefer (b) if CSM (item 6) is in:
- **(a) Screen-space radial scattering** (classic GPU Gems 3): render a sun occlusion buffer (sky + scene depth, or use the depth texture to test occlusion), project the sun to screen space, then a `ShaderPass` marches N samples (e.g. 24–48) from each pixel toward the sun's screen position, accumulating `decay`-weighted brightness. Cheap, cinematic, works with Bloom. Add a depth-based sky mask so geometry occludes beams correctly.
- **(b) Ray-marched volumetric shafts** using the sun shadow map: in a render target (half res), march 16–32 jittered steps from the camera to the scene depth, sample the directional light shadow map (`light.shadow.map.texture` + `shadow.matrix`) for visibility and accumulate `exp(-sigma * dist)`; apply Henyey–Greenstein phase, temporal accumulation or blue-noise jitter to hide banding. This produces real beams through canopy and columns.
- Gate by sun altitude/weather (`sun.ts`, `weather.ts`) and a quality toggle. Composite before `OutputPass`.
- Note: Three.js r186 has no built-in `GodRaysPass`; write a small `Pass` subclass or a `ShaderPass` with custom uniforms.

**Files:** new `src/scene/godRays.ts`, `src/scene/CityScene.ts`, `src/scene/qualityPresets.ts`.

**Acceptance:** Sunrise/afternoon view through Central Park trees shows subtle shafts from the sun's screen position that disappear when the sun is occluded; night/rain disables it; no visible banding at motion.

**Status:** Implemented 2026-12-25 (`src/scene/godRays.ts`), approach (a) — screen-space radial scattering. A `ShaderPass` inserted after Bloom and before `OutputPass` (so shafts bloom and tone-map in HDR instead of clipping) marches 36 taps from each pixel toward the sun's projected screen position, accumulating scene luminance with exponential decay: bright sky near the sun streaks into warm crepuscular shafts/backlight while dark building/tree/pole silhouettes contribute little, so they occlude the beams for free — no depth buffer needed (the MSAA composer target makes one awkward). `sunScreenPosition` projects the sun as an **infinite direction** (w = 0 in clip space, behind-test on `clip.w`) so it stays correct past the far plane; `godRayIntensityFor` zeroes it below the horizon, peaks at a low sun, and is killed by night / damped by rain — both pure and unit-tested (`godRays.test.ts` 7/7). The pass is **disabled (zero GPU cost)** whenever the sun is down, behind, off screen, night/rain, or below high/ultra desktop. Verified: 0 probe errors, before/after screenshots show warm rim-light + atmospheric glow radiating from the sun, FPS cost **below the measurement noise floor** (interleaved A/B, ~0 ms). Reads as soft crepuscular backlight rather than hard distinct beams (the sun was in open sky, not edge-occluded); the stronger beam look comes for free when the sun sits behind canopy/rooflines. Chose (a) over (b) ray-marched shadow-map shafts: (b) needs a half-res volume pass sampling the directional shadow map and composes poorly with the soft/low-contrast cast shadows here, for much higher cost.

---

## 11. Per-object motion blur

**Goal:** Only moving objects blur (wheels spinning, cars passing, aircraft), while the world stays sharp.

**Current state:** To be implemented. `EffectComposer` is configured in `src/scene/CityScene.ts` with a 4× MSAA target for `RenderPass`; no velocity buffer or motion blur pass exists. (`three/examples/jsm/postprocessing/AfterimagePass.js` is a whole-screen accumulation pass and is not what we want.)

**Three.js approach:**
- **Velocity buffer** (`WebGLRenderTarget`, `HalfFloatType`, RG channels, half resolution):
  1. Track each moving object's previous `matrixWorld` and previous camera `viewProjection` matrix once per frame (`prevModelMatrix`, `prevViewProjection`).
  2. Render a velocity pass over the scene with `scene.overrideMaterial = velocityMaterial` (or a `MeshDepthMaterial` replacement) whose vertex/fragment shader outputs screen-space velocity: `clipPrev = prevViewProjection * prevModelMatrix * position`, `clipCurr = projectionMatrix * modelViewMatrix * position`, `velocity = (clipCurr.xy / clipCurr.w - clipPrev.xy / clipPrev.w) * 0.5`.
  3. Per-object matrices: hook `mesh.onBeforeRender` (called before each draw) to set `uPrevModelMatrix` on the shared velocity material; for `InstancedMesh` pass a per-instance previous-matrix attribute or fall back to object-level velocity. Static objects output zero (no blur).
  4. Reset previous matrices on teleport, camera cut, or mode change to avoid a full-screen streak.
- **Per-object blur pass** (`ShaderPass` after `RenderPass`, before Bloom): for each pixel sample `tVelocity`; if `length(velocity) < threshold`, keep the sharp color. Otherwise blur along the velocity vector (8–16 taps, e.g. centered or one-sided forward) with depth weighting so a fast object does not smear over a static background (compare reconstructed depth at samples, reject samples far behind the moving pixel).
  - Clamp maximum blur length (e.g. 24 px) and scale by a quality uniform.
  - Optional: reconstruct object velocity for the wheels by treating wheel meshes as separate objects with their own previous matrices (rolling rotation produces rotational velocity that is small at the hub; wheel spin reads mostly from blur of spokes in the texture — a rotational velocity term can be added for wheels).
- MSAA note: because the main `RenderPass` renders into a 4× MSAA target, the velocity pass is a separate render target/pass; the composer stays unchanged except for inserting the blur `ShaderPass`. Disable motion blur (and skip the velocity pass) when the quality preset or `prefers-reduced-motion` says so.
- Alternative cheaper approach for vehicles: render object-specific blur by shifting/duplicating geometry along its velocity (motion-stretch) — not chosen because it doesn't scale to pedestrians and aircraft.

**Files:** new `src/scene/motionBlur.ts`, `src/scene/CityScene.ts`, `src/scene/explore.ts` (object transform tracking), `src/scene/qualityPresets.ts`.

**Acceptance:** A fast-moving car is blurred along its screen-space direction while parked cars and buildings remain sharp; no streaks when the camera is static; no streak after teleport; off switch restores the exact current image. Unit-test the velocity math and the tap rejection with a small synthetic scene.

**Status:** Implemented 2026-12-25 as the **camera-velocity subset** (`src/scene/motionBlur.ts`), agreed with the user instead of the strict per-object spec. The per-object spec needs a per-object velocity buffer — not available in this instanced/streamed renderer — and a readable depth texture, which the MSAA composer target makes awkward. Instead, `updateMotionBlur` reconstructs this frame's screen-space look-rotation (yaw/pitch, projected on the camera right/up basis) and forward travel from the camera's world matrix each frame, and a `ShaderPass` (9 taps, after the other FX, before `OutputPass`) blurs the whole frame along that motion plus a radial zoom-blur from forward speed. `motionBlurParams` (pure, unit-tested, `motionBlur.test.ts` 9/9) clamps the blur (never smears to mush), normalises per-frame deltas by `dt` (frame-rate independent), has a still-camera dead-zone, and returns zero under `prefers-reduced-motion`. A first-frame prime and a teleport/camera-cut guard avoid streaks; desktop high/ultra only. **Re-tuned 2026-12-25** after the first version (max blur 0.018 UV ≈ 18 px, zoom 0.012) read as "too blurry" on normal look-around: like items 9/10, the effect is now deliberately subtle and clamped to ~6 px (`maxBlur` 0.006, `maxZoom` 0.006, `rotGain` 0.0012 per rad/s, `zoomGain` 0.00025 per m/s, `deadZone` 0.0005), `uAmount` actually scales the offset in the shader so blur fades in over the dead-zone instead of snapping on, and motion is converted to rates from `dt` so 60 Hz and 144 Hz match. Verified: typecheck, build, tests green, and the unit tests cover the subtle default cap, the dead-zone and frame-rate independence. FPS cost **~2.1 ms** when active (9-tap full-screen at ×2 pixel ratio); zero when the camera is still. **Known limitation (vs the strict brief):** it blurs the *world under camera motion* (fast drive/flight/turning), not moving objects against a static camera — so parked-vs-moving-car separation and wheel-spin blur are out of scope here. True per-object blur (velocity buffer over the instanced draw paths) remains the follow-up described above.

---

## Verification checklist (for each item when implemented)

1. `npm run typecheck`
2. `npm test` (add focused Vitest coverage for the pure parts: shader uniform math, simulation steps, velocity computation, presets)
3. `npm run build`
4. `npm run bench` before and after; update the measurement table in `PERFORMANCE-PLAN.md`
5. Browser check on `http://localhost:5173/openstreetmap/` (or the configured dev port) with a screenshot and console check
6. Record the result in a new `docs/releases/vX.Y.Z.md` checkpoint when a round is finished
