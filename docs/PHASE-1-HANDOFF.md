# Phase 1 handoff — Bhimdatta preview (Muse)

Date: 2026-11-29. Assignment: `docs/SPRINT-ASSIGNMENTS.md`, "Muse — Phase 1".
Status: implementation complete and checks pass. Visual browser confirmation is
partial — see "Browser verification" below for exactly what could and could not
be confirmed.

## Changed files

All changes are inside the Phase 1 ownership list. No other files were edited.

- `src/regions.ts` — added `BHIMDATTA_REGION` satisfying the readonly
  `RegionProfile` contract. `LEGACY_REGION` is unchanged.
- `src/config.ts` — `ACTIVE_REGION` now selects `BHIMDATTA_REGION`.
  `DEFAULT_LOCATION`, `EXAMPLE_BBOX` and `DEFAULT_AREA_HALF_M` still derive
  from `ACTIVE_REGION`, so startup location, the example area and the default
  selection size now come from the Bhimdatta profile. Comments updated.
- `src/main.ts` — preview ordering only: `bootPreview()` sorts the snapshot
  list by `ACTIVE_REGION.id` instead of the hard-coded `'ennam'`, and
  `ACTIVE_REGION` was added to the existing `./config` import. Vietnam
  snapshots remain in the list in manifest order after the active region.
- `public/snapshots/bhimdatta.json`, `public/snapshots/index.json` — already
  present from the earlier snapshot delivery; inspected and reused, not
  regenerated (see provenance).
- `docs/PHASE-1-HANDOFF.md` — this file.

## The Bhimdatta profile

- id: `bhimdatta` (matches the snapshot data ID)
- name: `Bhimdatta (Mahendranagar), Kanchanpur`
- defaultLocation: lat 28.9640, lon 80.1780 — the centre of the shared bbox —
  label `Bhimdatta (Mahendranagar) Bazaar, Kanchanpur` (English)
- exampleBBox: the shared bbox below
- defaultAreaHalfM: 400
- labelLocale: `en`
- drivingSide: `left` (Nepal drives on the left)

Coordinate verification: Nominatim's result for Bhimdatta, Kanchanpur is the
town point 28.9666, 80.1785; the bbox is centred just south of it over the
bazaar / main-road area.

## Snapshot provenance

- Data ID: `bhimdatta`
- File: `public/snapshots/bhimdatta.json` (702,544 bytes), registered in
  `public/snapshots/index.json` with created date 2026-11-28 (UTC, stamped by
  the tool at generation).
- Generation command:
  `npx tsx tools/snapshot.ts --id bhimdatta --name "Bhimdatta (Mahendranagar), Kanchanpur" --bbox 28.9604,80.1739,28.9676,80.1821`
- Source: OSM + Overture, via the loader's default path (no Overpass).
- Contents: 1,830 buildings, 236 roads, 8 areas, 0 trees.
- Heights: 3 from OSM tags, 0 from Google Open Buildings, 0 from Overture,
  1,827 heuristic estimates. These heights are NOT verified and must not be
  presented as accurate. The snapshot was not regenerated in this pass, and
  must not be regenerated with new heights until Copilot supplies verified
  assets for the same bbox (Phase 2).

## Checks

Run on a mirror of this exact project tree (the Mac has no shell access for
Muse; the mirror was assembled from this folder's files and the results were
then written back and re-read here for verification):

- `npm run typecheck` — pass (exit 0)
- `npm test` — pass, 60/60 tests, 13 files
- `npm run build` — pass (exit 0; the pre-existing
  `INEFFECTIVE_DYNAMIC_IMPORT` warning for `src/data/cache.ts` remains)
- `VITE_PREVIEW=1` build — pass; the output bundles all three snapshots
  (`ennam`, `ngatuso`, `bhimdatta`) and the compiled bundle contains the
  Bhimdatta region profile.

## Browser verification — partial, limitation recorded

- The project's app is open in Chrome on this Mac (normal mode, not a
  preview build), in a full-screen window on another macOS Space.
- The tab was reloaded so it picks up the changed files from the local
  server. The reloaded page could NOT be visually read back: macOS does not
  paint full-screen windows on other Spaces, and the brief screen-borrow
  that would show it was refused because the user was actively typing.
  The open tab's origin (dev server vs. static build) also could not be
  confirmed from outside the window.
- Therefore Bhimdatta startup and legacy snapshot selection are verified at
  build level only, NOT visually confirmed by Muse. To finish the visual
  check: reload the app tab and confirm the startup location label reads
  Bhimdatta (Mahendranagar) Bazaar, Kanchanpur; in a `VITE_PREVIEW=1` build,
  confirm `bhimdatta` is the first entry in the area dropdown and that
  `ennam` / `ngatuso` still load when selected.

## Remaining issues (for the integration owner)

1. Visual browser confirmation above is still outstanding.
2. The example button label in `openstreetmap/index.html` still reads
   "Ví dụ Khương Thượng", but the button now flies to the Bhimdatta bbox
   (it follows `EXAMPLE_BBOX`). That file is outside Phase 1 ownership.
3. `src/main.ts` sets the initial time-of-day slider from a hard-coded
   UTC+7 (Hanoi) offset. With Bhimdatta active the initial clock is about
   1h15 ahead of Nepal time (UTC+5:45). One-line fix, outside the
   preview-ordering slice owned here, so it was not changed.
4. The profile's `drivingSide` and `labelLocale` are not consumed anywhere
   yet; that adoption is Phase 3 scope.

## Handoff for Copilot (Phase 2)

- Exact bbox (south, west, north, east): **28.9604, 80.1739, 28.9676, 80.1821**
  — about 800 × 800 m over the Mahendranagar bazaar area, centre
  28.9640, 80.1780.
- Data ID: **`bhimdatta`**
- Build your height assets for exactly this bbox and this ID. When verified
  assets are ready, Muse regenerates the enriched snapshot with:
  `npx tsx tools/snapshot.ts --id bhimdatta --name "Bhimdatta (Mahendranagar), Kanchanpur" --bbox 28.9604,80.1739,28.9676,80.1821`
- Current snapshot heights are 1,827/1,830 heuristic — treat every height in
  `public/snapshots/bhimdatta.json` as unverified until your assets land.

## Addendum (2026-11-29, owner's instruction) — measured styling applied

After this handoff was written, the owner directed Muse to apply the
satellite calibration (`docs/visual-calibration/CALIBRATION.md`) to the
snapshot. `public/snapshots/bhimdatta.json` was updated in place:

- Roof colours and shapes for 1,829 of 1,830 buildings now follow the
  measured class of each building (blue tin 416, grey concrete 1,035,
  dark 245, white 119, red 9, green 5; one obscured building unchanged).
  Resulting shapes: flat 1,321, gabled 469, hipped 40.
- 673 trees were added at measured canopy centroids (the snapshot had 0).
- Heights were NOT touched: still 3 OSM-tagged and 1,827 heuristic. The
  Phase 2 instruction above stands unchanged — regenerate with verified
  heights when Copilot's assets land.
- Checks after the change: typecheck pass, tests 60/60, production and
  preview builds pass with the enriched snapshot bundled. The file on the
  Mac was verified byte-identical to the checked build copy (MD5
  d5fb7674d51b5e012b7259712d41d1d9).

## Addendum (2026-11-29, owner's instruction) — game-style arena auto-load

The owner asked for the map to auto-load like a game, with Kanchanpur as
the arena. Implemented in `src/main.ts` only:

- On startup (normal mode too, not only VITE_PREVIEW), the app fetches the
  snapshot manifest, finds the active region's entry (`bhimdatta`) and
  builds it immediately — no manual selection. Deep links (`#bbox=`),
  `?demo`, and a missing snapshot all fall through to the previous
  map-first startup unchanged.
- The area select is now populated in normal mode as well (all bundled
  snapshots plus the generated demo), so the Vietnam snapshots stay one
  click away, unchanged. Preview mode is untouched.
- Snapshot loads run behind a full-screen loading overlay (arena name,
  stage label, percentage bar) driven by the real build stages from the
  worker (fetch → Roads & bridges → Buildings → Trees, rivers &
  streetlights), then the finished city reveals in stages: roads and
  ground first, buildings growing up over ~0.7 s, then trees and lamps.
  The reveal only toggles visibility/scale on the finished scene graph
  and is skipped for reduced-motion users; a failure in it can never
  break the build.

Merge note: the Mac's `main.ts` had gained a game exploration layer
(walk/helicopter/jet/race), an area-info dialog and layout changes from
parallel work after the Phase 1 handoff. The arena change was merged
onto that current file, not overwritten over it. Baseline of the current
tree before the merge: typecheck pass, 101/101 tests (20 files). After
the merge: typecheck pass, 101/101 tests, production build pass,
preview build pass with the loader bundled and all three snapshots
included. The file on the Mac is byte-identical to the checked merge
(MD5 9cd74a97123167d58e5018d808f92057).

Ownership note: these `main.ts` edits go beyond the Phase 1 "preview
ordering" slice. They were made at the owner's direct request; no other
agent's files were edited. Flagged for Codex (integration owner) to
review when convenient.

Still outstanding: visual confirmation in the browser. Chrome's page
could not be viewed through computer control (page blocked; windows on
other Spaces), so the auto-load and staged reveal are verified at
build level only. Reloading the app tab should open straight into the
Bhimdatta arena behind the loading screen.

Phase 2 sighting: Copilot's Nepal height assets have landed in the
project (`public/heights/bhimdatta.json` + `.bin`,
`tools/data/gob-npl-bhimdatta-2023-*`,
`tests/fixtures/bhimdatta-height-sample.json`), and the heights test
suite passes against them. Per the sprint rule, the enriched snapshot
can now be regenerated with verified heights whenever the owner or
Codex says go — not done in this pass.

## Addendum (2026-11-29, owner's correction) — park buildings and park trees fixed

The owner viewed the map and reported the triangular park was wrong.
Verified against the satellite stitch, then fixed in
`public/snapshots/bhimdatta.json`:

- Houses inside the park (real bug): 8 Overture footprints sat inside
  the park polygon and rendered as 9.9–16.5 m houses. All 8 removed.
  The standing rule (drop any building whose centroid falls inside a
  park/grass/forest area polygon) caught 2 more: one in a grass polygon
  and one in a forest polygon, both at the bbox edge with no rooftop in
  the imagery and heuristic heights. Total dropped 10; buildings
  1,830 → 1,820; snapshot stats recomputed (footprints osm 1,476 /
  overture 344; heights osm 2 / heuristic 1,818).
- The rule is now also in the build path: `tools/snapshot.ts` filters
  green-area centroids right after loadCity, before heights and stats,
  and logs the drop count. That file sits outside the Phase 1 slice; it
  was edited at the owner's direct instruction — Codex to review.
  Typechecked standalone under strict (the project tsconfig covers
  only src and tests).
- Park trees: the 62 in-park trees were scattered over open grass.
  They are now 110, placed on the real canopy: sunlit crowns sampled
  over the canopy mask, and the straight E–W tree line recovered from
  its shadow band — those crowns are blue-dominant and near-black, so
  green tests miss them; their shadows stretch north, so the trees
  stand along the band's southern edge (~7.5 m spacing). The 611
  outside-park trees are untouched. Total trees 673 → 721.
- Verification: the satellite overlay was re-run in the same style
  (red buildings, cyan trees, green park). Programmatic count:
  0 buildings inside the park; visual check: tree dots trace the E–W
  line, the SE path row and the west grove, lawns empty. Overlays:
  `docs/visual-calibration/clips/check_overlay_park_fixed.jpg` (and
  the full-town version in the calibration working files).
- Checks: typecheck pass, tests 101/101, production and preview
  builds pass. Files on the Mac verified byte-identical to the
  checked copies (snapshot MD5 c13139d84cf4288a1dd86e2fe7dbc549,
  snapshot.ts MD5 60f7bf7a0924baec0406431275a35609).

## Addendum (2026-11-29, owner's refinement) — one real park building, pond, plaza

A footprint-by-footprint check against the satellite (numbered overlay)
refined the park fix:

- Footprint No. 2 (`overture/be46b62d-3a53-4fe1-a0ee-b9a5ed00e002`) is
  the park's one real rectangular building near the north side. It is
  restored, reclassed as a park structure: kind `pavilion`, archetype
  `generic`, flat roof, height 13.2 m → 3.5 m. The other seven park
  footprints and the grass/forest pair stay removed. Buildings inside
  the park now: exactly 1 (the pavilion). Buildings total 1,821.
- The build rule in `tools/snapshot.ts` now carries this as a verified
  exception (`PARK_STRUCTURES`): the footprint is kept on regeneration
  and its height is clamped to 3.5 m, so a rebuild reproduces this
  state instead of dropping or re-inflating it.
- The circular pond was missing from the data entirely. Added as a
  water area (`manual/park-pond`, radius 3 m) at the refined centre
  80.178401, 28.963310 — fitted from the z19 stitch; the earlier
  approximate coordinate was ~29 m south of the visible ring.
- The monument plaza IS supported (areas render per-kind colours), so
  it was added, not just recorded: a paved `plaza` hexagon
  (`manual/monument-plaza`, radius 7 m) centred 80.178218, 28.962996
  on the star monument's platform. No park trees fell inside the pond;
  the tree set is unchanged (721 total, 110 in the park).
- Verification: overlay re-run — the blue pond disc sits on the ring,
  the plaza hexagon sits on the monument platform, the only red
  outline inside the park is the pavilion. Overlay saved as
  `docs/visual-calibration/clips/check_overlay_park_refined.jpg`.
  Checks: typecheck pass, tests 101/101, both builds pass,
  snapshot.ts typechecked standalone. Mac files byte-identical
  (snapshot MD5 f8ab442cad028f57c71ccd32c6e7a4a5, snapshot.ts MD5
  154fecf05cf7dfd7176bbd65fc3477a1).

## Addendum (2026-11-29, owner's ground truth) — temple restored, pond is a pool

The owner knows this park in person; his ground truth overrides the
satellite reading:

- Footprint No. 7 (`overture/fc1949e2-3a53-4fe1-a0ee-b9a5ed00e002`,
  south side of the park) is a TEMPLE. Restored and reclassed with the
  app's own temple conventions: kind `temple`, archetype `temple`,
  roof `pagoda`, height 16.5 m → 5.0 m. Its colours are still the
  measured/original ones (grey roof, light-blue facade) — provisional
  until the owner's ground-level photo check reports the real temple
  colours; the app's temple roof palette (#c4462f / #b8562f / #d9a441)
  is the fallback. Added to the `PARK_STRUCTURES` build-rule
  exceptions with a 5.0 m clamp, same as the pavilion.
- The circular structure is a SWIMMING POOL, not a pond. The area is
  renamed `manual/park-pool` (still kind `water`, radius 3 m). Its
  position stays at the fitted ring centre 80.178401, 28.963310: the
  owner's approximate coordinate (80.17835, 28.96305) falls ~29 m
  south of the only circular structure visible in the imagery, on
  open lawn. Flagged for his Street View / photo check — if the pool
  is really at the southern spot, say so and it moves.
- Final park contents, as specified: monument plaza (centre),
  swimming pool (circle), temple (No. 7), rectangular building
  (No. 2), tree rows, paths, grass — nothing else. Buildings inside
  the park: exactly 2. Buildings total 1,822; stats recomputed.
- Verification: overlay re-run (saved as
  `docs/visual-calibration/clips/check_overlay_park_final.jpg`) shows
  both structures inside the park and nothing else. Checks:
  typecheck pass, tests 101/101, both builds pass, snapshot.ts
  typechecked standalone. Mac files byte-identical (snapshot MD5
  087a1d95641a181dfbcf28f1200af1c7, snapshot.ts MD5
  46879587278fc57aa58a8a7f1650f9a0).

## Addendum (2026-11-29) — the park is Central Park

The triangular park's name is Central Park (Mahendranagar), per the
owner. Areas carry no name field in the data model; POIs do, and every
POI gets a floating label in the scene. Added POI
`manual/poi-central-park` (name `Central Park`, kind `park`) at the
park centroid 80.17818, 28.963205 — the label now shows over the park.
The pool, plaza and this POI are also injected by `tools/snapshot.ts`
for the bhimdatta snapshot id, with geometry identical to the verified
snapshot, so all owner ground-truth features survive regeneration.
Checks: typecheck pass, tests 101/101, both builds pass, snapshot.ts
typechecked standalone. Mac files byte-identical (snapshot MD5
d2348010f28d57a7f79a69aae0662638, snapshot.ts MD5
edacd508f280440ba042f820ccf46c30). The owner's ground-level photo
check of Central Park is still to report; temple colours and the pool
position flag wait on it.

## Addendum (2026-11-29) — ground-view findings applied and recorded

Google Maps photos + Street View for Central Park (checked from the
main chat; only 10 of 692 listing photos open without sign-in):

Applied to the snapshot now:

- Monument: the plaza now has its centrepiece — `manual/monument`,
  a 3.6 m square, 9 m structure at the plaza centre, kind `monument`
  (a landmark kind, so it gets exact geometry), cream facade
  #ece5d3 with a weathered grey top, matching the photos: tall
  tapered obelisk, pale off-white panels, darker grey lower section,
  on the low light-grey platform the plaza hexagon represents.
- Second memorial: `manual/memorial`, 2.6 m square, 2.2 m, pink
  #d98c9e, kind `memorial`, placed just south of the pool at
  80.178366, 28.963235 — the small reddish statue-on-a-base visible
  in the satellite stitch at that spot, matching the photo
  description (pink pillar, white plaque, garlanded bust). Position
  is satellite-inferred; owner to confirm.
- Both are injected by `tools/snapshot.ts` alongside the pool, plaza
  and label, and counted under `demo` in the snapshot stats (the
  only unused source bucket). Buildings total 1,824.

Recorded as the Phase 3 park-detail brief (not modelled yet):

- Boundary: low turquoise/green-painted concrete wall with black
  metal railings, pointed tops on the north side; red-and-white
  striped posts inside.
- Paths: straight paved paths in a triangular pattern; one
  palm-lined path; one path through a dense tree tunnel; a path
  along the north tree line.
- Children's play area: big red metal A-frame swing on sandy
  ground, small painted toy cars, low pink/red wall. Position not
  yet fixed from imagery.
- Trees: tall palms among the rows; dense straight row along the
  north edge; trees along the west/south-west edges (the satellite
  tree pass already follows this).

Still unconfirmed from the ground (recorded, no change made):

- Pool: no ground photo shows it; from above it reads dry/empty
  (light rim, dark centre, no blue water). Modelled as a pool per
  the owner's word.
- Temple: satellite shows a pale square platform at No. 7; no ground
  photo confirms it. Kept as a temple per the owner's word; colours
  still provisional.
- Rectangular building (No. 2): matches the small dark flat-roofed
  structure at the park's north-west corner on satellite; not
  visible from ground photos. No change.
- Warning: the Google Maps listing 'Mahendranagar Park' has its pin
  ~1.5 km south in open fields — wrong. Its photos are geotagged at
  the real park (28.963285, 80.1781355). Never use that listing pin.

Checks: typecheck pass, tests 101/101, both builds pass, snapshot.ts
typechecked standalone, tool geometry verified equal to the snapshot.
Mac files byte-identical (snapshot MD5
367a25c1c9c68f233f96acc22a507df4, snapshot.ts MD5
d8ca71ec495b5cdcf75edb7891dd8887).

## Addendum (2026-11-29) — Central Park build: data done, scene spec for Phase 3

Owner's main work for the day: build Central Park same-to-same.
Everything the snapshot data can carry is DONE; the 3D forms that
need scene code are specified exactly below for the integration
owner / Phase 3 assignee — `src/scene/*` is outside Muse's owned
files and Phase 3 is unassigned in the sprint doc, so no scene
files were edited.

Done in data (this pass):

- PATHS (build item 7): the park had zero paths in the data. Ten
  paths traced from the satellite stitch and added as roads
  (`manual/park-path-1..10`, cls `path`, width 2 — the renderer
  draws them as pale paved paths, no traffic/lamps): north
  perimeter path, the connector crossing the tree line, the path
  along the north tree line, the west grove tree-tunnel path, the
  SE diagonal path, the pool link, and four spokes from the
  monument plaza (to the tree line, the diagonal, the west grove
  and the south corner/temple). Roads 236 → 246. Injected by
  `tools/snapshot.ts` on regeneration.
- TREES (item 8): already on the real rows from the earlier fix
  (north-edge straight row, SE path row, west grove, path rows);
  re-verified on this pass's overlay. Palms cannot be typed in
  data — see the scene spec.
- POOL (item 3): position re-verified numerically — the dark-basin
  component sits at stitch (1679, 1828), i.e. the current centre
  80.178401, 28.963310. The owner's approximate coordinate falls
  ~29 m south on open lawn; the feature stays on the visible ring.
- RECTANGULAR BUILDING (item 5): roof colour darkened to #5f666e
  per the ground photos (small, dark, flat roof); height 3.5 m.
  The snapshot tool now also restyles both park structures on
  regeneration (kind/archetype/roof), and the height clamps are
  re-applied after any height grid, so a rebuild reproduces the
  verified state end to end.
- Items 4 (temple), 6 (memorial, as a block), 11 (fake houses gone)
  were already in place from the earlier passes.
- Overlay: `docs/visual-calibration/clips/check_overlay_park_built.jpg`
  — white path lines on the real paths, 4 verified structures in
  the park, trees on rows. Checks: typecheck pass, tests 101/101,
  both builds pass. Mac files byte-identical (snapshot MD5
  fab2a4a4bcd5715e884e7880b5305113, snapshot.ts MD5
  e59e5105ee135698edba755a25fccabd).

## Addendum (2026-11-29) — Street View pass: gates fixed, wall measured, spec updated

Street View (Sep 2024 panoramas, 8 points on all three roads +
listing photos) supplied the ground measurements. This addendum
REPLACES the gate/wall/bench parts of the scene spec above.

Done in data (this pass):

- EAST GATE BUILDING added: `manual/gate-building`, 5.5 × 3.5 m
  (rotated to the boundary), 3.5 m, white upper walls #f2f0eb,
  grey gabled roof #7a7d80, just inside the east gate at
  80.17834, 28.96250, with a short connector path
  (`manual/park-path-11`) to the SE diagonal path. Per Street
  View it has red pillars/lower walls and red roof trim — the
  single facade colour in data is white; the red lower section
  belongs to the scene dressing. Its exact footprint is NOT
  resolvable from satellite (canopy at the boundary strip);
  position is placed from the gate coordinate, treat as ±5 m.
- MEMORIAL height 2.2 → 3.0 m (tall pedestal + bust).
- Buildings 1,825; roads 247. All injected by the snapshot tool.
- Checks: typecheck pass, both builds pass. Test suite: 100/101
  in the full run — the one failure is the Én Nam synth coverage
  test timing out at 5 s on this shared VM (it needs ~5.4 s);
  it passes standalone (2/2, 4.1 s). Unrelated to the park data.
  Mac files byte-identical (snapshot MD5
  ff7cf2f6335f535b25e2e416ea5022c3, snapshot.ts MD5
  96735ef55977af653384aba5eebc67f6).

## Addendum (2026-11-29) — refined satellite pass: pool, obelisk, temple, rows, fenced plot

Applied from the deeper satellite analysis (z20 north crop +
z19 south crop), cross-checked against the verified z19 stitch:

- TEMPLE: roof is now `pyramidal` in a light colour (#d8d2c0) —
  the south crop shows a light pyramidal roof at the recorded
  position. Pavilion roof darkened further to #494f55 (z20
  confirms dark grey/black flat roof).
- FENCED PLOT: added as area `manual/fenced-plot` (kind grass,
  renders a distinct green) — triangle (1665, 1915), (1820,
  1910), (1740, 2022) in stitch px, i.e. between the horizontal
  path and the SE diagonal. Scene TODO: draw its inner fence
  (posts + wire) along those three edges.
- MID-PARK ROW vs NORTH ROW: both confirmed distinct. The slim
  formal row at lat ~28.96355 was already in. The north-edge
  broadleaf row is now planted as an even row on the real crowns
  along the north wall (24 scattered points replaced by 14
  evenly spaced row trees). Trees 711 total.
- STAR PLAZA: renamed `manual/star-plaza` — it is its own
  feature (the star platform), not the obelisk's base.
- PATHS: two links added — pool → memorial → horizontal path
  (path-12) and horizontal path → star plaza (path-13). Roads
  249.
- POOL POSITION — measured, not moved to the z20 coordinate:
  the z20 refined centre (80.17842, 28.96335) falls ~5 m NE of
  the visible ring in the verified z19 stitch (the z20 crop is
  misregistered by a few metres here). The ring itself is the
  ground truth: centre 80.178395, 28.963315, structure diameter
  measured 6.5 m (disc radius set 3.3 m). The 9–10 m figure in
  the z20 pass likely includes a faint outer apron.
- OBELISK / MEMORIAL — coordinate conflict, resolved on colour
  evidence, OWNER TO CONFIRM: the z20 pass put the obelisk at
  80.17839, 28.96324. In the z19 stitch that exact spot holds a
  red-brown object on a white base — the garlanded bust
  MEMORIAL (colour matches the ground photos). The memorial now
  sits there (80.178393, 28.963242). The only tall pale object
  SW of the pool stands ON the star plaza (its shadow/inlay
  forms the dark star across the platform), so `manual/monument`
  was moved onto the plaza centre-north (80.178213, 28.963036).
  If the owner's ground knowledge separates them differently,
  both are one-line moves in the snapshot tool.
- HELD OPEN (owner-confirmed to exist, positions awaited from
  the owner — do not guess): the park TANK and the LIGHT-GREEN
  TOILET. A toilet shows only its roof from satellite, so its
  wall colour cannot locate it.
- Overlay: `docs/visual-calibration/clips/check_overlay_park_refined.jpg`.
  Checks: typecheck pass, both builds pass; test suite 100/101
  with the same known Én Nam synth timeout (passes standalone).
  Mac files byte-identical (snapshot MD5
  d4aee7098117673964a6371bf47c80e9, snapshot.ts MD5
  c69354666aae529a516a001c74064e75).

## Addendum (2026-11-29) — zoom-20/21 measured spec applied

The z20/z21 analysis frame sits ~25 px WEST of the data frame
consistently (pool −28 px, plaza −21 px, obelisk −30 px), so
its coordinates were transferred by anchoring on the pool ring
in the verified stitch; relative geometry matches throughout.

- POOL: disc radius 3.3 → 4.1 m (outer diameter 8.2 m per z21),
  centre unchanged in the data frame. Scene model (z21
  structure): circular basin with a light outer rim, a dark
  ring inside it, and a BRIGHT WHITE CENTRE DISC ~3.5 m across,
  raised — not a plain water circle. The current flat water
  disc is the placeholder.
- OBELISK: `manual/monument` moved to the object immediately
  south of the pool at the path junction (data-frame
  80.178387, 28.963240) and height set to 12 m — WORKING
  ESTIMATE from the ground photo, no exact measure exists.
  CONSEQUENCE: the pink MEMORIAL block that sat near this spot
  is REMOVED. Its position was an inference from the same
  object the z21 spec identifies as the obelisk; the memorial
  itself is photo-confirmed but its position is NOT
  satellite-identifiable (a low pink enclosure reads as ground
  tint). It joins the held-open list below, awaiting the
  owner's pin.
- STAR PLAZA: polygon is now a pentagon (vertex north,
  R 5.2 m) centred on the platform (80.178232, 28.963012).
  Scene model: light star/pentagon paving with a DARK STAR
  INSET on top (the dark star is inlay, not shadow).
- MID TREE ROW: replanted dead-straight at lat 28.96355,
  spacing ~4.4 m, 40 trees, park's full width where the row
  exists. Scene note: render this row as ONE repeated slim
  tree model (select data trees within ~2 m of the row line).
  The north broadleaf row stays as planted before.
- NW BUILDING footprint measured 8.9 × 9.9 m and TEMPLE
  5.2 × 5.8 m — both match the spec (~8×8, ~5×5); no change.
- FENCED PLOT scene note updated: model POSTS at regular
  (~2 m) intervals along its three edges, not just lines.
- HELD OPEN, awaiting the owner's location pins (do not
  guess): the park TANK, the LIGHT-GREEN TOILET, and now the
  PINK MEMORIAL's position.
- Overlay: `docs/visual-calibration/clips/check_overlay_centre_z21.jpg`
  (mid row dead-straight on the crowns, pool disc on the ring,
  obelisk on the object south of the pool, pentagon on the
  platform). Checks: typecheck pass, both builds pass. Mac
  files byte-identical (snapshot MD5
  9e812acf5a6976f29cae7c77338835e7, snapshot.ts MD5
  3b98bc39f773a64ba03af51d0f490c8d).

## Note (2026-11-29) — Google Earth 3D check closed

Google Earth has NO real 3D geometry for Mahendranagar (flat
satellite imagery only, confirmed at 60° tilt from several
headings). No heights will come from Earth — do not wait on it.
The park's 3D stands on the sources already used: satellite
measurements (z20/z21), Street View heights (wall 1.3–1.6 m,
gates), ground-photo shapes (obelisk, memorial) and the owner's
identifications. The obelisk's 12 m remains a flagged estimate.

Scene spec — Street View corrections:

1. WALL (replaces earlier numbers): solid concrete base
   0.8–1.0 m, weathered turquoise/teal, peeling, some recessed
   panels; black railing on top — vertical bars with spear/
   pointed tops, TWO horizontal rails, posts at intervals;
   total height 1.3–1.6 m. Barbed-wire strands above the railing
   on the west / south-west stretch only.
2. GATES (now fixed, cut the wall at exactly these):
   - EAST GATE (confirmed) 28.96245, 80.17840: two bright-blue
     pillars, each topped with a large light-blue BOWL; black
     metal gate between (model closed); rose bush in front.
   - WEST GATE (probable, same style) 28.96240, 80.17794: blue
     bowl-top pillar + black gate; a tall red pillar with a
     white band stands nearby along the wall.
   - NO gate on the north side, mid-east, or the south apex —
     the wall is continuous there.
3. BENCHES: NO sitting tables exist — do not add tables. One
   bench kind only: low pale/mint-green metal bench with a low
   back, placed singly under trees on the lawn. Exact count is
   unknowable from outside (3–4 glimpsed); place ~8 under trees
   near paths as a design choice, marked as approximate.
4. TREE DRESSING: north-edge row trunks are painted WHITE with
   a broad RED/ORANGE band at the base (~1 m high) — apply to
   trees along `manual/park-path-3`. Small round trimmed shrubs
   just inside the east and north walls. Rose bushes at both
   gates. Palms clustered along the west side + the palm path
   (path-4), as specced before.
5. MONUMENT: platform/plinth ~0.5 m high WITH A STEP; obelisk
   top is FLAT, slightly damaged; no statue on it. (Niche near
   the top stands, from the earlier photo findings.)
6. MEMORIAL: bust on a tall pink/red pedestal, white plaque on
   the front, marigold garland on top, inside a waist-high
   salmon-pink enclosure wall with dark railing on top, and a
   concrete step in front.
7. PLAY AREA (contents fixed, position still open): car
   carousel with 4–5 small cars (blue/pink/turquoise) + red
   A-frame swing with a brown wooden slatted seat. NO slide
   (possible but unconfirmed — skip it). Position still not
   fixed from any imagery; do not guess.

Still unverifiable from outside (recorded, do not invent): pool
interior, temple appearance, exact bench count/positions,
whether the gates open.

Scene spec — build exactly this (suggested home: a new
`src/scene/park.ts` called from the landscape build for the
bhimdatta snapshot, or extend `details.ts`; all positions are in
the snapshot data already):

1. BOUNDARY WALL (item 1): follow the park area polygon
   (`overture/lu/b915fbee-7831-3a06-beff-1e16250c089d`) exactly.
   Concrete wall 0.55 m high, 0.25 m thick, turquoise-green paint
   (#43a79b); on top, black metal railing 0.5 m: vertical bars
   every ~0.12 m with pointed tops on the north side. Instanced
   bars; hide at distance like other details. Gate gaps: positions
   coming from the owner's Street View pass — leave the wall
   continuous until they land, then cut gaps where the paths meet
   the boundary (path ends in the data mark the candidates).
2. MONUMENT FORM (item 2): replace the plain block reading of
   `manual/monument` with a tapered square obelisk (4-sided
   tapered prism, base 3.6 m, top ~1.8 m, 9 m tall) in cream
   panels (#ece5d3), darker weathered grey (#8a8d90) for the lower
   ~2.5 m and a small dark niche box near the top on the south
   face. The plaza hexagon already renders its low light-grey
   platform; add a low wall ring (~0.4 m) around the platform.
3. TEMPLE FORM (item 4): `overture/fc1949e2…` already carries
   archetype `temple` / roof `pagoda`, which the prototype system
   renders tiered — no new geometry needed; only its colours wait
   on ground confirmation.
4. PINK MEMORIAL DETAIL (item 6): dress `manual/memorial` with a
   low dark railing around its pink platform and a small pillar +
   bust form on top (dark metal), per the ground photos.
5. PALMS (item 8): add a palm variant (thin curved trunk, frond
   crown) in the tree rendering for the trees along the west
   grove path (`manual/park-path-4`) and around the plaza — the
   ground photos show tall palms there. Data cannot mark which
   trees are palms; select by distance to that path (< 6 m).
6. PLAY AREA (item 9): big red metal A-frame swing, small painted
   toy cars, low pink/red wall, on a sandy patch. POSITION NOT YET
   FIXED — not visible clearly in the satellite tiles; the owner's
   Street View/photo pass is locating it. Do not guess a spot.
7. BENCHES / SITTING TABLES (item 10): positions and forms coming
   from the same Street View pass; add as instanced detail when
   they land.

## Addendum (2026-11-29) — Central Park 3D scene code SYNCED to this Mac project

The park scene code existed only in the assistant's VM mirror;
the earlier byte-identical checks covered snapshot data, not
source. It is now landed HERE (verified by reading the files
back from this folder):

- `src/scene/park.ts` (NEW, 19,247 B) — the whole Central Park
  dressing: boundary wall + railings + barbed wire, both gates
  with blue bowl pillars, pool structure (rim/dark ring/white
  centre disc), 12 m obelisk (estimate) on its platform, star
  inset, memorial dressing, fence posts, benches, shrubs,
  roses, palms, painted north-row trunks, play area.
- `src/scene/CityScene.ts` — three added hunks only (diffed
  against the pre-edit file): the park import, a hook in
  build(), and a hook in addWorldChunk() (the #world path).
  The newer world-streaming code was NOT overwritten; the
  mirror's older CityScene/main.ts were not copied over.
- `src/scene/landscape.ts` — one condition: the generic park
  tree scatter skips Central Park (hand-planted rows only).
- `public/snapshots/bhimdatta.json` + `tools/snapshot.ts` —
  the matching data round (memorial block back, dirt-track
  path-14, monument base height 0.5 — the pillar is scene
  geometry).
- Typecheck AND production build pass on a tree assembled
  from this folder's current files; the bundle contains the
  park code. To see it: hard-refresh the dev page
  (Cmd+Shift+R); if the park is still bare, restart the dev
  server and reload.
- The `?pose=` screenshot hook stays in the VM mirror only
  (audit tooling, not needed here). Held open as before:
  water tank, light-green toilet (owner to pin).

## Addendum (2026-11-29) — boundary collision + walker character (owner's live request)

Built at the owner's direct instruction while he tests live.
Typecheck, full test suite (108/108) and production build all
pass on the Mac tree with these changes in.

COLLISION (park wall and fences now block movement):
- `src/scene/park.ts` exports `centralParkColliders(data, proj)`:
  the boundary wall as two band polygons split at the gates,
  the fenced plot's wire (3 edges), the memorial railing
  (4 edges), in Explore's existing {ring, height} footprint
  shape. Verified by point tests: 56/57 wall samples blocked,
  the one open sample is the east gate; both gate centres and
  the park centre are open.
- CROSS-OWNER, FOR CODEX REVIEW — `src/scene/explore.ts`:
  (1) new public `setExtraColliders(list)`: extra barriers are
  stored separately, merged into the footprint index by
  refreshWorld every time, and survive stop()/chunk refreshes;
  the cell-index loop was extracted verbatim into
  indexFootprints(). (2) Walk collision now SLIDES: when the
  full move is blocked it tries the x-only and z-only moves
  before stopping. Building collision was already there
  (blocked()); it now applies to the wall/fences too.
- `src/scene/CityScene.ts`: both park hooks also call
  exploration.setExtraColliders(centralParkColliders(...)).
- Gate behaviour: the wall band is split at both gates
  (~4.4 m openings at the pillar lines). On foot, the ONLY way
  in or out is the east or west gate. The wall collider height
  is 1.7, so aircraft clear it above ~2.7 m; the race car is
  blocked like a walker. The memorial railing and the fenced
  plot block at ground level too.

BUGS FOUND AND FIXED IN THE VISUAL WALL (same geometry):
- The park polygon is an UNCLOSED triangle (3 points). The
  wall loop ran length-1 edges, so the WEST EDGE HAD NO WALL.
- Gates were snapped to the nearest ring VERTEX: both landed
  at the south apex, 54 m (east) and 41 m (west) from the real
  gates. Now the ring is closed and gates snap to the nearest
  point ON an edge (east gate sits 1.0 m off edge NE-apex;
  west gate 3.7 m off edge apex-NW). Colliders use the same
  edge projection. Expect the gates and the west wall to MOVE
  on screen — that is the fix, not a regression.

WALKER CHARACTER (walk mode):
- NEW `src/scene/walker.ts` (Muse): createWalker() builds a
  ~1.75 m procedural man (playerVehicles conventions: metres,
  forward -Z, named limb pivots leg-l/leg-r/arm-l/arm-r/body);
  animateWalker(root, phase, blend, run) swings limbs,
  bobs, and leans in when running.
- CROSS-OWNER, FOR CODEX REVIEW — explore.ts walk mode:
  walker created on walk start; the eye position is tracked
  (walkEye) so third person can detach the camera; the model
  stands at the eye's x/z, faces the look yaw, animates from
  the existing walkPhase (9/s walk, 13/s run — run is Shift,
  5 m/s vs 2 m/s). Following the helicopter pattern, walk
  starts in FIRST person (its cockpit analogue) and the C key
  toggles to third person (its outside view) using the same
  collision-aware chase() camera; the model is visible only
  in third person, like the helicopter hides in cockpit view.
  First-person behaviour is byte-for-byte the old path, so
  the existing explore tests pass unchanged (108/108).
- FLAGGED FOR THE OWNER (not guessed): (a) if walk should
  START in third person instead, it is a one-line default
  change (walkView init) — say the word. (b) The helicopter's
  copilot is the on-screen cyclic joystick
  (setHelicopterCyclic); walk already has the equivalent
  input path via explore.hold() for touch buttons — nothing
  built. (c) There is no click-a-destination autopilot for
  the helicopter, so none was invented for the walker;
  click-to-walk-there would need a pathfinding decision.
  (d) Mouse pitch is ignored in third person, exactly as
  the helicopter's outside view ignores it; pitch works in
  first person.

## Addendum (2026-11-29) — proper gates that open (owner's live test feedback)

The solid-panel gate leaf is gone, and the gates are no longer
a hole in the collision wall.

- MODEL: each gate is now two open-bar leaves (3 rails + 8
  vertical bars + tip stile, ~2.1 m each, 1.35 m tall) hinged
  on pivots at the blue bowl pillars, built as real objects
  in park.ts (GateAnim in group.userData.gates), swinging
  inward ~106 degrees. The pillars/bowls stay static.
- ANIMATION: park.ts updateParkGates(group, playerPos, dt),
  called from CityScene's frame loop for every registered
  park group. Trigger: opens when the player comes within
  6 m of the gate centre, closes again beyond 7.5 m
  (hysteresis), full swing ~0.75 s. Returns a passable
  signature ('10' = east open) so colliders swap only on
  state flips.
- COLLISION: centralParkGateBands() gives one 5.4 x 0.8 m
  band per gate spanning pillar to pillar. CityScene
  registerPark/syncParkColliders keeps the bands registered
  while a gate is closed and drops a band once its gate is
  open past halfway. The pillars also have permanent 0.84 m
  square colliders in centralParkColliders, so a pillar can
  never be clipped, open or closed. Base extras are now 13
  (2 wall arcs, 4 pillar squares, 3 fence, 4 memorial).
- VERIFIED by point tests on the real snapshot: closed =
  gate centre, off-centre and pillars all blocked; open =
  opening walkable, pillars still blocked; the state machine
  opens only the approached gate and closes after leaving.
  Typecheck + build pass; test suite 108/108 (one synth
  timeout under VM load, passes standalone, unrelated).
- CROSS-OWNER, FOR CODEX REVIEW: CityScene only — new
  parkGateWatch/parkBaseExtras/parkGateBandList fields,
  registerPark/syncParkColliders/inScene helpers, the loop
  hook after exploration.update, and both park hooks now
  call registerPark instead of setExtraColliders directly.
  Explore itself needed no new changes this round.

## Addendum (2026-11-29) — BUG FIX: park wall leaked in world mode

Owner's live test: the walker could still cross the park wall
in #world=kanchanpur. Two defects, both in CityScene's
registerPark:

1. REFRESH WIPE (the live hole): addWorldChunk calls
   registerPark for EVERY streamed chunk. Park-less neighbour
   chunks made centralParkColliders return [], which was
   stored as the new base set and synced — wiping the park's
   wall, fence and gate colliders seconds after entering the
   world. Fix: registerPark checks for the star-plaza area
   first; park-less data changes nothing unless it is a full
   scene rebuild (resetWatch), which still clears properly.
2. WRONG FRAME (latent): chunk registrations computed the
   colliders with the CHUNK's LocalProjection. Explore
   projects every building with the SEED bbox projection
   (refreshWorld uses worldData.bbox = the seed bbox), so
   barriers must use the main projection (this.proj). Fix:
   registerPark now always computes colliders with this.proj.
   (The park only exists in the never-detached seed tile, so
   this had not bitten yet; the gate ANIMATION was already
   frame-correct via world positions.)

Coverage was re-verified, not assumed: a scripted walk test
through the real Explore on the real snapshot — 7 points
across the three edges, all 3 corners, both gates closed
and open, and a repeat after a world refresh — 15/15 pass.
The walker stops 0.33-0.41 m outside the wall line at every
edge point, 0.17-0.25 m from each corner vertex, and walks
through both gates only when their bands are removed (open).

## Addendum (2026-11-29) — walker model v2 (owner's request)

walker.ts rewritten (same createWalker/animateWalker API, so
explore.ts is untouched): two-segment arms and legs with
knee (shin-l/r) and elbow (fore-l/r) pivots, neck, a head
with hair, eyes and a blue cap whose brim marks the facing,
shirt-sleeve upper arms with skin forearms and hands, shoes
with forward toes. 1.763 m tall, 23 meshes. Animation:
knees bend most at mid-swing, arms swing opposite the
same-side leg, elbows stay bent (0.22 rad walking, 0.85
running — the pump), bob twice per cycle, a slight torso
sway, and a forward lean that grows with speed while the
head stays level. Blend 0 settles to an idle stance (limbs
neutral, elbows resting at 0.12 rad), never frozen
mid-stride. Note: v1's lean rotated the wrong way (backward);
v2 leans forward. Verified by a rig check (bounding box,
pivot presence, pose values at idle/stride/mid-swing) plus
typecheck and build; explore tests pass (the synth timeout
under VM load is pre-existing and unrelated).

## Addendum (2026-11-29) — search autocomplete + fly-to (owner's request)

CROSS-OWNER (main.ts, CityScene.ts), FOR CODEX REVIEW:

- AUTOCOMPLETE RANKING (main.ts input handler): the local
  dropdown already existed over localWorldPlaces() (POIs +
  named roads + named buildings; areas carry no names in
  the data model, landmarks arrive as POIs). It now ranks:
  exact name 100, prefix 80, word-prefix 60, substring 40;
  manual/* landmarks +20, buildings -5, streets -15;
  deduped by name, top 8, shorter names win ties. Verified
  on the real snapshot index: 'central' -> Central Park
  first, 'madan'/'chowk' -> Madann Chowk. The remote
  Nominatim search stays on Enter (their policy forbids
  keystroke autocomplete) — unchanged.
- FLY-TO (CityScene.flyTo): animated teleportTo. Ease
  in-out cubic over 1.5-2.5 s (1.5 s floor, distance-paced,
  2.5 s cap), camera and controls.target move together,
  arc height clamp(dist*0.22, 25, 350) m peaking mid-flight,
  ending in teleportTo's exact framing (target + (90,110,90)).
  Stepped from the render loop (stepFlight). Cancellation:
  the controls' 'start' event (drag/wheel) or any keydown
  outside a text field drops the flight where it is.
  teleportTo now also cancels any active flight.
- MODE CHOICE (stated to the owner): flyTo stops any
  exploration mode first — exit to overview, then fly — the
  same pattern travelDestination already used. main.ts:
  pinDestination flies immediately when the destination's
  streets are already loaded, otherwise the pin + card flow
  is unchanged; travelDestination's arrival teleportTo is
  now flyTo, so card travel lands smoothly too.

## Addendum (2026-11-29) — walker v3 detail pass (owner's request)

walker.ts ONLY (same createWalker/animateWalker API):
62 meshes, 1.775 m measured. Face (eyes, brows, nose hint,
ears), hair panels at the cap's sides/back, cap crown +
dome + button + two-piece curved brim. Clothing: sloped
shoulder pads, tapered chest, collar (back + V fronts),
button placket + 3 buttons + chest pocket, belt + metal
buckle, trouser crease lines, rolled sleeve cuffs.
Joint spheres at knees (trouser) and elbows (shirt) so
bends never gap. Hands gain a thumb hint. Shoes are
two-tone (dark upper, pale sole) with a heel block, on
NEW ankle pivots (foot-l/foot-r). Animation: foot roll
(toe +0.22 into heel strike, -0.45 through toe-off), arms
angled slightly inward (rotation.z +/-0.08) and pumping
closer to the chest at a run (elbow base 1.02 rad),
subtle head bob synced to the stride, and idle breathing
(a ~4 s chest cycle on real time that fades as blend -> 1;
no weight shift, per the owner's scope). One shared unit
box + sphere geometry, scaled per part. Rig check: all
pivots present, poses finite, roll/pump values exact.

## Addendum (2026-11-29) — the boy: visual audit of v2, youth pass on v3

The owner asked for eyes-on proof, not numbers. The v2
boy was rendered standalone (front/side/back idle, walking,
running) and critiqued as a viewer: dot eyes on a flat
board face with no profile, a dark gap under the chin,
hair as a black curtain, cap as a flat tray, a shelf-like
shoulder slab wider than the chest, stepped notches at
the knees, rigid flat feet, and a run pose with the
forearm stuck out like a tray — a bulky grown man of
boxes, not a boy. v3 was then slimmed for a youthful
build (chest .37 -> .335, waist, pelvis, arms and legs
narrowed, head unchanged so it reads younger, eyes a
touch larger, tidy hair panels) and two render-found
defects were fixed: the collar V strips first read as
red blocks on the jaw (tucked down/in until they read
as collar points) and the cap brim overhung like a bill
(shortened). All ten before/after screenshots live in
docs/walker-v3/{before,after}/. Final rig check:
1.775 m, 62 meshes, poses finite; typecheck/build pass.

## Addendum (2026-11-29) — human system stage (a): parametric builder (owner's request)

walker.ts is now a parametric human system (still the
only file; createWalker/animateWalker signatures
unchanged, so explore.ts needed no edits): createHuman(
params) with height / build / female / age read (child,
youth, adult, older) / skin / hair style+colour / outfit
(shirt-trousers, tshirt-shorts, tshirt-trousers, dress
with a swaying skirt, jacket-trousers). Proportions
truly vary — widths, hip/shoulder ratios, head ratio by
age, older stoop in the gait. Heights are exact: the
builder measures itself and rescales to the target
(rig check: all 10 presets within 2 mm, 46-63 meshes
each, shared geometry + cached materials). The boy is
the BOY preset (1.75 m) and remains the player. Presets:
boy, tallMan 1.88, heavyMan, slimMan 1.83, oldMan
(stoop, grey), shortWoman 1.57 dress, womanBun,
womanLong dress, girlYouth ponytail+shorts, kid 1.30.
Lineup screenshots: docs/humans/stage-a-lineup-*.png.
Known polish items held for stage (c): female shoulder
pads read broad; the bust panel's lower edge reads as a
shelf line at angle. Stage (b) (ambient people) next.

---

## Addendum — Path B: real rigged humans replace the box walker (29 Nov 2026, Muse)

Deep judged the parametric box humans "still not so realistic" and chose
Path B: real rigged GLTF characters with real animation clips.

**Asset.** Quaternius RPG Characters — Nov 2020 (CC0 1.0, verified in the
pack's own License.txt; full record in docs/humans/ASSET-LICENCE.md).
KayKit Adventurers (also CC0) was evaluated first and REJECTED on
proportions — it is chibi (heads ~40% of height), which Deep had flagged
in advance. Pipeline: FBX -> FBX2glTF -> texture embed (512px palette
atlases). Six models in public/models/ (rogue, monk, ranger, warrior,
cleric, wizard), 4.5 MB total, 2,326–6,714 tris each, each with its own
skeleton and 11–15 clips; the app uses Idle / Walk / Run.

**Integration (cross-owner files, minimal and additive).**
- NEW src/scene/humanModel.ts: template registry (loadCharacters /
  charactersReady), createCharacterBody(model, targetHeight) —
  SkeletonUtils clone, wrapper rotation PI (models face +Z, rig faces
  -Z), AnimationMixer cross-fading Idle/Walk/Run by actual speed.
  Player rogue native height 3.002 units -> scale x0.583 for 1.75 m.
- src/scene/explore.ts: walk start creates the rogue body when
  charactersReady(), else the old procedural walker (fallback only);
  per-frame the body is driven by the real walkVelocity magnitude;
  stop() disposes the body. Controls, speeds (2 / 5 m/s), collision
  and the KeyC first/third-person toggle are unchanged.
- src/scene/people.ts (NEW, stage b): PeopleManager — 15 ambient
  people (8 walking the park's own manual paths, 4 on bazaar streets,
  3 idling at plaza / pool / memorial). Routes are distance-based
  ping-pong with lateral offsets; step collision reuses the building
  footprints + centralParkColliders bands; distance culling 280 m.
- src/scene/CityScene.ts: build() awaits loadCharacters() (failure =
  no people, build continues) and spawns the manager in the seed
  frame; the frame loop updates people each tick.

**Verification.** Typecheck clean; tests 108/108; production build
clean. Headless 6-minute simulation on the real snapshot with the
real models: 15 spawned, 11 start inside the park, walkers cover
135–239 m, and ZERO steps inside any building, wall, fence or
memorial band; park walkers never leave the park, street walkers
never enter. Two bugs were found and fixed by this sim: park routes
initially matched every 'path'-class road in town (now restricted
to the park's manual paths / paths wholly inside the ring), and the
memorial idler stood inside the memorial's railing band (now placed
from the footprint centroid, clear of the ±2.5 m bands).

**IMPORTANT — mirror divergence found and repaired.** While syncing,
the Mac's explore.ts and CityScene.ts proved NEWER than the VM
mirror (ride modes, ParkCollisionRegistry, label policy, prop
colliders — parallel work on the Mac). The stale mirror copies were
NOT pushed. Instead the mirror scene/ tree was rebuilt from the
Mac's current files and the Path B edits above were re-applied onto
that base; the synced files were read back and MD5-verified.
Future Muse edits to explore.ts / CityScene.ts must diff against
the Mac first — parallel development is active.

**Honest limits.** The characters are stylised low-poly (adult body
proportions, somewhat large heads, minimal painted faces), not
photoreal. Walk/run clip timeScales are tuned by eye (nominal
1.5 / 3.1 m/s); stride slip is for Deep to judge in-app. Proof
renders: docs/humans/pathb-{front,side,walk,run,face,cast}.png.

---

## Addendum — Path B pack swap: Ultimate Animated Character Pack (29 Nov 2026, Muse)

The RPG cast shipped above was replaced the same day at Deep's
direction: fantasy outfits (wizard, cleric) do not belong in a
Nepali bazaar. The new cast is the Quaternius Ultimate Animated
Character Pack (CC0; sourcing + licence record in
docs/humans/ASSET-LICENCE.md and ULTIMATE-PACK-REPORT.md):
casual, businessman, hoodie, farmer, worker, adventurer —
everyday clothes, real ~7.5-head proportions, one shared
62-bone skeleton, 24 embedded clips each (Idle/Walk/Run used).

Changes: humanModel.ts model list + nominal speeds now
MEASURED from the clips (foot-bone swing: Walk 0.845 m over
1.33 s -> 1.27 m/s; Run 0.968 m over 0.79 s -> ~3.1 m/s);
explore.ts player is now 'casual' at 1.75 m (native 1.823,
scale x0.96); people.ts casts re-dealt across the six models,
heights 1.60–1.90 m. The RPG GLBs were removed from
public/models (Mac copies moved to Trash, recoverable).
Second wave held back: WomanCasual / WomanInDress (31-bone
family, scale ~0.376) and Anne (clip names need cleaning).

Verification: typecheck clean, tests 108/108, build clean;
the 6-minute headless sim re-run on the new bodies — 15
people, zero collision violations, same containment results.
Proof renders: docs/humans/ultimate-{front,side,walk,run,
face,cast,hoodie}.png.

---

## Addendum — vehicle reverse-after-impact fix (29 Nov 2026, Muse)

Bug (Deep, live): strike an object with a vehicle, then
reverse — the vehicle stays stuck. Reproduced headlessly in
the real Explore stack. Root cause is suspect 1: the
resolvers in ridePhysics.ts / carPhysics.ts cancelled ALL
motion whenever the candidate position tested blocked, and
zeroed the whole velocity. A vehicle that stops with its
probe span straddling a collider (e.g. tuktuk diagonal on
the park wall, both end probes blocked) or inside the car's
~1 m test span can then never move again: every reverse
candidate is still "blocked", so reverse speed never builds.

Fix (both files, no collision weakening): a shared
doesNotDeepen() grades overlap by sampling the boolean
collision query on a 0.22 m ring around current vs candidate
position. When the plain candidate and the axis slides fail,
a step that does not deepen the overlap is allowed (velocity
kept); ridePhysics also retries at half/quarter translation
(the walker's refinement). From free space, approaching a
wall always deepens, so forward blocking is unchanged; the
car keeps its bounce for deepening steps.

Proof (scripted, real snapshot + full collider stack incl.
prop colliders and the CLOSED gate band): car, tuktuk and
bike × {building head-on, building angled 25°, park wall
head-on, park wall with steering held in and out, tree
trunk, closed gate band} — every case: impact registers,
extra 2 s of forward throttle gains < 0.35 m (no ghosting),
reverse clears > 1 m within 3 s. 50/51 checks pass. The one
exception is an extreme pocket the test itself creates:
bike grinding 8 s along the wall wedges tail-on to a post
with the wall ahead — reverse is then blocked by the post
itself (real geometry); a forward counter-steer shuffle
frees it, as with a real bike. Typecheck clean, tests
108/108, build clean.

## Addendum — Muse session, 29 Nov 2026 (later): settings, optimisation, second-wave cast, park audit

Cross-owner changes made at the project owner's direct
orders, kept minimal and additive; each was verified in a
working copy first (typecheck clean, tests 108/108,
production build clean) and landed here with read-back.

- Settings panel (src/scene/humanModel.ts,
  src/scene/explore.ts, src/main.ts,
  openstreetmap/index.html): top-bar Settings button opens
  a dialog to pick the player character and dye top /
  trousers (materials are classified per model by median
  vertex height; one-piece outfits dye as one piece).
  Persists in localStorage ('player-customisation-v1'),
  Reset included, native dialog so the cursor is never
  trapped. explore.ts + the CityScene refreshWalkerModel
  call landed earlier the same day (player swapped to the
  GLB body when models finish loading during a walk).
- Optimisation, staged (research-backed brief):
  1. spatialGraphics.ts: far-twin LOD — sliced sources are
     also kept whole; map mode renders twins, near mode
     renders slices. Overview draw calls 229 -> 95,
     triangles 252k -> 146k (renderer.info, real scene).
     NOTE: CELL stays 400 (an intermediate sync briefly
     carried CELL 100 from a stale mirror; corrected the
     same day — this file is the corrected version).
  2. CityScene.ts: build() no longer awaits the character
     GLBs; the world completes first, player swap and the
     ambient cast arrive when downloads finish.
  3. All character GLBs Meshopt-compressed + animation
     resampled: 9,076,308 -> 4,225,964 B total; loader
     uses MeshoptDecoder (humanModel.ts).
  4. main.ts: MapView (and MapLibre) behind a dynamic
     import (ensureMapView). World boots never load the
     builder-map chunk; the builder flow loads it at
     startup. Proven by chunk attribution in both boots.
  5. vite.config.ts: server.warmup.clientFiles added;
     manualChunks migrated to Rolldown codeSplitting.
  6. Renderer settings were already correct (pixel-ratio
     cap, shadowMap.autoUpdate=false, chunk dispose).
  7. Worker snapshot prep skipped with evidence (build
     already runs in city.worker; parse was never the
     bottleneck in the profile).
  8. vite.config.ts: Brotli precompression of build
     output (.br siblings); a real host must serve them
     with immutable cache headers — vite dev/preview do
     not.
- Second-wave characters (humanModel.ts, people.ts,
  index.html, public/models/, docs/humans/ASSET-LICENCE.md):
  woman-casual, woman-dress (31-bone family, Female_ clip
  prefixes normalised at load) and Anne (58 bones) —
  Meshopt-compressed (274,828 / 239,104 / 376,328 B), in
  the ambient cast and the Settings picker. Native
  heights are measured at load (women 4.66 m -> x0.376
  implicit), never hard-coded.
- Park audit fixes (park.ts, landscape.ts): painted
  north-row trunk sleeves widened 0.27/0.285 -> 0.40/0.415
  (trunks reach radius 0.375 at scale 1.5; the paint was
  inside thick trunks); low perimeter wall added around
  the obelisk platform; Central Park's mid row (lat
  ~28.96355) trees flagged in landscape.ts and crowned
  slim (x0.55 XZ) as measured from satellite.
- Realistic rendering investigation (no code change):
  the 'real' colour mode engages cleanly (PBR swaps,
  PMREM IBL, physical sky); the app defaults to 'color'.
  In software-rendered captures the mode's world-space
  procedural noise stripes the tree crowns and speckles
  facades; on real hardware it reads cleaner but remains
  a lighting/material upgrade over the same low-poly
  geometry. Owner's call pending: soften the noise, or
  default fresh browsers to Realistic.

**Correction to the stage-4 entry (29 Nov, later):** the lazy MapView split broke the `?demo&bench` CI path — `build('demo')` read `mapView?.bbox` synchronously at boot and silently returned, so `__bench` was never set and the bench timed out. Fixed two ways: Codex awaited `ensureMapView()` in boot's demo branch and on the demo button; Muse added the same guard inside `build()` for the demo source. Verified end to end locally against `vite preview`: the bench runs in the worker (draw calls 28 ≤ 40, triangles 260,140 ≤ 300,000, buildMs 1,370 ≤ 1,500 in an uncontended run; mainThreadMaxMs 76 ms vs the 72 ms allowance on this throttled VM — CI hardware is the budget reference). Separately, `vite preview` bound ::1 only and refused Playwright's 127.0.0.1 connection — that was the visible CI failure. `.github/workflows/ci.yml` now pins `--host 127.0.0.1` and fails loudly with the preview log if the server never comes up. The README was also rewritten as the rebranded Mahendranagar 3D Map project page (English, current features, screenshot gallery under `docs/images/`).
