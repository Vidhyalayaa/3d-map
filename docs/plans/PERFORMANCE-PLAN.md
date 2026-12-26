# Performance plan: streamed Kanchanpur world

> **Status:** active long-term plan. Started 2026-12-19 on `feature/perf-world-streaming`.
> **Owner rule:** every agent doing performance work reads this first, works the
> next open phase in order, updates the checklists and the measurement table,
> and keeps the guardrails in §6.

## 1. The problem

The game gets heavier as more of the world loads. The world streams in 800 m tiles
(`src/world/WorldStreamer.ts`, `radius:1, maxResident:12` in `src/main.ts`). Each tile is a
full city build (`CityScene.addWorldChunk`). Before this plan, a tile cost the same at 3 km
as at your feet, and several per-tile operations scaled with *everything* loaded.

## 2. Baseline (measured 2026-12-19, before P1)

Method: `bench/world.cjs` (real GPU: headless Chromium, ANGLE Metal, Apple M4, DPR 1,
1280×800, `quality=high`). "CPU" is time inside `CityScene.loop` per frame.

Top-down map view:

| Resident tiles | Draw calls | Triangles | Programs | JS heap | Scene objects | InstancedMesh | Unique materials | Frame avg | CPU/frame |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 93 | 0.89 M | 154 | 134 MB | 4,260 | 325 | 757 | 21.2 ms | 19.6 ms |
| 3 | 123 | 1.00 M | 172 | 202 MB | 4,885 | 789 | 904 | 26.0 ms | 24.3 ms |
| 9 | 214 | 1.47 M | 213 | 293 MB | 6,783 | 2,184 | 1,332 | 27.0 ms | 25.6 ms |
| 12 | 214 | 1.46 M | 213 | 381 MB | 7,669 | 2,839 | 1,513 | 27.8 ms | 22.0 ms |
| 12, `topView()` at 1,120 m | **511** | **3.63 M** | 365 | — | — | — | — | — | 25.8 ms |

Per added tile: about +310 objects, +230 InstancedMesh (+48k instances), +69 materials,
+310 geometries, +20–30 MB heap. Attaching a tile caused long tasks of 177–370 ms
(236–923 ms total per attach). One cold run had a single 13 s long task on the first
attach. That run hasn't been reproduced and its cause isn't known.

**The game is CPU-bound, not GPU-bound.** Frame time follows CPU-in-loop to within about 1.5 ms.
Main-thread profile at 12 tiles:

| Cost | Map view | Walk view | Scales with tiles? |
|---|---:|---:|---|
| `Traffic.update` (`traffic.ts`) | **54 %** | 27 % | No (spawn tile only), but already ~15 ms with 1 tile |
| three.js render (`setProgram`/uniform uploads are big) | 35–40 % | 35–40 % | Yes |
| `updateMatrixWorld` (~7.7k objects) | — | **21 %** | Yes |
| `updateLabels` | ~5 % | ~5 % | Yes |

Quality presets low…ultra made no measurable difference at DPR 1. Pixel cost only shows on
HiDPI/Retina screens. That's a separate GPU concern for phones and laptops.

## 3. Root causes (confirmed in code)

1. **No distance/size culling in map mode.** `SpatialGraphics.update` showed every far twin and
   unsliced mesh of every tile (`!nearMode`). Fixed in P1.
2. **Tile eviction in realistic mode rebuilt every material in the city.** `removeWorldChunk` called
   `realism.restore()`, then `applyRealism(true)`, so every eviction meant new materials
   and recompiled shaders for the whole city. Fixed in P1.
3. **Static tile objects recomposed their matrices every frame** (`matrixAutoUpdate=true` everywhere).
   Fixed in P1 for streamed tiles.
4. **The shadow map re-rendered whenever any cell anywhere toggled.** That happened constantly while
   moving. Fixed in P1: now only when casters inside the shadow box change.
5. **No staged shader compile.** New program variants link synchronously on first draw. A one-shot
   `compileAsync` made it worse (see P1). **Open: P2** (staged compile).
6. **Labels:** every moving frame wrote `display:none` to every label (thousands). Fixed in P1
   (writes only on change).
7. **Attach/detach rebuilds world-wide CPU state.** `refresh()` (`main.ts`) re-merges `worldData`,
   `exploration.refreshWorld` re-projects all buildings and colliders and runs an enterable-building
   road search per building, and `setExtraColliders` re-indexes everything. **Open: P2.**
8. **A new material for every mesh of every tile** (`serialize.ts` `createMaterial`, no cache). Programs
   are shared (flag-only cache keys), but materials, uniforms and state switches multiply. **Open: P2.**
9. **Ground-AO and water-damp fields** (two 1024² distance fields) are built synchronously on the main thread
   per attach (`groundAO.ts`). **Open: P2.**
10. **Spatial slicing doubles geometry memory.** Every sliced source is kept as a far twin. **Open: P3**
    (replaced by HLOD proxies).
11. **GTAO re-renders the whole scene** with an override material (no G-buffer), roughly doubling draws in
    realistic mode. **Open: P3.**
12. **Traffic simulation** costs ~15 ms/frame on its own (2,400 vehicles + 700 walkers on desktop).
    **Open: P2.** This is the single biggest CPU item.

## 4. Phases

Work the phases in order. Each item lands as its own PR with a before/after table from
`bench/world.cjs` and `npm run bench`. Tick the box and add the numbers to §5.

### P1: Stop paying for what you can't see (done on `feature/perf-world-streaming`)

- [x] Small-feature culling: instanced props whose per-instance radius projects below 1.5 px are skipped,
      in every mode (`cullByView`, `MIN_FEATURE_PX` in `spatialGraphics.ts`). Merged geometry
      of unknown feature size is never size-culled.
- [x] Fog culling: fully fogged meshes beyond `fogCullDistance` (fog far widened for off-axis view depth)
      are skipped. Meshes with any non-fogged material are exempt.
- [x] Shadow-map refresh only when casters inside the shadow box change (`shadowSignature`).
- [x] `realism.release(tileGroup)` on eviction, replacing the whole-city restore and re-apply.
- [x] Realism swap and street glow applied to the detached tile only (street glow was a whole-city
      traverse per attach).
- [ ] ~~Up-front `compileAsync` of each new tile~~: **tried and reverted.** Compiling with no render target
      bound built canvas-output variants that never draw (318 programs instead of 142). Bound to the composer
      target, it moved all of a tile's program links into one task: 952–1194 ms attach hitches in walk
      view, against ≤ 326 ms with lazy compile. Replaced by the P2 "staged shader compile" item.
- [x] `freezeStaticTransforms` on placed tiles (park subtree stays live for the gates).
- [x] Tile slicing yields every 8 ms during gameplay (`STREAMING_SLICE_MS`). The initial build keeps 40 ms.
- [x] Change-only label DOM writes.
- [x] FWU sign canvas textures cached per sign id (they leaked on every FWU tile reload).
- [x] `bench/world.cjs` checked in as the world-streaming benchmark.

### P2: Main-thread budget (next)

Target: CPU-in-loop ≤ 8 ms on the M4 reference at 12 tiles in walk view, and no tile-attach
long task over 50 ms.

- [x] **Traffic all-pairs scans removed** (step 1 of traffic LOD). Profiling `Traffic.update` found
      three O(n²) loops: the hard follow clamp scanned every vehicle on the road for every vehicle,
      and the overtake "oncoming lane clear" check and junction `entryBlocked` scanned every vehicle
      in the city. Path buckets are now sorted by frame-start position and scanned locally (window =
      clamp reach + the furthest any vehicle can move this frame, so results are unchanged), and a
      per-path index (`pathAll`) serves the other two. 362 vehicles on one road: 11.6 → 2.4 ms per
      update. Real world, steady 12-tile walk: `Traffic.update` 27 % → 22 % of busy main-thread time.
- [ ] **Traffic level of detail (step 2).** What remains is the per-vehicle body of `update` (77 % of
      traffic time). Simulate vehicles and walkers beyond ~300 m from the camera at reduced rate (e.g.
      10 Hz with interpolation), skip pose/animation work for anything outside the frustum or under a
      few pixels, and cap active agents by preset.
- [ ] **Incremental world state.** Make `worldData`, `exploration.refreshWorld`, collider indexing and
      enterable-building derivation add or remove one tile's contribution instead of rebuilding all
      tiles (`main.ts` `refresh()`, `explore.ts` `refreshWorld`/`setExtraColliders`).
- [ ] **Move ground-AO and water-damp fields into the build worker** (`groundAO.ts`). Return
      `Uint8Array`s as transferables.
- [x] **Shared material cache for deserialized tiles.** Key by the serialized material description, with
      reference counting so `disposeChunkObjects` only disposes when the last tile using it is evicted.
      *Done (`serialize.ts` `sharedMaterial`/`releaseTileMaterial`, streamed tiles only).* Building materials
      and any material that holds per-tile uniforms (selection, ground-AO, water-damp) are detected on first
      creation and never shared. Checked in game: after evictions, 190 disposes and no disposed material
      still in use.
- [ ] Same for realism replacements (`replacementFor`): one real material per source material, not per mesh.
- [x] **City build: Traffic slice off the main thread's critical path.** The single longest main-thread task
      of a city build was the Traffic construction slice (~72 ms on the demo, CI `mainThreadMaxMs` 58–114 ms
      against 60). Two causes, both fixed: (1) ~50 ms re-deriving the 15 district zones (residential blocks
      and western frontage alone ~32 ms) that the worker already had the data for. The build worker now
      returns them (`trafficZones.ts`, from the same unclipped data and projection, so results are
      identical); the inline fallback still derives them locally. (2) ~25 ms generating the cached
      vehicle/walker base meshes cold. `warmTrafficGeometry()` builds them in ≤ 8 ms idle slices while the
      worker runs. Demo bench: traffic slice 72 → 22 ms.
- [x] Per-tile dedup also landed 2026-12-25 (`serialize.ts` `tileMaterialKey` + `DeserializeShared.matCache`, −19 % unique materials at 10 tiles), merged with the cross-tile refcounted cache above.
- [ ] **Staged shader compile.** Warm a new tile's *new* program variants a few per frame (bound to
      `composer.renderTarget1`, using `KHR_parallel_shader_compile` where present) before the tile becomes
      visible. Never compile a whole tile in one task. Watch `renderer.info.programs.length`.
- [ ] **Stage tile attach across frames.** Labels (≤320 DOM nodes per tile), park registration,
      `refreshWaterSegments`: ≤ 8 ms of work per frame.
- [x] **Mobile profile.** `residentTileLimit()` (`WorldStreamer.ts`): 9 resident tiles on phones
      (coarse pointer, short side < 600 px) and devices reporting ≤ 4 GB, 12 elsewhere. 9 is the floor:
      radius 1 needs the 3×3 neighbourhood, and fewer would evict and reload tiles in a loop.
- [ ] Freeze transforms of the base (spawn) city too, after confirming nothing in it animates except
      park gates.

### P3: Real level of detail per tile

Target: draw calls ≤ 150 (mobile) / ≤ 400 (desktop) in any view with 12 tiles resident, and
cost no longer growing with resident tiles.

- [ ] **HLOD proxy per tile, built in the worker.** One merged mesh per material (buildings as extruded
      footprints, roads and ground, no props), simplified (meshoptimizer `simplify` via
      `meshoptimizer` / gltf-transform), vertex colours instead of textures. Tiers by distance from the
      camera to the tile bounds: **near** (full tile, as today), **mid** (no props or details, no shadow
      casting), **far** (proxy only, 1–3 draws). This replaces the far twins and frees the duplicate
      geometry.
- [ ] Dithered cross-fade between tiers (alpha-hash or screen-door threshold in the shared patch), so tiers
      don't pop.
- [ ] `THREE.BatchedMesh` for buildings across tiles (one batch per material, tiles add and remove
      geometry ranges). Uses `WEBGL_multi_draw` where present (about 93 % of browsers; Firefox falls back).
- [ ] Shadow casters only in the near tier. Box proxies for building shadows. 2048 map while moving fast
      or flying.
- [ ] GTAO: feed it a G-buffer (or render it at half resolution) so it stops re-rendering the scene. Disable it
      in flight and map views.
- [ ] Texture atlas / `DataArrayTexture` for city surface materials, so a tile uses about 3–5 materials.

### P4: Assets and memory

- [ ] KTX2/Basis textures for GLB characters (`gltf-transform etc1s`/`uastc`). Meshopt is already in use.
- [ ] Explicit memory budget: track `renderer.info.memory` and heap, and evict the least-recently-used tile
      when over budget (about 300–500 MB GPU on mobile; iOS kills the tab without a context-lost event).
- [ ] Verify eviction frees everything: drive 10 minutes in a loop, and `renderer.info.memory` must return
      to the same level.

### P5: Long term (re-evaluate after P3)

- [ ] **Offline bake to 3D Tiles.** Run the generator in Node, write one GLB per tile per LOD
      (meshopt + KTX2) plus `tileset.json` with geometric error, and serve it through the
      already-installed `3d-tiles-renderer` (screen-space-error LOD, byte-capped LRU cache,
      `TilesFadePlugin`). Hybrid approach: baked far LODs, runtime near detail. No off-the-shelf
      glTF→HLOD tiler exists, so the `tileset.json` writer is custom.
- [ ] CI performance budgets for the world scenario: assert `renderer.info` counts (draw calls,
      triangles, programs, geometries) along a fixed camera path. Counts are deterministic; frame time
      in headless CI is not.
- [ ] **Not now: WebGPURenderer/TSL migration.** Reports on r183 show about 2× the CPU per frame of
      WebGLRenderer on many-mesh scenes, and `ShaderMaterial`/`onBeforeCompile` (used heavily here)
      must all be ported to TSL. Re-check around r190+.
- [ ] **Not now: GPU occlusion culling.** No Three.js Hi-Z path exists. CPU heuristics (tile tiers,
      street-level horizon) come first.

## 5. Measurement log

Add a row per merged change (same machine and method, or say what differs).

| Date | Change | View | Tiles | Draw calls | Triangles | Programs | Heap | CPU/frame | Attach long task max |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 2026-12-19 | baseline | map | 12 | 214 | 1.46 M | 213 | 381 MB | 22.0 ms | 370 ms |
| 2026-12-19 | baseline | topView | 12 | 511 | 3.63 M | 365 | — | 25.8 ms | — |
| 2026-12-19 | baseline | walk | 12 | 173 | — | 322 | 391 MB | — | 370 ms |
| 2026-12-19 | baseline (A/B rerun, commit `724bf3b`) | map seed | 1 | 93 | 0.96 M | 154 | 116 MB | 19.8 ms | — |
| 2026-12-19 | baseline (A/B rerun) | map | 12 | 214 | 1.46 M | 213 | 385 MB | 16.3 ms | 326 ms |
| 2026-12-19 | baseline (A/B rerun) | walk→topView | 12 | 511 | 3.64 M | 365 | 373 MB | 25.8 ms | 254 ms |
| 2026-12-19 | **P1** | map seed | 1 | **69** | **0.59 M** | 143 | 115 MB | 18.5 ms | — |
| 2026-12-19 | **P1** | map | 12 | **190** | **1.16 M** | 202 | 337 MB | 16.7 ms | 278 ms |
| 2026-12-19 | **P1** | walk | 12 | 172 | 0.24 M | 320 | 385 MB | 15.5 ms | 301 ms |
| 2026-12-19 | **P1** | walk→topView | 12 | **326** | **2.64 M** | 361 | 362 MB | 30.1 ms | — |
- [~] **Shared material cache for deserialized tiles.** *Per-tile* dedup landed 2026-12-25
      (`serialize.ts` `materialKey` + `DeserializeShared.matCache`): identical descriptors within one
      tile share one material (−19 % unique materials at 10 tiles). Still open: the *cross-tile*
      refcounted cache so `disposeChunkObjects` disposes only when the last tile using it is evicted,
      and the same for realism replacements (`replacementFor`): one real material per source material.
- [x] **Shared material cache for deserialized tiles.** Key by the serialized material description, with
      reference counting so `disposeChunkObjects` only disposes when the last tile using it is evicted.
      *Done (`serialize.ts` `sharedMaterial`/`releaseTileMaterial`, streamed tiles only).* Building materials
      and any material that holds per-tile uniforms (selection, ground-AO, water-damp) are detected on first
      creation and never shared. Checked in game: after evictions, 190 disposes and no disposed material
      still in use.
- [ ] Same for realism replacements (`replacementFor`): one real material per source material, not per mesh.
- [x] **City build: Traffic slice off the main thread's critical path.** The single longest main-thread task
      of a city build was the Traffic construction slice (~72 ms on the demo, CI `mainThreadMaxMs` 58–114 ms
      against 60). Two causes, both fixed: (1) ~50 ms re-deriving the 15 district zones (residential blocks
      and western frontage alone ~32 ms) that the worker already had the data for. The build worker now
      returns them (`trafficZones.ts`, from the same unclipped data and projection, so results are
      identical); the inline fallback still derives them locally. (2) ~25 ms generating the cached
      vehicle/walker base meshes cold. `warmTrafficGeometry()` builds them in ≤ 8 ms idle slices while the
      worker runs. Demo bench: traffic slice 72 → 22 ms.

P1 reading: draw calls −11 % to −36 % and triangles −21 % to −39 % (deterministic). CPU per frame
is unchanged within run-to-run noise (±5 ms on this machine), because it's dominated by
`Traffic.update`, which P1 doesn't touch. That's why P2 starts with traffic. A sampled probe at 9+
tiles in the overview measured 33 % fewer `uniformMatrix4fv` uploads per frame (1,057 → 712) and no
idle shadow-map refreshes. Attach long tasks stayed ≤ 301 ms (baseline ≤ 326 ms).

2026-12-25 reading (item 1: hero car + photoscanned park props): deterministic draw calls (39) and
triangles (0.245 M → 0.248 M) are within the `drawCalls ≤ 40` / `triangles ≤ 300,000` budgets; the
five extra `InstancedMesh` draws for scans only appear once the async GLBs load and were not
counted in the offline demo sample. `mainThreadMaxMs` was 166 ms before and 103 ms after (noise in
this SwiftShader environment; both above the 60 ms budget on baseline too). Full details in
[`docs/releases/v0.1.1.md`](../releases/v0.1.1.md).

2026-12-25 reading (P2 per-tile material cache): a deserialize now dedupes meshes with an identical
material description onto one material instance (`serialize.ts`, `materialKey`). Unique materials at
10 tiles dropped **1,481 → 1,204 (−19 %)**; steady CPU/frame high@10 15.4 → 12.0 ms and low@10
15.5 → 7.4 ms. Program count barely moved (351 → 346) because programs were already shared via
flag-only cache keys — the win is fewer per-frame material state switches/uniform uploads, not fewer
compiles. Attach long-task max improved 539 → 317 ms but is still far over the 50 ms P2 target: the
remaining attach cost is the synchronous ground-AO/water-damp fields (cause #9) and the world-wide
`refresh()`/`refreshWorld` rebuild (cause #7), not material creation. The cache is **per-tile**, not
the cross-tile refcounted cache the checklist envisions — chosen so eviction stays correct without
refcounting. The `bench/world.cjs` leak guard (evict-to-seed → `renderer.info.memory` must return to
baseline) passed before and after, so the shared materials dispose correctly.

## 6. Guardrails for all future work

These rules keep the gains. Breaking one needs a measured reason in the PR.

1. **Measure before and after.** Run `npm run bench` (CI budgets) and `node bench/world.cjs <port> high top`
   / `walk` for anything touching rendering, streaming, traffic or world state. Put the numbers in §5.
2. **No per-frame work that scales with loaded content.** No `scene.traverse`, `getObjectByName`,
   array spreads of all tiles, or DOM writes per label in the frame loop. Cache, index by tile, or
   throttle.
3. **Tiles are static after placement.** Their objects have `matrixAutoUpdate=false`
   (`freezeStaticTransforms`). If you add something that moves inside a tile, put it in the `live` set
   or call `object.updateMatrix()` after changing it.
4. **Shadow-map refresh** goes through `shadowPending` / the caster signature. Never set
   `renderer.shadowMap.needsUpdate = true` every frame.
5. **Per-tile operations stay per tile.** Attach and evict must not touch other tiles' materials,
   colliders or state (see `realism.release`). Anything O(all tiles) on attach is a bug.
6. **No new materials or textures per tile** without a cache. Shared and cached textures are never
   disposed by tile eviction (`disposeChunkObjects` disposes geometries and materials, not maps).
7. **Main-thread slices ≤ 8 ms during gameplay** (`STREAMING_SLICE_MS`). Heavy work goes to the worker,
   and results come back as transferables.
8. **New shaders** get a flag-only `customProgramCacheKey`. Never put per-tile values in the cache key;
   use uniforms.
9. **Culling needs a feature size.** New instanced props get size culling for free. New merged meshes
   of small things should be instanced, or carry a `detail-*` name so they're size-culled.
10. **Pre-compiling: bind the real render target and stage it.** Program variants depend on the bound
    render target (tone mapping, output colour space). Compile with `composer.renderTarget1` bound, never
    with no target (that measured 318 programs instead of 142), and a few programs per frame, never a whole
    tile at once (that measured ~1 s hitches). Check `renderer.info.programs.length` and attach long tasks.
