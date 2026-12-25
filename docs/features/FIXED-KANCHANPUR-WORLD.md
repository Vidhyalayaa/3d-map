# Fixed Kanchanpur game world

Implemented 2026-11-29. This supersedes the earlier draw-a-rectangle / Build 3D workflow.

## Player flow

Open the app root. It redirects to `/openstreetmap/#world=kanchanpur`, loads the bundled Bhimdatta start automatically, and enters walking mode in daylight. The area editor, Build button, GPS area selection, snapshot chooser and split-map toggle are absent from the player flow. Old bbox links no longer select a different world. A district locator shows the mapped Kanchanpur shape and the player location. Vehicle modes share the same coordinate system and world.

## Fixed boundary

`public/world/kanchanpur.geojson` is the mapped Kanchanpur District polygon from OpenStreetMap relation 4586286 (administrative level 6), rather than a user-drawn rectangle. Bhimdatta is the fixed starting location. Movement respects this polygon. See `KANCHANPUR-BOUNDARY.md` for source/license and accuracy limits. District-edge source features are conservatively filtered; rendering is not a survey-quality polygon mesh clip.

## Incremental loading

- The initial 800 m start is bundled and immediately usable after its graphics load.
- `WorldStreamer` requests a 3×3 neighborhood of 800 m data sections around the player, prioritizing the centre.
- Data load and geometry attachment are serialized. Each new section builds in the worker and is transformed into the stable starting coordinate system; the scene/camera/player are not rebuilt.
- At most 12 streamed sections are retained with eviction hysteresis; the small bundled start remains available separately.
- Section data/graphics are released on eviction, unlike the earlier GPU-only distance manager. Existing IndexedDB source caches remain subject to their normal policy.
- Each resident section also uses spatial graphics culling and GPU-buffer eviction. The full district is never downloaded or generated upfront.
- Collision data and road navigation refresh when sections attach/detach. Movement pauses at an unloaded edge instead of entering empty graphics, and resumes when the section becomes available. Failures preserve loaded streets and show a connection status.
- The hidden legacy 2D map uses an empty offline style, so it does not download a second basemap.

## Validation

- **111 tests pass across 22 files**, including the district polygon, grid alignment, streaming deduplication/eviction/cancellation and movement beyond the old starting bbox with unloaded-edge protection.
- Production build and TypeScript checking pass. The build reports bundle-size and existing dynamic-import warnings.
- Browser root entry automatically reached the game world; editor and Build controls had no visible layout rectangles.
- Browser initially loaded nine sections with zero pending, while only 283 of 5,890 graphics cells were active.
- Flying over 1 km beyond the starting neighborhood retained the same jet state and triggered new sections; residency stayed capped at 12 with zero pending. This verifies incremental navigation, not complete district coverage/accuracy.

## Remaining limits

The world is browser/Three.js based. Building heights, roofs, trees and terrain remain limited by source quality and procedural rendering. Farther sections require network access on first visit. Dynamic traffic and DOM POI labels currently stay in the bundled starting section; new sections provide static geometry, collision and road navigation. Race courses are local to resident roads. Full-district offline packaging, measured terrain, and a complete district-wide driving audit remain future work.

## Main files

`src/world/kanchanpur.ts`, `WorldStreamer.ts`, `src/scene/CityScene.ts`, `src/scene/explore.ts`, `src/main.ts`, `index.html`, `openstreetmap/index.html`.
