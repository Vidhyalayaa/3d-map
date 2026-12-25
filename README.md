# Mahendranagar 3D Map

An explorable low-poly 3D map of Mahendranagar (Bhimdatta), Kanchanpur — Sudurpashchim Province, Nepal — built in the browser from open map data.

## What it is

Mahendranagar 3D Map turns open geodata into a navigable 3D town. The centre of Mahendranagar bazaar is captured as a detailed snapshot; around it, the wider Kanchanpur district streams in as you move, so the town can be explored continuously on foot, by vehicle, or from the air. Buildings, roads, trees and landmarks are generated client-side from OpenStreetMap and Overture Maps data — no API key is required.

A second mode, the area builder, generates a 3D diorama of any map area you select: draw a rectangle on the 2D map and the app builds that neighbourhood in 3D.

Documentation index: [docs/readmes/README.md](docs/readmes/README.md). Far Western University handover: [docs/readmes/Far-Western-University-README.md](docs/readmes/Far-Western-University-README.md).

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
