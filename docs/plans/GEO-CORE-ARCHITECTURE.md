# Geo-core architecture: TechLead analysis

> **Status:** proposal for review — not `status: ready`, no code written yet.
> **Date:** 2026-12-25 · **Branch:** drafted on `feature/aircraft-fighter-2026-12-19`.
> **Origin:** a PO architecture proposal ("one shared Rust geo-core in three places:
> offline native pipeline, browser WASM worker, future mobile app") plus CDN static
> packs, a Next.js shell, MapLibre overview + Three.js per-place, and a WebGPU phase.
>
> This document maps that proposal onto what the repo already does, states where I
> agree and disagree with evidence, and proposes an adapted, benchmark-gated plan.
> Read [`PERFORMANCE-PLAN.md`](PERFORMANCE-PLAN.md) first — its measurements drive
> the ordering here.

## 1. Summary of the proposal

Do heavy work offline once, not in every browser. A single Rust `geo-core` is reused
in three places:

1. **Offline native pipeline** — pre-bakes PMTiles, quantized-mesh terrain, a route
   graph, a spatial index, per-place packs, and a versioned manifest (size/hash/LOD).
2. **Browser WASM worker** — runtime tile scheduler, MVT/PMTiles/DEM decode, terrain
   mesh, clustering, nearby search, routing, LRU cache with a hard memory budget.
3. **Future mobile app** — the same core and the same map packs.

Plus: CDN static packs with HTTP range requests (backend only for auth/admin/
marketplace/planner); Service Worker + OPFS offline cache; a thin Next.js shell with
MapLibre for the overview and Three.js only when a place opens; instanced rendering,
KTX2/Draco/meshopt, strict GPU disposal; mobile-first memory budgets (WASM heap
64–128 MB, tile cache ~32 MB, one place ~15 MB). Phased 1→5, WebGPU last.

**The core thesis is correct and already half-shipped:** bake offline, ship a thin
shell, stream small ready tiles, keep a hard memory budget. The disagreements below
are about *which parts need building* and *in what order* — not about the thesis.

## 2. What the repo already does

The proposal is largely implemented today; it is just not named "Rust."

| Proposal item | Already in repo |
|---|---|
| Off-main-thread heavy work | [`src/worker/city.worker.ts`](../../src/worker/city.worker.ts) — load/build/parse in a Web Worker with abort |
| LRU cache + hard memory budget | [`src/data/cache.ts`](../../src/data/cache.ts) — IndexedDB LRU, 200 MB cap, TTL, pin/unpin |
| Service Worker + offline packs | [`src/data/offline.ts`](../../src/data/offline.ts) + [`public/sw.js`](../../public/sw.js) — Cache Storage + pinned IndexedDB |
| PMTiles streaming (range requests) | [`src/data/overture.ts`](../../src/data/overture.ts) |
| Tile scheduler: cancel old, cap resident | [`src/world/WorldStreamer.ts`](../../src/world/WorldStreamer.ts) — `AbortController`, `maxResident` |
| Offline pre-bake pipeline (DEM → tiles) | [`tools/terrain-tiles.mjs`](../../tools/terrain-tiles.mjs) → `public/terrain/` (Node) |
| Per-place search index | [`src/world/placeSearch.ts`](../../src/world/placeSearch.ts) |

Shipped `public/` payload (not the 122 MB of raw source): heights 16 MB, models 11 MB,
assets 11 MB, snapshots 7.3 MB, terrain 1.7 MB, textures 1.1 MB, wards 0.9 MB.

So the proposal's **Phase 1** (offline packs + PMTiles + MapLibre overview),
**Phase 2** (worker-side nearby/clustering/routing), and **Phase 4** (offline pack)
are mostly done. The net-new asks are: a *versioned, hashed, LOD-aware manifest*;
*per-place micro-packs*; a *Rust* rewrite of the worker/pipeline; and *Next.js*.

## 3. The measurement that reorders everything

[`PERFORMANCE-PLAN.md`](PERFORMANCE-PLAN.md) §2–3 measured the app on a real GPU
(headless Chromium, ANGLE Metal, M4, DPR 1). **The app is CPU-bound in the render
loop, not data-bound.** At 12 resident tiles the main-thread cost is:

| Cost | Map view | Walk view | Scales with tiles? |
|---|---:|---:|---|
| `Traffic.update` | **54 %** | 27 % | No (spawn tile only) — but ~15 ms even at 1 tile |
| three.js render (`setProgram` / uniform uploads) | 35–40 % | 35–40 % | Yes |
| `updateMatrixWorld` (~7.7k objects) | — | **21 %** | Yes |
| `updateLabels` | ~5 % | ~5 % | Yes |

Tile decode (MVT / PMTiles / DEM) does **not** appear on this list, and it already
runs in the worker, off the main thread.

**Consequence for the plan:** moving tile decode and mesh building into Rust/WASM
optimizes work almost nothing is waiting on. It would not move frame time, because
frame time tracks CPU-in-loop to ~1.5 ms, and the loop is traffic + draw-call /
program churn + matrix updates — all main-thread JS that a worker does not touch.
This is the single most important correction to the proposal's ordering.

## 4. Agreements

- **Bake offline, ship ready tiles.** Right, and already the direction
  (`tools/terrain-tiles.mjs`, Overture PMTiles). Extend it, don't replace it.
- **Thin shell + MapLibre overview + Three.js only per-place.** Right. The app is
  already a thin Vite shell; the discipline to add is *not loading the 3D scene for
  the overview* and *fully disposing a place scene on close*.
- **Hard memory budgets, mobile-first.** Right, and partly enforced
  (`CACHE_MAX_BYTES`, `maxResident`). The missing pieces are a **DPR cap**,
  **adaptive quality**, and **LOD by zoom/device** — all of which hit the measured
  GPU/pixel cost on phones noted in `PERFORMANCE-PLAN.md` §2.
- **Instanced rendering, KTX2/Draco/meshopt, strict disposal.** Right, and directly
  on the measured bottleneck (draw calls, program variants, geometry churn). This is
  the continuation of the performance plan, not a new track.
- **One main geo worker, not many** (avoid N WASM heaps). Agreed in principle — and
  today there is exactly one worker.
- **Benchmark Rust against JS before adopting (the proposal's Phase 3 instinct).**
  Strongly agree — and this gate should apply to *every* Rust phase, not only DEM.

## 5. Disagreements (with evidence)

### 5.1 Rust/WASM worker — defer, benchmark-gated

- **Problem:** the worker rewrite targets decode/mesh/cluster/route, which are not on
  the measured hot path (§3) and already run off-main-thread.
- **Impact:** large new toolchain (Rust, `wasm-pack`, wasm-bindgen, CI, a second
  language for contributors) for no measured frame-time win; risk of regressing the
  zero-copy transfer that `serializeObject` already does (`city.worker.ts`).
- **Recommendation:** do not start a Rust worker now. Keep it as a *candidate* behind
  a benchmark: pick one genuinely hot, pure-compute path, port it, and run
  `npm run bench` + `bench/world.cjs` before/after. Adopt only on a real win. The
  likeliest first candidate is **not** tile decode — it is heavy per-frame CPU
  (traffic simulation / geometry), and even that must beat JS on the measurement.

### 5.2 Next.js shell — skip

- **Problem:** this is a fully static, client-side app deployed on GitHub Pages
  (`vite.config.ts`, `vercel.json`, two static entries `index.html` and
  `openstreetmap/index.html`). Vite already is the thin shell the proposal wants.
- **Impact:** Next.js adds SSR/routing/build weight and a server runtime for zero
  benefit to a static map; it complicates the Pages deploy that merging to the
  default branch performs automatically.
- **Recommendation:** keep Vite. If a real backend ever lands (auth, marketplace,
  planner), build it as a *separate* service with its own stack; do not convert the
  map shell to reach it. The map must keep working with the backend slow or absent —
  which a static Vite build already guarantees and an SSR shell would not.

### 5.3 Rust *offline pipeline* — keep Node for now

- **Problem:** Rust in the pipeline pays off only if (a) pre-baking is measurably
  slow, or (b) a shared mobile core is actually committed. One small district, baked
  once before deploy, is neither. `tools/terrain-tiles.mjs` already does the DEM bake
  in Node and is readable by every contributor.
- **Recommendation:** keep the Node pipeline. Revisit Rust only when a mobile app is a
  funded commitment (then a shared core is worth its cost) or when a bake step is
  proven too slow in Node.

## 6. Adapted phase plan

Ordered by measured impact, each phase a separate issue (PO proposal + TechLead
analysis + `status: ready`), on its own `feature/*` branch, green CI before merge.

- **Phase A — Pack manifest & versioning (net-new, low risk).** A versioned manifest
  over `offline.ts`/`downloadPackage`: `{ version, generatedAt, levels[], files[]:{
  path, bytes, sha256, lod } }`. Enables integrity checks, cache busting by hash,
  and LOD selection. Additive; does not touch the render loop.
- **Phase B — Per-place micro-packs (net-new).** One small pack per place keyed off
  `placeSearch.ts`, pinned on open and released on close, inside the existing cache
  budget. Download target ~15 MB mobile.
- **Phase C — Render budget on the measured bottleneck (highest impact).** Continue
  `PERFORMANCE-PLAN.md`: DPR cap + adaptive quality, LOD by zoom/device, strict
  dispose on place-close, instancing/draw-call and program-variant audit,
  KTX2/Draco/meshopt for place models. Measure every step with `bench/world.cjs`.
- **Phase D — Rust WASM spike (benchmark-gated, may be abandoned).** Port one hot,
  pure-compute path to Rust→WASM in the existing single worker; benchmark vs JS;
  adopt only on a real win. No new worker fan-out.
- **Phase E — WebGPU place renderer (last, only if Three.js is proven the bottleneck).**
  As the proposal says — contingent on §3's balance shifting from CPU to GPU.

## 7. Guardrails

- Every Rust/perf claim is backed by `npm run bench` + `bench/world.cjs`, before/after,
  recorded in `PERFORMANCE-PLAN.md`'s table. No adoption on intuition.
- No new runtime dependency or language without a measured win or a committed mobile
  plan behind it.
- The map must work with the backend absent or slow (static-first).
- One geo worker. Hard budgets: WASM heap ≤ 128 MB, tile cache ~32 MB, one place
  ~15 MB, DPR capped, previous place disposed before the next loads.
- Before each push: `npm run typecheck && npm test && npm run build`; for perf work,
  also `npm run bench`.

## 8. Open questions for the PO

1. Is a **mobile app** a committed roadmap item? Its answer decides whether a shared
   Rust core is worth its cost (§5.3) — it is the main thing that would justify Rust.
2. Is there a planned **backend** (auth/marketplace/planner)? If so, as a separate
   service (§5.2), not a shell rewrite.
3. The current world is **Kanchanpur**, but `offline.ts` still carries HCM/Hà Nội
   ward packs. Should per-place packs (Phase B) be scoped to Kanchanpur only?
4. Approve the ordering in §6 (manifest → per-place packs → render budget → Rust
   spike → WebGPU), or reprioritise?
