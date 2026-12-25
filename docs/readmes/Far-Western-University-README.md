# Far Western University — agent handover (3D model detailing)

Written 10 Dec 2026 for the next agent. This is everything seen and
modelled about Far Western University (FWU), Central Campus,
Mahendranagar, Kanchanpur, in the 3d-map project. Read this whole file
before touching the model. Companion notes (older, chronological, some
superseded — this README wins where they conflict):
`../realism-2026-12-10/FWU-REFERENCE.md`, `FWU-DATA-LAYERS.md`,
`REFERENCE-NOTES.md`. Screenshot checklist: `../Far-Western-University/screenshots/SCREENSHOTS.md`.

## 0. Hard rules (user, Deep — do not break)

1. **Photo-date rule:** model the CURRENT state from the LATEST photos
   only (2025–2026). Older photos (2019–2024, construction, old gate
   paint) are history only, never current evidence.
2. **No fake buildings.** A long corridor building was added in commit
   18 from a Dec 2026 photo and the user said it does not exist at FWU
   (it looked like a Nepal Rastra Bank block). It was removed in commit
   19. Satellite confirms no long building near the entry. Do NOT
   re-add it unless the user identifies which real block it is.
   Photo mini-map pins are uploader-assigned place pins, not GPS proof
   of a building's location.
3. **Do not invent** what imagery cannot resolve: exact storeys, exact
   window counts, drum/tank counts, tree species, goalposts, interiors,
   small-print signage, canopy-hidden buildings. Label synthetic detail
   as synthetic.
4. **Google Earth/Maps/photos are reference only.** No Google tiles
   scraped into the product, no copyrighted photos downloaded or
   redistributed. Describe them; link only.
5. Real free data for shape/place (OSM, Overture, WorldCover,
   Sentinel-2, SRTM/OpenTopography), seeded synthetic for
   colour/species/minute detail.
6. Mac tree `/Users/apple/Desktop/01 - Work & Projects/Software Projects/3d-map`
   is the single source of truth; this repo clone is a scratch mirror.
   Diff before overwriting anything on the Mac; verify Mac read-back
   (date/size/hash) after copying; report "in copy" and "on Mac"
   separately. Never force-push. Push to GitHub from the Mac (the VM
   has no GitHub auth).

## 1. Coordinates and layout

- Campus centre (model): **28.9548, 80.1777** (`FWU_CENTER` in
  `src/scene/fwu.ts`). Size ~**600 × 340 m** trapezoid
  (`FWU_SIZE_M`), local metres: x east, z south from centre.
- Campus wall corners (local): (-298,-163) (298,-163) (298,168)
  (-298,168). Buildings sit in the southern/central strip; open ground
  dominates the north.
- Gate (modelled): local x=30, z=-163, in the north-wall gap
  x 22.4–37.6; exported `FWU_GATE` ≈ 28.95627, 80.17801.
  **Known offset:** the Maps place pin/gate reads ≈ **28.9555481,
  80.1777107**, ~80 m south of the modelled gate — campus centre/depth
  are approximate. Flagged in code; do not silently move one without
  re-checking the whole layout against satellite.
- Engineering place pin: **28.9544162, 80.1789703** (plus code
  X53H+QH9).
- Elevation: effectively flat Terai. Open-Meteo/Copernicus sampled
  centre 215 m, N 217, S 213, E 215, W 214 (~4 m over 600 m). Google
  Earth readout said 231–238 m — different datum, do not mix. Model
  stays flat; no fake hills.
- Earth has **no extruded 3D mesh** here ("3D Earth view is not
  available"); tilted views are flat draped satellite. Street View
  exists only on perimeter roads (Sep 2024), none inside campus, at
  the gate drive, or at the Engineering front.

## 2. Evidence and dates

- Satellite geometry: Google Earth/Maps imagery **17 Jan 2025**, dry
  season. Views captured: wide/close top-down, tilted S/N/W/E, close
  main block, close gate, Engineering at headings
  0/45/90/135/180/225/270/315°, Library/gate sides, front tilt 85°.
- Latest photos USED for current state:
  - Dec 2026: Library/Management path, field/trees, red-roof building
    by a large broadleaf tree.
  - Gate photo captured **Nov 2026**, uploaded Dec 2026 (updated gate,
    inside face clear at max zoom).
  - May 2026: gate inside face.
  - Mar–Apr 2026: Engineering front (finished), Library front video.
  - 2025: Engineering side/back.
  - Street View Sep 2024: perimeter road/wall/vegetation character
    only, not building colour.
- Older photos EXCLUDED as current evidence: Aug 2019 navy/gold gate,
  Mar 2019 field/Library, Feb 2024 superseded views, 2022–2024
  Engineering construction (rebar, scaffold, rubble, unfinished grey /
  red-brick phases).
- Edited-photo caution: several 2026 photos are oversaturated.
  Engineering turquoise and Library blue are modelled **muted**, not
  photo-bright. Pick one season consistently — Jan satellite ground is
  patchy tan/brown dry grass; Dec 2026 photos are greener. Do not mix
  brown fields with saturated green lawns.
- Free data sampled 10 Dec 2026:
  - ESA WorldCover 10 m 2021 v200 tile `N27E078`, 2,812 px over
    campus: tree 58.4%, grassland 15.3%, cropland 18.7%, built-up
    7.3%, bare 0.2% (bazaar NE box built 50.2%).
  - Sentinel-2 `S2A_44RMT_20261208_1_L2A`, 8 Dec 2026, cloud 0.0%,
    NDVI mean 0.49, >0.3 on 93.9% of campus pixels.
  - Applied: greener olive fields, tree clusters 46→84, 90 ground
    patches in those proportions (`FWU_LANDCOVER` in fwu.ts).

## 3. Main gate / entrance (north boundary, slightly east of centre)

Approach road curves in from NW/NE along the boundary; gate arch spans
a straight pale concrete drive (~6–8 m wide) heading south. West of
the drive: triangular formal entrance garden (apex local (30,-92),
base (6,-50)–(54,-50)) with hedged plots, palm/small-tree rows, pale
paths. East of the drive: large open centre field with looping dirt
tyre tracks. Small guard/shed structures beside the gate; boundary
wall runs east–west; **no building beside the gate** except guard
house. First real buildings are ~120–180 m south. Outside north:
green fields, scattered houses — no bank building (search found no
Nepal Rastra Bank branch here; Rastriya Banijya/Nepal Bank are in the
bazaar NE).

**Updated gate — SAME inside and outside** (user correction,
authoritative; supersedes all older notes): light sky-blue brick
(`#a9cfe8`) arch and pillars, navy English lettering.

- Outside face, verbatim:
  `FAR WESTERN UNIVERSITY / CENTRAL CAMPUS / MAHENDRANAGAR, KANCHANPUR / WELCOME`
- Inside face, verbatim:
  `FAR WESTERN UNIVERSITY / CENTRAL CAMPUS / MAHENDRANAGAR, KANCHANPUR / THANKS FOR VISIT`
- Pillars: `WELCOME` + `स्वागतम्`, navy on sky-blue; red/pink flower
  rosette + gold eight-pointed star in dark circles on both pillars,
  both faces; painted kalash (green/orange) at pillar bases; Nepal
  flags on arch apex and pillars; plaque on left pillar; silver
  scroll gates open inward.
- Guard house: white walls, brick upper wall with mortar courses,
  dark-blue sloping roof, porch, pots, hedge.
- Model audit (commit 19): beam 17.5 m wide, ~9.4 m tall; approach
  apron straightened on the gate axis (x=30, z -192..-162) with edge
  lines; north boundary tree clear half-width widened 14 m → 22 m so
  the gate/sign are unoccluded.
- OLDER gate (history only, do not model as current): navy arch, gold
  raised Devanagari — सुदूरपश्चिमाञ्चल विश्वविद्यालय / केन्द्रीय
  क्याम्पस / महेन्द्रनगर, कञ्चनपुर / (सु.वि.वि. २०७४ द्वारा निर्मित)
  भीम द्वार, WELCOME/स्वागतम् pillars.

## 4. School of Engineering (south-east, walled complex)

Isolated in open ground; **no building touches it on any side**.
Distances (satellite scale-bar estimates, not surveyed):
- West: open dry field/track ~150–190 m to Library/Management east
  end; bare tan yard inside the west compound wall; leafless trees SW.
- North: open field, crossing dirt tracks; small grey sheds ~80–110 m
  N/NE; orange hipped-roof building ~110–140 m NE; staff quarter
  ~170–200 m NE.
- East: cricket nets label/grass immediately east of wall (no net
  structure resolvable — do not invent nets); blue-roof shed ~60–80 m;
  east boundary dirt road ~70–90 m; Siddhanath Science Campus across
  the road ~180–220 m.
- South: open field, row of leafless trees ~50–90 m; south main road
  + canal/ditch + tree line ~100–130 m; houses/fields ~160 m+.
- Model consequence (commit 20): generic OSM buildings excluded from
  campus + 25 m buffer and a wide Engineering open-space zone
  (compound rect expanded 75 m E/W/S, 60 m N, any-vertex test). User
  preview feedback was "unnecessary buildings too close" — keep the
  isolation.

Complex: south donut block (~60×50 m) around a courtyard with a tree;
north U/E block (~50×35 m); connecting link with long **dark-blue
roof** (local x=35, z=106, 42×7 m); mottled beige/light-grey stepped
flat roofs, thin parapets, dark shadowed courtyards; blue SE annex;
bright blue boundary wall (wall corners local (-26,61) (116,61)
(116,175) (-26,175)).

Front (faces west/south-west to open field and dirt/brick road):
- Muted turquoise/light-blue walls, 3 storeys + parapet/stair block.
- Vertical fins / shadow grooves; central dark-blue glass grid
  ~5 cols × 4 rows spanning two floors, sky-reflection variation;
  second dark-glass panel on the left (west) wing.
- Small white-framed curtained windows in 3 rows; AC units with fan
  grilles; weather staining/streaks below window bands; wires
  crossing the facade (4 sagging wires modelled).
- **Entrance:** recessed near centre of front facade. Five pink/grey
  veined-marble steps with nosings, side ramp (wheelchair-accessible),
  glass/aluminium double doors open inward, two turquoise square
  pillars with capitals/bases, eight recessed niches in the fin wall,
  canopy over steps, grey interlocking-brick forecourt (40 staggered
  pavers modelled), stainless railing with ball finials, approach
  edge lines. Axis compound-gate → forecourt → steps → doors kept
  clear. Sign band: `SCHOOL OF ENGINEERING` (purple band in photos;
  no readable facade sign in latest front photo — keep text minimal).
- Compound gate: opening at SW/left end of blue wall near the
  single-storey turquoise annex; motorcycles park there; modelled
  gate leaves open inward.
- Inside wall: green lawn, single sapling (thin trunk, ~1.5 m),
  untrimmed mixed shrubs 1–2 m against facade, shrub row along wall.
- Back/side: plain pale wall, fins, sparse small windows.
- No interior classroom/courtyard/roof-access photo found. Do not
  invent interiors.

### Drums / rooftop tanks — evidence, not a count

Maximum satellite crop: south donut roof ring ~24–30 small dark
square dots along parapet edges; north U/E block ~6–10 small
boxes/dots plus stair-head/roof boxes; total ~30–40 small
protrusions, but **zero clearly identifiable large black cylindrical
drums/water tanks** at this resolution. Dots are equally consistent
with parapet piers, vents, or small boxes. Model now: 1 black tank
per flat-roof block, 2 on the largest roofs (~18 total campus-wide),
plus generic rooftop boxes/stair-heads. **Never claim an exact real
drum count** unless the user confirms on the ground.

## 5. Library and Management (south, centre-west)

- Management block: ~70×25 m (model local x=-100, z=122, 56×25),
  white speckled flat roof with ~15 dark dots and courtyard cuts,
  blue ends, cyan/turquoise principal facade with white trim, 3–4
  storeys (photo), blue boundary wall, lawn. Compound corners local
  (-140,82) (-38,82) (-38,148) (-140,148).
- Central Library is the **small blue-roofed building NE of
  Management** (local x=-60, z=96, 22×12 m, roof `#2563a8`) — not
  merged into Management, not west of it.
- Library front (latest Dec 2026/Apr 2026): pale blue upper, mid-blue
  ground/porch, dark-blue trim, 3 storeys + raised central roof
  block. Signs verbatim: `केन्द्रीय पुस्तकालय`, `LIBRARY`; banner
  `Central Department of Education` (smaller lines unreadable — do
  not invent). Top window band ~6 panes + 2 AC; middle curtained
  band 10+ panes; blue porch pillars, flat canopy, dark brown double
  door, cream inner walls, terracotta pots, steps, interlocking
  brick forecourt, chain-link fence, hedges, brown louvred
  windows/vents, roof water tank, one true-scale parked motorcycle
  in the courtyard (scale reference in photos).
- Management grounds: formal hedges, conical evergreens ~1.5–2.5 m,
  cylindrical clipped shrubs, yellow/red flowering bushes, low
  concrete kerbs, flag, herringbone/interlocking brick paths,
  patchy yellow-green lawn (bare earth, weeds, stones), sparse young
  trees.

## 6. Other blocks and fields

- Sudhurpaschim U-block (SW): ~80 m south wing, dark grey/black flat
  roof, courtyard to the north, hedge row.
- East pair in dense trees: orange hipped roof ~35×12 m + blue gable
  ~40×12 m (N–S), roofs faded, not saturated.
- SW: orange hipped ~30×12 m + blue shed. Scattered blue sheds
  (panel seams + ridge cap visible on east shed), east grey sheds,
  ditch.
- Red-roof (hipped) building beside a large broadleaf tree at the
  field edge: photo-verified Dec 2026, kept; **placement
  approximate, not surveyed**.
- West Siddhanath field ~200×130 m: bare/dry, curved dirt track,
  football markings (halfway line, centre circle, penalty boxes),
  broken wall segments, white shed NW, orange-roof shed SE.
  **No goalposts** — not resolved in imagery.
- Centre/east grass field ~250×120 m: diagonal dirt tracks, looping
  tyre curves, patchy grass, weed tufts, stones, slender edge trees.
- Grounds generally: patchy tan/brown dry grass + bare earth in Jan
  imagery, greener in Dec photos; bare-earth courtyards; formal
  garden at entry; dense broadleaf on N/E boundaries; poplar-like /
  tall slender sparse rows in south field; many trees leafless in
  Jan, lush in Sep/Dec.

## 7. Trees, plants, small detail

Generic forms only — species are NOT identifiable from photos; never
label mango/neem/sal as fact. Modelled: large rounded broadleaf at
gate/boundaries, palm(s) at gate and garden rows, conical/cylindrical
/round clipped shrubs 0.5–2.5 m, yellow/red flowering bushes,
terracotta pots at Library porch and entrances, saplings in lawns,
untrimmed facade shrubs, slender/leafless/broadleaf field trees,
wall-base tufts, herringbone paver path with red flower rows,
utility poles + sagging wires south/east, H-frame transformer poles,
south ditch with water segments/culverts, east/west wall pillars.
Mahendranagar-wide: instanced tree species/forms, dusty greens,
palms distinct (~8% of non-slim trees in Mac integration, synthetic).

## 8. Colours, materials, roads

- Palette: Terai cream/white/pale yellow/faded pink/light blue walls;
  flat weathered RCC roofs majority; CGI blue/red/grey/green pitched
  minority; dusty warm-grey roads, gravel lanes, earth shoulders,
  faded/no markings, no kerbs/pavements on campus roads; pale dirt
  tracks. Old toy look came from Hanoi archetypes (candy pastel,
  tube houses, lollipop trees, neon greens) — do not regress.
- Muted, sun-faded everything: Engineering muted turquoise (not neon
  cyan), Library pale/mid blue, gate sky-blue, roofs beige-grey (not
  white), orange/blue east roofs faded.
- Procedural seeded canvas textures (commit 20): plaster/concrete
  (rain streaks, cracks), brick (courses/joints), grass/foliage
  (blade strokes), dirt (stones/cracks), roof (seams, rust streaks).
  Contact-shadow skirts under buildings, shadow discs under canopy
  trees, plinth bands, window sills, per-tree canopy tint/scale.
- **Worker texture gotcha:** buildCity runs in a worker; serialisation
  carries only colour + numeric userData. Textures/signs are encoded
  as numeric kind/sign id in `material.userData` and rebuilt on the
  main thread by `applyFwuTextures()` (wired in CityScene incl. chunk
  path). `mergeStatic` must preserve UVs (world-scaled ~6 m/tile) and
  normalise geometries non-indexed, or whole colour buckets silently
  drop. Optimisation: FWU meshes/draw calls 2,186 → 91 (62 far view,
  detail hides beyond 700 m), triangles 55,554 unchanged; merged mesh
  count kept under 260 by fixing merge buckets, not raising the bound.

## 9. Model files, commits, Mac integration

Branch `feature/mahendranagar-realism-trees-homes` in
`~/workspace/3d-map-realism` (remote `ian-exnodes/3d-map`), 20 commits
ahead of `origin/master` (`e958d97`) at time of writing. Key commits:
`05e7c70` FWU hero monument; `9b2cab1` Engineering photo detail + data
layers; `7c3e72a` WorldCover/Sentinel-2 density; `b43691a` merge/LOD
optimisation; `78af0c4` 8-angle layout; `08bcc51` exact sign text;
`da9026f` sky-blue gate both faces; `214355f` marble entrance;
`0c7e528` corridor (later removed); `ea371bf` remove fake corridor +
gate approach; `d019781` procedural textures, Engineering open-space
exclusion, entrances, FWU+realistic default. Earlier commits 1–4 are
town-wide trees/homes/walls/palms/roads. Tests: 72/72 (14 files) at
commit 19; FWU tests 12/12 at commit 20; typecheck clean on branch.

Changed files vs origin/master: added `src/scene/fwu.ts` (~1,526
lines), `tests/fwu.test.ts`, `docs/realism-2026-12-10/*`, this folder;
modified `src/data/buildings.ts`, `src/scene/CityScene.ts`,
`buildCity.ts`, `buildings.ts`, `details.ts`, `landscape.ts`,
`roads.ts`, `tests/heights.test.ts`.

**Mac integration (critical):** Mac source is a different, larger
version (Mac `main` 4 Dec `5e88441`; e.g. CityScene 63,730 bytes vs
branch 30,289). Never overwrite Mac files with branch versions.
Integrated copies live in `~/workspace/mac-integrated/src/scene/`
(Mac files + ported FWU/realism only; see its `INTEGRATION.md`).
Copied to Mac and read-back verified 10 Dec evening: `fwu.ts`
(74,174 bytes, then 87,823 after commit 20), `buildCity.ts`,
`CityScene.ts`, `buildings.ts`, `landscape.ts`, `details.ts`,
`roads.ts`. Mac defaults edited in place: `src/regions.ts` default
location FWU 28.9548, 80.1777, example bbox around campus,
`defaultAreaHalfM` 450; `src/main.ts` initial colour mode fallback
`'real'` (note: a remembered `localStorage` colour mode overrides —
open `http://localhost:5173/?style=real` once if it still shows
Colour). Run: `npm run dev` in the Mac project folder, open
`http://localhost:5173`. Stale bundles
`3d-map-realism-16/17/18-commits.bundle` in the Mac repo folder are
**out of date — do not use**. GitHub push must happen from the Mac
with the user's login; no force push, no main merge without the user.

## 10. Known gaps / honest limits

- Gate modelled ~80 m north of Maps pin; campus centre/depth
  approximate. Visual proof still needs Mac preview screenshots
  compared against latest photos (see screenshots/SCREENSHOTS.md).
- Exact storeys/windows/sign small print/species/canopy-hidden
  buildings unknown. Drum count unreadable (section 4). Red-roof and
  guard-house placement approximate. Corridor-photo building identity
  unresolved (U-block south wing? Management? Siddhanath west?) —
  excluded until user identifies it.
- No interior/courtyard/roof photos for Engineering or Library.
  Cricket-net structure, goalposts not resolvable.
- Season consistency (Jan dry vs Dec green) not fully settled.
- OpenTopography activation pending (expires ~16 Dec 2026) for real
  elevation; Landsat heat is town-scale only (~6×3 px over campus),
  never per-roof. WorldCover/Sentinel-2 sampled; historical Earth
  imagery not captured.
- CI: PR #13 benchmark step failed twice (typecheck/tests/build pass),
  deploy skipped; `vite preview` binds ::1 unless `--host 127.0.0.1`.

## 11. Next-agent checklist

1. Re-sync/diff Mac source before any Mac write; work in the mirror,
   copy integrated files to Mac, verify read-back, report both lines.
2. Screenshot Mac preview at FWU (gate outside/inside, Engineering
   front/entrance, Library, Management, fields, aerial) and compare
   against latest 2025–2026 photos per `screenshots/SCREENSHOTS.md`;
   fix proportions/placement, especially gate position vs pin.
3. Keep Engineering isolation and entrance axes clear; keep gate
   sky-blue both faces with exact text; no corridor building.
4. Any new detail: check photo date first, zoom every angle, note
   gaps instead of guessing; update this README with date + evidence.
5. Typecheck + tests + build before claiming done; commit per
   achievement; push branch from Mac only, verified, no force.
6. Next monument only after user accepts FWU (options: Mahakali
   bridge, Bedkot Lake, Central Park/bazaar — no choice recorded).

## Update 10 Dec 2026 21:42 — white render, gate, original buildings
- White/black bug root cause: FWU material color was white, tint only in canvas map; realistic mode swap dropped map. Fix commit a7eca55: tint in material.color, neutral map, applyFwuTextures re-run after realism swap. Tests 73/73.
- Gate shifted with FWU group (-29,+80): gate on entrance pin 28.9555481, 80.1777107, joined to main road, apron z-208..-162, drive continuous south.
- Original buildings inside FWU restored: campus-wide exclusion removed; only centroid-inside-hero-rect duplicates dropped.
- Screenshots captured in browser: gate latest Nov2026, Engineering Mar2026, Library Dec2026, satellite campus, Engineering surroundings, gate entrance satellite. Google photos not saved as files.

## Update 10 Dec 2026 21:43 — scale audit (NRB-like block too large)
- Culprit: Management/Library block modelled 56x25 m, 12 m tall + 12.5 m blue end towers = 4 floors, bank-like mass. Photos show 3 storeys.
- Management now 50x21x9.6 m, blue ends 9.9 m, facade 3 window rows, flag/roof detail lowered.
- Sudhurpaschim U-block south 80x18x10 -> 72x16x8.8 m, wings 12x36x8.8.
- Engineering 12/11 m -> 10.2 m (3 floors + parapet), link 9.6 m, glass/fins/sign/parapet lowered.
- East orange/blue pair, red-roof, guard house already 2-storey scale, unchanged.
- Restored original buildings inside campus kept; heuristic height capped 11 m in buildCity (footprint unchanged).
- Export FWU_SCALE_AUDIT in fwu.ts. Recopy fwu.ts + buildCity.ts to Mac.

## Update 10 Dec 2026 21:46 — movable gate, exact road, gate front clear
- Gate leaves movable: one merged silver mesh per leaf, named `fwu-gate-leaf`, excluded from mergeStatic. `FwuGateController` (fwu.ts) pivots leaves on pillar hinges: vehicle/truck proximity (16 m corridor) swings open, contact (<3 m) hit impulse with spring overshoot/bounce, settles to modelled open-inward rest. CityScene feeds traffic instance positions (+ player on Mac explore) every frame; API `cityScene.hitFwuGate(strength, fromNorth)`, controller `.open()/.close()/.hit()/.update(dt, vehicles)`.
- Exact road: E-W boundary road through gate junction, north drain ditch, curved approach flares NE/NW into pale concrete apron, straight drive south (garden west, field east), dark gravel centre + pale shoulders + drains + faded apron edge lines, no centre line.
- Gate front clear (authoritative): `FWU_GATE_CLEAR_RECTS` outside approach x0..60 z-240..-163 and inside drive x16..44 z-163..-88 — buildCity drops any generic building touching them. No building in front/outside gate; fields/ditch north.
- Bank-like block INSIDE perimeter only: Management/Library local z~122 inside campus, 50x21x9.6 m. Actual Rastriya Banijya Bank is 1.23 km north in bazaar (~25-30x18-22 m), not FWU — do not model at gate.
- East road Street View: asphalt 5.6 m, faded yellow edges, black-white kerb block sections, open drains, pale blue wall east, poles/wires, no centre line/pavement.
- Engineering perimeter small gate: blue-wall compound opening axis x=30 (local z=175), blue pillars/caps/finials, SCHOOL OF ENGINEERING sign beam both faces, silver leaves open inward, movable (`fwu-eng-gate-leaf`, second FwuGateController, hinge offset 4.1 m, `cityScene.hitFwuEngGate()`), concrete path south road -> gate -> forecourt -> marble-step entrance.

## Update 10 Dec 2026 21:51 — search bar famous places, go to gate
- Search bar polished (rounded, focus ring, icon-chip rows) via `src/ui/famousPlaces.ts` (styles injected, so Mac needs no style.css/index.html copy).
- Famous places list on search focus/empty + matched while typing, above normal results: Far Western University (main gate 28.9555481, 80.1777107), School of Engineering (small perimeter gate 28.9525093, 80.1777103, derived model local 30,175 + offset), Central Library (compound gate 28.9533447, 80.1767863), Central Park (28.96355, 80.17825), Mahendranagar Bazaar (28.964, 80.178).
- Click flies/pins to the GATE of that place, not centre. Mac world search: pinDestination gate (flies if loaded, else Travel here). Map search: goTo gate + area.
- Recopy to Mac: `src/main.ts`, `src/ui/famousPlaces.ts` (new), this README. Mac main preserves world/explore features + realistic default.
- Movement smoothing (10 Dec 2026, user: too much/jerky): `src/scene/motion.ts` stable dt (cap 1/30, EMA-smoothed) feeds camera/vehicles/gates/exploration; camera rotate/pan/zoom speeds 0.55/0.8/0.7, damping 0.07; flights smootherstep; traffic accel cap 2.0 m/s², brake 3.2, heading turn cap 1.1 rad/s. Recopy Mac: `src/scene/motion.ts` (new), `src/scene/CityScene.ts`, plus search files above. Mac Explore vehicle internals not in integrated set — it receives the stable capped dt.

## Update 10 Dec 2026 21:53 — main gate detailing pass
- User: gate movable confirmed, detailing not good enough. Both faces stay light sky-blue brick, exact text outside WELCOME / inside THANKS FOR VISIT; older navy/gold gate reference-only. Export `FWU_GATE_DETAIL` in fwu.ts.
- Brick texture joints: gate pillars/beam/faces now use brick kind; procedural brick mortar darkened (pale mortar on near-white map was invisible), per-brick tonal variation, chips/spalls, mortar top-light.
- Pillar caps: stepped plinths, stepped caps + moulding, corner pilasters both faces, string course below medallion, beam coping slab + underside band.
- Emblem: arch apex emblem both faces — dark disc, gold ring, 8 gold star spikes, red core, on pedestal.
- Flower/star rosettes: gold 8-point spikes, white dot ring, red centre added to existing dark disc + red/pink petal rings, both pillars both faces.
- Kalash: red pot ridge bands, 5-leaf mango crown, coconut, kept green/orange paint + gold finial.
- Flags: cloth wave bent toward fly end (all 3 Nepal flags), gold pole finials, cast shadows.
- Scroll leaves (still movable, one merged mesh/leaf): spear finials on all 22 bars, hinge barrels + straps (6), diagonal brace, centre medallion ring + hub, latch plate, kick rail, second smaller scroll-curl row (16 curls total).
- Sign lettering depth: stacked extrusion shadow + top highlight in canvas, brick courses behind lettering, navy backing board + frame trim so panels stand proud of brick (all signPlanes).
- Guard house: plinth, eaves fascia, ridge cap, framed door to drive + handle + step, 4 framed/mullioned windows with sills, downpipe, guard sign board.
- Shadows/weathering: contact-shadow skirts under pillars/beam, rain streaks + base grime on both faces.
- Optimisation: mergeStatic buckets by material spec (not instance), cast flag OR-merged, detail buckets folded into main bucket when same spec already draws. Meshes 273 -> 220 (<260 bound, not raised), triangles/detail kept.
- Recopy to Mac: `src/scene/fwu.ts`, `docs/readmes/Far-Western-University-README.md`. No Mac visual proof yet — screenshot gate both faces vs Nov/Dec 2026 photos.

## Update 10 Dec 2026 22:57 — human walking smoothness
- Verified on Mac by size match: search-to-gate (famousPlaces.ts 5,649 B,
  main.ts 80,308 B), motion.ts (2,376 B), CityScene.ts (65,827 B) and gate
  detail fwu.ts (110,036 B) all present on Mac. Tests 82/82 before this pass.
- Human walk was still instant-velocity (2.0/5.0 m/s start/stop, arrow turn
  1.3 rad/s snap, head bob 0.025 m popping on/off). Now `WALK` in motion.ts:
  1.6 m/s walk, 4.2 m/s run, velocity exponentially smoothed (accel rate 6,
  stop rate 8, full settle), arrow turn damped to 1.05 rad/s, pitch 0.65,
  bob 0.016 m faded by walkerBlend, stride phase from actual ground speed.
- Mac `src/scene/explore.ts` ported (new in mac-integrated set); syntax
  checked with esbuild, full typecheck only possible on Mac (Mac-only
  modules). Tests 85/85, build ok in realism clone.
- Recopy to Mac: `src/scene/motion.ts`, `src/scene/explore.ts`, this README.

## Update 10 Dec 2026 23:20 — visual-proof audit + texture/canopy fixes
- New dev-only harness `fwu-preview.html` + `src/fwuPreview.ts` renders the
  FWU monument alone in daylight: `npm run dev`, then
  `/fwu-preview.html?view=gate-out|gate-in|engineering|library|aerial`.
  Own model screenshots saved in `screenshots/model-*.png` (5 views).
- Audit findings fixed: hard-edged oval texture blotches (now radial
  gradients), dirt polka dots (alpha cut), plaster streaks softened,
  rectangular ground-patch quilt (now elliptical discs), identical dark
  lollipop crowns (seeded irregular geometry + second offset lobe;
  instance tint was multiplying a dark base colour, crowns near-black —
  base now near-white), random tree blocking Engineering sign (entrance
  axis x14-46 z140-182 cleared).
- Search UI visually verified: famous places list, tap-to-gate rows.
  Live OSM/Overture fetch fails in the VM (proxy), demo build works;
  Mac preview remains the real-data proof.
- Tests 85/85, typecheck clean. Recopy to Mac: `src/scene/fwu.ts`,
  `fwu-preview.html`, `src/fwuPreview.ts`, README + screenshots.
