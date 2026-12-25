# Mahendranagar 3D Map

An explorable low-poly 3D map of Mahendranagar (Bhimdatta), Kanchanpur — Sudurpashchim Province, Nepal — built in the browser from open map data.

## What it is

Mahendranagar 3D Map turns open geodata into a navigable 3D town. The centre of Mahendranagar bazaar is captured as a detailed snapshot; around it, the wider Kanchanpur district streams in as you move, so the town can be explored continuously on foot, by vehicle, or from the air. Buildings, roads, trees and landmarks are generated client-side from OpenStreetMap and Overture Maps data — no API key is required.

A second mode, the area builder, generates a 3D diorama of any map area you select: draw a rectangle on the 2D map and the app builds that neighbourhood in 3D.

Documentation index: [docs/readmes/README.md](docs/readmes/README.md). Far Western University handover: [docs/readmes/Far-Western-University-README.md](docs/readmes/Far-Western-University-README.md).

## Start here (agents and contributors)

This README is the **single master guide**. Every other document lives in [`docs/`](docs/) and is listed in the [documentation index](#documentation-index) below. Read in this order:

1. **This README**: what the app is, how to run it, the rules below.
2. **The latest release checkpoint**, [`docs/releases/v0.0.12.md`](docs/releases/v0.0.12.md): what changed most recently, what was verified, and the handoff notes.
3. **The roadmap issue**: [issue #1](https://github.com/danny-exnodes/3d-map/issues/1) on GitHub, for current status.
4. **The topic doc for your task**:
   - performance → [`docs/plans/PERFORMANCE-PLAN.md`](docs/plans/PERFORMANCE-PLAN.md) (mandatory before any performance work);
   - a map area → its geographic reference and QC report in [`docs/areas/`](docs/areas/);
   - scene detail → [`docs/DETAIL-PLAN.md`](docs/DETAIL-PLAN.md).

### Rules

- **Workflow:** each piece of work is a GitHub issue. Code only once the PO and the TechLead have both agreed (label `status: ready`).
- **Branches:** `main` is the default and deploys to GitHub Pages on merge. Work on `feature/*` or `fix/*`, open a PR, and merge only on green CI.
- **Before every push:** `npm run typecheck && npm test && npm run build`. For performance changes, also run `npm run bench` (budgets in `bench/budget.json`; CI fails at 20 % over) and the world benchmark (`bench/world.cjs`). Record the numbers in the performance plan.
- **Keep the performance guardrails** ([plan §6](docs/plans/PERFORMANCE-PLAN.md)). See also the [performance plan section](#performance-plan-read-before-performance-work) below.
- **Only real places:** area work uses imagery and OSM-grounded items only, and is recorded in that area's reference and QC report.
- **End of a work batch:** write or extend a release checkpoint `docs/releases/vX.Y.Z.md`, using the same structure as the previous one.
- **New documents go in `docs/`** (area material in `docs/areas/`) and get a line in the index below. Don't add Markdown files at the repository root. `CLAUDE.md` stays at the root only because Claude Code loads it from there; it points back here.
- **Cloud sandboxes can't reach Overpass.** The default path no longer needs it; to test the Overpass branch, mock it with Playwright.

### Code map

| Path | What it holds |
| --- | --- |
| `openstreetmap/index.html`, `src/main.ts` | The OSM build (the main app): world loader, menus, HUD, settings |
| `index.html`, `src/google/` | The Google 3D Tiles page (needs the user's own key) |
| `src/scene/` | Scene construction: `CityScene.ts` (build and frame loop), `explore.ts` (walk, drive, fly), roads, buildings, landscape, traffic, characters, landmarks |
| `src/worker/` | City build web worker (`city.worker.ts`) and its protocol and client |
| `src/world/`, `src/data/`, `src/geo/`, `src/services/` | World streaming, data loading and caching, projection, external services |
| `src/ui/` | UI components |
| `public/` | Models, snapshots and height grids (loaded via `APP_ROOT`) |
| `bench/` | CI benchmark (`run.cjs`, `budget.json`) and world benchmark (`world.cjs`) |
| `tests/` | Vitest suites (single worker, `--no-isolate`; prefer dependency injection to `vi.mock`) |

## Features

- **Streamed Kanchanpur world** — the app opens directly into the world (`#world=kanchanpur`): the bazaar snapshot loads first, surrounding district tiles stream in as you travel, and exploration starts on foot.
- **Bhimdatta bazaar in detail** — about 800 × 800 m around the town centre (1,825 buildings), with roof styles and colours and tree positions calibrated against satellite imagery (1,829 buildings restyled by measured roof class; 673 trees at measured crown positions).
- **Central Park, ground-truthed** — the park was rebuilt feature by feature from satellite measurement, street-level imagery and ground photos: the boundary wall and railings, two working entrance gates that open as you approach, the circular pool, the star plaza, the obelisk, the memorial, the temple and pavilion, the fenced plot, the play area, and the north tree row with its painted trunks.
- **Explore modes** — walk in first person (pointer-lock mouse look, one Escape to leave), ride a tuk-tuk or motorbike, drive the road-race car, or take the helicopter, jet and fly modes. Vehicles and the walker collide with buildings, walls, gates and street props; vehicles reverse out of impacts.
- **Animated human cast** — nine rigged characters with idle, walk and run animation cross-faded by actual speed; fifteen ambient people walk the park paths and town streets. The Settings panel lets you choose your character and change the colours of the top and trousers, and remembers your choices.
- **Search with fly-to** — search ranks local landmarks first (try "Central Park") and flies the camera to the result in a smooth arc.
- **Day, night and weather** — a 24-hour sun cycle with lit windows and street lighting after dark, live weather, and three display modes: Colour, Monochrome and Realistic (physically based materials and environment lighting, generated procedurally — no texture downloads, works offline). A pixel mode is also included.
- **Performance** — streamed chunks use a far-twin level-of-detail (overview draw calls reduced from 229 to 95 on the reference scene), character models are Meshopt-compressed (9.08 MB → 4.23 MB total), the builder map and character pack load lazily so they never block the first frame, and the production build is Brotli-precompressed. Scene building runs in a Web Worker.

## Screenshots

All images are renders from the app.

**Mahendranagar bazaar — Central Park at the centre of the streamed world**

![Mahendranagar overview](docs/images/mahendranagar-overview.jpg)

**Central Park from above — wall, paths, pool, star plaza and tree rows**

![Central Park from above](docs/images/central-park-topdown.jpg)

**Central Park east gate at eye level — blue pillars, bar gate, boundary wall**

![Central Park east gate](docs/images/central-park-east-gate.jpg)

**Walk mode with the animated character cast**

![Walk mode with the character cast](docs/images/human-cast-walk.jpg)

**Realistic display mode — procedural PBR materials and environment lighting**

![Realistic display mode](docs/images/realistic-mode.jpg)

## Tech stack

- [Three.js](https://threejs.org/) for rendering, [MapLibre GL](https://maplibre.org/) for the 2D map and globe views
- TypeScript + Vite; scene construction in a Web Worker
- Data pipelines over PMTiles (Overture), Overpass (OpenStreetMap) and pre-extracted height grids, with IndexedDB caching and a service worker for offline use
- Rigged character models in glTF (Meshopt-compressed), animated with skeletal animation

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
```

Open `http://localhost:5173/openstreetmap/#world=kanchanpur` for the Kanchanpur world, or `http://localhost:5173/openstreetmap/` for the area builder.

```bash
npm test           # unit tests
npm run build      # production build in dist/
npm run preview    # serve the production build
```

Requires Node 22.18+ and a browser with WebGL2.

## Performance plan (read before performance work)

The streamed world used to get heavier with every tile loaded. The long-term fix is tracked in
**[docs/plans/PERFORMANCE-PLAN.md](docs/plans/PERFORMANCE-PLAN.md)**: measured baseline, root causes,
phased work (P1 done, P2 next) and the guardrails every change must keep. Contributors and
coding agents:

1. **Work the next open phase in order** (P2 main-thread budget → P3 per-tile LOD → P4 assets and
   memory → P5 baked 3D Tiles). Tick the checklist item when it lands.
2. **Measure before and after** with `npm run bench` and the world benchmark
   (`npx vite --port 5391`, then `node bench/world.cjs 5391 high top` and `… walk`; needs a GPU and
   network). Add the numbers to the plan's measurement log.
3. **Keep the guardrails** (plan §6). In short: no per-frame work that scales with loaded tiles;
   tiles are static after placement (`freezeStaticTransforms`, call `updateMatrix()` if you move
   something); attach and evict touch only their own tile; no new materials or textures per tile
   without a cache; main-thread slices ≤ 8 ms during gameplay; shadow refresh only through the
   caster signature.

The app is **CPU-bound** today (traffic simulation is the largest single cost), so prefer CPU
and main-thread fixes over GPU-side tweaks. Don't migrate to WebGPU yet (see plan P5).

## Documentation index

All documentation lives in [`docs/`](docs/). This README is the only Markdown file at the root, apart from `CLAUDE.md`, which points here.

**Plans and status**

| Document | About |
| --- | --- |
| [docs/releases/](docs/releases/) | Release checkpoints v0.0.1 – v0.0.12; the newest is the handoff |
| [docs/plans/PERFORMANCE-PLAN.md](docs/plans/PERFORMANCE-PLAN.md) | Streamed-world performance plan: phases, guardrails, measurement log |
| [docs/DETAIL-PLAN.md](docs/DETAIL-PLAN.md) | Detail pass: round-by-round realism plan and log |
| [docs/SPRINT-ASSIGNMENTS.md](docs/SPRINT-ASSIGNMENTS.md) | Bhimdatta sprint assignments |
| [docs/PHASE-1-HANDOFF.md](docs/PHASE-1-HANDOFF.md) | Phase 1 handoff: Bhimdatta preview |
| [docs/PHASE-2-DATA-PROVENANCE.md](docs/PHASE-2-DATA-PROVENANCE.md) | Phase 2 data provenance |
| [docs/PHASE-3-TRAFFIC-HANDOFF.md](docs/PHASE-3-TRAFFIC-HANDOFF.md) | Phase 3 traffic foundation |

**World and gameplay**

| Document | About |
| --- | --- |
| [docs/FIXED-KANCHANPUR-WORLD.md](docs/FIXED-KANCHANPUR-WORLD.md) | Fixed Kanchanpur game world |
| [docs/KANCHANPUR-BOUNDARY.md](docs/KANCHANPUR-BOUNDARY.md) | Game-world boundary |
| [docs/EXPLORATION-HANDOFF.md](docs/EXPLORATION-HANDOFF.md) | Vehicle exploration and road race |
| [docs/DRIVING-AND-GRAPHICS.md](docs/DRIVING-AND-GRAPHICS.md) | Free driving and nearby graphics |
| [docs/WALKING-FIX.md](docs/WALKING-FIX.md) | Walking blank-view fix |
| [docs/HELICOPTER-CONTROLS.md](docs/HELICOPTER-CONTROLS.md) | Helicopter controls and airport start |
| [docs/JET-FLIGHT.md](docs/JET-FLIGHT.md) | Jet flight |
| [docs/AIRPORT-SPAWN.md](docs/AIRPORT-SPAWN.md) | Airport takeoff anchor |
| [docs/PLACES-AND-UI.md](docs/PLACES-AND-UI.md) | Place navigation, labels and SVG UI |

**Areas, imagery and calibration**

| Document | About |
| --- | --- |
| [docs/areas/AREA-PROGRESS.md](docs/areas/AREA-PROGRESS.md) | Section-by-section progress record and the 15-point checklist |
| [docs/areas/GOOGLE-EARTH-CATALOGUE-2026-11-29.md](docs/areas/GOOGLE-EARTH-CATALOGUE-2026-11-29.md) | Google Earth / Maps catalogue of the town |
| [docs/visual-calibration/CALIBRATION.md](docs/visual-calibration/CALIBRATION.md) | Visual calibration measured from satellite imagery |
| [docs/Far-Western-University/README.md](docs/Far-Western-University/README.md) | Far Western University model handover |

Each area has a geographic reference (`docs/areas/<ID>-GEOGRAPHIC-REFERENCE.md`). MAH areas also have a QC report (`docs/areas/<ID>-QC-REPORT.md`).

| ID | Area | ID | Area |
| --- | --- | --- | --- |
| [AREA-006](docs/areas/AREA-006-GEOGRAPHIC-REFERENCE.md) | Campus / Maidan | [MAH-005](docs/areas/MAH-005-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-005-QC-REPORT.md) | District Administration Office and Government Offices |
| [AREA-007](docs/areas/AREA-007-GEOGRAPHIC-REFERENCE.md) | NH01 Highway Corridor (North) | [MAH-006](docs/areas/MAH-006-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-006-QC-REPORT.md) | Mahendranagar Park and Surrounding Urban Blocks |
| [AREA-009](docs/areas/AREA-009-GEOGRAPHIC-REFERENCE.md) | Residential South, Stage 3 AAA test area | [MAH-007](docs/areas/MAH-007-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-007-QC-REPORT.md) | Madann Chowk and Connecting Streets |
| [AREA-010](docs/areas/AREA-010-GEOGRAPHIC-REFERENCE.md) | Fields / Rural South + Fish Ponds | [MAH-008](docs/areas/MAH-008-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-008-QC-REPORT.md) | Eye Hospital and Surrounding Urban Blocks |
| [AREA-011](docs/areas/AREA-011-GEOGRAPHIC-REFERENCE.md) | Airstrip Area (West) | [MAH-009](docs/areas/MAH-009-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-009-QC-REPORT.md) | Mahendra Highway Commercial Frontage |
| [AREA-012](docs/areas/AREA-012-GEOGRAPHIC-REFERENCE.md) | Remaining Outskirts | [MAH-010](docs/areas/MAH-010-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-010-QC-REPORT.md) | Airport Road and Adjoining Built-Up Area |
| [MAH-001](docs/areas/MAH-001-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-001-QC-REPORT.md) | Central Mahendranagar Bazaar | [MAH-011](docs/areas/MAH-011-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-011-QC-REPORT.md) | Hospital Road and Medical Facilities |
| [MAH-002](docs/areas/MAH-002-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-002-QC-REPORT.md) | Planned Market Lanes | [MAH-012](docs/areas/MAH-012-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-012-QC-REPORT.md) | University Road and Educational Institutions |
| [MAH-003](docs/areas/MAH-003-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-003-QC-REPORT.md) | Mahendranagar Bus Station and Transport Area | [MAH-013](docs/areas/MAH-013-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-013-QC-REPORT.md) | Central Residential Blocks |
| [MAH-004](docs/areas/MAH-004-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-004-QC-REPORT.md) | Municipal Town Hall and Institutional Surroundings | [MAH-014](docs/areas/MAH-014-GEOGRAPHIC-REFERENCE.md) · [QC](docs/areas/MAH-014-QC-REPORT.md) | Western Frontage (Option B narrow scope) |

**Assets**

| Document | About |
| --- | --- |
| [docs/humans/ASSET-LICENCE.md](docs/humans/ASSET-LICENCE.md) | Human character assets: source and licence |
| [docs/humans/ULTIMATE-PACK-REPORT.md](docs/humans/ULTIMATE-PACK-REPORT.md) | Human character pack: asset pick report |

## Data sources and credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL. Building footprints supplemented by [Overture Maps Foundation](https://overturemaps.org/) (ODbL).
- Building heights derived in part from [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) (CC BY 4.0). Basemap tiles © [CARTO](https://carto.com/attributions); weather by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0); satellite reference imagery for calibration is used for measurement only and is not shipped with the app.
- Character models by [Quaternius](https://quaternius.com/), CC0 — see `docs/humans/ASSET-LICENCE.md` for the full record.
- Rendering: Three.js and MapLibre GL (open source, BSD-style licences).

## Roadmap

- **Phase 0 — Foundations (done).** Region-profile architecture so one codebase serves multiple regions; verified test and build baseline.
- **Phase 1 — Bhimdatta preview (done).** Bazaar snapshot, region profile selected at startup, game-style world entry.
- **Phase 2 — Data accuracy (done).** Verified height coverage for the bazaar, height grids and a pinned local test fixture, with provenance recorded.
- **Phase 3 — Local visuals and traffic (in progress).** Satellite-calibrated buildings and landscape and the Central Park ground-truth build are in; left-hand-traffic behaviour per region profile is next.
- **Phase 4 — Sudurpashchim coverage (planned).** District and municipality boundaries for the province picker and offline municipality packages, after the boundary data is verified.
- **Phase 5 — Regression and documentation (ongoing).** Pinned-data tests for the Nepal build alongside this documentation.

## Licence

Source code: MIT (see `LICENSE`). Map data and derived height files remain under their source licences listed above.
